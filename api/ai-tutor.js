/**
 * AI Tutor proxy (Vercel serverless function)
 *
 * ทำไมต้องมี: เดิมเว็บเรียก Anthropic API ตรงจากเบราว์เซอร์ โดยเก็บ API key
 * ไว้ใน localStorage ซึ่งแปลว่านักเรียนที่เปิด DevTools อ่าน key ได้ และ
 * นำไปใช้จนเครดิตของครูหมดได้
 *
 * ไฟล์นี้ทำหน้าที่ถือ key ไว้ฝั่งเซิร์ฟเวอร์แทน พร้อมตรวจ Origin, Rate-limit,
 * สิทธิ์รุ่นโมเดลสำหรับครู และ timeout เพื่อป้องกันการใช้งานเกินตัว
 *
 * ตั้งค่า: Vercel → Project Settings → Environment Variables → ANTHROPIC_API_KEY
 * ตัวเลือกเสริม:
 *   - AI_TUTOR_ALLOWED_ORIGINS (คั่นด้วยจุลภาค เช่น https://krujamesoncom.vercel.app)
 *   - AI_TUTOR_REQUIRE_AUTH=true (บังคับ Bearer token ครูทุกคำขอ)
 *   - AI_TUTOR_TEACHER_SECRET (token เสริมสำหรับเครื่องมือภายใน)
 */

const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';
const ANTHROPIC_VERSION = '2023-06-01';
const UPSTREAM_TIMEOUT_MS = 25_000;

export const MAX_TOKENS_LIMIT = 4096;
const STUDENT_MAX_TOKENS_LIMIT = 1536;
const MAX_MESSAGES = 40;
const STUDENT_MAX_MESSAGES = 20;
const MAX_CHARS_PER_MESSAGE = 8000;
const STUDENT_MAX_CHARS_PER_MESSAGE = 4000;
const MAX_SYSTEM_CHARS = 20_000;
const STUDENT_MAX_SYSTEM_CHARS = 8000;

export const ALLOWED_MODELS = [
  'claude-haiku-4-5-20251001',
  'claude-sonnet-4-6',
  'claude-opus-4-7',
  'claude-opus-4-8',
];

const TEACHER_ONLY_MODELS = new Set([
  'claude-sonnet-4-6',
  'claude-opus-4-7',
  'claude-opus-4-8',
]);

// Sliding-window rate limit per IP (best-effort in serverless warm instance)
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_PER_WINDOW = 15;
const RATE_HOUR_MS = 3_600_000;
const RATE_MAX_PER_HOUR = 80;
const MAX_TRACKED_IPS = 2000;
const rateBuckets = new Map();

export function resetRateLimiterForTests() {
  rateBuckets.clear();
}

