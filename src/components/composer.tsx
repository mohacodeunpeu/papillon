"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, messageOf } from "@/lib/client";
import { LANGUAGE_CODES, LANGUAGES, type LanguageCode } from "@/lib/languages";
import { MicButton } from "./mic-button";
import { MAX_SECONDS, type useRecorder } from "./use-recorder";

export interface Attachment {
  name: string;
  text: string;
}

const ACCEPT = "image/jpeg,image/png,application/pdf";
const MAX_SIDE = 2000;
/** An invented bill, for anyone who wants to try the photo reading without using their own papers. */
const SAMPLE_BILL = "/sample-bill.jpg";

/** Phone photos are far larger than text needs. This also turns every picture into a plain JPEG. */
async function shrink(file: File): Promise<Blob> {
  if (file.type === "application/pdf") return file;
  const picture = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_SIDE / Math.max(picture.width, picture.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(picture.width * scale);
  canvas.height = Math.round(picture.height * scale);
  canvas.getContext("2d")?.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
  if (!blob) throw new Error("No picture");
  return blob;
}

interface Props {
  language: LanguageCode;
  onLanguage: (language: LanguageCode) => void;
  text: string;
  onText: (text: string) => void;
  attachment: Attachment | null;
  onAttachment: (attachment: Attachment | null) => void;
  recorder: ReturnType<typeof useRecorder>;
  busy: boolean;
  transcribing: boolean;
  onMic: () => void;
  onSubmit: () => void;
  onError: (message: string) => void;
}

/** Say it, type it, or show it. */
export function Composer({
  language,
  onLanguage,
  text,
  onText,
  attachment,
  onAttachment,
  recorder,
  busy,
  transcribing,
  onMic,
  onSubmit,
  onError,
}: Props) {
  const picker = useRef<HTMLInputElement | null>(null);
  const [reading, setReading] = useState("");

  const read = useCallback(
    async (file: File | undefined) => {
      if (!file) return;
      onError("");
      onAttachment(null);
      setReading(file.name);
      try {
        const small = await shrink(file).catch(() => null);
        if (!small) return onError("That file could not be opened. Use a photo, a screenshot or a PDF.");
        if (small.size > 4_000_000) return onError("That file is too large. Take a photo of the page that matters.");
        onAttachment({ name: file.name.slice(0, 120), text: await api.readFile(small, language) });
      } catch (error) {
        onError(messageOf(error));
      } finally {
        setReading("");
      }
    },
    [language, onAttachment, onError],
  );

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const file = [...(event.clipboardData?.files ?? [])].find((item) => ACCEPT.includes(item.type));
      if (!file || busy) return;
      event.preventDefault();
      void read(file);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [busy, read]);

  const ready = (text.trim().length >= 3 || attachment !== null) && !reading;

  if (recorder.recording || transcribing) {
    return (
      <div className="flex flex-col items-center gap-4">
        <MicButton
          label="I’m done talking"
          recording={recorder.recording}
          level={recorder.level}
          busy={transcribing}
          disabled={transcribing}
          onClick={recorder.stop}
        />
        <p role="status" className="text-lg text-mist">
          {transcribing ? "Writing down what you said" : `Tap when you are done. ${MAX_SECONDS - recorder.seconds} s left.`}
        </p>
        {recorder.recording && (
          <button type="button" className="link" onClick={recorder.cancel}>
            Cancel
          </button>
        )}
      </div>
    );
  }

  return (
    <form
      className="text-left"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) onSubmit();
      }}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        void read(event.dataTransfer.files[0]);
      }}
    >
      <div className="rounded-[2rem] border border-line bg-dusk/90 p-2.5 shadow-[0_30px_80px_-30px_#2f7dff88] backdrop-blur-md transition-colors focus-within:border-morpho/70">
        {(reading || attachment) && (
          <div role="status" className="mx-2 mb-2 mt-1.5 rounded-2xl bg-night/70 px-4 py-3">
            {reading ? (
              <p className="animate-pulse text-mist">Reading {reading}</p>
            ) : (
              attachment && (
                <div className="flex items-start justify-between gap-4">
                  <details className="min-w-0 flex-1">
                    <summary className="truncate">
                      Read <span className="font-semibold">{attachment.name}</span>
                    </summary>
                    <p className="mt-2 max-h-40 overflow-y-auto whitespace-pre-line text-sm text-mist">{attachment.text}</p>
                  </details>
                  <button type="button" className="link shrink-0 !py-0 text-sm" onClick={() => onAttachment(null)}>
                    Remove
                  </button>
                </div>
              )
            )}
          </div>
        )}
        <div className="flex items-end gap-2">
          <button
            type="button"
            aria-label="Add a photo or PDF"
            title="Add a photo or PDF"
            disabled={busy || Boolean(reading)}
            onClick={() => picker.current?.click()}
            className="grid size-14 shrink-0 place-items-center rounded-full text-mist transition-colors hover:bg-line/50 hover:text-ink disabled:opacity-50"
          >
            <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 8.5h3.2L9 5.5h6l1.8 3H20a1.2 1.2 0 0 1 1.2 1.2v8.1A1.2 1.2 0 0 1 20 19H4a1.2 1.2 0 0 1-1.2-1.2V9.7A1.2 1.2 0 0 1 4 8.5Z" />
              <circle cx="12" cy="13.4" r="3.3" />
            </svg>
          </button>
          <input
            ref={picker}
            type="file"
            accept={ACCEPT}
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(event) => {
              void read(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
          <span className="grow-text flex-1 py-3.5 text-lg" data-text={`${text} `}>
            <textarea
              rows={1}
              aria-label="What is weighing on you?"
              placeholder={attachment ? "Anything to add?" : "Say it or type it"}
              value={text}
              maxLength={2000}
              onChange={(event) => onText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
            />
          </span>
          {ready ? (
            <button type="submit" aria-label="Find my first move" className="grid size-14 shrink-0 place-items-center rounded-full bg-pollen text-night hover:bg-[#ffd08a]" disabled={busy}>
              <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 19V5.5M5.5 12 12 5.5l6.5 6.5" />
              </svg>
            </button>
          ) : (
            <button type="button" aria-label="Start talking" className="grid size-14 shrink-0 place-items-center rounded-full bg-pollen text-night hover:bg-[#ffd08a]" disabled={busy || Boolean(reading)} onClick={onMic}>
              <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" />
                <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" />
              </svg>
            </button>
          )}
        </div>
      </div>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        <label className="chip relative inline-flex items-center gap-2 text-ink">
          <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path d="M3 12h18M12 3c5 5.5 5 12.5 0 18M12 3c-5 5.5-5 12.5 0 18" />
          </svg>
          {LANGUAGES[language].label}
          <select
            aria-label="I speak"
            className="absolute inset-0 cursor-pointer appearance-none opacity-0"
            value={language}
            disabled={busy || Boolean(reading)}
            onChange={(event) => onLanguage(event.target.value as LanguageCode)}
          >
            {LANGUAGE_CODES.map((code) => (
              <option key={code} value={code} className="bg-dusk text-ink">
                {LANGUAGES[code].label === LANGUAGES[code].name ? LANGUAGES[code].name : `${LANGUAGES[code].label} (${LANGUAGES[code].name})`}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="chip"
          disabled={busy || Boolean(reading)}
          onClick={() =>
            void fetch(SAMPLE_BILL)
              .then((response) => response.blob())
              .then((blob) => read(new File([blob], "sample bill", { type: "image/jpeg" })))
              .catch(() => onError("The sample could not be loaded."))
          }
        >
          A sample bill
        </button>
        {LANGUAGES[language].examples.map(([label, words]) => (
          <button key={label} type="button" lang={LANGUAGES[language].html} className="chip" disabled={busy} onClick={() => onText(words)}>
            {label}
          </button>
        ))}
      </div>
    </form>
  );
}
