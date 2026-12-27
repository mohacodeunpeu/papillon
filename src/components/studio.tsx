"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { chime, VERIFIED } from "@/lib/chime";
import { api, messageOf, type AppState } from "@/lib/client";
import type { Action, Run, RunState } from "@/lib/domain";
import { DEFAULT_LANGUAGE, languageOf, LANGUAGE_CODES, matchLanguage, type LanguageCode } from "@/lib/languages";
import type { PlanProgress } from "@/lib/sarvam/plan";
import { Composer, type Attachment } from "./composer";
import { FocusSprint } from "./focus-sprint";
import { LandingStory } from "./landing-story";
import { Move } from "./move";
import { OnTime, ring, useOnTime, type Soon } from "./on-time";
import { OpenWork } from "./open-work";
import { PlanReveal } from "./plan-reveal";
import { ReceiptCard } from "./receipt-card";
import { burstStage, setStageSpeaking, StagePlace } from "./stage/stage";
import { Timeline } from "./timeline";
import { useRecorder } from "./use-recorder";

/** One silent sample. Playing it during a tap lets iPhones play the spoken replies that follow. */
const SILENCE = "data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==";

const RUN_KEY = "papillon.run";
const LANGUAGE_KEY = "papillon.language";

/** The language chosen last time on this device, or the first one of the browser that PAPILLON knows. */
function preferredLanguage(): LanguageCode {
  const chosen = localStorage.getItem(LANGUAGE_KEY);
  return LANGUAGE_CODES.find((code) => code === chosen) ?? matchLanguage(navigator.languages);
}

/** Used when the user shows a document and says nothing about it. */
const DOCUMENT_ONLY = "Help me deal with this document.";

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

/** In the visitor's own time. The budget starts again at midnight UTC. */
const clock = (moment: string) => new Date(moment).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

const NOTHING_SOON: Soon[] = [];

type Pending = "transcribing" | "planning" | "acting" | null;

