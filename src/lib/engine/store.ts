import type { ArtifactView, Run, SavedTask, ToolName } from "../domain";
import type { Service } from "../sarvam/budget";

export interface StoredArtifact extends ArtifactView {
  sha256: string;
}

export interface StoredRun {
  run: Run;
  version: number;
}

/** Every read and write is scoped to a session, so one visitor can never reach another's data. */
export interface Store {
  createRun(sessionId: string, run: Run): Promise<StoredRun>;
  getRun(sessionId: string, runId: string): Promise<StoredRun | null>;
  /** Compare-and-swap. Returns null if another request changed the run first. */
  saveRun(sessionId: string, run: Run, expectedVersion: number): Promise<StoredRun | null>;
  /** Newest first. */
  listRuns(sessionId: string): Promise<Run[]>;

  putArtifact(
    sessionId: string,
    artifact: { id: string; runId: string; tool: ToolName; content: string; sha256: string },
  ): Promise<void>;
  getArtifact(sessionId: string, artifactId: string): Promise<StoredArtifact | null>;

  putTask(sessionId: string, task: SavedTask): Promise<void>;
  getTask(sessionId: string, taskId: string): Promise<SavedTask | null>;
  listTasks(sessionId: string): Promise<SavedTask[]>;
  setTaskDone(sessionId: string, taskId: string, done: boolean): Promise<SavedTask | null>;

  deleteSession(sessionId: string): Promise<void>;
}

export interface Spend {
  day: string;
  sessionId: string;
  service: Service;
  inr: number;
}

export interface SpendCaps {
  dailyLimit: number;
  sessionLimit: number;
}

/** The server also keeps count of what Sarvam costs. */
export interface ServerStore extends Store {
  /** `day` is a UTC date, YYYY-MM-DD. False when the amount would pass a cap, and then nothing is recorded. */
  reserveSpend(request: Spend & SpendCaps): Promise<boolean>;
  /** What was recorded that day, for everyone and for this session. */
  spent(day: string, sessionId: string): Promise<{ all: number; session: number }>;
  /** Gives back a part of what `reserveSpend` recorded for the same day, session and service. */
  releaseSpend(spend: Spend): Promise<void>;
}
