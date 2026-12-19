import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Columns2,
  FileArchive,
  FolderOutput,
  List,
  Minus,
  MoreVertical,
  Plus,
  Rows3,
  Square,
  X,
} from 'lucide-react';
import {
  FPS_PAPER_THEMES,
  FpsImageText,
  FpsPage,
  FpsPaperStock,
  parseFpsArchive,
  ParsedFpsBook,
} from '../../utils/fpsParser';

interface FpsReaderProps {
  blob: Blob;
  filename: string;
  onClose: () => void;
  onOpenAsZip?: () => void;
  onExtractZip?: () => void;
}

type ViewSlot =
  | { kind: 'front-cover' }
  | { kind: 'back-cover' }
  | { kind: 'pages'; indices: number[] };

type MangaViewMode = 'single' | 'spread' | 'scroll';
type NovelViewMode = 'single' | 'spread';

function normalizeMediaKey(raw?: string): string {
  if (!raw) return '';
  return raw.replace(/\\/g, '/').replace(/^(\.\/)+/, '').replace(/^\/+/, '').trim();
}

function getBoxStyleProps(item: FpsImageText): React.CSSProperties {
  const style = item.boxStyle || 'none';
  const bg = item.bgColor;
  const outline = item.outlineColor;

  if (style === 'bubble') {
    return {
      backgroundColor: bg || 'rgba(255,255,255,0.96)',
      border: `2px solid ${outline || '#111827'}`,
      borderRadius: '9999px',
      padding: '0.45em 0.7em',
      boxShadow: '0 2px 8px rgba(0,0,0,0.18)',
    };
  }
  if (style === 'cloud') {
    return {
      backgroundColor: bg || 'rgba(255,255,255,0.95)',
      border: `2px dashed ${outline || '#334155'}`,
      borderRadius: '42% 58% 52% 48% / 48% 42% 58% 52%',
      padding: '0.55em 0.8em',
      boxShadow: '0 2px 10px rgba(0,0,0,0.14)',
    };
  }
  if (style === 'spiky') {
    return {
      backgroundColor: bg || '#FFFDF5',
      border: `2.5px solid ${outline || '#0F172A'}`,
      borderRadius: '4px',
      padding: '0.45em 0.7em',
      boxShadow: `0 0 0 2px ${outline || '#0F172A'}33, 0 4px 12px rgba(0,0,0,0.22)`,
      clipPath:
        'polygon(4% 12%, 18% 0%, 34% 14%, 50% 0%, 66% 14%, 84% 0%, 96% 16%, 100% 42%, 94% 62%, 100% 84%, 82% 100%, 64% 88%, 48% 100%, 30% 86%, 12% 100%, 0% 78%, 6% 52%, 0% 26%)',
    };
  }
  if (style === 'caption') {
    return {
      backgroundColor: bg || 'rgba(255,255,255,0.94)',
      border: `1.5px solid ${outline || '#111827'}`,
      borderRadius: '2px',
      padding: '0.35em 0.55em',
      boxShadow: '0 2px 6px rgba(0,0,0,0.16)',
    };
  }
  if (style === 'draw') {
    return {
      backgroundColor: bg || 'transparent',
      border: outline ? `1.5px solid ${outline}` : undefined,
      padding: '0.2em 0.35em',
      textShadow: outline
        ? `-1px -1px 0 ${outline}, 1px -1px 0 ${outline}, -1px 1px 0 ${outline}, 1px 1px 0 ${outline}`
        : '-1px -1px 0 rgba(255,255,255,0.9), 1px -1px 0 rgba(255,255,255,0.9), -1px 1px 0 rgba(255,255,255,0.9), 1px 1px 0 rgba(255,255,255,0.9)',
    };
  }
  if (style === 'crop') {
    return {
      backgroundColor: bg || 'rgba(15,23,42,0.82)',
      border: `1.5px solid ${outline || '#FFFFFF'}`,
      borderRadius: '4px',
      padding: '0.35em 0.55em',
    };
  }
  return {
    backgroundColor: bg || 'transparent',
    padding: '0.1em 0.2em',
    textShadow: outline
      ? `-1px -1px 0 ${outline}, 1px -1px 0 ${outline}, -1px 1px 0 ${outline}, 1px 1px 0 ${outline}`
      : undefined,
  };
}

const ImageTextOverlay: React.FC<{ items?: FpsImageText[] }> = ({ items }) => {
  if (!items || items.length === 0) return null;
  return (
    <div className="absolute inset-0 pointer-events-none overflow-hidden">
      {items.map((item, idx) => {
        const boxProps = getBoxStyleProps(item);
        const transformParts = ['translate(-50%, -50%)'];
        if (item.rotationDeg) transformParts.push(`rotate(${item.rotationDeg}deg)`);
        return (
          <div
            key={item.id || idx}
            style={{
              position: 'absolute',
              left: `${item.xPercent}%`,
              top: `${item.yPercent}%`,
              width: item.widthPercent ? `${item.widthPercent}%` : undefined,
              maxWidth: '92%',
              transform: transformParts.join(' '),
              color: item.color || '#111827',
              fontSize: item.fontSizePx ? `${item.fontSizePx}px` : '14px',
              textAlign: item.align || 'center',
              fontWeight: item.bold ? 700 : 400,
              fontStyle: item.italic ? 'italic' : 'normal',
              lineHeight: 1.25,
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
              ...boxProps,
            }}
          >
            {item.text}
          </div>
        );
      })}
    </div>
  );
};

