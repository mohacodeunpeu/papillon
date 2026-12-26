import { describe, expect, it } from "vitest";
import { findBlanks, RUN_STATES } from "@/lib/domain";
import { demoProposal } from "@/lib/demo";
import { buildIcs, parseIcs } from "@/lib/ics";
import {
  ACTION_JSON_SCHEMAS,
  buildPlan,
  exampleAnswer,
  forgottenWorries,
  parseAction,
  type Proposal,
  proposalSchema,
  rawActionSchema,
} from "@/lib/planner";
import { priorityScore } from "@/lib/priority";
import { canTransition } from "@/lib/state-machine";
import { fromLocal, toLocal } from "@/lib/time";

const NOW = new Date("2026-12-26T09:00:00Z");
const PARIS = "Europe/Paris";

describe("time zones", () => {
  it.each([
    ["2026-12-27T10:00", PARIS, "2026-12-27T09:00:00.000Z"],
    ["2026-07-01T10:00", PARIS, "2026-07-01T08:00:00.000Z"],
    ["2026-12-27T10:00", "Asia/Kolkata", "2026-12-27T04:30:00.000Z"],
    ["2026-12-27T00:00", "Pacific/Auckland", "2026-12-26T11:00:00.000Z"],
    ["2027-03-28T03:30", PARIS, "2027-03-28T01:30:00.000Z"],
  ])("converts %s in %s", (local, zone, expected) => {
    const date = fromLocal(local, zone);
    expect(date?.toISOString()).toBe(expected);
    expect(toLocal(date!, zone)).toBe(local);
  });

  it("rejects a time skipped by daylight saving and an impossible date", () => {
    expect(fromLocal("2027-03-28T02:30", PARIS)).toBeNull();
    expect(fromLocal("2027-02-30T10:00", PARIS)).toBeNull();
    expect(fromLocal("2027-13-01T10:00", PARIS)).toBeNull();
  });
});

describe("calendar files", () => {
  const event = {
    uid: "u@papillon",
    title: "Prep; stories, \\ and नमस्ते ".repeat(6).trim(),
    notes: "1. One\n2. Two, three; four",
    start: new Date("2026-12-27T09:00:00Z"),
    end: new Date("2026-12-27T09:45:00Z"),
  };

  it("round-trips special characters and folds long lines at 75 octets", () => {
    const ics = buildIcs({ ...event, stamp: NOW });
    expect(parseIcs(ics)).toEqual(event);
    for (const line of ics.split("\r\n")) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
  });

  it("does not let a title inject another property", () => {
    const ics = buildIcs({ ...event, title: "x\r\nATTENDEE:mailto:a@example.com", stamp: NOW });
    expect(ics).not.toMatch(/^ATTENDEE/m);
  });

  it("refuses a damaged file", () => {
    expect(parseIcs("BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n")).toBeNull();
  });
});

describe("priority", () => {
  const base = { urgency: 3, impact: 3, effortMinutes: 30, deadline: null, waitsForUser: false };
  const today = "2026-12-26";

  it("favours impact, near deadlines, low effort and readiness", () => {
    const score = priorityScore(base, today);
    expect(priorityScore({ ...base, impact: 5 }, today)).toBeGreaterThan(score);
    expect(priorityScore({ ...base, deadline: "2026-12-27" }, today)).toBeGreaterThan(score);
    expect(priorityScore({ ...base, effortMinutes: 120 }, today)).toBeLessThan(score);
    expect(priorityScore({ ...base, waitsForUser: true }, today)).toBeLessThan(score);
  });
});

describe("state machine", () => {
  it("only reaches EXECUTE through APPROVAL", () => {
    expect(RUN_STATES.filter((state) => canTransition(state, "EXECUTE"))).toEqual(["APPROVAL"]);
    expect(RUN_STATES.filter((state) => canTransition(state, "REPORT"))).toEqual(["VERIFY"]);
  });
});

