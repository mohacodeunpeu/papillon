"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { DEMO_INTENTION } from "@/lib/demo";
import type { Action, Run, RunState } from "@/lib/domain";
import { api, messageOf } from "@/lib/client";
import { FirstMove } from "./first-move";
import { FocusSprint } from "./focus-sprint";
import { LandingStory } from "./landing-story";
import { PlanPath } from "./plan-path";
import { ReceiptCard } from "./receipt-card";
import { burstStage, setStageSpeaking, StagePlace } from "./stage/stage";
import { Timeline } from "./timeline";
import { MAX_SECONDS, useRecorder } from "./use-recorder";

/** One silent sample. Playing it during a tap lets iPhones play the spoken replies that follow. */
const SILENCE = "data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==";

const RUN_KEY = "papillon.run";

/** Scattered, then a chrysalis while a move waits for approval, then wings. */
const FORM: Record<RunState, number> = {
  INPUT: 0,
  UNDERSTAND: 0.2,
  PLAN: 0.35,
  APPROVAL: 0.47,
  EXECUTE: 0.6,
  VERIFY: 0.8,
  REPORT: 1,
  FAILED: 0.15,
};

type Pending = "transcribing" | "planning" | "acting" | null;

export function Studio() {
  const [live, setLive] = useState<boolean | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [heard, setHeard] = useState("");
  const [typed, setTyped] = useState("");
  const [pending, setPending] = useState<Pending>(null);
  const [error, setError] = useState("");
  const [speaking, setSpeaking] = useState(false);
  /** The task PAPILLON has just finished asking about, so the microphone can open for the answer. */
  const [asked, setAsked] = useState<string | null>(null);
  const voice = useRef(false);
  const player = useRef<HTMLAudioElement | null>(null);
  /** After a spoken report, the next move is presented without a tap. It still needs its own yes. */
  const goOn = useRef<(run: Run) => void>(() => undefined);

  useEffect(() => {
    setStageSpeaking(speaking);
    return () => setStageSpeaking(false);
  }, [speaking]);

  useEffect(() => {
    let current = true;
    api
      .state()
      .then((state) => current && setLive(state.live))
      .catch((cause: unknown) => current && setError(messageOf(cause)));
    const saved = sessionStorage.getItem(RUN_KEY);
    if (saved) {
      api
        .get(saved)
        .then((restored) => current && setRun(restored))
        .catch(() => sessionStorage.removeItem(RUN_KEY));
    }
    return () => {
      current = false;
      player.current?.pause();
    };
  }, []);

  const hush = useCallback(() => {
    if (player.current) {
      player.current.onended = null;
      player.current.pause();
    }
    setSpeaking(false);
  }, []);

  const unlockAudio = useCallback(() => {
    player.current ??= new Audio();
    player.current.src = SILENCE;
    void player.current.play().catch(() => undefined);
  }, []);

  const say = useCallback(
    async (target: Run) => {
      hush();
      setSpeaking(true);
      try {
        const url = URL.createObjectURL(await api.speech(target.id));
        const audio = (player.current ??= new Audio());
        audio.onended = () => {
          URL.revokeObjectURL(url);
          setSpeaking(false);
          if (!voice.current) return;
          if (target.state === "APPROVAL") setAsked(target.currentTaskId);
          if (target.state === "REPORT" && target.receipts.at(-1)?.next) goOn.current(target);
        };
        audio.src = url;
        await audio.play();
      } catch (cause) {
        setSpeaking(false);
        // A browser that blocks autoplay is not an error. The button is still there.
        if (!(cause instanceof DOMException)) setError(messageOf(cause));
      }
    },
    [hush],
  );

  const show = useCallback(
    (result: Run) => {
      sessionStorage.setItem(RUN_KEY, result.id);
      setAsked(null);
      setRun(result);
      if (result.state === "REPORT") burstStage();
      window.scrollTo(0, 0);
      if (voice.current && result.mode === "live" && result.state !== "FAILED") void say(result);
    },
    [say],
  );

  const onSpokenAnswer = useCallback(
    (result: Run) => {
      voice.current = true;
      show(result);
    },
    [show],
  );

  const listening = useCallback(() => {
    hush();
    unlockAudio();
  }, [hush, unlockAudio]);

  const work = useCallback(
    async (kind: Exclude<Pending, null>, task: () => Promise<Run>) => {
      setError("");
      setPending(kind);
      hush();
      try {
        show(await task());
        return true;
      } catch (cause) {
        setError(messageOf(cause));
        return false;
      } finally {
        setPending(null);
      }
    },
    [hush, show],
  );

  useEffect(() => {
    goOn.current = (target) => void work("acting", () => api.advance(target.id));
  }, [work]);

  const plan = useCallback(
    async (intention: string) => {
      setHeard(intention);
      // Keep the words on screen if planning fails, so the user never has to repeat them.
      if (!(await work("planning", () => api.start(intention)))) setTyped(intention);
    },
    [work],
  );

  const onAudio = useCallback(
    async (audio: Blob) => {
      setError("");
      setPending("transcribing");
      voice.current = true;
      try {
        await plan(await api.transcribe(audio));
      } catch (cause) {
        setError(messageOf(cause));
        setPending(null);
      }
    },
    [plan],
  );

  const recorder = useRecorder(onAudio, setError);

  const startOver = () => {
    hush();
    sessionStorage.removeItem(RUN_KEY);
    voice.current = false;
    setRun(null);
    setHeard("");
    setTyped("");
    setError("");
  };

  const alert = error && (
    <p role="alert" className="rounded-2xl border border-alarm/50 bg-dusk px-5 py-3 text-alarm">
      {error}
    </p>
  );

  if (pending === "planning") {
    return (
      <main className="mx-auto flex max-w-3xl flex-col items-center px-5 pb-24 text-center">
        <StagePlace form={FORM.UNDERSTAND} className="h-[50svh] w-full" />
        <p role="status" className="font-display text-3xl font-semibold sm:text-4xl">
          Finding the one thing to do first
        </p>
        <blockquote className="mt-5 line-clamp-5 max-w-xl text-lg text-mist">“{heard}”</blockquote>
      </main>
    );
  }

  if (run) {
    const task = run.tasks.find((candidate) => candidate.id === run.currentTaskId);
    const receipt = run.receipts.at(-1);
    const act = (job: () => Promise<Run>) => void work("acting", job);

    if (run.state === "EXECUTE" && run.focus && task?.action.tool === "focus_sprint") {
      return (
        <main className="mx-auto max-w-5xl space-y-5 px-5 pb-24">
          {alert}
          <FocusSprint
            run={run}
            action={task.action}
            startedAt={run.focus.startedAt}
            busy={pending !== null}
            onFinish={(outcome) => act(() => api.finishSprint(run.id, outcome))}
            onAbandon={() => act(() => api.abandonSprint(run.id))}
          />
        </main>
      );
    }

    const state: RunState = pending === "acting" && run.state === "APPROVAL" ? "EXECUTE" : run.state;
    return (
      <main className="mx-auto grid max-w-6xl gap-5 px-5 pb-24 lg:grid-cols-[22rem_1fr] lg:gap-16">
        <aside className="lg:sticky lg:top-6 lg:self-start">
          <StagePlace
            form={FORM[state]}
            hash={run.state === "REPORT" ? receipt?.evidence.sha256 : undefined}
            className="h-32 w-full sm:h-48 lg:h-80"
          />
          <blockquote className="mt-2 line-clamp-2 text-center text-mist lg:mt-4 lg:line-clamp-none lg:text-left">
            “{run.intention}”
          </blockquote>
          {run.mode === "demo" && (
            <p className="mt-3 text-center text-sm text-pollen lg:text-left">
              Guided demo: scripted plan, no Sarvam call, real actions.
            </p>
          )}
          <div className="mt-8 hidden lg:block">
            <Timeline state={state} events={run.events} />
          </div>
        </aside>

        <div className="space-y-5" aria-busy={pending !== null}>
          {alert}
          <PlanPath run={run} />
          {run.state === "APPROVAL" && task && (
            <FirstMove
              key={task.id}
              run={run}
              task={task}
              busy={pending !== null}
              onApprove={(action: Action) => act(() => api.approve(run.id, task.id, action))}
              onSkip={() => act(() => api.skip(run.id, task.id))}
              autoListen={asked === task.id}
              onListen={listening}
              onRun={onSpokenAnswer}
            />
          )}
          {run.state === "REPORT" && receipt && (
            <>
              <ReceiptCard key={receipt.id} receipt={receipt} />
              <div className="flex flex-col gap-3 sm:flex-row">
                {receipt.next && (
                  <button
                    type="button"
                    className="button-approve"
                    disabled={pending !== null}
                    onClick={() => act(() => api.advance(run.id))}
                  >
                    Next: {receipt.next.title}
                  </button>
                )}
                <button type="button" className="button-plain" onClick={startOver}>
                  {receipt.next ? "Enough for now" : "Start something new"}
                </button>
              </div>
            </>
          )}
          {run.state === "FAILED" && (
            <section className="panel">
              <h2 className="text-2xl font-semibold">That did not work</h2>
              <p className="mt-2 text-mist">{run.events.at(-1)?.detail}. No receipt was issued.</p>
              <button
                type="button"
                className="button-approve mt-6"
                disabled={pending !== null}
                onClick={() => act(() => api.advance(run.id))}
              >
                Review it again
              </button>
            </section>
          )}
          <details className="lg:hidden">
            <summary className="py-1 text-mist">Show progress</summary>
            <div className="mt-4">
              <Timeline state={state} events={run.events} />
            </div>
          </details>
          {run.state !== "REPORT" && (
            <div className="flex flex-wrap gap-x-6 gap-y-2">
              <button type="button" className="py-2 text-mist underline underline-offset-4" onClick={startOver}>
                Start over
              </button>
            </div>
          )}
          {run.mode === "live" && pending === null && run.state !== "FAILED" && (
            <button
              type="button"
              className="button-plain"
              onClick={() => (speaking ? hush() : void say(run))}
            >
              {speaking ? "Stop the voice" : "Hear it"}
            </button>
          )}
        </div>
      </main>
    );
  }

  return (
    <main>
      <section className="mx-auto flex min-h-[calc(100svh-5rem)] max-w-4xl flex-col items-center px-5 pb-12 text-center">
        <StagePlace
          form={recorder.recording ? 0.12 : pending ? 0.3 : 1}
          className="h-[38svh] min-h-60 w-full sm:h-[44svh]"
        />
        {recorder.recording ? (
          <p className="font-display text-4xl font-bold tracking-tight sm:text-6xl">Let it all out.</p>
        ) : (
          <>
            <h1 className="text-5xl font-bold leading-[0.98] tracking-tight sm:text-7xl lg:text-8xl">
              Don’t just plan it. <span className="text-morpho">Do it.</span>
            </h1>
            <p className="mt-5 max-w-xl text-lg text-mist">
              Say what is weighing on you. PAPILLON prepares the first move and finishes it when you say yes.
            </p>
          </>
        )}

        <div className="mt-8 w-full max-w-xl space-y-5">
          {alert}
          {live && (
            <>
              <button
                type="button"
                className="button-approve min-h-16 w-full text-lg sm:w-auto sm:px-12"
                disabled={pending !== null}
                onClick={() => {
                  unlockAudio();
                  if (recorder.recording) recorder.stop();
                  else void recorder.start();
                }}
              >
                {recorder.recording
                  ? `I’m done talking (${MAX_SECONDS - recorder.seconds} s left)`
                  : pending === "transcribing"
                    ? "Writing down what you said"
                    : "Start talking"}
              </button>
              {recorder.recording ? (
                <div>
                  <button
                    type="button"
                    className="py-2 text-mist underline underline-offset-4"
                    onClick={recorder.cancel}
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <form
                  className="flex flex-col gap-3 text-left"
                  onSubmit={(event) => {
                    event.preventDefault();
                    voice.current = false;
                    void plan(typed.trim());
                  }}
                >
                  <label htmlFor="typed" className="text-sm text-mist">
                    Or type it, in English
                  </label>
                  <textarea
                    id="typed"
                    className="field"
                    rows={3}
                    maxLength={2000}
                    placeholder={DEMO_INTENTION}
                    value={typed}
                    onChange={(event) => setTyped(event.target.value)}
                  />
                  <button
                    type="submit"
                    className="button-plain self-start"
                    disabled={pending !== null || typed.trim().length < 3}
                  >
                    Find my first move
                  </button>
                </form>
              )}
            </>
          )}
          {live === false && (
            <p className="text-pollen">Voice is not connected on this server yet. The guided demo works now.</p>
          )}
          {!recorder.recording && (
            <button
              type="button"
              className={live === false ? "button-approve" : "py-2 text-mist underline underline-offset-4"}
              disabled={pending !== null}
              onClick={() => void work("acting", api.startDemo)}
            >
              Try the guided demo
            </button>
          )}
        </div>
      </section>

      {!recorder.recording && pending === null && (
        <LandingStory onStart={() => window.scrollTo({ top: 0, behavior: "smooth" })} />
      )}
    </main>
  );
}
