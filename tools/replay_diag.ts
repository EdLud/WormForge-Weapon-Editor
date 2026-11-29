/**
 * Headless WormBench replay diagnostics runner.
 *
 * Wraps wf-replay.exe, extract-replay-mods.py, and WA.exe /getlog so agents
 * can inspect, extract, compare, and run WormBench .WAgame replays unattended
 * without PowerShell bracket/backtick quoting hazards or multi-megabyte log scans.
 *
 * Usage:
 *   bun run tools/replay_diag.ts doctor
 *   bun run tools/replay_diag.ts list [--limit 10]
 *   bun run tools/replay_diag.ts inspect <replay | --latest>
 *   bun run tools/replay_diag.ts extract <replay | --latest> [--out <dir>] [--allow-missing]
 *   bun run tools/replay_diag.ts compare <replayA> <replayB>
 *   bun run tools/replay_diag.ts run <replay | --latest> [--timeout 300] [--quick <sec>]
 *                                    [--grep <regex>] [--full-log <path>] [--allow-errors] [--json]
 */
import { spawn, spawnSync } from 'node:child_process';
import {
  closeSync,
  existsSync,
  fstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import process from 'node:process';

type DllVariant = 'diagnostics' | 'public' | 'missing';
type Verdict =
  | 'CRASHED'
  | 'MISSING_ASSETS'
  | 'STOPPED'
  | 'NOT_ACCEPTED'
  | 'COMPLETED'
  | 'ENDED_EARLY'
  | 'QUICK_OK'
  | 'TIMED_OUT';

interface ReplayEntry {
  name: string;
  path: string;
  size: number;
  mtimeMs: number;
}

interface ParsedArgs {
  command: string;
  positionals: string[];
  gameDir: string;
  engineDir: string;
  limit: number;
  outDir?: string;
  allowMissing: boolean;
  timeoutSec: number;
  quickSec?: number;
  grep?: string;
  fullLog?: string;
  allowErrors: boolean;
  json: boolean;
}

const DEFAULT_GAME_DIR = process.env.WA_DIR || 'D:/Worms Armageddon';
const DEFAULT_ENGINE_DIR = process.env.WB_ENGINE || 'C:/Users/lucia/Documents/GitHub/WormForgeNew';

const REPLAY_SUBDIRS = ['User/Games/WormBench', 'User/Games/WormForge', 'User/Games'];
const END_MARKER_RE = /replay player: (completed|ended early|stopped)|ERROR replay player stopped/;
const INSPECT_HEADER_KEYS = new Set([
  'format:',
  'WA version:',
  'wkLua build:',
  'modset:',
  'packs:',
  'input frames:',
  'checkpoints:',
  'frame range:',
]);

function printUsage(): void {
  console.log(
    [
      'Usage: bun run tools/replay_diag.ts <subcommand> [options]',
      '',
      'Subcommands:',
      '  doctor                         Check WA.exe, wkLua.dll variant, wf-replay.exe, Python, and replays',
      '  list [--limit N]               List newest WormBench replays (default 10)',
      '  inspect <replay | --latest>    Run wf-replay inspect on a replay',
      '  extract <replay | --latest> [--out <dir>] [--allow-missing]',
      '                                 Extract archived packs and profile via extract-replay-mods.py',
      '  compare <replayA> <replayB>    Compare two replays via wf-replay compare',
      '  run <replay | --latest> [opts] Play a replay headlessly via WA.exe /getlog',
      '',
      'Global options:',
      `  --game <dir>                   WA install folder (default: ${DEFAULT_GAME_DIR})`,
      `  --engine <dir>                 WormBench engine checkout (default: ${DEFAULT_ENGINE_DIR})`,
      '',
      'Run options:',
      '  --timeout <sec>                Max wait seconds before killing WA (default: 300)',
      '  --quick <sec>                  Stop cleanly N seconds after acceptance if no errors',
      '  --grep <regex>                 Also include matching wkLua.log lines in the report',
      '  --full-log <path>              Write the full new wkLua.log slice for this run to <path>',
      '  --allow-errors                 Exit 0 on COMPLETED/QUICK_OK even if wkluaerror.txt has errors',
      '  --json                         Emit structured JSON output',
    ].join('\n'),
  );
}

function parseArgs(argv: string[]): ParsedArgs {
  const positionals: string[] = [];
  let gameDir = DEFAULT_GAME_DIR;
  let engineDir = DEFAULT_ENGINE_DIR;
  let limit = 10;
  let outDir: string | undefined;
  let allowMissing = false;
  let timeoutSec = 300;
  let quickSec: number | undefined;
  let grep: string | undefined;
  let fullLog: string | undefined;
  let allowErrors = false;
  let json = false;

  const takeValue = (i: number, flag: string): string => {
    const val = argv[i + 1];
    if (val === undefined) {
      throw new Error(`Missing value for ${flag}`);
    }
    return val;
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      printUsage();
      process.exit(0);
    } else if (arg === '--game') {
      gameDir = takeValue(i, arg);
      i++;
    } else if (arg === '--engine') {
      engineDir = takeValue(i, arg);
      i++;
    } else if (arg === '--limit') {
      limit = Math.max(1, Number.parseInt(takeValue(i, arg), 10) || 10);
      i++;
    } else if (arg === '--out') {
      outDir = takeValue(i, arg);
      i++;
    } else if (arg === '--allow-missing') {
      allowMissing = true;
    } else if (arg === '--timeout') {
      timeoutSec = Math.max(1, Number.parseInt(takeValue(i, arg), 10) || 300);
      i++;
    } else if (arg === '--quick') {
      const parsed = Number.parseFloat(takeValue(i, arg));
      if (!Number.isFinite(parsed) || parsed <= 0) {
        throw new Error('--quick expects a positive number of seconds');
      }
      quickSec = parsed;
      i++;
    } else if (arg === '--grep') {
      grep = takeValue(i, arg);
      i++;
    } else if (arg === '--full-log') {
      fullLog = takeValue(i, arg);
      i++;
    } else if (arg === '--allow-errors') {
      allowErrors = true;
    } else if (arg === '--json') {
      json = true;
    } else if (arg === '--latest') {
      positionals.push('--latest');
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown flag: ${arg}`);
    } else {
      positionals.push(arg);
    }
  }

  const [command = 'help', ...rest] = positionals;
  return {
    command,
    positionals: rest,
    gameDir: resolve(gameDir),
    engineDir: resolve(engineDir),
    limit,
    outDir,
    allowMissing,
    timeoutSec,
    quickSec,
    grep,
    fullLog,
    allowErrors,
    json,
  };
}

function findWfReplay(engineDir: string): string | null {
  const candidates = [
    join(engineDir, 'target/i686-pc-windows-msvc/debug/wf-replay.exe'),
    join(engineDir, 'target/i686-pc-windows-msvc/release/wf-replay.exe'),
    join(engineDir, 'target/debug/wf-replay.exe'),
    join(engineDir, 'target/release/wf-replay.exe'),
  ];
  return candidates.find((p) => existsSync(p)) ?? null;
}

function listReplays(gameDir: string): ReplayEntry[] {
  const entries: ReplayEntry[] = [];
  for (const rel of REPLAY_SUBDIRS) {
    const dir = join(gameDir, rel);
    if (!existsSync(dir)) continue;
    for (const item of readdirSync(dir, { withFileTypes: true })) {
      if (!item.isFile() || !item.name.toLowerCase().endsWith('.wagame')) continue;
      const full = join(dir, item.name);
      try {
        const st = statSync(full);
        entries.push({ name: item.name, path: full, size: st.size, mtimeMs: st.mtimeMs });
      } catch {
        // Ignore transient or unreadable files.
      }
    }
    if (entries.length > 0) break;
  }
  entries.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return entries;
}

function resolveReplay(arg: string | undefined, gameDir: string): string {
  if (!arg) {
    throw new Error('Missing replay path (pass a .WAgame path, filename, or --latest)');
  }
  if (arg === '--latest' || arg === 'latest') {
    const all = listReplays(gameDir);
    if (all.length === 0) {
      throw new Error(`No .WAgame files found under ${join(gameDir, 'User/Games')}`);
    }
    return all[0].path;
  }
  if (existsSync(arg)) {
    return resolve(arg);
  }
  for (const rel of REPLAY_SUBDIRS) {
    const candidate = join(gameDir, rel, arg);
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(`Replay not found: ${arg}`);
}

function isWaRunning(): boolean {
  const res = spawnSync('tasklist', ['/FI', 'IMAGENAME eq WA.exe', '/NH', '/FO', 'CSV'], {
    encoding: 'utf8',
  });
  return /"wa\.exe"/i.test(res.stdout ?? '');
}

function detectDllVariant(gameDir: string): DllVariant {
  const dllPath = join(gameDir, 'wkLua.dll');
  if (!existsSync(dllPath)) return 'missing';
  try {
    const buf = readFileSync(dllPath);
    return buf.includes(Buffer.from('WORMBENCH_BUILD=diagnostics')) ? 'diagnostics' : 'public';
  } catch {
    return 'public';
  }
}

function getFileSize(filePath: string): number {
  if (!existsSync(filePath)) return 0;
  try {
    return statSync(filePath).size;
  } catch {
    return 0;
  }
}

function readSliceFromOffset(filePath: string, offset: number): { text: string; nextOffset: number } {
  if (!existsSync(filePath)) return { text: '', nextOffset: offset };
  let fd: number | null = null;
  try {
    fd = openSync(filePath, 'r');
    const size = fstatSync(fd).size;
    if (size <= offset) return { text: '', nextOffset: size };
    const len = size - offset;
    const buf = Buffer.allocUnsafe(len);
    let total = 0;
    while (total < len) {
      const read = readSync(fd, buf, total, len - total, offset + total);
      if (read <= 0) break;
      total += read;
    }
    return { text: buf.subarray(0, total).toString('utf8'), nextOffset: offset + total };
  } catch {
    return { text: '', nextOffset: offset };
  } finally {
    if (fd !== null) {
      try {
        closeSync(fd);
      } catch {
        // Ignore close error.
      }
    }
  }
}

function splitLines(text: string): string[] {
  if (!text) return [];
  return text.split(/\r?\n/).filter((line) => line.length > 0);
}

function readErrorLog(logPath: string): string[] {
  const errPath = join(dirname(logPath), 'wkluaerror.txt');
  if (!existsSync(errPath)) return [];
  try {
    const raw = readFileSync(errPath, 'utf8');
    return raw
      .split(/\r?\n/)
      .map((line) => line.trimEnd())
      .filter(
        (line) =>
          line.length > 0 &&
          !line.startsWith('=== wkLua session ') &&
          !line.startsWith('error log '),
      );
  } catch {
    return [];
  }
}

function localAppDataLogPath(): string | null {
  const localAppData = process.env.LOCALAPPDATA;
  if (!localAppData) return null;
  return join(localAppData, 'WormBench', 'wkLua.log');
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTime(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function cmdDoctor(args: ParsedArgs): number {
  const waExe = join(args.gameDir, 'WA.exe');
  const dllPath = join(args.gameDir, 'wkLua.dll');
  const dllVariant = detectDllVariant(args.gameDir);
  const wfReplay = findWfReplay(args.engineDir);
  const extractPy = join(args.engineDir, 'tools/extract-replay-mods.py');
  const logPath = join(args.gameDir, 'wkLua.log');
  const overrideDir = join(args.gameDir, 'WormBench/ReplayOverride');
  const pyRes = spawnSync('python', ['--version'], { encoding: 'utf8' });
  const pyVersion = pyRes.status === 0 ? (pyRes.stdout || pyRes.stderr).trim() : 'missing';
  const waRunning = isWaRunning();
  const replays = listReplays(args.gameDir);

  console.log('WormBench Replay Diagnostics Doctor');
  console.log(`  game dir:          ${args.gameDir}`);
  console.log(`  engine dir:        ${args.engineDir}`);
  console.log(`  WA.exe:            ${existsSync(waExe) ? 'ok' : `MISSING (${waExe})`}`);
  console.log(`  wkLua.dll:         ${existsSync(dllPath) ? `ok (${dllVariant})` : `MISSING (${dllPath})`}`);
  console.log(`  WA running:        ${waRunning ? 'YES (close WA before running /getlog)' : 'no'}`);
  console.log(`  wf-replay.exe:     ${wfReplay ?? 'MISSING (run: cargo build -p replay --bin wf-replay)'}`);
  console.log(`  extract script:    ${existsSync(extractPy) ? 'ok' : `MISSING (${extractPy})`}`);
  console.log(`  python:            ${pyVersion}`);
  console.log(`  wkLua.log:         ${existsSync(logPath) ? formatBytes(getFileSize(logPath)) : 'not created yet'}`);
  console.log(
    `  ReplayOverride:    ${existsSync(overrideDir) ? `PRESENT (${overrideDir}) - active overrides exist` : 'none'}`,
  );
  console.log(`  replays found:     ${replays.length}${replays[0] ? ` (newest: ${replays[0].name})` : ''}`);

  const fatalMissing = !existsSync(waExe) || !existsSync(dllPath) || !wfReplay;
  return fatalMissing ? 1 : 0;
}

function cmdList(args: ParsedArgs): number {
  const replays = listReplays(args.gameDir);
  if (replays.length === 0) {
    console.log(`No .WAgame files found under ${join(args.gameDir, 'User/Games')}`);
    return 1;
  }
  const shown = replays.slice(0, args.limit);
  for (const r of shown) {
    console.log(`${formatTime(r.mtimeMs)}  ${formatBytes(r.size).padStart(10)}  ${r.name}`);
  }
  return 0;
}

function cmdInspect(args: ParsedArgs): number {
  const wfReplay = findWfReplay(args.engineDir);
  if (!wfReplay) {
    console.error('wf-replay.exe not found. Build it with: cargo build -p replay --bin wf-replay');
    return 1;
  }
  const replayPath = resolveReplay(args.positionals[0], args.gameDir);
  const res = spawnSync(wfReplay, ['inspect', replayPath], { encoding: 'utf8' });
  if (res.stdout) process.stdout.write(res.stdout);
  if (res.stderr) process.stderr.write(res.stderr);
  return res.status ?? 1;
}

function cmdCompare(args: ParsedArgs): number {
  const wfReplay = findWfReplay(args.engineDir);
  if (!wfReplay) {
    console.error('wf-replay.exe not found. Build it with: cargo build -p replay --bin wf-replay');
    return 1;
  }
  const replayA = resolveReplay(args.positionals[0], args.gameDir);
  const replayB = resolveReplay(args.positionals[1], args.gameDir);
  const res = spawnSync(wfReplay, ['compare', replayA, replayB], { encoding: 'utf8' });
  if (res.stdout) process.stdout.write(res.stdout);
  if (res.stderr) process.stderr.write(res.stderr);
  return res.status ?? 1;
}

function cmdExtract(args: ParsedArgs): number {
  const replayPath = resolveReplay(args.positionals[0], args.gameDir);
  const extractPy = join(args.engineDir, 'tools/extract-replay-mods.py');
  if (!existsSync(extractPy)) {
    console.error(`extract-replay-mods.py not found at ${extractPy}`);
    return 1;
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outDir = resolve(args.outDir ?? join('tmp/replay-diag', stamp));
  mkdirSync(dirname(outDir), { recursive: true });
  const pyArgs = [extractPy, replayPath, outDir, '--game-dir', args.gameDir];
  if (args.allowMissing) pyArgs.push('--allow-missing');
  const res = spawnSync('python', pyArgs, { encoding: 'utf8' });
  if (res.stdout) process.stdout.write(res.stdout);
  if (res.stderr) process.stderr.write(res.stderr);

  const manifestPath = join(outDir, 'extraction.json');
  if (existsSync(manifestPath)) {
    try {
      const data = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
        format?: number;
        header?: { build_hash?: string; wa_version?: string; modset?: string };
        packs?: Array<{
          id?: string;
          version?: string;
          files?: Array<{ storage?: string; status?: string; missing?: boolean }>;
        }>;
      };
      const packs = data.packs ?? [];
      let embedded = 0;
      let resolved = 0;
      let missing = 0;
      for (const p of packs) {
        for (const f of p.files ?? []) {
          if (f.missing || f.status === 'missing') missing++;
          else if (f.storage === 'embedded' || f.status === 'embedded') embedded++;
          else resolved++;
        }
      }
      console.log('');
      console.log(`Extraction summary (${outDir}):`);
      console.log(`  format:  ${data.format ?? '?'} | WA: ${data.header?.wa_version ?? '?'} | build: ${data.header?.build_hash ?? '?'}`);
      console.log(`  packs:   ${packs.map((p) => `${p.id ?? '?'}@${p.version ?? '?'}`).join(', ')}`);
      console.log(`  files:   embedded=${embedded}, resolved=${resolved}, missing=${missing}`);
    } catch {
      // Ignore malformed extraction.json; Python stdout/stderr already printed.
    }
  }
  return res.status ?? 1;
}

function getInspectSummary(wfReplay: string | null, replayPath: string): string[] {
  if (!wfReplay) return [];
  const res = spawnSync(wfReplay, ['inspect', replayPath], { encoding: 'utf8' });
  if (res.status !== 0 || !res.stdout) {
    const err = (res.stderr || res.stdout || '').trim();
    return err ? [err] : [];
  }
  const lines: string[] = [];
  for (const raw of res.stdout.split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (!line) continue;
    if (line.includes('vanilla WA replay')) {
      lines.push(line);
      break;
    }
    for (const key of INSPECT_HEADER_KEYS) {
      if (line.startsWith(key)) {
        lines.push(line.trim());
        break;
      }
    }
  }
  return lines;
}

function findTurnLog(replayPath: string, startedAtMs: number): string | null {
  const dir = dirname(replayPath);
  const name = basename(replayPath);
  const stem = name.replace(/\.wagame$/i, '');
  const directCandidates = [join(dir, `${stem}.log`), join(dir, `${name}.log`)];
  for (const c of directCandidates) {
    if (existsSync(c)) {
      try {
        if (statSync(c).mtimeMs >= startedAtMs - 2000) return c;
      } catch {
        // Ignore stat race.
      }
    }
  }
  let newest: { path: string; mtimeMs: number } | null = null;
  try {
    for (const item of readdirSync(dir, { withFileTypes: true })) {
      if (!item.isFile() || !item.name.toLowerCase().endsWith('.log')) continue;
      const full = join(dir, item.name);
      const st = statSync(full);
      if (st.mtimeMs >= startedAtMs - 2000) {
        if (!newest || st.mtimeMs > newest.mtimeMs) {
          newest = { path: full, mtimeMs: st.mtimeMs };
        }
      }
    }
  } catch {
    return null;
  }
  return newest?.path ?? null;
}

function summarizeTurnLog(turnLogPath: string | null): string[] {
  if (!turnLogPath || !existsSync(turnLogPath)) return [];
  const raw = readFileSync(turnLogPath, 'utf8');
  const all = raw.split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.length > 0);
  const actionRe = /fires|uses|drops|activates|starts turn|loses|kills|drowns/i;
  const matched = all.filter((l) => actionRe.test(l));
  if (matched.length > 0) return matched.slice(0, 25);
  return all.slice(0, 20);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

async function cmdRun(args: ParsedArgs): Promise<number> {
  const replayPath = resolveReplay(args.positionals[0], args.gameDir);
  const waExe = join(args.gameDir, 'WA.exe');
  if (!existsSync(waExe)) {
    console.error(`WA.exe not found at ${waExe}`);
    return 1;
  }
  if (isWaRunning()) {
    console.error('WA.exe is already running. Close WA first (/getlog cannot attach to an open instance).');
    return 1;
  }

  let grepRe: RegExp | null = null;
  if (args.grep) {
    try {
      grepRe = new RegExp(args.grep);
    } catch (err) {
      console.error(`Invalid --grep regex: ${String(err)}`);
      return 1;
    }
  }

  const dllVariant = detectDllVariant(args.gameDir);
  const overrideDir = join(args.gameDir, 'WormBench/ReplayOverride');
  const overrideActive = existsSync(overrideDir);
  const wfReplay = findWfReplay(args.engineDir);
  const inspectSummary = getInspectSummary(wfReplay, replayPath);

  const primaryLog = join(args.gameDir, 'wkLua.log');
  const fallbackLog = localAppDataLogPath();
  const errTxtPath = join(args.gameDir, 'ERRORLOG.TXT');

  const primaryStart = getFileSize(primaryLog);
  const fallbackStart = fallbackLog ? getFileSize(fallbackLog) : 0;
  const errMtimeBefore = existsSync(errTxtPath) ? statSync(errTxtPath).mtimeMs : 0;
  const startedAt = Date.now();

  const child = spawn(waExe, ['/getlog', replayPath], {
    cwd: args.gameDir,
    stdio: 'ignore',
    windowsHide: false,
  });

  let exited = false;
  child.once('exit', () => {
    exited = true;
  });

  let activeLogPath = primaryLog;
  let activeOffset = primaryStart;
  let switchedToFallback = false;
  let collectedText = '';
  let acceptedAt: number | null = null;
  let endDetectedAt: number | null = null;
  let stoppedByQuick = false;
  let timedOut = false;

  const pullNewLog = () => {
    if (!switchedToFallback && fallbackLog && getFileSize(primaryLog) <= primaryStart) {
      const fbSize = getFileSize(fallbackLog);
      if (fbSize > fallbackStart) {
        switchedToFallback = true;
        activeLogPath = fallbackLog;
        activeOffset = fallbackStart;
      }
    }
    const slice = readSliceFromOffset(activeLogPath, activeOffset);
    if (slice.text) {
      collectedText += slice.text;
      activeOffset = slice.nextOffset;
    }
    if (acceptedAt === null && collectedText.includes('replay player: accepted')) {
      acceptedAt = Date.now();
    }
    if (endDetectedAt === null && END_MARKER_RE.test(collectedText)) {
      endDetectedAt = Date.now();
    }
  };

  while (true) {
    await sleep(500);
    pullNewLog();

    const now = Date.now();
    if (exited) break;
    if (endDetectedAt !== null && now - endDetectedAt >= 3000) {
      try {
        child.kill();
      } catch {
        // Ignore if already exiting.
      }
      break;
    }
    if (args.quickSec !== undefined && acceptedAt !== null && (now - acceptedAt) / 1000 >= args.quickSec) {
      stoppedByQuick = true;
      try {
        child.kill();
      } catch {
        // Ignore.
      }
      break;
    }
    if ((now - startedAt) / 1000 >= args.timeoutSec) {
      timedOut = true;
      try {
        child.kill();
      } catch {
        // Ignore.
      }
      break;
    }
  }

  // Give WA a moment to flush trailing bytes if we terminated it or just saw exit.
  await sleep(300);
  pullNewLog();

  const elapsedSec = (Date.now() - startedAt) / 1000;
  const errMtimeAfter = existsSync(errTxtPath) ? statSync(errTxtPath).mtimeMs : 0;
  const crashed = errMtimeAfter !== errMtimeBefore && errMtimeAfter > 0;
  const lines = splitLines(collectedText);
  const wkLuaErrors = readErrorLog(activeLogPath);
  const logErrors = lines.filter((l) => /^ERROR\b/.test(l) || /\[wkLua ERROR\]/.test(l));
  const allErrors = Array.from(new Set([...wkLuaErrors, ...logErrors]));

  const hasAccepted = lines.some((l) => l.includes('replay player: accepted'));
  const hasMissingAssets = lines.some((l) => /headless replay needs \d+ files/.test(l));
  const hasStopped = lines.some((l) => /ERROR replay player:? stopped|replay player: stopped/.test(l));
  const hasCompleted = lines.some((l) => l.includes('replay player: completed'));
  const hasEndedEarly = lines.some((l) => l.includes('replay player: ended early'));

  let verdict: Verdict;
  if (crashed) verdict = 'CRASHED';
  else if (hasMissingAssets) verdict = 'MISSING_ASSETS';
  else if (hasStopped) verdict = 'STOPPED';
  else if (!hasAccepted && timedOut) verdict = 'TIMED_OUT';
  else if (!hasAccepted) verdict = 'NOT_ACCEPTED';
  else if (hasCompleted) verdict = 'COMPLETED';
  else if (hasEndedEarly) verdict = 'ENDED_EARLY';
  else if (stoppedByQuick) verdict = 'QUICK_OK';
  else if (timedOut) verdict = 'TIMED_OUT';
  else verdict = 'ENDED_EARLY';

  const replayMarkers = lines.filter((l) =>
    /wkLua build |replay player:|drift at frame|Checksum Mismatch|headless replay needs/.test(l),
  );
  const spriteSummary = lines.filter((l) =>
    /InitGraphic:|gpu atlas:|assets:|not a GPU|isn't installed|failed to load|claim.*\b(sprite|sheet)\b|\b(sprite|sheet)\b.*(error|fail|missing)/i.test(
      l,
    ),
  );
  const diagAndGrep = lines.filter((l) => /\bDIAG\b/.test(l) || (grepRe ? grepRe.test(l) : false));

  const turnLogPath = findTurnLog(replayPath, startedAt);
  const turnLogLines = summarizeTurnLog(turnLogPath);

  if (args.fullLog) {
    const outPath = resolve(args.fullLog);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, collectedText, 'utf8');
  }

  const cleanSuccess =
    (verdict === 'COMPLETED' || verdict === 'QUICK_OK') &&
    (args.allowErrors || allErrors.length === 0);

  if (args.json) {
    console.log(
      JSON.stringify(
        {
          verdict,
          ok: cleanSuccess,
          elapsedSec: Number(elapsedSec.toFixed(2)),
          dllVariant,
          overrideActive,
          replay: replayPath,
          activeLogPath,
          turnLogPath,
          inspectSummary,
          replayMarkers,
          spriteSummary,
          errors: allErrors,
          diagAndGrep,
          turnLogLines,
        },
        null,
        2,
      ),
    );
    return cleanSuccess ? 0 : 1;
  }

  console.log(`Verdict: ${verdict} (${elapsedSec.toFixed(1)}s, wkLua.dll=${dllVariant})`);
  console.log(`Replay:  ${replayPath}`);
  console.log(`Log:     ${activeLogPath}`);
  console.log(`TurnLog: ${turnLogPath ?? 'none found'}`);
  if (overrideActive) {
    console.log(`WARNING: ReplayOverride is active at ${overrideDir}`);
  }
  if (inspectSummary.length > 0) {
    console.log('');
    console.log('Inspect summary:');
    for (const l of inspectSummary) console.log(`  ${l}`);
  }

  console.log('');
  console.log('Replay markers:');
  if (replayMarkers.length === 0) {
    console.log('  (none)');
  } else {
    for (const l of replayMarkers) {
      const note = /visual RNG drift/.test(l) ? ' [benign visual RNG]' : '';
      console.log(`  ${l}${note}`);
    }
  }

  console.log('');
  console.log('Sprite & asset summary:');
  if (spriteSummary.length === 0) {
    console.log('  (none)');
  } else {
    for (const l of spriteSummary.slice(0, 30)) console.log(`  ${l}`);
    if (spriteSummary.length > 30) {
      console.log(`  ... (${spriteSummary.length - 30} more lines)`);
    }
  }

  console.log('');
  console.log(`Errors (wkluaerror.txt + log ERRORs): ${allErrors.length}`);
  for (const l of allErrors.slice(0, 40)) console.log(`  ${l}`);
  if (allErrors.length > 40) {
    console.log(`  ... (${allErrors.length - 40} more errors)`);
  }

  if (diagAndGrep.length > 0) {
    console.log('');
    console.log(`DIAG / grep matches (${diagAndGrep.length}):`);
    for (const l of diagAndGrep.slice(0, 80)) console.log(`  ${l}`);
    if (diagAndGrep.length > 80) {
      console.log(`  ... (${diagAndGrep.length - 80} more matches)`);
    }
  }

  if (turnLogPath) {
    console.log('');
    console.log(`Turn log (${turnLogPath}):`);
    for (const l of turnLogLines) console.log(`  ${l}`);
  }

  if (args.fullLog) {
    console.log('');
    console.log(`Full run log written to ${resolve(args.fullLog)}`);
  }

  return cleanSuccess ? 0 : 1;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  let code = 0;
  switch (args.command) {
    case 'help':
      printUsage();
      break;
    case 'doctor':
      code = cmdDoctor(args);
      break;
    case 'list':
      code = cmdList(args);
      break;
    case 'inspect':
      code = cmdInspect(args);
      break;
    case 'extract':
      code = cmdExtract(args);
      break;
    case 'compare':
      code = cmdCompare(args);
      break;
    case 'run':
      code = await cmdRun(args);
      break;
    default:
      throw new Error(`Unknown subcommand: ${args.command}`);
  }
  process.exit(code);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
