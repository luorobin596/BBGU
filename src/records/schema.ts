export const schema = `
  CREATE TABLE IF NOT EXISTS cases (
    localId TEXT PRIMARY KEY,
    category TEXT NOT NULL CHECK (category IN ('register','change','cancel')),
    caseNumber TEXT UNIQUE CHECK (length(trim(caseNumber)) > 0),
    state TEXT NOT NULL CHECK (state IN ('prepared','ready_for_review','pending_verification','submitted')),
    progress TEXT,
    submittedDate TEXT,
    lastCheckedAt TEXT,
    createdAt TEXT NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS intervals (
    localId TEXT NOT NULL REFERENCES cases(localId),
    source TEXT NOT NULL CHECK (source IN ('prefill','actual')),
    institutionCode TEXT NOT NULL CHECK (length(trim(institutionCode)) > 0),
    startAt TEXT NOT NULL,
    endAt TEXT NOT NULL CHECK (endAt > startAt),
    PRIMARY KEY (localId, source, institutionCode, startAt, endAt)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY,
    localId TEXT NOT NULL REFERENCES cases(localId),
    occurredAt TEXT NOT NULL,
    result TEXT NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS events_by_case ON events(localId, id);
`;
