"""Collect what was completed / progressed in a date range (shared by review, weekly and monthly)."""
from __future__ import annotations

import re
from dataclasses import asdict, dataclass, field
from datetime import date, datetime, timedelta
from typing import Any

from config import PRIORITY_RANK
from redmine_client import RedmineClient

COMPLETED_STATUS = "Closed"

FIELD_LABELS = {
    "status_id": "狀態",
    "priority_id": "優先權",
    "done_ratio": "完成百分比",
    "due_date": "預計完成日",
    "start_date": "開始日期",
    "subject": "主旨",
    "category_id": "分類",
    "assigned_to_id": "指派給",
    "tracker_id": "Tracker",
    "description": "描述",
}

_IMAGE_MD_RE = re.compile(r"!\[[^\]]*\]\([^)]*\)")


@dataclass
class ActivityEntry:
    """One journal (note and/or field changes) written inside the range."""

    date: str  # local YYYY-MM-DD
    time: str  # local HH:MM
    author: str
    is_me: bool
    notes: str
    changes: list[str] = field(default_factory=list)


@dataclass
class ActivityIssue:
    id: int
    subject: str
    status: str
    priority: str
    category: str
    tracker: str
    done_ratio: int
    start_date: str | None
    due_date: str | None
    closed_on: str | None  # local YYYY-MM-DD
    updated_on: str
    entries: list[ActivityEntry] = field(default_factory=list)

    def notes_text(self) -> list[str]:
        """Non-empty notes in this range, flattened to one line each (oldest first)."""
        return [n for n in (flatten_note(e.notes) for e in self.entries) if n]


@dataclass
class ActivityReport:
    start: date
    end: date
    me: str
    completed: list[ActivityIssue]
    progressed: list[ActivityIssue]

    def to_dict(self) -> dict[str, Any]:
        return {
            "start": self.start.isoformat(),
            "end": self.end.isoformat(),
            "me": self.me,
            "completed": [asdict(i) for i in self.completed],
            "progressed": [asdict(i) for i in self.progressed],
        }


def week_range(ref: date) -> tuple[date, date]:
    """Monday..Sunday of the week containing ref."""
    monday = ref - timedelta(days=ref.weekday())
    return monday, monday + timedelta(days=6)


def clean_note(text: str | None) -> str:
    """Drop inline image markdown (pasted screenshots) and surrounding blank lines."""
    if not text:
        return ""
    cleaned = _IMAGE_MD_RE.sub("", text.replace("\r\n", "\n"))
    lines = [ln.rstrip() for ln in cleaned.split("\n")]
    out: list[str] = []
    for ln in lines:
        if ln.strip() or (out and out[-1].strip()):
            out.append(ln)
    return "\n".join(out).strip()


_FLATTEN_PREFIX_RE = re.compile(r"^\s*(?:#{1,6}\s+|>\s?|[-*+]\s+)")


def flatten_note(text: str) -> str:
    """One-line plain text for reports: drop Markdown heading/quote/bullet markers, code blocks and bold."""
    parts: list[str] = []
    in_fence = False
    for line in clean_note(text).split("\n"):
        if line.strip().startswith(("```", "~~~")):
            in_fence = not in_fence
            continue
        if in_fence:  # code blocks are noise in a one-line summary
            continue
        line = _FLATTEN_PREFIX_RE.sub("", line).replace("**", "").replace("__", "").strip()
        if line:
            parts.append(line)
    return " ".join(" ".join(parts).split())


def _local_dt(iso: str | None) -> datetime | None:
    """Redmine timestamps are UTC ("...Z"): convert to the local timezone."""
    if not iso:
        return None
    try:
        return datetime.fromisoformat(iso.replace("Z", "+00:00")).astimezone()
    except ValueError:
        return None


def _name(obj: Any) -> str:
    return (obj or {}).get("name", "") if isinstance(obj, dict) else ""


class _Lookup:
    """id -> name maps used to make journal field changes readable."""

    def __init__(self, client: RedmineClient) -> None:
        self.status: dict[str, str] = {}
        self.priority: dict[str, str] = {}
        try:
            for s in client._request("GET", "/issue_statuses.json").get("issue_statuses", []):
                self.status[str(s["id"])] = s["name"]
        except Exception:
            pass
        try:
            data = client._request("GET", "/enumerations/issue_priorities.json")
            for p in data.get("issue_priorities", []):
                self.priority[str(p["id"])] = p["name"]
        except Exception:
            pass

    def describe(self, d: dict[str, Any]) -> str | None:
        if d.get("property") == "attachment":
            return f"新增附件：{d.get('new_value') or d.get('name')}"
        if d.get("property") not in ("attr", "cf", None):
            return None
        name = d.get("name", "")
        if name == "description":
            return "描述已更新"
        label = FIELD_LABELS.get(name, name)
        old = d.get("old_value") or ""
        new = d.get("new_value") or ""
        if name == "status_id":
            old, new = self.status.get(old, old), self.status.get(new, new)
        elif name == "priority_id":
            old, new = self.priority.get(old, old), self.priority.get(new, new)
        elif name == "done_ratio":
            old = f"{old}%" if old else ""
            new = f"{new}%" if new else ""
        if old and new:
            return f"{label}：{old} → {new}"
        if new:
            return f"{label} 設為 {new}"
        if old:
            return f"{label} 已清除（原 {old}）"
        return f"{label} 已變更"


