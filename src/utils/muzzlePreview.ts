import type { MuzzleBurstConfig, MuzzleFlashConfig, MuzzleParticleArtId } from '../types/weapon';
import { BEAM_ART_STYLE_URLS } from '../data/beamAssets';
import { hexToRgb, rgbToHex } from '../data/flightTrail';
import { assetUrl } from './assetUrl';
import { tintedSheet } from './sheetTint';
import { burstFade } from './previewSettings';

export const MUZZLE_FX_SHEETS = {
  beam: assetUrl('assets/effects/beam.png'),
  glow: assetUrl('assets/effects/beam_glow.png'),
  beam_soft: assetUrl('assets/effects/beam_soft.png'),
  glow_soft: assetUrl('assets/effects/beam_glow_soft.png'),
  beam_plasma: assetUrl('assets/effects/beam_plasma.png'),
  glow_plasma: assetUrl('assets/effects/beam_glow_plasma.png'),
  orb: assetUrl('assets/effects/glow.png'),
  star: assetUrl('assets/effects/star.png'),
  cloud: assetUrl('assets/effects/cloud.png'),
};

export const MUZZLE_SPARK_URLS: string[] = Object.entries(
  import.meta.glob('../../spec/lua_sdk/effects_sdk/sprites/px_effects/spark/frame*.png', {
    eager: true,
    import: 'default',
  }) as Record<string, string>,
)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([, url]) => url);

export function muzzleArtPreviewUrl(
  art: MuzzleParticleArtId,
  customPreview?: string,
): string | null {
  switch (art) {
    case 'orb':
      return BEAM_ART_STYLE_URLS.classic.orb;
    case 'orb_soft':
      return BEAM_ART_STYLE_URLS.soft.orb;
    case 'orb_plasma':
      return BEAM_ART_STYLE_URLS.plasma.orb;
    case 'star':
      return MUZZLE_FX_SHEETS.star;
    case 'glow':
      return MUZZLE_FX_SHEETS.orb;
    case 'cloud':
      return MUZZLE_FX_SHEETS.cloud;
    case 'spark':
      return MUZZLE_SPARK_URLS[0] ?? null;
    case 'custom':
      return customPreview || null;
    case 'puff':
    default:
      return null;
  }
}

export interface MuzzlePoint {
  /** Offset from worm centre in game pixels (+X right, +Y down). */
  x: number;
  y: number;
  /** Outward barrel heading in degrees (0 right, 90 down, -90 up, 180 left). */
  dirDeg: number;
  facing: 1 | -1;
}

/**
 * Exact TypeScript mirror of `wfws_trail.lua` `M.muzzle(worm, forward, side, lift)`.
 * `aimDrawn` is WA's 0..1 sweep (0 down, 0.5 level, 1 up).
 */
export function computeMuzzlePoint(
  aimDrawn: number,
  facingRight: boolean,
  forward: number,
  side: number,
  lift: number,
): MuzzlePoint {
  const facing: 1 | -1 = facingRight ? 1 : -1;
  const a = aimDrawn * Math.PI;
  const s = Math.sin(a);
  const c = Math.cos(a);
  const x = facing * s * forward + facing * c * side;
  const y = c * forward - s * side + lift;
  const dirDeg = (Math.atan2(c, facing * s) * 180) / Math.PI;
  return { x, y, dirDeg, facing };
}

export interface MuzzleParticleState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  rot: number;
  spin: number;
  frame0: number;
}

export interface MuzzleLiveState {
  particles: MuzzleParticleState[];
  bursts: MuzzleBurstState[];
  now: number;
  seed: number;
}

export interface MuzzleBurstState {
  x: number;
  y: number;
  age: number;
  timer: number;
  flashBoost: number;
  seed: number;
  cfg: MuzzleBurstConfig;
}

export function createMuzzleLiveState(): MuzzleLiveState {
  return { particles: [], bursts: [], now: 0, seed: 0x9e3779b9 };
}

function nextRand(state: MuzzleLiveState): number {
  state.seed = (Math.imul(state.seed, 1664525) + 1013904223) >>> 0;
  return state.seed / 4294967296;
}

