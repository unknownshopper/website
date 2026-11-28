// TUS Lab API — Cloudflare Worker
// Backend de lab.html (generación de imágenes/voz) y rs.html (tracker de redes).
// Secretos (wrangler secret put): LAB_KEY, GEMINI_KEY, OPENAI_KEY, PANEL_KEY, APPS_TOKEN
//   LAB_KEY     — clave que el usuario escribe en lab.html / rs.html
//   GEMINI_KEY  — API key de Google AI Studio (imagen: gemini-2.5-flash-image)
//   OPENAI_KEY  — API key de OpenAI (tts: gpt-4o-mini-tts)
//   PANEL_KEY   — la misma clave del Apps Script del panel
//   APPS_TOKEN  — el TOKEN del doPost del Apps Script (tus-reg-2026)

const EXEC = "https://script.google.com/macros/s/AKfycbw0QxwdJpebcBlXQsuMzuz39LVknuA1Ty8QoQecbwnhPbpsST_ACsosPYbbOZ8Nzjowdw/exec";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type,x-lab-key",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
};

const json = (o, s = 200) =>
  new Response(JSON.stringify(o), { status: s, headers: { ...CORS, "content-type": "application/json" } });

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
    if (req.headers.get("x-lab-key") !== env.LAB_KEY) return json({ ok: false, error: "auth" }, 401);

    const url = new URL(req.url);
    const path = url.pathname.replace(/^\/labapi/, "") || "/";

    // ---- Generar imagen (Gemini) ----
    if (path === "/image" && req.method === "POST") {
      const { prompt } = await req.json();
      const r = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-image:generateContent?key=" + env.GEMINI_KEY,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { responseModalities: ["IMAGE"] },
          }),
        }
      );
      const g = await r.json();
      const part = g?.candidates?.[0]?.content?.parts?.find(p => p.inlineData);
      if (!part) return json({ ok: false, error: "gemini", detail: g }, 502);
      return json({ ok: true, image: `data:${part.inlineData.mimeType};base64,${part.inlineData.data}` });
    }

    // ---- Voz en off (OpenAI TTS) ----
    if (path === "/tts" && req.method === "POST") {
      const { text, voice } = await req.json();
      const r = await fetch("https://api.openai.com/v1/audio/speech", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer " + env.OPENAI_KEY },
        body: JSON.stringify({
          model: "gpt-4o-mini-tts",
          voice: voice || "onyx",
          input: text,
          response_format: "mp3",
        }),
      });
      if (!r.ok) return json({ ok: false, error: "openai", detail: await r.text() }, 502);
      return new Response(await r.arrayBuffer(), {
        headers: { ...CORS, "content-type": "audio/mpeg" },
      });
    }

    // ---- RS tracker (proxy a Apps Script) ----
    if (path === "/rs" && req.method === "GET") {
      const r = await fetch(`${EXEC}?action=rs_list&key=${env.PANEL_KEY}`);
      return new Response(await r.text(), { headers: { ...CORS, "content-type": "application/json" } });
    }
    if (path === "/rs" && req.method === "POST") {
      const { items } = await req.json();
      const r = await fetch(EXEC, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "rs_save", token: env.APPS_TOKEN, items }),
      });
      return new Response(await r.text(), { headers: { ...CORS, "content-type": "application/json" } });
    }

    return json({ ok: false, error: "not_found" }, 404);
  },
};
