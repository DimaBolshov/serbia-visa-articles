import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {onRequest,validateUnique,visitorHash} from "../functions/api/unique-visit.js";
const origin="https://visa-rus-serbia.pages.dev";
const view={action:"view",token:"0123456789abcdef0123456789abcdef",consent:true};
const other={...view,token:"fedcba9876543210fedcba9876543210"};
const day=new Date().toISOString().slice(0,10);
function fixture(){
  const sql=new DatabaseSync(":memory:");
  for(const f of ["feedback.sql","pageviews.sql","providers.sql","unique-visitors.sql"])sql.exec(readFileSync(new URL("../migrations/"+f,import.meta.url),"utf8"));
  const env={FEEDBACK_RATE_SECRET:"test-secret-random-012345678901234567890",
    FEEDBACK_DB:{
      prepare(q){return{bind(...args){return{q,args};}};},
      async batch(statements){
        sql.exec("BEGIN");
        try{
          const r=statements.map(({q,args})=>{const r=sql.prepare(q).run(...args);return {success:true,meta:{changes:Number(r.changes)}};});
          sql.exec("COMMIT");return r;
        }catch(e){sql.exec("ROLLBACK");throw e;}
      }
    }
  };
  return{sql,env};
}
function req(body=view,{method="POST",headers={},url=origin+"/api/unique-visit"}={}){
  const opt={method,headers:{Origin:origin,"Content-Type":"application/json","Sec-Fetch-Site":"same-origin","CF-Connecting-IP":"203.0.113.8","User-Agent":"Fictional test browser",Referer:origin+"/private-data?secret=1",...headers}};
  if(!["GET","HEAD"].includes(method))opt.body=typeof body==="string"?body:JSON.stringify(body);
  return new Request(url,opt);
}
test("only explicit true consent permits view; forget requires false; strict schema",()=>{
  assert.ok(validateUnique(view));
  assert.ok(validateUnique({...view,action:"forget",consent:false}));
  for(const patch of [
    {consent:false},{consent:"true"},{action:"forget"},{action:"other"},{token:"short"},{token:"A".repeat(32)},
    {token:"<script>"},{token:"'; DROP TABLE unique_visit_daily;"},{path:"/articles/private"},
    {ip:"203.0.113.8"},{ua:"foo"},{timestamp:123},{visitor:"x"}
  ])assert.equal(validateUnique({...view,...patch}),null,JSON.stringify(patch));
});
test("same token deduplicated daily; HMAC only; no path/IP/UA/identity or form writes",async()=>{
  const {sql,env}=fixture();
  for(let i=0;i<3;i++)assert.equal((await onRequest({request:req(),env})).status,204);
  assert.equal((await onRequest({request:req(other),env})).status,204);
  const rows=sql.prepare("SELECT * FROM unique_visit_daily ORDER BY count DESC").all();
  assert.equal(rows.length,2);assert.equal(rows[0].count,3);assert.equal(rows[1].count,1);
  assert.deepEqual(Object.keys(rows[0]).sort(),["count","day","visitor_hash"]);
  assert.equal(rows[0].visitor_hash,await visitorHash(env.FEEDBACK_RATE_SECRET,view.token));
  assert.ok(!JSON.stringify(rows).includes(view.token));
  assert.ok(!JSON.stringify(rows).includes("203.0.113.8"));
  assert.ok(!JSON.stringify(rows).includes("Fictional"));
  assert.notEqual(rows[0].visitor_hash,rows[1].visitor_hash);
  for(const table of ["feedback_rate","feedback_reports","provider_rate","provider_applications","page_views"])
    assert.equal(sql.prepare("SELECT count(*) n FROM "+table).get().n,0);
  assert.equal(sql.prepare("SELECT count(*) n FROM unique_visit_budget").get().n,1);
});
test("rolling distinct across dates, stats retention and own-token deletion",async()=>{
  const {sql,env}=fixture();
  const hash=await visitorHash(env.FEEDBACK_RATE_SECRET,view.token);
  const yesterday=new Date(Date.now()-86400000).toISOString().slice(0,10);
  const expired=new Date(Date.now()-30*86400000).toISOString().slice(0,10);
  sql.prepare("INSERT INTO unique_visit_daily VALUES(?,?,1)").run(yesterday,hash);
  sql.prepare("INSERT INTO unique_visit_daily VALUES(?,?,1)").run(expired,hash);
  assert.equal((await onRequest({request:req(),env})).status,204);
  assert.equal((await onRequest({request:req(other),env})).status,204);
  const stats=sql.prepare("SELECT count(DISTINCT visitor_hash) n, sum(count) views FROM unique_visit_daily").get();
  assert.equal(stats.n,2);assert.equal(stats.views,3);
  assert.equal(sql.prepare("SELECT count(*) n FROM unique_visit_daily WHERE day=?").get(expired).n,0);
  assert.equal(sql.prepare("SELECT count(*) n FROM unique_visit_budget WHERE day=?").get(expired).n,0);
  assert.equal((await onRequest({request:req({...view,action:"forget",consent:false}),env})).status,204);
  assert.equal(sql.prepare("SELECT count(*) n FROM unique_visit_daily WHERE visitor_hash=?").get(hash).n,0);
  assert.equal(sql.prepare("SELECT count(*) n FROM unique_visit_daily").get().n,1);
  assert.equal((await onRequest({request:req({...view,action:"forget",consent:false}),env})).status,204);
  assert.equal(sql.prepare("SELECT count FROM unique_visit_budget WHERE day=?").get(day).count,2);
});
test("atomic per-token and global caps, forgetting cannot refund global quota",async()=>{
  const {sql,env}=fixture();
  await Promise.all(Array.from({length:105},()=>onRequest({request:req(),env})));
  assert.equal(sql.prepare("SELECT count FROM unique_visit_daily").get().count,100);
  assert.equal(sql.prepare("SELECT count FROM unique_visit_budget").get().count,100);
  sql.prepare("UPDATE unique_visit_budget SET count=4999 WHERE day=?").run(day);
  await Promise.all(Array.from({length:10},()=>onRequest({request:req(other),env})));
  assert.equal(sql.prepare("SELECT count FROM unique_visit_budget").get().count,5000);
  assert.equal(sql.prepare("SELECT sum(count) n FROM unique_visit_daily").get().n,101);
  await onRequest({request:req({...other,action:"forget",consent:false}),env});
  await onRequest({request:req(other),env});
  assert.equal(sql.prepare("SELECT sum(count) n FROM unique_visit_daily").get().n,100);
  assert.equal(sql.prepare("SELECT count FROM unique_visit_budget").get().count,5000);
});
test("no public reads, cross-origin rejected, bounded JSON, no internal messages",async()=>{
  const {sql,env}=fixture();
  for(const method of ["GET","HEAD","OPTIONS","DELETE","PUT"]){
    const r=await onRequest({request:req(view,{method}),env});assert.equal(r.status,405);
    assert.equal(r.headers.get("Allow"),"POST");assert.equal(r.headers.get("Access-Control-Allow-Origin"),null);
  }
  for(const [r,status] of [
    [req(view,{headers:{Origin:"https://evil.example"}}),403],
    [req(view,{headers:{"Sec-Fetch-Site":"cross-site"}}),403],
    [req(view,{url:"https://preview.pages.dev/api/unique-visit"}),403],
    [req("{"),400],[req("x".repeat(257)),413],[req(view,{headers:{"Content-Length":"257"}}),413],
    [req(view,{headers:{"Content-Type":"text/plain"}}),415],[req({...view,consent:false}),400]
  ])assert.equal((await onRequest({request:r,env})).status,status);
  assert.equal((await onRequest({request:req(),env:{}})).status,503);
  assert.equal(sql.prepare("SELECT count(*) n FROM unique_visit_daily").get().n,0);
});
