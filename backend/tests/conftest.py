import pytest
from app.database import get_connection
from app.main import app
from app.access import identity


class FakeConnection:
    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, traceback):
        return False

    def close(self):
        pass


@pytest.fixture(autouse=True)
def fake_database(monkeypatch, request):
    if "live_api" in request.fixturenames:
        yield
        return
    app.dependency_overrides[identity] = lambda: "local-reviewer"
    monkeypatch.setattr("app.main.rules.current", lambda *args, **kwargs: (0, []))
    monkeypatch.setattr("app.main.record_evaluation", lambda *args: None)
    app.dependency_overrides[get_connection] = lambda: FakeConnection()
    monkeypatch.setattr("app.main.save_summary", lambda connection, summary: None)
    monkeypatch.setattr("app.main.list_summaries", lambda connection, limit=20: [])
    yield
    app.dependency_overrides.clear()
