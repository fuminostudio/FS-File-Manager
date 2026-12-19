import JSZip from 'jszip';
import DOMPurify from 'dompurify';

export type FpsPaperStock = 'ivory' | 'white' | 'parchment' | 'charcoal';
export type FpsBookFormat = 'novel' | 'manga';
export type FpsReadingDirection = 'ltr' | 'rtl';

export interface FpsManifest {
  format?: string;
  version?: string | number;
  appName?: string;
  exportedAt?: string;
  title?: string;
  author?: string;
  isbn?: string;
  bookFormat?: FpsBookFormat;
  pageCount?: number;
  mediaCount?: number;
  [key: string]: unknown;
}

export interface FpsChapter {
  id: string;
  title: string;
  startPage: number; // 1-based page number
}

export interface FpsCover {
  frontImage?: string;
  backImage?: string;
  frontBgColor?: string;
  frontTextColor?: string;
  frontOverlayOpacity?: number;
  titleAlign?: 'left' | 'center' | 'right';
  backBgColor?: string;
  backTextColor?: string;
  backBlurb?: string;
  backQuote?: string;
  backQuoteAuthor?: string;
  authorBio?: string;
  hideFrontText?: boolean;
  [key: string]: unknown;
}

export interface FpsLayout {
  widthIn?: number;
  heightIn?: number;
  readingDirection?: FpsReadingDirection;
  fontFamily?: string;
  fontSizePt?: number;
  lineHeight?: number;
  indentParagraphs?: boolean;
  paperStock?: FpsPaperStock;
  showRunningHeader?: boolean;
  showPageNumbers?: boolean;
  pageNumberPosition?: 'left' | 'center' | 'right' | 'alternating' | 'outside';
  [key: string]: unknown;
}

export type FpsImageTextBoxStyle =
  | 'none'
  | 'bubble'
  | 'cloud'
  | 'spiky'
  | 'caption'
  | 'draw'
  | 'crop';

export interface FpsImageText {
  id?: string;
  xPercent: number;
  yPercent: number;
  widthPercent?: number;
  text: string;
  fontSizePx?: number;
  color?: string;
  bgColor?: string;
  outlineColor?: string;
  align?: 'left' | 'center' | 'right';
  bold?: boolean;
  italic?: boolean;
  rotationDeg?: number;
  boxStyle?: FpsImageTextBoxStyle;
  [key: string]: unknown;
}

export type FpsPageType =
  | 'title'
  | 'contents'
  | 'dedication'
  | 'chapter'
  | 'body'
  | 'image'
  | 'blank';

export interface FpsPage {
  id: string;
  pageType?: FpsPageType;
  chapterTitle?: string;
  htmlContent?: string;
  imageUrl?: string;
  imageFit?: 'fill' | 'contain' | 'cover';
  imageSpan?: 'single' | 'spread';
  imageCaption?: string;
  imageTexts?: FpsImageText[];
  verticalAlign?: 'top' | 'middle' | 'bottom';
  [key: string]: unknown;
}

export interface FpsProject {
  title: string;
  subtitle?: string;
  author?: string;
  publisher?: string;
  isbn?: string;
  language?: string;
  bookFormat?: FpsBookFormat;
  series?: string;
  chapters?: FpsChapter[];
  cover?: FpsCover;
  layout?: FpsLayout;
  pages: FpsPage[];
  [key: string]: unknown;
}

export interface ParsedFpsBook {
  manifest: FpsManifest | null;
  project: FpsProject;
  resolveMediaUrl: (rawPath?: string) => Promise<string | null>;
  getCachedMediaUrl: (rawPath?: string) => string | undefined;
  sanitizeHtml: (html: string | undefined, resolvedMap: Record<string, string>) => string;
  extractMediaRefsFromHtml: (html?: string) => string[];
  revokeAll: () => void;
}

export const FPS_PAPER_THEMES: Record<
  FpsPaperStock,
  { label: string; bg: string; text: string; muted: string; border: string; surface: string; isDark: boolean }
