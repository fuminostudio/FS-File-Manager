import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ExternalLink,
  Info,
  ListMusic,
  Music,
  Pause,
  Play,
  Repeat,
  Repeat1,
  RotateCcw,
  RotateCw,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { FileNode } from '../types/fs';
import { formatBytes, getExtension } from '../utils/format';
import { openNativeFileExternally } from '../utils/nativeFs';

interface MusicPlayerProps {
  node: FileNode;
  previewUrl: string | null;
  playlist: FileNode[];
  onSelectNode: (node: FileNode) => void;
  onClose: () => void;
  onOpenProperties: (node: FileNode) => void;
}

const SPEEDS = [0.75, 1, 1.25, 1.5, 2];

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function stripExt(filename: string): string {
  const dot = filename.lastIndexOf('.');
  return dot > 0 ? filename.slice(0, dot) : filename;
}

export const MusicPlayer: React.FC<MusicPlayerProps> = ({
  node,
  previewUrl,
  playlist,
  onSelectNode,
  onClose,
  onOpenProperties,
}) => {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [shuffle, setShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<'off' | 'all' | 'one'>('off');
  const [speedIdx, setSpeedIdx] = useState(1); // 1x
  const [queueOpen, setQueueOpen] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);

  const tracks = useMemo(() => (playlist.length > 0 ? playlist : [node]), [playlist, node]);
  const currentIdx = Math.max(0, tracks.findIndex((t) => t.id === node.id));
  const rawExt = getExtension(node.name).toUpperCase() || 'AUDIO';
  const speed = SPEEDS[speedIdx];

  useEffect(() => {
    setCurrentTime(0);
    setDuration(0);
    setAudioError(null);
    setPlaying(false);
  }, [node.id, previewUrl]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = speed;
    }
  }, [speed, previewUrl]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.muted = muted;
      audioRef.current.volume = muted ? 0 : volume;
    }
  }, [muted, volume, previewUrl]);

  const pickNextTrack = () => {
    if (tracks.length <= 1) return null;
    if (shuffle) {
      const candidates = tracks.filter((t) => t.id !== node.id);
      return candidates[Math.floor(Math.random() * candidates.length)];
    }
    if (currentIdx + 1 < tracks.length) return tracks[currentIdx + 1];
    if (repeatMode === 'all') return tracks[0];
    return null;
  };

  const handleNext = () => {
    if (tracks.length <= 1) return;
    if (shuffle) {
      const candidates = tracks.filter((t) => t.id !== node.id);
      onSelectNode(candidates[Math.floor(Math.random() * candidates.length)]);
      return;
    }
    onSelectNode(tracks[(currentIdx + 1) % tracks.length]);
  };

  const handlePrev = () => {
    if (audioRef.current && audioRef.current.currentTime > 3) {
      audioRef.current.currentTime = 0;
      setCurrentTime(0);
      return;
    }
    if (tracks.length <= 1) return;
    onSelectNode(tracks[(currentIdx - 1 + tracks.length) % tracks.length]);
  };

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el || !previewUrl) return;
    if (el.paused) {
      el.play().catch(() => {});
    } else {
      el.pause();
    }
  };

  const seekBy = (delta: number) => {
    const el = audioRef.current;
    if (!el) return;
    const next = Math.max(0, Math.min(el.duration || duration || 0, el.currentTime + delta));
    el.currentTime = next;
    setCurrentTime(next);
  };

  const cycleRepeat = () => {
    setRepeatMode((m) => (m === 'off' ? 'all' : m === 'all' ? 'one' : 'off'));
  };

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT') return;
      if (e.key === ' ') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowRight') {
        seekBy(5);
      } else if (e.key === 'ArrowLeft') {
        seekBy(-5);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-gradient-to-b from-[#EFF4FB] via-white to-[#F4F6FA] dark:from-[#0E1726] dark:via-[#0E1117] dark:to-[#0A0F18] text-slate-900 dark:text-white overflow-hidden select-none">
      {previewUrl && (
        <audio
          ref={audioRef}
          key={previewUrl}
          src={previewUrl}
          autoPlay
          preload="metadata"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onLoadedMetadata={(e) => {
            const el = e.currentTarget;
            setDuration(el.duration || 0);
            el.playbackRate = speed;
          }}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onEnded={() => {
            if (repeatMode === 'one' && audioRef.current) {
              audioRef.current.currentTime = 0;
              audioRef.current.play().catch(() => {});
              return;
            }
            const next = pickNextTrack();
            if (next) {
              onSelectNode(next);
            } else {
              setPlaying(false);
            }
          }}
          onError={() => {
            setAudioError('This audio format cannot be played inline.');
            setPlaying(false);
          }}
        />
      )}

      {/* Top Header */}
      <header className="pt-safe shrink-0">
        <div className="h-14 px-2 sm:px-5 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close music player"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-slate-700 dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-white/10"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <div className="text-center min-w-0">
            <div className="text-[12.5px] font-semibold text-slate-700 dark:text-slate-200">
              Now Playing
            </div>
            <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              Track {currentIdx + 1} of {tracks.length}
            </div>
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setQueueOpen((o) => !o)}
              title="Playlist queue"
              aria-label="Playlist queue"
              className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full transition-colors ${
                queueOpen
                  ? 'bg-[#1D6FD8] text-white'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-white/10'
              }`}
            >
              <ListMusic className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => onOpenProperties(node)}
              title="Audio properties"
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full text-slate-700 dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-white/10"
            >
              <Info className="w-[18px] h-[18px]" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <div className="flex-1 min-h-0 flex flex-col items-center justify-between px-5 sm:px-8 py-4 sm:py-6 max-w-lg w-full mx-auto pb-safe">
        {/* Album Art / Spinning Disc */}
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center w-full gap-5">
          <div className="relative w-52 h-52 sm:w-64 sm:h-64 flex items-center justify-center">
            <div
              className={`w-full h-full rounded-full bg-gradient-to-br from-[#1D6FD8] via-[#4F46E5] to-[#7C3AED] shadow-2xl shadow-blue-900/20 dark:shadow-black/50 flex items-center justify-center transition-transform duration-500 ${
                playing ? 'animate-[spin_14s_linear_infinite] motion-reduce:animate-none' : ''
              }`}
            >
              {/* Subtle vinyl groove rings */}
              <div className="w-[82%] h-[82%] rounded-full border border-white/15 flex items-center justify-center">
                <div className="w-[74%] h-[74%] rounded-full border border-white/15 flex items-center justify-center">
                  <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-full bg-white/15 backdrop-blur-sm border border-white/25 flex items-center justify-center">
                    <Music className="w-10 h-10 sm:w-12 sm:h-12 text-white" />
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Animated Level Bars */}
          <div className="h-5 flex items-end gap-1" aria-hidden="true">
            {[0.45, 0.9, 0.6, 1, 0.7, 0.85, 0.5, 0.95, 0.4].map((h, i) => (
              <span
                key={i}
                style={{
                  height: playing ? `${Math.round(h * 18)}px` : '4px',
                  transitionDelay: `${i * 35}ms`,
                }}
                className={`w-1 rounded-full bg-[#1D6FD8] dark:bg-blue-400 transition-all duration-300 ${
                  playing ? 'animate-pulse motion-reduce:animate-none' : 'opacity-40'
                }`}
              />
            ))}
          </div>

          {/* Track Title & Details */}
          <div className="text-center w-full px-2">
            <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white truncate">
              {stripExt(node.name)}
            </h1>
            <p className="mt-1 text-[12.5px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
              {rawExt} · {formatBytes(node.size)}
              {node.durationLabel ? ` · ${node.durationLabel}` : ''}
            </p>
            {(audioError || !previewUrl) && (
              <div className="mt-3 flex flex-col items-center gap-2">
                <p className="text-[12.5px] text-amber-600 dark:text-amber-400">
                  {audioError || 'Audio stream unavailable for this file.'}
                </p>
                {node.nativePath && (
                  <button
                    type="button"
                    onClick={() => openNativeFileExternally(node.nativePath!, node.mimeType)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1D6FD8] text-white text-[12.5px] font-semibold"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open in Music App</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Scrubber + Controls */}
        <div className="w-full space-y-5 pt-4 shrink-0">
          {/* Progress Bar */}
          <div className="space-y-1.5">
            <div className="relative h-7 flex items-center">
              <div className="absolute inset-x-0 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden pointer-events-none">
                <div
                  className="h-full rounded-full bg-[#1D6FD8] dark:bg-blue-400"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <input
                type="range"
                min={0}
                max={duration || 0}
                step={0.1}
                value={currentTime}
                aria-label="Seek audio"
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (audioRef.current) audioRef.current.currentTime = val;
                  setCurrentTime(val);
                }}
                className="relative w-full h-7 opacity-0 cursor-pointer z-10"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-4 h-4 rounded-full bg-[#1D6FD8] dark:bg-blue-400 shadow ring-2 ring-white dark:ring-[#0E1117]"
                style={{ left: `${progressPct}%` }}
              />
            </div>
            <div className="flex justify-between text-[11.5px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              <span>{formatTime(currentTime)}</span>
              <span>{formatTime(duration)}</span>
            </div>
          </div>

          {/* Primary Transport Buttons */}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShuffle((s) => !s)}
              aria-label="Toggle shuffle"
              className={`min-w-[42px] min-h-[42px] flex items-center justify-center rounded-full transition-colors ${
                shuffle
                  ? 'text-[#1D6FD8] dark:text-blue-400 bg-blue-50 dark:bg-blue-500/15'
                  : 'text-slate-500 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-white/10'
              }`}
            >
              <Shuffle className="w-[18px] h-[18px]" />
            </button>

            <div className="flex items-center gap-2 sm:gap-3">
              <button
                type="button"
                onClick={handlePrev}
                aria-label="Previous track"
                className="min-w-[46px] min-h-[46px] flex items-center justify-center rounded-full text-slate-800 dark:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-white/10"
              >
                <SkipBack className="w-6 h-6 fill-current" />
              </button>
              <button
                type="button"
                onClick={() => seekBy(-10)}
                aria-label="Rewind 10 seconds"
                className="min-w-[42px] min-h-[42px] flex flex-col items-center justify-center rounded-full text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/10"
              >
                <RotateCcw className="w-[18px] h-[18px]" />
              </button>
              <button
                type="button"
                disabled={!previewUrl}
                onClick={togglePlay}
                aria-label={playing ? 'Pause' : 'Play'}
                className="w-16 h-16 rounded-full bg-[#1D6FD8] hover:bg-blue-700 text-white shadow-lg shadow-blue-600/25 flex items-center justify-center active:scale-95 transition-transform disabled:opacity-40"
              >
                {playing ? (
                  <Pause className="w-7 h-7 fill-white" />
                ) : (
                  <Play className="w-7 h-7 fill-white ml-0.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => seekBy(10)}
                aria-label="Forward 10 seconds"
                className="min-w-[42px] min-h-[42px] flex flex-col items-center justify-center rounded-full text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/10"
              >
                <RotateCw className="w-[18px] h-[18px]" />
              </button>
              <button
                type="button"
                disabled={tracks.length <= 1}
                onClick={handleNext}
                aria-label="Next track"
                className="min-w-[46px] min-h-[46px] flex items-center justify-center rounded-full text-slate-800 dark:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-white/10 disabled:opacity-35"
              >
                <SkipForward className="w-6 h-6 fill-current" />
              </button>
            </div>

            <button
              type="button"
              onClick={cycleRepeat}
              aria-label={`Repeat mode: ${repeatMode}`}
              className={`min-w-[42px] min-h-[42px] flex items-center justify-center rounded-full transition-colors ${
                repeatMode !== 'off'
                  ? 'text-[#1D6FD8] dark:text-blue-400 bg-blue-50 dark:bg-blue-500/15'
                  : 'text-slate-500 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-white/10'
              }`}
            >
              {repeatMode === 'one' ? (
                <Repeat1 className="w-[18px] h-[18px]" />
              ) : (
                <Repeat className="w-[18px] h-[18px]" />
              )}
            </button>
          </div>

          {/* Volume + Speed Bar */}
          <div className="flex items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2 flex-1 max-w-[190px]">
              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                aria-label={muted ? 'Unmute' : 'Mute'}
                className="p-2 rounded-full text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-white/10"
              >
                {muted || volume === 0 ? (
                  <VolumeX className="w-4 h-4" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={muted ? 0 : volume}
                aria-label="Volume"
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setVolume(next);
                  if (next > 0 && muted) setMuted(false);
                }}
                className="flex-1 accent-[#1D6FD8] cursor-pointer"
              />
            </div>

            <button
              type="button"
              onClick={() => setSpeedIdx((i) => (i + 1) % SPEEDS.length)}
              className="px-3 py-1.5 rounded-lg bg-slate-200/70 dark:bg-slate-800 text-[12px] font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-300/70 dark:hover:bg-slate-700"
            >
              {speed}x
            </button>
          </div>
        </div>
      </div>

      {/* Collapsible Playlist Queue Drawer */}
      {queueOpen && (
        <div
          className="fixed inset-0 z-20 flex items-end justify-center bg-black/45 backdrop-blur-[1px]"
          onClick={() => setQueueOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[62vh] bg-white dark:bg-[#161B22] rounded-t-3xl border-t border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden pb-safe"
          >
            <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="font-display text-[15px] font-semibold text-slate-900 dark:text-white">
                  Up Next
                </h3>
                <p className="text-[11.5px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {tracks.length} audio {tracks.length === 1 ? 'file' : 'files'} in folder
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQueueOpen(false)}
                aria-label="Close queue"
                className="p-2 rounded-full text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto explorer-scroll divide-y divide-slate-100 dark:divide-slate-800/70">
              {tracks.map((track, idx) => {
                const isCurrent = track.id === node.id;
                return (
                  <button
                    key={track.id}
                    type="button"
                    onClick={() => {
                      onSelectNode(track);
                      setQueueOpen(false);
                    }}
                    className={`w-full px-5 py-3 flex items-center gap-3 text-left transition-colors ${
                      isCurrent
                        ? 'bg-blue-50/80 dark:bg-blue-500/15'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <span
                      className={`w-6 text-center text-[12px] font-mono tabular-nums shrink-0 ${
                        isCurrent
                          ? 'text-[#1D6FD8] dark:text-blue-400 font-bold'
                          : 'text-slate-400'
                      }`}
                    >
                      {isCurrent && playing ? '▶' : idx + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div
                        className={`text-[13.5px] font-medium truncate ${
                          isCurrent
                            ? 'text-[#1D6FD8] dark:text-blue-300'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {track.name}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-400">
                        {formatBytes(track.size)}
                        {track.durationLabel ? ` · ${track.durationLabel}` : ''}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
