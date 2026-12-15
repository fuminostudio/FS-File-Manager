import React, { useEffect, useState } from 'react';
import {
  File,
  FileArchive,
  FileAudio,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Package,
  Play,
} from 'lucide-react';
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
      setUrl(null);
      return;
    }

    getBlob(node.id).then((blob) => {
      if (cancelled || !blob) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [node?.id, node?.nativePath, node?.size, node?.previewUrl, node?.hasBlob, node?.category, node?.name, node?.mimeType, maxNativeBytes]);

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

interface FileIconProps {
  node: FileNode;
  size?: 'sm' | 'md' | 'lg';
  showThumbnail?: boolean;
}

const SIZE_CLASSES = {
  sm: { box: 'w-9 h-9', icon: 'w-6 h-6', folder: 'w-9 h-9' },
  md: { box: 'w-12 h-12', icon: 'w-7 h-7', folder: 'w-12 h-12' },
  lg: { box: 'w-full h-16 sm:h-24', icon: 'w-10 h-10 sm:w-12 sm:h-12', folder: 'w-16 h-16 sm:w-20 sm:h-20' },
};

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
    return (
      <div
        className={`${cls.box} ${size === 'lg' ? 'h-16 sm:h-24 rounded-lg' : 'rounded-md'} overflow-hidden shrink-0 bg-slate-100 dark:bg-slate-800`}
      >
        <img
          src={previewUrl}
          alt={node.name}
          referrerPolicy="no-referrer"
          loading="lazy"
          decoding="async"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover"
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

  const isCode = [
    'json', 'js', 'ts', 'tsx', 'jsx', 'html', 'css', 'xml', 'yaml', 'yml', 'py', 'sh', 'sql', 'rs', 'go', 'java', 'kt', 'cpp', 'c', 'php',
  ].includes(ext);
  const isSheet = ['csv', 'tsv', 'xls', 'xlsx', 'ods'].includes(ext);

  let Icon = File;
  let colorCls = 'text-slate-500 dark:text-slate-400';

  if (category === 'images') {
    Icon = FileImage;
    colorCls = 'text-sky-500 dark:text-sky-400';
  } else if (category === 'audio') {
    Icon = FileAudio;
    colorCls = 'text-violet-500 dark:text-violet-400';
  } else if (category === 'videos') {
    Icon = FileVideo;
    colorCls = 'text-rose-500 dark:text-rose-400';
  } else if (category === 'archives') {
    Icon = FileArchive;
    colorCls = 'text-orange-500 dark:text-orange-400';
  } else if (category === 'apks') {
    Icon = Package;
    colorCls = 'text-emerald-500 dark:text-emerald-400';
  } else if (isSheet) {
    Icon = FileSpreadsheet;
    colorCls = 'text-teal-600 dark:text-teal-400';
  } else if (isCode) {
    Icon = FileCode2;
    colorCls = 'text-indigo-500 dark:text-indigo-400';
  } else if (category === 'documents') {
    Icon = FileText;
    colorCls = 'text-blue-600 dark:text-blue-400';
  }

  return (
    <div
      className={`${cls.box} flex flex-col items-center justify-center shrink-0 ${colorCls} ${
        node.name.startsWith('.') ? 'opacity-65' : ''
      }`}
    >
      <Icon className={cls.icon} strokeWidth={1.75} />
      {size === 'lg' && ext && (
        <span className="mt-0.5 sm:mt-1 text-[9.5px] sm:text-[11px] font-mono font-medium uppercase tracking-wide text-slate-400 dark:text-slate-500">
          {ext.slice(0, 6)}
        </span>
      )}
    </div>
  );
};
