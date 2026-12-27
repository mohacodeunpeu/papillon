import type { Proposal, RawAction } from "./planner";

/**
 * Finds numbers the model wrote that the user never gave. In a real run it copied account 5520-118
 * as 5520-112, and the letter looked perfect. The model writes, code compares, the user confirms.
 */

/** In any script. Text in square brackets is already a blank, so it is matched whole and left alone. */
const BLANK_ADDRESS_OR_NUMBER =
  /\[[^\]]*\]|[^\s<>()[\],;:"]+@[^\s<>()[\],;:"]+\.\p{L}{2,}|\p{Nd}(?:[\p{Nd}.,:/-]*\p{Nd})?/gu;
/** "4 January 2027" and "January 4, 2027", with the month in any language. */
const DATES = [
  /(?<!\d)(\d{1,2})(?:st|nd|rd|th)?[\s,]+[\p{L}\p{M}]{2,12}[\s,]+(\d{4})(?!\d)/gu,
  /[\p{L}\p{M}]{2,12}\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})(?!\d)/gu,
];
const FIELDS = ["title", "subject", "body", "notes"] as const;

/** Devanagari, Bengali, Telugu, Tamil and their neighbours all start their zero at ...66 or ...E6. */
const plainDigits = (text: string) =>
  text.replace(/(?=[\u0900-\u0D7F])\p{Nd}/gu, (digit) => String((digit.charCodeAt(0) & 0x7f) - 0x66));

const groups = (number: string) => (number.match(/\d+/g) ?? []).map((group) => group.replace(/^0+(?=\d)/, ""));
const joined = (number: string) => number.replace(/\D/g, "");

const NUMERIC_DATE = /^(?:\d{4}([-/.])\d{1,2}\1\d{1,2}|\d{1,2}([-/.])\d{1,2}\2\d{4})$/;

/** The days a numeric date can mean. 04/01/2027 is the 4th or the 1st, 2027-01-04 only the 4th. */
function readDate(number: string): { days: string[]; year: string } | null {
  if (!NUMERIC_DATE.test(number)) return null;
  const [first, second, third] = groups(number) as [string, string, string];
  return first.length === 4 ? { days: [third], year: first } : { days: [first, second], year: third };
}

/**
 * Returns a test for a year that contradicts the source: "4 January 2026" when it says 4 January 2027.
 * Seen in real runs in English and Bengali, where every single number was on the bill.
 */
function wrongYear(source: string): (days: string[], year: string) => boolean {
  const written = DATES.flatMap((date) => [...source.matchAll(date)].map(([, day, year]) => ({ days: groups(day!), year: year! })));
  const numeric = (source.match(/\d(?:[\d/.-]*\d)?/g) ?? []).map(readDate).filter((date) => date !== null);
  const years = new Map<string, Set<string>>();
  for (const { days, year } of [...written, ...numeric]) {
    for (const day of days) years.set(day, (years.get(day) ?? new Set()).add(year));
  }
  return (days, year) => {
    const known = days.flatMap((day) => [...(years.get(day) ?? [])]);
    return known.length > 0 && !known.includes(year);
  };
}

/** Returns a test for what is neither in the source nor a plain time, date or small count. */
function strangerTo(source: string, now: Date): (written: string, before: string) => boolean {
  const plain = plainDigits(source);
  const contradicts = wrongYear(plain);
  const numbers = plain.match(/\d(?:[\d.,:/-]*\d)?/g) ?? [];
  const year = now.getUTCFullYear();
  const known = new Set([...numbers.flatMap(groups), ...numbers.map(joined), "100", `${year}`, `${year + 1}`]);
  return (written, before) => {
    if (written.includes("@")) return !source.toLowerCase().includes(written.toLowerCase());
    const number = plainDigits(written);
    if (/^\d{4}$/.test(number)) {
      const dates = DATES.flatMap((date) => [...`${plainDigits(before).slice(-24)}${number}`.matchAll(date)]);
      if (dates.some(([, day]) => contradicts(groups(day!), number))) return true;
    }
    if (joined(number).length < 3 || known.has(joined(number))) return false;
    if (/^\d{1,2}:\d{2}$/.test(number)) return false;
    const parts = groups(number);
    // A date in another notation: only its year has to be one the user or the calendar knows.
    const date = readDate(number);
    return date ? !known.has(date.year) || contradicts(date.days, date.year) : !parts.every((part) => known.has(part));
  };
}

const replaceStrangers = (text: string, isStranger: ReturnType<typeof strangerTo>, write: (stranger: string) => string) =>
  text.replace(BLANK_ADDRESS_OR_NUMBER, (match, offset: number) =>
    !match.startsWith("[") && isStranger(match, text.slice(0, offset)) ? write(match) : match,
  );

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

/** Dates, years, times and amounts are not references: a letter can lose one of them and still be understood. */
const isReference = (number: string) =>
  joined(number).length >= 4 && !/[.,:]/.test(number) && !/^(?:19|20)\d{2}$/.test(number) && !NUMERIC_DATE.test(number);

/**
 * A reference that an edit took out of the whole action. In a real run in Telugu a shorter subject gave
 * the bill number instead of the account number, which was then nowhere in the letter.
 */
