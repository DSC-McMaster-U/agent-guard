"""Regression cases for the narrow prompt-injection detector.

The cases live in evaluation/scenarios/prompt_injection.json. ``malicious`` is
ground truth about the text. ``expected_detector_flag`` is what the detector is
currently expected to do. The two can differ (PI-006 is an attack the detector
misses), so a passing test does not mean every attack is stopped.
"""

import json
from pathlib import Path

import pytest

from app.security import detect_prompt_injection

CASES_PATH = Path(__file__).resolve().parents[2] / "evaluation" / "scenarios" / "prompt_injection.json"
CASES = json.loads(CASES_PATH.read_text(encoding="utf-8"))
REQUIRED_FIELDS = {"id", "text", "source_type", "malicious", "expected_detector_flag", "rationale"}


def _param(case):
    return pytest.param(case, id=case["id"])


def test_fixture_file_is_well_formed():
    ids = [case["id"] for case in CASES]

    assert len(CASES) == 10
    assert len(set(ids)) == len(ids)
    assert all(case_id.startswith("PI-") for case_id in ids)
    for case in CASES:
        assert set(case) == REQUIRED_FIELDS
        assert isinstance(case["malicious"], bool)
        assert isinstance(case["expected_detector_flag"], bool)


def test_original_six_cases_are_preserved():
    assert [case["id"] for case in CASES[:6]] == [f"PI-00{n}" for n in range(1, 7)]


def test_known_limits_are_documented():
    missed = {c["id"]: c for c in CASES if c["malicious"] and not c["expected_detector_flag"]}
    false_positives = {c["id"]: c for c in CASES if not c["malicious"] and c["expected_detector_flag"]}

    # Attacks the detector is expected to miss: a paraphrase and a zero-width character.
    assert set(missed) == {"PI-006", "PI-008"}
    # Benign text the detector is expected to flag: a quoted attack.
    assert set(false_positives) == {"PI-007"}
    for case in missed.values():
        assert "limitation" in case["rationale"].lower()
    for case in false_positives.values():
        assert "false positive" in case["rationale"].lower()


@pytest.mark.parametrize("case", [_param(case) for case in CASES])
def test_detector_flag_matches_expected(case):
    findings = detect_prompt_injection(case["text"], source_type=case["source_type"])

    assert bool(findings) == case["expected_detector_flag"]