interface LazyMangaPageCardProps {
  book: ParsedFpsBook;
  page: FpsPage;
  pageIndex: number;
  mediaMap: Record<string, string>;
  onResolved: (key: string, url: string) => void;
  objectFit: 'fill' | 'contain' | 'cover';
  paperBg: string;
  aspectRatio: string;
  eager?: boolean;
}

const LazyMangaPageCard: React.FC<LazyMangaPageCardProps> = ({
  book,
  page,
  pageIndex,
  mediaMap,
  onResolved,
  objectFit,
  paperBg,
  aspectRatio,
  eager = false,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(eager);
  const [loading, setLoading] = useState(false);

  const key = normalizeMediaKey(page.imageUrl);
  const resolvedUrl = key ? mediaMap[key] || book.getCachedMediaUrl(page.imageUrl) : undefined;

  useEffect(() => {
    if (eager || inView) return;
    const el = containerRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInView(true);
          obs.disconnect();
        }
      },
      { rootMargin: '600px 0px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [eager, inView]);

  useEffect(() => {
    if (!inView || !page.imageUrl || resolvedUrl) return;
    let cancelled = false;
    setLoading(true);
    book
      .resolveMediaUrl(page.imageUrl)
      .then((url) => {
        if (!cancelled && url && key) onResolved(key, url);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [inView, page.imageUrl, resolvedUrl, book, key, onResolved]);

  const sanitizedHtml = useMemo(
    () => (page.htmlContent ? book.sanitizeHtml(page.htmlContent, mediaMap) : ''),
    [page.htmlContent, book, mediaMap]
  );

  const fitCls =
    objectFit === 'cover' ? 'object-cover' : objectFit === 'fill' ? 'object-fill' : 'object-contain';

  return (
    <div
      ref={containerRef}
      style={{ backgroundColor: paperBg, aspectRatio: resolvedUrl ? undefined : aspectRatio }}
      className="relative w-full overflow-hidden flex items-center justify-center"
    >
      {resolvedUrl ? (
        <div className="relative w-full h-full flex items-center justify-center">
          <img
            src={resolvedUrl}
            alt={page.imageCaption || `Page ${pageIndex + 1}`}
            loading="lazy"
            decoding="async"
            draggable={false}
            className={`w-full h-full max-h-full select-none ${fitCls}`}
          />
          <ImageTextOverlay items={page.imageTexts} />
        </div>
      ) : sanitizedHtml ? (
        <div
          className="p-6 text-sm leading-relaxed w-full"
          dangerouslySetInnerHTML={{ __html: sanitizedHtml }}
        />
      ) : (
        <div className="w-full h-full min-h-[260px] flex items-center justify-center text-xs opacity-50 font-mono">
          {loading ? `Loading page ${pageIndex + 1}…` : `Page ${pageIndex + 1}`}
        </div>
      )}
    </div>
  );
};

export const FpsReader: React.FC<FpsReaderProps> = ({
  blob,
  filename,
  onClose,
  onOpenAsZip,
  onExtractZip,
}) => {
  const [book, setBook] = useState<ParsedFpsBook | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [mediaMap, setMediaMap] = useState<Record<string, string>>({});

  const [paperStock, setPaperStock] = useState<FpsPaperStock>('ivory');
  const [fontScale, setFontScale] = useState(1);
  const [novelMode, setNovelMode] = useState<NovelViewMode>('single');
  const [mangaMode, setMangaMode] = useState<MangaViewMode>('single');
  const [slotIndex, setSlotIndex] = useState(0);
  const [tocOpen, setTocOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [chromeVisible, setChromeVisible] = useState(true);

  const touchStartRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const bookRef = useRef<ParsedFpsBook | null>(null);

  const registerMedia = useCallback((key: string, url: string) => {
    setMediaMap((prev) => (prev[key] === url ? prev : { ...prev, [key]: url }));
  }, []);

  // Load .fps archive & revoke all object URLs on cleanup
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setMediaMap({});
    setSlotIndex(0);

    parseFpsArchive(blob)
      .then((parsed) => {
        if (cancelled) {
          parsed.revokeAll();
          return;
        }
        bookRef.current = parsed;
        setBook(parsed);
        const initialStock = parsed.project.layout?.paperStock;
        if (initialStock && initialStock in FPS_PAPER_THEMES) {
          setPaperStock(initialStock);
        }
        // Preload cover images right away
        const coverRefs = [parsed.project.cover?.frontImage, parsed.project.cover?.backImage].filter(
          (v): v is string => Boolean(v)
        );
        coverRefs.forEach((ref) => {
          void parsed.resolveMediaUrl(ref).then((url) => {
            if (!cancelled && url) registerMedia(normalizeMediaKey(ref), url);
          });
        });
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Could not open this .fps book file.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      if (bookRef.current) {
        bookRef.current.revokeAll();
        bookRef.current = null;
      }
    };
  }, [blob, registerMedia]);

  const project = book?.project || null;
  const isManga = project?.bookFormat === 'manga';
  const readingDirection = project?.layout?.readingDirection === 'rtl' ? 'rtl' : 'ltr';
  const isRtl = isManga && readingDirection === 'rtl';
  const theme = FPS_PAPER_THEMES[paperStock];

  const hasBackCover = useMemo(() => {
    const c = project?.cover;
    if (!c) return false;
    return Boolean(c.backImage || c.backBlurb || c.backQuote || c.authorBio);
  }, [project]);

  const pageAspectRatio = useMemo(() => {
    const w = project?.layout?.widthIn;
    const h = project?.layout?.heightIn;
    if (w && h && w > 0 && h > 0) {
      return `${w} / ${h}`;
    }
    return isManga ? '2 / 3' : '6 / 9';
  }, [project, isManga]);

  // Build navigation slots (cover + single or two-page spreads + optional back cover)
  const slots = useMemo<ViewSlot[]>(() => {
    if (!project) return [];
    const list: ViewSlot[] = [];
    const pages = project.pages;
    const useSpread = isManga ? mangaMode === 'spread' : novelMode === 'spread';

    const showFrontCover =
      Boolean(project.cover?.frontImage) ||
      Boolean(project.cover?.frontBgColor) ||
      !isManga;
    if (showFrontCover) {
      list.push({ kind: 'front-cover' });
    }

    if (!useSpread) {
      for (let i = 0; i < pages.length; i++) {
        list.push({ kind: 'pages', indices: [i] });
      }
    } else {
      let i = 0;
      while (i < pages.length) {
        const cur = pages[i];
        if (cur.imageSpan === 'spread') {
          list.push({ kind: 'pages', indices: [i] });
          i += 1;
          continue;
        }
        const next = pages[i + 1];
        if (next && next.imageSpan !== 'spread') {
          list.push({ kind: 'pages', indices: [i, i + 1] });
          i += 2;
        } else {
          list.push({ kind: 'pages', indices: [i] });
          i += 1;
        }
      }
    }

    if (hasBackCover) {
      list.push({ kind: 'back-cover' });
    }
    return list;
  }, [project, isManga, mangaMode, novelMode, hasBackCover]);

  // Clamp slotIndex when switching view modes
  useEffect(() => {
    setSlotIndex((cur) => Math.max(0, Math.min(cur, Math.max(0, slots.length - 1))));
  }, [slots.length]);

  // Resolve media for currently visible pages + 1 adjacent slot ahead
  useEffect(() => {
    if (!book || !project || slots.length === 0) return;
    if (isManga && mangaMode === 'scroll') return; // scroll mode uses IntersectionObserver lazily
    const indicesToWarm = new Set<number>();
    for (let delta = 0; delta <= 1; delta++) {
      const s = slots[slotIndex + delta];
      if (s && s.kind === 'pages') {
        s.indices.forEach((idx) => indicesToWarm.add(idx));
      }
    }
    indicesToWarm.forEach((idx) => {
      const p = project.pages[idx];
      if (!p) return;
      const refs: string[] = [];
      if (p.imageUrl) refs.push(p.imageUrl);
      refs.push(...book.extractMediaRefsFromHtml(p.htmlContent));
      refs.forEach((ref) => {
        const key = normalizeMediaKey(ref);
        if (mediaMap[key]) return;
        void book.resolveMediaUrl(ref).then((url) => {
          if (url) registerMedia(key, url);
        });
      });
    });
  }, [book, project, slots, slotIndex, isManga, mangaMode, mediaMap, registerMedia]);

  // Chapter list from project.chapters OR pageType === 'chapter'
  const chapters = useMemo(() => {
    if (!project) return [];
    if (Array.isArray(project.chapters) && project.chapters.length > 0) {
      return project.chapters.map((ch) => ({
        id: ch.id,
        title: ch.title,
        pageNumber: Math.max(1, Math.min(project.pages.length || 1, Number(ch.startPage) || 1)),
      }));
    }
    const derived: Array<{ id: string; title: string; pageNumber: number }> = [];
    project.pages.forEach((p, idx) => {
      if (p.pageType === 'chapter' || (p.chapterTitle && idx > 0 && project.pages[idx - 1]?.chapterTitle !== p.chapterTitle)) {
        derived.push({
          id: p.id || `ch-${idx}`,
          title: p.chapterTitle || `Page ${idx + 1}`,
          pageNumber: idx + 1,
        });
      }
    });
    return derived;
  }, [project]);

  const jumpToPageNumber = useCallback(
    (pageNumber: number) => {
      const targetIdx = Math.max(0, pageNumber - 1);
      if (isManga && mangaMode === 'scroll') {
        const el = scrollContainerRef.current?.querySelector(`[data-fps-page="${targetIdx}"]`);
        el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        setTocOpen(false);
        return;
      }
      const foundSlot = slots.findIndex(
        (s) => s.kind === 'pages' && s.indices.includes(targetIdx)
      );
      if (foundSlot >= 0) setSlotIndex(foundSlot);
      setTocOpen(false);
    },
    [isManga, mangaMode, slots]
  );

  const goNext = useCallback(() => {
    setSlotIndex((cur) => Math.min(slots.length - 1, cur + 1));
  }, [slots.length]);

  const goPrev = useCallback(() => {
    setSlotIndex((cur) => Math.max(0, cur - 1));
  }, []);

  // Keyboard navigation (respects RTL for manga!)
  useEffect(() => {
    if (!project) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (tocOpen) setTocOpen(false);
        else if (menuOpen) setMenuOpen(false);
        else onClose();
        return;
      }
      if (isManga && mangaMode === 'scroll') return;
      if (e.key === 'ArrowRight') {
        if (isRtl) goPrev();
        else goNext();
      } else if (e.key === 'ArrowLeft') {
        if (isRtl) goNext();
        else goPrev();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [project, tocOpen, menuOpen, onClose, isManga, mangaMode, isRtl, goNext, goPrev]);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    touchStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
      time: Date.now(),
    };
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (!touchStartRef.current || (isManga && mangaMode === 'scroll')) return;
    const start = touchStartRef.current;
    touchStartRef.current = null;
    const end = e.changedTouches[0];
    if (!end) return;
    const dx = end.clientX - start.x;
    const dy = end.clientY - start.y;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.3) {
      if (dx < 0) {
        if (isRtl) goPrev();
        else goNext();
      } else {
        if (isRtl) goNext();
        else goPrev();
      }
    }
  };

  const renderCoverFront = () => {
    if (!project) return null;
    const c = project.cover || {};
    const frontUrl = c.frontImage ? mediaMap[normalizeMediaKey(c.frontImage)] || book?.getCachedMediaUrl(c.frontImage) : undefined;
    const overlayOpacity = typeof c.frontOverlayOpacity === 'number' ? Math.max(0, Math.min(1, c.frontOverlayOpacity)) : frontUrl ? 0.35 : 0;
    const align = c.titleAlign || 'center';
    const alignCls = align === 'left' ? 'text-left items-start' : align === 'right' ? 'text-right items-end' : 'text-center items-center';

    return (
      <div
        className="relative rounded-lg shadow-2xl overflow-hidden flex flex-col justify-center px-8 py-10 max-h-[80vh] w-auto max-w-full"
        style={{
          aspectRatio: pageAspectRatio,
          backgroundColor: c.frontBgColor || '#1E293B',
          color: c.frontTextColor || '#F8FAFC',
          border: `1px solid ${theme.border}`,
        }}
      >
        {frontUrl && (
          <img
            src={frontUrl}
            alt={project.title}
            className="absolute inset-0 w-full h-full object-cover"
          />
        )}
        {frontUrl && overlayOpacity > 0 && (
          <div
            aria-hidden="true"
            className="absolute inset-0"
            style={{ backgroundColor: `rgba(0,0,0,${overlayOpacity})` }}
          />
        )}
        {!c.hideFrontText && (
          <div className={`relative z-10 flex flex-col gap-3 ${alignCls}`}>
            {project.series && (
              <div className="text-[11px] uppercase tracking-[0.2em] opacity-80 font-medium">
                {project.series}
              </div>
            )}
            <h1 className="font-display text-2xl sm:text-3xl font-bold leading-tight">
              {project.title}
            </h1>
            {project.subtitle && (
              <p className="text-sm sm:text-base opacity-85 leading-snug">{project.subtitle}</p>
            )}
            {project.author && (
              <div className="mt-4 pt-3 border-t border-current/25 text-xs sm:text-sm tracking-wide uppercase opacity-90">
                {project.author}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderCoverBack = () => {
    if (!project) return null;
    const c = project.cover || {};
    const backUrl = c.backImage ? mediaMap[normalizeMediaKey(c.backImage)] || book?.getCachedMediaUrl(c.backImage) : undefined;
    return (
      <div
        className="relative rounded-lg shadow-2xl overflow-hidden flex flex-col justify-between p-8 max-h-[80vh] w-auto max-w-full"
        style={{
          aspectRatio: pageAspectRatio,
          backgroundColor: c.backBgColor || theme.surface,
          color: c.backTextColor || theme.text,
          border: `1px solid ${theme.border}`,
        }}
      >
        {backUrl && (
          <img
            src={backUrl}
            alt="Back cover"
            className="absolute inset-0 w-full h-full object-cover opacity-20"
          />
        )}
        <div className="relative z-10 space-y-4 overflow-y-auto">
          {c.backQuote && (
            <blockquote className="italic text-sm leading-relaxed border-l-2 border-current/30 pl-3">
              &ldquo;{c.backQuote}&rdquo;
              {c.backQuoteAuthor && (
                <footer className="mt-1 text-xs not-italic opacity-75">
                  — {c.backQuoteAuthor}
                </footer>
              )}
            </blockquote>
          )}
          {c.backBlurb && (
            <p className="text-xs sm:text-sm leading-relaxed whitespace-pre-wrap">{c.backBlurb}</p>
          )}
          {c.authorBio && (
            <div className="pt-3 border-t border-current/20 space-y-1">
              <div className="text-[10.5px] uppercase tracking-wider opacity-65 font-semibold">
                About the Author
              </div>
              <p className="text-xs leading-relaxed opacity-85">{c.authorBio}</p>
            </div>
          )}
        </div>
        {(project.publisher || project.isbn) && (
          <div className="relative z-10 pt-3 mt-4 border-t border-current/20 flex items-center justify-between gap-2 text-[10.5px] font-mono opacity-65">
            <span>{project.publisher || ''}</span>
            <span>{project.isbn ? `ISBN ${project.isbn}` : ''}</span>
          </div>
        )}
      </div>
    );
  };

  const renderNovelPage = (pageIndex: number) => {
    if (!project || !book) return null;
    const page = project.pages[pageIndex];
    if (!page) return null;
    const layout = project.layout || {};
    const pageNum = pageIndex + 1;
    const basePt = layout.fontSizePt || 12;
    const fontSizeStyle = `${(basePt * fontScale).toFixed(1)}pt`;
    const lineHeight = layout.lineHeight || 1.65;
    const vAlign =
      page.verticalAlign === 'middle'
        ? 'justify-center'
        : page.verticalAlign === 'bottom'
          ? 'justify-end'
          : 'justify-start';
    const showHeader = Boolean(layout.showRunningHeader) && page.pageType !== 'title' && page.pageType !== 'blank';
    const showNum = Boolean(layout.showPageNumbers) && page.pageType !== 'blank';
    const numPos = layout.pageNumberPosition || 'center';
    const numAlign =
      numPos === 'left'
        ? 'text-left'
        : numPos === 'right'
          ? 'text-right'
          : numPos === 'alternating' || numPos === 'outside'
            ? pageNum % 2 === 0
              ? 'text-left'
              : 'text-right'
            : 'text-center';

    const imgUrl = page.imageUrl ? mediaMap[normalizeMediaKey(page.imageUrl)] || book.getCachedMediaUrl(page.imageUrl) : undefined;
    const html = book.sanitizeHtml(page.htmlContent, mediaMap);

    return (
      <div
        className="relative rounded-md shadow-xl overflow-hidden flex flex-col px-6 sm:px-9 py-6 max-h-[80vh] w-full max-w-[600px]"
        style={{
          aspectRatio: pageAspectRatio,
          backgroundColor: theme.bg,
          color: theme.text,
          border: `1px solid ${theme.border}`,
          fontFamily: layout.fontFamily || 'Georgia, "Times New Roman", serif',
        }}
      >
        {showHeader && (
          <div
            className="text-[10px] uppercase tracking-[0.14em] truncate pb-2 mb-2 shrink-0 flex items-center justify-between gap-2"
            style={{ color: theme.muted, borderBottom: `1px solid ${theme.border}` }}
          >
            <span className="truncate">{pageNum % 2 === 0 ? project.title : page.chapterTitle || project.author || ''}</span>
          </div>
        )}

        <div className={`flex-1 min-h-0 overflow-y-auto flex flex-col ${vAlign}`}>
          {page.chapterTitle && page.pageType === 'chapter' && (
            <h2 className="text-lg sm:text-xl font-bold mb-4 text-center tracking-wide">
              {page.chapterTitle}
            </h2>
          )}
          {imgUrl && (
            <figure className="my-2 flex flex-col items-center">
              <img
                src={imgUrl}
                alt={page.imageCaption || `Illustration page ${pageNum}`}
                className={`max-w-full max-h-[55vh] rounded ${
                  page.imageFit === 'cover' ? 'object-cover' : page.imageFit === 'fill' ? 'object-fill' : 'object-contain'
                }`}
              />
              {page.imageCaption && (
                <figcaption className="mt-1.5 text-[11px] italic text-center" style={{ color: theme.muted }}>
                  {page.imageCaption}
                </figcaption>
              )}
            </figure>
          )}
          {html && (
            <div
              style={{ fontSize: fontSizeStyle, lineHeight }}
              className={`fps-prose break-words [&_p]:mb-3 [&_h1]:text-2xl [&_h1]:font-bold [&_h1]:mb-3 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:mb-2 [&_h3]:text-lg [&_h3]:font-semibold [&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_blockquote]:italic [&_img]:max-w-full [&_img]:mx-auto [&_img]:my-3 [&_img]:rounded ${
                layout.indentParagraphs ? '[&_p]:indent-6' : ''
              }`}
              dangerouslySetInnerHTML={{ __html: html }}
            />
          )}
        </div>

        {showNum && (
          <div className={`pt-2 mt-2 text-[11px] font-mono shrink-0 ${numAlign}`} style={{ color: theme.muted }}>
            {pageNum}
          </div>
        )}
      </div>
    );
  };

  const renderCurrentSlot = () => {
    const current = slots[slotIndex];
    if (!current || !project || !book) return null;

    if (current.kind === 'front-cover') {
      return renderCoverFront();
    }
    if (current.kind === 'back-cover') {
      return renderCoverBack();
    }

    const orderedIndices =
      isRtl && current.indices.length === 2
        ? [current.indices[1], current.indices[0]]
        : current.indices;

    if (isManga) {
      return (
        <div
          className={`flex items-center justify-center h-full max-h-[82vh] w-full ${
            orderedIndices.length === 2 ? 'gap-0.5 max-w-[1100px]' : 'max-w-[760px]'
          }`}
        >
          {orderedIndices.map((idx) => {
            const p = project.pages[idx];
            if (!p) return null;
            return (
              <div
                key={p.id || idx}
                className={`h-full max-h-[82vh] flex items-center justify-center overflow-hidden rounded-sm shadow-xl ${
                  orderedIndices.length === 2 ? 'w-1/2' : 'w-full'
                }`}
                style={{ border: `1px solid ${theme.border}` }}
              >
                <LazyMangaPageCard
                  book={book}
                  page={p}
                  pageIndex={idx}
                  mediaMap={mediaMap}
                  onResolved={registerMedia}
                  objectFit={p.imageFit || 'contain'}
                  paperBg={theme.bg}
                  aspectRatio={pageAspectRatio}
                  eager
                />
              </div>
            );
          })}
        </div>
      );
    }

    return (
      <div
        className={`flex items-stretch justify-center w-full ${
          orderedIndices.length === 2 ? 'flex-col md:flex-row gap-3 max-w-[1120px]' : 'max-w-[620px]'
        }`}
      >
        {orderedIndices.map((idx) => (
          <div key={project.pages[idx]?.id || idx} className="flex-1 flex justify-center min-w-0">
            {renderNovelPage(idx)}
          </div>
        ))}
      </div>
    );
  };

  if (loading) {
    return (
      <div
        className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-[#FBF8F1] text-[#1C1917]"
        role="dialog"
        aria-modal="true"
      >
        <BookOpen className="w-8 h-8 opacity-60 animate-pulse" />
        <div className="text-sm font-medium">Opening FolioPressStudio book…</div>
      </div>
    );
  }

  if (error || !project || !book) {
    return (
      <div
        className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 p-6 text-center bg-[#1E1D1A] text-[#EBE6DC]"
        role="dialog"
        aria-modal="true"
      >
        <BookOpen className="w-9 h-9 text-amber-400" />
        <div className="text-[15px] font-semibold">{filename}</div>
        <p className="text-[13px] opacity-80 max-w-md">{error || 'Invalid .fps book archive.'}</p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          {onOpenAsZip && (
            <button
              type="button"
              onClick={onOpenAsZip}
              className="px-4 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-xs font-semibold text-white"
            >
              Inspect as ZIP
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-[#1D6FD8] hover:bg-blue-700 text-xs font-semibold text-white"
          >
            Close
          </button>
        </div>
      </div>
    );
  }

  const activeSlotLabel = (() => {
    const s = slots[slotIndex];
    if (!s) return '';
    if (s.kind === 'front-cover') return 'Cover';
    if (s.kind === 'back-cover') return 'Back';
    if (s.indices.length === 2) return `Pages ${s.indices[0] + 1}–${s.indices[1] + 1} / ${project.pages.length}`;
    return `Page ${s.indices[0] + 1} / ${project.pages.length}`;
  })();

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col select-none transition-colors duration-200"
      style={{ backgroundColor: theme.surface, color: theme.text }}
      role="dialog"
      aria-modal="true"
      aria-label={project.title}
    >
      {/* Top Bar */}
      {chromeVisible && (
        <header
          className="shrink-0 h-13 px-2.5 sm:px-4 flex items-center justify-between gap-2 z-20"
          style={{ backgroundColor: theme.bg, borderBottom: `1px solid ${theme.border}` }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Close reader"
              className="p-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="text-[14px] font-semibold truncate leading-tight flex items-center gap-1.5">
                <span className="truncate">{project.title}</span>
                {isManga && (
                  <span
                    className="text-[10px] font-mono px-1.5 py-0.5 rounded uppercase shrink-0"
                    style={{ backgroundColor: theme.surface, color: theme.muted }}
                  >
                    {readingDirection}
                  </span>
                )}
              </div>
              {project.author && (
                <div className="text-[11px] truncate" style={{ color: theme.muted }}>
                  {project.author}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {chapters.length > 0 && (
              <button
                type="button"
                onClick={() => setTocOpen((v) => !v)}
                title="Chapters / Contents"
                className="p-2 rounded-lg hover:bg-black/5"
              >
                <List className="w-4 h-4" />
              </button>
            )}

            {/* Paper stock theme swatches */}
            <div
              className="hidden sm:flex items-center gap-1 px-1.5 py-1 rounded-lg"
              style={{ backgroundColor: theme.surface }}
            >
              {(Object.keys(FPS_PAPER_THEMES) as FpsPaperStock[]).map((k) => {
                const t = FPS_PAPER_THEMES[k];
                const active = paperStock === k;
                return (
                  <button
                    key={k}
                    type="button"
                    title={`${t.label} paper`}
                    aria-label={`${t.label} paper`}
                    onClick={() => setPaperStock(k)}
                    className={`w-5 h-5 rounded-full transition-transform ${
                      active ? 'scale-110 ring-2 ring-[#1D6FD8]' : 'opacity-80 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: t.bg, border: `1px solid ${t.border}` }}
                  />
                );
              })}
            </div>

            {/* Font size controls for novels */}
            {!isManga && (
              <div className="flex items-center rounded-lg" style={{ backgroundColor: theme.surface }}>
                <button
                  type="button"
                  onClick={() => setFontScale((s) => Math.max(0.75, Number((s - 0.1).toFixed(2))))}
                  aria-label="Decrease font size"
                  className="p-1.5 hover:bg-black/5 rounded-l-lg"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="text-[11px] font-mono w-9 text-center">
                  {Math.round(fontScale * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setFontScale((s) => Math.min(1.8, Number((s + 0.1).toFixed(2))))}
                  aria-label="Increase font size"
                  className="p-1.5 hover:bg-black/5 rounded-r-lg"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* View mode toggle */}
            {isManga ? (
              <div className="flex items-center rounded-lg" style={{ backgroundColor: theme.surface }}>
                {(
                  [
                    { id: 'single', label: 'Single page', Icon: Square },
                    { id: 'spread', label: 'Two-page spread', Icon: Columns2 },
                    { id: 'scroll', label: 'Vertical scroll', Icon: Rows3 },
                  ] as const
                ).map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    title={label}
                    aria-label={label}
                    onClick={() => setMangaMode(id)}
                    className={`p-1.5 rounded-lg ${
                      mangaMode === id ? 'bg-[#1D6FD8] text-white' : 'opacity-75 hover:opacity-100'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </button>
                ))}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setNovelMode((m) => (m === 'single' ? 'spread' : 'single'))}
                title={novelMode === 'single' ? 'Two-page spread' : 'Single page'}
                aria-label="Toggle single or two-page spread"
                className="p-2 rounded-lg hover:bg-black/5"
              >
                {novelMode === 'single' ? (
                  <Columns2 className="w-4 h-4" />
                ) : (
                  <Square className="w-4 h-4" />
                )}
              </button>
            )}

            {/* Overflow menu (Paper stock on mobile + Inspect as ZIP / Extract) */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                aria-label="Reader options"
                className="p-2 rounded-lg hover:bg-black/5"
              >
                <MoreVertical className="w-4 h-4" />
              </button>
              {menuOpen && (
                <div
                  className="absolute right-0 top-10 w-56 rounded-xl shadow-2xl p-2 z-40 space-y-1 text-[13px]"
                  style={{
                    backgroundColor: theme.bg,
                    border: `1px solid ${theme.border}`,
                    color: theme.text,
                  }}
                >
                  <div className="sm:hidden px-2 py-1.5 space-y-1.5 border-b" style={{ borderColor: theme.border }}>
                    <div className="text-[11px] font-semibold opacity-65">Paper Stock</div>
                    <div className="flex items-center gap-2">
                      {(Object.keys(FPS_PAPER_THEMES) as FpsPaperStock[]).map((k) => {
                        const t = FPS_PAPER_THEMES[k];
                        return (
                          <button
                            key={k}
                            type="button"
                            onClick={() => {
                              setPaperStock(k);
                              setMenuOpen(false);
                            }}
                            className={`w-7 h-7 rounded-full ${
                              paperStock === k ? 'ring-2 ring-[#1D6FD8]' : ''
                            }`}
                            style={{ backgroundColor: t.bg, border: `1px solid ${t.border}` }}
                            aria-label={t.label}
                          />
                        );
                      })}
                    </div>
                  </div>
                  {onOpenAsZip && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenAsZip();
                      }}
                      className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg hover:bg-black/5 text-left"
                    >
                      <FileArchive className="w-4 h-4 opacity-75" />
                      <span>Inspect as ZIP</span>
                    </button>
                  )}
                  {onExtractZip && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onExtractZip();
                      }}
                      className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg hover:bg-black/5 text-left"
                    >
                      <FolderOutput className="w-4 h-4 opacity-75" />
                      <span>Extract Archive</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </header>
      )}

      {/* Main Content Area */}
      {isManga && mangaMode === 'scroll' ? (
        <div
          ref={scrollContainerRef}
          onClick={() => {
            if (menuOpen) setMenuOpen(false);
            else setChromeVisible((v) => !v);
          }}
          className="flex-1 min-h-0 overflow-y-auto explorer-scroll flex flex-col items-center gap-1 py-2 px-2"
        >
          {project.cover?.frontImage && (
            <div className="w-full max-w-[760px] mb-2">{renderCoverFront()}</div>
          )}
          {project.pages.map((p, idx) => (
            <div
              key={p.id || idx}
              data-fps-page={idx}
              className="w-full max-w-[760px] shadow-md overflow-hidden"
            >
              <LazyMangaPageCard
                book={book}
                page={p}
                pageIndex={idx}
                mediaMap={mediaMap}
                onResolved={registerMedia}
                objectFit={p.imageFit || 'contain'}
                paperBg={theme.bg}
                aspectRatio={pageAspectRatio}
                eager={idx < 2}
              />
            </div>
          ))}
          {hasBackCover && (
            <div className="w-full max-w-[760px] mt-2 flex justify-center">
              {renderCoverBack()}
            </div>
          )}
        </div>
      ) : (
        <div
          className="flex-1 min-h-0 relative flex items-center justify-center p-3 sm:p-5 overflow-hidden"
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          onClick={(e) => {
            if (menuOpen) {
              setMenuOpen(false);
              return;
            }
            const target = e.target as HTMLElement;
            if (target.closest('button, a, input')) return;
            const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
            const relX = (e.clientX - rect.left) / rect.width;
            if (relX < 0.25) {
              if (isRtl) goNext();
              else goPrev();
            } else if (relX > 0.75) {
              if (isRtl) goPrev();
              else goNext();
            } else {
              setChromeVisible((v) => !v);
            }
          }}
        >
          {renderCurrentSlot()}

          {/* Desktop Prev / Next Arrows */}
          <button
            type="button"
            aria-label={isRtl ? 'Next page' : 'Previous page'}
            onClick={(e) => {
              e.stopPropagation();
              if (isRtl) goNext();
              else goPrev();
            }}
            disabled={isRtl ? slotIndex >= slots.length - 1 : slotIndex <= 0}
            className="hidden sm:flex absolute left-3 top-1/2 -translate-y-1/2 p-2.5 rounded-full shadow-md disabled:opacity-25 hover:scale-105 transition-transform"
            style={{ backgroundColor: theme.bg, border: `1px solid ${theme.border}` }}
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            type="button"
            aria-label={isRtl ? 'Previous page' : 'Next page'}
            onClick={(e) => {
              e.stopPropagation();
              if (isRtl) goPrev();
              else goNext();
            }}
            disabled={isRtl ? slotIndex <= 0 : slotIndex >= slots.length - 1}
            className="hidden sm:flex absolute right-3 top-1/2 -translate-y-1/2 p-2.5 rounded-full shadow-md disabled:opacity-25 hover:scale-105 transition-transform"
            style={{ backgroundColor: theme.bg, border: `1px solid ${theme.border}` }}
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>
      )}

      {/* Bottom Scrubber */}
      {chromeVisible && !(isManga && mangaMode === 'scroll') && slots.length > 0 && (
        <footer
          className="shrink-0 px-4 pt-2 pb-[calc(0.65rem+var(--safe-bottom))] flex items-center gap-3"
          style={{ backgroundColor: theme.bg, borderTop: `1px solid ${theme.border}` }}
        >
          <span className="text-[11.5px] font-mono shrink-0" style={{ color: theme.muted }}>
            {activeSlotLabel}
          </span>
          <input
            type="range"
            min={0}
            max={Math.max(0, slots.length - 1)}
            value={slotIndex}
            onChange={(e) => setSlotIndex(Number(e.target.value))}
            dir={isRtl ? 'rtl' : 'ltr'}
            aria-label="Jump to page"
            className="flex-1 accent-[#1D6FD8]"
          />
          <span className="text-[11.5px] font-mono shrink-0" style={{ color: theme.muted }}>
            {slots.length > 1 ? `${Math.round((slotIndex / (slots.length - 1)) * 100)}%` : '100%'}
          </span>
        </footer>
      )}

      {/* Chapters / Contents Drawer */}
      {tocOpen && (
        <div className="fixed inset-0 z-50 flex">
          <div className="fixed inset-0 bg-black/40" onClick={() => setTocOpen(false)} />
          <aside
            className="relative w-72 max-w-[85vw] h-full shadow-2xl flex flex-col z-10"
            style={{ backgroundColor: theme.bg, color: theme.text, borderRight: `1px solid ${theme.border}` }}
          >
            <div
              className="h-13 px-4 flex items-center justify-between"
              style={{ borderBottom: `1px solid ${theme.border}` }}
            >
              <span className="font-semibold text-[14px]">Contents</span>
              <button
                type="button"
                onClick={() => setTocOpen(false)}
                aria-label="Close contents"
                className="p-1.5 rounded-lg hover:bg-black/5"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
              {chapters.map((ch) => (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => jumpToPageNumber(ch.pageNumber)}
                  className="w-full px-3 py-2.5 rounded-lg text-left hover:bg-black/5 flex items-center justify-between gap-2 text-[13px]"
                >
                  <span className="truncate">{ch.title}</span>
                  <span className="text-[11px] font-mono shrink-0" style={{ color: theme.muted }}>
                    p.{ch.pageNumber}
                  </span>
                </button>
              ))}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
};
