import { describe, expect, it } from "vitest";
import { demoProposal } from "@/lib/demo";
import { findBlanks, type Action } from "@/lib/domain";
import { checkFacts, checkPlanFacts, copiedQuestion, dropNews, lostReference, passesOnNews } from "@/lib/facts";
import { rawActionSchema } from "@/lib/planner";

const NOW = new Date("2026-12-26T09:00:00Z");
const BILL =
  "Help me.\n<document>Northlight Energy, help@northlight.example. Account 5520-118. Reference NL-84213. Total due 84.20. Reply by 4 January 2027. 1,250 kWh</document>";
const letter = (body: string, to = "") => rawActionSchema.parse({ tool: "draft_reply", to, subject: "Bill", body });
const strangers = (body: string) => checkFacts(letter(body), BILL, NOW).strangers;

describe("a question copied from the document", () => {
  const bill = "Northlight Energy\nCan you not pay everything\nat once? Write to us. Any questions?";

  it.each([
    ["Hello,\n\nCan you not pay everything at once? I would like three parts.", "Can you not pay everything at once?"],
    ["I cannot pay everything at once. Could I pay it in three parts?", null],
    ["Any questions?", null],
  ])("%s", (body, expected) => {
    expect(copiedQuestion(letter(body), bill)).toBe(expected);
    expect(copiedQuestion({ ...letter(body), tool: "write_document" }, bill)).toBeNull();
  });
});

describe("news that only the sender of the document can give", () => {
  const bill = "Second reminder. We have not received payment for your electricity from October to November 2026.";

  it.each([
    ["मुझे अक्टूबर से नवंबर 2026 तक की बिजली का बिल नहीं मिला है।", true],
    ["मुझे अक्टूबर से नवंबर 2026 तक की बिजली का बिल अभी तक प्राप्त हुआ है।", true],
    ["నా విద్యుత్ బిల్లు చెల్లింపు నాకు ఇంకా అందలేదు.", true],
    ["నా విద్యుత్ బిల్లు చెల్లింపు ఇంకా రాలేదు.", true],
    ["मला बिल मिळाले नाही.", true],
    ["আমি বিলটা পাইনি।", true],
    ["எனக்கு பில் கிடைக்கவில்லை.", true],
    ["I haven't received the bill yet.", true],
    ["I have not paid the bill yet.", false],
    ["मैंने अभी तक भुगतान नहीं किया है।", false],
    ["मला 21 December 2026 रोजीचे पत्र मिळाले.", false],
    ["আমি বিদ্যুতের বিল পরিশোধ করিনি।", false],
    ["electricity bill-ஐ செலுத்தவில்லை.", false],
  ])("%s", (body, expected) => {
    expect(passesOnNews(letter(body), bill, "Help me")).toBe(expected);
    // The user may say it themselves, and a document that does not say it cannot have been copied.
    expect(passesOnNews(letter(body), bill, "I never received the bill")).toBe(false);
    expect(passesOnNews(letter(body), "Total due 84.20", "Help me")).toBe(false);
  });
});

describe("taking the sender's news out of a letter", () => {
  const bill = "We have not received payment for your electricity.";
  const drop = (body: string) => dropNews(letter(body), bill, "Help me").body;

  it("leaves the rest of a real Telugu letter as it was", () => {
    const kept = "మొత్తం బకాయి 84.20. నేను ఒకేసారి మొత్తం చెల్లించలేను.\n\nనా రిఫరెన్స్ నంబర్ NL-84213.\n\nధన్యవాదాలు,\nసామ్ రివర్స్";
    expect(drop(`నమస్కారం,\n\nఅక్టోబర్ నుండి నవంబర్ 2026 వరకు నా విద్యుత్ బిల్లు చెల్లింపు ఇంకా రాలేదు. ${kept}`)).toBe(`నమస్కారం,\n\n${kept}`);
  });

  it("closes the gap when a whole paragraph goes", () => {
    expect(drop("नमस्ते,\n\nमुझे बिजली का बिल नहीं मिला है।\n\nकुल राशि 84.20 है।")).toBe("नमस्ते,\n\nकुल राशि 84.20 है।");
  });

  it.each(["I have not received the bill.", "Hello,\n\nI have not received the bill for account 5520-118.\n\nThank you"])(
    "keeps %j, which would lose its point",
    (body) => expect(drop(body)).toBe(body),
  );
});

