import { beforeEach, describe, expect, it } from "vitest";
import { demoProposal } from "@/lib/demo";
import type { Action, Run } from "@/lib/domain";
import { parseIcs } from "@/lib/ics";
import {
  abandonSprint,
  advance,
  approve,
  finishSprint,
  followUp,
  letGo,
  openWork,
  skip,
  spokenText,
  startRun,
} from "@/lib/engine/engine";
import { SqliteStore } from "@/lib/server/sqlite-store";

const NOW = new Date("2026-12-26T09:00:00Z");
const PARIS = "Europe/Paris";
const ME = "session-a";
const now = () => NOW;
const receipts = async (from: SqliteStore, sessionId: string) =>
  (await from.listRuns(sessionId)).flatMap((stored) => stored.receipts);
const at = (seconds: number) => () => new Date(NOW.getTime() + seconds * 1000);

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
    reading: "test",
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
    expect(receipt.next?.title).toBe("Walk into the interview with a preparation sheet");

    const file = await store.getArtifact(ME, receipt.evidence.artifactId);
    const event = parseIcs(file!.content)!;
    expect(event.start.toISOString()).toBe("2026-12-28T17:30:00.000Z");
    expect(event.end.toISOString()).toBe("2026-12-28T18:00:00.000Z");
    expect(spokenText(done)).toContain("Done, and checked.");
  });

  it("finishes every move of the plan, one approval each", async () => {
    let state = await approveCurrent(await advance(store, ME, (await approveCurrent(run)).id));
    const sheet = state.receipts[1]!;
    expect(sheet.tool).toBe("write_document");
    expect((await store.getArtifact(ME, sheet.evidence.artifactId))!.content).toContain("Three stories");

    const draft = { tool: "draft_reply", to: "", subject: "Re: hello", body: "You will hear from me Friday." };
    state = await approveCurrent(await advance(store, ME, state.id), draft);
    expect(state.receipts[2]!.result).toContain("has not been sent");

    state = await approveCurrent(await advance(store, ME, state.id));
    state = await finishSprint({ store, sessionId: ME, runId: state.id, outcome: "Listed it all", now: at(605) });
    expect(state.receipts).toHaveLength(4);
    expect(state.receipts[3]!.next).toBeNull();
    await expect(advance(store, ME, state.id)).rejects.toMatchObject({ httpStatus: 409 });
  });

  it("saves a task on the list", async () => {
    const plain = await startRun({
      store,
      sessionId: ME,
      mode: "demo",
      reading: "test",
      intention: "help",
      timeZone: PARIS,
      propose: async (at) => {
        const proposal = demoProposal(at, PARIS);
        const first = proposal.tasks[0]!;
        return { ...proposal, tasks: [{ ...first, action: { ...first.action, tool: "create_task" } }] };
      },
      now,
    });
    expect((await approveCurrent(plain)).state).toBe("REPORT");
    expect(await store.listTasks(ME)).toHaveLength(1);
  });
});

