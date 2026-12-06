'use strict';

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/**
 * 伺服器端 Turnstile 驗證。secret 只來自 TURNSTILE_SECRET_KEY（Secret Manager 注入）。
 * @returns {Promise<{ success: boolean, errorCodes: string[] }>}
 */
async function verifyTurnstile({ secret, token, remoteip, allowedHostnames = [], fetchImpl = fetch, timeoutMs = 5000 }) {
  if (!secret) return { success: false, errorCodes: ['missing-secret'] };
  if (!token) return { success: false, errorCodes: ['missing-input-response'] };

  const body = new URLSearchParams();
  body.set('secret', secret);
  body.set('response', token);
  if (remoteip) body.set('remoteip', remoteip);

  let json;
  try {
    const res = await fetchImpl(SITEVERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(timeoutMs),
    });
    json = await res.json();
  } catch (err) {
    return { success: false, errorCodes: ['siteverify-unreachable'] };
  }

  const errorCodes = Array.isArray(json && json['error-codes']) ? json['error-codes'].map(String) : [];
  if (!json || json.success !== true) return { success: false, errorCodes: errorCodes.length ? errorCodes : ['not-success'] };

  if (allowedHostnames.length && !allowedHostnames.includes(json.hostname)) {
    return { success: false, errorCodes: ['hostname-mismatch'] };
  }
  return { success: true, errorCodes: [] };
}

module.exports = { verifyTurnstile, SITEVERIFY_URL };
