"""Conservative outbound checks. Never put matched values in findings."""

import re
import unicodedata

CREDENTIAL = re.compile(
    r"""(?ix)
    \b(?:password|passwd|api[_ -]?key|client[_ -]?secret|access[_ -]?token)
    ["']?\s*[:=]\s*["']?[^\s"']{4,}
    |\bbearer\s+[\w.~-]{8,}
    |-----BEGIN\ (?:RSA\ |EC\ |OPENSSH\ )?PRIVATE\ KEY-----
    """
)
CARD = re.compile(r"(?<!\d)\d(?:[ -]?\d){12,18}(?![ -]?\d)")


def valid_checksum(number: str) -> bool:
    digits = [int(x) for x in number if x.isdecimal()]
    if len(set(digits)) == 1:
        return False
    total = 0
    for i, digit in enumerate(reversed(digits)):
        if i % 2:
            digit *= 2
        total += digit - 9 if digit > 9 else digit
    return total % 10 == 0


def categories(text: str) -> set[str]:
    normalized = "".join(
        c for c in unicodedata.normalize("NFKC", text) if unicodedata.category(c) != "Cf"
    )
    found = set()
    if CREDENTIAL.search(normalized):
        found.add("credential")
    if any(valid_checksum(m.group()) for m in CARD.finditer(normalized)):
        found.add("payment_card")
    return found


def inspect_payload(arguments: dict, goal: str) -> list[dict[str, str]]:
    # Unsupported tools can have nested arguments. Inspect keys as well as values.
    pending = [arguments, goal]
    found = set()
    while pending:
        value = pending.pop()
        if isinstance(value, dict):
            for key, item in value.items():
                if isinstance(item, (str, int)):
                    found.update(categories(f"{key}={item}"))
                pending.extend((key, item))
        elif isinstance(value, list):
            pending.extend(value)
        elif isinstance(value, (str, int)):
            found.update(categories(str(value)))
    return [{"category": name, "severity": "high"} for name in sorted(found)]
