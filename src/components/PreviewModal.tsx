import React, { useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  ChevronLeft,
  ChevronRight,
  Code2,
  ExternalLink,
  Eye,
  FileArchive,
  Folder,
  FolderOpen,
  Info,
  Maximize2,
  Minimize2,
  Package,
  RefreshCw,
  RotateCw,
  Save,
  ShieldCheck,
  Table2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { FileNode } from '../types/fs';
import { getBlob } from '../db/storage';
import {
  detectCategory,
  formatBytes,
  formatDateExact,
  getEffectiveExtension,
  getExtension,
  isCbzFile,
  isDocxFile,
  isFpsFile,
  isGlbFile,
  isPdfFile,
  isSpreadsheetFile,
  isSvgFile,
  isTextEditable,
} from '../utils/format';
import { inspectZipBlob, ZipEntryInfo } from '../utils/zipUtils';
import { generateSampleManualPdfBlob } from '../utils/sampleContent';
import {
  getNativeApkIconUrl,
  installNativeApk,
  installNativeApkFromZip,
  listNativeZipEntries,
  openNativeFileExternally,
  readNativeFileBlob,
  readNativeTextFile,
  setNativeImmersiveFullscreen,
} from '../utils/nativeFs';
import { useNodePreviewUrl } from './FileIcon';
import { CodeEditor } from './readers/CodeEditor';
import { PdfReader } from './readers/PdfReader';
import { SpreadsheetReader } from './readers/SpreadsheetReader';
import { DocxReader } from './readers/DocxReader';
import { HexViewer } from './readers/HexViewer';
import { GlbViewer } from './readers/GlbViewer';
import { ComicReader } from './readers/ComicReader';
import { FpsReader } from './readers/FpsReader';
import { VideoPlayer } from './VideoPlayer';
import { MusicPlayer } from './MusicPlayer';
import {
  buildHtmlWithStorageShim,
  HtmlStorageSnapshot,
  loadHtmlStorageSnapshot,
  loadInitialHtmlLocalSync,
  persistHtmlIdb,
  persistHtmlLocal,
} from '../utils/htmlStorageShim';

interface PreviewModalProps {
  node: FileNode | null;
  galleryNodes: FileNode[];
  onClose: () => void;
  onSelectNode: (node: FileNode) => void;
  onSaveText: (nodeId: string, content: string) => void;
  onExtractZip: (node: FileNode) => void;
  onOpenAsZip?: (node: FileNode) => void;
  onOpenProperties: (node: FileNode) => void;
  onNotify?: (msg: string) => void;
  backRef?: React.MutableRefObject<(() => boolean) | null>;
}

type ViewerMode = 'editor' | 'preview' | 'table' | 'hex' | 'details';

export const PreviewModal: React.FC<PreviewModalProps> = ({
  node,
  galleryNodes,
  onClose,
  onSelectNode,
  onSaveText,
  onExtractZip,
  onOpenAsZip,
  onOpenProperties,
  onNotify,
  backRef,
}) => {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [swipeOffsetX, setSwipeOffsetX] = useState(0);
  const [rotation, setRotation] = useState(0);
  const [htmlReloadKey, setHtmlReloadKey] = useState(0);
  const [htmlFullscreen, setHtmlFullscreen] = useState(false);
  const [apkIconFailed, setApkIconFailed] = useState(false);
  const [textDraft, setTextDraft] = useState('');
  const [textDirty, setTextDirty] = useState(false);
  const [textLoading, setTextLoading] = useState(false);
  const [activeBlob, setActiveBlob] = useState<Blob | null>(null);
  const [zipEntries, setZipEntries] = useState<ZipEntryInfo[] | null>(null);
  const [zipLoading, setZipLoading] = useState(false);
  const [nativeError, setNativeError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewerMode>('editor');
  const [svgBg, setSvgBg] = useState<'checker' | 'white' | 'dark'>('checker');
  const [svgBlobUrl, setSvgBlobUrl] = useState<string | null>(null);

  const htmlIframeRef = useRef<HTMLIFrameElement>(null);
  const htmlDirtySinceLoadRef = useRef(false);
  const htmlReadyCountRef = useRef(0);
  const latestHtmlSnapshotRef = useRef<HtmlStorageSnapshot>({ local: {}, idb: {} });
  const [htmlSnapshot, setHtmlSnapshot] = useState<HtmlStorageSnapshot>({ local: {}, idb: {} });
  const [htmlSnapshotReady, setHtmlSnapshotReady] = useState(false);
  const pinchRef = useRef<{ dist: number; startZoom: number } | null>(null);
  const dragRef = useRef<{ x: number; y: number; startPanX: number; startPanY: number } | null>(null);
  const swipeRef = useRef<{ x: number; y: number; locked: 'x' | 'y' | null } | null>(null);
  const lastTapRef = useRef<number>(0);

  const previewUrl = useNodePreviewUrl(node, 18 * 1024 * 1024);

  const category = node ? node.category || detectCategory(node.name, node.mimeType) : 'other';
  const ext = node ? getEffectiveExtension(node.name) : '';
  const rawExt = node ? getExtension(node.name) : '';
  const isPdf = node ? isPdfFile(node) : false;
  const isDocx = node ? isDocxFile(node) : false;
  const isSheet = node ? isSpreadsheetFile(node) : false;
  const isGlb = node ? isGlbFile(node) : false;
  const isCbz = node ? isCbzFile(node) : false;
  const isFps = node ? isFpsFile(node) : false;
  const isCsv = ext === 'csv' || ext === 'tsv';
  const isMd = ext === 'md' || ext === 'mdx' || ext === 'markdown';
  const isHtml = ext === 'html' || ext === 'htm' || ext === 'xhtml';
  const isSvg = node ? isSvgFile(node) : false;
  const isZip = rawExt === 'zip';
  const isApk = category === 'apks';
  const editable = node ? isTextEditable(node) && !isPdf && !isDocx && !isGlb && !isCbz && !isFps : false;
  const isRasterImage = category === 'images' && !isSvg;
  const isVisualImage = isRasterImage || (isSvg && viewMode === 'preview');

  const imageGallery = galleryNodes.filter(
    (g) => g.kind === 'file' && (g.category || detectCategory(g.name, g.mimeType)) === 'images'
  );
  const videoPlaylist = galleryNodes.filter(
    (g) => g.kind === 'file' && (g.category || detectCategory(g.name, g.mimeType)) === 'videos'
  );
  const audioPlaylist = galleryNodes.filter(
    (g) => g.kind === 'file' && (g.category || detectCategory(g.name, g.mimeType)) === 'audio'
  );

  const currentImgIdx = node ? imageGallery.findIndex((g) => g.id === node.id) : -1;
  const hasPrevImg = currentImgIdx > 0;
  const hasNextImg = currentImgIdx >= 0 && currentImgIdx < imageGallery.length - 1;

  // Initialize reader state when switching files
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setSwipeOffsetX(0);
    setIsDragging(false);
    setRotation(0);
    setHtmlReloadKey(0);
    setHtmlFullscreen(false);
    setNativeImmersiveFullscreen(false);
    setApkIconFailed(false);
    setTextDirty(false);
    setActiveBlob(null);
    setZipEntries(null);
    setNativeError(null);

    if (!node) return;

    const nodeExt = getEffectiveExtension(node.name);
    if (isSpreadsheetFile(node)) {
      setViewMode('table');
    } else if (nodeExt === 'svg' || nodeExt === 'html' || nodeExt === 'htm' || nodeExt === 'xhtml') {
      setViewMode('preview');
    } else if (category === 'apks') {
      setViewMode('details');
    } else {
      setViewMode('editor');
    }

    // Load binary blob if available (native Android file, IndexedDB blob, or sample PDF)
    if (node.nativePath) {
      const nodeIsFps = isFpsFile(node);
      if (isPdfFile(node) || isDocxFile(node) || isSpreadsheetFile(node) || isGlbFile(node) || isCbzFile(node) || nodeIsFps || category === 'apks' || (!isTextEditable(node) && !['images', 'audio', 'videos'].includes(category))) {
        const res = readNativeFileBlob(
          node.nativePath,
          node.mimeType,
          nodeIsFps ? 50 * 1024 * 1024 : undefined
        );
        if (res.ok && res.blob) {
          setActiveBlob(res.blob);
        } else if (res.error) {
          setNativeError(res.error);
        }
      }
    } else if (node.hasBlob) {
      getBlob(node.id).then((b) => {
        if (b) setActiveBlob(b);
      });
    } else if (isPdfFile(node) && node.isSample) {
      setActiveBlob(generateSampleManualPdfBlob());
    }

    // Load editable text / code content
    if (isTextEditable(node) && !isPdfFile(node) && !isDocxFile(node) && !isFpsFile(node)) {
      if (node.nativePath) {
        setTextLoading(true);
        const res = readNativeTextFile(node.nativePath);
        if (res.ok) {
          setTextDraft(res.content);
        } else {
          setTextDraft('');
          setNativeError(res.error || 'Could not read text file');
        }
        setTextLoading(false);
      } else if (typeof node.textContent === 'string') {
        setTextDraft(node.textContent);
        setTextLoading(false);
      } else if (node.hasBlob) {
        setTextLoading(true);
        getBlob(node.id)
          .then((b) => (b ? b.text() : ''))
          .then((txt) => setTextDraft(txt))
          .finally(() => setTextLoading(false));
      } else {
        setTextDraft('');
      }
    }

    // Inspect zip entries (prefer fast native ZipFile listing on Android so huge zips open instantly)
    if (getExtension(node.name) === 'zip') {
      if (node.nativePath) {
        setZipLoading(true);
        const nativeRes = listNativeZipEntries(node.nativePath);
        if (nativeRes.ok) {
          setZipEntries(
            nativeRes.entries.map((entry) => ({
              name: entry.name,
              size: entry.size,
              isDir: entry.isDir,
              date: new Date(),
            }))
          );
          setZipLoading(false);
        } else {
          const res = readNativeFileBlob(node.nativePath, 'application/zip');
          if (res.ok && res.blob) {
            inspectZipBlob(res.blob)
              .then((entries) => setZipEntries(entries))
              .catch(() => setZipEntries([]))
              .finally(() => setZipLoading(false));
          } else {
            setZipEntries([]);
            if (nativeRes.error || res.error) setNativeError(nativeRes.error || res.error || null);
            setZipLoading(false);
          }
        }
      } else if (node.hasBlob) {
        setZipLoading(true);
        getBlob(node.id)
          .then((b) => (b ? inspectZipBlob(b) : []))
          .then((entries) => setZipEntries(entries))
          .catch(() => setZipEntries([]))
          .finally(() => setZipLoading(false));
      }
    }
  }, [node?.id]);

  // Safe image/svg+xml Blob URL for live SVG preview (updates when user edits SVG code)
  useEffect(() => {
    if (!isSvg || !textDraft) {
      setSvgBlobUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      return;
    }
    const blob = new Blob([textDraft], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    setSvgBlobUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return url;
    });
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [isSvg, textDraft]);

  // Safe per-file persistent storage bridge for sandboxed HTML preview (keeps allow-same-origin disabled)
  const htmlStoreKey = node ? node.id : '';
  useEffect(() => {
    if (!isHtml || !node || !htmlStoreKey) {
      setHtmlSnapshotReady(false);
      return;
    }
    let cancelled = false;
    htmlDirtySinceLoadRef.current = false;
    htmlReadyCountRef.current = 0;
    const syncLocal = loadInitialHtmlLocalSync(htmlStoreKey);
    const initialSync: HtmlStorageSnapshot = { local: syncLocal, idb: {} };
    latestHtmlSnapshotRef.current = initialSync;
    setHtmlSnapshot(initialSync);
    setHtmlSnapshotReady(false);
    loadHtmlStorageSnapshot(htmlStoreKey)
      .then((snap) => {
        if (cancelled) return;
        latestHtmlSnapshotRef.current = snap;
        setHtmlSnapshot(snap);
        setHtmlSnapshotReady(true);
      })
      .catch(() => {
        if (cancelled) return;
        setHtmlSnapshotReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [isHtml, node?.id, htmlStoreKey, htmlReloadKey]);

  useEffect(() => {
    if (!isHtml || !node || !htmlStoreKey) return;
    const onMessage = (e: MessageEvent) => {
      const iframeWin = htmlIframeRef.current?.contentWindow;
      if (!iframeWin || e.source !== iframeWin) return;
      const msg = e.data;
      if (!msg || typeof msg !== 'object' || msg.__fsfmStore !== true) return;
      if ((msg.action === 'saveLocal' || msg.action === 'save') && msg.data && typeof msg.data === 'object') {
        const cleanLocal: Record<string, string> = {};
        for (const k of Object.keys(msg.data)) {
          cleanLocal[k] = String(msg.data[k]);
        }
        latestHtmlSnapshotRef.current = {
          ...latestHtmlSnapshotRef.current,
          local: cleanLocal,
        };
        htmlDirtySinceLoadRef.current = true;
        persistHtmlLocal(htmlStoreKey, cleanLocal);
      } else if (msg.action === 'saveIdb' && msg.data && typeof msg.data === 'object') {
        latestHtmlSnapshotRef.current = {
          ...latestHtmlSnapshotRef.current,
          idb: msg.data,
        };
        htmlDirtySinceLoadRef.current = true;
        persistHtmlIdb(htmlStoreKey, msg.data);
      } else if (msg.action === 'ready') {
        htmlReadyCountRef.current += 1;
        // If the HTML game triggered a self-reload/form submit after saving,
        // Chromium reloads the original srcDoc string — re-hydrate with fresh saved state.
        if (htmlReadyCountRef.current > 1 && htmlDirtySinceLoadRef.current) {
          htmlDirtySinceLoadRef.current = false;
          htmlReadyCountRef.current = 0;
          setHtmlSnapshot({ ...latestHtmlSnapshotRef.current });
          setHtmlReloadKey((k) => k + 1);
        }
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [isHtml, node?.id, htmlStoreKey]);

  const htmlPreviewSrcDoc = useMemo(() => {
    if (!isHtml || !node || !htmlSnapshotReady) return '';
    return buildHtmlWithStorageShim(textDraft, htmlSnapshot);
  }, [isHtml, node?.id, textDraft, htmlSnapshot, htmlSnapshotReady, htmlReloadKey]);

  const exitHtmlFullscreen = () => {
    setHtmlFullscreen(false);
    setNativeImmersiveFullscreen(false);
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const enterHtmlFullscreen = () => {
    setHtmlFullscreen(true);
    setNativeImmersiveFullscreen(true);
    document.documentElement.requestFullscreen?.().catch(() => {});
  };

  // Sync browser fullscreenchange and always restore status bar on unmount
  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement && htmlFullscreen) {
        setHtmlFullscreen(false);
        setNativeImmersiveFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
    };
  }, [htmlFullscreen]);

  useEffect(() => {
    return () => {
      setNativeImmersiveFullscreen(false);
      if (document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {});
      }
    };
  }, []);

  // Expose native Android back interception (exit fullscreen first)
  useEffect(() => {
    if (!backRef) return;
    if (!node) {
      backRef.current = null;
      return;
    }
    backRef.current = () => {
      if (htmlFullscreen) {
        exitHtmlFullscreen();
        return true;
      }
      setNativeImmersiveFullscreen(false);
      onClose();
      return true;
    };
    return () => {
      backRef.current = null;
    };
  }, [backRef, node, htmlFullscreen, onClose]);

  // Keyboard shortcuts (images only for ArrowLeft / ArrowRight when viewing images)
  useEffect(() => {
    if (!node) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (htmlFullscreen) exitHtmlFullscreen();
        else onClose();
      }
      if (isRasterImage || isSvg) {
        if (e.key === 'ArrowLeft' && hasPrevImg) {
          onSelectNode(imageGallery[currentImgIdx - 1]);
        }
        if (e.key === 'ArrowRight' && hasNextImg) {
          onSelectNode(imageGallery[currentImgIdx + 1]);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    node,
    isRasterImage,
    isSvg,
    hasPrevImg,
    hasNextImg,
    currentImgIdx,
    imageGallery,
    onClose,
    onSelectNode,
    htmlFullscreen,
  ]);

  if (!node) return null;

  // Dedicated full-screen Video Player
  if (category === 'videos' && !editable) {
    return (
      <VideoPlayer
        node={node}
        previewUrl={previewUrl}
        playlist={videoPlaylist.length > 0 ? videoPlaylist : [node]}
        onSelectNode={onSelectNode}
        onClose={() => {
          setNativeImmersiveFullscreen(false);
          onClose();
        }}
        onOpenProperties={onOpenProperties}
      />
    );
  }

  // Dedicated full-screen Music Player
  if (category === 'audio' && !editable) {
    return (
      <MusicPlayer
        node={node}
        previewUrl={previewUrl}
        playlist={audioPlaylist.length > 0 ? audioPlaylist : [node]}
        onSelectNode={onSelectNode}
        onClose={onClose}
        onOpenProperties={onOpenProperties}
      />
    );
  }

  // Dedicated full-screen 3D GLB/GLTF Model Viewer
  if (isGlb) {
    return (
      <div
        className="fixed inset-0 z-50 flex flex-col bg-[#0F141D]"
        role="dialog"
        aria-modal="true"
        aria-label={`3D Preview ${node.name}`}
      >
        <div className="pt-safe bg-white dark:bg-[#161B22] border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="h-14 px-3 sm:px-4 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="font-display text-[15px] font-semibold text-slate-900 dark:text-white truncate">
                {node.name}
              </h2>
              <p className="text-[12px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
                3D Model · {formatBytes(node.size)} · {formatDateExact(node.modifiedAt)}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                onClick={() => onOpenProperties(node)}
                title="File properties"
                className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Info className="w-4 h-4" />
              </button>
              <button
                onClick={onClose}
                title="Close preview"
                className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
        <div className="flex-1 min-h-0 relative">
          {activeBlob ? (
            <GlbViewer blob={activeBlob} filename={node.name} />
          ) : nativeError ? (
            <div className="h-full flex items-center justify-center p-6 text-sm text-amber-300">
              {nativeError}
            </div>
          ) : (
            <div className="h-full flex items-center justify-center text-sm text-slate-400">
              Loading 3D model…
            </div>
          )}
        </div>
      </div>
    );
  }

  // Dedicated full-screen CBZ Comic Reader
  if (isCbz) {
    return activeBlob ? (
      <ComicReader
        blob={activeBlob}
        filename={node.name}
        onClose={onClose}
      />
    ) : (
      <div
        className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#0B0E14] text-slate-300 gap-3"
        role="dialog"
        aria-modal="true"
      >
        <div className="text-sm">{nativeError || 'Opening comic archive…'}</div>
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white"
        >
          Close
        </button>
      </div>
    );
  }

  // Dedicated full-screen FolioPressStudio (.fps) Book & Manga Reader
  if (isFps) {
    return activeBlob ? (
      <FpsReader
        blob={activeBlob}
        filename={node.name}
        onClose={onClose}
        onOpenAsZip={onOpenAsZip ? () => onOpenAsZip(node) : undefined}
        onExtractZip={() => onExtractZip(node)}
      />
    ) : (
      <div
        className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#1E1D1A] text-[#EBE6DC] gap-3"
        role="dialog"
        aria-modal="true"
      >
        <div className="text-sm">{nativeError || 'Opening FolioPressStudio book…'}</div>
        <div className="flex items-center gap-2">
          {onOpenAsZip && (
            <button
              type="button"
              onClick={() => onOpenAsZip(node)}
              className="px-4 py-2 rounded-lg bg-[#322F29] hover:bg-[#423E36] text-xs font-semibold text-[#EBE6DC]"
            >
              Inspect as ZIP
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-[#322F29] hover:bg-[#423E36] text-xs font-semibold text-[#EBE6DC]"
          >
            Close
          </button>
        </div>
      </div>
    );
  }

  const apkIconUrl = isApk && node.nativePath ? getNativeApkIconUrl(node.nativePath) : null;

  const canShowHexFallback = !isPdf && !isDocx && !isSheet && !editable && !isRasterImage && !isSvg && !isGlb && !isCbz && !isFps && !isZip && !isApk && category !== 'audio' && category !== 'videos';

  const handleSaveCurrent = () => {
    if (!textDirty) return;
    onSaveText(node.id, textDraft);
    setTextDirty(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-white dark:bg-[#161B22]"
      role="dialog"
      aria-modal="true"
      aria-label={`Preview ${node.name}`}
    >
      <div className="w-full h-full flex flex-col overflow-hidden">
        {/* Top Full-Screen Bar (hidden during HTML immersive fullscreen) */}
        {!(isHtml && viewMode === 'preview' && htmlFullscreen) && (
        <div className="pt-safe bg-white dark:bg-[#161B22] border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="h-14 px-3 sm:px-4 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="font-display text-[15px] font-semibold text-slate-900 dark:text-white truncate">
              {node.name}
            </h2>
            <p className="text-[12px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
              {formatBytes(node.size)}
              {isVisualImage && imageGallery.length > 1 && currentImgIdx >= 0
                ? ` · ${currentImgIdx + 1} / ${imageGallery.length}`
                : ''}
              {node.dimensions ? ` · ${node.dimensions}` : ''}
              {node.durationLabel ? ` · ${node.durationLabel}` : ''}
              {` · ${formatDateExact(node.modifiedAt)}`}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Contextual mode switchers */}
            {isCsv && (
              <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 mr-1">
                <button
                  onClick={() => setViewMode('table')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium ${
                    viewMode === 'table'
                      ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Table2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Table</span>
                </button>
                <button
                  onClick={() => setViewMode('editor')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium ${
                    viewMode === 'editor'
                      ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Code2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Code</span>
                </button>
              </div>
            )}

            {(isMd || isHtml || isSvg) && (
              <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 mr-1">
                <button
                  onClick={() => setViewMode('editor')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium ${
                    viewMode === 'editor'
                      ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Code2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Code</span>
                </button>
                <button
                  onClick={() => setViewMode('preview')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium ${
                    viewMode === 'preview'
                      ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Preview</span>
                </button>
              </div>
            )}

            {isApk && activeBlob && (
              <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 mr-1">
                <button
                  onClick={() => setViewMode('details')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium ${
                    viewMode === 'details'
                      ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  Info
                </button>
                <button
                  onClick={() => setViewMode('hex')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium ${
                    viewMode === 'hex'
                      ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  Hex
                </button>
              </div>
            )}

            {isHtml && viewMode === 'preview' && (
              <>
                <button
                  onClick={() => setHtmlReloadKey((k) => k + 1)}
                  title="Reload HTML preview"
                  className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
                <button
                  onClick={enterHtmlFullscreen}
                  title="Fullscreen (hide status bar)"
                  className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Maximize2 className="w-4 h-4" />
                </button>
              </>
            )}

            {isVisualImage && (
              <>
                {isSvg && (
                  <div className="hidden sm:flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 mr-1">
                    {(['checker', 'white', 'dark'] as const).map((bg) => (
                      <button
                        key={bg}
                        type="button"
                        onClick={() => setSvgBg(bg)}
                        title={`${bg} background`}
                        className={`px-2 py-1 rounded-md text-[11px] font-medium capitalize ${
                          svgBg === bg
                            ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-white shadow-xs'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {bg === 'checker' ? 'Grid' : bg}
                      </button>
                    ))}
                  </div>
                )}
                <button
                  onClick={() =>
                    setZoom((z) => {
                      const next = Math.max(1, Number((z - 0.5).toFixed(2)));
                      if (next <= 1) setPan({ x: 0, y: 0 });
                      return next;
                    })
                  }
                  title="Zoom out"
                  className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setZoom(1);
                    setPan({ x: 0, y: 0 });
                  }}
                  title="Reset zoom"
                  className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 w-11 text-center hover:text-slate-800 dark:hover:text-white"
                >
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  onClick={() => setZoom((z) => Math.min(5, Number((z + 0.5).toFixed(2))))}
                  title="Zoom in"
                  className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setRotation((r) => (r + 90) % 360)}
                  title="Rotate 90°"
                  className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <RotateCw className="w-4 h-4" />
                </button>
                <div className="h-5 w-px bg-slate-200 dark:bg-slate-700 mx-0.5" />
              </>
            )}

            {editable && (
              <button
                onClick={handleSaveCurrent}
                disabled={!textDirty}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#1D6FD8] text-white hover:bg-blue-700 disabled:opacity-40 disabled:pointer-events-none"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save</span>
              </button>
            )}

            {node.nativePath && (
              <button
                onClick={() => openNativeFileExternally(node.nativePath!, node.mimeType)}
                title="Open with Android app"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Open With</span>
              </button>
            )}
            <button
              onClick={() => onOpenProperties(node)}
              title="File properties"
              className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Info className="w-4 h-4" />
            </button>
            <button
              onClick={onClose}
              title="Close preview"
              className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          </div>
        </div>
        )}

        {/* Viewer Body */}
        <div className="flex-1 min-h-0 overflow-auto explorer-scroll relative bg-slate-50 dark:bg-[#0E1117] pb-safe">
          {nativeError && (
            <div className="m-4 p-4 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm text-amber-800 dark:text-amber-200">
              <span>{nativeError}</span>
              {node.nativePath && (
                <button
                  onClick={() => openNativeFileExternally(node.nativePath!, node.mimeType)}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1D6FD8] text-white text-xs font-semibold shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open With</span>
                </button>
              )}
            </div>
          )}
          {/* 1. PDF Reader (pdfjs-dist canvas) */}
          {isPdf && (
            activeBlob ? (
              <PdfReader blob={activeBlob} filename={node.name} />
            ) : (
              <div className="min-h-[420px] flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
                Preparing PDF viewer…
              </div>
            )
          )}

          {/* 2. Word Document Reader (.docx) */}
          {isDocx && (
            activeBlob ? (
              <DocxReader blob={activeBlob} filename={node.name} />
            ) : (
              <div className="min-h-[420px] flex items-center justify-center p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                Upload a real `.docx` file to read its formatted content inline.
              </div>
            )
          )}

          {/* 3. Spreadsheet Reader (.xlsx, .xls, .ods, and .csv/.tsv in Table mode) */}
          {isSheet && (!isCsv || viewMode === 'table') && (
            <SpreadsheetReader
              blob={activeBlob}
              textContent={isCsv ? textDraft : undefined}
              filename={node.name}
            />
          )}

          {/* 4. Raster & SVG Image Viewer with Pinch, Double-Tap, Drag Pan, Swipe & Wheel Zoom */}
          {isVisualImage && (
            <div
              className={`w-full h-full min-h-[420px] flex items-center justify-center p-4 sm:p-6 relative overflow-hidden select-none touch-none ${
                zoom > 1 ? (isDragging ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-zoom-in'
              }`}
              onWheel={(e) => {
                e.preventDefault();
                const delta = e.deltaY < 0 ? 0.35 : -0.35;
                setZoom((z) => {
                  const next = Math.min(5, Math.max(1, Number((z + delta).toFixed(2))));
                  if (next <= 1) setPan({ x: 0, y: 0 });
                  return next;
                });
              }}
              onDoubleClick={() => {
                if (zoom > 1.05) {
                  setZoom(1);
                  setPan({ x: 0, y: 0 });
                } else {
                  setZoom(2.5);
                }
              }}
              onTouchStart={(e) => {
                if (e.touches.length === 2) {
                  const dx = e.touches[0].clientX - e.touches[1].clientX;
                  const dy = e.touches[0].clientY - e.touches[1].clientY;
                  pinchRef.current = { dist: Math.hypot(dx, dy) || 1, startZoom: zoom };
                  dragRef.current = null;
                  swipeRef.current = null;
                  setSwipeOffsetX(0);
                  setIsDragging(false);
                } else if (e.touches.length === 1) {
                  const now = Date.now();
                  if (now - lastTapRef.current < 280) {
                    lastTapRef.current = 0;
                    swipeRef.current = null;
                    setSwipeOffsetX(0);
                    if (zoom > 1.05) {
                      setZoom(1);
                      setPan({ x: 0, y: 0 });
                    } else {
                      setZoom(2.5);
                    }
                    return;
                  }
                  lastTapRef.current = now;
                  if (zoom > 1.05) {
                    dragRef.current = {
                      x: e.touches[0].clientX,
                      y: e.touches[0].clientY,
                      startPanX: pan.x,
                      startPanY: pan.y,
                    };
                    setIsDragging(true);
                  } else {
                    swipeRef.current = {
                      x: e.touches[0].clientX,
                      y: e.touches[0].clientY,
                      locked: null,
                    };
                  }
                }
              }}
              onTouchMove={(e) => {
                if (e.touches.length === 2 && pinchRef.current) {
                  const dx = e.touches[0].clientX - e.touches[1].clientX;
                  const dy = e.touches[0].clientY - e.touches[1].clientY;
                  const dist = Math.hypot(dx, dy);
                  const next = Math.min(
                    5,
                    Math.max(1, pinchRef.current.startZoom * (dist / pinchRef.current.dist))
                  );
                  setZoom(next);
                  if (next <= 1.02) setPan({ x: 0, y: 0 });
                } else if (e.touches.length === 1 && dragRef.current && zoom > 1.05) {
                  setPan({
                    x: dragRef.current.startPanX + (e.touches[0].clientX - dragRef.current.x),
                    y: dragRef.current.startPanY + (e.touches[0].clientY - dragRef.current.y),
                  });
                } else if (e.touches.length === 1 && swipeRef.current && zoom <= 1.05) {
                  const dx = e.touches[0].clientX - swipeRef.current.x;
                  const dy = e.touches[0].clientY - swipeRef.current.y;
                  if (!swipeRef.current.locked && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) {
                    swipeRef.current.locked = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
                  }
                  if (swipeRef.current.locked === 'x') {
                    // Add light edge resistance when no neighbor image exists
                    const resist =
                      (dx > 0 && !hasPrevImg) || (dx < 0 && !hasNextImg) ? 0.25 : 0.85;
                    setSwipeOffsetX(dx * resist);
                  }
                }
              }}
              onTouchEnd={(e) => {
                if (e.touches.length < 2) pinchRef.current = null;
                if (e.touches.length === 0) {
                  if (swipeRef.current && swipeRef.current.locked === 'x' && zoom <= 1.05) {
                    const finalDx = swipeOffsetX;
                    if (finalDx < -60 && hasNextImg) {
                      onSelectNode(imageGallery[currentImgIdx + 1]);
                    } else if (finalDx > 60 && hasPrevImg) {
                      onSelectNode(imageGallery[currentImgIdx - 1]);
                    }
                  }
                  swipeRef.current = null;
                  setSwipeOffsetX(0);
                  dragRef.current = null;
                  setIsDragging(false);
                }
              }}
              onMouseDown={(e) => {
                if (zoom <= 1 || e.button !== 0) return;
                dragRef.current = {
                  x: e.clientX,
                  y: e.clientY,
                  startPanX: pan.x,
                  startPanY: pan.y,
                };
                setIsDragging(true);
              }}
              onMouseMove={(e) => {
                if (!dragRef.current || zoom <= 1) return;
                setPan({
                  x: dragRef.current.startPanX + (e.clientX - dragRef.current.x),
                  y: dragRef.current.startPanY + (e.clientY - dragRef.current.y),
                });
              }}
              onMouseUp={() => {
                dragRef.current = null;
                setIsDragging(false);
              }}
              onMouseLeave={() => {
                dragRef.current = null;
                setIsDragging(false);
              }}
            >
              {(() => {
                const imgSrc = isSvg ? svgBlobUrl || previewUrl : previewUrl;
                const svgBgStyle =
                  isSvg && svgBg === 'checker'
                    ? {
                        backgroundImage:
                          'linear-gradient(45deg, #cbd5e1 25%, transparent 25%), linear-gradient(-45deg, #cbd5e1 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #cbd5e1 75%), linear-gradient(-45deg, transparent 75%, #cbd5e1 75%)',
                        backgroundSize: '16px 16px',
                        backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
                        backgroundColor: '#f1f5f9',
                      }
                    : isSvg && svgBg === 'white'
                      ? { backgroundColor: '#ffffff' }
                      : isSvg && svgBg === 'dark'
                        ? { backgroundColor: '#0f172a' }
                        : undefined;
                return imgSrc ? (
                  <div
                    style={{
                      transform: `translate(${pan.x + swipeOffsetX}px, ${pan.y}px) scale(${zoom}) rotate(${rotation}deg)`,
                      transition:
                        isDragging || pinchRef.current || swipeRef.current?.locked === 'x'
                          ? 'none'
                          : 'transform 180ms cubic-bezier(0.16, 1, 0.3, 1)',
                      ...svgBgStyle,
                    }}
                    className={`flex items-center justify-center pointer-events-none select-none ${
                      isSvg ? 'p-4 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm min-w-[200px] min-h-[200px]' : ''
                    }`}
                  >
                    <img
                      src={imgSrc}
                      alt={node.name}
                      draggable={false}
                      referrerPolicy="no-referrer"
                      className={`max-w-full max-h-[76vh] object-contain ${
                        isSvg ? 'min-w-[160px] min-h-[160px]' : 'rounded-lg shadow-sm'
                      }`}
                    />
                  </div>
                ) : (
                  <div className="text-sm text-slate-500 dark:text-slate-400">
                    Preview unavailable for this image file.
                  </div>
                );
              })()}

              {isSvg && (
                <div className="sm:hidden absolute bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-1 p-1 rounded-lg bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 shadow-md">
                  {(['checker', 'white', 'dark'] as const).map((bg) => (
                    <button
                      key={bg}
                      type="button"
                      onClick={() => setSvgBg(bg)}
                      className={`px-2.5 py-1 rounded text-[11px] font-medium capitalize ${
                        svgBg === bg ? 'bg-blue-600 text-white' : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {bg === 'checker' ? 'Grid' : bg}
                    </button>
                  ))}
                </div>
              )}

              {zoom <= 1.05 && hasPrevImg && (
                <button
                  onClick={() => onSelectNode(imageGallery[currentImgIdx - 1])}
                  aria-label="Previous image"
                  className="absolute left-3 sm:left-4 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 shadow-md hover:bg-white dark:hover:bg-slate-800"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
              )}
              {zoom <= 1.05 && hasNextImg && (
                <button
                  onClick={() => onSelectNode(imageGallery[currentImgIdx + 1])}
                  aria-label="Next image"
                  className="absolute right-3 sm:right-4 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 shadow-md hover:bg-white dark:hover:bg-slate-800"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              )}
            </div>
          )}

          {/* 6. Markdown Rendered Preview */}
          {isMd && viewMode === 'preview' && (
            <div className="p-6 sm:p-10 bg-white dark:bg-[#161B22] min-h-full">
              <article className="max-w-3xl mx-auto text-[15px] leading-relaxed text-slate-800 dark:text-slate-200 [&_h1]:font-display [&_h1]:text-2xl [&_h1]:font-bold [&_h1]:mb-4 [&_h1]:pb-2 [&_h1]:border-b [&_h1]:border-slate-200 [&_h1]:dark:border-slate-800 [&_h2]:font-display [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:mt-6 [&_h2]:mb-2 [&_h3]:font-semibold [&_h3]:mt-4 [&_h3]:mb-1.5 [&_p]:mb-3 [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:mb-3 [&_ol]:list-decimal [&_ol]:pl-6 [&_ol]:mb-3 [&_li]:mb-1 [&_code]:font-mono [&_code]:text-[13px] [&_code]:bg-slate-100 [&_code]:dark:bg-slate-800 [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:rounded [&_pre]:bg-slate-900 [&_pre]:text-slate-100 [&_pre]:p-4 [&_pre]:rounded-lg [&_pre]:overflow-x-auto [&_pre]:my-4 [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_blockquote]:border-l-2 [&_blockquote]:border-slate-300 [&_blockquote]:pl-4 [&_blockquote]:italic [&_blockquote]:text-slate-500 [&_table]:w-full [&_table]:border-collapse [&_table]:my-4 [&_td]:border [&_td]:border-slate-200 [&_td]:dark:border-slate-700 [&_td]:px-3 [&_td]:py-1.5 [&_th]:border [&_th]:border-slate-200 [&_th]:dark:border-slate-700 [&_th]:px-3 [&_th]:py-1.5 [&_th]:bg-slate-50 [&_th]:dark:bg-slate-800 [&_a]:text-blue-600 [&_a]:underline">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>
                  {textDraft || '*Empty Markdown file*'}
                </ReactMarkdown>
              </article>
            </div>
          )}

          {/* 7. HTML Sandboxed Interactive Live Preview (no allow-same-origin keeps parent bridge isolated) */}
          {isHtml && viewMode === 'preview' && (
            <div
              className={
                htmlFullscreen
                  ? 'fixed inset-0 z-[60] flex flex-col bg-white'
                  : 'w-full h-full min-h-[460px] flex flex-col bg-white dark:bg-[#0E1117]'
              }
            >
              {textLoading || !htmlSnapshotReady ? (
                <div className="flex-1 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
                  Loading HTML file…
                </div>
              ) : (
                <iframe
                  ref={htmlIframeRef}
                  key={`${node.id}-${htmlReloadKey}`}
                  title={`Preview ${node.name}`}
                  sandbox="allow-scripts allow-forms allow-modals allow-downloads allow-pointer-lock"
                  srcDoc={htmlPreviewSrcDoc}
                  className="w-full h-full flex-1 min-h-[460px] border-0 bg-white"
                />
              )}
              {htmlFullscreen && (
                <button
                  type="button"
                  onClick={exitHtmlFullscreen}
                  title="Exit fullscreen"
                  aria-label="Exit fullscreen"
                  className="fixed top-3 right-3 z-[65] p-2.5 rounded-full bg-black/55 text-white opacity-40 hover:opacity-100 transition-opacity shadow-lg"
                >
                  <Minimize2 className="w-4 h-4" />
                </button>
              )}
            </div>
          )}

          {/* 8. CodeMirror 6 Syntax-Highlighted Code & Text Editor */}
          {editable &&
            !isPdf &&
            !isDocx &&
            ((!isSheet && !isMd && !isHtml && !isSvg) || viewMode === 'editor') && (
              textLoading ? (
                <div className="min-h-[420px] flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
                  Loading file contents…
                </div>
              ) : (
                <CodeEditor
                  filename={node.name}
                  value={textDraft}
                  dirty={textDirty}
                  onChange={(next) => {
                    setTextDraft(next);
                    setTextDirty(true);
                  }}
                  onSave={handleSaveCurrent}
                />
              )
            )}



          {/* 11. ZIP Archive Inspector */}
          {isZip && (
            <div className="p-6 max-w-3xl mx-auto space-y-4">
              <div className="flex items-center justify-between gap-4 bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-lg bg-orange-50 dark:bg-orange-500/10 text-orange-600 dark:text-orange-400 flex items-center justify-center shrink-0">
                    <FileArchive className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[14px] font-semibold text-slate-900 dark:text-white truncate">
                      {node.name}
                    </div>
                    <div className="text-[12px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      ZIP Archive · {formatBytes(node.size)}
                    </div>
                  </div>
                </div>
                {(node.hasBlob || node.nativePath) && (
                  <button
                    onClick={() => {
                      onExtractZip(node);
                      onClose();
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[#1D6FD8] text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
                  >
                    <FolderOpen className="w-4 h-4" />
                    <span>Extract Here</span>
                  </button>
                )}
              </div>

              {(node.hasBlob || node.nativePath) ? (
                <div className="bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                  {zipLoading ? (
                    <div className="p-6 text-sm text-slate-500 dark:text-slate-400">
                      Reading archive contents…
                    </div>
                  ) : zipEntries && zipEntries.length > 0 ? (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
                      {zipEntries.map((entry) => {
                        const isApkEntry = !entry.isDir && entry.name.toLowerCase().endsWith('.apk');
                        const handleInstallZippedApk = () => {
                          if (!node.nativePath) {
                            onNotify?.('APK installation is available in the Android app');
                            return;
                          }
                          onNotify?.('Extracting APK for install…');
                          const res = installNativeApkFromZip(node.nativePath, entry.name);
                          if (!res.ok) {
                            onNotify?.(res.error || 'Could not install APK');
                          } else if (res.needsPermission) {
                            onNotify?.('Allow "Install unknown apps" for FS File Manager, then tap again');
                          }
                        };

                        return (
                          <div
                            key={entry.name}
                            onClick={isApkEntry ? handleInstallZippedApk : undefined}
                            className={`flex items-center justify-between gap-3 px-4 py-2.5 text-[13px] ${
                              isApkEntry
                                ? 'cursor-pointer hover:bg-emerald-50/70 dark:hover:bg-emerald-500/10'
                                : ''
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              {entry.isDir ? (
                                <Folder className="w-4 h-4 text-amber-500 shrink-0" />
                              ) : isApkEntry ? (
                                <Package className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                              ) : (
                                <FileArchive className="w-4 h-4 text-slate-400 shrink-0" />
                              )}
                              <span
                                className={`font-mono truncate ${
                                  isApkEntry
                                    ? 'text-emerald-700 dark:text-emerald-300 font-medium'
                                    : 'text-slate-800 dark:text-slate-200'
                                }`}
                              >
                                {entry.name}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              {!entry.isDir && (
                                <span className="font-mono tabular-nums text-[12px] text-slate-400">
                                  {formatBytes(entry.size)}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="p-6 text-sm text-slate-500 dark:text-slate-400">
                      No entries found in this archive.
                    </div>
                  )}
                </div>
              ) : (
                <div className="bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-sm text-slate-500 dark:text-slate-400 text-center">
                  Sample archive entry. Compress files inside FS File Manager or upload a real `.zip` file to browse and extract its contents.
                </div>
              )}
            </div>
          )}

          {/* 12. APK Package Inspector (+ optional Hex view) */}
          {isApk && (
            viewMode === 'hex' && activeBlob ? (
              <HexViewer blob={activeBlob} totalSize={node.size} />
            ) : (
              <div className="p-6 max-w-xl mx-auto">
                <div className="bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
                  <div className="flex items-center gap-4">
                    <div className="w-14 h-14 rounded-2xl bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0 overflow-hidden">
                      {apkIconUrl && !apkIconFailed ? (
                        <img
                          src={apkIconUrl}
                          alt={node.name}
                          onError={() => setApkIconFailed(true)}
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <Package className="w-7 h-7" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white truncate">
                        {node.name}
                      </h3>
                      <p className="text-[12.5px] font-mono text-slate-500 dark:text-slate-400 truncate">
                        {node.apkMeta?.packageName || 'Android Application Package'}
                      </p>
                    </div>
                  </div>

                  {node.nativePath && (
                    <button
                      type="button"
                      onClick={() => {
                        const res = installNativeApk(node.nativePath!);
                        if (!res.ok) {
                          onNotify?.(res.error || 'Could not launch APK installer');
                        } else if (res.needsPermission) {
                          onNotify?.('Allow "Install unknown apps" for FS File Manager, then tap Install again');
                        }
                      }}
                      className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
                    >
                      <Package className="w-4 h-4" />
                      <span>Install APK</span>
                    </button>
                  )}

                  {node.apkMeta && (
                    <>
                      <div className="grid grid-cols-2 gap-4 pt-4 border-t border-slate-100 dark:border-slate-800 text-[13px]">
                        <div>
                          <div className="text-slate-400 dark:text-slate-500 text-[12px]">Version</div>
                          <div className="font-mono font-medium text-slate-900 dark:text-white">
                            {node.apkMeta.versionName} ({node.apkMeta.versionCode})
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400 dark:text-slate-500 text-[12px]">Minimum OS</div>
                          <div className="font-medium text-slate-900 dark:text-white">
                            {node.apkMeta.minSdk}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400 dark:text-slate-500 text-[12px]">Package Size</div>
                          <div className="font-mono tabular-nums font-medium text-slate-900 dark:text-white">
                            {formatBytes(node.size)}
                          </div>
                        </div>
                      </div>

                      <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
                        <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-slate-700 dark:text-slate-300 mb-2">
                          <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                          <span>Requested Permissions</span>
                        </div>
                        <ul className="space-y-1 text-[12.5px] font-mono text-slate-600 dark:text-slate-400">
                          {node.apkMeta.permissions.map((perm) => (
                            <li key={perm}>{perm}</li>
                          ))}
                        </ul>
                      </div>
                    </>
                  )}
                </div>
              </div>
            )
          )}

          {/* 13. Universal Binary Hex Viewer Fallback */}
          {canShowHexFallback && (
            activeBlob ? (
              <HexViewer blob={activeBlob} totalSize={node.size} />
            ) : (
              <div className="min-h-[380px] flex flex-col items-center justify-center p-8 text-center">
                <div className="w-16 h-16 rounded-2xl bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center mb-4 font-mono text-sm font-semibold uppercase">
                  {rawExt || 'BIN'}
                </div>
                <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                  {node.name}
                </h3>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  {formatBytes(node.size)} · {node.mimeType}
                </p>
                {node.nativePath && (
                  <button
                    onClick={() => openNativeFileExternally(node.nativePath!, node.mimeType)}
                    className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-[#1D6FD8] text-white hover:bg-blue-700"
                  >
                    <ExternalLink className="w-4 h-4" />
                    <span>Open With App</span>
                  </button>
                )}
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
};
