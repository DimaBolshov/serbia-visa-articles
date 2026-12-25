import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
import {webcrypto} from "node:crypto";
const source=readFileSync(new URL("../site/app.js",import.meta.url),"utf8");
const marker="/* Optional browser-level statistics.";
const code=source.slice(source.lastIndexOf(marker));
assert.ok(code.startsWith(marker));
const choiceKey="visa-unique-consent-v1",tokenKey="visa-unique-token-v1";
class El{
  constructor(){this.hidden=false;this.events={};this.children={};this.attrs={};this.textContent="";}
  setAttribute(k,v){this.attrs[k]=v;}
  querySelector(k){return this.children[k]||(this.children[k]=new El());}
  append(...els){this.appended=els;}
  insertAdjacentElement(_,el){this.inserted=el;}
  addEventListener(k,fn){this.events[k]=fn;}
  focus(){this.focused=true;}
  scrollIntoView(){this.scrolled=true;}
  async click(){return this.events.click?.();}
}
function launch(storage=new Map(),{blocked=false,ready=true,prerender=false}={}){
  const footer=new El(),notice=new El(),main=new El(),events={},docEvents={},hits=[];
  const document={readyState:ready?"complete":"loading",prerendering:prerender,
    querySelector(s){return {".site-footer .wrap":footer,".site-notice":notice,"main":main}[s]||null;},
    createElement(){return new El();},addEventListener(k,f){docEvents[k]=f;}};
  const window={addEventListener(k,f){events[k]=f;}};
  const localStorage={getItem(k){if(blocked)throw Error("denied");return storage.get(k)??null;},
    setItem(k,v){if(blocked)throw Error("denied");storage.set(k,v);},
    removeItem(k){if(blocked)throw Error("denied");storage.delete(k);}};
  const fetch=async(url,opts)=>{hits.push({url,...opts,body:JSON.parse(opts.body)});return{status:204};};
  vm.runInNewContext(code,{document,window,localStorage,fetch,crypto:webcrypto,Uint8Array,Date,Promise,setTimeout,clearTimeout});
  const [settings,banner]=footer.appended;
  return {storage,hits,banner,settings,events,docEvents,document,
    yes:banner.querySelector('[data-unique-choice="yes"]'),no:banner.querySelector('[data-unique-choice="no"]')};
}
test("initial page does not generate token or send unique statistics; refusal remembered without hit",async()=>{
  const a=launch();
  assert.equal(a.banner.hidden,true);assert.equal(a.hits.length,0);assert.equal(a.storage.size,0);
  await a.settings.querySelector("button").click();assert.equal(a.banner.hidden,false);
  await a.no.click();assert.equal(a.storage.get(choiceKey),"no");assert.equal(a.storage.has(tokenKey),false);assert.equal(a.hits.length,0);
  const b=launch(a.storage);assert.equal(b.banner.hidden,true);assert.equal(b.hits.length,0);assert.equal(b.storage.has(tokenKey),false);
});
test("opt-in creates 128-bit first-party token bounded to 30 days; one hit per document",async()=>{
  const a=launch();await a.settings.querySelector("button").click();await a.yes.click();
  const record=JSON.parse(a.storage.get(tokenKey));
  assert.match(record.id,/^[0-9a-f]{32}$/);
  assert.ok(record.expiresAt-Date.now()<=30*86400000&&record.expiresAt-Date.now()>29*86400000);
  assert.equal(a.hits.length,1);assert.equal(a.hits[0].url,"/api/unique-visit");
  assert.deepEqual(a.hits[0].body,{action:"view",token:record.id,consent:true});
  assert.equal(a.hits[0].credentials,"omit");assert.equal(a.hits[0].referrerPolicy,"no-referrer");
  await a.yes.click();assert.equal(a.hits.length,1);
  const b=launch(a.storage);assert.equal(b.hits.length,1);assert.equal(b.hits[0].body.token,record.id);
  assert.equal(b.banner.hidden,true);
});
test("turn off through settings: remove token immediately, delete only matching token, no future hit",async()=>{
  const a=launch();await a.settings.querySelector("button").click();await a.yes.click();
  const token=JSON.parse(a.storage.get(tokenKey)).id;
  await a.settings.querySelector("button").click();assert.equal(a.banner.hidden,false);
  await a.no.click();
  assert.equal(a.storage.has(tokenKey),false);assert.equal(a.storage.get(choiceKey),"no");
  assert.deepEqual(a.hits.map(r=>r.body),[{action:"view",token,consent:true},{action:"forget",token,consent:false}]);
  const b=launch(a.storage);assert.equal(b.hits.length,0);assert.equal(b.banner.hidden,true);
});
test("expired token rotates only with remembered opt-in, storage blocked fails private",async()=>{
  const a=launch(new Map([[choiceKey,"yes"],[tokenKey,JSON.stringify({id:"0".repeat(32),expiresAt:Date.now()-1})]]));
  assert.equal(a.hits.length,1);assert.notEqual(a.hits[0].body.token,"0".repeat(32));
  const b=launch(new Map(),{blocked:true});await b.settings.querySelector("button").click();await b.yes.click();assert.equal(b.hits.length,0);
});
test("wait for page load and prerender activation; cross-tab withdrawal cancels not-yet-sent event",async()=>{
  const a=launch(new Map(),{ready:false});await a.settings.querySelector("button").click();await a.yes.click();assert.equal(a.hits.length,0);
  a.events.load();assert.equal(a.hits.length,1);
  const b=launch(new Map(),{ready:false});await b.settings.querySelector("button").click();await b.yes.click();b.storage.set(choiceKey,"no");b.events.storage({key:choiceKey});b.events.load();assert.equal(b.hits.length,0);assert.equal(b.storage.has(tokenKey),false);
  const c=launch(new Map([[choiceKey,"yes"]]),{prerender:true});assert.equal(c.hits.length,0);c.document.prerendering=false;c.docEvents.prerenderingchange();assert.equal(c.hits.length,1);
});
