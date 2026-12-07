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

## 安裝

### 1. 取得專案與 Python 套件
週回顧、週報與月報由本專案的 `rmflow.py` 產生，extension 會在背景呼叫它，所以需要先準備專案與 Python 環境：
```powershell
git clone https://github.com/Brandon-git-hub/redmine-flow.git
pip install requests openpyxl
```

### 2. 安裝 VSCode Extension
1. 從 [GitHub Releases](https://github.com/Brandon-git-hub/redmine-flow/releases) 下載 `redmine-flow-x.y.z.vsix`。
2. 在 VSCode 的擴充功能面板點 `⋯` → **Install from VSIX...**，選擇剛下載的檔案。
   也可以在終端機執行 `code --install-extension redmine-flow-x.y.z.vsix`。

### 3. 設定（VSCode 設定，搜尋 `redmineFlow`）
所有設定都在 VSCode 裡完成，不需要 `.env`。extension 呼叫 `rmflow.py` 時會自動帶入這些設定。

| 設定 | 說明 |
|---|---|
| `redmineFlow.url` | Redmine 網址（必填） |
| `redmineFlow.apiKey` | Redmine API Key（必填；Redmine 右上「我的帳戶」→ API 存取金鑰） |
| `redmineFlow.projectIdentifier` | 專案識別碼（必填） |
| `redmineFlow.rmflowScriptPath` | 本專案 `rmflow.py` 的完整路徑（週回顧、報表需要） |
| `redmineFlow.pythonPath` | Python 執行檔；使用 Conda / venv 時請指定該環境的 `python.exe` |
| `redmineFlow.userId` | 開新單時的預設負責人（0：不指定） |
| `redmineFlow.outputDir` / `templateDir` | 報表輸出資料夾／Excel 範本資料夾（預設：`rmflow.py` 旁的 `reports/`、`templates/`） |
| `redmineFlow.weeklyPrefix` / `monthlyPrefix` | 週報／月報檔名前綴（預設 `WeeklyReport_`／`MonthlyReport_`） |
| `redmineFlow.weeklyExcludeStatuses` | 週報要排除的狀態，例如 `["Suspend"]` |
| `redmineFlow.monthlyGroupPattern` 等 | 月報分組規則，見下方「[月報分組](#月報分組選配)」 |

`settings.json` 範例：
```jsonc
{
  "redmineFlow.url": "https://redmine.example.com",
  "redmineFlow.apiKey": "your_api_key",
  "redmineFlow.projectIdentifier": "my-project",
  "redmineFlow.rmflowScriptPath": "C:\\tools\\redmine-flow\\rmflow.py",
  "redmineFlow.outputDir": "D:\\Reports"
}
```

---

## 終端機 CLI（選配）
不開 VSCode、直接在終端機使用時，CLI 改從專案根目錄的 `.env` 讀取設定（欄位意義與上表相同）：
```powershell
Copy-Item .env.example .env      # 填入網址、API Key、專案識別碼
. "<repo路徑>\profile.ps1"       # 在 PowerShell $PROFILE 載入 rm* 捷徑指令
```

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

### 月報分組（選配）
月報依「主旨中的代號」或「分類」分組。代號格式和分類是各團隊自己的規則，請寫在設定裡，不要寫進程式碼：

| VSCode 設定 | CLI（`.env`） | 說明 | 範例 |
|---|---|---|---|
| `redmineFlow.monthlyGroupPattern` | `MONTHLY_GROUP_PATTERN` | Regex；主旨中符合的代號作為群組名（取第一個 capture group）。未設定時改依分類分組 | `\b([A-Z]{2,5}-\d{1,4})\b` |
| `redmineFlow.monthlyMiscCategories` | `MONTHLY_MISC_CATEGORIES` | 這些分類合併成一組，排在最後 | `["行政", "人資"]`／`行政,人資` |
| `redmineFlow.monthlyMiscGroup` | `MONTHLY_MISC_GROUP` | 上述合併群組的名稱（預設 `Misc`） | `其他庶務` |
| — | `DEFAULT_CATEGORY` | `rmnew` 未指定 `-c` 時使用的分類（預設不帶分類） | `行銷` |

兩邊都有設定時，以 VSCode 設定為準。

---

## 開發：打包 Extension
修改 `vscode-extension/src` 後重新建置 `dist`，再打包成 `.vsix` 並安裝到本機 VSCode（`deploy.ps1` 用 Python 打包，不需要 npm／vsce）：
```powershell
cd vscode-extension
.\deploy.ps1                          # 打包並安裝到預設 Profile
.\deploy.ps1 -Profile "ProfileName"   # 安裝到指定 Profile
```
發佈新版時，把產生的 `redmine-flow-x.y.z.vsix` 附加到 GitHub Release，供其他人下載安裝。

README 截圖用 `node docs/screenshots/make.js` 重新產生，見 [docs/screenshots/README.md](docs/screenshots/README.md)。
