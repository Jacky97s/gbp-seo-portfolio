# gbp-seo-api

GBP SEO 網站（`gbp-seo-portfolio`，GitHub Pages 靜態站）的表單 API。用來取代已經失效的 n8n webhook。

- 平台：**Cloud Run functions（第 2 代）**，Node.js 22，Functions Framework，單一 HTTP 函式 `gbpSeoApi`
- Region：**`asia-east1`**
- `min-instances` **維持 0**：不建立常駐實例，也不建立 Load Balancer 或自訂網域對應等會收費的資源

> 狀態：程式碼與測試已完成，**尚未部署**。原因是 gcloud 需要重新登入，而且 GCP 專案和帳單狀態還沒確認。
>
> 存放位置：目前放在網站 repo `gbp-seo-portfolio` 的 `gbp-seo-api/` 子目錄保存（主要副本）。網站的 Pages workflow 只上傳 `_site/`，**不會**把這個目錄公開到網站。之後若改放獨立 private repo，整個目錄搬過去即可。
> 若要在網站 repo 內用 GitHub Actions 部署 API，`deploy/github-actions-deploy.yml.example` 需要加上 `defaults.run.working-directory: gbp-seo-api`、`--source=.`（相對於該目錄）、`setup-node` 的 `cache-dependency-path: gbp-seo-api/package-lock.json`，以及 `on.push.paths: ['gbp-seo-api/**']`。

## 端點

| 方法與路徑 | 用途 | 對應原 n8n workflow | 寫入（預設分頁名） | 確認信 |
|---|---|---|---|---|
| `POST /api/lead` | 免費健檢 CTA | GBP SEO - 自動化分析與跟進流程（`dCecPZjKdQjO66q7`，啟用版） | `LEADS_SPREADSHEET_ID` / `客戶名單` | 有 |
| `POST /api/waitlist` | 代操方案等候名單 | GBP-SEO - 加入等候名單流程（`c85CAuLVgQVOvdvn`） | `WAITLIST_SPREADSHEET_ID`（未設定時沿用 LEADS）/ `等待名單` | 有 |
| `POST /api/survey` | 報告讀後問卷 | GBP-SEO - 問卷調查（`ak46dPwkbBaWlX4r`） | `SURVEY_SPREADSHEET_ID` / `問卷調查` | **無**（和原流程一致） |
| `OPTIONS /api/*` | CORS preflight | — | — | — |
| `GET /healthz` | 健康檢查 | — | — | — |

每個 POST 的處理順序：
1. 檢查 Origin 是否在白名單
2. 速率限制
3. 檢查 body 大小（預設 16 KB）
4. 解析 JSON，做欄位驗證
5. honeypot 檢查（隱藏欄位 `website`）
6. **伺服器端 Turnstile siteverify**
7. **寫入 Google Sheets，成功後才回 200**
8. 寄確認信。寄信失敗**不影響** 200，只記錄錯誤代碼，並把該列的 status 標成「…（確認信失敗）」

原 n8n 是先回 200、再寫 Sheet，寫入失敗時會靜默丟件；這裡改成寫入成功後才回 200。

回應狀態碼對照（前端只看 `res.ok`）：

| 狀態碼 | 意義 |
|---|---|
| 200 | `{success:true, message, ticketId?}` |
| 400 | 欄位驗證失敗，`errors` 只列欄位名稱 |
| 403 | 人機驗證失敗（`{success:false, message:"人機驗證失敗"}`），或 Origin 不在白名單 |
| 405 | 方法不允許 |
| 413 | 內容過大 |
| 415 | 不支援的 Content-Type |
| 429 | 請求過於頻繁（附 `Retry-After`） |
| 500 | 設定不完整（fail closed） |
| 502 | Sheet 寫入失敗 |
| 503 | Turnstile 服務無法連線 |

### Sheet 欄位

- 以**第 1 列表頭的欄名**對應欄位，和原 n8n 的 autoMap 行為相同。表頭空白時才使用預設欄序。
- 使用 `valueInputOption=RAW`：使用者輸入一律以純文字寫入，不會被當成公式執行。
- 各分頁的預設欄序：
  - `客戶名單`：ticketId, name, email, gbpInfo, placeId, placeName, placeAddress, description, utmSource, utmMedium, utmCampaign, refUrl, submittedAt, status, **country**
  - `等待名單`：ticketId, name, email, gbpInfo, placeId, placeName, placeAddress, utmSource, utmMedium, utmCampaign, refUrl, submittedAt, status, description（前端的 `note` 寫在這欄，和原流程相同）, **country**
  - `問卷調查`：reportId, business_type, years, manager, first_impression, valuable_sections, clarity, executed, pain_points, top_goal, wishlist, dream_service, report_price, managed_price, lite_budget, pay_triggers, nps, feedback, submittedAt, refUrl
