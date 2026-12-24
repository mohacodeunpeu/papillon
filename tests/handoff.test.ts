import { describe, expect, it } from "vitest";
import { genomeOf } from "@/components/stage/genome";
import { fillBlank, findBlanks, type Action } from "@/lib/domain";
import { fileName, gmailUrl, googleCalendarUrl, mailtoUrl, readLines, whatsAppUrl } from "@/lib/handoff";

const draft = { to: "Sam <sam@example.com>", subject: "Rent & heating", body: "Hi Sam,\nIt's cold #1" };
const query = (url: string) => new URL(url).searchParams;

describe("hand-off links", () => {
  it("fills in a Google Calendar event in UTC", () => {
    const url = googleCalendarUrl({
      title: "Prep: 3 stories",
      notes: "1. One\n2. Two",
      start: new Date("2026-12-28T17:30:00Z"),
      end: new Date("2026-12-28T18:00:00Z"),
    });
    expect(url).toMatch(/^https:\/\/calendar\.google\.com\/calendar\/render\?action=TEMPLATE&/);
    expect(query(url).get("dates")).toBe("20261228T173000Z/20261228T180000Z");
    expect(query(url).get("text")).toBe("Prep: 3 stories");
    expect(query(url).get("details")).toBe("1. One\n2. Two");
  });

  it("keeps the exact text and takes only the address from the To line", () => {
    expect(query(gmailUrl(draft)).get("to")).toBe("sam@example.com");
    expect(query(gmailUrl(draft)).get("body")).toBe(draft.body);
    expect(gmailUrl({ ...draft, to: "my landlord" })).not.toContain("to=");
    expect(mailtoUrl(draft)).toBe(
      "mailto:sam%40example.com?subject=Rent%20%26%20heating&body=Hi%20Sam%2C%0AIt's%20cold%20%231",
    );
    expect(query(whatsAppUrl(draft.body)).get("text")).toBe(draft.body);
  });

  it("makes a safe file name", () => {
    expect(fileName("Interview: prep / sheet!")).toBe("interview-prep-sheet");
    expect(fileName("")).toBe("document");
  });
});

describe("text on paper", () => {
  it("finds headings and lists in plain lines", () => {
    expect(readLines("Stories\n- One\n\n## Later\nCall Sam.\n1. First")).toEqual([
      { kind: "heading", text: "Stories" },
      { kind: "item", text: "One" },
      { kind: "space", text: "" },
      { kind: "heading", text: "Later" },
      { kind: "heading", text: "Call Sam." },
      { kind: "item", text: "1. First" },
    ]);
  });

  it("fills a blank everywhere, word for word", () => {
    const action: Action = { tool: "draft_reply", to: "", subject: "For [name]", body: "Hi [name], see you on [day]." };
    const filled = fillBlank(action, "[name]", "$& Sam");
    expect(filled).toMatchObject({ subject: "For $& Sam", body: "Hi $& Sam, see you on [day]." });
    expect(findBlanks(filled)).toEqual(["[day]"]);
  });
});

describe("a butterfly for each result", () => {
  const hash = "7d7c14d5d2a6148b".repeat(4);
  it("always draws the same wings for the same result", () => {
    expect(genomeOf(hash)).toEqual(genomeOf(hash));
  });
  it("draws other wings for another result", () => {
    expect(genomeOf(hash)).not.toEqual(genomeOf("0a3b14d5d2a6148b".repeat(4)));
  });
  it("falls back to one default butterfly without a usable hash", () => {
    expect(genomeOf("zz")).toEqual(genomeOf());
  });
});
