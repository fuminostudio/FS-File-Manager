import React, { useEffect, useMemo, useState } from 'react';
import { PieChart, RefreshCw, X } from 'lucide-react';
import { FileCategory, FileNode } from '../types/fs';
import {
  buildNodePath,
  CATEGORY_LABELS,
  detectCategory,
  formatBytes,
  inferMimeType,
} from '../utils/format';
import { analyzeNativeFolder } from '../utils/nativeFs';
import { FileIcon } from './FileIcon';

interface FolderAnalyzerModalProps {
  open: boolean;
  folderNode: FileNode | null;
  allNodes: FileNode[];
  nodesById: Record<string, FileNode>;
  onClose: () => void;
  onOpenFolder: (folderId: string, nativePath?: string) => void;
  onPreviewFile: (file: FileNode) => void;
}

interface AnalyzedItem {
  id: string;
  name: string;
  path?: string;
  isDirectory: boolean;
  size: number;
  category: FileCategory;
  modifiedAt: number;
  existingNode?: FileNode;
}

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
}) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scanTick, setScanTick] = useState(0);
  const [result, setResult] = useState<{
    totalBytes: number;
    fileCount: number;
    folderCount: number;
    items: AnalyzedItem[];
  } | null>(null);

  useEffect(() => {
    if (!open || !folderNode) return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    const runScan = () => {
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
          const mapped: AnalyzedItem[] = res.items
            .map((it) => ({
              id: byPath.get(it.path)?.id || `native:${it.path}`,
              name: it.name,
              path: it.path,
              isDirectory: it.isDirectory,
              size: it.size,
              category: it.category,
              modifiedAt: it.modifiedAt,
              existingNode: byPath.get(it.path),
            }))
            .sort((a, b) => b.size - a.size);

          setResult({
            totalBytes: res.totalBytes,
            fileCount: res.fileCount,
            folderCount: res.folderCount,
            items: mapped,
          });
          setLoading(false);
          return;
        }

        // Web / IndexedDB recursive folder scan
        const directChildren = allNodes.filter(
          (n) => !n.trashed && n.parentId === folderNode.id
        );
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
              isDirectory: true,
              size: sub.size,
              category: 'other',
              modifiedAt: child.modifiedAt,
              existingNode: child,
            });
          } else {
            fileCount++;
            totalBytes += child.size;
            items.push({
              id: child.id,
              name: child.name,
              isDirectory: false,
              size: child.size,
              category: child.category || detectCategory(child.name, child.mimeType),
              modifiedAt: child.modifiedAt,
              existingNode: child,
            });
          }
        }

        items.sort((a, b) => b.size - a.size);
        if (!cancelled) {
          setResult({ totalBytes, fileCount, folderCount, items });
          setLoading(false);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Folder scan failed');
          setLoading(false);
        }
      }
    };

    const timer = window.setTimeout(runScan, 16);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, folderNode?.id, folderNode?.nativePath, scanTick]);

  const categoryBreakdown = useMemo(() => {
    if (!result || result.totalBytes <= 0) return [];
    const totals: Partial<Record<FileCategory, number>> = {};
    for (const item of result.items) {
      if (item.isDirectory || item.size <= 0) continue;
      totals[item.category] = (totals[item.category] || 0) + item.size;
    }
    return (Object.entries(totals) as Array<[FileCategory, number]>)
      .map(([category, bytes]) => ({
        category,
        bytes,
        pct: (bytes / result.totalBytes) * 100,
      }))
      .sort((a, b) => b.bytes - a.bytes);
  }, [result]);

  if (!open || !folderNode) return null;

  const displayPath = folderNode.nativePath || buildNodePath(folderNode.id, nodesById);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/60 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Analyze ${folderNode.name}`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl max-h-[86vh] flex flex-col rounded-2xl bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-500/15 text-[#1D6FD8] dark:text-blue-400 flex items-center justify-center shrink-0">
              <PieChart className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-[15.5px] font-semibold text-slate-900 dark:text-white truncate">
                Analyze: {folderNode.name}
              </h2>
              <p className="text-[11.5px] font-mono text-slate-500 dark:text-slate-400 truncate">
                {displayPath}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setScanTick((t) => t + 1)}
              title="Rescan folder"
              className="p-2 rounded-full text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close analyzer"
              className="p-2 rounded-full text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Summary Strip */}
        {result && !loading && (
          <div className="px-4 sm:px-5 py-3.5 bg-slate-50 dark:bg-[#11161D] border-b border-slate-200 dark:border-slate-800 space-y-3 shrink-0">
            <div className="flex items-baseline justify-between gap-2 flex-wrap">
              <div>
                <span className="text-[22px] font-display font-bold text-slate-900 dark:text-white tabular-nums">
                  {formatBytes(result.totalBytes)}
                </span>
                <span className="ml-2 text-[12px] text-slate-500 dark:text-slate-400">
                  used in this folder
                </span>
              </div>
              <div className="text-[12px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {result.folderCount} {result.folderCount === 1 ? 'folder' : 'folders'} ·{' '}
                {result.fileCount} {result.fileCount === 1 ? 'file' : 'files'}
              </div>
            </div>

            {categoryBreakdown.length > 0 && (
              <div className="space-y-2">
                <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-slate-200 dark:bg-slate-800">
                  {categoryBreakdown.map((seg) => (
                    <div
                      key={seg.category}
                      style={{
                        width: `${Math.max(seg.pct, 1)}%`,
                        backgroundColor: CAT_COLORS[seg.category],
                      }}
                      title={`${CATEGORY_LABELS[seg.category]}: ${formatBytes(seg.bytes)}`}
                    />
                  ))}
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                  {categoryBreakdown.map((seg) => (
                    <span key={seg.category} className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: CAT_COLORS[seg.category] }}
                      />
                      <span>{CATEGORY_LABELS[seg.category]}</span>
                      <span className="text-slate-400">{formatBytes(seg.bytes, 0)}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Item List */}
        <div className="flex-1 min-h-0 overflow-y-auto explorer-scroll">
          {loading ? (
            <div className="py-14 flex flex-col items-center justify-center gap-2 text-sm text-slate-500 dark:text-slate-400">
              <RefreshCw className="w-6 h-6 animate-spin text-[#1D6FD8]" />
              <span>Scanning storage usage…</span>
            </div>
          ) : error ? (
            <div className="py-12 px-6 text-center text-sm text-red-600 dark:text-red-400">
              {error}
            </div>
          ) : !result || result.items.length === 0 ? (
            <div className="py-14 text-center text-sm text-slate-500 dark:text-slate-400">
              This folder is empty (0 B).
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {result.items.map((item) => {
                const pct =
                  result.totalBytes > 0 ? Math.min(100, (item.size / result.totalBytes) * 100) : 0;
                const barColor = item.isDirectory ? '#F5B427' : CAT_COLORS[item.category];
                const mockNode: FileNode = item.existingNode || {
                  id: item.id,
                  name: item.name,
                  kind: item.isDirectory ? 'folder' : 'file',
                  parentId: folderNode.id,
                  volumeId: folderNode.volumeId,
                  size: item.size,
                  mimeType: item.isDirectory ? 'inode/directory' : inferMimeType(item.name),
                  category: item.isDirectory ? undefined : item.category,
                  createdAt: item.modifiedAt,
                  modifiedAt: item.modifiedAt,
                  nativePath: item.path,
                };

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (item.isDirectory && item.existingNode) {
                        onOpenFolder(item.existingNode.id, item.path);
                        onClose();
                      } else if (!item.isDirectory) {
                        onPreviewFile(mockNode);
                        onClose();
                      }
                    }}
                    className="w-full px-4 sm:px-5 py-3 flex items-center gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left"
                  >
                    <FileIcon node={mockNode} size="sm" showThumbnail={false} />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13.5px] font-medium text-slate-900 dark:text-slate-100 truncate">
                          {item.name}
                        </span>
                        <span className="text-[12.5px] font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-200 shrink-0">
                          {formatBytes(item.size)}
                        </span>
                      </div>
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
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
