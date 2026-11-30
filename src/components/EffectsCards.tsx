import { useRef, useState } from 'react';
import type {
  BurstGlowConfig,
  CustomSoundAsset,
  CustomSoundsConfig,
  ExplosionEffectConfig,
  ExplosionFireSpawnConfig,
  ExplosionPreset,
  RibbonTrailConfig,
  WeaponProject,
} from '../types/weapon';
import { DEFAULT_EXPLOSION_EFFECT, EXPLOSION_PRESETS } from '../data/explosionPresets';
import { DEFAULT_BURST_GLOW } from '../data/beam';
import { takeoverMissileActive } from '../data/airstrike';
import { fireSequenceMissileActive } from '../data/fireSequence';
import { bitBuilderMode } from '../data/spriteBuilder';
import { DEFAULT_CUSTOM_SOUNDS, INTERVAL_PRESETS, SOUND_PRIORITIES } from '../data/soundPresets';
import { ExplosionPreview } from './ExplosionPreview';
import { NumberInput } from './NumberInput';
import { PoisonDoseField } from './PoisonDoseField';
import { RibbonTrailPreview } from './RibbonTrailPreview';
import { SpritePickButton } from './SpritePickButton';
import {
  SectionHeader,
  SubSectionTitle,
  TooltipLabel,
  UnitNumberInput,
  buildTooltip,
} from './RecordEditor';
import { AlertTriangle, Sparkles, Volume2, Zap } from 'lucide-react';

const RIBBON_DEFAULT: RibbonTrailConfig = {
  enabled: false,
  max: 12,
  every: 2,
  vanish: 2,
  coreWidth: 8,
  glowWidth: 13,
  noise: 0,
  rainbow: false,
  color: '#ffffff',
  target: 'main',
};

/** A missile or placed mine family has entities for `wa.on.missile_frame` or `fx.tracker` to sample. */
export function supportsRibbonTrail(project: WeaponProject): boolean {
  return (
    project.fireType === 'power' ||
    project.fireType === 'drop' ||
    takeoverMissileActive(project) ||
    fireSequenceMissileActive(project)
  );
}

/**
 * WA blasts a thrown/launched missile and a placed mine. A native strike's
 * bombs are created from the strike's own record copy, not a weapon slot, so
 * the claim's `on_explode` never runs for them; Lua airstrike takeover and
 * `wf-lib/wfws_firing` launch missiles through this claim's `projectile` table so
 * `on_explode` runs.
 */
export function supportsExplosionEffect(project: WeaponProject): boolean {
  return (
    project.fireType === 'power' ||
    project.fireType === 'drop' ||
    project.fireType === 'beam' ||
    takeoverMissileActive(project) ||
    fireSequenceMissileActive(project)
  );
}

/** A missile or mine: WA blasts it, so `on_explode` runs. */
export function supportsExplosionSound(project: WeaponProject): boolean {
  return supportsExplosionEffect(project) && project.fireType !== 'beam';
}

/**
 * `on_fire` is WA's fire dispatch, so the launch WAV needs nothing but a weapon
 * WA actually fires. A melee claim does fire now (a ghost shot WA ends the turn
 * for), but a launch WAV rides an `on_fire` hook, and giving a melee one would
 * put a hand-written body in front of the ghost it needs WA to build. Its swing
 * sounds the strikes instead (`melee.hitSound` / `missSound`).
 */
export function supportsLaunchSound(project: WeaponProject): boolean {
  return project.fireType !== 'melee';
}

/** Only a round WA flies has `wa.on.missile_frame` samples to tick against. */
export function supportsIntervalSound(project: WeaponProject): boolean {
  return (
    project.fireType === 'power' ||
    (project.fireType === 'drop' && !!project.body.fuse) ||
    takeoverMissileActive(project) ||
    fireSequenceMissileActive(project)
  );
}

interface CardProps {
  project: WeaponProject;
  onChange: (updated: Partial<WeaponProject>) => void;
}

const inputClass =
  'w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums text-stone-900 focus:outline-hidden focus:ring-2 focus:ring-forge-500 disabled:opacity-50 dark:border-stone-700 dark:bg-stone-900 dark:text-white';
const selectClass =
  'w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs text-stone-900 focus:outline-hidden focus:ring-2 focus:ring-forge-500 disabled:opacity-50 dark:border-stone-700 dark:bg-stone-900 dark:text-white';

function updateRibbon(
  project: WeaponProject,
  onChange: CardProps['onChange'],
  patch: Partial<RibbonTrailConfig>
) {
  onChange({ ribbonTrail: { ...(project.ribbonTrail ?? RIBBON_DEFAULT), ...patch } });
}

