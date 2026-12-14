import React from 'react';
import { FolderOpen, HardDrive, ShieldAlert, ShieldCheck, X } from 'lucide-react';

export interface NativePermissionBridge {
  isAndroid?: () => boolean;
  hasStoragePermission?: () => boolean;
  requestStoragePermission?: () => void;
  openAllFilesAccessSettings?: () => void;
}

declare global {
  interface Window {
    FSNativeBridge?: NativePermissionBridge;
  }
}

interface PermissionModalProps {
  open: boolean;
  status: 'undecided' | 'granted' | 'denied';
  isNativeAndroid: boolean;
  onAllow: () => void;
  onOpenFolderAccess: () => void;
  onDeny: () => void;
  onClose: () => void;
}

export const PermissionModal: React.FC<PermissionModalProps> = ({
  open,
  status,
  isNativeAndroid,
  onAllow,
  onOpenFolderAccess,
  onDeny,
  onClose,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="permission-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden"
      >
        {/* Top blue accent header */}
        <div className="bg-[#1D6FD8] dark:bg-[#132238] px-6 py-5 text-white flex items-start justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-full bg-white/15 flex items-center justify-center shrink-0">
              {status === 'granted' ? (
                <ShieldCheck className="w-6 h-6 text-white" />
              ) : (
                <HardDrive className="w-6 h-6 text-white" />
              )}
            </div>
            <div>
              <h2
                id="permission-title"
                className="font-display text-[17px] font-semibold leading-snug"
              >
                Storage Access Permission
              </h2>
              <p className="text-[12.5px] text-white/80 mt-0.5">
                FS File Manager · All Files Access
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close permission dialog"
            className="p-1.5 rounded-full text-white/80 hover:bg-white/15 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-4 text-[13.5px] text-slate-600 dark:text-slate-300 leading-relaxed">
          <p>
            Allow <strong className="text-slate-900 dark:text-white">FS File Manager</strong> to
            browse, edit, move, compress, and delete files across your device storage.
          </p>

          <ul className="space-y-2 text-[13px] text-slate-700 dark:text-slate-300">
            <li className="flex items-center gap-2.5">
              <span className="w-1.5 h-1.5 rounded-full bg-[#1D6FD8] shrink-0" />
              <span>Images, audio, videos, documents, archives, and APKs</span>
            </li>
            <li className="flex items-center gap-2.5">
              <span className="w-1.5 h-1.5 rounded-full bg-[#1D6FD8] shrink-0" />
              <span>PDF, Word, spreadsheet, hex, and code file reading</span>
            </li>
            <li className="flex items-center gap-2.5">
              <span className="w-1.5 h-1.5 rounded-full bg-[#1D6FD8] shrink-0" />
              <span>Storage Analyzer for large files, duplicates, and cleanup</span>
            </li>
          </ul>

          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200/70 dark:border-amber-500/25 text-[12.5px] text-amber-800 dark:text-amber-200">
            <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <span>
              On <strong>Android 11+</strong>, Google restricts direct access to{' '}
              <code className="font-mono text-[12px]">Android/data</code> and{' '}
              <code className="font-mono text-[12px]">Android/obb</code> even with All Files Access.
              You can browse <code className="font-mono text-[12px]">Android/media</code> normally.
            </span>
          </div>

          {status === 'granted' && (
            <div className="flex items-center gap-2 text-[12.5px] font-medium text-emerald-700 dark:text-emerald-400">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Storage access is enabled for this app.</span>
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="px-6 py-4 bg-slate-50 dark:bg-[#0E1117]/60 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2">
          <button
            type="button"
            onClick={onDeny}
            className="px-4 py-2 rounded-lg text-[13px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
          >
            Not Now
          </button>
          {!isNativeAndroid && (
            <button
              type="button"
              onClick={onOpenFolderAccess}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-[13px] font-medium bg-slate-200/80 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-300/80 dark:hover:bg-slate-700 transition-colors"
            >
              <FolderOpen className="w-4 h-4" />
              <span>Pick Folder</span>
            </button>
          )}
          <button
            type="button"
            onClick={onAllow}
            className="inline-flex items-center justify-center gap-1.5 px-5 py-2 rounded-lg text-[13px] font-semibold bg-[#1D6FD8] text-white hover:bg-blue-700 transition-colors"
          >
            <span>{isNativeAndroid ? 'Grant Permission' : 'Allow Access'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
