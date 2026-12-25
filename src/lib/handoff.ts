import type { Action } from "./domain";
import type { CalendarEvent } from "./ics";

/**
 * Links that open the user's own apps with the finished work already filled in.
 * They carry the text in the link, need no account access, and the user presses send.
 */
const link = (base: string, fields: Record<string, string>) =>
  `${base}${Object.entries(fields)
    .filter(([, value]) => value)
    .map(([name, value]) => `${name}=${encodeURIComponent(value)}`)
    .join("&")}`;

type Draft = Pick<Extract<Action, { tool: "draft_reply" }>, "to" | "subject" | "body">;

const compact = (date: Date) => date.toISOString().replace(/[-:]|\.\d{3}/g, "");

export const googleCalendarUrl = (event: Pick<CalendarEvent, "title" | "notes" | "start" | "end" | "url">) =>
  link("https://calendar.google.com/calendar/render?action=TEMPLATE&", {
    text: event.title,
    dates: `${compact(event.start)}/${compact(event.end)}`,
    // Google Calendar has no field for a link, so it goes under the notes.
    details: [event.notes, event.url && `Start it here: ${event.url}`].filter(Boolean).join("\n\n"),
  });

export const gmailUrl = ({ to, subject, body }: Draft) =>
  link("https://mail.google.com/mail/?view=cm&fs=1&", { to: address(to), su: subject, body });

export const mailtoUrl = ({ to, subject, body }: Draft) =>
  link(`mailto:${encodeURIComponent(address(to))}?`, { subject, body });

export const whatsAppUrl = (text: string) => link("https://wa.me/?", { text });

/** The "To" line can hold a name. Only something that looks like an address goes into the link. */
function address(to: string): string {
  return /[^\s<>,;]+@[^\s<>,;]+\.[^\s<>,;]+/.exec(to)?.[0] ?? "";
}

export const fileName = (title: string) =>
  title.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 60) || "document";

export type TextLine = { kind: "heading" | "item" | "text" | "space"; text: string };

/** Reads the plain lines the model writes: "- " is a list, and a short line above a list is its heading. */
export function readLines(body: string): TextLine[] {
  const lines = body.split("\n").map((line) => line.trim());
  return lines.map((line, index) => {
    if (!line) return { kind: "space", text: "" };
    if (/^([-*•]|\d+[.)])\s+/.test(line)) return { kind: "item", text: line.replace(/^[-*•]\s+/, "") };
    const heading = /^#{1,4}\s+/.test(line) || (line.length < 70 && /^([-*•]|\d+[.)])\s+/.test(lines[index + 1] ?? ""));
    return { kind: heading ? "heading" : "text", text: line.replace(/^#{1,4}\s+/, "") };
  });
}