describe("numbers the user never gave", () => {
  it("catches the miscopied account and reference seen in real runs", () => {
    const { action, strangers } = checkFacts(letter("Account 5520-112, reference NL-84210, 84.20 due."), BILL, NOW);
    expect(strangers).toEqual(["5520-112", "84210"]);
    expect(action.body).toBe("Account [5520-112 ?], reference NL-[84210 ?], 84.20 due.");
    // A blank blocks the approval until the user has filled it in.
    expect(findBlanks(action as unknown as Action)).toEqual(["[5520-112 ?]", "[84210 ?]"]);
  });

  it.each([
    "Account 5520-118, reference NL-84213, total 84.20",
    "Three parts, or 12 parts, 100% paid",
    "On 2027-01-04, or 04/01/2027, at 18:00",
    "In 2026 or 2027",
    "By 4 January 2027, about October to November 2026",
    "Letter of 21 December 2026, sent to help@northlight.example.",
    "84,20 due for 1250 kWh",
    "खाता ५५२०-११८, राशि ८४.२०",
  ])("accepts %j", (body) => expect(strangers(body)).toEqual([]));

  it.each([
    ["84.21 due", "84.21"],
    ["by 4 January 2020", "2020"],
    ["by 4 January 2026", "2026"],
    ["by January 4, 2026", "2026"],
    ["৪ জানুয়ারি ২০২৬", "২০২৬"],
    ["4 जनवरी 2026 तक", "2026"],
    ["on 2026-01-04", "2026-01-04"],
    ["write to সাহায্য@northlight.example", "সাহায্য@northlight.example"],
    ["on 04/01/2020", "04/01/2020"],
    ["খাতা ৫৫২০-১১২", "৫৫২০-১১২"],
  ])("refuses %j", (body, number) => expect(strangers(body)).toEqual([number]));

  it("leaves an existing blank alone", () => {
    expect(checkFacts(letter("Room [number, such as 204]"), BILL, NOW).action.body).toBe("Room [number, such as 204]");
  });

  it("removes an address nobody gave, and keeps the one in the document", () => {
    expect(checkFacts(letter("Hi", "billing@northlight.example"), BILL, NOW).action.to).toBe("");
    expect(checkFacts(letter("Hi", "Help@Northlight.example"), BILL, NOW).action.to).toBe("Help@Northlight.example");
    expect(checkFacts(letter("Hi", "My landlord"), BILL, NOW).action.to).toBe("My landlord");
  });

  it("keeps a strange number out of the lines that are read aloud", () => {
    const proposal = demoProposal(NOW, "Europe/Paris");
    const first = { ...proposal.tasks[0]!, title: "Pay 84.90", reason: "It is due on 4 January 2020." };
    const { plan, strangers } = checkPlanFacts({ ...proposal, tasks: [first] }, BILL, NOW);
    expect(plan.tasks[0]).toMatchObject({ title: "Pay …", reason: "It is due on 4 January." });
    expect(strangers).toEqual(["84.90", "2020"]);
  });

  it.each([
    ["Send it before the 4 January 2026 deadline.", "Send it before the 4 January deadline."],
    ["Send it by January 4, 2026.", "Send it by January 4."],
    ["4 जनवरी 2026 से पहले भेजो।", "4 जनवरी से पहले भेजो।"],
    ["Quote 7731 in the letter.", "Quote … in the letter."],
  ])("reads %j without the wrong number", (reason, spoken) => {
    const proposal = demoProposal(NOW, "Europe/Paris");
    const { plan } = checkPlanFacts({ ...proposal, tasks: [{ ...proposal.tasks[0]!, reason }] }, BILL, NOW);
    expect(plan.tasks[0]!.reason).toBe(spoken);
  });
});

describe("a reference that an edit took out", () => {
  const before = { ...letter("Reference NL-84213."), subject: "Account 5520-118" };

  it("is named when it is nowhere in the action any more", () => {
    expect(lostReference(before, { ...before, subject: "Plan for NL-84213" })).toBe("5520-118");
    expect(lostReference(before, { ...before, subject: "खाता ५५२०-११८" })).toBeUndefined();
    expect(lostReference(before, { ...before, subject: "NL-84213", body: "Account 5520-118." })).toBe(undefined);
  });

  it("does not count a date, a year, a time or an amount", () => {
    const dated = { ...letter("Hi"), subject: "84.20 due on 2027-01-04 at 18:00, year 2027, flat 12" };
    expect(lostReference(dated, { ...dated, subject: "Bill" })).toBeUndefined();
  });
});
