'use strict';

/**
 * 讀取設定。秘密只從環境變數讀取（部署時由 Secret Manager 以 --set-secrets 注入），
 * 程式碼內不得有任何真實秘密或 Spreadsheet ID。
 */

const DEFAULT_ALLOWED_ORIGINS = [
  // repo 中已出現的現有網站網域；正式 domain 仍待 Jacky 確認，部署時請用 ALLOWED_ORIGINS 覆寫。
  'https://gbp-seo.devfromzero.xyz',
];

function list(value, fallback) {
  if (value === undefined || value === null || String(value).trim() === '') return fallback;
  return String(value)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function bool(value, fallback) {
  if (value === undefined || value === '') return fallback;
  return /^(1|true|yes|on)$/i.test(String(value));
}

function int(value, fallback) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function loadConfig(env = process.env) {
  return {
    allowedOrigins: list(env.ALLOWED_ORIGINS, DEFAULT_ALLOWED_ORIGINS),
    allowNoOrigin: bool(env.ALLOW_NO_ORIGIN, false),
    maxBodyBytes: int(env.MAX_BODY_BYTES, 16 * 1024),

    turnstileSecret: env.TURNSTILE_SECRET_KEY || '',
    turnstileAllowedHostnames: list(env.TURNSTILE_ALLOWED_HOSTNAMES, []),
    turnstileTimeoutMs: int(env.TURNSTILE_TIMEOUT_MS, 5000),

    leadsSpreadsheetId: env.LEADS_SPREADSHEET_ID || '',
    leadsSheetName: env.LEADS_SHEET_NAME || '客戶名單',
    waitlistSpreadsheetId: env.WAITLIST_SPREADSHEET_ID || env.LEADS_SPREADSHEET_ID || '',
    waitlistSheetName: env.WAITLIST_SHEET_NAME || '等待名單',
    surveySpreadsheetId: env.SURVEY_SPREADSHEET_ID || '',
    surveySheetName: env.SURVEY_SHEET_NAME || '問卷調查',
    surveyArraySeparator: env.SURVEY_ARRAY_SEPARATOR || ', ',
    sheetsTimeoutMs: int(env.SHEETS_TIMEOUT_MS, 8000),
    headerCacheMs: int(env.SHEETS_HEADER_CACHE_MS, 5 * 60 * 1000),

    mailEnabled: bool(env.MAIL_ENABLED, false),
    mailFrom: env.MAIL_FROM || '',
    gmailClientId: env.GMAIL_OAUTH_CLIENT_ID || '',
    gmailClientSecret: env.GMAIL_OAUTH_CLIENT_SECRET || '',
    gmailRefreshToken: env.GMAIL_OAUTH_REFRESH_TOKEN || '',
    mailTimeoutMs: int(env.MAIL_TIMEOUT_MS, 8000),
    markMailFailureInSheet: bool(env.MARK_MAIL_FAILURE_IN_SHEET, true),

    rateLimitPerIpPerMinute: int(env.RATE_LIMIT_PER_IP_PER_MINUTE, 5),
    rateLimitGlobalPerMinute: int(env.RATE_LIMIT_GLOBAL_PER_MINUTE, 60),

    logIpSalt: env.LOG_IP_SALT || '',
    siteUrl: env.SITE_URL || 'https://gbp-seo.devfromzero.xyz',
  };
}

/** 回傳缺少的必要設定「名稱」（不含值），供啟動時記錄。 */
function missingRequired(config) {
  const missing = [];
  if (!config.turnstileSecret) missing.push('TURNSTILE_SECRET_KEY');
  if (!config.leadsSpreadsheetId) missing.push('LEADS_SPREADSHEET_ID');
  if (!config.waitlistSpreadsheetId) missing.push('WAITLIST_SPREADSHEET_ID');
  if (!config.surveySpreadsheetId) missing.push('SURVEY_SPREADSHEET_ID');
  if (config.mailEnabled) {
    if (!config.mailFrom) missing.push('MAIL_FROM');
    if (!config.gmailClientId) missing.push('GMAIL_OAUTH_CLIENT_ID');
    if (!config.gmailClientSecret) missing.push('GMAIL_OAUTH_CLIENT_SECRET');
    if (!config.gmailRefreshToken) missing.push('GMAIL_OAUTH_REFRESH_TOKEN');
  }
  return missing;
}

module.exports = { loadConfig, missingRequired, DEFAULT_ALLOWED_ORIGINS };