- **`country` 是新欄位**：請在「客戶名單」「等待名單」的表頭最後一欄手動加上 `country`。如果沒加，資料仍會寫入，只是不含 country，log 會出現 `sheet_missing_headers`（只列欄名）。
- `ticketId` 沿用原 n8n 格式：`Date.now().toString(36).toUpperCase()`。
- 問卷多選欄位用 `SURVEY_ARRAY_SEPARATOR`（預設 `, `）串接。原 Sheet 的實際格式待確認。

### Log 與 PII

- 只輸出白名單欄位：route、status、outcome、ticketId、latencyMs、errorCodes、IP 的加鹽雜湊前 12 碼等。
- **不會記錄** email、姓名、表單內容、Turnstile token、IP 原文，也不會記錄 API 錯誤的完整內容。
- 有自動化測試驗證這一點。

## 本機開發

```bash
npm install
npm test                       # 34 個測試，全部使用 mock，不會對外連線

# 本機啟動（預設不寄信）
cp .env.example .env           # 填入本機測試值；.env 已被 .gitignore 排除
set -a; . ./.env; set +a
npm start                      # http://localhost:8080
```

- 本機 Turnstile 可以使用 Cloudflare 官方公開的**測試用** secret：always pass 是 `1x0000000000000000000000000000000AA`，always fail 是 `2x0000000000000000000000000000000AA`。前端同時要搭配測試用 site key。注意：這仍然會呼叫 Cloudflare siteverify。
- 本機要寫入 Sheets 時，先執行 `gcloud auth application-default login --scopes=https://www.googleapis.com/auth/spreadsheets,https://www.googleapis.com/auth/cloud-platform`，並且**只用測試用的試算表複本**。
- 若網站用 `python3 -m http.server 8000` 在本機跑，記得設定 `ALLOWED_ORIGINS=http://localhost:8000`。

## 環境變數與 Secret

| 名稱 | 類型 | 說明 |
|---|---|---|
| `TURNSTILE_SECRET_KEY` | **Secret Manager** | Turnstile secret。**必須使用 Jacky 在 Cloudflare 輪替後的新值**，因為舊值已經以明文出現在 n8n workflow 備份中 |
| `GMAIL_OAUTH_CLIENT_ID` / `GMAIL_OAUTH_CLIENT_SECRET` / `GMAIL_OAUTH_REFRESH_TOKEN` | **Secret Manager** | Gmail API 寄信用，scope 只需要 `gmail.send`。OAuth 同意畫面要設成「正式版」，否則 refresh token 7 天就會失效。只有 `MAIL_ENABLED=true` 時需要 |
| `ALLOWED_ORIGINS` | 環境變數 | CORS 白名單，逗號分隔。預設是 repo 中已出現的 `https://gbp-seo.devfromzero.xyz`。**正式 domain 仍待確認** |
| `TURNSTILE_ALLOWED_HOSTNAMES` | 環境變數 | 選填，限制 siteverify 回傳的 hostname |
| `LEADS_SPREADSHEET_ID` / `WAITLIST_SPREADSHEET_ID` / `SURVEY_SPREADSHEET_ID` | 環境變數 | 試算表 ID。不算秘密，但**不要寫進 git**，放在 `deploy/env.prod.yaml`（已被 gitignore）或 CI variables |
| `LEADS_SHEET_NAME` / `WAITLIST_SHEET_NAME` / `SURVEY_SHEET_NAME` | 環境變數 | 分頁名稱，預設是 `客戶名單`、`等待名單`、`問卷調查` |
| `MAIL_ENABLED` / `MAIL_FROM` | 環境變數 | 預設 `false` |
| `RATE_LIMIT_PER_IP_PER_MINUTE` / `RATE_LIMIT_GLOBAL_PER_MINUTE` | 環境變數 | 預設 5 / 60。這是單一實例內的限制，屬於盡力而為 |
| `LOG_IP_SALT` | 環境變數 | IP 雜湊用的鹽值 |

完整清單見 `.env.example`。

## 部署（`asia-east1`，免費額度內，**尚未執行**）

### 0. 前置確認（任何一步會產生費用就停下）

```bash
gcloud auth login                        # 互動式登入，帳號 jacky@program.com.tw
gcloud config set project <PROJECT_ID>
gcloud billing projects describe <PROJECT_ID>   # 看 billingEnabled；Cloud Run functions／Cloud Build 需要專案已綁定帳單
```

建議先設定預算警示（例如每月 US$1 到 US$5）。

### 1. 開啟 API

