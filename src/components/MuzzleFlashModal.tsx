import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Crosshair,
  Flame,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import type {
  BeamArtStyle,
  BurstGlowShape,
  BurstShape,
  FlightTrailDepth,
  FlightTrailPlayMode,
  MuzzleBurstConfig,
  MuzzleFlashConfig,
  MuzzleFlashMode,
  MuzzleFlashTrigger,
  MuzzleParticleRotateMode,
  RebufferMode,
  WeaponProject,
} from '../types/weapon';
import {
  MUZZLE_BURST_PRESETS,
  MUZZLE_PARTICLE_ARTS,
  MUZZLE_PARTICLE_PRESETS,
  defaultMuzzleTriggerMsg,
  mergeMuzzleBurstConfig,
  mergeMuzzleFlashConfig,
  muzzleArtNeedsEffectsSdk,
  muzzleParticleArtMeta,
} from '../data/muzzleFlash';
import { drawHoldOverlay } from '../utils/drawHoldLayer';
import { imagePixelSize } from '../utils/imagePixelSize';
import {
  MUZZLE_FX_SHEETS,
  MUZZLE_SPARK_URLS,
  computeMuzzlePoint,
  createMuzzleLiveState,
  drawMuzzleBursts,
  drawMuzzleParticles,
  drawMuzzleReticle,
  muzzleArtPreviewUrl,
  spawnMuzzleBurst,
  spawnMuzzleParticles,
  stepMuzzleLiveState,
} from '../utils/muzzlePreview';
import { SheetFrameWarning } from './SheetFrameWarning';
import { SpritePickButton } from './SpritePickButton';

interface MuzzleFlashModalProps {
  open: boolean;
  onClose: () => void;
  project: WeaponProject;
  onChange: (next: WeaponProject) => void;
  sheetPath: string;
  aimIdx: number;
  facingRight: boolean;
  aimImg: HTMLImageElement | null;
  weaponImg: HTMLImageElement | null;
  defaultHoldImg: HTMLImageElement | null;
  flashImg: HTMLImageElement | null;
  bufferImg: HTMLImageElement | null;
  extraHandImg: HTMLImageElement | null;
  handMidImg: HTMLImageElement | null;
  handLowerImg: HTMLImageElement | null;
  handUpperImg: HTMLImageElement | null;
}

const RangeField: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  suffix?: string;
  onChange: (value: number) => void;
}> = ({ label, value, min, max, step, suffix = '', onChange }) => (
  <label className="block space-y-1">
    <span className="flex items-center justify-between gap-2 text-[11px] font-medium text-stone-600 dark:text-stone-300">
      <span>{label}</span>
      <span className="font-mono tabular-nums text-forge-600 dark:text-forge-400">
        {Number.isInteger(step) ? Math.round(value) : Number(value.toFixed(2))}
        {suffix}
      </span>
    </span>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(event) => onChange(Number(event.target.value))}
      className="h-1.5 w-full cursor-pointer accent-forge-600"
    />
  </label>
);

const DEPTH_OPTIONS: { value: FlightTrailDepth; label: string }[] = [
  { value: 'FRONT', label: 'Front (Above Worms)' },
  { value: 'EFFECTS', label: 'Effects Band' },
  { value: 'BEHIND', label: 'Behind Worms' },
];

