import React, { useEffect, useState } from 'react';
import { Play } from 'lucide-react';
import { FileNode } from '../types/fs';
import { getBlob } from '../db/storage';
import { detectCategory, getExtension } from '../utils/format';
import {
  getNativeApkIconUrl,
  getNativeMediaUrl,
  getNativeVideoThumbUrl,
  readNativeFileBlob,
} from '../utils/nativeFs';

const webVideoThumbCache = new Map<string, string>();
const webVideoThumbPending = new Map<string, Promise<string | null>>();

function captureWebVideoFrame(nodeId: string): Promise<string | null> {
  const cached = webVideoThumbCache.get(nodeId);
  if (cached) return Promise.resolve(cached);
  const existing = webVideoThumbPending.get(nodeId);
  if (existing) return existing;

  const task = (async () => {
    try {
      const blob = await getBlob(nodeId);
      if (!blob) return null;
      const objUrl = URL.createObjectURL(blob);
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.preload = 'metadata';
      video.src = objUrl;

      const dataUrl = await new Promise<string | null>((resolve) => {
        const timer = window.setTimeout(() => resolve(null), 5000);
        const cleanup = () => {
          window.clearTimeout(timer);
          video.onloadedmetadata = null;
          video.onseeked = null;
          video.onerror = null;
        };
        video.onerror = () => {
          cleanup();
          resolve(null);
        };
        video.onloadedmetadata = () => {
          try {
            const seekTime = video.duration > 1 ? Math.min(1, video.duration * 0.15) : 0;
            video.currentTime = seekTime;
          } catch {
            cleanup();
            resolve(null);
          }
        };
        video.onseeked = () => {
          try {
            const vw = video.videoWidth || 320;
            const vh = video.videoHeight || 180;
            const maxDim = 240;
            const scale = Math.min(1, maxDim / Math.max(vw, vh));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(vw * scale));
            canvas.height = Math.max(1, Math.round(vh * scale));
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              cleanup();
              resolve(null);
              return;
            }
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            cleanup();
            resolve(canvas.toDataURL('image/jpeg', 0.72));
          } catch {
            cleanup();
            resolve(null);
          }
        };
      });

      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(objUrl);

      if (dataUrl) {
        webVideoThumbCache.set(nodeId, dataUrl);
      }
      return dataUrl;
    } catch {
      return null;
    } finally {
      webVideoThumbPending.delete(nodeId);
    }
  })();

  webVideoThumbPending.set(nodeId, task);
  return task;
}

