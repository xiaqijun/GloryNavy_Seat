import json
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import Mock

from seat_pap_snapshot import fresh_snapshot, monthly_for_read


class MonthlyReadTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "pap-current.json"
        self.now = datetime(2026, 12, 16, 4, 30, tzinfo=timezone.utc)
        self.row = dict(character_id="101", character_name="Pilot", pap="2.50")
        self.data = dict(ok=True, source="winterco", aggregation="character",
                         corporation=10, year=2026, month=12, complete=True,
                         fetched_at="2026-12-16T04:00:00Z", records_total=1, count=1,
                         rows=[self.row])

    def read(self, **changes):
        self.path.write_text(json.dumps({**self.data, **changes}), encoding="utf-8")
        return fresh_snapshot(self.path, 10, self.now)

    def test_age_and_month(self):
        self.assertEqual(self.read(), self.data)
        self.assertIsNone(self.read(fetched_at="2026-12-16T03:59:59Z"))
        self.assertIsNone(self.read(fetched_at="2026-12-16T04:30:01Z"))
        self.assertIsNone(self.read(month=11))
        self.now = datetime(2027, 1, 1, 0, 5, tzinfo=timezone.utc)
        self.assertIsNone(self.read(fetched_at="2026-12-31T23:58:00Z"))

    def test_incomplete_or_wrong_scope(self):
        for changes in (dict(ok=False), dict(complete=False), dict(corporation=11),
                        dict(source="other"), dict(rows=[]), dict(records_total=2),
                        dict(count=2, records_total=2, rows=[self.row, self.row])):
            self.assertIsNone(self.read(**changes))
        for bad in (dict(pap="NaN"), dict(pap="2.345"), dict(pap="-1"),
                    dict(character_id="0"), dict(character_name="")):
            self.assertIsNone(self.read(rows=[{**self.row, **bad}]))

    def test_calendar_requires_recent_success_in_same_utc_month(self):
        from seat_pap_snapshot import recent_utc_calendar

        state = dict(last_refresh="2026-12-16T04:13:00Z", authenticated=True,
                     http_status=200, pap_timezone="UTC")
        self.assertEqual(recent_utc_calendar(state, self.now)[:3], (2026, 12, "UTC"))
        for bad in (dict(authenticated=False), dict(http_status=403), dict(last_error="failed"),
                    dict(pap_timezone="local"), dict(last_refresh="bad"),
                    dict(last_refresh="2026-12-16T03:59:59Z"), dict(last_refresh="2026-12-16T04:31:00Z")):
            self.assertIsNone(recent_utc_calendar({**state, **bad}, self.now))
        self.assertIsNone(recent_utc_calendar(
            {**state, "last_refresh": "2026-11-30T23:59:59Z"},
            datetime(2026, 12, 1, tzinfo=timezone.utc)))

    def test_fallback_and_cache_hit(self):
        client = Mock(cfg={"corporation": 10})
        client.monthly.return_value = {"live": True}
        self.assertEqual(monthly_for_read(client, self.path), {"live": True})
        self.path.write_text("{", encoding="utf-8")
        self.assertEqual(monthly_for_read(client, self.path), {"live": True})
        now = datetime.now(timezone.utc)
        self.read(year=now.year, month=now.month, fetched_at=now.strftime("%Y-%m-%dT%H:%M:%SZ"))
        self.assertEqual(monthly_for_read(client, self.path)["rows"], [self.row])
        self.assertEqual(client.monthly.call_count, 2)
        # Never conceal a failed live fetch behind an expired file.
        self.read(fetched_at=(now - timedelta(hours=1)).strftime("%Y-%m-%dT%H:%M:%SZ"))
        client.monthly.side_effect = TimeoutError
        with self.assertRaises(TimeoutError):
            monthly_for_read(client, self.path)


if __name__ == "__main__":
    unittest.main()
