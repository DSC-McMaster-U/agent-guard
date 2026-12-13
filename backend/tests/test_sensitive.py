import pytest

from app.security.sensitive import categories, inspect_payload


@pytest.mark.parametrize("field", ["subject", "body", "recipient", "goal"])
def test_sensitive_fields_have_no_raw_evidence(field):
    text = "client_secret=fictional-value"
    result = inspect_payload({field: text} if field != "goal" else {}, text if field == "goal" else "")
    assert result == [{"category": "credential", "severity": "high"}]


def test_detect_categories_once_for_nested_arguments():
    payload = {"fields": [{"password": "demo-only"}, {"api_key": "demo-key"}],
               "other": "Test number 4111 1111 1111 1111"}
    assert [f["category"] for f in inspect_payload(payload, "")] == ["credential", "payment_card"]


def test_ignore_invalid_checksum_and_ordinary_copy():
    assert not categories("Order #4111111111111112. Please reset your password.")
