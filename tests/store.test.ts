import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { demoProposal } from "@/lib/demo";
import type { Run } from "@/lib/domain";
import { approve, startRun } from "@/lib/engine/engine";
import { databaseUrl, PostgresStore } from "@/lib/server/postgres-store";
import { SqliteStore } from "@/lib/server/sqlite-store";
import { DeviceStore } from "@/lib/engine/device-store";
import type { ServerStore, Store } from "@/lib/engine/store";

const ZONE = "Europe/Paris";
const receipts = async (store: Store, sessionId: string) =>
  (await store.listRuns(sessionId)).flatMap((run) => run.receipts);

function postgresStore(): ServerStore {
  const database = new PGlite();
  return new PostgresStore(async (sql, params) => (await database.query<Record<string, unknown>>(sql, params)).rows);
}

function browserStore(): Store {
  const kept = new Map<string, string>();
  return new DeviceStore(() => ({
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => void kept.set(key, value),
    removeItem: (key) => void kept.delete(key),
  }));
}

// The same contract for every store. PGlite is real Postgres compiled to WebAssembly.
describe.each([
  ["SQLite", () => new SqliteStore(":memory:") as Store],
  ["Postgres", postgresStore],
  ["Browser", browserStore],
])("%s store", (_, open) => {
  const start = (store: Store, sessionId = "a"): Promise<Run> =>
    startRun({
      store,
      sessionId,
      mode: "demo",
      reading: "test",
      intention: "help",
      timeZone: ZONE,
      propose: async (now) => demoProposal(now, ZONE),
    });

  it("runs a journey, isolates sessions and erases one of them", async () => {
    const store = open();
    const run = await start(store);
    await start(store, "b");
    const done = await approve({
      store,
      sessionId: "a",
      runId: run.id,
      taskId: run.currentTaskId!,
      action: run.tasks[0]!.action,
    });
    expect(done.state).toBe("REPORT");
    expect(await receipts(store, "a")).toHaveLength(1);
    expect(await store.getRun("b", run.id)).toBeNull();
    expect(await store.getArtifact("b", done.receipts[0]!.evidence.artifactId)).toBeNull();

    await store.deleteSession("a");
    expect(await store.getRun("a", run.id)).toBeNull();
    expect(await receipts(store, "a")).toEqual([]);
  });

  it("lets only one of two writers win", async () => {
    const store = open();
    const run = await start(store);
    const results = await Promise.all([store.saveRun("a", run, 1), store.saveRun("a", run, 1)]);
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("updates a saved task for its owner only", async () => {
    const store = open();
    await store.putTask("a", { id: "t", title: "T", notes: "", done: false, createdAt: "2026-12-25" });
    expect(await store.setTaskDone("b", "t", true)).toBeNull();
    expect(await store.setTaskDone("a", "t", true)).toMatchObject({ done: true });
    expect(await store.listTasks("a")).toEqual([
      { id: "t", title: "T", notes: "", done: true, createdAt: "2026-12-25" },
    ]);
  });
});

describe.each([
  ["SQLite", () => new SqliteStore(":memory:") as ServerStore],
  ["Postgres", postgresStore],
])("%s budget", (_, open) => {
  it("holds both spending caps under parallel requests", async () => {
    const store = open();
    const spend = (sessionId: string) =>
      store.reserveSpend({ day: "2026-12-25", sessionId, service: "tts", inr: 1, dailyLimit: 5, sessionLimit: 3 });
    const a = await Promise.all(Array.from({ length: 6 }, () => spend("a")));
    expect(a.filter(Boolean)).toHaveLength(3);
    const b = await Promise.all(Array.from({ length: 6 }, () => spend("b")));
    expect(b.filter(Boolean)).toHaveLength(2);
  });

  it("gives back what a call did not use, to the visitor and to the day", async () => {
    const store = open();
    const spend = (sessionId: string, inr: number, day = "2026-12-25") =>
      store.reserveSpend({ day, sessionId, service: "chat", inr, dailyLimit: 5, sessionLimit: 3 });
    expect(await spend("a", 3)).toBe(true);
    expect(await spend("a", 1)).toBe(false);
    await store.releaseSpend({ day: "2026-12-25", sessionId: "a", service: "chat", inr: 2 });
    expect(await spend("a", 2)).toBe(true);
    expect(await spend("a", 1)).toBe(false);
    expect(await spend("b", 2)).toBe(true);
    expect(await spend("c", 1)).toBe(false);
    expect(await spend("c", 3, "2026-12-26")).toBe(true);
    expect(await store.spent("2026-12-25", "a")).toEqual({ all: 5, session: 3 });
    expect(await store.spent("2026-12-25", "c")).toEqual({ all: 5, session: 0 });
    expect(await store.spent("2026-12-27", "a")).toEqual({ all: 0, session: 0 });
  });
});

describe("Postgres setup", () => {
  it("survives another instance creating the same tables at the same moment", async () => {
    const database = new PGlite();
    let clashes = 2;
    const store = new PostgresStore(async (sql, params) => {
      if (sql.startsWith("CREATE") && clashes-- > 0) throw Object.assign(new Error("duplicate"), { code: "23505" });
      return (await database.query<Record<string, unknown>>(sql, params)).rows;
    });
    expect(await store.listTasks("a")).toEqual([]);
  });

  it("does not hide other failures, and tries again on the next request", async () => {
    const database = new PGlite();
    let down = true;
    const store = new PostgresStore(async (sql, params) => {
      if (down) throw Object.assign(new Error("refused"), { code: "28P01" });
      return (await database.query<Record<string, unknown>>(sql, params)).rows;
    });
    await expect(store.listTasks("a")).rejects.toThrow("refused");
    down = false;
    expect(await store.listTasks("a")).toEqual([]);
  });

  it("finds the address under the names that hosting add-ons use", () => {
    expect(databaseUrl({})).toBeNull();
    expect(databaseUrl({ DATABASE_URL: " postgres://a/b?sslmode=require " })).toBe("postgres://a/b?sslmode=require");
    expect(databaseUrl({ DATABASE_URL: "", POSTGRES_URL: "postgres://a/b?sslmode=require&supa=base-pooler.x" })).toBe(
      "postgres://a/b?sslmode=require",
    );
    expect(databaseUrl({ POSTGRES_URL: "postgres://a/b?supa=base-pooler.x" })).toBe("postgres://a/b");
  });
});
