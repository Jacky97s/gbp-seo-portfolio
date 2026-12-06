'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { verifyTurnstile, SITEVERIFY_URL } = require('../src/turnstile');
const { createSheetsClient, columnLetter, rowFromRange } = require('../src/sheets');
const { createGmailMailer, buildMime, TOKEN_URL, SEND_URL } = require('../src/gmail');
const { leadConfirmation } = require('../src/emails');
const { createLogger, sanitize } = require('../src/logger');
const { loadConfig, missingRequired } = require('../src/config');
const { DUMMY_SECRET_PASS, DUMMY_SECRET_FAIL } = require('./helpers');

test('verifyTurnstile：送出 secret/response/remoteip 到 siteverify，success 判斷', async () => {
  let seen;
  const fetchImpl = async (url, init) => {
    seen = { url, params: new URLSearchParams(init.body) };
    return { json: async () => ({ success: seen.params.get('secret') === DUMMY_SECRET_PASS, hostname: 'a.example', 'error-codes': [] }) };
  };
  const ok = await verifyTurnstile({ secret: DUMMY_SECRET_PASS, token: 't', remoteip: '192.0.2.1', fetchImpl });
  assert.equal(ok.success, true);
  assert.equal(seen.url, SITEVERIFY_URL);
  assert.equal(seen.params.get('response'), 't');
  assert.equal(seen.params.get('remoteip'), '192.0.2.1');
  const bad = await verifyTurnstile({ secret: DUMMY_SECRET_FAIL, token: 't', fetchImpl });
  assert.equal(bad.success, false);
  const host = await verifyTurnstile({ secret: DUMMY_SECRET_PASS, token: 't', fetchImpl, allowedHostnames: ['b.example'] });
  assert.deepEqual(host.errorCodes, ['hostname-mismatch']);
});

test('verifyTurnstile：網路錯誤 → siteverify-unreachable；沒有 secret → missing-secret', async () => {
  const r = await verifyTurnstile({ secret: 's', token: 't', fetchImpl: async () => { throw new Error('x'); } });
  assert.deepEqual(r.errorCodes, ['siteverify-unreachable']);
  const m = await verifyTurnstile({ secret: '', token: 't', fetchImpl: async () => assert.fail('不應呼叫') });
  assert.deepEqual(m.errorCodes, ['missing-secret']);
});

test('sheets：依表頭欄名對應、RAW 寫入、回傳列號與缺少的表頭', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (init.method === 'GET') return { ok: true, json: async () => ({ values: [['ticketId', 'email', 'status']] }) };
    return { ok: true, json: async () => ({ updates: { updatedRange: "'客戶名單'!A12:C12" } }) };
  };
  const client = createSheetsClient({ getAccessToken: async () => 'tok', fetchImpl });
  const out = await client.appendRecord('sid', '客戶名單', { ticketId: 'T1', email: 'a@b.c', status: '待處理', country: 'tw' }, []);
  assert.equal(out.row, 12);
  assert.deepEqual(out.missingHeaders, ['country']);
  const append = calls.find((c) => c.init.method === 'POST');
  assert.match(append.url, /valueInputOption=RAW/);
  assert.match(append.url, /:append\?/);
  assert.deepEqual(JSON.parse(append.init.body).values, [['T1', 'a@b.c', '待處理']]);
  assert.equal(append.init.headers.Authorization, 'Bearer tok');
  // 表頭快取：第二次不再 GET
  await client.appendRecord('sid', '客戶名單', { ticketId: 'T2' }, []);
  assert.equal(calls.filter((c) => c.init.method === 'GET').length, 1);
});

test('sheets：表頭為空時用預設欄序；HTTP 錯誤丟出 SheetsError', async () => {
  const fetchImpl = async (url, init) =>
    init.method === 'GET' ? { ok: true, json: async () => ({}) } : { ok: false, status: 403, json: async () => ({}) };
  const client = createSheetsClient({ getAccessToken: async () => 'tok', fetchImpl });
  await assert.rejects(client.appendRecord('sid', 's', { a: '1' }, ['a']), (e) => e.name === 'SheetsError' && e.httpStatus === 403);
});

