'use strict';

const { applyCors } = require('./cors');
const { validate } = require('./validate');
const { verifyTurnstile } = require('./turnstile');
const { hashIp } = require('./logger');
const { createRateLimiter } = require('./ratelimit');
const emails = require('./emails');

const ROUTE_RE = /\/api\/(lead|waitlist|survey)\/?$/;

const LEAD_ORDER = [
  'ticketId', 'name', 'email', 'gbpInfo', 'placeId', 'placeName', 'placeAddress', 'description',
  'utmSource', 'utmMedium', 'utmCampaign', 'refUrl', 'submittedAt', 'status', 'country',
];
const WAITLIST_ORDER = [
  'ticketId', 'name', 'email', 'gbpInfo', 'placeId', 'placeName', 'placeAddress',
  'utmSource', 'utmMedium', 'utmCampaign', 'refUrl', 'submittedAt', 'status', 'description', 'country',
];
const SURVEY_ORDER = [
  'reportId', 'business_type', 'years', 'manager', 'first_impression', 'valuable_sections', 'clarity',
  'executed', 'pain_points', 'top_goal', 'wishlist', 'dream_service', 'report_price', 'managed_price',
  'lite_budget', 'pay_triggers', 'nps', 'feedback', 'submittedAt', 'refUrl',
];

const SUCCESS_MESSAGE = {
  lead: '已收到你的需求！',
  waitlist: '已加入等候名單！',
  survey: '感謝你的回饋！',
};

function clientIp(req) {
  const xff = (req.get && req.get('x-forwarded-for')) || '';
  const first = xff.split(',')[0].trim();
  return first || req.ip || '';
}

/**
 * 建立 HTTP handler。所有外部相依（Sheets、Gmail、fetch、時間）都由 deps 注入，方便測試。
 * @param {object} deps
 * @param {object} deps.config  loadConfig() 的結果
 * @param {object} deps.sheets  createSheetsClient() 的結果
 * @param {object|null} deps.mailer createGmailMailer() 的結果；MAIL_ENABLED=false 時可為 null
 * @param {object} deps.logger  createLogger() 的結果
 * @param {Function} [deps.fetchImpl] Turnstile siteverify 用
 * @param {Function} [deps.now]
 */
