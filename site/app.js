(() => {
  const plural = (n, forms) => {
    const a = Math.abs(n) % 100;
    const b = a % 10;
    return a > 10 && a < 20 ? forms[2] : b > 1 && b < 5 ? forms[1] : b === 1 ? forms[0] : forms[2];
  };
  const normal = (s) => s.toLowerCase().replace(/ё/g,"е");
  document.documentElement.classList.add("reader-enhanced");

  // Search + visa-category filters on the directory.
  const input = document.getElementById("q");
  if (input) {
    const cards = [...document.querySelectorAll(".card")];
    const count = document.getElementById("count");
    const empty = document.getElementById("empty");
    const filters = [...document.querySelectorAll("[data-filter]")];
    let filter = "all";
    const apply = () => {
      const terms = normal(input.value).split(/\s+/).filter(Boolean);
      let shown = 0;
      for (const card of cards) {
        const match = terms.every((t) => (card.dataset.search || "").includes(t));
        const inFilter = filter === "all" || (filter === "nomad" ? card.dataset.nomad === "true" : (card.dataset.kinds || "").split(" ").includes(filter));
        const ok = match && inFilter;
        card.hidden = !ok;
        if (ok) shown++;
      }
      count.textContent = terms.length || filter!=="all" ? `Найдено: ${shown} из ${cards.length}` : `${cards.length} ${plural(cards.length, ["статья", "статьи", "статей"])}`;
      empty.hidden = shown !== 0;
    };
    for (const btn of filters) btn.addEventListener("click", () => {
      filter = btn.dataset.filter;
      for (const item of filters) item.setAttribute("aria-pressed", String(item === btn));
      apply();
    });
    input.addEventListener("input", apply);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { input.value = ""; apply(); }
    });
    apply();
  }

  // Navigation progressively enhances anchor links. Every category remains
  // present in static HTML; old section hashes and direct links still work.
  const panels = [...document.querySelectorAll("[data-visa-panel]")];
  const tabs = [...document.querySelectorAll("[data-category]")];
  const decodeHash = () => {
    try { return decodeURIComponent(location.hash.slice(1)); }
    catch { return location.hash.slice(1); }
  };
  const targetForHash = () => document.getElementById(decodeHash());
  const revealDetails = (el) => {
    if (!el) return;
    for (let node=el;node;node=node.parentElement) if (node.tagName === "DETAILS") node.open = true;
  };
  const showPanel = (kind) => {
    if (!panels.some(p=>p.dataset.visaPanel===kind)) return;
    for (const p of panels) p.hidden = p.dataset.visaPanel !== kind;
    for (const tab of tabs) {
      if(tab.dataset.category===kind) tab.setAttribute("aria-current","true");
      else tab.removeAttribute("aria-current");
    }
  };
  const fromHash = (scroll=false) => {
    const target = targetForHash();
    const owner = target?.closest("[data-visa-panel]");
    if (panels.length) showPanel(owner?.dataset.visaPanel || (panels.find(p=>!p.hidden)||panels[0]).dataset.visaPanel);
    revealDetails(target);
    if (scroll && target) requestAnimationFrame(()=>target.scrollIntoView({block:"start"}));
  };
  for(const tab of tabs) tab.addEventListener("click",(e)=>{
    if (e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
    e.preventDefault();
    const kind=tab.dataset.category;
    showPanel(kind);
    if(location.hash!==`#visa-${kind}`)history.pushState(null,"",`#visa-${kind}`);
    document.getElementById(`visa-${kind}`)?.scrollIntoView({block:"start"});
  });
  // In-page links to collapsed sections, including links from prior versions
  // and found content, reveal the category and all containing disclosures.
  window.addEventListener("hashchange",()=>fromHash(true));
  window.addEventListener("popstate",()=>fromHash(true));
  document.addEventListener("click",e=>{
    const a=e.target.closest?.("a[href^='#']");
    if(!a||a.hasAttribute("data-category"))return;
    let id;try{id=decodeURIComponent(a.getAttribute("href").slice(1))}catch{return}
    const target=document.getElementById(id);
    if(target){const owner=target.closest("[data-visa-panel]");if(owner)showPanel(owner.dataset.visaPanel);revealDetails(target)}
  });
  if (panels.length) fromHash(Boolean(location.hash));
  else revealDetails(targetForHash());

  for (const btn of document.querySelectorAll("[data-expand]")) {
    const scope=btn.closest("[data-visa-panel]")||btn.closest(".article-reader");
    const disclosures=[...(scope?.querySelectorAll(".read-block,.sub-block,.source-index")||[])];
    if (!disclosures.length) {btn.hidden=true;continue}
    const update=()=>{const all=disclosures.every(d=>d.open);btn.textContent=all?"Свернуть все":"Развернуть все";btn.setAttribute("aria-expanded",String(all))};
    btn.addEventListener("click",()=>{const open=!disclosures.every(d=>d.open);for(const d of disclosures)d.open=open;update()});
    for(const d of disclosures)d.addEventListener("toggle",update);
    update();
  }

  // Scrollspy for single-category legacy articles.
  const links = [...document.querySelectorAll(".toc-side a[href^='#']")];
  if (links.length) {
    const byId = new Map(links.map((a) => [decodeURIComponent(a.getAttribute("href").slice(1)), a]));
    const heads = [...byId.keys()].map((id) => document.getElementById(id)).filter(Boolean);
    const groups = [...document.querySelectorAll(".toc-side li.group")];
    let queued = false;
    const update = () => {
      queued = false;
      let current = heads[0];
      if(!current)return;
      for (const h of heads) { if (h.getBoundingClientRect().top <= 120) current = h; else break; }
      const active = byId.get(current.id);
      links.forEach((a) => a.classList.toggle("on", a === active));
      groups.forEach((li) => li.classList.toggle("active", !!li.querySelector("a.on")));
    };
    addEventListener("scroll", () => { if (!queued) { queued = true; requestAnimationFrame(update); } },{passive:true});
    update();
  }
})();

