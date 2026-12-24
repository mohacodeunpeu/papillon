import { beforeEach, describe, expect, it } from "vitest";
import { demoProposal } from "@/lib/demo";
import type { Action, Run } from "@/lib/domain";
import { parseIcs } from "@/lib/ics";
import { advance, approve, skip, spokenText, startRun } from "@/lib/server/engine";
import { SqliteStore } from "@/lib/server/sqlite-store";

const NOW = new Date("2026-12-26T09:00:00Z");
const PARIS = "Europe/Paris";
const ME = "session-a";
const now = () => NOW;

let store: SqliteStore;
let run: Run;

const current = (value: Run) => value.tasks.find((task) => task.id === value.currentTaskId)!;
const approveCurrent = (value: Run, action: unknown = current(value).action, sessionId = ME) =>
  approve({ store, sessionId, runId: value.id, taskId: current(value).id, action, now });

beforeEach(async () => {
  store = new SqliteStore(":memory:");
  run = await startRun({
    store,
    sessionId: ME,
    mode: "demo",
    intention: "help",
    timeZone: PARIS,
    propose: async (at) => demoProposal(at, PARIS),
    now,
  });
});

describe("the full journey", () => {
  it("stops at approval without having executed anything", async () => {
    expect(run.state).toBe("APPROVAL");
    expect(run.events.map((event) => event.state)).toEqual(["INPUT", "UNDERSTAND", "PLAN", "APPROVAL"]);
    expect(run.receipts).toEqual([]);
    expect(await store.listTasks(ME)).toEqual([]);
  });

  it("creates, verifies and reports a calendar block with the user's edits", async () => {
    const edited = { ...current(run).action, startLocal: "2026-12-28T18:30", durationMinutes: 30 } as Action;
    const done = await approveCurrent(run, edited);
    expect(done.state).toBe("REPORT");
    const receipt = done.receipts[0]!;
    expect(receipt.evidence.checks.every((check) => check.passed)).toBe(true);
    expect(receipt.next?.title).toBe("Answer the first important email");

    const file = await store.getArtifact(ME, receipt.evidence.artifactId);
    const event = parseIcs(file!.content)!;
    expect(event.start.toISOString()).toBe("2026-12-28T17:30:00.000Z");
    expect(event.end.toISOString()).toBe("2026-12-28T18:00:00.000Z");
    expect(spokenText(done)).toContain("Done, and checked.");
  });

  it("runs all three tools, one approval each", async () => {
    let state = await advance(store, ME, (await approveCurrent(run)).id);
    const draft = { tool: "draft_reply", to: "", subject: "Re: hello", body: "You will hear from me Friday." };
    state = await approveCurrent(state, draft);
    expect(state.receipts[1]!.result).toContain("has not been sent");
    state = await approveCurrent(await advance(store, ME, state.id));
    expect(state.receipts).toHaveLength(3);
    expect(state.receipts[2]!.next).toBeNull();
    expect(await store.listTasks(ME)).toHaveLength(1);
    await expect(advance(store, ME, state.id)).rejects.toMatchObject({ httpStatus: 409 });
  });
});

describe("permissions", () => {
  it("refuses a different tool from the one proposed", async () => {
    await expect(approveCurrent(run, { tool: "create_task", title: "x", notes: "" })).rejects.toMatchObject({
      httpStatus: 403,
    });
  });

  it.each([
    ["an unknown field", { bcc: "someone@example.com" }],
    ["a past date", { startLocal: "2020-01-01T10:00" }],
    ["a far date", { startLocal: "2030-01-01T10:00" }],
    ["an absurd duration", { durationMinutes: 100_000 }],
    ["a blank left in the notes", { notes: "Call [name]" }],
  ])("refuses %s and leaves the proposal open", async (_, patch) => {
    await expect(approveCurrent(run, { ...current(run).action, ...patch })).rejects.toMatchObject({
      httpStatus: 422,
    });
    expect((await store.getRun(ME, run.id))!.run.state).toBe("APPROVAL");
  });

  it("hides one visitor's run from another", async () => {
    await expect(approveCurrent(run, undefined, "session-b")).rejects.toMatchObject({ httpStatus: 404 });
    expect(await store.listReceipts("session-b")).toEqual([]);
  });

  it("executes once when approved twice at the same moment", async () => {
    const results = await Promise.allSettled([approveCurrent(run), approveCurrent(run)]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(await store.listReceipts(ME)).toHaveLength(1);
  });

  it("refuses a task that is not the one on offer", async () => {
    const other = run.tasks[1]!;
    await expect(
      approve({ store, sessionId: ME, runId: run.id, taskId: other.id, action: other.action, now }),
    ).rejects.toMatchObject({ httpStatus: 409 });
  });
});

describe("failure", () => {
  it("issues no receipt when the stored result differs, and can offer the task again", async () => {
    const original = store.getArtifact.bind(store);
    store.getArtifact = async (sessionId, id) => {
      const artifact = await original(sessionId, id);
      return artifact && { ...artifact, content: "tampered" };
    };
    const failed = await approveCurrent(run);
    expect(failed.state).toBe("FAILED");
    expect(failed.receipts).toEqual([]);
    store.getArtifact = original;
    const again = await advance(store, ME, failed.id);
    expect(again.state).toBe("APPROVAL");
    expect(again.currentTaskId).toBe(run.currentTaskId);
  });

  it("ends in FAILED when storage breaks during execution", async () => {
    store.putArtifact = async () => {
      throw new Error("disk full");
    };
    expect((await approveCurrent(run)).state).toBe("FAILED");
  });
});

describe("skipping and erasing", () => {
  it("offers the next task, then refuses when none is left", async () => {
    let state = await skip(store, ME, run.id, run.currentTaskId!);
    expect(state.tasks[0]!.status).toBe("skipped");
    state = await skip(store, ME, run.id, state.currentTaskId!);
    await expect(skip(store, ME, run.id, state.currentTaskId!)).rejects.toMatchObject({ httpStatus: 409 });
  });

  it("erases one session only and keeps the spend record", async () => {
    const spend = { sessionId: ME, service: "tts" as const, inr: 6, dailyLimit: 100, sessionLimit: 10 };
    expect(await store.reserveSpend(spend)).toBe(true);
    await store.deleteSession(ME);
    expect(await store.getRun(ME, run.id)).toBeNull();
    expect(await store.reserveSpend(spend)).toBe(false);
  });
});
