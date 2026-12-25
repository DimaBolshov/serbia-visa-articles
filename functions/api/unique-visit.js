// Opt-in pseudonymous browser analytics, separate from anonymous pageviews.
const DEFAULT_ORIGIN="https://visa-rus-serbia.pages.dev";
const MAX_BODY=256;
const fields=["action","token","consent"];
export function validateUnique(data){
  if(!data||typeof data!=="object"||Array.isArray(data)||
     Object.keys(data).length!==fields.length||!fields.every(k=>Object.hasOwn(data,k)))return null;
  if(typeof data.token!=="string"||!/^[0-9a-f]{32}$/.test(data.token))return null;
  if(data.action==="view"&&data.consent===true)return {action:data.action,token:data.token};
  if(data.action==="forget"&&data.consent===false)return {action:data.action,token:data.token};
  return null;
}
export async function visitorHash(secret, token){
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const mac=await crypto.subtle.sign("HMAC",key,new TextEncoder().encode("unique-visit-v1\n"+token));
  return Array.from(new Uint8Array(mac),n=>n.toString(16).padStart(2,"0")).join("");
}
function empty(status,extras={}){
  return new Response(null,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff",...extras}});
}
async function readBody(request){
  const len=request.headers.get("Content-Length");
  if(len&&(!/^\d+$/.test(len)||Number(len)>MAX_BODY))throw new RangeError();
  if(!request.body)return null;
  const rd=request.body.getReader(), bytes=new Uint8Array(MAX_BODY);let n=0;
  try{while(true){const {done,value}=await rd.read();if(done)break;if(n+value.byteLength>MAX_BODY){await rd.cancel();throw new RangeError();}bytes.set(value,n);n+=value.byteLength;}}
  finally{rd.releaseLock();}
  return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes.subarray(0,n)));
}
const INCREMENT=`INSERT INTO unique_visit_daily(day,visitor_hash,count) VALUES(?,?,1)
ON CONFLICT(day,visitor_hash) DO UPDATE SET count=count+1`;
export async function onRequest({request,env}){
  if(request.method!=="POST")return empty(405,{Allow:"POST"});
  const origin=env.FEEDBACK_ORIGIN||DEFAULT_ORIGIN;
  if(request.headers.get("Origin")!==origin||new URL(request.url).origin!==origin||!["same-origin",null].includes(request.headers.get("Sec-Fetch-Site")))return empty(403);
  if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get("Content-Type")||""))return empty(415);
  if(!env.FEEDBACK_DB||typeof env.FEEDBACK_RATE_SECRET!=="string"||env.FEEDBACK_RATE_SECRET.length<32)return empty(503);
  let data;
  try{data=validateUnique(await readBody(request));}
  catch(e){return empty(e instanceof RangeError?413:400);}
  if(!data)return empty(400);
  const db=env.FEEDBACK_DB;
  try{
    const now=new Date(),day=now.toISOString().slice(0,10),cutoff=new Date(now.getTime()-29*86400000).toISOString().slice(0,10);
    const hash=await visitorHash(env.FEEDBACK_RATE_SECRET,data.token);
    const pruneDaily=db.prepare("DELETE FROM unique_visit_daily WHERE day < ?").bind(cutoff);
    const pruneBudget=db.prepare("DELETE FROM unique_visit_budget WHERE day < ?").bind(cutoff);
    const operation=data.action==="forget"
      ? db.prepare("DELETE FROM unique_visit_daily WHERE visitor_hash = ?").bind(hash)
      : db.prepare(INCREMENT).bind(day,hash);
    // Atomic D1 batch. SQLite trigger independently enforces global and per-token
    // quota on UPSERT; revocation does not refund the aggregate budget.
    const results=await db.batch([pruneDaily,pruneBudget,operation]);
    if(results.some(r=>!r.success))return empty(503);
    // No existence/count signal (including for forget or an exhausted quota).
    return empty(204);
  }catch{return empty(503);}
}
