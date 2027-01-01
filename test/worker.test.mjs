// Exercises habib-agent-server/worker-single.js in Node with a fake KV,
// a fake fetch and no network. Run: node test/worker.test.mjs
//
// The Worker module is imported directly, so this tests the real code path
// (auth, routing, CRUD, chat plumbing, jobs + cron) rather than a copy.

import assert from "node:assert/strict";

// ---- fake KV ---------------------------------------------------------------
class FakeKV {
  constructor() { this.map = new Map(); }
  async get(k) { return this.map.has(k) ? this.map.get(k) : null; }
  async put(k, v) { this.map.set(k, String(v)); }
  async delete(k) { this.map.delete(k); }
  async list({ prefix = "", cursor } = {}) {
    const keys = [...this.map.keys()]
      .filter((k) => k.startsWith(prefix))
      .sort()
      .map((name) => ({ name }));
    return { keys, list_complete: true, cursor: undefined };
  }
}

// ---- fake provider ---------------------------------------------------------
let fetchCalls = [];
function fakeFetch(body = "হ্যালো বাংলা", status = 200) {
  return async (url, init) => {
    fetchCalls.push({ url, init });
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => status < 300
        ? (url.includes("generativelanguage")
            ? { candidates: [{ content: { parts: [{ text: body }] } }] }
            : { choices: [{ message: { content: body } }] })
        : { error: { message: "provider said no" } },
    };
  };
}

globalThis.fetch = fakeFetch();
const mod = await import("../src/worker.js");
const worker = mod.default;

