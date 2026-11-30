# 自製 VSCode Extension 需求與功能規格書 — `Redmine Flow`

> **建立日期**：2026-11-30  
> **目標對象**：個人／團隊內部 Redmine 工作流整合（打包 `.vsix` 本機安裝）

---

## 1. 背景與核心目標

### 1.1 現有痛點
1. **不想開瀏覽器填單**：日常開發都在 VSCode，切換到 Redmine 網頁開單、更新進度、結案容易中斷專注力。
2. **多工具維護成本高**：同時維護第三方舊版擴充套件與 CLI 腳本容易混淆操作。
3. **週報／月報整理耗時**：每週五與月底需手動整理進度並貼回固定格式的 Excel 報表。

### 1.2 目標
打造一個**單一、輕量的 VSCode Extension（`Redmine Flow`）**，將「看單、詳情檢視、開單、記進度、改狀態、結案、產出週／月報 Excel」全部整合到 VSCode 左側面板：
- **零指令記憶**：全 UI 按鈕與快捷輸入框操作。
- **零工具衝突**：以 Redmine 為唯一資料來源（Single Source of Truth）。
- **一鍵產報表**：直接銜接 Python `openpyxl` 報表引擎，保留既有 Excel 樣式與歷史紀錄。

---

## 2. 系統架構

採用**輕量混合架構（VSCode Extension UI + Python Report Engine）**：

```text
┌─────────────────────────────────────────────────────────┐
│                    VSCode Extension                     │
│  • Activity Bar 側邊欄 (TreeView 依狀態分組)             │
│  • Issue 詳情 Webview (描述/子議題/附件預覽/留言/編輯)   │
│  • 頂部工具列按鈕 (開單 / 重整 / 篩選 / 週報 / 月報)     │
│  • 直接呼叫 Redmine REST API (GET/POST/PUT)              │
└──────────────────────┬────────────────────┬─────────────┘
                       │ REST API           │ child_process
                       ▼                    ▼
          ┌─────────────────────┐  ┌──────────────────────────┐
          │   Redmine Server    │  │  Python Report Engine    │
          │  (REST API v1)      │  │  rmflow.py weekly/monthly│
          └─────────────────────┘  └──────────────────────────┘
```

---

## 3. 功能需求規格

### 3.1 側邊欄清單（Redmine Flow Explorer）
- 依狀態分組顯示：`In Progress` → `To Do` → `Pending` → `Suspend`（預設摺疊）。
- 項目格式：`[90%] #1001 [PROJ-A] 功能驗證任務`（附分類、優先權與懸停摘要 Tooltip）。
- 支援關鍵字／單號篩選與狀態列（Status Bar）顯示當前進行中單號。

### 3.2 頂部工具列按鈕
- **開新單 (`+`)**：依序輸入主旨 → Category → Tracker → Priority。
- **重新整理 (`↻`)**：重新拉取 Redmine 最新清單。
- **篩選 (`filter`)**：即時過濾清單。
- **產週報 / 產月報**：呼叫 `rmflow.py` 產出 Excel，完成後提供通知按鈕直接開啟檔案／資料夾（月報同時於 VSCode 開啟 Markdown 草稿）。
- **延伸選單 (`...`)**：批次結案所有 100% 未關閉單號、記錄無單號工作備忘。

### 3.3 Issue 詳情分頁（Webview Panel，v0.2.0+）
- 點擊左側單號開啟（或聚焦）專屬詳情分頁，透過 `GET /issues/{id}.json?include=journals,attachments,children` 載入：
  1. **快速編輯卡**：狀態、優先權、完成百分比（附進度條）、**預計完成日日期選擇器**、多行留言框、「儲存更新」與「一鍵結案」。
  2. **描述區塊**：完整顯示並支援點擊外部連結。
  3. **子議題清單**：點擊直接開啟該子議題詳情分頁。
  4. **附件與圖片預覽**：圖片附件帶 API Key 轉 base64 縮圖預覽（點擊開啟 Lightbox 放大）；其他檔案支援一鍵下載並以系統預設程式開啟。
  5. **歷史留言與變更紀錄（Journals）**：由新到舊呈現作者、時間、欄位變更標籤與完整留言。

### 3.4 單號行內快捷操作
- **快速記進度 (`✎`)**：自然語法輸入（例：`2h 完成驗證 90% +wip`）；若專案未啟用 Time Tracking 模組，自動降級將 `[2h]` 記於備註不中斷更新。
- **改狀態 (`⇄`)**、**一鍵結案 (`✓`)**、**在瀏覽器開啟**。

---

## 4. 設定項目（Configuration Schema）

```json
{
  "redmineFlow.url": "https://redmine.example.com",
  "redmineFlow.apiKey": "",
  "redmineFlow.projectIdentifier": "my-project",
  "redmineFlow.userId": 0,
  "redmineFlow.defaultActivity": "Development",
  "redmineFlow.pythonPath": "python",
  "redmineFlow.rmflowScriptPath": "",
  "redmineFlow.memoFilePath": "",
  "redmineFlow.weeklyExcludeStatuses": []
}
```
