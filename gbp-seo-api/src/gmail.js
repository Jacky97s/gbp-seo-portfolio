'use strict';

/**
 * Gmail API 寄信（scope 只需 https://www.googleapis.com/auth/gmail.send）。
 * OAuth client id / secret / refresh token 只來自環境變數（Secret Manager 注入）。
 * 注意：OAuth 同意畫面若停在「測試中」，refresh token 7 天後會失效，需設為「正式版」。
 */

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SEND_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';

class MailError extends Error {
  constructor(code, httpStatus) {
    super(code);
    this.name = 'MailError';
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

function b64(str) {
  return Buffer.from(str, 'utf8').toString('base64');
}

function encodeHeader(value) {
  // RFC 2047：非 ASCII 主旨或寄件人名稱
  return /^[\x20-\x7e]*$/.test(value) ? value : `=?UTF-8?B?${b64(value)}?=`;
}

function buildMime({ from, to, subject, html }) {
  if (/[\r\n]/.test(to) || /[\r\n]/.test(from)) throw new MailError('header_injection', 0);
  const body = b64(html).replace(/.{76}/g, '$&\r\n');
  return [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${encodeHeader(subject.replace(/[\r\n]+/g, ' '))}`,
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    body,
  ].join('\r\n');
}

function createGmailMailer({ clientId, clientSecret, refreshToken, from, fetchImpl = fetch, timeoutMs = 8000, now = () => Date.now() }) {
  let cached = null; // { token, exp }

  async function accessToken() {
    if (cached && cached.exp - 60000 > now()) return cached.token;
    let res;
    try {
      res = await fetchImpl(TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          refresh_token: refreshToken,
          grant_type: 'refresh_token',
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      throw new MailError('token_unreachable', 0);
    }
    if (!res.ok) throw new MailError('token_refresh_failed', res.status);
    const json = await res.json();
    cached = { token: json.access_token, exp: now() + (Number(json.expires_in) || 3600) * 1000 };
    return cached.token;
  }

  async function send({ to, subject, html }) {
    const raw = Buffer.from(buildMime({ from, to, subject, html }), 'utf8').toString('base64url');
    const token = await accessToken();
    let res;
    try {
      res = await fetchImpl(SEND_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ raw }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      throw new MailError('send_unreachable', 0);
    }
    if (!res.ok) throw new MailError('send_failed', res.status);
  }

  return { send };
}

module.exports = { createGmailMailer, buildMime, MailError, TOKEN_URL, SEND_URL };
