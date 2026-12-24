"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, messageOf } from "@/lib/client";
import { MIN_SPRINT_SECONDS, type Action, type Run } from "@/lib/domain";
import { StagePlace } from "./stage/stage";
import { useRecorder } from "./use-recorder";

type Sprint = Extract<Action, { tool: "focus_sprint" }>;

interface Props {
  run: Run;
  action: Sprint;
  startedAt: string;
  busy: boolean;
  onFinish: (outcome: string) => void;
  onAbandon: () => void;
}

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/** Two soft notes when the time is up, for someone who is looking at their work and not at the screen. */
function chime() {
  try {
    const context = new AudioContext();
    [523.25, 783.99].forEach((pitch, index) => {
      const note = context.createOscillator();
      const volume = context.createGain();
      const start = context.currentTime + index * 0.28;
      note.frequency.value = pitch;
      volume.gain.setValueAtTime(0, start);
      volume.gain.linearRampToValueAtTime(0.16, start + 0.03);
      volume.gain.exponentialRampToValueAtTime(0.001, start + 1.4);
      note.connect(volume).connect(context.destination);
      note.start(start);
      note.stop(start + 1.5);
    });
    setTimeout(() => void context.close(), 2500);
  } catch {
    // Sound is optional. The screen says the same thing.
  }
}

/** The butterfly comes out of its chrysalis as the minutes pass. The user does the work and says what they did. */
export function FocusSprint({ run, action, startedAt, busy, onFinish, onAbandon }: Props) {
  const [now, setNow] = useState(() => Date.now());
  const [ending, setEnding] = useState(false);
  const [outcome, setOutcome] = useState("");
  const [note, setNote] = useState("");
  const [writing, setWriting] = useState(false);
  const rung = useRef(false);

  const total = action.durationMinutes * 60;
  const elapsed = Math.max(0, (now - Date.parse(startedAt)) / 1000);
  const left = Math.max(0, total - elapsed);
  const over = left === 0;

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250);
    let lock: WakeLockSentinel | undefined;
    // Keeps a phone from going dark in the middle of a sprint, where the browser allows it.
    navigator.wakeLock
      ?.request("screen")
      .then((sentinel) => {
        lock = sentinel;
      })
      .catch(() => undefined);
    return () => {
      clearInterval(timer);
      void lock?.release();
    };
  }, []);

  useEffect(() => {
    if (!over || rung.current) return;
    rung.current = true;
    chime();
  }, [over]);

  const onAudio = useCallback(async (audio: Blob) => {
    setWriting(true);
    setNote("");
    try {
      setOutcome((await api.transcribe(audio)).slice(0, 500));
    } catch (error) {
      setNote(messageOf(error));
    } finally {
      setWriting(false);
    }
  }, []);
  const recorder = useRecorder(onAudio, setNote, { stopOnSilence: true });

  const steps = action.notes.split("\n").map((line) => line.trim()).filter(Boolean);
  const reporting = ending || over;

  return (
    <section aria-labelledby="sprint" className="arrive mx-auto flex max-w-2xl flex-col items-center text-center">
      <StagePlace form={0.46 + 0.54 * Math.min(1, elapsed / total)} className="h-[34svh] w-full max-w-lg sm:h-[42svh]" />
      <p
        role="timer"
        aria-label="Time left"
        className="font-display text-7xl font-bold tabular-nums tracking-tight sm:text-8xl"
      >
        {clock(left)}
      </p>
      <h2 id="sprint" className="mt-3 text-2xl font-semibold leading-snug sm:text-3xl">
        {action.title}
      </h2>

      {reporting ? (
        <form
          className="mt-7 w-full space-y-4 text-left"
          onSubmit={(event) => {
            event.preventDefault();
            onFinish(outcome.trim());
          }}
        >
          <label htmlFor="outcome" className="block text-lg">
            {over ? "Time. What did you get done?" : "What did you get done?"}
          </label>
          <textarea
            id="outcome"
            className="field"
            rows={3}
            maxLength={500}
            value={outcome}
            onChange={(event) => setOutcome(event.target.value)}
          />
          <p role="status" className="text-mist empty:hidden">
            {note}
          </p>
          <div className="flex flex-col gap-3 sm:flex-row">
            <button type="submit" className="button-approve" disabled={busy || writing || outcome.trim().length < 3}>
              Get my receipt
            </button>
            {run.mode === "live" && (
              <button
                type="button"
                className="button-plain"
                disabled={busy || writing}
                onClick={() => (recorder.recording ? recorder.stop() : void recorder.start())}
              >
                {recorder.recording ? "Listening. Tap to finish" : writing ? "Writing it down" : "Say it"}
              </button>
            )}
            {!over && (
              <button type="button" className="button-plain" onClick={() => setEnding(false)}>
                Keep going
              </button>
            )}
          </div>
        </form>
      ) : (
        <>
          {steps.length > 0 && (
            <ol className="mt-5 space-y-1.5 text-lg text-mist">
              {steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          )}
          <button
            type="button"
            className="button-approve mt-8"
            disabled={elapsed < MIN_SPRINT_SECONDS}
            onClick={() => setEnding(true)}
          >
            I’m done
          </button>
        </>
      )}
      <button
        type="button"
        className="mt-5 py-2 text-mist underline underline-offset-4"
        disabled={busy}
        onClick={onAbandon}
      >
        Stop without a receipt
      </button>
    </section>
  );
}
