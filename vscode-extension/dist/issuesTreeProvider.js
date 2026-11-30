'use strict';

const vscode = require('vscode');
const { PRIORITY_RANK, STATUS_DISPLAY_ORDER } = require('./types');

class StatusGroupItem extends vscode.TreeItem {
  constructor(statusName, issues) {
    const defaultCollapsed = statusName === 'Suspend' || issues.length === 0;
    super(
      `${statusName} (${issues.length})`,
      defaultCollapsed
        ? vscode.TreeItemCollapsibleState.Collapsed
        : vscode.TreeItemCollapsibleState.Expanded
    );
    this.kind = 'group';
    this.statusName = statusName;
    this.issues = issues;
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

class IssueTreeItem extends vscode.TreeItem {
  constructor(issue) {
    super(
      `[${issue.done_ratio}%] #${issue.id} ${issue.subject}`,
      vscode.TreeItemCollapsibleState.None
    );
    this.kind = 'issue';
    this.issue = issue;
    this.contextValue = 'redmineIssue';

    const cat = (issue.category && issue.category.name) || '-';
    const prio = (issue.priority && issue.priority.name) || 'Normal';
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

class IssuesTreeProvider {
  constructor(client) {
    this.client = client;
    this.onDidChangeTreeDataEmitter = new vscode.EventEmitter();
    this.onDidChangeTreeData = this.onDidChangeTreeDataEmitter.event;
    this.issues = [];
    this.filterQuery = '';
    this.lastError = undefined;
  }

  getCachedIssues() {
    return this.issues;
  }

  getFilter() {
    return this.filterQuery;
  }

  setFilter(query) {
    this.filterQuery = String(query || '').trim();
    vscode.commands.executeCommand(
      'setContext',
      'redmineFlow.hasFilter',
      this.filterQuery.length > 0
    );
    this.onDidChangeTreeDataEmitter.fire();
  }

  async refresh() {
    try {
      this.lastError = undefined;
      this.issues = await this.client.listOpenIssues();
    } catch (err) {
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
      for (const st of STATUS_DISPLAY_ORDER) {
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
          const pa = PRIORITY_RANK[a.priority.name] ?? 9;
          const pb = PRIORITY_RANK[b.priority.name] ?? 9;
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
    return list.filter(
      (iss) =>
        iss.subject.toLowerCase().includes(q) ||
        String(iss.id).includes(q) ||
        ((iss.category && iss.category.name) || '').toLowerCase().includes(q)
    );
  }
}

module.exports = { StatusGroupItem, IssueTreeItem, IssuesTreeProvider };
