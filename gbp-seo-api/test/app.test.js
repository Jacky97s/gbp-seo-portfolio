'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, DUMMY_SECRET_FAIL, ORIGIN, LEAD, WAITLIST, SURVEY } = require('./helpers');

test('CORS：白名單 origin 的 preflight 回 204 並帶 CORS header', async () => {
  const { call } = setup();
  const res = await call({ method: 'OPTIONS', path: '/api/lead' });
  assert.equal(res.statusCode, 204);
  assert.equal(res.headers['access-control-allow-origin'], ORIGIN);
  assert.match(res.headers['access-control-allow-methods'], /POST/);
  assert.equal(res.headers['vary'], 'Origin');
});

test('CORS：非法 origin 被拒（403），不帶 Allow-Origin，不寫 Sheet', async () => {
  const { call, sheets, turnstileCalls } = setup();
  const res = await call({ origin: 'https://evil.example', body: LEAD });
  assert.equal(res.statusCode, 403);
  assert.equal(res.headers['access-control-allow-origin'], undefined);
  assert.equal(sheets.calls.append.length, 0);
  assert.equal(turnstileCalls.length, 0);

  const pre = await call({ method: 'OPTIONS', origin: 'https://evil.example' });
  assert.equal(pre.statusCode, 403);
});

test('CORS：沒有 Origin 預設拒絕；ALLOW_NO_ORIGIN 可開啟', async () => {
  const a = setup();
  assert.equal((await a.call({ origin: null, body: LEAD })).statusCode, 403);
  const b = setup({ config: { allowNoOrigin: true } });
  assert.equal((await b.call({ origin: null, body: LEAD })).statusCode, 200);
});

test('ALLOWED_ORIGINS 可設定（例如本機開發）', async () => {
  const { call } = setup({ config: { allowedOrigins: ['http://localhost:8000'] } });
  assert.equal((await call({ origin: 'http://localhost:8000', body: LEAD })).statusCode, 200);
  assert.equal((await call({ origin: ORIGIN, body: LEAD })).statusCode, 403);
});

test('未知路徑 404；GET 方法 405', async () => {
  const { call } = setup();
  assert.equal((await call({ path: '/api/nope', body: LEAD })).statusCode, 404);
  const res = await call({ method: 'GET', path: '/api/lead' });
  assert.equal(res.statusCode, 405);
});

test('缺必填欄位 → 400，只回欄位名稱，不寫 Sheet、不呼叫 Turnstile', async () => {
  const { call, sheets, turnstileCalls } = setup();
  const res = await call({ body: { ...LEAD, email: '', name: undefined } });
  assert.equal(res.statusCode, 400);
  assert.ok(res.body.errors.includes('email:required'));
  assert.ok(res.body.errors.includes('name:required'));
  assert.equal(sheets.calls.append.length, 0);
  assert.equal(turnstileCalls.length, 0);
});

test('email 格式錯誤、country 格式錯誤、缺 Turnstile token → 400', async () => {
  const { call } = setup();
  assert.equal((await call({ body: { ...LEAD, email: 'not-an-email' } })).statusCode, 400);
  assert.equal((await call({ body: { ...LEAD, country: 'Taiwan' } })).statusCode, 400);
  assert.equal((await call({ body: { ...LEAD, cfTurnstileToken: '' } })).statusCode, 400);
});

test('過大 body → 413', async () => {
  const { call, sheets } = setup();
  const res = await call({ body: { ...LEAD, description: 'x'.repeat(20000) } });
  assert.equal(res.statusCode, 413);
  assert.equal(sheets.calls.append.length, 0);
});

test('非 JSON 內容 → 400；不支援的 content-type → 415', async () => {
  const { call } = setup();
  assert.equal((await call({ body: '{not json', headers: { 'content-type': 'text/plain' } })).statusCode, 400);
  assert.equal((await call({ body: LEAD, headers: { 'content-type': 'application/x-www-form-urlencoded' } })).statusCode, 415);
});

