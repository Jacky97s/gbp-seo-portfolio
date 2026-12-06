'use strict';

/**
 * 三支表單的欄位驗證。欄位名稱與前端 payload、原 n8n workflow 一致。
 * 未知欄位一律丟棄（不寫入 Sheet）。
 */

const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;
const COUNTRY_RE = /^[a-z]{2}$/;

// type: 'string' | 'email' | 'country' | 'stringOrArray'
const COMMON_TRACKING = {
  utmSource: { type: 'string', max: 200 },
  utmMedium: { type: 'string', max: 200 },
  utmCampaign: { type: 'string', max: 200 },
  refUrl: { type: 'string', max: 2000 },
  submittedAt: { type: 'string', max: 64 },
};

const SCHEMAS = {
  lead: {
    name: { type: 'string', max: 100, required: true },
    email: { type: 'email', max: 254, required: true },
    gbpInfo: { type: 'string', max: 500, required: true },
    description: { type: 'string', max: 2000 },
    placeId: { type: 'string', max: 300 },
    placeName: { type: 'string', max: 300 },
    placeAddress: { type: 'string', max: 500 },
    country: { type: 'country' },
    ...COMMON_TRACKING,
  },
  waitlist: {
    name: { type: 'string', max: 100, required: true },
    email: { type: 'email', max: 254, required: true },
    gbpInfo: { type: 'string', max: 500, required: true },
    note: { type: 'string', max: 2000 },
    placeId: { type: 'string', max: 300 },
    placeName: { type: 'string', max: 300 },
    placeAddress: { type: 'string', max: 500 },
    country: { type: 'country' },
    ...COMMON_TRACKING,
  },
  survey: {
    reportId: { type: 'string', max: 64 },
    business_type: { type: 'string', max: 300 },
    years: { type: 'string', max: 100 },
    manager: { type: 'string', max: 100 },
    first_impression: { type: 'stringOrArray', max: 2000 },
    valuable_sections: { type: 'stringOrArray', max: 2000 },
    clarity: { type: 'stringOrArray', max: 500 },
    executed: { type: 'stringOrArray', max: 2000 },
    pain_points: { type: 'stringOrArray', max: 2000 },
    top_goal: { type: 'stringOrArray', max: 2000 },
    wishlist: { type: 'stringOrArray', max: 2000 },
    dream_service: { type: 'stringOrArray', max: 2000 },
    report_price: { type: 'stringOrArray', max: 300 },
    managed_price: { type: 'stringOrArray', max: 300 },
    lite_budget: { type: 'stringOrArray', max: 300 },
    pay_triggers: { type: 'stringOrArray', max: 2000 },
    nps: { type: 'string', max: 10 },
    feedback: { type: 'string', max: 4000 },
    submittedAt: { type: 'string', max: 64 },
    refUrl: { type: 'string', max: 2000 },
  },
};

/**
 * @returns {{ ok: true, data: object, token: string, honeypot: boolean } | { ok: false, errors: string[] }}
 * errors 只包含欄位名稱與錯誤類型，不含使用者輸入的值。
 */
function validate(route, body) {
  const schema = SCHEMAS[route];
  if (!schema) return { ok: false, errors: ['unknown_route'] };
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, errors: ['body:not_object'] };
  }

  const errors = [];
  const data = {};

  const token = body.cfTurnstileToken;
  if (typeof token !== 'string' || token.length === 0) errors.push('cfTurnstileToken:required');
  else if (token.length > 2048) errors.push('cfTurnstileToken:too_long');

  for (const [field, rule] of Object.entries(schema)) {
    let v = body[field];
    if (v === undefined || v === null) v = '';

    if (rule.type === 'stringOrArray' && Array.isArray(v)) {
      if (v.length > 50 || v.some((x) => typeof x !== 'string')) {
        errors.push(`${field}:invalid`);
        continue;
      }
      v = v.map((x) => x.trim()).filter(Boolean);
      if (v.join('').length > rule.max) {
        errors.push(`${field}:too_long`);
        continue;
      }
      data[field] = v;
      continue;
    }

    if (typeof v === 'number') v = String(v);
    if (typeof v !== 'string') {
      errors.push(`${field}:invalid`);
      continue;
    }
    v = v.trim();

    if (rule.required && v === '') {
      errors.push(`${field}:required`);
      continue;
    }
    if (rule.max && v.length > rule.max) {
      errors.push(`${field}:too_long`);
      continue;
    }
    if (v !== '' && rule.type === 'email' && !EMAIL_RE.test(v)) {
      errors.push(`${field}:invalid_email`);
      continue;
    }
    if (rule.type === 'country') {
      v = v.toLowerCase();
      if (v !== '' && !COUNTRY_RE.test(v)) {
        errors.push(`${field}:invalid_country`);
        continue;
      }
    }
    data[field] = v;
  }

  if (errors.length) return { ok: false, errors };

  // honeypot：前端隱藏欄位 `website`，真人不會填。
  const honeypot = typeof body.website === 'string' && body.website.trim() !== '';
  return { ok: true, data, token, honeypot };
}

module.exports = { validate, SCHEMAS };
