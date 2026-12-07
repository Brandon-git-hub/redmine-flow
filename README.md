<p align="center">
  <img src="vscode-extension/media/icon.png" width="96" alt="Redmine Flow icon" />
</p>

<h1 align="center">Redmine Flow</h1>

<p align="center">
  VSCode Extension + CLI + Excel 週月報自動化工具<br />
  免開瀏覽器，在 VSCode 裡看單、開單、記進度、結案、回顧一週與產出週報／月報。
</p>

<p align="center">
  <img src="docs/images/sidebar.png" width="560" alt="Redmine Flow 側邊欄：依狀態分組的單號清單" />
</p>

---

## 功能一覽

| | |
|---|---|
| **狀態分組側邊欄** | 依 `In Progress` → `To Do` → `Pending` → `Suspend` 分組；行內快速記進度、改狀態、結案；狀態列顯示進行中單號 |
| **Issue 詳情分頁** | 描述與留言以 Markdown 呈現，留言內的截圖直接顯示；可直接改狀態、優先權、進度、預計完成日與送出留言 |
| **週回顧** | 條列某週「完成」與「有進展」的單號及每則紀錄，一鍵複製 Markdown 貼到週會或 Email |
| **Excel 週報／月報** | 一鍵產出，保留既有範本格式與歷史分頁；月報同時產出 Markdown 草稿 |
| **終端機 CLI** | 不開 VSCode 也能看單、開單、更新、結案、週回顧與產報表 |

### Issue 詳情分頁
<img src="docs/images/detail.png" width="760" alt="Issue 詳情分頁：快速編輯、Markdown 描述、附件預覽與歷史留言" />

### 週回顧
<img src="docs/images/review.png" width="760" alt="週回顧分頁：本週完成與有進展的單號及紀錄" />

> 截圖皆為虛構的範例資料，可用 `node docs/screenshots/make.js` 重新產生，產生前會自動做隱私檢查（見 [docs/screenshots/README.md](docs/screenshots/README.md)）。

---

## 快速設定

1. 複製 `.env.example` 為 `.env` 並填入你的 Redmine 網址、API Key、專案識別碼與報表資料夾：
   ```powershell
   Copy-Item .env.example .env
   ```
2. 安裝 Python 相依套件：
   ```powershell
   pip install requests openpyxl
   ```
3. （選配）在 PowerShell `$PROFILE` 載入捷徑指令：
   ```powershell
   . "<repo路徑>\profile.ps1"
   ```

---

## 1. VSCode Extension (`vscode-extension/`)

### 打包與本機安裝（免 npm 亦可直接部署）
```powershell
cd vscode-extension

# 安裝至預設 VSCode Profile
.\deploy.ps1

# 或指定安裝至特定 VSCode Profile
.\deploy.ps1 -Profile "YourProfileName"
```
安裝完成後在 VSCode 按 `Ctrl + Shift + P` → `Developer: Reload Window`，並在設定中填入：
- `redmineFlow.url`
- `redmineFlow.apiKey`
- `redmineFlow.projectIdentifier`
- `redmineFlow.rmflowScriptPath`（指向本專案 `rmflow.py` 完整路徑）
- `redmineFlow.pythonPath`（若使用 Conda / venv，請指定該環境的 `python.exe`）

---

## 2. 終端機 CLI（選配）

### 終端機看單 / 開單 / 更新 / 結案
```powershell
rmls                                                    # 列出未結案單號
rmls -q 行銷                                            # 關鍵字查詢
rmnew "[行銷] 春季促銷活動頁上線" -t Task -c 行銷 -p High
rmup 1001 -d 80 -s "In Progress" -n "活動文案已定稿" -H 2.5
rmclose 1001 -n "活動頁已上線" -H 1
rmmeta                                                  # 查詢可用的 Tracker / Category
```

### 週回顧
```powershell
rmreview                      # 本週完成與有進展的單號 + 紀錄（Markdown）
rmreview --prev 1             # 上週
rmreview --date 2026-11-18    # 包含指定日期的那一週
rmreview --format json        # JSON（VSCode 週回顧分頁使用）
```

輸出範例：
```markdown
# 週回顧 2026/11/30 – 12/06（第 49 週）

## 完成 (3)
- **#1009 [財務] Q1 部門預算初稿**（完成於 2026-12-01）
  - 11/30：完成百分比：60% → 90%；彙整各部門需求，總額較去年同期 -5%
  - 12/01：狀態：In Progress → Closed；完成百分比：90% → 100%；已送主管簽核並通過
...

## 有進展 (3)
- **#1007 [財務] 11 月費用報銷彙整**（In Progress · 100%）
  - 12/02 Mia Lin：業務部還有 3 張單據未附發票，請協助追蹤
  - 12/02：完成百分比：80% → 100%；單據已補齊，明細表已交給 Mia 確認後結案
...
```

### 一鍵產出週報 / 月報 Excel
```powershell
rmweek                        # 產出本週週報 (WeeklyReport_YYYYMMDD.xlsx)
rmweek --date 2026-11-27      # 產出指定週次週報
rmmonth                       # 產出當月月報 Excel + Markdown 草稿
rmmonth --month 2026-11       # 產出指定月份月報
```

### 「完成」與「有進展」的判定（週回顧、週報、月報共用，見 `activity.py`）
- 範圍：只列**指派給我**，或我在期間內**寫過留言／變更**（或建立）的單號。週次一律為週一～週日。
- **完成**：狀態為 `Closed`，且結案日落在期間內。
- **有進展**：期間內有留言或變更、但未在期間內結案的單號（含 100% 但尚未結案者）。
- 留言中貼上的截圖（`![](...)`）會在報表中略去。

### 月報分組（`.env`，選配）
月報依「主旨中的代號」或「分類」分組。代號格式和分類是各團隊自己的規則，請寫在 `.env`，不要寫進程式碼：

| 設定 | 說明 | 範例 |
|---|---|---|
| `MONTHLY_GROUP_PATTERN` | Regex；主旨中符合的代號作為群組名（取第一個 capture group）。未設定時改依分類分組 | `\b([A-Z]{2,5}-\d{1,4})\b` |
| `MONTHLY_MISC_CATEGORIES` | 這些分類合併成一組，排在最後 | `行政,人資` |
| `MONTHLY_MISC_GROUP` | 上述合併群組的名稱（預設 `Misc`） | `其他庶務` |
| `DEFAULT_CATEGORY` | `rmnew` 未指定 `-c` 時使用的分類（預設不帶分類） | `行銷` |
