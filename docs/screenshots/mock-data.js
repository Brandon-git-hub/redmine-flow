/**
 * Fictional sample data for README screenshots (general office / business work).
 * Every project, person, issue and note here is made up: never put real (company) data in this file.
 */
'use strict';

const S = (id, name) => ({ id, name });
const ST = {
  todo: S(1, 'To Do'),
  wip: S(2, 'In Progress'),
  suspend: S(3, 'Suspend'),
  pending: S(4, 'Pending'),
  closed: S(5, 'Closed'),
};
const PR = { low: S(1, 'Low'), normal: S(2, 'Normal'), high: S(3, 'High'), urgent: S(4, 'Urgent') };
const TR = { task: S(1, 'Task'), support: S(2, 'Support') };
const CAT = {
  mkt: S(1, '行銷'),
  fin: S(2, '財務'),
  sales: S(3, '業務'),
  admin: S(4, '行政'),
  hr: S(5, '人資'),
};
const ME = S(7, 'Alex Chen');
const MIA = S(8, 'Mia Lin');

function issue(id, subject, status, priority, category, done, extra = {}) {
  return {
    id,
    project: S(1, 'Demo Project'),
    tracker: TR.task,
    status,
    priority,
    author: ME,
    assigned_to: ME,
    category,
    subject,
    start_date: '2026-11-24',
    done_ratio: done,
    created_on: '2026-11-24T01:00:00Z',
    updated_on: '2026-12-04T08:30:00Z',
    ...extra,
  };
}

/** Open issues for the sidebar tree. */
const openIssues = [
  issue(1001, '[行銷] 春季促銷活動頁上線', ST.wip, PR.high, CAT.mkt, 70, { due_date: '2026-12-09' }),
  issue(1007, '[財務] 11 月費用報銷彙整', ST.wip, PR.normal, CAT.fin, 100),
  issue(1002, '[業務] 客戶滿意度問卷整理', ST.wip, PR.normal, CAT.sales, 40),
  issue(1005, '[行政] 辦公室網路設備汰換', ST.pending, PR.urgent, CAT.admin, 50),
  issue(1003, '[人資] 新人到職流程更新', ST.todo, PR.normal, CAT.hr, 0),
  issue(1008, '[業務] 年度合約續約清單', ST.todo, PR.normal, CAT.sales, 0),
  issue(1004, '[行政] 會議室預約規則公告', ST.todo, PR.low, CAT.admin, 0),
  issue(1006, '[行銷] 品牌手冊改版', ST.suspend, PR.low, CAT.mkt, 20),
];

/** A simple line chart picture (SVG) standing in for a pasted screenshot. */
function chartSvg(title, values, color, xLabel) {
  const w = 480;
  const h = 220;
  const max = Math.max(...values) * 1.15;
  const step = (w - 80) / (values.length - 1);
  const pts = values.map((v, i) => `${60 + i * step},${h - 40 - (v / max) * (h - 90)}`).join(' ');
  const grid = [0, 1, 2, 3, 4]
    .map((i) => {
      const y = 50 + i * ((h - 90) / 4);
      return `<line x1="60" y1="${y}" x2="${w - 20}" y2="${y}" stroke="#e5e7eb"/>`;
    })
    .join('');
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
      `<rect width="${w}" height="${h}" fill="#ffffff"/>` +
      `<text x="60" y="30" font-family="Segoe UI, Microsoft JhengHei, sans-serif" font-size="16" font-weight="600" fill="#111827">${title}</text>` +
      grid +
      `<polyline points="${pts}" fill="none" stroke="${color}" stroke-width="3" stroke-linejoin="round"/>` +
      `<text x="60" y="${h - 12}" font-family="Segoe UI, Microsoft JhengHei, sans-serif" font-size="12" fill="#6b7280">${xLabel}</text>` +
      `</svg>`
  );
}

const attachmentBodies = {
  'https://redmine.example.com/attachments/download/11/visits-preview.png': chartSvg(
    '活動頁每日瀏覽數（預覽期）',
    [120, 180, 160, 240, 310, 290, 380, 420, 400, 510],
    '#2563eb',
    '日期 →'
  ),
  'https://redmine.example.com/attachments/download/12/conversion-ab.png': chartSvg(
    '轉換率（A/B 測試，B 版）',
    [1.2, 1.4, 1.3, 1.8, 2.1, 2.0, 2.4, 2.6, 2.5, 2.9],
    '#16a34a',
    '日期 →'
  ),
};

