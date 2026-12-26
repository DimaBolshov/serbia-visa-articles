import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { onRequest, normalizePath } from "../functions/api/pageview.js";
const origin="https://visa-rus-serbia.pages.dev";
function fixture(){
  const sql=new DatabaseSync(":memory:");
  for (const f of ["feedback.sql","pageviews.sql"])sql.exec(readFileSync(new URL("../migrations/"+f,import.meta.url),"utf8"));
  return {sql,env:{FEEDBACK_DB:{prepare(query){return {bind(...args){return {async run(){
    const r=sql.prepare(query).run(...args);return {success:true,meta:{changes:Number(r.changes)}};
  }}}};}}}};
}
function req(body={path:"/articles/italy-tourist-visa-russians-serbia.html"},{method="POST",headers={}}={}){
  const opt={method,headers:{Origin:origin,"Content-Type":"application/json",...headers}};
  if(!["GET","HEAD"].includes(method))opt.body=typeof body==="string"?body:JSON.stringify(body);
  return new Request(origin+"/api/pageview",opt);
}
test("normalize known pathname shape without identifiers or arbitrary URLs",()=>{
  assert.equal(normalizePath("/"),"/");
  assert.equal(normalizePath("/index.html"),"/");
  assert.equal(normalizePath("/providers.html"),"/providers");
  assert.equal(normalizePath("/providers/"),"/providers");
  for (const p of ["/news","/news/","/news.html"]) assert.equal(normalizePath(p),"/news");
  assert.equal(normalizePath("/news?token=1"),null);
  assert.equal(normalizePath("/articles/italy-tourist-visa-russians-serbia.html"),"/articles/italy-tourist-visa-russians-serbia");
  for (const p of ["https://example.org","//evil.example","/articles/a?secret=1","/articles/a#x","/articles/../x","/api/feedback","/articles/%F0","/articles/a b","/articles/a/b",null]) assert.equal(normalizePath(p),null);
});
test("aggregate only day/path/count, no access to feedback",async()=>{
  const {sql,env}=fixture();
  for(let i=0;i<3;i++)assert.equal((await onRequest({request:req(),env})).status,204);
  assert.equal((await onRequest({request:req({path:"/articles/italy-tourist-visa-russians-serbia"}),env})).status,204);
  const data=sql.prepare("SELECT * FROM page_views").all();
  assert.equal(data.length,1);assert.equal(data[0].count,4);
  assert.deepEqual(Object.keys(data[0]).sort(),["count","day","page_path"]);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM feedback_rate").get().n,0);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM feedback_reports").get().n,0);
});
test("budget atomic and independent; public reads denied; malformed body rejected",async()=>{
  const {sql,env}=fixture();
  const day=new Date().toISOString().slice(0,10);
  sql.prepare("INSERT INTO page_views VALUES(?,?,?)").run(day,"/",4999);
  await Promise.all(Array.from({length:10},()=>onRequest({request:req({path:"/articles/italy-visa"}),env})));
  assert.equal(sql.prepare("SELECT sum(count) AS n FROM page_views").get().n,5000);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM feedback_rate").get().n,0);
  assert.equal((await onRequest({request:req({}, {method:"GET"}),env})).status,405);
  assert.equal((await onRequest({request:req({path:"/"},{headers:{Origin:"https://evil.example"}}),env})).status,403);
  assert.equal((await onRequest({request:req({path:"/",visitor:"abc"}),env})).status,400);
  assert.equal((await onRequest({request:req("x".repeat(513)),env})).status,413);
});
