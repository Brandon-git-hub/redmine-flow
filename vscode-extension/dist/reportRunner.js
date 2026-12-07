"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.rmflowEnv = rmflowEnv;
exports.runRmFlow = runRmFlow;
exports.runWeeklyReport = runWeeklyReport;
exports.runMonthlyReport = runMonthlyReport;
const child_process_1 = require("child_process");
const path = __importStar(require("path"));
const vscode = __importStar(require("vscode"));
const redmineClient_1 = require("./redmineClient");
/**
 * VSCode settings handed to rmflow.py as environment variables (config.py reads the environment
 * before .env), so extension users configure everything in one place. Empty settings are left out:
 * rmflow.py then falls back to .env and its own defaults.
 */
function rmflowEnv(cfg) {
    const values = {
        REDMINE_URL: cfg.url,
        REDMINE_API_KEY: cfg.apiKey,
        REDMINE_PROJECT: cfg.projectIdentifier,
        REDMINE_USER_ID: cfg.userId > 0 ? String(cfg.userId) : '',
        OUTPUT_DIR: cfg.outputDir,
        TEMPLATE_DIR: cfg.templateDir,
        WEEKLY_PREFIX: cfg.weeklyPrefix,
        MONTHLY_PREFIX: cfg.monthlyPrefix,
        MONTHLY_GROUP_PATTERN: cfg.monthlyGroupPattern,
        MONTHLY_MISC_CATEGORIES: (cfg.monthlyMiscCategories || []).map((c) => c.trim()).filter(Boolean).join(','),
        MONTHLY_MISC_GROUP: cfg.monthlyMiscGroup,
    };
    return Object.fromEntries(Object.entries(values).filter(([, v]) => v));
}
function runRmFlow(args) {
    const cfg = (0, redmineClient_1.loadConfig)();
    if (!cfg.rmflowScriptPath) {
        return Promise.reject(new Error('請先在 VSCode 設定 redmineFlow.rmflowScriptPath（指向 rmflow.py 路徑）。'));
    }
    return new Promise((resolve, reject) => {
        (0, child_process_1.execFile)(cfg.pythonPath, [cfg.rmflowScriptPath, ...args], {
            cwd: path.dirname(cfg.rmflowScriptPath),
            env: {
                ...process.env,
                ...rmflowEnv(cfg),
                PYTHONUTF8: '1',
                PYTHONIOENCODING: 'utf-8',
            },
            windowsHide: true,
        }, (error, stdout, stderr) => {
            if (error) {
                reject(new Error((stderr || stdout || error.message).trim()));
                return;
            }
            resolve({ stdout: stdout.trim(), stderr: stderr.trim() });
        });
    });
}
function extractPath(stdout, prefix) {
    for (const line of stdout.split(/\r?\n/)) {
        const idx = line.indexOf(prefix);
        if (idx !== -1) {
            return line.slice(idx + prefix.length).trim();
        }
    }
    return undefined;
}
async function runWeeklyReport() {
    const cfg = (0, redmineClient_1.loadConfig)();
    const args = ['weekly', '--overwrite'];
    for (const st of cfg.weeklyExcludeStatuses || []) {
        args.push('--exclude-status', st);
    }
    const outPath = await vscode.window.withProgress({
        location: vscode.ProgressLocation.Notification,
        title: 'Redmine Flow：正在產出週報 Excel...',
        cancellable: false,
    }, async () => {
        const { stdout } = await runRmFlow(args);
        return extractPath(stdout, '週報已產出:') || stdout;
    });
    const action = await vscode.window.showInformationMessage(`週報已產出：${path.basename(outPath)}`, '開啟 Excel', '開啟資料夾');
    if (action === '開啟 Excel') {
        await vscode.env.openExternal(vscode.Uri.file(outPath));
    }
    else if (action === '開啟資料夾') {
        await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(outPath));
    }
}
async function runMonthlyReport() {
    const now = new Date();
    const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const prevMonth = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;
    const picked = await vscode.window.showQuickPick([
        { label: thisMonth, description: '當月' },
        { label: prevMonth, description: '上個月' },
        { label: '自訂月份...', description: '手動輸入 YYYY-MM' },
    ], { placeHolder: '選擇要產出的月報月份' });
    if (!picked) {
        return;
    }
    let targetMonth = picked.label;
    if (targetMonth === '自訂月份...') {
        const custom = await vscode.window.showInputBox({
            prompt: '請輸入月份 (YYYY-MM)',
            value: thisMonth,
            validateInput: (v) => (/^\d{4}-\d{2}$/.test(v.trim()) ? null : '格式須為 YYYY-MM，例如 2026-11'),
        });
        if (!custom) {
            return;
        }
        targetMonth = custom.trim();
    }
    const result = await vscode.window.withProgress({
        location: vscode.ProgressLocation.Notification,
        title: `Redmine Flow：正在產出 ${targetMonth} 月報...`,
        cancellable: false,
    }, async () => {
        const { stdout } = await runRmFlow([
            'monthly',
            '--month',
            targetMonth,
            '--overwrite',
        ]);
        return {
            xlsx: extractPath(stdout, '月報 Excel 已產出:'),
            md: extractPath(stdout, '月報 Markdown 草稿:'),
            raw: stdout,
        };
    });
    if (result.md) {
        const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(result.md));
        await vscode.window.showTextDocument(doc, { preview: true });
    }
    if (result.xlsx) {
        const action = await vscode.window.showInformationMessage(`月報已產出：${path.basename(result.xlsx)}`, '開啟 Excel', '開啟資料夾');
        if (action === '開啟 Excel') {
            await vscode.env.openExternal(vscode.Uri.file(result.xlsx));
        }
        else if (action === '開啟資料夾') {
            await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(result.xlsx));
        }
    }
}
