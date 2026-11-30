"""Parse jrnl entries and sync them to Redmine (time entries + issue updates)."""
from __future__ import annotations

import hashlib
import json
import os
import re
import subprocess
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Any

from config import DATA_DIR, SYNC_STATE_FILE
from redmine_client import RedmineClient

ISSUE_RE = re.compile(r"#(\d+)\b")
LEADING_ISSUE_RE = re.compile(r"^\s*(\d{3,6})\b")
HOURS_RE = re.compile(r"(?i)(?<!\w)(\d+(?:\.\d+)?)\s*(h|hr|hrs|m|min|mins)\b")
DONE_RE = re.compile(r"(?<!\w)(\d{1,3})%")
AT_TAG_RE = re.compile(r"[@+]([A-Za-z0-9_\-]+)")

STATUS_TAGS = {
    "todo": "To Do",
    "wip": "In Progress",
    "progress": "In Progress",
    "pending": "Pending",
    "suspend": "Suspend",
    "close": "Closed",
    "closed": "Closed",
    "done": "Closed",
    "reject": "Rejected",
}

ACTIVITY_TAGS = {
    "design": "Design",
    "dev": "Development",
    "development": "Development",
}


@dataclass
class ParsedEntry:
    entry_hash: str
    spent_on: str
    time_str: str
    raw_text: str
    issue_id: int | None
    hours: float | None
    done_ratio: int | None
    status: str | None
    activity: str | None
    note: str


def fetch_jrnl_entries(from_date: str, to_date: str | None = None) -> list[dict[str, Any]]:
    cmd = ["jrnl", "-from", from_date]
    if to_date:
        cmd.extend(["-to", to_date])
    cmd.extend(["--format", "json"])

    env = os.environ.copy()
    env["PYTHONUTF8"] = "1"
    env["PYTHONIOENCODING"] = "utf-8"

    proc = subprocess.run(
        cmd,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=env,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"執行 jrnl 失敗: {proc.stderr.strip() or proc.stdout.strip()}")

    raw = proc.stdout.strip()
    if not raw:
        return []
    try:
        data = json.loads(raw)
    except json.JSONDecodeError:
        return []
    return data.get("entries", [])


def parse_entry(entry: dict[str, Any]) -> ParsedEntry:
    spent_on = entry.get("date", date.today().isoformat())
    time_str = entry.get("time", "09:00")
    title = (entry.get("title") or "").strip()
    body = (entry.get("body") or "").strip()
    raw_text = f"{title}\n{body}".strip() if body else title

    hash_src = f"{spent_on}|{time_str}|{raw_text}"
    entry_hash = hashlib.sha256(hash_src.encode("utf-8")).hexdigest()[:16]

    issue_match = ISSUE_RE.search(raw_text)
    used_leading_issue = False
    if issue_match:
        issue_id = int(issue_match.group(1))
    else:
        lead_match = LEADING_ISSUE_RE.match(raw_text)
        if lead_match:
            issue_id = int(lead_match.group(1))
            used_leading_issue = True
        else:
            issue_id = None

    hours: float | None = None
    h_match = HOURS_RE.search(raw_text)
    if h_match:
        val = float(h_match.group(1))
        unit = h_match.group(2).lower()
        hours = round(val / 60.0, 2) if unit.startswith("m") else round(val, 2)

    done_ratio: int | None = None
    d_match = DONE_RE.search(raw_text)
    if d_match:
        done_ratio = max(0, min(100, int(d_match.group(1))))

    status: str | None = None
    activity: str | None = None
    for tag in AT_TAG_RE.findall(raw_text):
        low = tag.lower()
        if low in STATUS_TAGS:
            status = STATUS_TAGS[low]
        elif low in ACTIVITY_TAGS:
            activity = ACTIVITY_TAGS[low]

    if status == "Closed" and done_ratio is None:
        done_ratio = 100

    # Clean control tokens to build a clean note
    cleaned = ISSUE_RE.sub("", raw_text)
    if used_leading_issue:
        cleaned = LEADING_ISSUE_RE.sub("", cleaned, count=1)
    cleaned = HOURS_RE.sub("", cleaned)
    cleaned = DONE_RE.sub("", cleaned)
    cleaned = AT_TAG_RE.sub(
        lambda m: "" if m.group(1).lower() in STATUS_TAGS or m.group(1).lower() in ACTIVITY_TAGS else m.group(0),
        cleaned,
    )
    cleaned = re.sub(r"[ \t]+", " ", cleaned).strip()
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned)

    return ParsedEntry(
        entry_hash=entry_hash,
        spent_on=spent_on,
        time_str=time_str,
        raw_text=raw_text,
        issue_id=issue_id,
        hours=hours,
        done_ratio=done_ratio,
        status=status,
        activity=activity,
        note=cleaned or raw_text,
    )


