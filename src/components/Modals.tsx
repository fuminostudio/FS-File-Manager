import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Folder,
  X,
} from 'lucide-react';
import { FileNode } from '../types/fs';
import { getBlob } from '../db/storage';
import {
  buildNodePath,
  computeSha256Hex,
  formatBytes,
  formatDateExact,
} from '../utils/format';

/* ----------------------------- Create Modal ----------------------------- */
interface CreateModalProps {
  open: boolean;
  initialMode: 'folder' | 'file';
  parentPath: string;
  onClose: () => void;
  onCreate: (name: string, kind: 'folder' | 'file') => void;
}

export const CreateModal: React.FC<CreateModalProps> = ({
  open,
  initialMode,
  parentPath,
  onClose,
  onCreate,
}) => {
  const [kind, setKind] = useState<'folder' | 'file'>(initialMode);
  const [name, setName] = useState('');

  useEffect(() => {
    if (open) {
      setKind(initialMode);
      setName(initialMode === 'folder' ? 'New Folder' : 'notes.txt');
    }
  }, [open, initialMode]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    onCreate(trimmed, kind);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[1px] p-4"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl p-6 space-y-4"
      >
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            Create New
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
          <button
            type="button"
            onClick={() => {
              setKind('folder');
              setName('New Folder');
            }}
            className={`py-1.5 rounded-md text-[13px] font-medium transition-colors ${
              kind === 'folder'
                ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Folder
          </button>
          <button
            type="button"
            onClick={() => {
              setKind('file');
              setName('notes.txt');
            }}
            className={`py-1.5 rounded-md text-[13px] font-medium transition-colors ${
              kind === 'file'
                ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Code / Text File
          </button>
        </div>

        <div>
          <label className="block text-[12.5px] font-medium text-slate-700 dark:text-slate-300 mb-1.5">
            {kind === 'folder' ? 'Folder name' : 'File name'}
          </label>
          <input
            type="text"
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            className="w-full px-3 py-2 text-[14px] font-mono rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          {kind === 'file' && (
            <div className="mt-2 flex flex-wrap gap-1">
              {['.txt', '.json', '.js', '.ts', '.html', '.css', '.py', '.md', '.sql', '.csv'].map(
                (ext) => (
                  <button
                    key={ext}
                    type="button"
                    onClick={() => {
                      const dot = name.lastIndexOf('.');
                      const base = dot > 0 ? name.slice(0, dot) : name.trim() || 'untitled';
                      setName(`${base}${ext}`);
                    }}
                    className="px-2 py-0.5 rounded text-[11.5px] font-mono bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-blue-50 hover:text-blue-700 dark:hover:bg-blue-500/20 dark:hover:text-blue-300 transition-colors"
                  >
                    {ext}
                  </button>
                )
              )}
            </div>
          )}
          <p className="mt-1.5 text-[11.5px] font-mono text-slate-400 dark:text-slate-500 truncate">
            In {parentPath}
          </p>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-[13px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!name.trim()}
            className="px-4 py-2 rounded-lg text-[13px] font-medium bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40"
          >
            Create
          </button>
        </div>
      </form>
    </div>
  );
};

/* ----------------------------- Rename Modal ----------------------------- */
interface RenameModalProps {
  node: FileNode | null;
  onClose: () => void;
  onRename: (nodeId: string, newName: string) => void;
}

export const RenameModal: React.FC<RenameModalProps> = ({ node, onClose, onRename }) => {
  const [name, setName] = useState('');

  useEffect(() => {
    if (node) setName(node.name);
  }, [node]);

  if (!node) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || trimmed === node.name) {
      onClose();
      return;
    }
    onRename(node.id, trimmed);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[1px] p-4"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl p-6 space-y-4"
      >
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            Rename {node.kind === 'folder' ? 'Folder' : 'File'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <input
          type="text"
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          onFocus={(e) => {
            const dot = node.kind === 'file' ? e.currentTarget.value.lastIndexOf('.') : -1;
            if (dot > 0) e.currentTarget.setSelectionRange(0, dot);
            else e.currentTarget.select();
          }}
          className="w-full px-3 py-2 text-[14px] rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
        />

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-[13px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!name.trim()}
            className="px-4 py-2 rounded-lg text-[13px] font-medium bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40"
          >
            Save Name
          </button>
        </div>
      </form>
    </div>
  );
};

/* ------------------------- Move / Copy Picker Modal ------------------------- */
interface FolderPickerModalProps {
  open: boolean;
  mode: 'move' | 'copy';
  itemCount: number;
  allNodes: FileNode[];
  excludedIds: Set<string>;
  onClose: () => void;
  onConfirm: (targetFolderId: string) => void;
}

