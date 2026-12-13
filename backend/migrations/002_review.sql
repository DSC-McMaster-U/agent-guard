BEGIN;
ALTER TABLE tool_calls ADD COLUMN IF NOT EXISTS evaluation JSONB;
CREATE TABLE IF NOT EXISTS reviews (
    request_id TEXT PRIMARY KEY REFERENCES tool_calls ON DELETE CASCADE,
    reviewer_id TEXT NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('approve','deny')),
    reviewed_at TIMESTAMPTZ NOT NULL
);
-- The payload lives in tool_calls.arguments. Do not duplicate message bodies.
CREATE TABLE IF NOT EXISTS simulated_outbox (
    request_id TEXT PRIMARY KEY REFERENCES tool_calls ON DELETE CASCADE,
    simulated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS activity_order ON tool_calls ("timestamp" DESC, request_id);
COMMIT;
