import React from 'react';
import {
  AppWindow,
  Archive,
  AudioLines,
  ChevronRight,
  Clock,
  Code2,
  Download,
  FileCode2,
  Files,
  FileText,
  Film,
  Image as ImageIcon,
  Music,
  Package,
  PieChart,
  ShieldCheck,
  Star,
  Trash2,
} from 'lucide-react';
import { FileCategory, FileNode, NavSection, StorageVolumeInfo } from '../types/fs';
import { buildNodePath, formatBytes, formatDateShort } from '../utils/format';
import { FileIcon } from './FileIcon';
import { ToolId } from './ToolsHub';

interface HomeDashboardProps {
  nodes: FileNode[];
  nodesById: Record<string, FileNode>;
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
  recentFiles: FileNode[];
  onNavigateSection: (section: NavSection) => void;
  onOpenFolder: (folderId: string) => void;
  onPreviewFile: (node: FileNode) => void;
  onToggleStar: (nodeId: string) => void;
  onOpenTool: (tool: ToolId) => void;
}

const RingGauge: React.FC<{
  percent: number;
  strokeColor: string;
  size?: number;
}> = ({ percent, strokeColor, size = 72 }) => {
  const strokeWidth = 6;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.min(100, Math.max(0, percent));
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          className="text-slate-200 dark:text-slate-700/80"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">
        <span className="font-mono tabular-nums text-[15px] font-semibold text-slate-900 dark:text-white">
          {Math.round(clamped)}%
        </span>
      </div>
    </div>
  );
};

const LIBRARY_TILES: Array<{
  key: NavSection;
  statKey?: FileCategory | 'downloads' | 'trash';
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  iconColorCls: string;
}> = [
  {
    key: 'images',
    statKey: 'images',
    label: 'Images',
    icon: ImageIcon,
    iconColorCls: 'text-sky-500 dark:text-sky-400',
  },
  {
    key: 'audio',
    statKey: 'audio',
    label: 'Audio',
    icon: Music,
    iconColorCls: 'text-violet-500 dark:text-violet-400',
  },
  {
    key: 'videos',
    statKey: 'videos',
    label: 'Videos',
    icon: Film,
    iconColorCls: 'text-rose-500 dark:text-rose-400',
  },
  {
    key: 'documents',
    statKey: 'documents',
    label: 'Documents',
    icon: FileText,
    iconColorCls: 'text-blue-600 dark:text-blue-400',
  },
  {
    key: 'apks',
    statKey: 'apks',
    label: 'APKs',
    icon: Package,
    iconColorCls: 'text-emerald-500 dark:text-emerald-400',
  },
  {
    key: 'archives',
    statKey: 'archives',
    label: 'Archives',
    icon: Archive,
    iconColorCls: 'text-orange-500 dark:text-orange-400',
  },
  {
    key: 'downloads',
    statKey: 'downloads',
    label: 'Downloads',
    icon: Download,
    iconColorCls: 'text-cyan-600 dark:text-cyan-400',
  },
  {
    key: 'recent',
    label: 'Recent',
    icon: Clock,
    iconColorCls: 'text-slate-600 dark:text-slate-300',
  },
];

