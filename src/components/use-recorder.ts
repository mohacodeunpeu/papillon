"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { setStageLevel } from "./stage/stage";

/** Saaras accepts up to 30 seconds per request, so stop just before that. */
export const MAX_SECONDS = 28;

/** Short answers end by themselves after a pause. */
const SPEECH_LEVEL = 0.12;
const PAUSE_SECONDS = 1.4;
const NO_SPEECH_SECONDS = 8;

const TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];

interface Session {
  recorder: MediaRecorder;
  stream: MediaStream;
  context: AudioContext;
  frame: number;
  keep: boolean;
}

function release(session: Session) {
  cancelAnimationFrame(session.frame);
  session.stream.getTracks().forEach((track) => track.stop());
  void session.context.close();
}

export function useRecorder(
  onAudio: (audio: Blob) => void,
  onError: (message: string) => void,
  { stopOnSilence = false }: { stopOnSilence?: boolean } = {},
) {
  const [recording, setRecording] = useState(false);
  const [level, setLevel] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const session = useRef<Session | null>(null);
  const starting = useRef(false);

  const finish = useCallback((keep: boolean) => {
    const active = session.current;
    if (!active || active.recorder.state === "inactive") return;
    active.keep = keep;
    active.recorder.stop();
  }, []);

  const start = useCallback(async () => {
    if (session.current || starting.current) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      onError("This browser cannot record audio. Type it instead.");
      return;
    }
    starting.current = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
      });
      const mimeType = TYPES.find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const context = new AudioContext();
      // Safari can open it suspended. The level then reads zero, which is not the same as silence.
      void context.resume().catch(() => {});
      const analyser = context.createAnalyser();
      analyser.fftSize = 512;
      context.createMediaStreamSource(stream).connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);
      const chunks: Blob[] = [];
      const active: Session = { recorder, stream, context, frame: 0, keep: true };
      const startedAt = performance.now();
      let lastSpeech: number | null = null;

      const tick = () => {
        analyser.getByteTimeDomainData(samples);
        const power = samples.reduce((sum, value) => sum + ((value - 128) / 128) ** 2, 0) / samples.length;
        const loudness = Math.min(1, Math.sqrt(power) * 5);
        setLevel(loudness);
        setStageLevel(loudness);
        const elapsed = (performance.now() - startedAt) / 1000;
        setSeconds(Math.floor(elapsed));
        if (loudness > SPEECH_LEVEL) lastSpeech = elapsed;
        const paused = lastSpeech !== null && elapsed - lastSpeech > PAUSE_SECONDS;
        const silent = context.state === "running" && lastSpeech === null && elapsed > NO_SPEECH_SECONDS;
        if (elapsed >= MAX_SECONDS || (stopOnSilence && paused)) finish(true);
        else if (stopOnSilence && silent) finish(false);
        else active.frame = requestAnimationFrame(tick);
      };

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onstop = () => {
        release(active);
        session.current = null;
        setRecording(false);
        setLevel(0);
        setStageLevel(0);
        setSeconds(0);
        if (active.keep) onAudio(new Blob(chunks, { type: recorder.mimeType }));
      };
      session.current = active;
      recorder.start();
      setRecording(true);
      active.frame = requestAnimationFrame(tick);
    } catch (error) {
      const denied = error instanceof DOMException && error.name === "NotAllowedError";
      onError(
        denied
          ? "Microphone access is blocked. Allow it in your browser settings, or type instead."
          : "The microphone could not be opened. Type it instead.",
      );
    } finally {
      starting.current = false;
    }
  }, [finish, onAudio, onError, stopOnSilence]);

  useEffect(
    () => () => {
      const active = session.current;
      if (!active) return;
      active.recorder.onstop = null;
      release(active);
      setStageLevel(0);
      session.current = null;
    },
    [],
  );

  return { recording, level, seconds, start, stop: () => finish(true), cancel: () => finish(false) };
}
