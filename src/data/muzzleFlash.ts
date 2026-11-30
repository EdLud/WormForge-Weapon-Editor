import type {
  MuzzleBurstConfig,
  MuzzleFlashConfig,
  MuzzleParticleArtId,
  WeaponProject,
} from '../types/weapon';
import { recordField } from '../utils/recordField';

export interface MuzzleParticleArtMeta {
  id: MuzzleParticleArtId;
  label: string;
  hint: string;
  /** Bundle path or Lua symbol emitted in `particle.create{ sheet = ... }`. */
  bundlePath: string;
  /** True when `bundlePath` is a Lua expression (`fx.SPARK`, etc.) rather than a string literal. */
  isLuaExpr?: boolean;
  cellW: number;
  cellH: number;
  frames: number;
  needsEffectsSdk: boolean;
}

export const MUZZLE_PARTICLE_ARTS: readonly MuzzleParticleArtMeta[] = [
  {
    id: 'puff',
    label: 'Soft Puff',
    hint: 'Generated 16x16 white radial puff (no upload needed, wfws.sdk only)',
    bundlePath: 'sprites/<mod>/muzzle_flash.png',
    cellW: 16,
    cellH: 16,
    frames: 1,
    needsEffectsSdk: false,
  },
  {
    id: 'orb',
    label: 'Sharp Orb',
    hint: 'Built-in wfws.sdk 32x32 crisp orb',
    bundlePath: 'wf-lib/wfws/sprites/beam_orb.png',
    cellW: 32,
    cellH: 32,
    frames: 1,
    needsEffectsSdk: false,
  },
  {
    id: 'orb_soft',
    label: 'Glow Orb',
    hint: 'Built-in wfws.sdk 32x32 warm bloom orb',
    bundlePath: 'wf-lib/wfws/sprites/beam_orb_soft.png',
    cellW: 32,
    cellH: 32,
    frames: 1,
    needsEffectsSdk: false,
  },
  {
    id: 'orb_plasma',
    label: 'Plasma Core',
    hint: 'Built-in wfws.sdk 32x32 plasma orb',
    bundlePath: 'wf-lib/wfws/sprites/beam_orb_plasma.png',
    cellW: 32,
    cellH: 32,
    frames: 1,
    needsEffectsSdk: false,
  },
  {
    id: 'spark',
    label: 'Electric Spark',
    hint: 'Built-in wf.sdk 10-frame 60x60 crackling spark strip',
    bundlePath: 'fx.SPARK',
    isLuaExpr: true,
    cellW: 60,
    cellH: 60,
    frames: 10,
    needsEffectsSdk: true,
  },
  {
    id: 'star',
    label: 'Star Flare',
    hint: 'Built-in wf.sdk 64x64 four-point flare',
    bundlePath: 'fx.STAR',
    isLuaExpr: true,
    cellW: 64,
    cellH: 64,
    frames: 1,
    needsEffectsSdk: true,
  },
  {
    id: 'glow',
    label: 'Halo Glow',
    hint: 'Built-in wf.sdk 128x128 soft halo bloom',
    bundlePath: 'fx.BLOB',
    isLuaExpr: true,
    cellW: 128,
    cellH: 128,
    frames: 1,
    needsEffectsSdk: true,
  },
  {
    id: 'cloud',
    label: 'Smoke Cloud',
    hint: 'Built-in wf.sdk 64x64 smoke puff',
    bundlePath: 'fx.SMOKE',
    isLuaExpr: true,
    cellW: 64,
    cellH: 64,
    frames: 1,
    needsEffectsSdk: true,
  },
  {
    id: 'custom',
    label: 'Custom PNG / GIF',
    hint: 'Upload your own particle sheet or pick from the PXL library',
    bundlePath: 'sprites/<mod>/muzzle_flash.png',
    cellW: 32,
    cellH: 32,
    frames: 1,
    needsEffectsSdk: false,
  },
];

export function muzzleParticleArtMeta(art: MuzzleParticleArtId): MuzzleParticleArtMeta {
  return MUZZLE_PARTICLE_ARTS.find((item) => item.id === art) ?? MUZZLE_PARTICLE_ARTS[0];
}

export function muzzleArtNeedsEffectsSdk(art: MuzzleParticleArtId): boolean {
  return muzzleParticleArtMeta(art).needsEffectsSdk;
}

