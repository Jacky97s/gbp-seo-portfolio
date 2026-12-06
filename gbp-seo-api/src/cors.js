'use strict';

/** 只有 Origin 精準符合白名單才回 CORS header；不使用 `*`。 */
function isAllowedOrigin(origin, allowedOrigins) {
  if (!origin) return false;
  return allowedOrigins.includes(origin);
}

function applyCors(res, origin, allowedOrigins) {
  res.set('Vary', 'Origin');
  if (isAllowedOrigin(origin, allowedOrigins)) {
    res.set('Access-Control-Allow-Origin', origin);
    res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type');
    res.set('Access-Control-Max-Age', '3600');
    return true;
  }
  return false;
}

module.exports = { isAllowedOrigin, applyCors };