/* Private feedback. No visitor identity, cookies, or storage. */
(() => {
  if (typeof HTMLDialogElement === "undefined" || typeof fetch !== "function") return;
  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "feedback-trigger";
  trigger.textContent = "Сообщить об ошибке";
  trigger.setAttribute("aria-haspopup", "dialog");
  trigger.setAttribute("aria-controls", "feedback-dialog");
  const dialog = document.createElement("dialog");
  dialog.id = "feedback-dialog";
  dialog.className = "feedback-dialog";
  dialog.setAttribute("aria-labelledby", "feedback-heading");
  dialog.setAttribute("aria-describedby", "feedback-consent-description");
  // Only constant markup; page context and server response are assigned with textContent.
  dialog.innerHTML = `
    <div class="feedback-top">
      <h2 id="feedback-heading">Сообщить об ошибке</h2>
      <button type="button" class="feedback-close" aria-label="Закрыть форму">×</button>
    </div>
    <p id="feedback-consent-description">Сообщение попадёт в закрытую очередь редактора. Оно не публикуется и не меняет статьи автоматически. Не указывайте ФИО, контакты, номера документов и другие личные данные.</p>
    <p class="feedback-context" aria-live="polite"></p>
    <form class="feedback-form">
      <label for="feedback-type">Что нужно исправить?</label>
      <select id="feedback-type" name="type">
        <option value="error">Ошибка в статье</option>
        <option value="outdated">Информация устарела</option>
        <option value="source">Проблема с источником или ссылкой</option>
        <option value="other">Другое</option>
      </select>
      <label for="feedback-message">Что не так и как исправить? (10–2000 символов)</label>
      <textarea id="feedback-message" name="message" rows="5" minlength="10" maxlength="2000" required placeholder="Опишите проблему без личных данных."></textarea>
      <label for="feedback-source">Ссылка на официальный источник (необязательно)</label>
      <input id="feedback-source" name="source" type="url" inputmode="url" maxlength="1000" placeholder="https://…" autocomplete="off">
      <div class="feedback-trap" aria-hidden="true"><label>Оставьте поле пустым<input name="website" tabindex="-1" autocomplete="off" maxlength="200"></label></div>
      <label class="feedback-consent"><input name="consent" type="checkbox" required> Согласен отправить сообщение на частную ручную проверку. Я не указал личные данные.</label>
      <button class="feedback-send" type="submit">Отправить сообщение</button>
    </form>
    <p class="feedback-status" role="status" aria-live="polite" tabindex="-1"></p>`;
  document.body.append(trigger, dialog);
  document.body.classList.add("feedback-enabled");
  const form = dialog.querySelector("form");
  const close = dialog.querySelector(".feedback-close");
  const status = dialog.querySelector(".feedback-status");
  const send = form.querySelector(".feedback-send");
  let context = null, sending = false, succeeded = false;
  const validAnchor = s => typeof s === "string" && s.length <= 256 && /^[\p{L}\p{N}_-]*$/u.test(s) ? s : "";
  function pageContext() {
    let hash = "";
    try {
      const decoded = decodeURIComponent(location.hash.slice(1));
      if (document.getElementById(decoded)) hash = validAnchor(decoded);
    } catch {}
    const panel = document.querySelector("[data-visa-panel]:not([hidden])");
    const category = panel?.dataset.visaPanel || "";
    const scope = panel || document.querySelector("main");
    let section = "";
    // Find current reading position instead of using an old, stale URL fragment.
    // For disclosures use the visible summary, not headings inside closed content.
    const sections = [...(scope?.querySelectorAll("details[id], h2[id], h3[id], h4[id], section[id]") || [])];
    const visible = sections.filter(el => el.getClientRects().length > 0 && !el.closest("[hidden]"));
    let best = null;
    for (const el of visible) {
      const mark = el.matches("details") ? el.querySelector(":scope > summary") || el : el;
      const rect = mark.getBoundingClientRect();
      if (rect.height && rect.top <= Math.min(200, innerHeight * .35)) best = el;
    }
    if (!best) best = visible.find(el => el.getBoundingClientRect().top < innerHeight);
    section = validAnchor(best?.id || "");
    return {path: location.pathname, hash, category, section};
  }
  trigger.addEventListener("click", () => {
    context = pageContext();
    dialog.querySelector(".feedback-context").textContent = "Страница: " + (document.querySelector("h1")?.textContent?.trim() || "Главная") +
      (context.category ? " · "+({"tourism":"туристическая","business":"деловая","national":"национальная","nomad":"удалённая работа","transit":"транзитная"}[context.category] || context.category) : "") +
      (context.section ? " · раздел: " + context.section.replace(/-/g," ") : "");
    if (succeeded) { form.reset(); form.hidden=false; status.textContent=""; succeeded=false; }
    dialog.showModal();
    form.elements.type.focus();
  });
  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => trigger.focus());
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (sending || !context) return;
    sending = true; send.disabled = true; form.setAttribute("aria-busy","true");
    status.textContent = "Отправляем сообщение…";
    const fields = new FormData(form);
    const payload = {...context, type:fields.get("type"), message:fields.get("message").trim(), source:fields.get("source").trim(),
      website:fields.get("website"), consent:fields.has("consent")};
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch("/api/feedback", {
        method:"POST", headers:{"Content-Type":"application/json"}, credentials:"omit", redirect:"error",
        cache:"no-store", referrerPolicy:"no-referrer", body:JSON.stringify(payload), signal:controller.signal
      });
      if (response.status === 202 && (await response.json()).ok === true) {
        form.hidden=true; succeeded=true;
        status.textContent="Спасибо! Сообщение отправлено на ручную проверку.";
        status.focus();
      } else {
        let msg = "Не удалось отправить сообщение. Попробуйте позже.";
        if (response.status === 429) msg="Достигнут дневной лимит сообщений. Попробуйте завтра.";
        if (response.status === 400 || response.status === 413) msg="Проверьте длину текста и HTTPS-ссылку. Не используйте HTML и не указывайте электронную почту.";
        status.textContent=msg;
      }
    } catch { status.textContent="Не удалось отправить сообщение. Текст сохранён в форме; попробуйте позже."; }
    finally { clearTimeout(timeout);sending=false;send.disabled=false;form.removeAttribute("aria-busy"); }
  });
})();