/** Resolve a Lua `sheet` expression/path back to its built-in art id on import. */
export function muzzleArtByPath(sheet: string): MuzzleParticleArtId | null {
  const s = sheet.trim();
  if (s === 'wf-lib/wfws/sprites/beam_orb.png') return 'orb';
  if (s === 'wf-lib/wfws/sprites/beam_orb_soft.png') return 'orb_soft';
  if (s === 'wf-lib/wfws/sprites/beam_orb_plasma.png') return 'orb_plasma';
  if (
    s === 'fx.SPARK' ||
    s === 'wf-lib/px/sprites/px_effects/spark' ||
    s === 'wf-lib/effects/sprites/px_effects/spark'
  ) {
    return 'spark';
  }
  if (
    s === 'fx.STAR' ||
    s === 'wf-lib/px/sprites/px_effects/star.png' ||
    s === 'wf-lib/effects/sprites/px_effects/star.png'
  ) {
    return 'star';
  }
  if (
    s === 'fx.BLOB' ||
    s === 'wf-lib/px/sprites/px_effects/glow.png' ||
    s === 'wf-lib/effects/sprites/px_effects/glow.png'
  ) {
    return 'glow';
  }
  if (
    s === 'fx.SMOKE' ||
    s === 'wf-lib/px/sprites/px_effects/cloud.png' ||
    s === 'wf-lib/effects/sprites/px_effects/cloud.png'
  ) {
    return 'cloud';
  }
  return null;
}

export const DEFAULT_MUZZLE_BURST: MuzzleBurstConfig = {
  preset: 'custom',
  radius: 12,
  color: '#ffae33',
  rainbow: false,
  thickness: 6,
  core: 0,
  noise: 0.9,
  duration: 8,
  fade: 1,
  grow: 1.8,
  live: 10,
  segments: 0,
  ellipseX: 1.25,
  ellipseY: 0.55,
  rebuffer: false,
  rebufferAt: 5,
  rebufferMode: 'none',
  style: 'classic',
  shape: 'spin_star',
  starPoints: 5,
  spin: 0.16,
  centerGlow: {
    shape: 'spin_star',
    scale: 2.0,
    expand: 1.0,
    spin: 0.16,
    inner: true,
    color: '',
  },
  smoke: false,
  depth: 'FRONT',
};

export const DEFAULT_MUZZLE_FLASH: MuzzleFlashConfig = {
  enabled: false,
  mode: 'particles',
  trigger: 'auto',
  forward: 18,
  side: 0,
  lift: 0,
  showReticle: true,
  preset: 'spark',
  art: 'orb',
  cellW: 32,
  cellH: 32,
  frames: 1,
  startFrame: 0,
  playMode: 'lifetime',
  fps: 15,
  count: 10,
  spreadDeg: 36,
  angleOffsetDeg: 0,
  jitterPx: 1,
  speed: 180,
  lifeFrames: 8,
  lifeJitter: 0.25,
  scaleStart: 0.65,
  scaleEnd: 0.05,
  alphaStart: 1.0,
  alphaEnd: 0,
  gravity: 0,
  drag: 0.9,
  rotateMode: 'random',
  spinMin: -6,
  spinMax: 6,
  color: '#ffe082',
  colorEnd: '#ef4444',
  rainbow: false,
  blend: 'add',
  depth: 'FRONT',
  maxParticles: 64,
  burst: { ...DEFAULT_MUZZLE_BURST },
};

const n = (value: number | undefined, fallback: number) =>
  Number.isFinite(value) ? (value as number) : fallback;
const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

export function mergeMuzzleBurstConfig(
  raw?: Partial<MuzzleBurstConfig> | null,
): MuzzleBurstConfig {
  const d = DEFAULT_MUZZLE_BURST;
  return {
    ...d,
    ...raw,
    radius: clamp(n(raw?.radius, d.radius), 2, 120),
    color: raw?.color ?? d.color,
    rainbow: raw?.rainbow ?? d.rainbow,
    thickness: clamp(n(raw?.thickness, d.thickness), 0.5, 64),
    core: clamp(n(raw?.core, d.core), 0, 40),
    noise: clamp(n(raw?.noise, d.noise), 0, 6),
    duration: Math.round(clamp(n(raw?.duration, d.duration), 1, 90)),
    fade: clamp(n(raw?.fade, d.fade), 0, 5),
    grow: clamp(n(raw?.grow, d.grow), 0, 10),
    live: Math.round(clamp(n(raw?.live, d.live), 1, 90)),
    segments: Math.round(clamp(n(raw?.segments, d.segments), 0, 255)),
    ellipseX: clamp(n(raw?.ellipseX, d.ellipseX), 0.1, 4),
    ellipseY: clamp(n(raw?.ellipseY, d.ellipseY), 0.1, 4),
    rebuffer: raw?.rebuffer ?? d.rebuffer,
    rebufferAt: Math.round(clamp(n(raw?.rebufferAt, d.rebufferAt ?? 5), 2, 60)),
    rebufferMode: raw?.rebufferMode ?? d.rebufferMode,
    style: raw?.style ?? d.style,
    shape: raw?.shape ?? d.shape,
    starPoints: Math.round(clamp(n(raw?.starPoints, d.starPoints ?? 5), 3, 12)),
    spin: clamp(n(raw?.spin, d.spin ?? 0.16), -2, 2),
    centerGlow: raw?.centerGlow
      ? { ...d.centerGlow, ...raw.centerGlow }
      : { ...d.centerGlow! },
    smoke: raw?.smoke ?? d.smoke,
    depth: raw?.depth ?? d.depth,
  };
}

