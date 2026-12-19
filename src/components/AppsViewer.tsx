import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ExternalLink,
  Info,
  LayoutGrid,
  List,
  Package,
  RefreshCw,
  Save,
  Search,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import { FileNode } from '../types/fs';
import { formatBytes, formatDateShort } from '../utils/format';
import {
  backupNativeAppApk,
  getNativeAppIconUrl,
  InstalledAppInfo,
  installNativeApk,
  isNativeAndroidEnv,
  launchNativeApp,
  listNativeInstalledApps,
  openNativeAppInfo,
  uninstallNativeApp,
} from '../utils/nativeFs';
import { FileIcon } from './FileIcon';

interface AppsViewerProps {
  apkNodes: FileNode[];
  onPreviewNode: (node: FileNode) => void;
  onNotify: (msg: string) => void;
  refreshRef?: React.MutableRefObject<(() => Promise<void>) | null>;
}

type AppTab = 'user' | 'system' | 'apks' | 'all';
type AppSort = 'name' | 'size' | 'updated';

const AppIconImg: React.FC<{
  packageName: string;
  label: string;
  isSystem: boolean;
  size?: 'md' | 'lg';
}> = ({ packageName, label, isSystem, size = 'md' }) => {
  const [failed, setFailed] = useState(false);
  const url = useMemo(() => getNativeAppIconUrl(packageName), [packageName]);

  useEffect(() => {
    setFailed(false);
  }, [url]);

  const sizeCls = size === 'lg' ? 'w-12 h-12 sm:w-14 sm:h-14 rounded-2xl' : 'w-11 h-11 rounded-xl';

  if (url && !failed) {
    return (
      <img
        src={url}
        alt={label}
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className={`${sizeCls} object-contain shrink-0 bg-slate-100 dark:bg-slate-800/70`}
      />
    );
  }

  return (
    <div
      className={`${sizeCls} flex items-center justify-center shrink-0 font-display font-bold ${
        size === 'lg' ? 'text-[18px]' : 'text-[16px]'
      } ${
        isSystem
          ? 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
          : 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
      }`}
    >
      {(label || packageName).charAt(0).toUpperCase()}
    </div>
  );
};

