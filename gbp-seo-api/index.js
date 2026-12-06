'use strict';

/**
 * Cloud Run functions（第 2 代）進入點。
 * 部署：見 README.md（region asia-east1、min-instances 0）。
 */
const functions = require('@google-cloud/functions-framework');
const { GoogleAuth } = require('google-auth-library');

const { loadConfig, missingRequired } = require('./src/config');
const { createLogger } = require('./src/logger');
const { createSheetsClient } = require('./src/sheets');
const { createGmailMailer } = require('./src/gmail');
const { createApp } = require('./src/app');

const config = loadConfig();
const logger = createLogger();

const missing = missingRequired(config);
if (missing.length) logger.warn('config_incomplete', { missingConfig: missing });

// ADC：Cloud Run 上即 runtime service account；本機可用 `gcloud auth application-default login`。
// 不使用 service account key 檔。
const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
const sheets = createSheetsClient({
  getAccessToken: async () => {
    const t = await auth.getAccessToken();
    return typeof t === 'string' ? t : t && t.token;
  },
  timeoutMs: config.sheetsTimeoutMs,
  headerCacheMs: config.headerCacheMs,
});

const mailer = config.mailEnabled
  ? createGmailMailer({
      clientId: config.gmailClientId,
      clientSecret: config.gmailClientSecret,
      refreshToken: config.gmailRefreshToken,
      from: config.mailFrom,
      timeoutMs: config.mailTimeoutMs,
    })
  : null;

const handler = createApp({ config, sheets, mailer, logger });

functions.http('gbpSeoApi', handler);

module.exports = { handler };