/** Spawn a directional particle burst at `(x, y)` mirroring `wfws_trail.M.burst`. */
export function spawnMuzzleParticles(
  state: MuzzleLiveState,
  cfg: MuzzleFlashConfig,
  x: number,
  y: number,
  dirDeg: number,
  facing: 1 | -1,
): void {
  const cap = Math.max(16, Math.min(256, Math.round(cfg.maxParticles)));
  const count = Math.max(1, Math.min(cap, Math.round(cfg.count)));
  const outDeg = dirDeg + cfg.angleOffsetDeg * facing;
  const dirRad = (outDeg * Math.PI) / 180;
  const spreadRad = (cfg.spreadDeg * Math.PI) / 180;
  const usable = Math.max(1, cfg.frames - cfg.startFrame);

  for (let k = 0; k < count; k += 1) {
    const r = nextRand(state);
    const r2 = nextRand(state);
    const r3 = nextRand(state);
    let sx = x;
    let sy = y;
    if (cfg.jitterPx > 0) {
      const ja = r2 * Math.PI * 2;
      const jr = r3 * cfg.jitterPx;
      sx += Math.cos(ja) * jr;
      sy += Math.sin(ja) * jr;
    }
    const ang = dirRad + (r - 0.5) * spreadRad;
    const mag = (cfg.speed / 100) * (0.7 + 0.6 * r2);
    const vx = Math.cos(ang) * mag;
    const vy = Math.sin(ang) * mag;
    let rot = 0;
    if (cfg.rotateMode === 'random') rot = nextRand(state) * Math.PI * 2;
    else if (cfg.rotateMode === 'align') rot = ang;
    else if (cfg.rotateMode === 'direction') rot = dirRad;
    const spin = ((cfg.spinMin + (cfg.spinMax - cfg.spinMin) * r3) * Math.PI) / 180;
    let life = Math.round(cfg.lifeFrames * (1 + (r2 * 2 - 1) * cfg.lifeJitter));
    life = Math.max(2, Math.min(180, life));
    const frame0 = usable > 1 ? Math.floor(nextRand(state) * usable) : 0;

    if (state.particles.length >= cap) {
      state.particles.shift();
    }
    state.particles.push({ x: sx, y: sy, vx, vy, age: 0, life, rot, spin, frame0 });
  }
}

export function spawnMuzzleBurst(
  state: MuzzleLiveState,
  cfg: MuzzleBurstConfig,
  x: number,
  y: number,
): void {
  if (state.bursts.length >= 8) state.bursts.shift();
  state.bursts.push({
    x,
    y,
    age: 0,
    timer: 0,
    flashBoost: 0,
    seed: (state.seed ^ Math.imul(state.now + 1, 7919)) >>> 0,
    cfg: { ...cfg, centerGlow: cfg.centerGlow ? { ...cfg.centerGlow } : undefined },
  });
}

export function stepMuzzleLiveState(state: MuzzleLiveState, cfg: MuzzleFlashConfig): void {
  state.now += 1;
  for (let i = state.particles.length - 1; i >= 0; i -= 1) {
    const p = state.particles[i];
    p.age += 1;
    if (p.age >= p.life) {
      state.particles.splice(i, 1);
    } else {
      p.vx *= cfg.drag;
      p.vy = p.vy * cfg.drag + cfg.gravity;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.spin;
    }
  }
  for (let i = state.bursts.length - 1; i >= 0; i -= 1) {
    const b = state.bursts[i];
    b.age += 1;
    const fade = burstFade(b.cfg);
    const rbMode = b.cfg.rebuffer ? b.cfg.rebufferMode ?? 'px' : 'none';
    const rebufferAt = Math.max(2, Math.round(b.cfg.rebufferAt ?? 5));
    if (b.flashBoost > 0) b.flashBoost = Math.max(0, b.flashBoost - 0.1);
    if (rbMode !== 'none' && b.age === rebufferAt) {
      if (rbMode === 'pulse') {
        b.timer = 0;
        b.flashBoost = 0.45;
      } else if (rbMode === 'flash') {
        b.timer += fade;
        b.flashBoost = 0.65;
      } else {
        b.timer += -0.85;
      }
    } else if (rbMode === 'px' && b.age > rebufferAt) {
      b.timer += -0.85;
    } else {
      b.timer += fade;
    }
    if (b.age > b.cfg.live) {
      state.bursts.splice(i, 1);
    }
  }
}

