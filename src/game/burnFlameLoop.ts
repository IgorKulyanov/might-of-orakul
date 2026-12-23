/**
 * Общий цикл живого огня на canvas.
 * Крутится, только пока на экране есть хотя бы одна горящая цель.
 */

type Puff = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  heat: number;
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

type Column = {
  x: number;
  phase: number;
  speed: number;
  reach: number;
};

type Host = {
  canvas: HTMLCanvasElement;
  seed: number;
  columns: Column[];
  puffs: Puff[];
  embers: Ember[];
  spawnAcc: number;
  sparkAcc: number;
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

function makeColumns(seed: number): Column[] {
  const next = rand(seed);
  const columns: Column[] = [];
  const count = 5;
  for (let i = 0; i < count; i++) {
    const edge = i === 0 || i === count - 1;
    columns.push({
      x: 0.14 + (i / (count - 1)) * 0.72 + (next() - 0.5) * 0.04,
      phase: next() * Math.PI * 2,
      speed: 2.1 + next() * 1.8,
      reach: (edge ? 0.34 : 0.48) + next() * 0.16,
    });
  }
  return columns;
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

function spawnPuff(host: Host, w: number, h: number, t: number): void {
  if (host.puffs.length >= 42) return;
  const col = host.columns[host.puffs.length % host.columns.length]!;
  const flicker = 0.78 + 0.22 * Math.sin(t * col.speed + col.phase);
  const sway = Math.sin(t * col.speed * 0.9 + col.phase) * w * 0.045;
  const drift = (Math.random() - 0.5) * w * 0.08;
  const size = w * (0.16 + Math.random() * 0.14);
  host.puffs.push({
    x: col.x * w + sway + drift,
    y: h + size * 0.15,
    vx: (Math.random() - 0.5) * 10 + sway * 0.4,
    vy: -(h * col.reach * flicker) / (0.38 + Math.random() * 0.22),
    life: 0,
    maxLife: 0.42 + Math.random() * 0.28,
    size,
    heat: 0.55 + Math.random() * 0.45,
  });
}

function spawnEmber(host: Host, w: number, h: number): void {
  if (host.embers.length >= 14) return;
  host.embers.push({
    x: w * (0.16 + Math.random() * 0.68),
    y: h * (0.68 + Math.random() * 0.22),
    vx: (Math.random() - 0.5) * 18,
    vy: -(28 + Math.random() * 46),
    life: 0,
    maxLife: 0.4 + Math.random() * 0.55,
    size: 0.7 + Math.random() * 1.15,
  });
}

function flameColor(age: number, heat: number, alpha: number): string {
  const t = Math.min(1, Math.max(0, age));
  if (t < 0.22) {
    const k = t / 0.22;
    const r = 255;
    const g = Math.round(236 - k * 70);
    const b = Math.round(170 - k * 130);
    return `rgba(${r},${g},${b},${alpha * (0.55 + heat * 0.35)})`;
  }
  if (t < 0.58) {
    const k = (t - 0.22) / 0.36;
    const r = 255;
    const g = Math.round(166 - k * 90);
    const b = Math.round(40 - k * 28);
    return `rgba(${r},${g},${b},${alpha * (0.5 + heat * 0.28)})`;
  }
  const k = (t - 0.58) / 0.42;
  const r = Math.round(220 - k * 90);
  const g = Math.round(76 - k * 60);
  const b = Math.round(12 - k * 8);
  return `rgba(${r},${g},${b},${alpha * (1 - k) * 0.55})`;
}

function drawPuff(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  age: number,
  heat: number,
): void {
  const fade = 1 - age;
  if (fade <= 0.02 || size < 0.4) return;
  const stretch = 1.15 + age * 0.55;
  const rx = size * (1 - age * 0.42);
  const ry = rx * stretch;
  const grad = ctx.createRadialGradient(x, y + ry * 0.15, 0, x, y, ry);
  const a = fade * (0.42 + heat * 0.22);
  grad.addColorStop(0, flameColor(age * 0.55, heat, a));
  grad.addColorStop(0.45, flameColor(0.35 + age * 0.4, heat, a * 0.7));
  grad.addColorStop(0.82, flameColor(0.72 + age * 0.25, heat * 0.7, a * 0.28));
  grad.addColorStop(1, "rgba(40, 0, 0, 0)");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawHost(host: Host, now: number, dt: number): void {
  const ctx = host.canvas.getContext("2d");
  if (!ctx) return;
  const { w, h, dpr } = fitCanvas(host.canvas);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const t = now / 1000;
  const still = reducedMotion();
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.clip();

  const glow = ctx.createRadialGradient(w * 0.5, h, 0, w * 0.5, h * 0.72, w * 0.72);
  glow.addColorStop(0, "rgba(255, 150, 30, 0.34)");
  glow.addColorStop(0.45, "rgba(180, 36, 0, 0.16)");
  glow.addColorStop(1, "rgba(20, 0, 0, 0)");
  ctx.globalCompositeOperation = "lighter";
  ctx.fillStyle = glow;
  ctx.fillRect(0, h * 0.42, w, h * 0.58);

  if (still) {
    for (let i = 0; i < 18; i++) spawnPuff(host, w, h, t);
    for (const puff of host.puffs) {
      puff.life = puff.maxLife * (0.15 + (puff.x / w) * 0.25);
      puff.y = h - puff.life * 18;
    }
  } else {
    host.spawnAcc += dt;
    while (host.spawnAcc > 0.028) {
      host.spawnAcc -= 0.028;
      spawnPuff(host, w, h, t);
      if (Math.random() > 0.45) spawnPuff(host, w, h, t);
    }
  }

  for (let i = host.puffs.length - 1; i >= 0; i--) {
    const p = host.puffs[i]!;
    if (!still) {
      p.life += dt;
      if (p.life >= p.maxLife || p.y < -p.size) {
        host.puffs.splice(i, 1);
        continue;
      }
      const age = p.life / p.maxLife;
      p.x += p.vx * dt + Math.sin(t * 5.4 + p.life * 9) * 14 * dt;
      p.y += p.vy * dt;
      p.vy -= 8 * dt;
      p.vx += Math.sin(t * 3.2 + p.x * 0.08) * 10 * dt;
      drawPuff(ctx, p.x, p.y, p.size * (1 - age * 0.15), age, p.heat);
    } else {
      drawPuff(ctx, p.x, p.y, p.size, p.life / p.maxLife, p.heat);
    }
  }

  if (!still) {
    host.sparkAcc += dt;
    if (host.sparkAcc > 0.06) {
      host.sparkAcc = 0;
      spawnEmber(host, w, h);
    }
    for (let i = host.embers.length - 1; i >= 0; i--) {
      const e = host.embers[i]!;
      e.life += dt;
      if (e.life >= e.maxLife || e.y < -4) {
        host.embers.splice(i, 1);
        continue;
      }
      e.x += e.vx * dt + Math.sin(t * 7 + e.life * 10) * 8 * dt;
      e.y += e.vy * dt;
      e.vy -= 12 * dt;
      const fade = 1 - e.life / e.maxLife;
      ctx.beginPath();
      ctx.fillStyle = `rgba(255, ${200 + Math.floor(fade * 40)}, ${90 + Math.floor(fade * 50)}, ${0.25 + fade * 0.75})`;
      ctx.ellipse(e.x, e.y, e.size * 0.5, e.size * (1.05 + fade * 0.5), 0, 0, Math.PI * 2);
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
    columns: makeColumns(seed),
    puffs: [],
    embers: [],
    spawnAcc: 0,
    sparkAcc: 0,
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
