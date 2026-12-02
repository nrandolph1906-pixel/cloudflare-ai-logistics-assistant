CREATE TABLE cases (
    case_id TEXT PRIMARY KEY NOT NULL,
    scenario_id TEXT NOT NULL,
    scenario_text TEXT NOT NULL,
    model TEXT NOT NULL,
    assessment_json TEXT NOT NULL
        CHECK (json_valid(assessment_json)),
    priority TEXT NOT NULL
        CHECK (priority IN (
            'LOW', 'MEDIUM', 'HIGH', 'CRITICAL'
        )),
    status TEXT NOT NULL DEFAULT 'OPEN'
        CHECK (status IN (
            'OPEN', 'INVESTIGATING', 'RESOLVED'
        )),
    synthetic INTEGER NOT NULL DEFAULT 1
        CHECK (synthetic = 1),
    human_review_required INTEGER NOT NULL DEFAULT 1
        CHECK (human_review_required = 1),
    revision INTEGER NOT NULL DEFAULT 1
        CHECK (revision >= 1),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE case_events (
    event_id TEXT PRIMARY KEY NOT NULL,
    case_id TEXT NOT NULL,
    event_type TEXT NOT NULL
        CHECK (event_type IN (
            'CREATED', 'STATUS_CHANGED'
        )),
    previous_status TEXT
        CHECK (previous_status IN (
            'OPEN', 'INVESTIGATING', 'RESOLVED'
        )),
    new_status TEXT NOT NULL
        CHECK (new_status IN (
            'OPEN', 'INVESTIGATING', 'RESOLVED'
        )),
    created_at TEXT NOT NULL,
    FOREIGN KEY (case_id) REFERENCES cases(case_id)
);

CREATE INDEX idx_cases_status_updated
    ON cases(status, updated_at);

CREATE INDEX idx_case_events_history
    ON case_events(case_id, created_at);
