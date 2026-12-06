'use strict';

/**
 * Google Sheets REST 用戶端。
 * - 存取權杖由 getAccessToken() 提供（正式環境用 ADC：Cloud Run 的 runtime service account），
 *   不使用任何 service account key 檔。
 * - 以第 1 列表頭對應欄位（等同原 n8n「autoMapInputData」依欄名寫入），表頭為空時才用預設欄序。
 * - valueInputOption=RAW：使用者輸入以純文字寫入，避免以 "=" 開頭的內容被當成公式執行。
 */

const API = 'https://sheets.googleapis.com/v4/spreadsheets';

class SheetsError extends Error {
  constructor(message, httpStatus) {
    super(message);
    this.name = 'SheetsError';
    this.httpStatus = httpStatus;
  }
}

function quoteSheet(name) {
  return `'${String(name).replace(/'/g, "''")}'`;
}

function columnLetter(index) {
  let n = index + 1;
  let s = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** 從 "'客戶名單'!A12:O12" 取出列號 12 */
function rowFromRange(range) {
  const m = /![A-Z]+(\d+)/.exec(range || '');
  return m ? parseInt(m[1], 10) : null;
}

function createSheetsClient({ getAccessToken, fetchImpl = fetch, timeoutMs = 8000, headerCacheMs = 300000, now = () => Date.now() }) {
  const headerCache = new Map();

  async function call(method, url, body) {
    const token = await getAccessToken();
    let res;
    try {
      res = await fetchImpl(url, {
        method,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      throw new SheetsError('sheets_unreachable', 0);
    }
    if (!res.ok) throw new SheetsError('sheets_http_error', res.status);
    return res.json();
  }

  async function getHeaders(spreadsheetId, sheetName) {
    const key = `${spreadsheetId}|${sheetName}`;
    const hit = headerCache.get(key);
    if (hit && now() - hit.at < headerCacheMs) return hit.headers;
    const range = encodeURIComponent(`${quoteSheet(sheetName)}!1:1`);
    const json = await call('GET', `${API}/${encodeURIComponent(spreadsheetId)}/values/${range}`);
    const headers = (json.values && json.values[0] ? json.values[0] : []).map((h) => String(h).trim());
    headerCache.set(key, { headers, at: now() });
    return headers;
  }

  /**
   * @param {object} record 欄名 → 值
   * @param {string[]} defaultOrder 表頭為空時使用的欄序
   * @returns {Promise<{ row: number|null, headers: string[], missingHeaders: string[] }>}
   */
  async function appendRecord(spreadsheetId, sheetName, record, defaultOrder) {
    let headers = await getHeaders(spreadsheetId, sheetName);
    if (!headers.length) headers = defaultOrder;
    const values = headers.map((h) => (record[h] === undefined || record[h] === null ? '' : String(record[h])));
    const missingHeaders = Object.keys(record).filter((k) => !headers.includes(k));

    const range = encodeURIComponent(`${quoteSheet(sheetName)}!A1`);
    const url = `${API}/${encodeURIComponent(spreadsheetId)}/values/${range}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`;
    const json = await call('POST', url, { values: [values] });
    const row = rowFromRange(json && json.updates && json.updates.updatedRange);
    return { row, headers, missingHeaders };
  }

  async function updateCell(spreadsheetId, sheetName, columnIndex, row, value) {
    const a1 = `${quoteSheet(sheetName)}!${columnLetter(columnIndex)}${row}`;
    const url = `${API}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(a1)}?valueInputOption=RAW`;
    await call('PUT', url, { values: [[String(value)]] });
  }

  return { appendRecord, updateCell, getHeaders };
}

module.exports = { createSheetsClient, SheetsError, columnLetter, rowFromRange, quoteSheet };
