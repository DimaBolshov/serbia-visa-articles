// Private authenticated outbox for one owner-controlled mail relay.
// No credentials in client assets, no CORS, no arbitrary queries or applicant-supplied destinations.
const ORIGIN = "https://visa-rus-serbia.pages.dev";
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
function reply(status, data) {
  return new Response(JSON.stringify(data), {status,headers:{
    "Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store, private",
    "X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"
  }});
}
async function authorized(header, expectedHash) {
  if (typeof expectedHash !== "string" || !/^[a-f0-9]{64}$/.test(expectedHash) || typeof header !== "string" || !/^Bearer [a-f0-9]{64}$/.test(header)) return false;
  const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(header.slice(7)));
  const supplied=Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,"0")).join("");
  let difference=0;
  for(let i=0;i<64;i++) difference |= supplied.charCodeAt(i)^expectedHash.charCodeAt(i);
  return difference===0;
}
async function readBody(req) {
  if(!req.body || !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers.get("Content-Type")||"")) return null;
  const len=req.headers.get("Content-Length");
  if(len&&(!/^\d+$/.test(len)||Number(len)>512)) return null;
  const reader=req.body.getReader(), bytes=new Uint8Array(512);
  let n=0;
  try {
    for(;;) {
      const {done,value}=await reader.read(); if(done) break;
      if(n+value.length>512){await reader.cancel();return null;}
      bytes.set(value,n);n+=value.length;
    }
    return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes.subarray(0,n)));
  } catch {return null;} finally {reader.releaseLock();}
}
export async function onRequest({request,env}) {
  if(request.method!=="POST" || new URL(request.url).origin!==ORIGIN ||
      request.headers.has("Origin") || !(await authorized(request.headers.get("Authorization"),env.PROVIDER_NOTIFY_HASH))) return reply(404,{ok:false});
  if(!env.FEEDBACK_DB) return reply(503,{ok:false});
  const body=await readBody(request);
  if(!body || typeof body!=="object" || Array.isArray(body)) return reply(400,{ok:false});
  try {
    const db=env.FEEDBACK_DB;
    if(body.action==="list" && Object.keys(body).length===1) {
      const result=await db.prepare(`SELECT id,submitted_at,activity,name,city,country,languages,description,
        public_email,public_phone,public_url,private_email,flags FROM provider_applications
        WHERE notification_state='pending' AND review_status='new' ORDER BY submitted_at,id LIMIT 10`).all();
      if(!result.success || !Array.isArray(result.results)) return reply(503,{ok:false});
      return reply(200,{ok:true,applications:result.results});
    }
    if(body.action==="sent" && Object.keys(body).length===2 && typeof body.id==="string" && UUID.test(body.id)) {
      const result=await db.prepare("UPDATE provider_applications SET notification_state='sent',notification_attempted_at=? WHERE id=? AND notification_state='pending'").bind(new Date().toISOString(),body.id).run();
      if(!result.success) return reply(503,{ok:false});
      return reply(200,{ok:true});
    }
    return reply(400,{ok:false});
  } catch {return reply(503,{ok:false});}
}
