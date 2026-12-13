import { createHash } from "node:crypto";
import type Database from "better-sqlite3";
import { z } from "zod";

const schema = `
CREATE TABLE schema_migrations (
  version INTEGER PRIMARY KEY, checksum TEXT NOT NULL, applied_at TEXT NOT NULL
) STRICT;
CREATE TABLE store_meta (key TEXT PRIMARY KEY,value TEXT NOT NULL) STRICT;
CREATE TABLE projects (
  id TEXT PRIMARY KEY, canonical_root TEXT UNIQUE NOT NULL, identity TEXT NOT NULL,
  active_revision INTEGER NOT NULL CHECK(active_revision > 0),
  enabled INTEGER NOT NULL CHECK(enabled IN (0,1))
) STRICT;
CREATE TABLE policies (
  project_id TEXT NOT NULL REFERENCES projects(id), revision INTEGER NOT NULL,
  snapshot TEXT NOT NULL, PRIMARY KEY(project_id,revision)
) STRICT;
CREATE TABLE tasks (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id),
  digest TEXT NOT NULL, spec TEXT NOT NULL, priority INTEGER NOT NULL CHECK(priority BETWEEN 0 AND 100)
) STRICT;
CREATE TABLE dependencies (
  task_id TEXT NOT NULL REFERENCES tasks(id), requires_id TEXT NOT NULL REFERENCES tasks(id),
  CHECK(task_id <> requires_id), PRIMARY KEY(task_id, requires_id)
) STRICT;
CREATE INDEX dependencies_reverse ON dependencies(requires_id);
CREATE TABLE runs (
  id TEXT PRIMARY KEY, task_id TEXT UNIQUE NOT NULL REFERENCES tasks(id), project_id TEXT NOT NULL,
  policy_revision INTEGER NOT NULL, state TEXT NOT NULL CHECK(state IN
    ('queued','running','verifying','paused','blocked','canceled','timed_out','failed','succeeded')),
  version INTEGER NOT NULL CHECK(version > 0), submitted_at INTEGER NOT NULL,
  last_seq INTEGER NOT NULL CHECK(last_seq > 0), snapshot TEXT NOT NULL,
  FOREIGN KEY(project_id,policy_revision) REFERENCES policies(project_id,revision)
) STRICT;
CREATE INDEX runs_state_queue ON runs(state, submitted_at, id);
CREATE TABLE worker (
  slot INTEGER PRIMARY KEY CHECK(slot = 1), run_id TEXT UNIQUE REFERENCES runs(id),
  owner_id TEXT, generation INTEGER NOT NULL CHECK(generation >= 0),
  heartbeat_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
  recovering INTEGER NOT NULL CHECK(recovering IN (0,1)),
  CHECK((owner_id IS NULL) = (run_id IS NULL))
) STRICT;
INSERT INTO worker VALUES (1,NULL,NULL,0,0,0,0);
CREATE TABLE attempts (
  id TEXT PRIMARY KEY, run_id TEXT NOT NULL REFERENCES runs(id), ordinal INTEGER NOT NULL,
  fence INTEGER NOT NULL, phase TEXT NOT NULL,
  UNIQUE(run_id,ordinal)
) STRICT;
CREATE TABLE budgets (run_id TEXT PRIMARY KEY REFERENCES runs(id), snapshot TEXT NOT NULL) STRICT;
CREATE TABLE requests (
  id TEXT PRIMARY KEY REFERENCES attempts(id), route TEXT NOT NULL, phase TEXT NOT NULL
) STRICT;
CREATE TABLE reservations (
  request_id TEXT PRIMARY KEY REFERENCES requests(id), ceiling INTEGER NOT NULL CHECK(ceiling >= 0)
) STRICT;
CREATE TABLE usage (
  request_id TEXT PRIMARY KEY REFERENCES requests(id), receipt TEXT NOT NULL
) STRICT;
CREATE TABLE checks (
  attempt_id TEXT NOT NULL REFERENCES attempts(id), check_id TEXT NOT NULL,
  candidate_digest TEXT NOT NULL, outcome TEXT NOT NULL, PRIMARY KEY(attempt_id,check_id)
) STRICT;
CREATE TABLE artifacts (
  id TEXT PRIMARY KEY, attempt_id TEXT NOT NULL REFERENCES attempts(id),
  relative_key TEXT NOT NULL, digest TEXT NOT NULL, size INTEGER NOT NULL, expires_at INTEGER
) STRICT;
CREATE TABLE events (
  run_id TEXT NOT NULL REFERENCES runs(id), seq INTEGER NOT NULL, kind TEXT NOT NULL,
  at INTEGER NOT NULL, state TEXT NOT NULL, PRIMARY KEY(run_id,seq)
) STRICT;
CREATE TABLE commands (
  scope TEXT NOT NULL, key TEXT NOT NULL, digest TEXT NOT NULL, resource_id TEXT NOT NULL,
  PRIMARY KEY(scope,key)
) STRICT;
`;

const migrationChecksum = createHash("sha256").update(schema).digest("hex");
const versionRow = z.object({
  version: z.literal(1),
  checksum: z.literal(migrationChecksum),
});

export function migrate(db: Database.Database): void {
  db.transaction(() => {
    const current: unknown = db.pragma("user_version", { simple: true });
    if (current === 0) {
      db.exec(schema);
      db.prepare("INSERT INTO schema_migrations VALUES (1, ?, ?)").run(
        migrationChecksum,
        new Date().toISOString(),
      );
      db.pragma("user_version = 1");
      return;
    }
    if (current !== 1) throw new Error("SCHEMA_UNSUPPORTED");
    const row: unknown = db
      .prepare(
        "SELECT version,checksum FROM schema_migrations WHERE version = 1",
      )
      .get();
    if (!versionRow.safeParse(row).success) throw new Error("MIGRATION_DRIFT");
  }).immediate();
}
