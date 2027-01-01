// ---- providers.js ----
// Same four providers/models as the Habib Agent app (Prefs.java defaults).
export const PROVIDERS = {
  gemini: { label: "Gemini", defaultModel: "gemini-3.5-flash-lite", envKey: "GEMINI_API_KEY" },
  openrouter: { label: "OpenRouter", defaultModel: "openrouter/free", envKey: "OPENROUTER_API_KEY" },
  cerebras: { label: "Cerebras", defaultModel: "gpt-oss-120b", envKey: "CEREBRAS_API_KEY" },
  groq: { label: "Groq", defaultModel: "llama-3.3-70b-versatile", envKey: "GROQ_API_KEY" },
};

export const OPENAI_URLS = {
  openrouter: "https://openrouter.ai/api/v1/chat/completions",
  cerebras: "https://api.cerebras.ai/v1/chat/completions",
  groq: "https://api.groq.com/openai/v1/chat/completions",
};

export function resolveKey(env, provider, bodyKey) {
  if (bodyKey) return bodyKey; // app sends its own key per request; server never stores it
  const info = PROVIDERS[provider];
  return info ? env[info.envKey] || "" : "";
}

export async function callProvider(provider, model, apiKey, system, prompt, fetchFn = fetch, image = null) {
  const info = PROVIDERS[provider];
  if (!info) throw new Error("unknown provider: " + provider);
  if (!apiKey) throw new Error(info.label + " API key নেই (অ্যাপ থেকে পাঠাও বা সার্ভারে secret বসাও)");
  const useModel = model || info.defaultModel;
  if (provider === "gemini") return gemini(useModel, apiKey, system, prompt, fetchFn, image);
  return openAiLike(provider, useModel, apiKey, system, prompt, fetchFn, image);
}

export async function gemini(model, key, system, prompt, fetchFn, image) {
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

export async function openAiLike(provider, model, key, system, prompt, fetchFn, image) {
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

export function errText(data) {
  return (data.error && data.error.message) || JSON.stringify(data).slice(0, 300);
}

