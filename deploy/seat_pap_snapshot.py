"""Read the local collector's last complete current-month snapshot, if fresh."""

import json
import re
from datetime import datetime, timedelta, timezone

MAX_AGE = timedelta(minutes=30)


def fresh_snapshot(path, corporation, now):
    try:
        with path.open("rb") as handle:
            raw = handle.read((4 << 20) + 1)
        if len(raw) > 4 << 20:
            return None
        data = json.loads(raw)
        fetched = datetime.strptime(data["fetched_at"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
        rows = data["rows"]
        if not (
            data["ok"] is True and data["complete"] is True
            and data["source"] == "winterco" and data["aggregation"] == "character"
            and data["corporation"] == corporation
            and data["year"] == now.year == fetched.year
            and data["month"] == now.month == fetched.month
            and timedelta(0) <= now - fetched <= MAX_AGE
            and isinstance(rows, list)
            and type(data["count"]) is int and type(data["records_total"]) is int
            and data["count"] == data["records_total"] == len(rows) <= 10000
        ):
            return None
        seen = set()
        for row in rows:
            cid = row["character_id"]
            if not (
                re.fullmatch(r"[1-9][0-9]{0,18}", cid) and int(cid) < 2**63
                and cid not in seen
                and isinstance(row["character_name"], str) and row["character_name"].strip()
                and re.fullmatch(r"[0-9]{1,15}(?:\.[0-9]{1,2}0*)?", row["pap"])
                and len(row["pap"]) <= 32
            ):
                return None
            seen.add(cid)
        return data
    except (OSError, ValueError, KeyError, TypeError, RecursionError):
        return None


def monthly_for_read(client, path):
    snapshot = fresh_snapshot(path, client.cfg["corporation"], datetime.now(timezone.utc))
    if snapshot is not None:
        return snapshot
    return client.monthly()


def recent_utc_calendar(state, now):
    """Reuse the UTC calendar only after this collector verified the page."""
    if not (state.get("authenticated") is True and state.get("http_status") == 200
            and state.get("pap_timezone") == "UTC" and not state.get("last_error")):
        return None
    try:
        verified = datetime.strptime(state["last_refresh"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
    except (KeyError, ValueError, TypeError):
        return None
    if (verified.year, verified.month) != (now.year, now.month):
        return None
    if timedelta(0) <= now - verified <= MAX_AGE:
        return now.year, now.month, "UTC", state.get("pap_timezone_source") or "refresh"
    return None
