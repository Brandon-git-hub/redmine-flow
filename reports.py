"""Generate Weekly and Monthly Excel reports matching existing templates."""
from __future__ import annotations

import calendar
import re
from collections import defaultdict
from copy import copy
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any

import openpyxl
from openpyxl.styles import Alignment, Border, PatternFill, Side
from openpyxl.worksheet.worksheet import Worksheet

from config import (
    MONTHLY_PREFIX,
    OUTPUT_DIR,
    PRIORITY_RANK,
    TEMPLATE_DIR,
    WEEKLY_PREFIX,
)
from jrnl_sync import fetch_jrnl_entries, parse_entry
from redmine_client import RedmineClient

GROUP_PATTERN = re.compile(
    r"\b((?:[A-Z]{2,3})\d{3,4}[A-Z0-9]*)\b",
    re.IGNORECASE,
)


def _find_latest_report(prefix: str, explicit_template: str | None = None) -> Path:
    if explicit_template:
        p = Path(explicit_template)
        if not p.exists():
            raise FileNotFoundError(f"找不到指定範本: {p}")
        return p

    candidates: list[Path] = []
    for folder in (OUTPUT_DIR, TEMPLATE_DIR):
        if folder.exists():
            candidates.extend(folder.glob(f"{prefix}*.xlsx"))

    candidates = [p for p in candidates if not p.name.startswith("~$")]
    if not candidates:
        raise FileNotFoundError(f"在 {OUTPUT_DIR} 與 {TEMPLATE_DIR} 都找不到 {prefix}*.xlsx 範本。")

    # Pick latest by filename (date suffix) then mtime
    candidates.sort(key=lambda p: (p.name, p.stat().st_mtime))
    return candidates[-1]


def _copy_cell_style(src_cell: Any, dst_cell: Any) -> None:
    if src_cell.has_style:
        dst_cell.font = copy(src_cell.font)
        dst_cell.fill = copy(src_cell.fill)
        dst_cell.border = copy(src_cell.border)
        dst_cell.alignment = copy(src_cell.alignment)
        dst_cell.number_format = src_cell.number_format


def _parse_iso_date(val: str | None) -> datetime | None:
    if not val:
        return None
    try:
        return datetime.strptime(val[:10], "%Y-%m-%d")
    except ValueError:
        return None


def _unmerge_intersecting(ws: Worksheet, min_row: int, max_row: int) -> None:
    to_remove = []
    for rng in list(ws.merged_cells.ranges):
        if not (rng.max_row < min_row or rng.min_row > max_row):
            to_remove.append(str(rng))
    for coord in to_remove:
        ws.unmerge_cells(coord)


def _find_last_non_empty_row(ws: Worksheet) -> int:
    for r in range(ws.max_row, 0, -1):
        if any(ws.cell(r, c).value is not None for c in range(1, ws.max_column + 1)):
            return r
    return 0


