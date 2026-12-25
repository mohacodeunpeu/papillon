import type { Run, SavedTask } from "../domain";
import type { Store, StoredArtifact, StoredRun } from "./store";

const key = (sessionId: string) => `papillon.${sessionId}`;

interface Contents {
  runs: StoredRun[];
  artifacts: StoredArtifact[];
  tasks: SavedTask[];
}

/**
 * Keeps the guided demo in the visitor's own browser.
 * Each method reads and writes without a pause, so two calls cannot interleave.
 */
export class DeviceStore implements Store {
  constructor(private readonly storage: () => Pick<Storage, "getItem" | "setItem" | "removeItem">) {}

  private read(sessionId: string): Contents {
    const text = this.storage().getItem(key(sessionId));
    return text ? (JSON.parse(text) as Contents) : { runs: [], artifacts: [], tasks: [] };
  }

  private write(sessionId: string, change: (contents: Contents) => void): void {
    const contents = this.read(sessionId);
    change(contents);
    this.storage().setItem(key(sessionId), JSON.stringify(contents));
  }

  async createRun(sessionId: string, run: Run): Promise<StoredRun> {
    const stored = { run, version: 1 };
    this.write(sessionId, ({ runs }) => runs.unshift(stored));
    return stored;
  }

  async getRun(sessionId: string, runId: string): Promise<StoredRun | null> {
    return this.read(sessionId).runs.find(({ run }) => run.id === runId) ?? null;
  }

  async saveRun(sessionId: string, run: Run, expectedVersion: number): Promise<StoredRun | null> {
    const saved = { run, version: expectedVersion + 1 };
    let won = false;
    this.write(sessionId, ({ runs }) => {
      const index = runs.findIndex((stored) => stored.run.id === run.id && stored.version === expectedVersion);
      won = index !== -1;
      if (won) runs[index] = saved;
    });
    return won ? saved : null;
  }

  async listRuns(sessionId: string): Promise<Run[]> {
    return this.read(sessionId).runs.map(({ run }) => run);
  }

  async putArtifact(sessionId: string, { id, tool, content, sha256 }: StoredArtifact): Promise<void> {
    this.write(sessionId, ({ artifacts }) => artifacts.push({ id, tool, content, sha256 }));
  }

  async getArtifact(sessionId: string, artifactId: string): Promise<StoredArtifact | null> {
    return this.read(sessionId).artifacts.find(({ id }) => id === artifactId) ?? null;
  }

  async putTask(sessionId: string, task: SavedTask): Promise<void> {
    this.write(sessionId, ({ tasks }) => tasks.unshift(task));
  }

  async getTask(sessionId: string, taskId: string): Promise<SavedTask | null> {
    return this.read(sessionId).tasks.find(({ id }) => id === taskId) ?? null;
  }

  async listTasks(sessionId: string): Promise<SavedTask[]> {
    return this.read(sessionId).tasks;
  }

  async setTaskDone(sessionId: string, taskId: string, done: boolean): Promise<SavedTask | null> {
    this.write(sessionId, ({ tasks }) => {
      const task = tasks.find(({ id }) => id === taskId);
      if (task) task.done = done;
    });
    return this.getTask(sessionId, taskId);
  }

  async deleteSession(sessionId: string): Promise<void> {
    this.storage().removeItem(key(sessionId));
  }

  /** Whether this run, result or task belongs to the guided demo. */
  holds(sessionId: string, id: string): boolean {
    const { runs, artifacts, tasks } = this.read(sessionId);
    return runs.some(({ run }) => run.id === id) || [...artifacts, ...tasks].some((item) => item.id === id);
  }
}
