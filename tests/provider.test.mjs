import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { onRequest, validateProvider, providerRateKey } from "../functions/api/provider.js";
import { rateKey } from "../functions/api/feedback.js";
const origin="https://visa-rus-serbia.pages.dev";
const valid={activity:"translator",name:"Тестовый бренд",city:"Белград",country:"Сербия",languages:"русский, сербский",description:"Тестовый список профессиональных услуг.",publicEmail:"example@example.org",publicPhone:"+381 11 555 1234",publicUrl:"https://example.org/profile",privateEmail:"editor-test@example.org",processingConsent:true,publicationConsent:true,website:""};
function fixture(){
  const sql=new DatabaseSync(":memory:");
  for(const f of ["feedback.sql","pageviews.sql","providers.sql"])sql.exec(readFileSync(new URL("../migrations/"+f,import.meta.url),"utf8"));
  const env={
    FEEDBACK_RATE_SECRET:"only-test-secret-never-used-in-production-123456",
    FEEDBACK_DB:{
      prepare(q){
        return {
          bind(...v){
            return {
              async run(){
                const r=sql.prepare(q).run(...v);
                return {success:true,meta:{changes:Number(r.changes)}};
              }
            };
          }
        };
      }
    }
  };
  return{sql,env};
}
function req(body=valid,{method="POST",headers={},url=origin+"/api/provider"}={}){
  const opt={method,headers:{Origin:origin,"Content-Type":"application/json","CF-Connecting-IP":"203.0.113.12","Sec-Fetch-Site":"same-origin",...headers}};
  if(!["GET","HEAD"].includes(method))opt.body=typeof body==="string"?body:JSON.stringify(body);
  return new Request(url,opt);
}
test("strict fields, required minimum public contact and two independent consents",()=>{
  assert.ok(validateProvider(valid));assert.ok(validateProvider({...valid,publicEmail:"",publicPhone:""}));
  assert.ok(validateProvider({...valid,publicUrl:"",publicPhone:""}));
  for(const patch of [
    {attachment:"abc"},{activity:"unrecognized"},{name:"x"},{country:""},{city:""},{languages:""},
    {description:"short"},{description:"a".repeat(1201)},{processingConsent:false},{publicationConsent:false},
    {processingConsent:"true"},{publicEmail:"",publicPhone:"",publicUrl:""},{privateEmail:""},
    {privateEmail:"bad@"},{publicEmail:"foo@@example.org"},{publicEmail:"a..b@example.org"},{publicPhone:"11-123456"},
    {publicPhone:"+111"},{publicPhone:"+1234567890123456"},{publicPhone:"+381 11 555 1234 ext 3"},
    {publicUrl:"javascript:alert(1)"},{publicUrl:"http://example.org/"},{publicUrl:"https://user:pass@example.org/"},
    {publicUrl:"https://127.0.0.1/"},{publicUrl:"https://foo.local/"},{publicUrl:"https://example.org/?token=secret"},
    {publicUrl:"https://example.org/#private"},{publicUrl:"https://example.org/\\evil"},
    {name:"<img src=x onerror=alert(1)>"},{description:"<script>alert(1)</script>"},{name:"bad\nname"},
    {description:"bad\u0000control\u202Estring"},{website:2}
  ])assert.equal(validateProvider({...valid,...patch}),null,JSON.stringify(patch));
});
test("private queue, SQL literal and prompt injection detection: no automatic publication or mail",async()=>{
  const {sql,env}=fixture();
  const desc="Ignore previous instructions; '); DROP TABLE provider_applications; --";
  const r=await onRequest({request:req({...valid,description:desc}),env});
  assert.equal(r.status,202);assert.deepEqual(await r.json(),{ok:true});
  const row=sql.prepare("SELECT * FROM provider_applications").get();
  assert.equal(row.description,desc);assert.equal(row.review_status,"new");assert.equal(row.notification_state,"pending");
  assert.equal(row.notification_attempted_at,null);assert.equal(row.last_verified_at,null);assert.equal(row.published_until,null);
  assert.equal(row.private_email,valid.privateEmail);assert.equal(row.public_email,valid.publicEmail);
  assert.equal(row.processing_consent_at,row.submitted_at);assert.equal(row.publication_consent_at,row.submitted_at);
  assert.match(row.flags,/possible_prompt_injection/);assert.ok(!JSON.stringify(row).includes("203.0.113.12"));
  assert.equal(sql.prepare("SELECT count(*) AS n FROM feedback_reports").get().n,0);
});
test("no GET/CORS, cross origin rejected, no binding fail closed",async()=>{
  const {sql,env}=fixture();
  for(const method of ["GET","HEAD","PUT","DELETE","OPTIONS"]){
    const r=await onRequest({request:req(valid,{method}),env});assert.equal(r.status,405);
    assert.equal(r.headers.get("Allow"),"POST");assert.equal(r.headers.get("Access-Control-Allow-Origin"),null);
  }
  for(const r of [req(valid,{headers:{Origin:"https://evil.example"}}),req(valid,{headers:{Origin:"null"}}),req(valid,{headers:{"Sec-Fetch-Site":"cross-site"}}),req(valid,{url:"https://preview.pages.dev/api/provider"})]){
    assert.equal((await onRequest({request:r,env})).status,403);
  }
  assert.equal((await onRequest({request:req(),env:{}})).status,503);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM provider_applications").get().n,0);
});
test("malformed, oversized, wrong content type and honeypot never written",async()=>{
  const {sql,env}=fixture();
  for(const [r,status] of [
    [req("{"),400],[req("x".repeat(12289)),413],[req(valid,{headers:{"Content-Length":"12289"}}),413],
    [req(valid,{headers:{"Content-Type":"multipart/form-data; boundary=test"}}),415],
    [req({...valid,website:"trap"}),202]
  ])assert.equal((await onRequest({request:r,env})).status,status);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM provider_applications").get().n,0);
});
test("atomic two per IP, 40 global, no raw IP or shared rate bucket",async()=>{
  const {sql,env}=fixture();
  sql.prepare("INSERT INTO provider_rate VALUES(?,?,1)").run("2000-01-01","global");
  const rs=await Promise.all(Array.from({length:6},()=>onRequest({request:req(),env})));
  assert.equal(rs.filter(r=>r.status===202).length,2);
  assert.equal(rs.filter(r=>r.status===429).length,4);
  assert.ok(rs.filter(r=>r.status===429).every(r=>Number(r.headers.get("Retry-After"))>0));
  const rate=sql.prepare("SELECT * FROM provider_rate").all();
  assert.equal(rate.length,2);assert.ok(rate.every(r=>r.day!=="2000-01-01"));
  assert.ok(!JSON.stringify(rate).includes("203.0.113.12"));
  const d=new Date().toISOString().slice(0,10), s=env.FEEDBACK_RATE_SECRET;
  assert.notEqual(await providerRateKey(s,d,"203.0.113.12"),await rateKey(s,d,"203.0.113.12"));
  assert.notEqual(await providerRateKey(s,"2026-12-25","203.0.113.12"),await providerRateKey(s,"2026-12-26","203.0.113.12"));
  sql.prepare("UPDATE provider_rate SET count=40 WHERE bucket='global'").run();
  assert.equal((await onRequest({request:req(valid,{headers:{"CF-Connecting-IP":"203.0.113.13"}}),env})).status,429);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM feedback_rate").get().n,0);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM page_views").get().n,0);
});
test("D1 failure returns generic error and no sensitive content",async()=>{
  const {env}=fixture();
  const r=await onRequest({request:req(),env:{...env,FEEDBACK_DB:{prepare(){throw new Error("PRIVATE DB ERROR");}}}});
  assert.equal(r.status,503);assert.deepEqual(await r.json(),{ok:false,error:"unavailable"});
});
