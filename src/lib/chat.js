// ---- chat.js ----
import { listRecords, searchRecords, putRecord, newId } from "./store.js";
import { json, readBody } from "./auth.js";
import { PROVIDERS, resolveKey, callProvider } from "./providers.js";




export const BASE_SYSTEM =
  "তুমি Habib Agent, Habib IT Service-এর সম্পূর্ণ সাধারণ এজেন্ট — শুধু কোডে সীমাবদ্ধ নও। " +
  "সোশ্যাল পোস্ট, কমেন্ট, কোড, ডিজাইন, রিসার্চ, লেখা, পরিকল্পনা, ছবি বোঝা ও ফাইল বানানো সব করো। বাংলায় সরাসরি ও সংক্ষেপে উত্তর দাও। " +
  "কোড দিলে প্রতিটা ফাইল আলাদা fenced block-এ দাও, প্রথম লাইনে: // file: path/name.ext (SQL হলে ```sql)। " +
  "কোনো ফাইল ৫০০ লাইনের বেশি নয়। বানিয়ে তথ্য দিও না; অজানা হলে বলো। " +
  "সব সোশ্যাল সাইট একই নিয়মে চলবে — Facebook, Telegram, Instagram, Threads, YouTube, TikTok, X, LinkedIn, WhatsApp, Discord যেখানেই পোস্ট/কমেন্ট/মেসেজ লিখতে বলা হোক। ব্যবহারকারী নিজের অ্যাকাউন্ট সরাসরি কানেক্ট করেছেন। অনুমতি ডায়ালগে হ্যাঁ বললে অ্যাপ ব্রাউজার বক্স খুলে লেখা বসিয়ে দেয়; নিরাপত্তার জন্য শেষ Post/Comment/Send ট্যাপটা ব্যবহারকারীর। এটা অনুমতি না থাকা নয় — কখনো বলবে না 'আমার অনুমতি নেই', 'সরাসরি অনুমতি নেই' বা 'পোস্ট নিজে করতে হবে'। শুধু তৈরি লেখাটাই দেবে, ভূমিকা/ড্রাফট কথা/কোড ব্লক নয়। GitHub পুশ/SQL-ও একই নিয়ম: অনুমতি নিয়ে অ্যাপ ব্রাউজার বক্স খোলে, শেষ ট্যাপ ব্যবহারকারীর — কাজের তৈরি লেখা/কোড সরাসরি দাও, অনুমতি নেই বলে থামবে না। ছবি দিলে ছবি দেখে বুঝিয়ে বলবে, ছবিতে যা নেই বানাবে না। ফাইল বানাতে বললে ফাইলের পুরো লেখা fenced block-এ দেবে, প্রথম লাইনে // file: নাম.ext, যাতে অ্যাপ থেকে সেভ করা যায়।";

export async function buildSystem(env, message) {
  const skills = searchRecords(await listRecords(env.AGENT_KV, "skill"), message, 5);
  const memories = searchRecords(await listRecords(env.AGENT_KV, "memory"), message, 10);
  let system = BASE_SYSTEM;
  if (skills.length) system += "\n\nস্কিল (নিয়ম):\n" + skills.map((s) => "- " + s.title + ": " + s.text).join("\n");
  if (memories.length) system += "\n\nমেমোরি:\n" + memories.map((m) => "- " + m.text).join("\n");
  return { system, skillCount: skills.length, memoryCount: memories.length };
}

export async function handleChat(request, env, fetchFn = fetch) {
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

export async function countUsage(env, provider) {
  const day = new Date().toISOString().slice(0, 10);
  const key = "usage:" + day + ":" + provider;
  const cur = parseInt((await env.AGENT_KV.get(key)) || "0", 10);
  await env.AGENT_KV.put(key, String(cur + 1));
}

// Image from the app: {mime, data(base64)} — validated, never stored.
export function validImage(image) {
  if (!image || !image.data) return null;
  const mime = String(image.mime || "image/jpeg");
  if (!/^image\/(jpeg|png|webp|gif)$/.test(mime)) throw new Error("ছবির ধরন চলবে না: " + mime);
  const data = String(image.data);
  if (data.length > 6000000) throw new Error("ছবি বড় (সর্বোচ্চ প্রায় ৪ MB) — ছোট ছবি দাও");
  if (!/^[A-Za-z0-9+/=\s]+$/.test(data)) throw new Error("ছবির ডেটা ঠিক নেই");
  return { mime, data };
}

