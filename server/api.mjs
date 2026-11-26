// Server-side API shared by the Vite dev server (vite.config.ts) and the
// production server (server/index.mjs). API keys are read here, from the
// server environment, and never reach the browser bundle.
import dns from 'node:dns/promises';
import net from 'node:net';
import { listLeads, addLeads, updateLead, deleteLead } from './leadStore.mjs';

const MAX_PROMPT_CHARS = 20000;
const MAX_BODY_BYTES = 2 * 1024 * 1024; // room for bulk lead imports
const MAX_HTML_BYTES = 3 * 1024 * 1024;
const MAX_REDIRECTS = 5;

const stats = { successfulCalls: 0, failedCalls: 0, totalRotations: 0, lastStatusText: 'Ready' };
const rateLimitedUntil = new Map(); // gemini key -> timestamp
const placesCache = new Map(); // query -> { at, data }

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw Object.assign(new Error('Request body too large'), { status: 413 });
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw Object.assign(new Error('Invalid JSON body'), { status: 400 });
  }
}

// ---------- Keys ----------

function getDeepSeekKey(env) {
  const k = env.DEEPSEEK_API_KEY;
  return typeof k === 'string' && k.trim() ? k.trim() : null;
}

function getGeminiKeys(env) {
  const keys = [];
  for (const [name, val] of Object.entries(env)) {
    if (!/^GEMINI_API_KEY(_\d+)?$/.test(name) || typeof val !== 'string') continue;
    for (const k of val.split(',')) {
      const t = k.trim();
      if (t && !keys.includes(t)) keys.push(t);
    }
  }
  return keys;
}

const mask = (k) => (k ? `••••${k.slice(-4)}` : '');

// ---------- AI ----------

async function callDeepSeek(key, prompt, model) {
  const r = await fetch('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: model || 'deepseek-chat',
      messages: [
        { role: 'system', content: 'You are a B2B sales assistant. Only state facts you were given; never invent statistics.' },
        { role: 'user', content: prompt },
      ],
      temperature: 0.7,
    }),
    signal: AbortSignal.timeout(60000),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(`DeepSeek ${r.status}: ${data?.error?.message || 'error'}`), { status: r.status });
  const text = data?.choices?.[0]?.message?.content;
  if (!text) throw new Error('DeepSeek returned an empty response');
  return text;
}

async function callGemini(key, prompt) {
  const r = await fetch(
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.7, maxOutputTokens: 3072 },
      }),
      signal: AbortSignal.timeout(60000),
    }
  );
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(`Gemini ${r.status}: ${data?.error?.message || 'error'}`), { status: r.status });
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Gemini returned an empty response');
  return text;
}

async function handleAi(req, res, env) {
  const body = await readJsonBody(req);
  const prompt = typeof body.prompt === 'string' ? body.prompt : '';
  if (!prompt.trim()) return sendJson(res, 400, { error: 'Missing prompt' });
  if (prompt.length > MAX_PROMPT_CHARS) return sendJson(res, 413, { error: 'Prompt too long' });

  // Optional key the user pasted into the UI; forwarded only to its provider.
  const userKey = String(req.headers['x-user-api-key'] || '').trim();

  const attempts = [];
  if (userKey) {
    attempts.push(userKey.startsWith('sk-')
      ? { provider: 'DeepSeek', run: () => callDeepSeek(userKey, prompt, body.model) }
      : { provider: 'Gemini', run: () => callGemini(userKey, prompt) });
  }
  const ds = getDeepSeekKey(env);
  if (ds) attempts.push({ provider: 'DeepSeek', run: () => callDeepSeek(ds, prompt, body.model) });
  for (const k of getGeminiKeys(env)) {
    if ((rateLimitedUntil.get(k) || 0) > Date.now()) continue;
    attempts.push({ provider: 'Gemini', key: k, run: () => callGemini(k, prompt) });
  }

  if (attempts.length === 0) {
    stats.lastStatusText = 'No AI key configured';
    return sendJson(res, 503, { error: 'No AI key configured. Add DEEPSEEK_API_KEY or GEMINI_API_KEY to .env, or paste a key in the UI.' });
  }

  let lastErr;
  for (const a of attempts) {
    try {
      const text = await a.run();
      stats.successfulCalls++;
      stats.totalRotations++;
      stats.lastStatusText = `${a.provider} 200 OK`;
      return sendJson(res, 200, { text, provider: a.provider });
    } catch (err) {
      lastErr = err;
      stats.failedCalls++;
      stats.lastStatusText = err.message;
      if (a.key && err.status === 429) rateLimitedUntil.set(a.key, Date.now() + 120000);
      console.warn('[api/ai]', err.message);
    }
  }
  return sendJson(res, 502, { error: lastErr?.message || 'All AI providers failed' });
}