export const MuzzleFlashModal: React.FC<MuzzleFlashModalProps> = ({
  open,
  onClose,
  project,
  onChange,
  sheetPath,
  aimIdx,
  facingRight,
  aimImg,
  weaponImg,
  defaultHoldImg,
  flashImg,
  bufferImg,
  extraHandImg,
  handMidImg,
  handLowerImg,
  handUpperImg,
}) => {
  const mf = useMemo(
    () => mergeMuzzleFlashConfig(project.muzzleFlash),
    [project.muzzleFlash],
  );
  const autoMsgLabel =
    defaultMuzzleTriggerMsg(project) === 'release'
      ? 'Auto (On Release)'
      : project.fireType === 'beam'
        ? 'Auto (Per Beam)'
        : project.fireSequence?.enabled &&
            (project.fireSequence.count > 1 || (project.fireSequence.firstDelayMs ?? 0) > 0)
          ? 'Auto (Per Shot)'
          : 'Auto (On Fire)';

  const [testAimIdx, setTestAimIdx] = useState(aimIdx);
  const [testFacingRight, setTestFacingRight] = useState(facingRight);
  const [previewZoom, setPreviewZoom] = useState(2);
  const [dragging, setDragging] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const liveStateRef = useRef(createMuzzleLiveState());
  const tintCacheRef = useRef<Map<string, HTMLCanvasElement>>(new Map());
  const fxSheetsRef = useRef<Record<string, HTMLImageElement>>({});
  const sparkImgsRef = useRef<HTMLImageElement[]>([]);
  const customSheetImgRef = useRef<HTMLImageElement | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const latestRef = useRef({
    mf,
    testAimIdx,
    testFacingRight,
    previewZoom,
    hold: project.hold,
    aimImg,
    weaponImg,
    defaultHoldImg,
    flashImg,
    bufferImg,
    extraHandImg,
    handMidImg,
    handLowerImg,
    handUpperImg,
  });
  latestRef.current = {
    mf,
    testAimIdx,
    testFacingRight,
    previewZoom,
    hold: project.hold,
    aimImg,
    weaponImg,
    defaultHoldImg,
    flashImg,
    bufferImg,
    extraHandImg,
    handMidImg,
    handLowerImg,
    handUpperImg,
  };

  useEffect(() => {
    if (!open) return;
    setTestAimIdx(aimIdx);
    setTestFacingRight(facingRight);
  }, [open, aimIdx, facingRight]);

  // Preload effects.sdk sheets + spark strip when modal opens.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    for (const [key, url] of Object.entries(MUZZLE_FX_SHEETS)) {
      if (fxSheetsRef.current[key]) continue;
      const img = new Image();
      img.src = url;
      fxSheetsRef.current[key] = img;
    }
    if (sparkImgsRef.current.length === 0 && MUZZLE_SPARK_URLS.length > 0) {
      sparkImgsRef.current = MUZZLE_SPARK_URLS.map((url) => {
        const img = new Image();
        img.src = url;
        return img;
      });
    }
    return () => {
      cancelled = true;
      void cancelled;
    };
  }, [open]);

  // Preload selected particle art sheet.
  const previewArtUrl = muzzleArtPreviewUrl(mf.art, mf.sheetPreview);
  useEffect(() => {
    if (!open || !previewArtUrl) {
      customSheetImgRef.current = null;
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (!cancelled) customSheetImgRef.current = img;
    };
    img.src = previewArtUrl;
    return () => {
      cancelled = true;
    };
  }, [open, previewArtUrl]);

  const updateMuzzle = useCallback(
    (patch: Partial<MuzzleFlashConfig>) => {
      const next = mergeMuzzleFlashConfig({ ...mf, ...patch });
      onChange({ ...project, muzzleFlash: next });
    },
    [mf, onChange, project],
  );

  const updateBurst = useCallback(
    (patch: Partial<MuzzleBurstConfig>) => {
      const nextBurst = mergeMuzzleBurstConfig({
        ...mf.burst,
        ...patch,
        preset: 'custom',
      });
      updateMuzzle({ burst: nextBurst, enabled: true });
    },
    [mf.burst, updateMuzzle],
  );

  const fireTestBurst = useCallback(() => {
    const cfg = latestRef.current.mf;
    const aimT = latestRef.current.testAimIdx / 31;
    const facingR = latestRef.current.testFacingRight;
    const pt = computeMuzzlePoint(aimT, facingR, cfg.forward, cfg.side, cfg.lift);
    if (cfg.mode === 'explosion') {
      spawnMuzzleBurst(liveStateRef.current, cfg.burst, pt.x, pt.y);
    } else {
      spawnMuzzleParticles(liveStateRef.current, cfg, pt.x, pt.y, pt.dirDeg, pt.facing);
    }
  }, []);

  // Keyboard handling inside modal: Esc closes, Space fires a preview burst.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.code !== 'Space' && event.key !== ' ') return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable ||
        target?.closest('button, a[href], summary, [role="button"], [role="link"]')
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      fireTestBurst();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose, fireTestBurst]);

  // 50 Hz preview loop inside the modal.
  useEffect(() => {
    if (!open) return;
    let raf = 0;
    let last = performance.now();
    let acc = 0;

    const renderFrame = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const s = latestRef.current;
      const cfg = s.mf;
      const CELL = 60;
      const SIZE = CELL * 2;
      const CELL_OFF = (SIZE - CELL) / 2;
      const cx = SIZE / 2;
      const cy = SIZE / 2;

      const offscreen = document.createElement('canvas');
      offscreen.width = SIZE;
      offscreen.height = SIZE;
      const offCtx = offscreen.getContext('2d');
      if (!offCtx) return;
      offCtx.imageSmoothingEnabled = false;

      if (s.aimImg && s.aimImg.complete && s.aimImg.naturalWidth > 0) {
        const sy = Math.min(31, Math.max(0, s.testAimIdx)) * 60;
        offCtx.save();
        offCtx.translate(CELL_OFF + CELL, CELL_OFF);
        offCtx.scale(-1, 1);
        offCtx.drawImage(s.aimImg, 0, sy, 60, 60, 0, 0, 60, 60);
        offCtx.restore();
      } else {
        offCtx.fillStyle = '#f472b6';
        offCtx.beginPath();
        offCtx.arc(cx, cy, 12, 0, Math.PI * 2);
        offCtx.fill();
      }

      const aimDrawn = drawHoldOverlay(offCtx, {
        hold: s.hold,
        cx,
        cy,
        aimT: s.testAimIdx / 31,
        putAwayShrink: 1,
        firingView: false,
        poseRole: 'aim',
        currentFrame: 0,
        firePreviewFrame: 0,
        fireStripFrames: Math.max(1, Math.round(s.hold.fireFrames ?? 1)),
        bufferPreviewFrame: 0,
        bufferStripFrames: Math.max(1, Math.round(s.hold.bufferFrames ?? 1)),
        swingPose: null,
        echoPoses: [],
        weaponImg: s.weaponImg,
        defaultHoldImg: s.defaultHoldImg,
        flashImg: s.flashImg,
        bufferImg: s.bufferImg,
        handMidImg: s.handMidImg,
        handLowerImg: s.handLowerImg,
        handUpperImg: s.handUpperImg,
        extraHandImg: s.extraHandImg,
      });

      const W = canvas.width;
      const H = canvas.height;
      const WORM_X = W / 4;
      const WORM_Y = H / 4 + 8;
      const cellX = WORM_X - SIZE / 2;
      const cellY = WORM_Y - 43 - CELL_OFF;
      const originX = WORM_X;
      const originY = cellY + cy;

      ctx.clearRect(0, 0, W, H);
      const sky = ctx.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, '#0c2344');
      sky.addColorStop(0.6, '#061124');
      sky.addColorStop(1, '#020617');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, W, H);

      ctx.save();
      ctx.translate(WORM_X * 2 * (1 - s.previewZoom), WORM_Y * 2 * (1 - s.previewZoom));
      ctx.scale(2 * s.previewZoom, 2 * s.previewZoom);
      ctx.imageSmoothingEnabled = false;

      if (!s.testFacingRight) {
        ctx.save();
        ctx.translate(cellX + SIZE, cellY);
        ctx.scale(-1, 1);
        ctx.drawImage(offscreen, 0, 0, SIZE, SIZE, 0, 0, SIZE, SIZE);
        ctx.restore();
      } else {
        ctx.drawImage(offscreen, 0, 0, SIZE, SIZE, cellX, cellY, SIZE, SIZE);
      }

      if (cfg.mode === 'explosion') {
        drawMuzzleBursts(
          ctx,
          liveStateRef.current,
          fxSheetsRef.current,
          tintCacheRef.current,
          originX,
          originY,
        );
      } else {
        drawMuzzleParticles(
          ctx,
          liveStateRef.current,
          cfg,
          customSheetImgRef.current,
          sparkImgsRef.current,
          tintCacheRef.current,
          originX,
          originY,
        );
      }

      if (cfg.showReticle) {
        const pt = computeMuzzlePoint(aimDrawn, s.testFacingRight, cfg.forward, cfg.side, cfg.lift);
        drawMuzzleReticle(ctx, originX + pt.x, originY + pt.y, pt.dirDeg);
      }

      ctx.restore();
    };

    const tick = (now: number) => {
      const dt = Math.min(100, Math.max(0, now - last));
      last = now;
      acc += dt;
      while (acc >= 20) {
        stepMuzzleLiveState(liveStateRef.current, latestRef.current.mf);
        acc -= 20;
      }
      renderFrame();
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [open]);

  if (!open) return null;

  const applyFile = async (file: File) => {
    const url = URL.createObjectURL(file);
    const size = await imagePixelSize(url);
    const width = size?.width ?? mf.cellW;
    const height = size?.height ?? mf.cellH;
    const likelyFrames =
      width > 0 && height > width && height % width === 0
        ? Math.min(64, Math.max(1, Math.round(height / width)))
        : 1;
    const cellW = width || 32;
    const cellH =
      likelyFrames > 1 ? Math.max(1, Math.floor(height / likelyFrames)) : height || 32;
    updateMuzzle({
      enabled: true,
      mode: 'particles',
      art: 'custom',
      preset: 'custom',
      sheetFile: file,
      sheetPreview: url,
      sheetWidth: size?.width,
      sheetHeight: size?.height,
      cellW,
      cellH,
      frames: likelyFrames,
      startFrame: 0,
    });
  };

  const clearCustomSheet = () => {
    updateMuzzle({
      art: 'puff',
      sheetFile: undefined,
      sheetPreview: undefined,
      sheetPath: undefined,
      sheetWidth: undefined,
      sheetHeight: undefined,
      cellW: 16,
      cellH: 16,
      frames: 1,
      startFrame: 0,
    });
  };

  const artMeta = muzzleParticleArtMeta(mf.art);
  const centerGlow = mf.burst.centerGlow ?? DEFAULT_CENTER_GLOW;
  const currentBurstShape: BurstShape = mf.burst.shape ?? 'spin_star';
  const currentGlowShape: BurstGlowShape = centerGlow.shape ?? 'spin_star';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Muzzle Flash FX"
        className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-2xl dark:border-stone-700 dark:bg-stone-900"
      >
        {/* Modal Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200/80 bg-stone-50/80 px-5 py-3 dark:border-stone-800 dark:bg-stone-950/60">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Flame className="h-4 w-4 text-forge-500" />
              <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                Muzzle Flash & Firing Particles
              </h2>
              <span className="rounded border border-stone-300 bg-white px-1.5 py-0.5 font-mono text-[10px] text-stone-500 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-400">
                {mf.mode === 'explosion' ? 'effects.sdk fx.burst' : 'wfws_trail + wa.draw.brush'}
              </span>
              {(mf.mode === 'particles' && (mf.art === 'custom' || mf.art === 'puff')) && (
                <span className="rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 font-mono text-[10px] text-sky-700 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-300">
                  {sheetPath}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[11px] text-stone-500 dark:text-stone-400">
              Spawns particles or an effects.sdk shockwave directly from the gun tip on Spacebar or fire.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200">
              <input
                type="checkbox"
                checked={mf.enabled}
                onChange={(event) => updateMuzzle({ enabled: event.target.checked })}
                className="h-3.5 w-3.5 cursor-pointer rounded text-forge-600 focus:ring-forge-500"
              />
              Enable Muzzle FX
            </label>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close muzzle flash window"
              className="cursor-pointer rounded-lg p-1.5 text-stone-500 hover:bg-stone-200 hover:text-stone-900 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Mode & Trigger Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 bg-stone-50/40 px-5 py-2.5 dark:border-stone-800 dark:bg-stone-900/60">
          <div className="flex items-center gap-1.5 rounded-lg bg-stone-200/70 p-1 dark:bg-stone-800">
            {(
              [
                { id: 'particles', label: 'Custom Particles', icon: Sparkles },
                { id: 'explosion', label: 'Explosion Burst (effects.sdk)', icon: Zap },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              const active = mf.mode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateMuzzle({ mode: opt.id as MuzzleFlashMode, enabled: true })}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-forge-600 text-white shadow-xs'
                      : 'text-stone-700 hover:bg-white/80 dark:text-stone-300 dark:hover:bg-stone-700'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {opt.label}
                </button>
              );
            })}
          </div>

          <label className="flex items-center gap-2 text-xs text-stone-700 dark:text-stone-300">
            <span className="font-semibold">Trigger Timing:</span>
            <select
              value={mf.trigger}
              onChange={(event) =>
                updateMuzzle({ trigger: event.target.value as MuzzleFlashTrigger })
              }
              className="rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs text-stone-800 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200"
            >
              <option value="auto">{autoMsgLabel}</option>
              <option value="fire">On Fire Press (FIRE_WEAPON)</option>
              <option value="release">On Shot Release (WEAPON_RELEASED)</option>
              <option value="space">Every Spacebar Press (lockstep)</option>
            </select>
          </label>
        </div>

        {/* Two-column body: Sticky Live Preview (left) + Configurator (right) */}
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[360px_1fr]">
          {/* Left Column: Interactive 50 Hz Gun-Tip Preview + Offsets */}
          <div className="flex flex-col gap-3 border-b border-stone-200 bg-stone-50/50 p-4 lg:border-b-0 lg:border-r dark:border-stone-800 dark:bg-stone-950/30">
            <div className="relative mx-auto aspect-square w-full max-w-[320px] overflow-hidden rounded-xl border-2 border-stone-800 bg-stone-950 shadow-inner">
              <canvas
                ref={canvasRef}
                width={320}
                height={320}
                className="block h-full w-full"
                style={{ imageRendering: 'pixelated' }}
              />
              <div className="pointer-events-none absolute top-2 left-2 rounded bg-black/60 px-2 py-0.5 font-mono text-[10px] text-stone-200">
                50 Hz Live Muzzle
              </div>
              <div className="pointer-events-none absolute right-2 bottom-2 rounded bg-black/60 px-2 py-0.5 font-mono text-[10px] text-amber-300">
                ({mf.forward}, {mf.side}, {mf.lift}) px
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={fireTestBurst}
                className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-forge-600 px-3 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-forge-700"
              >
                <Flame className="h-3.5 w-3.5" />
                Test Burst (Space)
              </button>
              <button
                type="button"
                onClick={() => {
                  liveStateRef.current = createMuzzleLiveState();
                }}
                title="Clear active preview particles"
                className="cursor-pointer rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-xs font-medium text-stone-700 hover:bg-stone-100 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200 dark:hover:bg-stone-700"
              >
                Clear
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <label className="flex cursor-pointer items-center gap-1.5 text-stone-700 dark:text-stone-300">
                <input
                  type="checkbox"
                  checked={mf.showReticle}
                  onChange={(event) => updateMuzzle({ showReticle: event.target.checked })}
                  className="h-3.5 w-3.5 cursor-pointer rounded text-amber-600 focus:ring-amber-500"
                />
                <Crosshair className="h-3.5 w-3.5 text-amber-500" />
                Gun-Tip Reticle
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setTestFacingRight((prev) => !prev)}
                  className="cursor-pointer rounded border border-stone-300 bg-white px-2 py-1 text-[11px] font-medium text-stone-700 hover:bg-stone-100 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200"
                >
                  {testFacingRight ? 'Facing Right' : 'Facing Left'}
                </button>
                <select
                  value={previewZoom}
                  onChange={(event) => setPreviewZoom(Number(event.target.value))}
                  aria-label="Preview zoom"
                  className="rounded border border-stone-300 bg-white px-1.5 py-1 text-[11px] text-stone-700 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200"
                >
                  <option value={1.5}>1.5x</option>
                  <option value={2}>2x</option>
                  <option value={3}>3x</option>
                </select>
              </div>
            </div>

            <RangeField
              label="Test Aim Angle"
              value={testAimIdx}
              min={0}
              max={31}
              step={1}
              suffix="/31"
              onChange={setTestAimIdx}
            />

            {/* Gun-Tip Anchor Controls */}
            <div className="space-y-2 rounded-xl border border-stone-200 bg-white p-3 dark:border-stone-800 dark:bg-stone-900">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-stone-600 dark:text-stone-300">
                  <Crosshair className="h-3.5 w-3.5 text-amber-500" />
                  Gun Tip Offset (M.muzzle)
                </span>
                <button
                  type="button"
                  onClick={() => updateMuzzle({ forward: 18, side: 0, lift: 0 })}
                  className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-stone-500 hover:text-forge-600 dark:text-stone-400"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset
                </button>
              </div>
              <RangeField
                label="Forward Along Barrel"
                value={mf.forward}
                min={-32}
                max={96}
                step={1}
                suffix=" px"
                onChange={(v) => updateMuzzle({ forward: v, enabled: true })}
              />
              <RangeField
                label="Perpendicular (Side)"
                value={mf.side}
                min={-48}
                max={48}
                step={1}
                suffix=" px"
                onChange={(v) => updateMuzzle({ side: v, enabled: true })}
              />
              <RangeField
                label="Vertical Screen Lift"
                value={mf.lift}
                min={-48}
                max={48}
                step={1}
                suffix=" px"
                onChange={(v) => updateMuzzle({ lift: v, enabled: true })}
              />
            </div>
          </div>

          {/* Right Column: Scrollable Parameter Panels */}
          <div className="min-h-0 space-y-4 overflow-y-auto p-5">
            {mf.mode === 'particles' ? (
              <>
                {/* Presets */}
                <div>
                  <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">
                    <Sparkles className="h-3.5 w-3.5" />
                    Particle Presets
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                    {MUZZLE_PARTICLE_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        title={preset.hint}
                        onClick={() =>
                          updateMuzzle({
                            ...preset.patch,
                            mode: 'particles',
                            enabled: true,
                          })
                        }
                        className={`cursor-pointer rounded-lg border px-2.5 py-2 text-left transition-colors ${
                          mf.preset === preset.id
                            ? 'border-forge-500 bg-forge-50/70 dark:border-forge-600 dark:bg-forge-950/40'
                            : 'border-stone-200 bg-stone-50/70 hover:border-forge-400 dark:border-stone-700 dark:bg-stone-950/40'
                        }`}
                      >
                        <div className="text-xs font-semibold text-stone-800 dark:text-stone-100">
                          {preset.name}
                        </div>
                        <div className="mt-0.5 line-clamp-1 text-[10px] text-stone-500 dark:text-stone-400">
                          {preset.hint}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Particle Art & Sprite Sheet */}
                <div className="space-y-3 rounded-xl border border-stone-200 p-3.5 dark:border-stone-700">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">
                      <Upload className="h-3.5 w-3.5" />
                      Particle Sprite ({artMeta.cellW}x{artMeta.cellH}, {artMeta.frames}f)
                    </span>
                    {muzzleArtNeedsEffectsSdk(mf.art) && (
                      <span className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                        uses effects.sdk
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
                    {MUZZLE_PARTICLE_ARTS.map((artOpt) => {
                      const active = mf.art === artOpt.id;
                      const thumbUrl = muzzleArtPreviewUrl(artOpt.id, mf.sheetPreview);
                      return (
                        <button
                          key={artOpt.id}
                          type="button"
                          title={artOpt.hint}
                          onClick={() =>
                            updateMuzzle({
                              enabled: true,
                              mode: 'particles',
                              preset: 'custom',
                              art: artOpt.id,
                              ...(artOpt.id !== 'custom'
                                ? {
                                    cellW: artOpt.cellW,
                                    cellH: artOpt.cellH,
                                    frames: artOpt.frames,
                                    startFrame: 0,
                                  }
                                : {}),
                            })
                          }
                          className={`flex cursor-pointer flex-col items-center gap-1 rounded-lg border p-2 text-center transition-colors ${
                            active
                              ? 'border-forge-500 bg-forge-50/80 dark:border-forge-500 dark:bg-forge-950/40'
                              : 'border-stone-200 bg-white hover:border-stone-300 dark:border-stone-700 dark:bg-stone-800'
                          }`}
                        >
                          <div className="flex h-7 w-7 items-center justify-center rounded bg-stone-950">
                            {thumbUrl ? (
                              <img
                                src={thumbUrl}
                                alt={artOpt.label}
                                className="max-h-6 max-w-6 object-contain"
                                style={{ imageRendering: 'pixelated' }}
                              />
                            ) : (
                              <div className="h-3.5 w-3.5 rounded-full bg-white/90 blur-[1px]" />
                            )}
                          </div>
                          <span className="text-[10px] font-medium leading-tight text-stone-700 dark:text-stone-200">
                            {artOpt.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {mf.art === 'custom' && (
                    <div className="space-y-3 rounded-lg border border-stone-200 bg-stone-50/60 p-3 dark:border-stone-700 dark:bg-stone-950/40">
                      <div className="flex flex-wrap items-center gap-3">
                        <div
                          onDragOver={(event) => {
                            event.preventDefault();
                            setDragging(true);
                          }}
                          onDragLeave={() => setDragging(false)}
                          onDrop={(event) => {
                            event.preventDefault();
                            setDragging(false);
                            const file = event.dataTransfer.files?.[0];
                            if (file) void applyFile(file);
                          }}
                          onClick={() => fileRef.current?.click()}
                          className={`flex h-14 w-14 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-lg border-2 border-dashed ${
                            dragging
                              ? 'border-forge-500 bg-forge-50/70'
                              : 'border-stone-300 bg-stone-900 dark:border-stone-700'
                          }`}
                        >
                          {mf.sheetPreview ? (
                            <img
                              src={mf.sheetPreview}
                              alt="Uploaded muzzle particle sheet"
                              className="h-full w-full object-contain p-1"
                              style={{ imageRendering: 'pixelated' }}
                            />
                          ) : (
                            <span className="px-1 text-center text-[10px] text-stone-300">
                              Drop PNG
                            </span>
                          )}
                        </div>
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <input
                            ref={fileRef}
                            type="file"
                            accept="image/png,image/gif"
                            className="hidden"
                            onChange={(event) => {
                              const file = event.target.files?.[0];
                              if (file) void applyFile(file);
                              event.target.value = '';
                            }}
                          />
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => fileRef.current?.click()}
                              className="cursor-pointer rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200"
                            >
                              Upload PNG / GIF
                            </button>
                            <SpritePickButton
                              accept="image"
                              label="Pick PXL Sprite"
                              onPick={applyFile}
                            />
                            {mf.sheetPreview && (
                              <button
                                type="button"
                                onClick={clearCustomSheet}
                                className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-1 text-xs font-medium text-rose-600 hover:underline dark:text-rose-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                Clear
                              </button>
                            )}
                          </div>
                          <p className="text-[11px] text-stone-500 dark:text-stone-400">
                            Vertical strip PNG/GIF; WA native sprite IDs are not supported directly by wa.draw.brush.
                          </p>
                        </div>
                      </div>
                      <SheetFrameWarning
                        preview={mf.sheetPreview}
                        width={mf.sheetWidth}
                        height={mf.sheetHeight}
                        frames={mf.frames}
                      />
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                        <RangeField
                          label="Cell Width"
                          value={mf.cellW}
                          min={4}
                          max={128}
                          step={1}
                          suffix=" px"
                          onChange={(v) => updateMuzzle({ cellW: v })}
                        />
                        <RangeField
                          label="Cell Height"
                          value={mf.cellH}
                          min={4}
                          max={128}
                          step={1}
                          suffix=" px"
                          onChange={(v) => updateMuzzle({ cellH: v })}
                        />
                        <RangeField
                          label="Frames"
                          value={mf.frames}
                          min={1}
                          max={64}
                          step={1}
                          onChange={(v) =>
                            updateMuzzle({
                              frames: v,
                              startFrame: Math.min(mf.startFrame, Math.max(0, v - 1)),
                            })
                          }
                        />
                        <RangeField
                          label="Start Frame"
                          value={mf.startFrame}
                          min={0}
                          max={Math.max(0, mf.frames - 1)}
                          step={1}
                          onChange={(v) => updateMuzzle({ startFrame: v })}
                        />
                      </div>
                      {mf.frames > 1 && (
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <label className="block space-y-1 text-[11px] font-medium text-stone-600 dark:text-stone-300">
                            <span>Frame Playback</span>
                            <select
                              value={mf.playMode}
                              onChange={(event) =>
                                updateMuzzle({
                                  playMode: event.target.value as FlightTrailPlayMode,
                                })
                              }
                              className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-800 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200"
                            >
                              <option value="lifetime">Over Lifetime</option>
                              <option value="loop">Loop at FPS</option>
                              <option value="pingpong">Ping-Pong</option>
                              <option value="random">Random Static Cell</option>
                            </select>
                          </label>
                          <RangeField
                            label="Strip FPS"
                            value={mf.fps}
                            min={1}
                            max={60}
                            step={1}
                            onChange={(v) => updateMuzzle({ fps: v })}
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Emission & Kinematics */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-2.5 rounded-xl border border-stone-200 p-3.5 dark:border-stone-700">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">
                      Burst Emission
                    </div>
                    <RangeField
                      label="Particles per Burst"
                      value={mf.count}
                      min={1}
                      max={64}
                      step={1}
                      onChange={(v) => updateMuzzle({ count: v, preset: 'custom' })}
                    />
                    <RangeField
                      label="Cone Spread"
                      value={mf.spreadDeg}
                      min={0}
                      max={360}
                      step={2}
                      suffix=" deg"
                      onChange={(v) => updateMuzzle({ spreadDeg: v, preset: 'custom' })}
                    />
                    <RangeField
                      label="Angle Offset"
                      value={mf.angleOffsetDeg}
                      min={-180}
                      max={180}
                      step={5}
                      suffix=" deg"
                      onChange={(v) => updateMuzzle({ angleOffsetDeg: v })}
                    />
                    <RangeField
                      label="Launch Speed"
                      value={mf.speed}
                      min={0}
                      max={450}
                      step={5}
                      onChange={(v) => updateMuzzle({ speed: v, preset: 'custom' })}
                    />
                    <RangeField
                      label="Spawn Jitter"
                      value={mf.jitterPx}
                      min={0}
                      max={20}
                      step={0.5}
                      suffix=" px"
                      onChange={(v) => updateMuzzle({ jitterPx: v })}
                    />
                  </div>

                  <div className="space-y-2.5 rounded-xl border border-stone-200 p-3.5 dark:border-stone-700">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">
                      Lifetime & Physics
                    </div>
                    <RangeField
                      label="Lifetime"
                      value={mf.lifeFrames}
                      min={2}
                      max={120}
                      step={1}
                      suffix=" ticks"
                      onChange={(v) => updateMuzzle({ lifeFrames: v, preset: 'custom' })}
                    />
                    <RangeField
                      label="Life Jitter"
                      value={mf.lifeJitter}
                      min={0}
                      max={0.8}
                      step={0.05}
                      onChange={(v) => updateMuzzle({ lifeJitter: v })}
                    />
                    <RangeField
                      label="Gravity"
                      value={mf.gravity}
                      min={-0.5}
                      max={0.5}
                      step={0.01}
                      onChange={(v) => updateMuzzle({ gravity: v, preset: 'custom' })}
                    />
                    <RangeField
                      label="Drag"
                      value={mf.drag}
                      min={0.75}
                      max={1}
                      step={0.01}
                      onChange={(v) => updateMuzzle({ drag: v, preset: 'custom' })}
                    />
                    <RangeField
                      label="Max Pool Size"
                      value={mf.maxParticles}
                      min={16}
                      max={256}
                      step={8}
                      onChange={(v) => updateMuzzle({ maxParticles: v })}
                    />
                  </div>
                </div>

                {/* Size, Rotation & Color */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-2.5 rounded-xl border border-stone-200 p-3.5 dark:border-stone-700">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">
                      Scale, Alpha & Spin
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <RangeField
                        label="Scale Start"
                        value={mf.scaleStart}
                        min={0.1}
                        max={4}
                        step={0.05}
                        suffix="x"
                        onChange={(v) => updateMuzzle({ scaleStart: v })}
                      />
                      <RangeField
                        label="Scale End"
                        value={mf.scaleEnd}
                        min={0}
                        max={4}
                        step={0.05}
                        suffix="x"
                        onChange={(v) => updateMuzzle({ scaleEnd: v })}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <RangeField
                        label="Alpha Start"
                        value={mf.alphaStart}
                        min={0}
                        max={1}
                        step={0.05}
                        onChange={(v) => updateMuzzle({ alphaStart: v })}
                      />
                      <RangeField
                        label="Alpha End"
                        value={mf.alphaEnd}
                        min={0}
                        max={1}
                        step={0.05}
                        onChange={(v) => updateMuzzle({ alphaEnd: v })}
                      />
                    </div>
                    <label className="block space-y-1 text-[11px] font-medium text-stone-600 dark:text-stone-300">
                      <span>Rotation</span>
                      <select
                        value={mf.rotateMode}
                        onChange={(event) =>
                          updateMuzzle({
                            rotateMode: event.target.value as MuzzleParticleRotateMode,
                          })
                        }
                        className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-800 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200"
                      >
                        <option value="random">Random Spin</option>
                        <option value="align">Align to Particle Velocity</option>
                        <option value="direction">Align to Barrel Heading</option>
                        <option value="none">Upright (0 deg)</option>
                      </select>
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                      <RangeField
                        label="Spin Min"
                        value={mf.spinMin}
                        min={-24}
                        max={24}
                        step={1}
                        onChange={(v) => updateMuzzle({ spinMin: v })}
                      />
                      <RangeField
                        label="Spin Max"
                        value={mf.spinMax}
                        min={-24}
                        max={24}
                        step={1}
                        onChange={(v) => updateMuzzle({ spinMax: v })}
                      />
                    </div>
                  </div>

                  <div className="space-y-3 rounded-xl border border-stone-200 p-3.5 dark:border-stone-700">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">
                      Color, Blend & Depth
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <label className="block space-y-1 text-[11px] font-medium text-stone-600 dark:text-stone-300">
                        <span>Start Color</span>
                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            value={mf.color}
                            onChange={(event) =>
                              updateMuzzle({ color: event.target.value, rainbow: false })
                            }
                            className="h-8 w-10 cursor-pointer rounded border border-stone-300 bg-white p-0.5 dark:border-stone-700 dark:bg-stone-800"
                          />
                          <span className="font-mono text-[11px] text-stone-600 dark:text-stone-300">
                            {mf.color}
                          </span>
                        </div>
                      </label>
                      <label className="block space-y-1 text-[11px] font-medium text-stone-600 dark:text-stone-300">
                        <span>End Color</span>
                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            value={mf.colorEnd || mf.color}
                            onChange={(event) =>
                              updateMuzzle({ colorEnd: event.target.value, rainbow: false })
                            }
                            className="h-8 w-10 cursor-pointer rounded border border-stone-300 bg-white p-0.5 dark:border-stone-700 dark:bg-stone-800"
                          />
                          {mf.colorEnd ? (
                            <button
                              type="button"
                              onClick={() => updateMuzzle({ colorEnd: '' })}
                              className="cursor-pointer text-[11px] text-rose-600 hover:underline dark:text-rose-400"
                            >
                              Clear
                            </button>
                          ) : (
                            <span className="text-[11px] text-stone-400">Same</span>
                          )}
                        </div>
                      </label>
                    </div>
                    <label className="flex cursor-pointer items-center gap-2 text-xs text-stone-700 dark:text-stone-300">
                      <input
                        type="checkbox"
                        checked={mf.rainbow}
                        onChange={(event) => updateMuzzle({ rainbow: event.target.checked })}
                        className="h-3.5 w-3.5 cursor-pointer rounded text-forge-600 focus:ring-forge-500"
                      />
                      Cycle rainbow colors
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                      <label className="block space-y-1 text-[11px] font-medium text-stone-600 dark:text-stone-300">
                        <span>Blend Mode</span>
                        <select
                          value={mf.blend}
                          onChange={(event) =>
                            updateMuzzle({ blend: event.target.value as 'alpha' | 'add' })
                          }
                          className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-800 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200"
                        >
                          <option value="add">Additive Glow</option>
                          <option value="alpha">Standard Alpha</option>
                        </select>
                      </label>
                      <label className="block space-y-1 text-[11px] font-medium text-stone-600 dark:text-stone-300">
                        <span>Draw Depth</span>
                        <select
                          value={mf.depth}
                          onChange={(event) =>
                            updateMuzzle({ depth: event.target.value as FlightTrailDepth })
                          }
                          className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-800 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200"
                        >
                          {DEPTH_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <>
                {/* Explosion Burst Presets */}
                <div>
                  <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">
                    <Zap className="h-3.5 w-3.5" />
                    Explosion Burst Presets (effects.sdk)
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
                    {MUZZLE_BURST_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        title={preset.hint}
                        onClick={() =>
                          updateMuzzle({
                            enabled: true,
                            mode: 'explosion',
                            burst: mergeMuzzleBurstConfig({
                              ...mf.burst,
                              ...preset.patch,
                              preset: preset.id,
                            }),
                          })
                        }
                        className={`cursor-pointer rounded-lg border px-2.5 py-2 text-left transition-colors ${
                          mf.burst.preset === preset.id
                            ? 'border-forge-500 bg-forge-50/70 dark:border-forge-600 dark:bg-forge-950/40'
                            : 'border-stone-200 bg-stone-50/70 hover:border-forge-400 dark:border-stone-700 dark:bg-stone-950/40'
                        }`}
                      >
                        <div className="text-xs font-semibold text-stone-800 dark:text-stone-100">
                          {preset.name}
                        </div>
                        <div className="mt-0.5 line-clamp-1 text-[10px] text-stone-500 dark:text-stone-400">
                          {preset.hint}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Geometry & Timing */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-2.5 rounded-xl border border-stone-200 p-3.5 dark:border-stone-700">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">
                      Ring & Timing
                    </div>
                    <RangeField
                      label="Radius"
                      value={mf.burst.radius}
                      min={2}
                      max={80}
                      step={1}
                      suffix=" px"
                      onChange={(v) => updateBurst({ radius: v })}
                    />
                    <RangeField
                      label="Ring Thickness"
                      value={mf.burst.thickness}
                      min={0.5}
                      max={32}
                      step={0.5}
                      suffix=" px"
                      onChange={(v) => updateBurst({ thickness: v })}
                    />
                    <RangeField
                      label="White Hot Core"
                      value={mf.burst.core}
                      min={0}
                      max={24}
                      step={0.5}
                      suffix=" px"
                      onChange={(v) => updateBurst({ core: v })}
                    />
                    <RangeField
                      label="Grow Multiplier"
                      value={mf.burst.grow}
                      min={0}
                      max={6}
                      step={0.1}
                      suffix="x"
                      onChange={(v) => updateBurst({ grow: v })}
                    />
                    <RangeField
                      label="Duration / Live"
                      value={mf.burst.live}
                      min={2}
                      max={60}
                      step={1}
                      suffix=" ticks"
                      onChange={(v) =>
                        updateBurst({ live: v, duration: Math.min(mf.burst.duration, v) })
                      }
                    />
                    <RangeField
                      label="Expand Duration"
                      value={mf.burst.duration}
                      min={1}
                      max={60}
                      step={1}
                      suffix=" ticks"
                      onChange={(v) => updateBurst({ duration: v })}
                    />
                  </div>

                  <div className="space-y-2.5 rounded-xl border border-stone-200 p-3.5 dark:border-stone-700">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">
                      Shape, Style & Color
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <label className="block space-y-1 text-[11px] font-medium text-stone-600 dark:text-stone-300">
                        <span>Art Style</span>
                        <select
                          value={mf.burst.style ?? 'classic'}
                          onChange={(event) =>
                            updateBurst({ style: event.target.value as BeamArtStyle })
                          }
                          className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-800 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200"
                        >
                          <option value="classic">Classic Beam</option>
                          <option value="soft">Soft Glow</option>
                          <option value="plasma">Plasma Core</option>
                        </select>
                      </label>
                      <label className="block space-y-1 text-[11px] font-medium text-stone-600 dark:text-stone-300">
                        <span>Burst Shape</span>
                        <select
                          value={currentBurstShape}
                          onChange={(event) =>
                            updateBurst({ shape: event.target.value as BurstShape })
                          }
                          className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-800 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200"
                        >
                          <option value="ring">Ring</option>
                          <option value="star">Star</option>
                          <option value="spin_star">Spinning Star</option>
                          <option value="none">No Ring (Glow Only)</option>
                        </select>
                      </label>
                    </div>
                    {(currentBurstShape === 'star' || currentBurstShape === 'spin_star') && (
                      <div className="grid grid-cols-2 gap-3">
                        <RangeField
                          label="Star Points"
                          value={mf.burst.starPoints ?? 5}
                          min={3}
                          max={12}
                          step={1}
                          onChange={(v) => updateBurst({ starPoints: v })}
                        />
                        {currentBurstShape === 'spin_star' && (
                          <RangeField
                            label="Spin Speed"
                            value={mf.burst.spin ?? 0.16}
                            min={-0.8}
                            max={0.8}
                            step={0.02}
                            onChange={(v) => updateBurst({ spin: v })}
                          />
                        )}
                      </div>
                    )}
                    <div className="grid grid-cols-2 gap-3">
                      <RangeField
                        label="Ellipse X"
                        value={mf.burst.ellipseX}
                        min={0.2}
                        max={2.5}
                        step={0.05}
                        onChange={(v) => updateBurst({ ellipseX: v })}
                      />
                      <RangeField
                        label="Ellipse Y"
                        value={mf.burst.ellipseY}
                        min={0.2}
                        max={2.5}
                        step={0.05}
                        onChange={(v) => updateBurst({ ellipseY: v })}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <RangeField
                        label="Edge Noise"
                        value={mf.burst.noise}
                        min={0}
                        max={4}
                        step={0.1}
                        onChange={(v) => updateBurst({ noise: v })}
                      />
                      <RangeField
                        label="Fade Rate"
                        value={mf.burst.fade}
                        min={0.1}
                        max={3}
                        step={0.05}
                        onChange={(v) => updateBurst({ fade: v })}
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <label className="flex items-center gap-2 text-xs text-stone-700 dark:text-stone-300">
                        <input
                          type="color"
                          value={mf.burst.color}
                          onChange={(event) =>
                            updateBurst({ color: event.target.value, rainbow: false })
                          }
                          className="h-7 w-9 cursor-pointer rounded border border-stone-300 bg-white p-0.5 dark:border-stone-700 dark:bg-stone-800"
                        />
                        <span>Burst Color</span>
                      </label>
                      <label className="flex cursor-pointer items-center gap-1.5 text-xs text-stone-700 dark:text-stone-300">
                        <input
                          type="checkbox"
                          checked={mf.burst.rainbow}
                          onChange={(event) => updateBurst({ rainbow: event.target.checked })}
                          className="h-3.5 w-3.5 cursor-pointer rounded text-forge-600 focus:ring-forge-500"
                        />
                        Rainbow
                      </label>
                      <label className="flex cursor-pointer items-center gap-1.5 text-xs text-stone-700 dark:text-stone-300">
                        <input
                          type="checkbox"
                          checked={mf.burst.smoke}
                          onChange={(event) => updateBurst({ smoke: event.target.checked })}
                          className="h-3.5 w-3.5 cursor-pointer rounded text-forge-600 focus:ring-forge-500"
                        />
                        Smoke Puffs
                      </label>
                    </div>
                  </div>
                </div>

                {/* Center Glow + Rebuffer + Depth */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-2.5 rounded-xl border border-stone-200 p-3.5 dark:border-stone-700">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">
                      Center Glow Sprite
                    </div>
                    <label className="block space-y-1 text-[11px] font-medium text-stone-600 dark:text-stone-300">
                      <span>Glow Shape</span>
                      <select
                        value={currentGlowShape}
                        onChange={(event) =>
                          updateBurst({
                            centerGlow: {
                              ...centerGlow,
                              shape: event.target.value as BurstGlowShape,
                            },
                          })
                        }
                        className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-800 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200"
                      >
                        <option value="spin_star">Spinning Star</option>
                        <option value="star">Static Star</option>
                        <option value="orb">Soft Halo Orb</option>
                        <option value="none">Disabled</option>
                      </select>
                    </label>
                    {currentGlowShape !== 'none' && (
                      <>
                        <div className="grid grid-cols-2 gap-3">
                          <RangeField
                            label="Glow Scale"
                            value={centerGlow.scale ?? 2}
                            min={0.3}
                            max={5}
                            step={0.1}
                            suffix="x"
                            onChange={(v) =>
                              updateBurst({ centerGlow: { ...centerGlow, scale: v } })
                            }
                          />
                          <RangeField
                            label="Glow Expand"
                            value={centerGlow.expand ?? 1}
                            min={0}
                            max={3}
                            step={0.1}
                            onChange={(v) =>
                              updateBurst({ centerGlow: { ...centerGlow, expand: v } })
                            }
                          />
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="flex cursor-pointer items-center gap-1.5 text-xs text-stone-700 dark:text-stone-300">
                            <input
                              type="checkbox"
                              checked={centerGlow.inner ?? true}
                              onChange={(event) =>
                                updateBurst({
                                  centerGlow: { ...centerGlow, inner: event.target.checked },
                                })
                              }
                              className="h-3.5 w-3.5 cursor-pointer rounded text-forge-600 focus:ring-forge-500"
                            />
                            White Inner Core
                          </label>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="color"
                              value={centerGlow.color || mf.burst.color}
                              onChange={(event) =>
                                updateBurst({
                                  centerGlow: { ...centerGlow, color: event.target.value },
                                })
                              }
                              className="h-7 w-9 cursor-pointer rounded border border-stone-300 bg-white p-0.5 dark:border-stone-700 dark:bg-stone-800"
                            />
                            {centerGlow.color ? (
                              <button
                                type="button"
                                onClick={() =>
                                  updateBurst({ centerGlow: { ...centerGlow, color: '' } })
                                }
                                className="cursor-pointer text-[11px] text-rose-600 hover:underline dark:text-rose-400"
                              >
                                Match
                              </button>
                            ) : (
                              <span className="text-[11px] text-stone-400">Matches ring</span>
                            )}
                          </div>
                        </div>
                      </>
                    )}
                  </div>

                  <div className="space-y-3 rounded-xl border border-stone-200 p-3.5 dark:border-stone-700">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">
                      Rebuffer & Depth
                    </div>
                    <label className="flex cursor-pointer items-center gap-2 text-xs text-stone-700 dark:text-stone-300">
                      <input
                        type="checkbox"
                        checked={mf.burst.rebuffer}
                        onChange={(event) => updateBurst({ rebuffer: event.target.checked })}
                        className="h-3.5 w-3.5 cursor-pointer rounded text-forge-600 focus:ring-forge-500"
                      />
                      Rebuffer Flash / Implode Pulse
                    </label>
                    {mf.burst.rebuffer && (
                      <div className="grid grid-cols-2 gap-3">
                        <label className="block space-y-1 text-[11px] font-medium text-stone-600 dark:text-stone-300">
                          <span>Mode</span>
                          <select
                            value={mf.burst.rebufferMode ?? 'px'}
                            onChange={(event) =>
                              updateBurst({ rebufferMode: event.target.value as RebufferMode })
                            }
                            className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-800 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200"
                          >
                            <option value="px">Implode (PX)</option>
                            <option value="pulse">Pulse</option>
                            <option value="flash">Flash</option>
                          </select>
                        </label>
                        <RangeField
                          label="Trigger Tick"
                          value={mf.burst.rebufferAt ?? 5}
                          min={2}
                          max={40}
                          step={1}
                          onChange={(v) => updateBurst({ rebufferAt: v })}
                        />
                      </div>
                    )}
                    <label className="block space-y-1 text-[11px] font-medium text-stone-600 dark:text-stone-300">
                      <span>Draw Depth</span>
                      <select
                        value={mf.burst.depth}
                        onChange={(event) =>
                          updateBurst({ depth: event.target.value as FlightTrailDepth })
                        }
                        className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-800 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200"
                      >
                        {DEPTH_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200/80 bg-stone-50/70 px-5 py-3 text-xs dark:border-stone-800 dark:bg-stone-950/60">
          <span className="text-[11px] text-stone-500 dark:text-stone-400">
            Press Spacebar inside the preview or hold canvas to fire a burst at the reticle.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-lg bg-forge-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-forge-700"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};

const DEFAULT_CENTER_GLOW = {
  shape: 'spin_star' as BurstGlowShape,
  scale: 2.0,
  expand: 1.0,
  spin: 0.16,
  inner: true,
  color: '',
};