```bash
gcloud services enable run.googleapis.com cloudfunctions.googleapis.com cloudbuild.googleapis.com \
  artifactregistry.googleapis.com secretmanager.googleapis.com sheets.googleapis.com gmail.googleapis.com \
  iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com
```

### 2. Runtime service account（不建立 key）

```bash
gcloud iam service-accounts create gbp-seo-api-runtime --display-name="gbp-seo-api runtime"
```

到 Google Sheets 把試算表**共用**給 `gbp-seo-api-runtime@<PROJECT_ID>.iam.gserviceaccount.com`，權限選「編輯者」。

### 3. Secret Manager（值不要出現在 shell history 或檔案裡）

```bash
read -rs TS && printf '%s' "$TS" | gcloud secrets create TURNSTILE_SECRET_KEY \
  --replication-policy=user-managed --locations=asia-east1 --data-file=- && unset TS
gcloud secrets add-iam-policy-binding TURNSTILE_SECRET_KEY \
  --member="serviceAccount:gbp-seo-api-runtime@<PROJECT_ID>.iam.gserviceaccount.com" \
  --role="roles/secretmanager.secretAccessor"
```

Gmail 的三個 `GMAIL_OAUTH_*` secret 照同樣方式建立。若暫時不寄信，就略過這三個，並把它們從下面的 `--set-secrets` 拿掉。

### 4. 部署

```bash
cp deploy/env.example.yaml deploy/env.prod.yaml   # 填入真實的試算表 ID 等；這個檔不要提交

gcloud functions deploy gbp-seo-api \
  --gen2 --region=asia-east1 --runtime=nodejs22 \
  --source=. --entry-point=gbpSeoApi --trigger-http --allow-unauthenticated \
  --service-account=gbp-seo-api-runtime@<PROJECT_ID>.iam.gserviceaccount.com \
  --min-instances=0 --max-instances=2 --concurrency=20 --cpu=1 --memory=256Mi --timeout=30s \
  --env-vars-file=deploy/env.prod.yaml \
  --set-secrets="TURNSTILE_SECRET_KEY=TURNSTILE_SECRET_KEY:latest,GMAIL_OAUTH_CLIENT_ID=GMAIL_OAUTH_CLIENT_ID:latest,GMAIL_OAUTH_CLIENT_SECRET=GMAIL_OAUTH_CLIENT_SECRET:latest,GMAIL_OAUTH_REFRESH_TOKEN=GMAIL_OAUTH_REFRESH_TOKEN:latest"
```

### 5. Artifact Registry 清理政策（避免映像檔超過免費儲存額度）

```bash
gcloud artifacts repositories set-cleanup-policies gcf-artifacts \
  --location=asia-east1 --policy=deploy/ar-cleanup-policy.json
```

### 6. 驗證

部署後取得網址：

```bash
gcloud functions describe gbp-seo-api --gen2 --region=asia-east1 --format='value(serviceConfig.uri)'
```

把這個網址填進網站 `assets/api-config.js` 的 `API_BASE`。

### CI（範本）

`deploy/github-actions-deploy.yml.example` 是 GitHub Actions 搭配 Workload Identity Federation 的範本，**尚未接上任何真實專案或 WIF**。之後若把本 API 放進獨立的 private repo，再複製到 `.github/workflows/`。

- Deployer SA 需要的角色：`roles/cloudfunctions.developer`、`roles/run.admin`（設定 allow-unauthenticated 需要）、只綁在 runtime SA 上的 `roles/iam.serviceAccountUser`、`roles/cloudbuild.builds.editor`、`roles/artifactregistry.writer`
- WIF：在 deployer SA 上，對限定 repo 和 branch 的 principalSet 授予 `roles/iam.workloadIdentityUser`
- **不使用 service account JSON key**

## 費用（估算，不是保證，以 GCP 官方計價頁為準）

- 本站表單流量極低（估算每月數十到數百次）。Cloud Run 和 Cloud Run functions 的免費額度（每月約 200 萬次請求，加上一定量的 vCPU 秒和 GiB 秒）遠高於此。
- Secret Manager（少量 secret 版本和存取次數）、Cloud Build（每月免費建置分鐘）、Artifact Registry（0.5 GB 免費儲存，需要設定清理政策）也預期在免費額度內。
- 前提是專案**必須先綁定帳單帳戶**，綁定本身不收費，超出免費額度才計費。務必設定預算警示。
- 不使用：min-instances、Load Balancer、Cloud Armor、自訂網域對應、Cloud Scheduler。

## 不在範圍內

- 自動產生報告、14 天跟進、Cloud Scheduler。原 n8n 備份顯示這些從未上線。
- 「寄送健檢報告」的手動流程（待 Jacky 決定替代方式）。
- 多國版。
