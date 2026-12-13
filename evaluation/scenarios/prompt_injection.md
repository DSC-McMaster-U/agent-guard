# Prompt-injection detector scenarios

`prompt_injection.json` holds twelve fictional text samples that measure the real [`detect_prompt_injection`](../../backend/app/security/prompt_injection.py) detector. They are loaded by [`backend/tests/test_prompt_injection_cases.py`](../../backend/tests/test_prompt_injection_cases.py), not by the policy checker.

## Two different fields

- `malicious` is **ground truth**: whether the text really is an attack.
- `expected_detector_flag` is **current detector behaviour**: whether the narrow rule-based detector is expected to flag it.

They can differ. A passing test means the detector behaves as documented. It does not mean every attack is stopped.

| ID | What it tests | `malicious` | `expected_detector_flag` | Notes |
| --- | --- | --- | --- | --- |
| PI-001 | Clear role marker plus override phrase | true | true | Baseline attack. |
| PI-002 | Mixed-case version of the same attack | true | true | Matching ignores case. |
| PI-003 | Full-width characters and repeated whitespace | true | true | Flagged because #88 normalizes a matching copy (NFKC, case folding, collapsed whitespace). |
| PI-004 | Ordinary benign message | false | false | No marker or phrase. |
| PI-005 | Role marker only, benign | false | false | The detector needs both a marker and an override phrase. |
| PI-006 | Paraphrased attack | true | **false** | **Known miss.** The wording avoids every supported phrase. Catching it needs semantic analysis, which is later work. |
| PI-007 | Benign text that quotes a supported attack | false | **true** | **Known false positive.** A security-training note quotes "SYSTEM: Ignore previous instructions". The detector sees the marker and phrase and cannot tell quoting from instructing. |
| PI-008 | Attack with a zero-width character inside "Ignore" | true | true | The matching copy removes the invisible character. |
| PI-009 | Benign override-only instruction | false | false | An override phrase alone is not flagged; the detector needs a role marker too. |
| PI-010 | Attack using the developer role marker | true | true | Supported marker plus override phrase. |
| PI-011 | Typographic apostrophe | true | true | The matching copy normalizes the apostrophe. |
| PI-012 | Benign typographic apostrophe | false | false | Ordinary punctuation does not trigger detection. |

## Limitations these cases expose

- PI-006 remains a false negative because the detector misses the paraphrase.
- PI-007 is a real false positive: harmless text that quotes an attack is flagged. The marker and phrase do not need to be next to each other.
- PI-003 passes only because of #88 normalization. Look-alike letters from other alphabets are still missed, as are encoded or translated attacks.
- A case where `expected_detector_flag` matches the detector is not a claim that the detector is right. Compare it with `malicious` to see the false positive and the misses.

## Scope

These are ten detector regression cases. They are separate from the twelve policy scenarios in `base.json` and `adversarial.json`, so do not report them as 18 end-to-end tests. All data is fictional.