def collect_activity(client: RedmineClient, start: date, end: date) -> ActivityReport:
    """Issues completed / progressed within [start, end] (local dates, inclusive).

    An issue is included when it is assigned to me, or I wrote a journal on it
    (or created it) inside the range.
      completed  = status is Closed and closed_on falls inside the range
      progressed = any other issue with journals (or creation) inside the range,
                   including 100% issues that are not closed yet
    """
    me = client.get_current_user()
    me_id = me["id"]
    me_name = f"{me.get('firstname', '')} {me.get('lastname', '')}".strip() or me.get("login", "")
    lookup = _Lookup(client)

    # One day of slack on the server-side filter: it is date-based and may use another timezone.
    candidates = client.list_issues(
        status_id="*",
        updated_on=f">={(start - timedelta(days=1)).isoformat()}",
        sort="updated_on:desc",
    )

    def in_range(dt: datetime | None) -> bool:
        return dt is not None and start <= dt.date() <= end

    completed: list[ActivityIssue] = []
    progressed: list[ActivityIssue] = []
    for brief in candidates:
        full = client.get_issue(brief["id"], include="journals")

        entries: list[ActivityEntry] = []
        mine = (full.get("assigned_to") or {}).get("id") == me_id
        for j in full.get("journals", []):
            dt = _local_dt(j.get("created_on"))
            if not in_range(dt):
                continue
            notes = clean_note(j.get("notes"))
            changes = [c for c in (lookup.describe(d) for d in j.get("details", [])) if c]
            if not notes and not changes:
                continue
            author_id = (j.get("user") or {}).get("id")
            mine = mine or author_id == me_id
            entries.append(
                ActivityEntry(
                    date=dt.date().isoformat(),
                    time=dt.strftime("%H:%M"),
                    author=_name(j.get("user")),
                    is_me=author_id == me_id,
                    notes=notes,
                    changes=changes,
                )
            )

        created = _local_dt(full.get("created_on"))
        created_in_range = in_range(created)
        if created_in_range and (full.get("author") or {}).get("id") == me_id:
            mine = True
        if not mine or not (entries or created_in_range):
            continue

        closed = _local_dt(full.get("closed_on"))
        item = ActivityIssue(
            id=full["id"],
            subject=full.get("subject", ""),
            status=_name(full.get("status")),
            priority=_name(full.get("priority")),
            category=_name(full.get("category")),
            tracker=_name(full.get("tracker")),
            done_ratio=int(full.get("done_ratio") or 0),
            start_date=full.get("start_date"),
            due_date=full.get("due_date"),
            closed_on=closed.date().isoformat() if closed else None,
            updated_on=full.get("updated_on", ""),
        )
        item.entries = sorted(entries, key=lambda e: (e.date, e.time))
        if item.status == COMPLETED_STATUS and in_range(closed):
            completed.append(item)
        else:
            progressed.append(item)

    completed.sort(key=lambda i: (i.closed_on or "", i.id))
    # Most recently active first, then (stable) by priority.
    progressed.sort(key=lambda i: (i.entries[-1].date, i.entries[-1].time) if i.entries else ("", ""), reverse=True)
    progressed.sort(key=lambda i: PRIORITY_RANK.get(i.priority, 9))
    return ActivityReport(start=start, end=end, me=me_name, completed=completed, progressed=progressed)


def to_markdown(report: ActivityReport, title: str) -> str:
    lines = [f"# {title}", ""]

    def block(heading: str, items: list[ActivityIssue], completed: bool) -> None:
        lines.append(f"## {heading} ({len(items)})")
        if not items:
            lines.extend(["- （無）", ""])
            return
        for it in items:
            tail = f"完成於 {it.closed_on}" if completed else f"{it.status} · {it.done_ratio}%"
            lines.append(f"- **#{it.id} {it.subject}**（{tail}）")
            for e in it.entries:
                prefix = f"{e.date[5:].replace('-', '/')}" + ("" if e.is_me else f" {e.author}")
                parts = list(e.changes)
                note = flatten_note(e.notes)
                if note:
                    parts.append(note)
                lines.append(f"  - {prefix}：{'；'.join(parts)}")
        lines.append("")

    block("完成", report.completed, True)
    block("有進展", report.progressed, False)
    return "\n".join(lines).rstrip() + "\n"
