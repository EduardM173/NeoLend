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
