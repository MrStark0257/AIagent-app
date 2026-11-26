// Client for the server-side AI endpoint (/api/ai).
// API keys live on the server (.env) — nothing secret is bundled into the browser.
// A user can optionally paste their own key in the UI; it is kept in this
// browser's localStorage and sent only to our own /api/ai, which forwards it.

export interface AIProviderStats {
  provider: 'DeepSeek' | 'Gemini' | 'None';
  modelName: string;
  totalKeys: number;
  currentKeyIndex: number;
  activeKeyMasked: string;
  totalRotations: number;
  successfulCalls: number;
  failedCalls: number;
  lastStatusText?: string;
}

function getUserKey(): string {
  try {
    return (localStorage.getItem('ai_deepseek_api_key') || localStorage.getItem('ai_gemini_api_key') || '').trim();
  } catch {
    return '';
  }
}

let cachedStats: AIProviderStats = {
  provider: 'None',
  modelName: 'checking server…',
  totalKeys: 0,
  currentKeyIndex: 0,
  activeKeyMasked: '…',
  totalRotations: 0,
  successfulCalls: 0,
  failedCalls: 0,
  lastStatusText: 'Ready',
};

function withUserKey(stats: AIProviderStats): AIProviderStats {
  const userKey = getUserKey();
  if (!userKey) return stats;
  return {
    ...stats,
    provider: userKey.startsWith('sk-') ? 'DeepSeek' : 'Gemini',
    modelName: userKey.startsWith('sk-') ? 'deepseek-chat' : 'gemini-2.5-flash',
    totalKeys: stats.totalKeys + 1,
    currentKeyIndex: 1,
    activeKeyMasked: `your key ••••${userKey.slice(-4)}`,
  };
}

/** Last known stats (synchronous). Call refreshRotationStats() to update. */
export function getRotationStats(): AIProviderStats {
  return withUserKey(cachedStats);
}

/** Fetch current provider status from the server. */
export async function refreshRotationStats(): Promise<AIProviderStats> {
  try {
    const r = await fetch('/api/status');
    if (r.ok) cachedStats = await r.json();
  } catch {
    // server unreachable — keep last known stats
  }
  return getRotationStats();
}

/**
 * Run a prompt through the server's AI endpoint (DeepSeek first, then Gemini).
 * Throws if no provider is configured or all providers fail.
 */
export async function callAI(
  prompt: string,
  modelName?: string
): Promise<{ text: string; keyUsedIndex: number; provider: string }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const userKey = getUserKey();
  if (userKey) headers['X-User-Api-Key'] = userKey;

  const r = await fetch('/api/ai', {
    method: 'POST',
    headers,
    body: JSON.stringify({ prompt, model: modelName }),
  });
  const data = await r.json().catch(() => ({}));
  void refreshRotationStats();
  if (!r.ok || typeof data.text !== 'string') {
    throw new Error(data?.error || `AI request failed (${r.status})`);
  }
  return { text: data.text, keyUsedIndex: 1, provider: data.provider };
}

// Backwards compatibility alias
export const callGemini = callAI;
