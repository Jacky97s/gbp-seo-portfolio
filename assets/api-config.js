/*
 * GBP SEO 表單 API 設定 —— 三支表單（免費健檢、等候名單、問卷）唯一的 API 設定位置。
 *
 * API_BASE：部署成功後改成 Cloud Run functions 的網址（asia-east1，不含結尾斜線），
 *           例如 `gcloud functions describe gbp-seo-api --gen2 --region=asia-east1 --format='value(serviceConfig.uri)'` 的輸出。
 * 目前維持空字串 = 尚未部署：表單不會送出任何請求，直接顯示替代聯絡方式（LINE／WhatsApp），
 * 避免把資料送到不存在或錯誤的端點。
 * 舊的 n8n webhook（Zeabur）已失效，不再使用。
 */
(function () {
  var API_BASE = ''; // TODO: 部署成功後改成 Cloud Run URL

  function post(key, data) {
    if (!API_BASE) {
      var notConfigured = new Error('api_not_configured');
      notConfigured.status = 0;
      return Promise.reject(notConfigured);
    }
    return fetch(API_BASE + '/api/' + key, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (body) {
        if (!res.ok) {
          var httpErr = new Error('http_' + res.status);
          httpErr.status = res.status;
          httpErr.body = body;
          throw httpErr;
        }
        return body;
      });
    }, function () {
      var netErr = new Error('network_error');
      netErr.status = 0;
      throw netErr;
    });
  }

  /* 403 且後端明確回「人機驗證失敗」才需要重新驗證；其他錯誤一律顯示替代聯絡方式 */
  function isTurnstileError(err) {
    return !!err && err.status === 403 && !!err.body && err.body.message === '人機驗證失敗';
  }

  window.GBP_API = {
    base: API_BASE,
    configured: API_BASE !== '',
    post: post,
    isTurnstileError: isTurnstileError
  };
})();