let cachedPuff: HTMLCanvasElement | null = null;
function puffCanvas(): HTMLCanvasElement {
  if (cachedPuff) return cachedPuff;
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 16;
  const pctx = c.getContext('2d');
  if (pctx) {
    const grad = pctx.createRadialGradient(8, 8, 0, 8, 8, 8);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.45, 'rgba(255,255,255,0.8)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    pctx.fillStyle = grad;
    pctx.fillRect(0, 0, 16, 16);
  }
  cachedPuff = c;
  return c;
}

function hueHex(h: number): string {
  const x = (h - Math.floor(h)) * 6;
  const sector = Math.floor(x);
  const f = x - sector;
  if (sector < 1) return rgbToHex(255, Math.floor(f * 255), 0);
  if (sector < 2) return rgbToHex(Math.floor((1 - f) * 255), 255, 0);
  if (sector < 3) return rgbToHex(0, 255, Math.floor(f * 255));
  if (sector < 4) return rgbToHex(0, Math.floor((1 - f) * 255), 255);
  if (sector < 5) return rgbToHex(Math.floor(f * 255), 0, 255);
  return rgbToHex(255, 0, Math.floor((1 - f) * 255));
}

function tintParticleImage(
  source: CanvasImageSource,
  sw: number,
  sh: number,
  color: string,
  cache: Map<string, HTMLCanvasElement>,
  cachePrefix: string,
): HTMLCanvasElement {
  const key = `${cachePrefix}|${color}`;
  const hit = cache.get(key);
  if (hit) return hit;
  if (cache.size > 240) cache.clear();
  const c = document.createElement('canvas');
  c.width = Math.max(1, sw);
  c.height = Math.max(1, sh);
  const cctx = c.getContext('2d');
  if (cctx) {
    cctx.drawImage(source, 0, 0, sw, sh, 0, 0, c.width, c.height);
    cctx.globalCompositeOperation = 'multiply';
    cctx.fillStyle = color;
    cctx.fillRect(0, 0, c.width, c.height);
    // Preserve original alpha mask so transparent PNGs never gain black boxes.
    cctx.globalCompositeOperation = 'destination-in';
    cctx.drawImage(source, 0, 0, sw, sh, 0, 0, c.width, c.height);
  }
  cache.set(key, c);
  return c;
}

function frameForParticle(cfg: MuzzleFlashConfig, p: MuzzleParticleState, t: number): number {
  const first = Math.max(0, Math.min(cfg.frames - 1, cfg.startFrame));
  const usable = cfg.frames - first;
  if (usable <= 1) return first;
  if (cfg.playMode === 'loop') {
    return first + (Math.floor((p.age / 50) * cfg.fps) % usable);
  }
  if (cfg.playMode === 'pingpong') {
    const span = 2 * usable - 2;
    const k = Math.floor(t * span) % span;
    return k < usable ? first + k : first + (span - k);
  }
  if (cfg.playMode === 'random') {
    return first + p.frame0;
  }
  return first + Math.min(usable - 1, Math.floor(t * usable));
}

