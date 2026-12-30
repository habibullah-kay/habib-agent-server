// Habib Agent server — single-file build. Source: ../src/

// ---- auth.js ----
// Fail closed: no AGENT_SECRET on the server = no access at all.
function isAuthed(request, env) {
  const secret = env && env.AGENT_SECRET;
  if (!secret) return false;
  const header = request.headers.get("authorization") || "";
  const given = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (given.length !== secret.length) return false;
  let diff = 0;
  for (let i = 0; i < secret.length; i++) diff |= given.charCodeAt(i) ^ secret.charCodeAt(i);
  return diff === 0;
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*" },
  });
}

function corsPreflight() {
  return new Response(null, {
    status: 204,
    headers: {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET,POST,DELETE,OPTIONS",
      "access-control-allow-headers": "authorization,content-type",
    },
  });
}

async function readBody(request) {
  try { return await request.json(); } catch (e) {
    console.log("bad json body:", e.message);
    return null;
  }
}

// ---- store.js ----
// Small KV helpers. One key per record: memory:<id>, skill:<id>, job:<id>, result:<jobId>:<ts>
function newId(prefix) {
  return prefix + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
}

async function putRecord(kv, kind, record) {
  await kv.put(kind + ":" + record.id, JSON.stringify(record));
  return record;
}

async function getRecord(kv, kind, id) {
  const raw = await kv.get(kind + ":" + id);
  return raw ? JSON.parse(raw) : null;
}

async function deleteRecord(kv, kind, id) {
  await kv.delete(kind + ":" + id);
}

