#!/usr/bin/env python3
"""Unified CLI for Redmine issues + Weekly/Monthly Excel Reports."""
from __future__ import annotations

import argparse
import json
import sys
from datetime import date, datetime, timedelta

from activity import collect_activity, to_markdown, week_range
from config import DEFAULT_CATEGORY, REDMINE_URL
from redmine_client import RedmineClient, RedmineError
from reports import generate_monthly_report, generate_weekly_report


def _ensure_utf8_console() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        try:
            sys.stdout.reconfigure(encoding="utf-8", errors="replace")
            sys.stderr.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass


def cmd_meta(client: RedmineClient, _args: argparse.Namespace) -> None:
    meta = client.get_project_meta()
    print(f"專案: {meta['name']} ({meta['identifier']})")
    print("\n[Trackers]")
    for t in meta.get("trackers", []):
        print(f"  {t['id']:>2}  {t['name']}")
    print("\n[Categories]")
    for c in meta.get("issue_categories", []):
        print(f"  {c['id']:>2}  {c['name']}")
    print("\n[Time Entry Activities]")
    for a in meta.get("time_entry_activities", []):
        print(f"  {a['id']:>2}  {a['name']}")
    print("\n[Statuses]")
    print("  To Do | In Progress | Pending | Suspend | Closed | Rejected")
    print("\n[Priorities]")
    print("  Low | Normal | High | Urgent | Immediate")


def cmd_ls(client: RedmineClient, args: argparse.Namespace) -> None:
    status_id = "*" if args.all else "open"
    issues = client.list_issues(status_id=status_id, sort="updated_on:desc", limit_total=args.limit)
    if args.query:
        q = args.query.lower()
        issues = [
            i
            for i in issues
            if q in i["subject"].lower()
            or q in ((i.get("category") or {}).get("name", "")).lower()
            or q == str(i["id"])
        ]
    if not issues:
        print("查無符合條件的單號。")
        return

    print(f"{'#':>5}  {'狀態':<11} {'優先權':<7} {'進度':>4}  {'分類':<12} 主旨")
    print("-" * 88)
    for i in issues:
        cat = (i.get("category") or {}).get("name", "-")[:12]
        st = i["status"]["name"][:11]
        pr = i["priority"]["name"][:7]
        done = f"{i.get('done_ratio', 0)}%"
        print(f"{i['id']:>5}  {st:<11} {pr:<7} {done:>4}  {cat:<12} {i['subject']}")
    print(f"\n共 {len(issues)} 筆")


def cmd_new(client: RedmineClient, args: argparse.Namespace) -> None:
    issue = client.create_issue(
        subject=args.subject,
        tracker=args.tracker,
        category=args.category,
        priority=args.priority,
        description=args.desc or "",
        start_date=args.start,
        due_date=args.due,
        done_ratio=args.done,
    )
    print(f"已建立 Issue #{issue['id']}: {issue['subject']}")
    print(f"連結: {REDMINE_URL}/issues/{issue['id']}")


def cmd_up(client: RedmineClient, args: argparse.Namespace) -> None:
    if (
        args.status is None
        and args.done is None
        and args.notes is None
        and args.hours is None
        and args.due is None
        and args.priority is None
    ):
        raise RedmineError("請至少指定一個要更新的欄位（-s 狀態 / -d 進度 / -n 備註 / -H 工時 / --due 完成日）。")

    if args.hours is not None:
        client.log_time(
            issue_id=args.issue_id,
            hours=args.hours,
            spent_on=args.spent_on,
            activity=args.activity,
            comments=args.notes or "",
        )
        print(f"已登記工時: #{args.issue_id} -> {args.hours}h ({args.activity or 'Development'})")

    has_issue_fields = any(
        x is not None for x in (args.status, args.done, args.notes, args.due, args.priority)
    )
    if has_issue_fields:
        client.update_issue(
            issue_id=args.issue_id,
            status=args.status,
            done_ratio=args.done,
            notes=args.notes,
            due_date=args.due,
            priority=args.priority,
        )
        print(f"已更新 Issue #{args.issue_id}。")


def cmd_close(client: RedmineClient, args: argparse.Namespace) -> None:
    today_str = date.today().isoformat()
    if args.hours is not None:
        client.log_time(
            issue_id=args.issue_id,
            hours=args.hours,
            spent_on=today_str,
            activity=args.activity,
            comments=args.notes or "Closed",
        )
    client.update_issue(
        issue_id=args.issue_id,
        status="Closed",
        done_ratio=100,
        due_date=today_str,
        notes=args.notes,
    )
    print(f"已結案 Issue #{args.issue_id} (Closed / 100% / 完成日 {today_str})。")


def cmd_review(client: RedmineClient, args: argparse.Namespace) -> None:
    ref = datetime.strptime(args.date, "%Y-%m-%d").date() if args.date else date.today()
    ref -= timedelta(weeks=args.prev)
    monday, sunday = week_range(ref)
    report = collect_activity(client, monday, sunday)
    title = f"週回顧 {monday:%Y/%m/%d} – {sunday:%m/%d}（第 {monday.isocalendar()[1]} 週）"
    markdown = to_markdown(report, title)
    if args.format == "json":
        payload = report.to_dict()
        payload["title"] = title
        payload["markdown"] = markdown
        print(json.dumps(payload, ensure_ascii=False))
    else:
        print(markdown)


def cmd_weekly(client: RedmineClient, args: argparse.Namespace) -> None:
    target = datetime.strptime(args.date, "%Y-%m-%d").date() if args.date else None
    out_path = generate_weekly_report(
        client=client,
        target_date=target,
        template_path=args.template,
        overwrite=args.overwrite,
        exclude_statuses=args.exclude_status,
    )
    print(f"週報已產出: {out_path}")


