'use strict';

const vscode = require('vscode');
const { ACTIVITY_IDS, PRIORITY_IDS, STATUS_IDS } = require('./types');

function loadConfig() {
  const flowCfg = vscode.workspace.getConfiguration('redmineFlow');
  const legacyCfg = vscode.workspace.getConfiguration('redmine');

  const url = (flowCfg.get('url') || legacyCfg.get('url') || '')
    .trim()
    .replace(/\/+$/, '');
  const apiKey = (flowCfg.get('apiKey') || legacyCfg.get('apiKey') || '').trim();
  const projectIdentifier = (
    flowCfg.get('projectIdentifier') ||
    legacyCfg.get('identifier') ||
    ''
  ).trim();

  return {
    url,
    apiKey,
    projectIdentifier,
    userId: flowCfg.get('userId', 0),
    defaultActivity: flowCfg.get('defaultActivity', 'Development'),
    pythonPath: flowCfg.get('pythonPath', 'python'),
    rmflowScriptPath: flowCfg.get('rmflowScriptPath', ''),
    memoFilePath: flowCfg.get('memoFilePath', ''),
    weeklyExcludeStatuses: flowCfg.get('weeklyExcludeStatuses', []),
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
  constructor() {
    this.metaCache = undefined;
  }

  clearCache() {
    this.metaCache = undefined;
  }

  getConfigOrThrow() {
    const cfg = loadConfig();
    if (!cfg.url || !cfg.apiKey) {
      throw new Error(
        '尚未設定 Redmine URL 或 API Key，請在 VSCode 設定 redmineFlow.url 與 redmineFlow.apiKey。'
      );
    }
    return cfg;
  }

  async request(method, pathStr, body) {
    const cfg = this.getConfigOrThrow();
    const res = await fetch(`${cfg.url}${pathStr}`, {
      method,
      headers: {
        'X-Redmine-API-Key': cfg.apiKey,
        'Content-Type': 'application/json',
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Redmine API [${res.status}] ${method} ${pathStr}: ${text}`);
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
    const data = await this.request(
      'GET',
      `/projects/${encodeURIComponent(cfg.projectIdentifier)}.json?include=trackers,issue_categories,time_entry_activities`
    );
    this.metaCache = data.project;
    return this.metaCache;
  }

  async listOpenIssues() {
    const cfg = this.getConfigOrThrow();
    const issues = [];
    let offset = 0;
    const limit = 100;

    while (offset < 500) {
      const data = await this.request(
        'GET',
        `/projects/${encodeURIComponent(cfg.projectIdentifier)}/issues.json?status_id=open&sort=updated_on:desc&limit=${limit}&offset=${offset}`
      );
      issues.push(...data.issues);
      offset += data.issues.length;
      if (data.issues.length === 0 || offset >= data.total_count) {
        break;
      }
    }
    return issues;
  }

  async getIssueDetail(issueId) {
    const data = await this.request(
      'GET',
      `/issues/${issueId}.json?include=journals,attachments,children`
    );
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
    const arrayBuf = await res.arrayBuffer();
    return Buffer.from(arrayBuf);
  }

  async createIssue({ subject, trackerId, categoryId, priorityName, description }) {
    const cfg = this.getConfigOrThrow();
    const meta = await this.getProjectMeta();
    const payload = {
      project_id: meta.id,
      subject,
      tracker_id: trackerId,
      priority_id: PRIORITY_IDS[priorityName] ?? 2,
      start_date: todayIso(),
      done_ratio: 0,
    };
    if (cfg.userId > 0) {
      payload.assigned_to_id = cfg.userId;
    }
    if (categoryId !== undefined) {
      payload.category_id = categoryId;
    }
    if (description) {
      payload.description = description;
    }
    const data = await this.request('POST', '/issues.json', { issue: payload });
    return data.issue;
  }

  async updateIssue(issueId, { status, priority, doneRatio, notes, dueDate }) {
    const payload = {};
    if (status && status in STATUS_IDS) {
      payload.status_id = STATUS_IDS[status];
    }
    if (priority && priority in PRIORITY_IDS) {
      payload.priority_id = PRIORITY_IDS[priority];
    }
    if (doneRatio !== undefined) {
      payload.done_ratio = Math.max(0, Math.min(100, doneRatio));
    }
    if (notes) {
      payload.notes = notes;
    }
    if (dueDate !== undefined) {
      payload.due_date = dueDate;
    }
    if (Object.keys(payload).length === 0) {
      return;
    }
    await this.request('PUT', `/issues/${issueId}.json`, { issue: payload });
  }

  async logTime({ issueId, hours, activityName, comments, spentOn }) {
    const cfg = this.getConfigOrThrow();
    const activity = activityName || cfg.defaultActivity;
    const activityId = ACTIVITY_IDS[activity] ?? ACTIVITY_IDS.Development;

    await this.request('POST', '/time_entries.json', {
      time_entry: {
        issue_id: issueId,
        hours,
        spent_on: spentOn || todayIso(),
        activity_id: activityId,
        comments: (comments || '').slice(0, 255),
      },
    });
  }
}

module.exports = { RedmineClient, loadConfig, todayIso };
