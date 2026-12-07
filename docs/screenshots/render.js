/**
 * Render README screenshot pages (HTML) from the real extension code in vscode-extension/dist,
 * with a mocked `vscode` module and the fictional data in mock-data.js.
 *
 * Usage: node render.js <outDir>   (make.js calls this, then screenshots each page)
 */
'use strict';

const childProcess = require('child_process');
const fs = require('fs');
const Module = require('module');
const path = require('path');
const mock = require('./mock-data');

const outDir = path.resolve(process.argv[2] || path.join(__dirname, 'out'));
const distDir = path.resolve(__dirname, '../../vscode-extension/dist');
const iconSvg = fs.readFileSync(path.resolve(__dirname, '../../vscode-extension/media/icon.svg'), 'utf8');
const themeCss = fs.readFileSync(path.join(__dirname, 'theme.css'), 'utf8');

// ---------- mocked environment ----------
const cfg = {
  url: 'https://redmine.example.com',
  apiKey: 'demo',
  projectIdentifier: 'demo',
  userId: 0,
  pythonPath: 'python',
  rmflowScriptPath: 'rmflow.py',
  weeklyExcludeStatuses: [],
};
const panels = [];
const vscode = {
  EventEmitter: class {
    constructor() {
      this.event = () => {};
    }
    fire() {}
  },
  TreeItem: class {
    constructor(label, collapsibleState) {
      this.label = label;
      this.collapsibleState = collapsibleState;
    }
  },
  TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
  ThemeIcon: class {
    constructor(id, color) {
      this.id = id;
      this.color = color;
    }
  },
  ThemeColor: class {
    constructor(id) {
      this.id = id;
    }
  },
  MarkdownString: class {
    appendMarkdown() {}
  },
  StatusBarAlignment: { Left: 1 },
  ViewColumn: { Active: -1 },
  ProgressLocation: { Notification: 15 },
  Uri: { parse: (s) => s, file: (s) => s },
  env: {},
  workspace: { getConfiguration: () => ({ get: (k, d) => (k in cfg ? cfg[k] : d) }) },
  commands: { executeCommand: async () => {} },
  window: {
    showInformationMessage() {},
    showErrorMessage(m) {
      throw new Error(m);
    },
    createWebviewPanel: () => {
      const p = {
        title: '',
        webview: { html: '', onDidReceiveMessage() {}, postMessage() {} },
        onDidDispose() {},
        reveal() {},
      };
      panels.push(p);
      return p;
    },
  },
};
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (req, ...rest) {
  return req === 'vscode' ? 'vscode' : origResolve.call(this, req, ...rest);
};
require.cache.vscode = { id: 'vscode', filename: 'vscode', loaded: true, exports: vscode };

global.fetch = async (url) => {
  const json = (o) => ({ ok: true, status: 200, text: async () => JSON.stringify(o) });
  if (url.includes('/issues/1001.json')) return json({ issue: mock.issueDetail });
  if (url.includes('/issues.json')) return json({ issues: mock.openIssues, total_count: mock.openIssues.length });
  const body = mock.attachmentBodies[url];
  if (body) return { ok: true, status: 200, arrayBuffer: async () => body };
  throw new Error(`mock fetch: unexpected ${url}`);
};

// The weekly review runs `rmflow.py review --format json`: answer with the mock JSON instead.
childProcess.execFile = (_cmd, _args, _opts, cb) => cb(null, JSON.stringify(mock.review), '');

// ---------- helpers ----------
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function findCodiconFont() {
  const base = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Microsoft VS Code');
  const candidates = [path.join(base, 'resources/app/out/media/codicon.ttf')];
  if (fs.existsSync(base)) {
    for (const d of fs.readdirSync(base)) {
      candidates.push(path.join(base, d, 'resources/app/out/media/codicon.ttf'));
    }
  }
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) throw new Error('codicon.ttf not found: install VS Code (user setup) or edit findCodiconFont()');
  // Embedded as a data URI: the page must not carry local paths (user name) or need file access.
  return `data:font/ttf;base64,${fs.readFileSync(found).toString('base64')}`;
}

