import React from 'react';
import {
  ClipboardCopy,
  ClipboardList,
  ClipboardPaste,
  Scissors,
  Trash2,
  X,
} from 'lucide-react';
import { ClipboardEntry } from '../types/fs';
import { formatDateShort } from '../utils/format';

interface ClipboardDrawerProps {
  open: boolean;
  entries: ClipboardEntry[];
  targetFolderName: string;
  onClose: () => void;
  onPasteEntry: (entry: ClipboardEntry) => void;
  onRemoveEntry: (entryId: string) => void;
  onClearAll: () => void;
}

export const ClipboardDrawer: React.FC<ClipboardDrawerProps> = ({
  open,
  entries,
  targetFolderName,
  onClose,
  onPasteEntry,
  onRemoveEntry,
  onClearAll,
}) => {
  const touchStartRef = React.useRef<{ x: number; y: number } | null>(null);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-slate-950/40 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Clipboard"
        onTouchStart={(e) => {
          if (e.touches.length === 1) {
            touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
          }
        }}
        onTouchEnd={(e) => {
          if (!touchStartRef.current || e.changedTouches.length === 0) return;
          const dx = e.changedTouches[0].clientX - touchStartRef.current.x;
          const dy = e.changedTouches[0].clientY - touchStartRef.current.y;
          touchStartRef.current = null;
          if (dx > 50 && Math.abs(dx) > Math.abs(dy) * 1.2) {
            onClose();
          }
        }}
        className="relative z-10 h-full w-full max-w-[300px] bg-white dark:bg-[#161B22] border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col select-none"
      >
        {/* Header */}
        <div className="pt-safe bg-[#1D6FD8] dark:bg-[#132238] text-white shrink-0">
          <div className="h-14 px-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <ClipboardList className="w-[18px] h-[18px] shrink-0" />
              <h2 className="font-display text-[15.5px] font-semibold truncate">Clipboard</h2>
              {entries.length > 0 && (
                <span className="text-[11.5px] font-mono tabular-nums bg-white/20 px-1.5 py-0.5 rounded">
                  {entries.length}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {entries.length > 0 && (
                <button
                  type="button"
                  onClick={onClearAll}
                  title="Clear clipboard"
                  className="p-1.5 rounded-full text-white/85 hover:bg-white/15"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close clipboard"
                className="p-1.5 rounded-full text-white/85 hover:bg-white/15"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div className="px-4 pb-2.5 text-[11.5px] text-white/80 truncate">
            Paste target: <span className="font-medium text-white">{targetFolderName}</span>
          </div>
        </div>

        {/* Entries list */}
        <div className="flex-1 overflow-y-auto explorer-scroll p-2.5 space-y-2 pb-safe">
          {entries.length === 0 ? (
            <div className="h-full min-h-[240px] flex flex-col items-center justify-center px-5 text-center">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mb-3">
                <ClipboardList className="w-6 h-6" />
              </div>
              <p className="text-[13.5px] font-medium text-slate-700 dark:text-slate-200">
                Clipboard is empty
              </p>
              <p className="mt-1 text-[12px] text-slate-500 dark:text-slate-400 leading-relaxed">
                Copy or cut files and folders to queue them here for quick pasting anywhere.
              </p>
            </div>
          ) : (
            entries.map((entry) => {
              const isCut = entry.mode === 'cut';
              return (
                <div
                  key={entry.id}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 space-y-2"
                >
                  <div className="flex items-start gap-2.5">
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                        isCut
                          ? 'bg-amber-50 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400'
                          : 'bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400'
                      }`}
                    >
                      {isCut ? (
                        <Scissors className="w-4 h-4" />
                      ) : (
                        <ClipboardCopy className="w-4 h-4" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[13px] font-medium text-slate-900 dark:text-white truncate">
                        {entry.label}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                        {isCut ? 'Cut' : 'Copy'} · {entry.count}{' '}
                        {entry.count === 1 ? 'item' : 'items'} · {formatDateShort(entry.createdAt)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveEntry(entry.id)}
                      aria-label="Remove from clipboard"
                      className="p-1 rounded-md text-slate-400 hover:text-red-500 hover:bg-slate-200/60 dark:hover:bg-slate-800 shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => onPasteEntry(entry)}
                    className="w-full py-1.5 px-3 rounded-lg bg-[#1D6FD8] hover:bg-blue-700 text-white text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5" />
                    <span>{isCut ? 'Move Here' : 'Paste Here'}</span>
                  </button>
                </div>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
};
