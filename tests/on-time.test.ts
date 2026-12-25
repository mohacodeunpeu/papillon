import { beforeEach, describe, expect, it } from "vitest";
import { demoProposal } from "@/lib/demo";
import type { Run } from "@/lib/domain";
import { abandonSprint, approve, begin, finishSprint, letGo, openWork, startRun } from "@/lib/engine/engine";
import { googleCalendarUrl } from "@/lib/handoff";
import { parseIcs } from "@/lib/ics";
import { siteOf } from "@/lib/server/http";
import { SqliteStore } from "@/lib/server/sqlite-store";

const ME = "session-a";
const ZONE = "Europe/Paris";
const SITE = "https://papillon.example/";
const NOW = new Date("2026-12-26T09:00:00Z");
// The demo block runs on 27 December from 10:00 to 10:45 in Paris.
const at = (time: string) => new Date(`2026-12-27T${time}:00Z`);

let store: SqliteStore;
let plan: Run;
let taskId: string;

const work = async (when: Date) => openWork(await store.listRuns(ME), when);
const start = (when: Date) => begin({ store, sessionId: ME, runId: plan.id, taskId, now: () => when });
const sprintFrom = async (run: Run, when: Date) =>
  approve({ store, sessionId: ME, runId: run.id, taskId: run.currentTaskId!, action: run.tasks[0]!.action, now: () => when });

beforeEach(async () => {
  store = new SqliteStore(":memory:");
  const offered = await startRun({
    store,
    sessionId: ME,
    mode: "live",
    reading: "test",
    intention: "I have an interview",
    timeZone: ZONE,
    propose: async (now) => demoProposal(now, ZONE),
    now: () => NOW,
  });
  taskId = offered.currentTaskId!;
  const action = offered.tasks.find((task) => task.id === taskId)!.action;
  plan = await approve({ store, sessionId: ME, runId: offered.id, taskId, action, site: SITE, now: () => NOW });
});

describe("the calendar entry leads back", () => {
  it("carries the address, proves it, and rings at the start", async () => {
    const { evidence } = plan.receipts[0]!;
    expect(evidence.checks.map((check) => check.label)).toContain("Leads back here when it is time");
    const { content } = (await store.getArtifact(ME, evidence.artifactId))!;
    expect(content).toContain(`URL:${SITE}`);
    expect(content).toContain("TRIGGER:PT0S");
    const event = parseIcs(content)!;
    // The notes stay exactly as approved. Only the link to Google Calendar adds the address below them.
    expect(event.notes).not.toContain(SITE);
    expect(new URL(googleCalendarUrl(event)).searchParams.get("details")).toBe(`${event.notes}\n\nStart it here: ${SITE}`);
  });

  it("uses the address the visitor sees", () => {
    const request = (headers: Record<string, string>) => new Request("http://10.0.0.1:3000/api/x", { headers });
    expect(siteOf(request({ host: "papillon.example", "x-forwarded-proto": "https" }))).toBe(SITE);
    expect(siteOf(request({ host: "localhost:3000" }))).toBe("http://localhost:3000/");
  });
});

describe("when the time comes", () => {
  it("announces the blocks of the next day and drops them once they are over", async () => {
    expect((await work(new Date("2026-12-26T08:59:00Z"))).soon).toEqual([]);
    expect((await work(at("09:10"))).soon).toEqual([
      {
        runId: plan.id,
        taskId,
        mode: "live",
        language: "en-IN",
        title: "Interview prep: three stories",
        startsAt: "2026-12-27T09:00:00.000Z",
        endsAt: "2026-12-27T09:45:00.000Z",
        minutes: 45,
      },
    ]);
    const over = await work(at("09:45"));
    expect(over.soon).toEqual([]);
    expect(over.due).toHaveLength(1);
  });

  it("offers the approved work as a sprint for the time that is left, and waits for a yes", async () => {
    const offered = await start(at("09:20"));
    expect(offered.state).toBe("APPROVAL");
    expect(offered.from).toEqual({ runId: plan.id, taskId });
    expect(offered.tasks).toHaveLength(1);
    expect(offered.tasks[0]!.action).toMatchObject({
      tool: "focus_sprint",
      title: "Interview prep: three stories",
      durationMinutes: 25,
    });
  });

  it("gives the whole block to someone who starts early", async () => {
    expect((await start(at("08:30"))).tasks[0]!.action).toMatchObject({ durationMinutes: 45 });
  });

  it.each([
    ["too early", "08:29"],
    ["too late", "09:45"],
  ])("refuses to start %s", async (_, time) => {
    await expect(start(at(time))).rejects.toMatchObject({ httpStatus: 409 });
  });

  it("does not start twice, and asks nothing about a block that is being worked on", async () => {
    const first = await start(at("09:00"));
    expect((await start(at("09:01"))).id).toBe(first.id);
    await sprintFrom(first, at("09:01"));
    expect((await work(at("09:10"))).soon).toEqual([]);
    expect((await work(at("09:50"))).due).toEqual([]);
  });

  it("closes the block with the sprint's receipt", async () => {
    const sprint = await sprintFrom(await start(at("09:00")), at("09:00"));
    const done = await finishSprint({ store, sessionId: ME, runId: sprint.id, outcome: "Two stories", now: () => at("09:40") });
    expect(done.receipts).toHaveLength(1);
    const original = (await store.getRun(ME, plan.id))!.run;
    expect(original.receipts[0]!.followUp).toEqual({ answer: "happened", at: at("09:40").toISOString() });
    expect((await work(at("09:50"))).due).toEqual([]);
    await expect(start(at("09:41"))).rejects.toMatchObject({ httpStatus: 409 });
  });

  it("asks again when the sprint was stopped and let go", async () => {
    const sprint = await sprintFrom(await start(at("09:00")), at("09:00"));
    await abandonSprint(store, ME, sprint.id);
    expect((await work(at("09:10"))).held).toHaveLength(2);
    await letGo(store, ME, sprint.id);
    expect((await work(at("09:10"))).soon).toHaveLength(1);
    expect((await work(at("09:50"))).due).toHaveLength(1);
  });

  it("belongs to one visitor", async () => {
    await expect(begin({ store, sessionId: "other", runId: plan.id, taskId, now: () => at("09:00") })).rejects.toMatchObject({
      httpStatus: 404,
    });
  });
});