function handleStatus(res, env) {
  const ds = getDeepSeekKey(env);
  const gem = getGeminiKeys(env);
  const provider = ds ? 'DeepSeek' : gem.length ? 'Gemini' : 'None';
  sendJson(res, 200, {
    provider,
    modelName: ds ? 'deepseek-chat' : gem.length ? 'gemini-2.5-flash' : 'not configured',
    totalKeys: (ds ? 1 : 0) + gem.length,
    currentKeyIndex: ds || gem.length ? 1 : 0,
    activeKeyMasked: ds ? mask(ds) : gem.length ? mask(gem[0]) : 'no server key',
    ...stats,
  });
}

// ---------- Website audit (with SSRF protection) ----------

function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v6 = ip.toLowerCase();
  if (v6.startsWith('::ffff:')) return isPrivateIp(v6.slice(7));
  return v6 === '::' || v6 === '::1' || v6.startsWith('fc') || v6.startsWith('fd') ||
    v6.startsWith('fe8') || v6.startsWith('fe9') || v6.startsWith('fea') || v6.startsWith('feb');
}

async function assertPublicUrl(u) {
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw Object.assign(new Error('Only http(s) URLs can be audited'), { status: 400 });
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) {
    throw Object.assign(new Error('Private addresses cannot be audited'), { status: 400 });
  }
  const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true });
  if (addrs.some((a) => isPrivateIp(a.address))) {
    throw Object.assign(new Error('Private addresses cannot be audited'), { status: 400 });
  }
}

async function fetchPublic(urlStr) {
  let url = new URL(urlStr);
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    await assertPublicUrl(url);
    const r = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; AIAgentAuditor/2.0)',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(9000),
    });
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) {
      url = new URL(r.headers.get('location'), url);
      continue;
    }
    // Read with a size cap.
    const reader = r.body?.getReader();
    const chunks = [];
    let size = 0;
    if (reader) {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > MAX_HTML_BYTES) { await reader.cancel(); break; }
        chunks.push(value);
      }
    }
    return { response: r, finalUrl: url.toString(), html: Buffer.concat(chunks).toString('utf8') };
  }
  throw Object.assign(new Error('Too many redirects'), { status: 400 });
}

