import React from 'react';
import {
  AppWindow,
  Archive,
  ClipboardList,
  Clock,
  Download,
  Eye,
  EyeOff,
  FileText,
  Film,
  FolderOpen,
  HardDrive,
  Home,
  Image as ImageIcon,
  Moon,
  Music,
  Package,
  PieChart,
  Pin,
  Shield,
  ShieldCheck,
  Smartphone,
  Star,
  Sun,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { NavSection, PinnedFolder, StorageVolumeInfo } from '../types/fs';
import { formatBytes } from '../utils/format';

interface SidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  volumes: StorageVolumeInfo[];
  volumeUsedBytes: Record<string, number>;
  counts: {
    images: number;
    audio: number;
    videos: number;
    documents: number;
    archives: number;
    apks: number;
    downloads: number;
    favorites: number;
    trash: number;
  };
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  showHidden: boolean;
  onToggleShowHidden: () => void;
  pinnedFolders?: PinnedFolder[];
  onOpenPinnedFolder?: (pin: PinnedFolder) => void;
  onUnpinFolder?: (pinId: string) => void;
  clipboardCount?: number;
  onOpenClipboard?: () => void;
  onOpenLocalFolder: () => void;
  onOpenPermissions: () => void;
  permissionStatus: 'undecided' | 'granted' | 'denied';
  isOpenMobile: boolean;
  onCloseMobile: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeSection,
  onSelectSection,
  volumes,
  volumeUsedBytes,
  counts,
  theme,
  onToggleTheme,
  showHidden,
  onToggleShowHidden,
  pinnedFolders = [],
  onOpenPinnedFolder,
  onUnpinFolder,
  clipboardCount = 0,
  onOpenClipboard,
  onOpenLocalFolder,
  onOpenPermissions,
  permissionStatus,
  isOpenMobile,
  onCloseMobile,
}) => {
  const handleSelect = (section: NavSection) => {
    onSelectSection(section);
    onCloseMobile();
  };

  const navItemClass = (section: NavSection) =>
    `w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg text-[13.5px] font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
      activeSection === section
        ? 'bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300'
        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80'
    }`;

  const renderCount = (n: number) =>
    n > 0 ? (
      <span className="text-[12px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
        {n}
      </span>
    ) : null;

  const primaryVol = volumes[0];
  const primaryUsed = volumeUsedBytes[primaryVol.id] || 0;
  const primaryFree = Math.max(0, primaryVol.capacityBytes - primaryUsed);
  const primaryPct = Math.min(100, Math.max(1, (primaryUsed / primaryVol.capacityBytes) * 100));

  const content = (
    <div className="h-full flex flex-col bg-white dark:bg-[#161B22] border-r border-slate-200 dark:border-slate-800 w-[244px] select-none">
      {/* Classic EX File Manager Blue Drawer Header */}
      <div className="bg-[#1D6FD8] dark:bg-[#132238] text-white px-4 pt-[calc(14px+var(--safe-top))] pb-4 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <button
            onClick={() => handleSelect('home')}
            className="font-display text-[17px] font-bold tracking-tight whitespace-nowrap shrink-0 focus-visible:outline-none"
          >
            FS File Manager
          </button>
          <button
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="lg:hidden p-1 rounded-md text-white/80 hover:bg-white/15 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <button
          onClick={() => handleSelect('internal')}
          className="mt-3.5 w-full text-left group"
        >
          <div className="flex items-center justify-between text-[12px] text-white/90 font-medium">
            <span>Internal Storage</span>
            <span className="font-mono tabular-nums">{primaryPct.toFixed(0)}%</span>
          </div>
          <div className="mt-1.5 h-1.5 w-full bg-white/25 rounded-full overflow-hidden">
            <div
              className="h-full bg-white rounded-full"
              style={{ width: `${primaryPct}%` }}
            />
          </div>
          <div className="mt-1 flex items-center justify-between text-[11px] text-white/75 font-mono tabular-nums">
            <span>{formatBytes(primaryUsed)} used</span>
            <span>{formatBytes(primaryFree)} free</span>
          </div>
        </button>
      </div>

      {/* Scrollable EX Drawer Menu */}
      <nav className="flex-1 overflow-y-auto explorer-scroll px-2 py-2.5 space-y-3">
        {/* Local */}
        <div className="space-y-0.5">
          <div className="px-3.5 pt-1 pb-1 text-[11.5px] font-semibold text-blue-600 dark:text-blue-400">
            Local
          </div>
          <button onClick={() => handleSelect('home')} className={navItemClass('home')}>
            <span className="flex items-center gap-3 truncate">
              <Home className="w-[18px] h-[18px] shrink-0" />
              <span>Home</span>
            </span>
          </button>
          {volumes.map((vol) => (
            <button
              key={vol.id}
              onClick={() => handleSelect(vol.id)}
              className={navItemClass(vol.id)}
            >
              <span className="flex items-center gap-3 truncate">
                {vol.id === 'internal' ? (
                  <Smartphone className="w-[18px] h-[18px] shrink-0" />
                ) : (
                  <HardDrive className="w-[18px] h-[18px] shrink-0" />
                )}
                <span>{vol.label}</span>
              </span>
              <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
                {formatBytes(vol.capacityBytes, 0)}
              </span>
            </button>
          ))}
          <button onClick={() => handleSelect('downloads')} className={navItemClass('downloads')}>
            <span className="flex items-center gap-3 truncate">
              <Download className="w-[18px] h-[18px] shrink-0" />
              <span>Downloads</span>
            </span>
            {renderCount(counts.downloads)}
          </button>
          <button
            onClick={() => {
              onOpenLocalFolder();
              onCloseMobile();
            }}
            className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-[13.5px] font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors whitespace-nowrap shrink-0"
          >
            <FolderOpen className="w-[18px] h-[18px] shrink-0 text-amber-500" />
            <span>Open Local Folder</span>
          </button>
        </div>

        {pinnedFolders.length > 0 && onOpenPinnedFolder && (
          <>
            <div className="border-t border-slate-100 dark:border-slate-800/90" />
            <div className="space-y-0.5">
              <div className="px-3.5 pt-0.5 pb-1 text-[11.5px] font-semibold text-blue-600 dark:text-blue-400">
                Pinned
              </div>
              {pinnedFolders.map((pin) => (
                <div
                  key={pin.id}
                  className="group flex items-center gap-1 pr-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onOpenPinnedFolder(pin);
                      onCloseMobile();
                    }}
                    title={pin.nativePath || pin.name}
                    className="flex-1 min-w-0 flex items-center gap-3 px-3.5 py-2 text-[13.5px] font-medium text-slate-700 dark:text-slate-300 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-lg"
                  >
                    <Pin className="w-[16px] h-[16px] shrink-0 text-amber-500 fill-amber-400/30" />
                    <span className="truncate">{pin.name}</span>
                  </button>
                  {onUnpinFolder && (
                    <button
                      type="button"
                      aria-label={`Unpin ${pin.name}`}
                      title={`Unpin ${pin.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onUnpinFolder(pin.id);
                      }}
                      className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700/70 shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </>
        )}

        <div className="border-t border-slate-100 dark:border-slate-800/90" />

        {/* Library */}
        <div className="space-y-0.5">
          <div className="px-3.5 pt-0.5 pb-1 text-[11.5px] font-semibold text-blue-600 dark:text-blue-400">
            Library
          </div>
          <button onClick={() => handleSelect('images')} className={navItemClass('images')}>
            <span className="flex items-center gap-3 truncate">
              <ImageIcon className="w-[18px] h-[18px] shrink-0 text-sky-500" />
              <span>Images</span>
            </span>
            {renderCount(counts.images)}
          </button>
          <button onClick={() => handleSelect('audio')} className={navItemClass('audio')}>
            <span className="flex items-center gap-3 truncate">
              <Music className="w-[18px] h-[18px] shrink-0 text-violet-500" />
              <span>Audio</span>
            </span>
            {renderCount(counts.audio)}
          </button>
          <button onClick={() => handleSelect('videos')} className={navItemClass('videos')}>
            <span className="flex items-center gap-3 truncate">
              <Film className="w-[18px] h-[18px] shrink-0 text-rose-500" />
              <span>Videos</span>
            </span>
            {renderCount(counts.videos)}
          </button>
          <button onClick={() => handleSelect('documents')} className={navItemClass('documents')}>
            <span className="flex items-center gap-3 truncate">
              <FileText className="w-[18px] h-[18px] shrink-0 text-blue-600 dark:text-blue-400" />
              <span>Documents</span>
            </span>
            {renderCount(counts.documents)}
          </button>
          <button onClick={() => handleSelect('archives')} className={navItemClass('archives')}>
            <span className="flex items-center gap-3 truncate">
              <Archive className="w-[18px] h-[18px] shrink-0 text-orange-500" />
              <span>Archives</span>
            </span>
            {renderCount(counts.archives)}
          </button>
          <button onClick={() => handleSelect('apks')} className={navItemClass('apks')}>
            <span className="flex items-center gap-3 truncate">
              <Package className="w-[18px] h-[18px] shrink-0 text-emerald-500" />
              <span>APKs</span>
            </span>
            {renderCount(counts.apks)}
          </button>
        </div>

        <div className="border-t border-slate-100 dark:border-slate-800/90" />

        {/* Tools */}
        <div className="space-y-0.5">
          <div className="px-3.5 pt-0.5 pb-1 text-[11.5px] font-semibold text-blue-600 dark:text-blue-400">
            Tools
          </div>
          <button onClick={() => handleSelect('apps')} className={navItemClass('apps')}>
            <span className="flex items-center gap-3 truncate">
              <AppWindow className="w-[18px] h-[18px] shrink-0 text-emerald-500" />
              <span>Apps</span>
            </span>
          </button>
          <button onClick={() => handleSelect('tools')} className={navItemClass('tools')}>
            <span className="flex items-center gap-3 truncate">
              <Wrench className="w-[18px] h-[18px] shrink-0 text-indigo-500" />
              <span>Tools</span>
            </span>
          </button>
          <button onClick={() => handleSelect('favorites')} className={navItemClass('favorites')}>
            <span className="flex items-center gap-3 truncate">
              <Star className="w-[18px] h-[18px] shrink-0 text-amber-500" />
              <span>Favorites</span>
            </span>
            {renderCount(counts.favorites)}
          </button>
          <button onClick={() => handleSelect('recent')} className={navItemClass('recent')}>
            <span className="flex items-center gap-3 truncate">
              <Clock className="w-[18px] h-[18px] shrink-0 text-slate-500" />
              <span>Recent Files</span>
            </span>
          </button>
          <button onClick={() => handleSelect('analyzer')} className={navItemClass('analyzer')}>
            <span className="flex items-center gap-3 truncate">
              <PieChart className="w-[18px] h-[18px] shrink-0 text-teal-600 dark:text-teal-400" />
              <span>Storage Analyzer</span>
            </span>
          </button>
          <button onClick={() => handleSelect('trash')} className={navItemClass('trash')}>
            <span className="flex items-center gap-3 truncate">
              <Trash2 className="w-[18px] h-[18px] shrink-0 text-red-500" />
              <span>Recycle Bin</span>
            </span>
            {renderCount(counts.trash)}
          </button>
          {onOpenClipboard && (
            <button
              onClick={() => {
                onOpenClipboard();
                onCloseMobile();
              }}
              className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg text-[13.5px] font-medium transition-colors whitespace-nowrap shrink-0 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              <span className="flex items-center gap-3 truncate">
                <ClipboardList className="w-[18px] h-[18px] shrink-0 text-blue-600 dark:text-blue-400" />
                <span>Clipboard</span>
              </span>
              {renderCount(clipboardCount)}
            </button>
          )}
          <button
            onClick={() => {
              onOpenPermissions();
              onCloseMobile();
            }}
            className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg text-[13.5px] font-medium transition-colors whitespace-nowrap shrink-0 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <span className="flex items-center gap-3 truncate">
              {permissionStatus === 'granted' ? (
                <ShieldCheck className="w-[18px] h-[18px] shrink-0 text-emerald-500" />
              ) : (
                <Shield className="w-[18px] h-[18px] shrink-0 text-blue-600 dark:text-blue-400" />
              )}
              <span>Storage Access</span>
            </span>
            <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
              {permissionStatus === 'granted' ? 'On' : 'Ask'}
            </span>
          </button>
        </div>
      </nav>

      {/* Hidden Files + Theme Toggle Footer */}
      <div className="p-2.5 pb-[calc(10px+var(--safe-bottom))] border-t border-slate-200 dark:border-slate-800 shrink-0 space-y-1">
        <button
          onClick={onToggleShowHidden}
          className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-[13px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors whitespace-nowrap shrink-0"
        >
          <span className="flex items-center gap-3">
            {showHidden ? (
              <Eye className="w-4 h-4 text-[#1D6FD8] dark:text-blue-400" />
            ) : (
              <EyeOff className="w-4 h-4 text-slate-500" />
            )}
            <span>Show Hidden Files</span>
          </span>
          <span
            className={`w-8 h-4.5 rounded-full p-0.5 transition-colors flex items-center ${
              showHidden ? 'bg-blue-600 justify-end' : 'bg-slate-300 justify-start'
            }`}
          >
            <span className="w-3.5 h-3.5 rounded-full bg-white shadow-sm" />
          </span>
        </button>

        <button
          onClick={onToggleTheme}
          className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-[13px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors whitespace-nowrap shrink-0"
        >
          <span className="flex items-center gap-3">
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 text-amber-400" />
            ) : (
              <Moon className="w-4 h-4 text-slate-500" />
            )}
            <span>Night Mode</span>
          </span>
          <span
            className={`w-8 h-4.5 rounded-full p-0.5 transition-colors flex items-center ${
              theme === 'dark' ? 'bg-blue-600 justify-end' : 'bg-slate-300 justify-start'
            }`}
          >
            <span className="w-3.5 h-3.5 rounded-full bg-white shadow-sm" />
          </span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block shrink-0 h-full">{content}</aside>

      {isOpenMobile && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full shadow-2xl">{content}</div>
        </div>
      )}
    </>
  );
};