export function drawMuzzleParticles(
  ctx: CanvasRenderingContext2D,
  state: MuzzleLiveState,
  cfg: MuzzleFlashConfig,
  sheetImg: HTMLImageElement | null,
  sparkImgs: HTMLImageElement[],
  tintCache: Map<string, HTMLCanvasElement>,
  originX: number,
  originY: number,
): void {
  if (state.particles.length === 0) return;
  const startRgb = hexToRgb(cfg.color);
  const hasEnd = cfg.colorEnd.trim().length > 0;
  const endRgb = hasEnd ? hexToRgb(cfg.colorEnd) : startRgb;
  const isSparkStrip = cfg.art === 'spark' && sparkImgs.length > 0;

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.globalCompositeOperation = cfg.blend === 'add' ? 'lighter' : 'source-over';

  for (let i = 0; i < state.particles.length; i += 1) {
    const p = state.particles[i];
    const t = Math.min(1, Math.max(0, p.age / Math.max(1, p.life)));
    const scale = cfg.scaleStart + (cfg.scaleEnd - cfg.scaleStart) * t;
    const w = cfg.cellW * scale;
    const h = cfg.cellH * scale;
    const alpha = Math.min(1, Math.max(0, cfg.alphaStart + (cfg.alphaEnd - cfg.alphaStart) * t));
    if (alpha <= 0.004 || w < 0.5 || h < 0.5) continue;

    let tintHex = cfg.color;
    if (cfg.rainbow) {
      tintHex = hueHex(state.now * 0.04 + i * 0.02);
    } else if (hasEnd) {
      tintHex = rgbToHex(
        startRgb.r + (endRgb.r - startRgb.r) * t,
        startRgb.g + (endRgb.g - startRgb.g) * t,
        startRgb.b + (endRgb.b - startRgb.b) * t,
      );
    }

    const frameIdx = frameForParticle(cfg, p, t);
    let drawSrc: HTMLCanvasElement | null = null;
    let sx = 0;
    let sy = 0;
    let sw = 16;
    let sh = 16;

    if (isSparkStrip) {
      const spImg = sparkImgs[frameIdx % sparkImgs.length];
      if (spImg && spImg.complete && spImg.naturalWidth > 0) {
        sw = spImg.naturalWidth;
        sh = spImg.naturalHeight;
        drawSrc = tintParticleImage(spImg, sw, sh, tintHex, tintCache, `sp${frameIdx}`);
      }
    } else if (
      cfg.art !== 'puff' &&
      sheetImg &&
      sheetImg.complete &&
      sheetImg.naturalWidth > 0
    ) {
      sw = sheetImg.naturalWidth;
      sh = Math.max(1, Math.floor(sheetImg.naturalHeight / Math.max(1, cfg.frames)));
      sy = Math.min(Math.max(0, cfg.frames - 1), frameIdx) * sh;
      const cacheKey = `sh${cfg.art}_${cfg.frames}_${frameIdx}_${sheetImg.src.slice(-32)}`;
      // Extract single cell before tinting so strip slices stay clean.
      const cellCanvas = tintCache.get(`raw_${cacheKey}`);
      let cell = cellCanvas;
      if (!cell) {
        cell = document.createElement('canvas');
        cell.width = sw;
        cell.height = sh;
        const cctx = cell.getContext('2d');
        if (cctx) cctx.drawImage(sheetImg, sx, sy, sw, sh, 0, 0, sw, sh);
        tintCache.set(`raw_${cacheKey}`, cell);
      }
      drawSrc = tintParticleImage(cell, sw, sh, tintHex, tintCache, cacheKey);
    } else {
      const puff = puffCanvas();
      sw = puff.width;
      sh = puff.height;
      drawSrc = tintParticleImage(puff, sw, sh, tintHex, tintCache, 'puff');
    }

    if (!drawSrc) continue;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(originX + p.x, originY + p.y);
    ctx.rotate(p.rot);
    ctx.drawImage(drawSrc, -w / 2, -h / 2, w, h);
    ctx.restore();
  }
  ctx.restore();
}

function hash01(seed: number, epoch: number, index: number): number {
  let x = (seed ^ Math.imul(epoch + 1, 0x9e3779b1) ^ Math.imul(index + 1, 0x85ebca6b)) >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b) >>> 0;
  x ^= x >>> 16;
  return x / 0x100000000;
}

function rainbowBurstHex(frame: number): string {
  const rad = ((frame * 0.045) % 1) * Math.PI * 2;
  const ch = (offset: number) => Math.max(0, Math.min(255, Math.round(180 + 75 * Math.sin(rad + offset))));
  return rgbToHex(ch(0), ch(2.0943951), ch(4.1887902));
}

