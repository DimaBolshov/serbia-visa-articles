const PROD_ORIGIN = "https://visa-rus-serbia.pages.dev";
const MAX_BODY = 8192;
const MAX_REPORTS_PER_IP_DAY = 5;
const MAX_REPORTS_PER_DAY = 250;
const categories = new Set(["", "tourism", "business", "national", "nomad", "transit"]);
const types = new Set(["error", "outdated", "source", "other"]);
const keys = ["path", "hash", "category", "section", "type", "message", "source", "website", "consent"];
const anchor = /^[\p{L}\p{N}_-]*$/u;
const page = /^(?:\/|\/(?:[a-z0-9][a-z0-9_-]*\/)*[a-z0-9][a-z0-9_-]*(?:\.html|\/)?)$/;
const controls = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/u;
const likelyEmail = /[\w.+-]+@[\w.-]+\.[a-z]{2,}/i;

function plain(value, max, { multiline = false } = {}) {
  if (typeof value !== "string" || value.length > max || controls.test(value) || /[<>]/.test(value)) return null;
  if (!multiline && /[\n\r\t]/.test(value)) return null;
  return value.trim();
}

export function validatePayload(data) {
  if (!data || typeof data !== "object" || Array.isArray(data) ||
      Object.keys(data).length !== keys.length || !keys.every(k => Object.hasOwn(data,k))) return null;
  if (typeof data.website !== "string" || data.website.length > 200 || data.consent !== true) return null;
  const path = plain(data.path, 256), hash = plain(data.hash, 256), section = plain(data.section, 256);
  const message = plain(data.message, 2000, { multiline: true });
  const source = plain(data.source, 1000);
  if (!path || !page.test(path) || hash === null || section === null ||
      !anchor.test(hash) || !anchor.test(section) || !categories.has(data.category) ||
      !types.has(data.type) || !message || message.length < 10 || likelyEmail.test(message) || source === null) return null;
  let url = "";
  if (source) {
    try {
      const parsed = new URL(source);
      if (!source.startsWith("https://") || parsed.protocol !== "https:" || parsed.username || parsed.password ||
          !parsed.hostname.includes(".") || /^\d+(\.\d+){3}$/.test(parsed.hostname) ||
          /(?:^|\.)(?:localhost|local|internal|test|invalid)$/.test(parsed.hostname) ||
          [...parsed.searchParams.keys()].some(k => /^(?:token|access_token|auth|password|key|email|session|signature)$/i.test(k)) ||
          likelyEmail.test(decodeURIComponent(source)) || parsed.href.length > 1000) return null;
      url = parsed.href;
    } catch { return null; }
  }
  return {path, hash, section, category: data.category, type: data.type, message, source: url, honeypot: Boolean(data.website.trim())};
}

// Flags are hints for human review, not proof of spam or instructions to act.
export function reviewFlags(message) {
  const flags = [];
  if (/(?:ignore|disregard|override|forget)\s+(?:all\s+)?(?:previous|prior|system|above|instructions)|(?:system|developer)\s*(?:prompt|message)|prompt\s*injection|игнорируй|забудь.{0,25}инструкц|системн.{0,12}(?:промпт|инструкц)|выполни.{0,35}(?:команд|код)|(?:curl|sudo|rm -rf)\s/i.test(message)) flags.push("possible_prompt_injection");
  if ((message.match(/https?:\/\//gi)||[]).length >= 3 || /(.)\1{15,}/u.test(message) || /(?:casino|крипто\s*казино|заработок\s*без\s*вложений)/i.test(message)) flags.push("possible_spam");
  return flags.join(",");
}

function reply(status, error, extra={}) {
  return new Response(JSON.stringify(error ? {ok:false,error} : {ok:true}), {
    status, headers: {"Content-Type":"application/json; charset=utf-8", "Cache-Control":"no-store", "X-Content-Type-Options":"nosniff", ...extra}
  });
}
async function bodyJSON(request) {
  if (!request.body) return null;
  const length = request.headers.get("Content-Length");
  if (length && (!/^\d+$/.test(length) || Number(length) > MAX_BODY)) throw new RangeError("body");
  const reader = request.body.getReader();
  const bytes = new Uint8Array(MAX_BODY);
  let n=0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (n + value.byteLength > MAX_BODY) { await reader.cancel(); throw new RangeError("body"); }
      bytes.set(value,n);
      n += value.byteLength;
    }
  } finally { reader.releaseLock(); }
  return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes.subarray(0,n)));
}

