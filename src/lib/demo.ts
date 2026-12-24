import type { Proposal } from "./planner";
import { addDays, toLocal, weekday } from "./time";

export const DEMO_INTENTION =
  "I'm overwhelmed. I have an interview next week, three important emails to answer, and a project to finish.";

/**
 * Hand-written stand-in for the model's answer, used only by the guided demo.
 * No Sarvam call is made. Everything after planning runs through the same engine as live mode.
 */
export function demoProposal(now: Date, timeZone: string): Proposal {
  const today = toLocal(now, timeZone).slice(0, 10);
  let interviewWeek = addDays(today, 1);
  while (weekday(interviewWeek) !== "Monday") interviewWeek = addDays(interviewWeek, 1);
  const tomorrow = addDays(today, 1);

  const unused = { title: "", to: "", subject: "", body: "", start_local: "", duration_minutes: 0, notes: "" };
  return {
    summary: "You are carrying an interview next week, three emails and an unfinished project.",
    tasks: [
      {
        title: "Protect time to prepare for the interview",
        intent: "Be ready for next week's interview",
        reason: "The interview is the one thing here you cannot redo, and it has no time reserved yet.",
        urgency: 4,
        impact: 5,
        effort_minutes: 2,
        deadline: interviewWeek,
        action: {
          ...unused,
          tool: "create_event",
          title: "Interview prep: three stories",
          start_local: `${tomorrow}T10:00`,
          duration_minutes: 45,
          notes:
            "1. Write three stories: a problem, what you did, the result.\n2. Say each one out loud once.\n3. Note two questions to ask them.",
        },
      },
      {
        title: "Answer the first important email",
        intent: "Clear the three emails that are waiting",
        reason: "A short, honest reply buys you time on all three emails.",
        urgency: 4,
        impact: 4,
        effort_minutes: 5,
        deadline: "",
        action: {
          ...unused,
          tool: "draft_reply",
          to: "",
          subject: "Re: your message",
          body: "Hi [recipient name],\n\nThank you for your message. I have read it and I want to give you a proper answer.\n\nYou will have my full reply by [day].\n\nBest,\n[your name]",
        },
      },
      {
        title: "Restart the project with one small step",
        intent: "Finish the project",
        reason: "Naming the next step makes the project easier to restart.",
        urgency: 3,
        impact: 4,
        effort_minutes: 25,
        deadline: "",
        action: {
          ...unused,
          tool: "create_task",
          title: "Open the project and list what is left, in ten lines or fewer",
          notes: "Stop when the list is written. Do not start fixing anything.",
        },
      },
    ],
  };
}
