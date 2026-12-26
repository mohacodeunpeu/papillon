import { describe, expect, it } from "vitest";
import { demoProposal } from "@/lib/demo";
import { findBlanks, type Action } from "@/lib/domain";
import { checkFacts, checkPlanFacts, copiedQuestion } from "@/lib/facts";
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
    expect(plan.tasks[0]).toMatchObject({ title: "Pay …", reason: "It is due on 4 January …." });
    expect(strangers).toEqual(["84.90", "2020"]);
  });
});
