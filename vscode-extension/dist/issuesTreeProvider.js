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
exports.IssuesTreeProvider = exports.IssueTreeItem = exports.StatusGroupItem = void 0;
const vscode = __importStar(require("vscode"));
const types_1 = require("./types");
class StatusGroupItem extends vscode.TreeItem {
    constructor(statusName, issues) {
        const defaultCollapsed = statusName === 'Suspend' || issues.length === 0;
        super(`${statusName} (${issues.length})`, defaultCollapsed
            ? vscode.TreeItemCollapsibleState.Collapsed
            : vscode.TreeItemCollapsibleState.Expanded);
        this.statusName = statusName;
        this.issues = issues;
        this.kind = 'group';
        this.contextValue = 'redmineGroup';
        this.iconPath = StatusGroupItem.iconForStatus(statusName);
    }
    static iconForStatus(status) {
        switch (status) {
            case 'In Progress':
                return new vscode.ThemeIcon('play-circle', new vscode.ThemeColor('charts.blue'));
            case 'To Do':
                return new vscode.ThemeIcon('circle-outline');
            case 'Pending':
                return new vscode.ThemeIcon('clock', new vscode.ThemeColor('charts.yellow'));
            case 'Suspend':
                return new vscode.ThemeIcon('debug-pause', new vscode.ThemeColor('disabledForeground'));
            default:
                return new vscode.ThemeIcon('list-unordered');
        }
    }
}
exports.StatusGroupItem = StatusGroupItem;
class IssueTreeItem extends vscode.TreeItem {
    constructor(issue) {
        super(`[${issue.done_ratio}%] #${issue.id} ${issue.subject}`, vscode.TreeItemCollapsibleState.None);
        this.issue = issue;
        this.kind = 'issue';
        this.contextValue = 'redmineIssue';
        const cat = issue.category?.name || '-';
        const prio = issue.priority?.name || 'Normal';
        this.description = `${cat} · ${prio}`;
        this.iconPath = IssueTreeItem.iconForIssue(issue);
        const md = new vscode.MarkdownString();
        md.appendMarkdown(`**#${issue.id} ${issue.subject}**\n\n`);
        md.appendMarkdown(`- 狀態：\`${issue.status.name}\`（${issue.done_ratio}%）\n`);
        md.appendMarkdown(`- 分類 / Tracker：${cat} / ${issue.tracker.name}\n`);
        md.appendMarkdown(`- 優先權：${prio}\n`);
        if (issue.start_date) {
            md.appendMarkdown(`- 開始日期：${issue.start_date}\n`);
        }
        if (issue.due_date) {
            md.appendMarkdown(`- 完成日期：${issue.due_date}\n`);
        }
        md.appendMarkdown(`- 最後更新：${String(issue.updated_on || '').slice(0, 10)}\n`);
        this.tooltip = md;
        this.command = {
            command: 'redmineFlow.openIssueDetail',
            title: 'Open Issue Detail',
            arguments: [this],
        };
    }
    static iconForIssue(issue) {
        if (issue.done_ratio >= 100) {
            return new vscode.ThemeIcon('pass-filled', new vscode.ThemeColor('charts.green'));
        }
        if (issue.priority.name === 'Urgent' || issue.priority.name === 'Immediate') {
            return new vscode.ThemeIcon('flame', new vscode.ThemeColor('charts.red'));
        }
        if (issue.priority.name === 'High') {
            return new vscode.ThemeIcon('arrow-up', new vscode.ThemeColor('charts.orange'));
        }
        return new vscode.ThemeIcon('issues');
    }
}
exports.IssueTreeItem = IssueTreeItem;
class IssuesTreeProvider {
    constructor(client) {
        this.client = client;
        this.onDidChangeTreeDataEmitter = new vscode.EventEmitter();
        this.onDidChangeTreeData = this.onDidChangeTreeDataEmitter.event;
        this.issues = [];
        this.filterQuery = '';
    }
    getCachedIssues() {
        return this.issues;
    }
    getFilter() {
        return this.filterQuery;
    }
    setFilter(query) {
        this.filterQuery = String(query || '').trim();
        vscode.commands.executeCommand('setContext', 'redmineFlow.hasFilter', this.filterQuery.length > 0);
        this.onDidChangeTreeDataEmitter.fire();
    }
    async refresh() {
        try {
            this.lastError = undefined;
            this.issues = await this.client.listOpenIssues();
        }
        catch (err) {
            this.lastError = err instanceof Error ? err.message : String(err);
            this.issues = [];
            vscode.window.showErrorMessage(`Redmine Flow 載入失敗：${this.lastError}`);
        }
        this.onDidChangeTreeDataEmitter.fire();
        return this.issues;
    }
    getTreeItem(element) {
        return element;
    }
    async getChildren(element) {
        if (!element) {
            if (this.issues.length === 0 && !this.lastError) {
                await this.refresh();
            }
            const filtered = this.applyFilter(this.issues);
            const groups = new Map();
            for (const st of types_1.STATUS_DISPLAY_ORDER) {
                groups.set(st, []);
            }
            for (const iss of filtered) {
                const name = iss.status.name;
                if (!groups.has(name)) {
                    groups.set(name, []);
                }
                groups.get(name).push(iss);
            }
            const nodes = [];
            for (const [statusName, list] of groups.entries()) {
                if (list.length === 0 && this.filterQuery) {
                    continue;
                }
                list.sort((a, b) => {
                    const pa = types_1.PRIORITY_RANK[a.priority.name] ?? 9;
                    const pb = types_1.PRIORITY_RANK[b.priority.name] ?? 9;
                    if (pa !== pb) {
                        return pa - pb;
                    }
                    return String(b.updated_on || '').localeCompare(String(a.updated_on || ''));
                });
                nodes.push(new StatusGroupItem(statusName, list));
            }
            return nodes;
        }
        if (element.kind === 'group') {
            return element.issues.map((iss) => new IssueTreeItem(iss));
        }
        return [];
    }
    applyFilter(list) {
        if (!this.filterQuery) {
            return list;
        }
        const q = this.filterQuery.toLowerCase();
        return list.filter((iss) => iss.subject.toLowerCase().includes(q) ||
            String(iss.id).includes(q) ||
            (iss.category?.name || '').toLowerCase().includes(q));
    }
}
exports.IssuesTreeProvider = IssuesTreeProvider;