// Codicon code points (from VS Code's codicon registry).
const CODICON = {
  'play-circle': 60326, 'circle-outline': 60092, clock: 60034, 'debug-pause': 60113, issues: 60172,
  flame: 60146, 'arrow-up': 60065, 'pass-filled': 60339, add: 60000, refresh: 60215, filter: 60145,
  table: 60343, calendar: 60080, history: 60034, files: 60144, search: 60013, 'source-control': 60008,
  extensions: 60134, ellipsis: 60028, edit: 60019, 'arrow-swap': 60363, check: 60082,
  'chevron-down': 60084, 'chevron-right': 60086, 'collapse-all': 60101, pulse: 60209,
  'link-external': 60180, account: 60313, 'settings-gear': 60241, 'list-unordered': 60140,
};
const THEME_COLOR = {
  'charts.blue': 'var(--wb-chart-blue)', 'charts.yellow': 'var(--wb-chart-yellow)', 'charts.green': 'var(--wb-chart-green)',
  'charts.red': 'var(--wb-chart-red)', 'charts.orange': 'var(--wb-chart-orange)', disabledForeground: 'var(--wb-disabled)',
};
const ci = (name, color) =>
  `<span class="ci" style="${color ? `color:${THEME_COLOR[color] || color}` : ''}">&#${CODICON[name] || CODICON.issues};</span>`;

function themed(html) {
  return html
    .replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, '')
    .replace('<head>', `<head><style>${themeCss}</style>`)
    .replace('acquireVsCodeApi()', '({ postMessage() {} })');
}