export function drawMuzzleBursts(
  ctx: CanvasRenderingContext2D,
  state: MuzzleLiveState,
  sheets: Record<string, HTMLImageElement>,
  tintCache: Map<string, HTMLCanvasElement>,
  originX: number,
  originY: number,
): void {
  if (state.bursts.length === 0) return;

  const getTinted = (key: keyof typeof MUZZLE_FX_SHEETS, hex: string): HTMLCanvasElement | undefined => {
    const raw = sheets[key];
    if (!raw || !raw.complete || raw.naturalWidth === 0) return undefined;
    const cacheKey = `fx_${key}|${hex}`;
    let hit = tintCache.get(cacheKey);
    if (!hit) {
      if (tintCache.size > 240) tintCache.clear();
      hit = tintedSheet(raw, hex);
      tintCache.set(cacheKey, hit);
    }
    return hit;
  };

  for (const b of state.bursts) {
    const cfg = b.cfg;
    const radius = Math.max(1, cfg.radius);
    const duration = Math.max(1, Math.round(cfg.duration));
    const progress = Math.min(1, Math.max(0, b.timer / duration));
    const env = 1 - progress;
    const envDraw = Math.min(1, Math.max(0, env + b.flashBoost));
    if (env <= 0) continue;

    const cx = originX + b.x;
    const cy = originY + b.y;
    const activeHex = cfg.rainbow ? rainbowBurstHex(b.age) : cfg.color;
    const rebufferAt = Math.max(2, Math.round(cfg.rebufferAt ?? 5));
    const rebuffered = cfg.rebuffer && (cfg.rebufferMode ?? 'px') !== 'none' && b.age >= rebufferAt;
    const noise = rebuffered ? Math.max(1.8, cfg.noise * 1.6) : cfg.noise;

    if (cfg.smoke) {
      const cloud = getTinted('cloud', activeHex);
      if (cloud) {
        const drag = 0.1;
        const travel = (1 - Math.pow(1 - drag, b.age)) / drag;
        for (let k = 0; k < 10; k += 1) {
          const sx = (hash01(b.seed, 0, k) * 2 - 1) * 4;
          const sy = (hash01(b.seed, 1, k) * 2 - 1) * 4;
          const svx = (hash01(b.seed, 2, k) * 2 - 1) * 1.8;
          const svy = k < 5 ? -(2.2 + hash01(b.seed, 3, k) * 2.5) : (hash01(b.seed, 3, k) * 2 - 1) * 1.6;
          const life = 14 + Math.round(hash01(b.seed, 4, k) * 14);
          if (b.age >= life) continue;
          const px = cx + sx + svx * travel;
          const py = cy + sy + svy * travel;
          const size = 16 + Math.round(hash01(b.seed, 5, k) * 8);
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = (1 - b.age / life) * 0.55;
          ctx.drawImage(cloud, px - size / 2, py - size / 2, size, size);
          ctx.restore();
        }
      }
    }

    const currentRadius = radius * (1 + Math.max(0, cfg.grow) * progress);
    const shape = cfg.shape ?? 'ring';
    const isStar = shape === 'star' || shape === 'spin_star';
    const starPts = Math.max(3, Math.min(12, Math.round(cfg.starPoints ?? 5)));
    const spin = cfg.spin ?? 0.16;
    const rot = shape === 'spin_star' ? b.age * spin : 0;
    let segments =
      !cfg.segments || cfg.segments <= 0
        ? Math.floor(radius * (rebuffered ? 1.3 : 1.2))
        : cfg.segments < 10
          ? Math.floor(radius * cfg.segments)
          : Math.floor(cfg.segments);
    segments = Math.min(255, Math.max(8, segments));
    if (isStar && segments < starPts * 4) segments = Math.min(255, starPts * 4);
    const epoch = rebuffered ? rebufferAt + Math.floor((b.age - rebufferAt) / 3) : Math.floor(b.age / 3);

    const drawRibbon = (points: { x: number; y: number }[], sheet: HTMLCanvasElement | undefined, width: number) => {
      if (!sheet || width <= 0) return;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.min(1, envDraw);
      for (let i = 0; i < points.length - 1; i += 1) {
        const a = points[i];
        const next = points[i + 1];
        const dx = next.x - a.x;
        const dy = next.y - a.y;
        const len = Math.hypot(dx, dy);
        if (len < 0.05) continue;
        ctx.save();
        ctx.translate((a.x + next.x) / 2, (a.y + next.y) / 2);
        ctx.rotate(Math.atan2(dy, dx));
        ctx.drawImage(sheet, -len / 2, -width / 2, len, width);
        ctx.restore();
      }
      ctx.restore();
    };

    if (shape !== 'none') {
      const noiseVals: number[] = [];
      for (let i = 0; i <= segments; i += 1) {
        noiseVals.push(hash01(b.seed, epoch, i) * 2 - 1);
      }
      const ex = Math.max(0.05, cfg.ellipseX);
      const ey = Math.max(0.05, cfg.ellipseY);
      const buildPts = (lens: boolean) => {
        const pts: { x: number; y: number }[] = [];
        const rRot = lens ? -rot : rot;
        for (let i = 0; i <= segments; i += 1) {
          const ang = (i / segments) * Math.PI * 2;
          const jitter = noiseVals[i % noiseVals.length] * currentRadius * 0.08 * noise;
          const starMul = isStar ? 1 + 0.38 * Math.cos(ang * starPts) : 1;
          const rx = lens
            ? isStar
              ? currentRadius * 0.68 * starMul + jitter
              : currentRadius * ex + jitter
            : currentRadius * starMul + jitter;
          const ry = lens
            ? isStar
              ? currentRadius * 0.68 * starMul + jitter
              : currentRadius * ey + jitter
            : currentRadius * starMul + jitter;
          const aa = ang + rRot;
          pts.push({ x: cx + Math.cos(aa) * rx, y: cy + Math.sin(aa) * ry });
        }
        return pts;
      };
      const style = cfg.style ?? 'classic';
      const beamSheet =
        style === 'soft'
          ? getTinted('beam_soft', activeHex) ?? getTinted('beam', activeHex)
          : style === 'plasma'
            ? getTinted('beam_plasma', activeHex) ?? getTinted('beam', activeHex)
            : getTinted('beam', activeHex);
      const glowSheet =
        style === 'soft'
          ? getTinted('glow_soft', activeHex) ?? getTinted('glow', activeHex)
          : style === 'plasma'
            ? getTinted('glow_plasma', activeHex) ?? getTinted('glow', activeHex)
            : getTinted('glow', activeHex);
      const thickness = Math.max(0.5, cfg.thickness);
      const core = cfg.core && cfg.core > 0 ? Math.max(2.5, cfg.core) : 0;
      const half = core > 0 ? Math.max(core * env, 1.25) : Math.max(0.9 * thickness * env, 1.8);
      const lensHalf = core > 0 ? Math.max(core * env, 1.25) : Math.max(thickness * env, 1.4);
      const ringPts = buildPts(false);
      const lensPts = buildPts(true);
      drawRibbon(ringPts, beamSheet, 2 * half);
      drawRibbon(ringPts, glowSheet, 2 * thickness * env);
      drawRibbon(lensPts, beamSheet, 2 * lensHalf);
      drawRibbon(lensPts, glowSheet, 2 * thickness * env);
    }

    const glowCfg = cfg.centerGlow;
    if (glowCfg && glowCfg.shape && glowCfg.shape !== 'none') {
      const gKey = glowCfg.shape === 'orb' ? 'orb' : 'star';
      const rawGlow = sheets[gKey];
      const gHex = glowCfg.color?.trim() ? glowCfg.color.trim() : activeHex;
      const tintedGlow = getTinted(gKey, gHex);
      if (tintedGlow && rawGlow && rawGlow.complete && rawGlow.naturalWidth > 0) {
        const gScale = Math.max(0.1, glowCfg.scale ?? 2.1);
        const gExpand = Math.max(0, glowCfg.expand ?? 1.0);
        const gRadius = radius * (1 + Math.max(0, cfg.grow) * progress * gExpand);
        const gSize = gRadius * gScale;
        const gSpin = glowCfg.spin ?? spin;
        const gRot = glowCfg.shape === 'spin_star' ? b.age * gSpin : 0;

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.translate(cx, cy);
        ctx.rotate(gRot);
        ctx.globalAlpha = Math.min(1, envDraw * 0.9);
        ctx.drawImage(tintedGlow, -gSize / 2, -gSize / 2, gSize, gSize);
        ctx.restore();

        if (glowCfg.inner ?? true) {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.translate(cx, cy);
          ctx.rotate(-gRot * 1.3);
          ctx.globalAlpha = Math.min(1, envDraw * 0.8);
          ctx.drawImage(rawGlow, -gSize / 4, -gSize / 4, gSize / 2, gSize / 2);
          ctx.restore();
        }
      }
    }
  }
}

export function drawMuzzleReticle(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  dirDeg: number,
): void {
  const rad = (dirDeg * Math.PI) / 180;
  ctx.save();
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.95)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx - 4, cy);
  ctx.lineTo(cx + 4, cy);
  ctx.moveTo(cx, cy - 4);
  ctx.lineTo(cx, cy + 4);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(249, 115, 22, 0.95)';
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(rad) * 8, cy + Math.sin(rad) * 8);
  ctx.stroke();
  ctx.restore();
}
