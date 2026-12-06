'use strict';

const { loadConfig } = require('../src/config');
const { createLogger } = require('../src/logger');
const { createApp } = require('../src/app');

// Cloudflare 官方文件公開的「測試用」Turnstile secret（非正式 secret）：
// https://developers.cloudflare.com/turnstile/troubleshooting/testing/
const DUMMY_SECRET_PASS = '1x0000000000000000000000000000000AA';
const DUMMY_SECRET_FAIL = '2x0000000000000000000000000000000AA';

const ORIGIN = 'https://gbp-seo.devfromzero.xyz';

function makeConfig(overrides = {}) {
  return {
    ...loadConfig({
      TURNSTILE_SECRET_KEY: DUMMY_SECRET_PASS,
      LEADS_SPREADSHEET_ID: 'test-leads-sheet',
      SURVEY_SPREADSHEET_ID: 'test-survey-sheet',
      MAIL_ENABLED: 'true',
      MAIL_FROM: 'noreply@example.test',
      GMAIL_OAUTH_CLIENT_ID: 'test-client-id',
      GMAIL_OAUTH_CLIENT_SECRET: 'test-client-secret',
      GMAIL_OAUTH_REFRESH_TOKEN: 'test-refresh-token',
      LOG_IP_SALT: 'test-salt',
    }),
    ...overrides,
  };
}

/** mock siteverify：依 secret 模擬官方 dummy key 行為，不對外連線 */
function mockTurnstileFetch(calls = []) {
  return async (url, init) => {
    const params = new URLSearchParams(init.body);
    calls.push({ url, secret: params.get('secret'), response: params.get('response') });
    const secret = params.get('secret');
    const body =
      secret === DUMMY_SECRET_PASS
        ? { success: true, hostname: 'gbp-seo.devfromzero.xyz', 'error-codes': [] }
        : { success: false, 'error-codes': ['invalid-input-response'] };
    return { ok: true, status: 200, json: async () => body };
  };
}

function fakeSheets({ fail = false, headers = null } = {}) {
  const calls = { append: [], update: [] };
  return {
    calls,
    async appendRecord(id, sheet, record, order) {
      calls.append.push({ id, sheet, record, order });
      if (fail) {
        const e = new Error('sheets_http_error');
        e.name = 'SheetsError';
        e.httpStatus = 403;
        throw e;
      }
      const h = headers || order;
      return { row: 7, headers: h, missingHeaders: Object.keys(record).filter((k) => !h.includes(k)) };
    },
    async updateCell(id, sheet, col, row, value) {
      calls.update.push({ id, sheet, col, row, value });
    },
  };
}

function fakeMailer({ fail = false } = {}) {
  const calls = [];
  return {
    calls,
    async send(msg) {
      calls.push(msg);
      if (fail) {
        const e = new Error('send_failed');
        e.code = 'send_failed';
        e.httpStatus = 500;
        throw e;
      }
    },
  };
}

function makeReq({ method = 'POST', path = '/api/lead', origin = ORIGIN, body, headers = {}, ip = '203.0.113.9' } = {}) {
  const raw = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
  const h = {
    'content-type': 'application/json',
    'content-length': String(Buffer.byteLength(raw)),
    'x-forwarded-for': ip,
    ...(origin ? { origin } : {}),
    ...headers,
  };
  return {
    method,
    path,
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.parse(raw),
    rawBody: Buffer.from(raw),
    get: (name) => h[name.toLowerCase()],
  };
}

function makeRes() {
  const res = { statusCode: 200, headers: {}, body: undefined };
  res.set = (k, v) => {
    res.headers[k.toLowerCase()] = v;
    return res;
  };
  res.status = (c) => {
    res.statusCode = c;
    return res;
  };
  res.json = (b) => {
    res.body = b;
    return res;
  };
  res.send = (b) => {
    res.body = b;
    return res;
  };
  return res;
}

function setup({ config = {}, sheets = {}, mailer = {} } = {}) {
  const logs = [];
  const turnstileCalls = [];
  const s = fakeSheets(sheets);
  const m = fakeMailer(mailer);
  const handler = createApp({
    config: makeConfig(config),
    sheets: s,
    mailer: m,
    logger: createLogger((line) => logs.push(line)),
    fetchImpl: mockTurnstileFetch(turnstileCalls),
  });
  const call = async (reqOpts) => {
    const res = makeRes();
    await handler(makeReq(reqOpts), res);
    return res;
  };
  return { call, sheets: s, mailer: m, logs, turnstileCalls };
}

const LEAD = {
  name: '王小明',
  email: 'owner@example.test',
  gbpInfo: '測試咖啡店',
  description: '想提升地圖排名',
  placeId: 'ChIJtest',
  placeName: '測試咖啡店',
  placeAddress: '台北市測試路 1 號',
  country: 'tw',
  utmSource: 'threads',
  utmMedium: '',
  utmCampaign: '',
  refUrl: 'https://gbp-seo.devfromzero.xyz/',
  submittedAt: '2026-12-07T00:00:00.000Z',
  cfTurnstileToken: 'XXXX.DUMMY.TOKEN.XXXX',
};

const WAITLIST = {
  name: '陳小華',
  email: 'waiter@example.test',
  gbpInfo: '測試美甲',
  placeId: '',
  placeName: '測試美甲',
  placeAddress: '台中市測試路 2 號',
  note: '想了解代操',
  country: 'my',
  utmSource: '',
  utmMedium: '',
  utmCampaign: '',
  refUrl: 'https://gbp-seo.devfromzero.xyz/',
  submittedAt: '2026-12-07T00:00:00.000Z',
  cfTurnstileToken: 'XXXX.DUMMY.TOKEN.XXXX',
};

const SURVEY = {
  reportId: 'MMT5JQXM',
  business_type: '餐飲',
  years: '3-5',
  manager: 'self',
  valuable_sections: ['評論分析', '關鍵字'],
  nps: '9',
  feedback: '很有幫助',
  submittedAt: '2026-12-07T00:00:00.000Z',
  refUrl: 'https://gbp-seo.devfromzero.xyz/survey.html?id=MMT5JQXM',
  cfTurnstileToken: 'XXXX.DUMMY.TOKEN.XXXX',
};

module.exports = {
  DUMMY_SECRET_PASS, DUMMY_SECRET_FAIL, ORIGIN,
  setup, makeConfig, makeReq, makeRes, LEAD, WAITLIST, SURVEY,
};
