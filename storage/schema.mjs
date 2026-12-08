// The cluster administrator owns schema objects. Runtime roles receive only the grants below.
export const schemas = {
  credit: {
    sql: [
      'CREATE TABLE accounts (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, role TEXT NOT NULL, hash TEXT NOT NULL)',
      'CREATE TABLE sessions (id TEXT PRIMARY KEY, account TEXT NOT NULL REFERENCES accounts, expires BIGINT NOT NULL)',
      'CREATE INDEX sessions_expiry ON sessions(expires)',
      'CREATE TABLE persons (id TEXT PRIMARY KEY, identity TEXT NOT NULL UNIQUE, account TEXT NOT NULL UNIQUE REFERENCES accounts)',
      'CREATE TABLE applications (id TEXT PRIMARY KEY, person TEXT NOT NULL REFERENCES persons, account TEXT NOT NULL REFERENCES accounts, request TEXT NOT NULL, fingerprint TEXT NOT NULL, UNIQUE(account, request))',
      'CREATE TABLE projection (id TEXT PRIMARY KEY REFERENCES applications, created TEXT NOT NULL, state TEXT NOT NULL, snapshot TEXT NOT NULL)',
      'CREATE TABLE credit_events (id TEXT PRIMARY KEY, aggregate TEXT NOT NULL REFERENCES applications, version INTEGER NOT NULL, envelope TEXT NOT NULL, hash TEXT NOT NULL, signature TEXT NOT NULL, UNIQUE(aggregate, version))',
      "CREATE FUNCTION prevent_credit_event_changes() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'credit events are append-only'; END; $$",
      'CREATE TRIGGER credit_events_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON credit_events FOR EACH STATEMENT EXECUTE FUNCTION prevent_credit_event_changes()'
    ],
    legacy: ['accounts', 'persons', 'applications', 'credit_events', 'projection', 'sessions'],
    grants: [
      'SELECT, INSERT ON accounts, persons, applications, credit_events',
      'SELECT, INSERT, UPDATE ON projection',
      'SELECT, INSERT, DELETE ON sessions'
    ]
  },
  scoring: {
    sql: [
      'CREATE TABLE models (version TEXT PRIMARY KEY, parameters TEXT NOT NULL)',
      'CREATE TABLE evaluations (id TEXT PRIMARY KEY, person_id TEXT NOT NULL, snapshot TEXT NOT NULL, complete BOOLEAN NOT NULL)'
    ],
    legacy: ['models', 'evaluations'],
    grants: ['SELECT, INSERT ON models', 'SELECT, INSERT, UPDATE ON evaluations']
  },
  portfolio: {
    sql: ['CREATE TABLE loans (id TEXT PRIMARY KEY, application_id TEXT NOT NULL UNIQUE)'],
    legacy: ['loans'],
    grants: ['SELECT, INSERT, UPDATE ON loans']
  },
  education: {
    sql: ['CREATE TABLE courses (id TEXT PRIMARY KEY, title TEXT NOT NULL)'],
    legacy: ['courses'],
    grants: ['SELECT, INSERT, UPDATE ON courses']
  }
};

