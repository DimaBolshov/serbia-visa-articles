import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { onRequest } from '../functions/api/provider-notifications.js';
const secret='ab'.repeat(32), id='00000000-1111-2222-3333-444444444444';
const path='https://visa-rus-serbia.pages.dev/api/provider-notifications';
function fixture(){
 const sqlite=new DatabaseSync(':memory:');
 sqlite.exec(readFileSync(new URL('../migrations/providers.sql',import.meta.url),'utf8'));
 sqlite.prepare('INSERT INTO provider_applications(id,submitted_at,activity,name,city,country,languages,description,public_email,public_phone,public_url,private_email,processing_consent_at,publication_consent_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id,'2026-12-25','translator','Test only','Belgrade','Serbia','Russian','Synthetic description','public@example.com','','','private@example.com','2026-12-25','2026-12-25');
 const db={prepare(sql){const statement=sqlite.prepare(sql);return {
  bind(...args){return {run:async()=>({success:true,meta:statement.run(...args)})}},
  all:async()=>({success:true,results:statement.all()})
 }}};
 return {sqlite,env:{FEEDBACK_DB:db,PROVIDER_NOTIFY_HASH:createHash('sha256').update(secret).digest('hex')}};
}
async function req(env,payload,{token=secret,url=path,method='POST',origin=false}={}){
 const headers={'Content-Type':'application/json'};
 if(token!==null)headers.Authorization='Bearer '+token;
 if(origin)headers.Origin='https://visa-rus-serbia.pages.dev';
 return onRequest({env,request:new Request(url,{method,headers,body:method==='POST'?JSON.stringify(payload):undefined})});
}
test('private endpoint rejects all unauthenticated browser and preview access',async()=>{
 const {env}=fixture();
 for(const options of [{token:null},{token:'ab'.repeat(31)+'ac'},{method:'GET'},{origin:true},{url:'https://preview.pages.dev/api/provider-notifications'}])assert.equal((await req(env,{action:'list'},options)).status,404);
 assert.equal((await req({...env,PROVIDER_NOTIFY_HASH:undefined},{action:'list'})).status,404);
});
test('authorized list returns pending row without publishing and sent ack is idempotent',async()=>{
 const {env,sqlite}=fixture();
 let response=await req(env,{action:'list'});assert.equal(response.status,200);assert.equal(response.headers.get('Cache-Control'),'no-store, private');
 assert.equal((await response.json()).applications[0].private_email,'private@example.com');
 await req(env,{action:'sent',id});await req(env,{action:'sent',id});
 assert.equal(sqlite.prepare('SELECT notification_state FROM provider_applications WHERE id=?').get(id).notification_state,'sent');
 assert.deepEqual((await (await req(env,{action:'list'})).json()).applications,[]);
});
test('rejects excess fields, oversized body, arbitrary SQL and malformed UUID',async()=>{
 const {env}=fixture();
 for(const body of [{action:'list',sql:'SELECT *'},{action:'sent',id:"x' OR 1=1"},{action:'list',x:'a'.repeat(1000)},['list']])assert.equal((await req(env,body)).status,400);
});
