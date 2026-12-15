import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Eye,
  FolderInput,
  HardDrive,
  PieChart,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { FileCategory, FileNode } from '../types/fs';
import { getBlob } from '../db/storage';
import {
  buildNodePath,
  CATEGORY_LABELS,
  computeSha256Hex,
  detectCategory,
  formatBytes,
  formatDateShort,
  inferMimeType,
} from '../utils/format';
import { analyzeNativeFolder, nativeNodeId } from '../utils/nativeFs';
import { FileIcon } from './FileIcon';

interface FolderAnalyzerModalProps {
  open: boolean;
  folderNode: FileNode | null;
  allNodes: FileNode[];
  nodesById: Record<string, FileNode>;
  onClose: () => void;
  onOpenFolder: (folderId: string, nativePath?: string) => void;
  onPreviewFile: (file: FileNode) => void;
  onMoveNodes: (files: FileNode[]) => void;
  onDeleteNodes: (files: FileNode[]) => void;
  refreshToken?: number;
  initialTab?: AnalyzerTab;
}

interface AnalyzedItem {
  id: string;
  name: string;
  path?: string;
  isDirectory: boolean;
  size: number;
  category: FileCategory;
  modifiedAt: number;
  dupHash?: string;
  existingNode?: FileNode;
}

interface DuplicateGroup {
  key: string;
  size: number;
  wastedBytes: number;
  items: AnalyzedItem[];
}

type AnalyzerTab = 'all' | 'large' | 'duplicates' | 'categories';

const LARGE_FILE_THRESHOLD = 10 * 1024 * 1024; // 10 MB

const CAT_COLORS: Record<FileCategory, string> = {
  videos: '#F43F5E',
  images: '#0EA5E9',
  audio: '#8B5CF6',
  documents: '#2563EB',
  archives: '#F97316',
  apks: '#10B981',
  other: '#64748B',
};