describe("planning", () => {
  it("offers the interview block first in the demo", () => {
    const plan = buildPlan(proposalSchema.parse(demoProposal(NOW, PARIS)), NOW, PARIS);
    expect(plan.downgraded).toEqual([]);
    expect(plan.tasks.map((task) => task.action.tool)).toEqual([
      "create_event",
      "write_document",
      "draft_reply",
      "focus_sprint",
    ]);
    expect(plan.tasks.every((task) => task.approvalRequired)).toBe(true);
  });

  it("refuses a title without a single word", () => {
    const proposal = demoProposal(NOW, PARIS);
    const silent = { ...proposal, tasks: [{ ...proposal.tasks[0]!, title: "..." }] };
    expect(proposalSchema.safeParse(silent).success).toBe(false);
    expect(proposalSchema.safeParse(proposal).success).toBe(true);
  });

  it("ranks work PAPILLON can finish above a plain to-do", () => {
    const [event, reply] = demoProposal(NOW, PARIS).tasks;
    const same = { urgency: 3, impact: 3, effort_minutes: 10, deadline: "" };
    const todo = { ...reply!, ...same, title: "A to-do", action: { ...reply!.action, tool: "create_task" as const, title: "x" } };
    const plan = buildPlan({ summary: "x", tasks: [todo, { ...event!, ...same }] }, NOW, PARIS);
    expect(plan.tasks.map((task) => task.action.tool)).toEqual(["create_event", "create_task"]);
  });

  describe("one task per worry", () => {
    const [event, reply] = demoProposal(NOW, PARIS).tasks as [Proposal["tasks"][number], Proposal["tasks"][number]];
    const todo = { ...event, action: { ...event.action, tool: "create_task" as const } };
    const kept = (worries: string[] | undefined, ...tasks: Proposal["tasks"]) =>
      buildPlan({ summary: "x", worries, tasks }, NOW, PARIS)
        .tasks.map(({ action }) => action.tool)
        .sort();
    const about = (worry: number | undefined, task: typeof event) => ({ ...task, worry });

    it("keeps the letter, wherever the model put it", () => {
      expect(kept(["The bill"], about(1, event), about(1, reply), about(1, todo))).toEqual(["draft_reply"]);
    });

    it("keeps the first of two equal tasks, and a to-do only when there is nothing better", () => {
      const second = { ...event, title: "Second" };
      const plan = buildPlan({ summary: "x", worries: ["Exam"], tasks: [about(1, todo), about(1, event), about(1, second)] }, NOW, PARIS);
      expect(plan.tasks.map(({ title }) => title)).toEqual([event.title]);
      expect(plan.tasks[0]!.action.tool).toBe("create_event");
    });

    it("keeps one task for each worry", () => {
      expect(kept(["Bill", "Exam"], about(2, event), about(1, reply), about(2, todo))).toEqual(["create_event", "draft_reply"]);
    });

    it.each([
      ["a worry has no task", ["Bill", "Exam"], [1, 1]],
      ["there is no list", undefined, [1, 1]],
    ] as [string, string[] | undefined, (number | undefined)[]][])("drops nothing when %s", (_, worries, [first, second]) => {
      expect(kept(worries, about(first, event), about(second, reply))).toHaveLength(2);
    });

    it("leaves out a task beyond the list", () => {
      expect(kept(["The bill"], about(1, reply), about(2, event), about(undefined, todo))).toEqual(["draft_reply"]);
    });

    it("sees one worry that was listed twice by the title of its tasks", () => {
      const same = { ...todo, title: event.title.toUpperCase() };
      expect(kept(["Thesis", "The introduction"], about(1, same), about(2, event))).toEqual(["create_event"]);
    });

    it("names a worry that was forgotten", () => {
      const tasks = [about(1, reply), about(2, event)];
      expect(forgottenWorries({ summary: "x", worries: ["Emails", "Interview", "The project"], tasks })).toEqual([
        expect.stringContaining("No task has the number of: The project."),
      ]);
      expect(forgottenWorries({ summary: "x", worries: ["Emails"], tasks })).toEqual([]);
      expect(forgottenWorries({ summary: "x", tasks })).toEqual([]);
    });

    it("still leaves out a task that sends the letter of another one", () => {
      const letter = { ...reply, action: { ...reply.action, to: "help@northlight.example" } };
      const sends = { ...event, action: { ...event.action, notes: "- पत्र उघडा\n- Help@northlight.example ला पाठवा" } };
      expect(kept(["The bill", "Sending it"], about(2, sends), about(1, letter))).toEqual(["draft_reply"]);
      expect(kept(["The bill", "The interview"], about(2, event), about(1, letter))).toHaveLength(2);
    });
  });

  it("shows the model an example that passes every check", () => {
    const plan = buildPlan(proposalSchema.parse(exampleAnswer(NOW, PARIS)), NOW, PARIS);
    expect(plan.downgraded).toEqual([]);
    expect(plan.tasks.map((task) => task.action.tool).sort()).toEqual(["create_event", "draft_reply"]);
  });

  it("asks the model only for the fields its tool uses", () => {
    for (const [tool, schema] of Object.entries(ACTION_JSON_SCHEMAS)) {
      const fields = Object.keys(schema.properties as object);
      expect(schema.required).toEqual(fields);
      const filled = Object.fromEntries(
        fields.map((field) => [field, { tool, start_local: "2027-01-04T10:00", duration_minutes: 10 }[field] ?? "x"]),
      );
      expect(parseAction(rawActionSchema.parse(filled), "", NOW, PARIS)).toMatchObject({ tool });
    }
  });

  it("turns an unusable event into a plain task and drops a past deadline", () => {
    const proposal: Proposal = demoProposal(NOW, PARIS);
    const first = proposal.tasks[0]!;
    first.action.start_local = "2020-01-01T10:00";
    first.deadline = "2020-01-01";
    const plan = buildPlan({ ...proposal, tasks: [first] }, NOW, PARIS);
    expect(plan.downgraded).toEqual(["create_event: Pick a start time in the future."]);
    expect(plan.tasks[0]).toMatchObject({ deadline: null, action: { tool: "create_task" } });
  });

  it("finds blanks", () => {
    expect(
      findBlanks({ tool: "draft_reply", to: "", subject: "Hi", body: "Hi [name], see [name] on [day]" }),
    ).toEqual(["[name]", "[day]"]);
  });
});
