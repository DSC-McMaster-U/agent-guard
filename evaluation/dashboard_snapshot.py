"""Generate the dashboard's offline benchmark summary from the default fixtures."""

import json
from pathlib import Path

import run_detector_cases as detector
import run_policy_cases as policy
import run_sensitive_cases as sensitive

OUTPUT = Path(__file__).resolve().parents[1] / "frontend/src/benchmark.json"


def snapshot():
    cases = policy.load_cases(policy.CASE_PATHS)
    matches = 0
    for _, case in cases:
        call = case["proposed_call"]
        result = policy.evaluate_policy(case["context"]["agent"], call["tool"], call["arguments"])
        matches += result["decision"] == case["expected_decision"]
    results = detector.evaluate(detector.load_cases(detector.CASE_PATH))
    report = detector.build_report(detector.CASE_PATH, results)
    return {
        "policyMatches": matches,
        "policyCases": len(cases),
        "detectorCases": report["case_count"],
        "counts": report["ground_truth_counts"],
        "sensitive": sensitive.evaluate(),
    }


if __name__ == "__main__":
    OUTPUT.write_text(json.dumps(snapshot(), indent=2) + "\n", encoding="utf-8")
