'use strict';

/**
 * 確認信範本。主旨與文案沿用原 n8n Gmail 節點；版面簡化。
 * 所有使用者輸入都做 HTML escape（原 n8n 範本直接插值，未 escape）。
 */

function esc(v) {
  return String(v === undefined || v === null ? '' : v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function layout({ siteUrl, title, subtitle, bodyHtml }) {
  return `<!DOCTYPE html><html lang="zh-TW"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;background:#F8F9FA;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','Noto Sans TC',sans-serif;color:#202124;line-height:1.7;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F8F9FA;"><tr><td align="center" style="padding:40px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FFFFFF;border-radius:16px;border:1px solid #DADCE0;">
<tr><td style="padding:36px 32px 20px;text-align:center;background:linear-gradient(135deg,#FFFFFF 0%,#E8F0FE 100%);border-radius:16px 16px 0 0;">
<img src="${esc(siteUrl)}/assets/avatar.png" alt="GBP SEO" width="48" height="48" style="border-radius:12px;display:inline-block;margin-bottom:16px;">
<h1 style="margin:0;font-size:22px;font-weight:800;">${esc(title)}</h1>
<p style="margin:8px 0 0;font-size:14px;color:#5F6368;">${esc(subtitle)}</p>
</td></tr>
<tr><td style="padding:24px 32px 8px;font-size:15px;">${bodyHtml}</td></tr>
<tr><td style="padding:16px 32px 32px;font-size:12px;color:#9AA0A6;text-align:center;">此信件由系統自動發送。如有疑問，歡迎直接回覆此信。<br>&copy; 2026 GBP SEO 分析服務</td></tr>
</table></td></tr></table></body></html>`;
}

function infoTable(rows) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F8F9FA;border:1px solid #DADCE0;border-radius:12px;margin:8px 0 20px;"><tr><td style="padding:16px 20px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows
    .map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;font-size:13px;color:#9AA0A6;vertical-align:top;white-space:nowrap;">${esc(k)}</td><td style="padding:4px 0;font-size:13px;">${esc(v)}</td></tr>`)
    .join('')}</table></td></tr></table>`;
}

function steps(items) {
  return `<h3 style="margin:8px 0 12px;font-size:15px;">接下來會發生什麼？</h3><ol style="margin:0 0 8px;padding-left:20px;font-size:14px;color:#5F6368;">${items
    .map(([t, d]) => `<li style="margin-bottom:8px;"><strong style="color:#202124;">${esc(t)}</strong><br>${esc(d)}</li>`)
    .join('')}</ol>`;
}

function leadConfirmation(data, { siteUrl }) {
  return {
    subject: '已收到您的 Google 商家檔案健檢需求！',
    html: layout({
      siteUrl,
      title: '已收到您的健檢需求！',
      subtitle: '報告正在製作中，完成後將寄送至您的信箱',
      bodyHtml:
        `<p style="margin:0 0 16px;">${esc(data.name)}，你好！</p>` +
        `<p style="margin:0 0 8px;color:#5F6368;">感謝你提交 Google 商家檔案健檢需求。以下是你提交的資訊：</p>` +
        infoTable([
          ['商家名稱', data.placeName || data.gbpInfo],
          ['地址', data.placeAddress],
        ]) +
        steps([
          ['分析中', '四大面向深度掃描：基本資訊、評論、照片、關鍵字'],
          ['產出專屬報告', '含 GBP Score 量化評分與具體優化步驟'],
          ['報告寄送至信箱', '通常 2–3 個工作天內完成，請留意信箱'],
        ]),
    }),
  };
}

function waitlistConfirmation(data, { siteUrl }) {
  return {
    subject: '已把您加入「Google 商家檔案優化專業代操」等候名單！',
    html: layout({
      siteUrl,
      title: '已加入等候名單！',
      subtitle: '目前名額有限，開放時會第一時間通知你',
      bodyHtml:
        `<p style="margin:0 0 16px;">${esc(data.name)}，你好！</p>` +
        `<p style="margin:0 0 8px;color:#5F6368;">感謝你對「專業代操方案」的興趣。我們已收到你的申請，以下是你提交的資訊：</p>` +
        infoTable([
          ['申請編號', data.ticketId],
          ['商家名稱', data.placeName || data.gbpInfo],
          ['地址', data.placeAddress],
          ['方案', '專業代操方案'],
        ]) +
        steps([
          ['已加入名單', '你的資料已記錄，目前名額有限，會依序通知'],
          ['名額釋出通知', '當有新名額開放時，我們會透過 Email 通知你'],
          ['開始合作', '確認合作後，首月立即啟動完整建置與優化'],
        ]),
    }),
  };
}

module.exports = { leadConfirmation, waitlistConfirmation, esc };