test('Turnstile 失敗（官方 dummy fail secret）→ 403「人機驗證失敗」，不寫 Sheet、不寄信', async () => {
  const { call, sheets, mailer, turnstileCalls } = setup({ config: { turnstileSecret: DUMMY_SECRET_FAIL } });
  const res = await call({ body: LEAD });
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.success, false);
  assert.equal(res.body.message, '人機驗證失敗');
  assert.equal(turnstileCalls.length, 1);
  assert.equal(sheets.calls.append.length, 0);
  assert.equal(mailer.calls.length, 0);
});

test('Turnstile hostname 不在允許清單 → 403', async () => {
  const { call, sheets } = setup({ config: { turnstileAllowedHostnames: ['other.example'] } });
  assert.equal((await call({ body: LEAD })).statusCode, 403);
  assert.equal(sheets.calls.append.length, 0);
});

test('TURNSTILE_SECRET_KEY 未設定 → 500（fail closed），不寫 Sheet', async () => {
  const { call, sheets } = setup({ config: { turnstileSecret: '' } });
  const res = await call({ body: LEAD });
  assert.equal(res.statusCode, 500);
  assert.equal(sheets.calls.append.length, 0);
});

test('Spreadsheet ID 未設定 → 500，log 只記錄環境變數名稱', async () => {
  const { call, logs } = setup({ config: { leadsSpreadsheetId: '' } });
  assert.equal((await call({ body: LEAD })).statusCode, 500);
  const last = JSON.parse(logs[logs.length - 1]);
  assert.deepEqual(last.missingConfig, ['LEADS_SPREADSHEET_ID']);
});

test('lead 成功：200 + success + ticketId，append 一次、欄位含 country 與原 n8n 欄位，寄確認信', async () => {
  const { call, sheets, mailer, turnstileCalls } = setup();
  const res = await call({ body: LEAD });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.match(res.body.ticketId, /^[0-9A-Z]+$/);
  assert.equal(turnstileCalls[0].response, LEAD.cfTurnstileToken);
  assert.equal(sheets.calls.append.length, 1);
  const { id, sheet, record, order } = sheets.calls.append[0];
  assert.equal(id, 'test-leads-sheet');
  assert.equal(sheet, '客戶名單');
  assert.equal(record.status, '待處理');
  assert.equal(record.country, 'tw');
  assert.equal(record.cfTurnstileToken, undefined, 'token 不可寫入 Sheet');
  assert.deepEqual(order.slice(0, 14), [
    'ticketId', 'name', 'email', 'gbpInfo', 'placeId', 'placeName', 'placeAddress', 'description',
    'utmSource', 'utmMedium', 'utmCampaign', 'refUrl', 'submittedAt', 'status',
  ]);
  assert.equal(order[order.length - 1], 'country');
  assert.equal(mailer.calls.length, 1);
  assert.equal(mailer.calls[0].to, LEAD.email);
  assert.match(mailer.calls[0].subject, /健檢需求/);
});

test('waitlist 成功：寫入「等待名單」，note → description，status 等候中，寄確認信', async () => {
  const { call, sheets, mailer } = setup();
  const res = await call({ path: '/api/waitlist', body: WAITLIST });
  assert.equal(res.statusCode, 200);
  const { id, sheet, record } = sheets.calls.append[0];
  assert.equal(id, 'test-leads-sheet', 'WAITLIST_SPREADSHEET_ID 未設時沿用 LEADS_SPREADSHEET_ID');
  assert.equal(sheet, '等待名單');
  assert.equal(record.description, WAITLIST.note);
  assert.equal(record.status, '等候中');
  assert.equal(record.country, 'my');
  assert.equal(mailer.calls.length, 1);
  assert.match(mailer.calls[0].subject, /等候名單/);
});

test('survey 成功：寫入「問卷調查」，多選欄位串接，不寄信、不回 ticketId', async () => {
  const { call, sheets, mailer } = setup();
  const res = await call({ path: '/api/survey', body: SURVEY });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.ticketId, undefined);
  const { id, sheet, record } = sheets.calls.append[0];
  assert.equal(id, 'test-survey-sheet');
  assert.equal(sheet, '問卷調查');
  assert.equal(record.valuable_sections, '評論分析, 關鍵字');
  assert.equal(record.reportId, 'MMT5JQXM');
  assert.equal(mailer.calls.length, 0);
});