def generate_weekly_report(
    client: RedmineClient,
    target_date: date | None = None,
    template_path: str | None = None,
    overwrite: bool = False,
    exclude_statuses: list[str] | None = None,
) -> Path:
    ref = target_date or date.today()
    monday = ref - timedelta(days=ref.weekday())
    friday = monday + timedelta(days=4)
    week_label = f"{monday.year}/{monday.month:02d}/{monday.day:02d}~{friday.year}/{friday.month:02d}/{friday.day:02d}"

    src_path = _find_latest_report(WEEKLY_PREFIX, template_path)
    wb = openpyxl.load_workbook(src_path)
    if "01" not in wb.sheetnames:
        raise RuntimeError(f"範本 {src_path.name} 缺少工作表 '01'。")
    ws = wb["01"]

    # Locate the latest weekly header block as style template
    header_row_tpl = None
    for r in range(ws.max_row, 0, -1):
        if ws.cell(r, 2).value == "#" and ws.cell(r, 6).value == "主旨":
            header_row_tpl = r
            break
    if header_row_tpl is None:
        raise RuntimeError("在工作表 '01' 找不到既有週報標題列作為樣式範本。")

    title_row_tpl = header_row_tpl - 1
    data_row_tpl = header_row_tpl + 1

    # Check if this week already exists at the end
    existing_title_row = None
    for r in range(ws.max_row, max(0, ws.max_row - 100), -1):
        if str(ws.cell(r, 2).value or "").strip() == week_label:
            existing_title_row = r
            break

    if existing_title_row is not None:
        if not overwrite:
            raise RuntimeError(
                f"週期 {week_label} 已存在於第 {existing_title_row} 列。若要覆寫請加上 --overwrite。"
            )
        last_row = _find_last_non_empty_row(ws)
        _unmerge_intersecting(ws, existing_title_row, last_row)
        for r in range(existing_title_row, last_row + 1):
            for c in range(1, ws.max_column + 1):
                ws.cell(r, c).value = None
        start_row = existing_title_row
    else:
        last_row = _find_last_non_empty_row(ws)
        start_row = last_row + 3  # keep 2 blank rows between weeks

    # Fetch issues: all open issues + any issues updated during this week
    open_issues = client.list_issues(status_id="open", sort="updated_on:desc")
    week_updated = client.list_issues(
        status_id="*",
        updated_on=f"><{monday.isoformat()}|{friday.isoformat()}",
        sort="updated_on:desc",
    )

    merged: dict[int, dict[str, Any]] = {}
    for iss in open_issues + week_updated:
        merged[iss["id"]] = iss

    issues = list(merged.values())
    if exclude_statuses:
        excluded = {s.strip().lower() for s in exclude_statuses if s.strip()}
        issues = [i for i in issues if i["status"]["name"].lower() not in excluded]
    issues.sort(
        key=lambda x: (
            1 if x["status"]["name"] in ("Closed", "Rejected") else 0,
            PRIORITY_RANK.get(x["priority"]["name"], 9),
            -(datetime.fromisoformat(x["updated_on"].replace("Z", "+00:00")).timestamp()),
        )
    )

    # Write Title Row
    ws.cell(start_row, 2, week_label)
    for c in range(2, 10):
        _copy_cell_style(ws.cell(title_row_tpl, c), ws.cell(start_row, c))
    ws.merge_cells(start_row=start_row, start_column=2, end_row=start_row, end_column=3)
    if ws.row_dimensions[title_row_tpl].height:
        ws.row_dimensions[start_row].height = ws.row_dimensions[title_row_tpl].height

    # Write Header Row
    headers = ["#", "分類", "狀態", "優先權", "主旨", "開始日期", "完成日期", "完成百分比"]
    hdr_row = start_row + 1
    for idx, text in enumerate(headers, start=2):
        cell = ws.cell(hdr_row, idx, text)
        _copy_cell_style(ws.cell(header_row_tpl, idx), cell)
    if ws.row_dimensions[header_row_tpl].height:
        ws.row_dimensions[hdr_row].height = ws.row_dimensions[header_row_tpl].height

    # Write Data Rows (clean no-fill + complete borders + explicit date format)
    thin = Side(style="thin", color="000000")
    medium = Side(style="medium", color="000000")
    no_fill = PatternFill(fill_type=None)

    cur_row = hdr_row + 1
    total_issues = len(issues)
    for row_idx, iss in enumerate(issues):
        start_dt = _parse_iso_date(iss.get("start_date"))
        due_dt = _parse_iso_date(iss.get("due_date"))
        if due_dt is None and iss["status"]["name"] == "Closed":
            due_dt = _parse_iso_date(iss.get("closed_on"))

        row_vals = [
            iss["id"],
            (iss.get("category") or {}).get("name", ""),
            iss["status"]["name"],
            iss["priority"]["name"],
            iss["subject"],
            start_dt,
            due_dt,
            iss.get("done_ratio", 0),
        ]
        is_last = row_idx == total_issues - 1
        for col_idx, val in enumerate(row_vals, start=2):
            cell = ws.cell(cur_row, col_idx, val)
            _copy_cell_style(ws.cell(data_row_tpl, col_idx), cell)
            # Remove background fill on all data cells
            cell.fill = copy(no_fill)
            # Apply complete thin grid borders + medium outer border
            cell.border = Border(
                left=medium if col_idx == 2 else thin,
                right=medium if col_idx == 9 else thin,
                top=thin,
                bottom=medium if is_last else thin,
            )
            # Ensure vertical centering & explicit date formatting
            cell.alignment = Alignment(
                horizontal=cell.alignment.horizontal,
                vertical="center",
            )
            if col_idx in (7, 8):
                cell.number_format = "yyyy/m/d"
        if ws.row_dimensions[data_row_tpl].height:
            ws.row_dimensions[cur_row].height = ws.row_dimensions[data_row_tpl].height
        cur_row += 1

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    out_path = OUTPUT_DIR / f"{WEEKLY_PREFIX}{friday.strftime('%Y%m%d')}.xlsx"
    wb.save(out_path)
    return out_path


