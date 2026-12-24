import { sampleButterfly, STRIDE } from "./wings";

/**
 * The butterfly is one cloud of particles with three shapes, chosen by `form`:
 *   0    scattered   what the user is carrying
 *   0.5  chrysalis   one move, prepared and held, in the amber that means "waiting for you"
 *   1    butterfly   done
 */
const VERTEX = `
attribute vec2 aWing;
attribute vec3 aColor;
attribute float aKind;
attribute vec4 aRandom;
uniform vec2 uView;
uniform vec2 uCenter;
uniform float uScale;
uniform float uTime;
uniform float uFlap;
uniform float uForm;
uniform float uLevel;
uniform float uBurst;
uniform float uDpr;
uniform vec2 uLean;
varying vec4 vColor;

const float TAU = 6.2831853;

mat2 turn(float angle) {
  float c = cos(angle);
  float s = sin(angle);
  return mat2(c, -s, s, c);
}

void main() {
  float late = aRandom.x * 0.45;
  float gather = smoothstep(late, late + 0.55, clamp(uForm / 0.48, 0.0, 1.0));
  float unfold = smoothstep(late, late + 0.55, clamp((uForm - 0.5) / 0.5, 0.0, 1.0));
  float drift = uTime * (0.12 + aRandom.y * 0.2);

  float polar = aRandom.y * TAU + drift;
  float reach = 0.25 + 1.55 * sqrt(aRandom.z);
  vec3 scattered = vec3(cos(polar) * reach * 1.1, sin(polar) * reach * 0.8, (aRandom.x - 0.5) * 1.6);
  // Several currents pull against each other, so the cloud looks restless and never settles.
  scattered.x += 0.34 * sin(scattered.y * 3.1 + uTime * 0.5) + 0.12 * sin(scattered.y * 8.0 - uTime * 0.8);
  scattered.y += 0.3 * sin(scattered.x * 2.7 - uTime * 0.42) + 0.1 * sin(scattered.x * 9.0 + uTime * 0.7);
  scattered += 0.06 * sin(vec3(1.7, 2.3, 1.9) * uTime * 0.5 + aRandom.xyz * TAU);
  scattered *= 1.0 + uLevel * 0.5 * aRandom.w;

  // A pupa hangs from a silk thread: narrow at the top, widest where the wings are folded.
  float drop = aRandom.z;
  float girth = 0.57 * pow(drop, 0.72) * pow(1.0 - drop, 0.36);
  girth *= 1.0 + 0.05 * sin(drop * 58.0) * step(drop, 0.46) + 0.03 * sin(uTime * 1.8);
  float spin = aRandom.y * TAU + uTime * 0.3;
  float facing = sin(spin);
  float shell = 1.0 + uLevel * 0.6 * aRandom.x;
  vec3 cocoon = vec3(cos(spin) * girth * shell, 0.66 - drop * 1.32, facing * girth * shell);
  float rim = 0.17 + 0.83 * pow(1.0 - abs(facing), 2.2);
  float inside = step(aRandom.x, 0.34);
  float thread = step(0.984, aRandom.x);
  // The wings are already there, folded, and shine faintly through the shell.
  vec3 folded = vec3(sign(aWing.x) * pow(abs(aWing.x), 0.8) * 0.2, aWing.y * -0.42 - 0.2, 0.0);
  cocoon = mix(cocoon, folded, inside);
  cocoon = mix(cocoon, vec3(0.012 * sin(aRandom.z * 9.0 + uTime), 0.62 + aRandom.z * 2.4, 0.0), thread);
  float swing = 0.045 * sin(uTime * 0.8);
  cocoon.x += (cocoon.y - 0.66) * swing;

  float hinge = uFlap * (aWing.y > -0.02 ? 1.0 : 0.86);
  vec3 insect = vec3(aWing.x * cos(hinge), aWing.y, abs(aWing.x) * sin(hinge));
  if (aKind > 0.5) insect = vec3(aWing, 0.03 * aRandom.w);
  insect += 0.006 * sin(uTime * 2.0 + aRandom.xyz * TAU);
  insect.z += uLevel * 0.12 * sin(abs(aWing.x) * 16.0 - uTime * 14.0);
  insect.yz = turn(-0.42) * insect.yz;
  insect.xy = turn(0.07 * sin(uTime * 0.6)) * insect.xy;

  vec3 place = mix(mix(scattered, cocoon, gather), insect, unfold);
  float between = gather * (1.0 - gather) + unfold * (1.0 - unfold);
  place += between * 0.9 * (aRandom.yzw - 0.5);
  place += uBurst * normalize(aRandom.xyz - 0.5) * (0.3 + aRandom.w);
  place.y += 0.035 * sin(uTime * 0.9);
  place.xz = turn(uLean.x + 0.16 * sin(uTime * 0.37)) * place.xz;
  place.yz = turn(uLean.y) * place.yz;

  float depth = 1.0 / (1.0 - place.z * 0.28);
  vec2 pixel = uCenter + place.xy * vec2(1.0, -1.0) * uScale * depth;
  float size = (0.75 + 1.25 * aRandom.w * aRandom.w) * (0.75 + uScale / 420.0) * depth;

  vec3 dust = mix(vec3(0.42, 0.58, 1.0), vec3(1.0, 0.68, 0.36), step(0.62, aRandom.w));
  vec3 amber = mix(vec3(1.0, 0.56, 0.16), vec3(1.0, 0.86, 0.5), aRandom.w);
  float sheen = 0.5 + 0.5 * sin(hinge * 5.0 + abs(aWing.x) * 5.0 + aWing.y * 3.0 + uTime * 0.7);
  vec3 wing = aColor * (0.85 + 0.6 * sheen) + vec3(0.1, 0.0, 0.24) * (1.0 - sheen) * aColor.b;
  float gold = step(0.993, aRandom.w) * (1.0 - inside);
  float held = mix(rim * 0.62, 0.26 + 0.1 * sin(uTime * 1.3), inside);
  held = mix(mix(held, 0.5, thread), 1.4, gold);
  amber = mix(mix(amber, mix(aColor * aColor * 1.3, amber, 0.12), inside), vec3(1.0, 0.93, 0.74), gold);
  size *= 1.0 + 1.1 * gold * gather * (1.0 - unfold);
  vec3 color = mix(mix(dust, amber, gather), wing, unfold);
  float alpha = mix(mix(0.85, held, gather), 0.85, unfold);
  alpha *= 0.75 + 0.25 * sin(uTime * 2.4 + aRandom.x * 40.0);

  if (aKind > 2.5) {
    // Large and faint: together these are the light that the wings throw on the dark.
    size = uScale * (0.16 + 0.16 * aRandom.w);
    color = mix(amber, aColor, unfold);
    alpha = gather * (0.035 + 0.05 * uBurst + 0.03 * uLevel);
  } else if (aKind > 1.5) {
    vec2 float_ = vec2(aRandom.x + 0.02 * sin(uTime * 0.2 + aRandom.w * TAU), fract(aRandom.y - uTime * 0.006 * (0.4 + aRandom.z)));
    pixel = float_ * uView;
    size = 0.8 + 1.8 * aRandom.w;
    color = vec3(0.55, 0.72, 1.0);
    alpha = 0.32 * (0.5 + 0.5 * sin(uTime * (0.4 + aRandom.z) + aRandom.x * 30.0));
  }

  vColor = vec4(color, alpha);
  gl_Position = vec4(pixel / uView * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0);
  gl_PointSize = size * 2.0 * uDpr;
}`;