test('Sheet 寫入失敗 → 5xx，success=false，不寄信', async () => {
  const { call, mailer } = setup({ sheets: { fail: true } });
  for (const [path, body] of [['/api/lead', LEAD], ['/api/waitlist', WAITLIST], ['/api/survey', SURVEY]]) {
    const res = await call({ path, body, ip: '198.51.100.' + path.length });
    assert.ok(res.statusCode >= 500, `${path} 應回 5xx`);
    assert.equal(res.body.success, false);
  }
  assert.equal(mailer.calls.length, 0);
});

test('寄信失敗仍回 200（lead / waitlist），並把 status 標成確認信失敗', async () => {
  const { call, sheets, logs } = setup({ mailer: { fail: true } });
  const a = await call({ body: LEAD });
  const b = await call({ path: '/api/waitlist', body: WAITLIST, ip: '198.51.100.2' });
  assert.equal(a.statusCode, 200);
  assert.equal(b.statusCode, 200);
  assert.equal(sheets.calls.update.length, 2);
  assert.equal(sheets.calls.update[0].value, '待處理（確認信失敗）');
  assert.equal(sheets.calls.update[0].row, 7);
  assert.ok(logs.some((l) => JSON.parse(l).message === 'mail_failed'));
});

test('MAIL_ENABLED=false 時不寄信', async () => {
  const { call, mailer } = setup({ config: { mailEnabled: false } });
  assert.equal((await call({ body: LEAD })).statusCode, 200);
  assert.equal(mailer.calls.length, 0);
});

test('honeypot 欄位有值 → 200 但不寫 Sheet、不呼叫 Turnstile', async () => {
  const { call, sheets, turnstileCalls } = setup();
  const res = await call({ body: { ...LEAD, website: 'http://spam.example' } });
  assert.equal(res.statusCode, 200);
  assert.equal(sheets.calls.append.length, 0);
  assert.equal(turnstileCalls.length, 0);
});

test('速率限制：同一 IP 超過每分鐘上限 → 429 + Retry-After', async () => {
  const { call } = setup({ config: { rateLimitPerIpPerMinute: 2 } });
  assert.equal((await call({ body: LEAD })).statusCode, 200);
  assert.equal((await call({ body: LEAD })).statusCode, 200);
  const res = await call({ body: LEAD });
  assert.equal(res.statusCode, 429);
  assert.ok(Number(res.headers['retry-after']) >= 1);
  assert.equal((await call({ body: LEAD, ip: '192.0.2.50' })).statusCode, 200, '其他 IP 不受影響');
});

test('log 不含 PII：email、姓名、表單內容、Turnstile token、IP 原文都不會出現', async () => {
  const { call, logs } = setup({ mailer: { fail: true } });
  await call({ body: LEAD });
  await call({ path: '/api/waitlist', body: WAITLIST, ip: '198.51.100.77' });
  await call({ path: '/api/survey', body: SURVEY, ip: '198.51.100.78' });
  await call({ body: { ...LEAD, email: 'bad' }, ip: '198.51.100.79' });
  const all = logs.join('\n');
  assert.ok(logs.length >= 4);
  for (const secretish of [
    LEAD.email, LEAD.name, LEAD.placeAddress, LEAD.description, LEAD.cfTurnstileToken,
    WAITLIST.email, WAITLIST.name, WAITLIST.note, SURVEY.feedback,
    '203.0.113.9', '198.51.100.77', 'test-refresh-token', 'test-client-secret',
  ]) {
    assert.ok(!all.includes(secretish), `log 不應包含：${secretish}`);
  }
  for (const line of logs) {
    const obj = JSON.parse(line);
    assert.ok(obj.severity && obj.message);
  }
});

test('healthz', async () => {
  const { call } = setup();
  const res = await call({ method: 'GET', path: '/healthz' });
  assert.equal(res.statusCode, 200);
});

test('Cloud Functions 網址形態（前綴函式名稱）也能路由', async () => {
  const { call } = setup();
  assert.equal((await call({ path: '/gbpSeoApi/api/lead', body: LEAD })).statusCode, 200);
});
