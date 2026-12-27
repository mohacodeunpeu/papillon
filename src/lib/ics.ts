export interface CalendarEvent {
  uid: string;
  title: string;
  notes: string;
  start: Date;
  end: Date;
  stamp: Date;
  /** Where a tap on the entry leads: back to PAPILLON, which opens the work when it is time. */
  url?: string;
}

const stampOf = (date: Date) => date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

const escapeText = (value: string) =>
  value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");

const unescapeText = (value: string) =>
  value.replace(/\\([nN\\;,])/g, (_, char: string) => (char === "n" || char === "N" ? "\n" : char));

/** RFC 5545 limits a content line to 75 octets, so fold on UTF-8 byte length. */
function fold(line: string): string {
  const lines: string[] = [];
  let current = "";
  let size = 0;
  for (const char of line) {
    const bytes = new TextEncoder().encode(char).length;
    if (size + bytes > 75) {
      lines.push(current);
      current = " ";
      size = 1;
    }
    current += char;
    size += bytes;
  }
  lines.push(current);
  return lines.join("\r\n");
}

export function buildIcs(event: CalendarEvent): string {
  return (
    [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//PAPILLON//From Intention to Execution//EN",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "BEGIN:VEVENT",
      `UID:${event.uid}`,
      `DTSTAMP:${stampOf(event.stamp)}`,
      `DTSTART:${stampOf(event.start)}`,
      `DTEND:${stampOf(event.end)}`,
      `SUMMARY:${escapeText(event.title)}`,
      ...(event.url ? [`URL:${event.url}`] : []),
      ...(event.notes ? [`DESCRIPTION:${escapeText(event.notes)}`] : []),
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      `DESCRIPTION:${escapeText(event.title)}`,
      "TRIGGER:-PT10M",
      "END:VALARM",
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      `DESCRIPTION:${escapeText(event.title)}`,
      "TRIGGER:PT0S",
      "END:VALARM",
      "END:VEVENT",
      "END:VCALENDAR",
    ]
      .map(fold)
      .join("\r\n") + "\r\n"
  );
}

/** Reads the event back out of a file. Used to verify what was actually written. */
export function parseIcs(ics: string): Omit<CalendarEvent, "stamp"> | null {
  const lines = ics.replace(/\r\n[ \t]/g, "").split("\r\n");
  const begin = lines.indexOf("BEGIN:VEVENT");
  const end = lines.indexOf("END:VEVENT");
  if (lines[0] !== "BEGIN:VCALENDAR" || begin < 0 || end < begin) return null;

  const fields = new Map<string, string>();
  for (const line of lines.slice(begin + 1, end)) {
    if (line === "BEGIN:VALARM") break;
    const colon = line.indexOf(":");
    if (colon > 0) fields.set(line.slice(0, colon), line.slice(colon + 1));
  }

  const date = (value: string | undefined) => {
    const match = value?.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/);
    return match
      ? new Date(`${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}Z`)
      : null;
  };
  const start = date(fields.get("DTSTART"));
  const finish = date(fields.get("DTEND"));
  const uid = fields.get("UID");
  const title = fields.get("SUMMARY");
  if (!start || !finish || !uid || title === undefined) return null;
  return {
    uid,
    title: unescapeText(title),
    notes: unescapeText(fields.get("DESCRIPTION") ?? ""),
    start,
    end: finish,
    ...(fields.has("URL") && { url: fields.get("URL") }),
  };
}