export const FolderPickerModal: React.FC<FolderPickerModalProps> = ({
  open,
  mode,
  itemCount,
  allNodes,
  excludedIds,
  onClose,
  onConfirm,
}) => {
  const [selectedFolderId, setSelectedFolderId] = useState<string>('root-internal');
  const [expanded, setExpanded] = useState<Set<string>>(
    new Set(['root-internal', 'root-sdcard'])
  );

  if (!open) return null;

  const folders = allNodes.filter((n) => !n.trashed && n.kind === 'folder');

  const toggleExpand = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderBranch = (parentId: string | null, depth: number): React.ReactNode => {
    const children = folders
      .filter((f) => f.parentId === parentId && !excludedIds.has(f.id))
      .sort((a, b) => a.name.localeCompare(b.name));

    return children.map((folder) => {
      const hasKids = folders.some((f) => f.parentId === folder.id && !excludedIds.has(f.id));
      const isOpen = expanded.has(folder.id);
      const isSelected = selectedFolderId === folder.id;

      return (
        <div key={folder.id}>
          <div
            style={{ paddingLeft: `${depth * 16 + 8}px` }}
            onClick={() => setSelectedFolderId(folder.id)}
            className={`flex items-center gap-1.5 py-1.5 pr-3 rounded-lg cursor-pointer text-[13.5px] transition-colors ${
              isSelected
                ? 'bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300 font-medium'
                : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleExpand(folder.id);
              }}
              className="w-4 h-4 flex items-center justify-center text-slate-400 shrink-0"
            >
              {hasKids ? (
                isOpen ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )
              ) : null}
            </button>
            <Folder className="w-4 h-4 text-amber-500 shrink-0" />
            <span className="truncate">{folder.name}</span>
          </div>
          {hasKids && isOpen && renderBranch(folder.id, depth + 1)}
        </div>
      );
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[1px] p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl overflow-hidden flex flex-col max-h-[80vh]"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              {mode === 'move' ? 'Move' : 'Copy'} {itemCount}{' '}
              {itemCount === 1 ? 'item' : 'items'} to…
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 overflow-y-auto explorer-scroll flex-1 min-h-[220px]">
          {renderBranch(null, 0)}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2 bg-slate-50/70 dark:bg-[#0E1117]/40">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-[13px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            onClick={() => {
              onConfirm(selectedFolderId);
              onClose();
            }}
            className="px-4 py-2 rounded-lg text-[13px] font-medium bg-blue-600 text-white hover:bg-blue-700"
          >
            {mode === 'move' ? 'Move Here' : 'Copy Here'}
          </button>
        </div>
      </div>
    </div>
  );
};

/* ------------------------- Properties Slide-Over Drawer ------------------------- */
interface PropertiesDrawerProps {
  node: FileNode | null;
  allNodes: FileNode[];
  nodesById: Record<string, FileNode>;
  onClose: () => void;
}

export const PropertiesDrawer: React.FC<PropertiesDrawerProps> = ({
  node,
  allNodes,
  nodesById,
  onClose,
}) => {
  const [sha256, setSha256] = useState<string>('');

  useEffect(() => {
    setSha256('');
    if (!node || node.kind !== 'file' || !node.hasBlob) return;
    let cancelled = false;
    getBlob(node.id).then((blob) => {
      if (!blob || cancelled) return;
      computeSha256Hex(blob).then((hex) => {
        if (!cancelled) setSha256(hex);
      });
    });
    return () => {
      cancelled = true;
    };
  }, [node?.id, node?.hasBlob]);

  if (!node) return null;

  const fullPath = buildNodePath(node.id, nodesById);

  let folderFiles = 0;
  let folderSubfolders = 0;
  let folderSize = 0;
  if (node.kind === 'folder') {
    const queue = [node.id];
    const visited = new Set<string>([node.id]);
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const n of allNodes) {
        if (n.trashed || n.parentId !== cur || visited.has(n.id)) continue;
        visited.add(n.id);
        if (n.kind === 'folder') {
          folderSubfolders++;
          queue.push(n.id);
        } else {
          folderFiles++;
          folderSize += n.size;
        }
      }
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-[1px] p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="File properties"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[85vh] bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="h-14 px-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
          <h2 className="font-display text-[15px] font-semibold text-slate-900 dark:text-white">
            Properties
          </h2>
          <button
            onClick={onClose}
            aria-label="Close properties"
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto explorer-scroll p-5 space-y-5 text-[13.5px]">
          <div>
            <div className="text-[11.5px] text-slate-400 dark:text-slate-500 mb-1">Name</div>
            <div className="font-medium text-slate-900 dark:text-white break-all">{node.name}</div>
          </div>

          <div>
            <div className="text-[11.5px] text-slate-400 dark:text-slate-500 mb-1">Location</div>
            <div className="font-mono text-[12px] text-slate-700 dark:text-slate-300 break-all bg-slate-50 dark:bg-slate-900/70 rounded-lg px-2.5 py-2 border border-slate-200/80 dark:border-slate-800">
              {fullPath}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 pt-3 border-t border-slate-100 dark:border-slate-800">
            <div>
              <div className="text-[11.5px] text-slate-400 dark:text-slate-500 mb-0.5">Type</div>
              <div className="text-slate-800 dark:text-slate-200">
                {node.kind === 'folder' ? 'Folder' : node.mimeType}
              </div>
            </div>
            <div>
              <div className="text-[11.5px] text-slate-400 dark:text-slate-500 mb-0.5">Size</div>
              <div className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                {node.kind === 'folder'
                  ? formatBytes(folderSize)
                  : `${formatBytes(node.size)} (${node.size.toLocaleString()} B)`}
              </div>
            </div>
          </div>

          {node.kind === 'folder' && (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
              <div className="text-[11.5px] text-slate-400 dark:text-slate-500 mb-0.5">Contains</div>
              <div className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                {folderFiles} {folderFiles === 1 ? 'file' : 'files'}, {folderSubfolders}{' '}
                {folderSubfolders === 1 ? 'folder' : 'folders'}
              </div>
            </div>
          )}

          {node.dimensions && (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
              <div className="text-[11.5px] text-slate-400 dark:text-slate-500 mb-0.5">
                Dimensions
              </div>
              <div className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                {node.dimensions}
              </div>
            </div>
          )}

          <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <div>
              <div className="text-[11.5px] text-slate-400 dark:text-slate-500 mb-0.5">
                Modified
              </div>
              <div className="font-mono tabular-nums text-[12.5px] text-slate-700 dark:text-slate-300">
                {formatDateExact(node.modifiedAt)}
              </div>
            </div>
            <div>
              <div className="text-[11.5px] text-slate-400 dark:text-slate-500 mb-0.5">
                Created
              </div>
              <div className="font-mono tabular-nums text-[12.5px] text-slate-700 dark:text-slate-300">
                {formatDateExact(node.createdAt)}
              </div>
            </div>
          </div>

          {sha256 && (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
              <div className="text-[11.5px] text-slate-400 dark:text-slate-500 mb-1">
                SHA-256 Checksum
              </div>
              <div className="font-mono text-[11px] break-all text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/70 rounded-lg px-2.5 py-2 border border-slate-200/80 dark:border-slate-800">
                {sha256}
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0E1117]/40 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg text-[13px] font-medium bg-[#1D6FD8] text-white hover:bg-blue-700"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

/* ------------------------- Confirm Delete Modal ------------------------- */
interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  showRecycleCheckbox?: boolean;
  recycleChecked?: boolean;
  recycleLabel?: string;
  onRecycleCheckedChange?: (checked: boolean) => void;
  onClose: () => void;
  onConfirm: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  open,
  title,
  description,
  confirmLabel,
  showRecycleCheckbox = false,
  recycleChecked = true,
  recycleLabel = 'Move to Recycle Bin (keep for 30 days)',
  onRecycleCheckedChange,
  onClose,
  onConfirm,
}) => {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[1px] p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl p-6 space-y-4"
      >
        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
          {title}
        </h2>
        <p className="text-[13.5px] text-slate-600 dark:text-slate-400 leading-relaxed">
          {description}
        </p>
        {showRecycleCheckbox && (
          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={recycleChecked}
              onChange={(e) => onRecycleCheckedChange?.(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-[#1D6FD8] rounded cursor-pointer"
            />
            <span className="text-[13px] font-medium text-slate-800 dark:text-slate-200 leading-snug">
              {recycleLabel}
            </span>
          </label>
        )}
        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-[13px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            onClick={() => {
              onConfirm();
              onClose();
            }}
            className={`px-4 py-2 rounded-lg text-[13px] font-medium text-white ${
              showRecycleCheckbox && recycleChecked
                ? 'bg-[#1D6FD8] hover:bg-blue-700'
                : 'bg-red-600 hover:bg-red-700'
            }`}
          >
            {showRecycleCheckbox && recycleChecked ? 'Move to Bin' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
