# gbp-seo-portfolio

Google 商家檔案 (GBP) SEO 分析服務的作品集網站。透過四大面向量化評分，幫助在地商家找出 Google 地圖曝光弱點並提供具體優化步驟。

🔗 **https://gbp-seo.devfromzero.xyz**

## 功能

- **單頁作品集** — 動態載入分析報告卡片，含 SVG 分數環與標籤分類
- **CTA 表單** — 免費健檢、等候名單、問卷三支表單送到 GCP Cloud Run functions 表單 API（取代已失效的 n8n），API 位址統一設定於 `assets/api-config.js`
- **FAQ 區塊** — 結構化常見問題，優化 AIO / GEO 搜尋呈現
- **SEO 完整配置** — Open Graph、JSON-LD Schema、sitemap、robots.txt
- **GitHub Pages 自動部署** — push to `main` 即上線

## 技術

純 HTML + CSS + vanilla JS，零框架依賴。

## 結構

```
├── index.html                 # 主頁面（one-page portfolio）
├── data/projects.json         # 作品集資料
├── assets/
│   ├── avatar.png             # 頭像
│   └── thumbnails/            # 報告縮圖（預留）
├── example/                   # 範例分析報告
├── robots.txt
├── sitemap.xml
└── .github/workflows/
    └── deploy.yml             # GitHub Pages 部署
```

## 表單 API

三支表單（`template.html` 的免費健檢 CTA 與等候名單、`survey.html` 的問卷）都透過 `assets/api-config.js` 的 `window.GBP_API.post()` 送出：

- `API_BASE` 為空字串時（尚未部署），表單不會送出請求，直接顯示 LINE／WhatsApp 替代聯絡方式。
- 部署 API 後，把 `API_BASE` 改成 Cloud Run functions 網址即可；三支表單共用這一個設定。
- 送出失敗（網路錯誤、非 2xx）顯示替代聯絡方式；回 403「人機驗證失敗」時重置 Turnstile 並提示重新驗證。
- 免費健檢與等候名單的 payload 會附上 `country`（表單既有「商家所在地區」下拉選單的值）；問卷沒有國家欄位。
- API 原始碼在 `gbp-seo-api/`（Cloud Run functions，細節見該目錄的 README）。**尚未部署**，所以前端 `assets/api-config.js` 的 `API_BASE` 仍是空字串。
- Pages 部署只上傳建置後組出的 `_site/`，不包含 `gbp-seo-api/`、`.github/`、`.claude/`、`docs/`、`scripts/`、`template.html`、`build.py`、`.env*` 等（見 `.github/workflows/deploy.yml`）。

`index.html` 由 `build.py` 從 `template.html` 產生，請改 template 後執行 `python3 build.py`。

## 本地開發

```bash
python3 -m http.server 8000
# 開啟 http://localhost:8000
```

## 新增作品

編輯 `data/projects.json`，加入新的物件：

```json
{
  "id": "example-id",
  "name": "商家名稱",
  "category": "業種",
  "location": "城市",
  "score": 75,
  "dimensions": {
    "basicInfo": 80,
    "reviews": 70,
    "photos": 75,
    "keywords": 65
  },
  "tags": ["關鍵字1", "關鍵字2"],
  "reportUrl": "example/report.html",
  "mapsUrl": "https://maps.google.com/...",
  "thumbnail": "assets/thumbnails/example.png"
}
```

## 授權

All rights reserved. 未經許可不得複製、散佈或使用本專案的任何內容。

---

[@dev.from.zero](https://www.threads.com/@dev.from.zero)
