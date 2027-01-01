// ---- jobs.js ----
import { json, readBody } from "./auth.js";
import { PROVIDERS, resolveKey, callProvider } from "./providers.js";
import { newId, putRecord, getRecord, deleteRecord, listRecords } from "./store.js";
import { buildSystem } from "./chat.js";





// Job: { id, title, prompt, provider, model, intervalMinutes|null, nextRun, enabled, lastResult }
export function nextRunAfter(job, from = Date.now()) {
  if (!job.intervalMinutes) return null; // one-off
  return from + Math.max(5, job.intervalMinutes) * 60000;
}

export async function handleJobsList(env) {
  return json({ ok: true, items: await listRecords(env.AGENT_KV, "job") });
}

export async function handleJobCreate(request, env) {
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

export async function handleJobDelete(env, id) {
  await deleteRecord(env.AGENT_KV, "job", id);
  return json({ ok: true, deleted: id });
}

export async function runJob(env, job, fetchFn = fetch, appKey = "") {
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

export async function handleJobRun(request, env, id, fetchFn = fetch) {
  const job = await getRecord(env.AGENT_KV, "job", id);
  if (!job) return json({ ok: false, error: "job পাওয়া যায়নি" }, 404);
  const body = (await readBody(request)) || {};
  if (body.provider && PROVIDERS[body.provider]) job.provider = body.provider;
  if (body.model) job.model = body.model;
  const result = await runJob(env, job, fetchFn, body.apiKey || "");
  return json({ ok: true, result });
}

// Called by the Cron Trigger every 5 minutes.
export async function runDueJobs(env, now = Date.now(), fetchFn = fetch) {
  const jobs = await listRecords(env.AGENT_KV, "job");
  const due = jobs.filter((j) => j.enabled && j.nextRun && j.nextRun <= now);
  for (const job of due) await runJob(env, job, fetchFn);
  return due.length;
}

