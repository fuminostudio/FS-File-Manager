import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Info,
  Maximize2,
  Minimize2,
  Pause,
  PictureInPicture2,
  Play,
  Repeat,
  RotateCcw,
  RotateCw,
  Scaling,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { FileNode } from '../types/fs';
import { formatBytes, getExtension } from '../utils/format';
import { openNativeFileExternally, setNativeImmersiveFullscreen } from '../utils/nativeFs';

interface VideoPlayerProps {
  node: FileNode;
  previewUrl: string | null;
  playlist: FileNode[];
  onSelectNode: (node: FileNode) => void;
  onClose: () => void;
  onOpenProperties: (node: FileNode) => void;
}

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const VideoPlayer: React.FC<VideoPlayerProps> = ({
  node,
  previewUrl,
  playlist,
  onSelectNode,
  onClose,
  onOpenProperties,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hideTimerRef = useRef<number | null>(null);
  const tapTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{ time: number; side: 'left' | 'right' | 'center' }>({
    time: 0,
    side: 'center',
  });

  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [speedIdx, setSpeedIdx] = useState(2); // 1x
  const [loop, setLoop] = useState(false);
  const [fitMode, setFitMode] = useState<'contain' | 'cover'>('contain');
  const [fullscreen, setFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [seeking, setSeeking] = useState(false);
  const [skipFeedback, setSkipFeedback] = useState<{ dir: 'back' | 'fwd'; seq: number } | null>(
    null
  );
  const [videoError, setVideoError] = useState<string | null>(null);
  const [pipSupported, setPipSupported] = useState(false);

  const currentIdx = playlist.findIndex((item) => item.id === node.id);
  const hasPrev = currentIdx > 0;
  const hasNext = currentIdx >= 0 && currentIdx < playlist.length - 1;
  const speed = SPEEDS[speedIdx];
  const rawExt = getExtension(node.name);

  useEffect(() => {
    setPipSupported(
      typeof document !== 'undefined' &&
        'pictureInPictureEnabled' in document &&
        Boolean((document as Document & { pictureInPictureEnabled?: boolean }).pictureInPictureEnabled)
    );
  }, []);

  const scheduleAutoHide = useCallback(() => {
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused) {
        setControlsVisible(false);
      }
    }, 3200);
  }, []);

  useEffect(() => {
    setCurrentTime(0);
    setDuration(0);
    setBufferedEnd(0);
    setVideoError(null);
    setControlsVisible(true);
    setPlaying(false);
  }, [node.id, previewUrl]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = speed;
    }
  }, [speed, previewUrl]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.loop = loop;
    }
  }, [loop, previewUrl]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.muted = muted;
      videoRef.current.volume = muted ? 0 : volume;
    }
  }, [muted, volume, previewUrl]);

  useEffect(() => {
    const onFsChange = () => {
      const active = Boolean(document.fullscreenElement);
      setFullscreen(active);
      setNativeImmersiveFullscreen(active);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
      if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
      setNativeImmersiveFullscreen(false);
    };
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT') return;
      if (e.key === ' ' || e.key.toLowerCase() === 'k') {
        e.preventDefault();
        togglePlay();
      } else if (e.key.toLowerCase() === 'm') {
        setMuted((m) => !m);
      } else if (e.key.toLowerCase() === 'f') {
        toggleFullscreen();
      } else if (e.key.toLowerCase() === 'j') {
        seekBy(-10);
      } else if (e.key.toLowerCase() === 'l') {
        seekBy(10);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const togglePlay = () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      el.play().catch(() => {});
      setControlsVisible(true);
      scheduleAutoHide();
    } else {
      el.pause();
      setControlsVisible(true);
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    }
  };

  const seekBy = (delta: number) => {
    const el = videoRef.current;
    if (!el) return;
    const target = Math.max(0, Math.min(el.duration || duration || 0, el.currentTime + delta));
    el.currentTime = target;
    setCurrentTime(target);
    setSkipFeedback({ dir: delta < 0 ? 'back' : 'fwd', seq: Date.now() });
    window.setTimeout(() => {
      setSkipFeedback((prev) => (prev && Date.now() - prev.seq >= 550 ? null : prev));
    }, 600);
    setControlsVisible(true);
    scheduleAutoHide();
  };

  const handleSurfaceClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const xRatio = (e.clientX - rect.left) / Math.max(1, rect.width);
    const side: 'left' | 'right' | 'center' =
      xRatio < 0.32 ? 'left' : xRatio > 0.68 ? 'right' : 'center';
    const now = Date.now();
    const prev = lastTapRef.current;

    if (now - prev.time < 280 && prev.side === side && side !== 'center') {
      if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
      lastTapRef.current = { time: 0, side: 'center' };
      seekBy(side === 'left' ? -10 : 10);
      return;
    }

    lastTapRef.current = { time: now, side };
    if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
    tapTimerRef.current = window.setTimeout(() => {
      setControlsVisible((v) => {
        const next = !v;
        if (next && videoRef.current && !videoRef.current.paused) {
          scheduleAutoHide();
        }
        return next;
      });
    }, 220);
  };

  const toggleFullscreen = () => {
    const next = !fullscreen;
    setFullscreen(next);
    setNativeImmersiveFullscreen(next);
    if (next) {
      containerRef.current?.requestFullscreen?.().catch(() => {});
    } else if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    }
    setControlsVisible(true);
    scheduleAutoHide();
  };

  const togglePip = async () => {
    const el = videoRef.current;
    if (!el || !pipSupported) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await el.requestPictureInPicture();
      }
    } catch {
      // ignore unsupported PiP error
    }
  };

  const handleSeekInput = (value: number) => {
    const el = videoRef.current;
    if (!el) return;
    el.currentTime = value;
    setCurrentTime(value);
  };

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const bufferedPct = duration > 0 ? Math.min(100, (bufferedEnd / duration) * 100) : 0;

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-50 bg-black text-white flex flex-col overflow-hidden select-none"
      onMouseMove={() => {
        if (!controlsVisible) {
          setControlsVisible(true);
        }
        if (playing) scheduleAutoHide();
      }}
    >
      {/* Video Surface */}
      <div
        onClick={handleSurfaceClick}
        className="relative flex-1 min-h-0 flex items-center justify-center bg-black cursor-pointer"
      >
        {previewUrl && !videoError ? (
          <video
            ref={videoRef}
            key={previewUrl}
            src={previewUrl}
            autoPlay
            playsInline
            preload="metadata"
            className={`w-full h-full ${fitMode === 'cover' ? 'object-cover' : 'object-contain'} bg-black`}
            onPlay={() => {
              setPlaying(true);
              scheduleAutoHide();
            }}
            onPause={() => {
              setPlaying(false);
              setControlsVisible(true);
              if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
            }}
            onEnded={() => {
              setPlaying(false);
              setControlsVisible(true);
              if (!loop && hasNext) {
                onSelectNode(playlist[currentIdx + 1]);
              }
            }}
            onLoadedMetadata={(e) => {
              const el = e.currentTarget;
              setDuration(el.duration || 0);
              el.playbackRate = speed;
              el.loop = loop;
            }}
            onTimeUpdate={(e) => {
              const el = e.currentTarget;
              if (!seeking) setCurrentTime(el.currentTime);
              if (el.buffered.length > 0) {
                setBufferedEnd(el.buffered.end(el.buffered.length - 1));
              }
            }}
            onError={() => {
              setVideoError('This video codec cannot be decoded inline.');
              setControlsVisible(true);
            }}
          />
        ) : (
          <div
            onClick={(e) => e.stopPropagation()}
            className="text-center p-8 max-w-sm"
          >
            <div className="w-16 h-16 rounded-2xl bg-rose-500/20 text-rose-400 flex items-center justify-center mx-auto mb-4">
              <span className="font-mono text-sm font-semibold uppercase">{rawExt || 'VIDEO'}</span>
            </div>
            <h3 className="font-display text-lg font-semibold text-white truncate">
              {node.name}
            </h3>
            <p className="mt-1 text-sm text-white/60 font-mono tabular-nums">
              {formatBytes(node.size)}
              {node.dimensions ? ` · ${node.dimensions}` : ''}
              {node.durationLabel ? ` · ${node.durationLabel}` : ''}
            </p>
            <p className="mt-3 text-[13px] text-white/70">
              {videoError || 'Video preview is unavailable for this entry.'}
            </p>
            {node.nativePath && (
              <button
                type="button"
                onClick={() => openNativeFileExternally(node.nativePath!, node.mimeType)}
                className="mt-5 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold bg-[#1D6FD8] text-white hover:bg-blue-700"
              >
                <ExternalLink className="w-4 h-4" />
                <span>Open in External Player</span>
              </button>
            )}
          </div>
        )}

        {/* Double-tap ±10s Ripple Badge */}
        {skipFeedback && (
          <div
            key={skipFeedback.seq}
            className={`pointer-events-none absolute top-1/2 -translate-y-1/2 ${
              skipFeedback.dir === 'back' ? 'left-10 sm:left-20' : 'right-10 sm:right-20'
            } flex flex-col items-center justify-center w-20 h-20 rounded-full bg-black/65 backdrop-blur-xs text-white animate-pulse`}
          >
            {skipFeedback.dir === 'back' ? (
              <RotateCcw className="w-6 h-6" />
            ) : (
              <RotateCw className="w-6 h-6" />
            )}
            <span className="mt-1 text-[11px] font-mono font-semibold">
              {skipFeedback.dir === 'back' ? '-10s' : '+10s'}
            </span>
          </div>
        )}
      </div>

      {/* Top Overlay Header */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`absolute top-0 inset-x-0 pt-safe bg-gradient-to-b from-black/80 via-black/45 to-transparent transition-opacity duration-200 ${
          controlsVisible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="h-14 px-2 sm:px-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={onClose}
              aria-label="Close video player"
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full text-white hover:bg-white/15 shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h2 className="font-display text-[15px] font-semibold truncate leading-tight">
                {node.name}
              </h2>
              <p className="text-[11px] font-mono tabular-nums text-white/70 truncate">
                {formatBytes(node.size)}
                {playlist.length > 1 && currentIdx >= 0
                  ? ` · ${currentIdx + 1} / ${playlist.length}`
                  : ''}
                {node.dimensions ? ` · ${node.dimensions}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setFitMode((m) => (m === 'contain' ? 'cover' : 'contain'))}
              title={fitMode === 'contain' ? 'Fill screen' : 'Fit video'}
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full text-white/90 hover:bg-white/15"
            >
              <Scaling className="w-[18px] h-[18px]" />
            </button>
            {node.nativePath && (
              <button
                type="button"
                onClick={() => openNativeFileExternally(node.nativePath!, node.mimeType)}
                title="Open with external player"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full text-white/90 hover:bg-white/15"
              >
                <ExternalLink className="w-[18px] h-[18px]" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenProperties(node)}
              title="Video properties"
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full text-white/90 hover:bg-white/15"
            >
              <Info className="w-[18px] h-[18px]" />
            </button>
          </div>
        </div>
      </div>

      {/* Center Transport Buttons */}
      {previewUrl && !videoError && (
        <div
          onClick={(e) => e.stopPropagation()}
          className={`pointer-events-none absolute inset-0 flex items-center justify-center gap-5 sm:gap-9 transition-opacity duration-200 ${
            controlsVisible ? 'opacity-100' : 'opacity-0'
          }`}
        >
          {playlist.length > 1 && (
            <button
              type="button"
              disabled={!hasPrev}
              onClick={() => hasPrev && onSelectNode(playlist[currentIdx - 1])}
              aria-label="Previous video"
              className="pointer-events-auto min-w-[44px] min-h-[44px] rounded-full bg-black/45 backdrop-blur-xs flex items-center justify-center text-white hover:bg-black/70 disabled:opacity-30"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
          )}
          <button
            type="button"
            onClick={() => seekBy(-10)}
            aria-label="Rewind 10 seconds"
            className="pointer-events-auto min-w-[48px] min-h-[48px] rounded-full bg-black/45 backdrop-blur-xs flex flex-col items-center justify-center text-white hover:bg-black/70"
          >
            <RotateCcw className="w-5 h-5" />
            <span className="text-[9px] font-mono leading-none mt-0.5">10</span>
          </button>
          <button
            type="button"
            onClick={togglePlay}
            aria-label={playing ? 'Pause' : 'Play'}
            className="pointer-events-auto w-16 h-16 rounded-full bg-[#1D6FD8]/95 hover:bg-[#1D6FD8] flex items-center justify-center text-white shadow-xl active:scale-95 transition-transform"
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
            className="pointer-events-auto min-w-[48px] min-h-[48px] rounded-full bg-black/45 backdrop-blur-xs flex flex-col items-center justify-center text-white hover:bg-black/70"
          >
            <RotateCw className="w-5 h-5" />
            <span className="text-[9px] font-mono leading-none mt-0.5">10</span>
          </button>
          {playlist.length > 1 && (
            <button
              type="button"
              disabled={!hasNext}
              onClick={() => hasNext && onSelectNode(playlist[currentIdx + 1])}
              aria-label="Next video"
              className="pointer-events-auto min-w-[44px] min-h-[44px] rounded-full bg-black/45 backdrop-blur-xs flex items-center justify-center text-white hover:bg-black/70 disabled:opacity-30"
            >
              <ChevronRight className="w-6 h-6" />
            </button>
          )}
        </div>
      )}

      {/* Bottom Controls Overlay */}
      {previewUrl && !videoError && (
        <div
          onClick={(e) => e.stopPropagation()}
          className={`absolute bottom-0 inset-x-0 pb-safe bg-gradient-to-t from-black/90 via-black/55 to-transparent transition-opacity duration-200 ${
            controlsVisible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
          }`}
        >
          <div className="px-3 sm:px-5 pt-8 pb-3 space-y-2">
            {/* Scrubber Bar */}
            <div className="flex items-center gap-2.5">
              <span className="text-[11.5px] font-mono tabular-nums text-white/90 w-11 text-right shrink-0">
                {formatTime(currentTime)}
              </span>
              <div className="relative flex-1 h-7 flex items-center">
                <div className="absolute inset-x-0 h-1.5 rounded-full bg-white/25 overflow-hidden pointer-events-none">
                  <div
                    className="h-full bg-white/35"
                    style={{ width: `${bufferedPct}%` }}
                  />
                </div>
                <div
                  className="absolute left-0 h-1.5 rounded-full bg-[#3B82F6] pointer-events-none"
                  style={{ width: `${progressPct}%` }}
                />
                <input
                  type="range"
                  min={0}
                  max={duration || 0}
                  step={0.1}
                  value={currentTime}
                  aria-label="Seek video"
                  onMouseDown={() => setSeeking(true)}
                  onMouseUp={() => setSeeking(false)}
                  onTouchStart={() => setSeeking(true)}
                  onTouchEnd={() => setSeeking(false)}
                  onChange={(e) => handleSeekInput(Number(e.target.value))}
                  className="relative w-full h-7 opacity-0 cursor-pointer z-10"
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-white shadow"
                  style={{ left: `${progressPct}%` }}
                />
              </div>
              <span className="text-[11.5px] font-mono tabular-nums text-white/75 w-11 shrink-0">
                {formatTime(duration)}
              </span>
            </div>

            {/* Utility Controls Row */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setMuted((m) => !m)}
                  aria-label={muted ? 'Unmute' : 'Mute'}
                  className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-full text-white/90 hover:bg-white/15"
                >
                  {muted || volume === 0 ? (
                    <VolumeX className="w-[18px] h-[18px]" />
                  ) : (
                    <Volume2 className="w-[18px] h-[18px]" />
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
                  className="hidden sm:block w-20 accent-[#3B82F6] cursor-pointer"
                />
                <button
                  type="button"
                  onClick={() => setLoop((l) => !l)}
                  title="Loop video"
                  className={`min-w-[38px] min-h-[38px] flex items-center justify-center rounded-full transition-colors ${
                    loop
                      ? 'bg-[#1D6FD8] text-white'
                      : 'text-white/80 hover:bg-white/15'
                  }`}
                >
                  <Repeat className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSpeedIdx((i) => (i + 1) % SPEEDS.length)}
                  title="Playback speed"
                  className="min-w-[44px] h-9 px-2.5 rounded-lg bg-white/12 hover:bg-white/20 text-[12px] font-mono tabular-nums font-semibold"
                >
                  {speed}x
                </button>
                {pipSupported && (
                  <button
                    type="button"
                    onClick={togglePip}
                    title="Picture in picture"
                    className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-full text-white/85 hover:bg-white/15"
                  >
                    <PictureInPicture2 className="w-[18px] h-[18px]" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={toggleFullscreen}
                  title={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                  className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-full text-white/90 hover:bg-white/15"
                >
                  {fullscreen ? (
                    <Minimize2 className="w-[18px] h-[18px]" />
                  ) : (
                    <Maximize2 className="w-[18px] h-[18px]" />
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
