import json

from dashboard_snapshot import OUTPUT, snapshot


def test_dashboard_matches_default_benchmarks():
    assert json.loads(OUTPUT.read_text(encoding="utf-8")) == snapshot()