// ---------- pages ----------
async function renderSidebar() {
  const { RedmineClient } = require(path.join(distDir, 'redmineClient.js'));
  const { IssuesTreeProvider } = require(path.join(distDir, 'issuesTreeProvider.js'));
  const provider = new IssuesTreeProvider(new RedmineClient());
  await provider.refresh();
  const groups = await provider.getChildren();

  const rows = [];
  for (const g of groups) {
    const open = g.collapsibleState === vscode.TreeItemCollapsibleState.Expanded;
    rows.push(
      `<div class="row" style="padding-left:8px">${ci(open ? 'chevron-down' : 'chevron-right')}${ci(g.iconPath.id, g.iconPath.color && g.iconPath.color.id)}<span class="label">${esc(g.label)}</span></div>`
    );
    if (!open) continue;
    for (const item of await provider.getChildren(g)) {
      const selected = item.issue.id === 1001;
      const actions = selected
        ? `<span class="actions">${ci('edit')}${ci('arrow-swap')}${ci('check')}${ci('link-external')}</span>`
        : '';
      rows.push(
        `<div class="row${selected ? ' selected' : ''}" style="padding-left:28px">${ci(item.iconPath.id, item.iconPath.color && item.iconPath.color.id)}<span class="label">${esc(item.label)}</span><span class="desc">${esc(item.description)}</span>${actions}</div>`
      );
    }
  }

  const wip = mock.openIssues.find((i) => i.status.name === 'In Progress');
  const shortSubj = wip.subject.length > 26 ? `${wip.subject.slice(0, 26)}…` : wip.subject;
  const font = findCodiconFont();
  return `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><style>
${themeCss}
@font-face { font-family: codicon; src: url("${font}") format("truetype"); }
* { box-sizing: border-box; }
body { margin: 0; background: var(--wb-sidebar); color: var(--wb-sidebar-title); font: 13px/22px var(--vscode-font-family); }
.win { display: grid; grid-template-columns: 48px 1fr; grid-template-rows: 1fr 22px; width: 560px; height: 520px; border: 1px solid var(--wb-border); }
.ab { background: var(--wb-activitybar); border-right: 1px solid var(--wb-border); display: flex; flex-direction: column; align-items: center; padding-top: 6px; gap: 2px; }
.ab .slot { width: 48px; height: 48px; display: flex; align-items: center; justify-content: center; color: var(--wb-activitybar-inactive); font-size: 24px; }
.ab .slot.active { color: var(--wb-activitybar-fg); box-shadow: inset 2px 0 0 var(--wb-list-active-border); }
.ab .slot svg { width: 24px; height: 24px; }
.ci { font-family: codicon; font-size: 16px; line-height: 22px; width: 20px; display: inline-flex; justify-content: center; flex-shrink: 0; }
.ab .ci { font-size: 24px; width: auto; line-height: 1; }
.side { overflow: hidden; display: flex; flex-direction: column; }
.title { height: 35px; display: flex; align-items: center; padding: 0 8px 0 20px; font-size: 11px; letter-spacing: .04em; }
.title .grow { flex: 1; }
.title .ci { width: 24px; color: #cccccc; }
.section { height: 22px; display: flex; align-items: center; font-size: 11px; font-weight: 700; letter-spacing: .04em; padding-left: 2px; border-top: 1px solid var(--wb-border); }
.row { height: 22px; display: flex; align-items: center; gap: 2px; white-space: nowrap; padding-right: 6px; }
.row .label { margin-left: 4px; overflow: hidden; text-overflow: ellipsis; }
.row .desc { margin-left: 8px; color: var(--vscode-descriptionForeground); font-size: 12px; flex-shrink: 0; }
.row.selected { background: var(--wb-list-active); outline: 1px solid var(--wb-list-active-border); outline-offset: -1px; }
.row .actions { margin-left: auto; display: flex; padding-left: 6px; background: var(--wb-list-active); }
.status { grid-column: 1 / 3; background: var(--wb-statusbar); border-top: 1px solid var(--wb-border); color: var(--wb-statusbar-fg); font-size: 12px; display: flex; align-items: center; padding: 0 10px; gap: 4px; }
.status .ci { font-size: 14px; width: 16px; }
</style></head><body>
<div class="win">
  <div class="ab">
    <div class="slot">${ci('files')}</div>
    <div class="slot">${ci('search')}</div>
    <div class="slot">${ci('source-control')}</div>
    <div class="slot">${ci('extensions')}</div>
    <div class="slot active">${iconSvg}</div>
  </div>
  <div class="side">
    <div class="title"><span class="grow">REDMINE FLOW</span>${ci('add')}${ci('refresh')}${ci('filter')}${ci('table')}${ci('calendar')}${ci('history')}${ci('ellipsis')}</div>
    <div class="section">${ci('chevron-down')}MY ISSUES</div>
    ${rows.join('\n    ')}
  </div>
  <div class="status">${ci('pulse')}<span>#${wip.id} ${esc(shortSubj)} (${wip.done_ratio}%)</span></div>
</div>
</body></html>`;
}

async function renderDetail() {
  const { RedmineClient } = require(path.join(distDir, 'redmineClient.js'));
  const { IssueDetailManager } = require(path.join(distDir, 'issueDetailPanel.js'));
  await new IssueDetailManager(new RedmineClient()).openIssue(1001);
  return themed(panels[panels.length - 1].webview.html);
}

async function renderReview() {
  const { WeeklyReviewPanel } = require(path.join(distDir, 'weeklyReview.js'));
  await new WeeklyReviewPanel({}).show(new Date(2026, 10, 30));
  // "本週" is relative to today; keep the screenshot stable by showing it enabled.
  return themed(panels[panels.length - 1].webview.html).replace('id="btnThis" disabled', 'id="btnThis"');
}

(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  const pages = { sidebar: await renderSidebar(), detail: await renderDetail(), review: await renderReview() };
  for (const [name, html] of Object.entries(pages)) {
    fs.writeFileSync(path.join(outDir, `${name}.html`), html);
    console.log(`rendered ${name}.html`);
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
