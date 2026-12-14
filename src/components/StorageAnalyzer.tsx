import React, { useMemo, useState } from 'react';
import {
  Copy,
  FolderMinus,
  FolderOpen,
  HardDrive,
  Trash2,
} from 'lucide-react';
import { FileCategory, FileNode } from '../types/fs';
import {
  CATEGORY_LABELS,
  buildNodePath,
  detectCategory,
  formatBytes,
  formatDateShort,
} from '../utils/format';
import { FileIcon } from './FileIcon';

interface StorageAnalyzerProps {
  nodes: FileNode[];
  nodesById: Record<string, FileNode>;
  onPreviewFile: (node: FileNode) => void;
  onOpenFolder: (folderId: string) => void;
  onTrashNodes: (nodeIds: string[]) => void;
}

type AnalyzerTab = 'breakdown' | 'large' | 'duplicates' | 'empty';

const CATEGORY_COLORS: Record<FileCategory, string> = {
  videos: 'bg-rose-500',
  images: 'bg-sky-500',
  audio: 'bg-violet-500',
  documents: 'bg-blue-600',
  archives: 'bg-orange-500',
  apks: 'bg-emerald-500',
  other: 'bg-slate-400',
};

export const StorageAnalyzer: React.FC<StorageAnalyzerProps> = ({
  nodes,
  nodesById,
  onPreviewFile,
  onOpenFolder,
  onTrashNodes,
}) => {
  const [tab, setTab] = useState<AnalyzerTab>('breakdown');

  const activeNodes = useMemo(() => nodes.filter((n) => !n.trashed), [nodes]);
  const activeFiles = useMemo(() => activeNodes.filter((n) => n.kind === 'file'), [activeNodes]);

  const breakdown = useMemo(() => {
    const map: Record<FileCategory, { count: number; bytes: number }> = {
      videos: { count: 0, bytes: 0 },
      images: { count: 0, bytes: 0 },
      audio: { count: 0, bytes: 0 },
      documents: { count: 0, bytes: 0 },
      archives: { count: 0, bytes: 0 },
      apks: { count: 0, bytes: 0 },
      other: { count: 0, bytes: 0 },
    };
    let totalBytes = 0;
    for (const file of activeFiles) {
      const cat = file.category || detectCategory(file.name, file.mimeType);
      map[cat].count += 1;
      map[cat].bytes += file.size;
      totalBytes += file.size;
    }
    const rows = (Object.keys(map) as FileCategory[])
      .map((category) => ({
        category,
        label: CATEGORY_LABELS[category],
        count: map[category].count,
        bytes: map[category].bytes,
        pct: totalBytes > 0 ? (map[category].bytes / totalBytes) * 100 : 0,
      }))
      .sort((a, b) => b.bytes - a.bytes);
    return { rows, totalBytes };
  }, [activeFiles]);

  const largeFiles = useMemo(
    () =>
      activeFiles
        .filter((f) => f.size >= 500 * 1024)
        .sort((a, b) => b.size - a.size),
    [activeFiles]
  );

  const duplicateGroups = useMemo(() => {
    const groups = new Map<string, FileNode[]>();
    for (const f of activeFiles) {
      if (f.size === 0) continue;
      const key = `${f.name.toLowerCase()}__${f.size}`;
      const list = groups.get(key) || [];
      list.push(f);
      groups.set(key, list);
    }
    return Array.from(groups.values())
      .filter((list) => list.length > 1)
      .sort((a, b) => b[0].size * (b.length - 1) - a[0].size * (a.length - 1));
  }, [activeFiles]);

  const emptyFolders = useMemo(() => {
    const parentIdsWithChildren = new Set<string>();
    for (const n of activeNodes) {
      if (n.parentId) parentIdsWithChildren.add(n.parentId);
    }
    return activeNodes.filter(
      (n) => n.kind === 'folder' && n.parentId !== null && !parentIdsWithChildren.has(n.id)
    );
  }, [activeNodes]);

  const reclaimableDupBytes = duplicateGroups.reduce(
    (sum, group) => sum + group[0].size * (group.length - 1),
    0
  );

  return (
    <div className="max-w-[1160px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      {/* Header Summary */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Storage Analyzer
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Inspect user files across Internal Storage and SD Card to reclaim space.
          </p>
        </div>
        <div className="flex items-center gap-6 text-right">
          <div>
            <div className="text-[12px] text-slate-500 dark:text-slate-400">Indexed Files</div>
            <div className="font-mono tabular-nums text-lg font-semibold text-slate-900 dark:text-white">
              {formatBytes(breakdown.totalBytes)}
            </div>
          </div>
          <div className="h-8 w-px bg-slate-200 dark:bg-slate-800" />
          <div>
            <div className="text-[12px] text-slate-500 dark:text-slate-400">Duplicate Waste</div>
            <div className="font-mono tabular-nums text-lg font-semibold text-slate-900 dark:text-white">
              {formatBytes(reclaimableDupBytes)}
            </div>
          </div>
        </div>
      </div>

      {/* Segmented Tabs */}
      <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg max-w-full overflow-x-auto">
        {(
          [
            { id: 'breakdown', label: 'Breakdown' },
            { id: 'large', label: `Large Files (${largeFiles.length})` },
            { id: 'duplicates', label: `Duplicates (${duplicateGroups.length})` },
            { id: 'empty', label: `Empty Folders (${emptyFolders.length})` },
          ] as Array<{ id: AnalyzerTab; label: string }>
        ).map((item) => (
          <button
            key={item.id}
            onClick={() => setTab(item.id)}
            className={`px-3.5 py-1.5 rounded-md text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              tab === item.id
                ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {tab === 'breakdown' && (
        <div className="bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
          <div>
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-2">
              <span className="flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
                <HardDrive className="w-3.5 h-3.5" />
                User file distribution
              </span>
              <span className="font-mono tabular-nums">
                {activeFiles.length} files · {formatBytes(breakdown.totalBytes)}
              </span>
            </div>
            <div className="h-3.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex gap-0.5">
              {breakdown.rows
                .filter((r) => r.bytes > 0)
                .map((r) => (
                  <div
                    key={r.category}
                    className={`h-full ${CATEGORY_COLORS[r.category]} first:rounded-l-full last:rounded-r-full`}
                    style={{ width: `${Math.max(r.pct, 0.8)}%` }}
                    title={`${r.label}: ${formatBytes(r.bytes)} (${r.pct.toFixed(1)}%)`}
                  />
                ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[12px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pr-4">Category</th>
                  <th className="py-2.5 px-4 text-right">Files</th>
                  <th className="py-2.5 px-4 text-right">Size</th>
                  <th className="py-2.5 pl-4 text-right">Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-[13.5px]">
                {breakdown.rows.map((r) => (
                  <tr key={r.category}>
                    <td className="py-3 pr-4">
                      <div className="flex items-center gap-2.5 font-medium text-slate-900 dark:text-slate-100">
                        <span className={`w-2.5 h-2.5 rounded-sm ${CATEGORY_COLORS[r.category]}`} />
                        <span>{r.label}</span>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {r.count}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100 font-medium">
                      {formatBytes(r.bytes)}
                    </td>
                    <td className="py-3 pl-4 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 w-24">
                      {r.pct.toFixed(1)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'large' && (
        <div className="bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {largeFiles.length === 0 ? (
            <div className="px-6 py-12 text-center text-sm text-slate-500 dark:text-slate-400">
              No files larger than 500 KB found.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {largeFiles.map((file) => (
                <div
                  key={file.id}
                  className="flex items-center gap-3.5 px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <button
                    onClick={() => onPreviewFile(file)}
                    className="flex items-center gap-3.5 flex-1 min-w-0 text-left"
                  >
                    <FileIcon node={file} size="md" />
                    <div className="min-w-0 flex-1">
                      <div className="text-[14px] font-medium text-slate-900 dark:text-white truncate">
                        {file.name}
                      </div>
                      <div className="text-[12px] text-slate-400 dark:text-slate-500 truncate">
                        {file.parentId ? buildNodePath(file.parentId, nodesById) : '/storage/emulated/0'} ·{' '}
                        {formatDateShort(file.modifiedAt)}
                      </div>
                    </div>
                  </button>
                  <span className="font-mono tabular-nums text-[13px] font-semibold text-slate-800 dark:text-slate-200 shrink-0">
                    {formatBytes(file.size)}
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    {file.parentId && (
                      <button
                        onClick={() => onOpenFolder(file.parentId!)}
                        title="Open containing folder"
                        className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
                      >
                        <FolderOpen className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      onClick={() => onTrashNodes([file.id])}
                      title="Move to Recycle Bin"
                      className="p-2 rounded-lg text-slate-500 hover:bg-red-50 dark:hover:bg-red-500/10 hover:text-red-600 dark:hover:text-red-400"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'duplicates' && (
        <div className="space-y-4">
          {duplicateGroups.length === 0 ? (
            <div className="bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl px-6 py-12 text-center text-sm text-slate-500 dark:text-slate-400">
              No duplicate files detected across your storage volumes.
            </div>
          ) : (
            duplicateGroups.map((group) => (
              <div
                key={`${group[0].name}-${group[0].size}`}
                className="bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
              >
                <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Copy className="w-4 h-4 text-amber-500 shrink-0" />
                    <span className="text-[14px] font-medium text-slate-900 dark:text-white truncate">
                      {group[0].name}
                    </span>
                    <span className="text-[12px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                      {group.length} copies · {formatBytes(group[0].size)} each
                    </span>
                  </div>
                  <button
                    onClick={() => onTrashNodes(group.slice(1).map((f) => f.id))}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 whitespace-nowrap shrink-0"
                  >
                    Remove extra copies
                  </button>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {group.map((copy) => (
                    <div key={copy.id} className="flex items-center gap-3 px-4 py-2.5">
                      <FileIcon node={copy} size="sm" />
                      <div className="flex-1 min-w-0">
                        <div className="text-[13px] font-mono text-slate-700 dark:text-slate-300 truncate">
                          {copy.parentId ? buildNodePath(copy.parentId, nodesById) : '/storage/emulated/0'}
                        </div>
                        <div className="text-[11.5px] text-slate-400 dark:text-slate-500">
                          Modified {formatDateShort(copy.modifiedAt)}
                        </div>
                      </div>
                      <button
                        onClick={() => onTrashNodes([copy.id])}
                        title="Move this copy to Recycle Bin"
                        className="p-1.5 rounded-lg text-slate-400 hover:bg-red-50 dark:hover:bg-red-500/10 hover:text-red-600 dark:hover:text-red-400"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'empty' && (
        <div className="bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {emptyFolders.length === 0 ? (
            <div className="px-6 py-12 text-center text-sm text-slate-500 dark:text-slate-400">
              All folders contain files. Nothing to clean up.
            </div>
          ) : (
            <>
              <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
                <span className="text-[13px] font-medium text-slate-700 dark:text-slate-200 flex items-center gap-2">
                  <FolderMinus className="w-4 h-4 text-amber-500" />
                  {emptyFolders.length} empty {emptyFolders.length === 1 ? 'folder' : 'folders'} found
                </span>
                <button
                  onClick={() => onTrashNodes(emptyFolders.map((f) => f.id))}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90 whitespace-nowrap shrink-0"
                >
                  Clean All
                </button>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {emptyFolders.map((folder) => (
                  <div key={folder.id} className="flex items-center gap-3 px-4 py-2.5">
                    <FileIcon node={folder} size="sm" />
                    <div className="flex-1 min-w-0">
                      <div className="text-[13.5px] font-medium text-slate-900 dark:text-white truncate">
                        {folder.name}
                      </div>
                      <div className="text-[12px] font-mono text-slate-400 dark:text-slate-500 truncate">
                        {buildNodePath(folder.id, nodesById)}
                      </div>
                    </div>
                    <button
                      onClick={() => onTrashNodes([folder.id])}
                      className="p-1.5 rounded-lg text-slate-400 hover:bg-red-50 dark:hover:bg-red-500/10 hover:text-red-600 dark:hover:text-red-400"
                      title="Move to Recycle Bin"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
