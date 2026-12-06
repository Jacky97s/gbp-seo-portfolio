'use strict';

const crypto = require('crypto');

/**
 * 結構化 logger（Cloud Logging 會解析 stdout 的 JSON）。
 * 只輸出白名單欄位，避免 email、姓名、表單內容、Turnstile token、完整 IP 進入 log。
 */
const ALLOWED_FIELDS = new Set([
  'route',
  'outcome',
  'status',
  'ticketId',
  'latencyMs',
  'errorCodes',
  'errorCode',
  'httpStatus',
  'ipHash',
  'origin',
  'missingConfig',
  'missingHeaders',
  'reason',
  'step',
]);

function sanitize(fields) {
  const out = {};
  for (const [k, v] of Object.entries(fields || {})) {
    if (!ALLOWED_FIELDS.has(k)) continue;
    if (v === undefined) continue;
    if (Array.isArray(v)) out[k] = v.map((x) => String(x).slice(0, 80)).slice(0, 20);
    else if (typeof v === 'number' || typeof v === 'boolean') out[k] = v;
    else out[k] = String(v).slice(0, 200);
  }
  return out;
}

function createLogger(write = (line) => process.stdout.write(line + '\n')) {
  const emit = (severity, message, fields) => {
    write(JSON.stringify({ severity, message: String(message).slice(0, 200), ...sanitize(fields) }));
  };
  return {
    info: (msg, fields) => emit('INFO', msg, fields),
    warn: (msg, fields) => emit('WARNING', msg, fields),
    error: (msg, fields) => emit('ERROR', msg, fields),
  };
}

/** IP 只記錄加鹽雜湊的前 12 碼，不記錄原文。 */
function hashIp(ip, salt = '') {
  if (!ip) return '';
  return crypto.createHash('sha256').update(salt + '|' + ip).digest('hex').slice(0, 12);
}

module.exports = { createLogger, hashIp, sanitize, ALLOWED_FIELDS };
