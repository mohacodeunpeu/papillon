import type { Receipt, Run, SavedTask, ToolName } from "../domain";
import type { Store, StoredArtifact, StoredRun } from "./store";

type Row = Record<string, unknown>;
export type Query = (sql: string, params?: unknown[]) => Promise<Row[]>;

/**
 * A schema of its own. Supabase publishes the "public" schema through its REST API,
 * and visitors' data must never be readable there.
 */
const SCHEMA = [
  "CREATE SCHEMA IF NOT EXISTS papillon",
  `CREATE TABLE IF NOT EXISTS papillon.runs (
    id TEXT PRIMARY KEY, session_id TEXT NOT NULL, version INTEGER NOT NULL,
    doc TEXT NOT NULL, created_at TEXT NOT NULL)`,
  "CREATE INDEX IF NOT EXISTS runs_session ON papillon.runs (session_id, created_at)",
  `CREATE TABLE IF NOT EXISTS papillon.artifacts (
    id TEXT PRIMARY KEY, session_id TEXT NOT NULL, run_id TEXT NOT NULL,
    tool TEXT NOT NULL, content TEXT NOT NULL, sha256 TEXT NOT NULL, created_at TEXT NOT NULL)`,
  "CREATE INDEX IF NOT EXISTS artifacts_session ON papillon.artifacts (session_id)",
  `CREATE TABLE IF NOT EXISTS papillon.tasks (
    id TEXT PRIMARY KEY, session_id TEXT NOT NULL, title TEXT NOT NULL,
    notes TEXT NOT NULL, done BOOLEAN NOT NULL, created_at TEXT NOT NULL)`,
  "CREATE INDEX IF NOT EXISTS tasks_session ON papillon.tasks (session_id, created_at)",
  `CREATE TABLE IF NOT EXISTS papillon.spend (
    day TEXT NOT NULL, scope TEXT NOT NULL, inr DOUBLE PRECISION NOT NULL, PRIMARY KEY (day, scope))`,
];

const asTask = (row: Row): SavedTask => ({
  id: String(row.id),
  title: String(row.title),
  notes: String(row.notes),
  done: row.done === true,
  createdAt: String(row.created_at),
});

export class PostgresStore implements Store {
  private ready: Promise<void> | null = null;

  constructor(private readonly raw: Query) {}

  private async query(sql: string, params: unknown[] = []): Promise<Row[]> {
    this.ready ??= (async () => {
      for (const statement of SCHEMA) await this.raw(statement);
    })().catch((error: unknown) => {
      this.ready = null; // A failed setup is retried on the next request.
      throw error;
    });
    await this.ready;
    return this.raw(sql, params);
  }

  async createRun(sessionId: string, run: Run): Promise<StoredRun> {
    await this.query(
      "INSERT INTO papillon.runs (id, session_id, version, doc, created_at) VALUES ($1, $2, 1, $3, $4)",
      [run.id, sessionId, JSON.stringify(run), run.createdAt],
    );
    return { run, version: 1 };
  }

  async getRun(sessionId: string, runId: string): Promise<StoredRun | null> {
    const [row] = await this.query(
      "SELECT doc, version FROM papillon.runs WHERE id = $1 AND session_id = $2",
      [runId, sessionId],
    );
    return row ? { run: JSON.parse(String(row.doc)) as Run, version: Number(row.version) } : null;
  }

  async saveRun(sessionId: string, run: Run, expectedVersion: number): Promise<StoredRun | null> {
    const rows = await this.query(
      `UPDATE papillon.runs SET doc = $1, version = version + 1
       WHERE id = $2 AND session_id = $3 AND version = $4 RETURNING version`,
      [JSON.stringify(run), run.id, sessionId, expectedVersion],
    );
    return rows.length === 1 ? { run, version: expectedVersion + 1 } : null;
  }

  async listReceipts(sessionId: string): Promise<Receipt[]> {
    const rows = await this.query(
      "SELECT doc FROM papillon.runs WHERE session_id = $1 ORDER BY created_at DESC LIMIT 100",
      [sessionId],
    );
    return rows
      .flatMap((row) => (JSON.parse(String(row.doc)) as Run).receipts)
      .sort((a, b) => b.completedAt.localeCompare(a.completedAt));
  }

  async putArtifact(
    sessionId: string,
    artifact: { id: string; runId: string; tool: ToolName; content: string; sha256: string },
  ): Promise<void> {
    await this.query(
      `INSERT INTO papillon.artifacts (id, session_id, run_id, tool, content, sha256, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        artifact.id,
        sessionId,
        artifact.runId,
        artifact.tool,
        artifact.content,
        artifact.sha256,
        new Date().toISOString(),
      ],
    );
  }

  async getArtifact(sessionId: string, artifactId: string): Promise<StoredArtifact | null> {
    const [row] = await this.query(
      "SELECT id, tool, content, sha256 FROM papillon.artifacts WHERE id = $1 AND session_id = $2",
      [artifactId, sessionId],
    );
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
    await this.query(
      `INSERT INTO papillon.tasks (id, session_id, title, notes, done, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [task.id, sessionId, task.title, task.notes, task.done, task.createdAt],
    );
  }

  async getTask(sessionId: string, taskId: string): Promise<SavedTask | null> {
    const [row] = await this.query("SELECT * FROM papillon.tasks WHERE id = $1 AND session_id = $2", [
      taskId,
      sessionId,
    ]);
    return row ? asTask(row) : null;
  }

  async listTasks(sessionId: string): Promise<SavedTask[]> {
    const rows = await this.query(
      "SELECT * FROM papillon.tasks WHERE session_id = $1 ORDER BY done, created_at DESC LIMIT 200",
      [sessionId],
    );
    return rows.map(asTask);
  }

  async setTaskDone(sessionId: string, taskId: string, done: boolean): Promise<SavedTask | null> {
    const [row] = await this.query(
      "UPDATE papillon.tasks SET done = $1 WHERE id = $2 AND session_id = $3 RETURNING *",
      [done, taskId, sessionId],
    );
    return row ? asTask(row) : null;
  }

  /** One statement that locks the row, so parallel requests cannot both pass the cap. */
  private async add(day: string, scope: string, inr: number, limit: number): Promise<boolean> {
    if (inr > limit) return false;
    const rows = await this.query(
      `INSERT INTO papillon.spend AS s (day, scope, inr) VALUES ($1, $2, $3)
       ON CONFLICT (day, scope) DO UPDATE SET inr = s.inr + excluded.inr
       WHERE s.inr + excluded.inr <= $4 RETURNING inr`,
      [day, scope, inr, limit],
    );
    return rows.length === 1;
  }

  async reserveSpend(request: {
    sessionId: string;
    inr: number;
    dailyLimit: number;
    sessionLimit: number;
  }): Promise<boolean> {
    const day = new Date().toISOString().slice(0, 10);
    const session = `session:${request.sessionId}`;
    if (!(await this.add(day, session, request.inr, request.sessionLimit))) return false;
    if (await this.add(day, "all", request.inr, request.dailyLimit)) return true;
    await this.query("UPDATE papillon.spend SET inr = inr - $1 WHERE day = $2 AND scope = $3", [
      request.inr,
      day,
      session,
    ]);
    return false;
  }

  /** Spend rows stay, because deleting them would let a visitor reset the budget. */
  async deleteSession(sessionId: string): Promise<void> {
    for (const table of ["runs", "artifacts", "tasks"]) {
      await this.query(`DELETE FROM papillon.${table} WHERE session_id = $1`, [sessionId]);
    }
  }
}
