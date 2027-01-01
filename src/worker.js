// Habib Agent server — Cloudflare Worker.
//
// Previously a single 426-line worker-single.js with // ---- section
// headers. Same code, one module per section; everything else is unchanged
// so worker-single.js (if still deployed) stays byte-compatible in behaviour.
//
// Tests: node test/worker.test.mjs

import { isAuthed, json, corsPreflight } from "./lib/auth.js";
import {
  handleList, handleCreate, handleDelete, handleSeed,
} from "./lib/memorySkills.js";
import { handleChat } from "./lib/chat.js";
import { handleCheck } from "./lib/check.js";
import {
  handleJobsList, handleJobCreate, handleJobDelete, handleJobRun, runDueJobs,
} from "./lib/jobs.js";
import { PROVIDERS } from "./lib/providers.js";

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

export { PROVIDERS };

export default {
  fetch(request, env) { return handleRequest(request, env); },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runDueJobs(env).then((n) => console.log("due jobs ran:", n)));
  },
};