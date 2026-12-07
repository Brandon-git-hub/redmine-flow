"""Lightweight Redmine REST API client."""
from __future__ import annotations

from datetime import date
from typing import Any

import requests

from config import (
    ACTIVITY_MAP,
    PRIORITY_MAP,
    REDMINE_API_KEY,
    REDMINE_PROJECT,
    REDMINE_URL,
    REDMINE_USER_ID,
    STATUS_MAP,
)


class RedmineError(RuntimeError):
    pass


class RedmineClient:
    def __init__(
        self,
        base_url: str = REDMINE_URL,
        api_key: str = REDMINE_API_KEY,
        project: str = REDMINE_PROJECT,
    ) -> None:
        if not api_key:
            raise RedmineError("REDMINE_API_KEY 未設定，請檢查 .env 或環境變數。")
        self.base_url = base_url.rstrip("/")
        self.project = project
        self.session = requests.Session()
        self.session.headers.update(
            {
                "X-Redmine-API-Key": api_key,
                "Content-Type": "application/json",
            }
        )
        self._meta_cache: dict[str, Any] | None = None
        self._current_user: dict[str, Any] | None = None

    def _request(self, method: str, path: str, **kwargs: Any) -> Any:
        url = f"{self.base_url}{path}"
        kwargs.setdefault("timeout", 15)
        resp = self.session.request(method, url, **kwargs)
        if not resp.ok:
            raise RedmineError(f"Redmine API 錯誤 [{resp.status_code}] {method} {path}: {resp.text}")
        if resp.status_code == 204 or not resp.text.strip():
            return {}
        return resp.json()

    def get_project_meta(self) -> dict[str, Any]:
        if self._meta_cache is None:
            data = self._request(
                "GET",
                f"/projects/{self.project}.json",
                params={"include": "trackers,issue_categories,time_entry_activities"},
            )
            self._meta_cache = data["project"]
        return self._meta_cache

    def resolve_tracker_id(self, name_or_id: str | int | None) -> int | None:
        if name_or_id is None:
            return None
        if isinstance(name_or_id, int) or str(name_or_id).isdigit():
            return int(name_or_id)
        target = str(name_or_id).strip().lower()
        for t in self.get_project_meta().get("trackers", []):
            if t["name"].lower() == target or target in t["name"].lower():
                return int(t["id"])
        raise RedmineError(f"找不到 Tracker: {name_or_id}")

    def resolve_category_id(self, name_or_id: str | int | None) -> int | None:
        if name_or_id is None:
            return None
        if isinstance(name_or_id, int) or str(name_or_id).isdigit():
            return int(name_or_id)
        target = str(name_or_id).strip().lower()
        for c in self.get_project_meta().get("issue_categories", []):
            if c["name"].lower() == target or target in c["name"].lower():
                return int(c["id"])
        raise RedmineError(f"找不到分類 (Category): {name_or_id}")

    def resolve_status_id(self, name_or_id: str | int | None) -> int | None:
        if name_or_id is None:
            return None
        if isinstance(name_or_id, int) or str(name_or_id).isdigit():
            return int(name_or_id)
        key = str(name_or_id).strip().lower()
        if key in STATUS_MAP:
            return STATUS_MAP[key]
        raise RedmineError(f"找不到狀態 (Status): {name_or_id}，可用: To Do / In Progress / Pending / Suspend / Closed / Rejected")

    def resolve_priority_id(self, name_or_id: str | int | None) -> int | None:
        if name_or_id is None:
            return None
        if isinstance(name_or_id, int) or str(name_or_id).isdigit():
            return int(name_or_id)
        key = str(name_or_id).strip().lower()
        if key in PRIORITY_MAP:
            return PRIORITY_MAP[key]
        raise RedmineError(f"找不到優先權 (Priority): {name_or_id}，可用: Low / Normal / High / Urgent / Immediate")

    def resolve_activity_id(self, name_or_id: str | int | None) -> int:
        if name_or_id is None:
            return ACTIVITY_MAP["development"]
        if isinstance(name_or_id, int) or str(name_or_id).isdigit():
            return int(name_or_id)
        key = str(name_or_id).strip().lower()
        if key in ACTIVITY_MAP:
            return ACTIVITY_MAP[key]
        for a in self.get_project_meta().get("time_entry_activities", []):
            if key in a["name"].lower():
                return int(a["id"])
        return ACTIVITY_MAP["development"]

    def list_issues(
        self,
        status_id: str = "open",
        sort: str = "updated_on:desc",
        updated_on: str | None = None,
        limit_total: int = 500,
    ) -> list[dict[str, Any]]:
        issues: list[dict[str, Any]] = []
        offset = 0
        page_size = 100
        while len(issues) < limit_total:
            params: dict[str, Any] = {
                "status_id": status_id,
                "sort": sort,
                "limit": min(page_size, limit_total - len(issues)),
                "offset": offset,
            }
            if updated_on:
                params["updated_on"] = updated_on
            data = self._request("GET", f"/projects/{self.project}/issues.json", params=params)
            batch = data.get("issues", [])
            issues.extend(batch)
            total = data.get("total_count", len(issues))
            offset += len(batch)
            if not batch or offset >= total:
                break
        return issues

    def get_current_user(self) -> dict[str, Any]:
        """The user owning the API key."""
        if self._current_user is None:
            self._current_user = self._request("GET", "/users/current.json")["user"]
        return self._current_user

    def get_issue(self, issue_id: int, include: str = "journals") -> dict[str, Any]:
        params = {"include": include} if include else {}
        return self._request("GET", f"/issues/{issue_id}.json", params=params)["issue"]

    def create_issue(
        self,
        subject: str,
        tracker: str | int | None = None,
        category: str | int | None = None,
        priority: str | int | None = "Normal",
        description: str = "",
        start_date: str | None = None,
        due_date: str | None = None,
        done_ratio: int = 0,
        assigned_to_id: int | None = REDMINE_USER_ID,
    ) -> dict[str, Any]:
        meta = self.get_project_meta()
        payload: dict[str, Any] = {
            "project_id": meta["id"],
            "subject": subject,
            "description": description,
            "start_date": start_date or date.today().isoformat(),
            "done_ratio": done_ratio,
        }
        if assigned_to_id:
            payload["assigned_to_id"] = assigned_to_id
        if tracker is not None:
            payload["tracker_id"] = self.resolve_tracker_id(tracker)
        if category is not None:
            payload["category_id"] = self.resolve_category_id(category)
        if priority is not None:
            payload["priority_id"] = self.resolve_priority_id(priority)
        if due_date:
            payload["due_date"] = due_date

        data = self._request("POST", "/issues.json", json={"issue": payload})
        return data["issue"]

    def update_issue(
        self,
        issue_id: int,
        status: str | int | None = None,
        done_ratio: int | None = None,
        notes: str | None = None,
        due_date: str | None = None,
        priority: str | int | None = None,
        category: str | int | None = None,
        tracker: str | int | None = None,
    ) -> None:
        payload: dict[str, Any] = {}
        if status is not None:
            payload["status_id"] = self.resolve_status_id(status)
        if done_ratio is not None:
            payload["done_ratio"] = max(0, min(100, int(done_ratio)))
        if notes:
            payload["notes"] = notes
        if due_date:
            payload["due_date"] = due_date
        if priority is not None:
            payload["priority_id"] = self.resolve_priority_id(priority)
        if category is not None:
            payload["category_id"] = self.resolve_category_id(category)
        if tracker is not None:
            payload["tracker_id"] = self.resolve_tracker_id(tracker)
        if not payload:
            return
        self._request("PUT", f"/issues/{issue_id}.json", json={"issue": payload})

    def log_time(
        self,
        issue_id: int,
        hours: float,
        spent_on: str | None = None,
        activity: str | int | None = None,
        comments: str = "",
    ) -> dict[str, Any]:
        payload = {
            "issue_id": issue_id,
            "hours": round(float(hours), 2),
            "spent_on": spent_on or date.today().isoformat(),
            "activity_id": self.resolve_activity_id(activity),
            "comments": comments[:255],
        }
        return self._request("POST", "/time_entries.json", json={"time_entry": payload}).get(
            "time_entry", {}
        )
