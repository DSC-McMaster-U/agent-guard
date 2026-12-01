import os
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

import psycopg
import pytest
from psycopg import sql

from app.schemas import ToolCallSummary
from app.storage import DuplicateRequestError, list_summaries, save_summary

TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL")
MIGRATION = Path(__file__).resolve().parents[1] / "migrations" / "001_tool_calls.sql"
TIMESTAMP = datetime(2026, 11, 3, 18, 0, tzinfo=timezone.utc)

pytestmark = pytest.mark.skipif(
    not TEST_DATABASE_URL, reason="TEST_DATABASE_URL is not set"
)


# Each run gets its own schema, so shared tables and volumes are never touched.
@pytest.fixture(scope="module")
def schema():
    name = f"test_storage_{uuid.uuid4().hex}"
    with psycopg.connect(TEST_DATABASE_URL, autocommit=True) as admin:
        admin.execute(sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(name)))
        try:
            admin.execute(sql.SQL("SET search_path TO {}").format(sql.Identifier(name)))
            admin.execute(MIGRATION.read_text())
            yield name
        finally:
            admin.execute(
                sql.SQL("DROP SCHEMA {} CASCADE").format(sql.Identifier(name))
            )


@pytest.fixture
def connect(schema):
    def open_connection():
        return psycopg.connect(TEST_DATABASE_URL, options=f"-c search_path={schema}")

    with open_connection() as connection:
        connection.execute("TRUNCATE tool_calls")
    return open_connection


def make_summary(request_id, decision="allow", timestamp=TIMESTAMP, arguments=None):
    return ToolCallSummary(
        request_id=request_id,
        agent_id="assistant_2",
        tool="email.send",
        arguments=arguments or {
            "recipient": "teammate@example.com",
            "subject": "Hi",
            "body": "Hello",
        },
        decision=decision,
        reason="Recipient is inside the organization.",
        timestamp=timestamp,
        approval_status="not_required",
    )


def stored_ids(connect):
    with connect() as connection:
        return {summary.request_id for summary in list_summaries(connection)}


def test_duplicate_request_id_keeps_the_committed_original(connect):
    original = make_summary("req_1")
    with connect() as connection:
        save_summary(connection, original)

    with connect() as connection:
        with pytest.raises(DuplicateRequestError):
            save_summary(connection, make_summary("req_1", decision="block"))

    with connect() as connection:
        assert list_summaries(connection) == [original]


def test_error_rolls_back_the_uncommitted_write_and_next_transaction_works(connect):
    with connect() as connection:
        save_summary(connection, make_summary("req_committed"))

    with connect() as connection:
        # The duplicate fails, so the whole transaction rolls back, including req_rolled_back.
        with pytest.raises(DuplicateRequestError):
            with connection.transaction():
                save_summary(connection, make_summary("req_rolled_back"))
                save_summary(connection, make_summary("req_committed"))

        with connection.transaction():
            save_summary(connection, make_summary("req_after_error"))

    assert stored_ids(connect) == {"req_committed", "req_after_error"}


def test_committed_record_survives_reconnect_and_uncommitted_one_does_not(connect):
    connection = connect()
    save_summary(connection, make_summary("req_committed"))
    connection.commit()
    save_summary(connection, make_summary("req_uncommitted"))
    connection.close()

    assert stored_ids(connect) == {"req_committed"}


def test_non_utc_session_returns_utc_timestamps_nested_json_and_stable_order(connect):
    tied = datetime(2026, 11, 3, 13, 0, tzinfo=timezone(timedelta(hours=-5)))
    older = datetime(2026, 11, 3, 17, 0, tzinfo=timezone.utc)
    nested = {
        "recipient": "teammate@example.com",
        "meta": {"tags": ["a", "é"], "count": 2},
    }
    summaries = [
        make_summary("req_b", timestamp=tied),
        make_summary("req_old", timestamp=older, arguments=nested),
        make_summary("req_a", timestamp=tied),
    ]
    with connect() as connection:
        connection.execute("SET TIME ZONE 'America/Toronto'")
        for summary in summaries:
            save_summary(connection, summary)
        stored = list_summaries(connection)

    assert [summary.request_id for summary in stored] == ["req_a", "req_b", "req_old"]
    assert stored[0].timestamp == datetime(2026, 11, 3, 18, 0, tzinfo=timezone.utc)
    assert stored[0].timestamp.utcoffset() == timedelta(0)
    assert stored[2].arguments == nested