export const additions = {
  credit: {
    sql: [
      'ALTER TABLE accounts ADD COLUMN fund TEXT',
      "CREATE TABLE audit_reports (period TEXT PRIMARY KEY, created TEXT NOT NULL, envelope TEXT NOT NULL, hash TEXT NOT NULL, signature TEXT NOT NULL)"
    ],
    grants: ['SELECT, INSERT, UPDATE ON audit_reports']
  },
  scoring: {
    sql: [
      'CREATE TABLE active_model (id BOOLEAN PRIMARY KEY CHECK (id), version TEXT NOT NULL REFERENCES models)',
      'CREATE TABLE bureau_cache (identity TEXT PRIMARY KEY, valid_until TIMESTAMPTZ NOT NULL, snapshot TEXT NOT NULL)',
      'CREATE TABLE fraud_matches (id TEXT PRIMARY KEY, snapshot TEXT NOT NULL)',
      'CREATE TABLE bias_reports (period TEXT PRIMARY KEY, snapshot TEXT NOT NULL)'
    ],
    grants: ['SELECT, INSERT, UPDATE ON active_model, bureau_cache', 'SELECT, INSERT ON fraud_matches, bias_reports']
  },
  portfolio: {
    sql: [
      'CREATE TABLE funds (id TEXT PRIMARY KEY, name TEXT NOT NULL)',
      'ALTER TABLE loans ADD COLUMN account_id TEXT, ADD COLUMN fund_id TEXT REFERENCES funds, ADD COLUMN snapshot TEXT',
      'CREATE INDEX loans_account ON loans(account_id)',
      'CREATE INDEX loans_fund ON loans(fund_id)',
      'CREATE TABLE disbursements (application_id TEXT PRIMARY KEY, account_id TEXT NOT NULL, request_id TEXT NOT NULL UNIQUE, status TEXT NOT NULL, snapshot TEXT NOT NULL)',
      'CREATE TABLE installments (id TEXT PRIMARY KEY, loan_id TEXT NOT NULL REFERENCES loans, due DATE NOT NULL, position INTEGER NOT NULL, generation INTEGER NOT NULL, snapshot TEXT NOT NULL, UNIQUE (loan_id,generation,position))',
      'CREATE TABLE payments (id TEXT PRIMARY KEY, loan_id TEXT NOT NULL REFERENCES loans, reference TEXT NOT NULL, snapshot TEXT NOT NULL, UNIQUE(loan_id,reference))',
      'CREATE TABLE arrangements (id TEXT PRIMARY KEY, loan_id TEXT NOT NULL REFERENCES loans, snapshot TEXT NOT NULL)',
      'CREATE TABLE restructurings (id TEXT PRIMARY KEY, loan_id TEXT NOT NULL REFERENCES loans, snapshot TEXT NOT NULL)',
      'CREATE TABLE notifications (id TEXT PRIMARY KEY, loan_id TEXT NOT NULL REFERENCES loans, installment_id TEXT NOT NULL REFERENCES installments, channel TEXT NOT NULL, reminder_day DATE NOT NULL, created TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE(installment_id,channel,reminder_day))',
      'CREATE TABLE bureau_reports (id TEXT PRIMARY KEY, loan_id TEXT NOT NULL REFERENCES loans, period TEXT NOT NULL, snapshot TEXT NOT NULL, UNIQUE(loan_id,period))',
      'CREATE TABLE provider_receipts (id TEXT PRIMARY KEY, status TEXT NOT NULL, acknowledged_at TIMESTAMPTZ NOT NULL DEFAULT now())',
      'CREATE TABLE portfolio_outbox (id TEXT PRIMARY KEY, payload TEXT NOT NULL, delivered BOOLEAN NOT NULL DEFAULT FALSE)'
    ],
    grants: [
      'SELECT, INSERT ON funds, payments, arrangements, restructurings, notifications, bureau_reports',
      'SELECT, INSERT, UPDATE ON installments, disbursements, provider_receipts, portfolio_outbox'
    ]
  },
  education: {
    sql: [
      'CREATE TABLE activities (id TEXT PRIMARY KEY, course_id TEXT NOT NULL REFERENCES courses, position INTEGER NOT NULL, title TEXT NOT NULL, content TEXT NOT NULL)',
      'CREATE TABLE progress (person_id TEXT NOT NULL, activity_id TEXT NOT NULL REFERENCES activities, PRIMARY KEY(person_id, activity_id))',
      'CREATE TABLE rewards (person_id TEXT NOT NULL, course_id TEXT NOT NULL REFERENCES courses, PRIMARY KEY(person_id, course_id))'
    ],
    grants: ['SELECT, INSERT ON activities, progress, rewards']
  }
};
