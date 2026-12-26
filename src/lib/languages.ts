import type { Action } from "./domain";
import { describeLocal } from "./time";

/**
 * Everything PAPILLON needs to work in a language: who speaks, what the voice says around the
 * plan, and examples to try. A language is listed here only when the whole journey is ready for it.
 */
export const LANGUAGE_CODES = ["en-IN", "hi-IN"] as const;
export type LanguageCode = (typeof LANGUAGE_CODES)[number];

/** Used for runs saved before PAPILLON had more than one language. */
export const DEFAULT_LANGUAGE: LanguageCode = "en-IN";

export interface Language {
  /** English name, also used in prompts. */
  name: string;
  /** The name its speakers use. */
  label: string;
  /** Unicode name of its script. */
  script: "Latin" | "Devanagari" | "Bengali" | "Telugu" | "Tamil";
  /** Value for the HTML lang attribute. */
  html: string;
  /** A date and time the way people say it, for the voice. */
  when: (local: string) => string;
  /** How the model is told to write. */
  writing: string;
  /** A Bulbul v4 Flash voice made for this language. */
  speaker: string;
  /** Fixed sentences for the voice. The facts in them come from the run, never from the model's report. */
  say: {
    firstMove: (title: string, reason: string) => string;
    nextMove: (title: string, reason: string) => string;
    shallI: string;
    shallWeStart: string;
    sprintStarts: (title: string, minutes: number) => string;
    done: string;
    another: string;
    last: string;
    /** States only what the tool did. "Saved" is never spoken as "sent". Null reads the receipt, which is in English. */
    result: ((action: Action, when: string) => string) | null;
  };
  /** Why a block that did not happen comes back. */
  movedReason: string;
  /** Why a block is offered as a sprint when its time comes. */
  timeReason: string;
  /** What to answer when PAPILLON asks. */
  answers: string;
  examples: readonly (readonly [label: string, words: string])[];
}

/** "सोमवार, 28 दिसंबर को शाम 6 बजे". Intl writes "06:00 pm", which nobody says in Hindi. */
function hindiWhen(local: string): string {
  const date = new Intl.DateTimeFormat("hi-IN-u-nu-latn", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(`${local}:00Z`));
  const [hour, minute] = [Number(local.slice(11, 13)), local.slice(14, 16)];
  const part = hour < 4 || hour >= 20 ? "रात" : hour < 12 ? "सुबह" : hour < 16 ? "दोपहर" : "शाम";
  return `${date} को ${part} ${hour % 12 || 12}${minute === "00" ? "" : `:${minute}`} बजे`;
}