export function mergeMuzzleFlashConfig(
  raw?: Partial<MuzzleFlashConfig> | null,
): MuzzleFlashConfig {
  const d = DEFAULT_MUZZLE_FLASH;
  const art: MuzzleParticleArtId = raw?.art ?? d.art;
  const artMeta = muzzleParticleArtMeta(art);
  const frames = Math.round(
    clamp(
      n(raw?.frames, art === 'custom' ? d.frames : artMeta.frames),
      1,
      64,
    ),
  );
  const startFrame = Math.round(
    clamp(n(raw?.startFrame, d.startFrame), 0, Math.max(0, frames - 1)),
  );
  return {
    ...d,
    ...raw,
    enabled: raw?.enabled ?? d.enabled,
    mode: raw?.mode ?? d.mode,
    trigger: raw?.trigger ?? d.trigger,
    forward: clamp(n(raw?.forward, d.forward), -64, 128),
    side: clamp(n(raw?.side, d.side), -64, 64),
    lift: clamp(n(raw?.lift, d.lift), -64, 64),
    showReticle: raw?.showReticle ?? d.showReticle,
    preset: raw?.preset ?? d.preset,
    art,
    cellW: Math.round(
      clamp(n(raw?.cellW, art === 'custom' ? d.cellW : artMeta.cellW), 1, 512),
    ),
    cellH: Math.round(
      clamp(n(raw?.cellH, art === 'custom' ? d.cellH : artMeta.cellH), 1, 512),
    ),
    frames,
    startFrame,
    playMode: raw?.playMode ?? d.playMode,
    fps: clamp(n(raw?.fps, d.fps), 1, 60),
    count: Math.round(clamp(n(raw?.count, d.count), 1, 64)),
    spreadDeg: clamp(n(raw?.spreadDeg, d.spreadDeg), 0, 360),
    angleOffsetDeg: clamp(n(raw?.angleOffsetDeg, d.angleOffsetDeg), -180, 180),
    jitterPx: clamp(n(raw?.jitterPx, d.jitterPx), 0, 24),
    speed: clamp(n(raw?.speed, d.speed), 0, 500),
    lifeFrames: Math.round(clamp(n(raw?.lifeFrames, d.lifeFrames), 2, 180)),
    lifeJitter: clamp(n(raw?.lifeJitter, d.lifeJitter), 0, 0.8),
    scaleStart: clamp(n(raw?.scaleStart, d.scaleStart), 0.1, 6),
    scaleEnd: clamp(n(raw?.scaleEnd, d.scaleEnd), 0, 6),
    alphaStart: clamp(n(raw?.alphaStart, d.alphaStart), 0, 1),
    alphaEnd: clamp(n(raw?.alphaEnd, d.alphaEnd), 0, 1),
    gravity: clamp(n(raw?.gravity, d.gravity), -2, 2),
    drag: clamp(n(raw?.drag, d.drag), 0.75, 1),
    rotateMode: raw?.rotateMode ?? d.rotateMode,
    spinMin: clamp(n(raw?.spinMin, d.spinMin), -30, 30),
    spinMax: clamp(n(raw?.spinMax, d.spinMax), -30, 30),
    color: raw?.color ?? d.color,
    colorEnd: raw?.colorEnd ?? d.colorEnd,
    rainbow: raw?.rainbow ?? d.rainbow,
    blend: raw?.blend ?? d.blend,
    depth: raw?.depth ?? d.depth,
    maxParticles: Math.round(clamp(n(raw?.maxParticles, d.maxParticles), 16, 256)),
    burst: mergeMuzzleBurstConfig(raw?.burst),
  };
}

export interface MuzzleParticlePreset {
  id: 'spark' | 'smoke' | 'mini_boom' | 'plasma';
  name: string;
  hint: string;
  patch: Partial<MuzzleFlashConfig>;
}