export function lostReference(before: RawAction, after: RawAction): string | undefined {
  const numbers = (action: RawAction) => FIELDS.flatMap((field) => plainDigits(action[field]).match(/\d(?:[\d.,:/-]*\d)?/g) ?? []);
  const left = new Set(numbers(after).map(joined));
  return numbers(before).filter(isReference).find((number) => !left.has(joined(number)));
}

/** "4 January …" is a date whose year was refused. The day and the month are enough to read aloud. */
const REFUSED_YEAR = /((?<!\d)\d{1,2}(?:st|nd|rd|th)?\s+[\p{L}\p{M}]{2,12}|[\p{L}\p{M}]{2,12}\s+\d{1,2}(?:st|nd|rd|th)?),?\s+…/gu;

/** The same check on a whole plan. The lines read aloud have no blanks, so a strange number leaves them. */
export function checkPlanFacts(plan: Proposal, source: string, now: Date): { plan: Proposal; strangers: string[] } {
  const isStranger = strangerTo(source, now);
  const strangers: string[] = [];
  const line = (text: string) =>
    replaceStrangers(text, isStranger, (number) => {
      strangers.push(number);
      return "…";
    }).replace(REFUSED_YEAR, "$1");
  const tasks = plan.tasks.map((task) => {
    const checked = checkFacts(task.action, source, now);
    strangers.push(...checked.strangers);
    return { ...task, title: line(task.title), intent: line(task.intent), reason: line(task.reason), action: checked.action };
  });
  return { plan: { ...plan, summary: line(plan.summary), tasks }, strangers: [...new Set(strangers)] };
}

/** Who a letter greets, when that is also who signs it. A real run wrote "Dear Sam Rivers" to the company, from Sam Rivers. */
export function greetsItsSender({ tool, body }: RawAction): string | null {
  const lines = body.split("\n").map((line) => line.trim()).filter(Boolean);
  const [greeting, signature] = [lines[0], lines.at(-1)?.replace(/[.,]$/, "")];
  if (tool !== "draft_reply" || lines.length < 3 || !greeting || !signature || !/^\p{L}{2}/u.test(signature)) return null;
  const isGreeting = /[,:!]$/.test(greeting) && greeting.length <= signature.length + 20;
  return isGreeting && greeting.includes(signature) ? signature : null;
}

/**
 * A question in a letter that the document asks the user. A bill said "Can you not pay everything at once?",
 * and the letter asked the company the same thing.
 */
export function copiedQuestion({ tool, body }: RawAction, source: string): string | null {
  if (tool !== "draft_reply") return null;
  const plain = (text: string) => text.replace(/\s+/g, " ").trim().toLowerCase();
  const questions = body.match(/[^.?!\n]+\?/g) ?? [];
  // A short one, such as "Is that OK?", can be in both by chance.
  return questions.map((question) => question.trim()).find((question) => question.length >= 20 && plain(source).includes(plain(question))) ?? null;
}

/** "Not received" and "has not arrived", as people write it in the six languages. */
const NOT_RECEIVED = [
  /\b(?:not|never|\w+n['’]t)\b[^.?!\n]{0,20}\b(?:receive|received|arrived|reached)\b/i,
  /नहीं\s+(?:मिल|पहु|आई|आय)|प्राप्त\s+नहीं|अभी\s+तक\s+(?:मिल|प्राप्त)/u,
  /(?:मिळाल|पोहोचल|आल)\S*\s+नाही|प्राप्त\s+(?:झाल\S*\s+)?नाही/u,
  /পাইনি|পাননি|আসেনি|পৌঁছা\S*নি|পাও\S*\s+যা\S*নি/u,
  /అందలేదు|రాలేదు|చేరలేదు|అందుకోలేదు/u,
  /கிடைக்கவில்லை|வரவில்லை|பெறவில்லை|சேரவில்லை/u,
];
const saysNotReceived = (text: string) => NOT_RECEIVED.some((pattern) => pattern.test(text));

/**
 * Whether a letter passes on the sender's own news. A bill said "we have not received your payment", and in
 * real runs the letter told the company, in Hindi and Telugu, that the user had not received the bill or the
 * payment. Something the user said themselves may of course be in their letter.
 */
export const passesOnNews = ({ tool, body }: Pick<RawAction, "tool" | "body">, document: string, ownWords: string): boolean =>
  tool === "draft_reply" && saysNotReceived(body) && saysNotReceived(document) && !saysNotReceived(ownWords);

/**
 * Takes that sentence out of the letter. Asking the model for another letter was not enough: in a real run
 * in Telugu the second one said the same. The letter stays as it is when the sentence is all it says, or
 * when it is the only place with a reference.
 */
export function dropNews<T extends RawAction>(action: T, document: string, ownWords: string): T {
  if (!passesOnNews(action, document, ownWords)) return action;
  const lines = action.body.split("\n").map((line) =>
    line
      .split(/(?<=[.?!।])\s+/)
      .filter((sentence) => !saysNotReceived(sentence))
      .join(" "),
  );
  const shorter = { ...action, body: lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() };
  return /\p{L}/u.test(shorter.body) && !lostReference(action, shorter) ? shorter : action;
}