async function handleAudit(req, res) {
  const target = new URL(req.url || '', 'http://x').searchParams.get('url');
  if (!target) return sendJson(res, 400, { error: 'Missing ?url= parameter' });

  let normalizedUrl = target.trim();
  if (!/^https?:\/\//i.test(normalizedUrl)) normalizedUrl = `https://${normalizedUrl}`;

  const startTime = Date.now();
  const { response, finalUrl, html } = await fetchPublic(normalizedUrl);
  const loadTimeMs = Date.now() - startTime;
  const loadTimeSec = +(loadTimeMs / 1000).toFixed(2);

  const hasViewport = /<meta\s+name=["']viewport["']/i.test(html);
  const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  const pageTitle = titleMatch ? titleMatch[1].trim() : '';
  const hasMetaDesc = /<meta\s+name=["']description["']/i.test(html);
  const hasH1 = /<h1[^>]*>/i.test(html);
  const hasCanonical = /<link\s+rel=["']canonical["']/i.test(html);

  const isHttps = finalUrl.startsWith('https://');
  const hasHsts = !!response.headers.get('strict-transport-security');
  const hasCsp = !!response.headers.get('content-security-policy');
  const hasXFrame = !!response.headers.get('x-frame-options');

  const scriptCount = (html.match(/<script\b/gi) || []).length;
  const imgCount = (html.match(/<img\b[^>]*>/gi) || []).length;
  const legacyImgs = (html.match(/\.(png|jpg|jpeg)["']/gi) || []).length;

  const hasPhoneLink = /href=["']tel:/i.test(html);
  const hasEmailLink = /href=["']mailto:/i.test(html);
  const hasButton = /<(button|a)[^>]*(book|demo|contact|schedule|call|buy|pricing|order|quote)/i.test(html);

  const perfScore = Math.max(25, Math.min(98, Math.round(100 - loadTimeSec * 16 - scriptCount * 1.2 - legacyImgs * 0.5)));
  const seoScore = 40 + (titleMatch ? 20 : 0) + (hasMetaDesc ? 20 : 0) + (hasH1 ? 10 : 0) + (hasCanonical ? 10 : 0);
  const mobileScore = (hasViewport ? 88 : 35) + (loadTimeSec < 2.5 ? 8 : 0);
  const securityScore = (isHttps ? 75 : 20) + (hasHsts ? 10 : 0) + (hasCsp || hasXFrame ? 15 : 0);
  const croScore = 45 + (hasButton ? 25 : 0) + (hasPhoneLink ? 15 : 0) + (hasEmailLink ? 15 : 0);
  const overall = Math.round((perfScore + seoScore + mobileScore + securityScore + croScore) / 5);

  const issues = [];
  if (loadTimeSec > 2.0) {
    issues.push({
      id: 'issue-perf-load', category: 'Performance', severity: loadTimeSec > 3.5 ? 'Critical' : 'Warning',
      title: `Server response + HTML download: ${loadTimeSec}s (target: <1.5s)`,
      description: `Measured from our server in ${loadTimeMs}ms. Found ${scriptCount} script tags and ${imgCount} images in the HTML.`,
      recommendation: 'Enable compression (gzip/brotli), serve modern image formats (WebP/AVIF), and defer non-critical JS.',
      impactScore: 9,
    });
  }
  if (!hasMetaDesc) {
    issues.push({
      id: 'issue-seo-desc', category: 'SEO', severity: 'Warning',
      title: 'Missing meta description',
      description: 'Search engines will pick their own snippet text for this page.',
      recommendation: 'Add a ~155-character <meta name="description"> that states the core offer.',
      impactScore: 8,
    });
  }
  if (!hasViewport) {
    issues.push({
      id: 'issue-mobile-viewport', category: 'Mobile', severity: 'Critical',
      title: 'Missing viewport meta tag',
      description: 'Phones will render the page zoomed out at desktop width.',
      recommendation: 'Add <meta name="viewport" content="width=device-width, initial-scale=1">.',
      impactScore: 10,
    });
  }
  if (!isHttps || !hasHsts) {
    issues.push({
      id: 'issue-sec-hsts', category: 'Security', severity: isHttps ? 'Info' : 'Critical',
      title: isHttps ? 'HSTS header not set' : 'Site is not served over HTTPS',
      description: isHttps ? 'The site uses HTTPS but does not send Strict-Transport-Security.' : 'Browsers show a "Not Secure" warning.',
      recommendation: isHttps ? 'Send Strict-Transport-Security: max-age=31536000.' : 'Install a TLS certificate and redirect HTTP to HTTPS.',
      impactScore: isHttps ? 6 : 10,
    });
  }
  if (!hasButton) {
    issues.push({
      id: 'issue-cro-cta', category: 'CRO', severity: 'Warning',
      title: 'No obvious call-to-action found',
      description: 'No link or button mentioning book / contact / call / quote / demo was found in the HTML.',
      recommendation: 'Add a clear call-to-action in the header and hero section.',
      impactScore: 8,
    });
  }

  const hostLabel = new URL(finalUrl).hostname.replace(/^www\./, '').split('.')[0];
  const companyName = pageTitle || hostLabel.charAt(0).toUpperCase() + hostLabel.slice(1);

  sendJson(res, 200, {
    targetUrl: finalUrl,
    companyName,
    overallScore: overall,
    performanceScore: perfScore,
    seoScore,
    mobileScore,
    securityScore,
    croScore,
    loadTimeSeconds: loadTimeSec,
    // Heuristic only — there is no traffic data behind this number.
    estMonthlyRevenueLoss: `~$${Math.max(1, (loadTimeSec - 1.2) * 3.4).toFixed(1)}k/month (rough heuristic)`,
    issues,
    aiExecutiveSummary: `Live audit of ${finalUrl}: HTTP ${response.status} in ${loadTimeSec}s. Heuristic score ${overall}/100 with ${issues.length} issue(s) found in the HTML and response headers.`,
    auditTimestamp: new Date().toLocaleTimeString(),
    isLiveRealTime: true,
    dataSource: 'live',
  });
}

// ---------- Business lookup (OpenStreetMap Nominatim) ----------

// Nominatim usage policy: max 1 request per second. Requests queue up here.
let nextNominatimAt = 0;
function nominatimSlot() {
  const now = Date.now();
  const at = Math.max(now, nextNominatimAt);
  nextNominatimAt = at + 1100;
  return new Promise((resolve) => setTimeout(resolve, at - now));
}

async function handlePlaces(req, res) {
  const q = (new URL(req.url || '', 'http://x').searchParams.get('q') || '').trim().slice(0, 200);
  if (!q) return sendJson(res, 400, { error: 'Missing ?q= parameter' });

  const cached = placesCache.get(q);
  if (cached && Date.now() - cached.at < 10 * 60 * 1000) return sendJson(res, 200, cached.data);

  const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&addressdetails=1&extratags=1&limit=10`;
  await nominatimSlot();
  const r = await fetch(url, {
    headers: { 'User-Agent': 'aiagent-app/1.0 (self-hosted lead research tool)', 'Accept-Language': 'en' },
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) return sendJson(res, 502, { error: `OpenStreetMap lookup failed (${r.status})` });
  const data = await r.json();
  placesCache.set(q, { at: Date.now(), data });
  sendJson(res, 200, data);
}

// ---------- Leads ----------

async function handleLeads(req, res, path) {
  if (path === '/api/leads') {
    if (req.method === 'GET') return sendJson(res, 200, listLeads());
    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      const { added } = addLeads(body.leads);
      return sendJson(res, 200, { added, leads: listLeads() });
    }
  }
  const m = path.match(/^\/api\/leads\/([^/]+)$/);
  if (m) {
    const id = decodeURIComponent(m[1]);
    if (req.method === 'PATCH') return sendJson(res, 200, updateLead(id, await readJsonBody(req)));
    if (req.method === 'DELETE') { deleteLead(id); return sendJson(res, 200, { ok: true }); }
  }
  return sendJson(res, 405, { error: 'Method not allowed' });
}

// ---------- Router ----------

/** @param {() => Record<string, string | undefined>} getEnv */
export function createApiMiddleware(getEnv) {
  return async (req, res, next) => {
    const path = (req.url || '').split('?')[0];
    try {
      if (path === '/api/ai' && req.method === 'POST') return await handleAi(req, res, getEnv());
      if (path === '/api/status' && req.method === 'GET') return handleStatus(res, getEnv());
      if (path === '/api/audit' && req.method === 'GET') return await handleAudit(req, res);
      if (path === '/api/places' && req.method === 'GET') return await handlePlaces(req, res);
      if (path === '/api/leads' || path.startsWith('/api/leads/')) return await handleLeads(req, res, path);
      if (path.startsWith('/api/')) return sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 500;
      return sendJson(res, status, { error: err.message || 'Server error' });
    }
    if (next) next();
    else sendJson(res, 404, { error: 'Not found' });
  };
}
