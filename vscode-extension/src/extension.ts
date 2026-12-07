import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { IssueDetailManager } from './issueDetailPanel';
import { IssueTreeItem, IssuesTreeProvider } from './issuesTreeProvider';
import { parseQuickLog } from './logParser';
import { loadConfig, RedmineClient, todayIso } from './redmineClient';
import { runMonthlyReport, runWeeklyReport } from './reportRunner';
import { RedmineIssue } from './types';

function updateStatusBar(bar: vscode.StatusBarItem, issues: RedmineIssue[]): void {
  const wip = issues.filter((i) => i.status.name === 'In Progress');
  if (wip.length > 0) {
    const top = wip[0];
    const shortSubj = top.subject.length > 26 ? `${top.subject.slice(0, 26)}…` : top.subject;
    bar.text = `$(pulse) #${top.id} ${shortSubj} (${top.done_ratio}%)`;
    bar.tooltip = `點擊快速記進度 — #${top.id} ${top.subject}\n目前共有 ${wip.length} 筆 In Progress`;
    bar.command = {
      command: 'redmineFlow.quickLog',
      title: 'Quick Log',
      arguments: [new IssueTreeItem(top)],
    };
  } else {
    bar.text = `$(issues) Redmine (${issues.length})`;
    bar.tooltip = '點擊開啟 Redmine Flow 面板';
    bar.command = 'redmineFlow.issuesView.focus';
  }
  bar.show();
}

async function resolveTargetIssue(
  provider: IssuesTreeProvider,
  item?: IssueTreeItem
): Promise<RedmineIssue | undefined> {
  if (item && item.issue) {
    return item.issue;
  }
  const issues = provider.getCachedIssues();
  if (issues.length === 0) {
    vscode.window.showInformationMessage('目前沒有未結案的單號。');
    return undefined;
  }
  const picked = await vscode.window.showQuickPick(
    issues.map((i) => ({
      label: `#${i.id} ${i.subject}`,
      description: `${i.status.name} · ${i.done_ratio}%`,
      issue: i,
    })),
    { placeHolder: '選擇要操作的 Redmine 單號' }
  );
  return picked?.issue;
}