function createApp({ config, sheets, mailer, logger, fetchImpl = fetch, now = () => Date.now() }) {
  const limiter = createRateLimiter({
    perKeyPerMinute: config.rateLimitPerIpPerMinute,
    globalPerMinute: config.rateLimitGlobalPerMinute,
    now,
  });

  const targets = {
    lead: { id: config.leadsSpreadsheetId, sheet: config.leadsSheetName, order: LEAD_ORDER, envName: 'LEADS_SPREADSHEET_ID' },
    waitlist: { id: config.waitlistSpreadsheetId, sheet: config.waitlistSheetName, order: WAITLIST_ORDER, envName: 'WAITLIST_SPREADSHEET_ID' },
    survey: { id: config.surveySpreadsheetId, sheet: config.surveySheetName, order: SURVEY_ORDER, envName: 'SURVEY_SPREADSHEET_ID' },
  };

  function buildRecord(route, data, ticketId) {
    const submittedAt = data.submittedAt || new Date(now()).toISOString();
    if (route === 'lead') {
      return {
        ticketId, name: data.name, email: data.email, gbpInfo: data.gbpInfo,
        placeId: data.placeId, placeName: data.placeName, placeAddress: data.placeAddress,
        description: data.description, utmSource: data.utmSource, utmMedium: data.utmMedium,
        utmCampaign: data.utmCampaign, refUrl: data.refUrl, submittedAt, status: '待處理', country: data.country,
      };
    }
    if (route === 'waitlist') {
      return {
        ticketId, name: data.name, email: data.email, gbpInfo: data.gbpInfo,
        placeId: data.placeId, placeName: data.placeName, placeAddress: data.placeAddress,
        utmSource: data.utmSource, utmMedium: data.utmMedium, utmCampaign: data.utmCampaign,
        refUrl: data.refUrl, submittedAt, status: '等候中',
        description: data.note, // 原 n8n：note 寫入 description 欄
        country: data.country,
      };
    }
    const rec = {};
    for (const k of SURVEY_ORDER) {
      const v = data[k];
      rec[k] = Array.isArray(v) ? v.join(config.surveyArraySeparator) : v;
    }
    rec.submittedAt = submittedAt;
    return rec;
  }

  return async function handler(req, res) {
    const started = now();
    const origin = (req.get && req.get('origin')) || '';
    const path = req.path || '/';
    let route = '';
    const ipHash = hashIp(clientIp(req), config.logIpSalt);

    const reply = (status, body, fields = {}) => {
      const severity = status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info';
      logger[severity]('request', { route, status, latencyMs: now() - started, ipHash, ...fields });
      if (status === 204) return res.status(204).send('');
      return res.status(status).json(body);
    };

    res.set('Cache-Control', 'no-store');
    const corsOk = applyCors(res, origin, config.allowedOrigins);

    if (req.method === 'GET' && /\/healthz\/?$/.test(path)) {
      return res.status(200).json({ ok: true });
    }

    const m = ROUTE_RE.exec(path);
    if (!m) return reply(404, { success: false, message: 'Not found' }, { outcome: 'not_found' });
    route = m[1];

    // 1. Origin 白名單
    if (origin ? !corsOk : !config.allowNoOrigin) {
      return reply(403, { success: false, message: 'Origin not allowed' }, { outcome: 'origin_rejected', origin });
    }
    if (req.method === 'OPTIONS') return reply(204, null, { outcome: 'preflight' });
    if (req.method !== 'POST') {
      res.set('Allow', 'POST, OPTIONS');
      return reply(405, { success: false, message: 'Method not allowed' }, { outcome: 'method_not_allowed' });
    }

    // 設定不完整時一律拒絕（fail closed），只記錄缺少的設定名稱
    const target = targets[route];
    const missingConfig = [];
    if (!config.turnstileSecret) missingConfig.push('TURNSTILE_SECRET_KEY');
    if (!target.id) missingConfig.push(target.envName);
    if (missingConfig.length) {
      return reply(500, { success: false, message: '服務設定未完成' }, { outcome: 'misconfigured', missingConfig });
    }

    // 速率限制（盡力而為）
    const rl = limiter.check(ipHash || 'unknown');
    if (!rl.allowed) {
      res.set('Retry-After', String(rl.retryAfterSec));
      return reply(429, { success: false, message: '請求過於頻繁，請稍後再試' }, { outcome: 'rate_limited' });
    }

    // 2. body 大小上限
    const declared = parseInt((req.get && req.get('content-length')) || '0', 10) || 0;
    const rawLen = req.rawBody ? req.rawBody.length : 0;
    if (declared > config.maxBodyBytes || rawLen > config.maxBodyBytes) {
      return reply(413, { success: false, message: '內容過大' }, { outcome: 'too_large' });
    }

    // 3. JSON 解析與 schema 驗證
    const ctype = ((req.get && req.get('content-type')) || '').toLowerCase();
    if (!ctype.includes('application/json') && !ctype.includes('text/plain')) {
      return reply(415, { success: false, message: 'Unsupported content type' }, { outcome: 'bad_content_type' });
    }
    let body = req.body;
    if (Buffer.isBuffer(body)) body = body.toString('utf8');
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch (e) {
        return reply(400, { success: false, message: '格式錯誤' }, { outcome: 'bad_json' });
      }
    }
    const v = validate(route, body);
    if (!v.ok) {
      return reply(400, { success: false, message: '欄位驗證失敗', errors: v.errors }, { outcome: 'validation_failed', errorCodes: v.errors });
    }
    if (v.honeypot) {
      return reply(200, { success: true, message: SUCCESS_MESSAGE[route] }, { outcome: 'honeypot' });
    }

    // 4. Turnstile 伺服器端驗證
    const ts = await verifyTurnstile({
      secret: config.turnstileSecret,
      token: v.token,
      remoteip: clientIp(req),
      allowedHostnames: config.turnstileAllowedHostnames,
      fetchImpl,
      timeoutMs: config.turnstileTimeoutMs,
    });
    if (!ts.success) {
      if (ts.errorCodes.includes('siteverify-unreachable')) {
        return reply(503, { success: false, message: '驗證服務暫時無法使用，請稍後再試' }, { outcome: 'turnstile_unreachable' });
      }
      return reply(403, { success: false, message: '人機驗證失敗' }, { outcome: 'turnstile_failed', errorCodes: ts.errorCodes });
    }

    // 5. 寫入 Sheets：成功後才回 200
    const ticketId = route === 'survey' ? undefined : now().toString(36).toUpperCase();
    const record = buildRecord(route, v.data, ticketId);
    let appended;
    try {
      appended = await sheets.appendRecord(target.id, target.sheet, record, target.order);
    } catch (err) {
      return reply(502, { success: false, message: '暫時無法儲存，請改用其他方式聯繫' }, {
        outcome: 'sheet_failed', ticketId, errorCode: err && err.name, httpStatus: err && err.httpStatus,
      });
    }
    if (appended.missingHeaders && appended.missingHeaders.length) {
      logger.warn('sheet_missing_headers', { route, ticketId, missingHeaders: appended.missingHeaders });
    }

    // 6. 確認信（問卷不寄）；失敗不影響 200
    let mailOutcome = 'skipped';
    if (route !== 'survey' && config.mailEnabled && mailer) {
      const tpl = route === 'lead' ? emails.leadConfirmation : emails.waitlistConfirmation;
      const { subject, html } = tpl({ ...v.data, ticketId }, { siteUrl: config.siteUrl });
      try {
        await mailer.send({ to: v.data.email, subject, html });
        mailOutcome = 'sent';
      } catch (err) {
        mailOutcome = 'failed';
        logger.error('mail_failed', { route, ticketId, errorCode: err && (err.code || err.name), httpStatus: err && err.httpStatus });
        const statusCol = appended.headers ? appended.headers.indexOf('status') : -1;
        if (config.markMailFailureInSheet && appended.row && statusCol >= 0) {
          try {
            await sheets.updateCell(target.id, target.sheet, statusCol, appended.row, `${record.status}（確認信失敗）`);
          } catch (e) {
            logger.error('mark_status_failed', { route, ticketId, errorCode: e && e.name, httpStatus: e && e.httpStatus });
          }
        }
      }
    }

    const out = { success: true, message: SUCCESS_MESSAGE[route] };
    if (ticketId) out.ticketId = ticketId;
    return reply(200, out, { outcome: 'ok', ticketId, step: `mail:${mailOutcome}` });
  };
}

module.exports = { createApp, LEAD_ORDER, WAITLIST_ORDER, SURVEY_ORDER };
