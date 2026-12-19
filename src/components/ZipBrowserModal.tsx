import React, { useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronRight,
  Code2,
  Eye,
  FileArchive,
  FolderInput,
  FolderOpen,
  LayoutGrid,
  List,
  Maximize2,
  Minimize2,
  Package,
  Search,
  X,
} from 'lucide-react';
import { FileNode } from '../types/fs';
import { getBlob } from '../db/storage';
import {
  detectCategory,
  formatBytes,
  getExtension,
  inferMimeType,
  isTextEditable,
} from '../utils/format';
import {
  extractNativeZipEntryToCache,
  getNativeMediaUrl,
  listNativeZipEntries,
  openNativeFileExternally,
  readNativeFileBlob,
  readNativeZipEntryText,
  setNativeImmersiveFullscreen,
} from '../utils/nativeFs';
import { FileIcon } from './FileIcon';
import { ApkPromptTarget } from './ApkInstallModal';
import {
  buildHtmlWithStorageShim,
  HtmlStorageSnapshot,
  loadHtmlStorageSnapshot,
  loadInitialHtmlLocalSync,
  persistHtmlIdb,
  persistHtmlLocal,
} from '../utils/htmlStorageShim';

interface ZipEntryNormalized {
  /** Normalized forward-slash path, no leading slash, no trailing slash for files, trailing slash for dirs */
  path: string;
  size: number;
  compressedSize: number;
  isDir: boolean;
}

interface ZipRow {
  key: string;
  name: string;
  fullPath: string;
  isDir: boolean;
  size: number;
  childCount: number;
}

interface InlinePreviewState {
  name: string;
  fullPath: string;
  size: number;
  kind: 'text' | 'image' | 'html' | 'video' | 'audio' | 'unsupported';
  text?: string;
  mediaUrl?: string;
  htmlMode?: 'preview' | 'code';
}

interface ZipBrowserModalProps {
  node: FileNode | null;
  onClose: () => void;
  onExtractAll: (node: FileNode) => void;
  onMoveOutEntries?: (node: FileNode, entryPaths: string[], webZip: JSZip | null) => void;
  onPromptApk?: (target: ApkPromptTarget) => void;
  onNotify?: (msg: string) => void;
  backRef?: React.MutableRefObject<(() => boolean) | null>;
}

function normalizeEntryPath(raw: string, isDir: boolean): string {
  let cleaned = raw.replace(/\\/g, '/').replace(/^(\.\/)+/, '').replace(/^\/+/, '');
  cleaned = cleaned.replace(/\/+/g, '/');
  if (isDir) {
    cleaned = cleaned.replace(/\/+$/, '');
    return cleaned ? `${cleaned}/` : '';
  }
  return cleaned;
}