def _load_sync_state() -> dict[str, Any]:
    if not SYNC_STATE_FILE.exists():
        return {"synced": {}}
    try:
        return json.loads(SYNC_STATE_FILE.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        return {"synced": {}}


def _save_sync_state(state: dict[str, Any]) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    SYNC_STATE_FILE.write_text(
        json.dumps(state, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )


def sync_jrnl_to_redmine(
    client: RedmineClient,
    from_date: str,
    to_date: str | None = None,
    apply: bool = False,
    force: bool = False,
) -> tuple[int, int]:
    entries = fetch_jrnl_entries(from_date, to_date)
    if not entries:
        print(f"區間 {from_date} ~ {to_date or 'today'} 內沒有任何 jrnl 紀錄。")
        return (0, 0)

    state = _load_sync_state()
    synced_map: dict[str, Any] = state.setdefault("synced", {})

    pending: list[ParsedEntry] = []
    skipped_synced = 0
    skipped_no_issue = 0

    for raw_entry in entries:
        parsed = parse_entry(raw_entry)
        if parsed.issue_id is None:
            skipped_no_issue += 1
            continue
        if not force and parsed.entry_hash in synced_map:
            skipped_synced += 1
            continue
        pending.append(parsed)

    if not pending:
        print(
            f"沒有需要同步的紀錄（已同步略過: {skipped_synced}，無 #單號略過: {skipped_no_issue}）。"
        )
        return (0, skipped_synced)

    mode_label = "執行同步" if apply else "預覽模式 (加 --apply 才會真正寫入 Redmine)"
    print(f"=== jrnl -> Redmine 同步 [{mode_label}] ===")
    print(f"待同步: {len(pending)} 筆 | 已同步略過: {skipped_synced} | 無 #單號略過: {skipped_no_issue}\n")

    done_count = 0
    for item in pending:
        actions: list[str] = []
        if item.hours:
            actions.append(f"工時 {item.hours}h ({item.activity or 'Development'})")
        if item.status:
            actions.append(f"狀態->{item.status}")
        if item.done_ratio is not None:
            actions.append(f"進度->{item.done_ratio}%")
        if item.note:
            actions.append(f"備註: {item.note[:50]}")

        print(f"  [{item.spent_on}] #{item.issue_id} | " + " | ".join(actions))

        if apply:
            note_text = item.note
            time_logged = False
            if item.hours:
                try:
                    client.log_time(
                        issue_id=item.issue_id,
                        hours=item.hours,
                        spent_on=item.spent_on,
                        activity=item.activity,
                        comments=item.note,
                    )
                    time_logged = True
                except Exception:
                    # Fallback when project does not enable time_tracking module
                    note_text = f"[{item.hours}h] {item.note}"
            need_issue_update = (
                item.status is not None
                or item.done_ratio is not None
                or (note_text and not time_logged)
                or (note_text and (item.status is not None or item.done_ratio is not None))
            )
            if need_issue_update:
                due_date = item.spent_on if item.status == "Closed" else None
                client.update_issue(
                    issue_id=item.issue_id,
                    status=item.status,
                    done_ratio=item.done_ratio,
                    notes=note_text,
                    due_date=due_date,
                )
            synced_map[item.entry_hash] = {
                "issue_id": item.issue_id,
                "spent_on": item.spent_on,
                "hours": item.hours,
                "status": item.status,
                "done_ratio": item.done_ratio,
            }
            done_count += 1

    if apply:
        _save_sync_state(state)
        print(f"\n完成！已同步 {done_count} 筆紀錄至 Redmine。")
    else:
        print("\n確認無誤後，請加上 --apply 執行實際同步。")

    return (done_count, skipped_synced)


def resolve_date_range(today: bool, week: bool, from_date: str | None, to_date: str | None) -> tuple[str, str]:
    now = date.today()
    if from_date:
        return (from_date, to_date or now.isoformat())
    if week:
        monday = now - timedelta(days=now.weekday())
        return (monday.isoformat(), now.isoformat())
    # default: today
    return (now.isoformat(), now.isoformat())
