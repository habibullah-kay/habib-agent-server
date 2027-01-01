// ---- seedSkills.js ----
// Built-in skills, seeded once via POST /seed (idempotent, fixed ids).
export const SEED_SKILLS = [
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