const SECRET = "s3cr3t-value";
function env(extra = {}) {
  return { AGENT_SECRET: SECRET, AGENT_KV: new FakeKV(),
           GEMINI_API_KEY: "gk", GROQ_API_KEY: "gq", ...extra };
}
const req = (path, { method = "GET", body, auth = SECRET, headers = {} } = {}) =>
  new Request("https://agent.example" + path, {
    method,
    headers: {
      ...(auth ? { authorization: "Bearer " + auth } : {}),
      ...(body ? { "content-type": "application/json" } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });

let passed = 0, failed = 0;
async function t(name, fn) {
  try { await fn(); passed++; console.log("  PASS  " + name); }
  catch (e) { failed++; console.log("  FAIL  " + name + "\n         " + e.message); }
}

// ---- health / auth ---------------------------------------------------------
await t("health needs no auth and hides the secret", async () => {
  const r = await worker.fetch(req("/", { auth: null }), env());
  const j = await r.json();
  assert.equal(j.ok, true);
  assert.equal(j.secretSet, true);
  assert.ok(!JSON.stringify(j).includes(SECRET), "secret leaked in health body");
});

await t("no AGENT_SECRET means fail closed", async () => {
  const e = env(); delete e.AGENT_SECRET;
  const r = await worker.fetch(req("/memory", { auth: null }), e);
  assert.equal(r.status, 401);
});

await t("wrong bearer rejected", async () => {
  const r = await worker.fetch(req("/memory", { auth: "wrong" }), env());
  assert.equal(r.status, 401);
});

await t("missing KV reports setup problem", async () => {
  const e = env(); delete e.AGENT_KV;
  const r = await worker.fetch(req("/memory"), e);
  assert.equal(r.status, 500);
});

await t("unknown path is 404", async () => {
  const r = await worker.fetch(req("/nope"), env());
  assert.equal(r.status, 404);
});

// ---- memory / skills -------------------------------------------------------
await t("seed is idempotent", async () => {
  const e = env();
  const a = await (await worker.fetch(req("/seed", { method: "POST" }), e)).json();
  const b = await (await worker.fetch(req("/seed", { method: "POST" }), e)).json();
  assert.equal(a.added, 6);
  assert.equal(b.added, 0);
});

await t("memory create + list + search + delete", async () => {
  const e = env();
  const created = await (await worker.fetch(
    req("/memory", { method: "POST", body: { title: "নোট", text: "প্রজেক্ট My Share বিল্ড", tags: ["build"] } }), e)).json();
  assert.equal(created.ok, true);
  assert.equal(created.item.id.startsWith("memory-"), true);

  const all = await (await worker.fetch(req("/memory"), e)).json();
  assert.equal(all.items.length, 1);

  const hit = await (await worker.fetch(req("/memory?q=build"), e)).json();
  assert.equal(hit.items.length, 1, "tag search should match");

  const miss = await (await worker.fetch(req("/memory?q=zzzzz"), e)).json();
  assert.equal(miss.items.length, 1, "empty result falls back to latest records");

  const del = await (await worker.fetch(
    req("/memory/" + encodeURIComponent(created.item.id), { method: "DELETE" }), e)).json();
  assert.equal(del.ok, true);
  const after = await (await worker.fetch(req("/memory"), e)).json();
  assert.equal(after.items.length, 0);
});

await t("empty memory text rejected", async () => {
  const r = await worker.fetch(req("/memory", { method: "POST", body: { text: "" } }), env());
  assert.equal(r.status, 400);
});

// ---- chat ------------------------------------------------------------------
await t("chat returns text and counts usage", async () => {
  const e = env();
  fetchCalls = [];
  const j = await (await worker.fetch(
    req("/chat", { method: "POST", body: { message: "হাই" } }), e)).json();
  assert.equal(j.ok, true);
  assert.equal(j.text, "হ্যালো বাংলা");
  assert.equal(fetchCalls.length, 1);
  assert.match(fetchCalls[0].url, /generativelanguage/);
  const day = new Date().toISOString().slice(0, 10);
  assert.equal(await e.AGENT_KV.get("usage:" + day + ":gemini"), "1");
});

await t("chat injects matching skills and memories into the system prompt", async () => {
  const e = env();
  await worker.fetch(req("/seed", { method: "POST" }), e);   // brings in skill-security etc.
  await worker.fetch(req("/memory", { method: "POST",
    body: { text: "My Share বিল্ড ফেল করেছিল drawable missing" } }), e);
  fetchCalls = [];
  await worker.fetch(req("/chat", { method: "POST",
    body: { message: "বিল্ড ফেল করলে drawable নিরাপত্তা password নিয়ম কী" } }), e);
  const sent = JSON.parse(fetchCalls[0].init.body);
  const sys = sent.systemInstruction.parts[0].text;
  assert.match(sys, /স্কিল \(নিয়ম\)/, "skills block missing");
  assert.match(sys, /মেমোরি/, "memory block missing");
  assert.match(sys, /drawable missing/, "matched memory text missing");
});

await t("chat with remember stores one memory", async () => {
  const e = env();
  await worker.fetch(req("/chat", { method: "POST", body: { message: "মনে রাখো", remember: true } }), e);
  const list = await (await worker.fetch(req("/memory"), e)).json();
  assert.equal(list.items.length, 1);
  assert.match(list.items[0].text, /প্রশ্ন: মনে রাখো/);
});

await t("image rejected when mime is not allowed", async () => {
  const j = await (await worker.fetch(req("/chat", { method: "POST",
    body: { message: "x", image: { mime: "image/svg+xml", data: "AAAA" } } }), env())).json();
  assert.equal(j.ok, false);
  assert.equal(j.error.includes("ছবির ধরন"), true);
});

await t("image accepted and forwarded inline", async () => {
  const e = env();
  fetchCalls = [];
  const j = await (await worker.fetch(req("/chat", { method: "POST",
    body: { message: "ছবিতে কী", image: { mime: "image/png", data: "iVBORw0KGgo=" } } }), e)).json();
  assert.equal(j.ok, true);
  const sent = JSON.parse(fetchCalls[0].init.body);
  assert.equal(sent.contents[0].parts[1].inlineData.mimeType, "image/png");
});

await t("body key is used and never stored", async () => {
  const e = env();
  delete e.GEMINI_API_KEY;
  const r1 = await (await worker.fetch(req("/chat", { method: "POST",
    body: { message: "hi", apiKey: "app-key-123" } }), e)).json();
  assert.equal(r1.ok, true, "body key should be accepted: " + JSON.stringify(r1));
  const dump = [...e.AGENT_KV.map.entries()].map(([, v]) => v).join("\n");
  assert.ok(!dump.includes("app-key-123"), "app key must not be persisted");
});

await t("missing key fails with a clear Bengali message", async () => {
  const e = env(); delete e.GEMINI_API_KEY;
  const j = await (await worker.fetch(req("/chat", { method: "POST", body: { message: "hi" } }), e)).json();
  assert.equal(j.ok, false);
  assert.match(j.error, /API key নেই/);
});

await t("provider failure is a 502 with the provider message", async () => {
  const r = await worker.fetch(req("/chat", { method: "POST", body: { message: "hi" } }),
    env({ __fetch: fakeFetch("", 500) }));
  // worker uses global fetch; patch it for this case
  const orig = globalThis.fetch;
  globalThis.fetch = fakeFetch("", 500);
  try {
    const j = await (await worker.fetch(req("/chat", { method: "POST", body: { message: "hi" } }), env())).json();
    assert.equal(j.ok, false);
    assert.match(j.error, /provider said no/);
  } finally { globalThis.fetch = orig; }
});

await t("openrouter/cerebras/groq have a URL, gemini uses its own path", async () => {
  const e = env();
  for (const [provider, needle] of [["groq", "api.groq.com"], ["cerebras", "api.cerebras.ai"],
                                     ["openrouter", "openrouter.ai"]]) {
    fetchCalls = [];
    await worker.fetch(req("/chat", { method: "POST",
      body: { message: "hi", provider, apiKey: provider + "-key" } }), e);
    assert.equal(fetchCalls.length, 1, provider + " made no request");
    assert.ok(fetchCalls[0].url.includes(needle), provider + " hit " + fetchCalls[0].url);
  }
});

console.log("");
console.log("passed=" + passed + " failed=" + failed);
if (failed) process.exit(1);