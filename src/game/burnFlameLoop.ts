/**
 * Общий цикл живого огня на canvas.
 * Крутится, только пока на экране есть хотя бы одна горящая цель.
 */

type Tongue = {
  x: number;
  w: number;
  h: number;
  phase: number;
  speed: number;
  sway: number;
};

type Ember = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
};

type Host = {
  canvas: HTMLCanvasElement;
  seed: number;
  tongues: Tongue[];
  embers: Ember[];
  lastSpawn: number;
};

const hosts = new Set<Host>();
let raf = 0;
let watchingVisibility = false;

function reducedMotion(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

function rand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeTongues(seed: number, count: number): Tongue[] {
  const next = rand(seed);
  const tongues: Tongue[] = [];
  for (let i = 0; i < count; i++) {
    tongues.push({
      x: 0.12 + (i + 0.5) / count * 0.76 + (next() - 0.5) * 0.06,
      w: 0.16 + next() * 0.12,
      h: 0.42 + next() * 0.28,
      phase: next() * Math.PI * 2,
      speed: 2.1 + next() * 1.8,
      sway: 0.04 + next() * 0.05,
    });
  }
  return tongues;
}

function fitCanvas(canvas: HTMLCanvasElement): { w: number; h: number; dpr: number } {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(rect.width));
  const h = Math.max(1, Math.round(rect.height));
  const bw = Math.max(1, Math.round(w * dpr));
  const bh = Math.max(1, Math.round(h * dpr));
  if (canvas.width !== bw || canvas.height !== bh) {
    canvas.width = bw;
    canvas.height = bh;
  }
  return { w, h, dpr };
}

function spawnEmber(host: Host, w: number, h: number): void {
  if (host.embers.length >= 14) return;
  const next = rand((host.seed + host.embers.length * 97 + Math.floor(performance.now())) >>> 0);
  host.embers.push({
    x: w * (0.18 + next() * 0.64),
    y: h * (0.78 + next() * 0.16),
    vx: (next() - 0.5) * 18,
    vy: -(28 + next() * 42),
    life: 0,
    maxLife: 0.55 + next() * 0.7,
    size: 1.1 + next() * 1.6,
  });
}

function drawHost(host: Host, now: number, dt: number): void {
  const ctx = host.canvas.getContext("2d");
  if (!ctx) return;
  const { w, h, dpr } = fitCanvas(host.canvas);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const t = now / 1000;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.clip();

  // Тёплое основание у нижней кромки.
  const base = ctx.createLinearGradient(0, h, 0, h * 0.48);
  base.addColorStop(0, "rgba(255, 150, 28, 0.28)");
  base.addColorStop(0.4, "rgba(180, 42, 6, 0.12)");
  base.addColorStop(1, "rgba(40, 0, 0, 0)");
  ctx.globalCompositeOperation = "lighter";
  ctx.fillStyle = base;
  ctx.fillRect(0, h * 0.45, w, h * 0.55);

  for (const tongue of host.tongues) {
    const flicker = 0.8 + 0.2 * Math.sin(t * tongue.speed + tongue.phase);
    const sway =
      Math.sin(t * tongue.speed * 0.9 + tongue.phase) * tongue.sway * w;
    const height = tongue.h * h * flicker;
    const width = tongue.w * w;
    const steps = 8;
    for (let i = 0; i < steps; i++) {
      const p = i / (steps - 1);
      const y = h - p * height;
      const x =
        tongue.x * w +
        sway * p +
        Math.sin(t * tongue.speed + tongue.phase + p * 3) * w * 0.015;
      const rw = width * (0.55 - p * 0.38);
      const rh = height * (0.22 - p * 0.08);
      const radius = Math.max(rw, rh, 2);
      const glow = ctx.createRadialGradient(x, y, 0, x, y, radius);
      if (p < 0.28) {
        glow.addColorStop(0, "rgba(255, 236, 160, 0.55)");
        glow.addColorStop(0.45, "rgba(255, 140, 28, 0.28)");
        glow.addColorStop(1, "rgba(180, 30, 0, 0)");
      } else if (p < 0.7) {
        glow.addColorStop(0, "rgba(255, 150, 36, 0.38)");
        glow.addColorStop(0.5, "rgba(210, 48, 8, 0.16)");
        glow.addColorStop(1, "rgba(90, 0, 0, 0)");
      } else {
        glow.addColorStop(0, "rgba(220, 60, 12, 0.2)");
        glow.addColorStop(1, "rgba(80, 0, 0, 0)");
      }
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.ellipse(x, y, Math.max(1.5, rw), Math.max(2, rh), 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  if (!reducedMotion()) {
    host.lastSpawn += dt;
    if (host.lastSpawn > 0.07) {
      host.lastSpawn = 0;
      spawnEmber(host, w, h);
    }
    for (let i = host.embers.length - 1; i >= 0; i--) {
      const e = host.embers[i]!;
      e.life += dt;
      if (e.life >= e.maxLife) {
        host.embers.splice(i, 1);
        continue;
      }
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      e.vy -= 8 * dt;
      const fade = 1 - e.life / e.maxLife;
      ctx.beginPath();
      ctx.fillStyle = `rgba(255, ${180 + Math.floor(fade * 50)}, 70, ${0.15 + fade * 0.75})`;
      ctx.arc(e.x, e.y, e.size * (0.7 + fade * 0.5), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

function tick(now: number): void {
  raf = 0;
  if (document.hidden || hosts.size === 0) return;
  const dt = 1 / 60;
  for (const host of hosts) drawHost(host, now, dt);
  if (!reducedMotion() && hosts.size > 0) {
    raf = window.requestAnimationFrame(tick);
  }
}

function ensureLoop(): void {
  if (raf || hosts.size === 0 || document.hidden) return;
  if (reducedMotion()) {
    const now = performance.now();
    for (const host of hosts) drawHost(host, now, 0);
    return;
  }
  raf = window.requestAnimationFrame(tick);
}

function stopLoopIfIdle(): void {
  if (hosts.size > 0) return;
  if (raf) {
    window.cancelAnimationFrame(raf);
    raf = 0;
  }
}

function onVisibility(): void {
  if (document.hidden) {
    if (raf) {
      window.cancelAnimationFrame(raf);
      raf = 0;
    }
    return;
  }
  ensureLoop();
}

function watchVisibility(): void {
  if (watchingVisibility) return;
  watchingVisibility = true;
  document.addEventListener("visibilitychange", onVisibility);
}

/** Подключить canvas горящей карты или оракула. Возвращает отписку. */
export function attachBurnFlame(canvas: HTMLCanvasElement): () => void {
  const seed = (Math.random() * 0xffffffff) >>> 0;
  const host: Host = {
    canvas,
    seed,
    tongues: makeTongues(seed, 7),
    embers: [],
    lastSpawn: 0,
  };
  hosts.add(host);
  watchVisibility();
  drawHost(host, performance.now(), 0);
  ensureLoop();
  return () => {
    hosts.delete(host);
    const ctx = canvas.getContext("2d");
    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    stopLoopIfIdle();
  };
}

/** Для проверки: цикл жив, только пока есть горящие цели. */
export function burnFlameHostCount(): number {
  return hosts.size;
}
