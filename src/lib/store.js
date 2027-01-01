// ---- store.js ----
// Small KV helpers. One key per record: memory:<id>, skill:<id>, job:<id>, result:<jobId>:<ts>
export function newId(prefix) {
  return prefix + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
}

export async function putRecord(kv, kind, record) {
  await kv.put(kind + ":" + record.id, JSON.stringify(record));
  return record;
}

export async function getRecord(kv, kind, id) {
  const raw = await kv.get(kind + ":" + id);
  return raw ? JSON.parse(raw) : null;
}

export async function deleteRecord(kv, kind, id) {
  await kv.delete(kind + ":" + id);
}

export async function listRecords(kv, kind) {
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
export function searchRecords(records, query, limit = 10) {
  const q = (query || "").toLowerCase().trim();
  if (!q) return records.slice(0, limit);
  const words = q.split(/\s+/).filter((w) => w.length > 2);
  const scored = records.map((r) => {
    const hay = ((r.title || "") + " " + (r.text || "") + " " + (r.tags || []).join(" ")).toLowerCase();
    return { r, score: words.filter((w) => hay.includes(w)).length };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
  return (scored.length ? scored.map((x) => x.r) : records).slice(0, limit);
}

