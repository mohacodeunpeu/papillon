"use client";

import { useEffect, useRef } from "react";
import { Butterfly } from "../butterfly";
import { createRenderer } from "./renderer";

interface Place {
  element: HTMLElement;
  form: number;
  hash?: string;
}

/** One butterfly lives behind every page and flies between the places reserved for it. */
const stage = { places: new Set<Place>(), level: 0, speaking: false, burst: 0 };

/** Microphone level from 0 to 1. The wings and the cloud move with the voice. */
export const setStageLevel = (level: number) => {
  stage.level = level;
};
export const setStageSpeaking = (speaking: boolean) => {
  stage.speaking = speaking;
};
/** A flash of particles, used only when an action has been verified. */
export const burstStage = () => {
  stage.burst = 1;
};

/** Same hue as the drawn butterfly of that receipt, as an offset from the default blue. */
const hueOf = (hash?: string) =>
  hash ? ((190 + (parseInt(hash.slice(0, 2), 16) / 255) * 75 - 212) * Math.PI) / 180 : 0;

function currentPlace(): { place: Place; box: DOMRect } | null {
  let best: { place: Place; box: DOMRect } | null = null;
  let nearest = Infinity;
  for (const place of stage.places) {
    const box = place.element.getBoundingClientRect();
    if (box.width === 0 || box.bottom < 0 || box.top > window.innerHeight) continue;
    const distance = Math.abs(box.top + box.height / 2 - window.innerHeight / 2);
    if (distance < nearest) {
      nearest = distance;
      best = { place, box };
    }
  }
  return best;
}

export function Stage() {
  const canvas = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const surface = canvas.current;
    if (!surface) return;
    const renderer = createRenderer(surface);
    if (!renderer) {
      document.documentElement.dataset.stage = "off";
      return;
    }
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    const view = {
      x: window.innerWidth / 2, y: window.innerHeight * 0.35, scale: 60, form: 0,
      opacity: 0, level: 0, burst: 0, hue: 0, flap: 0, lean: [0, 0] as [number, number],
    };
    const pointer = { x: 0, y: 0 };
    let previous = performance.now();
    let time = 0;
    let handle = 0;

    const onPointer = (event: PointerEvent) => {
      pointer.x = event.clientX / window.innerWidth - 0.5;
      pointer.y = event.clientY / window.innerHeight - 0.5;
    };
    const tick = (now: number) => {
      const step = Math.min(0.05, (now - previous) / 1000);
      previous = now;
      const calm = still.matches;
      const ease = (speed: number) => (calm ? 1 : 1 - Math.exp(-speed * step));
      const target = currentPlace();
      if (target) {
        const { box, place } = target;
        view.x += (box.left + box.width / 2 - view.x) * ease(7);
        view.y += (box.top + box.height / 2 - view.y) * ease(9);
        view.scale += (Math.min(box.width / 2, box.height / 1.35) - view.scale) * ease(3.5);
        view.form += (place.form - view.form) * ease(1.7);
        view.hue += (hueOf(place.hash) - view.hue) * ease(2);
      }
      view.opacity += ((target ? 1 : 0.25) - view.opacity) * ease(2.5);
      if (!target) view.form += (0 - view.form) * ease(1);

      if (!calm) time += step;
      const voice = stage.speaking ? 0.28 + 0.2 * Math.sin(time * 9) * Math.sin(time * 3.1) : stage.level;
      view.level += ((calm ? 0 : voice) - view.level) * ease(14);
      view.burst = calm ? 0 : Math.max(view.burst * Math.exp(-2.6 * step), stage.burst);
      stage.burst = 0;
      view.flap += step * (1.7 + view.level * 7);
      view.lean[0] += (pointer.x * 0.5 - view.lean[0]) * ease(3);
      view.lean[1] += (pointer.y * 0.25 - view.lean[1]) * ease(3);
      const beat = 0.5 + 0.5 * Math.sin(view.flap);

      renderer.draw({
        center: [view.x, view.y],
        scale: view.scale,
        time,
        flap: calm ? 0.25 : 0.1 + 0.8 * beat * beat,
        form: view.form,
        level: view.level,
        burst: view.burst,
        lean: view.lean,
        opacity: view.opacity,
        hue: view.hue * Math.max(0, view.form * 2 - 1),
      });
      handle = requestAnimationFrame(tick);
    };

    renderer.resize();
    window.addEventListener("resize", renderer.resize);
    window.addEventListener("pointermove", onPointer, { passive: true });
    handle = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(handle);
      window.removeEventListener("resize", renderer.resize);
      window.removeEventListener("pointermove", onPointer);
      renderer.dispose();
    };
  }, []);

  return <canvas ref={canvas} aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 h-lvh w-full" />;
}

/** Reserves a place for the butterfly. `form` runs from 0, scattered, to 1, wings open. */
export function StagePlace({ form, hash, className }: { form: number; hash?: string; className?: string }) {
  const element = useRef<HTMLDivElement | null>(null);
  const place = useRef<Place | null>(null);

  useEffect(() => {
    if (!element.current) return;
    const mine: Place = { element: element.current, form: 0 };
    place.current = mine;
    stage.places.add(mine);
    return () => {
      stage.places.delete(mine);
    };
  }, []);
  useEffect(() => {
    if (place.current) Object.assign(place.current, { form, hash });
  }, [form, hash]);

  return (
    <div ref={element} aria-hidden="true" className={className}>
      <Butterfly open={form} hash={hash} className="stage-fallback mx-auto h-full" />
    </div>
  );
}
