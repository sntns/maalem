import { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import path from "node:path";
import { repoNameFromPath } from "./shared.js";

// Versioned migrations: never edit an applied one, append a new entry.
type Migration = string | ((db: Database) => void);

/** Whether a table already has a column: v23 and v24 were first numbered 22 and 23 on a branch, and some data has them without main's v22. */
const has = (db: Database, table: string, column: string) => (db.query(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((c) => c.name === column);

const RECIPE_TRIGGERS = `
ALTER TABLE recipes ADD COLUMN trigger_json TEXT;
ALTER TABLE recipes ADD COLUMN trigger_by TEXT;
ALTER TABLE recipes ADD COLUMN fired_at INTEGER;
CREATE TABLE recipe_runs (
  recipe_id TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  key TEXT NOT NULL, ts INTEGER NOT NULL, PRIMARY KEY (recipe_id, key)
);
`;
const FROM_REMOTE = "ALTER TABLE handoffs ADD COLUMN from_remote TEXT;";
const SUB_SESSIONS = `
ALTER TABLE sessions ADD COLUMN parent_id TEXT;
CREATE INDEX sessions_by_parent ON sessions (parent_id);
CREATE TABLE handoffs_v22 (
  id           TEXT PRIMARY KEY,
  task_id      TEXT REFERENCES tasks(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL CHECK (kind IN ('message','contract','action')),
  from_session TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  to_session   TEXT REFERENCES sessions(id) ON DELETE CASCADE,
  text         TEXT NOT NULL,
  summary      TEXT NOT NULL DEFAULT '',
  base_version INTEGER,
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  reason       TEXT,
  created_at   INTEGER NOT NULL,
  decided_at   INTEGER,
  decided_by   TEXT,
  workspace_id TEXT,
  from_remote  TEXT
);
INSERT INTO handoffs_v22 (id, task_id, kind, from_session, to_session, text, summary, base_version, status, reason, created_at, decided_at, decided_by, workspace_id, from_remote)
  SELECT id, task_id, kind, from_session, to_session, text, summary, base_version, status, reason, created_at, decided_at, decided_by, workspace_id, from_remote FROM handoffs;
DROP TABLE handoffs;
ALTER TABLE handoffs_v22 RENAME TO handoffs;
CREATE INDEX handoffs_by_task ON handoffs (task_id, created_at);
`;
const ACTION_OUTCOMES = `
ALTER TABLE handoffs ADD COLUMN outcome TEXT CHECK (outcome IN ('executed','failed'));
ALTER TABLE handoffs ADD COLUMN result TEXT;
ALTER TABLE handoffs ADD COLUMN action_key TEXT;
CREATE UNIQUE INDEX handoffs_pending_key ON handoffs (from_session, action_key) WHERE action_key IS NOT NULL AND status = 'pending';
`;

export const MIGRATIONS: Migration[] = [
  /* v1 */ `
  CREATE TABLE sessions (
    id             TEXT PRIMARY KEY,
    repo_root      TEXT NOT NULL,
    worktree_dir   TEXT NOT NULL,
    branch         TEXT NOT NULL,
    base           TEXT NOT NULL,
    title          TEXT NOT NULL DEFAULT '',
    state          TEXT NOT NULL,
    acp_session_id TEXT,
    mode           TEXT,
    created_at     INTEGER NOT NULL,
    updated_at     INTEGER NOT NULL
  );
  CREATE TABLE events (
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    seq        INTEGER NOT NULL,
    ts         INTEGER NOT NULL,
    kind       TEXT NOT NULL,
    data       TEXT NOT NULL,
    PRIMARY KEY (session_id, seq)
  ) WITHOUT ROWID;
  `,
  /* v2 */ `
  CREATE TABLE comments (
    id         TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    path       TEXT NOT NULL,
    side       TEXT NOT NULL CHECK (side IN ('old','new')),
    line       INTEGER NOT NULL,
    line_text  TEXT NOT NULL,
    text       TEXT NOT NULL,
    status     TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','sent','resolved')),
    created_at INTEGER NOT NULL,
    sent_at    INTEGER
  );
  CREATE INDEX comments_by_session ON comments (session_id, created_at);
  `,
  /* v3: repository registry, tasks, several worktrees ("mounts") per session.
     sessions.repo_root/worktree_dir/branch/base are kept (NOT NULL) and hold the first mount; mounts are the truth. */
  (db) => {
    db.exec(`
    CREATE TABLE repos (
      id         TEXT PRIMARY KEY,
      name       TEXT NOT NULL UNIQUE,
      path       TEXT NOT NULL UNIQUE,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE tasks (
      id          TEXT PRIMARY KEY,
      title       TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','done')),
      created_at  INTEGER NOT NULL
    );
    CREATE TABLE task_repos (
      task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      repo_id TEXT NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
      PRIMARY KEY (task_id, repo_id)
    ) WITHOUT ROWID;
    CREATE TABLE mounts (
      session_id   TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      name         TEXT NOT NULL,
      repo_id      TEXT NOT NULL REFERENCES repos(id),
      worktree_dir TEXT NOT NULL,
      branch       TEXT NOT NULL,
      base         TEXT NOT NULL,
      PRIMARY KEY (session_id, name)
    ) WITHOUT ROWID;
    ALTER TABLE sessions ADD COLUMN cwd TEXT;
    ALTER TABLE sessions ADD COLUMN task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL;
    `);
    // Existing single-repo sessions become one registered repo + one mount each.
    const rows = db.query("SELECT id, repo_root, worktree_dir, branch, base, created_at FROM sessions ORDER BY created_at").all() as {
      id: string; repo_root: string; worktree_dir: string; branch: string; base: string; created_at: number;
    }[];
    const byPath = new Map<string, { id: string; name: string }>();
    const names = new Set<string>();
    for (const r of rows) {
      let repo = byPath.get(r.repo_root);
      if (!repo) {
        const base = repoNameFromPath(r.repo_root);
        let name = base;
        for (let i = 2; names.has(name); i++) name = `${base}-${i}`;
        names.add(name);
        repo = { id: crypto.randomUUID().slice(0, 8), name };
        byPath.set(r.repo_root, repo);
        db.query("INSERT INTO repos (id, name, path, created_at) VALUES ($id, $name, $path, $at)").run({ $id: repo.id, $name: name, $path: r.repo_root, $at: r.created_at });
      }
      db.query("INSERT INTO mounts (session_id, name, repo_id, worktree_dir, branch, base) VALUES ($s, $n, $r, $w, $b, $base)").run({
        $s: r.id, $n: repo.name, $r: repo.id, $w: r.worktree_dir, $b: r.branch, $base: r.base,
      });
      db.query("UPDATE sessions SET cwd = worktree_dir WHERE id = $s").run({ $s: r.id });
    }
  },
  /* v4: coordination between the sessions of a task. */
  `
  CREATE TABLE contracts (
    task_id    TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    version    INTEGER NOT NULL,
    content    TEXT NOT NULL,
    author     TEXT NOT NULL,
    summary    TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    PRIMARY KEY (task_id, version)
  ) WITHOUT ROWID;
  CREATE TABLE handoffs (
    id           TEXT PRIMARY KEY,
    task_id      TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    kind         TEXT NOT NULL CHECK (kind IN ('message','contract')),
    from_session TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    to_session   TEXT REFERENCES sessions(id) ON DELETE CASCADE,
    text         TEXT NOT NULL,
    summary      TEXT NOT NULL DEFAULT '',
    base_version INTEGER,
    status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
    reason       TEXT,
    created_at   INTEGER NOT NULL,
    decided_at   INTEGER
  );
  CREATE INDEX handoffs_by_task ON handoffs (task_id, created_at);
  CREATE TABLE inbox (
    id           TEXT PRIMARY KEY,
    session_id   TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    text         TEXT NOT NULL,
    source       TEXT NOT NULL,
    created_at   INTEGER NOT NULL,
    delivered_at INTEGER
  );
  CREATE INDEX inbox_pending ON inbox (session_id, delivered_at);
  `,
  /* v5: delivery of a task (order of its sessions, what happened to each repository). */
  `
  ALTER TABLE sessions ADD COLUMN task_rank INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE deliveries (
    session_id    TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    mount         TEXT NOT NULL,
    state         TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open','pushed','pr','merged')),
    remote        TEXT,
    pr_url        TEXT,
    merged_into   TEXT,
    updated_at    INTEGER NOT NULL,
    PRIMARY KEY (session_id, mount)
  ) WITHOUT ROWID;
  `,
  /* v6: accounts and authorship. Tokens are stored hashed (they are 256-bit random, so a plain SHA-256 is enough). */
  `
  CREATE TABLE users (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL COLLATE NOCASE,
    email       TEXT,
    role        TEXT NOT NULL CHECK (role IN ('admin','member')),
    token_hash  TEXT NOT NULL UNIQUE,
    created_at  INTEGER NOT NULL,
    revoked_at  INTEGER,
    last_seen   INTEGER
  );
  CREATE UNIQUE INDEX users_name_active ON users(name) WHERE revoked_at IS NULL;
  ALTER TABLE sessions ADD COLUMN created_by TEXT;
  ALTER TABLE comments ADD COLUMN author TEXT;
  ALTER TABLE handoffs ADD COLUMN decided_by TEXT;
  `,
  // v7: workspaces = named sets of repositories; sessions and tasks belong to one
  `
  CREATE TABLE workspaces (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE workspace_repos (
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    repo_id      TEXT NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
    PRIMARY KEY (workspace_id, repo_id)
  );
  ALTER TABLE sessions ADD COLUMN workspace_id TEXT;
  ALTER TABLE tasks ADD COLUMN workspace_id TEXT;
  `,
  // v8: sessions remember which agent runs them
  `
  ALTER TABLE sessions ADD COLUMN agent TEXT;
  `,
  // v9: settings. owner = '' (application), a user id (user) or a workspace id (workspace)
  `
  CREATE TABLE settings (
    scope TEXT NOT NULL,
    owner TEXT NOT NULL,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    PRIMARY KEY (scope, owner, key)
  );
  `,
  // v10: approval rules per workspace
  `
  CREATE TABLE approval_rules (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    tool TEXT NOT NULL,
    scope TEXT NOT NULL,
    action TEXT NOT NULL,
    note TEXT,
    created_by TEXT,
    created_at INTEGER NOT NULL
  );
  `,
  // v11: checks per workspace
  `
  CREATE TABLE workspace_checks (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    name TEXT NOT NULL,
    command TEXT NOT NULL,
    created_by TEXT,
    created_at INTEGER NOT NULL
  );
  `,
  // v12: races (the same prompt on several sessions)
  `
  ALTER TABLE sessions ADD COLUMN race_id TEXT;
  `,
  // v13: reviewer sessions, and comments proposed by an agent (the CHECK of `status` has to be rebuilt to accept `proposed`)
  (db) => {
    db.exec("ALTER TABLE sessions ADD COLUMN review_of TEXT");
    db.exec(`
      CREATE TABLE comments_v13 (
        id         TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        path       TEXT NOT NULL,
        side       TEXT NOT NULL CHECK (side IN ('old','new')),
        line       INTEGER NOT NULL,
        line_text  TEXT NOT NULL,
        text       TEXT NOT NULL,
        status     TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('proposed','open','sent','resolved')),
        created_at INTEGER NOT NULL,
        sent_at    INTEGER,
        author     TEXT
      );
      INSERT INTO comments_v13 (id, session_id, path, side, line, line_text, text, status, created_at, sent_at, author)
        SELECT id, session_id, path, side, line, line_text, text, status, created_at, sent_at, author FROM comments;
      DROP TABLE comments;
      ALTER TABLE comments_v13 RENAME TO comments;
      CREATE INDEX comments_by_session ON comments (session_id, created_at);
    `);
  },
  // v14: recipes (named session starting points, per workspace)
  `
  CREATE TABLE recipes (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    agent TEXT,
    model TEXT,
    mode TEXT,
    prompt TEXT,
    task_title TEXT,
    created_by TEXT,
    created_at INTEGER NOT NULL
  );
  `,
  // v15: links between sessions (a Maalem session on at least one end)
  `
  CREATE TABLE session_links (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    from_kind TEXT NOT NULL, from_agent TEXT, from_ref TEXT NOT NULL,
    to_kind TEXT NOT NULL, to_agent TEXT, to_ref TEXT NOT NULL,
    kind TEXT NOT NULL,
    note TEXT,
    created_by TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX session_links_by_workspace ON session_links (workspace_id);
  `,
  // v16: a message between sessions needs no task (task_id becomes optional); every proposal records its workspace
  `
  CREATE TABLE handoffs_v16 (
    id           TEXT PRIMARY KEY,
    task_id      TEXT REFERENCES tasks(id) ON DELETE CASCADE,
    kind         TEXT NOT NULL CHECK (kind IN ('message','contract')),
    from_session TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    to_session   TEXT REFERENCES sessions(id) ON DELETE CASCADE,
    text         TEXT NOT NULL,
    summary      TEXT NOT NULL DEFAULT '',
    base_version INTEGER,
    status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
    reason       TEXT,
    created_at   INTEGER NOT NULL,
    decided_at   INTEGER,
    decided_by   TEXT,
    workspace_id TEXT
  );
  INSERT INTO handoffs_v16 (id, task_id, kind, from_session, to_session, text, summary, base_version, status, reason, created_at, decided_at, decided_by, workspace_id)
    SELECT h.id, h.task_id, h.kind, h.from_session, h.to_session, h.text, h.summary, h.base_version, h.status, h.reason, h.created_at, h.decided_at, h.decided_by, t.workspace_id
    FROM handoffs h LEFT JOIN tasks t ON t.id = h.task_id;
  DROP TABLE handoffs;
  ALTER TABLE handoffs_v16 RENAME TO handoffs;
  CREATE INDEX handoffs_by_task ON handoffs (task_id, created_at);
  `,
  // v17: integrity of workspace_id. The four small tables get a real foreign key (rows of a workspace that no longer exists are dropped
  // first); sessions and tasks, too big to rebuild, get triggers: no row for an unknown workspace, no workspace deleted under them.
  `
  DELETE FROM approval_rules WHERE workspace_id NOT IN (SELECT id FROM workspaces);
  CREATE TABLE approval_rules_v17 (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    tool TEXT NOT NULL, scope TEXT NOT NULL, action TEXT NOT NULL, note TEXT, created_by TEXT, created_at INTEGER NOT NULL
  );
  INSERT INTO approval_rules_v17 SELECT id, workspace_id, tool, scope, action, note, created_by, created_at FROM approval_rules;
  DROP TABLE approval_rules;
  ALTER TABLE approval_rules_v17 RENAME TO approval_rules;

  DELETE FROM workspace_checks WHERE workspace_id NOT IN (SELECT id FROM workspaces);
  CREATE TABLE workspace_checks_v17 (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name TEXT NOT NULL, command TEXT NOT NULL, created_by TEXT, created_at INTEGER NOT NULL
  );
  INSERT INTO workspace_checks_v17 SELECT id, workspace_id, name, command, created_by, created_at FROM workspace_checks;
  DROP TABLE workspace_checks;
  ALTER TABLE workspace_checks_v17 RENAME TO workspace_checks;

  DELETE FROM recipes WHERE workspace_id NOT IN (SELECT id FROM workspaces);
  CREATE TABLE recipes_v17 (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name TEXT NOT NULL, description TEXT, agent TEXT, model TEXT, mode TEXT, prompt TEXT, task_title TEXT, created_by TEXT, created_at INTEGER NOT NULL
  );
  INSERT INTO recipes_v17 SELECT id, workspace_id, name, description, agent, model, mode, prompt, task_title, created_by, created_at FROM recipes;
  DROP TABLE recipes;
  ALTER TABLE recipes_v17 RENAME TO recipes;

  DELETE FROM session_links WHERE workspace_id NOT IN (SELECT id FROM workspaces);
  CREATE TABLE session_links_v17 (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    from_kind TEXT NOT NULL, from_agent TEXT, from_ref TEXT NOT NULL,
    to_kind TEXT NOT NULL, to_agent TEXT, to_ref TEXT NOT NULL,
    kind TEXT NOT NULL, note TEXT, created_by TEXT, created_at INTEGER NOT NULL
  );
  INSERT INTO session_links_v17 SELECT id, workspace_id, from_kind, from_agent, from_ref, to_kind, to_agent, to_ref, kind, note, created_by, created_at FROM session_links;
  DROP TABLE session_links;
  ALTER TABLE session_links_v17 RENAME TO session_links;
  CREATE INDEX session_links_by_workspace ON session_links (workspace_id);

  CREATE TRIGGER sessions_workspace_insert BEFORE INSERT ON sessions
    WHEN NEW.workspace_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM workspaces WHERE id = NEW.workspace_id)
    BEGIN SELECT RAISE(ABORT, 'unknown workspace'); END;
  CREATE TRIGGER tasks_workspace_insert BEFORE INSERT ON tasks
    WHEN NEW.workspace_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM workspaces WHERE id = NEW.workspace_id)
    BEGIN SELECT RAISE(ABORT, 'unknown workspace'); END;
  CREATE TRIGGER workspaces_in_use BEFORE DELETE ON workspaces
    WHEN EXISTS (SELECT 1 FROM sessions WHERE workspace_id = OLD.id) OR EXISTS (SELECT 1 FROM tasks WHERE workspace_id = OLD.id)
    BEGIN SELECT RAISE(ABORT, 'workspace still has sessions or tasks'); END;
  `,
  // a session keeps the options chosen for it (model, effort, permission mode…): JSON, by config id
  "ALTER TABLE sessions ADD COLUMN config TEXT;",
  // facts about the data itself; first: when the turn-by-turn review began (turns before it count as read)
  (db) => {
    db.exec("CREATE TABLE daemon_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);");
    db.query("INSERT INTO daemon_meta (key, value) VALUES ('turns_seen_from', ?)").run(JSON.stringify(Date.now()));
  },
  // v20: a review comment written on one turn's diff keeps that turn (a deleted line is numbered in that turn's picture)
  "ALTER TABLE comments ADD COLUMN turn_seq INTEGER;",
  // v21: messages between sessions keep their id and hop in the inbox (the shared thread, the loop guard), and the linked-direct
  // switch becomes `coordination.delivery`, at each layer (a workspace that turned it off under an application that turned it on stays strict)
  (db) => {
    db.exec("ALTER TABLE inbox ADD COLUMN message_id TEXT; ALTER TABLE inbox ADD COLUMN hop INTEGER;");
    db.exec(`INSERT OR REPLACE INTO settings (scope, owner, key, value)
      SELECT scope, owner, 'coordination.delivery', CASE value WHEN 'true' THEN '"linked"' ELSE '"approve"' END FROM settings WHERE key = 'coordination.linkedDirect'`);
    db.exec("DELETE FROM settings WHERE key = 'coordination.linkedDirect'");
  },
  // v22: a recipe can start by itself: its trigger (JSON), who set it, when it last looked, and the issues it already took
  RECIPE_TRIGGERS,
  // v23: a message from a session of another machine: its sender is not a session of this database, so it is kept apart and the
  // row hangs on the receiving session (from_session, which goes with it)
  FROM_REMOTE,
  // v24: a session another session's agent started keeps its parent (sub-sessions; the limits on depth and children read it), and a
  // proposal may be an agent's request to act on a session (kind 'action'): SQLite cannot widen a CHECK, so the table is rebuilt
  (db) => {
    if (!has(db, "sessions", "parent_id")) db.exec(SUB_SESSIONS);
  },
  // v25: an approved agent request records what came of it (it runs once, never again after a restart), and the key its agent gave
  // names one pending request per session at a time (a retried call finds it instead of asking twice)
  (db) => {
    if (!has(db, "handoffs", "outcome")) db.exec(ACTION_OUTCOMES);
    if (!has(db, "recipes", "trigger_json")) db.exec(RECIPE_TRIGGERS);
    if (!has(db, "handoffs", "from_remote")) db.exec(FROM_REMOTE);
  },
];

/** The data was written by a newer Maalem. The daemon then ends with this code, which the desktop app knows (packages/desktop/src/failure.ts). */
export const NEWER_DATA_EXIT = 3;
export class NewerDataError extends Error {}

/** Brings the database to the latest schema, keeping a copy of existing data before changing it. */
export function migrate(db: Database, dataDir: string): void {
  const current = (db.query("PRAGMA user_version").get() as { user_version: number }).user_version;
  // An older app opening data written by a newer one (after a downgrade) could silently corrupt it: refuse.
  if (current > MIGRATIONS.length) throw new NewerDataError(`the data in ${dataDir} was written by a newer Maalem (schema ${current}, this version knows ${MIGRATIONS.length}): update Maalem, or use another data folder`);
  // Before changing the schema of existing data, keep a copy of it (one per source version, never overwritten).
  if (current > 0 && current < MIGRATIONS.length) {
    const backup = path.join(dataDir, `maalem.db.before-v${current}`);
    if (!existsSync(backup)) db.exec(`VACUUM INTO '${backup.replace(/'/g, "''")}'`);
  }
  for (let v = current; v < MIGRATIONS.length; v++) {
    db.transaction(() => {
      const m = MIGRATIONS[v]!;
      if (typeof m === "string") db.exec(m);
      else m(db);
      db.exec(`PRAGMA user_version = ${v + 1}`);
    })();
  }
}
