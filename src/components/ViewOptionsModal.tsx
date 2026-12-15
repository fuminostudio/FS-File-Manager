import React from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  LayoutGrid,
  List,
  X,
} from 'lucide-react';
import { ItemSize, SortDir, SortKey, ViewMode } from '../types/fs';

interface ViewOptionsModalProps {
  open: boolean;
  folderLabel: string;
  viewMode: ViewMode;
  itemSize: ItemSize;
  sortKey: SortKey;
  sortDir: SortDir;
  onClose: () => void;
  onChangeViewMode: (mode: ViewMode) => void;
  onChangeItemSize: (size: ItemSize) => void;
  onChangeSortKey: (key: SortKey) => void;
  onChangeSortDir: (dir: SortDir) => void;
  onApplyToAll: () => void;
}

const SORT_OPTIONS: Array<{ key: SortKey; label: string }> = [
  { key: 'name', label: 'Name' },
  { key: 'size', label: 'Size' },
  { key: 'modifiedAt', label: 'Date' },
  { key: 'type', label: 'Type' },
];

const SIZE_OPTIONS: Array<{ key: ItemSize; label: string; hint: string }> = [
  { key: 'sm', label: 'Small', hint: 'Compact' },
  { key: 'md', label: 'Medium', hint: 'Default' },
  { key: 'lg', label: 'Large', hint: 'Spacious' },
];

export const ViewOptionsModal: React.FC<ViewOptionsModalProps> = ({
  open,
  folderLabel,
  viewMode,
  itemSize,
  sortKey,
  sortDir,
  onClose,
  onChangeViewMode,
  onChangeItemSize,
  onChangeSortKey,
  onChangeSortDir,
  onApplyToAll,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="View and sorting options"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-100 dark:border-slate-800">
          <div className="min-w-0">
            <h2 className="font-display text-[15px] font-semibold text-slate-900 dark:text-white">
              View &amp; Sort Options
            </h2>
            <p className="text-[12px] text-slate-500 dark:text-slate-400 truncate">
              Saved for {folderLabel}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close view options"
            className="p-2 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Layout */}
          <div className="space-y-2">
            <div className="text-[12px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Layout
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { mode: 'list', label: 'List', Icon: List },
                  { mode: 'grid', label: 'Grid', Icon: LayoutGrid },
                ] as const
              ).map(({ mode, label, Icon }) => {
                const active = viewMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onChangeViewMode(mode)}
                    className={`min-h-[44px] flex items-center justify-center gap-2 rounded-xl border text-[13.5px] font-medium transition-colors ${
                      active
                        ? 'border-[#1D6FD8] bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Item Size */}
          <div className="space-y-2">
            <div className="text-[12px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Size
            </div>
            <div className="grid grid-cols-3 gap-2">
              {SIZE_OPTIONS.map((opt) => {
                const active = itemSize === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => onChangeItemSize(opt.key)}
                    className={`min-h-[48px] flex flex-col items-center justify-center rounded-xl border px-2 py-1.5 transition-colors ${
                      active
                        ? 'border-[#1D6FD8] bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <span className="text-[13px] font-medium leading-tight">{opt.label}</span>
                    <span className="text-[10.5px] text-slate-400 dark:text-slate-500 leading-tight mt-0.5">
                      {opt.hint}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Sort By */}
          <div className="space-y-2">
            <div className="text-[12px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Sort By
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {SORT_OPTIONS.map((opt) => {
                const active = sortKey === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => onChangeSortKey(opt.key)}
                    className={`min-h-[44px] flex items-center justify-between px-3 rounded-xl border text-[13px] font-medium transition-colors ${
                      active
                        ? 'border-[#1D6FD8] bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <span>{opt.label}</span>
                    {active && <Check className="w-4 h-4 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Order */}
          <div className="space-y-2">
            <div className="text-[12px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Order
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onChangeSortDir('asc')}
                className={`min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl border text-[13px] font-medium transition-colors ${
                  sortDir === 'asc'
                    ? 'border-[#1D6FD8] bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                }`}
              >
                <ArrowUp className="w-4 h-4" />
                <span>Ascending</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeSortDir('desc')}
                className={`min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl border text-[13px] font-medium transition-colors ${
                  sortDir === 'desc'
                    ? 'border-[#1D6FD8] bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                }`}
              >
                <ArrowDown className="w-4 h-4" />
                <span>Descending</span>
              </button>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-[#11161D] flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              onApplyToAll();
              onClose();
            }}
            className="text-[12.5px] font-medium text-blue-600 dark:text-blue-400 hover:underline px-2 py-2"
          >
            Apply to all folders
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-[13px] font-semibold bg-[#1D6FD8] text-white hover:bg-blue-700 transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
