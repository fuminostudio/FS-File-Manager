import React, { useMemo, useState } from 'react';
import {
  ArrowUp,
  ChevronRight,
  HardDrive,
  MemoryStick,
  Search,
  X,
} from 'lucide-react';
import { FileCategory, FileNode, StorageVolumeInfo } from '../types/fs';
import { detectCategory, formatBytes, getExtension, inferMimeType } from '../utils/format';
import { getBlob } from '../db/storage';
import { readNativeFileBlob, readNativeTextFile } from '../utils/nativeFs';
import { FileIcon } from './FileIcon';

export interface InAppFilePickerModalProps {
  open: boolean;
  title?: string;
  nodes: FileNode[];
  nodesById: Record<string, FileNode>;
  volumes: StorageVolumeInfo[];
  acceptCategory?: FileCategory;
  acceptExtensions?: string[];
  onLoadFolder?: (folder: FileNode) => void;
  onSelect: (node: FileNode, file: File) => void | Promise<void>;
  onClose: () => void;
  onNotify?: (msg: string) => void;
}

/** Convert an in-app FileNode into a browser File object for converters/tools */
export async function resolveNodeToFile(node: FileNode): Promise<File | null> {
  const mime = node.mimeType || inferMimeType(node.name);
  if (node.nativePath) {
    const res = readNativeFileBlob(node.nativePath, mime, 64 * 1024 * 1024);
    if (res.ok && res.blob) {
      return new File([res.blob], node.name, { type: mime, lastModified: node.modifiedAt });
    }
    const txt = readNativeTextFile(node.nativePath);
    if (txt.ok) {
      return new File([txt.content], node.name, { type: mime, lastModified: node.modifiedAt });
    }
    return null;
  }
  if (node.hasBlob) {
    const blob = await getBlob(node.id);
    if (blob) {
      return new File([blob], node.name, { type: blob.type || mime, lastModified: node.modifiedAt });
    }
  }
  if (typeof node.textContent === 'string') {
    return new File([node.textContent], node.name, { type: mime, lastModified: node.modifiedAt });
  }
  if (node.previewUrl) {
    try {
      const resp = await fetch(node.previewUrl);
      if (resp.ok) {
        const b = await resp.blob();
        return new File([b], node.name, { type: b.type || mime, lastModified: node.modifiedAt });
      }
    } catch {
      return null;
    }
  }
  return null;
}

