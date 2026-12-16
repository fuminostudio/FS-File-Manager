import React, { useEffect, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  ArrowLeftRight,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Grid,
  Maximize2,
  Minimize2,
  Rows3,
  Square,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { getExtension, inferMimeType } from '../../utils/format';

interface ComicReaderProps {
  blob: Blob | null;
  filename: string;
  onClose: () => void;
  loadingExternal?: boolean;
}

interface ComicPage {
  name: string;
  url: string;
}

type ReadMode = 'single' | 'double' | 'scroll';

const IMAGE_EXTS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif', 'svg']);

export const ComicReader: React.FC<ComicReaderProps> = ({
  blob,
  filename,
  onClose,
  loadingExternal = false,
}) => {
  const [pages, setPages] = useState<ComicPage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pageIdx, setPageIdx] = useState(0);
  const [readMode, setReadMode] = useState<ReadMode>('single');
  const [rtl, setRtl] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [thumbsOpen, setThumbsOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const createdUrlsRef = useRef<string[]>([]);

  useEffect(() => {
    let cancelled = false;

    const cleanup = () => {
      for (const u of createdUrlsRef.current) URL.revokeObjectURL(u);
      createdUrlsRef.current = [];
    };

    cleanup();
    setPages([]);
    setPageIdx(0);
    setError(null);
    setZoom(1);

    if (!blob) {
      setLoading(loadingExternal);
      if (!loadingExternal) setError('Could not load this comic archive.');
      return;
    }

    setLoading(true);
    const loadComic = async () => {
      try {
        const zip = await JSZip.loadAsync(blob);
        const entries: Array<{ path: string; file: JSZip.JSZipObject }> = [];
        zip.forEach((relPath, obj) => {
          if (obj.dir) return;
          if (relPath.startsWith('__MACOSX/') || relPath.includes('/__MACOSX/')) return;
          const base = relPath.split('/').pop() || '';
          if (base.startsWith('.')) return;
          const ext = getExtension(base);
          if (IMAGE_EXTS.has(ext)) {
            entries.push({ path: relPath, file: obj });
          }
        });

        entries.sort((a, b) =>
          a.path.localeCompare(b.path, undefined, { numeric: true, sensitivity: 'base' })
        );

        if (entries.length === 0) {
          if (!cancelled) {
            setError('No comic image pages were found inside this .cbz file.');
            setLoading(false);
          }
          return;
        }

        const loaded: ComicPage[] = [];
        for (const e of entries) {
          if (cancelled) break;
          const raw = await e.file.async('blob');
          const mime = inferMimeType(e.path);
          const url = URL.createObjectURL(new Blob([raw], { type: mime }));
          createdUrlsRef.current.push(url);
          loaded.push({ name: e.path.split('/').pop() || e.path, url });
        }

        if (!cancelled) {
          setPages(loaded);
          setLoading(false);
        } else {
          cleanup();
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Invalid or corrupted .cbz comic archive.');
          setLoading(false);
        }
      }
    };

    void loadComic();
    return () => {
      cancelled = true;
      cleanup();
    };
  }, [blob, loadingExternal]);

  const step = readMode === 'double' ? 2 : 1;
  const goNext = () => setPageIdx((i) => Math.min(pages.length - 1, i + step));
  const goPrev = () => setPageIdx((i) => Math.max(0, i - step));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (thumbsOpen) setThumbsOpen(false);
        else onClose();
      } else if (e.key === 'ArrowRight') {
        if (rtl) goPrev();
        else goNext();
      } else if (e.key === 'ArrowLeft') {
        if (rtl) goNext();
        else goPrev();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pages.length, readMode, rtl, thumbsOpen, onClose]);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
      setIsFullscreen(false);
    } else {
      document.documentElement.requestFullscreen?.().catch(() => {});
      setIsFullscreen(true);
    }
  };

  const currentPage = pages[pageIdx];
  const spreadSecond =
    readMode === 'double' && pageIdx + 1 < pages.length ? pages[pageIdx + 1] : null;
  const spreadDisplay = spreadSecond && rtl ? [spreadSecond, currentPage] : [currentPage, spreadSecond].filter(Boolean) as ComicPage[];

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[#0b0d12] text-white select-none"
      role="dialog"
      aria-modal="true"
      aria-label={`Comic reader ${filename}`}
    >
      {/* Top Bar */}
      {controlsVisible && (
        <header className="pt-safe bg-black/85 border-b border-white/10 shrink-0 z-20">
          <div className="h-14 px-3 sm:px-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <BookOpen className="w-5 h-5 text-pink-400 shrink-0" />
              <div className="min-w-0">
                <h2 className="font-display text-[14.5px] font-semibold truncate">{filename}</h2>
                <p className="text-[11px] font-mono tabular-nums text-white/60">
                  {pages.length > 0 ? `Page ${pageIdx + 1} of ${pages.length}` : 'Comic Reader'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setReadMode((m) => (m === 'single' ? 'double' : m === 'double' ? 'scroll' : 'single'))}
                title={`Reading mode: ${readMode}`}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[11.5px] font-medium capitalize"
              >
                {readMode === 'single' ? (
                  <Square className="w-3.5 h-3.5" />
                ) : readMode === 'double' ? (
                  <Columns2 className="w-3.5 h-3.5" />
                ) : (
                  <Rows3 className="w-3.5 h-3.5" />
                )}
                <span className="hidden sm:inline">{readMode}</span>
              </button>

              <button
                type="button"
                onClick={() => setRtl((v) => !v)}
                title={rtl ? 'Manga mode (Right to Left)' : 'Comic mode (Left to Right)'}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium ${
                  rtl ? 'bg-pink-600 text-white' : 'bg-white/10 hover:bg-white/20 text-white/85'
                }`}
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
                <span>{rtl ? 'RTL' : 'LTR'}</span>
              </button>

              <button
                type="button"
                onClick={() => setThumbsOpen((v) => !v)}
                title="Page thumbnails"
                className={`p-2 rounded-lg ${thumbsOpen ? 'bg-white/25' : 'hover:bg-white/15'}`}
              >
                <Grid className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={toggleFullscreen}
                title="Fullscreen"
                className="p-2 rounded-lg hover:bg-white/15"
              >
                {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close comic reader"
                className="p-2 rounded-lg hover:bg-white/15"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>
        </header>
      )}

      {/* Main Reader Area */}
      <div
        className="flex-1 min-h-0 relative overflow-auto explorer-scroll flex items-center justify-center"
        onTouchStart={(e) => {
          if (readMode === 'scroll' || zoom > 1.05 || e.touches.length !== 1) return;
          swipeStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        }}
        onTouchEnd={(e) => {
          const start = swipeStartRef.current;
          swipeStartRef.current = null;
          if (!start || readMode === 'scroll' || zoom > 1.05 || e.changedTouches.length === 0) return;
          const dx = e.changedTouches[0].clientX - start.x;
          const dy = e.changedTouches[0].clientY - start.y;
          if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) {
            if (dx < 0) {
              if (rtl) goPrev();
              else goNext();
            } else {
              if (rtl) goNext();
              else goPrev();
            }
          }
        }}
      >
        {loading ? (
          <div className="flex flex-col items-center gap-2 text-white/75 text-sm">
            <BookOpen className="w-8 h-8 text-pink-400" />
            <span>Opening comic pages…</span>
          </div>
        ) : error ? (
          <div className="p-6 text-center max-w-sm">
            <BookOpen className="w-9 h-9 text-white/40 mx-auto mb-2" />
            <p className="text-sm text-white/80">{error}</p>
          </div>
        ) : readMode === 'scroll' ? (
          <div
            onClick={() => setControlsVisible((v) => !v)}
            className="w-full h-full overflow-y-auto explorer-scroll flex flex-col items-center gap-2 py-3 px-2"
          >
            {pages.map((p, idx) => (
              <img
                key={p.url}
                src={p.url}
                alt={`Page ${idx + 1}`}
                loading="lazy"
                className="max-w-full rounded-sm shadow-lg"
                style={{ width: `${Math.round(Math.min(920, window.innerWidth) * zoom)}px` }}
              />
            ))}
          </div>
        ) : (
          <div
            className="w-full h-full flex items-center justify-center p-2 sm:p-4 relative"
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const relX = (e.clientX - rect.left) / rect.width;
              if (relX < 0.25) {
                if (rtl) goNext();
                else goPrev();
              } else if (relX > 0.75) {
                if (rtl) goPrev();
                else goNext();
              } else {
                setControlsVisible((v) => !v);
              }
            }}
          >
            <div
              className={`flex items-center justify-center ${
                readMode === 'double' ? 'gap-1 sm:gap-2' : ''
              } transition-transform duration-150`}
              style={{ transform: `scale(${zoom})` }}
            >
              {spreadDisplay.map((pg) => (
                <img
                  key={pg.url}
                  src={pg.url}
                  alt={pg.name}
                  draggable={false}
                  className={`${
                    readMode === 'double' ? 'max-w-[48vw]' : 'max-w-[96vw]'
                  } max-h-[82vh] object-contain shadow-2xl rounded-xs`}
                />
              ))}
            </div>

            {pageIdx > 0 && controlsVisible && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (rtl) goNext();
                  else goPrev();
                }}
                aria-label="Previous page"
                className="absolute left-3 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-black/65 hover:bg-black/85 text-white border border-white/15"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}
            {pageIdx < pages.length - 1 && controlsVisible && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (rtl) goPrev();
                  else goNext();
                }}
                aria-label="Next page"
                className="absolute right-3 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-black/65 hover:bg-black/85 text-white border border-white/15"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Thumbnail Strip Drawer */}
      {thumbsOpen && pages.length > 0 && (
        <div className="bg-black/92 border-t border-white/10 p-2.5 overflow-x-auto explorer-scroll flex gap-2 shrink-0 z-20">
          {pages.map((p, i) => (
            <button
              key={p.url}
              type="button"
              onClick={() => {
                setPageIdx(i);
                setThumbsOpen(false);
              }}
              className={`relative shrink-0 w-14 h-20 rounded-md overflow-hidden border-2 transition-colors ${
                i === pageIdx ? 'border-pink-500' : 'border-transparent opacity-70 hover:opacity-100'
              }`}
            >
              <img src={p.url} alt={`Page ${i + 1}`} className="w-full h-full object-cover" />
              <span className="absolute bottom-0 inset-x-0 bg-black/70 text-[9.5px] font-mono text-center py-0.5">
                {i + 1}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Bottom Scrubber & Zoom Bar */}
      {controlsVisible && pages.length > 0 && (
        <footer className="pb-safe bg-black/85 border-t border-white/10 px-4 pt-2.5 pb-[calc(10px+var(--safe-bottom))] flex items-center gap-3 shrink-0 z-20">
          <span className="text-[11.5px] font-mono tabular-nums text-white/75 w-14 shrink-0">
            {pageIdx + 1} / {pages.length}
          </span>
          <input
            type="range"
            min={0}
            max={Math.max(0, pages.length - 1)}
            value={pageIdx}
            onChange={(e) => setPageIdx(Number(e.target.value))}
            className="flex-1 accent-pink-500"
            aria-label="Comic page scrubber"
          />
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(1, Number((z - 0.25).toFixed(2))))}
              className="p-1.5 rounded-lg hover:bg-white/15"
              title="Zoom out"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <span className="text-[11px] font-mono tabular-nums w-10 text-center">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
              className="p-1.5 rounded-lg hover:bg-white/15"
              title="Zoom in"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
          </div>
        </footer>
      )}
    </div>
  );
};
