import type { Action } from "./domain";
import { describeLocal } from "./time";

/**
 * Everything PAPILLON needs to work in a language: who speaks, what the voice says around the
 * plan, and examples to try. A language is listed here only when the whole journey is ready for it.
 */
export const LANGUAGE_CODES = ["en-IN", "hi-IN", "bn-IN", "mr-IN", "te-IN", "ta-IN"] as const;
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

type PartOfDay = "night" | "morning" | "afternoon" | "evening";

/**
 * A time the way people say it, such as "सोमवार, 28 दिसंबर को शाम 6 बजे". Intl writes "06:00 pm",
 * which nobody says in an Indian language, so only the date comes from it.
 */
function spokenWhen(
  code: LanguageCode,
  parts: Record<PartOfDay, string>,
  say: (date: string, part: string, hour: number, minute: number) => string,
): (local: string) => string {
  return (local) => {
    const format = new Intl.DateTimeFormat(`${code}-u-nu-latn`, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
    const found = Object.fromEntries(format.formatToParts(new Date(`${local}:00Z`)).map(({ type, value }) => [type, value]));
    const [hour, minute] = [Number(local.slice(11, 13)), Number(local.slice(14, 16))];
    const part = hour < 4 || hour >= 20 ? "night" : hour < 12 ? "morning" : hour < 16 ? "afternoon" : "evening";
    return say(`${found.weekday}, ${found.day} ${found.month}`, parts[part], hour % 12 || 12, minute);
  };
}

/** "6", or "6:30". */
const clock = (hour: number, minute: number) => (minute ? `${hour}:${String(minute).padStart(2, "0")}` : String(hour));

const writeIn = (language: string, script: string) =>
  `Write every text field in simple, spoken ${language} in ${script} script, including title, reason, summary, notes, subject and body. Keep amounts, dates and reference numbers exactly as given, and leave the names of people and companies in the letters they came in. A name is never translated, even when it is made of ordinary words. A letter or an email is in ${language} too, from the subject to the signature, even when a document from the user is in another language. Use another language only if the user asks for it.`;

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
    when: spokenWhen(
      "hi-IN",
      { night: "रात", morning: "सुबह", afternoon: "दोपहर", evening: "शाम" },
      (date, part, hour, minute) => `${date} को ${part} ${clock(hour, minute)} बजे`,
    ),
    writing: writeIn("Hindi", "Devanagari"),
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
  "bn-IN": {
    name: "Bengali",
    label: "বাংলা",
    script: "Bengali",
    html: "bn",
    when: spokenWhen(
      "bn-IN",
      { night: "রাত", morning: "সকাল", afternoon: "দুপুর", evening: "সন্ধ্যা" },
      (date, part, hour, minute) => `${date} ${part} ${hour}${minute ? `টা ${minute} মিনিটে` : "টায়"}`,
    ),
    writing: writeIn("Bengali", "Bengali"),
    speaker: "roopa_bn_conversational",
    say: {
      firstMove: (title, reason) => `আপনার প্রথম পদক্ষেপ: ${title}। ${reason}`,
      nextMove: (title, reason) => `আপনার পরের পদক্ষেপ: ${title}। ${reason}`,
      shallI: "আমি কি এটা করে দেব?",
      shallWeStart: "আমরা কি শুরু করব?",
      sprintStarts: (title, minutes) =>
        `আপনার ${minutes} মিনিট এখন শুরু হচ্ছে। শুধু এটুকু: ${title}। কাজ শেষ না হওয়া পর্যন্ত আমি আছি।`,
      done: "হয়ে গেছে, আর যাচাইও করা হয়েছে।",
      another: "চলুন, পরেরটা দেখি।",
      last: "এটাই ছিল শেষ পদক্ষেপ।",
      result: (action, when) => {
        switch (action.tool) {
          case "create_event":
            return `ক্যালেন্ডারের জন্য সময় ঠিক হয়েছে: ${action.title}। ${when}, ${action.durationMinutes} মিনিট। ক্যালেন্ডারে যোগ করার ফাইল তৈরি আছে।`;
          case "draft_reply":
            return `উত্তর লেখা হয়েছে: ${action.subject}। এটা সেভ করা আছে, কিন্তু এখনও পাঠানো হয়নি।`;
          case "write_document":
            return `লেখাটা তৈরি হয়েছে: ${action.title}। পুরো লেখা সেভ করা আছে।`;
          case "focus_sprint":
            return `কাজের এই পর্ব শেষ হয়েছে: ${action.title}।`;
          case "create_task":
            return `কাজটা সেভ হয়েছে: ${action.title}। এটা আপনার তালিকায় আছে।`;
        }
      },
    },
    movedReason: "গতবার এটা হয়নি। একই কাজ, নতুন দিন।",
    timeReason: "এই সময়টা আপনি এই কাজের জন্যই রেখেছিলেন।",
    answers: "Say “হ্যাঁ, করে দাও”, “এটা না” or “সন্ধ্যা ছটায় করো”",
    examples: [
      ["ইন্টারভিউ আর ইমেল", "খুব চাপে আছি। সামনের সপ্তাহে আমার ইন্টারভিউ, তিনটে জরুরি ইমেলের উত্তর দিতে হবে, আর একটা প্রজেক্ট শেষ করতে হবে।"],
      ["বাড়িওয়ালাকে চিঠি", "এক সপ্তাহ ধরে গিজার খারাপ, আর বাড়িওয়ালাকে লেখা রোজ পিছিয়ে যাচ্ছে। আমার নাম স্যাম, ফ্ল্যাট নম্বর বারো।"],
      ["পরীক্ষার পড়া", "সোমবার পরিসংখ্যানের পরীক্ষা, এখনও বইটাই খুলিনি। কোথা থেকে শুরু করব বুঝতে পারছি না।"],
    ],
  },
  "mr-IN": {
    name: "Marathi",
    label: "मराठी",
    script: "Devanagari",
    html: "mr",
    when: spokenWhen(
      "mr-IN",
      { night: "रात्री", morning: "सकाळी", afternoon: "दुपारी", evening: "संध्याकाळी" },
      (date, part, hour, minute) => `${date} रोजी ${part} ${hour} ${minute ? `वाजून ${minute} मिनिटांनी` : "वाजता"}`,
    ),
    writing: writeIn("Marathi", "Devanagari"),
    speaker: "ishita_mr_conversational",
    say: {
      firstMove: (title, reason) => `तुमचं पहिलं पाऊल: ${title}. ${reason}`,
      nextMove: (title, reason) => `तुमचं पुढचं पाऊल: ${title}. ${reason}`,
      shallI: "मी हे करू का?",
      shallWeStart: "आपण सुरू करूया का?",
      sprintStarts: (title, minutes) =>
        `तुमची ${minutes} मिनिटं आता सुरू होत आहेत. फक्त एवढंच: ${title}. काम पूर्ण होईपर्यंत मी इथेच आहे.`,
      done: "झालं, आणि तपासूनही झालं.",
      another: "चला, पुढचं पाहू.",
      last: "हे शेवटचं पाऊल होतं.",
      result: (action, when) => {
        switch (action.tool) {
          case "create_event":
            return `कॅलेंडरसाठी वेळ ठरली: ${action.title}. ${when}, ${action.durationMinutes} मिनिटं. कॅलेंडरमध्ये जोडण्यासाठी फाइल तयार आहे.`;
          case "draft_reply":
            return `उत्तर लिहून झालं: ${action.subject}. ते सेव्ह केलं आहे, पण अजून पाठवलेलं नाही.`;
          case "write_document":
            return `मजकूर लिहून झाला: ${action.title}. पूर्ण मजकूर सेव्ह केला आहे.`;
          case "focus_sprint":
            return `कामाचं हे सत्र पूर्ण झालं: ${action.title}.`;
          case "create_task":
            return `काम सेव्ह झालं: ${action.title}. ते तुमच्या यादीत आहे.`;
        }
      },
    },
    movedReason: "मागच्या वेळी हे झालं नाही. तेच काम, नवा दिवस.",
    timeReason: "ही वेळ तुम्ही याच कामासाठी ठेवली होती.",
    answers: "Say “हो, करा”, “हे नको” or “संध्याकाळी सहा वाजता करा”",
    examples: [
      ["मुलाखत आणि ईमेल", "डोक्यावर खूप ताण आहे. पुढच्या आठवड्यात माझी मुलाखत आहे, तीन महत्त्वाच्या ईमेलना उत्तर द्यायचं आहे आणि एक प्रोजेक्ट पूर्ण करायचा आहे."],
      ["घरमालकाला पत्र", "आठवडाभर गिझर बंद आहे आणि घरमालकाला लिहिणं रोज पुढे ढकललं जातंय. माझं नाव सॅम, फ्लॅट नंबर बारा."],
      ["परीक्षेचा अभ्यास", "सोमवारी संख्याशास्त्राची परीक्षा आहे आणि अजून पुस्तकही उघडलेलं नाही. कुठून सुरुवात करायची तेच कळत नाही."],
    ],
  },
  "te-IN": {
    name: "Telugu",
    label: "తెలుగు",
    script: "Telugu",
    html: "te",
    when: spokenWhen(
      "te-IN",
      { night: "రాత్రి", morning: "ఉదయం", afternoon: "మధ్యాహ్నం", evening: "సాయంత్రం" },
      (date, part, hour, minute) =>
        `${date} ${part} ${hour} ${minute ? `${hour === 1 ? "గంట" : "గంటల"} ${minute} నిమిషాలకు` : hour === 1 ? "గంటకు" : "గంటలకు"}`,
    ),
    writing: writeIn("Telugu", "Telugu"),
    speaker: "kavitha_te_conversation",
    say: {
      firstMove: (title, reason) => `మీ మొదటి అడుగు: ${title}. ${reason}`,
      nextMove: (title, reason) => `మీ తర్వాతి అడుగు: ${title}. ${reason}`,
      shallI: "నేను ఇది చేయనా?",
      shallWeStart: "మనం మొదలుపెడదామా?",
      sprintStarts: (title, minutes) =>
        `మీ ${minutes} నిమిషాలు ఇప్పుడు మొదలవుతున్నాయి. ఇది ఒక్కటే: ${title}. పని పూర్తయ్యే వరకు నేను ఇక్కడే ఉంటాను.`,
      done: "అయిపోయింది, సరిచూడటం కూడా అయింది.",
      another: "పదండి, తర్వాతిది చూద్దాం.",
      last: "ఇదే చివరి అడుగు.",
      result: (action, when) => {
        switch (action.tool) {
          case "create_event":
            return `క్యాలెండర్ కోసం సమయం ఖరారైంది: ${action.title}. ${when}, ${action.durationMinutes} నిమిషాలు. క్యాలెండర్‌లో చేర్చడానికి ఫైల్ సిద్ధంగా ఉంది.`;
          case "draft_reply":
            return `జవాబు రాయడం అయింది: ${action.subject}. ఇది సేవ్ అయింది, కానీ ఇంకా పంపలేదు.`;
          case "write_document":
            return `పత్రం రాయడం అయింది: ${action.title}. మొత్తం పాఠం సేవ్ అయింది.`;
          case "focus_sprint":
            return `ఈ పని సెషన్ పూర్తయింది: ${action.title}.`;
          case "create_task":
            return `పని సేవ్ అయింది: ${action.title}. ఇది మీ జాబితాలో ఉంది.`;
        }
      },
    },
    movedReason: "గతసారి ఇది జరగలేదు. అదే పని, కొత్త రోజు.",
    timeReason: "ఈ సమయాన్ని మీరు ఈ పని కోసమే కేటాయించారు.",
    answers: "Say “అవును, చేయండి”, “ఇది వద్దు” or “సాయంత్రం ఆరు గంటలకు పెట్టండి”",
    examples: [
      ["ఇంటర్వ్యూ, ఈమెయిల్స్", "నాకు చాలా ఒత్తిడిగా ఉంది. వచ్చే వారం ఇంటర్వ్యూ ఉంది, మూడు ముఖ్యమైన ఈమెయిల్స్‌కి జవాబు ఇవ్వాలి, ఒక ప్రాజెక్ట్ పూర్తి చేయాలి."],
      ["ఇంటి యజమానికి లేఖ", "వారం రోజులుగా గీజర్ పనిచేయడం లేదు, ఇంటి యజమానికి రాయడం రోజూ వాయిదా పడుతోంది. నా పేరు సామ్, ఫ్లాట్ నంబర్ పన్నెండు."],
      ["పరీక్షకు చదువు", "సోమవారం స్టాటిస్టిక్స్ పరీక్ష ఉంది, ఇంకా పుస్తకం కూడా తెరవలేదు. ఎక్కడ మొదలుపెట్టాలో తెలియడం లేదు."],
    ],
  },
  "ta-IN": {
    name: "Tamil",
    label: "தமிழ்",
    script: "Tamil",
    html: "ta",
    when: spokenWhen(
      "ta-IN",
      { night: "இரவு", morning: "காலை", afternoon: "மதியம்", evening: "மாலை" },
      (date, part, hour, minute) => `${date} ${part} ${clock(hour, minute)} மணிக்கு`,
    ),
    writing: writeIn("Tamil", "Tamil"),
    speaker: "vijay_ta_narration",
    say: {
      firstMove: (title, reason) => `உங்கள் முதல் படி: ${title}. ${reason}`,
      nextMove: (title, reason) => `உங்கள் அடுத்த படி: ${title}. ${reason}`,
      shallI: "இதை நான் செய்யட்டுமா?",
      shallWeStart: "தொடங்கலாமா?",
      sprintStarts: (title, minutes) =>
        `உங்கள் ${minutes} நிமிடங்கள் இப்போது தொடங்குகின்றன. இது மட்டும் தான்: ${title}. முடியும் வரை நான் இங்கேயே இருக்கிறேன்.`,
      done: "முடிந்தது, சரிபார்த்தும் ஆயிற்று.",
      another: "சரி, அடுத்ததைப் பார்ப்போம்.",
      last: "இதுவே கடைசி படி.",
      result: (action, when) => {
        switch (action.tool) {
          case "create_event":
            return `காலண்டருக்கு நேரம் குறிக்கப்பட்டது: ${action.title}. ${when}, ${action.durationMinutes} நிமிடங்கள். காலண்டரில் சேர்க்க கோப்பு தயாராக உள்ளது.`;
          case "draft_reply":
            return `பதில் எழுதப்பட்டது: ${action.subject}. இது சேமிக்கப்பட்டுள்ளது, ஆனால் இன்னும் அனுப்பப்படவில்லை.`;
          case "write_document":
            return `ஆவணம் எழுதப்பட்டது: ${action.title}. முழு உரையும் சேமிக்கப்பட்டுள்ளது.`;
          case "focus_sprint":
            return `இந்த வேலை நேரம் முடிந்தது: ${action.title}.`;
          case "create_task":
            return `வேலை சேமிக்கப்பட்டது: ${action.title}. இது உங்கள் பட்டியலில் உள்ளது.`;
        }
      },
    },
    movedReason: "கடந்த முறை இது நடக்கவில்லை. அதே வேலை, புதிய நாள்.",
    timeReason: "இந்த நேரத்தை நீங்கள் இதற்காகவே ஒதுக்கினீர்கள்.",
    answers: "Say “ஆமாம், செய்யுங்கள்”, “இது வேண்டாம்” or “மாலை ஆறு மணிக்கு வையுங்கள்”",
    examples: [
      ["நேர்காணலும் மின்னஞ்சலும்", "எனக்கு ரொம்ப அழுத்தமாக இருக்கிறது. அடுத்த வாரம் நேர்காணல் இருக்கிறது, மூன்று முக்கியமான மின்னஞ்சல்களுக்குப் பதில் எழுத வேண்டும், ஒரு ப்ராஜெக்ட்டையும் முடிக்க வேண்டும்."],
      ["வீட்டு உரிமையாளருக்குக் கடிதம்", "ஒரு வாரமாக கீசர் வேலை செய்யவில்லை, வீட்டு உரிமையாளருக்கு எழுதுவது தினமும் தள்ளிப் போகிறது. என் பெயர் சாம், ஃபிளாட் எண் பன்னிரண்டு."],
      ["தேர்வுக்குப் படிப்பு", "திங்கட்கிழமை புள்ளியியல் தேர்வு, இன்னும் புத்தகத்தையே திறக்கவில்லை. எங்கிருந்து தொடங்குவது என்று தெரியவில்லை."],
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

/**
 * Ways to ask for less text. "Make" is part of each one, so "ask for a small discount" is not one of them.
 * The English translation alone is not enough: in real runs in Hindi, Tamil and Telugu a request for
 * a shorter subject was not recognised, and the new subject was as long as the old one.
 */
const ASKS_FOR_LESS = [
  /\b(?:shorter|shorten|smaller|briefer|condense|too long)\b/i,
  /\b(?:make|keep|cut|be)\b[^.]{0,40}(?<!\ba )\b(?:short|small|brief|concise)\b/i,
  /\b(?:short|small|brief|concise) (?:subject|title|letter|message|text|version|one)\b/i,
  /(?:छोट|लहान|संक्षिप्त)\S*\s+(?:कर|बना)/u,
  /(?:ছোট|সংক্ষিপ্ত|সংক্ষেপ)\S*\s+কর/u,
  /(?:చిన్న|సంక్షిప్త)\S*\s+(?:చేయ|చెయ్)|కుదించ/u,
  /சுருக்|சிறி[யத]\S*(?:ாக்கு|\s+(?:ஆக்கு|செய்))/u,
];

/** Whether a spoken change asks for a shorter text, in the user's words or in their translation. */
export const asksForLess = (words: string, english = ""): boolean =>
  ASKS_FOR_LESS.some((pattern) => pattern.test(words) || pattern.test(english));

/** Whether a text has at least one letter of the language, for short lines made mostly of names and numbers. */
export const usesScript = (language: LanguageCode, text: string): boolean =>
  new RegExp(`\\p{Script=${LANGUAGES[language].script}}`, "u").test(text);