export const ZipBrowserModal: React.FC<ZipBrowserModalProps> = ({
  node,
  onClose,
  onExtractAll,
  onMoveOutEntries,
  onPromptApk,
  onNotify,
  backRef,
}) => {
  const [entries, setEntries] = useState<ZipEntryNormalized[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentDir, setCurrentDir] = useState('');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [preview, setPreview] = useState<InlinePreviewState | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [htmlFullscreen, setHtmlFullscreen] = useState(false);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());

  const webZipRef = useRef<JSZip | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const htmlIframeRef = useRef<HTMLIFrameElement>(null);
  const htmlDirtyRef = useRef(false);
  const htmlReadyCountRef = useRef(0);
  const latestHtmlSnapshotRef = useRef<HtmlStorageSnapshot>({ local: {}, idb: {} });
  const [htmlSnapshot, setHtmlSnapshot] = useState<HtmlStorageSnapshot>({ local: {}, idb: {} });
  const [htmlSnapshotReady, setHtmlSnapshotReady] = useState(false);
  const [htmlReloadKey, setHtmlReloadKey] = useState(0);

  const htmlStoreKey = node && preview?.kind === 'html' ? `zip:${node.id}:${preview.fullPath}` : '';

  useEffect(() => {
    if (!htmlStoreKey) {
      setHtmlSnapshotReady(false);
      return;
    }
    let cancelled = false;
    htmlDirtyRef.current = false;
    htmlReadyCountRef.current = 0;
    const syncLocal = loadInitialHtmlLocalSync(htmlStoreKey);
    const seed: HtmlStorageSnapshot = { local: syncLocal, idb: {} };
    latestHtmlSnapshotRef.current = seed;
    setHtmlSnapshot(seed);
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
  }, [htmlStoreKey, htmlReloadKey]);

  useEffect(() => {
    if (!htmlStoreKey) return;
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
        latestHtmlSnapshotRef.current = { ...latestHtmlSnapshotRef.current, local: cleanLocal };
        htmlDirtyRef.current = true;
        persistHtmlLocal(htmlStoreKey, cleanLocal);
      } else if (msg.action === 'saveIdb' && msg.data && typeof msg.data === 'object') {
        latestHtmlSnapshotRef.current = { ...latestHtmlSnapshotRef.current, idb: msg.data };
        htmlDirtyRef.current = true;
        persistHtmlIdb(htmlStoreKey, msg.data);
      } else if (msg.action === 'ready') {
        htmlReadyCountRef.current += 1;
        if (htmlReadyCountRef.current > 1 && htmlDirtyRef.current) {
          htmlDirtyRef.current = false;
          htmlReadyCountRef.current = 0;
          setHtmlSnapshot({ ...latestHtmlSnapshotRef.current });
          setHtmlReloadKey((k) => k + 1);
        }
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [htmlStoreKey]);

  const htmlPreviewSrcDoc = useMemo(() => {
    if (!preview || preview.kind !== 'html' || !htmlSnapshotReady) return '';
    return buildHtmlWithStorageShim(preview.text || '', htmlSnapshot);
  }, [preview, htmlSnapshot, htmlSnapshotReady, htmlReloadKey]);

  const cleanupObjectUrl = () => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
  };

  // Load archive entries when node changes
  useEffect(() => {
    setCurrentDir('');
    setSearchOpen(false);
    setSearchQuery('');
    setPreview(null);
    setHtmlFullscreen(false);
    setSelectedPaths(new Set());
    setError(null);
    setEntries([]);
    webZipRef.current = null;
    cleanupObjectUrl();
    setNativeImmersiveFullscreen(false);

    if (!node) return;
    let cancelled = false;
    setLoading(true);

    const loadArchive = async () => {
      try {
        if (node.nativePath) {
          const nativeRes = listNativeZipEntries(node.nativePath);
          if (nativeRes.ok) {
            const list: ZipEntryNormalized[] = nativeRes.entries
              .map((e) => ({
                path: normalizeEntryPath(e.name, e.isDir),
                size: Number(e.size) || 0,
                compressedSize: Number(e.compressedSize) || 0,
                isDir: Boolean(e.isDir),
              }))
              .filter((e) => e.path.length > 0);
            if (!cancelled) {
              setEntries(list);
              setLoading(false);
            }
            return;
          }
          // Fallback: read blob into JSZip
          const blobRes = readNativeFileBlob(node.nativePath, 'application/zip', 40 * 1024 * 1024);
          if (!blobRes.ok || !blobRes.blob) {
            if (!cancelled) {
              setError(nativeRes.error || blobRes.error || 'Could not open archive');
              setLoading(false);
            }
            return;
          }
          const zip = await JSZip.loadAsync(blobRes.blob);
          webZipRef.current = zip;
          const list: ZipEntryNormalized[] = [];
          zip.forEach((relPath, obj) => {
            const p = normalizeEntryPath(relPath, obj.dir);
            if (!p) return;
            const rawSize = (obj as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize || 0;
            list.push({ path: p, size: rawSize, compressedSize: 0, isDir: obj.dir });
          });
          if (!cancelled) {
            setEntries(list);
            setLoading(false);
          }
          return;
        }

        if (node.hasBlob) {
          const blob = await getBlob(node.id);
          if (!blob) {
            if (!cancelled) {
              setError('Archive data unavailable');
              setLoading(false);
            }
            return;
          }
          const zip = await JSZip.loadAsync(blob);
          webZipRef.current = zip;
          const list: ZipEntryNormalized[] = [];
          zip.forEach((relPath, obj) => {
            const p = normalizeEntryPath(relPath, obj.dir);
            if (!p) return;
            const rawSize = (obj as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize || 0;
            list.push({ path: p, size: rawSize, compressedSize: 0, isDir: obj.dir });
          });
          if (!cancelled) {
            setEntries(list);
            setLoading(false);
          }
          return;
        }

        if (!cancelled) {
          setError('Sample archive has no bundled contents. Upload or compress a real archive.');
          setLoading(false);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Not a valid ZIP archive');
          setLoading(false);
        }
      }
    };

    const timer = window.setTimeout(loadArchive, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      cleanupObjectUrl();
      setNativeImmersiveFullscreen(false);
    };
  }, [node?.id]);

  // Build rows for current directory (or search matches across whole archive)
  const rows = useMemo<ZipRow[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      const results: ZipRow[] = [];
      const seen = new Set<string>();
      for (const e of entries) {
        if (e.isDir) continue;
        const idx = e.path.lastIndexOf('/');
        const name = idx >= 0 ? e.path.slice(idx + 1) : e.path;
        if (name.toLowerCase().includes(q) || e.path.toLowerCase().includes(q)) {
          if (seen.has(e.path)) continue;
          seen.add(e.path);
          results.push({
            key: e.path,
            name,
            fullPath: e.path,
            isDir: false,
            size: e.size,
            childCount: 0,
          });
        }
      }
      return results.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    }

    const folderMap = new Map<string, Set<string>>();
    const files: ZipRow[] = [];
    const seenFiles = new Set<string>();

    const registerFolderChild = (folderName: string, childKey?: string) => {
      let set = folderMap.get(folderName);
      if (!set) {
        set = new Set<string>();
        folderMap.set(folderName, set);
      }
      if (childKey) set.add(childKey);
    };

    for (const e of entries) {
      if (!e.path.startsWith(currentDir)) continue;
      const rest = e.path.slice(currentDir.length);
      if (!rest) continue;

      const slashIdx = rest.indexOf('/');
      if (slashIdx >= 0) {
        const subName = rest.slice(0, slashIdx);
        if (!subName) continue;
        const after = rest.slice(slashIdx + 1);
        const directChild = after ? after.split('/')[0] : undefined;
        registerFolderChild(subName, directChild);
      } else if (e.isDir) {
        registerFolderChild(rest);
      } else if (!seenFiles.has(e.path)) {
        seenFiles.add(e.path);
        files.push({
          key: e.path,
          name: rest,
          fullPath: e.path,
          isDir: false,
          size: e.size,
          childCount: 0,
        });
      }
    }

    const folders: ZipRow[] = Array.from(folderMap.entries()).map(([name, children]) => ({
      key: `dir:${currentDir}${name}/`,
      name,
      fullPath: `${currentDir}${name}/`,
      isDir: true,
      size: 0,
      childCount: children.size,
    }));

    folders.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
    files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
    return [...folders, ...files];
  }, [entries, currentDir, searchQuery]);

  const breadcrumbs = useMemo(() => {
    const parts = currentDir.split('/').filter(Boolean);
    const list: Array<{ label: string; dir: string }> = [];
    let acc = '';
    for (const part of parts) {
      acc += `${part}/`;
      list.push({ label: part, dir: acc });
    }
    return list;
  }, [currentDir]);

  const totalFiles = useMemo(() => entries.filter((e) => !e.isDir).length, [entries]);
  const totalUncompressed = useMemo(
    () => entries.reduce((sum, e) => (e.isDir ? sum : sum + e.size), 0),
    [entries]
  );

  const handleGoUp = () => {
    if (!currentDir) return;
    const trimmed = currentDir.replace(/\/+$/, '');
    const idx = trimmed.lastIndexOf('/');
    setCurrentDir(idx >= 0 ? trimmed.slice(0, idx + 1) : '');
  };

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

  // Sync native back handler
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
      if (preview) {
        cleanupObjectUrl();
        setPreview(null);
        return true;
      }
      if (searchOpen) {
        setSearchOpen(false);
        setSearchQuery('');
        return true;
      }
      if (selectedPaths.size > 0) {
        setSelectedPaths(new Set());
        return true;
      }
      if (currentDir) {
        handleGoUp();
        return true;
      }
      onClose();
      return true;
    };
    return () => {
      backRef.current = null;
    };
  }, [backRef, node, htmlFullscreen, preview, searchOpen, selectedPaths.size, currentDir, onClose]);

  const handleOpenRow = async (row: ZipRow) => {
    if (!node) return;
    if (row.isDir) {
      setCurrentDir(row.fullPath);
      setSearchQuery('');
      return;
    }

    const ext = getExtension(row.name);
    const mime = inferMimeType(row.name);
    const cat = detectCategory(row.name, mime);

    // .APK inside ZIP -> show APK properties & Install / Cancel dialog first
    if (ext === 'apk') {
      if (!node.nativePath) {
        onNotify?.('APK installation is available in the Android app');
        return;
      }
      if (onPromptApk) {
        onPromptApk({
          node: makeRowFileNode(row),
          zipSource: { zipPath: node.nativePath, entryName: row.fullPath },
        });
      }
      return;
    }

    const isHtml = ext === 'html' || ext === 'htm' || ext === 'xhtml';
    const isImage = cat === 'images' || ext === 'svg';
    const isVideo = cat === 'videos';
    const isAudio = cat === 'audio';
    const fakeNode: FileNode = {
      id: `zip:${row.fullPath}`,
      name: row.name,
      kind: 'file',
      parentId: null,
      volumeId: node.volumeId,
      size: row.size,
      mimeType: mime,
      category: cat,
      createdAt: node.modifiedAt,
      modifiedAt: node.modifiedAt,
    };
    const canText = isHtml || ext === 'svg' || isTextEditable(fakeNode);

    cleanupObjectUrl();
    setPreviewLoading(true);
    setPreview(null);

    try {
      // Web mode (or fallback JSZip instance already loaded)
      if (webZipRef.current) {
        const zFile = webZipRef.current.file(row.fullPath);
        if (!zFile) throw new Error('Entry not found in archive');
        if (isImage || isVideo || isAudio) {
          const blob = await zFile.async('blob');
          const resolvedMime = ext === 'svg' ? 'image/svg+xml' : mime || 'application/octet-stream';
          const typedBlob = new Blob([blob], { type: resolvedMime });
          const url = URL.createObjectURL(typedBlob);
          objectUrlRef.current = url;
          setPreview({
            name: row.name,
            fullPath: row.fullPath,
            size: row.size || blob.size,
            kind: isImage ? 'image' : isVideo ? 'video' : 'audio',
            mediaUrl: url,
          });
        } else if (canText) {
          const text = await zFile.async('string');
          setPreview({
            name: row.name,
            fullPath: row.fullPath,
            size: row.size,
            kind: isHtml ? 'html' : 'text',
            text,
            htmlMode: 'preview',
          });
        } else {
          setPreview({ name: row.name, fullPath: row.fullPath, size: row.size, kind: 'unsupported' });
        }
        return;
      }

      // Native Android mode
      if (node.nativePath) {
        if (isImage || isVideo || isAudio) {
          const extRes = extractNativeZipEntryToCache(node.nativePath, row.fullPath);
          if (!extRes.ok || !extRes.path) {
            throw new Error(extRes.error || 'Could not extract entry for preview');
          }
          const mediaUrl = getNativeMediaUrl(extRes.path);
          if (!mediaUrl) {
            openNativeFileExternally(extRes.path, mime);
            return;
          }
          setPreview({
            name: row.name,
            fullPath: row.fullPath,
            size: row.size,
            kind: isImage ? 'image' : isVideo ? 'video' : 'audio',
            mediaUrl,
          });
        } else if (canText) {
          const txtRes = readNativeZipEntryText(node.nativePath, row.fullPath, 2 * 1024 * 1024);
          if (!txtRes.ok) throw new Error(txtRes.error || 'Could not read entry');
          setPreview({
            name: row.name,
            fullPath: row.fullPath,
            size: row.size,
            kind: isHtml ? 'html' : 'text',
            text: txtRes.content,
            htmlMode: 'preview',
          });
        } else {
          const extRes = extractNativeZipEntryToCache(node.nativePath, row.fullPath);
          if (extRes.ok && extRes.path) {
            openNativeFileExternally(extRes.path, mime);
          } else {
            setPreview({ name: row.name, fullPath: row.fullPath, size: row.size, kind: 'unsupported' });
          }
        }
      }
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Preview failed');
    } finally {
      setPreviewLoading(false);
    }
  };

  if (!node) return null;

  const makeRowFileNode = (row: ZipRow): FileNode => {
    const mime = row.isDir ? 'inode/directory' : inferMimeType(row.name);
    return {
      id: `zip-row:${row.key}`,
      name: row.name,
      kind: row.isDir ? 'folder' : 'file',
      parentId: null,
      volumeId: node.volumeId,
      size: row.size,
      mimeType: mime,
      category: row.isDir ? undefined : detectCategory(row.name, mime),
      createdAt: node.modifiedAt,
      modifiedAt: node.modifiedAt,
    };
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-white dark:bg-[#161B22]"
      role="dialog"
      aria-modal="true"
      aria-label={`Browse archive ${node.name}`}
    >
      {/* Top Bar */}
      <header className="pt-safe bg-[#1D6FD8] dark:bg-[#132238] text-white shrink-0 shadow-xs">
        <div className="h-14 px-2 sm:px-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => {
                if (preview) {
                  exitHtmlFullscreen();
                  cleanupObjectUrl();
                  setPreview(null);
                } else if (currentDir) {
                  handleGoUp();
                } else {
                  onClose();
                }
              }}
              aria-label="Back"
              className="p-2 rounded-full text-white/90 hover:bg-white/15 shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h2 className="font-display text-[15px] font-semibold truncate leading-tight">
                {selectedPaths.size > 0 && !preview
                  ? `${selectedPaths.size} selected`
                  : preview
                    ? preview.name
                    : node.name}
              </h2>
              <p className="text-[11px] text-white/75 font-mono tabular-nums truncate">
                {preview
                  ? `${formatBytes(preview.size)} · Inside archive`
                  : `${totalFiles} files · ${formatBytes(totalUncompressed || node.size)}`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {preview?.kind === 'html' && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setPreview((p) =>
                      p ? { ...p, htmlMode: p.htmlMode === 'code' ? 'preview' : 'code' } : p
                    )
                  }
                  title={preview.htmlMode === 'code' ? 'Preview HTML' : 'View HTML Source'}
                  className="p-2 rounded-full text-white/90 hover:bg-white/15"
                >
                  {preview.htmlMode === 'code' ? (
                    <Eye className="w-[18px] h-[18px]" />
                  ) : (
                    <Code2 className="w-[18px] h-[18px]" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={enterHtmlFullscreen}
                  title="Fullscreen"
                  className="p-2 rounded-full text-white/90 hover:bg-white/15"
                >
                  <Maximize2 className="w-[18px] h-[18px]" />
                </button>
              </>
            )}

            {!preview && (
              <>
                {searchOpen ? (
                  <div className="flex items-center gap-1 bg-white/15 rounded-lg px-2 h-8.5">
                    <input
                      type="text"
                      autoFocus
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Find in archive…"
                      className="w-28 sm:w-44 bg-transparent text-[13px] text-white placeholder:text-white/70 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setSearchOpen(false);
                        setSearchQuery('');
                      }}
                      className="text-white/80 hover:text-white"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setSearchOpen(true)}
                    title="Search archive"
                    className="p-2 rounded-full text-white/90 hover:bg-white/15"
                  >
                    <Search className="w-[18px] h-[18px]" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setViewMode((v) => (v === 'list' ? 'grid' : 'list'))}
                  title={viewMode === 'list' ? 'Grid view' : 'List view'}
                  className="p-2 rounded-full text-white/90 hover:bg-white/15"
                >
                  {viewMode === 'list' ? (
                    <LayoutGrid className="w-[18px] h-[18px]" />
                  ) : (
                    <List className="w-[18px] h-[18px]" />
                  )}
                </button>

                {(node.hasBlob || node.nativePath) && (
                  <button
                    type="button"
                    onClick={() => {
                      onExtractAll(node);
                      onClose();
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/20 hover:bg-white/30 text-[12px] font-semibold whitespace-nowrap"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Extract</span>
                  </button>
                )}
              </>
            )}

            <button
              type="button"
              onClick={() => {
                exitHtmlFullscreen();
                onClose();
              }}
              aria-label="Close archive"
              className="p-2 rounded-full text-white/90 hover:bg-white/15"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Breadcrumb bar when browsing folders */}
        {!preview && (
          <div className="h-10 px-3 bg-white dark:bg-[#11161D] border-b border-slate-200 dark:border-slate-800 flex items-center gap-1.5 text-[12.5px] text-slate-600 dark:text-slate-300 overflow-x-auto explorer-scroll">
            <button
              type="button"
              onClick={handleGoUp}
              disabled={!currentDir}
              title="Up one folder"
              className="p-1 rounded-full hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-30 shrink-0"
            >
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setCurrentDir('')}
              className={`inline-flex items-center gap-1 whitespace-nowrap shrink-0 hover:text-blue-600 ${
                breadcrumbs.length === 0 ? 'font-semibold text-slate-900 dark:text-white' : ''
              }`}
            >
              <FileArchive className="w-3.5 h-3.5 text-orange-500" />
              <span>{node.name}</span>
            </button>
            {breadcrumbs.map((crumb, idx) => (
              <React.Fragment key={crumb.dir}>
                <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <button
                  type="button"
                  onClick={() => setCurrentDir(crumb.dir)}
                  className={`whitespace-nowrap shrink-0 hover:text-blue-600 ${
                    idx === breadcrumbs.length - 1
                      ? 'font-semibold text-slate-900 dark:text-white'
                      : ''
                  }`}
                >
                  {crumb.label}
                </button>
              </React.Fragment>
            ))}
            {rows.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const allSelected = rows.every((r) => selectedPaths.has(r.fullPath));
                  setSelectedPaths((prev) => {
                    const next = new Set(prev);
                    for (const r of rows) {
                      if (allSelected) next.delete(r.fullPath);
                      else next.add(r.fullPath);
                    }
                    return next;
                  });
                }}
                className="ml-auto text-[11.5px] font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 pl-2"
              >
                {rows.every((r) => selectedPaths.has(r.fullPath)) ? 'Clear' : 'Select All'}
              </button>
            )}
          </div>
        )}
      </header>

      {/* Body */}
      <div className="flex-1 min-h-0 overflow-y-auto explorer-scroll bg-white dark:bg-[#161B22] pb-safe">
        {previewLoading ? (
          <div className="h-full min-h-[300px] flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
            Loading entry…
          </div>
        ) : preview ? (
          preview.kind === 'html' ? (
            preview.htmlMode === 'code' ? (
              <pre className="p-4 text-[12.5px] font-mono text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words bg-slate-50 dark:bg-[#0E1117] min-h-full">
                {preview.text || ''}
              </pre>
            ) : (
              <div
                className={
                  htmlFullscreen
                    ? 'fixed inset-0 z-[70] bg-white'
                    : 'w-full h-full min-h-[460px] flex flex-col bg-white'
                }
              >
                {!htmlSnapshotReady ? (
                  <div className="flex-1 flex items-center justify-center text-sm text-slate-500">
                    Loading preview…
                  </div>
                ) : (
                  <iframe
                    ref={htmlIframeRef}
                    key={`${htmlStoreKey}-${htmlReloadKey}`}
                    title={preview.name}
                    sandbox="allow-scripts allow-forms allow-modals allow-downloads allow-pointer-lock"
                    srcDoc={htmlPreviewSrcDoc}
                    className="w-full h-full flex-1 border-0 bg-white"
                  />
                )}
                {htmlFullscreen && (
                  <button
                    type="button"
                    onClick={exitHtmlFullscreen}
                    title="Exit fullscreen"
                    className="fixed top-3 right-3 z-[75] p-2.5 rounded-full bg-black/55 text-white opacity-45 hover:opacity-100 transition-opacity shadow-lg"
                  >
                    <Minimize2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            )
          ) : preview.kind === 'text' ? (
            <pre className="p-4 text-[12.5px] font-mono text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words bg-slate-50 dark:bg-[#0E1117] min-h-full">
              {preview.text || ''}
            </pre>
          ) : preview.kind === 'image' && preview.mediaUrl ? (
            <div className="h-full min-h-[360px] flex items-center justify-center p-4 bg-slate-100 dark:bg-[#0E1117]">
              <img
                src={preview.mediaUrl}
                alt={preview.name}
                className="max-w-full max-h-[82vh] object-contain rounded-lg shadow-sm"
              />
            </div>
          ) : preview.kind === 'video' && preview.mediaUrl ? (
            <div className="h-full min-h-[360px] flex items-center justify-center bg-black p-2">
              <video controls autoPlay playsInline src={preview.mediaUrl} className="max-w-full max-h-full" />
            </div>
          ) : preview.kind === 'audio' && preview.mediaUrl ? (
            <div className="h-full min-h-[320px] flex flex-col items-center justify-center p-6 gap-4">
              <div className="text-[15px] font-semibold text-slate-900 dark:text-white">
                {preview.name}
              </div>
              <audio controls src={preview.mediaUrl} className="w-full max-w-md" />
            </div>
          ) : (
            <div className="h-full min-h-[320px] flex flex-col items-center justify-center p-6 text-center text-sm text-slate-500 dark:text-slate-400">
              Preview isn&apos;t supported for this file type inside archives. Extract the archive to open it.
            </div>
          )
        ) : loading ? (
          <div className="h-full min-h-[300px] flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
            Reading archive contents…
          </div>
        ) : error ? (
          <div className="h-full min-h-[300px] flex flex-col items-center justify-center p-8 text-center">
            <FileArchive className="w-10 h-10 text-slate-300 dark:text-slate-600 mb-3" />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">{error}</p>
          </div>
        ) : rows.length === 0 ? (
          <div className="h-full min-h-[260px] flex flex-col items-center justify-center p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            {searchQuery ? `No entries matching "${searchQuery}".` : 'This folder inside the archive is empty.'}
          </div>
        ) : viewMode === 'list' ? (
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {rows.map((row) => {
              const isApk = !row.isDir && getExtension(row.name) === 'apk';
              const isSelected = selectedPaths.has(row.fullPath);
              const toggleRowSelect = (e: React.MouseEvent) => {
                e.stopPropagation();
                setSelectedPaths((prev) => {
                  const next = new Set(prev);
                  if (next.has(row.fullPath)) next.delete(row.fullPath);
                  else next.add(row.fullPath);
                  return next;
                });
              };
              return (
                <div
                  key={row.key}
                  onClick={(e) => {
                    if (selectedPaths.size > 0) toggleRowSelect(e);
                    else handleOpenRow(row);
                  }}
                  className={`w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-blue-50/80 dark:bg-blue-500/15'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <FileIcon node={makeRowFileNode(row)} size="md" showThumbnail={false} />
                  <div className="flex-1 min-w-0">
                    <div
                      className={`text-[14px] font-medium truncate ${
                        isApk
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {row.name}
                    </div>
                    <div className="text-[12px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
                      {searchQuery && !row.isDir
                        ? `${row.fullPath} · ${formatBytes(row.size)}`
                        : row.isDir
                          ? `${row.childCount} ${row.childCount === 1 ? 'item' : 'items'}`
                          : formatBytes(row.size)}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={`Select ${row.name}`}
                    onClick={toggleRowSelect}
                    className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                      isSelected
                        ? 'bg-[#1D6FD8] border-[#1D6FD8] text-white'
                        : 'border-slate-300 dark:border-slate-600 hover:border-blue-500'
                    }`}
                  >
                    {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="p-2.5 sm:p-4 grid grid-cols-4 sm:grid-cols-5 md:grid-cols-6 gap-2 sm:gap-3">
            {rows.map((row) => {
              const isSelected = selectedPaths.has(row.fullPath);
              const toggleRowSelect = (e: React.MouseEvent) => {
                e.stopPropagation();
                setSelectedPaths((prev) => {
                  const next = new Set(prev);
                  if (next.has(row.fullPath)) next.delete(row.fullPath);
                  else next.add(row.fullPath);
                  return next;
                });
              };
              return (
                <div
                  key={row.key}
                  onClick={(e) => {
                    if (selectedPaths.size > 0) toggleRowSelect(e);
                    else handleOpenRow(row);
                  }}
                  className={`group relative flex flex-col items-center text-center p-1.5 sm:p-2 rounded-xl border transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-500/15'
                      : 'border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div className="relative w-full flex items-center justify-center mb-1">
                    <FileIcon node={makeRowFileNode(row)} size="lg" showThumbnail={false} />
                    <button
                      type="button"
                      aria-label={`Select ${row.name}`}
                      onClick={toggleRowSelect}
                      className={`absolute top-0.5 right-0.5 w-4 h-4 sm:w-5 sm:h-5 rounded-full border-2 flex items-center justify-center transition-all ${
                        isSelected
                          ? 'bg-[#1D6FD8] border-[#1D6FD8] text-white opacity-100'
                          : 'bg-white/90 dark:bg-slate-900/90 border-slate-300 dark:border-slate-600 opacity-0 group-hover:opacity-100'
                      }`}
                    >
                      {isSelected && <Check className="w-2.5 h-2.5 sm:w-3 sm:h-3 stroke-[3]" />}
                    </button>
                  </div>
                  <div className="text-[11px] sm:text-[12.5px] font-medium text-slate-900 dark:text-slate-100 truncate w-full leading-tight">
                    {row.name}
                  </div>
                  <div className="text-[9.5px] sm:text-[11px] font-mono tabular-nums text-slate-400 truncate w-full">
                    {row.isDir ? `${row.childCount} items` : formatBytes(row.size)}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom selection bar for moving selected entries out of the archive */}
      {!preview && selectedPaths.size > 0 && onMoveOutEntries && (
        <footer className="min-h-[58px] pb-safe bg-white dark:bg-[#161B22] border-t border-slate-200 dark:border-slate-800 px-3 pt-1.5 pb-[calc(6px+var(--safe-bottom))] flex items-center justify-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              onMoveOutEntries(node, Array.from(selectedPaths), webZipRef.current);
              setSelectedPaths(new Set());
            }}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#1D6FD8] hover:bg-blue-700 text-white text-[13px] font-semibold transition-colors"
          >
            <FolderInput className="w-4 h-4" />
            <span>
              Extract {selectedPaths.size} {selectedPaths.size === 1 ? 'item' : 'items'} out…
            </span>
          </button>
          <button
            type="button"
            onClick={() => setSelectedPaths(new Set())}
            className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-[13px] font-medium"
          >
            <X className="w-4 h-4" />
            <span>Clear</span>
          </button>
        </footer>
      )}
    </div>
  );
};