function useVideoThumbnail(node: FileNode | null): string | null {
  const [thumbUrl, setThumbUrl] = useState<string | null>(() => {
    if (!node) return null;
    if (node.nativePath) return getNativeVideoThumbUrl(node.nativePath);
    return webVideoThumbCache.get(node.id) || null;
  });

  useEffect(() => {
    if (!node) {
      setThumbUrl(null);
      return;
    }
    if (node.nativePath) {
      setThumbUrl(getNativeVideoThumbUrl(node.nativePath));
      return;
    }
    const cached = webVideoThumbCache.get(node.id);
    if (cached) {
      setThumbUrl(cached);
      return;
    }
    if (!node.hasBlob) {
      setThumbUrl(null);
      return;
    }
    let cancelled = false;
    captureWebVideoFrame(node.id).then((url) => {
      if (!cancelled && url) setThumbUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [node?.id, node?.nativePath, node?.hasBlob]);

  return thumbUrl;
}

function useApkIcon(node: FileNode | null): string | null {
  const [iconUrl, setIconUrl] = useState<string | null>(() => {
    if (!node || !node.nativePath) return null;
    return getNativeApkIconUrl(node.nativePath);
  });

  useEffect(() => {
    if (!node || !node.nativePath) {
      setIconUrl(null);
      return;
    }
    setIconUrl(getNativeApkIconUrl(node.nativePath));
  }, [node?.id, node?.nativePath]);

  return iconUrl;
}

/** Hook that resolves a display URL for image/media nodes (bundled previewUrl, IndexedDB blob, or real Android file). */
export function useNodePreviewUrl(node: FileNode | null, maxNativeBytes = 4 * 1024 * 1024): string | null {
  const [url, setUrl] = useState<string | null>(node?.previewUrl || null);

  useEffect(() => {
    if (!node) {
      setUrl(null);
      return;
    }
    if (node.previewUrl) {
      setUrl(node.previewUrl);
      return;
    }

    const category = node.category || detectCategory(node.name, node.mimeType);
    if (!['images', 'audio', 'videos'].includes(category) && node.mimeType !== 'application/pdf') {
      setUrl(null);
      return;
    }

    let cancelled = false;
    let objectUrl: string | null = null;

    if (node.nativePath) {
      const streamUrl = getNativeMediaUrl(node.nativePath);
      if (streamUrl) {
        setUrl(streamUrl);
        return;
      }
      if (node.size > maxNativeBytes) {
        setUrl(null);
        return;
      }
      const res = readNativeFileBlob(node.nativePath, node.mimeType, maxNativeBytes);
      if (res.ok && res.blob) {
        objectUrl = URL.createObjectURL(res.blob);
        setUrl(objectUrl);
      } else {
        setUrl(null);
      }
      return () => {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
      };
    }

    if (!node.hasBlob) {
      if (getExtension(node.name) === 'svg' && typeof node.textContent === 'string' && node.textContent.trim()) {
        const blob = new Blob([node.textContent], { type: 'image/svg+xml' });
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
        return () => {
          if (objectUrl) URL.revokeObjectURL(objectUrl);
        };
      }
      setUrl(null);
      return;
    }

    getBlob(node.id).then((blob) => {
      if (cancelled || !blob) return;
      const typed =
        getExtension(node.name) === 'svg' && blob.type !== 'image/svg+xml'
          ? new Blob([blob], { type: 'image/svg+xml' })
          : blob;
      objectUrl = URL.createObjectURL(typed);
      setUrl(objectUrl);
    });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [node?.id, node?.nativePath, node?.size, node?.previewUrl, node?.hasBlob, node?.textContent, node?.category, node?.name, node?.mimeType, maxNativeBytes]);

  return url;
}

/** Iconic solid Material amber folder SVG matching classic EX File Manager */
const ExFolderGlyph: React.FC<{ className?: string; hidden?: boolean }> = ({
  className = 'w-9 h-9',
  hidden = false,
}) => (
  <svg
    viewBox="0 0 40 40"
    fill="none"
    className={`${className} ${hidden ? 'opacity-60' : ''}`}
    aria-hidden="true"
  >
    <path
      d="M4 10C4 7.79086 5.79086 6 8 6H15.3431C16.404 6 17.4214 6.42143 18.1716 7.17157L20.4142 9.41421C20.7893 9.78929 21.298 10 21.8284 10H32C34.2091 10 36 11.7909 36 14V30C36 32.2091 34.2091 34 32 34H8C5.79086 34 4 32.2091 4 30V10Z"
      fill="#F5B427"
    />
    <path
      d="M4 14C4 12.8954 4.89543 12 6 12H34C35.1046 12 36 12.8954 36 14V30C36 32.2091 34.2091 34 32 34H8C5.79086 34 4 32.2091 4 30V14Z"
      fill="#FFC94A"
    />
  </svg>
);

type EsIconKind =
  | 'pdf'
  | 'word'
  | 'excel'
  | 'ppt'
  | 'html'
  | 'code'
  | 'text'
  | 'image'
  | 'audio'
  | 'video'
  | 'archive'
  | 'apk'
  | 'db'
  | 'font'
  | 'ebook'
  | 'model3d'
  | 'comic'
  | 'fps'
  | 'rom'
  | 'generic';

const ES_ICON_THEME: Record<EsIconKind, { body: string; fold: string; badge: string; label?: string }> = {
  pdf: { body: '#EF4444', fold: '#FCA5A5', badge: '#B91C1C', label: 'PDF' },
  word: { body: '#2563EB', fold: '#93C5FD', badge: '#1D4ED8', label: 'W' },
  excel: { body: '#16A34A', fold: '#86EFAC', badge: '#15803D', label: 'X' },
  ppt: { body: '#EA580C', fold: '#FDBA74', badge: '#C2410C', label: 'P' },
  html: { body: '#E34F26', fold: '#FDBA74', badge: '#B83917', label: 'HTML' },
  code: { body: '#4F46E5', fold: '#A5B4FC', badge: '#3730A3' },
  text: { body: '#3B82F6', fold: '#BFDBFE', badge: '#1D4ED8' },
  image: { body: '#0EA5E9', fold: '#BAE6FD', badge: '#0369A1' },
  audio: { body: '#8B5CF6', fold: '#DDD6FE', badge: '#6D28D9' },
  video: { body: '#F43F5E', fold: '#FECDD3', badge: '#BE123C' },
  archive: { body: '#F59E0B', fold: '#FDE68A', badge: '#B45309' },
  apk: { body: '#10B981', fold: '#A7F3D0', badge: '#047857' },
  db: { body: '#0D9488', fold: '#99F6E4', badge: '#0F766E', label: 'DB' },
  font: { body: '#6366F1', fold: '#C7D2FE', badge: '#4338CA', label: 'Aa' },
  ebook: { body: '#0891B2', fold: '#A5F3FC', badge: '#0E7490', label: 'BOOK' },
  model3d: { body: '#06B6D4', fold: '#A5F3FC', badge: '#0E7490', label: '3D' },
  comic: { body: '#EC4899', fold: '#FBCFE8', badge: '#BE185D', label: 'CBZ' },
  fps: { body: '#4F46E5', fold: '#C7D2FE', badge: '#312E81', label: 'FPS' },
  rom: { body: '#7C3AED', fold: '#DDD6FE', badge: '#5B21B6', label: 'ROM' },
  generic: { body: '#64748B', fold: '#CBD5E1', badge: '#475569' },
};

const EsFileGlyph: React.FC<{
  kind: EsIconKind;
  ext?: string;
  className?: string;
  hidden?: boolean;
}> = ({ kind, ext = '', className = 'w-10 h-10', hidden = false }) => {
  const theme = ES_ICON_THEME[kind];
  const shortExt = ext.toUpperCase().slice(0, 4);
  const labelText =
    kind === 'word' || kind === 'excel' || kind === 'ppt' || kind === 'font'
      ? theme.label
      : kind === 'pdf' || kind === 'html' || kind === 'db' || kind === 'ebook' || kind === 'model3d' || kind === 'comic' || kind === 'fps' || kind === 'rom'
        ? (kind === 'rom' && shortExt ? shortExt : kind === 'model3d' && shortExt ? shortExt : theme.label)
        : kind === 'generic' && shortExt
          ? shortExt
          : '';

  // Special compact rounded-square APK style matching ES File Explorer
  if (kind === 'apk') {
    return (
      <svg
        viewBox="0 0 40 40"
        fill="none"
        className={`${className} ${hidden ? 'opacity-60' : ''}`}
        aria-hidden="true"
      >
        <rect x="4" y="4" width="32" height="32" rx="8" fill={theme.body} />
        <line x1="14.5" y1="12.5" x2="12.5" y2="9.5" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" />
        <line x1="25.5" y1="12.5" x2="27.5" y2="9.5" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M12.5 21C12.5 16.5817 15.8579 13 20 13C24.1421 13 27.5 16.5817 27.5 21H12.5Z" fill="#FFFFFF" />
        <circle cx="16.8" cy="17.8" r="1.2" fill={theme.body} />
        <circle cx="23.2" cy="17.8" r="1.2" fill={theme.body} />
        <rect x="12.5" y="22.8" width="15" height="8" rx="2.5" fill="#FFFFFF" opacity="0.92" />
        <text
          x="20"
          y="28.6"
          textAnchor="middle"
          fill={theme.badge}
          fontSize="6"
          fontWeight="800"
          fontFamily="ui-monospace, SFMono-Regular, monospace"
        >
          APK
        </text>
      </svg>
    );
  }

  // Special archive zipper box matching ES File Explorer
  if (kind === 'archive') {
    return (
      <svg
        viewBox="0 0 40 40"
        fill="none"
        className={`${className} ${hidden ? 'opacity-60' : ''}`}
        aria-hidden="true"
      >
        <rect x="5" y="5" width="30" height="30" rx="6" fill={theme.body} />
        <rect x="5" y="5" width="30" height="9" rx="5" fill="#FBBF24" />
        <rect x="18" y="5" width="4" height="22" fill="#FFFFFF" opacity="0.3" />
        <rect x="18" y="7" width="2" height="2.2" fill="#FFFFFF" />
        <rect x="20" y="10" width="2" height="2.2" fill="#FFFFFF" />
        <rect x="18" y="13" width="2" height="2.2" fill="#FFFFFF" />
        <rect x="20" y="16" width="2" height="2.2" fill="#FFFFFF" />
        <rect x="17" y="19.5" width="6" height="6" rx="1.5" fill="#FFFFFF" />
        <rect x="19" y="21.5" width="2" height="2" rx="0.5" fill={theme.badge} />
        <text
          x="20"
          y="31.5"
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize="6.5"
          fontWeight="800"
          fontFamily="ui-monospace, SFMono-Regular, monospace"
        >
          {(shortExt || 'ZIP').slice(0, 4)}
        </text>
      </svg>
    );
  }

  // Folded-page ES File Explorer style icon
  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      className={`${className} ${hidden ? 'opacity-60' : ''}`}
      aria-hidden="true"
    >
      <path
        d="M8 5C8 3.89543 8.89543 3 10 3H24.5L33 11.5V35C33 36.1046 32.1046 37 31 37H10C8.89543 37 8 36.1046 8 35V5Z"
        fill={theme.body}
      />
      <path d="M24.5 3L33 11.5H26.5C25.3954 11.5 24.5 10.6046 24.5 9.5V3Z" fill={theme.fold} />

      {kind === 'image' && (
        <g>
          <circle cx="15.5" cy="17.5" r="2.4" fill="#FFFFFF" opacity="0.95" />
          <path d="M11.5 29L16.5 22.5L20.5 26.5L24 21.5L29.5 29H11.5Z" fill="#FFFFFF" opacity="0.92" />
        </g>
      )}

      {kind === 'audio' && (
        <g fill="#FFFFFF">
          <circle cx="16.5" cy="27" r="3" />
          <circle cx="24.5" cy="25" r="3" />
          <path d="M19.5 27V16.5L27.5 14.5V25H25V17.5L22 18.2V27H19.5Z" />
        </g>
      )}

      {kind === 'video' && (
        <g>
          <circle cx="20.5" cy="22.5" r="7.5" fill="#FFFFFF" opacity="0.22" />
          <path d="M18.2 17.8L25.8 22.5L18.2 27.2V17.8Z" fill="#FFFFFF" />
        </g>
      )}

      {kind === 'code' && (
        <path
          d="M16.5 18L12.5 22.5L16.5 27M24.5 18L28.5 22.5L24.5 27M21.8 16.5L19.2 28.5"
          stroke="#FFFFFF"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}

      {kind === 'text' && (
        <g stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" opacity="0.92">
          <line x1="13.5" y1="16" x2="27.5" y2="16" />
          <line x1="13.5" y1="21" x2="27.5" y2="21" />
          <line x1="13.5" y1="26" x2="22.5" y2="26" />
        </g>
      )}

      {(kind === 'word' || kind === 'excel' || kind === 'ppt' || kind === 'font') && (
        <text
          x="20.5"
          y="27"
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize="14.5"
          fontWeight="800"
          fontFamily="system-ui, -apple-system, sans-serif"
        >
          {labelText}
        </text>
      )}

      {(kind === 'pdf' || kind === 'html' || kind === 'db' || kind === 'ebook' || kind === 'model3d' || kind === 'comic' || kind === 'fps' || kind === 'rom') && (
        <>
          <rect x="11" y="21" width="19" height="9.5" rx="2.5" fill={theme.badge} />
          <text
            x="20.5"
            y="28"
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize={labelText && labelText.length >= 4 ? '6.2' : '7.4'}
            fontWeight="800"
            fontFamily="ui-monospace, SFMono-Regular, monospace"
          >
            {labelText}
          </text>
        </>
      )}

      {kind === 'generic' && labelText && (
        <>
          <rect x="11" y="21" width="19" height="9.5" rx="2.5" fill={theme.badge} />
          <text
            x="20.5"
            y="27.9"
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize={labelText.length >= 4 ? '5.8' : '7'}
            fontWeight="800"
            fontFamily="ui-monospace, SFMono-Regular, monospace"
          >
            {labelText}
          </text>
        </>
      )}
    </svg>
  );
};

interface FileIconProps {
  node: FileNode;
  size?: 'sm' | 'md' | 'lg';
  showThumbnail?: boolean;
}

const SIZE_CLASSES = {
  sm: { box: 'w-9 h-9', icon: 'w-8 h-8', folder: 'w-9 h-9' },
  md: { box: 'w-11 h-11', icon: 'w-10 h-10', folder: 'w-11 h-11' },
  lg: { box: 'w-full h-16 sm:h-24', icon: 'w-12 h-12 sm:w-14 sm:h-14', folder: 'w-16 h-16 sm:w-20 sm:h-20' },
};

function resolveEsIconKind(category: string, ext: string): EsIconKind {
  if (['glb', 'gltf'].includes(ext)) return 'model3d';
  if (ext === 'fps') return 'fps';
  if (['cbz', 'cbr'].includes(ext)) return 'comic';
  if (['nes', 'unf', 'fds', 'sfc', 'smc', 'gb', 'gbc', 'gba', 'md', 'gen', 'n64', 'z64', 'v64', 'a26', 'nds', 'psp'].includes(ext)) return 'rom';
  if (category === 'images') return 'image';
  if (category === 'audio') return 'audio';
  if (category === 'videos') return 'video';
  if (category === 'archives') return 'archive';
  if (category === 'apks') return 'apk';
  if (ext === 'pdf') return 'pdf';
  if (['doc', 'docx', 'rtf', 'odt'].includes(ext)) return 'word';
  if (['xls', 'xlsx', 'csv', 'tsv', 'ods'].includes(ext)) return 'excel';
  if (['ppt', 'pptx', 'odp'].includes(ext)) return 'ppt';
  if (['html', 'htm', 'xhtml'].includes(ext)) return 'html';
  if (['db', 'sql', 'sqlite', 'sqlite3', 'mdb'].includes(ext)) return 'db';
  if (['ttf', 'otf', 'woff', 'woff2'].includes(ext)) return 'font';
  if (['epub', 'mobi', 'azw3', 'fb2'].includes(ext)) return 'ebook';
  if (
    [
      'json', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'css', 'scss', 'xml', 'yaml', 'yml',
      'py', 'sh', 'bash', 'rs', 'go', 'java', 'kt', 'cpp', 'cc', 'c', 'h', 'php', 'rb', 'swift', 'gradle',
    ].includes(ext)
  ) {
    return 'code';
  }
  if (['txt', 'md', 'mdx', 'markdown', 'log', 'ini', 'cfg', 'conf', 'env', 'properties'].includes(ext) || category === 'documents') {
    return 'text';
  }
  return 'generic';
}

export const FileIcon: React.FC<FileIconProps> = ({
  node,
  size = 'md',
  showThumbnail = true,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const category = node.category || detectCategory(node.name, node.mimeType);
  const ext = getExtension(node.name);
  const previewUrl = useNodePreviewUrl(
    showThumbnail && node.kind === 'file' && category === 'images' ? node : null
  );
  const videoThumbUrl = useVideoThumbnail(
    showThumbnail && node.kind === 'file' && category === 'videos' ? node : null
  );
  const apkIconUrl = useApkIcon(
    showThumbnail && node.kind === 'file' && category === 'apks' ? node : null
  );

  useEffect(() => {
    setImgFailed(false);
  }, [previewUrl, videoThumbUrl, apkIconUrl]);

  const cls = SIZE_CLASSES[size];

  if (node.kind === 'folder') {
    const isHidden = node.name.startsWith('.');
    return (
      <div className={`${cls.box} flex items-center justify-center shrink-0`}>
        <ExFolderGlyph className={cls.folder} hidden={isHidden} />
      </div>
    );
  }

  if (showThumbnail && category === 'images' && previewUrl && !imgFailed) {
    const isSvgThumb = ext === 'svg';
    return (
      <div
        className={`${cls.box} ${size === 'lg' ? 'h-16 sm:h-24 rounded-lg' : 'rounded-md'} overflow-hidden shrink-0 ${
          isSvgThumb ? 'bg-white dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700/70' : 'bg-slate-100 dark:bg-slate-800'
        }`}
      >
        <img
          src={previewUrl}
          alt={node.name}
          referrerPolicy="no-referrer"
          loading="lazy"
          decoding="async"
          onError={() => setImgFailed(true)}
          className={`w-full h-full ${isSvgThumb ? 'object-contain p-1' : 'object-cover'}`}
        />
      </div>
    );
  }

  if (showThumbnail && category === 'videos' && videoThumbUrl && !imgFailed) {
    return (
      <div
        className={`relative ${cls.box} ${size === 'lg' ? 'h-16 sm:h-24 rounded-lg' : 'rounded-md'} overflow-hidden shrink-0 bg-slate-900`}
      >
        <img
          src={videoThumbUrl}
          alt={node.name}
          loading="lazy"
          decoding="async"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover"
        />
        <span
          aria-hidden="true"
          className="absolute inset-0 flex items-center justify-center bg-black/20"
        >
          <span
            className={`${
              size === 'lg' ? 'w-7 h-7 sm:w-9 sm:h-9' : 'w-4 h-4'
            } rounded-full bg-black/60 text-white flex items-center justify-center`}
          >
            <Play
              className={`${size === 'lg' ? 'w-3.5 h-3.5 sm:w-4 sm:h-4 ml-0.5' : 'w-2.5 h-2.5 ml-px'} fill-white`}
            />
          </span>
        </span>
      </div>
    );
  }

  if (showThumbnail && category === 'apks' && apkIconUrl && !imgFailed) {
    return (
      <div
        className={`${
          size === 'lg' ? 'w-14 h-14 sm:w-16 sm:h-16 rounded-2xl' : size === 'sm' ? 'w-8 h-8 rounded-lg' : 'w-10 h-10 rounded-xl'
        } overflow-hidden shrink-0 bg-emerald-50 dark:bg-emerald-500/10 flex items-center justify-center`}
      >
        <img
          src={apkIconUrl}
          alt={node.name}
          loading="lazy"
          decoding="async"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-contain"
        />
      </div>
    );
  }

  const iconKind = resolveEsIconKind(category, ext);

  return (
    <div className={`${cls.box} flex items-center justify-center shrink-0`}>
      <EsFileGlyph
        kind={iconKind}
        ext={ext}
        className={cls.icon}
        hidden={node.name.startsWith('.')}
      />
    </div>
  );
};
