'use strict';

/**
 * 單一實例記憶體內的固定視窗速率限制（盡力而為）。
 * Cloud Run 可能有多個實例，因此不是嚴格的全域限制；搭配 --max-instances 與 Turnstile 使用。
 */
function createRateLimiter({ perKeyPerMinute, globalPerMinute, now = () => Date.now() }) {
  const windowMs = 60 * 1000;
  let windowStart = now();
  let globalCount = 0;
  let counts = new Map();

  function roll() {
    const t = now();
    if (t - windowStart >= windowMs) {
      windowStart = t;
      globalCount = 0;
      counts = new Map();
    }
  }

  return {
    /** 回傳 { allowed, retryAfterSec } */
    check(key) {
      roll();
      const retryAfterSec = Math.max(1, Math.ceil((windowStart + windowMs - now()) / 1000));
      if (globalCount >= globalPerMinute) return { allowed: false, retryAfterSec };
      const c = counts.get(key) || 0;
      if (c >= perKeyPerMinute) return { allowed: false, retryAfterSec };
      counts.set(key, c + 1);
      globalCount += 1;
      return { allowed: true, retryAfterSec: 0 };
    },
  };
}

module.exports = { createRateLimiter };