export async function rateKey(secret, day, ip) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), {name:"HMAC",hash:"SHA-256"}, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(day+"\n"+ip));
  return Array.from(new Uint8Array(mac), n=>n.toString(16).padStart(2,"0")).join("");
}
const TAKE = `INSERT INTO feedback_rate(day, bucket, count) VALUES (?, ?, 1)
ON CONFLICT(day, bucket) DO UPDATE SET count = count + 1 WHERE count < ?`;
async function take(db, day, bucket, limit) {
  const result = await db.prepare(TAKE).bind(day,bucket,limit).run();
  if (!result.success || !Number.isInteger(result.meta?.changes)) throw new Error("rate unavailable");
  return result.meta.changes === 1;
}

export async function onRequest({request, env}) {
  if (request.method !== "POST") return reply(405,"method",{Allow:"POST"});
  // Strict production origin. A separate preview/local DB may be used only with
  // an explicitly configured exact origin (including scheme and optional port).
  const allowedOrigin = env.FEEDBACK_ORIGIN || PROD_ORIGIN;
  if (request.headers.get("Origin") !== allowedOrigin || new URL(request.url).origin !== allowedOrigin ||
      !["same-origin",null].includes(request.headers.get("Sec-Fetch-Site"))) return reply(403,"origin");
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get("Content-Type") || "")) return reply(415,"content_type");
  const ip = request.headers.get("CF-Connecting-IP");
  if (!env.FEEDBACK_DB || typeof env.FEEDBACK_RATE_SECRET !== "string" || env.FEEDBACK_RATE_SECRET.length < 32 ||
      !ip || ip.length > 64 || !/^[0-9a-f:.]+$/i.test(ip)) return reply(503,"unavailable");
  let data;
  try { data = validatePayload(await bodyJSON(request)); }
  catch (e) { return reply(e instanceof RangeError ? 413 : 400,"invalid"); }
  if (!data) return reply(400,"invalid");
  if (data.honeypot) return reply(202);
  const now = new Date(), day = now.toISOString().slice(0,10);
  const wait = String(Math.max(1, Math.ceil((Date.parse(day+"T00:00:00Z")+86400000-now.getTime())/1000)));
  try {
    const hash = await rateKey(env.FEEDBACK_RATE_SECRET, day, ip);
    const db = env.FEEDBACK_DB;
    // Single conditional UPSERT for each bucket: no read-before-write race.
    // Rotate daily by HMAC input, prune expired keys. No IP or rate key in reports.
    await db.prepare("DELETE FROM feedback_rate WHERE day < ?").bind(day).run();
    if (!await take(db,day,hash,MAX_REPORTS_PER_IP_DAY) ||
        !await take(db,day,"global",MAX_REPORTS_PER_DAY)) return reply(429,"rate_limit",{"Retry-After":wait});
    const result = await db.prepare(`INSERT INTO feedback_reports
      (id, submitted_at, page_path, page_hash, visa_category, section_id, report_type, message, source_url, flags)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(crypto.randomUUID(),now.toISOString(),data.path,data.hash,data.category,data.section,data.type,data.message,data.source,reviewFlags(data.message)).run();
    if (!result.success || result.meta?.changes !== 1) throw new Error("insert failed");
    return reply(202);
  } catch {
    // Never expose payloads or D1 error messages to clients or application logs.
    return reply(503,"unavailable");
  }
}
