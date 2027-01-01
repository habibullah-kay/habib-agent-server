// ---- check.js ----
import { json, readBody } from "./auth.js";


// Light checks only. A Worker cannot compile Android/Java or run a full
// project — that needs GitHub Actions or a VPS. Say so in the result.
export async function handleCheck(request) {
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