export const LANGUAGES: Record<LanguageCode, Language> = {
  "en-IN": {
    name: "English",
    label: "English",
    script: "Latin",
    html: "en",
    when: describeLocal,
    writing: "Write in English.",
    speaker: "aparna_en_companion",
    say: {
      firstMove: (title, reason) => `Your first move: ${title}. ${reason}`,
      nextMove: (title, reason) => `Your next move: ${title}. ${reason}`,
      shallI: "Shall I do it?",
      shallWeStart: "Shall we start?",
      sprintStarts: (title, minutes) =>
        `Your ${minutes} minutes start now. Only this: ${title}. I am here until you are done.`,
      done: "Done, and checked.",
      another: "Let us look at the next one.",
      last: "That was the last one.",
      result: null,
    },
    movedReason: "It did not happen last time. Same block, new day.",
    timeReason: "This is the time you set aside for it.",
    answers: "Say “yes, do it”, “not this one” or “make it 6 pm”",
    examples: [
      ["Interview and emails", "I'm overwhelmed. I have an interview next week, three important emails to answer, and a project to finish."],
      ["Rent problem", "The heating has been broken for a week and I keep putting off writing to my landlord. I'm Sam, flat 12."],
      ["Exam I can't start", "I have a statistics exam on Monday and I haven't opened the book. I don't even know where to begin."],
    ],
  },
  "hi-IN": {
    name: "Hindi",
    label: "हिन्दी",
    script: "Devanagari",
    html: "hi",
    when: hindiWhen,
    writing:
      "Write every text field in simple, spoken Hindi in Devanagari script, including title, reason, summary, notes, subject and body. Keep amounts, dates and reference numbers exactly as given, and leave the names of people and companies in the letters they came in: "Northlight Energy" stays "Northlight Energy", it is never translated. A letter or an email is in Hindi too, from the subject to the signature, even when a document from the user is in another language. Use another language only if the user asks for it.",
    speaker: "roopa_hi_companion",
    say: {
      firstMove: (title, reason) => `आपका पहला कदम: ${title}। ${reason}`,
      nextMove: (title, reason) => `आपका अगला कदम: ${title}। ${reason}`,
      shallI: "क्या मैं यह कर दूँ?",
      shallWeStart: "क्या हम शुरू करें?",
      sprintStarts: (title, minutes) =>
        `आपके ${minutes} मिनट अब शुरू होते हैं। बस इतना करना है: ${title}। काम पूरा होने तक मैं यहीं हूँ।`,
      done: "हो गया, और जाँच भी हो गई।",
      another: "चलिए, अगला कदम देखते हैं।",
      last: "यह आख़िरी कदम था।",
      result: (action, when) => {
        switch (action.tool) {
          case "create_event":
            return `कैलेंडर के लिए समय तय हो गया: ${action.title}। ${when}, ${action.durationMinutes} मिनट। कैलेंडर में जोड़ने के लिए फ़ाइल तैयार है।`;
          case "draft_reply":
            return `जवाब लिख दिया गया है: ${action.subject}। यह सेव है, लेकिन अभी भेजा नहीं गया है।`;
          case "write_document":
            return `दस्तावेज़ लिख दिया गया है: ${action.title}। पूरा लेख सेव है।`;
          case "focus_sprint":
            return `यह काम का सत्र पूरा हुआ: ${action.title}।`;
          case "create_task":
            return `काम सेव हो गया है: ${action.title}। यह आपकी सूची में है।`;
        }
      },
    },
    movedReason: "पिछली बार यह नहीं हो पाया। वही काम, नया दिन।",
    timeReason: "यह समय आपने इसी काम के लिए रखा था।",
    answers: "Say “हाँ, कर दो”, “यह नहीं” or “शाम छह बजे कर दो”",
    examples: [
      ["इंटरव्यू और ईमेल", "मैं बहुत परेशान हूँ। अगले हफ़्ते मेरा इंटरव्यू है, तीन ज़रूरी ईमेल का जवाब देना है और एक प्रोजेक्ट पूरा करना है।"],
      ["मकान मालिक को चिट्ठी", "एक हफ़्ते से गीज़र ख़राब है और मकान मालिक को लिखना रोज़ टल रहा है। मेरा नाम सैम है, फ़्लैट नंबर बारह।"],
      ["परीक्षा की तैयारी", "सोमवार को सांख्यिकी की परीक्षा है और अभी तक किताब भी नहीं खोली। समझ नहीं आ रहा कि कहाँ से शुरू करूँ।"],
    ],
  },
};

export const languageOf = (code: LanguageCode | null | undefined): Language => LANGUAGES[code ?? DEFAULT_LANGUAGE];

/** The first of the visitor's languages that PAPILLON knows. */
export function matchLanguage(preferred: readonly string[]): LanguageCode {
  for (const tag of preferred) {
    const base = tag.toLowerCase().split("-")[0];
    const match = LANGUAGE_CODES.find((code) => code.startsWith(`${base}-`));
    if (match) return match;
  }
  return DEFAULT_LANGUAGE;
}

/** Reads the language from a form. Anything unknown is a client bug, so it falls back instead of failing. */
export function readLanguage(value: unknown): LanguageCode {
  return LANGUAGE_CODES.find((code) => code === value) ?? DEFAULT_LANGUAGE;
}

/** Whether a text is in the script of the language. Names and addresses may stay in Latin letters. */
export function isWrittenIn(language: LanguageCode, text: string): boolean {
  const { script } = LANGUAGES[language];
  // Names from a bill stay in Latin letters. A real Tamil plan was refused for naming the sender twice.
  const own = script === "Latin" ? text : text.replace(/\p{Lu}[\p{Script=Latin}\d]*/gu, "");
  const letters = own.match(/\p{L}/gu) ?? [];
  const native = letters.filter((letter) => usesScript(language, letter)).length;
  return native > 0 && native >= 0.6 * letters.length;
}

/** Whether a text has at least one letter of the language, for short lines made mostly of names and numbers. */
export const usesScript = (language: LanguageCode, text: string): boolean =>
  new RegExp(`\\p{Script=${LANGUAGES[language].script}}`, "u").test(text);
