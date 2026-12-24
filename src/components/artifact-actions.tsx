"use client";

import { useEffect, useState } from "react";
import type { Action, Receipt } from "@/lib/domain";
import { api, messageOf } from "@/lib/client";
import { fileName, gmailUrl, googleCalendarUrl, mailtoUrl, readLines, whatsAppUrl } from "@/lib/handoff";
import { parseIcs } from "@/lib/ics";
import { savePicture } from "./picture";

type Of<T extends Action["tool"]> = Extract<Action, { tool: T }>;

function download(name: string, type: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

/** Opens the print dialog on a clean page, where every system offers "Save as PDF". */
function print({ title, body }: Of<"write_document">) {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;width:0;height:0;border:0";
  document.body.append(frame);
  const page = frame.contentDocument;
  if (!page) return;
  page.title = title;
  const style = page.createElement("style");
  style.textContent =
    "body{font:12pt/1.55 system-ui,sans-serif;margin:18mm;color:#0d1530}h1{font-size:22pt;line-height:1.2}h2{font-size:13pt;margin:1.2em 0 .3em}p{margin:.35em 0}.item{padding-left:1.2em;text-indent:-.9em}";
  page.head.append(style);
  const add = (tag: string, text: string, className = "") => {
    const element = page.createElement(tag);
    element.textContent = text;
    element.className = className;
    page.body.append(element);
  };
  add("h1", title);
  for (const line of readLines(body)) {
    if (line.kind === "heading") add("h2", line.text);
    else if (line.kind === "item") add("p", `• ${line.text}`, "item");
    else if (line.text) add("p", line.text);
  }
  frame.contentWindow?.addEventListener("afterprint", () => frame.remove());
  frame.contentWindow?.print();
}

/** Hands the finished result over to the user's own apps. It uses the stored copy that was verified. */
export function ArtifactActions({ receipt }: { receipt: Receipt }) {
  const { tool, evidence } = receipt;
  const [content, setContent] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let current = true;
    api
      .artifact(evidence.artifactId)
      .then((loaded) => current && setContent(loaded))
      .catch((error: unknown) => current && setNotice(messageOf(error)));
    return () => {
      current = false;
    };
  }, [evidence.artifactId]);

  const copy = (text: string) =>
    navigator.clipboard
      .writeText(text)
      .then(() => setNotice("Copied"))
      .catch(() => setNotice("Your browser blocked the copy."));
  const open = (label: string, href: string) => (
    <a key={label} className="paper-button" href={href} target="_blank" rel="noreferrer">
      {label}
    </a>
  );
  const button = (label: string, onClick: () => void) => (
    <button key={label} type="button" className="paper-button" onClick={onClick}>
      {label}
    </button>
  );

  const actions = () => {
    if (content === null) return null;
    if (tool === "create_event") {
      const event = parseIcs(content);
      return (
        <>
          {event && open("Add to Google Calendar", googleCalendarUrl(event))}
          <a className="paper-button" href={`/api/artifacts/${evidence.artifactId}`} download="papillon.ics">
            Apple or Outlook (.ics)
          </a>
        </>
      );
    }
    if (tool === "draft_reply") {
      const draft = JSON.parse(content) as Of<"draft_reply">;
      return (
        <>
          {open("Open in Gmail", gmailUrl(draft))}
          <a className="paper-button" href={mailtoUrl(draft)}>
            Email app
          </a>
          {open("WhatsApp", whatsAppUrl(draft.body))}
          {button("Copy", () => void copy(draft.body))}
        </>
      );
    }
    if (tool === "write_document") {
      const document = JSON.parse(content) as Of<"write_document">;
      return (
        <>
          {button("Print or save as PDF", () => print(document))}
          {button("Download text", () =>
            download(`${fileName(document.title)}.md`, "text/markdown", `# ${document.title}\n\n${document.body}\n`),
          )}
          {button("Copy", () => void copy(`${document.title}\n\n${document.body}`))}
        </>
      );
    }
    return null;
  };

  return (
    <div className="flex flex-wrap items-center gap-2.5">
      {actions()}
      {button("Save the butterfly", () => void savePicture(receipt).catch(() => setNotice("The picture could not be made.")))}
      <span role="status" className="text-sm text-[#4a567a]">
        {notice}
      </span>
    </div>
  );
}