> = {
  ivory: {
    label: 'Ivory',
    bg: '#FBF8F1',
    text: '#1C1917',
    muted: '#78716C',
    border: '#E5DEC9',
    surface: '#F4EFE3',
    isDark: false,
  },
  white: {
    label: 'White',
    bg: '#FFFFFF',
    text: '#111827',
    muted: '#6B7280',
    border: '#E5E7EB',
    surface: '#F3F4F6',
    isDark: false,
  },
  parchment: {
    label: 'Parchment',
    bg: '#F4ECD8',
    text: '#292118',
    muted: '#7C6D5B',
    border: '#DFD2B5',
    surface: '#ECE1C7',
    isDark: false,
  },
  charcoal: {
    label: 'Charcoal',
    bg: '#1E1D1A',
    text: '#EBE6DC',
    muted: '#9C9488',
    border: '#322F29',
    surface: '#282622',
    isDark: true,
  },
};

const MAX_MANIFEST_BYTES = 2 * 1024 * 1024;
const MAX_PROJECT_BYTES = 20 * 1024 * 1024;
const MAX_MEDIA_BYTES = 30 * 1024 * 1024;

function normalizeZipPath(raw: string): string {
  return raw
    .replace(/\\/g, '/')
    .replace(/^(\.\/)+/, '')
    .replace(/^\/+/, '')
    .replace(/\/+/g, '/')
    .trim();
}

function isMediaRef(raw?: string): raw is string {
  if (!raw || typeof raw !== 'string') return false;
  const cleaned = normalizeZipPath(raw);
  return /^media\//i.test(cleaned);
}

function detectImageMime(bytes: Uint8Array, fileName: string): string {
  // Check magic bytes first
  if (bytes.length >= 12) {
    // RIFF....WEBP
    if (
      bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
    ) {
      return 'image/webp';
    }
  }
  if (bytes.length >= 8) {
    // PNG
    if (
      bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
      bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
    ) {
      return 'image/png';
    }
  }
  if (bytes.length >= 3) {
    // JPEG
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return 'image/jpeg';
    }
    // GIF
    if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
      return 'image/gif';
    }
  }
  if (bytes.length >= 5) {
    const head = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, 128)).trimStart().toLowerCase();
    if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) {
      return 'image/svg+xml';
    }
  }

  // Fallback to file extension
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.avif')) return 'image/avif';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  return 'application/octet-stream';
}

function isSafeImageHref(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  return (
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    /^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,/i.test(trimmed)
  );
}

export function extractMediaRefsFromHtml(html?: string): string[] {
  if (!html) return [];
  const refs = new Set<string>();
  const regex = /<img[^>]+src=["']([^"']+)["']/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null) {
    const src = match[1];
    if (isMediaRef(src)) {
      refs.add(normalizeZipPath(src));
    }
  }
  return Array.from(refs);
}

