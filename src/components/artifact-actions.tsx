"use client";

import { useState } from "react";
import type { Action, ToolName } from "@/lib/domain";
import { api, messageOf } from "@/lib/client";

/** What the user can do with a finished result. */
export function ArtifactActions({ tool, artifactId }: { tool: ToolName; artifactId: string }) {
  const [notice, setNotice] = useState("");

  if (tool === "create_event") {
    return (
      <a className="button-plain" href={`/api/artifacts/${artifactId}`} download="papillon.ics">
        Add to calendar (.ics)
      </a>
    );
  }
  if (tool === "create_task" || tool === "focus_sprint") return null;

  const read = async <T extends Action["tool"]>() =>
    JSON.parse(await api.artifact(artifactId)) as Extract<Action, { tool: T }>;
  const attempt = (work: () => Promise<void>) => work().catch((error: unknown) => setNotice(messageOf(error)));

  return (
    <div className="flex flex-wrap items-center gap-3">
      {tool === "write_document" ? (
        <button
          type="button"
          className="button-plain"
          onClick={() =>
            attempt(async () => {
              const { title, body } = await read<"write_document">();
              const url = URL.createObjectURL(new Blob([`# ${title}\n\n${body}\n`], { type: "text/markdown" }));
              const link = document.createElement("a");
              link.href = url;
              link.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 60) || "document"}.md`;
              link.click();
              URL.revokeObjectURL(url);
            })
          }
        >
          Download (.md)
        </button>
      ) : (
        <button
          type="button"
          className="button-plain"
          onClick={() =>
            attempt(async () => {
              const draft = await read<"draft_reply">();
              const query = `subject=${encodeURIComponent(draft.subject)}&body=${encodeURIComponent(draft.body)}`;
              window.location.href = `mailto:${encodeURIComponent(draft.to)}?${query}`;
            })
          }
        >
          Open in email app
        </button>
      )}
      <button
        type="button"
        className="button-plain"
        onClick={() =>
          attempt(async () => {
            await navigator.clipboard.writeText((await read<"draft_reply" | "write_document">()).body);
            setNotice("Copied");
          })
        }
      >
        Copy text
      </button>
      <span role="status" className="text-sm text-mist">
        {notice}
      </span>
    </div>
  );
}
