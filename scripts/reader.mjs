// Presentation layer only: Markdown remains the canonical source.
const escapeHtml = (v) => String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const compact = (v) => String(v ?? '').replace(/\s+/g,' ').trim();
const stripHtml = (v) => compact(String(v).replace(/<[^>]+>/g,'').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'"));
export const categories = {
  tourism:{code:'C',name:'Туризм',description:'Короткая частная поездка',icon:'<path d="M3 7h18v14H3z M8 7V4h8v3 M8 10v8 M16 10v8"/>'},
  business:{code:'C',name:'Бизнес',description:'Встречи, выставки, переговоры',icon:'<rect x="3" y="7" width="18" height="14" rx="2"/><path d="M8 7V4h8v3 M3 12h18 M10 12v2h4v-2"/>'},
  national:{code:'D',name:'Долгосрочная',description:'Работа, учёба, семья, ВНЖ',icon:'<path d="M3 11l9-8 9 8v10H3z M9 21v-8h6v8"/>'},
  nomad:{code:'DN',name:'Digital nomad',description:'Удалённая работа',icon:'<rect x="4" y="4" width="16" height="12" rx="2"/><path d="M2 20h20 M8 20l1-4 M16 20l-1-4"/>'}
};
const icon = (kind) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${categories[kind]?.icon || '<path d="M5 3h14v18H5z M8 8h8 M8 12h8 M8 16h5"/>'}</svg>`;

// Short country-specific factual pointers from the guide, not a separate legal
// source. D/nomad values are kept conditional; unknowns remain in the details.
const cFacts = {
  austria:['Посольство, Белград','90 €','15–45 дней','Запись по e-mail'],
  belgium:['Посольство, Белград','90 €','15–45 дней','Биометрический паспорт РФ'],
  bulgaria:['Консульство, Белград','90 €','15–45 дней','Запись по e-mail'],
  croatia:['VFS / Суботица','90 € + 36 € VFS','15–45 дней','По консульскому округу'],
  france:['Посольство, Белград','90 €','15–45 дней','Запись по e-mail'],
  germany:['Visametric, Белград','90 € + услуги центра','45 дней','Однократная виза для РФ'],
  greece:['Консульство, Белград','90 €','15–45 дней','Запись по e-mail'],
  hungary:['Консульство, Белград','90 €','15–45 дней','Запись по телефону'],
  italy:['Посольство, Белград','90 €','15–45 дней','Prenot@mi'],
  netherlands:['Посольство, Белград','90 €','18–21 день','Только допустимые цели'],
  poland:['Консульство, Белград','90 € (общий тариф)','15–45 дней по кодексу','Приём россиян не подтверждён'],
  portugal:['Посольство, Белград','90 €','15–45 дней','Запись в объявленный день'],
  romania:['eViza → консульство','90 €','15–45 дней','Приглашение IGI: есть исключения'],
  slovakia:['Консульство, Белград','90 €','15–45 дней','Запись по e-mail / телефону'],
  slovenia:['Посольство, Белград','90 €','15–45 дней','Туризм приостановлен'],
  spain:['Посольство, Белград','10 540 RSD','15–45 дней','Запись по e-mail'],
  sweden:['VFS → Скопье','90 € + 80 € VFS','15–45 дней по кодексу','Решение в Скопье'],
  switzerland:['swiss-visa.ch → посольство','90 €','15–45 дней','Запись по e-mail']
};
const dFacts = {
  austria:['91 день – 6 мес.','195 €','Посольство; ВНЖ отдельно'], belgium:['Более 90 дней','250 €','Посольство / разрешение по основанию'],
  bulgaria:['До 6 мес. / отдельные до года','100 € → 120 € с 01.01.27','Консульство; по основанию'],
  croatia:['До 6 мес.; въезд до 30 дней','93 €','Сначала разрешение / исключения'],
  france:['Обычно 3–12 мес.','99 € (общий тариф)','France-Visas → посольство'],
  germany:['По основанию','75 € (общий тариф)','Consular Services Portal / посольство'],
  greece:['По основанию','По категории','Посольство → ВНЖ'],
  hungary:['По основанию','По категории','Обращение за ВНЖ'],
  italy:['Более 90 дней','116 € / учёба 50 €','Prenot@mi → permesso'],
  netherlands:['MVV / ВНЖ','По основанию','IND → посольство'],
  poland:['До года','200 €','Только допустимые основания'],
  portugal:['4 мес. / 2 въезда для ВНЖ','110 €','Посольство → AIMA'],
  romania:['90 дней для въезда','300 €','eViza → IGI'],
  slovakia:['До года / по основанию','По категории','Консульство → ВНЖ'],
  slovenia:['До года','77 €','Посольство; ВНЖ отдельно'],
  spain:['По основанию','По категории','Посольство / разрешение'],
  sweden:['В основном разрешение на проживание','По основанию','Миграционная служба → Скопье'],
  switzerland:['Кантональный порядок','90 € (учёба бесплатно)','Посольство → кантон']
};
const nomadFacts = {
  bulgaria:['ВНЖ · 1 год + продление','53 850 BGN / год (подача 2026)','D → Миграция'],
  croatia:['ВНЖ · до 18 месяцев','3 622,50 € / мес.','Онлайн / консульство → D при необходимости'],
  greece:['D · до 12 мес. → ВНЖ','3 500 € / мес.','Сначала Z.1 через консульство'],
  hungary:['White Card · 1 + 1 год','3 000 € нетто / мес.','ВНЖ по программе'],
  italy:['Виза D → ВНЖ до года','Формула закона; уточнить сумму','Prenot@mi'],
  portugal:['D8 / временное пребывание','3 680 € / мес. (2026)','Посольство → AIMA для D8'],
  romania:['D/AS · 90 дней → ВНЖ','3 × средняя зарплата брутто','eViza → IGI'],
  slovenia:['ВНЖ · до года','2 × средняя чистая зарплата','Посольство / upravna enota'],
  spain:['Национальная D / ВНЖ','2 849 € / мес. (2026)','Посольство / UGE по маршруту']
};
const contacts = {
  austria:'belgrad-ob@bmeia.gv.at', belgium:'belgrade@diplobel.fed.be', bulgaria:'Consulate.Belgrade@mfa.bg',
  croatia:'crocons.beograd@mvep.hr', france:'visas.belgrade-amba@diplomatie.gouv.fr',
  germany:'info.serbia@visametric.com', greece:'grcon.bel@mfa.gr', hungary:'consulate.blg@mfa.gov.hu',
  italy:'visti.belgrado@esteri.it', netherlands:'bel-ca@minbuza.nl', poland:'beograd.konzul@msz.gov.pl',
  portugal:'visas.belgrado@mne.pt', romania:'belgrad.consul@mae.ro', slovakia:'cons.beograd@mzv.sk',
  slovenia:'consular.belgrade@gov.si', spain:'emb.belgrado.citas@maec.es', sweden:'ambassaden.skopje-visum@gov.se',
  switzerland:'belgrade.visa@eda.admin.ch'
};
export const hasNomad = (country) => Object.hasOwn(nomadFacts,country);

function facts(country, kind) {
  let entries = [];
  let notice = '';
  if (kind === 'tourism' || kind === 'business') {
    const f=cFacts[country];
    if (!f) return '';
    if(kind==='tourism' && country==='slovenia'){
      notice='С ноября 2026 года приём туристических заявлений россиян приостановлен. Ниже — прежние правила и опыт.';
      entries=[['Статус','Приём приостановлен'],['Изменение','Ноябрь 2026'],['Иные цели','См. деловую C']];
    } else if(kind==='tourism' && country==='netherlands'){
      notice='Туристические заявления граждан РФ не принимаются; доступны отдельные иные цели.';
      entries=[['Статус','Туризм не принимается'],['Куда','Посольство, Белград'],['Иные цели','См. деловую C']];
    } else if(country==='poland'){
      notice='Для россиян обычный приём C не подтверждён; требуется проверить основания и ограничения въезда.';
      entries=[['Статус','Не подтверждён'],['Порядок',f[0]],['Условие','Проверить исключения']];
    } else{
      entries=[['Куда подавать',f[0]],['Сбор для взрослого',f[1]],['Срок решения',f[2]],['Официальный лимит','90 / 180 дней']];
      if(kind==='business') notice='C не заменяет разрешение на работу. Деловая цель должна быть подтверждена; срок и сбор относятся к описанному порядку подачи.';
      else if(f[3]&&!notice)notice=f[3]+'.';
    }
  } else if(kind==='national'){
    const f=dFacts[country];
    if(f) entries=[['Срок / тип',f[0]],['Визовый сбор',f[1]],['Маршрут',f[2]]];
  } else if(kind==='nomad'){
    const f=nomadFacts[country];
    entries=f?[['Режим',f[0]],['Доход / условие',f[1]],['Куда подавать',f[2]]]:[['Специальный режим','Не обнаружен'],['Альтернативы','По отдельному основанию'],['Важно','C не разрешает работу']];
  }
  if(!entries.length)return '';
  return `<div class="at-glance"><div class="glance-title"><span>Коротко о главном</span><small>Сводка 25.12.2026 · подробности ниже</small></div><div class="fact-grid">${entries.map(([label,value],i)=>`<div class="fact"><span class="fact-label">${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('')}</div>${notice?`<div class="fact-warning ${['slovenia','netherlands','poland'].includes(country)&&kind==='tourism'?'urgent':''}">${escapeHtml(notice)}</div>`:''}<p class="fact-foot">${kind==='tourism'||kind==='business'?'Срок ожидания записи не входит в срок решения; проверяйте льготы и сервисные сборы.':'Суммы, сроки и право подать зависят от основания; проверяйте актуальный тариф и чек-лист.'}</p></div>`;
}

const marker = t => (t.type==='html'||t.type==='paragraph') ? (t.raw || t.text || '').match(/^<a\s+id="visa-(tourism|business|national|nomad)"[^>]*><\/a>\s*$/)?.[1] : null;
const titleOf = (t) => stripHtml(t?.text || t?.raw || '');
function extractLeadLabel(t) {
  if(t.type!=='paragraph')return null;
  const first=t.tokens?.find(x=>x.type!=='space');
  if(first?.type!=='strong')return null;
  const x=stripHtml(first.text||'').replace(/[.:]$/,'');
  return x.length>=4&&x.length<=110?x:null;
}
function categorizeSource(label, href){
  const t=(label+' '+href).toLowerCase();
  if(/(?:сбор|тариф|пошлин|fee|gebühr|стоимост|visafees)/i.test(t))return 'Тарифы и сборы';
  if(/(?:eur-lex|data\.consilium|home-affairs\.ec\.europa\.eu\/document|\.gov\.pl\/.*ustaw|gesetz|gazzettaufficiale|api\.et\.gr\/apifek|закон|постановление|регламент|визовый кодекс|решение\s+(?:совета|ек|еврокомиссии)|ordinance|fedlex)/i.test(t))return 'Законы и решения';
  if(/(?:запис|подач|форм[аы]|анкета|вопросник|чек-лист|checklist|appointment|vfs|prenotami|visametric|evisa|portal)/i.test(t))return 'Подача и документы';
  if(/(?:контакт|contact|адрес|телефон|mailto:)/i.test(t))return 'Контакты';
  if(/(?:новост|уведомлен|объявлен|сообщени|news|notice|press-release|update)/i.test(t))return 'Новости и уведомления';
  if(/(?:посольств|консульств|мид|embassy|consulat|migration|immigration|gov\.|\.gov\/|\.gouv\.)/i.test(t))return 'Государственные службы';
  return 'Другие ссылки';
}
function sourceIndex(html, sourceId){
  const map=new Map();
  const re=/<a\s+href="(https?:\/\/[^"]+|mailto:[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  for(const m of html.matchAll(re)){
    const href=m[1].replace(/&amp;/g,'&'),label=stripHtml(m[2]); if(!label||map.has(href))continue;
    map.set(href,{href,label,group:categorizeSource(label,href)});
  }
  if(!map.size)return '';
  const groups=new Map();
  for(const src of map.values()){if(!groups.has(src.group))groups.set(src.group,[]);groups.get(src.group).push(src)}
  const order=['Законы и решения','Тарифы и сборы','Подача и документы','Контакты','Государственные службы','Новости и уведомления','Другие ссылки'];
  return `<details class="source-index"${sourceId?' id="'+escapeHtml(sourceId)+'"':''}><summary><span>Справочник источников</span><span class="summary-count">${map.size} ссылок</span></summary><div class="source-groups">${order.filter(g=>groups.has(g)).map(g=>`<section class="link-group"><h4>${escapeHtml(g)} <span>${groups.get(g).length}</span></h4><ul>${groups.get(g).map(s=>`<li><a href="${escapeHtml(s.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(s.label)} <span aria-hidden="true">↗</span></a></li>`).join('')}</ul></section>`).join('')}</div><p class="source-hint">Группировка по названию ссылки и адресу; вид источника уточняйте по тексту статьи.</p></details>`;
}
function nestedBlocks(tokens,parse) {
  const sections=[];let cur={head:null,tokens:[]};
  for(const t of tokens){
    if(t.type==="heading"&&t.depth>=4){if(cur.tokens.length||cur.head)sections.push(cur);cur={head:t,tokens:[]};}
    else cur.tokens.push(t);
  }
  if(cur.tokens.length||cur.head)sections.push(cur);
  return sections.map(g=>g.head?`<details class="sub-block"${g.head.id?` id="${escapeHtml(g.head.id)}"`:""}><summary>${escapeHtml(titleOf(g.head))}</summary><div class="sub-content">${parse(g.tokens)}</div></details>`:parse(g.tokens)).join("\n");
}
function blocks(tokens, parse, {openIntro=false,sourceId}={}){
  let groups=[], cur={title:'Основные условия',id:null,tokens:[]};
  const meaningful=t=>t.type!=='space'&&t.type!=='hr';
  const flush=()=>{if(cur.tokens.some(meaningful)||cur.id)groups.push(cur);cur={title:'Дополнительные сведения',id:null,tokens:[]}};
  for(const t of tokens){
    if(t.type==='heading'&&t.depth<=3){flush();cur.title=titleOf(t);cur.id=t.id||null;continue}
    const label=extractLeadLabel(t);
    const plain=t.type==='paragraph'?titleOf(t):'';
    const isDocIntro=plain.length<250&&/[:：]$/.test(plain)&&/(документ|пакет|добав|требован|чек-лист)/i.test(plain);
    const isList=t.type==='list';
    if(isDocIntro&&!cur.id&&cur.tokens.some(meaningful)){flush();cur.title='Документы и требования'}
    else if(t.type==='table'&&!cur.id&&cur.tokens.some(meaningful)){
      const headers=(t.header||[]).map(c=>c.text||'').join(' ');
      const caption=/основан|категори|тип виз/i.test(headers)?'Основания и условия':/сбор|стоимост|тариф/i.test(headers)?'Тарифы и сборы':'Сравнительная таблица';
      flush();cur.title=caption;
    }else if(label&&(!cur.id||cur.tokens.length>18)&&cur.tokens.some(meaningful)){
      flush();cur.title=label;
    }else if(label&&!cur.tokens.some(meaningful)&&!cur.id){cur.title=label}
    cur.tokens.push(t);
  }
  flush();
  const made=groups.map((g,i)=>{
    const body=nestedBlocks(g.tokens,parse);
    const id=g.id?` id="${escapeHtml(g.id)}"`:'';
    const label=g.title.replace(/^\d+(?:\.\d+)*\.?\s+/,'')||g.title;
    const isChat=/саммари чата|практика заявителей|что сообщают заявители/i.test(label);
    const isFresh=/^Практика заявителей — /i.test(label);
    const open=((openIntro&&i===0)||isFresh)?' open':'';
    const type=isChat?' <span class="src-chat">чат</span>':'';
    const num=String(i+1).padStart(2,'0');
    return `<details${id} class="read-block${isChat?' chat-block':''}${isFresh?' fresh-chat':''}"${open}><summary><span class="block-num">${num}</span><span class="block-name">${escapeHtml(label)}${type}</span><span class="disclosure-icon" aria-hidden="true"></span></summary><div class="block-content prose">${body}</div></details>`;
  });
  return made.join('\n')+sourceIndex(parse(tokens),sourceId);
}
export function readerContent(tokens, parse, country){
  let pre=[],segments=[],current=null;
  for(const t of tokens){
    let kind=marker(t);
    if(kind){current={kind,heading:null,tokens:[]};segments.push(current);continue}
    if(current&&!current.heading&&t.type==='heading'&&t.depth===2){current.heading=t;continue}
    if(current)current.tokens.push(t);else pre.push(t);
  }
  if(!segments.length)return null;
  const nav=`<nav class="category-grid" aria-label="Категории виз">${segments.map(({kind})=>{const c=categories[kind];const avail=kind==='nomad'?(hasNomad(country)?'Есть режим':'Альтернативы'):kind==='tourism'&&['slovenia','netherlands','poland'].includes(country)?'Ограничено':c.code;return `<a class="category-tab" href="#visa-${kind}" data-category="${kind}"><span class="tab-icon">${icon(kind)}</span><span class="tab-copy"><strong>${c.name}</strong><small>${c.description}</small></span><span class="tab-tag">${avail}</span></a>`}).join('')}</nav>`;
  // The Markdown navigation table is replaced by actual category controls.
  const prelude=pre.filter(t=>{
    if(t.type==='paragraph'&&titleOf(t).includes('Быстрый переход по категориям'))return false;
    if(t.type==='table'&&t.header?.[0]?.text==='Категория'&&t.header?.[1]?.text==='Для чего')return false;
    if(t.type==='hr'||t.type==='space')return false;
    return true;
  });
  const alerts=prelude.filter(t=>t.type==='blockquote'&&!titleOf(t).includes('Общие изменения для заявителей'));
  const other=prelude.filter(t=>!alerts.includes(t));
  const briefAlerts=alerts.filter(t=>(t.raw||'').length<340);
  const longAlerts=alerts.filter(t=>!briefAlerts.includes(t));
  const notes=(briefAlerts.length?`<div class="reader-alerts prose">${parse(briefAlerts)}</div>`:'')+(longAlerts.length?`<details class="reader-notes notice-details"><summary>Подробнее об ограничениях</summary><div class="prose">${parse(longAlerts)}</div></details>`:'')+(other.length?`<details class="reader-notes"><summary>Общие правила, даты и методика</summary><div class="prose">${parse(other)}</div></details>`:'');
  const panels=segments.map(({kind,heading,tokens})=>{
    const c=categories[kind], headingId=heading?.id||'';
    const cleanTokens=tokens.filter(t=>t.type!=='hr'||t!==tokens[tokens.length-1]);
    const sourceId='sources-'+kind;
    const contact=contacts[country];
    const contactRow=`<div class="quick-links">${contact?`<a class="contact-link" href="mailto:${escapeHtml(contact)}"><span>Контакт из гайда</span><strong>${escapeHtml(contact)}</strong></a>`:''}<a class="source-jump" href="#${sourceId}">Законы, тарифы и источники <span>↗</span></a></div>`;
    return `<section class="visa-panel" id="visa-${kind}" data-visa-panel="${kind}" aria-labelledby="${escapeHtml(headingId||'panel-heading-'+kind)}"><div class="panel-top"><div><span class="eyebrow">${c.code==='DN'?'УДАЛЁННАЯ РАБОТА':'КАТЕГОРИЯ '+c.code}</span><h2 id="${escapeHtml(headingId||'panel-heading-'+kind)}">${escapeHtml(heading?.text||c.name)}</h2><p>${escapeHtml(c.description)}</p></div><span class="panel-symbol">${icon(kind)}</span></div>${facts(country,kind)}${contactRow}<div class="details-toolbar"><h3>Условия и документы</h3><button type="button" class="expand-toggle" data-expand>Развернуть все</button></div><div class="read-blocks">${blocks(cleanTokens,parse,{sourceId})}</div></section>`;
  }).join('');
  return {html:nav+notes+panels,kinds:segments.map(s=>s.kind)};
}
export function legacyReader(tokens,parse){
  return `<div class="details-toolbar"><h2>Условия и документы</h2><button type="button" class="expand-toggle" data-expand>Развернуть все</button></div><div class="read-blocks">${blocks(tokens,parse,{openIntro:true})}</div>`;
}
