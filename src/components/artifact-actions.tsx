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
  if (tool === "create_task") return null;

  const read = async () => JSON.parse(await api.artifact(artifactId)) as Extract<Action, { tool: "draft_reply" }>;
  const attempt = (work: () => Promise<void>) => work().catch((error: unknown) => setNotice(messageOf(error)));

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        className="button-plain"
        onClick={() =>
          attempt(async () => {
            const draft = await read();
            const query = `subject=${encodeURIComponent(draft.subject)}&body=${encodeURIComponent(draft.body)}`;
            window.location.href = `mailto:${encodeURIComponent(draft.to)}?${query}`;
          })
        }
      >
        Open in email app
      </button>
      <button
        type="button"
        className="button-plain"
        onClick={() =>
          attempt(async () => {
            await navigator.clipboard.writeText((await read()).body);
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