export function Studio() {
  const [state, setState] = useState<AppState | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [language, setLanguage] = useState<LanguageCode>(DEFAULT_LANGUAGE);
  const [heard, setHeard] = useState("");
  const [typed, setTyped] = useState("");
  const [attachment, setAttachment] = useState<Attachment | null>(null);
  const [progress, setProgress] = useState<PlanProgress | null>(null);
  /** The ranking is shown for a moment before the first move takes the screen. */
  const [revealing, setRevealing] = useState(false);
  const [pending, setPending] = useState<Pending>(null);
  const [error, setError] = useState("");
  const [speaking, setSpeaking] = useState(false);
  /** The task PAPILLON has just finished asking about, so the microphone can open for the answer. */
  const [asked, setAsked] = useState<string | null>(null);
  /** A block the user does not want to start now. It is asked about again once its time has passed. */
  const [passed, setPassed] = useState<string | null>(null);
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
      .then((loaded) => {
        if (!current) return;
        setState(loaded);
        setLanguage(preferredLanguage());
        if (loaded.problem) setError(loaded.problem);
      })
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

  const refresh = useCallback(() => void api.state().then(setState).catch(() => undefined), []);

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
      if (result.state === "REPORT") {
        burstStage();
        // The result can be a calendar block, and this tab may still be open when its time comes.
        refresh();
        if (!voice.current) chime(VERIFIED);
      }
      window.scrollTo(0, 0);
      if (voice.current && result.mode === "live" && result.state !== "FAILED") void say(result);
    },
    [refresh, say],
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
    async (words: string) => {
      const intention = words.trim() || DOCUMENT_ONLY;
      setHeard(intention);
      setProgress(null);
      const planned = await work("planning", () => api.start(intention, attachment ?? undefined, language, setProgress));
      // Keep the words on screen if planning fails, so the user never has to repeat them.
      if (!planned) return setTyped(words);
      setRevealing(true);
      setAttachment(null);
      setTyped("");
    },
    [attachment, language, work],
  );
  const onRevealed = useCallback(() => setRevealing(false), []);

  const onAudio = useCallback(
    async (audio: Blob) => {
      setError("");
      setPending("transcribing");
      voice.current = true;
      try {
        await plan(await api.transcribe(audio, language));
      } catch (cause) {
        setError(messageOf(cause));
        setPending(null);
      }
    },
    [language, plan],
  );

  const recorder = useRecorder(onAudio, setError);

  const goHome = () => {
    hush();
    sessionStorage.removeItem(RUN_KEY);
    voice.current = false;
    setRun(null);
    setError("");
    window.scrollTo(0, 0);
    refresh();
  };

  const onTime = useOnTime(
    state?.soon ?? NOTHING_SOON,
    () => {
      ring();
      // A finished receipt makes room for the work. Anything unfinished stays on screen.
      if (run?.state === "REPORT" && pending === null) goHome();
    },
    refresh,
  );
  const waiting = onTime && onTime.block.taskId !== passed ? onTime : null;

  const startDemo = async () => {
    setHeard("");
    setProgress(null);
    if (await work("acting", () => api.startDemo(setProgress))) setRevealing(true);
  };

  const resume = (runId: string) =>
    void work("acting", async () => {
      const held = await api.get(runId);
      return held.state === "REPORT" || held.state === "FAILED" ? api.advance(runId) : held;
    });

  const settleOpenWork = async (task: () => Promise<unknown>) => {
    setError("");
    try {
      await task();
      setState(await api.state());
    } catch (cause) {
      setError(messageOf(cause));
    }
  };

  const alert = error && (
    <p role="alert" className="rounded-2xl border border-alarm/50 bg-dusk px-5 py-3 text-left text-alarm">
      {error}
    </p>
  );

  if (pending === "planning" || (run && revealing)) {
    const ready = revealing ? run : null;
    return (
      <PlanReveal
        heard={ready?.intention ?? heard}
        language={ready ? (ready.language ?? DEFAULT_LANGUAGE) : language}
        progress={progress}
        run={ready}
        onDone={onRevealed}
      />
    );
  }

  const task = run?.tasks.find((candidate) => candidate.id === run.currentTaskId);
  if (run && (task || run.state === "REPORT")) {
    const receipt = run.receipts.at(-1);
    const act = (job: () => Promise<Run>) => void work("acting", job);
    const busy = pending !== null;

    if (run.state === "EXECUTE" && run.focus && task?.action.tool === "focus_sprint") {
      return (
        <main className="mx-auto max-w-5xl space-y-5 px-5 pb-24">
          {alert}
          <FocusSprint
            run={run}
            action={task.action}
            startedAt={run.focus.startedAt}
            busy={busy}
            onFinish={(outcome) => act(() => api.finishSprint(run.id, outcome))}
            onAbandon={() => act(() => api.abandonSprint(run.id))}
          />
        </main>
      );
    }

    const shown: RunState = pending === "acting" && run.state === "APPROVAL" ? "EXECUTE" : run.state;
    const finished = run.tasks.filter((candidate) => candidate.status === "done").length;
    const reported = run.state === "REPORT" && receipt;
    return (
      <main className="mx-auto max-w-6xl px-5 pb-52">
        <Timeline state={shown} events={run.events} />
        <div className="mt-4 grid gap-6 lg:mt-8 lg:grid-cols-[5fr_6fr] lg:gap-14">
          {/* On a phone the chrysalis hangs beside the title, so the prepared result starts on the first screen. */}
          <aside
            className={`lg:sticky lg:top-6 lg:block lg:self-start ${reported ? "" : "grid grid-cols-[5.5rem_1fr] gap-x-4"}`}
          >
            <StagePlace
              form={FORM[shown]}
              hash={reported ? receipt.evidence.sha256 : undefined}
              className={`w-full ${reported ? "h-[26svh] lg:h-[62svh]" : "row-span-2 h-40 lg:h-[34svh]"}`}
            />
            {run.state === "APPROVAL" && task && (
              <div key={task.id} className="arrive mt-2 lg:mt-6">
                <p className="font-semibold text-pollen">
                  {run.receipts.length > 0 ? "Next move" : "First move"}
                  {run.tasks.length > 1 && (
                    <span className="ml-3 font-normal text-mist">
                      {finished} of {run.tasks.length} done
                    </span>
                  )}
                </p>
                <h1 lang={languageOf(run.language).html} className="mt-1.5 text-2xl font-bold leading-[1.06] tracking-tight sm:text-4xl lg:text-[2.75rem]">
                  {task.title}
                </h1>
                <p lang={languageOf(run.language).html} className="mt-2.5 max-w-prose text-mist sm:text-lg lg:mt-4">{task.reason}</p>
                {run.source && <p className="mt-3 text-sm text-mist">Prepared from {run.source}</p>}
              </div>
            )}
            {run.mode === "demo" && !reported && (
              <p className="col-start-2 mt-2 text-sm text-pollen">Guided demo. Scripted plan, real actions.</p>
            )}
            {run.mode === "live" && !busy && run.state !== "FAILED" && (
              <button type="button" className="link col-start-2 justify-self-start" onClick={() => (speaking ? hush() : void say(run))}>
                {speaking ? "Stop the voice" : "Hear it"}
              </button>
            )}
          </aside>

          <div className="space-y-5" aria-busy={busy}>
            {alert}
            {run.state === "APPROVAL" && task && (
              <Move
                key={task.id}
                run={run}
                task={task}
                busy={busy}
                onApprove={(action: Action) => act(() => api.approve(run.id, task.id, action))}
                onSkip={() => act(() => api.skip(run.id, task.id))}
                onLater={goHome}
                autoListen={asked === task.id}
                onListen={listening}
                onRun={onSpokenAnswer}
              />
            )}
            {reported && (
              <>
                <ReceiptCard key={receipt.id} receipt={receipt} />
                <div className="dock">
                  <div className="dock-bar">
                    {receipt.next ? (
                      <>
                        <p className="hidden min-w-0 flex-1 truncate pl-3 text-mist sm:block">
                          Next: <span className="text-ink">{receipt.next.title}</span>
                        </p>
                        <button type="button" className="link px-3" onClick={goHome}>
                          Enough for now
                        </button>
                        <button
                          type="button"
                          className="button-approve min-h-14 flex-1 sm:flex-none sm:px-8"
                          disabled={busy}
                          onClick={() => act(() => api.advance(run.id))}
                        >
                          Next move
                        </button>
                      </>
                    ) : (
                      <>
                        <p className="hidden flex-1 pl-3 text-mist sm:block">Everything in this plan is done.</p>
                        <button type="button" className="button-approve min-h-14 w-full sm:w-auto sm:px-8" onClick={goHome}>
                          Start something new
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </>
            )}
            {run.state === "FAILED" && (
              <section className="panel">
                <h1 className="text-3xl font-semibold">That did not work</h1>
                <p className="mt-2 text-mist">{run.events.at(-1)?.detail}. No receipt was issued.</p>
                <div className="mt-6 flex flex-wrap items-center gap-5">
                  <button
                    type="button"
                    className="button-approve"
                    disabled={busy}
                    onClick={() => act(() => api.advance(run.id))}
                  >
                    Review it again
                  </button>
                  <button type="button" className="link" onClick={goHome}>
                    Keep it for later
                  </button>
                </div>
              </section>
            )}
          </div>
        </div>
      </main>
    );
  }

  const live = state?.live;
  const quiet = !recorder.recording && pending === null;
  return (
    <main>
      <section className="mx-auto flex min-h-[calc(100svh-5rem)] max-w-5xl flex-col items-center px-5 pb-16 text-center">
        <StagePlace
          form={recorder.recording ? 0.12 : pending ? 0.3 : 1}
          className="h-[34svh] min-h-56 w-full sm:h-[42svh]"
        />
        {quiet && waiting ? (
          <OnTime
            block={waiting.block}
            early={waiting.early}
            busy={pending !== null}
            onStart={() => void work("acting", () => api.startOnTime(waiting.block.runId, waiting.block.taskId))}
            onLater={() => setPassed(waiting.block.taskId)}
          />
        ) : quiet ? (
          <>
            <h1 className="text-5xl font-extrabold leading-[0.95] tracking-tight sm:text-7xl lg:text-[5.5rem]">
              Don’t just plan it. <span className="text-morpho">Do it.</span>
            </h1>
            <p className="mt-5 max-w-xl text-lg text-mist">
              Say what is weighing on you, or photograph it. PAPILLON prepares the first move and finishes it when you say
              yes.
            </p>
          </>
        ) : (
          <h1 className="text-4xl font-bold tracking-tight sm:text-6xl">
            {recorder.recording ? "Let it all out." : "One moment."}
          </h1>
        )}

        <div className="mt-8 w-full max-w-2xl space-y-5">
          {alert}
          {live && (
            <Composer
              language={language}
              onLanguage={(chosen) => {
                localStorage.setItem(LANGUAGE_KEY, chosen);
                setLanguage(chosen);
              }}
              text={typed}
              onText={setTyped}
              attachment={attachment}
              onAttachment={setAttachment}
              recorder={recorder}
              busy={pending !== null}
              transcribing={pending === "transcribing"}
              onMic={() => {
                unlockAudio();
                void recorder.start();
              }}
              onSubmit={() => {
                voice.current = false;
                void plan(typed);
              }}
              onError={setError}
            />
          )}
          {live === false && (
            <p className="text-pollen">
              {state?.liveAgainAt
                ? `Today’s budget for real Sarvam calls is used up. It is back at ${clock(state.liveAgainAt)}. `
                : "Live mode is not available right now. "}
              The guided demo is ready, and it runs in your browser.
            </p>
          )}
          {quiet && (
            <button
              type="button"
              className={live === false ? "button-approve min-h-14 px-10" : "link"}
              onClick={() => void startDemo()}
            >
              Try the guided demo
            </button>
          )}
        </div>

        {quiet && state && (
          <OpenWork
            work={state}
            busy={pending !== null}
            onResume={resume}
            onLetGo={(runId) => settleOpenWork(() => api.letGo(runId))}
            onHappened={(runId, taskId) => settleOpenWork(() => api.followUp(runId, taskId, "happened"))}
            onMove={(runId, taskId) => void work("acting", () => api.followUp(runId, taskId, "moved"))}
          />
        )}
      </section>

      {quiet && <LandingStory onStart={() => window.scrollTo({ top: 0, behavior: "smooth" })} />}
    </main>
  );
}