export function RibbonTrailCard({ project, onChange }: CardProps) {
  if (!supportsRibbonTrail(project)) return null;
  const ribbon = project.ribbonTrail ?? RIBBON_DEFAULT;
  const update = (patch: Partial<RibbonTrailConfig>) => updateRibbon(project, onChange, patch);
  // A bit is only a bit to the builder: it is the classifier that tells the
  // round from its frags, and it needs both the primary art and the bit role.
  // Without them "Cluster Bits" has nothing to recognise.
  const bitIdentity = bitBuilderMode(project) !== null;

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Ribbon Trail"
        code="wf-lib/effects/trail (wf.sdk)"
        icon={<Zap className="h-4 w-4 text-forge-500" aria-hidden="true" />}
        desc="Samples the flying projectile and draws an additive tapered beam + glow ribbon trail. Automatically adds wf.sdk to mod dependencies."
        right={
          <label
            className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 transition-colors ${
              ribbon.enabled
                ? 'border-forge-400/70 bg-forge-50/70 dark:border-forge-600/60 dark:bg-forge-950/35'
                : 'border-stone-200 bg-white hover:border-stone-300 dark:border-stone-700 dark:bg-stone-800/80 dark:hover:border-stone-600'
            }`}
          >
            <input
              type="checkbox"
              checked={ribbon.enabled}
              onChange={(e) => update({ enabled: e.target.checked })}
              className="h-3.5 w-3.5 cursor-pointer rounded text-forge-600 focus:ring-forge-500"
            />
            <span className="text-xs font-semibold text-stone-900 dark:text-stone-100">
              Enable Trail
            </span>
          </label>
        }
      />

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
        {/* Controls Column */}
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-0.5 text-[11px] font-medium text-stone-500 dark:text-stone-400">
              Presets:
            </span>
            {[
              {
                name: 'PX Bullet',
                patch: { max: 12, every: 2, vanish: 2, coreWidth: 8, glowWidth: 13, color: '#ffffff' },
              },
              {
                name: 'Thin Streak',
                patch: { max: 8, every: 1, vanish: 2, coreWidth: 3, glowWidth: 6, color: '#ffffff' },
              },
              {
                name: 'Plasma Blue',
                patch: { max: 14, every: 1, vanish: 2, coreWidth: 6, glowWidth: 15, color: '#4cb5ff' },
              },
              {
                name: 'Solar Amber',
                patch: { max: 12, every: 1, vanish: 1, coreWidth: 5, glowWidth: 12, color: '#ff9436' },
              },
            ].map((preset) => (
              <button
                key={preset.name}
                type="button"
                onClick={() => update(preset.patch)}
                className="rounded-md border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-stone-700 transition-colors hover:border-stone-300 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-800/80 dark:text-stone-200 dark:hover:border-stone-600 dark:hover:bg-stone-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {preset.name}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
            <div>
              <TooltipLabel
                label="Trail Colour"
                code="r, g, b"
                desc="RGB tint applied multiplicatively to the beam and glow sheets."
                htmlFor="ribbon-color"
              />
              <div className="flex items-center gap-1.5">
                <input
                  id="ribbon-color"
                  type="color"
                  value={/^#[0-9a-fA-F]{6}$/.test(ribbon.color) ? ribbon.color : '#ffffff'}
                  onChange={(e) => update({ color: e.target.value })}
                  className="h-8 w-9 shrink-0 cursor-pointer rounded-lg border border-stone-200 bg-white p-0.5 dark:border-stone-700 dark:bg-stone-900"
                />
                <input
                  aria-label="Ribbon colour hex"
                  type="text"
                  value={ribbon.color}
                  onChange={(e) => update({ color: e.target.value })}
                  spellCheck={false}
                  className={inputClass}
                />
              </div>
            </div>

            <div>
              <TooltipLabel
                label="Core Width"
                code="core_w"
                desc="Sharp inner beam width in pixels."
                htmlFor="ribbon-core"
              />
              <UnitNumberInput
                id="ribbon-core"
                min={0}
                max={40}
                step={0.5}
                value={ribbon.coreWidth}
                onChange={(e) => update({ coreWidth: Number(e.target.value) })}
                unit="px"
              />
            </div>

            <div>
              <TooltipLabel
                label="Glow Width"
                code="glow_w"
                desc="Outer halo width in pixels using beam_glow.png. Set to 0 for core only."
                htmlFor="ribbon-glow"
              />
              <UnitNumberInput
                id="ribbon-glow"
                min={0}
                max={40}
                step={0.5}
                value={ribbon.glowWidth}
                onChange={(e) => update({ glowWidth: Number(e.target.value) })}
                unit="px"
              />
            </div>

            <div>
              <TooltipLabel
                label="Trail Length"
                code="max"
                desc="Maximum number of sampled points held in the ribbon buffer."
                htmlFor="ribbon-max"
              />
              <UnitNumberInput
                id="ribbon-max"
                min={2}
                max={64}
                value={ribbon.max}
                onChange={(e) => update({ max: Number(e.target.value) })}
                unit="pts"
              />
            </div>

            <div>
              <TooltipLabel
                label="Sample Interval"
                code="every"
                desc="Game frames between position samples (50 Hz; 1 = every frame)."
                htmlFor="ribbon-every"
              />
              <UnitNumberInput
                id="ribbon-every"
                min={1}
                max={10}
                value={ribbon.every}
                onChange={(e) => update({ every: Number(e.target.value) })}
                unit="f"
              />
            </div>

            <div>
              <TooltipLabel
                label="Tail Fade Rate"
                code="vanish"
                desc="Frames between shedding trailing points once flight ends."
                htmlFor="ribbon-vanish"
              />
              <UnitNumberInput
                id="ribbon-vanish"
                min={1}
                max={10}
                value={ribbon.vanish}
                onChange={(e) => update({ vanish: Number(e.target.value) })}
                unit="f"
              />
            </div>

            <div>
              <TooltipLabel
                label="Crackle Noise"
                code="noise"
                desc="Lateral jitter in pixels: each point is pushed along the trail's normal by a fixed noise table, so the ribbon crackles like PX's reach arcs. 0 is a straight trail, 4 to 9 reads as electricity."
                htmlFor="ribbon-noise"
              />
              <UnitNumberInput
                id="ribbon-noise"
                min={0}
                max={24}
                step={0.5}
                value={ribbon.noise ?? 0}
                onChange={(e) => update({ noise: Number(e.target.value) })}
                unit="px"
              />
            </div>
          </div>

          {/* Texture Style & Trail Algorithm */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <TooltipLabel
                label="Texture Style"
                code="style"
                desc="Shared wf.sdk beam and glow texture family."
              />
              <div className="grid grid-cols-3 gap-1 rounded-xl border border-stone-200 bg-stone-100 p-1 dark:border-stone-800 dark:bg-stone-950/60">
                {(
                  [
                    { id: 'classic', label: 'Classic' },
                    { id: 'soft', label: 'Soft' },
                    { id: 'plasma', label: 'Plasma' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => update({ style: opt.id })}
                    className={`rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                      (ribbon.style ?? 'classic') === opt.id
                        ? 'bg-white text-stone-900 shadow-xs ring-1 ring-forge-500/35 dark:bg-stone-800 dark:text-white'
                        : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <TooltipLabel
                label="Trail Algorithm"
                code="mode"
                desc="Electric jitters per point, Straight is clean, Wavy ripples a sine wave, Helix weaves twin strands."
              />
              <div className="grid grid-cols-4 gap-1 rounded-xl border border-stone-200 bg-stone-100 p-1 dark:border-stone-800 dark:bg-stone-950/60">
                {(
                  [
                    { id: 'electric', label: 'Electric' },
                    { id: 'straight', label: 'Straight' },
                    { id: 'wavy', label: 'Wavy' },
                    { id: 'helix', label: 'Helix' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => update({ mode: opt.id })}
                    className={`rounded-lg px-1.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                      (ribbon.mode ?? 'electric') === opt.id
                        ? 'bg-white text-stone-900 shadow-xs ring-1 ring-forge-500/35 dark:bg-stone-800 dark:text-white'
                        : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* PX's hue cycle, one clock for the whole ribbon. */}
          <label
            className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 transition-colors ${
              ribbon.rainbow
                ? 'border-forge-400/70 bg-forge-50/60 dark:border-forge-600/60 dark:bg-forge-950/30'
                : 'border-stone-200 bg-stone-50/70 hover:border-stone-300 dark:border-stone-800 dark:bg-stone-950/40 dark:hover:border-stone-700'
            }`}
          >
            <input
              id="ribbon-rainbow"
              type="checkbox"
              checked={!!ribbon.rainbow}
              onChange={(e) => update({ rainbow: e.target.checked })}
              className="h-3.5 w-3.5 cursor-pointer rounded text-forge-600 focus:ring-forge-500"
            />
            <span className="text-xs font-semibold text-stone-900 dark:text-stone-100">Rainbow</span>
            <span className="text-[11px] text-stone-500 dark:text-stone-400">
              cycle the hue along the ribbon and with the clock (PX SetRainbowMode)
            </span>
          </label>

          <div>
            <TooltipLabel
              label="Attach To"
              code="wa.on.missile_frame"
              desc="Which missiles of the weapon get the ribbon. The flight builder decides which is the round and which are its cluster bits (sb.role); Cluster Bits needs that builder role, because nothing else can tell a frag from the round. Without the builder, Main skips a first-seen round that is born into a live ribbon, which is how a cluster bit is recognised."
            />
            <div className="grid grid-cols-3 gap-1 rounded-xl border border-stone-200 bg-stone-100 p-1 dark:border-stone-800 dark:bg-stone-950/60">
              {(
                [
                  { id: 'main', label: 'Main Round' },
                  { id: 'bits', label: 'Cluster Bits' },
                  { id: 'all', label: 'Every Part' },
                ] as const
              ).map((option) => {
                const value = option.id === 'bits' ? 'bit' : option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => update({ target: value })}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      (ribbon.target ?? 'main') === value
                        ? 'bg-white text-stone-900 shadow-xs ring-1 ring-forge-500/35 dark:bg-stone-800 dark:text-white'
                        : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-white'
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
            {(ribbon.target ?? 'main') === 'bit' && !bitIdentity && (
              <p className="mt-1.5 flex items-start gap-1 text-[11px] text-amber-700 dark:text-amber-300">
                <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
                {project.burst === 'clusters' ? (
                  <>
                    The flight builder is off, or it owns no cluster-bit art, so nothing can tell a
                    frag from the round: this choice draws no ribbon. Choose Main Round or Every
                    Part, or give the builder its bit role.
                  </>
                ) : (
                  <>
                    This weapon doesn't burst into clusters, so there is nothing to trail and
                    this choice draws no ribbon. Choose Main Round or Every Part.
                  </>
                )}
              </p>
            )}
          </div>
        </div>

        {/* Live Action Canvas Column */}
        <RibbonTrailPreview config={ribbon} />
      </div>
    </div>
  );
}

interface BurstNumFieldProps {
  id: string;
  label: string;
  code: string;
  hint: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  onChange: (value: number) => void;
}

function BurstNumField({
  id,
  label,
  code,
  hint,
  value,
  min,
  max,
  step,
  unit,
  onChange,
}: BurstNumFieldProps) {
  return (
    <div>
      <TooltipLabel label={label} code={code} desc={hint} htmlFor={id} />
      <UnitNumberInput
        id={id}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        title={buildTooltip(hint, code)}
        unit={unit}
      />
    </div>
  );
}

export function ExplosionEffectCard({ project, onChange }: CardProps) {
  if (!supportsExplosionEffect(project)) return null;
  const isBeam = project.fireType === 'beam';
  const fx: ExplosionEffectConfig = project.explosionEffect ?? DEFAULT_EXPLOSION_EFFECT;
  const update = (patch: Partial<ExplosionEffectConfig>) => {
    onChange({ explosionEffect: { ...fx, ...patch } });
  };
  const customOnExplode =
    !isBeam &&
    !!project.enableCustomLua &&
    /^\s*on_explode\s*=/m.test(project.customLuaSnippet || '');
  const soundMode = typeof fx.sound === 'number' ? 'id' : fx.sound;

  return (
    <div className="space-y-5">
      <SectionHeader
        title={isBeam ? 'Beam Impact Explosion' : 'Explosion Burst'}
        code={isBeam ? 'on_impact -> wf-lib/effects/px_effects (wf.sdk)' : 'wf-lib/effects/px_effects (wf.sdk)'}
        icon={<Sparkles className="h-4 w-4 text-forge-500" aria-hidden="true" />}
        desc={
          isBeam
            ? 'Full wf.sdk burst and optional custom_explosion blast spawned at the beam impact point inside on_impact.'
            : 'Shockwave ring and squashed lens rendered from on_explode using beam, beam_glow, and optional smoke sheets.'
        }
        right={
          <label
            className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 transition-colors ${
              fx.enabled
                ? 'border-forge-400/70 bg-forge-50/70 dark:border-forge-600/60 dark:bg-forge-950/35'
                : 'border-stone-200 bg-white hover:border-stone-300 dark:border-stone-700 dark:bg-stone-800/80 dark:hover:border-stone-600'
            }`}
          >
            <input
              type="checkbox"
              checked={fx.enabled}
              onChange={(e) => update({ enabled: e.target.checked })}
              className="h-3.5 w-3.5 cursor-pointer rounded text-forge-600 focus:ring-forge-500"
            />
            <span className="text-xs font-semibold text-stone-900 dark:text-stone-100">
              {isBeam ? 'Enable Impact Explosion' : 'Enable Burst'}
            </span>
          </label>
        }
      />

      {customOnExplode && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50/70 p-3 text-[11px] text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/30 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            Custom Lua defines <code className="font-mono">on_explode</code> on the Record page.
            The custom snippet wins on export unless disabled.
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
        <div className="space-y-4">
          {/* Blast Integration Mode */}
          <div>
            <TooltipLabel
              label="Blast Mode"
              code={isBeam ? 'fx.burst / blast.explode' : 'custom_explosion / on_explode'}
              desc={
                isBeam
                  ? 'Visual Burst spawns fx.burst{} at beam impact without an extra blast. Full Explosion spawns blast.explode{} with damage, knockback, crater, poison/electric hit kind, and sound.'
                  : 'Layer Over Game Blast keeps the native WA crater/damage. Replace Game Blast zeros record damage and deals damage, knockback, crater, and sound through custom_explosion.'
              }
            />
            <div className="grid grid-cols-2 gap-1 rounded-xl border border-stone-200 bg-stone-100 p-1 dark:border-stone-800 dark:bg-stone-950/60">
              {(
                isBeam
                  ? ([
                      { id: 'effect', label: 'Visual Burst (fx.burst)' },
                      { id: 'blast', label: 'Full Explosion (blast.explode)' },
                    ] as const)
                  : ([
                      { id: 'effect', label: 'Layer Over Game Blast' },
                      { id: 'blast', label: 'Replace Game Blast' },
                    ] as const)
              ).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => update({ mode: option.id })}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    fx.mode === option.id
                      ? 'bg-white text-stone-900 shadow-xs ring-1 ring-forge-500/35 dark:bg-stone-800 dark:text-white'
                      : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-white'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          {/* Which explosion the hook runs for (native missiles/clusters only). */}
          {!isBeam && (
            <div>
              <TooltipLabel
                label="Applies To"
                code="sb.role (wfws.sdk)"
                desc="Which explosions run this hook. The flight builder tells the round from its cluster bits. One claim on_explode carries the burst, the custom explosion WAV, any custom on_explode Lua in the snippet and the Terrain Stamp, so all of them follow this choice. Needs the flight builder: with it off nothing can tell the parts apart and the hook runs for every round."
              />
              <div className="grid grid-cols-3 gap-1 rounded-xl border border-stone-200 bg-stone-100 p-1 dark:border-stone-800 dark:bg-stone-950/60">
                {(
                  [
                    { id: 'all', label: 'Every Part' },
                    { id: 'main', label: 'Main Round' },
                    { id: 'bit', label: 'Cluster Bits' },
                  ] as const
                ).map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => update({ target: option.id })}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      (fx.target ?? 'all') === option.id
                        ? 'bg-white text-stone-900 shadow-xs ring-1 ring-forge-500/35 dark:bg-stone-800 dark:text-white'
                        : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-white'
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Presets */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-0.5 text-[11px] font-medium text-stone-500 dark:text-stone-400">
              Presets:
            </span>
            {(Object.keys(EXPLOSION_PRESETS) as ExplosionPreset[]).map((preset) => (
              <button
                key={preset}
                type="button"
                title={EXPLOSION_PRESETS[preset].hint}
                onClick={() =>
                  update({
                    centerGlow: undefined,
                    rebufferAt: undefined,
                    rebufferMode: undefined,
                    shape: undefined,
                    style: undefined,
                    poisonPower: 0,
                    ...EXPLOSION_PRESETS[preset].patch,
                    preset,
                  })
                }
                className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  fx.preset === preset
                    ? 'border-forge-500/70 bg-forge-50 text-forge-800 dark:border-forge-500/50 dark:bg-forge-950/40 dark:text-forge-200'
                    : 'border-stone-200 bg-white text-stone-700 hover:border-stone-300 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-800/80 dark:text-stone-200 dark:hover:border-stone-600 dark:hover:bg-stone-800'
                }`}
              >
                {EXPLOSION_PRESETS[preset].label}
              </button>
            ))}
          </div>

          <label
            className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 transition-colors ${
              fx.rainbow
                ? 'border-forge-400/70 bg-forge-50/60 dark:border-forge-600/60 dark:bg-forge-950/30'
                : 'border-stone-200 bg-stone-50/70 hover:border-stone-300 dark:border-stone-800 dark:bg-stone-950/40 dark:hover:border-stone-700'
            }`}
          >
            <input
              id="explosion-rainbow"
              type="checkbox"
              checked={!!fx.rainbow}
              onChange={(e) => update({ rainbow: e.target.checked, preset: 'custom' })}
              className="h-3.5 w-3.5 cursor-pointer rounded text-forge-600 focus:ring-forge-500"
            />
            <span className="text-xs font-semibold text-stone-900 dark:text-stone-100">Rainbow</span>
            <span className="text-[11px] text-stone-500 dark:text-stone-400">
              cycle every pass through the spectrum for the burst&apos;s life (PX CreateRainbowExplosion)
            </span>
          </label>

          {/* Core Burst Geometry & Timing */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <TooltipLabel
                label="Ring Colour"
                code="r, g, b"
                desc="RGB tint for the shockwave ring, lens flare, and optional smoke."
                htmlFor="explosion-color"
              />
              <div className="flex items-center gap-1.5">
                <input
                  id="explosion-color"
                  type="color"
                  value={/^#[0-9a-fA-F]{6}$/.test(fx.color) ? fx.color : '#6496dc'}
                  onChange={(e) => update({ color: e.target.value, preset: 'custom' })}
                  className="h-8 w-9 shrink-0 cursor-pointer rounded-lg border border-stone-200 bg-white p-0.5 dark:border-stone-700 dark:bg-stone-900"
                />
                <input
                  aria-label="Explosion colour hex"
                  type="text"
                  value={fx.color}
                  onChange={(e) => update({ color: e.target.value, preset: 'custom' })}
                  spellCheck={false}
                  className={inputClass}
                />
              </div>
            </div>

            <BurstNumField
              id="explosion-radius"
              label="Base Radius"
              code="radius"
              hint="Initial ring radius in game pixels before growth. PX custom blast formula is (damage + 2) × 2."
              value={fx.radius}
              min={1}
              max={400}
              step={1}
              unit="px"
              onChange={(radius) => update({ radius, preset: 'custom' })}
            />
            <BurstNumField
              id="explosion-thickness"
              label="Glow Thickness"
              code="thickness"
              hint="Width of the outer halo glow pass in pixels."
              value={fx.thickness}
              min={0.5}
              max={80}
              step={0.5}
              unit="px"
              onChange={(thickness) => update({ thickness, preset: 'custom' })}
            />
            <BurstNumField
              id="explosion-core"
              label="Core Sharpness"
              code="core"
              hint="Inner bright core line width in pixels (0 derives 0.9× from thickness; 2.5px floor)."
              value={fx.core ?? 0}
              min={0}
              max={80}
              step={0.5}
              unit="px"
              onChange={(core) => update({ core, preset: 'custom' })}
            />
            <BurstNumField
              id="explosion-noise"
              label="Jagged Noise"
              code="noise"
              hint="Vertex jitter intensity around the ring (0 = smooth circle)."
              value={fx.noise}
              min={0}
              max={4}
              step={0.05}
              onChange={(noise) => update({ noise, preset: 'custom' })}
            />
            <BurstNumField
              id="explosion-duration"
              label="Fade Duration"
              code="duration"
              hint="Target fade curve denominator in frames."
              value={fx.duration}
              min={1}
              max={120}
              step={1}
              unit="f"
              onChange={(duration) => update({ duration, preset: 'custom' })}
            />
            <BurstNumField
              id="explosion-fade"
              label="Fade Step"
              code="fade"
              hint="Envelope step consumed each game frame."
              value={fx.fade}
              min={-2}
              max={2}
              step={0.05}
              onChange={(fade) => update({ fade, preset: 'custom' })}
            />
            <BurstNumField
              id="explosion-grow"
              label="Growth Scale"
              code="grow"
              hint="Outward expansion multiplier across the fade duration."
              value={fx.grow}
              min={0}
              max={10}
              step={0.1}
              unit="×"
              onChange={(grow) => update({ grow, preset: 'custom' })}
            />
            <BurstNumField
              id="explosion-live"
              label="Effect Lifetime"
              code="live"
              hint="Total frames the shockwave exists at 50 Hz."
              value={fx.live}
              min={1}
              max={120}
              step={1}
              unit="f"
              onChange={(live) => update({ live, preset: 'custom' })}
            />
            <BurstNumField
              id="explosion-segments"
              label="Polygon Sides"
              code="segments"
              hint="Number of ring polygon edges (0 auto-computes radius × 1.2)."
              value={fx.segments}
              min={0}
              max={255}
              step={1}
              onChange={(segments) => update({ segments, preset: 'custom' })}
            />
            <BurstNumField
              id="explosion-ellipse-x"
              label="Lens Width Scale"
              code="ellipse[1]"
              hint="Horizontal multiplier on the squashed inner lens flare."
              value={fx.ellipseX}
              min={0.1}
              max={4}
              step={0.05}
              unit="×"
              onChange={(ellipseX) => update({ ellipseX, preset: 'custom' })}
            />
            <BurstNumField
              id="explosion-ellipse-y"
              label="Lens Height Scale"
              code="ellipse[2]"
              hint="Vertical multiplier on the inner lens flare (1 / 1 is a circle)."
              value={fx.ellipseY}
              min={0.1}
              max={4}
              step={0.05}
              unit="×"
              onChange={(ellipseY) => update({ ellipseY, preset: 'custom' })}
            />
          </div>

          {/* Texture Style & Burst Shape */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <TooltipLabel
                label="Texture Style"
                code="style"
                desc="Shared wf.sdk ribbon texture family."
              />
              <div className="grid grid-cols-3 gap-1 rounded-xl border border-stone-200 bg-stone-100 p-1 dark:border-stone-800 dark:bg-stone-950/60">
                {(
                  [
                    { id: 'classic', label: 'Classic' },
                    { id: 'soft', label: 'Soft' },
                    { id: 'plasma', label: 'Plasma' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => update({ style: opt.id, preset: 'custom' })}
                    className={`rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                      (fx.style ?? 'classic') === opt.id
                        ? 'bg-white text-stone-900 shadow-xs ring-1 ring-forge-500/35 dark:bg-stone-800 dark:text-white'
                        : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <TooltipLabel
                label="Burst Shape"
                code="shape"
                desc="Ring is the classic PX shockwave; Star and Spin Star draw spiked energy bursts; Glow Only omits the texbeam ribbons so only the center glow renders."
              />
              <div className="grid grid-cols-4 gap-1 rounded-xl border border-stone-200 bg-stone-100 p-1 dark:border-stone-800 dark:bg-stone-950/60">
                {(
                  [
                    { id: 'ring', label: 'Ring' },
                    { id: 'star', label: 'Star' },
                    { id: 'spin_star', label: 'Spin Star' },
                    { id: 'none', label: 'Glow Only' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => update({ shape: opt.id, preset: 'custom' })}
                    className={`rounded-lg px-1.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                      (fx.shape ?? 'ring') === opt.id
                        ? 'bg-white text-stone-900 shadow-xs ring-1 ring-forge-500/35 dark:bg-stone-800 dark:text-white'
                        : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {(fx.shape === 'star' || fx.shape === 'spin_star') && (
            <div className="grid grid-cols-2 gap-3">
              <BurstNumField
                id="explosion-star-points"
                label="Star Points"
                code="points"
                hint="Number of star spikes around the burst (3 to 12)."
                value={fx.starPoints ?? 5}
                min={3}
                max={12}
                step={1}
                onChange={(starPoints) => update({ starPoints, preset: 'custom' })}
              />
              {fx.shape === 'spin_star' && (
                <BurstNumField
                  id="explosion-spin"
                  label="Spin Speed"
                  code="spin"
                  hint="Angular rotation speed in radians per 50 Hz tick."
                  value={fx.spin ?? 0.16}
                  min={-1}
                  max={1}
                  step={0.02}
                  unit="rad/f"
                  onChange={(spin) => update({ spin, preset: 'custom' })}
                />
              )}
            </div>
          )}

          {/* Independent Center Glow / Core Flare */}
          {(() => {
            const glow: BurstGlowConfig = fx.centerGlow ?? {
              shape:
                fx.shape === 'star' || fx.shape === 'spin_star' ? fx.shape : 'none',
              scale: DEFAULT_BURST_GLOW.scale,
              expand: DEFAULT_BURST_GLOW.expand,
              spin: fx.spin ?? DEFAULT_BURST_GLOW.spin,
              inner: DEFAULT_BURST_GLOW.inner,
            };
            const updateGlow = (patch: Partial<BurstGlowConfig>) =>
              update({ centerGlow: { ...glow, ...patch }, preset: 'custom' });
            return (
              <div className="space-y-2.5 rounded-xl border border-stone-200/80 bg-stone-50/70 p-3 dark:border-stone-800 dark:bg-stone-950/40">
                <TooltipLabel
                  label="Center Glow & Core Flare"
                  code="glow = { shape, scale, expand, spin, inner }"
                  desc="Independent center orb or star sprite rendered at the blast core. Can run with Ring, Star, or Glow Only."
                />
                <div className="grid grid-cols-4 gap-1 rounded-xl border border-stone-200 bg-stone-100 p-1 dark:border-stone-800 dark:bg-stone-950/60">
                  {(
                    [
                      { id: 'none', label: 'Off' },
                      { id: 'orb', label: 'Orb' },
                      { id: 'star', label: 'Star' },
                      { id: 'spin_star', label: 'Spin Star' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updateGlow({ shape: opt.id })}
                      className={`rounded-lg px-1.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                        glow.shape === opt.id
                          ? 'bg-white text-stone-900 shadow-xs ring-1 ring-forge-500/35 dark:bg-stone-800 dark:text-white'
                          : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                {glow.shape !== 'none' && (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                      <BurstNumField
                        id="explosion-glow-scale"
                        label="Glow Scale"
                        code="glow.scale"
                        hint="Sprite size multiplier relative to blast radius."
                        value={glow.scale}
                        min={0.2}
                        max={6}
                        step={0.1}
                        unit="x"
                        onChange={(scale) => updateGlow({ scale })}
                      />
                      <BurstNumField
                        id="explosion-glow-expand"
                        label="Expand Factor"
                        code="glow.expand"
                        hint="How much the glow grows along the blast expansion curve (0 stays fixed size)."
                        value={glow.expand}
                        min={0}
                        max={3}
                        step={0.1}
                        unit="x"
                        onChange={(expand) => updateGlow({ expand })}
                      />
                      {glow.shape === 'spin_star' && (
                        <BurstNumField
                          id="explosion-glow-spin"
                          label="Glow Spin"
                          code="glow.spin"
                          hint="Rotation speed in radians per 50 Hz tick."
                          value={glow.spin}
                          min={-1}
                          max={1}
                          step={0.02}
                          unit="rad/f"
                          onChange={(spin) => updateGlow({ spin })}
                        />
                      )}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-700 dark:text-stone-300">
                        <input
                          type="checkbox"
                          checked={glow.inner}
                          onChange={(e) => updateGlow({ inner: e.target.checked })}
                          className="h-3.5 w-3.5 rounded text-forge-600 focus:ring-forge-500"
                        />
                        <span>White Hot Inner Core</span>
                      </label>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-medium text-stone-600 dark:text-stone-400">
                          Glow Color:
                        </span>
                        <input
                          type="color"
                          value={glow.color && glow.color.trim() ? glow.color : fx.color}
                          onChange={(e) => updateGlow({ color: e.target.value })}
                          className="h-6 w-8 cursor-pointer rounded border border-stone-300 bg-transparent p-0.5 dark:border-stone-700"
                        />
                        {glow.color && (
                          <button
                            type="button"
                            onClick={() => updateGlow({ color: undefined })}
                            className="text-[11px] font-semibold text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-white cursor-pointer"
                          >
                            Inherit
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Flags & Customizable Rebuffer */}
          <div className="space-y-2.5 pt-1">
            <label
              title={buildTooltip('Spawns tinted smoke puffs underneath the shockwave ring.', 'fx.SMOKE')}
              className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-700 dark:text-stone-300"
            >
              <input
                type="checkbox"
                checked={fx.smoke}
                onChange={(e) => update({ smoke: e.target.checked, preset: 'custom' })}
                className="h-3.5 w-3.5 rounded text-forge-600 focus:ring-forge-500"
              />
              <span>Add Smoke Cloud</span>
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
              <div className="sm:col-span-2">
                <TooltipLabel
                  label="Rebuffer Algorithm"
                  code="rebuffer.mode"
                  desc="PX Rewind reverses fade back inward; Pulse launches a clean second expanding wave; Flash adds a smooth brightness surge without snapping."
                />
                <div className="grid grid-cols-4 gap-1 rounded-xl border border-stone-200 bg-stone-100 p-1 dark:border-stone-800 dark:bg-stone-950/60">
                  {(
                    [
                      { id: 'px', label: 'PX Rewind' },
                      { id: 'pulse', label: 'Pulse' },
                      { id: 'flash', label: 'Flash' },
                      { id: 'none', label: 'Off' },
                    ] as const
                  ).map((opt) => {
                    const current = fx.rebuffer ? (fx.rebufferMode ?? 'px') : 'none';
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          update({
                            rebuffer: opt.id !== 'none',
                            rebufferMode: opt.id,
                            preset: 'custom',
                          })
                        }
                        className={`rounded-lg px-1.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                          current === opt.id
                            ? 'bg-white text-stone-900 shadow-xs ring-1 ring-forge-500/35 dark:bg-stone-800 dark:text-white'
                            : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
              {fx.rebuffer && (fx.rebufferMode ?? 'px') !== 'none' && (
                <BurstNumField
                  id="explosion-rebuffer-at"
                  label="At Frame"
                  code="rebuffer.at"
                  hint="Game frame (50 Hz) when the rebuffer triggers (was hardcoded to 16)."
                  value={fx.rebufferAt ?? 16}
                  min={2}
                  max={60}
                  step={1}
                  unit="f"
                  onChange={(rebufferAt) => update({ rebufferAt, preset: 'custom' })}
                />
              )}
            </div>
          </div>
        </div>

        {/* Right column: Live 50 Hz Preview + Hit, Poison & Fire controls directly beneath */}
        <div className="space-y-4">
          <ExplosionPreview config={fx} />

          {/* Damage and crater are the replacement blast's own numbers, so they
              only apply when it owns the blast. The damage type is a property of
              the blast either way: it arms the hurt, so an overlay burst tazes
              through WA's own blast and a replacement tazes through its own. */}
          <div className="space-y-3.5 rounded-xl border border-stone-200/90 bg-stone-50/50 p-4 dark:border-stone-800 dark:bg-stone-950/35">
            {fx.mode === 'blast' && (
              <>
                <SubSectionTitle
                  title="Custom Explosion Hit Values"
                  code="custom_explosion"
                  desc="Applied directly when Replace Game Blast mode is active."
                />
                <div className="grid grid-cols-2 gap-3">
                  <BurstNumField
                    id="explosion-damage"
                    label="Blast Damage"
                    code="damage"
                    hint="Maximum damage dealt by custom_explosion."
                    value={fx.damage}
                    min={0}
                    max={200}
                    step={1}
                    unit="dmg"
                    onChange={(damage) => update({ damage })}
                  />
                  <BurstNumField
                    id="explosion-push"
                    label="Knockback"
                    code="push"
                    hint="Push force percentage applied to nearby worms."
                    value={fx.push}
                    min={0}
                    max={400}
                    step={1}
                    unit="%"
                    onChange={(push) => update({ push })}
                  />
                  <BurstNumField
                    id="explosion-hole"
                    label="Crater Radius"
                    code="hole"
                    hint="Terrain crater cut radius in pixels (0 leaves terrain intact)."
                    value={fx.hole}
                    min={0}
                    max={200}
                    step={1}
                    unit="px"
                    onChange={(hole) => update({ hole })}
                  />
                  <div className="space-y-1">
                    <TooltipLabel
                      label="Blast Sound"
                      code="sound"
                      desc="Native sound played by custom_explosion unless overridden by a custom WAV."
                      htmlFor="explosion-sound"
                    />
                    <select
                      id="explosion-sound"
                      value={soundMode}
                      onChange={(e) => {
                        const value = e.target.value;
                        if (value === 'default' || value === 'none') update({ sound: value });
                        else update({ sound: typeof fx.sound === 'number' ? fx.sound : 69 });
                      }}
                      className={selectClass}
                    >
                      <option value="default">PX Random 69–71</option>
                      <option value="none">Silent</option>
                      <option value="id">Sound ID…</option>
                    </select>
                    {soundMode === 'id' && (
                      <NumberInput
                        aria-label="Explosion sound id"
                        min={0}
                        value={typeof fx.sound === 'number' ? fx.sound : 69}
                        onChange={(e) => update({ sound: Number(e.target.value) })}
                        className={inputClass}
                      />
                    )}
                  </div>
                </div>

                <div className="mt-3">
                  <PoisonDoseField
                    id="explosion-poison"
                    value={fx.poisonPower}
                    onChange={(poisonPower) => update({ poisonPower, preset: 'custom' })}
                    hint="Every live worm inside the custom blast's radius gets `worm:poison(n)`, even one the damage falloff left at 0. The dose is paid out as nonlethal health at turn boundaries. This only runs in Replace Game Blast mode; the Poison preset switches to it for you."
                  />
                </div>
              </>
            )}

            {fx.poisonPower > 0 && fx.mode !== 'blast' && (
              <p className="flex items-start gap-2 rounded-lg border border-amber-300/70 bg-amber-50 px-2.5 py-2 text-[11px] leading-relaxed text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  Poison needs <strong>Replace Game Blast</strong>. The overlay mode leaves WA's own
                  blast to fire after the hook, so there is no reliable list of worms to poison. The
                  Poison preset selects Replace Game Blast; switch the mode to make the dose land.
                </span>
              </p>
            )}

            {/* Electrical is not just a name: `px.electric`'s taze holds every
                worm the blast takes health from in the sparking pose for 20
                frames and throws it when the hold releases. The weapon arms the
                hurt before the blast, so it works on WA's own blast too. */}
            <div>
              <TooltipLabel
                label="Damage Type"
                code="kind"
                desc="Explosive is a plain blast hit. Electrical tazes: the hurt from this blast is armed first, and every worm that loses health is held in the sparking pose for 20 frames and then thrown with the knockback it would have had, as Project X's electric mine does. Project X's electric library does the hold, so the bundle depends on px.electric (the damage itself is unchanged, and WA's own blast can stay)."
              />
              <div className="grid grid-cols-2 gap-1 rounded-xl border border-stone-200 bg-stone-100 p-1 dark:border-stone-800 dark:bg-stone-950/60">
                {(
                  [
                    { id: 'blast', label: 'Explosive' },
                    { id: 'electric', label: 'Electrical' },
                  ] as const
                ).map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => update({ damageType: option.id })}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      fx.damageType === option.id
                        ? 'bg-white text-stone-900 shadow-xs ring-1 ring-forge-500/35 dark:bg-stone-800 dark:text-white'
                        : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-white'
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              {fx.damageType === 'electric' && (
                <label
                  title={buildTooltip(
                    'Electrify nearby mines into electric mines instead of blowing them up on blast.',
                    'wf-lib/electric/taze_mine',
                  )}
                  className="mt-2.5 flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-700 dark:text-stone-300"
                >
                  <input
                    type="checkbox"
                    checked={!!project.electricTazeMines}
                    onChange={(e) => onChange({ electricTazeMines: e.target.checked })}
                    className="h-3.5 w-3.5 rounded text-forge-600 focus:ring-forge-500"
                  />
                  <span>Taze Mines Instead of Detonating (px.electric)</span>
                </label>
              )}
            </div>

            {/* Secondary fire burst (`wa.fire.spawn`) on detonation */}
            {(() => {
              const fire: ExplosionFireSpawnConfig = fx.fireSpawn ?? {
                enabled: false,
                count: 6,
                durationMs: 2500,
                damage: 1,
                upPower: 4,
                vy: -3,
              };
              const updateFire = (patch: Partial<ExplosionFireSpawnConfig>) =>
                update({ fireSpawn: { ...fire, ...patch } });
              return (
                <div className="space-y-2.5 border-t border-stone-200/80 pt-3 dark:border-stone-800/80">
                  <label
                    title={buildTooltip(
                      'Scatter engine flame particles when this round or mine detonates.',
                      'wa.fire.spawn',
                    )}
                    className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-700 dark:text-stone-300"
                  >
                    <input
                      type="checkbox"
                      checked={fire.enabled}
                      onChange={(e) => updateFire({ enabled: e.target.checked })}
                      className="h-3.5 w-3.5 rounded text-forge-600 focus:ring-forge-500"
                    />
                    <span>Spawn Fire Particles on Detonation (wa.fire.spawn)</span>
                  </label>
                  {fire.enabled && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                      <BurstNumField
                        id="explosion-fire-count"
                        label="Flame Count"
                        code="count"
                        hint="Number of flames spawned at impact."
                        value={fire.count}
                        min={1}
                        max={30}
                        step={1}
                        onChange={(count) => updateFire({ count })}
                      />
                      <BurstNumField
                        id="explosion-fire-duration"
                        label="Flame Lifetime"
                        code="durationMs"
                        hint="How long spawned flames burn in milliseconds."
                        value={fire.durationMs}
                        min={200}
                        max={15000}
                        step={100}
                        unit="ms"
                        onChange={(durationMs) => updateFire({ durationMs })}
                      />
                      <BurstNumField
                        id="explosion-fire-damage"
                        label="Flame Damage"
                        code="damage"
                        hint="Damage dealt by each flame touch."
                        value={fire.damage}
                        min={0}
                        max={25}
                        step={1}
                        onChange={(damage) => updateFire({ damage })}
                      />
                      <BurstNumField
                        id="explosion-fire-uppower"
                        label="Upward Scatter"
                        code="upPower"
                        hint="Random upward/sideways spread multiplier passed to wa.fire.spawn."
                        value={fire.upPower}
                        min={0}
                        max={20}
                        step={0.5}
                        onChange={(upPower) => updateFire({ upPower })}
                      />
                      <BurstNumField
                        id="explosion-fire-vy"
                        label="Vertical Launch"
                        code="vy"
                        hint="Initial vertical flame velocity in px/f (negative shoots upward)."
                        value={fire.vy}
                        min={-20}
                        max={10}
                        step={0.5}
                        unit="px/f"
                        onChange={(vy) => updateFire({ vy })}
                      />
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        </div>
      </div>
    </div>
  );
}

/** WormBench's custom sample bank caps one PCM WAV at 32 MiB. */
const MAX_WAV_BYTES = 32 * 1024 * 1024;

interface SoundUploadProps {
  id: string;
  asset?: CustomSoundAsset;
  disabled?: boolean;
  onPick: (asset: CustomSoundAsset) => void;
  onRemove: () => void;
}

/** One WAV slot: validated PCM WAV upload, filename readout, and audio player. */
export function SoundUpload({ id, asset, disabled, onPick, onRemove }: SoundUploadProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);

  const pickFile = (file: File) => {
    if (!/\.wav$/i.test(file.name)) {
      setError('Use a .wav file, WormBench loads PCM WAVs only.');
      return;
    }
    if (file.size > MAX_WAV_BYTES) {
      setError(`WAV is ${(file.size / 1024 / 1024).toFixed(1)} MiB; max 32 MiB per file.`);
      return;
    }
    setError(null);
    if (asset?.previewUrl) URL.revokeObjectURL(asset.previewUrl);
    onPick({
      file,
      fileName: file.name,
      size: file.size,
      previewUrl: URL.createObjectURL(file),
    });
  };

  const pick = (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    pickFile(file);
  };

  const remove = () => {
    setError(null);
    if (asset?.previewUrl) URL.revokeObjectURL(asset.previewUrl);
    onRemove();
  };

  return (
    <div className="space-y-2">
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept=".wav,audio/wav,audio/x-wav"
        className="sr-only"
        disabled={disabled}
        onChange={(e) => {
          pick(e.target.files);
          e.target.value = '';
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
          title="Mono or stereo 8/16-bit PCM WAV exported under sounds/<mod_folder>/."
          className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-stone-700 transition-colors hover:border-stone-300 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-stone-700 dark:bg-stone-800/80 dark:text-stone-200 dark:hover:border-stone-600 dark:hover:bg-stone-800 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Volume2 className="h-3.5 w-3.5 text-stone-500 dark:text-stone-400" aria-hidden="true" />
          <span>{asset?.file ? 'Replace WAV' : 'Upload WAV'}</span>
        </button>
        <SpritePickButton
          accept="sound"
          label="Pick WAV from .pxl Library"
          disabled={disabled}
          onPick={(file) => pickFile(file)}
        />
        {asset?.file && (
          <>
            <span className="max-w-[200px] truncate font-mono text-[10px] text-stone-500 dark:text-stone-400">
              {asset.fileName}
              {asset.size ? ` · ${(asset.size / 1024).toFixed(0)} KiB` : ''}
            </span>
            <button
              type="button"
              onClick={remove}
              className="text-[11px] font-semibold text-forge-600 hover:underline dark:text-forge-400 cursor-pointer"
            >
              Remove
            </button>
          </>
        )}
      </div>
      {asset?.previewUrl && (
        <audio
          controls
          preload="none"
          src={asset.previewUrl}
          aria-label={`Preview ${asset.fileName || 'uploaded sound'}`}
          className="h-8 w-full max-w-sm"
        />
      )}
      {error && <p className="text-[11px] text-forge-600 dark:text-forge-400">{error}</p>}
    </div>
  );
}

export function CustomSoundsCard({ project, onChange }: CardProps) {
  const sounds: CustomSoundsConfig = project.customSounds ?? DEFAULT_CUSTOM_SOUNDS;
  const update = (patch: Partial<CustomSoundsConfig>) =>
    onChange({ customSounds: { ...sounds, ...patch } });
  const canLaunch = supportsLaunchSound(project);
  const canExplode = supportsExplosionSound(project);
  const canInterval = supportsIntervalSound(project);
  if (!canLaunch && !canExplode && !canInterval) return null;
  const customOnExplode =
    !!project.enableCustomLua && /^\s*on_explode\s*=/m.test(project.customLuaSnippet || '');
  // The author's own `on_fire` owns the claim's only fire hook, so the generated
  // play is not emitted: the WAV is written and their handler is the trigger.
  const customOnFire =
    !!project.enableCustomLua && /(?:^|\n)[ \t]*on_fire\s*=/.test(project.customLuaSnippet || '');

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Custom WAV Audio"
        code="sounds / wa.sound.play"
        icon={<Volume2 className="h-4 w-4 text-forge-500" aria-hidden="true" />}
        desc="Import custom PCM WAV files declared in the mod's sounds list and played via wa.sound.play without using native WA sample slots."
      />

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        {/* On Launch */}
        <div className="space-y-3.5 rounded-xl bg-stone-50/70 p-4 dark:bg-stone-950/40">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200/80 pb-2.5 dark:border-stone-800">
            <SubSectionTitle
              title="On Launch"
              code="on_fire"
              desc="Plays once where WA fires the weapon, on the firing worm's voice emitter. The stock half of the same idea is the record's own launch sound (a native sample id, set in Physics and Blast); WA plays that one itself, so both can run."
            />
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                id="sound-launch-enable"
                checked={sounds.launchEnabled}
                disabled={!canLaunch}
                onChange={(e) => update({ launchEnabled: e.target.checked })}
                className="h-3.5 w-3.5 rounded text-forge-600 focus:ring-forge-500"
              />
              <span className="text-xs font-semibold text-stone-700 dark:text-stone-300">
                Enable
              </span>
            </label>
          </div>

          {!canLaunch ? (
            <p className="text-xs text-stone-500">
              A melee swing eats the trigger, so it has no fire to report; its sounds live on the
              Melee Strike page.
            </p>
          ) : (
            <div className="space-y-3">
              <SoundUpload
                id="sound-launch"
                asset={sounds.launch}
                disabled={false}
                onPick={(asset) => update({ launch: asset, launchEnabled: true })}
                onRemove={() => update({ launch: undefined, launchEnabled: false })}
              />
              <div>
                <TooltipLabel
                  label="Voice Priority"
                  code="priority"
                  desc="Higher priorities interrupt lower-priority sounds if the engine voice pool is full."
                  htmlFor="sound-launch-priority"
                />
                <select
                  id="sound-launch-priority"
                  value={sounds.launchPriority}
                  onChange={(e) => update({ launchPriority: Number(e.target.value) })}
                  className={selectClass}
                >
                  {SOUND_PRIORITIES.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
              {customOnFire ? (
                <p className="text-[11px] text-amber-700 dark:text-amber-300">
                  Your custom Lua owns <code className="font-mono">on_fire</code>, so the WAV is
                  written to the bundle but nothing plays it. Call{' '}
                  <code className="font-mono">wa.sound.play(w, path, priority)</code> there.
                </p>
              ) : (
                <p className="text-[11px] text-stone-500 dark:text-stone-400">
                  The record&apos;s <code className="font-mono">launch_sound</code> is a native id
                  WA plays by itself; this is the uploaded file.
                </p>
              )}
            </div>
          )}
        </div>

        {/* On Detonation */}
        <div className="space-y-3.5 rounded-xl bg-stone-50/70 p-4 dark:bg-stone-950/40">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200/80 pb-2.5 dark:border-stone-800">
            <SubSectionTitle
              title="On Detonation"
              code="on_explode"
              desc="Plays on the firing worm right before blast execution. Silences random PX blast sound when Replace Game Blast is active."
            />
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={sounds.explosionEnabled}
                disabled={!canExplode}
                onChange={(e) => update({ explosionEnabled: e.target.checked })}
                className="h-3.5 w-3.5 rounded text-forge-600 focus:ring-forge-500"
              />
              <span className="text-xs font-semibold text-stone-700 dark:text-stone-300">
                Enable
              </span>
            </label>
          </div>

          {!canExplode ? (
            <p className="text-xs text-stone-500">
              This weapon type has no detonation hook.
            </p>
          ) : (
            <div className="space-y-3">
              <SoundUpload
                id="sound-explosion"
                asset={sounds.explosion}
                disabled={false}
                onPick={(asset) => update({ explosion: asset, explosionEnabled: true })}
                onRemove={() => update({ explosion: undefined, explosionEnabled: false })}
              />
              <div>
                <TooltipLabel
                  label="Voice Priority"
                  code="priority"
                  desc="Higher priorities interrupt lower-priority sounds if the engine voice pool is full."
                  htmlFor="sound-explosion-priority"
                />
                <select
                  id="sound-explosion-priority"
                  value={sounds.explosionPriority}
                  onChange={(e) => update({ explosionPriority: Number(e.target.value) })}
                  className={selectClass}
                >
                  {SOUND_PRIORITIES.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
              {customOnExplode && (
                <p className="text-[11px] text-stone-600 dark:text-stone-400">
                  Merged automatically into your custom Lua <code className="font-mono text-forge-600 dark:text-forge-400">on_explode</code> hook.
                </p>
              )}
            </div>
          )}
        </div>

        {/* In-Flight Interval Sound */}
        <div className="space-y-3.5 rounded-xl bg-stone-50/70 p-4 dark:bg-stone-950/40">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200/80 pb-2.5 dark:border-stone-800">
            <SubSectionTitle
              title="In-Flight Repeat"
              code="wa.on.missile_frame"
              desc="Plays a repeating WAV while airborne on the firing worm's voice emitter. Placed proximity mines have no flight frames."
            />
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={sounds.intervalEnabled}
                disabled={!canInterval}
                onChange={(e) => update({ intervalEnabled: e.target.checked })}
                className="h-3.5 w-3.5 rounded text-forge-600 focus:ring-forge-500"
              />
              <span className="text-xs font-semibold text-stone-700 dark:text-stone-300">
                Enable
              </span>
            </label>
          </div>

          {!canInterval ? (
            <p className="text-xs text-stone-500">
              Only airborne projectiles fire flight frame callbacks (switch dropped weapons to Timed Dynamite to enable).
            </p>
          ) : (
            <div className="space-y-3">
              <SoundUpload
                id="sound-interval"
                asset={sounds.interval}
                disabled={false}
                onPick={(asset) => update({ interval: asset, intervalEnabled: true })}
                onRemove={() => update({ interval: undefined, intervalEnabled: false })}
              />

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-0.5 text-[11px] font-medium text-stone-500 dark:text-stone-400">
                  Presets:
                </span>
                {INTERVAL_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() =>
                      update({
                        intervalMs: preset.every,
                        intervalDelayMs: preset.delay,
                        intervalLimit: preset.limit,
                      })
                    }
                    className="rounded-md border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-stone-700 transition-colors hover:border-stone-300 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-800/80 dark:text-stone-200 dark:hover:border-stone-600 dark:hover:bg-stone-800 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <TooltipLabel
                    label="Repeat Interval"
                    code="every"
                    desc={`${Math.max(1, Math.round(sounds.intervalMs / 20))} game frames at 50 Hz between sound plays.`}
                    htmlFor="sound-interval-ms"
                  />
                  <UnitNumberInput
                    id="sound-interval-ms"
                    min={20}
                    max={5000}
                    step={10}
                    value={sounds.intervalMs}
                    onChange={(e) => update({ intervalMs: Number(e.target.value) })}
                    unit="ms"
                  />
                </div>
                <div>
                  <TooltipLabel
                    label="Initial Delay"
                    code="delay"
                    desc="Milliseconds after launch before the first repeat plays."
                    htmlFor="sound-interval-delay"
                  />
                  <UnitNumberInput
                    id="sound-interval-delay"
                    min={0}
                    max={10000}
                    step={20}
                    value={sounds.intervalDelayMs}
                    onChange={(e) => update({ intervalDelayMs: Number(e.target.value) })}
                    unit="ms"
                  />
                </div>
                <div>
                  <TooltipLabel
                    label="Max Plays"
                    code="limit"
                    desc="Maximum repeat count (0 plays continuously while airborne)."
                    htmlFor="sound-interval-limit"
                  />
                  <NumberInput
                    id="sound-interval-limit"
                    min={0}
                    max={50}
                    value={sounds.intervalLimit}
                    onChange={(e) => update({ intervalLimit: Number(e.target.value) })}
                    className={inputClass}
                  />
                </div>
                <div>
                  <TooltipLabel
                    label="Voice Priority"
                    code="priority"
                    desc="Higher priorities interrupt lower-priority sounds if the engine voice pool is full."
                    htmlFor="sound-interval-priority"
                  />
                  <select
                    id="sound-interval-priority"
                    value={sounds.intervalPriority}
                    onChange={(e) => update({ intervalPriority: Number(e.target.value) })}
                    className={selectClass}
                  >
                    {SOUND_PRIORITIES.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