// Best-effort aggregate view, once per document load. No cookies or identifiers.
(() => {
  if (typeof fetch !== "function" || document.documentElement.dataset.pageviewSent) return;
  document.documentElement.dataset.pageviewSent = "true";
  const path = location.pathname;
  if (path !== "/" && path !== "/index.html" && !["/providers","/providers/","/providers.html"].includes(path) && !/^\/articles\/[a-z0-9]+(?:-[a-z0-9]+)*(?:\.html|\/)?$/.test(path)) return;
  // Wait until a real page has loaded, not a hidden prerender.
  const send = () => {
    fetch("/api/pageview", {method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({path}), credentials:"omit", referrerPolicy:"no-referrer",
      cache:"no-store", redirect:"error", keepalive:true}).catch(()=>{});
  };
  if (document.prerendering) document.addEventListener("prerenderingchange",send,{once:true});
  else if (document.readyState === "complete") send();
  else window.addEventListener("load",send,{once:true});
})();

// Specialist directory: submission is write-only and privately reviewed.
(() => {
  const form=document.getElementById("provider-form");
  if(!form||typeof fetch!=="function")return;
  const button=form.querySelector(".provider-submit"), status=document.getElementById("provider-status");
  let sending=false;
  button.disabled=false;
  const say=text=>{status.textContent=text;status.focus();};
  form.addEventListener("submit",async event=>{
    event.preventDefault();
    if(sending)return;
    const fields=new FormData(form);
    const str=k=>String(fields.get(k)||"").trim();
    const data={activity:str("activity"),name:str("name"),city:str("city"),country:str("country"),languages:str("languages"),
      description:str("description"),publicEmail:str("publicEmail"),publicPhone:str("publicPhone"),publicUrl:str("publicUrl"),
      privateEmail:str("privateEmail"),processingConsent:fields.has("processingConsent"),publicationConsent:fields.has("publicationConsent"),
      website:str("website")};
    if(!data.publicEmail&&!data.publicPhone&&!data.publicUrl){say("Укажите хотя бы один публичный профессиональный контакт.");form.elements.publicEmail.focus();return;}
    if(data.publicPhone&&!/^\+[1-9][0-9 ()-]*$/.test(data.publicPhone)){say("Укажите телефон в международном формате, начиная с +.");form.elements.publicPhone.focus();return;}
    if(data.publicUrl&&!data.publicUrl.startsWith("https://")){say("Укажите публичную ссылку, начинающуюся с https://.");form.elements.publicUrl.focus();return;}
    sending=true;button.disabled=true;form.setAttribute("aria-busy","true");status.textContent="Отправляем заявку…";
    const ctl=new AbortController(), timer=setTimeout(()=>ctl.abort(),15000);
    try{
      const res=await fetch("/api/provider",{method:"POST",headers:{"Content-Type":"application/json"},credentials:"omit",redirect:"error",cache:"no-store",referrerPolicy:"no-referrer",body:JSON.stringify(data),signal:ctl.signal});
      if(res.status===202&&(await res.json()).ok===true){
        form.reset();form.hidden=true;say("Спасибо! Заявка принята на ручную проверку. Она не опубликована.");
      }else if(res.status===429)say("Лимит заявок на сегодня исчерпан. Попробуйте завтра.");
      else if(res.status===400||res.status===413)say("Проверьте обязательные поля, формат контактов, длину текста и согласия. HTML и технические ссылки не принимаются.");
      else say("Не удалось отправить заявку. Введённые данные остались в форме; попробуйте позже.");
    }catch{say("Не удалось отправить заявку. Введённые данные остались в форме; попробуйте позже.");}
    finally{clearTimeout(timer);sending=false;button.disabled=false;form.removeAttribute("aria-busy");}
  });
})();

