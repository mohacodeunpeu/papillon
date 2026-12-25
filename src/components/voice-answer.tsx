"use client";

import { useCallback, useEffect, useEffectEvent, useState } from "react";
import { api, messageOf } from "@/lib/client";
import type { Action, Run } from "@/lib/domain";
import { MicButton } from "./mic-button";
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
    <div className="flex min-w-0 flex-1 items-center gap-4">
      <MicButton
        label={recorder.recording ? "Finish my answer" : "Answer by voice"}
        recording={recorder.recording}
        level={recorder.level}
        busy={thinking}
        disabled={thinking || (disabled && !recorder.recording)}
        onClick={() => (recorder.recording ? recorder.stop() : listen())}
      />
      <div role="status" className="min-w-0 text-sm leading-snug text-mist sm:text-base">
        {recorder.recording ? (
          <p className="text-pollen">Listening</p>
        ) : (
          <>
            {heard && <p className="line-clamp-2 text-ink">“{heard}”</p>}
            <p>
              {thinking
                ? "Checking your answer"
                : note || (!heard && "Say “yes, do it”, “not this one” or “make it 6 pm”")}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
