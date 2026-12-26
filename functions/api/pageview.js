// Anonymous aggregate, not a unique-visitor metric. No IP, UA, referrer,
// query/hash, cookie, identifier or event-level data is read or retained.
const defaultOrigin = "https://visa-rus-serbia.pages.dev";
const dailyLimit = 5000;

export function normalizePath(path) {
  if (typeof path !== "string" || path.length > 180) return null;
  if (path === "/" || path === "/index.html") return "/";
  if (["/providers","/providers/","/providers.html"].includes(path)) return "/providers";
  if (["/news","/news/","/news.html"].includes(path)) return "/news";
  if (!/^\/articles\/[a-z0-9]+(?:-[a-z0-9]+)*(?:\.html|\/)?$/.test(path)) return null;
  return path.replace(/(?:\.html|\/)$/,"");
}

const INCREMENT = `INSERT INTO page_views(day, page_path, count)
SELECT ?, ?, 1 WHERE (SELECT coalesce(sum(count),0) FROM page_views WHERE day=?) < ?
ON CONFLICT(day,page_path) DO UPDATE SET count=count+1`;
function empty(status, headers={}) {
  return new Response(null,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff",...headers}});
}

export async function onRequest({request,env}) {
  if (request.method !== "POST") return empty(405,{Allow:"POST"});
  const origin=env.FEEDBACK_ORIGIN || defaultOrigin;
  if (request.headers.get("Origin") !== origin || new URL(request.url).origin !== origin ||
      !["same-origin",null].includes(request.headers.get("Sec-Fetch-Site"))) return empty(403);
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get("Content-Type")||"")) return empty(415);
  if (!env.FEEDBACK_DB) return empty(503);
  const len=request.headers.get("Content-Length");
  if (len && (!/^\d+$/.test(len)||Number(len)>512)) return empty(413);
  if (!request.body) return empty(400);
  let data;
  try {
    const reader=request.body.getReader(), bytes=new Uint8Array(512);
    let n=0;
    try {
      while(true) {
        const {done,value}=await reader.read();
        if(done)break;
        if(n+value.byteLength>512){await reader.cancel();return empty(413);}
        bytes.set(value,n); n+=value.byteLength;
      }
    } finally {reader.releaseLock();}
    data=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes.subarray(0,n)));
  } catch {return empty(400);}
  if(!data||typeof data!=="object"||Array.isArray(data)||Object.keys(data).length!==1||!Object.hasOwn(data,"path"))return empty(400);
  const path=normalizePath(data.path);
  if(!path)return empty(400);
  try {
    const day=new Date().toISOString().slice(0,10);
    // Conditional aggregate increment is atomic; exhausted budget silently
    // drops new views without affecting feedback's independent rate buckets.
    const r=await env.FEEDBACK_DB.prepare(INCREMENT).bind(day,path,day,dailyLimit).run();
    if(!r.success)return empty(503);
    return empty(204);
  } catch {return empty(503);}
}
