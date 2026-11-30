# Redmine Flow — VSCode Extension + CLI + Excel 週月報自動化工具

整合 **VSCode Extension（Redmine Flow）**、**Python CLI** 與 **Excel 週報／月報自動產出**，免開瀏覽器即可完成看單、開單、記進度、改狀態、結案與報表匯出。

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

提供單一側邊欄面板整合所有日常操作：
- **狀態分組側邊欄**：依 `In Progress` → `To Do` → `Pending` → `Suspend` 分組，支援關鍵字篩選與狀態列顯示進行中單號。
- **Issue 詳情分頁（Webview）**：點擊單號開啟詳情頁，檢視描述、子議題、附件與圖片預覽、歷史留言，並直接編輯狀態、優先權、進度、預計完成日與送出留言。
- **快捷按鈕**：開新單 (`+`)、重整 (`↻`)、篩選、一鍵產出週報／月報 Excel、批次結案 100% 單、隨手雜記。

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

## 2. 終端機 CLI 與 `jrnl` 工作流（選配）

### 日常隨手記（`jrnl`）
```powershell
jrnl 1001 2h 完成模組 A 驗證 80% +wip
jrnl 1002 1.5h 分析通訊時序問題 +design
jrnl 1001 1h 已完成整合測試 +close
jrnl 內部討論下階段規格需求   # 無單號：不同步 Redmine，但會收錄進月報草稿
```

### 一鍵同步到 Redmine（防重複）
```powershell
rmsync --today            # 預覽今天待同步項目（不寫入）
rmsync --today --apply    # 實際寫入 Redmine
rmsync --week --apply     # 同步本週（週一至今）
```

### 終端機看單 / 開單 / 更新 / 結案
```powershell
rmls                                                    # 列出未結案單號
rmls -q PROJ-A                                          # 關鍵字查詢
rmnew "[PROJ-A] 新功能開發" -t Development -c Core -p High
rmup 1001 -d 80 -s "In Progress" -n "完成初版" -H 2.5
rmclose 1001 -n "已完成驗證" -H 1
rmmeta                                                  # 查詢可用的 Tracker / Category
```

### 一鍵產出週報 / 月報 Excel
```powershell
rmweek                        # 產出本週週報 (WeeklyReport_YYYYMMDD.xlsx)
rmweek --date 2026-11-27      # 產出指定週次週報
rmmonth                       # 產出當月月報 Excel + Markdown 草稿
rmmonth --month 2026-11       # 產出指定月份月報
```
