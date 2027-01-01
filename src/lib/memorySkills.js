// ---- memorySkills.js ----
import { SEED_SKILLS } from "./seedSkills.js";
import { newId, putRecord, deleteRecord } from "./store.js";
import { json, readBody } from "./auth.js";
import { listRecords, searchRecords } from "./store.js";




// kind = "memory" | "skill"
export async function handleList(request, env, kind) {
  const q = new URL(request.url).searchParams.get("q") || "";
  const all = await listRecords(env.AGENT_KV, kind);
  return json({ ok: true, items: searchRecords(all, q, 50) });
}

export async function handleCreate(request, env, kind) {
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

export async function handleDelete(env, kind, id) {
  await deleteRecord(env.AGENT_KV, kind, id);
  return json({ ok: true, deleted: id });
}

export async function handleSeed(env) {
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