export const MUZZLE_PARTICLE_PRESETS: readonly MuzzleParticlePreset[] = [
  {
    id: 'spark',
    name: 'Spark',
    hint: 'Fast additive gold-to-red sparks',
    patch: {
      preset: 'spark',
      art: 'orb',
      cellW: 32,
      cellH: 32,
      frames: 1,
      startFrame: 0,
      count: 10,
      spreadDeg: 36,
      angleOffsetDeg: 0,
      jitterPx: 1,
      speed: 180,
      lifeFrames: 8,
      lifeJitter: 0.25,
      scaleStart: 0.65,
      scaleEnd: 0.05,
      alphaStart: 1.0,
      alphaEnd: 0,
      gravity: 0,
      drag: 0.9,
      rotateMode: 'random',
      spinMin: -6,
      spinMax: 6,
      color: '#ffe082',
      colorEnd: '#ef4444',
      rainbow: false,
      blend: 'add',
      depth: 'FRONT',
    },
  },
  {
    id: 'smoke',
    name: 'Smoke',
    hint: 'Soft expanding gunsmoke puffs that drift upward',
    patch: {
      preset: 'smoke',
      art: 'cloud',
      cellW: 64,
      cellH: 64,
      frames: 1,
      startFrame: 0,
      count: 6,
      spreadDeg: 48,
      angleOffsetDeg: 0,
      jitterPx: 2,
      speed: 55,
      lifeFrames: 26,
      lifeJitter: 0.3,
      scaleStart: 0.25,
      scaleEnd: 0.75,
      alphaStart: 0.85,
      alphaEnd: 0,
      gravity: -0.05,
      drag: 0.91,
      rotateMode: 'random',
      spinMin: -3,
      spinMax: 3,
      color: '#e7e5e4',
      colorEnd: '#78716c',
      rainbow: false,
      blend: 'alpha',
      depth: 'FRONT',
    },
  },
  {
    id: 'mini_boom',
    name: 'Mini Boom',
    hint: 'Bright warm fireball flash at the barrel',
    patch: {
      preset: 'mini_boom',
      art: 'orb_soft',
      cellW: 32,
      cellH: 32,
      frames: 1,
      startFrame: 0,
      count: 14,
      spreadDeg: 55,
      angleOffsetDeg: 0,
      jitterPx: 2,
      speed: 135,
      lifeFrames: 13,
      lifeJitter: 0.2,
      scaleStart: 0.85,
      scaleEnd: 0.15,
      alphaStart: 1.0,
      alphaEnd: 0,
      gravity: -0.02,
      drag: 0.88,
      rotateMode: 'random',
      spinMin: -8,
      spinMax: 8,
      color: '#ffae33',
      colorEnd: '#dc2626',
      rainbow: false,
      blend: 'add',
      depth: 'FRONT',
    },
  },
  {
    id: 'plasma',
    name: 'Plasma',
    hint: 'Cyan-to-violet energy discharge',
    patch: {
      preset: 'plasma',
      art: 'orb_plasma',
      cellW: 32,
      cellH: 32,
      frames: 1,
      startFrame: 0,
      count: 12,
      spreadDeg: 28,
      angleOffsetDeg: 0,
      jitterPx: 1,
      speed: 160,
      lifeFrames: 11,
      lifeJitter: 0.2,
      scaleStart: 0.7,
      scaleEnd: 0.05,
      alphaStart: 1.0,
      alphaEnd: 0,
      gravity: 0,
      drag: 0.92,
      rotateMode: 'align',
      spinMin: 0,
      spinMax: 0,
      color: '#38bdf8',
      colorEnd: '#a855f7',
      rainbow: false,
      blend: 'add',
      depth: 'FRONT',
    },
  },
];

export interface MuzzleBurstPreset {
  id: string;
  name: string;
  hint: string;
  patch: Partial<MuzzleBurstConfig>;
}

