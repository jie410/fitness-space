import { DurableObject } from "cloudflare:workers";

/* ---------- Base64URL helpers ---------- */
function b64uEncode(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64uDecode(str) {
  let s = String(str || "").replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function concatBytes(...arrays) {
  const total = arrays.reduce((s, a) => s + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

/* ---------- VAPID JWT (ES256, Web Crypto) ---------- */
async function buildVapidHeaders(endpoint, subject, publicKeyB64u, privateKeyB64u) {
  const origin = new URL(endpoint).origin;
  const header = b64uEncode(new TextEncoder().encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const exp = Math.floor(Date.now() / 1000) + 12 * 3600;
  const payload = b64uEncode(new TextEncoder().encode(JSON.stringify({ aud: origin, exp, sub: subject })));
  const signingInput = `${header}.${payload}`;

  const pubRaw = b64uDecode(publicKeyB64u);
  if (pubRaw.length !== 65 || pubRaw[0] !== 0x04) {
    throw new Error("Invalid VAPID public key (expected 65-byte uncompressed P-256)");
  }
  const jwk = {
    kty: "EC",
    crv: "P-256",
    x: b64uEncode(pubRaw.slice(1, 33)),
    y: b64uEncode(pubRaw.slice(33, 65)),
    d: privateKeyB64u
  };
  const key = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"]
  );
  const sig = new Uint8Array(
    await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      new TextEncoder().encode(signingInput)
    )
  );
  const jwt = `${signingInput}.${b64uEncode(sig)}`;
  return {
    Authorization: `vapid t=${jwt}, k=${publicKeyB64u}`
  };
}

/* ---------- RFC 8291 Web Push Payload Encryption (aes128gcm) ---------- */
async function hkdf(salt, ikm, info, length) {
  const keyMaterial = await crypto.subtle.importKey("raw", ikm, { name: "HKDF" }, false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt, info },
    keyMaterial,
    length * 8
  );
  return new Uint8Array(bits);
}

async function encryptWebPushPayload(subscription, payloadObj) {
  const userPubBytes = b64uDecode(subscription.keys.p256dh);
  const authSecret = b64uDecode(subscription.keys.auth);

  const serverKeys = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"]
  );
  const serverPubBytes = new Uint8Array(await crypto.subtle.exportKey("raw", serverKeys.publicKey));
  const userPubKey = await crypto.subtle.importKey(
    "raw",
    userPubBytes,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    []
  );
  const sharedSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "ECDH", public: userPubKey },
      serverKeys.privateKey,
      256
    )
  );

  const enc = new TextEncoder();
  const keyInfo = concatBytes(enc.encode("WebPush: info\0"), userPubBytes, serverPubBytes);
  const ikm = await hkdf(authSecret, sharedSecret, keyInfo, 32);

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);

  const plaintext = concatBytes(enc.encode(JSON.stringify(payloadObj)), new Uint8Array([2]));
  const aesKey = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["encrypt"]);
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aesKey, plaintext)
  );

  // RFC 8188 header: salt(16) || rs(4) || idlen(1) || keyid(65)
  const rs = new Uint8Array(4);
  new DataView(rs.buffer).setUint32(0, 4096, false);
  const header = concatBytes(salt, rs, new Uint8Array([serverPubBytes.length]), serverPubBytes);
  return concatBytes(header, ciphertext);
}

async function sendWebPush(env, subscription, payloadObj) {
  if (!subscription || !subscription.endpoint || !subscription.keys?.p256dh || !subscription.keys?.auth) {
    throw new Error("Invalid push subscription");
  }
  const body = await encryptWebPushPayload(subscription, payloadObj);
  const vapid = await buildVapidHeaders(
    subscription.endpoint,
    env.VAPID_SUBJECT || "mailto:admin@fitness-space.local",
    env.VAPID_PUBLIC_KEY,
    env.VAPID_PRIVATE_KEY
  );
  const res = await fetch(subscription.endpoint, {
    method: "POST",
    headers: {
      ...vapid,
      "Content-Type": "application/octet-stream",
      "Content-Encoding": "aes128gcm",
      TTL: "300",
      Urgency: "high"
    },
    body
  });
  return { ok: res.ok, status: res.status };
}

/* ---------- SQLite-backed Durable Object for exact-second delayed push ---------- */
export class RestTimerDO extends DurableObject {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/schedule" && request.method === "POST") {
      const { subscription, delaySec, title, body } = await request.json();
      const clampedDelay = Math.max(5, Math.min(1800, Math.round(Number(delaySec) || 180)));
      await this.ctx.storage.put("pending", {
        subscription,
        title: String(title || "健身空间").slice(0, 80),
        body: String(body || "已休满 3 分钟，准备开始下一组！").slice(0, 180)
      });
      await this.ctx.storage.setAlarm(Date.now() + clampedDelay * 1000);
      return Response.json({ ok: true, delaySec: clampedDelay });
    }
    if (url.pathname === "/cancel" && request.method === "POST") {
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.delete("pending");
      return Response.json({ ok: true, cancelled: true });
    }
    return new Response("Not found", { status: 404 });
  }

  async alarm() {
    const pending = await this.ctx.storage.get("pending");
    await this.ctx.storage.delete("pending");
    if (!pending || !pending.subscription) return;
    try {
      await sendWebPush(this.env, pending.subscription, {
        title: pending.title,
        body: pending.body,
        tag: "fitness-rest"
      });
    } catch (err) {
      console.error("WebPush alarm error:", err);
    }
  }
}

