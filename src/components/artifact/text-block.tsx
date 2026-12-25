"use client";

import { useState, type ReactNode } from "react";
import { readLines } from "@/lib/handoff";

/** A field that looks like the text it holds and grows with it. */
export function GrowingText({
  label,
  value,
  maxLength,
  onChange,
  className = "",
  placeholder,
  autoFocus,
  onBlur,
}: {
  label: string;
  value: string;
  maxLength: number;
  onChange: (value: string) => void;
  className?: string;
  placeholder?: string;
  autoFocus?: boolean;
  onBlur?: () => void;
}) {
  return (
    <span className={`grow-text ${className}`} data-text={`${value} `}>
      <textarea
        rows={1}
        aria-label={label}
        value={value}
        maxLength={maxLength}
        placeholder={placeholder}
        autoFocus={autoFocus}
        onBlur={onBlur}
        onChange={(event) => onChange(event.target.value)}
      />
    </span>
  );
}

const withBlanks = (text: string): ReactNode =>
  text.split(/(\[[^\]\n]{2,60}\])/g).map((part, index) =>
    index % 2 === 1 ? (
      <mark key={index} className="rounded bg-[#ffd488] px-1 text-[#4a2c00]">
        {part.slice(1, -1)}
      </mark>
    ) : (
      part
    ),
  );

/** Reads like the finished page. One click turns it into a text field. */
export function TextBlock({
  label,
  value,
  maxLength,
  onChange,
}: {
  label: string;
  value: string;
  maxLength: number;
  onChange: (value: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <GrowingText
        label={label}
        value={value}
        maxLength={maxLength}
        onChange={onChange}
        autoFocus
        onBlur={() => setEditing(false)}
        className="leading-relaxed"
      />
    );
  }
  return (
    <div className="group/text relative">
      <div className="cursor-text leading-relaxed" onClick={() => setEditing(true)}>
        {readLines(value).map((line, index) => {
          if (line.kind === "space") return <div key={index} className="h-3" />;
          if (line.kind === "heading") {
            return (
              <p key={index} className="mt-2 font-display text-lg font-semibold leading-snug">
                {withBlanks(line.text)}
              </p>
            );
          }
          if (line.kind === "item") {
            return (
              <p key={index} className="relative py-0.5 pl-5 before:absolute before:left-0.5 before:top-[0.85em] before:size-1.5 before:rounded-full before:bg-[#2f6fe0]">
                {withBlanks(line.text)}
              </p>
            );
          }
          return <p key={index}>{withBlanks(line.text)}</p>;
        })}
      </div>
      <button
        type="button"
        className="mt-4 text-sm font-semibold text-[#2458bd] underline underline-offset-4"
        onClick={() => setEditing(true)}
      >
        Edit the text
      </button>
    </div>
  );
}
