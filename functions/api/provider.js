import { reviewFlags } from "./feedback.js";

const ORIGIN="https://visa-rus-serbia.pages.dev";
const fields=["activity","name","city","country","languages","description","publicEmail","publicPhone","publicUrl","privateEmail","processingConsent","publicationConsent","website"];
const activities=new Set(["translator","lawyer","visa_consultant","other"]);
const controls=/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/u;
const email=/^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?)+$/i;
function plain(v,min,max,multiline=false) {
  if(typeof v!=="string"||v.length>max||controls.test(v)||/[<>]/.test(v)||(!multiline&&/[\r\n\t]/.test(v)))return null;
  v=v.trim();
  return v.length>=min?v:null;
}
function validEmail(v,required=false){
  if(!v)return !required;
  return email.test(v)&&v.split("@")[0].length<=64&&!v.startsWith(".")&&!v.includes("..")&&!v.split("@")[0].endsWith(".");
}
function safeUrl(v){
  if(!v)return "";
  try{
    const u=new URL(v);
    const decoded=decodeURIComponent(v);
    if(controls.test(decoded)||/[<>\r\n\t]/.test(decoded))return null;
    if(/[\\\s]/.test(v)||!v.startsWith("https://")||u.protocol!=="https:"||u.username||u.password||u.port||
       !u.hostname.includes(".")||/^\d+(\.\d+){3}$/.test(u.hostname)||
       /(?:^|\.)(?:localhost|local|internal|test|invalid)$/.test(u.hostname)||
       u.search||u.hash||u.href.length>500)return null;
    return u.href;
  }catch{return null;}
}

export function validateProvider(data) {
  if(!data||typeof data!=="object"||Array.isArray(data)||Object.keys(data).length!==fields.length||!fields.every(k=>Object.hasOwn(data,k)))return null;
  if(!activities.has(data.activity)||data.processingConsent!==true||data.publicationConsent!==true)return null;
  const name=plain(data.name,2,120),city=plain(data.city,2,80),country=plain(data.country,2,80),languages=plain(data.languages,2,160);
  const description=plain(data.description,10,1200,true),publicEmail=plain(data.publicEmail,0,254),publicPhone=plain(data.publicPhone,0,32);
  const publicUrlRaw=plain(data.publicUrl,0,500),privateEmail=plain(data.privateEmail,3,254),trap=plain(data.website,0,200);
  if([name,city,country,languages,description,publicEmail,publicPhone,publicUrlRaw,privateEmail,trap].includes(null))return null;
  if(!validEmail(publicEmail)||!validEmail(privateEmail,true))return null;
  if(publicPhone&&(!/^\+[1-9][0-9 ()-]*$/.test(publicPhone)||publicPhone.replace(/\D/g,"").length<7||publicPhone.replace(/\D/g,"").length>15))return null;
  const publicUrl=safeUrl(publicUrlRaw);
  if(publicUrl===null||!(publicEmail||publicPhone||publicUrl))return null;
  return {activity:data.activity,name,city,country,languages,description,publicEmail,publicPhone,publicUrl,privateEmail,honeypot:!!trap};
}
function response(status,error,extras={}){
  return new Response(JSON.stringify(error?{ok:false,error}:{ok:true}),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff",...extras}});
}
async function readJSON(request){
  const max=12288, len=request.headers.get("Content-Length");
  if(len&&(!/^\d+$/.test(len)||Number(len)>max))throw new RangeError();
  if(!request.body)return null;
  const rd=request.body.getReader(), bytes=new Uint8Array(max);let n=0;
  try{while(true){const {done,value}=await rd.read();if(done)break;if(n+value.byteLength>max){await rd.cancel();throw new RangeError();}bytes.set(value,n);n+=value.byteLength;}}
  finally{rd.releaseLock();}
  return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes.subarray(0,n)));
}
export async function providerRateKey(secret,day,ip){
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const mac=await crypto.subtle.sign("HMAC",key,new TextEncoder().encode("provider\n"+day+"\n"+ip));
  return Array.from(new Uint8Array(mac),n=>n.toString(16).padStart(2,"0")).join("");
}
const TAKE=`INSERT INTO provider_rate(day,bucket,count) VALUES(?,?,1)
ON CONFLICT(day,bucket) DO UPDATE SET count=count+1 WHERE count < ?`;
async function take(db,day,bucket,limit){
  const r=await db.prepare(TAKE).bind(day,bucket,limit).run();
  if(!r.success||!Number.isInteger(r.meta?.changes))throw new Error("rate failed");
  return r.meta.changes===1;
}
export async function onRequest({request,env}){
  if(request.method!=="POST")return response(405,"method",{Allow:"POST"});
  const allowed=env.FEEDBACK_ORIGIN||ORIGIN;
  if(request.headers.get("Origin")!==allowed||new URL(request.url).origin!==allowed||!["same-origin",null].includes(request.headers.get("Sec-Fetch-Site")))return response(403,"origin");
  if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get("Content-Type")||""))return response(415,"content_type");
  const ip=request.headers.get("CF-Connecting-IP");
  if(!env.FEEDBACK_DB||typeof env.FEEDBACK_RATE_SECRET!=="string"||env.FEEDBACK_RATE_SECRET.length<32||!ip||ip.length>64||!/^[0-9a-f:.]+$/i.test(ip))return response(503,"unavailable");
  let data;
  try{data=validateProvider(await readJSON(request));}
  catch(e){return response(e instanceof RangeError?413:400,"invalid");}
  if(!data)return response(400,"invalid");
  if(data.honeypot)return response(202);
  const now=new Date(),stamp=now.toISOString(),day=stamp.slice(0,10),db=env.FEEDBACK_DB;
  try{
    const key=await providerRateKey(env.FEEDBACK_RATE_SECRET,day,ip);
    await db.prepare("DELETE FROM provider_rate WHERE day < ?").bind(day).run();
    if(!await take(db,day,key,2)||!await take(db,day,"global",40)){
      const wait=String(Math.max(1,Math.ceil((Date.parse(day+"T00:00:00Z")+86400000-now.getTime())/1000)));
      return response(429,"rate_limit",{"Retry-After":wait});
    }
    const flags=reviewFlags([data.name,data.city,data.country,data.languages,data.description,data.publicEmail,data.publicPhone,data.publicUrl,data.privateEmail].join("\n"));
    const r=await db.prepare(`INSERT INTO provider_applications
      (id,submitted_at,activity,name,city,country,languages,description,public_email,public_phone,public_url,private_email,processing_consent_at,publication_consent_at,flags)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(crypto.randomUUID(),stamp,data.activity,data.name,data.city,data.country,data.languages,data.description,data.publicEmail,data.publicPhone,data.publicUrl,data.privateEmail,stamp,stamp,flags).run();
    if(!r.success||r.meta?.changes!==1)throw new Error("insert failed");
    // No delivery, publication, URL fetching, or external calls. Staff notification pending.
    return response(202);
  }catch{return response(503,"unavailable");}
}
