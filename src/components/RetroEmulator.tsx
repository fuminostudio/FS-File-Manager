import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  FolderPlus,
  Gamepad2,
  Image as ImageIcon,
  Pause,
  Play,
  RotateCcw,
  Save,
  Search,
  Settings2,
  SlidersHorizontal,
  Star,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { FileNode, StorageVolumeInfo } from '../types/fs';
import { getBlob, putBlob, deleteBlob } from '../db/storage';
import { formatBytes, getExtension, ROM_EXTENSIONS } from '../utils/format';
import { InAppFilePickerModal } from './InAppFilePickerModal';
import { showInterstitialAd } from '../utils/ads';

const EJS_CORE_MAP: Record<Exclude<ConsoleId, 'all'>, string> = {
  nes: 'nes',
  snes: 'snes',
  gb: 'gb',
  gba: 'gba',
  genesis: 'segaMD',
  n64: 'n64',
  atari: 'atari2600',
};

function buildEmulatorJsSrcDoc(opts: {
  core: string;
  gameName: string;
  accent: string;
  muted: boolean;
}): string {
  const safeCore = JSON.stringify(opts.core);
  const safeName = JSON.stringify(opts.gameName).replace(/</g, '\\u003c');
  const safeColor = JSON.stringify(opts.accent);
  const safeVolume = opts.muted ? '0' : '1';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<style>
  html, body { margin:0; padding:0; width:100%; height:100%; background:#000; overflow:hidden; font-family:system-ui,sans-serif; color:#e2e8f0; }
  #game { width:100%; height:100%; }
  #status { position:fixed; inset:0; display:flex; align-items:center; justify-content:center; flex-direction:column; gap:8px; background:#070a10; font-size:13px; text-align:center; padding:16px; }
</style>
</head>
<body>
<div id="game"></div>
<div id="status">Waiting for ROM data…</div>
<script>
(function(){
  var started = false;
  var activeUrl = null;
  var statusEl = document.getElementById('status');
  function report(status, message){
    try { parent.postMessage({ __fsfmEmu: true, status: status, message: message || '' }, '*'); } catch(_) {}
  }
  function bootWithBuffer(buffer, fileName){
    if(started) return;
    started = true;
    if(statusEl) statusEl.textContent = 'Loading emulator core…';
    try {
      var blob = new Blob([buffer], { type: 'application/octet-stream' });
      activeUrl = URL.createObjectURL(blob);
    } catch(err) {
      report('error', 'Failed to prepare ROM buffer.');
      return;
    }
    window.EJS_player = '#game';
    window.EJS_core = ${safeCore};
    window.EJS_gameUrl = activeUrl;
    window.EJS_gameName = ${safeName} || fileName || 'ROM';
    window.EJS_color = ${safeColor};
    window.EJS_startOnLoaded = true;
    window.EJS_pathtodata = 'https://cdn.emulatorjs.org/stable/data/';
    window.EJS_AdUrl = '';
    window.EJS_biosUrl = '';
    window.EJS_volume = ${safeVolume};
    window.EJS_Buttons = { fullscreen: true, saveState: true, loadState: true, quickSave: true, quickLoad: true };
    window.EJS_onGameStart = function(){
      if(statusEl) statusEl.style.display = 'none';
      report('ready');
    };
    window.addEventListener('beforeunload', function(){
      if(activeUrl) { try { URL.revokeObjectURL(activeUrl); } catch(_) {} }
    });
    var loadTimer = setTimeout(function(){
      if(statusEl && statusEl.style.display !== 'none'){
        statusEl.textContent = 'Still downloading emulator core… Make sure you have an internet connection.';
      }
    }, 12000);
    var s = document.createElement('script');
    s.src = 'https://cdn.emulatorjs.org/stable/data/loader.js';
    s.async = true;
    s.onload = function(){
      clearTimeout(loadTimer);
      if(statusEl) statusEl.textContent = 'Starting game…';
      report('core-loaded');
      // Hide status once EmulatorJS mounts its canvas
      var poll = setInterval(function(){
        var c = document.querySelector('#game canvas');
        if(c){
          clearInterval(poll);
          if(statusEl) statusEl.style.display = 'none';
          report('ready');
        }
      }, 300);
      setTimeout(function(){ clearInterval(poll); }, 25000);
    };
    s.onerror = function(){
      clearTimeout(loadTimer);
      if(statusEl) statusEl.textContent = 'Could not load emulator core from CDN.';
      report('error', 'Could not reach EmulatorJS CDN. Check your internet connection and tap Retry.');
    };
    document.body.appendChild(s);
  }
  window.addEventListener('message', function(e){
    if(e.source !== parent) return;
    var msg = e.data;
    if(!msg || !msg.__fsfmRom) return;
    if(msg.buffer){
      bootWithBuffer(msg.buffer, msg.fileName || '');
    }
  });
  report('awaiting-rom');
})();
</script>
</body>
</html>`;
}

type ConsoleId = 'all' | 'nes' | 'snes' | 'gb' | 'gba' | 'genesis' | 'n64' | 'atari';
type SortMode = 'title' | 'console' | 'year' | 'recent' | 'favorite';
type AspectMode = '4:3' | '16:9' | '1:1' | 'fit';
type BuiltinGameId = 'star-blaster' | 'block-drop' | 'pixel-serpent' | 'brick-breaker';

interface ConsoleMeta {
  id: Exclude<ConsoleId, 'all'>;
  label: string;
  shortLabel: string;
  exts: string[];
  accent: string;
  shell: string;
  labelBg: string;
}

const CONSOLES: ConsoleMeta[] = [
  { id: 'nes', label: 'Nintendo NES', shortLabel: 'NES', exts: ['nes'], accent: '#DC2626', shell: '#94A3B8', labelBg: '#1E293B' },
  { id: 'snes', label: 'Super Nintendo', shortLabel: 'SNES', exts: ['sfc', 'smc'], accent: '#7C3AED', shell: '#CBD5E1', labelBg: '#312E81' },
  { id: 'gb', label: 'Game Boy / Color', shortLabel: 'GB/GBC', exts: ['gb', 'gbc'], accent: '#059669', shell: '#64748B', labelBg: '#064E3B' },
  { id: 'gba', label: 'Game Boy Advance', shortLabel: 'GBA', exts: ['gba'], accent: '#2563EB', shell: '#475569', labelBg: '#1E3A8A' },
  { id: 'genesis', label: 'Sega Genesis', shortLabel: 'GEN', exts: ['md', 'gen', 'bin'], accent: '#0891B2', shell: '#1F2937', labelBg: '#0E7490' },
  { id: 'n64', label: 'Nintendo 64', shortLabel: 'N64', exts: ['n64', 'z64'], accent: '#D97706', shell: '#57534E', labelBg: '#78350F' },
  { id: 'atari', label: 'Atari 2600', shortLabel: 'A26', exts: ['a26'], accent: '#EA580C', shell: '#27272A', labelBg: '#431407' },
];

const CONSOLE_BY_ID = Object.fromEntries(CONSOLES.map((c) => [c.id, c])) as Record<
  Exclude<ConsoleId, 'all'>,
  ConsoleMeta
>;

function inferConsoleFromExt(ext: string): Exclude<ConsoleId, 'all'> {
  const lower = ext.toLowerCase();
  const match = CONSOLES.find((c) => c.exts.includes(lower));
  return match ? match.id : 'nes';
}

interface GameEntry {
  id: string;
  title: string;
  consoleId: Exclude<ConsoleId, 'all'>;
  year: number;
  isBuiltin: boolean;
  builtinId?: BuiltinGameId;
  fileName?: string;
  fileSize?: number;
  coverDataUrl?: string;
  description: string;
  favorite: boolean;
  lastPlayed?: number;
  bestScore?: number;
}

interface EmuOptions {
  crtScanlines: boolean;
  pixelated: boolean;
  aspect: AspectMode;
  integerScale: boolean;
  speed: number;
  muted: boolean;
  showControls: boolean;
  controlOpacity: number;
  controlScale: number;
  turbo: boolean;
  haptics: boolean;
}

const DEFAULT_OPTIONS: EmuOptions = {
  crtScanlines: true,
  pixelated: true,
  aspect: '4:3',
  integerScale: false,
  speed: 1,
  muted: false,
  showControls: true,
  controlOpacity: 0.78,
  controlScale: 1,
  turbo: false,
  haptics: true,
};

const BUILTIN_GAMES: GameEntry[] = [
  {
    id: 'builtin-star-blaster',
    title: 'Star Blaster',
    consoleId: 'nes',
    year: 1986,
    isBuiltin: true,
    builtinId: 'star-blaster',
    description: '8-bit vertical space shooter with escalating alien waves.',
    favorite: true,
  },
  {
    id: 'builtin-block-drop',
    title: 'Block Drop',
    consoleId: 'gb',
    year: 1989,
    isBuiltin: true,
    builtinId: 'block-drop',
    description: 'Classic falling-block puzzle with line combos and speed levels.',
    favorite: false,
  },
  {
    id: 'builtin-pixel-serpent',
    title: 'Pixel Serpent',
    consoleId: 'gba',
    year: 2001,
    isBuiltin: true,
    builtinId: 'pixel-serpent',
    description: 'Handheld arena snake with speed tiers and golden apples.',
    favorite: false,
  },
  {
    id: 'builtin-brick-breaker',
    title: 'Brick Breaker',
    consoleId: 'snes',
    year: 1992,
    isBuiltin: true,
    builtinId: 'brick-breaker',
    description: 'Arcade paddle breakout with multi-hit colored brick rows.',
    favorite: false,
  },
];

const GAMES_STORAGE_KEY = 'fsfm_retro_games_v1';
const OPTIONS_STORAGE_KEY = 'fsfm_retro_options_v1';
const SAVESTATE_PREFIX = 'fsfm_retro_save_';

function loadSavedGames(): GameEntry[] {
  try {
    const raw = localStorage.getItem(GAMES_STORAGE_KEY);
    if (!raw) return BUILTIN_GAMES;
    const saved = JSON.parse(raw) as GameEntry[];
    const byId = new Map(saved.map((g) => [g.id, g]));
    const mergedBuiltins = BUILTIN_GAMES.map((b) => {
      const prev = byId.get(b.id);
      return prev
        ? {
            ...b,
            favorite: prev.favorite,
            lastPlayed: prev.lastPlayed,
            bestScore: prev.bestScore,
            coverDataUrl: prev.coverDataUrl,
          }
        : b;
    });
    const custom = saved.filter((g) => !g.isBuiltin);
    return [...mergedBuiltins, ...custom];
  } catch {
    return BUILTIN_GAMES;
  }
}

function saveGames(games: GameEntry[]) {
  try {
    localStorage.setItem(GAMES_STORAGE_KEY, JSON.stringify(games));
  } catch {
    // ignore quota errors
  }
}

function loadOptions(): EmuOptions {
  try {
    const raw = localStorage.getItem(OPTIONS_STORAGE_KEY);
    if (!raw) return DEFAULT_OPTIONS;
    return { ...DEFAULT_OPTIONS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_OPTIONS;
  }
}

function saveOptions(opts: EmuOptions) {
  try {
    localStorage.setItem(OPTIONS_STORAGE_KEY, JSON.stringify(opts));
  } catch {
    // ignore
  }
}

/* Lightweight Web Audio chiptune synthesizer */
class ChipAudio {
  private ctx: AudioContext | null = null;
  muted = false;

  private ensure() {
    if (this.muted) return null;
    if (!this.ctx && typeof AudioContext !== 'undefined') {
      this.ctx = new AudioContext();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  blip(freq = 440, dur = 0.06, type: OscillatorType = 'square', vol = 0.08) {
    const ctx = this.ensure();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(vol, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + dur + 0.01);
  }
}

/* Bespoke crisp SVG cartridge / box art */
const CartridgeArt: React.FC<{ game: GameEntry }> = ({ game }) => {
  const meta = CONSOLE_BY_ID[game.consoleId] || CONSOLE_BY_ID.nes;
  if (game.coverDataUrl) {
    return (
      <img
        src={game.coverDataUrl}
        alt={game.title}
        className="w-full h-full object-cover"
      />
    );
  }
  return (
    <svg viewBox="0 0 180 120" className="w-full h-full" aria-hidden="true">
      <rect width="180" height="120" fill={meta.labelBg} />
      {/* Subtle diagonal stripes */}
      <path d="M-20 120 L40 0 L68 0 L8 120 Z" fill={meta.accent} opacity="0.25" />
      <path d="M128 120 L180 16 L180 56 L148 120 Z" fill="#FFFFFF" opacity="0.06" />

      {/* Cartridge silhouette */}
      <g transform="translate(46, 16)">
        <rect x="0" y="0" width="88" height="88" rx="6" fill={meta.shell} />
        <rect x="0" y="76" width="88" height="12" rx="2" fill="#0F172A" opacity="0.25" />
        {/* Grip ridges */}
        <line x1="12" y1="6" x2="76" y2="6" stroke="#0F172A" strokeOpacity="0.25" strokeWidth="2" />
        <line x1="12" y1="11" x2="76" y2="11" stroke="#0F172A" strokeOpacity="0.2" strokeWidth="2" />
        {/* Label sticker */}
        <rect x="10" y="18" width="68" height="50" rx="3" fill="#0F172A" />
        <rect x="10" y="18" width="68" height="14" rx="2" fill={meta.accent} />
        <text
          x="44"
          y="28"
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize="7.5"
          fontWeight="800"
          fontFamily="ui-monospace, SFMono-Regular, monospace"
        >
          {meta.shortLabel}
        </text>
        {/* Pixel art emblem per builtin game */}
        {game.builtinId === 'star-blaster' && (
          <g fill="#38BDF8">
            <rect x="41" y="40" width="6" height="6" />
            <rect x="35" y="46" width="18" height="6" />
            <rect x="29" y="52" width="30" height="5" />
            <rect x="42" y="34" width="4" height="5" fill="#FDE047" />
          </g>
        )}
        {game.builtinId === 'block-drop' && (
          <g>
            <rect x="28" y="40" width="10" height="10" fill="#FACC15" />
            <rect x="39" y="40" width="10" height="10" fill="#FACC15" />
            <rect x="39" y="51" width="10" height="10" fill="#22D3EE" />
            <rect x="50" y="51" width="10" height="10" fill="#A855F7" />
            <rect x="28" y="51" width="10" height="10" fill="#4ADE80" />
          </g>
        )}
        {game.builtinId === 'pixel-serpent' && (
          <g>
            <rect x="24" y="48" width="8" height="8" fill="#4ADE80" />
            <rect x="32" y="48" width="8" height="8" fill="#4ADE80" />
            <rect x="40" y="48" width="8" height="8" fill="#22C55E" />
            <rect x="40" y="40" width="8" height="8" fill="#22C55E" />
            <rect x="48" y="40" width="8" height="8" fill="#86EFAC" />
            <rect x="60" y="50" width="7" height="7" fill="#F43F5E" />
          </g>
        )}
        {game.builtinId === 'brick-breaker' && (
          <g>
            <rect x="20" y="37" width="15" height="6" fill="#F87171" />
            <rect x="37" y="37" width="15" height="6" fill="#FBBF24" />
            <rect x="54" y="37" width="15" height="6" fill="#60A5FA" />
            <circle cx="44" cy="51" r="3.5" fill="#FFFFFF" />
            <rect x="31" y="58" width="26" height="4" rx="2" fill="#E2E8F0" />
          </g>
        )}
        {!game.builtinId && (
          <g fill="#E2E8F0" opacity="0.85">
            <rect x="26" y="42" width="36" height="4" rx="1" />
            <rect x="32" y="50" width="24" height="4" rx="1" opacity="0.7" />
          </g>
        )}
      </g>

      <text
        x="10"
        y="110"
        fill="#FFFFFF"
        fillOpacity="0.55"
        fontSize="9"
        fontWeight="700"
        fontFamily="ui-monospace, SFMono-Regular, monospace"
      >
        {game.year}
      </text>
      <text
        x="170"
        y="110"
        textAnchor="end"
        fill="#FFFFFF"
        fillOpacity="0.55"
        fontSize="9"
        fontWeight="700"
        fontFamily="ui-monospace, SFMono-Regular, monospace"
      >
        {game.isBuiltin ? 'PLAYABLE' : 'ROM'}
      </text>
    </svg>
  );
};

interface PadState {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  a: boolean;
  b: boolean;
  x: boolean;
  y: boolean;
  l: boolean;
  r: boolean;
  start: boolean;
  select: boolean;
}

const EMPTY_PAD: PadState = {
  left: false,
  right: false,
  up: false,
  down: false,
  a: false,
  b: false,
  x: false,
  y: false,
  l: false,
  r: false,
  start: false,
  select: false,
};

interface RetroEmulatorProps {
  nodes: FileNode[];
  nodesById: Record<string, FileNode>;
  volumes: StorageVolumeInfo[];
  onLoadFolder?: (folder: FileNode) => void;
  onNotify?: (msg: string) => void;
}

export const RetroEmulator: React.FC<RetroEmulatorProps> = ({
  nodes,
  nodesById,
  volumes,
  onLoadFolder,
  onNotify,
}) => {
  const [games, setGames] = useState<GameEntry[]>(loadSavedGames);
  const [options, setOptions] = useState<EmuOptions>(loadOptions);
  const [selectedConsole, setSelectedConsole] = useState<ConsoleId>('all');
  const [sortMode, setSortMode] = useState<SortMode>('title');
  const [query, setQuery] = useState('');
  const [activeGame, setActiveGame] = useState<GameEntry | null>(null);
  const [paused, setPaused] = useState(false);
  const [score, setScore] = useState(0);
  const [gameOver, setGameOver] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [romPickerOpen, setRomPickerOpen] = useState(false);
  const [artPickerGameId, setArtPickerGameId] = useState<string | null>(null);
  const [saveSlotMessage, setSaveSlotMessage] = useState<string | null>(null);
  const [externalRomLoadedSize, setExternalRomLoadedSize] = useState<number | null>(null);
  const [romStatus, setRomStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [romError, setRomError] = useState<string | null>(null);
  const [romRetryKey, setRomRetryKey] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const emuIframeRef = useRef<HTMLIFrameElement>(null);
  const romBufferRef = useRef<ArrayBuffer | null>(null);
  const padRef = useRef<PadState>({ ...EMPTY_PAD });
  const prevPadRef = useRef<PadState>({ ...EMPTY_PAD });
  const audioRef = useRef<ChipAudio>(new ChipAudio());
  const gameStateRef = useRef<Record<string, unknown> | null>(null);
  const speedRef = useRef(options.speed);
  const pausedRef = useRef(paused);
  const turboRef = useRef(options.turbo);
  const resetFlagRef = useRef(false);

  useEffect(() => {
    saveGames(games);
  }, [games]);

  useEffect(() => {
    saveOptions(options);
    audioRef.current.muted = options.muted;
    speedRef.current = options.speed;
    turboRef.current = options.turbo;
  }, [options]);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  const showSlotToast = useCallback((msg: string) => {
    setSaveSlotMessage(msg);
    window.setTimeout(() => {
      setSaveSlotMessage((cur) => (cur === msg ? null : cur));
    }, 1800);
  }, []);

  const updateBestScore = useCallback((gameId: string, nextScore: number) => {
    setGames((prev) =>
      prev.map((g) =>
        g.id === gameId ? { ...g, bestScore: Math.max(g.bestScore || 0, nextScore) } : g
      )
    );
  }, []);

  const filteredGames = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = games.filter((g) => {
      if (selectedConsole !== 'all' && g.consoleId !== selectedConsole) return false;
      if (q && !g.title.toLowerCase().includes(q) && !g.consoleId.includes(q)) return false;
      return true;
    });
    list.sort((a, b) => {
      if (sortMode === 'title') return a.title.localeCompare(b.title);
      if (sortMode === 'console') return a.consoleId.localeCompare(b.consoleId) || a.title.localeCompare(b.title);
      if (sortMode === 'year') return b.year - a.year || a.title.localeCompare(b.title);
      if (sortMode === 'recent') return (b.lastPlayed || 0) - (a.lastPlayed || 0);
      if (sortMode === 'favorite') return Number(b.favorite) - Number(a.favorite) || a.title.localeCompare(b.title);
      return 0;
    });
    return list;
  }, [games, selectedConsole, sortMode, query]);

  const launchGame = useCallback(async (game: GameEntry) => {
    setActiveGame(game);
    setPaused(false);
    setScore(0);
    setGameOver(false);
    setOptionsOpen(false);
    setExternalRomLoadedSize(null);
    setRomError(null);
    romBufferRef.current = null;
    gameStateRef.current = null;
    resetFlagRef.current = true;
    setGames((prev) =>
      prev.map((g) => (g.id === game.id ? { ...g, lastPlayed: Date.now() } : g))
    );
    if (!game.isBuiltin) {
      setRomStatus('loading');
      try {
        const blob = await getBlob(`rom:${game.id}`);
        if (!blob) {
          setRomStatus('error');
          setRomError('ROM file could not be found in local storage. Please re-import it.');
          return;
        }
        setExternalRomLoadedSize(blob.size);
        const buf = await blob.arrayBuffer();
        romBufferRef.current = buf;
        // If iframe already signaled awaiting-rom before buffer arrived, send it now
        const target = emuIframeRef.current?.contentWindow;
        if (target) {
          target.postMessage(
            { __fsfmRom: true, buffer: buf, fileName: game.fileName || `${game.title}.bin` },
            '*'
          );
        }
      } catch {
        setRomStatus('error');
        setRomError('Failed to read ROM bytes from local storage.');
      }
    } else {
      setRomStatus('idle');
    }
  }, []);

  const closeActiveGame = useCallback(() => {
    romBufferRef.current = null;
    setRomStatus('idle');
    setRomError(null);
    setActiveGame(null);
    showInterstitialAd();
  }, []);

  useEffect(() => {
    if (!activeGame || activeGame.isBuiltin) return;
    const onMessage = (e: MessageEvent) => {
      const iframeWin = emuIframeRef.current?.contentWindow;
      if (!iframeWin || e.source !== iframeWin) return;
      const msg = e.data;
      if (!msg || typeof msg !== 'object' || msg.__fsfmEmu !== true) return;
      if (msg.status === 'awaiting-rom') {
        if (romBufferRef.current) {
          iframeWin.postMessage(
            {
              __fsfmRom: true,
              buffer: romBufferRef.current,
              fileName: activeGame.fileName || `${activeGame.title}.bin`,
            },
            '*'
          );
        }
      } else if (msg.status === 'ready') {
        setRomStatus('ready');
        setRomError(null);
      } else if (msg.status === 'error') {
        setRomStatus('error');
        setRomError(msg.message || 'Emulator core failed to start.');
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [activeGame]);

  const emulatorSrcDoc = useMemo(() => {
    if (!activeGame || activeGame.isBuiltin) return '';
    const meta = CONSOLE_BY_ID[activeGame.consoleId];
    return buildEmulatorJsSrcDoc({
      core: EJS_CORE_MAP[activeGame.consoleId] || 'nes',
      gameName: activeGame.title,
      accent: meta.accent,
      muted: options.muted,
    });
  }, [activeGame, options.muted, romRetryKey]);

  const handleSaveState = useCallback(() => {
    if (!activeGame || !gameStateRef.current) return;
    try {
      localStorage.setItem(
        `${SAVESTATE_PREFIX}${activeGame.id}`,
        JSON.stringify({ score, state: gameStateRef.current, savedAt: Date.now() })
      );
      audioRef.current.blip(660, 0.08, 'triangle');
      showSlotToast('State saved');
    } catch {
      showSlotToast('Save failed');
    }
  }, [activeGame, score, showSlotToast]);

  const handleLoadState = useCallback(() => {
    if (!activeGame) return;
    try {
      const raw = localStorage.getItem(`${SAVESTATE_PREFIX}${activeGame.id}`);
      if (!raw) {
        showSlotToast('No save slot yet');
        return;
      }
      const parsed = JSON.parse(raw);
      gameStateRef.current = parsed.state;
      setScore(parsed.score || 0);
      setGameOver(false);
      setPaused(false);
      audioRef.current.blip(880, 0.09, 'triangle');
      showSlotToast('State loaded');
    } catch {
      showSlotToast('Load failed');
    }
  }, [activeGame, showSlotToast]);

  // Keyboard mapping for active game
  useEffect(() => {
    if (!activeGame) return;
    const mapKey = (key: string): keyof PadState | null => {
      switch (key) {
        case 'ArrowLeft':
        case 'a':
        case 'A':
          return 'left';
        case 'ArrowRight':
        case 'd':
        case 'D':
          return 'right';
        case 'ArrowUp':
        case 'w':
        case 'W':
          return 'up';
        case 'ArrowDown':
        case 's':
        case 'S':
          return 'down';
        case 'z':
        case 'Z':
        case ' ':
          return 'a';
        case 'x':
        case 'X':
          return 'b';
        case 'Enter':
          return 'start';
        case 'Shift':
          return 'select';
        default:
          return null;
      }
    };
    const onDown = (e: KeyboardEvent) => {
      if (e.key === 'p' || e.key === 'P') {
        setPaused((p) => !p);
        return;
      }
      if (e.key === 'r' || e.key === 'R') {
        resetFlagRef.current = true;
        setGameOver(false);
        return;
      }
      const btn = mapKey(e.key);
      if (btn) {
        e.preventDefault();
        padRef.current[btn] = true;
      }
    };
    const onUp = (e: KeyboardEvent) => {
      const btn = mapKey(e.key);
      if (btn) padRef.current[btn] = false;
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      padRef.current = { ...EMPTY_PAD };
    };
  }, [activeGame]);

  // Main 60fps retro canvas loop for built-in playable games
  useEffect(() => {
    if (!activeGame || !activeGame.isBuiltin || !activeGame.builtinId) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = 256;
    const H = 224;
    canvas.width = W;
    canvas.height = H;
    const gameId = activeGame.id;
    const builtinId = activeGame.builtinId;

    const initGameState = (): Record<string, unknown> => {
      if (builtinId === 'star-blaster') {
        return {
          px: 128,
          py: 194,
          bullets: [] as Array<{ x: number; y: number }>,
          enemies: [] as Array<{ x: number; y: number; vx: number; vy: number; hp: number }>,
          stars: Array.from({ length: 34 }, (_, i) => ({
            x: (i * 53) % W,
            y: (i * 71) % H,
            s: (i % 3) + 1,
          })),
          cooldown: 0,
          spawnTimer: 25,
          lives: 3,
          score: 0,
          over: false,
          tick: 0,
        };
      }
      if (builtinId === 'pixel-serpent') {
        return {
          snake: [
            { x: 16, y: 14 },
            { x: 15, y: 14 },
            { x: 14, y: 14 },
          ],
          dir: { x: 1, y: 0 },
          nextDir: { x: 1, y: 0 },
          food: { x: 22, y: 10 },
          stepTimer: 0,
          score: 0,
          over: false,
        };
      }
      if (builtinId === 'brick-breaker') {
        const bricks: Array<{ x: number; y: number; w: number; h: number; c: string; alive: boolean }> = [];
        const colors = ['#EF4444', '#F97316', '#FACC15', '#4ADE80', '#38BDF8'];
        for (let r = 0; r < 5; r++) {
          for (let c = 0; c < 8; c++) {
            bricks.push({ x: 12 + c * 29, y: 28 + r * 12, w: 26, h: 9, c: colors[r], alive: true });
          }
        }
        return {
          paddleX: 106,
          bx: 128,
          by: 160,
          vx: 1.9,
          vy: -2.2,
          bricks,
          lives: 3,
          score: 0,
          over: false,
          won: false,
        };
      }
      // Block Drop (10x20 board)
      const board = Array.from({ length: 20 }, () => Array(10).fill(0) as number[]);
      return {
        board,
        piece: { x: 3, y: 0, shape: [[1, 1, 1, 1]], color: 1 },
        dropTimer: 0,
        moveTimer: 0,
        score: 0,
        over: false,
      };
    };

    const SHAPES = [
      { shape: [[1, 1, 1, 1]], color: 1 },
      { shape: [[1, 1], [1, 1]], color: 2 },
      { shape: [[0, 1, 0], [1, 1, 1]], color: 3 },
      { shape: [[1, 0, 0], [1, 1, 1]], color: 4 },
      { shape: [[0, 0, 1], [1, 1, 1]], color: 5 },
      { shape: [[1, 1, 0], [0, 1, 1]], color: 6 },
      { shape: [[0, 1, 1], [1, 1, 0]], color: 7 },
    ];
    const BLOCK_COLORS = ['', '#22D3EE', '#FACC15', '#A855F7', '#F97316', '#3B82F6', '#EF4444', '#4ADE80'];

    const rotateMatrix = (m: number[][]): number[][] =>
      m[0].map((_, idx) => m.map((row) => row[idx]).reverse());

    const collides = (board: number[][], shape: number[][], ox: number, oy: number) => {
      for (let r = 0; r < shape.length; r++) {
        for (let c = 0; c < shape[r].length; c++) {
          if (!shape[r][c]) continue;
          const x = ox + c;
          const y = oy + r;
          if (x < 0 || x >= 10 || y >= 20) return true;
          if (y >= 0 && board[y][x]) return true;
        }
      }
      return false;
    };

    if (!gameStateRef.current) {
      gameStateRef.current = initGameState();
    }

    let rafId = 0;
    let lastTs = performance.now();
    let acc = 0;
    let lastUiScore = 0;
    let lastUiOver = false;

    const step = () => {
      if (resetFlagRef.current) {
        resetFlagRef.current = false;
        gameStateRef.current = initGameState();
        lastUiScore = 0;
        lastUiOver = false;
        setScore(0);
        setGameOver(false);
      }

      const st = gameStateRef.current!;
      const pad = padRef.current;
      const prev = prevPadRef.current;
      const justA = pad.a && !prev.a;
      const justUp = pad.up && !prev.up;
      const justStart = pad.start && !prev.start;
      const over = Boolean(st.over);

      if (over && (justA || justStart)) {
        resetFlagRef.current = true;
        prevPadRef.current = { ...pad };
        return;
      }

      if (builtinId === 'star-blaster' && !over) {
        const px = st.px as number;
        const py = st.py as number;
        const bullets = st.bullets as Array<{ x: number; y: number }>;
        const enemies = st.enemies as Array<{ x: number; y: number; vx: number; vy: number; hp: number }>;
        const stars = st.stars as Array<{ x: number; y: number; s: number }>;
        st.tick = (st.tick as number) + 1;
        for (const s of stars) {
          s.y = (s.y + s.s * 0.6) % H;
        }
        let nx = px;
        let ny = py;
        if (pad.left) nx -= 3;
        if (pad.right) nx += 3;
        if (pad.up) ny -= 2.2;
        if (pad.down) ny += 2.2;
        st.px = Math.max(12, Math.min(W - 12, nx));
        st.py = Math.max(100, Math.min(H - 16, ny));

        let cd = (st.cooldown as number) - 1;
        if ((pad.a || turboRef.current) && cd <= 0) {
          bullets.push({ x: st.px as number, y: (st.py as number) - 10 });
          cd = turboRef.current ? 6 : 11;
          audioRef.current.blip(780, 0.04, 'square', 0.04);
        }
        st.cooldown = cd;

        let sp = (st.spawnTimer as number) - 1;
        if (sp <= 0) {
          const x = 18 + Math.random() * (W - 36);
          enemies.push({ x, y: -12, vx: (Math.random() - 0.5) * 1.4, vy: 1 + Math.random() * 1.2, hp: 1 });
          sp = Math.max(18, 46 - Math.floor((st.score as number) / 150));
        }
        st.spawnTimer = sp;

        for (let i = bullets.length - 1; i >= 0; i--) {
          bullets[i].y -= 5;
          if (bullets[i].y < -8) bullets.splice(i, 1);
        }
        for (let i = enemies.length - 1; i >= 0; i--) {
          const e = enemies[i];
          e.x += e.vx;
          e.y += e.vy;
          if (e.x < 12 || e.x > W - 12) e.vx *= -1;
          if (e.y > H + 12) {
            enemies.splice(i, 1);
            continue;
          }
          // Hit bullet
          let killed = false;
          for (let j = bullets.length - 1; j >= 0; j--) {
            if (Math.abs(bullets[j].x - e.x) < 10 && Math.abs(bullets[j].y - e.y) < 10) {
              bullets.splice(j, 1);
              killed = true;
              st.score = (st.score as number) + 100;
              audioRef.current.blip(220, 0.08, 'sawtooth', 0.05);
              break;
            }
          }
          if (killed) {
            enemies.splice(i, 1);
            continue;
          }
          // Hit player
          if (Math.abs(e.x - (st.px as number)) < 12 && Math.abs(e.y - (st.py as number)) < 12) {
            enemies.splice(i, 1);
            st.lives = (st.lives as number) - 1;
            audioRef.current.blip(110, 0.2, 'sawtooth', 0.09);
            if ((st.lives as number) <= 0) {
              st.over = true;
              updateBestScore(gameId, st.score as number);
            }
          }
        }
      } else if (builtinId === 'pixel-serpent' && !over) {
        const dir = st.dir as { x: number; y: number };
        const nextDir = st.nextDir as { x: number; y: number };
        if (pad.left && dir.x === 0) st.nextDir = { x: -1, y: 0 };
        else if (pad.right && dir.x === 0) st.nextDir = { x: 1, y: 0 };
        else if (pad.up && dir.y === 0) st.nextDir = { x: 0, y: -1 };
        else if (pad.down && dir.y === 0) st.nextDir = { x: 0, y: 1 };

        st.stepTimer = (st.stepTimer as number) + 1;
        const interval = Math.max(4, 9 - Math.floor((st.score as number) / 50));
        if ((st.stepTimer as number) >= interval) {
          st.stepTimer = 0;
          st.dir = { ...nextDir };
          const d = st.dir as { x: number; y: number };
          const snake = st.snake as Array<{ x: number; y: number }>;
          const food = st.food as { x: number; y: number };
          const head = { x: snake[0].x + d.x, y: snake[0].y + d.y };
          if (
            head.x < 0 ||
            head.x >= 32 ||
            head.y < 2 ||
            head.y >= 28 ||
            snake.some((s) => s.x === head.x && s.y === head.y)
          ) {
            st.over = true;
            audioRef.current.blip(120, 0.22, 'sawtooth', 0.09);
            updateBestScore(gameId, st.score as number);
          } else {
            snake.unshift(head);
            if (head.x === food.x && head.y === food.y) {
              st.score = (st.score as number) + 10;
              audioRef.current.blip(640, 0.07, 'square', 0.05);
              st.food = {
                x: Math.floor(Math.random() * 30) + 1,
                y: Math.floor(Math.random() * 24) + 3,
              };
            } else {
              snake.pop();
            }
          }
        }
      } else if (builtinId === 'brick-breaker' && !over) {
        let paddleX = st.paddleX as number;
        if (pad.left) paddleX -= 4;
        if (pad.right) paddleX += 4;
        st.paddleX = Math.max(6, Math.min(W - 50, paddleX));

        let bx = (st.bx as number) + (st.vx as number);
        let by = (st.by as number) + (st.vy as number);
        let vx = st.vx as number;
        let vy = st.vy as number;
        if (bx < 4 || bx > W - 4) {
          vx = -vx;
          audioRef.current.blip(340, 0.03, 'square', 0.03);
        }
        if (by < 16) {
          vy = Math.abs(vy);
          audioRef.current.blip(340, 0.03, 'square', 0.03);
        }
        if (by >= 198 && by <= 206 && bx >= (st.paddleX as number) - 2 && bx <= (st.paddleX as number) + 46 && vy > 0) {
          vy = -Math.abs(vy);
          const rel = (bx - ((st.paddleX as number) + 22)) / 22;
          vx = rel * 3;
          audioRef.current.blip(520, 0.05, 'triangle', 0.06);
        }
        const bricks = st.bricks as Array<{ x: number; y: number; w: number; h: number; c: string; alive: boolean }>;
        for (const b of bricks) {
          if (!b.alive) continue;
          if (bx >= b.x - 2 && bx <= b.x + b.w + 2 && by >= b.y - 2 && by <= b.y + b.h + 2) {
            b.alive = false;
            vy = -vy;
            st.score = (st.score as number) + 50;
            audioRef.current.blip(700, 0.05, 'square', 0.05);
            break;
          }
        }
        if (bricks.every((b) => !b.alive)) {
          st.won = true;
          st.over = true;
          updateBestScore(gameId, st.score as number);
        }
        if (by > H + 6) {
          st.lives = (st.lives as number) - 1;
          audioRef.current.blip(140, 0.16, 'sawtooth', 0.07);
          if ((st.lives as number) <= 0) {
            st.over = true;
            updateBestScore(gameId, st.score as number);
          } else {
            bx = 128;
            by = 155;
            vx = 1.9;
            vy = -2.2;
          }
        }
        st.bx = bx;
        st.by = by;
        st.vx = vx;
        st.vy = vy;
      } else if (builtinId === 'block-drop' && !over) {
        const board = st.board as number[][];
        const piece = st.piece as { x: number; y: number; shape: number[][]; color: number };
        st.moveTimer = (st.moveTimer as number) + 1;
        if ((st.moveTimer as number) >= 5) {
          if (pad.left && !collides(board, piece.shape, piece.x - 1, piece.y)) {
            piece.x -= 1;
            st.moveTimer = 0;
          } else if (pad.right && !collides(board, piece.shape, piece.x + 1, piece.y)) {
            piece.x += 1;
            st.moveTimer = 0;
          }
        }
        if (justA || justUp) {
          const rot = rotateMatrix(piece.shape);
          if (!collides(board, rot, piece.x, piece.y)) {
            piece.shape = rot;
            audioRef.current.blip(480, 0.03, 'square', 0.03);
          }
        }
        st.dropTimer = (st.dropTimer as number) + 1;
        const dropEvery = pad.down ? 3 : Math.max(10, 26 - Math.floor((st.score as number) / 250));
        if ((st.dropTimer as number) >= dropEvery) {
          st.dropTimer = 0;
          if (!collides(board, piece.shape, piece.x, piece.y + 1)) {
            piece.y += 1;
          } else {
            for (let r = 0; r < piece.shape.length; r++) {
              for (let c = 0; c < piece.shape[r].length; c++) {
                if (piece.shape[r][c] && piece.y + r >= 0) {
                  board[piece.y + r][piece.x + c] = piece.color;
                }
              }
            }
            let cleared = 0;
            for (let r = 19; r >= 0; r--) {
              if (board[r].every((v) => v > 0)) {
                board.splice(r, 1);
                board.unshift(Array(10).fill(0));
                cleared++;
                r++;
              }
            }
            if (cleared > 0) {
              st.score = (st.score as number) + cleared * 100 * cleared;
              audioRef.current.blip(780, 0.1, 'triangle', 0.07);
            }
            const next = SHAPES[Math.floor(Math.random() * SHAPES.length)];
            st.piece = { x: 3, y: 0, shape: next.shape.map((r) => [...r]), color: next.color };
            if (collides(board, next.shape, 3, 0)) {
              st.over = true;
              audioRef.current.blip(110, 0.25, 'sawtooth', 0.09);
              updateBestScore(gameId, st.score as number);
            }
          }
        }
      }

      if ((st.score as number) !== lastUiScore) {
        lastUiScore = st.score as number;
        setScore(lastUiScore);
      }
      if (Boolean(st.over) !== lastUiOver) {
        lastUiOver = Boolean(st.over);
        setGameOver(lastUiOver);
      }
      prevPadRef.current = { ...pad };
    };

    const draw = () => {
      const st = gameStateRef.current!;
      ctx.fillStyle = '#0B1020';
      ctx.fillRect(0, 0, W, H);

      if (builtinId === 'star-blaster') {
        const stars = st.stars as Array<{ x: number; y: number; s: number }>;
        ctx.fillStyle = '#CBD5E1';
        for (const s of stars) ctx.fillRect(s.x, s.y, s.s, s.s);
        // Ship
        const px = st.px as number;
        const py = st.py as number;
        ctx.fillStyle = '#38BDF8';
        ctx.fillRect(px - 3, py - 8, 6, 12);
        ctx.fillRect(px - 10, py, 20, 6);
        ctx.fillStyle = '#FDE047';
        ctx.fillRect(px - 2, py + 6, 4, 4);
        // Bullets
        ctx.fillStyle = '#FACC15';
        for (const b of st.bullets as Array<{ x: number; y: number }>) {
          ctx.fillRect(b.x - 1.5, b.y - 4, 3, 8);
        }
        // Enemies
        ctx.fillStyle = '#F43F5E';
        for (const e of st.enemies as Array<{ x: number; y: number }>) {
          ctx.fillRect(e.x - 8, e.y - 5, 16, 10);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(e.x - 4, e.y - 2, 2, 2);
          ctx.fillRect(e.x + 2, e.y - 2, 2, 2);
          ctx.fillStyle = '#F43F5E';
        }
        ctx.fillStyle = '#E2E8F0';
        ctx.font = 'bold 9px monospace';
        ctx.fillText(`SCORE ${st.score}`, 8, 12);
        ctx.fillText(`LIVES ${st.lives}`, W - 58, 12);
      } else if (builtinId === 'pixel-serpent') {
        ctx.fillStyle = '#0F1F17';
        ctx.fillRect(0, 16, W, H - 16);
        const food = st.food as { x: number; y: number };
        ctx.fillStyle = '#F43F5E';
        ctx.fillRect(food.x * 8 + 1, food.y * 8 + 1, 6, 6);
        const snake = st.snake as Array<{ x: number; y: number }>;
        snake.forEach((s, idx) => {
          ctx.fillStyle = idx === 0 ? '#86EFAC' : '#22C55E';
          ctx.fillRect(s.x * 8 + 0.5, s.y * 8 + 0.5, 7, 7);
        });
        ctx.fillStyle = '#D1FAE5';
        ctx.font = 'bold 9px monospace';
        ctx.fillText(`SCORE ${st.score}`, 8, 11);
      } else if (builtinId === 'brick-breaker') {
        for (const b of st.bricks as Array<{ x: number; y: number; w: number; h: number; c: string; alive: boolean }>) {
          if (!b.alive) continue;
          ctx.fillStyle = b.c;
          ctx.fillRect(b.x, b.y, b.w, b.h);
        }
        ctx.fillStyle = '#E2E8F0';
        ctx.fillRect(st.paddleX as number, 200, 44, 6);
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(st.bx as number, st.by as number, 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = 'bold 9px monospace';
        ctx.fillText(`SCORE ${st.score}`, 8, 12);
        ctx.fillText(`LIVES ${st.lives}`, W - 58, 12);
      } else {
        const board = st.board as number[][];
        const piece = st.piece as { x: number; y: number; shape: number[][]; color: number };
        const ox = 78;
        const oy = 12;
        const cs = 10;
        ctx.fillStyle = '#111827';
        ctx.fillRect(ox - 2, oy - 2, 104, 204);
        ctx.strokeStyle = '#334155';
        ctx.strokeRect(ox - 2, oy - 2, 104, 204);
        for (let r = 0; r < 20; r++) {
          for (let c = 0; c < 10; c++) {
            const v = board[r][c];
            if (v) {
              ctx.fillStyle = BLOCK_COLORS[v];
              ctx.fillRect(ox + c * cs + 1, oy + r * cs + 1, cs - 2, cs - 2);
            }
          }
        }
        ctx.fillStyle = BLOCK_COLORS[piece.color];
        for (let r = 0; r < piece.shape.length; r++) {
          for (let c = 0; c < piece.shape[r].length; c++) {
            if (piece.shape[r][c]) {
              ctx.fillRect(ox + (piece.x + c) * cs + 1, oy + (piece.y + r) * cs + 1, cs - 2, cs - 2);
            }
          }
        }
        ctx.fillStyle = '#E2E8F0';
        ctx.font = 'bold 9px monospace';
        ctx.fillText('SCORE', 12, 28);
        ctx.fillText(`${st.score}`, 12, 42);
      }

      if (st.over) {
        ctx.fillStyle = 'rgba(0,0,0,0.68)';
        ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 14px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(st.won ? 'STAGE CLEAR' : 'GAME OVER', W / 2, H / 2 - 8);
        ctx.font = 'bold 9px monospace';
        ctx.fillStyle = '#93C5FD';
        ctx.fillText('PRESS A OR START TO RETRY', W / 2, H / 2 + 12);
        ctx.textAlign = 'left';
      }
    };

    const loop = (now: number) => {
      const dt = Math.min(80, now - lastTs);
      lastTs = now;
      if (!pausedRef.current) {
        acc += dt * speedRef.current;
        const stepMs = 1000 / 60;
        let ticks = 0;
        while (acc >= stepMs && ticks < 4) {
          step();
          acc -= stepMs;
          ticks++;
        }
      }
      draw();
      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [activeGame, updateBestScore]);

  const setBtn = (btn: keyof PadState, pressed: boolean) => {
    padRef.current[btn] = pressed;
    if (pressed && options.haptics) {
      try {
        navigator.vibrate?.(8);
      } catch {
        // ignore
      }
    }
  };

  const handleImportRom = async (node: FileNode, file: File) => {
    setRomPickerOpen(false);
    const ext = getExtension(node.name);
    const consoleId = inferConsoleFromExt(ext);
    const title = node.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || node.name;
    const id = `rom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    try {
      await putBlob(`rom:${id}`, file);
    } catch {
      onNotify?.('Could not cache ROM locally');
    }
    const entry: GameEntry = {
      id,
      title,
      consoleId,
      year: new Date(node.modifiedAt).getFullYear(),
      isBuiltin: false,
      fileName: node.name,
      fileSize: file.size,
      description: `${CONSOLE_BY_ID[consoleId].label} ROM (${ext.toUpperCase()})`,
      favorite: false,
    };
    setGames((prev) => [entry, ...prev]);
    onNotify?.(`Added "${title}" to ${CONSOLE_BY_ID[consoleId].shortLabel}`);
  };

  const handleAssignCoverArt = async (_node: FileNode, file: File) => {
    const targetId = artPickerGameId;
    setArtPickerGameId(null);
    if (!targetId) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setGames((prev) =>
          prev.map((g) => (g.id === targetId ? { ...g, coverDataUrl: reader.result as string } : g))
        );
        onNotify?.('Cover art updated');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveCustomRom = (game: GameEntry) => {
    if (game.isBuiltin) return;
    deleteBlob(`rom:${game.id}`);
    try {
      localStorage.removeItem(`${SAVESTATE_PREFIX}${game.id}`);
    } catch {
      // ignore
    }
    setGames((prev) => prev.filter((g) => g.id !== game.id));
    onNotify?.(`Removed ${game.title}`);
  };

  const aspectCls =
    options.aspect === '16:9'
      ? 'aspect-video'
      : options.aspect === '1:1'
        ? 'aspect-square'
        : options.aspect === 'fit'
          ? 'w-full h-full'
          : 'aspect-[4/3]';

  // Active Emulator Play View
  if (activeGame) {
    const meta = CONSOLE_BY_ID[activeGame.consoleId];
    return (
      <div className="h-full flex flex-col bg-[#0B0F17] text-white select-none overflow-hidden">
        {/* Compact Emulator Bar */}
        <div className="h-12 px-2.5 sm:px-4 bg-[#111827] border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={closeActiveGame}
              className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300"
              aria-label="Back to library"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="text-[13.5px] font-semibold truncate">{activeGame.title}</div>
              <div className="text-[10.5px] font-mono text-slate-400">
                {activeGame.isBuiltin
                  ? `${meta.shortLabel} · Score ${score}${activeGame.bestScore ? ` · Best ${activeGame.bestScore}` : ''}`
                  : `${meta.shortLabel} · ${activeGame.fileName || 'ROM'}${externalRomLoadedSize ? ` · ${formatBytes(externalRomLoadedSize)}` : ''}`}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {activeGame.isBuiltin && (
              <>
                <button
                  type="button"
                  onClick={handleSaveState}
                  title="Quick save state"
                  className="p-1.5 rounded-lg hover:bg-white/10 text-slate-200"
                >
                  <Save className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleLoadState}
                  title="Load saved state"
                  className="p-1.5 rounded-lg hover:bg-white/10 text-slate-200"
                >
                  <FolderPlus className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    resetFlagRef.current = true;
                    setPaused(false);
                    setGameOver(false);
                  }}
                  title="Restart"
                  className="p-1.5 rounded-lg hover:bg-white/10 text-slate-200"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setPaused((p) => !p)}
                  title={paused ? 'Resume' : 'Pause'}
                  className="p-1.5 rounded-lg hover:bg-white/10 text-slate-200"
                >
                  {paused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setOptions((o) => ({ ...o, muted: !o.muted }))}
              title={options.muted ? 'Unmute' : 'Mute'}
              className="p-1.5 rounded-lg hover:bg-white/10 text-slate-200"
            >
              {options.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setOptionsOpen((v) => !v)}
              title="Display & control options"
              className={`p-1.5 rounded-lg ${optionsOpen ? 'bg-blue-600 text-white' : 'hover:bg-white/10 text-slate-200'}`}
            >
              <Settings2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Viewport */}
        <div className="flex-1 min-h-0 relative flex items-center justify-center p-2 sm:p-4 bg-[#070A10]">
          <div
            className={`relative max-w-full max-h-full ${activeGame.isBuiltin ? aspectCls : 'w-full h-full'} bg-black rounded-lg overflow-hidden border border-slate-800 shadow-2xl flex items-center justify-center`}
            style={{ width: !activeGame.isBuiltin || options.aspect === 'fit' ? '100%' : 'min(100%, 640px)' }}
          >
            {activeGame.isBuiltin ? (
              <canvas
                ref={canvasRef}
                className="w-full h-full object-contain"
                style={{ imageRendering: options.pixelated ? 'pixelated' : 'auto' }}
              />
            ) : (
              <div className="relative w-full h-full bg-black">
                <iframe
                  ref={emuIframeRef}
                  key={`${activeGame.id}-${romRetryKey}`}
                  title={activeGame.title}
                  sandbox="allow-scripts allow-same-origin allow-pointer-lock allow-downloads allow-forms allow-modals"
                  allow="autoplay; fullscreen; gamepad"
                  srcDoc={emulatorSrcDoc}
                  className="w-full h-full border-0 bg-black"
                />
                {romStatus === 'error' && (
                  <div className="absolute inset-0 bg-[#070A10]/95 flex flex-col items-center justify-center p-6 text-center gap-3">
                    <div className="w-24 h-16 rounded-lg overflow-hidden border border-slate-700">
                      <CartridgeArt game={activeGame} />
                    </div>
                    <div className="text-[15px] font-semibold text-white">{activeGame.title}</div>
                    <p className="text-[12.5px] text-slate-300 max-w-md leading-relaxed">
                      {romError || 'Could not start the emulator core.'}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setRomStatus('loading');
                        setRomError(null);
                        setRomRetryKey((k) => k + 1);
                      }}
                      className="px-4 py-2 rounded-lg bg-[#1D6FD8] hover:bg-blue-700 text-white text-[13px] font-semibold"
                    >
                      Retry
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Optional CRT Scanlines Overlay */}
            {options.crtScanlines && (
              <div
                aria-hidden="true"
                className="absolute inset-0 pointer-events-none opacity-25"
                style={{
                  backgroundImage:
                    'repeating-linear-gradient(0deg, rgba(0,0,0,0.65) 0px, rgba(0,0,0,0.65) 1px, transparent 1px, transparent 3px)',
                }}
              />
            )}

            {paused && activeGame.isBuiltin && !gameOver && (
              <div className="absolute inset-0 bg-black/55 flex items-center justify-center">
                <div className="px-4 py-2 rounded-lg bg-slate-900 border border-slate-700 font-mono text-sm tracking-wider">
                  PAUSED
                </div>
              </div>
            )}

            {saveSlotMessage && (
              <div className="absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-slate-900/95 border border-slate-700 text-[12px] font-medium">
                {saveSlotMessage}
              </div>
            )}
          </div>

          {/* Options Drawer */}
          {optionsOpen && (
            <div className="absolute right-2 top-2 w-72 max-w-[92vw] bg-[#161B22] border border-slate-700 rounded-xl p-4 shadow-2xl space-y-3 z-20 text-[12.5px]">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-white">Emulator Options</span>
                <button
                  type="button"
                  onClick={() => setOptionsOpen(false)}
                  className="p-1 text-slate-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={options.crtScanlines}
                    onChange={(e) => setOptions((o) => ({ ...o, crtScanlines: e.target.checked }))}
                    className="accent-blue-500"
                  />
                  <span>CRT Scanlines</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={options.pixelated}
                    onChange={(e) => setOptions((o) => ({ ...o, pixelated: e.target.checked }))}
                    className="accent-blue-500"
                  />
                  <span>Sharp Pixels</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={options.showControls}
                    onChange={(e) => setOptions((o) => ({ ...o, showControls: e.target.checked }))}
                    className="accent-blue-500"
                  />
                  <span>Gamepad UI</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={options.turbo}
                    onChange={(e) => setOptions((o) => ({ ...o, turbo: e.target.checked }))}
                    className="accent-blue-500"
                  />
                  <span>Turbo Fire</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer col-span-2">
                  <input
                    type="checkbox"
                    checked={options.haptics}
                    onChange={(e) => setOptions((o) => ({ ...o, haptics: e.target.checked }))}
                    className="accent-blue-500"
                  />
                  <span>Haptic Feedback</span>
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-slate-400">Aspect Ratio</span>
                <select
                  value={options.aspect}
                  onChange={(e) => setOptions((o) => ({ ...o, aspect: e.target.value as AspectMode }))}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-white"
                >
                  <option value="4:3">4:3 Classic</option>
                  <option value="16:9">16:9 Wide</option>
                  <option value="1:1">1:1 Square</option>
                  <option value="fit">Fit Screen</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-slate-400">Emulation Speed ({options.speed.toFixed(1)}×)</span>
                <input
                  type="range"
                  min={0.5}
                  max={2}
                  step={0.25}
                  value={options.speed}
                  onChange={(e) => setOptions((o) => ({ ...o, speed: Number(e.target.value) }))}
                  className="w-full accent-blue-500"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-slate-400">
                  Control Opacity ({Math.round(options.controlOpacity * 100)}%)
                </span>
                <input
                  type="range"
                  min={0.3}
                  max={1}
                  step={0.05}
                  value={options.controlOpacity}
                  onChange={(e) =>
                    setOptions((o) => ({ ...o, controlOpacity: Number(e.target.value) }))
                  }
                  className="w-full accent-blue-500"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-slate-400">
                  Control Size ({Math.round(options.controlScale * 100)}%)
                </span>
                <input
                  type="range"
                  min={0.8}
                  max={1.25}
                  step={0.05}
                  value={options.controlScale}
                  onChange={(e) =>
                    setOptions((o) => ({ ...o, controlScale: Number(e.target.value) }))
                  }
                  className="w-full accent-blue-500"
                />
              </label>

              <div className="pt-2 border-t border-slate-800 text-[11px] text-slate-400 font-mono">
                Keys: Arrows/WASD · Z/Space = A · X = B · Enter = Start · P = Pause · R = Reset
              </div>
            </div>
          )}
        </div>

        {/* Virtual On-Screen Retro Controller (built-in games; EmulatorJS includes its own touch gamepad & controls) */}
        {activeGame.isBuiltin && options.showControls && (
          <div
            className="shrink-0 bg-[#101521] border-t border-slate-800 px-4 pt-3 pb-[calc(0.85rem+var(--safe-bottom))] flex flex-col gap-2"
            style={{ opacity: options.controlOpacity }}
          >
            {/* L / R Shoulders */}
            <div className="flex items-center justify-between max-w-xl w-full mx-auto">
              <button
                type="button"
                onPointerDown={() => setBtn('l', true)}
                onPointerUp={() => setBtn('l', false)}
                onPointerLeave={() => setBtn('l', false)}
                className="px-5 py-1 rounded-full bg-slate-800 active:bg-slate-600 text-[11px] font-mono font-bold text-slate-300 border border-slate-700"
              >
                L
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  onPointerDown={() => setBtn('select', true)}
                  onPointerUp={() => setBtn('select', false)}
                  onPointerLeave={() => setBtn('select', false)}
                  className="px-3 py-1 rounded-full bg-slate-800 active:bg-slate-600 text-[10px] font-mono text-slate-300 border border-slate-700"
                >
                  SEL
                </button>
                <button
                  type="button"
                  onPointerDown={() => setBtn('start', true)}
                  onPointerUp={() => setBtn('start', false)}
                  onPointerLeave={() => setBtn('start', false)}
                  className="px-3 py-1 rounded-full bg-slate-800 active:bg-slate-600 text-[10px] font-mono text-slate-300 border border-slate-700"
                >
                  START
                </button>
              </div>
              <button
                type="button"
                onPointerDown={() => setBtn('r', true)}
                onPointerUp={() => setBtn('r', false)}
                onPointerLeave={() => setBtn('r', false)}
                className="px-5 py-1 rounded-full bg-slate-800 active:bg-slate-600 text-[11px] font-mono font-bold text-slate-300 border border-slate-700"
              >
                R
              </button>
            </div>

            <div
              className="flex items-center justify-between max-w-xl w-full mx-auto py-1"
              style={{ transform: `scale(${options.controlScale})`, transformOrigin: 'center bottom' }}
            >
              {/* D-Pad */}
              <div className="grid grid-cols-3 grid-rows-3 gap-1 w-28 h-28 touch-none">
                <div />
                <button
                  type="button"
                  aria-label="Up"
                  onPointerDown={() => setBtn('up', true)}
                  onPointerUp={() => setBtn('up', false)}
                  onPointerLeave={() => setBtn('up', false)}
                  className="rounded-lg bg-slate-800 active:bg-blue-600 border border-slate-700 text-slate-200 font-bold"
                >
                  ▲
                </button>
                <div />
                <button
                  type="button"
                  aria-label="Left"
                  onPointerDown={() => setBtn('left', true)}
                  onPointerUp={() => setBtn('left', false)}
                  onPointerLeave={() => setBtn('left', false)}
                  className="rounded-lg bg-slate-800 active:bg-blue-600 border border-slate-700 text-slate-200 font-bold"
                >
                  ◀
                </button>
                <div className="rounded-md bg-slate-900 border border-slate-800" />
                <button
                  type="button"
                  aria-label="Right"
                  onPointerDown={() => setBtn('right', true)}
                  onPointerUp={() => setBtn('right', false)}
                  onPointerLeave={() => setBtn('right', false)}
                  className="rounded-lg bg-slate-800 active:bg-blue-600 border border-slate-700 text-slate-200 font-bold"
                >
                  ▶
                </button>
                <div />
                <button
                  type="button"
                  aria-label="Down"
                  onPointerDown={() => setBtn('down', true)}
                  onPointerUp={() => setBtn('down', false)}
                  onPointerLeave={() => setBtn('down', false)}
                  className="rounded-lg bg-slate-800 active:bg-blue-600 border border-slate-700 text-slate-200 font-bold"
                >
                  ▼
                </button>
                <div />
              </div>

              {/* Action Buttons (ABXY diamond) */}
              <div className="grid grid-cols-3 grid-rows-3 gap-1 w-28 h-28 touch-none">
                <div />
                <button
                  type="button"
                  onPointerDown={() => setBtn('x', true)}
                  onPointerUp={() => setBtn('x', false)}
                  onPointerLeave={() => setBtn('x', false)}
                  className="rounded-full bg-indigo-600 active:bg-indigo-400 text-white font-bold text-xs shadow"
                >
                  X
                </button>
                <div />
                <button
                  type="button"
                  onPointerDown={() => setBtn('y', true)}
                  onPointerUp={() => setBtn('y', false)}
                  onPointerLeave={() => setBtn('y', false)}
                  className="rounded-full bg-emerald-600 active:bg-emerald-400 text-white font-bold text-xs shadow"
                >
                  Y
                </button>
                <div />
                <button
                  type="button"
                  onPointerDown={() => setBtn('a', true)}
                  onPointerUp={() => setBtn('a', false)}
                  onPointerLeave={() => setBtn('a', false)}
                  className="rounded-full bg-rose-600 active:bg-rose-400 text-white font-bold text-xs shadow"
                >
                  A
                </button>
                <div />
                <button
                  type="button"
                  onPointerDown={() => setBtn('b', true)}
                  onPointerUp={() => setBtn('b', false)}
                  onPointerLeave={() => setBtn('b', false)}
                  className="rounded-full bg-amber-500 active:bg-amber-300 text-slate-900 font-bold text-xs shadow"
                >
                  B
                </button>
                <div />
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Library View
  return (
    <div className="max-w-[1040px] mx-auto px-3 sm:px-5 py-4 space-y-4 pb-10">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
            <Gamepad2 className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-display text-[18px] font-semibold text-slate-900 dark:text-white leading-tight">
              Retro Games
            </h1>
            <p className="text-[12px] text-slate-500 dark:text-slate-400">
              {filteredGames.length} {filteredGames.length === 1 ? 'title' : 'titles'} · Sorted by {sortMode}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setRomPickerOpen(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1D6FD8] hover:bg-blue-700 text-white text-[13px] font-semibold"
        >
          <Upload className="w-4 h-4" />
          <span>Add ROM</span>
        </button>
      </div>

      {/* Console Filter Bar */}
      <div className="flex items-center gap-1.5 overflow-x-auto explorer-scroll pb-1">
        <button
          type="button"
          onClick={() => setSelectedConsole('all')}
          className={`px-3 py-1.5 rounded-lg text-[12.5px] font-medium shrink-0 transition-colors ${
            selectedConsole === 'all'
              ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
              : 'bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
          }`}
        >
          All ({games.length})
        </button>
        {CONSOLES.map((c) => {
          const count = games.filter((g) => g.consoleId === c.id).length;
          const active = selectedConsole === c.id;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => setSelectedConsole(c.id)}
              className={`px-3 py-1.5 rounded-lg text-[12.5px] font-medium shrink-0 transition-colors ${
                active
                  ? 'text-white'
                  : 'bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
              style={active ? { backgroundColor: c.accent } : undefined}
            >
              {c.shortLabel}
              {count > 0 ? ` (${count})` : ''}
            </button>
          );
        })}
      </div>

      {/* Search & Sort Controls */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter games or consoles…"
            className="w-full h-9 pl-9 pr-3 rounded-lg bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 text-[13px] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
        <div className="flex items-center gap-1.5 bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 h-9">
          <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
          <select
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as SortMode)}
            aria-label="Sort games"
            className="bg-transparent text-[12.5px] font-medium text-slate-700 dark:text-slate-200 focus:outline-none"
          >
            <option value="title">Title (A–Z)</option>
            <option value="console">Console</option>
            <option value="year">Year</option>
            <option value="recent">Recently Played</option>
            <option value="favorite">Favorites</option>
          </select>
        </div>
      </div>

      {/* Box Art Grid */}
      {filteredGames.length === 0 ? (
        <div className="p-10 text-center bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-2xl text-sm text-slate-500 dark:text-slate-400">
          No games found for this console filter. Tap &ldquo;Add ROM&rdquo; to pick one from your storage.
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 sm:gap-4">
          {filteredGames.map((game) => {
            const meta = CONSOLE_BY_ID[game.consoleId];
            return (
              <div
                key={game.id}
                className="group bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col hover:border-blue-400/70 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => launchGame(game)}
                  className="relative aspect-[3/2] w-full overflow-hidden bg-slate-900 focus:outline-none"
                >
                  <CartridgeArt game={game} />
                  <div className="absolute inset-0 bg-black/0 group-hover:bg-black/30 transition-colors flex items-center justify-center">
                    <div className="w-10 h-10 rounded-full bg-white/90 text-slate-900 flex items-center justify-center opacity-0 group-hover:opacity-100 scale-90 group-hover:scale-100 transition-all shadow-lg">
                      <Play className="w-4 h-4 fill-current ml-0.5" />
                    </div>
                  </div>
                </button>
                <div className="p-3 flex-1 flex flex-col gap-1">
                  <div className="flex items-start justify-between gap-1.5">
                    <button
                      type="button"
                      onClick={() => launchGame(game)}
                      className="text-left font-display text-[13.5px] font-semibold text-slate-900 dark:text-white leading-snug line-clamp-1 hover:text-blue-600 dark:hover:text-blue-400"
                    >
                      {game.title}
                    </button>
                    <button
                      type="button"
                      aria-label={game.favorite ? 'Remove favorite' : 'Favorite game'}
                      onClick={() =>
                        setGames((prev) =>
                          prev.map((g) => (g.id === game.id ? { ...g, favorite: !g.favorite } : g))
                        )
                      }
                      className="p-0.5 shrink-0 text-slate-300 hover:text-amber-400"
                    >
                      <Star
                        className={`w-4 h-4 ${game.favorite ? 'fill-amber-400 text-amber-400' : ''}`}
                      />
                    </button>
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 flex items-center justify-between gap-1">
                    <span style={{ color: meta.accent }} className="font-semibold">
                      {meta.shortLabel}
                    </span>
                    <span>{game.bestScore ? `Best ${game.bestScore}` : game.year}</span>
                  </div>
                  <div className="mt-auto pt-2 flex items-center justify-between gap-1 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => setArtPickerGameId(game.id)}
                      className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400"
                    >
                      <ImageIcon className="w-3.5 h-3.5" />
                      <span>Art</span>
                    </button>
                    {!game.isBuiltin && (
                      <button
                        type="button"
                        onClick={() => handleRemoveCustomRom(game)}
                        aria-label={`Remove ${game.title}`}
                        className="p-1 text-slate-400 hover:text-red-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* In-App File Picker for ROMs */}
      <InAppFilePickerModal
        open={romPickerOpen}
        title="Add ROM from Storage"
        nodes={nodes}
        nodesById={nodesById}
        volumes={volumes}
        acceptExtensions={Array.from(ROM_EXTENSIONS)}
        onLoadFolder={onLoadFolder}
        onSelect={handleImportRom}
        onClose={() => setRomPickerOpen(false)}
        onNotify={onNotify}
      />

      {/* In-App File Picker for Custom Cover Art */}
      <InAppFilePickerModal
        open={artPickerGameId !== null}
        title="Choose Cover Art Image"
        nodes={nodes}
        nodesById={nodesById}
        volumes={volumes}
        acceptCategory="images"
        onLoadFolder={onLoadFolder}
        onSelect={handleAssignCoverArt}
        onClose={() => setArtPickerGameId(null)}
        onNotify={onNotify}
      />
    </div>
  );
};