export const MUZZLE_BURST_PRESETS: readonly MuzzleBurstPreset[] = [
  {
    id: 'flare',
    name: 'Muzzle Flare',
    hint: 'Crisp amber spin-star shockwave at the barrel',
    patch: {
      radius: 12,
      color: '#ffae33',
      rainbow: false,
      thickness: 6,
      core: 0,
      noise: 0.9,
      duration: 8,
      fade: 1,
      grow: 1.8,
      live: 10,
      segments: 0,
      ellipseX: 1.25,
      ellipseY: 0.55,
      rebuffer: false,
      rebufferMode: 'none',
      style: 'classic',
      shape: 'spin_star',
      starPoints: 5,
      spin: 0.16,
      centerGlow: { shape: 'spin_star', scale: 2.0, expand: 1.0, spin: 0.16, inner: true, color: '' },
      smoke: false,
    },
  },
  {
    id: 'plasma',
    name: 'Plasma Flash',
    hint: 'Soft cyan ring with bright orb core',
    patch: {
      radius: 14,
      color: '#38bdf8',
      rainbow: false,
      thickness: 8,
      core: 3,
      noise: 0.5,
      duration: 10,
      fade: 0.85,
      grow: 2.2,
      live: 12,
      segments: 0,
      ellipseX: 1.15,
      ellipseY: 0.6,
      rebuffer: false,
      rebufferMode: 'none',
      style: 'plasma',
      shape: 'ring',
      centerGlow: { shape: 'orb', scale: 2.3, expand: 1.1, spin: 0, inner: true, color: '#a855f7' },
      smoke: false,
    },
  },
  {
    id: 'electric',
    name: 'Electric Snap',
    hint: 'Jagged blue arc pulse with smoke pop',
    patch: {
      radius: 15,
      color: '#6496dc',
      rainbow: false,
      thickness: 7,
      core: 0,
      noise: 1.5,
      duration: 10,
      fade: 0.8,
      grow: 2.0,
      live: 14,
      segments: 18,
      ellipseX: 1.25,
      ellipseY: 0.45,
      rebuffer: true,
      rebufferAt: 6,
      rebufferMode: 'flash',
      style: 'classic',
      shape: 'ring',
      centerGlow: { shape: 'star', scale: 1.8, expand: 1.0, spin: 0, inner: true, color: '' },
      smoke: true,
    },
  },
  {
    id: 'star',
    name: 'Star Pop',
    hint: 'Pure 4-point anime star flare without ring',
    patch: {
      radius: 14,
      color: '#fde047',
      rainbow: false,
      thickness: 6,
      core: 0,
      noise: 0.4,
      duration: 7,
      fade: 1.1,
      grow: 1.5,
      live: 9,
      segments: 0,
      ellipseX: 1,
      ellipseY: 1,
      rebuffer: false,
      rebufferMode: 'none',
      style: 'soft',
      shape: 'none',
      centerGlow: { shape: 'spin_star', scale: 2.6, expand: 1.2, spin: 0.25, inner: true, color: '' },
      smoke: false,
    },
  },
  {
    id: 'smoke_pop',
    name: 'Smoke Pop',
    hint: 'Muted shock ring with gunsmoke cloud',
    patch: {
      radius: 10,
      color: '#cbd5e1',
      rainbow: false,
      thickness: 5,
      core: 0,
      noise: 1.2,
      duration: 9,
      fade: 0.9,
      grow: 2.0,
      live: 14,
      segments: 0,
      ellipseX: 1.1,
      ellipseY: 0.7,
      rebuffer: false,
      rebufferMode: 'none',
      style: 'soft',
      shape: 'ring',
      centerGlow: { shape: 'none', scale: 1.5, expand: 1, spin: 0, inner: false, color: '' },
      smoke: true,
    },
  },
];

export function supportsMuzzleFlash(project: WeaponProject): boolean {
  if (project.fireType === 'cursor') return false;
  if (project.fireType === 'special' && project.specialSubtype === 24) return false;
  return true;
}

export function muzzleFlashActive(project: WeaponProject): boolean {
  return supportsMuzzleFlash(project) && !!project.muzzleFlash?.enabled;
}

export function muzzleFlashUsesCustomSheet(project: WeaponProject): boolean {
  if (!muzzleFlashActive(project)) return false;
  const mf = mergeMuzzleFlashConfig(project.muzzleFlash);
  return mf.mode === 'particles' && (mf.art === 'custom' || mf.art === 'puff');
}

export function muzzleFlashUsesEffectsSdk(project: WeaponProject): boolean {
  if (!muzzleFlashActive(project)) return false;
  const mf = mergeMuzzleFlashConfig(project.muzzleFlash);
  return mf.mode === 'explosion' || muzzleArtNeedsEffectsSdk(mf.art);
}

/**
 * Resolve `"auto"` trigger timing to `"fire"` (FIRE_WEAPON) or `"release"` (WEAPON_RELEASED).
 * Chargeable power-bar projectiles fire on release; instant guns, beams, sprays, and melee fire on press.
 */
export function defaultMuzzleTriggerMsg(project: WeaponProject): 'fire' | 'release' {
  if (project.fireType === 'power' || project.fireType === 'arrow') {
    const launchPower = Number(recordField(project, 'fires.launch_power_pct', 0));
    if (Number.isFinite(launchPower) && launchPower === 0) {
      return 'release';
    }
  }
  return 'fire';
}
