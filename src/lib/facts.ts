import type { Proposal, RawAction } from "./planner";

/**
 * Finds numbers the model wrote that the user never gave. In a real run it copied account 5520-118
 * as 5520-112, and the letter looked perfect. The model writes, code compares, the user confirms.
 */

/** In any script. Text in square brackets is already a blank, so it is matched whole and left alone. */
const BLANK_OR_NUMBER = /\[[^\]]*\]|\p{Nd}(?:[\p{Nd}.,:/-]*\p{Nd})?/gu;
const FIELDS = ["title", "subject", "body", "notes"] as const;

/** Devanagari, Bengali, Telugu, Tamil and their neighbours all start their zero at ...66 or ...E6. */
const plainDigits = (text: string) =>
  text.replace(/(?=[\u0900-\u0D7F])\p{Nd}/gu, (digit) => String((digit.charCodeAt(0) & 0x7f) - 0x66));

const groups = (number: string) => (number.match(/\d+/g) ?? []).map((group) => group.replace(/^0+(?=\d)/, ""));
const joined = (number: string) => number.replace(/\D/g, "");

/** Returns a test for numbers that are neither in the source nor a plain time, date or small count. */
function strangerTo(source: string, now: Date): (number: string) => boolean {
  const numbers = plainDigits(source).match(/\d(?:[\d.,:/-]*\d)?/g) ?? [];
  const year = now.getUTCFullYear();
  const known = new Set([...numbers.flatMap(groups), ...numbers.map(joined), "100", `${year}`, `${year + 1}`]);
  return (written) => {
    const number = plainDigits(written);
    if (joined(number).length < 3 || known.has(joined(number))) return false;
    if (/^\d{1,2}:\d{2}$/.test(number)) return false;
    const parts = groups(number);
    // A date in another notation: only its year has to be one the user or the calendar knows.
    const date = /^(?:\d{4}([-/.])\d{1,2}\1\d{1,2}|\d{1,2}([-/.])\d{1,2}\2\d{4})$/.test(number);
    return !(date ? parts.filter((part) => part.length === 4) : parts).every((part) => known.has(part));
  };
}

const replaceStrangers = (text: string, isStranger: (number: string) => boolean, write: (number: string) => string) =>
  text.replace(BLANK_OR_NUMBER, (match) => (!match.startsWith("[") && isStranger(match) ? write(match) : match));

/** An address the user never gave is removed. A number they never gave becomes a blank they must fill in. */
export function checkFacts(action: RawAction, source: string, now: Date): { action: RawAction; strangers: string[] } {
  const isStranger = strangerTo(source, now);
  const strangers: string[] = [];
  const checked = { ...action };
  for (const field of FIELDS) {
    checked[field] = replaceStrangers(action[field], isStranger, (number) => {
      strangers.push(number);
      return `[${number} ?]`;
    });
  }
  if (action.to.includes("@") && !source.toLowerCase().includes(action.to.trim().toLowerCase())) {
    strangers.push(action.to);
    checked.to = "";
  }
  return { action: checked, strangers };
}

/** The same check on a whole plan. The lines read aloud have no blanks, so a strange number leaves them. */
export function checkPlanFacts(plan: Proposal, source: string, now: Date): { plan: Proposal; strangers: string[] } {
  const isStranger = strangerTo(source, now);
  const strangers: string[] = [];
  const line = (text: string) =>
    replaceStrangers(text, isStranger, (number) => {
      strangers.push(number);
      return "…";
    });
  const tasks = plan.tasks.map((task) => {
    const checked = checkFacts(task.action, source, now);
    strangers.push(...checked.strangers);
    return { ...task, title: line(task.title), intent: line(task.intent), reason: line(task.reason), action: checked.action };
  });
  return { plan: { ...plan, summary: line(plan.summary), tasks }, strangers: [...new Set(strangers)] };
}
