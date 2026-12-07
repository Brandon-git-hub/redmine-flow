# README 截圖產生工具

用**虛構的範例資料**加上**真正的 extension 程式碼**（`vscode-extension/dist`），重新產生 `docs/images/` 裡的截圖。

```powershell
node docs/screenshots/make.js            # 產生 HTML → 隱私檢查 → 截圖寫入 docs/images/
node docs/screenshots/make.js --check    # 只做隱私檢查，不寫入圖片
```

執行需求：
- 先建置 `vscode-extension/dist`。
- Microsoft Edge 或 Google Chrome（用 headless 模式截圖）。
- VS Code（借用它內建的 codicon 圖示字型）。

## 檔案

| 檔案 | 用途 |
|---|---|
| `mock-data.js` | 範例資料：側邊欄單號、#1001 詳情（描述、留言、附件圖表）、週回顧 JSON |
| `render.js` | 模擬 `vscode` 模組、Redmine API 與 `rmflow.py review`，產生三個頁面的 HTML |
| `theme.css` | VS Code Dark Modern 的配色變數 |
| `make.js` | 先執行 render，再做隱私檢查，最後用瀏覽器截圖 |

## 修改範例內容

1. 只改 `mock-data.js`。範例內容一律取材自一般行政、商業情境（行銷、財務、業務、行政、人資），**不要放任何真實的單號、人名、產品代號或網址**。
2. 人名、網址只用 `Alex Chen`、`Mia Lin`、`example.com` 這類虛構值。
3. 執行 `node docs/screenshots/make.js`，再打開 `docs/images/*.png` 確認畫面。
4. 版面放不下時，調整 `make.js` 的 `SHOTS` 寬高。

## 隱私檢查

`make.js` 寫入圖片之前，會先掃描 `mock-data.js` 和產生出來的頁面。只要出現下列任一項，就會中止，不寫入圖片：
- 本機 `.env` 的 `PRIVATE_TERMS`（逗號分隔）：公司名、人名、內部主機等絕不能出現的字。
- 本機 `.env` 的 `MONTHLY_GROUP_PATTERN`：真實的單號、產品代號格式（就是月報分組用的那個 regex）。

`.env` 不會進版控，所以這些私有詞彙不會跟著公開。