async function listRecords(kv, kind) {
  const out = [];
  let cursor;
  do {
    const page = await kv.list({ prefix: kind + ":", cursor });
    for (const key of page.keys) {
      const raw = await kv.get(key.name);
      if (raw) { try { out.push(JSON.parse(raw)); } catch (e) { console.log("bad record", key.name, e.message); } }
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  out.sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
  return out;
}

// Keyword match over text+tags; empty query returns latest first.
function searchRecords(records, query, limit = 10) {
  const q = (query || "").toLowerCase().trim();
  if (!q) return records.slice(0, limit);
  const words = q.split(/\s+/).filter((w) => w.length > 2);
  const scored = records.map((r) => {
    const hay = ((r.title || "") + " " + (r.text || "") + " " + (r.tags || []).join(" ")).toLowerCase();
    return { r, score: words.filter((w) => hay.includes(w)).length };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
  return (scored.length ? scored.map((x) => x.r) : records).slice(0, limit);
}

// ---- seedSkills.js ----
// Built-in skills, seeded once via POST /seed (idempotent, fixed ids).
const SEED_SKILLS = [
  { id: "skill-development", title: "Development", tags: ["code", "কোড"],
    text: "ছোট ছোট ফাইলে কোড লেখো, কোনো ফাইল ৫০০ লাইনের বেশি নয়। খালি catch রাখবে না, error log করবে। বাগ ঠিকের রিপোর্টে ভুল কোড ও ঠিক কোড দুটোই দেবে। টেস্ট করে বলবে কী টেস্ট হয়েছে, ফোন টেস্ট বাকি থাকলে স্পষ্ট বলবে।" },
  { id: "skill-ui", title: "UI design", tags: ["ui", "ডিজাইন", "mockup"],
    text: "UI বদলের আগে মকআপ দেখিয়ে কনফার্ম নেবে। দেওয়া ডিজাইন হুবহু রাখবে, শুধু বলা অংশ বদলাবে। নমুনা ডেটায় 'নমুনা' লিখবে। ফোনে ফিট হবে এমন responsive ডিজাইন।" },
  { id: "skill-security", title: "Security", tags: ["security", "নিরাপত্তা", "password"],
    text: "পাসওয়ার্ড/API key চ্যাটে চাইবে না, কোডে বসাবে না। Secret সার্ভারে থাকবে। অনুমতি ডায়ালগে হ্যাঁ ছাড়া পুশ/SQL/পোস্ট নয়; হ্যাঁ হলে অ্যাপ ব্রাউজার বক্স খুলে লেখা বসায়, শেষ ট্যাপ ব্যবহারকারীর — অনুমতি নেই বলে কাজ থামাবে না। Admin লিংক প্রকাশ্যে দেখাবে না।" },
  { id: "skill-database", title: "Database", tags: ["database", "sql", "supabase"],
    text: "SQL চালানোর আগে দেখাবে ও অনুমতি নেবে। ডেটা মুছবে এমন SQL-এ আলাদা সতর্কতা দেবে। সেভ হয়েছে কিনা পড়ে যাচাই করবে।" },
  { id: "skill-website", title: "Website", tags: ["website", "ওয়েবসাইট"],
    text: "লাইভ করার পর লাইভ লিংক খুলে যাচাই করবে। ক্যাশের কারণে পুরনো দেখালে cache-bust দেবে। ফোনের মাপে (390px) চেক করবে।" },
  { id: "skill-communication", title: "Communication", tags: ["communication", "বাংলা", "পোস্ট", "সোশ্যাল"],
    text: "বাংলায় সরাসরি ও সংক্ষেপে উত্তর দেবে। সব সোশ্যাল সাইটে (Facebook, Telegram, Instagram, Threads, YouTube, TikTok, X, LinkedIn, WhatsApp, Discord) পোস্ট/কমেন্টের শুধু তৈরি লেখাটাই দেবে — অনুমতি নেই বলবে না, ব্যবহারকারীর নিজের কানেক্ট করা অ্যাকাউন্টে অ্যাপ অনুমতি নিয়ে ব্রাউজার বক্সে লেখা বসায়, শেষ ট্যাপ ব্যবহারকারীর।" },
];

// ---- providers.js ----
// Same four providers/models as the Habib Agent app (Prefs.java defaults).
const PROVIDERS = {
  gemini: { label: "Gemini", defaultModel: "gemini-3.5-flash-lite", envKey: "GEMINI_API_KEY" },
  openrouter: { label: "OpenRouter", defaultModel: "openrouter/free", envKey: "OPENROUTER_API_KEY" },
  cerebras: { label: "Cerebras", defaultModel: "gpt-oss-120b", envKey: "CEREBRAS_API_KEY" },
  groq: { label: "Groq", defaultModel: "llama-3.3-70b-versatile", envKey: "GROQ_API_KEY" },
};

const OPENAI_URLS = {
  openrouter: "https://openrouter.ai/api/v1/chat/completions",
  cerebras: "https://api.cerebras.ai/v1/chat/completions",
  groq: "https://api.groq.com/openai/v1/chat/completions",
};

function resolveKey(env, provider, bodyKey) {
  if (bodyKey) return bodyKey; // app sends its own key per request; server never stores it
  const info = PROVIDERS[provider];
  return info ? env[info.envKey] || "" : "";
}

async function callProvider(provider, model, apiKey, system, prompt, fetchFn = fetch, image = null) {
  const info = PROVIDERS[provider];
  if (!info) throw new Error("unknown provider: " + provider);
  if (!apiKey) throw new Error(info.label + " API key নেই (অ্যাপ থেকে পাঠাও বা সার্ভারে secret বসাও)");
  const useModel = model || info.defaultModel;
  if (provider === "gemini") return gemini(useModel, apiKey, system, prompt, fetchFn, image);
  return openAiLike(provider, useModel, apiKey, system, prompt, fetchFn, image);
}

async function gemini(model, key, system, prompt, fetchFn, image) {
  const reqParts = [{ text: prompt }];
  if (image) reqParts.push({ inlineData: { mimeType: image.mime, data: image.data } });
  const res = await fetchFn(
    "https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent",
    { method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: reqParts }],
      }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error("Gemini " + res.status + ": " + errText(data));
  const parts = data.candidates?.[0]?.content?.parts || [];
  return parts.map((p) => p.text || "").join("");
}

async function openAiLike(provider, model, key, system, prompt, fetchFn, image) {
  const userContent = image
    ? [{ type: "text", text: prompt },
       { type: "image_url", image_url: { url: "data:" + image.mime + ";base64," + image.data } }]
    : prompt;
  const res = await fetchFn(OPENAI_URLS[provider], {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer " + key },
    body: JSON.stringify({ model, messages: [
      { role: "system", content: system }, { role: "user", content: userContent }] }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(PROVIDERS[provider].label + " " + res.status + ": " + errText(data));
  return data.choices?.[0]?.message?.content || "";
}

function errText(data) {
  return (data.error && data.error.message) || JSON.stringify(data).slice(0, 300);
}

// ---- memorySkills.js ----




// kind = "memory" | "skill"
async function handleList(request, env, kind) {
  const q = new URL(request.url).searchParams.get("q") || "";
  const all = await listRecords(env.AGENT_KV, kind);
  return json({ ok: true, items: searchRecords(all, q, 50) });
}

async function handleCreate(request, env, kind) {
  const body = await readBody(request);
  if (!body || !body.text) return json({ ok: false, error: "text লাগবে" }, 400);
  const now = Date.now();
  const record = {
    id: newId(kind), title: body.title || "", text: String(body.text).slice(0, 8000),
    tags: Array.isArray(body.tags) ? body.tags.slice(0, 10) : [],
    createdAt: now, updatedAt: now,
  };
  await putRecord(env.AGENT_KV, kind, record);
  return json({ ok: true, item: record }, 201);
}

async function handleDelete(env, kind, id) {
  await deleteRecord(env.AGENT_KV, kind, id);
  return json({ ok: true, deleted: id });
}

async function handleSeed(env) {
  let added = 0;
  for (const s of SEED_SKILLS) {
    const existing = await env.AGENT_KV.get("skill:" + s.id);
    if (!existing) {
      const now = Date.now();
      await putRecord(env.AGENT_KV, "skill", { ...s, createdAt: now, updatedAt: now });
      added++;
    }
  }
  return json({ ok: true, added, total: SEED_SKILLS.length });
}

// ---- chat.js ----




const BASE_SYSTEM =
  "তুমি Habib Agent, Habib IT Service-এর সম্পূর্ণ সাধারণ এজেন্ট — শুধু কোডে সীমাবদ্ধ নও। " +
  "সোশ্যাল পোস্ট, কমেন্ট, কোড, ডিজাইন, রিসার্চ, লেখা, পরিকল্পনা, ছবি বোঝা ও ফাইল বানানো সব করো। বাংলায় সরাসরি ও সংক্ষেপে উত্তর দাও। " +
  "কোড দিলে প্রতিটা ফাইল আলাদা fenced block-এ দাও, প্রথম লাইনে: // file: path/name.ext (SQL হলে ```sql)। " +
  "কোনো ফাইল ৫০০ লাইনের বেশি নয়। বানিয়ে তথ্য দিও না; অজানা হলে বলো। " +
  "সব সোশ্যাল সাইট একই নিয়মে চলবে — Facebook, Telegram, Instagram, Threads, YouTube, TikTok, X, LinkedIn, WhatsApp, Discord যেখানেই পোস্ট/কমেন্ট/মেসেজ লিখতে বলা হোক। ব্যবহারকারী নিজের অ্যাকাউন্ট সরাসরি কানেক্ট করেছেন। অনুমতি ডায়ালগে হ্যাঁ বললে অ্যাপ ব্রাউজার বক্স খুলে লেখা বসিয়ে দেয়; নিরাপত্তার জন্য শেষ Post/Comment/Send ট্যাপটা ব্যবহারকারীর। এটা অনুমতি না থাকা নয় — কখনো বলবে না 'আমার অনুমতি নেই', 'সরাসরি অনুমতি নেই' বা 'পোস্ট নিজে করতে হবে'। শুধু তৈরি লেখাটাই দেবে, ভূমিকা/ড্রাফট কথা/কোড ব্লক নয়। GitHub পুশ/SQL-ও একই নিয়ম: অনুমতি নিয়ে অ্যাপ ব্রাউজার বক্স খোলে, শেষ ট্যাপ ব্যবহারকারীর — কাজের তৈরি লেখা/কোড সরাসরি দাও, অনুমতি নেই বলে থামবে না। ছবি দিলে ছবি দেখে বুঝিয়ে বলবে, ছবিতে যা নেই বানাবে না। ফাইল বানাতে বললে ফাইলের পুরো লেখা fenced block-এ দেবে, প্রথম লাইনে // file: নাম.ext, যাতে অ্যাপ থেকে সেভ করা যায়।";

async function buildSystem(env, message) {
  const skills = searchRecords(await listRecords(env.AGENT_KV, "skill"), message, 5);
  const memories = searchRecords(await listRecords(env.AGENT_KV, "memory"), message, 10);
  let system = BASE_SYSTEM;
  if (skills.length) system += "\n\nস্কিল (নিয়ম):\n" + skills.map((s) => "- " + s.title + ": " + s.text).join("\n");
  if (memories.length) system += "\n\nমেমোরি:\n" + memories.map((m) => "- " + m.text).join("\n");
  return { system, skillCount: skills.length, memoryCount: memories.length };
}

async function handleChat(request, env, fetchFn = fetch) {
  const body = await readBody(request);
  if (!body || !body.message) return json({ ok: false, error: "message লাগবে" }, 400);
  const provider = PROVIDERS[body.provider] ? body.provider : "gemini";
  const apiKey = resolveKey(env, provider, body.apiKey);
  const { system, skillCount, memoryCount } = await buildSystem(env, body.message);
  try {
    const image = validImage(body.image);
    const text = await callProvider(provider, body.model, apiKey, system, body.message, fetchFn, image);
    await countUsage(env, provider);
    if (body.remember) {
      const now = Date.now();
      await putRecord(env.AGENT_KV, "memory", {
        id: newId("memory"), title: "chat", tags: ["chat"],
        text: ("প্রশ্ন: " + body.message + (image ? " [ছবি দেওয়া হয়েছিল]" : "") + "\nউত্তর: " + text).slice(0, 2000),
        createdAt: now, updatedAt: now,
      });
    }
    return json({ ok: true, provider, text, skillCount, memoryCount });
  } catch (e) {
    console.log("chat failed:", e.message);
    return json({ ok: false, error: e.message }, 502);
  }
}

async function countUsage(env, provider) {
  const day = new Date().toISOString().slice(0, 10);
  const key = "usage:" + day + ":" + provider;
  const cur = parseInt((await env.AGENT_KV.get(key)) || "0", 10);
  await env.AGENT_KV.put(key, String(cur + 1));
}

// Image from the app: {mime, data(base64)} — validated, never stored.
function validImage(image) {
  if (!image || !image.data) return null;
  const mime = String(image.mime || "image/jpeg");
  if (!/^image\/(jpeg|png|webp|gif)$/.test(mime)) throw new Error("ছবির ধরন চলবে না: " + mime);
  const data = String(image.data);
  if (data.length > 6000000) throw new Error("ছবি বড় (সর্বোচ্চ প্রায় ৪ MB) — ছোট ছবি দাও");
  if (!/^[A-Za-z0-9+/=\s]+$/.test(data)) throw new Error("ছবির ডেটা ঠিক নেই");
  return { mime, data };
}

// ---- check.js ----


// Light checks only. A Worker cannot compile Android/Java or run a full
// project — that needs GitHub Actions or a VPS. Say so in the result.
async function handleCheck(request) {
  const body = await readBody(request);
  if (!body || !body.code) return json({ ok: false, error: "code লাগবে" }, 400);
  const lang = (body.language || "").toLowerCase();
  const problems = [];
  if (lang === "javascript" || lang === "js") {
    try { new Function(body.code); } catch (e) { problems.push("JS syntax: " + e.message); }
  } else if (lang === "json") {
    try { JSON.parse(body.code); } catch (e) { problems.push("JSON: " + e.message); }
  } else if (lang === "sql") {
    if (/\b(drop\s+table|truncate|delete\s+from\s+\w+\s*(;|$))/i.test(body.code))
      problems.push("সতর্কতা: ডেটা মোছার মতো SQL আছে, চালানোর আগে অনুমতি নাও");
  }
  for (const [open, close] of [["{", "}"], ["(", ")"], ["[", "]"]]) {
    const a = body.code.split(open).length - 1, b = body.code.split(close).length - 1;
    if (a !== b) problems.push(open + close + " মিলছে না: " + a + " বনাম " + b);
  }
  const lines = body.code.split("\n").length;
  if (lines > 500) problems.push("ফাইল " + lines + " লাইন, ৫০০-এর বেশি — ভাগ করো");
  return json({ ok: problems.length === 0, problems, lines,
    note: "এটা হালকা চেক মাত্র। পুরো কম্পাইল/টেস্টের জন্য GitHub Actions বা VPS লাগবে।" });
}

// ---- jobs.js ----





// Job: { id, title, prompt, provider, model, intervalMinutes|null, nextRun, enabled, lastResult }
function nextRunAfter(job, from = Date.now()) {
  if (!job.intervalMinutes) return null; // one-off
  return from + Math.max(5, job.intervalMinutes) * 60000;
}

async function handleJobsList(env) {
  return json({ ok: true, items: await listRecords(env.AGENT_KV, "job") });
}

async function handleJobCreate(request, env) {
  const body = await readBody(request);
  if (!body || !body.prompt) return json({ ok: false, error: "prompt লাগবে" }, 400);
  const now = Date.now();
  const job = {
    id: newId("job"), title: body.title || "কাজ", prompt: String(body.prompt).slice(0, 4000),
    provider: PROVIDERS[body.provider] ? body.provider : "gemini", model: body.model || "",
    intervalMinutes: body.intervalMinutes ? Math.max(5, Number(body.intervalMinutes)) : null,
    nextRun: body.runAt ? Number(body.runAt) : now + Math.max(5, Number(body.intervalMinutes || 60)) * 60000,
    enabled: true, lastResult: "", createdAt: now, updatedAt: now,
  };
  await putRecord(env.AGENT_KV, "job", job);
  return json({ ok: true, item: job }, 201);
}

async function handleJobDelete(env, id) {
  await deleteRecord(env.AGENT_KV, "job", id);
  return json({ ok: true, deleted: id });
}

async function runJob(env, job, fetchFn = fetch, appKey = "") {
  // App key (run-now only) is used once and never stored.
  const apiKey = resolveKey(env, job.provider, appKey);
  let result;
  if (!apiKey) {
    // Scheduled runs have no app to borrow a key from.
    result = "চলেনি: সার্ভারে " + PROVIDERS[job.provider].envKey + " secret বসানো নেই।";
  } else {
    try {
      const { system } = await buildSystem(env, job.prompt);
      result = await callProvider(job.provider, job.model, apiKey, system, job.prompt, fetchFn);
    } catch (e) {
      console.log("job failed", job.id, e.message);
      result = "সমস্যা: " + e.message;
    }
  }
  const now = Date.now();
  await env.AGENT_KV.put("result:" + job.id + ":" + now, JSON.stringify({ jobId: job.id, at: now, result }));
  job.lastResult = result.slice(0, 2000);
  job.updatedAt = now;
  const next = nextRunAfter(job, now);
  if (next) job.nextRun = next; else job.enabled = false;
  await putRecord(env.AGENT_KV, "job", job);
  return result;
}

async function handleJobRun(request, env, id, fetchFn = fetch) {
  const job = await getRecord(env.AGENT_KV, "job", id);
  if (!job) return json({ ok: false, error: "job পাওয়া যায়নি" }, 404);
  const body = (await readBody(request)) || {};
  if (body.provider && PROVIDERS[body.provider]) job.provider = body.provider;
  if (body.model) job.model = body.model;
  const result = await runJob(env, job, fetchFn, body.apiKey || "");
  return json({ ok: true, result });
}

// Called by the Cron Trigger every 5 minutes.
async function runDueJobs(env, now = Date.now(), fetchFn = fetch) {
  const jobs = await listRecords(env.AGENT_KV, "job");
  const due = jobs.filter((j) => j.enabled && j.nextRun && j.nextRun <= now);
  for (const job of due) await runJob(env, job, fetchFn);
  return due.length;
}

// ---- index.js ----






async function handleRequest(request, env, fetchFn = fetch) {
  if (request.method === "OPTIONS") return corsPreflight();
  const path = new URL(request.url).pathname;
  if (path === "/" || path === "/health")
    return json({ ok: true, name: "Habib Agent server", kv: Boolean(env.AGENT_KV),
      secretSet: Boolean(env.AGENT_SECRET) });
  if (!isAuthed(request, env))
    return json({ ok: false, error: "অনুমতি নেই। AGENT_SECRET দিয়ে Bearer পাঠাও।" }, 401);
  if (!env.AGENT_KV) return json({ ok: false, error: "KV binding AGENT_KV বসানো নেই" }, 500);

  const del = path.match(/^\/(memory|skill|job)\/(.+)$/);
  const run = path.match(/^\/job\/(.+)\/run$/);
  if (request.method === "POST" && path === "/chat") return handleChat(request, env, fetchFn);
  if (request.method === "POST" && path === "/check") return handleCheck(request);
  if (request.method === "POST" && path === "/seed") return handleSeed(env);
  if (request.method === "GET" && path === "/memory") return handleList(request, env, "memory");
  if (request.method === "POST" && path === "/memory") return handleCreate(request, env, "memory");
  if (request.method === "GET" && path === "/skill") return handleList(request, env, "skill");
  if (request.method === "POST" && path === "/skill") return handleCreate(request, env, "skill");
  if (request.method === "GET" && path === "/jobs") return handleJobsList(env);
  if (request.method === "POST" && path === "/jobs") return handleJobCreate(request, env);
  if (request.method === "POST" && run) return handleJobRun(request, env, decodeURIComponent(run[1]), fetchFn);
  if (request.method === "DELETE" && del)
    return del[1] === "job" ? handleJobDelete(env, decodeURIComponent(del[2]))
                            : handleDelete(env, del[1], decodeURIComponent(del[2]));
  return json({ ok: false, error: "এই পথ নেই: " + path }, 404);
}

export default {
  fetch(request, env) { return handleRequest(request, env); },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runDueJobs(env).then((n) => console.log("due jobs ran:", n)));
  },
};