def _monthly_group(subject: str, category: str) -> str:
    matches = GROUP_PATTERN.findall(subject or "")
    if matches:
        unique = list(dict.fromkeys(m.upper() for m in matches))
        return "/".join(unique[:2])
    cat = (category or "").strip()
    if cat in ("Doc", "Misc"):
        return "Misc"
    return cat or "Other"


def generate_monthly_report(
    client: RedmineClient,
    year: int | None = None,
    month: int | None = None,
    template_path: str | None = None,
    overwrite: bool = False,
) -> tuple[Path, Path]:
    today = date.today()
    y = year or today.year
    m = month or today.month
    first_day = date(y, m, 1)
    last_day = date(y, m, calendar.monthrange(y, m)[1])
    month_dt = datetime(y, m, 1)

    src_path = _find_latest_report(MONTHLY_PREFIX, template_path)
    wb = openpyxl.load_workbook(src_path)

    sheet_name = str(y)
    if sheet_name in wb.sheetnames:
        ws = wb[sheet_name]
    else:
        # Clone structure from the latest sheet
        ref_ws = wb[wb.sheetnames[-1]]
        ws = wb.create_sheet(title=sheet_name)
        for col_letter, dim in ref_ws.column_dimensions.items():
            ws.column_dimensions[col_letter].width = dim.width
        for c in range(1, 5):
            dst = ws.cell(1, c, ref_ws.cell(1, c).value)
            _copy_cell_style(ref_ws.cell(1, c), dst)

    # Pick a styled data row from existing rows (find last row that has non-empty C & D)
    style_ref_ws = ws
    style_row_a = None
    style_row_bcd = None
    for r in range(ws.max_row, 1, -1):
        if ws.cell(r, 3).value and ws.cell(r, 4).value:
            style_row_bcd = r
            if isinstance(ws.cell(r, 1).value, datetime):
                style_row_a = r
                break
    if style_row_a is None:
        for r in range(ws.max_row, 1, -1):
            if isinstance(ws.cell(r, 1).value, datetime):
                style_row_a = r
                break
    if style_row_bcd is None:
        # fallback to previous year sheet
        style_ref_ws = wb[wb.sheetnames[-2]] if len(wb.sheetnames) >= 2 else ws
        style_row_a = 2
        style_row_bcd = 2

    # Check if this month already has a block (including blank placeholder like R75:R79)
    month_rows: list[int] = []
    for r in range(2, ws.max_row + 1):
        val = ws.cell(r, 1).value
        if isinstance(val, datetime) and val.year == y and val.month == m:
            # Find merged span if any
            end_r = r
            for rng in ws.merged_cells.ranges:
                if rng.min_col == 1 and rng.min_row == r:
                    end_r = rng.max_row
                    break
            month_rows = list(range(r, end_r + 1))
            break

    if month_rows:
        has_content = any(ws.cell(r, 3).value for r in month_rows)
        if has_content and not overwrite:
            raise RuntimeError(
                f"{y}-{m:02d} 月份資料已存在於工作表 '{sheet_name}' 第 {month_rows[0]} 列。若要覆寫請加上 --overwrite。"
            )
        _unmerge_intersecting(ws, month_rows[0], month_rows[-1])
        for r in month_rows:
            for c in range(1, 5):
                ws.cell(r, c).value = None
        start_row = month_rows[0]
    else:
        start_row = _find_last_non_empty_row(ws) + 1

    # 1. Gather Redmine issues updated during this month
    issues = client.list_issues(
        status_id="*",
        updated_on=f"><{first_day.isoformat()}|{last_day.isoformat()}",
        sort="updated_on:desc",
    )

    # 2. Gather jrnl entries during this month
    jrnl_raw = fetch_jrnl_entries(first_day.isoformat(), last_day.isoformat())
    jrnl_by_issue: dict[int, list[str]] = defaultdict(list)
    jrnl_standalone: list[tuple[str, str]] = []
    for raw in jrnl_raw:
        parsed = parse_entry(raw)
        if parsed.issue_id:
            jrnl_by_issue[parsed.issue_id].append(f"[{parsed.spent_on}] {parsed.note}")
        else:
            grp = _monthly_group(parsed.note, "Other")
            jrnl_standalone.append((grp, parsed.note))

    # Group items by code / category
    grouped: dict[str, list[tuple[str, str]]] = defaultdict(list)
    for iss in issues:
        iss_id = iss["id"]
        subject = iss["subject"].strip()
        cat = (iss.get("category") or {}).get("name", "")
        grp = _monthly_group(subject, cat)
        is_done = iss["status"]["name"] == "Closed" or iss.get("done_ratio", 0) >= 100
        status_zh = "完成" if is_done else "進行中"

        # Pull notes written during this month from Redmine journals
        detail_bits: list[str] = []
        try:
            full = client.get_issue(iss_id, include="journals")
            for j in full.get("journals", []):
                created = (j.get("created_on") or "")[:10]
                note = (j.get("notes") or "").strip()
                if note and first_day.isoformat() <= created <= last_day.isoformat():
                    detail_bits.append(note.replace("\r\n", " ").replace("\n", " "))
        except Exception:
            pass

        if iss_id in jrnl_by_issue:
            detail_bits.extend(jrnl_by_issue[iss_id])

        # Drop the leading [tag] from the subject for cleaner monthly summary
        clean_subj = re.sub(r"^\[[^\]]+\]\s*", "", subject)
        if detail_bits:
            summary = f"{clean_subj}：{'；'.join(detail_bits[-2:])}"
        else:
            summary = f"{clean_subj}（進度 {iss.get('done_ratio', 0)}%）"
        grouped[grp].append((summary, status_zh))

    for grp, note in jrnl_standalone:
        grouped[grp].append((note, "完成"))

    if not grouped:
        raise RuntimeError(f"{y}-{m:02d} 內在 Redmine 與 jrnl 皆查無任何更新紀錄。")

    # Order groups: named groups first, Misc & Other last
    group_names = sorted(
        grouped.keys(),
        key=lambda g: (1 if g in ("Misc", "Other") else 0, g),
    )

    cur_row = start_row
    md_lines = [f"# {y}-{m:02d} 月報草稿\n"]

    for grp in group_names:
        items = grouped[grp]
        grp_start = cur_row
        md_lines.append(f"## {grp}")
        for idx, (text, status_zh) in enumerate(items, start=1):
            numbered = f"{idx}. {text}"
            md_lines.append(f"- [{status_zh}] {numbered}")

            c_a = ws.cell(cur_row, 1, month_dt if cur_row == start_row else None)
            c_b = ws.cell(cur_row, 2, grp if cur_row == grp_start else None)
            c_c = ws.cell(cur_row, 3, numbered)
            c_d = ws.cell(cur_row, 4, status_zh)

            _copy_cell_style(style_ref_ws.cell(style_row_a, 1), c_a)
            _copy_cell_style(style_ref_ws.cell(style_row_bcd, 2), c_b)
            _copy_cell_style(style_ref_ws.cell(style_row_bcd, 3), c_c)
            _copy_cell_style(style_ref_ws.cell(style_row_bcd, 4), c_d)
            cur_row += 1

        grp_end = cur_row - 1
        if grp_end > grp_start:
            ws.merge_cells(start_row=grp_start, start_column=2, end_row=grp_end, end_column=2)
        md_lines.append("")

    end_row = cur_row - 1
    if end_row > start_row:
        ws.merge_cells(start_row=start_row, start_column=1, end_row=end_row, end_column=1)

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    out_xlsx = OUTPUT_DIR / f"{MONTHLY_PREFIX}{y}{m:02d}.xlsx"
    out_md = OUTPUT_DIR / f"monthly_draft_{y}{m:02d}.md"
    wb.save(out_xlsx)
    out_md.write_text("\n".join(md_lines), encoding="utf-8")
    return (out_xlsx, out_md)
