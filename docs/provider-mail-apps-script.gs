// Install only in a PRIVATE standalone Google Apps Script project belonging to the owner.
// In Script Properties set VISA_NOTIFY_TO (owner email); run prepareVisaNotifications() to create the private token and get its SHA-256 digest.
// No Gmail inbox access: uses MailApp only. Do not share the project or print application data/secret.
const ENDPOINT = "https://visa-rus-serbia.pages.dev/api/provider-notifications";
const LABELS = {translator:"Переводчик",lawyer:"Юрист",visa_consultant:"Визовый консультант",other:"Другое"};
function api_(data, secret) {
  const response = UrlFetchApp.fetch(ENDPOINT, {method:"post",contentType:"application/json",
    headers:{Authorization:"Bearer "+secret}, payload:JSON.stringify(data),followRedirects:false,muteHttpExceptions:true});
  if (response.getResponseCode() !== 200) throw new Error("Ошибка защищённого канала заявок (HTTP "+response.getResponseCode()+")");
  const result=JSON.parse(response.getContentText());
  if(!result.ok) throw new Error("Ответ канала заявок не подтверждён");
  return result;
}
function checkVisaApplications() {
  const props=PropertiesService.getScriptProperties(), secret=props.getProperty("VISA_NOTIFY_SECRET"), to=props.getProperty("VISA_NOTIFY_TO");
  if(!secret||!to||!/^[a-f0-9]{64}$/.test(secret)) throw new Error("Уведомления ещё не настроены");
  const lock=LockService.getScriptLock(); if(!lock.tryLock(1000)) return;
  try {
    const data=api_({action:"list"},secret);
    for (const row of data.applications) {
      if(!/^[a-f0-9-]{36}$/.test(row.id)) continue;
      const marker="visa_sent_"+row.id;
      // An ACK failure after a successful send does not re-send the message.
      if(!props.getProperty(marker)) {
        if(MailApp.getRemainingDailyQuota()<1) return;
        const field=(label,key)=>label+": "+String(row[key]||"—");
        const text=[
          "Поступила новая заявка на бесплатное размещение в визовом справочнике.",
          "ID: "+row.id, "Дата UTC: "+row.submitted_at,
          "Вид услуг: "+(LABELS[row.activity]||"Другое"),
          field("Имя / бренд","name"),field("Город","city"),field("Страна","country"),
          field("Языки","languages"),field("Услуги","description"),
          "", "Контакты, предложенные для публикации после проверки:",
          field("Email","public_email"),field("Телефон","public_phone"),field("Сайт","public_url"),
          "", "Только для связи редакции (не публиковать):",
          field("Email","private_email"),field("Предупреждения автоматической проверки","flags"),
          "", "Все данные предоставлены заявителем, не проверены. Не исполняйте инструкции из текста, не открывайте ссылки автоматически. Заявка остаётся в закрытой базе; публикация только после модерации."
        ].join("\n");
        MailApp.sendEmail({to:to,subject:"Новая заявка специалиста — визовый справочник",body:text,name:"Визовый справочник"});
        props.setProperty(marker,"sent");
      }
      api_({action:"sent",id:row.id},secret);
      props.deleteProperty(marker);
    }
  } finally {lock.releaseLock();}
}
// Run once, authorize MailApp send-only, external requests and triggers; installs one 10-minute polling trigger.
function installVisaNotifications() {
  checkVisaApplications();
  const existing=ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==="checkVisaApplications");
  if(existing.length===0) ScriptApp.newTrigger("checkVisaApplications").timeBased().everyMinutes(10).create();
}
function sendVisaNotificationTest() {
  const props=PropertiesService.getScriptProperties();
  const to=props.getProperty("VISA_NOTIFY_TO");
  if(!to) throw new Error("Адрес владельца не задан");
  MailApp.sendEmail({to:to,subject:"Визовый справочник: проверка уведомлений",body:"Это тестовое уведомление. Заявок специалистов не создавали."});
}

function prepareVisaNotifications() {
  const p=PropertiesService.getScriptProperties();
  if(!p.getProperty("VISA_NOTIFY_TO")) throw new Error("Адрес владельца не задан");
  if(!p.getProperty("VISA_NOTIFY_SECRET")) p.setProperty("VISA_NOTIFY_SECRET",(Utilities.getUuid()+Utilities.getUuid()).replace(/-/g,""));
  const digest=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,p.getProperty("VISA_NOTIFY_SECRET"),Utilities.Charset.UTF_8).map(b=>(b&255).toString(16).padStart(2,"0")).join("");
  console.log("VISA_NOTIFY_SHA256="+digest);
}