/* ---------- AI Coach (Cloudflare Workers AI + optional custom OpenAI-compatible API) ---------- */
function cleanAiReply(text) {
  return String(text || "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .trim();
}

async function runAiCoach(env, summary, question) {
  const systemPrompt =
    "你是一位专业、务实的力量训练与增肌私教（使用简体中文）。请结合用户提供的真实训练计划与近 4 周记录给出直接、可落地的建议。" +
    "要求：1) 结论先行，分 3 个清晰小点回答，总字数控制在 220～420 字，方便手机单屏阅读；2) 语气鼓励、克制、不讲空话；3) 若记录为空或很少，结合当前分化计划给出起步执行重点。";
  const userContent =
    (summary ? `【我的训练数据】\n${String(summary).slice(0, 3500)}\n\n` : "") +
    `【我想问】\n${String(question || "请帮我全面复盘最近的训练情况，并给出下周可执行调整建议。").slice(0, 500)}`;

  const messages = [
    { role: "system", content: systemPrompt },
    { role: "user", content: userContent }
  ];

  // Optional custom OpenAI-compatible API key (e.g. DeepSeek / Qwen / OpenRouter)
  if (env.AI_API_KEY && env.AI_BASE_URL) {
    const base = String(env.AI_BASE_URL).replace(/\/+$/, "");
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.AI_API_KEY}`
      },
      body: JSON.stringify({
        model: env.AI_MODEL || "deepseek-chat",
        messages,
        max_tokens: 900,
        temperature: 0.7
      })
    });
    if (!res.ok) throw new Error(`Upstream AI HTTP ${res.status}`);
    const data = await res.json();
    const content = cleanAiReply(data?.choices?.[0]?.message?.content);
    if (!content) throw new Error("Empty AI response");
    return { reply: content, model: env.AI_MODEL || "custom" };
  }

  if (!env.AI) throw new Error("Workers AI binding not configured");

  const models = [
    "@cf/qwen/qwen3-30b-a3b-fp8",
    "@cf/meta/llama-3.3-70b-instruct-fp8-fast"
  ];
  let lastErr = null;
  for (const model of models) {
    try {
      const out = await env.AI.run(model, { messages, max_tokens: 900, temperature: 0.7 });
      const raw =
        (typeof out === "string" ? out : null) ||
        out?.response ||
        out?.choices?.[0]?.message?.content ||
        "";
      const content = cleanAiReply(raw);
      if (content) return { reply: content, model };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error("All AI models failed");
}

/* ---------- HTTP Router with CORS ---------- */
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...CORS }
  });
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS });
    }
    const url = new URL(request.url);

    if (url.pathname === "/vapid-public-key" && request.method === "GET") {
      if (!env.VAPID_PUBLIC_KEY) return json({ error: "VAPID_PUBLIC_KEY not configured" }, 500);
      return json({ publicKey: env.VAPID_PUBLIC_KEY });
    }

    if (url.pathname === "/test" && request.method === "POST") {
      try {
        const { subscription, title, body } = await request.json();
        const result = await sendWebPush(env, subscription, {
          title: title || "健身空间 · 测试提醒",
          body: body || "后台横幅推送已打通！切去刷视频 3 分钟后也会这样提醒你。",
          tag: "fitness-rest"
        });
        return json(result, result.ok ? 200 : 502);
      } catch (e) {
        return json({ ok: false, error: String(e.message || e) }, 400);
      }
    }

    if (url.pathname === "/ai-coach" && request.method === "POST") {
      try {
        const { summary, question } = await request.json();
        const result = await runAiCoach(env, summary, question);
        return json({ ok: true, reply: result.reply, model: result.model });
      } catch (e) {
        return json({ ok: false, error: String(e.message || e) }, 502);
      }
    }

    if ((url.pathname === "/schedule" || url.pathname === "/cancel") && request.method === "POST") {
      try {
        const data = await request.json();
        const clientId = String(data.clientId || "default").slice(0, 80);
        const id = env.REST_TIMER.idFromName(clientId);
        const stub = env.REST_TIMER.get(id);
        const res = await stub.fetch(`https://do.internal${url.pathname}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data)
        });
        const out = await res.json();
        return json(out, res.status);
      } catch (e) {
        return json({ ok: false, error: String(e.message || e) }, 400);
      }
    }

    return json({ service: "fitness-space-push", status: "ok" });
  }
};
