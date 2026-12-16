import { getAdmin, json } from "../auth/_auth.js";

const MAX_TOPIC_LENGTH = 1000;
const MAX_CONTEXT_LENGTH = 1500;
const ALLOWED_LANGUAGES = new Set(["zh-Hant", "zh-HK", "en"]);
const ALLOWED_TONES = new Set(["professional", "friendly", "humorous", "engaging", "educational"]);

export async function onRequestPost({ request, env }) {
  const admin = await getAdmin(request, env);
  if (!admin) return json({ ok: false, error: "unauthorized" }, 401);

  if (!env.OPENAI_API_KEY) {
    return json({ ok: false, error: "ai_not_configured", detail: "尚未設定 OpenAI API Key。" }, 503);
  }

  let body;
  try { body = await request.json(); } catch {
    return json({ ok: false, error: "invalid_json" }, 400);
  }

  const topic = String(body.topic || "").trim();
  const context = String(body.context || "").trim();
  const language = ALLOWED_LANGUAGES.has(body.language) ? body.language : "zh-Hant";
  const tone = ALLOWED_TONES.has(body.tone) ? body.tone : "friendly";

  if (!topic) return json({ ok: false, error: "topic_required", detail: "請先輸入貼文主題。" }, 400);
  if (topic.length > MAX_TOPIC_LENGTH || context.length > MAX_CONTEXT_LENGTH) {
    return json({ ok: false, error: "input_too_long" }, 400);
  }

  const languageName = {
    "zh-Hant": "繁體中文（自然香港用語，可使用廣東話口吻，但避免過度口語）",
    "zh-HK": "香港廣東話（繁體中文、自然地道）",
    en: "English"
  }[language];
  const toneName = {
    professional: "專業可信",
    friendly: "親切自然",
    humorous: "輕鬆幽默",
    engaging: "吸引互動",
    educational: "知識分享、清晰易明"
  }[tone];

  const instructions = [
    "You are a skilled Threads social media copywriter.",
    "Write one original, ready-to-review Threads text post based only on the supplied facts.",
    "Do not invent prices, statistics, testimonials, guarantees, dates, or business claims.",
    "Use the requested language and tone. Keep the writing natural and specific, with a strong opening.",
    "Aim for a concise post that fits within 500 UTF-8 bytes. Prefer around 350 UTF-8 bytes or less.",
    "Do not include a title, explanation, quotation marks, or labels. Return only the post text.",
    "Use at most a few relevant hashtags, and omit them if they do not add value."
  ].join(" ");

  const input = [
    "Language: " + languageName,
    "Tone: " + toneName,
    "Topic: " + topic,
    context ? "Additional facts or context (use only these facts): " + context : ""
  ].filter(Boolean).join("\n");

  let response;
  try {
    response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + env.OPENAI_API_KEY,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: env.OPENAI_MODEL || "gpt-6.2-sol",
        instructions,
        input,
        max_output_tokens: 350
      })
    });
  } catch {
    return json({ ok: false, error: "ai_network_error", detail: "暫時無法連接 AI 服務，請稍後再試。" }, 502);
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = data?.error?.message || "OpenAI API request failed";
    return json({ ok: false, error: "ai_provider_error", detail: message.slice(0, 400) }, 502);
  }

  let generated = String(data.output_text || "").trim();
  if (!generated && Array.isArray(data.output)) {
    generated = data.output.flatMap(item => item.content || [])
      .filter(item => item.type === "output_text")
      .map(item => item.text || "")
      .join("\n").trim();
  }
  if (!generated) {
    return json({ ok: false, error: "ai_empty_response", detail: "AI 沒有產生文字，請調整主題後再試。" }, 502);
  }

  const byteLength = new TextEncoder().encode(generated).length;
  return json({
    ok: true,
    post_text: generated,
    utf8_bytes: byteLength,
    within_threads_limit: byteLength <= 500,
    model: env.OPENAI_MODEL || "gpt-6.2-sol"
  });
}
