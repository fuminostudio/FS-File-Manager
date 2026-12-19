import React, { useEffect, useRef, useState } from 'react';
import {
  AppWindow,
  Archive,
  AudioLines,
  ChevronRight,
  Clock,
  Code2,
  FileCode2,
  Files,
  FileText,
  Film,
  FolderDown,
  Gamepad2,
  Image as ImageIcon,
  Music,
  PieChart,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { FileCategory, NavSection, StorageVolumeInfo } from '../types/fs';
import { formatBytes } from '../utils/format';
import { ToolId } from './ToolsHub';
import {
  ADS_ENABLED,
  hideNativeHomeAd,
  isNativeAdsAvailable,
  NativeHomeAdState,
  setNativeHomeAdRect,
  subscribeNativeHomeAdState,
} from '../utils/ads';

interface HomeDashboardProps {
  volumes: StorageVolumeInfo[];
  volumeStats: Record<
    string,
    {
      usedBytes: number;
      fileBytes: number;
      fileCount: number;
      folderCount: number;
      byCategory: Record<FileCategory, number>;
    }
  >;
  categoryStats: Record<
    FileCategory | 'downloads' | 'trash',
    { count: number; bytes: number }
  >;
  recentCount: number;
  onNavigateSection: (section: NavSection) => void;
  onOpenTool: (tool: ToolId) => void;
  onOpenAnalyzer: (initialTab?: 'all' | 'large' | 'duplicates' | 'categories') => void;
  adVisible?: boolean;
}

interface HomeTile {
  id: string;
  label: string;
  meta?: string;
  Icon: React.ComponentType<{ className?: string }>;
  colorCls: string;
  bgCls: string;
  onClick: () => void;
}

export const HomeDashboard: React.FC<HomeDashboardProps> = ({
  volumes,
  volumeStats,
  categoryStats,
  recentCount,
  onNavigateSection,
  onOpenTool,
  onOpenAnalyzer,
  adVisible = true,
}) => {
  const adSlotRef = useRef<HTMLDivElement>(null);
  const [nativeAdState, setNativeAdState] = useState<NativeHomeAdState>({
    loaded: false,
    heightDp: 0,
  });

  const adsActive = ADS_ENABLED && isNativeAdsAvailable();

  useEffect(() => {
    if (!adsActive) return;
    return subscribeNativeHomeAdState(setNativeAdState);
  }, [adsActive]);

  useEffect(() => {
    if (!adsActive) return;
    const syncRect = () => {
      const el = adSlotRef.current;
      if (!el || !adVisible || !nativeAdState.loaded || nativeAdState.heightDp <= 0) {
        hideNativeHomeAd();
        return;
      }
      const rect = el.getBoundingClientRect();
      const visibleInViewport =
        rect.width > 0 &&
        rect.bottom > 0 &&
        rect.top < window.innerHeight;
      if (!visibleInViewport) {
        hideNativeHomeAd();
        return;
      }
      setNativeHomeAdRect(rect.top, rect.left, rect.width, nativeAdState.heightDp, true);
    };

    syncRect();
    const raf = requestAnimationFrame(syncRect);
    const scroller = adSlotRef.current?.closest('.overflow-y-auto') || null;
    window.addEventListener('resize', syncRect);
    scroller?.addEventListener('scroll', syncRect, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', syncRect);
      scroller?.removeEventListener('scroll', syncRect);
      hideNativeHomeAd();
    };
  }, [adsActive, adVisible, nativeAdState.loaded, nativeAdState.heightDp]);
  // Exact 4x4 minimalist order requested:
  // Row 1: Apps, Images, Audio, Video
  // Row 2: Downloads, Documents, Archive, Recent
  // Row 3: Image Converter, Audio Converter, Text Tool, Analyse
  // Row 4: Checksum, Duplicate, HTML to APK, Bin
  const tiles: HomeTile[] = [
    // Row 1
    {
      id: 'apps',
      label: 'Apps',
      meta: `${categoryStats.apks.count} APK`,
      Icon: AppWindow,
      colorCls: 'text-emerald-600 dark:text-emerald-400',
      bgCls: 'bg-emerald-50 dark:bg-emerald-500/12',
      onClick: () => onNavigateSection('apps'),
    },
    {
      id: 'images',
      label: 'Images',
      meta: `${categoryStats.images.count}`,
      Icon: ImageIcon,
      colorCls: 'text-sky-600 dark:text-sky-400',
      bgCls: 'bg-sky-50 dark:bg-sky-500/12',
      onClick: () => onNavigateSection('images'),
    },
    {
      id: 'audio',
      label: 'Audio',
      meta: `${categoryStats.audio.count}`,
      Icon: Music,
      colorCls: 'text-violet-600 dark:text-violet-400',
      bgCls: 'bg-violet-50 dark:bg-violet-500/12',
      onClick: () => onNavigateSection('audio'),
    },
    {
      id: 'videos',
      label: 'Video',
      meta: `${categoryStats.videos.count}`,
      Icon: Film,
      colorCls: 'text-rose-600 dark:text-rose-400',
      bgCls: 'bg-rose-50 dark:bg-rose-500/12',
      onClick: () => onNavigateSection('videos'),
    },

    // Row 2
    {
      id: 'downloads',
      label: 'Downloads',
      meta: `${categoryStats.downloads.count}`,
      Icon: FolderDown,
      colorCls: 'text-cyan-600 dark:text-cyan-400',
      bgCls: 'bg-cyan-50 dark:bg-cyan-500/12',
      onClick: () => onNavigateSection('downloads'),
    },
    {
      id: 'documents',
      label: 'Documents',
      meta: `${categoryStats.documents.count}`,
      Icon: FileText,
      colorCls: 'text-blue-600 dark:text-blue-400',
      bgCls: 'bg-blue-50 dark:bg-blue-500/12',
      onClick: () => onNavigateSection('documents'),
    },
    {
      id: 'archives',
      label: 'Archive',
      meta: `${categoryStats.archives.count}`,
      Icon: Archive,
      colorCls: 'text-orange-600 dark:text-orange-400',
      bgCls: 'bg-orange-50 dark:bg-orange-500/12',
      onClick: () => onNavigateSection('archives'),
    },
    {
      id: 'recent',
      label: 'Recent',
      meta: `${recentCount}`,
      Icon: Clock,
      colorCls: 'text-slate-600 dark:text-slate-300',
      bgCls: 'bg-slate-100 dark:bg-slate-800',
      onClick: () => onNavigateSection('recent'),
    },

    // Row 3
    {
      id: 'image-conv',
      label: 'Image Converter',
      Icon: ImageIcon,
      colorCls: 'text-sky-600 dark:text-sky-400',
      bgCls: 'bg-sky-50 dark:bg-sky-500/12',
      onClick: () => onOpenTool('image'),
    },
    {
      id: 'audio-conv',
      label: 'Audio Converter',
      Icon: AudioLines,
      colorCls: 'text-violet-600 dark:text-violet-400',
      bgCls: 'bg-violet-50 dark:bg-violet-500/12',
      onClick: () => onOpenTool('audio'),
    },
    {
      id: 'text-tool',
      label: 'Text Tool',
      Icon: Code2,
      colorCls: 'text-indigo-600 dark:text-indigo-400',
      bgCls: 'bg-indigo-50 dark:bg-indigo-500/12',
      onClick: () => onOpenTool('text'),
    },
    {
      id: 'analyse',
      label: 'Analyse',
      Icon: PieChart,
      colorCls: 'text-blue-600 dark:text-blue-400',
      bgCls: 'bg-blue-50 dark:bg-blue-500/12',
      onClick: () => onOpenAnalyzer('all'),
    },

    // Row 4
    {
      id: 'checksum',
      label: 'Checksum',
      Icon: ShieldCheck,
      colorCls: 'text-teal-600 dark:text-teal-400',
      bgCls: 'bg-teal-50 dark:bg-teal-500/12',
      onClick: () => onOpenTool('hash'),
    },
    {
      id: 'duplicate',
      label: 'Duplicate',
      Icon: Files,
      colorCls: 'text-amber-600 dark:text-amber-400',
      bgCls: 'bg-amber-50 dark:bg-amber-500/12',
      onClick: () => onOpenAnalyzer('duplicates'),
    },
    {
      id: 'html2apk',
      label: 'HTML to APK',
      Icon: FileCode2,
      colorCls: 'text-emerald-600 dark:text-emerald-400',
      bgCls: 'bg-emerald-50 dark:bg-emerald-500/12',
      onClick: () => onOpenTool('html2apk'),
    },
    {
      id: 'bin',
      label: 'Bin',
      meta: `${categoryStats.trash.count}`,
      Icon: Trash2,
      colorCls: 'text-red-500 dark:text-red-400',
      bgCls: 'bg-red-50 dark:bg-red-500/12',
      onClick: () => onNavigateSection('trash'),
    },
  ];

  return (
    <div className="min-h-full flex flex-col pt-3 gap-5 bg-[#1D6FD8] dark:bg-[#132238]">
      {/* Compact Vertical SD-Card Storage Strip aligned to the right */}
      <div className="w-full px-4 sm:px-5 pt-1 flex justify-end">
        <section
          aria-label="Storage volumes"
          className={`w-full grid gap-3.5 sm:gap-5 ${
            volumes.length === 1
              ? 'max-w-[215px] sm:max-w-[230px] grid-cols-1'
              : 'max-w-[430px] sm:max-w-[460px] grid-cols-2'
          }`}
        >
        {volumes.map((vol) => {
          const stats = volumeStats[vol.id];
          const usedPct = Math.min(100, Math.max(0, (stats.usedBytes / vol.capacityBytes) * 100));
          const freeBytes = Math.max(0, vol.capacityBytes - stats.usedBytes);
          const isInternal = vol.id === 'internal';
          const ringColor = isInternal ? '#1D6FD8' : '#0D9488';
          const radius = 38;
          const circumference = 2 * Math.PI * radius;
          const dashOffset = circumference - (usedPct / 100) * circumference;
          const usedLabel = `${formatBytes(stats.usedBytes)} / ${formatBytes(vol.capacityBytes, 0)}`;
          const freeLabel = `${formatBytes(freeBytes)} free`;

          return (
            <button
              key={vol.id}
              type="button"
              onClick={() => onNavigateSection(vol.id)}
              aria-label={`${vol.label}, ${Math.round(usedPct)}% used, ${freeLabel}`}
              className="group relative aspect-[3/4] w-full text-center transition-transform duration-150 hover:-translate-y-0.5 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 rounded-2xl"
            >
              <svg
                viewBox="0 0 180 240"
                className="w-full h-full drop-shadow-md block"
                preserveAspectRatio="xMidYMid meet"
              >
                {/* Vertical SD Card Silhouette */}
                <path
                  d="M 16 2 L 132 2 Q 138 2 142 6 L 174 38 Q 178 42 178 48 L 178 224 Q 178 238 164 238 L 16 238 Q 2 238 2 224 L 2 94 L 6 91 L 6 73 L 2 70 L 2 16 Q 2 2 16 2 Z"
                  className="fill-white dark:fill-[#161B22] stroke-white/40 dark:stroke-slate-700/80 group-hover:stroke-white/90 dark:group-hover:stroke-blue-400/70 transition-colors"
                  strokeWidth="2"
                />
                {/* SD Contact Pins */}
                <g className="fill-slate-200/85 dark:fill-slate-700/75">
                  <rect x="20" y="13" width="12" height="17" rx="2.5" />
                  <rect x="38" y="13" width="12" height="17" rx="2.5" />
                  <rect x="56" y="13" width="12" height="17" rx="2.5" />
                  <rect x="74" y="13" width="12" height="17" rx="2.5" />
                  <rect x="92" y="13" width="12" height="17" rx="2.5" />
                  <rect x="110" y="13" width="12" height="17" rx="2.5" />
                </g>

                {/* Proportional Circular Ring Gauge */}
                <g transform="translate(90, 99)">
                  <circle
                    r={radius}
                    fill="none"
                    strokeWidth="7.5"
                    className="stroke-slate-200 dark:stroke-slate-700/80"
                  />
                  <circle
                    r={radius}
                    fill="none"
                    stroke={ringColor}
                    strokeWidth="7.5"
                    strokeLinecap="round"
                    strokeDasharray={circumference}
                    strokeDashoffset={dashOffset}
                    transform="rotate(-90)"
                  />
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    className="fill-slate-900 dark:fill-white font-mono font-bold"
                    fontSize="17.5"
                  >
                    {Math.round(usedPct)}%
                  </text>
                </g>

                {/* Volume Name & Capacity Labels */}
                <text
                  x="90"
                  y="169"
                  textAnchor="middle"
                  className="fill-slate-900 dark:fill-white font-semibold"
                  fontSize="16"
                >
                  {vol.label}
                </text>
                <text
                  x="90"
                  y="191"
                  textAnchor="middle"
                  className="fill-slate-600 dark:fill-slate-300 font-mono font-medium"
                  fontSize="11.5"
                >
                  {usedLabel}
                </text>
                <text
                  x="90"
                  y="210"
                  textAnchor="middle"
                  className="fill-slate-400 dark:fill-slate-500 font-mono"
                  fontSize="11"
                >
                  {freeLabel}
                </text>
              </svg>
            </button>
          );
        })}
        </section>
      </div>

      {/* Full-width edge-to-edge 4x4 Grid container (rounded top, no bottom line) */}
      <section
        aria-label="Quick access and tools"
        className="w-full flex-1 bg-white dark:bg-[#161B22] rounded-t-3xl px-3 sm:px-6 pt-5 pb-[calc(1.5rem+var(--safe-bottom))]"
      >
        <div className="max-w-[920px] mx-auto grid grid-cols-4 gap-y-5 gap-x-1.5 sm:gap-x-4">
          {tiles.map((tile) => {
            const Icon = tile.Icon;
            return (
              <button
                key={tile.id}
                type="button"
                onClick={tile.onClick}
                className="group flex flex-col items-center text-center py-2 px-1 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/60 active:scale-[0.97] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                <div
                  className={`w-11 h-11 sm:w-12 sm:h-12 rounded-2xl ${tile.bgCls} flex items-center justify-center group-hover:scale-105 transition-transform`}
                >
                  <Icon className={`w-5 h-5 sm:w-6 sm:h-6 ${tile.colorCls}`} />
                </div>
                <span className="mt-2 text-[11.5px] sm:text-[12.5px] font-medium text-slate-800 dark:text-slate-100 leading-tight line-clamp-2 min-h-[1.3em]">
                  {tile.label}
                </span>
                {tile.meta ? (
                  <span className="mt-0.5 text-[10.5px] font-mono tabular-nums text-slate-400 dark:text-slate-500 truncate max-w-full">
                    {tile.meta}
                  </span>
                ) : (
                  <span className="mt-0.5 text-[10.5px] text-transparent select-none" aria-hidden="true">
                    ·
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Retro Games Emulator Launch Card */}
        <div className="max-w-[920px] mx-auto mt-5 pt-4 border-t border-slate-100 dark:border-slate-800/80">
          <button
            type="button"
            onClick={() => onNavigateSection('retro')}
            className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 hover:bg-indigo-50/70 dark:hover:bg-indigo-500/15 border border-slate-200/80 dark:border-slate-700/70 transition-colors text-left"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-indigo-100 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                <Gamepad2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-[13.5px] font-semibold text-slate-900 dark:text-white truncate">
                  Retro Games
                </div>
                <div className="text-[11.5px] text-slate-500 dark:text-slate-400 truncate">
                  Consoles, cartridge art, virtual gamepad &amp; 4 built-in games
                </div>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
          </button>
        </div>

        {/* Native Advanced AdMob anchor (renders native Android NativeAdView only on -ads builds) */}
        {adsActive && (
          <div
            ref={adSlotRef}
            data-no-tab-swipe
            className="max-w-[920px] mx-auto mt-4 w-full transition-all"
            style={{
              height: nativeAdState.loaded ? `${nativeAdState.heightDp}px` : '0px',
            }}
            aria-label={nativeAdState.loaded ? 'Sponsored content' : undefined}
          />
        )}
      </section>
    </div>
  );
};
