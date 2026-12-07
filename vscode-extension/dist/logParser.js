"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseQuickLog = parseQuickLog;
const HOURS_RE = /(?<!\w)(\d+(?:\.\d+)?)\s*(h|hr|hrs|m|min|mins)\b/i;
const DONE_RE = /(?<!\w)(\d{1,3})%/;
const TAG_RE = /[@+]([A-Za-z0-9_-]+)/g;
const STATUS_TAGS = {
    todo: 'To Do',
    wip: 'In Progress',
    progress: 'In Progress',
    pending: 'Pending',
    suspend: 'Suspend',
    close: 'Closed',
    closed: 'Closed',
    done: 'Closed',
    reject: 'Rejected',
};
const ACTIVITY_TAGS = {
    design: 'Design',
    dev: 'Development',
    development: 'Development',
};
/**
 * Parse natural shorthand input like:
 *   "2h 完成模組 A 驗證 90% +wip"
 *   "30m 修改規格文件 +design"
 *   "1h 驗證全部通過 +close"
 */
function parseQuickLog(raw) {
    const trimmed = String(raw || '').trim();
    let hours;
    const hMatch = HOURS_RE.exec(trimmed);
    if (hMatch) {
        const val = parseFloat(hMatch[1]);
        const unit = hMatch[2].toLowerCase();
        hours = unit.startsWith('m')
            ? Math.round((val / 60) * 100) / 100
            : Math.round(val * 100) / 100;
    }
    let doneRatio;
    const dMatch = DONE_RE.exec(trimmed);
    if (dMatch) {
        doneRatio = Math.max(0, Math.min(100, parseInt(dMatch[1], 10)));
    }
    let status;
    let activity;
    for (const match of trimmed.matchAll(TAG_RE)) {
        const key = match[1].toLowerCase();
        if (key in STATUS_TAGS) {
            status = STATUS_TAGS[key];
        }
        else if (key in ACTIVITY_TAGS) {
            activity = ACTIVITY_TAGS[key];
        }
    }
    if (status === 'Closed' && doneRatio === undefined) {
        doneRatio = 100;
    }
    const cleaned = trimmed
        .replace(HOURS_RE, '')
        .replace(DONE_RE, '')
        .replace(TAG_RE, (full, tag) => {
        const low = tag.toLowerCase();
        return low in STATUS_TAGS || low in ACTIVITY_TAGS ? '' : full;
    })
        .replace(/[ \t]{2,}/g, ' ')
        .trim();
    return {
        hours,
        doneRatio,
        status,
        activity,
        note: cleaned || trimmed,
    };
}
