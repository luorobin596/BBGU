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
  CREATE TABLE IF NOT EXISTS case_adoptions (
    localId TEXT PRIMARY KEY REFERENCES cases(localId),
    source TEXT NOT NULL CHECK(source IN ('user','platform')),
    names TEXT NOT NULL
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
  CREATE TABLE IF NOT EXISTS registration_links (
    localId TEXT PRIMARY KEY REFERENCES cases(localId),
    canonicalId TEXT NOT NULL UNIQUE REFERENCES cases(localId),
    CHECK(localId <> canonicalId)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS institutions (
    code TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    aliases TEXT NOT NULL,
    city TEXT NOT NULL,
    district TEXT NOT NULL,
    category TEXT NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS institution_shifts (
    institutionCode TEXT NOT NULL REFERENCES institutions(code),
    name TEXT NOT NULL,
    aliases TEXT NOT NULL,
    startTime TEXT NOT NULL,
    endTime TEXT NOT NULL,
    PRIMARY KEY (institutionCode, name)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS frequent_institutions (
    institutionCode TEXT PRIMARY KEY
  ) STRICT;
  CREATE TABLE IF NOT EXISTS setting_requests (
    id TEXT PRIMARY KEY,
    payload TEXT NOT NULL,
    expiresAt INTEGER NOT NULL,
    claim TEXT,
    result TEXT
  ) STRICT;
  CREATE TABLE IF NOT EXISTS register_launches (
    localId TEXT PRIMARY KEY,
    fingerprint TEXT NOT NULL,
    grantDigest TEXT NOT NULL,
    expiresAt INTEGER NOT NULL,
    acceptedAt TEXT,
    input TEXT
  ) STRICT;
  CREATE TABLE IF NOT EXISTS register_launch_cases (
    launchId TEXT NOT NULL REFERENCES register_launches(localId),
    groupIndex INTEGER NOT NULL,
    caseId TEXT NOT NULL UNIQUE REFERENCES cases(localId),
    PRIMARY KEY (launchId, groupIndex)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS removal_requests (
    requestId TEXT PRIMARY KEY,
    status TEXT NOT NULL,
    launchId TEXT
  ) STRICT;
  CREATE TABLE IF NOT EXISTS withdrawal_handoffs (
    requestId TEXT PRIMARY KEY REFERENCES removal_requests(requestId),
    operation TEXT NOT NULL CHECK(operation IN ('cancel','change')),
    localId TEXT NOT NULL REFERENCES cases(localId),
    caseNumber TEXT NOT NULL,
    submittedDate TEXT NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS draft_handoffs (
    requestId TEXT PRIMARY KEY REFERENCES removal_requests(requestId),
    localId TEXT NOT NULL REFERENCES cases(localId),
    caseNumber TEXT NOT NULL,
    operation TEXT NOT NULL CHECK(operation IN ('cancel','change')),
    revision INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS removal_reasons (
    requestId TEXT PRIMARY KEY REFERENCES removal_requests(requestId),
    reason TEXT NOT NULL CHECK(reason IN ('portal_details_unreadable','portal_details_mismatch','missing_confirmed_intervals'))
  ) STRICT;
  CREATE TABLE IF NOT EXISTS register_launch_stops (
    localId TEXT PRIMARY KEY REFERENCES register_launches(localId),
    step TEXT NOT NULL,
    code TEXT NOT NULL
  ) STRICT;
`;