const FRAGMENT = `
precision mediump float;
uniform float uOpacity;
varying vec4 vColor;

void main() {
  float far = length(gl_PointCoord - 0.5) * 2.0;
  float glow = pow(max(0.0, 1.0 - far), 1.6);
  vec3 light = max(vec3(0.0), vColor.rgb) * vColor.a * glow * uOpacity;
  // Coverage follows brightness, so faint particles never darken the page behind them.
  gl_FragColor = vec4(light, max(light.r, max(light.g, light.b)));
}`;

const UNIFORMS = [
  "uView", "uCenter", "uScale", "uTime", "uFlap", "uForm", "uLevel",
  "uBurst", "uDpr", "uLean", "uOpacity",
] as const;

export interface Frame {
  center: [number, number];
  scale: number;
  time: number;
  flap: number;
  form: number;
  level: number;
  burst: number;
  lean: [number, number];
  opacity: number;
}

export interface Renderer {
  resize: () => void;
  /** Gives the particles the wings that belong to this receipt hash. */
  become: (hash: string | undefined) => void;
  draw: (frame: Frame) => void;
  dispose: () => void;
}

/** Returns null when WebGL is missing. The page then shows the drawn butterfly. */
export function createRenderer(canvas: HTMLCanvasElement): Renderer | null {
  const gl = canvas.getContext("webgl", { alpha: true, antialias: false, powerPreference: "low-power" });
  if (!gl) return null;
  const small = window.innerWidth < 768;
  const count = small ? 17_000 : 34_000;
  const particles = sampleButterfly(count);
  const program = gl.createProgram();
  if (!particles || !program) return null;

  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, particles, gl.STATIC_DRAW);
  let offset = 0;
  for (const [name, size] of [["aWing", 2], ["aColor", 3], ["aKind", 1], ["aRandom", 4]] as const) {
    const location = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, size, gl.FLOAT, false, STRIDE * 4, offset * 4);
    offset += size;
  }
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);
  gl.clearColor(0, 0, 0, 0);

  const at = Object.fromEntries(
    UNIFORMS.map((name) => [name, gl.getUniformLocation(program, name)]),
  ) as Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;
  let dpr = 1;

  return {
    resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(canvas.clientWidth * dpr);
      canvas.height = Math.round(canvas.clientHeight * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
    },
    become(hash) {
      const next = sampleButterfly(count, hash);
      if (next) gl.bufferData(gl.ARRAY_BUFFER, next, gl.STATIC_DRAW);
    },
    draw(frame) {
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(at.uView, canvas.clientWidth, canvas.clientHeight);
      gl.uniform2f(at.uCenter, ...frame.center);
      gl.uniform2f(at.uLean, ...frame.lean);
      gl.uniform1f(at.uScale, frame.scale);
      gl.uniform1f(at.uTime, frame.time);
      gl.uniform1f(at.uFlap, frame.flap);
      gl.uniform1f(at.uForm, frame.form);
      gl.uniform1f(at.uLevel, frame.level);
      gl.uniform1f(at.uBurst, frame.burst);
      gl.uniform1f(at.uDpr, dpr);
      gl.uniform1f(at.uOpacity, frame.opacity);
      gl.drawArrays(gl.POINTS, 0, count);
    },
    dispose() {
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    },
  };
}
