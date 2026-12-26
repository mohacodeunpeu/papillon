import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Run, SavedTask, ToolName } from "../domain";
import type { ServerStore, Spend, SpendCaps, StoredArtifact, StoredRun } from "../engine/store";

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS runs (
    id TEXT PRIMARY KEY, session_id TEXT NOT NULL, version INTEGER NOT NULL,
    doc TEXT NOT NULL, created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS runs_session ON runs (session_id, created_at);
  CREATE TABLE IF NOT EXISTS artifacts (
    id TEXT PRIMARY KEY, session_id TEXT NOT NULL, run_id TEXT NOT NULL,
    tool TEXT NOT NULL, content TEXT NOT NULL, sha256 TEXT NOT NULL, created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY, session_id TEXT NOT NULL, title TEXT NOT NULL,
    notes TEXT NOT NULL, done INTEGER NOT NULL, created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS tasks_session ON tasks (session_id, created_at);
  CREATE TABLE IF NOT EXISTS spend (
    day TEXT NOT NULL, session_id TEXT NOT NULL, service TEXT NOT NULL,
    inr REAL NOT NULL, at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS spend_day ON spend (day, session_id);
`;

type Row = Record<string, unknown>;

const asTask = (row: Row): SavedTask => ({
  id: String(row.id),
  title: String(row.title),
  notes: String(row.notes),
  done: Number(row.done) === 1,
  createdAt: String(row.created_at),
});

export class SqliteStore implements ServerStore {
  private readonly db: DatabaseSync;

  constructor(file: string) {
    if (file !== ":memory:") mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 3000;");
    this.db.exec(SCHEMA);
  }

  async createRun(sessionId: string, run: Run): Promise<StoredRun> {
    this.db
      .prepare("INSERT INTO runs (id, session_id, version, doc, created_at) VALUES (?, ?, 1, ?, ?)")
      .run(run.id, sessionId, JSON.stringify(run), run.createdAt);
    return { run, version: 1 };
  }

  async getRun(sessionId: string, runId: string): Promise<StoredRun | null> {
    const row = this.db
      .prepare("SELECT doc, version FROM runs WHERE id = ? AND session_id = ?")
      .get(runId, sessionId) as Row | undefined;
    return row ? { run: JSON.parse(String(row.doc)) as Run, version: Number(row.version) } : null;
  }

  async saveRun(sessionId: string, run: Run, expectedVersion: number): Promise<StoredRun | null> {
    const { changes } = this.db
      .prepare("UPDATE runs SET doc = ?, version = version + 1 WHERE id = ? AND session_id = ? AND version = ?")
      .run(JSON.stringify(run), run.id, sessionId, expectedVersion);
    return Number(changes) === 1 ? { run, version: expectedVersion + 1 } : null;
  }

  async listRuns(sessionId: string): Promise<Run[]> {
    const rows = this.db
      .prepare("SELECT doc FROM runs WHERE session_id = ? ORDER BY created_at DESC LIMIT 100")
      .all(sessionId) as Row[];
    return rows.map((row) => JSON.parse(String(row.doc)) as Run);
  }

  async putArtifact(
    sessionId: string,
    artifact: { id: string; runId: string; tool: ToolName; content: string; sha256: string },
  ): Promise<void> {
    this.db
      .prepare(
        "INSERT INTO artifacts (id, session_id, run_id, tool, content, sha256, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .run(
        artifact.id,
        sessionId,
        artifact.runId,
        artifact.tool,
        artifact.content,
        artifact.sha256,
        new Date().toISOString(),
      );
  }

  async getArtifact(sessionId: string, artifactId: string): Promise<StoredArtifact | null> {
    const row = this.db
      .prepare("SELECT id, tool, content, sha256 FROM artifacts WHERE id = ? AND session_id = ?")
      .get(artifactId, sessionId) as Row | undefined;
    return row
      ? {
          id: String(row.id),
          tool: String(row.tool) as ToolName,
          content: String(row.content),
          sha256: String(row.sha256),
        }
      : null;
  }

  async putTask(sessionId: string, task: SavedTask): Promise<void> {
    this.db
      .prepare("INSERT INTO tasks (id, session_id, title, notes, done, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(task.id, sessionId, task.title, task.notes, task.done ? 1 : 0, task.createdAt);
  }

  async getTask(sessionId: string, taskId: string): Promise<SavedTask | null> {
    const row = this.db
      .prepare("SELECT * FROM tasks WHERE id = ? AND session_id = ?")
      .get(taskId, sessionId) as Row | undefined;
    return row ? asTask(row) : null;
  }

  async listTasks(sessionId: string): Promise<SavedTask[]> {
    const rows = this.db
      .prepare("SELECT * FROM tasks WHERE session_id = ? ORDER BY done, created_at DESC LIMIT 200")
      .all(sessionId) as Row[];
    return rows.map(asTask);
  }

  async setTaskDone(sessionId: string, taskId: string, done: boolean): Promise<SavedTask | null> {
    this.db
      .prepare("UPDATE tasks SET done = ? WHERE id = ? AND session_id = ?")
      .run(done ? 1 : 0, taskId, sessionId);
    return this.getTask(sessionId, taskId);
  }

  async reserveSpend(request: Spend & SpendCaps): Promise<boolean> {
    const now = new Date().toISOString();
    const { day } = request;
    // One conditional insert, so checking the cap and recording the spend cannot be split.
    const { changes } = this.db
      .prepare(
        `INSERT INTO spend (day, session_id, service, inr, at)
         SELECT ?, ?, ?, ?, ?
         WHERE (SELECT COALESCE(SUM(inr), 0) FROM spend WHERE day = ?) + ? <= ?
           AND (SELECT COALESCE(SUM(inr), 0) FROM spend WHERE day = ? AND session_id = ?) + ? <= ?`,
      )
      .run(
        day, request.sessionId, request.service, request.inr, now,
        day, request.inr, request.dailyLimit,
        day, request.sessionId, request.inr, request.sessionLimit,
      );
    return Number(changes) === 1;
  }

  async spent(day: string, sessionId: string): Promise<{ all: number; session: number }> {
    const row = this.db
      .prepare(
        `SELECT COALESCE(SUM(inr), 0) AS everyone, COALESCE(SUM(CASE WHEN session_id = ? THEN inr END), 0) AS session
         FROM spend WHERE day = ?`,
      )
      .get(sessionId, day);
    return { all: Number(row?.everyone), session: Number(row?.session) };
  }

  async releaseSpend({ day, sessionId, service, inr }: Spend): Promise<void> {
    this.db
      .prepare("INSERT INTO spend (day, session_id, service, inr, at) VALUES (?, ?, ?, ?, ?)")
      .run(day, sessionId, service, -inr, new Date().toISOString());
  }

  /** Spend rows stay, because deleting them would let a visitor reset the budget. */
  async deleteSession(sessionId: string): Promise<void> {
    for (const table of ["runs", "artifacts", "tasks"]) {
      this.db.prepare(`DELETE FROM ${table} WHERE session_id = ?`).run(sessionId);
    }
  }
}