def cmd_monthly(client: RedmineClient, args: argparse.Namespace) -> None:
    y, m = None, None
    if args.month:
        parts = args.month.split("-")
        if len(parts) != 2:
            raise ValueError("--month 格式請使用 YYYY-MM，例如 2026-11")
        y, m = int(parts[0]), int(parts[1])
    out_xlsx, out_md = generate_monthly_report(
        client=client,
        year=y,
        month=m,
        template_path=args.template,
        overwrite=args.overwrite,
    )
    print(f"月報 Excel 已產出: {out_xlsx}")
    print(f"月報 Markdown 草稿: {out_md}")


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        prog="rmflow",
        description="Redmine 免開網頁填單與週月報自動產出工具",
    )
    sub = p.add_subparsers(dest="command", required=True)

    # meta
    sub.add_parser("meta", help="列出專案可用的 Tracker / Category / Status / Activity").set_defaults(
        func=cmd_meta
    )

    # ls
    p_ls = sub.add_parser("ls", help="列出 Redmine Issues")
    p_ls.add_argument("-a", "--all", action="store_true", help="包含已結案的單")
    p_ls.add_argument("-q", "--query", help="關鍵字或單號過濾")
    p_ls.add_argument("-n", "--limit", type=int, default=50, help="最多顯示筆數 (預設 50)")
    p_ls.set_defaults(func=cmd_ls)

    # new
    p_new = sub.add_parser("new", help="快速建立新 Issue")
    p_new.add_argument("subject", help="主旨")
    p_new.add_argument("-t", "--tracker", default="Development", help="Tracker 名稱或 ID")
    p_new.add_argument("-c", "--category", default=DEFAULT_CATEGORY or None, help="分類名稱或 ID（預設取 .env 的 DEFAULT_CATEGORY）")
    p_new.add_argument("-p", "--priority", default="Normal", help="優先權 (Low/Normal/High/Urgent)")
    p_new.add_argument("--desc", help="詳細描述")
    p_new.add_argument("--start", help="開始日期 YYYY-MM-DD (預設今天)")
    p_new.add_argument("--due", help="預計完成日 YYYY-MM-DD")
    p_new.add_argument("-d", "--done", type=int, default=0, help="初始進度 0-100")
    p_new.set_defaults(func=cmd_new)

    # up
    p_up = sub.add_parser("up", help="更新 Issue 狀態/進度/備註/工時")
    p_up.add_argument("issue_id", type=int, help="Issue 單號")
    p_up.add_argument("-s", "--status", help="狀態 (To Do / In Progress / Pending / Suspend / Closed)")
    p_up.add_argument("-d", "--done", type=int, help="完成百分比 0-100")
    p_up.add_argument("-n", "--notes", help="進度備註 / 留言")
    p_up.add_argument("-H", "--hours", type=float, help="登記工時 (小時)")
    p_up.add_argument("-a", "--activity", default="Development", help="工時活動 (Design / Development)")
    p_up.add_argument("--spent-on", help="工時日期 YYYY-MM-DD (預設今天)")
    p_up.add_argument("--due", help="完成日期 YYYY-MM-DD")
    p_up.add_argument("-p", "--priority", help="優先權")
    p_up.set_defaults(func=cmd_up)

    # close
    p_cl = sub.add_parser("close", help="快速結案 (Closed + 100%% + 完成日=今天)")
    p_cl.add_argument("issue_id", type=int, help="Issue 單號")
    p_cl.add_argument("-n", "--notes", help="結案備註")
    p_cl.add_argument("-H", "--hours", type=float, help="順便登記工時 (小時)")
    p_cl.add_argument("-a", "--activity", default="Development", help="工時活動")
    p_cl.set_defaults(func=cmd_close)

    # review
    p_rv = sub.add_parser("review", help="週回顧：列出某週 (週一~週日) 完成與有進展的單號及紀錄")
    p_rv.add_argument("--date", help="指定週內任一天 YYYY-MM-DD (預設本週)")
    p_rv.add_argument("--prev", type=int, default=0, help="往前推 N 週 (例: --prev 1 為上週)")
    p_rv.add_argument("--format", choices=["md", "json"], default="md", help="輸出格式 (預設 md)")
    p_rv.set_defaults(func=cmd_review)

    # weekly
    p_wk = sub.add_parser("weekly", help="產出週報 Excel (保留既有格式與歷史分頁)")
    p_wk.add_argument("--date", help="指定週內任一天 YYYY-MM-DD (預設本週)")
    p_wk.add_argument("--template", help="指定底稿 Excel 路徑")
    p_wk.add_argument("--overwrite", action="store_true", help="若該週已存在則覆寫")
    p_wk.add_argument(
        "--exclude-status",
        action="append",
        default=[],
        help="排除指定狀態的單號（可重複指定，例: --exclude-status Suspend）",
    )
    p_wk.set_defaults(func=cmd_weekly)

    # monthly
    p_mo = sub.add_parser("monthly", help="產出月報 Excel 與 Markdown 草稿")
    p_mo.add_argument("--month", help="目標月份 YYYY-MM (預設當月)")
    p_mo.add_argument("--template", help="指定底稿 Excel 路徑")
    p_mo.add_argument("--overwrite", action="store_true", help="若該月已有內容則覆寫")
    p_mo.set_defaults(func=cmd_monthly)

    return p


def main() -> int:
    _ensure_utf8_console()
    parser = build_parser()
    args = parser.parse_args()
    try:
        client = RedmineClient()
        args.func(client, args)
        return 0
    except (RedmineError, FileNotFoundError, RuntimeError, ValueError) as exc:
        print(f"[錯誤] {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