/** Issue detail (GET /issues/1001.json?include=journals,attachments,children). */
const issueDetail = {
  ...openIssues[0],
  description: [
    '## 目標',
    '12/10 前上線春季促銷活動頁，活動期間預計帶來 **2,000** 筆新會員註冊。',
    '',
    '## 上線前檢查',
    '1. 活動文案與折扣規則定稿',
    '2. 主視覺 Banner 完成桌機與手機版',
    '3. 客服常見問題同步更新',
    '',
    '活動企劃書：https://example.com/campaign/spring-2026',
  ].join('\n'),
  children: [
    { id: 1011, tracker: TR.task, subject: '[行銷] 活動文案定稿' },
    { id: 1012, tracker: TR.support, subject: '[設計] 主視覺 Banner 製作' },
  ],
  attachments: [
    {
      id: 11,
      filename: 'visits-preview.png',
      filesize: 48213,
      content_type: 'image/svg+xml',
      content_url: 'https://redmine.example.com/attachments/download/11/visits-preview.png',
    },
    {
      id: 12,
      filename: 'conversion-ab.png',
      filesize: 46877,
      content_type: 'image/svg+xml',
      content_url: 'https://redmine.example.com/attachments/download/12/conversion-ab.png',
    },
    {
      id: 13,
      filename: '活動預算表.xlsx',
      filesize: 182340,
      content_type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      content_url: 'https://redmine.example.com/attachments/download/13/budget.xlsx',
    },
  ],
  journals: [
    {
      id: 1,
      user: ME,
      notes: '',
      created_on: '2026-11-24T02:10:00Z',
      details: [{ property: 'attr', name: 'status_id', old_value: '1', new_value: '2' }],
    },
    {
      id: 2,
      user: ME,
      notes: [
        '# 11/26 預覽期數據',
        '',
        '預覽連結開放給會員後，瀏覽數穩定成長，折扣規則如下：',
        '',
        '```',
        '滿 1,000 折 100',
        '滿 3,000 折 400',
        '```',
        '',
        '![](visits-preview.png)',
      ].join('\n'),
      created_on: '2026-11-26T06:40:00Z',
      details: [
        { property: 'attachment', name: '11', new_value: 'visits-preview.png' },
        { property: 'attr', name: 'done_ratio', old_value: '0', new_value: '40' },
      ],
    },
    {
      id: 3,
      user: MIA,
      notes: '> 主管希望下週一前能看到正式版\n\n客服 FAQ 已更新，可以直接連結到活動頁。',
      created_on: '2026-11-27T01:15:00Z',
      details: [],
    },
    {
      id: 4,
      user: ME,
      notes: [
        '## 12/03 A/B 測試結果',
        '',
        '* B 版主視覺轉換率較 A 版高 **38%**，決定採用 B 版',
        '* 折扣碼統一為 `SPRING2026`',
        '',
        '轉換率趨勢：',
        '',
        '![](conversion-ab.png)',
      ].join('\n'),
      created_on: '2026-12-03T07:20:00Z',
      details: [
        { property: 'attachment', name: '12', new_value: 'conversion-ab.png' },
        { property: 'attr', name: 'done_ratio', old_value: '40', new_value: '70' },
        { property: 'attr', name: 'due_date', old_value: null, new_value: '2026-12-09' },
      ],
    },
  ],
};

/** `rmflow.py review --format json` for the week of 2026-11-30. */
const review = {
  start: '2026-11-30',
  end: '2026-12-06',
  me: ME.name,
  title: '週回顧 2026/11/30 – 12/06（第 49 週）',
  completed: [
    {
      id: 1009,
      subject: '[財務] Q1 部門預算初稿',
      status: 'Closed',
      priority: 'High',
      category: '財務',
      done_ratio: 100,
      closed_on: '2026-12-01',
      entries: [
        { date: '2026-11-30', time: '10:20', author: ME.name, is_me: true, notes: '彙整各部門需求，總額較去年同期 **-5%**', changes: ['完成百分比：60% → 90%'] },
        { date: '2026-12-01', time: '15:05', author: ME.name, is_me: true, notes: '已送主管簽核並通過', changes: ['狀態：In Progress → Closed', '完成百分比：90% → 100%'] },
      ],
    },
    {
      id: 1010,
      subject: '[行政] 年終聚餐場地預訂',
      status: 'Closed',
      priority: 'Normal',
      category: '行政',
      done_ratio: 100,
      closed_on: '2026-12-03',
      entries: [
        { date: '2026-12-03', time: '11:42', author: ME.name, is_me: true, notes: '已預訂 12/20 晚上，可容納 80 人，訂金已付', changes: ['狀態：In Progress → Closed', '完成百分比：50% → 100%'] },
      ],
    },
    {
      id: 1013,
      subject: '[人資] 教育訓練簽到表數位化',
      status: 'Closed',
      priority: 'Low',
      category: '人資',
      done_ratio: 100,
      closed_on: '2026-12-04',
      entries: [
        { date: '2026-12-04', time: '17:30', author: ME.name, is_me: true, notes: '', changes: ['狀態：To Do → Closed', '完成百分比：0% → 100%'] },
      ],
    },
  ],
  progressed: [
    {
      id: 1001,
      subject: '[行銷] 春季促銷活動頁上線',
      status: 'In Progress',
      priority: 'High',
      category: '行銷',
      done_ratio: 70,
      closed_on: null,
      entries: [
        { date: '2026-12-03', time: '15:20', author: ME.name, is_me: true, notes: '## 12/03 A/B 測試結果\n\n* B 版主視覺轉換率較 A 版高 **38%**，決定採用 B 版\n* 折扣碼統一為 `SPRING2026`', changes: ['完成百分比：40% → 70%', '預計完成日 設為 2026-12-09'] },
      ],
    },
    {
      id: 1007,
      subject: '[財務] 11 月費用報銷彙整',
      status: 'In Progress',
      priority: 'Normal',
      category: '財務',
      done_ratio: 100,
      closed_on: null,
      entries: [
        { date: '2026-12-02', time: '09:48', author: MIA.name, is_me: false, notes: '業務部還有 3 張單據未附發票，請協助追蹤', changes: [] },
        { date: '2026-12-02', time: '14:10', author: ME.name, is_me: true, notes: '單據已補齊，明細表已交給 Mia 確認後結案', changes: ['完成百分比：80% → 100%'] },
      ],
    },
    {
      id: 1002,
      subject: '[業務] 客戶滿意度問卷整理',
      status: 'In Progress',
      priority: 'Normal',
      category: '業務',
      done_ratio: 40,
      closed_on: null,
      entries: [
        { date: '2026-12-05', time: '16:00', author: ME.name, is_me: true, notes: '已回收 126 份問卷，下週整理成簡報', changes: ['完成百分比：20% → 40%'] },
      ],
    },
  ],
};
review.markdown = `# ${review.title}\n`;

module.exports = { openIssues, issueDetail, attachmentBodies, review };
