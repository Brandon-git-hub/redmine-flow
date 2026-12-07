import * as vscode from 'vscode';
import {
  ACTIVITY_IDS,
  PRIORITY_IDS,
  ProjectMeta,
  RedmineConfig,
  RedmineIssue,
  RedmineIssueDetail,
  STATUS_IDS,
} from './types';

export function loadConfig(): RedmineConfig {
  const flowCfg = vscode.workspace.getConfiguration('redmineFlow');
  const legacyCfg = vscode.workspace.getConfiguration('redmine');

  const url = (flowCfg.get<string>('url') || legacyCfg.get<string>('url') || '')
    .trim()
    .replace(/\/+$/, '');
  const apiKey = (flowCfg.get<string>('apiKey') || legacyCfg.get<string>('apiKey') || '').trim();
  const projectIdentifier = (
    flowCfg.get<string>('projectIdentifier') ||
    legacyCfg.get<string>('identifier') ||
    ''
  ).trim();

  return {
    url,
    apiKey,
    projectIdentifier,
    userId: flowCfg.get<number>('userId', 0),
    defaultActivity: flowCfg.get<string>('defaultActivity', 'Development'),
    pythonPath: flowCfg.get<string>('pythonPath', 'python'),
    rmflowScriptPath: flowCfg.get<string>('rmflowScriptPath', ''),
    weeklyExcludeStatuses: flowCfg.get<string[]>('weeklyExcludeStatuses', []),
    outputDir: (flowCfg.get<string>('outputDir') || '').trim(),
    templateDir: (flowCfg.get<string>('templateDir') || '').trim(),
    weeklyPrefix: (flowCfg.get<string>('weeklyPrefix') || '').trim(),
    monthlyPrefix: (flowCfg.get<string>('monthlyPrefix') || '').trim(),
    monthlyGroupPattern: (flowCfg.get<string>('monthlyGroupPattern') || '').trim(),
    monthlyMiscCategories: flowCfg.get<string[]>('monthlyMiscCategories', []),
    monthlyMiscGroup: (flowCfg.get<string>('monthlyMiscGroup') || '').trim(),
  };
}

export function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export class RedmineClient {
  private metaCache?: ProjectMeta;

  public clearCache(): void {
    this.metaCache = undefined;
  }

  private getConfigOrThrow(): RedmineConfig {
    const cfg = loadConfig();
    if (!cfg.url || !cfg.apiKey) {
      throw new Error(
        '尚未設定 Redmine URL 或 API Key，請在 VSCode 設定 redmineFlow.url 與 redmineFlow.apiKey。'
      );
    }
    return cfg;
  }

  private async request<T>(
    method: 'GET' | 'POST' | 'PUT',
    path: string,
    body?: unknown
  ): Promise<T> {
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
      return {} as T;
    }
    const raw = await res.text();
    if (!raw.trim()) {
      return {} as T;
    }
    return JSON.parse(raw) as T;
  }

  public async getProjectMeta(): Promise<ProjectMeta> {
    if (this.metaCache) {
      return this.metaCache;
    }
    const cfg = this.getConfigOrThrow();
    const data = await this.request<{ project: ProjectMeta }>(
      'GET',
      `/projects/${encodeURIComponent(cfg.projectIdentifier)}.json?include=trackers,issue_categories,time_entry_activities`
    );
    this.metaCache = data.project;
    return this.metaCache;
  }

  public async listOpenIssues(): Promise<RedmineIssue[]> {
    const cfg = this.getConfigOrThrow();
    const issues: RedmineIssue[] = [];
    let offset = 0;
    const limit = 100;

    while (offset < 500) {
      const data = await this.request<{
        issues: RedmineIssue[];
        total_count: number;
      }>(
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

  public async getIssueDetail(issueId: number): Promise<RedmineIssueDetail> {
    const data = await this.request<{ issue: RedmineIssueDetail }>(
      'GET',
      `/issues/${issueId}.json?include=journals,attachments,children`
    );
    return data.issue;
  }

  public async downloadAttachmentBuffer(contentUrl: string): Promise<Buffer> {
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

  public async createIssue(params: {
    subject: string;
    trackerId: number;
    categoryId?: number;
    priorityName: string;
    description?: string;
  }): Promise<RedmineIssue> {
    const cfg = this.getConfigOrThrow();
    const meta = await this.getProjectMeta();
    const payload: Record<string, unknown> = {
      project_id: meta.id,
      subject: params.subject,
      tracker_id: params.trackerId,
      priority_id: PRIORITY_IDS[params.priorityName] ?? 2,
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

    const data = await this.request<{ issue: RedmineIssue }>('POST', '/issues.json', {
      issue: payload,
    });
    return data.issue;
  }

  public async updateIssue(
    issueId: number,
    updates: {
      status?: string;
      priority?: string;
      doneRatio?: number;
      notes?: string;
      /** '' clears the due date; undefined leaves it unchanged. */
      dueDate?: string;
    }
  ): Promise<void> {
    const payload: Record<string, unknown> = {};
    if (updates.status && updates.status in STATUS_IDS) {
      payload.status_id = STATUS_IDS[updates.status];
    }
    if (updates.priority && updates.priority in PRIORITY_IDS) {
      payload.priority_id = PRIORITY_IDS[updates.priority];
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

  public async logTime(params: {
    issueId: number;
    hours: number;
    activityName?: string;
    comments?: string;
    spentOn?: string;
  }): Promise<void> {
    const cfg = this.getConfigOrThrow();
    const activity = params.activityName || cfg.defaultActivity;
    const activityId = ACTIVITY_IDS[activity] ?? ACTIVITY_IDS.Development;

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