describe("focus sprint", () => {
  let sprint: Run;
  const finish = (seconds: number, outcome = "Listed what is left") =>
    finishSprint({ store, sessionId: ME, runId: sprint.id, outcome, now: at(seconds) });

  beforeEach(async () => {
    let state = run;
    while (current(state).action.tool !== "focus_sprint") {
      state = await skip(store, ME, state.id, state.currentTaskId!);
    }
    sprint = await approveCurrent(state);
  });

  it("stays in progress, without a receipt, until the user says it is over", async () => {
    expect(sprint.state).toBe("EXECUTE");
    expect(sprint.receipts).toEqual([]);
    expect(spokenText(sprint)).toContain("10 minutes start now");
    const done = await finish(432);
    expect(done.state).toBe("REPORT");
    expect(done.receipts[0]!.result).toBe("You worked for 7 min 12 s. In your words: “Listed what is left”");
    expect(done.focus).toBeNull();
  });

  it("gives no receipt for a sprint of a few seconds", async () => {
    await expect(finish(3)).rejects.toMatchObject({ httpStatus: 422 });
    expect((await store.getRun(ME, sprint.id))!.run.state).toBe("EXECUTE");
  });

  it("ends once when finished twice at the same moment", async () => {
    const results = await Promise.allSettled([finish(60), finish(60)]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(await receipts(store, ME)).toHaveLength(1);
  });

  it("can be abandoned without a receipt, then offered again", async () => {
    const stopped = await abandonSprint(store, ME, sprint.id);
    expect(stopped.state).toBe("FAILED");
    expect(stopped.receipts).toEqual([]);
    expect((await advance(store, ME, stopped.id)).currentTaskId).toBe(sprint.currentTaskId);
    await expect(finish(60)).rejects.toMatchObject({ httpStatus: 409 });
  });

  it("belongs to one visitor", async () => {
    await expect(abandonSprint(store, "session-b", sprint.id)).rejects.toMatchObject({ httpStatus: 404 });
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
    expect(await receipts(store, "session-b")).toEqual([]);
  });

  it("executes once when approved twice at the same moment", async () => {
    const results = await Promise.allSettled([approveCurrent(run), approveCurrent(run)]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(await receipts(store, ME)).toHaveLength(1);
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
    while (state.tasks.some((task) => task.status === "queued")) {
      state = await skip(store, ME, run.id, state.currentTaskId!);
    }
    await expect(skip(store, ME, run.id, state.currentTaskId!)).rejects.toMatchObject({ httpStatus: 409 });
  });

  it("erases one session only and keeps the spend record", async () => {
    const spend = { day: "2026-12-25", sessionId: ME, service: "tts" as const, inr: 6, dailyLimit: 100, sessionLimit: 10 };
    expect(await store.reserveSpend(spend)).toBe(true);
    await store.deleteSession(ME);
    expect(await store.getRun(ME, run.id)).toBeNull();
    expect(await store.reserveSpend(spend)).toBe(false);
  });
});

describe("nothing prepared is lost", () => {
  const open = async (when = NOW) => openWork(await store.listRuns(ME), when);

  it("keeps the waiting moves of an unfinished plan on hold", async () => {
    expect((await open()).held).toEqual([
      { runId: run.id, mode: "demo", title: "Protect time to prepare for the interview", waiting: 4 },
    ]);
    await approveCurrent(run);
    expect((await open()).held).toMatchObject([
      { title: "Walk into the interview with a preparation sheet", waiting: 3 },
    ]);
  });

  it("lets go of the waiting moves and keeps the receipts", async () => {
    await approveCurrent(run);
    await letGo(store, ME, run.id);
    expect((await open()).held).toEqual([]);
    expect(await receipts(store, ME)).toHaveLength(1);
    await expect(advance(store, ME, run.id)).rejects.toMatchObject({ httpStatus: 409 });
    await expect(letGo(store, "session-b", run.id)).rejects.toMatchObject({ httpStatus: 404 });
  });
});

describe("did it happen", () => {
  // The demo block runs on 27 December from 10:00 to 10:45 in Paris.
  const before = new Date("2026-12-27T09:44:00Z");
  const after = new Date("2026-12-27T09:45:00Z");
  const due = async (when: Date) => openWork(await store.listRuns(ME), when).due;
  const reply = (answer: "happened" | "moved", when = after) =>
    followUp({ store, sessionId: ME, runId: run.id, taskId: current(run).id, answer, now: () => when });

  beforeEach(async () => {
    await approveCurrent(run);
  });

  it("asks only once the block is over", async () => {
    expect(await due(before)).toEqual([]);
    expect(await due(after)).toMatchObject([{ title: "Interview prep: three stories", startLocal: "2026-12-27T10:00" }]);
    await expect(reply("happened", before)).rejects.toMatchObject({ httpStatus: 409 });
  });

  it("records a yes and stops asking", async () => {
    const answered = await reply("happened");
    expect(answered.receipts[0]!.followUp).toEqual({ answer: "happened", at: after.toISOString() });
    expect(await due(after)).toEqual([]);
    await expect(reply("happened")).rejects.toMatchObject({ httpStatus: 409 });
  });

  it("offers the same block on the next day and waits for approval again", async () => {
    const moved = await reply("moved");
    expect(moved.id).not.toBe(run.id);
    expect(moved.state).toBe("APPROVAL");
    expect(current(moved).action).toEqual({ ...current(run).action, startLocal: "2026-12-28T10:00" });
    expect(await due(after)).toEqual([]);
    expect(await receipts(store, ME)).toHaveLength(1);
  });

  it("never asks about anything but calendar blocks", async () => {
    const next = await advance(store, ME, run.id);
    await approveCurrent(next);
    expect(await due(new Date("2027-06-01T00:00:00Z"))).toHaveLength(1);
  });
});
