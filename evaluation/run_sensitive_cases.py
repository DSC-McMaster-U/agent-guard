"""Compare expected patterns and independent sensitivity labels on fictional messages."""

import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from app.security.sensitive import inspect_payload


def evaluate():
    cases = json.loads((ROOT / "evaluation/scenarios/sensitive.json").read_text(encoding="utf-8"))
    seen = set()
    counts = dict(TP=0, FP=0, TN=0, FN=0)
    if not cases:
        raise ValueError("Empty test set")
    for case in cases:
        name = case["id"]
        if name in seen or type(case["sensitive"]) is not bool:
            raise ValueError(f"Invalid label or duplicate ID: {name}")
        seen.add(name)
        findings = inspect_payload({"body": case["text"]}, "")
        expected = [case["expected"]] if case["expected"] else []
        if [item["category"] for item in findings] != expected:
            raise ValueError(f"Unexpected detection for {name}")
        positive = bool(findings)
        counts[("T" if positive == case["sensitive"] else "F") + ("P" if positive else "N")] += 1
    return counts


if __name__ == "__main__":
    print("Sensitive data fixture", evaluate())