export function activate(context: vscode.ExtensionContext): void {
  const client = new RedmineClient();
  const provider = new IssuesTreeProvider(client);

  const treeView = vscode.window.createTreeView('redmineFlow.issuesView', {
    treeDataProvider: provider,
    showCollapseAll: true,
  });

  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);

  const refreshAll = async (): Promise<void> => {
    const issues = await provider.refresh();
    updateStatusBar(statusBar, issues);
  };

  const detailManager = new IssueDetailManager(client, refreshAll);

  // 0. Open Issue Detail (Webview)
  const cmdOpenDetail = vscode.commands.registerCommand(
    'redmineFlow.openIssueDetail',
    async (item?: IssueTreeItem) => {
      const issue = await resolveTargetIssue(provider, item);
      if (!issue) {
        return;
      }
      await detailManager.openIssue(issue.id);
    }
  );

  // Refresh when settings change
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('redmineFlow') || e.affectsConfiguration('redmine')) {
        client.clearCache();
        void refreshAll();
      }
    })
  );

  // 1. Refresh
  const cmdRefresh = vscode.commands.registerCommand('redmineFlow.refresh', async () => {
    await refreshAll();
  });

  // 2. Filter / Clear Filter
  const cmdFilter = vscode.commands.registerCommand('redmineFlow.filter', async () => {
    const q = await vscode.window.showInputBox({
      prompt: '輸入關鍵字、分類或單號過濾清單（留空即清除）',
      value: provider.getFilter(),
    });
    if (q !== undefined) {
      provider.setFilter(q);
    }
  });

  const cmdClearFilter = vscode.commands.registerCommand('redmineFlow.clearFilter', () => {
    provider.setFilter('');
  });

  // 3. Create Issue
  const cmdCreate = vscode.commands.registerCommand('redmineFlow.createIssue', async () => {
    try {
      const subject = await vscode.window.showInputBox({
        prompt: '輸入新 Issue 主旨（例：[PROJ-A] 功能開發與驗證）',
        placeHolder: '[專案/模組] 任務主旨',
      });
      if (!subject?.trim()) {
        return;
      }

      const meta = await client.getProjectMeta();
      const catPick = await vscode.window.showQuickPick(
        meta.issue_categories.map((c) => ({ label: c.name, id: c.id })),
        { placeHolder: '選擇分類 (Category)' }
      );
      if (!catPick) {
        return;
      }

      const trackerPick = await vscode.window.showQuickPick(
        meta.trackers.map((t) => ({ label: t.name, id: t.id })),
        { placeHolder: '選擇 Tracker' }
      );
      if (!trackerPick) {
        return;
      }

      const prioPick = await vscode.window.showQuickPick(
        ['Normal', 'High', 'Urgent', 'Low', 'Immediate'],
        { placeHolder: '選擇優先權 (Priority)' }
      );
      if (!prioPick) {
        return;
      }

      const created = await client.createIssue({
        subject: subject.trim(),
        categoryId: catPick.id,
        trackerId: trackerPick.id,
        priorityName: prioPick,
      });
      vscode.window.showInformationMessage(`已建立 #${created.id}：${created.subject}`);
      await refreshAll();
    } catch (err) {
      vscode.window.showErrorMessage(`建立失敗：${err instanceof Error ? err.message : String(err)}`);
    }
  });

  // 4. Quick Log Progress / Time
  const cmdQuickLog = vscode.commands.registerCommand(
    'redmineFlow.quickLog',
    async (item?: IssueTreeItem) => {
      const issue = await resolveTargetIssue(provider, item);
      if (!issue) {
        return;
      }

      const raw = await vscode.window.showInputBox({
        prompt: `#${issue.id} ${issue.subject}（目前 ${issue.status.name} / ${issue.done_ratio}%）`,
        placeHolder: '例：2h 完成活動文案 90% +wip   或   1h 驗證通過 +close',
      });
      if (!raw?.trim()) {
        return;
      }

      const parsed = parseQuickLog(raw);
      try {
        let timeLogged = false;
        let noteText = parsed.note;
        if (parsed.hours !== undefined) {
          try {
            await client.logTime({
              issueId: issue.id,
              hours: parsed.hours,
              activityName: parsed.activity,
              comments: parsed.note,
            });
            timeLogged = true;
          } catch {
            // Project may not have time_tracking module enabled; fallback to recording hours in notes
            noteText = `[${parsed.hours}h] ${parsed.note}`;
          }
        }

        const dueDate = parsed.status === 'Closed' ? todayIso() : undefined;
        await client.updateIssue(issue.id, {
          status: parsed.status,
          doneRatio: parsed.doneRatio,
          notes: noteText,
          dueDate,
        });

        const parts: string[] = [];
        if (parsed.hours !== undefined) {
          parts.push(timeLogged ? `工時 ${parsed.hours}h` : `備註記時 ${parsed.hours}h`);
        }
        if (parsed.doneRatio !== undefined) {
          parts.push(`進度 ${parsed.doneRatio}%`);
        }
        if (parsed.status) {
          parts.push(`狀態 ${parsed.status}`);
        }
        vscode.window.showInformationMessage(
          `已更新 #${issue.id}${parts.length ? `（${parts.join(' / ')}）` : ''}`
        );
        await refreshAll();
      } catch (err) {
        vscode.window.showErrorMessage(`更新失敗：${err instanceof Error ? err.message : String(err)}`);
      }
    }
  );

  // 5. Change Status
  const cmdChangeStatus = vscode.commands.registerCommand(
    'redmineFlow.changeStatus',
    async (item?: IssueTreeItem) => {
      const issue = await resolveTargetIssue(provider, item);
      if (!issue) {
        return;
      }
      const nextStatus = await vscode.window.showQuickPick(
        ['In Progress', 'To Do', 'Pending', 'Suspend', 'Closed', 'Rejected'],
        { placeHolder: `將 #${issue.id} 目前狀態 (${issue.status.name}) 改為...` }
      );
      if (!nextStatus || nextStatus === issue.status.name) {
        return;
      }
      const notes = await vscode.window.showInputBox({
        prompt: '備註（可留空直接按 Enter）',
        placeHolder: '選填原因或說明',
      });
      if (notes === undefined) {
        return;
      }

      try {
        await client.updateIssue(issue.id, {
          status: nextStatus,
          doneRatio: nextStatus === 'Closed' ? 100 : undefined,
          dueDate: nextStatus === 'Closed' ? todayIso() : undefined,
          notes: notes.trim() || undefined,
        });
        vscode.window.showInformationMessage(`#${issue.id} 已改為 ${nextStatus}`);
        await refreshAll();
      } catch (err) {
        vscode.window.showErrorMessage(`變更失敗：${err instanceof Error ? err.message : String(err)}`);
      }
    }
  );

  // 6. Quick Close
  const cmdQuickClose = vscode.commands.registerCommand(
    'redmineFlow.quickClose',
    async (item?: IssueTreeItem) => {
      const issue = await resolveTargetIssue(provider, item);
      if (!issue) {
        return;
      }
      const confirm = await vscode.window.showInputBox({
        prompt: `確認結案 #${issue.id} ${issue.subject}？可選填結案備註或最後工時（直接按 Enter 即結案）`,
        placeHolder: '例：已整合至 IDE  或  1h 驗證完成（可留空）',
      });
      if (confirm === undefined) {
        return;
      }

      try {
        const parsed = confirm.trim() ? parseQuickLog(confirm) : undefined;
        let noteText = parsed?.note;
        if (parsed?.hours !== undefined) {
          try {
            await client.logTime({
              issueId: issue.id,
              hours: parsed.hours,
              activityName: parsed.activity,
              comments: parsed.note,
            });
          } catch {
            // time_tracking module may be disabled; fall back to recording hours in notes
            noteText = `[${parsed.hours}h] ${parsed.note}`;
          }
        }
        await client.updateIssue(issue.id, {
          status: 'Closed',
          doneRatio: 100,
          dueDate: todayIso(),
          notes: noteText,
        });
        vscode.window.showInformationMessage(`已結案 #${issue.id} (Closed / 100%)`);
        await refreshAll();
      } catch (err) {
        vscode.window.showErrorMessage(`結案失敗：${err instanceof Error ? err.message : String(err)}`);
      }
    }
  );

  // 7. Open in Browser
  const cmdOpenBrowser = vscode.commands.registerCommand(
    'redmineFlow.openInBrowser',
    async (item?: IssueTreeItem) => {
      const issue = await resolveTargetIssue(provider, item);
      if (!issue) {
        return;
      }
      const cfg = loadConfig();
      await vscode.env.openExternal(vscode.Uri.parse(`${cfg.url}/issues/${issue.id}`));
    }
  );

  // 8. Batch Close 100% Issues
  const cmdBatchClose = vscode.commands.registerCommand('redmineFlow.batchCloseDone', async () => {
    const candidates = provider.getCachedIssues().filter((i) => i.done_ratio >= 100);
    if (candidates.length === 0) {
      vscode.window.showInformationMessage('目前沒有進度 100% 且未結案的單號。');
      return;
    }
    const picked = await vscode.window.showQuickPick(
      candidates.map((i) => ({
        label: `#${i.id} ${i.subject}`,
        description: `${i.status.name} · 100%`,
        picked: true,
        issue: i,
      })),
      {
        canPickMany: true,
        placeHolder: '勾選要批次結案 (Closed) 的 100% 單號',
      }
    );
    if (!picked || picked.length === 0) {
      return;
    }

    const today = todayIso();
    let ok = 0;
    for (const p of picked) {
      try {
        await client.updateIssue(p.issue.id, {
          status: 'Closed',
          doneRatio: 100,
          dueDate: today,
        });
        ok += 1;
      } catch (err) {
        vscode.window.showWarningMessage(
          `#${p.issue.id} 結案失敗：${err instanceof Error ? err.message : String(err)}`
        );
      }
    }
    vscode.window.showInformationMessage(`已批次結案 ${ok} / ${picked.length} 筆單號。`);
    await refreshAll();
  });

  // 9. Quick Work Memo (saved to local journal.txt for Monthly Report)
  const cmdQuickMemo = vscode.commands.registerCommand('redmineFlow.quickMemo', async () => {
    const text = await vscode.window.showInputBox({
      prompt: '記錄無 Redmine 單號的會議或雜項（將自動收錄至月底月報草稿）',
      placeHolder: '例：與團隊討論下一階段規格與時程',
    });
    if (!text?.trim()) {
      return;
    }
    const cfg = loadConfig();
    if (!cfg.memoFilePath) {
      vscode.window.showErrorMessage('請先在 VSCode 設定 redmineFlow.memoFilePath。');
      return;
    }
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const entry = `\n[${todayIso()} ${hh}:${mm}] ${text.trim()}\n`;

    fs.mkdirSync(path.dirname(cfg.memoFilePath), { recursive: true });
    fs.appendFileSync(cfg.memoFilePath, entry, 'utf-8');
    vscode.window.showInformationMessage('已寫入工作備忘（月底產月報時會自動彙整）。');
  });

  // 10. Generate Weekly / Monthly Reports
  const cmdWeekly = vscode.commands.registerCommand('redmineFlow.generateWeekly', async () => {
    try {
      await runWeeklyReport();
    } catch (err) {
      vscode.window.showErrorMessage(`產出週報失敗：${err instanceof Error ? err.message : String(err)}`);
    }
  });

  const cmdMonthly = vscode.commands.registerCommand('redmineFlow.generateMonthly', async () => {
    try {
      await runMonthlyReport();
    } catch (err) {
      vscode.window.showErrorMessage(`產出月報失敗：${err instanceof Error ? err.message : String(err)}`);
    }
  });

  context.subscriptions.push(
    treeView,
    statusBar,
    cmdOpenDetail,
    cmdRefresh,
    cmdFilter,
    cmdClearFilter,
    cmdCreate,
    cmdQuickLog,
    cmdChangeStatus,
    cmdQuickClose,
    cmdOpenBrowser,
    cmdBatchClose,
    cmdQuickMemo,
    cmdWeekly,
    cmdMonthly
  );

  void refreshAll();
}

export function deactivate(): void {
  // nothing to clean up
}