export function getClientIp(req) {
  const forwarded = req.headers?.['x-forwarded-for'] || req.headers?.['x-real-ip'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

export function checkRateLimit(ip, now = Date.now()) {
  if (rateBuckets.size > MAX_TRACKED_IPS) {
    // Evict expired entries first to keep memory bounded
    for (const [key, timestamps] of rateBuckets.entries()) {
      const fresh = timestamps.filter((ts) => now - ts < RATE_HOUR_MS);
      if (fresh.length === 0) rateBuckets.delete(key);
      else rateBuckets.set(key, fresh);
    }
    if (rateBuckets.size > MAX_TRACKED_IPS) {
      const firstKey = rateBuckets.keys().next().value;
      if (firstKey) rateBuckets.delete(firstKey);
    }
  }

  const prev = (rateBuckets.get(ip) || []).filter((ts) => now - ts < RATE_HOUR_MS);
  const inMinute = prev.filter((ts) => now - ts < RATE_WINDOW_MS);

  if (inMinute.length >= RATE_MAX_PER_WINDOW) {
    const retryAfterSec = Math.max(1, Math.ceil((RATE_WINDOW_MS - (now - inMinute[0])) / 1000));
    rateBuckets.set(ip, prev);
    return { allowed: false, retryAfterSec };
  }
  if (prev.length >= RATE_MAX_PER_HOUR) {
    const retryAfterSec = Math.max(1, Math.ceil((RATE_HOUR_MS - (now - prev[0])) / 1000));
    rateBuckets.set(ip, prev);
    return { allowed: false, retryAfterSec };
  }

  prev.push(now);
  rateBuckets.set(ip, prev);
  return { allowed: true, retryAfterSec: 0 };
}

export function isAllowedOrigin(req) {
  const originHeader = typeof req.headers?.origin === 'string' ? req.headers.origin.trim() : '';
  const refererHeader = typeof req.headers?.referer === 'string' ? req.headers.referer.trim() : '';
  const hostHeader = typeof req.headers?.host === 'string' ? req.headers.host.trim().toLowerCase() : '';

  let candidateOrigin = originHeader;
  if (!candidateOrigin && refererHeader) {
    try {
      candidateOrigin = new URL(refererHeader).origin;
    } catch {
      return false;
    }
  }

  // Browser POST requests send Origin/Referer; block raw curl/bot hits without origin
  if (!candidateOrigin) {
    return process.env.AI_TUTOR_ALLOW_NO_ORIGIN === 'true';
  }

  let parsed;
  try {
    parsed = new URL(candidateOrigin);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;

  const candidateHost = parsed.host.toLowerCase();
  if (hostHeader && candidateHost === hostHeader) return true;

  if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') return true;

  const configured = (process.env.AI_TUTOR_ALLOWED_ORIGINS || '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  if (configured.includes(parsed.origin.toLowerCase()) || configured.includes(candidateHost)) {
    return true;
  }

  // Allow official Vercel deployment hostnames when VERCEL_URL / VERCEL_PROJECT_PRODUCTION_URL is set
  const vercelHosts = [
    process.env.VERCEL_URL,
    process.env.VERCEL_BRANCH_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
  ]
    .filter(Boolean)
    .map((h) => String(h).replace(/^https?:\/\//i, '').toLowerCase());
  if (vercelHosts.includes(candidateHost)) return true;

  return false;
}

export function clampMaxTokens(rawValue, maxLimit = MAX_TOKENS_LIMIT, fallback = 1024) {
  const parsed = Number(rawValue);
  if (!Number.isFinite(parsed) || parsed <= 0) return Math.min(fallback, maxLimit);
  return Math.max(1, Math.min(Math.floor(parsed), maxLimit));
}

async function verifyTeacherAuth(req) {
  const authHeader = typeof req.headers?.authorization === 'string' ? req.headers.authorization.trim() : '';
  const teacherSecretHeader = typeof req.headers?.['x-ai-tutor-secret'] === 'string'
    ? req.headers['x-ai-tutor-secret'].trim()
    : '';

  const configuredSecret = process.env.AI_TUTOR_TEACHER_SECRET?.trim();
  if (configuredSecret && teacherSecretHeader && teacherSecretHeader === configuredSecret) {
    return { verified: true, role: 'teacher' };
  }

  if (!authHeader.startsWith('Bearer ')) {
    return { verified: false, role: null };
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken) return { verified: false, role: null };

  const firebaseApiKey = process.env.FIREBASE_API_KEY || process.env.VITE_FIREBASE_API_KEY;
  if (!firebaseApiKey) {
    return { verified: false, role: null };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const verifyRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        signal: controller.signal,
      },
    );
    if (!verifyRes.ok) return { verified: false, role: null };
    const data = await verifyRes.json();
    const user = Array.isArray(data?.users) ? data.users[0] : null;
    if (!user || user.disabled) return { verified: false, role: null };
    let role = 'teacher';
    if (typeof user.customAttributes === 'string') {
      try {
        const claims = JSON.parse(user.customAttributes);
        if (claims?.role && claims.role !== 'admin' && claims.role !== 'teacher') {
          return { verified: false, role: null };
        }
        if (claims?.role) role = claims.role;
      } catch {
        // ignore unparseable custom attributes
      }
    }
    return { verified: true, role };
  } catch {
    return { verified: false, role: null };
  } finally {
    clearTimeout(timer);
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'ใช้ได้เฉพาะ POST' });
    return;
  }

  const authStatus = await verifyTeacherAuth(req);
  const isTeacher = authStatus.verified;

  if (!isTeacher && !isAllowedOrigin(req)) {
    res.status(403).json({ error: 'forbidden_origin', message: 'ไม่อนุญาตให้เรียกใช้งานจากต้นทางนี้' });
    return;
  }

  if (process.env.AI_TUTOR_REQUIRE_AUTH === 'true' && !isTeacher) {
    res.status(401).json({ error: 'unauthorized', message: 'ต้องเข้าสู่ระบบครูก่อนใช้งาน AI Proxy' });
    return;
  }

  const clientIp = getClientIp(req);
  const rate = checkRateLimit(clientIp);
  if (!rate.allowed) {
    if (typeof res.setHeader === 'function') {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
    }
    res.status(429).json({
      error: 'rate_limited',
      message: `ส่งคำถามถี่เกินไป กรุณารอสักครู่ (${rate.retryAfterSec} วินาที)`,
    });
    return;
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    // ยังไม่ได้ตั้งค่า — ฝั่งเว็บจะถอยไปใช้คำตอบสำเร็จรูปแทน
    res.status(503).json({ error: 'not_configured', message: 'ยังไม่ได้ตั้งค่า ANTHROPIC_API_KEY บนเซิร์ฟเวอร์' });
    return;
  }

  let body;
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
  } catch {
    res.status(400).json({ error: 'invalid_json', message: 'รูปแบบข้อมูลไม่ถูกต้อง' });
    return;
  }

  const messages = Array.isArray(body.messages) ? body.messages : [];
  if (messages.length === 0) {
    res.status(400).json({ error: 'ไม่มีข้อความ' });
    return;
  }

  // ตัดให้อยู่ในเพดาน — แยกเพดานนักเรียนกับครูที่ยืนยันตัวตนแล้ว
  const maxMsgs = isTeacher ? MAX_MESSAGES : STUDENT_MAX_MESSAGES;
  const maxChars = isTeacher ? MAX_CHARS_PER_MESSAGE : STUDENT_MAX_CHARS_PER_MESSAGE;
  const maxSystemChars = isTeacher ? MAX_SYSTEM_CHARS : STUDENT_MAX_SYSTEM_CHARS;
  const tokenCap = isTeacher ? MAX_TOKENS_LIMIT : STUDENT_MAX_TOKENS_LIMIT;

  const trimmed = messages.slice(-maxMsgs).map((m) => ({
    role: m?.role === 'assistant' ? 'assistant' : 'user',
    content: String(m?.content || '').slice(0, maxChars),
  }));

  const requestedModel = typeof body.model === 'string' ? body.model.trim() : '';
  let model = ALLOWED_MODELS.includes(requestedModel) ? requestedModel : ALLOWED_MODELS[0];
  if (!isTeacher && TEACHER_ONLY_MODELS.has(model)) {
    model = ALLOWED_MODELS[0];
  }

  const maxTokens = clampMaxTokens(body.max_tokens, tokenCap, 1024);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    const upstream = await fetch(ANTHROPIC_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': ANTHROPIC_VERSION,
      },
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        system: typeof body.system === 'string' ? body.system.slice(0, maxSystemChars) : undefined,
        messages: trimmed,
      }),
      signal: controller.signal,
    });

    const rawText = await upstream.text();
    let data = null;
    try {
      data = rawText ? JSON.parse(rawText) : null;
    } catch {
      data = null;
    }

    if (!upstream.ok) {
      // ส่งต่อสถานะ แต่ไม่เปิดเผยรายละเอียดฝั่งเซิร์ฟเวอร์
      res.status(upstream.status).json({
        error: 'upstream_error',
        message: data?.error?.message || 'เรียก AI ไม่สำเร็จ',
      });
      return;
    }

    if (!data || typeof data !== 'object') {
      res.status(502).json({ error: 'invalid_upstream_response', message: 'การตอบกลับจาก AI ไม่ถูกต้อง' });
      return;
    }

    res.status(200).json(data);
  } catch (e) {
    if (e?.name === 'AbortError') {
      res.status(504).json({ error: 'upstream_timeout', message: 'ระบบ AI ตอบช้าเกินกำหนด กรุณาลองใหม่' });
      return;
    }
    res.status(500).json({ error: 'proxy_error', message: String(e?.message || e) });
  } finally {
    clearTimeout(timeout);
  }
}