/* Optional browser-level statistics. Existing anonymous pageview counts above
   are independent. Do not generate a token or send a unique hit until opt-in. */
(() => {
  if(typeof fetch!=="function"||typeof globalThis.crypto?.getRandomValues!=="function")return;
  const preferenceKey="visa-unique-consent-v1", tokenKey="visa-unique-token-v1";
  const lifetime=30*24*60*60*1000;
  const footer=document.querySelector(".site-footer .wrap");
  const notice=document.querySelector(".site-notice");
  if(!footer||!notice)return;
  let sent=false,loadReady=document.readyState==="complete",pending=null,openedBySettings=false;
  let memoryChoice=null;
  const get=k=>{try{return localStorage.getItem(k);}catch{return null;}};
  const set=(k,v)=>{try{localStorage.setItem(k,v);return localStorage.getItem(k)===v;}catch{return false;}};
  const remove=k=>{try{localStorage.removeItem(k);}catch{}};
  const choice=()=>memoryChoice||get(preferenceKey);
  function record(allowExpired=false){
    try{
      const x=JSON.parse(get(tokenKey)||"null");
      if(!x||typeof x.id!=="string"||!/^[0-9a-f]{32}$/.test(x.id)||!Number.isSafeInteger(x.expiresAt))return null;
      if(!allowExpired&&(x.expiresAt<=Date.now()||x.expiresAt>Date.now()+lifetime))return null;
      return x;
    }catch{return null;}
  }
  function token(){
    if(choice()!=="yes"||get(preferenceKey)!=="yes")return null;
    let x=record();
    if(!x){
      remove(tokenKey);
      x={id:Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,"0")).join(""),expiresAt:Date.now()+lifetime};
      if(!set(tokenKey,JSON.stringify(x)))return null;
    }
    // A simultaneous withdrawal in another tab must stop a new request.
    if(get(preferenceKey)!=="yes"){remove(tokenKey);return null;}
    return x.id;
  }
  function post(action,id,signal){
    return fetch("/api/unique-visit",{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({action,token:id,consent:action==="view"}),credentials:"omit",referrerPolicy:"no-referrer",
      cache:"no-store",redirect:"error",keepalive:true,signal});
  }
  function maybeSend(){
    if(sent||!loadReady||document.prerendering||choice()!=="yes")return;
    const id=token();
    if(!id)return;
    sent=true;
    // Track the one in-flight hit so withdrawing can wait for it before deletion.
    pending=post("view",id).catch(()=>null);
  }
  const controls=document.createElement("section");
  controls.className="unique-consent";
  controls.id="unique-consent";
  controls.setAttribute("aria-labelledby","unique-consent-title");
  controls.innerHTML=`<div class="wrap unique-consent-inner">
    <div><h2 id="unique-consent-title">Дополнительная статистика</h2>
    <p>По вашему желанию мы запомним случайный код браузера на 30 дней, чтобы считать повторные визиты. Без имени, IP-адреса, истории страниц и рекламы. Общий счётчик просмотров без кода работает независимо. Можно отказаться и изменить выбор внизу любой страницы.</p></div>
    <div class="unique-consent-actions"><button type="button" data-unique-choice="yes">Разрешить анонимную статистику</button><button type="button" data-unique-choice="no">Без статистики</button></div>
  </div>`;
  controls.hidden=true;
  notice.insertAdjacentElement("afterend",controls);
  const settings=document.createElement("div");
  settings.className="unique-settings";
  settings.innerHTML=`<button type="button" class="unique-settings-button" aria-controls="unique-consent" aria-expanded="false">Настройки статистики</button><p class="unique-settings-state" role="status" aria-live="polite"></p>`;
  footer.append(settings);
  const open=settings.querySelector("button"), status=settings.querySelector(".unique-settings-state");
  function update(message){
    if(message){status.textContent=message;return;}
    const flag=choice();
    status.textContent=flag==="yes"?"Дополнительная статистика разрешена.":flag==="no"?"Дополнительная статистика отключена.":"Выбор ещё не сделан.";
  }
  function show(scroll=false){
    controls.hidden=false;open.setAttribute("aria-expanded","true");
    if(scroll){openedBySettings=true;controls.scrollIntoView({block:"nearest",behavior:"auto"});controls.querySelector("button").focus();}
  }
  function hide(restoreFocus=false){
    controls.hidden=true;open.setAttribute("aria-expanded","false");
    if(restoreFocus){
      if(openedBySettings)open.focus();
      else {const main=document.querySelector("main");if(main){main.setAttribute("tabindex","-1");main.focus({preventScroll:true});}}
    }
    openedBySettings=false;
  }
  open.addEventListener("click",()=>{if(controls.hidden)show(true);else hide(true);});
  controls.querySelector('[data-unique-choice="yes"]').addEventListener("click",()=>{
    memoryChoice="yes";
    if(!set(preferenceKey,"yes")){
      memoryChoice="no";remove(tokenKey);hide(true);update("Не удалось сохранить выбор в браузере. Дополнительная статистика отключена.");return;
    }
    hide(true);update();maybeSend();
  });
  controls.querySelector('[data-unique-choice="no"]').addEventListener("click",async()=>{
    const previous=record(true);
    memoryChoice="no";const saved=set(preferenceKey,"no");remove(tokenKey);
    hide(true);update(saved?"Дополнительная статистика отключена.":"Дополнительная статистика отключена, но браузер не сохранил выбор.");
    // No new hit can occur once consent is revoked. The raw credential is removed
    // immediately; the one best-effort deletion uses only this browser's old token.
    if(previous){
      try{
        if(pending)await Promise.race([pending,new Promise(resolve=>setTimeout(resolve,2500))]);
        const r=await post("forget",previous.id);
        if(choice()==="no"&&r.status!==204)update("Статистика отключена. Удаление прежних данных не подтверждено; они будут очищены по сроку хранения.");
      }catch{if(choice()==="no")update("Статистика отключена. Удаление прежних данных не подтверждено; они будут очищены по сроку хранения.");}
    }
  });
  window.addEventListener("storage",event=>{
    if(event.key===preferenceKey||event.key===null){
      memoryChoice=null;
      if(choice()!=="yes"){remove(tokenKey);update();if(choice()==="no")hide();}
      else {hide();update();maybeSend();}
    }
  });
  const initial=choice();
  if(initial!=="yes"){
    remove(tokenKey);
    if(initial!=="no")show();
  }else if(!record())remove(tokenKey);
  update();
  if(!loadReady)window.addEventListener("load",()=>{loadReady=true;maybeSend();},{once:true});
  if(document.prerendering)document.addEventListener("prerenderingchange",maybeSend,{once:true});
  maybeSend();
})();
