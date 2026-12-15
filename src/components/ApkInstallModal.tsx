import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Download, Package, Shield, X } from 'lucide-react';
import { FileNode } from '../types/fs';
import { formatBytes, formatDateExact } from '../utils/format';
import {
  getNativeApkIconUrl,
  getNativeApkInfo,
  getNativeZipApkInfo,
  installNativeApk,
  installNativeApkFromZip,
  NativeApkInfo,
} from '../utils/nativeFs';

export interface ApkPromptTarget {
  node: FileNode;
  zipSource?: {
    zipPath: string;
    entryName: string;
  };
}

interface ApkInstallModalProps {
  target: ApkPromptTarget | null;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

function shortPerm(perm: string): string {
  const idx = perm.lastIndexOf('.');
  return idx >= 0 ? perm.slice(idx + 1) : perm;
}

export const ApkInstallModal: React.FC<ApkInstallModalProps> = ({
  target,
  onClose,
  onNotify,
}) => {
  const [info, setInfo] = useState<NativeApkInfo | null>(null);
  const [iconPath, setIconPath] = useState<string | null>(null);
  const [iconFailed, setIconFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [permsExpanded, setPermsExpanded] = useState(false);

  useEffect(() => {
    setInfo(null);
    setIconPath(null);
    setIconFailed(false);
    setError(null);
    setPermsExpanded(false);

    if (!target) return;

    const { node, zipSource } = target;
    if (zipSource) {
      setLoading(true);
      const timer = window.setTimeout(() => {
        const res = getNativeZipApkInfo(zipSource.zipPath, zipSource.entryName);
        if (res.ok && res.info) {
          setInfo(res.info);
          if (res.cachedPath) setIconPath(res.cachedPath);
        } else {
          setError(res.error || null);
        }
        setLoading(false);
      }, 20);
      return () => window.clearTimeout(timer);
    }

    if (node.nativePath) {
      setIconPath(node.nativePath);
      setLoading(true);
      const timer = window.setTimeout(() => {
        const res = getNativeApkInfo(node.nativePath!);
        if (res.ok && res.info) {
          setInfo(res.info);
        } else {
          setError(res.error || null);
        }
        setLoading(false);
      }, 20);
      return () => window.clearTimeout(timer);
    }
  }, [target]);

  if (!target) return null;

  const { node, zipSource } = target;
  const fallbackMeta = node.apkMeta;
  const displayLabel = info?.label || node.name.replace(/\.apk$/i, '');
  const displayPackage = info?.packageName || fallbackMeta?.packageName || 'Unknown package';
  const displayVersionName = info?.versionName || fallbackMeta?.versionName || '—';
  const displayVersionCode = info?.versionCode ?? fallbackMeta?.versionCode;
  const displayMinSdk = info?.minSdk || fallbackMeta?.minSdk;
  const displayTargetSdk = info?.targetSdk;
  const displaySize = info?.size || node.size;
  const displayModified = info?.modifiedAt || node.modifiedAt;
  const permissions = info?.permissions || fallbackMeta?.permissions || [];

  const iconUrl = iconPath ? getNativeApkIconUrl(iconPath) : null;

  const handleInstall = () => {
    if (zipSource) {
      onNotify('Preparing APK for install…');
      const res = installNativeApkFromZip(zipSource.zipPath, zipSource.entryName);
      if (!res.ok) {
        onNotify(res.error || 'Could not install APK');
      } else if (res.needsPermission) {
        onNotify('Allow "Install unknown apps" for FS File Manager, then tap again');
      }
      onClose();
      return;
    }

    if (node.nativePath) {
      const res = installNativeApk(node.nativePath);
      if (!res.ok) {
        onNotify(res.error || 'Could not launch APK installer');
      } else if (res.needsPermission) {
        onNotify('Allow "Install unknown apps" for FS File Manager, then tap again');
      }
      onClose();
      return;
    }

    onNotify('APK installation is available in the Android app');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/55 backdrop-blur-[1px] p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="APK package details"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[88vh] bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header with APK icon & identity */}
        <div className="p-5 pb-4 border-b border-slate-100 dark:border-slate-800 flex items-center gap-3.5 shrink-0">
          {iconUrl && !iconFailed ? (
            <img
              src={iconUrl}
              alt={displayLabel}
              onError={() => setIconFailed(true)}
              className="w-13 h-13 rounded-2xl object-contain bg-slate-100 dark:bg-slate-800 p-1 shrink-0"
            />
          ) : (
            <div className="w-13 h-13 rounded-2xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Package className="w-7 h-7" />
            </div>
          )}

          <div className="flex-1 min-w-0">
            <h2 className="font-display text-[16px] font-semibold text-slate-900 dark:text-white truncate">
              {displayLabel}
            </h2>
            <p className="text-[12px] font-mono text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {loading ? 'Reading package info…' : displayPackage}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-full text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Properties body */}
        <div className="flex-1 overflow-y-auto explorer-scroll p-5 space-y-4 text-[13px]">
          {error && !info && (
            <div className="text-[12px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/25 rounded-lg px-3 py-2">
              Detailed package metadata unavailable ({error}). You can still try installing this APK.
            </div>
          )}

          <div className="grid grid-cols-2 gap-x-4 gap-y-3">
            <div>
              <div className="text-[11px] text-slate-400 dark:text-slate-500">Version</div>
              <div className="font-mono font-medium text-slate-900 dark:text-white mt-0.5">
                {displayVersionName}
                {displayVersionCode !== undefined ? ` (${displayVersionCode})` : ''}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400 dark:text-slate-500">File Size</div>
              <div className="font-mono tabular-nums font-medium text-slate-900 dark:text-white mt-0.5">
                {formatBytes(displaySize)}
              </div>
            </div>
            {displayMinSdk && (
              <div>
                <div className="text-[11px] text-slate-400 dark:text-slate-500">Min Android</div>
                <div className="font-mono text-slate-800 dark:text-slate-200 mt-0.5">
                  {displayMinSdk}
                </div>
              </div>
            )}
            {displayTargetSdk && (
              <div>
                <div className="text-[11px] text-slate-400 dark:text-slate-500">Target SDK</div>
                <div className="font-mono text-slate-800 dark:text-slate-200 mt-0.5">
                  {displayTargetSdk}
                </div>
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
            <div>
              <div className="text-[11px] text-slate-400 dark:text-slate-500">File Name</div>
              <div className="font-mono text-[12px] text-slate-700 dark:text-slate-300 break-all mt-0.5">
                {node.name}
              </div>
            </div>
            {zipSource && (
              <div>
                <div className="text-[11px] text-slate-400 dark:text-slate-500">Source Archive</div>
                <div className="font-mono text-[12px] text-slate-700 dark:text-slate-300 break-all mt-0.5">
                  {zipSource.entryName}
                </div>
              </div>
            )}
            <div>
              <div className="text-[11px] text-slate-400 dark:text-slate-500">Modified</div>
              <div className="font-mono tabular-nums text-[12px] text-slate-700 dark:text-slate-300 mt-0.5">
                {formatDateExact(displayModified)}
              </div>
            </div>
          </div>

          {/* Permissions section */}
          {permissions.length > 0 && (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setPermsExpanded((v) => !v)}
                className="w-full flex items-center justify-between text-left py-1"
              >
                <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-slate-800 dark:text-slate-200">
                  <Shield className="w-3.5 h-3.5 text-slate-400" />
                  Permissions ({permissions.length})
                </span>
                {permsExpanded ? (
                  <ChevronUp className="w-4 h-4 text-slate-400" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-400" />
                )}
              </button>
              {permsExpanded && (
                <div className="mt-2 max-h-40 overflow-y-auto explorer-scroll space-y-1 bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 rounded-lg p-2.5">
                  {permissions.map((perm) => (
                    <div
                      key={perm}
                      title={perm}
                      className="text-[11.5px] font-mono text-slate-600 dark:text-slate-300 truncate"
                    >
                      {shortPerm(perm)}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Bottom action buttons: Cancel and Install */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0E1117]/40 grid grid-cols-2 gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] px-4 rounded-xl text-[13.5px] font-medium bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-300/80 dark:hover:bg-slate-700 transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleInstall}
            className="min-h-[42px] px-4 rounded-xl text-[13.5px] font-semibold bg-emerald-600 text-white hover:bg-emerald-700 transition-colors inline-flex items-center justify-center gap-1.5"
          >
            <Download className="w-4 h-4" />
            <span>Install</span>
          </button>
        </div>
      </div>
    </div>
  );
};
