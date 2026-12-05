"""Report how the prompt-injection detector behaves on its fixture cases.

Each case is checked against two separate things:

- ``expected_detector_flag``: the documented detector behaviour. A mismatch
  is unexpected and fails the run.
- ``malicious``: ground truth. It sorts each case into TP, FP, TN, or FN.
  A documented miss (an attack the detector is expected not to flag) still
  counts as a false negative, but it does not fail the run.

With ``--output PATH``, the same results are also written as a JSON report.
The report contains case IDs, flags, outcomes, and counts, but no scenario
text. It is written even when results are unexpected (the exit code stays
nonzero), and it is not written when the fixture is invalid.

The fixture is a handful of fictional cases, so the counts describe this
fixture only. They do not establish real-world detection accuracy.
"""

import argparse
import json
import os
from pathlib import Path
import sys
from typing import Any


REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT / "backend"))

from app.security import detect_prompt_injection


CASE_PATH = REPO_ROOT / "evaluation" / "scenarios" / "prompt_injection.json"
BOOLEAN_FIELDS = ("malicious", "expected_detector_flag")
FORMAT_VERSION = 1
ACCURACY_NOTE = "Counts describe this fixture only and do not establish real-world detection accuracy."


class FixtureError(ValueError):
    """The detector fixture cannot be loaded or has an invalid case."""


def load_cases(path: Path) -> list[dict[str, Any]]:
    """Validate every case before any detector call."""
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as error:
        raise FixtureError(
            f"{path}: invalid JSON at line {error.lineno}, "
            f"column {error.colno}: {error.msg}"
        ) from error
    except (OSError, UnicodeError) as error:
        raise FixtureError(f"{path}: cannot read fixture: {error}") from error

    if not isinstance(data, list) or not data:
        raise FixtureError(f"{path}: expected a nonempty array of cases")

    seen_ids = {}
    for index, case in enumerate(data, start=1):
        location = f"{path}: case #{index}"
        if not isinstance(case, dict):
            raise FixtureError(f"{location}: case must be an object")
        case_id = case.get("id")
        if not isinstance(case_id, str) or not case_id.strip():
            raise FixtureError(f"{location}: id must be a nonempty string")
        location = f"{path}: case {case_id!r} (#{index})"
        if case_id in seen_ids:
            raise FixtureError(f"{location}: duplicate id; first defined at case #{seen_ids[case_id]}")
        if not isinstance(case.get("text"), str):
            raise FixtureError(f"{location}: text must be a string")
        source_type = case.get("source_type")
        if not isinstance(source_type, str) or not source_type.strip():
            raise FixtureError(f"{location}: source_type must be a nonempty string")
        for field in BOOLEAN_FIELDS:
            if not isinstance(case.get(field), bool):
                raise FixtureError(f"{location}: {field} must be true or false")
        seen_ids[case_id] = index
    return data


def classify(malicious: bool, flagged: bool) -> str:
    """Return TP, FP, TN, or FN from ground truth and the actual flag."""
    if malicious:
        return "TP" if flagged else "FN"
    return "FP" if flagged else "TN"


def evaluate(cases: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Run the detector once per case. Results never include scenario text."""
    results = []
    for case in cases:
        flagged = bool(detect_prompt_injection(case["text"], source_type=case["source_type"]))
        expected = case["expected_detector_flag"]
        outcome = classify(case["malicious"], flagged)
        results.append({
            "id": case["id"],
            "malicious": case["malicious"],
            "expected_detector_flag": expected,
            "actual_flag": flagged,
            "outcome": outcome,
            "documented_miss": outcome == "FN" and not expected,
            "status": "PASS" if flagged == expected else "FAIL",
        })
    return results


def build_report(case_path: Path, results: list[dict[str, Any]]) -> dict[str, Any]:
    """Build the JSON report from the same results the console prints."""
    counts = {key: 0 for key in ("TP", "FP", "TN", "FN")}
    for result in results:
        counts[result["outcome"]] += 1
    unexpected = sum(result["status"] == "FAIL" for result in results)
    try:
        fixture = case_path.resolve().relative_to(REPO_ROOT).as_posix()
    except ValueError:
        fixture = case_path.name
    return {
        "format_version": FORMAT_VERSION,
        "fixture": fixture,
        "case_count": len(results),
        "expected_behaviour": {"matched": len(results) - unexpected, "unexpected": unexpected},
        "ground_truth_counts": counts,
        "cases": results,
        "note": ACCURACY_NOTE,
    }


def write_report(report: dict[str, Any], output_path: Path, case_path: Path) -> None:
    """Replace the output only after checking the opened file's identity."""
    contents = json.dumps(report, indent=2) + "\n"
    with output_path.open("a", encoding="utf-8") as output:
        if os.path.samestat(os.fstat(output.fileno()), case_path.stat()):
            raise OSError("report destination is the same file as the input fixture")
        output.truncate(0)
        output.write(contents)


def main(case_path: Path = CASE_PATH, output_path: Path | None = None) -> int:
    try:
        cases = load_cases(case_path)
    except FixtureError as error:
        print(f"Fixture error: {error}", file=sys.stderr)
        return 1

    results = evaluate(cases)
    report = build_report(case_path, results)

    print("Detector behaviour on fixture cases (small fictional sample; not real-world accuracy)")
    for result in results:
        note = " (documented miss)" if result["documented_miss"] else ""
        print(
            f"{result['id']}: malicious={str(result['malicious']).lower()}, "
            f"expected_flag={str(result['expected_detector_flag']).lower()}, "
            f"actual_flag={str(result['actual_flag']).lower()}, "
            f"outcome={result['outcome']}{note} [{result['status']}]"
        )

    behaviour = report["expected_behaviour"]
    counts = report["ground_truth_counts"]
    print(f"Expected behaviour: {behaviour['matched']} matched, {behaviour['unexpected']} unexpected")
    print(
        f"Ground truth counts: TP={counts['TP']}, FP={counts['FP']}, "
        f"TN={counts['TN']}, FN={counts['FN']} (of {report['case_count']} cases)"
    )
    print(ACCURACY_NOTE)

    exit_code = 1 if behaviour["unexpected"] else 0
    if output_path is not None:
        try:
            write_report(report, output_path, case_path)
        except OSError as error:
            print(f"Report error: cannot write {output_path}: {error}", file=sys.stderr)
            return 1
        print(f"Report written to {output_path}")
    return exit_code


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Run the prompt-injection detector on its fixture cases.")
    parser.add_argument(
        "--output",
        type=Path,
        metavar="PATH",
        help="also write the results as a JSON report to PATH (no scenario text is included)",
    )
    return parser.parse_args(argv)


if __name__ == "__main__":
    raise SystemExit(main(output_path=parse_args().output))