test('sheets 工具函式', () => {
  assert.equal(columnLetter(0), 'A');
  assert.equal(columnLetter(13), 'N');
  assert.equal(columnLetter(26), 'AA');
  assert.equal(rowFromRange("'等待名單'!A5:O5"), 5);
  assert.equal(rowFromRange(''), null);
});

test('gmail：refresh token 換 access token 後呼叫 messages.send，token 會快取', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push(url);
    if (url === TOKEN_URL) return { ok: true, json: async () => ({ access_token: 'at', expires_in: 3600 }) };
    assert.equal(url, SEND_URL);
    assert.equal(init.headers.Authorization, 'Bearer at');
    assert.ok(JSON.parse(init.body).raw);
    return { ok: true, json: async () => ({}) };
  };
  const m = createGmailMailer({ clientId: 'c', clientSecret: 's', refreshToken: 'r', from: 'GBP <a@example.test>', fetchImpl });
  await m.send({ to: 'x@example.test', subject: '測試', html: '<p>hi</p>' });
  await m.send({ to: 'x@example.test', subject: '測試', html: '<p>hi</p>' });
  assert.equal(calls.filter((u) => u === TOKEN_URL).length, 1);
});

test('gmail：token 失敗丟出 MailError；MIME 擋 header injection、主旨 RFC2047 編碼', async () => {
  const m = createGmailMailer({ clientId: 'c', clientSecret: 's', refreshToken: 'r', from: 'a@example.test', fetchImpl: async () => ({ ok: false, status: 400 }) });
  await assert.rejects(m.send({ to: 'x@example.test', subject: 's', html: '' }), (e) => e.code === 'token_refresh_failed');
  assert.throws(() => buildMime({ from: 'a@example.test', to: 'x@example.test\r\nBcc: z@example.test', subject: 's', html: '' }));
  assert.match(buildMime({ from: 'a@example.test', to: 'x@example.test', subject: '中文主旨', html: '' }), /Subject: =\?UTF-8\?B\?/);
});

test('確認信會 escape 使用者輸入', () => {
  const { html } = leadConfirmation({ name: '<script>alert(1)</script>', placeName: 'A&B' }, { siteUrl: 'https://example.test' });
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('A&amp;B'));
});

test('logger 只輸出白名單欄位', () => {
  const lines = [];
  const log = createLogger((l) => lines.push(l));
  log.info('x', { route: 'lead', email: 'a@b.c', name: 'n', body: { a: 1 }, ticketId: 'T' });
  const obj = JSON.parse(lines[0]);
  assert.equal(obj.route, 'lead');
  assert.equal(obj.ticketId, 'T');
  assert.equal(obj.email, undefined);
  assert.equal(obj.name, undefined);
  assert.equal(obj.body, undefined);
  assert.deepEqual(sanitize({ password: 'p' }), {});
});

test('config：預設值與必要設定檢查（只回名稱）', () => {
  const c = loadConfig({});
  assert.deepEqual(c.allowedOrigins, ['https://gbp-seo.devfromzero.xyz']);
  assert.equal(c.mailEnabled, false, '預設不寄信');
  assert.equal(c.maxBodyBytes, 16384);
  assert.deepEqual(missingRequired(c), ['TURNSTILE_SECRET_KEY', 'LEADS_SPREADSHEET_ID', 'WAITLIST_SPREADSHEET_ID', 'SURVEY_SPREADSHEET_ID']);
  const c2 = loadConfig({ ALLOWED_ORIGINS: 'https://a.example, http://localhost:8000' });
  assert.deepEqual(c2.allowedOrigins, ['https://a.example', 'http://localhost:8000']);
});
