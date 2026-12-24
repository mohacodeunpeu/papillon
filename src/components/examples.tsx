"use client";

import { useState } from "react";
import { demoProposal } from "@/lib/demo";
import type { Action } from "@/lib/domain";
import { buildPlan } from "@/lib/planner";
import { Sheet } from "./artifact/sheets";

const TABS: { tool: Action["tool"]; label: string }[] = [
  { tool: "create_event", label: "A calendar block" },
  { tool: "draft_reply", label: "A reply" },
  { tool: "write_document", label: "A document" },
  { tool: "focus_sprint", label: "A focus sprint" },
];

/** The real sheets with example content. They can be edited, and nothing is saved. */
export function Examples() {
  const [tool, setTool] = useState<Action["tool"]>("create_event");
  const [actions, setActions] = useState<Action[]>(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const now = new Date();
    return buildPlan(demoProposal(now, zone), now, zone).tasks.map((task) => task.action);
  });
  const action = actions.find((candidate) => candidate.tool === tool);
  return (
    <div>
      <div role="group" aria-label="Examples" className="mb-5 flex flex-wrap gap-2">
        {TABS.map((tab) => (
          <button
            key={tab.tool}
            type="button"
            aria-pressed={tab.tool === tool}
            className="chip aria-pressed:border-pollen aria-pressed:text-pollen"
            onClick={() => setTool(tab.tool)}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div key={tool} className="unfold">
        {action && (
          <Sheet
            action={action}
            onChange={(changed) => setActions(actions.map((each) => (each.tool === changed.tool ? changed : each)))}
          />
        )}
      </div>
    </div>
  );
}
