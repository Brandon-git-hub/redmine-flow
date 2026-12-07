"""Configuration loader for redmine-flow."""
from __future__ import annotations

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
ENV_FILE = BASE_DIR / ".env"


def _load_env_file(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    if not path.exists():
        return values
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        values[k.strip()] = v.strip().strip('"').strip("'")
    return values


_FILE_ENV = _load_env_file(ENV_FILE)


def get_env(key: str, default: str = "") -> str:
    return os.environ.get(key) or _FILE_ENV.get(key) or default


REDMINE_URL = get_env("REDMINE_URL", "").rstrip("/")
REDMINE_API_KEY = get_env("REDMINE_API_KEY", "")
REDMINE_PROJECT = get_env("REDMINE_PROJECT", "")
REDMINE_USER_ID = int(get_env("REDMINE_USER_ID", "0"))

TEMPLATE_DIR = Path(get_env("TEMPLATE_DIR", str(BASE_DIR / "templates")))
OUTPUT_DIR = Path(get_env("OUTPUT_DIR", str(BASE_DIR / "reports")))
WEEKLY_PREFIX = get_env("WEEKLY_PREFIX", "WeeklyReport_")
MONTHLY_PREFIX = get_env("MONTHLY_PREFIX", "MonthlyReport_")


def _csv(value: str) -> list[str]:
    return [v.strip() for v in value.split(",") if v.strip()]


# Monthly report grouping (team-specific: keep the real values in .env, not in code)
#   MONTHLY_GROUP_PATTERN   regex; its first capture group (or whole match) found in a subject
#                           becomes the group name, e.g. product / customer / project codes
#   MONTHLY_MISC_CATEGORIES categories merged into one group named MONTHLY_MISC_GROUP
MONTHLY_GROUP_PATTERN = get_env("MONTHLY_GROUP_PATTERN", "")
MONTHLY_MISC_CATEGORIES = _csv(get_env("MONTHLY_MISC_CATEGORIES", ""))
MONTHLY_MISC_GROUP = get_env("MONTHLY_MISC_GROUP", "Misc")

# Default category for `rmflow new` when -c is not given (empty: no category)
DEFAULT_CATEGORY = get_env("DEFAULT_CATEGORY", "")

# Standard status & priority maps (adjust to match your Redmine instance)
STATUS_MAP = {
    "todo": 1,
    "to do": 1,
    "wip": 2,
    "progress": 2,
    "in progress": 2,
    "suspend": 3,
    "pending": 4,
    "close": 5,
    "closed": 5,
    "done": 5,
    "reject": 6,
    "rejected": 6,
}

PRIORITY_MAP = {
    "low": 1,
    "normal": 2,
    "high": 3,
    "urgent": 4,
    "immediate": 5,
}

PRIORITY_RANK = {
    "Immediate": 0,
    "Urgent": 1,
    "High": 2,
    "Normal": 3,
    "Low": 4,
}

ACTIVITY_MAP = {
    "design": 8,
    "dev": 9,
    "development": 9,
}
