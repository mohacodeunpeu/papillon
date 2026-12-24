"use client";

import { useCallback, useEffect, useEffectEvent, useState } from "react";
import { api, messageOf } from "@/lib/client";
import type { Action, Run } from "@/lib/domain";
import { useRecorder } from "./use-recorder";

interface Props {
  runId: string;
  taskId: string;
  action: Action;
  disabled: boolean;
  /** Opens the microphone by itself once PAPILLON has finished asking. */
  autoListen: boolean;
  onListen: () => void;
  onBusy: (busy: boolean) => void;
  onRun: (run: Run) => void;
  onChange: (action: Action) => void;
}

/** Answers "Shall I do it?" by voice: yes, no, or a change. Any doubt leaves the action untouched. */
export function VoiceAnswer({
  runId,
  taskId,
  action,
  disabled,
  autoListen,
  onListen,
  onBusy,
  onRun,
  onChange,
}: Props) {
  const [heard, setHeard] = useState("");
  const [note, setNote] = useState("");
  const [thinking, setThinking] = useState(false);

  const onAudio = useCallback(
    async (audio: Blob) => {
      setThinking(true);
      onBusy(true);
      try {
        const words = await api.transcribe(audio);
        setHeard(words);
        const result = await api.reply(runId, taskId, action, words);
        if (result.kind === "approved" || result.kind === "skipped") {
          onRun(result.run);
        } else if (result.kind === "changed") {
          onChange(result.action);
          setNote("Changed, not done yet. Check it, then say yes.");
        } else {
          setNote("I was not sure that was a yes, so I did nothing. Say yes, no, or what to change.");
        }
      } catch (error) {
        setNote(messageOf(error));
      } finally {
        setThinking(false);
        onBusy(false);
      }
    },
    [action, onBusy, onChange, onRun, runId, taskId],
  );

  const recorder = useRecorder(onAudio, setNote, { stopOnSilence: true });

  const listen = () => {
    setHeard("");
    setNote("");
    onListen();
    void recorder.start();
  };

  const autoStart = useEffectEvent(() => {
    if (!disabled && !recorder.recording) void recorder.start();
  });
  useEffect(() => {
    if (autoListen) autoStart();
  }, [autoListen]);

  return (
    <div className="mt-6 rounded-2xl border border-line bg-night p-4 sm:flex sm:items-center sm:gap-5">
      <button
        type="button"
        className="button-plain w-full shrink-0 border-pollen/60 sm:w-auto"
        style={{ boxShadow: recorder.recording ? `0 0 0 ${2 + recorder.level * 12}px #ffbe5c55` : undefined }}
        disabled={thinking || (disabled && !recorder.recording)}
        onClick={() => (recorder.recording ? recorder.stop() : listen())}
      >
        {recorder.recording ? "Listening. Tap to finish" : thinking ? "Checking your answer" : "Answer by voice"}
      </button>
      <div role="status" className="mt-3 text-mist sm:mt-0">
        {heard && <p className="text-ink">“{heard}”</p>}
        <p>{note || (!heard && "Say “yes, do it”, “not this one”, or “make it 6 pm”.")}</p>
      </div>
    </div>
  );
}
