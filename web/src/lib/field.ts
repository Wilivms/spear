import type { Point } from "./shapes";

export type Scene =
  | { kind: "flock"; color: string }
  | { kind: "shape"; color: string; points: Point[]; anchor: () => DOMRect | null }
  | { kind: "gate"; color: string; rejectShare: number; anchor: () => DOMRect | null };

type Particle = { x: number; y: number; vx: number; vy: number; seed: number; lane: number; pace: number; rejected: boolean; heat: number };

const REJECT = [217, 83, 74];
const GATE_SHARE = 0.45;
const inGate = (p: Particle) => (p.lane * 997.3) % 1 < GATE_SHARE;

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export class Field {
  private particles: Particle[] = [];
  private scene: Scene = { kind: "flock", color: "#ECEAE3" };
  private color: [number, number, number] = [236, 234, 227];
  private target: [number, number, number] = [236, 234, 227];
  private ctx: CanvasRenderingContext2D;
  private width = 0;
  private height = 0;
  private dpr = 1;
  private time = 0;
  private frame = 0;
  private pointer = { x: -9999, y: -9999 };

  constructor(private canvas: HTMLCanvasElement, private reduced: boolean) {
    this.ctx = canvas.getContext("2d")!;
    this.resize();
    const count = Math.round(Math.min(2600, Math.max(700, (this.width * this.height) / 520)));
    for (let i = 0; i < count; i++) {
      this.particles.push({ x: Math.random() * this.width, y: Math.random() * this.height, vx: 0, vy: 0, seed: Math.random(), lane: Math.random(), pace: Math.random(), rejected: false, heat: 0 });
    }
  }

  get size() {
    return this.particles.length;
  }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = this.width * this.dpr;
    this.canvas.height = this.height * this.dpr;
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  setPointer(x: number, y: number) {
    this.pointer = { x, y };
  }

  setScene(scene: Scene) {
    this.scene = scene;
    this.target = hexToRgb(scene.color);
    if (scene.kind === "gate") {
      this.particles.forEach((p) => {
        p.rejected = p.seed < scene.rejectShare;
        p.heat = 0;
        const rect = scene.anchor();
        if (rect) {
          p.x = rect.left + p.pace * rect.width * (p.rejected ? 0.5 : 1);
          p.y = rect.top + p.lane * rect.height;
          p.vx = 1;
        }
      });
    } else {
      this.particles.forEach((p) => {
        p.rejected = false;
        p.heat = 0;
      });
    }
    if (this.reduced) this.settle();
  }

  private settle() {
    for (let i = 0; i < 240; i++) this.step(1);
    this.draw();
  }

  start() {
    if (this.reduced) {
      this.settle();
      return () => undefined;
    }
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(2, (now - last) / 16.67);
      last = now;
      this.step(dt);
      this.draw();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }

  private step(dt: number) {
    this.time += 0.004 * dt;
    this.frame++;
    for (let c = 0; c < 3; c++) this.color[c] += (this.target[c] - this.color[c]) * 0.06 * dt;
    const scene = this.scene;
    const rect = scene.kind !== "flock" ? scene.anchor() : null;

    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      let ax = 0;
      let ay = 0;
      if (scene.kind === "shape" && rect) {
        const point = scene.points[i % scene.points.length];
        const tx = rect.left + point[0] * rect.width;
        const ty = rect.top + point[1] * rect.height;
        ax = (tx - p.x) * 0.012;
        ay = (ty - p.y) * 0.012;
        p.vx *= 0.84;
        p.vy *= 0.84;
      } else if (scene.kind === "gate" && rect) {
        const gateX = rect.left + rect.width * 0.5;
        const lane = rect.top + 6 + p.lane * (rect.height - 12);
        const cruise = 0.9 + p.pace * 1.3;
        ay = (lane - p.y) * 0.02;
        p.vy *= 0.85;
        if (p.heat > 0.05) {
          ax = -0.02;
          p.vx *= 0.99;
        } else {
          const speed = p.x > gateX ? cruise * 0.45 : cruise;
          ax = (speed - p.vx) * 0.08;
          if (p.rejected && p.x > gateX - 3 && p.x < gateX + 6) {
            p.x = gateX - 4;
            p.vx = -1.2 - p.pace * 1.4;
            p.vy = (p.lane - 0.5) * 1.6;
            p.heat = 1;
          }
        }
        if (p.x > rect.right || p.x < rect.left - 6 || (p.heat > 0 && p.heat < 0.12)) {
          p.x = rect.left - p.pace * 4;
          p.y = lane;
          p.vx = cruise;
          p.heat = 0;
        }
      } else {
        const angle = Math.sin(p.x * 0.0021 + this.time * 3) * 2.4 + Math.cos(p.y * 0.0027 - this.time * 2) * 2.1 + p.seed * 0.6;
        ax = Math.cos(angle) * 0.045;
        ay = Math.sin(angle) * 0.045;
        ax += (this.width * 0.5 - p.x) * 0.00002;
        ay += (this.height * 0.5 - p.y) * 0.00002;
        p.vx *= 0.97;
        p.vy *= 0.97;
      }
      const dx = p.x - this.pointer.x;
      const dy = p.y - this.pointer.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < 6400) {
        const push = (1 - d2 / 6400) * 0.9;
        ax += (dx / Math.sqrt(d2 + 1)) * push;
        ay += (dy / Math.sqrt(d2 + 1)) * push;
      }
      p.vx += ax * dt;
      p.vy += ay * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (scene.kind === "flock") {
        if (p.x < -10) p.x = this.width + 10;
        if (p.x > this.width + 10) p.x = -10;
        if (p.y < -10) p.y = this.height + 10;
        if (p.y > this.height + 10) p.y = -10;
      }
      p.heat *= scene.kind === "gate" ? 0.985 : 0.995;
    }
  }

  private draw() {
    const { ctx } = this;
    ctx.clearRect(0, 0, this.width, this.height);
    const [r, g, b] = this.color.map(Math.round);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.globalAlpha = 0.85;
    const gate = this.scene.kind === "gate";
    for (const p of this.particles) {
      if (p.heat > 0.05) continue;
      if (gate && !inGate(p)) continue;
      const s = 1 + p.seed * 0.9;
      ctx.fillRect(p.x, p.y, s, s);
    }
    ctx.fillStyle = `rgb(${REJECT.join(",")})`;
    for (const p of this.particles) {
      if (p.heat <= 0.05) continue;
      if (gate && !inGate(p)) continue;
      ctx.globalAlpha = Math.min(1, p.heat + 0.2);
      ctx.fillRect(p.x, p.y, 1.8, 1.8);
    }
    ctx.globalAlpha = 1;
  }
}

let instance: Field | null = null;
const pending: Scene[] = [];

export function registerField(field: Field | null) {
  instance = field;
  if (field && pending.length) field.setScene(pending.pop()!);
  pending.length = 0;
}

export function setScene(scene: Scene) {
  if (instance) instance.setScene(scene);
  else pending.push(scene);
}

export function fieldSize() {
  return instance?.size ?? 1600;
}