export const FolderAnalyzerModal: React.FC<FolderAnalyzerModalProps> = ({
  open,
  folderNode,
  allNodes,
  nodesById,
  onClose,
  onOpenFolder,
  onPreviewFile,
  onMoveNodes,
  onDeleteNodes,
  refreshToken = 0,
  initialTab = 'all',
}) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scanTick, setScanTick] = useState(0);
  const [tab, setTab] = useState<AnalyzerTab>(initialTab);
  const [activeCategory, setActiveCategory] = useState<FileCategory | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [result, setResult] = useState<{
    totalBytes: number;
    fileCount: number;
    folderCount: number;
    items: AnalyzedItem[];
    allFiles: AnalyzedItem[];
  } | null>(null);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setActiveCategory(null);
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (!open || !folderNode) return;
    setSelectedIds(new Set());
    let cancelled = false;
    setLoading(true);
    setError(null);

    const runScan = async () => {
      try {
        if (folderNode.nativePath) {
          const res = analyzeNativeFolder(folderNode.nativePath);
          if (cancelled) return;
          if (!res.ok) {
            setError(res.error || 'Could not scan folder');
            setResult(null);
            setLoading(false);
            return;
          }
          const byPath = new Map<string, FileNode>();
          for (const n of allNodes) {
            if (n.nativePath) byPath.set(n.nativePath, n);
          }
          const mapItem = (it: {
            name: string;
            path: string;
            isDirectory: boolean;
            size: number;
            category: FileCategory;
            modifiedAt: number;
            dupHash?: string;
          }): AnalyzedItem => ({
            id: byPath.get(it.path)?.id || nativeNodeId(it.path),
            name: it.name,
            path: it.path,
            isDirectory: it.isDirectory,
            size: it.size,
            category: it.category,
            modifiedAt: it.modifiedAt,
            dupHash: it.dupHash,
            existingNode: byPath.get(it.path),
          });
          const mapped = res.items.map(mapItem).sort((a, b) => b.size - a.size);
          const allFiles = (res.allFiles || res.items.filter((i) => !i.isDirectory))
            .map(mapItem)
            .sort((a, b) => b.size - a.size);

          setResult({
            totalBytes: res.totalBytes,
            fileCount: res.fileCount,
            folderCount: res.folderCount,
            items: mapped,
            allFiles,
          });
          setLoading(false);
          return;
        }

        // Web / IndexedDB recursive folder scan
        const directChildren = allNodes.filter(
          (n) => !n.trashed && n.parentId === folderNode.id
        );
        const allFiles: AnalyzedItem[] = [];
        const calcSubtree = (rootId: string): { size: number; files: number; folders: number } => {
          let size = 0;
          let files = 0;
          let folders = 0;
          const queue = [rootId];
          const visited = new Set<string>([rootId]);
          while (queue.length > 0) {
            const cur = queue.shift()!;
            for (const n of allNodes) {
              if (n.trashed || n.parentId !== cur || visited.has(n.id)) continue;
              visited.add(n.id);
              if (n.kind === 'folder') {
                folders++;
                queue.push(n.id);
              } else {
                files++;
                size += n.size;
                allFiles.push({
                  id: n.id,
                  name: n.name,
                  path: buildNodePath(n.id, nodesById),
                  isDirectory: false,
                  size: n.size,
                  category: n.category || detectCategory(n.name, n.mimeType),
                  modifiedAt: n.modifiedAt,
                  existingNode: n,
                });
              }
            }
          }
          return { size, files, folders };
        };

        let totalBytes = 0;
        let fileCount = 0;
        let folderCount = 0;
        const items: AnalyzedItem[] = [];

        for (const child of directChildren) {
          if (child.kind === 'folder') {
            folderCount++;
            const sub = calcSubtree(child.id);
            totalBytes += sub.size;
            fileCount += sub.files;
            folderCount += sub.folders;
            items.push({
              id: child.id,
              name: child.name,
              path: buildNodePath(child.id, nodesById),
              isDirectory: true,
              size: sub.size,
              category: 'other',
              modifiedAt: child.modifiedAt,
              existingNode: child,
            });
          } else {
            fileCount++;
            totalBytes += child.size;
            const entry: AnalyzedItem = {
              id: child.id,
              name: child.name,
              path: buildNodePath(child.id, nodesById),
              isDirectory: false,
              size: child.size,
              category: child.category || detectCategory(child.name, child.mimeType),
              modifiedAt: child.modifiedAt,
              existingNode: child,
            };
            items.push(entry);
            allFiles.push(entry);
          }
        }

        // Compute SHA-256 hash on web for same-size candidate files with stored blobs
        const sizeMap = new Map<number, AnalyzedItem[]>();
        for (const f of allFiles) {
          if (f.size <= 0) continue;
          const bucket = sizeMap.get(f.size) || [];
          bucket.push(f);
          sizeMap.set(f.size, bucket);
        }
        for (const [, bucket] of sizeMap) {
          if (bucket.length < 2) continue;
          for (const item of bucket) {
            if (cancelled) return;
            if (item.existingNode?.hasBlob) {
              const blob = await getBlob(item.existingNode.id);
              if (blob) {
                item.dupHash = await computeSha256Hex(blob);
              }
            }
          }
        }

        items.sort((a, b) => b.size - a.size);
        allFiles.sort((a, b) => b.size - a.size);
        if (!cancelled) {
          setResult({ totalBytes, fileCount, folderCount, items, allFiles });
          setLoading(false);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Folder scan failed');
          setLoading(false);
        }
      }
    };

    const timer = window.setTimeout(() => {
      void runScan();
    }, 16);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, folderNode?.id, folderNode?.nativePath, scanTick, refreshToken]);

  const toFileNode = (item: AnalyzedItem): FileNode => {
    if (item.existingNode) return item.existingNode;
    const parentPath = item.path && item.path.includes('/')
      ? item.path.slice(0, item.path.lastIndexOf('/'))
      : undefined;
    return {
      id: item.id,
      name: item.name,
      kind: item.isDirectory ? 'folder' : 'file',
      parentId: parentPath ? nativeNodeId(parentPath) : folderNode?.id || 'root-internal',
      volumeId: folderNode?.volumeId || 'internal',
      size: item.size,
      mimeType: item.isDirectory ? 'inode/directory' : inferMimeType(item.name),
      category: item.isDirectory ? undefined : item.category,
      createdAt: item.modifiedAt,
      modifiedAt: item.modifiedAt,
      nativePath: item.path,
    };
  };

  const categoryBreakdown = useMemo(() => {
    if (!result || result.totalBytes <= 0) return [];
    const totals: Partial<Record<FileCategory, { bytes: number; count: number }>> = {};
    for (const file of result.allFiles) {
      if (file.size <= 0) continue;
      const cur = totals[file.category] || { bytes: 0, count: 0 };
      cur.bytes += file.size;
      cur.count += 1;
      totals[file.category] = cur;
    }
    return (Object.entries(totals) as Array<[FileCategory, { bytes: number; count: number }]>)
      .map(([category, data]) => ({
        category,
        bytes: data.bytes,
        count: data.count,
        pct: (data.bytes / result.totalBytes) * 100,
      }))
      .sort((a, b) => b.bytes - a.bytes);
  }, [result]);

  const largeFiles = useMemo(() => {
    if (!result) return { items: [] as AnalyzedItem[], isFallback: false };
    const overThreshold = result.allFiles.filter((f) => f.size >= LARGE_FILE_THRESHOLD);
    if (overThreshold.length > 0) {
      return { items: overThreshold, isFallback: false };
    }
    return { items: result.allFiles.slice(0, 15).filter((f) => f.size > 0), isFallback: true };
  }, [result]);

  const duplicateGroups = useMemo<DuplicateGroup[]>(() => {
    if (!result) return [];
    const buckets = new Map<string, AnalyzedItem[]>();
    for (const file of result.allFiles) {
      if (file.size <= 0) continue;
      const key = file.dupHash
        ? `hash:${file.dupHash}`
        : `meta:${file.size}:${file.name.trim().toLowerCase()}`;
      const list = buckets.get(key) || [];
      list.push(file);
      buckets.set(key, list);
    }
    const groups: DuplicateGroup[] = [];
    for (const [key, items] of buckets) {
      if (items.length < 2) continue;
      const sorted = [...items].sort((a, b) => a.modifiedAt - b.modifiedAt);
      groups.push({
        key,
        size: sorted[0].size,
        wastedBytes: sorted[0].size * (sorted.length - 1),
        items: sorted,
      });
    }
    return groups.sort((a, b) => b.wastedBytes - a.wastedBytes);
  }, [result]);

  const totalWastedBytes = useMemo(
    () => duplicateGroups.reduce((acc, g) => acc + g.wastedBytes, 0),
    [duplicateGroups]
  );

  const duplicateFileCount = useMemo(
    () => duplicateGroups.reduce((acc, g) => acc + Math.max(0, g.items.length - 1), 0),
    [duplicateGroups]
  );

  const categoryFiles = useMemo(() => {
    if (!result || !activeCategory) return [];
    return result.allFiles.filter((f) => f.category === activeCategory);
  }, [result, activeCategory]);

  const allItemsById = useMemo(() => {
    const map = new Map<string, AnalyzedItem>();
    if (result) {
      for (const it of result.items) map.set(it.id, it);
      for (const f of result.allFiles) map.set(f.id, f);
    }
    return map;
  }, [result]);

  if (!open || !folderNode) return null;

  const displayPath = folderNode.nativePath || buildNodePath(folderNode.id, nodesById);

  const toggleSelect = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBulkMove = () => {
    const nodesToMove = Array.from(selectedIds)
      .map((id) => allItemsById.get(id))
      .filter((it): it is AnalyzedItem => Boolean(it))
      .map(toFileNode);
    if (nodesToMove.length > 0) {
      setSelectedIds(new Set());
      onMoveNodes(nodesToMove);
    }
  };

  const handleBulkDelete = () => {
    const nodesToDelete = Array.from(selectedIds)
      .map((id) => allItemsById.get(id))
      .filter((it): it is AnalyzedItem => Boolean(it))
      .map(toFileNode);
    if (nodesToDelete.length > 0) {
      setSelectedIds(new Set());
      onDeleteNodes(nodesToDelete);
    }
  };

  const selectDuplicateExtras = () => {
    const next = new Set<string>();
    for (const g of duplicateGroups) {
      // Keep the oldest item (index 0), select the extra copies
      for (let i = 1; i < g.items.length; i++) {
        next.add(g.items[i].id);
      }
    }
    setSelectedIds(next);
  };

  const renderItemRow = (item: AnalyzedItem, showSubpath = false) => {
    const total = result?.totalBytes || 0;
    const pct = total > 0 ? Math.min(100, (item.size / total) * 100) : 0;
    const barColor = item.isDirectory ? '#F5B427' : CAT_COLORS[item.category];
    const fileNode = toFileNode(item);
    const isSelected = selectedIds.has(item.id);

    return (
      <div
        key={item.id}
        onClick={(e) => {
          if (selectedIds.size > 0) {
            toggleSelect(item.id, e);
            return;
          }
          if (item.isDirectory && item.existingNode) {
            onOpenFolder(item.existingNode.id, item.path);
            onClose();
          } else if (!item.isDirectory) {
            onPreviewFile(fileNode);
          }
        }}
        className={`group px-3.5 sm:px-5 py-3 flex items-center gap-3 transition-colors cursor-pointer ${
          isSelected
            ? 'bg-blue-50/80 dark:bg-blue-500/15'
            : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
        }`}
      >
        <FileIcon node={fileNode} size="sm" showThumbnail={false} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13.5px] font-medium text-slate-900 dark:text-slate-100 truncate">
              {item.name}
            </span>
            <span className="text-[12px] font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-200 shrink-0">
              {formatBytes(item.size)}
            </span>
          </div>
          {showSubpath && item.path ? (
            <div className="text-[11px] font-mono text-slate-400 dark:text-slate-500 truncate mt-0.5">
              {item.path} · {formatDateShort(item.modifiedAt)}
            </div>
          ) : (
            <div className="mt-1.5 flex items-center gap-2">
              <div className="flex-1 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full transition-all"
                  style={{ width: `${Math.max(pct, item.size > 0 ? 1.5 : 0)}%`, backgroundColor: barColor }}
                />
              </div>
              <span className="text-[11px] font-mono tabular-nums text-slate-400 w-11 text-right shrink-0">
                {pct < 0.1 && item.size > 0 ? '<0.1%' : `${pct.toFixed(1)}%`}
              </span>
            </div>
          )}
        </div>

        {/* Inline quick actions */}
        <div className="flex items-center gap-0.5 shrink-0">
          {!item.isDirectory && (
            <button
              type="button"
              title="Preview"
              aria-label={`Preview ${item.name}`}
              onClick={(e) => {
                e.stopPropagation();
                onPreviewFile(fileNode);
              }}
              className="hidden sm:inline-flex p-1.5 rounded-full text-slate-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-500/15"
            >
              <Eye className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            title="Move"
            aria-label={`Move ${item.name}`}
            onClick={(e) => {
              e.stopPropagation();
              onMoveNodes([fileNode]);
            }}
            className="hidden sm:inline-flex p-1.5 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700/70"
          >
            <FolderInput className="w-4 h-4" />
          </button>
          <button
            type="button"
            title="Delete"
            aria-label={`Delete ${item.name}`}
            onClick={(e) => {
              e.stopPropagation();
              onDeleteNodes([fileNode]);
            }}
            className="hidden sm:inline-flex p-1.5 rounded-full text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-500/15"
          >
            <Trash2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            aria-label={`Select ${item.name}`}
            onClick={(e) => toggleSelect(item.id, e)}
            className={`ml-1 w-5 h-5 rounded-full border-2 flex items-center justify-center transition-colors ${
              isSelected
                ? 'bg-[#1D6FD8] border-[#1D6FD8] text-white'
                : 'border-slate-300 dark:border-slate-600 hover:border-blue-500'
            }`}
          >
            {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-40 flex flex-col bg-white dark:bg-[#161B22]"
      role="dialog"
      aria-modal="true"
      aria-label={`Analyze ${folderNode.name}`}
    >
      {/* Full-screen Blue Top App Bar */}
      <header className="pt-safe bg-[#1D6FD8] dark:bg-[#132238] text-white shrink-0 shadow-xs">
        <div className="h-14 px-2 sm:px-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={onClose}
              aria-label="Back"
              className="p-2 rounded-full text-white/90 hover:bg-white/15 shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h2 className="font-display text-[15.5px] font-semibold truncate leading-tight">
                {selectedIds.size > 0
                  ? `${selectedIds.size} selected`
                  : `Analyze: ${folderNode.name}`}
              </h2>
              <p className="text-[11px] font-mono text-white/75 truncate">
                {displayPath}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setScanTick((t) => t + 1)}
              title="Rescan folder"
              className="p-2 rounded-full text-white/90 hover:bg-white/15"
            >
              <RefreshCw className={`w-[18px] h-[18px] ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close analyzer"
              className="p-2 rounded-full text-white/90 hover:bg-white/15"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Analyzer Section Tabs */}
        <div className="px-2 sm:px-4 flex items-center gap-1 overflow-x-auto explorer-scroll border-t border-white/10">
          {(
            [
              { id: 'all', label: 'All', count: result?.items.length || 0 },
              { id: 'large', label: 'Large Files', count: largeFiles.items.length },
              { id: 'duplicates', label: 'Duplicates', count: duplicateGroups.length },
              { id: 'categories', label: 'Categories', count: categoryBreakdown.length },
            ] as const
          ).map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTab(t.id);
                  if (t.id !== 'categories') setActiveCategory(null);
                }}
                className={`px-3 py-2.5 text-[12.5px] font-medium whitespace-nowrap border-b-2 transition-colors flex items-center gap-1.5 ${
                  active
                    ? 'border-white text-white'
                    : 'border-transparent text-white/70 hover:text-white'
                }`}
              >
                <span>{t.label}</span>
                {result && t.count > 0 && (
                  <span className="text-[10.5px] font-mono tabular-nums bg-white/18 px-1.5 py-0.5 rounded">
                    {t.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </header>

      {/* Summary Bar */}
      {result && !loading && (
        <div className="px-4 sm:px-6 py-3.5 bg-slate-50 dark:bg-[#11161D] border-b border-slate-200 dark:border-slate-800 space-y-2.5 shrink-0">
          <div className="flex items-baseline justify-between gap-2 flex-wrap">
            <div className="flex items-baseline gap-2">
              <span className="text-[22px] font-display font-bold text-slate-900 dark:text-white tabular-nums">
                {formatBytes(result.totalBytes)}
              </span>
              <span className="text-[12px] text-slate-500 dark:text-slate-400">
                {result.folderCount} {result.folderCount === 1 ? 'folder' : 'folders'} ·{' '}
                {result.fileCount} {result.fileCount === 1 ? 'file' : 'files'}
              </span>
            </div>
            {totalWastedBytes > 0 && (
              <button
                type="button"
                onClick={() => setTab('duplicates')}
                className="text-[12px] font-medium text-amber-700 dark:text-amber-400 hover:underline"
              >
                {duplicateFileCount} duplicate{duplicateFileCount === 1 ? '' : 's'} ({formatBytes(totalWastedBytes)} recoverable)
              </button>
            )}
          </div>

          {categoryBreakdown.length > 0 && (
            <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-slate-200 dark:bg-slate-800">
              {categoryBreakdown.map((seg) => (
                <button
                  key={seg.category}
                  type="button"
                  onClick={() => {
                    setTab('categories');
                    setActiveCategory(seg.category);
                  }}
                  style={{
                    width: `${Math.max(seg.pct, 1)}%`,
                    backgroundColor: CAT_COLORS[seg.category],
                  }}
                  title={`${CATEGORY_LABELS[seg.category]}: ${formatBytes(seg.bytes)}`}
                  className="h-full transition-opacity hover:opacity-80"
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-h-0 overflow-y-auto explorer-scroll pb-safe">
        {loading ? (
          <div className="h-full min-h-[280px] flex flex-col items-center justify-center gap-2 text-sm text-slate-500 dark:text-slate-400">
            <RefreshCw className="w-6 h-6 animate-spin text-[#1D6FD8]" />
            <span>Scanning folder contents & duplicates…</span>
          </div>
        ) : error ? (
          <div className="py-12 px-6 text-center text-sm text-red-600 dark:text-red-400">
            {error}
          </div>
        ) : !result || (result.items.length === 0 && result.allFiles.length === 0) ? (
          <div className="h-full min-h-[260px] flex flex-col items-center justify-center gap-2 text-sm text-slate-500 dark:text-slate-400">
            <PieChart className="w-8 h-8 opacity-40" />
            <span>This folder is empty (0 B).</span>
          </div>
        ) : tab === 'all' ? (
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {result.items.map((item) => renderItemRow(item))}
          </div>
        ) : tab === 'large' ? (
          <div>
            <div className="px-4 sm:px-5 py-2.5 bg-slate-50/70 dark:bg-slate-900/40 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-[12px] text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <HardDrive className="w-3.5 h-3.5" />
                {largeFiles.isFallback
                  ? 'No files over 10 MB — showing largest files in this folder'
                  : `Files 10 MB and larger (${largeFiles.items.length})`}
              </span>
              {largeFiles.items.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const allSel = largeFiles.items.every((f) => selectedIds.has(f.id));
                    setSelectedIds((prev) => {
                      const next = new Set(prev);
                      for (const f of largeFiles.items) {
                        if (allSel) next.delete(f.id);
                        else next.add(f.id);
                      }
                      return next;
                    });
                  }}
                  className="text-blue-600 dark:text-blue-400 font-medium hover:underline"
                >
                  {largeFiles.items.every((f) => selectedIds.has(f.id)) ? 'Clear' : 'Select All'}
                </button>
              )}
            </div>
            {largeFiles.items.length === 0 ? (
              <div className="py-14 text-center text-sm text-slate-500 dark:text-slate-400">
                No files found.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {largeFiles.items.map((item) => renderItemRow(item, true))}
              </div>
            )}
          </div>
        ) : tab === 'duplicates' ? (
          duplicateGroups.length === 0 ? (
            <div className="h-full min-h-[260px] flex flex-col items-center justify-center gap-2 text-center px-6 text-sm text-slate-500 dark:text-slate-400">
              <Copy className="w-8 h-8 opacity-40" />
              <p className="font-medium text-slate-700 dark:text-slate-200">No duplicate files found</p>
              <p className="text-[12px]">Every scanned file in this folder appears unique.</p>
            </div>
          ) : (
            <div className="p-3 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="text-[12.5px] text-slate-600 dark:text-slate-300">
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {duplicateGroups.length}
                  </span>{' '}
                  duplicate {duplicateGroups.length === 1 ? 'group' : 'groups'} ·{' '}
                  <span className="font-mono font-semibold text-amber-700 dark:text-amber-400">
                    {formatBytes(totalWastedBytes)}
                  </span>{' '}
                  extra space
                </div>
                <button
                  type="button"
                  onClick={selectDuplicateExtras}
                  className="px-3 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 text-[12px] font-semibold hover:bg-amber-100 dark:hover:bg-amber-500/25"
                >
                  Select Extra Copies
                </button>
              </div>

              {duplicateGroups.map((group) => (
                <div
                  key={group.key}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-white dark:bg-[#161B22]"
                >
                  <div className="px-4 py-2 bg-slate-50 dark:bg-slate-900/60 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between text-[12px]">
                    <span className="font-medium text-slate-700 dark:text-slate-200">
                      {group.items.length} identical copies · {formatBytes(group.size)} each
                    </span>
                    <span className="font-mono text-amber-700 dark:text-amber-400">
                      Save {formatBytes(group.wastedBytes)}
                    </span>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {group.items.map((item) => renderItemRow(item, true))}
                  </div>
                </div>
              ))}
            </div>
          )
        ) : activeCategory ? (
          <div>
            <div className="px-4 sm:px-5 py-2.5 bg-slate-50/70 dark:bg-slate-900/40 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveCategory(null)}
                className="inline-flex items-center gap-1 text-[12.5px] font-medium text-blue-600 dark:text-blue-400 hover:underline"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                All Categories
              </button>
              <span className="text-slate-300 dark:text-slate-600">/</span>
              <span className="text-[12.5px] font-semibold text-slate-800 dark:text-slate-100">
                {CATEGORY_LABELS[activeCategory]} ({categoryFiles.length})
              </span>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {categoryFiles.map((item) => renderItemRow(item, true))}
            </div>
          </div>
        ) : (
          <div className="p-3 sm:p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {categoryBreakdown.map((seg) => (
              <button
                key={seg.category}
                type="button"
                onClick={() => setActiveCategory(seg.category)}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#161B22] hover:bg-slate-50 dark:hover:bg-slate-800/50 text-left transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 text-[14px] font-semibold text-slate-900 dark:text-white">
                    <span
                      className="w-3 h-3 rounded-full shrink-0"
                      style={{ backgroundColor: CAT_COLORS[seg.category] }}
                    />
                    {CATEGORY_LABELS[seg.category]}
                  </span>
                  <span className="text-[12.5px] font-mono font-semibold text-slate-700 dark:text-slate-200">
                    {formatBytes(seg.bytes)}
                  </span>
                </div>
                <div className="mt-2 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.max(seg.pct, 1.5)}%`,
                      backgroundColor: CAT_COLORS[seg.category],
                    }}
                  />
                </div>
                <div className="mt-1.5 flex items-center justify-between text-[11.5px] font-mono text-slate-500 dark:text-slate-400">
                  <span>{seg.count} {seg.count === 1 ? 'file' : 'files'}</span>
                  <span>{seg.pct.toFixed(1)}%</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Bottom selection bar for Preview, Move, Delete */}
      {selectedIds.size > 0 && (
        <footer className="min-h-[58px] pb-safe bg-white dark:bg-[#161B22] border-t border-slate-200 dark:border-slate-800 px-3 pt-1.5 pb-[calc(6px+var(--safe-bottom))] flex items-center justify-center gap-2 sm:gap-4 shrink-0">
          {selectedIds.size === 1 && (() => {
            const only = allItemsById.get(Array.from(selectedIds)[0]);
            if (!only || only.isDirectory) return null;
            return (
              <button
                type="button"
                onClick={() => onPreviewFile(toFileNode(only))}
                className="flex flex-col items-center justify-center gap-0.5 px-4 py-1 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium"
              >
                <Eye className="w-[19px] h-[19px]" />
                <span>Preview</span>
              </button>
            );
          })()}
          <button
            type="button"
            onClick={handleBulkMove}
            className="flex flex-col items-center justify-center gap-0.5 px-4 py-1 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium"
          >
            <FolderInput className="w-[19px] h-[19px]" />
            <span>Move</span>
          </button>
          <button
            type="button"
            onClick={handleBulkDelete}
            className="flex flex-col items-center justify-center gap-0.5 px-4 py-1 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 text-[11px] font-medium"
          >
            <Trash2 className="w-[19px] h-[19px]" />
            <span>Delete</span>
          </button>
          <button
            type="button"
            onClick={() => setSelectedIds(new Set())}
            className="flex flex-col items-center justify-center gap-0.5 px-4 py-1 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium"
          >
            <X className="w-[19px] h-[19px]" />
            <span>Clear</span>
          </button>
        </footer>
      )}
    </div>
  );
};
