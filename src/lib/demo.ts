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
        title: "Walk into the interview with a preparation sheet",
        intent: "Be ready for next week's interview",
        reason: "Preparing is easier when the page is not blank, so the first version is already written.",
        urgency: 3,
        impact: 5,
        effort_minutes: 6,
        deadline: interviewWeek,
        action: {
          ...unused,
          tool: "write_document",
          title: "Interview preparation sheet",
          body: "Three stories to have ready\n- A problem you solved: what was broken, what you did, what changed\n- A disagreement: what each side wanted, how it ended\n- A failure: what you missed, what you do differently now\n\nFor each story\n- Tell it in ninety seconds\n- Say \"I\" for what you did yourself\n- End on the result, with a number if you have one\n\nQuestions they are likely to ask\n- Why this job, and why now?\n- Which piece of work are you proudest of?\n- What would you do in your first month?\n\nQuestions to ask them\n- What would make the first six months a success?\n- What is the team struggling with today?\n\nThe evening before\n- Say each story out loud once, then stop",
        },
      },
      {
        title: "Restart the project with one small step",
        intent: "Finish the project",
        reason: "Ten minutes is enough to see what is really left, and seeing it makes it smaller.",
        urgency: 3,
        impact: 4,
        effort_minutes: 25,
        deadline: "",
        action: {
          ...unused,
          tool: "focus_sprint",
          title: "List what is left on the project, in ten lines or fewer",
          duration_minutes: 10,
          notes: "Open the project\nWrite one line for each thing left\nStop when the list is written",
        },
      },
    ],
  };
}