async function readZipEntryTextGuarded(
  entry: JSZip.JSZipObject,
  maxBytes: number,
  label: string
): Promise<string> {
  const bytes = await entry.async('uint8array');
  if (bytes.byteLength > maxBytes) {
    throw new Error(`${label} exceeds the maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).`);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

export async function parseFpsArchive(blob: Blob): Promise<ParsedFpsBook> {
  const zip = await JSZip.loadAsync(blob);

  // Build normalized lookup table (handles leading ./, /, or mixed casing)
  const entryMap = new Map<string, JSZip.JSZipObject>();
  const lowerEntryMap = new Map<string, JSZip.JSZipObject>();
  zip.forEach((relativePath, file) => {
    if (file.dir) return;
    const norm = normalizeZipPath(relativePath);
    entryMap.set(norm, file);
    lowerEntryMap.set(norm.toLowerCase(), file);
  });

  const findEntry = (path: string): JSZip.JSZipObject | undefined => {
    const norm = normalizeZipPath(path);
    return entryMap.get(norm) || lowerEntryMap.get(norm.toLowerCase());
  };

  // Optional manifest.json validation
  let manifest: FpsManifest | null = null;
  const manifestEntry = findEntry('manifest.json');
  if (manifestEntry) {
    const rawManifest = await readZipEntryTextGuarded(manifestEntry, MAX_MANIFEST_BYTES, 'manifest.json');
    try {
      const parsed = JSON.parse(rawManifest) as FpsManifest;
      if (parsed && typeof parsed === 'object') {
        if (parsed.format && parsed.format !== 'foliopress-fps') {
          throw new Error(`Unsupported .fps format identifier: "${String(parsed.format)}".`);
        }
        manifest = parsed;
      }
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('Unsupported .fps')) throw err;
      manifest = null;
    }
  }

  // Required project.json
  const projectEntry = findEntry('project.json');
  if (!projectEntry) {
    throw new Error('This .fps archive is missing project.json.');
  }
  const rawProject = await readZipEntryTextGuarded(projectEntry, MAX_PROJECT_BYTES, 'project.json');
  let project: FpsProject;
  try {
    const parsed = JSON.parse(rawProject) as FpsProject;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.pages)) {
      throw new Error('Invalid project.json structure (missing pages array).');
    }
    project = {
      ...parsed,
      title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title : manifest?.title || 'Untitled Book',
      author: typeof parsed.author === 'string' ? parsed.author : manifest?.author || '',
      bookFormat: parsed.bookFormat === 'manga' || manifest?.bookFormat === 'manga' ? 'manga' : 'novel',
      pages: parsed.pages,
    };
  } catch (err) {
    if (err instanceof Error && err.message.includes('project.json')) throw err;
    throw new Error('Could not parse project.json inside this .fps file.');
  }

  // Lazy media object-URL cache (revoked cleanly on close)
  const urlCache = new Map<string, string>();
  const pendingCache = new Map<string, Promise<string | null>>();
  let revoked = false;

  const resolveMediaUrl = async (rawPath?: string): Promise<string | null> => {
    if (!rawPath || revoked) return null;
    const trimmed = rawPath.trim();
    if (!trimmed) return null;
    if (!isMediaRef(trimmed)) {
      return isSafeImageHref(trimmed) ? trimmed : null;
    }
    const norm = normalizeZipPath(trimmed);
    const cached = urlCache.get(norm);
    if (cached) return cached;
    const inflight = pendingCache.get(norm);
    if (inflight) return inflight;

    const task = (async (): Promise<string | null> => {
      try {
        const entry = findEntry(norm);
        if (!entry) return null;
        const bytes = await entry.async('uint8array');
        if (bytes.byteLength > MAX_MEDIA_BYTES || revoked) return null;
        const mime = detectImageMime(bytes, norm);
        const safeBytes = new Uint8Array(bytes.byteLength);
        safeBytes.set(bytes);
        const objUrl = URL.createObjectURL(new Blob([safeBytes.buffer], { type: mime }));
        if (revoked) {
          URL.revokeObjectURL(objUrl);
          return null;
        }
        urlCache.set(norm, objUrl);
        return objUrl;
      } catch {
        return null;
      } finally {
        pendingCache.delete(norm);
      }
    })();

    pendingCache.set(norm, task);
    return task;
  };

  const getCachedMediaUrl = (rawPath?: string): string | undefined => {
    if (!rawPath) return undefined;
    if (!isMediaRef(rawPath)) {
      return isSafeImageHref(rawPath) ? rawPath : undefined;
    }
    return urlCache.get(normalizeZipPath(rawPath));
  };

  const sanitizeHtml = (html: string | undefined, resolvedMap: Record<string, string>): string => {
    if (!html) return '';
    // Replace media/... img src references with resolved blob: URLs before DOMPurify runs
    const rewritten = html.replace(
      /(<img\b[^>]*\bsrc\s*=\s*["'])([^"']+)(["'])/gi,
      (_full, prefix: string, src: string, suffix: string) => {
        if (isMediaRef(src)) {
          const norm = normalizeZipPath(src);
          const resolved = resolvedMap[norm] || urlCache.get(norm);
          return resolved ? `${prefix}${resolved}${suffix}` : `${prefix}${suffix}`;
        }
        return isSafeImageHref(src) ? `${prefix}${src}${suffix}` : `${prefix}${suffix}`;
      }
    );

    return DOMPurify.sanitize(rewritten, {
      FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'meta', 'link', 'base'],
      FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'onfocus', 'onblur', 'srcset'],
      ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|blob):|data:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml);base64,|#)/i,
    });
  };

  const revokeAll = () => {
    revoked = true;
    urlCache.forEach((url) => {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // ignore
      }
    });
    urlCache.clear();
    pendingCache.clear();
  };

  return {
    manifest,
    project,
    resolveMediaUrl,
    getCachedMediaUrl,
    sanitizeHtml,
    extractMediaRefsFromHtml,
    revokeAll,
  };
}