export const AppsViewer: React.FC<AppsViewerProps> = ({
  apkNodes,
  onPreviewNode,
  onNotify,
  refreshRef,
}) => {
  const isNative = isNativeAndroidEnv() && typeof window.FSNativeBridge?.listInstalledApps === 'function';
  const [tab, setTab] = useState<AppTab>(isNative ? 'user' : 'apks');
  const [sortBy, setSortBy] = useState<AppSort>('name');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [query, setQuery] = useState('');
  const [apps, setApps] = useState<InstalledAppInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedApp, setSelectedApp] = useState<InstalledAppInfo | null>(null);

  const loadApps = useCallback(() => {
    if (!isNative) return Promise.resolve();
    setLoading(true);
    setError(null);
    return new Promise<void>((resolve) => {
      window.setTimeout(() => {
        const res = listNativeInstalledApps();
        if (res.ok) {
          setApps(res.apps);
        } else {
          setError(res.error || 'Could not load installed apps');
        }
        setLoading(false);
        resolve();
      }, 30);
    });
  }, [isNative]);

  useEffect(() => {
    loadApps();
  }, [loadApps]);

  useEffect(() => {
    if (!refreshRef) return;
    refreshRef.current = loadApps;
    return () => {
      refreshRef.current = null;
    };
  }, [refreshRef, loadApps]);

  const counts = useMemo(() => {
    let user = 0;
    let system = 0;
    for (const a of apps) {
      if (a.isSystem) system++;
      else user++;
    }
    return { user, system, apks: apkNodes.length, all: apps.length };
  }, [apps, apkNodes.length]);

  const filteredApps = useMemo(() => {
    const q = query.trim().toLowerCase();
    return apps
      .filter((a) => {
        if (tab === 'user' && a.isSystem) return false;
        if (tab === 'system' && !a.isSystem) return false;
        if (!q) return true;
        return a.label.toLowerCase().includes(q) || a.packageName.toLowerCase().includes(q);
      })
      .sort((a, b) => {
        if (sortBy === 'size') return b.size - a.size;
        if (sortBy === 'updated') return b.updatedAt - a.updatedAt;
        return a.label.localeCompare(b.label, undefined, { sensitivity: 'base' });
      });
  }, [apps, tab, query, sortBy]);

  const filteredApks = useMemo(() => {
    const q = query.trim().toLowerCase();
    return apkNodes
      .filter((n) => !q || n.name.toLowerCase().includes(q))
      .sort((a, b) => {
        if (sortBy === 'size') return b.size - a.size;
        if (sortBy === 'updated') return b.modifiedAt - a.modifiedAt;
        return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
      });
  }, [apkNodes, query, sortBy]);

  const totalSize = useMemo(() => {
    if (tab === 'apks') return filteredApks.reduce((acc, n) => acc + (n.size || 0), 0);
    return filteredApps.reduce((acc, a) => acc + (a.size || 0), 0);
  }, [tab, filteredApks, filteredApps]);

  return (
    <div className="max-w-[1040px] mx-auto px-3 sm:px-5 py-4 space-y-3">
      {/* Combined Apps + APK Files Switcher & Controls */}
      <div className="bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/90 overflow-x-auto explorer-scroll max-w-full">
            {(
              [
                { id: 'user', label: 'Installed', count: counts.user },
                { id: 'system', label: 'System', count: counts.system },
                { id: 'apks', label: 'APK Files', count: counts.apks },
                { id: 'all', label: 'All Apps', count: counts.all },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-3 py-1.5 rounded-lg text-[12.5px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  tab === t.id
                    ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {t.label}{' '}
                <span className="font-mono tabular-nums text-[11px] opacity-75">{t.count}</span>
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as AppSort)}
              aria-label="Sort by"
              className="px-2.5 py-1.5 rounded-lg text-[12.5px] bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-transparent focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="name">Sort: Name</option>
              <option value="size">Sort: Size</option>
              <option value="updated">Sort: Updated</option>
            </select>
            <button
              type="button"
              onClick={() => setViewMode((v) => (v === 'grid' ? 'list' : 'grid'))}
              title={viewMode === 'grid' ? 'Switch to list view' : 'Switch to grid view'}
              className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {viewMode === 'grid' ? <List className="w-4 h-4" /> : <LayoutGrid className="w-4 h-4" />}
            </button>
            {isNative && tab !== 'apks' && (
              <button
                type="button"
                onClick={loadApps}
                title="Refresh installed apps"
                className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={tab === 'apks' ? 'Search APK files…' : 'Search app name or package…'}
              className="w-full pl-9 pr-8 py-2 rounded-xl text-[13px] bg-slate-100 dark:bg-slate-800/80 text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <span className="hidden sm:inline text-[12px] font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
            {tab === 'apks' ? `${filteredApks.length} APKs` : `${filteredApps.length} apps`} ·{' '}
            {formatBytes(totalSize)}
          </span>
        </div>
      </div>

      {error && tab !== 'apks' && (
        <div className="p-4 rounded-xl bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/25 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* APK Files View */}
      {tab === 'apks' ? (
        <div className="bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {filteredApks.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400 flex flex-col items-center gap-2">
              <Package className="w-7 h-7 text-slate-300 dark:text-slate-600" />
              <span>No `.apk` files found in storage.</span>
            </div>
          ) : viewMode === 'grid' ? (
            <div className="p-2.5 sm:p-4 grid grid-cols-4 sm:grid-cols-5 md:grid-cols-6 xl:grid-cols-7 gap-2 sm:gap-3">
              {filteredApks.map((node) => (
                <button
                  key={node.id}
                  type="button"
                  onClick={() => onPreviewNode(node)}
                  className="flex flex-col items-center text-center p-1.5 sm:p-2.5 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                >
                  <div className="mb-1.5">
                    <FileIcon node={node} size="lg" />
                  </div>
                  <div className="text-[11px] sm:text-[12.5px] font-medium text-slate-900 dark:text-slate-100 truncate w-full leading-tight">
                    {node.name}
                  </div>
                  <div className="text-[9.5px] sm:text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500 truncate w-full mt-0.5">
                    {formatBytes(node.size)}
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filteredApks.map((node) => (
                <div
                  key={node.id}
                  onClick={() => onPreviewNode(node)}
                  className="flex items-center gap-3.5 px-4 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
                >
                  <FileIcon node={node} size="md" />
                  <div className="flex-1 min-w-0">
                    <div className="text-[14px] font-medium text-slate-900 dark:text-slate-100 truncate">
                      {node.name}
                    </div>
                    <div className="text-[11.5px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
                      {formatBytes(node.size)} · {formatDateShort(node.modifiedAt)}
                    </div>
                  </div>
                  <span className="text-[12px] font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
                    Install
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : !isNative ? (
        <div className="bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex items-start gap-4">
          <div className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
            <Smartphone className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-[15.5px] font-semibold text-slate-900 dark:text-white">
              Device App Manager
            </h2>
            <p className="mt-1 text-[13px] text-slate-500 dark:text-slate-400 leading-relaxed">
              Installed user and system apps are listed on the Android APK build. Use the{' '}
              <button
                type="button"
                onClick={() => setTab('apks')}
                className="text-blue-600 dark:text-blue-400 font-medium hover:underline"
              >
                APK Files
              </button>{' '}
              tab to browse `.apk` packages in storage.
            </p>
          </div>
        </div>
      ) : (
        /* Installed / System / All Apps View */
        <div className="bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {loading && apps.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              Scanning installed apps…
            </div>
          ) : filteredApps.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              No matching apps found.
            </div>
          ) : viewMode === 'grid' ? (
            <div className="p-2.5 sm:p-4 grid grid-cols-4 sm:grid-cols-5 md:grid-cols-6 xl:grid-cols-7 gap-2 sm:gap-3">
              {filteredApps.map((app) => (
                <button
                  key={app.packageName}
                  type="button"
                  onClick={() => setSelectedApp(app)}
                  className="flex flex-col items-center text-center p-1.5 sm:p-2.5 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                >
                  <div className="mb-1.5">
                    <AppIconImg
                      packageName={app.packageName}
                      label={app.label}
                      isSystem={app.isSystem}
                      size="lg"
                    />
                  </div>
                  <div className="text-[11px] sm:text-[12.5px] font-medium text-slate-900 dark:text-slate-100 truncate w-full leading-tight">
                    {app.label}
                  </div>
                  <div className="text-[9.5px] sm:text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500 truncate w-full mt-0.5">
                    {formatBytes(app.size)}
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filteredApps.map((app) => (
                <div
                  key={app.packageName}
                  onClick={() => setSelectedApp(app)}
                  className="flex items-center gap-3.5 px-4 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
                >
                  <AppIconImg
                    packageName={app.packageName}
                    label={app.label}
                    isSystem={app.isSystem}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[14px] font-medium text-slate-900 dark:text-slate-100 truncate">
                        {app.label}
                      </span>
                      <span className="text-[11px] font-mono text-slate-400 dark:text-slate-500 shrink-0">
                        v{app.versionName || '1.0'}
                      </span>
                    </div>
                    <div className="text-[11.5px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
                      {formatBytes(app.size)} · {app.packageName}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {app.canLaunch && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          const res = launchNativeApp(app.packageName);
                          if (!res.ok) onNotify(res.error || 'Could not launch app');
                        }}
                        title="Open app"
                        className="px-2.5 py-1.5 rounded-lg text-[12px] font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-500/15"
                      >
                        Open
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        const res = backupNativeAppApk(app.packageName);
                        if (res.ok) {
                          onNotify(`Backed up APK to Download/AppBackups`);
                        } else {
                          onNotify(res.error || 'Backup failed');
                        }
                      }}
                      title="Backup APK to Download/AppBackups"
                      className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Save className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* App Detail Modal */}
      {selectedApp && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px]"
          onClick={() => setSelectedApp(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden"
          >
            <div className="p-5 flex items-center gap-3.5 border-b border-slate-100 dark:border-slate-800">
              <AppIconImg
                packageName={selectedApp.packageName}
                label={selectedApp.label}
                isSystem={selectedApp.isSystem}
              />
              <div className="flex-1 min-w-0">
                <h3 className="font-display text-[16px] font-semibold text-slate-900 dark:text-white truncate">
                  {selectedApp.label}
                </h3>
                <p className="text-[12px] font-mono text-slate-500 dark:text-slate-400 truncate">
                  {selectedApp.packageName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedApp(null)}
                className="p-1.5 rounded-full text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 py-4 space-y-2.5 text-[13px]">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">Version</span>
                <span className="font-mono text-slate-900 dark:text-white">
                  {selectedApp.versionName} ({selectedApp.versionCode})
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">APK Size</span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-white">
                  {formatBytes(selectedApp.size)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">Type</span>
                <span className="text-slate-900 dark:text-white">
                  {selectedApp.isSystem ? 'System App' : 'User Installed'}
                </span>
              </div>
              {selectedApp.updatedAt > 0 && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Updated</span>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-white">
                    {formatDateShort(selectedApp.updatedAt)}
                  </span>
                </div>
              )}
            </div>

            <div className="p-4 pt-2 grid grid-cols-2 gap-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                disabled={!selectedApp.canLaunch}
                onClick={() => {
                  const res = launchNativeApp(selectedApp.packageName);
                  if (!res.ok) onNotify(res.error || 'Cannot open app');
                }}
                className="min-h-[42px] flex items-center justify-center gap-1.5 rounded-xl bg-[#1D6FD8] text-white text-[13px] font-semibold hover:bg-blue-700 disabled:opacity-40"
              >
                <ExternalLink className="w-4 h-4" />
                <span>Open</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const res = backupNativeAppApk(selectedApp.packageName);
                  if (res.ok) onNotify('Saved APK to Download/AppBackups');
                  else onNotify(res.error || 'Backup failed');
                }}
                className="min-h-[42px] flex items-center justify-center gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-[13px] font-medium hover:bg-slate-200 dark:hover:bg-slate-700"
              >
                <Save className="w-4 h-4" />
                <span>Backup APK</span>
              </button>
              <button
                type="button"
                onClick={() => openNativeAppInfo(selectedApp.packageName)}
                className="min-h-[42px] flex items-center justify-center gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-[13px] font-medium hover:bg-slate-200 dark:hover:bg-slate-700"
              >
                <Info className="w-4 h-4" />
                <span>App Info</span>
              </button>
              <button
                type="button"
                disabled={selectedApp.isSystem}
                onClick={() => {
                  if (selectedApp.apkPath && !selectedApp.isSystem) {
                    const res = uninstallNativeApp(selectedApp.packageName);
                    if (!res.ok) onNotify(res.error || 'Could not uninstall app');
                    else setSelectedApp(null);
                  } else {
                    installNativeApk(selectedApp.apkPath);
                  }
                }}
                className="min-h-[42px] flex items-center justify-center gap-1.5 rounded-xl bg-red-50 dark:bg-red-500/15 text-red-600 dark:text-red-400 text-[13px] font-medium hover:bg-red-100 dark:hover:bg-red-500/25 disabled:opacity-40"
              >
                <Trash2 className="w-4 h-4" />
                <span>Uninstall</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
