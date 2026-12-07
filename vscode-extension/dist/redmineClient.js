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
exports.RedmineClient = void 0;
exports.loadConfig = loadConfig;
exports.todayIso = todayIso;
const vscode = __importStar(require("vscode"));
const types_1 = require("./types");
function loadConfig() {
    const flowCfg = vscode.workspace.getConfiguration('redmineFlow');
    const legacyCfg = vscode.workspace.getConfiguration('redmine');
    const url = (flowCfg.get('url') || legacyCfg.get('url') || '')
        .trim()
        .replace(/\/+$/, '');
    const apiKey = (flowCfg.get('apiKey') || legacyCfg.get('apiKey') || '').trim();
    const projectIdentifier = (flowCfg.get('projectIdentifier') ||
        legacyCfg.get('identifier') ||
        '').trim();
    return {
        url,
        apiKey,
        projectIdentifier,
        userId: flowCfg.get('userId', 0),
        defaultActivity: flowCfg.get('defaultActivity', 'Development'),
        pythonPath: flowCfg.get('pythonPath', 'python'),
        rmflowScriptPath: flowCfg.get('rmflowScriptPath', ''),
        weeklyExcludeStatuses: flowCfg.get('weeklyExcludeStatuses', []),
        outputDir: (flowCfg.get('outputDir') || '').trim(),
        templateDir: (flowCfg.get('templateDir') || '').trim(),
        weeklyPrefix: (flowCfg.get('weeklyPrefix') || '').trim(),
        monthlyPrefix: (flowCfg.get('monthlyPrefix') || '').trim(),
        monthlyGroupPattern: (flowCfg.get('monthlyGroupPattern') || '').trim(),
        monthlyMiscCategories: flowCfg.get('monthlyMiscCategories', []),
        monthlyMiscGroup: (flowCfg.get('monthlyMiscGroup') || '').trim(),
    };
}
function todayIso() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}
class RedmineClient {
    clearCache() {
        this.metaCache = undefined;
    }
    getConfigOrThrow() {
        const cfg = loadConfig();
        if (!cfg.url || !cfg.apiKey) {
            throw new Error('尚未設定 Redmine URL 或 API Key，請在 VSCode 設定 redmineFlow.url 與 redmineFlow.apiKey。');
        }
        return cfg;
    }
    async request(method, path, body) {
        const cfg = this.getConfigOrThrow();
        const res = await fetch(`${cfg.url}${path}`, {
            method,
            headers: {
                'X-Redmine-API-Key': cfg.apiKey,
                'Content-Type': 'application/json',
            },
            body: body !== undefined ? JSON.stringify(body) : undefined,
        });
        if (!res.ok) {
            const text = await res.text();
            throw new Error(`Redmine API [${res.status}] ${method} ${path}: ${text}`);
        }
        if (res.status === 204) {
            return {};
        }
        const raw = await res.text();
        if (!raw.trim()) {
            return {};
        }
        return JSON.parse(raw);
    }
    async getProjectMeta() {
        if (this.metaCache) {
            return this.metaCache;
        }
        const cfg = this.getConfigOrThrow();
        const data = await this.request('GET', `/projects/${encodeURIComponent(cfg.projectIdentifier)}.json?include=trackers,issue_categories,time_entry_activities`);
        this.metaCache = data.project;
        return this.metaCache;
    }
    async listOpenIssues() {
        const cfg = this.getConfigOrThrow();
        const issues = [];
        let offset = 0;
        const limit = 100;
        while (offset < 500) {
            const data = await this.request('GET', `/projects/${encodeURIComponent(cfg.projectIdentifier)}/issues.json?status_id=open&sort=updated_on:desc&limit=${limit}&offset=${offset}`);
            issues.push(...data.issues);
            offset += data.issues.length;
            if (data.issues.length === 0 || offset >= data.total_count) {
                break;
            }
        }
        return issues;
    }
    async getIssueDetail(issueId) {
        const data = await this.request('GET', `/issues/${issueId}.json?include=journals,attachments,children`);
        return data.issue;
    }
    async downloadAttachmentBuffer(contentUrl) {
        const cfg = this.getConfigOrThrow();
        const res = await fetch(contentUrl, {
            method: 'GET',
            headers: {
                'X-Redmine-API-Key': cfg.apiKey,
            },
        });
        if (!res.ok) {
            throw new Error(`下載附件失敗 [${res.status}]`);
        }
        return Buffer.from(await res.arrayBuffer());
    }
    async createIssue(params) {
        const cfg = this.getConfigOrThrow();
        const meta = await this.getProjectMeta();
        const payload = {
            project_id: meta.id,
            subject: params.subject,
            tracker_id: params.trackerId,
            priority_id: types_1.PRIORITY_IDS[params.priorityName] ?? 2,
            start_date: todayIso(),
            done_ratio: 0,
        };
        if (cfg.userId > 0) {
            payload.assigned_to_id = cfg.userId;
        }
        if (params.categoryId !== undefined) {
            payload.category_id = params.categoryId;
        }
        if (params.description) {
            payload.description = params.description;
        }
        const data = await this.request('POST', '/issues.json', {
            issue: payload,
        });
        return data.issue;
    }
    async updateIssue(issueId, updates) {
        const payload = {};
        if (updates.status && updates.status in types_1.STATUS_IDS) {
            payload.status_id = types_1.STATUS_IDS[updates.status];
        }
        if (updates.priority && updates.priority in types_1.PRIORITY_IDS) {
            payload.priority_id = types_1.PRIORITY_IDS[updates.priority];
        }
        if (updates.doneRatio !== undefined) {
            payload.done_ratio = Math.max(0, Math.min(100, updates.doneRatio));
        }
        if (updates.notes) {
            payload.notes = updates.notes;
        }
        if (updates.dueDate !== undefined) {
            payload.due_date = updates.dueDate;
        }
        if (Object.keys(payload).length === 0) {
            return;
        }
        await this.request('PUT', `/issues/${issueId}.json`, { issue: payload });
    }
    async logTime(params) {
        const cfg = this.getConfigOrThrow();
        const activity = params.activityName || cfg.defaultActivity;
        const activityId = types_1.ACTIVITY_IDS[activity] ?? types_1.ACTIVITY_IDS.Development;
        await this.request('POST', '/time_entries.json', {
            time_entry: {
                issue_id: params.issueId,
                hours: params.hours,
                spent_on: params.spentOn || todayIso(),
                activity_id: activityId,
                comments: (params.comments || '').slice(0, 255),
            },
        });
    }
}
exports.RedmineClient = RedmineClient;