export const HomeDashboard: React.FC<HomeDashboardProps> = ({
  nodesById,
  volumes,
  volumeStats,
  categoryStats,
  recentFiles,
  onNavigateSection,
  onOpenFolder,
  onPreviewFile,
  onToggleStar,
  onOpenTool,
}) => {
  return (
    <div className="max-w-[1040px] mx-auto px-3 sm:px-5 py-4 space-y-4">
      {/* Classic EX File Manager Storage Ring Strip */}
      <section aria-label="Storage volumes" className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {volumes.map((vol) => {
          const stats = volumeStats[vol.id];
          const usedPct = Math.min(100, (stats.usedBytes / vol.capacityBytes) * 100);
          const freeBytes = Math.max(0, vol.capacityBytes - stats.usedBytes);
          const ringColor = vol.id === 'internal' ? '#1D6FD8' : '#0D9488';

          return (
            <button
              key={vol.id}
              onClick={() => onNavigateSection(vol.id)}
              className="group text-left bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 hover:border-blue-400 dark:hover:border-blue-500/60 transition-colors flex items-center gap-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              <RingGauge percent={usedPct} strokeColor={ringColor} />

              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-[16px] font-semibold text-slate-900 dark:text-white truncate">
                    {vol.label}
                  </h2>
                  <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-blue-600 dark:group-hover:text-blue-400 shrink-0 transition-colors" />
                </div>
                <div className="mt-1 font-mono tabular-nums text-[13px] text-slate-700 dark:text-slate-200">
                  {formatBytes(stats.usedBytes)} / {formatBytes(vol.capacityBytes, 0)}
                </div>
                <div className="mt-0.5 text-[12px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {formatBytes(freeBytes)} available · {stats.fileCount} files
                </div>
                <div className="mt-2 h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${Math.max(usedPct, 1)}%`, backgroundColor: ringColor }}
                  />
                </div>
              </div>
            </button>
          );
        })}
      </section>

      {/* Iconic EX File Manager 4-Column Category Tile Grid */}
      <section
        aria-label="File categories"
        className="bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5"
      >
        <div className="grid grid-cols-4 gap-y-5 gap-x-2 sm:gap-x-4">
          {LIBRARY_TILES.map((tile) => {
            const Icon = tile.icon;
            const stat = tile.statKey ? categoryStats[tile.statKey] : null;
            return (
              <button
                key={tile.key}
                onClick={() => onNavigateSection(tile.key)}
                className="group flex flex-col items-center text-center py-1 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                <div className="h-10 flex items-center justify-center group-hover:scale-105 transition-transform">
                  <Icon className={`w-8 h-8 ${tile.iconColorCls}`} />
                </div>
                <span className="mt-2 text-[13px] font-medium text-slate-800 dark:text-slate-100 leading-tight truncate max-w-full px-1">
                  {tile.label}
                </span>
                <span className="mt-0.5 text-[11.5px] font-mono tabular-nums text-slate-400 dark:text-slate-500 truncate max-w-full">
                  {stat
                    ? `${stat.count} · ${formatBytes(stat.bytes, 0)}`
                    : `${recentFiles.length} items`}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* EX File Manager Tools & Apps Strip */}
      <section
        aria-label="Tools and apps"
        className="bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl p-4"
      >
        <div className="flex items-center justify-between mb-3 px-1">
          <h2 className="font-display text-[14px] font-semibold text-slate-900 dark:text-white">
            Apps &amp; Tools
          </h2>
          <button
            type="button"
            onClick={() => onNavigateSection('tools')}
            className="text-[12.5px] font-medium text-blue-600 dark:text-blue-400 hover:underline"
          >
            All tools
          </button>
        </div>
        <div className="grid grid-cols-3 gap-y-4 gap-x-2">
          <button
            onClick={() => onNavigateSection('apps')}
            className="flex flex-col items-center gap-1.5 py-2.5 px-1 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors text-slate-700 dark:text-slate-200"
          >
            <AppWindow className="w-5 h-5 text-emerald-500" />
            <span className="text-[11.5px] sm:text-[12.5px] font-medium leading-tight text-center">
              Apps
            </span>
          </button>
          <button
            onClick={() => onOpenTool('image')}
            className="flex flex-col items-center gap-1.5 py-2.5 px-1 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors text-slate-700 dark:text-slate-200"
          >
            <ImageIcon className="w-5 h-5 text-sky-500" />
            <span className="text-[11.5px] sm:text-[12.5px] font-medium leading-tight text-center">
              Image Conv
            </span>
          </button>
          <button
            onClick={() => onOpenTool('audio')}
            className="flex flex-col items-center gap-1.5 py-2.5 px-1 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors text-slate-700 dark:text-slate-200"
          >
            <AudioLines className="w-5 h-5 text-violet-500" />
            <span className="text-[11.5px] sm:text-[12.5px] font-medium leading-tight text-center">
              Audio Conv
            </span>
          </button>
          <button
            onClick={() => onOpenTool('hash')}
            className="flex flex-col items-center gap-1.5 py-2.5 px-1 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors text-slate-700 dark:text-slate-200"
          >
            <ShieldCheck className="w-5 h-5 text-teal-500" />
            <span className="text-[11.5px] sm:text-[12.5px] font-medium leading-tight text-center">
              Checksum
            </span>
          </button>
          <button
            onClick={() => onOpenTool('duplicates')}
            className="flex flex-col items-center gap-1.5 py-2.5 px-1 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors text-slate-700 dark:text-slate-200"
          >
            <Files className="w-5 h-5 text-amber-500" />
            <span className="text-[11.5px] sm:text-[12.5px] font-medium leading-tight text-center">
              Duplicates
            </span>
          </button>
          <button
            onClick={() => onOpenTool('text')}
            className="flex flex-col items-center gap-1.5 py-2.5 px-1 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors text-slate-700 dark:text-slate-200"
          >
            <Code2 className="w-5 h-5 text-indigo-500" />
            <span className="text-[11.5px] sm:text-[12.5px] font-medium leading-tight text-center">
              Text Tools
            </span>
          </button>
          <button
            onClick={() => onNavigateSection('analyzer')}
            className="flex flex-col items-center gap-1.5 py-2.5 px-1 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors text-slate-700 dark:text-slate-200"
          >
            <PieChart className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <span className="text-[11.5px] sm:text-[12.5px] font-medium leading-tight text-center">
              Analyze
            </span>
          </button>
          <button
            onClick={() => onOpenTool('html2apk')}
            className="flex flex-col items-center gap-1.5 py-2.5 px-1 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors text-slate-700 dark:text-slate-200"
          >
            <FileCode2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <span className="text-[11.5px] sm:text-[12.5px] font-medium leading-tight text-center">
              HTML → APK
            </span>
          </button>
          <button
            onClick={() => onNavigateSection('trash')}
            className="flex flex-col items-center gap-1.5 py-2.5 px-1 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors text-slate-700 dark:text-slate-200"
          >
            <Trash2 className="w-5 h-5 text-red-500" />
            <span className="text-[11.5px] sm:text-[12.5px] font-medium leading-tight text-center">
              Bin ({categoryStats.trash.count})
            </span>
          </button>
        </div>
      </section>

      {/* Recent Files List */}
      <section
        aria-label="Recent files"
        className="bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <h2 className="font-display text-[14px] font-semibold text-slate-900 dark:text-white">
            Recent Files
          </h2>
          <button
            onClick={() => onNavigateSection('recent')}
            className="text-[12.5px] font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
          >
            See all
          </button>
        </div>

        {recentFiles.length === 0 ? (
          <div className="px-6 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
            No recent files yet.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {recentFiles.slice(0, 6).map((file) => {
              const parentPath = file.parentId
                ? buildNodePath(file.parentId, nodesById)
                : '/storage/emulated/0';
              return (
                <div
                  key={file.id}
                  onClick={() => onPreviewFile(file)}
                  className="flex items-center gap-3.5 px-4 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer group"
                >
                  <FileIcon node={file} size="md" />
                  <div className="flex-1 min-w-0">
                    <div className="text-[14px] font-medium text-slate-900 dark:text-slate-100 truncate">
                      {file.name}
                    </div>
                    <div className="text-[12px] text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
                      {formatBytes(file.size)} · {formatDateShort(file.modifiedAt)} ·{' '}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (file.parentId) onOpenFolder(file.parentId);
                        }}
                        className="hover:text-blue-600 dark:hover:text-blue-400 hover:underline"
                      >
                        {parentPath}
                      </button>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={file.starred ? 'Remove from favorites' : 'Add to favorites'}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleStar(file.id);
                    }}
                    className={`p-2 rounded-full transition-colors shrink-0 ${
                      file.starred
                        ? 'text-amber-500'
                        : 'text-slate-300 dark:text-slate-600 hover:text-amber-500'
                    }`}
                  >
                    <Star className={`w-4 h-4 ${file.starred ? 'fill-amber-400' : ''}`} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