export const InAppFilePickerModal: React.FC<InAppFilePickerModalProps> = ({
  open,
  title = 'Choose File from Storage',
  nodes,
  nodesById,
  volumes,
  acceptCategory,
  acceptExtensions,
  onLoadFolder,
  onSelect,
  onClose,
  onNotify,
}) => {
  const defaultRoot = volumes[0]?.rootId || 'root-internal';
  const [currentFolderId, setCurrentFolderId] = useState<string>(defaultRoot);
  const [search, setSearch] = useState('');
  const [showMatchingOnly, setShowMatchingOnly] = useState(
    Boolean(acceptCategory || (acceptExtensions && acceptExtensions.length > 0))
  );
  const [busyId, setBusyId] = useState<string | null>(null);

  const extSet = useMemo(
    () => (acceptExtensions && acceptExtensions.length > 0 ? new Set(acceptExtensions.map((e) => e.toLowerCase())) : null),
    [acceptExtensions]
  );

  const matchesFilter = (n: FileNode): boolean => {
    if (n.kind === 'folder') return true;
    if (extSet && !extSet.has(getExtension(n.name))) return false;
    if (acceptCategory) {
      const cat = n.category || detectCategory(n.name, n.mimeType);
      if (cat !== acceptCategory) return false;
    }
    return true;
  };

  const currentFolder = nodesById[currentFolderId] || nodesById[defaultRoot];

  const breadcrumbs = useMemo(() => {
    const trail: FileNode[] = [];
    let cur: FileNode | undefined = currentFolder;
    let guard = 0;
    while (cur && guard < 50) {
      trail.unshift(cur);
      if (!cur.parentId) break;
      cur = nodesById[cur.parentId];
      guard++;
    }
    return trail;
  }, [currentFolder, nodesById]);

  const items = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list: FileNode[];
    if (q) {
      list = nodes.filter(
        (n) => !n.trashed && n.parentId !== null && n.name.toLowerCase().includes(q)
      );
    } else if (showMatchingOnly && (acceptCategory || extSet) && currentFolderId === defaultRoot && !nodes.some((n) => !n.trashed && n.parentId === currentFolderId && n.kind === 'file' && matchesFilter(n))) {
      // At root, show folders normally so user can navigate; quick match list is below
      list = nodes.filter((n) => !n.trashed && n.parentId === currentFolderId);
    } else {
      list = nodes.filter((n) => !n.trashed && n.parentId === currentFolderId);
    }
    if (showMatchingOnly) {
      list = list.filter(matchesFilter);
    }
    return list.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    });
  }, [nodes, currentFolderId, search, showMatchingOnly, acceptCategory, extSet, defaultRoot]);

  const quickMatches = useMemo(() => {
    if (!acceptCategory && !extSet) return [];
    if (search.trim()) return [];
    return nodes
      .filter((n) => !n.trashed && n.kind === 'file' && matchesFilter(n))
      .slice(0, 12);
  }, [nodes, acceptCategory, extSet, search]);

  if (!open) return null;

  const openFolder = (folder: FileNode) => {
    onLoadFolder?.(folder);
    setCurrentFolderId(folder.id);
    setSearch('');
  };

  const handlePickFile = async (node: FileNode) => {
    setBusyId(node.id);
    try {
      const file = await resolveNodeToFile(node);
      if (!file) {
        onNotify?.(`Could not read "${node.name}" from storage`);
        return;
      }
      await onSelect(node, file);
      onClose();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-slate-900/60 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-xl h-[86vh] sm:h-[78vh] bg-white dark:bg-[#161B22] rounded-t-3xl sm:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 py-3.5 bg-[#1D6FD8] dark:bg-[#132238] text-white flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <h3 className="font-display text-[15px] font-semibold truncate">{title}</h3>
            <p className="text-[11px] text-white/75 truncate">
              {extSet
                ? `Showing ${Array.from(extSet).map((e) => `.${e}`).join(', ')} files`
                : acceptCategory
                  ? `Showing ${acceptCategory}`
                  : 'Select any file inside this app'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close file picker"
            className="p-2 rounded-full hover:bg-white/15 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Volume Tabs & Search */}
        <div className="px-3 py-2.5 border-b border-slate-200 dark:border-slate-800 space-y-2 shrink-0 bg-slate-50 dark:bg-[#11161D]">
          <div className="flex items-center gap-1.5 flex-wrap">
            {volumes.map((v) => {
              const active = currentFolder?.volumeId === v.id;
              const Icon = v.id === 'sdcard' ? MemoryStick : HardDrive;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => {
                    const rootNode = nodesById[v.rootId];
                    if (rootNode) openFolder(rootNode);
                    else setCurrentFolderId(v.rootId);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[12px] font-medium transition-colors ${
                    active
                      ? 'bg-[#1D6FD8] text-white'
                      : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{v.label}</span>
                </button>
              );
            })}
            {(acceptCategory || extSet) && (
              <button
                type="button"
                onClick={() => setShowMatchingOnly((v) => !v)}
                className={`ml-auto px-2.5 py-1 rounded-full text-[11.5px] font-medium border ${
                  showMatchingOnly
                    ? 'bg-blue-50 dark:bg-blue-500/15 border-blue-400 text-blue-700 dark:text-blue-300'
                    : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500'
                }`}
              >
                {showMatchingOnly ? 'Filtered' : 'All files'}
              </button>
            )}
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search files in storage…"
              className="w-full h-9 pl-9 pr-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[13px] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          {/* Breadcrumb */}
          <div className="flex items-center gap-1 text-[12px] overflow-x-auto explorer-scroll py-0.5">
            <button
              type="button"
              disabled={!currentFolder?.parentId}
              onClick={() => {
                if (currentFolder?.parentId && nodesById[currentFolder.parentId]) {
                  openFolder(nodesById[currentFolder.parentId]);
                }
              }}
              className="p-1 rounded-full text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-30 shrink-0"
              title="Up one folder"
            >
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
            {breadcrumbs.map((crumb, idx) => (
              <React.Fragment key={crumb.id}>
                {idx > 0 && <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                <button
                  type="button"
                  onClick={() => openFolder(crumb)}
                  className={`whitespace-nowrap shrink-0 hover:text-blue-600 ${
                    idx === breadcrumbs.length - 1
                      ? 'font-semibold text-slate-900 dark:text-white'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {crumb.name}
                </button>
              </React.Fragment>
            ))}
          </div>
        </div>

        {/* List */}
        <div className="flex-1 min-h-0 overflow-y-auto explorer-scroll pb-safe divide-y divide-slate-100 dark:divide-slate-800/80">
          {quickMatches.length > 0 && currentFolderId === defaultRoot && (
            <div className="p-3 bg-blue-50/50 dark:bg-blue-500/5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-blue-700 dark:text-blue-300 mb-2 px-1">
                Quick Matches
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {quickMatches.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    disabled={busyId === m.id}
                    onClick={() => void handlePickFile(m)}
                    className="flex items-center gap-2.5 p-2 rounded-xl bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 hover:border-blue-400 text-left transition-colors"
                  >
                    <FileIcon node={m} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="text-[12.5px] font-medium text-slate-900 dark:text-white truncate">
                        {m.name}
                      </div>
                      <div className="text-[10.5px] font-mono text-slate-400">
                        {formatBytes(m.size)}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {items.length === 0 ? (
            <div className="p-10 text-center text-[13px] text-slate-500 dark:text-slate-400">
              {search.trim()
                ? 'No matching files found.'
                : 'No matching items in this folder.'}
            </div>
          ) : (
            items.map((item) => (
              <button
                key={item.id}
                type="button"
                disabled={busyId === item.id}
                onClick={() => {
                  if (item.kind === 'folder') openFolder(item);
                  else void handlePickFile(item);
                }}
                className="w-full px-4 py-2.5 flex items-center gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 text-left transition-colors disabled:opacity-50"
              >
                <FileIcon node={item} size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="text-[13.5px] font-medium text-slate-900 dark:text-white truncate">
                    {item.name}
                  </div>
                  <div className="text-[11.5px] font-mono tabular-nums text-slate-400">
                    {item.kind === 'folder' ? 'Folder' : formatBytes(item.size)}
                  </div>
                </div>
                {busyId === item.id ? (
                  <span className="text-[11px] text-blue-600 font-medium">Loading…</span>
                ) : item.kind === 'folder' ? (
                  <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                ) : null}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
