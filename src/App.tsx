import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  AppWindow,
  Archive,
  ClipboardCopy,
  ClipboardPaste,
  Clock,
  Columns2,
  Edit3,
  FileText,
  Film,
  Folder,
  FolderDown,
  FolderInput,
  FolderPlus,
  Gamepad2,
  HardDrive,
  Home,
  Image as ImageIcon,
  Info,
  MemoryStick,
  Menu,
  Music,
  Package,
  PieChart,
  Pin,
  PinOff,
  RotateCcw,
  Scissors,
  Search,
  Share2,
  ShieldAlert,
  SlidersHorizontal,
  Star,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import {
  AppSettings,
  ClipboardEntry,
  ClipboardState,
  FileCategory,
  FileNode,
  ItemSize,
  NavSection,
  PinnedFolder,
  SortDir,
  SortKey,
  StorageVolumeId,
  ViewMode,
} from './types/fs';
import { createSeedNodes, VOLUMES } from './data/seedData';
import {
  deleteBlob,
  getBlob,
  loadNodes,
  loadSettings,
  putBlob,
  saveNodes,
  saveSettings,
} from './db/storage';
import {
  buildNodePath,
  CATEGORY_LABELS,
  createNodeId,
  detectCategory,
  getExtension,
  inferMimeType,
  isAutoBrowsableZipExtension,
  isFpsFile,
  isPdfFile,
  resolveUniqueName,
  triggerDownload,
} from './utils/format';
import { createZipFromNodes, extractZipBlob } from './utils/zipUtils';
import { generateSampleManualPdfBlob } from './utils/sampleContent';
import { initAds, showInterstitialAd } from './utils/ads';
import { Sidebar } from './components/Sidebar';
import { HomeDashboard } from './components/HomeDashboard';
import { ExplorerPane, PaneContext } from './components/ExplorerPane';
import { StorageAnalyzer } from './components/StorageAnalyzer';
import { PreviewModal } from './components/PreviewModal';
import { ViewOptionsModal } from './components/ViewOptionsModal';
import { AppsViewer } from './components/AppsViewer';
import { DroppedToolFile, ToolId, ToolsHub } from './components/ToolsHub';
import { resolveNodeToFile } from './components/InAppFilePickerModal';
import { RetroEmulator } from './components/RetroEmulator';
import { ZipBrowserModal } from './components/ZipBrowserModal';
import { FolderAnalyzerModal } from './components/FolderAnalyzerModal';
import { ApkInstallModal, ApkPromptTarget } from './components/ApkInstallModal';
import { ClipboardDrawer } from './components/ClipboardDrawer';
import { PullToRefresh } from './components/PullToRefresh';
import {
  ConfirmModal,
  CreateModal,
  FolderPickerModal,
  PropertiesDrawer,
  RenameModal,
} from './components/Modals';
import { PermissionModal } from './components/PermissionModal';
import {
  copyNativeItem,
  createNativeFile,
  createNativeFolder,
  deleteNativeItem,
  deleteNativeRecycleBinItem,
  emptyNativeRecycleBin,
  entryToFileNode,
  extractNativeZipEntriesToDir,
  getNativeStorageRoots,
  isNativeAndroidEnv,
  isNativeFsAvailable,
  isNativeZipArchive,
  listNativeDirectory,
  listNativeRecycleBin,
  moveNativeItem,
  moveNativeToRecycleBin,
  nativeNodeId,
  openNativeFileExternally,
  purgeExpiredNativeRecycleBin,
  readNativeFileBlob,
  RECYCLE_BIN_RETENTION_MS,
  renameNativeItem,
  restoreNativeRecycleBinItem,
  scanNativeCategory,
  setNativeImmersiveFullscreen,
  shareNativeFiles,
  writeNativeFileBlob,
  writeNativeTextFile,
} from './utils/nativeFs';
import { StorageVolumeInfo } from './types/fs';

const PERMISSION_STORAGE_KEY = 'fsfm_storage_permission_v1';
type StoragePermissionStatus = 'undecided' | 'granted' | 'denied';

function loadInitialNodes(): FileNode[] {
  const saved = loadNodes();
  const now = Date.now();
  const pruneExpired = (list: FileNode[]) =>
    list.filter(
      (n) => !n.trashed || !n.trashedAt || now - n.trashedAt <= RECYCLE_BIN_RETENTION_MS
    );
  if (!saved) return createSeedNodes();
  const pruned = pruneExpired(saved);
  const hasAndroid = pruned.some((n) => n.id === 'f-android');
  if (!hasAndroid) return pruned;
  const existingIds = new Set(pruned.map((n) => n.id));
  const seed = createSeedNodes();
  const missingAndroidDirs = seed.filter(
    (n) =>
      ['f-android-data', 'f-android-media', 'f-android-media-sample', 'f-android-obb'].includes(
        n.id
      ) && !existingIds.has(n.id)
  );
  return missingAndroidDirs.length > 0 ? [...pruned, ...missingAndroidDirs] : pruned;
}

function loadPermissionStatus(): StoragePermissionStatus {
  try {
    const val = localStorage.getItem(PERMISSION_STORAGE_KEY);
    if (val === 'granted' || val === 'denied' || val === 'undecided') return val;
  } catch {
    // ignore
  }
  return 'undecided';
}

function detectNativeAndroid(): boolean {
  return isNativeAndroidEnv();
}

interface ToastMessage {
  id: number;
  text: string;
}

interface PaneHistory {
  stack: string[];
  index: number;
}

interface StorageTab {
  id: string;
  sourceSection: 'internal' | 'sdcard';
  history: PaneHistory;
}

function getSectionContext(
  section: NavSection,
  folderId: string,
  nodesById: Record<string, FileNode>,
  nativeInternalRootPath?: string
): PaneContext {
  switch (section) {
    case 'internal':
    case 'sdcard': {
      const node = nodesById[folderId];
      return { mode: 'folder', folderId, title: node?.name || 'Storage' };
    }
    case 'downloads': {
      if (nativeInternalRootPath) {
        const dlId = nativeNodeId(`${nativeInternalRootPath}/Download`);
        return { mode: 'folder', folderId: dlId, title: 'Downloads' };
      }
      return { mode: 'downloads', folderId: 'f-download', title: 'Downloads' };
    }
    case 'images':
    case 'audio':
    case 'videos':
    case 'documents':
    case 'archives':
    case 'apks':
      return { mode: 'category', category: section, title: CATEGORY_LABELS[section] };
    case 'favorites':
      return { mode: 'favorites', title: 'Favorites' };
    case 'recent':
      return { mode: 'recent', title: 'Recent Files' };
    case 'trash':
      return { mode: 'trash', title: 'Recycle Bin' };
    default:
      return { mode: 'folder', folderId, title: 'Internal Storage' };
  }
}

export default function App() {
  const [nodes, setNodes] = useState<FileNode[]>(() => loadInitialNodes());
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [activeSection, setActiveSection] = useState<NavSection>('home');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isNativeAndroid] = useState<boolean>(() => detectNativeAndroid());
  const [nativeVolumes, setNativeVolumes] = useState<StorageVolumeInfo[]>([]);
  const [nativeHasPermission, setNativeHasPermission] = useState<boolean>(() =>
    Boolean(window.FSNativeBridge?.hasStoragePermission?.())
  );
  const [permissionStatus, setPermissionStatus] = useState<StoragePermissionStatus>(() =>
    loadPermissionStatus()
  );
  const [permissionOpen, setPermissionOpen] = useState<boolean>(
    () =>
      detectNativeAndroid()
        ? !Boolean(window.FSNativeBridge?.hasStoragePermission?.())
        : loadPermissionStatus() === 'undecided'
  );
  const isNativeMode = isNativeAndroid && nativeHasPermission && isNativeFsAvailable() && nativeVolumes.length > 0;
  const activeVolumes = isNativeMode ? nativeVolumes : VOLUMES;
  const hasSdCard = activeVolumes.some((v) => v.id === 'sdcard');
  const primaryRootId = activeVolumes[0]?.rootId || 'root-internal';
  const secondaryRootId = activeVolumes.find((v) => v.id === 'sdcard')?.rootId || primaryRootId;
  const nativeInternalRootPath = isNativeMode ? nativeVolumes[0]?.rootPath : undefined;

  // Dual pane history state
  const [primaryHistory, setPrimaryHistory] = useState<PaneHistory>({
    stack: ['root-internal'],
    index: 0,
  });
  const [secondaryHistory, setSecondaryHistory] = useState<PaneHistory>({
    stack: ['root-sdcard'],
    index: 0,
  });
  const [activePane, setActivePane] = useState<'primary' | 'secondary'>('primary');
  const [extraStorageTabs, setExtraStorageTabs] = useState<StorageTab[]>([]);
  const [activeExtraTabId, setActiveExtraTabId] = useState<string | null>(null);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [clipboard, setClipboard] = useState<ClipboardState | null>(null);
  const [clipboardHistory, setClipboardHistory] = useState<ClipboardEntry[]>([]);
  const [clipboardOpen, setClipboardOpen] = useState(false);
  const [apkPrompt, setApkPrompt] = useState<ApkPromptTarget | null>(null);
  const [pendingZipExtract, setPendingZipExtract] = useState<{
    node: FileNode;
    entryPaths: string[];
    webZip: JSZip | null;
  } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Modals & drawers
  const [previewState, setPreviewState] = useState<{
    nodeId: string;
    galleryIds: string[];
  } | null>(null);
  const [createModal, setCreateModal] = useState<{
    open: boolean;
    mode: 'folder' | 'file';
    parentId: string;
  }>({ open: false, mode: 'folder', parentId: 'root-internal' });
  const [renameNode, setRenameNode] = useState<FileNode | null>(null);
  const [pickerModal, setPickerModal] = useState<{
    open: boolean;
    mode: 'move' | 'copy';
    ids: string[];
  }>({ open: false, mode: 'move', ids: [] });
  const [propertiesNodeId, setPropertiesNodeId] = useState<string | null>(null);
  const [confirmModal, setConfirmModal] = useState<{
    open: boolean;
    title: string;
    description: string;
    confirmLabel: string;
    showRecycleCheckbox?: boolean;
    action: (moveToRecycle: boolean) => void;
  }>({ open: false, title: '', description: '', confirmLabel: 'Delete', action: () => {} });
  const [recycleChecked, setRecycleChecked] = useState(true);
  const [viewOptionsOpen, setViewOptionsOpen] = useState(false);
  const [activeToolId, setActiveToolId] = useState<ToolId>('image');
  const [droppedToolFile, setDroppedToolFile] = useState<DroppedToolFile | null>(null);
  const droppedToolSeqRef = useRef(0);
  const [loadedFolderIds, setLoadedFolderIds] = useState<Set<string>>(() => new Set());
  const [splashPhase, setSplashPhase] = useState<'visible' | 'fading' | 'done'>('visible');
  const [searchExpanded, setSearchExpanded] = useState(false);
  const [zipBrowserNode, setZipBrowserNode] = useState<FileNode | null>(null);
  const [folderAnalyzerOpen, setFolderAnalyzerOpen] = useState(false);
  const [analyzerInitialTab, setAnalyzerInitialTab] = useState<'all' | 'large' | 'duplicates' | 'categories'>('all');
  const [analyzerRefreshTick, setAnalyzerRefreshTick] = useState(0);
  const pickerExtraNodesRef = useRef<FileNode[]>([]);
  const topSwipeRef = useRef<{ x: number; y: number } | null>(null);
  const tabSwipeRef = useRef<{ x: number; y: number; time: number; locked: 'x' | 'y' | null } | null>(null);
  const [swipeLiveX, setSwipeLiveX] = useState(0);
  const [tabAnimDir, setTabAnimDir] = useState<'left' | 'right' | 'fade' | null>(null);
  const [tabAnimKey, setTabAnimKey] = useState(0);
  const tabsScrollRef = useRef<HTMLDivElement>(null);
  const tabAutoScrollRafRef = useRef<number | null>(null);
  const tabAutoScrollVelRef = useRef(0);
  const zipBackRef = useRef<(() => boolean) | null>(null);
  const previewBackRef = useRef<(() => boolean) | null>(null);
  const appsRefreshRef = useRef<(() => Promise<void>) | null>(null);
  const [dragHoverTabKey, setDragHoverTabKey] = useState<string | null>(null);
  const dragHoverTabKeyRef = useRef<string | null>(null);
  const draggingIdsRef = useRef<string[] | null>(null);
  const dragHoverTimerRef = useRef<number | null>(null);

  // Hidden folder picker input (used by Sidebar "Open Local Folder")
  const folderInputRef = useRef<HTMLInputElement>(null);

  // Brief cold-boot splash screen fade-out & AdMob bridge init
  useEffect(() => {
    initAds();
    const t1 = window.setTimeout(() => setSplashPhase('fading'), 650);
    const t2 = window.setTimeout(() => setSplashPhase('done'), 1050);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, []);

  // Toast feedback
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimer = useRef<number | null>(null);

  const showToast = useCallback((text: string) => {
    setToast({ id: Date.now(), text });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  // Persist nodes (web mode only) & settings
  useEffect(() => {
    if (!isNativeMode) saveNodes(nodes);
  }, [nodes, isNativeMode]);

  useEffect(() => {
    saveSettings(settings);
    document.documentElement.classList.toggle('dark', settings.theme === 'dark');
  }, [settings]);

  // Helper to load a real Android folder into React node state
  const loadNativeFolder = useCallback(
    (dirPath: string, volumeId: StorageVolumeId, notifyOnError = false) => {
      if (!isNativeFsAvailable()) return false;
      const res = listNativeDirectory(dirPath);
      const parentId = nativeNodeId(dirPath);
      if (!res.ok) {
        if (notifyOnError && res.error) showToast(res.error);
        return false;
      }
      const mapped = res.items.map((entry) => entryToFileNode(entry, parentId, volumeId));
      setNodes((prev) => {
        const kept = prev.filter((n) => n.parentId !== parentId);
        const byId = new Map<string, FileNode>();
        for (const k of kept) byId.set(k.id, k);
        for (const m of mapped) {
          const existing = byId.get(m.id);
          byId.set(m.id, existing?.starred ? { ...m, starred: true } : m);
        }
        return Array.from(byId.values());
      });
      setLoadedFolderIds((prev) => {
        if (prev.has(parentId)) return prev;
        const next = new Set(prev);
        next.add(parentId);
        return next;
      });
      return true;
    },
    [showToast]
  );

  // Sync native Android Recycle Bin items (auto-purging items older than 30 days)
  const loadNativeRecycleBinItems = useCallback(() => {
    if (!isNativeFsAvailable()) return;
    purgeExpiredNativeRecycleBin();
    const entries = listNativeRecycleBin();
    const mapped: FileNode[] = entries.map((e) => {
      const mimeType = e.isDirectory ? 'inode/directory' : inferMimeType(e.name);
      return {
        id: `recycle:${e.id}`,
        recycleBinId: e.id,
        name: e.name,
        kind: e.isDirectory ? 'folder' : 'file',
        parentId: null,
        originalPath: e.originalPath,
        volumeId: 'internal',
        size: Number(e.size) || 0,
        mimeType,
        category: e.isDirectory ? undefined : detectCategory(e.name, mimeType),
        createdAt: Number(e.trashedAt) || Date.now(),
        modifiedAt: Number(e.trashedAt) || Date.now(),
        trashed: true,
        trashedAt: Number(e.trashedAt) || Date.now(),
      };
    });
    setNodes((prev) => [...prev.filter((n) => !n.recycleBinId), ...mapped]);
  }, []);

  // Initialize real Android storage roots once permission is granted
  const bootstrapNativeStorage = useCallback(() => {
    if (!isNativeFsAvailable()) return;
    const roots = getNativeStorageRoots();
    if (roots.length === 0) return;

    setNativeVolumes(roots);
    const rootNodes: FileNode[] = roots.map((r) => ({
      id: r.rootId,
      name: r.label,
      kind: 'folder',
      parentId: null,
      volumeId: r.id,
      size: 0,
      mimeType: 'inode/directory',
      createdAt: Date.now(),
      modifiedAt: Date.now(),
      nativePath: r.rootPath,
    }));

    const initialEntries: FileNode[] = [...rootNodes];
    for (const r of roots) {
      const res = listNativeDirectory(r.rootPath);
      if (res.ok) {
        for (const item of res.items) {
          initialEntries.push(entryToFileNode(item, r.rootId, r.id));
        }
      }
    }

    setNodes(initialEntries);
    setLoadedFolderIds(new Set(roots.map((r) => r.rootId)));
    setPrimaryHistory({ stack: [roots[0].rootId], index: 0 });
    setSecondaryHistory({
      stack: [roots[1]?.rootId || roots[0].rootId],
      index: 0,
    });
    loadNativeRecycleBinItems();
  }, [loadNativeRecycleBinItems]);

  // Apply native Android safe-area class and sync native storage permission status
  useEffect(() => {
    document.documentElement.classList.toggle('is-native-android', isNativeAndroid);

    const syncNativePermission = () => {
      const hasNativePerm = Boolean(window.FSNativeBridge?.hasStoragePermission?.());
      setNativeHasPermission(hasNativePerm);
      if (hasNativePerm) {
        setPermissionStatus('granted');
        setPermissionOpen(false);
        try {
          localStorage.setItem(PERMISSION_STORAGE_KEY, 'granted');
        } catch {
          // ignore
        }
      }
    };

    if (isNativeAndroid) {
      syncNativePermission();
      window.addEventListener('focus', syncNativePermission);
      return () => window.removeEventListener('focus', syncNativePermission);
    }
  }, [isNativeAndroid]);

  // Bootstrap real phone storage as soon as native permission is detected
  useEffect(() => {
    if (isNativeAndroid && nativeHasPermission && isNativeFsAvailable() && nativeVolumes.length === 0) {
      bootstrapNativeStorage();
    }
  }, [isNativeAndroid, nativeHasPermission, nativeVolumes.length, bootstrapNativeStorage]);

  const nodesById = useMemo(() => {
    const map: Record<string, FileNode> = {};
    for (const n of nodes) map[n.id] = n;
    return map;
  }, [nodes]);

  const activeExtraTab = useMemo(
    () => (activeExtraTabId ? extraStorageTabs.find((t) => t.id === activeExtraTabId) || null : null),
    [activeExtraTabId, extraStorageTabs]
  );
  const effectivePrimaryHistory = activeExtraTab ? activeExtraTab.history : primaryHistory;
  const primaryFolderId = effectivePrimaryHistory.stack[effectivePrimaryHistory.index] || primaryRootId;
  const secondaryFolderId = secondaryHistory.stack[secondaryHistory.index] || secondaryRootId;

  // Active target folder for uploads / new folders / paste
  const activeTargetFolderId = useMemo(() => {
    if (settings.dualPane && activePane === 'secondary') {
      return nodesById[secondaryFolderId] ? secondaryFolderId : secondaryRootId;
    }
    if (activeSection === 'downloads') {
      return nativeInternalRootPath
        ? nativeNodeId(`${nativeInternalRootPath}/Download`)
        : 'f-download';
    }
    if (activeSection === 'internal' || activeSection === 'sdcard') {
      return nodesById[primaryFolderId]
        ? primaryFolderId
        : activeSection === 'sdcard'
          ? secondaryRootId
          : primaryRootId;
    }
    return primaryRootId;
  }, [
    settings.dualPane,
    activePane,
    activeSection,
    primaryFolderId,
    secondaryFolderId,
    nodesById,
    nativeInternalRootPath,
    primaryRootId,
    secondaryRootId,
  ]);

  // Helper to collect a node + all its descendants
  const collectSubtreeIds = useCallback(
    (rootIds: string[]): Set<string> => {
      const result = new Set<string>(rootIds);
      const queue = [...rootIds];
      while (queue.length > 0) {
        const cur = queue.shift()!;
        for (const n of nodes) {
          if (n.parentId === cur && !result.has(n.id)) {
            result.add(n.id);
            if (n.kind === 'folder') queue.push(n.id);
          }
        }
      }
      return result;
    },
    [nodes]
  );

  // Live volume & category statistics
  const { volumeStats, volumeUsedBytes, categoryStats, sidebarCounts, recentFiles } = useMemo(() => {
    const makeEmptyCats = (): Record<FileCategory, number> => ({
      images: 0,
      audio: 0,
      videos: 0,
      documents: 0,
      archives: 0,
      apks: 0,
      other: 0,
    });

    const volStats: Record<
      string,
      {
        usedBytes: number;
        fileBytes: number;
        fileCount: number;
        folderCount: number;
        byCategory: Record<FileCategory, number>;
      }
    > = {};

    for (const v of activeVolumes) {
      volStats[v.id] = {
        usedBytes: typeof v.realUsedBytes === 'number' ? v.realUsedBytes : v.systemReservedBytes,
        fileBytes: 0,
        fileCount: 0,
        folderCount: 0,
        byCategory: makeEmptyCats(),
      };
    }

    const catStats: Record<FileCategory | 'downloads' | 'trash', { count: number; bytes: number }> = {
      images: { count: 0, bytes: 0 },
      audio: { count: 0, bytes: 0 },
      videos: { count: 0, bytes: 0 },
      documents: { count: 0, bytes: 0 },
      archives: { count: 0, bytes: 0 },
      apks: { count: 0, bytes: 0 },
      other: { count: 0, bytes: 0 },
      downloads: { count: 0, bytes: 0 },
      trash: { count: 0, bytes: 0 },
    };

    let favoritesCount = 0;
    const filesForRecent: FileNode[] = [];
    const dlParentId = nativeInternalRootPath
      ? nativeNodeId(`${nativeInternalRootPath}/Download`)
      : 'f-download';

    for (const n of nodes) {
      if (n.trashed) {
        catStats.trash.count += 1;
        if (n.kind === 'file') catStats.trash.bytes += n.size;
        continue;
      }

      if (n.starred) favoritesCount += 1;

      const vs = volStats[n.volumeId];
      if (n.kind === 'folder') {
        if (n.parentId !== null && vs) vs.folderCount += 1;
      } else {
        const cat = n.category || detectCategory(n.name, n.mimeType);
        if (vs) {
          vs.fileBytes += n.size;
          if (typeof activeVolumes.find((av) => av.id === n.volumeId)?.realUsedBytes !== 'number') {
            vs.usedBytes += n.size;
          }
          vs.fileCount += 1;
          vs.byCategory[cat] += n.size;
        }
        catStats[cat].count += 1;
        catStats[cat].bytes += n.size;
        if (n.parentId === dlParentId) {
          catStats.downloads.count += 1;
          catStats.downloads.bytes += n.size;
        }
        filesForRecent.push(n);
      }
    }

    const usedMap: Record<string, number> = {};
    for (const v of activeVolumes) usedMap[v.id] = volStats[v.id].usedBytes;

    filesForRecent.sort((a, b) => b.modifiedAt - a.modifiedAt);

    return {
      volumeStats: volStats,
      volumeUsedBytes: usedMap,
      categoryStats: catStats,
      sidebarCounts: {
        images: catStats.images.count,
        audio: catStats.audio.count,
        videos: catStats.videos.count,
        documents: catStats.documents.count,
        archives: catStats.archives.count,
        apks: catStats.apks.count,
        downloads: catStats.downloads.count,
        favorites: favoritesCount,
        trash: catStats.trash.count,
      },
      recentFiles: filesForRecent.slice(0, 12),
    };
  }, [nodes, activeVolumes, nativeInternalRootPath]);

  // Navigation helpers
  const pushPaneHistory = (pane: 'primary' | 'secondary', folderId: string) => {
    const updater = (prev: PaneHistory): PaneHistory => {
      if (prev.stack[prev.index] === folderId) return prev;
      const sliced = prev.stack.slice(0, prev.index + 1);
      sliced.push(folderId);
      return { stack: sliced, index: sliced.length - 1 };
    };
    if (pane === 'primary') setPrimaryHistory(updater);
    else setSecondaryHistory(updater);
  };

  const updatePrimaryHistory = useCallback(
    (updater: (prev: PaneHistory) => PaneHistory) => {
      if (activeExtraTabId) {
        setExtraStorageTabs((prev) =>
          prev.map((t) => (t.id === activeExtraTabId ? { ...t, history: updater(t.history) } : t))
        );
      } else {
        setPrimaryHistory(updater);
      }
    },
    [activeExtraTabId]
  );

  const handleActivateExtraTab = useCallback(
    (tabId: string, opts?: { preserveSelection?: boolean }) => {
      const targetTab = extraStorageTabs.find((t) => t.id === tabId);
      if (!targetTab) return;
      const curFolderId = targetTab.history.stack[targetTab.history.index];
      const curNode = curFolderId ? nodesById[curFolderId] : null;
      if (isNativeMode && curNode?.nativePath) {
        loadNativeFolder(curNode.nativePath, curNode.volumeId, true);
      }
      if (activeExtraTabId !== tabId) {
        const oldIdx = activeExtraTabId ? extraStorageTabs.findIndex((t) => t.id === activeExtraTabId) : -1;
        const newIdx = extraStorageTabs.findIndex((t) => t.id === tabId);
        setTabAnimDir(newIdx > oldIdx ? 'right' : 'left');
        setTabAnimKey((k) => k + 1);
      }
      setActiveExtraTabId(tabId);
      setActiveSection(targetTab.sourceSection);
      setActivePane('primary');
      if (!opts?.preserveSelection) {
        setSelectedIds(new Set());
      }
      setSearchQuery('');
    },
    [extraStorageTabs, activeExtraTabId, nodesById, isNativeMode, loadNativeFolder]
  );

  const handleCloseExtraTab = useCallback(
    (tabId: string) => {
      const idx = extraStorageTabs.findIndex((t) => t.id === tabId);
      if (idx === -1) return;
      const closingTab = extraStorageTabs[idx];
      const remaining = extraStorageTabs.filter((t) => t.id !== tabId);
      setExtraStorageTabs(remaining);
      if (activeExtraTabId === tabId) {
        const nextTab = remaining[idx - 1] || remaining[idx] || null;
        if (nextTab) {
          const nextFolderId = nextTab.history.stack[nextTab.history.index];
          const nextNode = nextFolderId ? nodesById[nextFolderId] : null;
          if (isNativeMode && nextNode?.nativePath) {
            loadNativeFolder(nextNode.nativePath, nextNode.volumeId, true);
          }
          setActiveExtraTabId(nextTab.id);
          setActiveSection(nextTab.sourceSection);
        } else {
          setActiveExtraTabId(null);
          setActiveSection(closingTab.sourceSection);
          const rootId = closingTab.sourceSection === 'sdcard' ? secondaryRootId : primaryRootId;
          setPrimaryHistory({ stack: [rootId], index: 0 });
        }
        setSelectedIds(new Set());
        setSearchQuery('');
      }
    },
    [extraStorageTabs, activeExtraTabId, nodesById, isNativeMode, loadNativeFolder, primaryRootId, secondaryRootId]
  );

  const navigateToFolder = useCallback(
    (folderId: string, pane: 'primary' | 'secondary' = 'primary') => {
      const target = nodesById[folderId];
      if (!target || target.kind !== 'folder') return;
      if (isNativeMode && target.nativePath) {
        loadNativeFolder(target.nativePath, target.volumeId, true);
      }

      // Opening a non-root folder from the main Internal Storage or SD Card tab opens a new storage tab
      const isMainStorageTab =
        pane === 'primary' &&
        !settings.dualPane &&
        !activeExtraTabId &&
        (activeSection === 'internal' || activeSection === 'sdcard');
      const isRootVolume = folderId === primaryRootId || folderId === secondaryRootId;

      if (isMainStorageTab && !isRootVolume) {
        const existingTab = extraStorageTabs.find(
          (t) => t.history.stack[t.history.index] === folderId
        );
        if (existingTab) {
          setActiveExtraTabId(existingTab.id);
          setActiveSection(existingTab.sourceSection);
        } else {
          const sourceSection: 'internal' | 'sdcard' =
            target.volumeId === 'sdcard' ? 'sdcard' : 'internal';
          const newTab: StorageTab = {
            id: `tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            sourceSection,
            history: { stack: [folderId], index: 0 },
          };
          setExtraStorageTabs((prev) => [...prev, newTab]);
          setActiveExtraTabId(newTab.id);
          setActiveSection(sourceSection);
        }
        setSelectedIds(new Set());
        setSearchQuery('');
        return;
      }

      if (pane === 'primary' && activeExtraTabId) {
        updatePrimaryHistory((prev) => {
          if (prev.stack[prev.index] === folderId) return prev;
          const sliced = prev.stack.slice(0, prev.index + 1);
          sliced.push(folderId);
          return { stack: sliced, index: sliced.length - 1 };
        });
      } else {
        pushPaneHistory(pane, folderId);
        if (pane === 'primary') {
          setActiveExtraTabId(null);
          setActiveSection(target.volumeId === 'sdcard' ? 'sdcard' : 'internal');
        }
      }
      setSelectedIds(new Set());
      setSearchQuery('');
    },
    [
      nodesById,
      isNativeMode,
      loadNativeFolder,
      settings.dualPane,
      activeExtraTabId,
      activeSection,
      primaryRootId,
      secondaryRootId,
      extraStorageTabs,
      updatePrimaryHistory,
    ]
  );

  const handleSelectSection = (section: NavSection, opts?: { preserveSelection?: boolean }) => {
    const targetSection = section === 'sdcard' && !hasSdCard ? 'internal' : section;
    const baseOrder: NavSection[] = hasSdCard
      ? ['home', 'internal', 'sdcard', 'tools']
      : ['home', 'internal', 'tools'];
    const curPos = activeExtraTabId
      ? baseOrder.length
      : baseOrder.indexOf(activeSection);
    const nextPos = baseOrder.indexOf(targetSection);
    if (curPos !== nextPos || activeExtraTabId) {
      if (curPos >= 0 && nextPos >= 0) {
        setTabAnimDir(nextPos > curPos ? 'right' : 'left');
      } else if (nextPos >= 0 && curPos >= baseOrder.length) {
        setTabAnimDir('left');
      } else {
        setTabAnimDir('fade');
      }
      setTabAnimKey((k) => k + 1);
    }
    const leavingRetro = activeSection === 'retro' && targetSection !== 'retro';
    setActiveExtraTabId(null);
    setActiveSection(targetSection);
    if (leavingRetro) {
      showInterstitialAd();
    }
    if (!opts?.preserveSelection) {
      setSelectedIds(new Set());
    }
    setSearchQuery('');
    if (targetSection === 'internal') {
      const rootVol = activeVolumes[0];
      if (isNativeMode && rootVol) {
        loadNativeFolder(rootVol.rootPath, rootVol.id, true);
      }
      setPrimaryHistory({ stack: [primaryRootId], index: 0 });
      setActivePane('primary');
    } else if (targetSection === 'sdcard') {
      const sdVol = activeVolumes.find((v) => v.id === 'sdcard') || activeVolumes[0];
      if (isNativeMode && sdVol) {
        loadNativeFolder(sdVol.rootPath, sdVol.id, true);
      }
      setPrimaryHistory({ stack: [secondaryRootId], index: 0 });
      setActivePane('primary');
    } else if (section === 'downloads') {
      if (isNativeMode && nativeInternalRootPath) {
        const dlPath = `${nativeInternalRootPath}/Download`;
        const dlId = nativeNodeId(dlPath);
        setNodes((prev) =>
          prev.some((n) => n.id === dlId)
            ? prev
            : [
                ...prev,
                {
                  id: dlId,
                  name: 'Download',
                  kind: 'folder',
                  parentId: primaryRootId,
                  volumeId: 'internal',
                  size: 0,
                  mimeType: 'inode/directory',
                  createdAt: Date.now(),
                  modifiedAt: Date.now(),
                  nativePath: dlPath,
                },
              ]
        );
        loadNativeFolder(dlPath, 'internal', true);
        pushPaneHistory('primary', dlId);
      } else {
        pushPaneHistory('primary', 'f-download');
      }
      setActivePane('primary');
    } else if (
      isNativeMode &&
      nativeInternalRootPath &&
      ['images', 'audio', 'videos', 'documents', 'archives', 'apks', 'recent'].includes(section)
    ) {
      const scanned = scanNativeCategory(section as FileCategory | 'recent', 200);
      if (scanned.length > 0) {
        setNodes((prev) => {
          const byId = new Map<string, FileNode>();
          for (const item of prev) byId.set(item.id, item);
          for (const entry of scanned) {
            const parentPath = entry.path.slice(0, entry.path.lastIndexOf('/'));
            const mapped = entryToFileNode(
              entry,
              parentPath ? nativeNodeId(parentPath) : primaryRootId,
              'internal'
            );
            const existing = byId.get(mapped.id);
            byId.set(mapped.id, existing?.starred ? { ...mapped, starred: true } : mapped);
          }
          return Array.from(byId.values());
        });
      }
    } else if (section === 'trash' && isNativeMode) {
      loadNativeRecycleBinItems();
    }
  };

  useEffect(() => {
    return () => {
      if (dragHoverTimerRef.current) window.clearTimeout(dragHoverTimerRef.current);
      if (tabAutoScrollRafRef.current) cancelAnimationFrame(tabAutoScrollRafRef.current);
    };
  }, []);

  // Redirect away from SD Card if no SD card is inserted
  useEffect(() => {
    if (!hasSdCard && activeSection === 'sdcard' && !activeExtraTabId) {
      setActiveSection('internal');
      setPrimaryHistory({ stack: [primaryRootId], index: 0 });
    }
  }, [hasSdCard, activeSection, activeExtraTabId, primaryRootId]);

  const stopTabBarAutoScroll = useCallback(() => {
    tabAutoScrollVelRef.current = 0;
    if (tabAutoScrollRafRef.current !== null) {
      cancelAnimationFrame(tabAutoScrollRafRef.current);
      tabAutoScrollRafRef.current = null;
    }
  }, []);

  const updateTabBarAutoScroll = useCallback(
    (clientX: number, clientY: number) => {
      const scroller = tabsScrollRef.current;
      if (!scroller) {
        stopTabBarAutoScroll();
        return;
      }
      const rect = scroller.getBoundingClientRect();
      // Activate when pointer is near or over the tab bar vertically
      if (clientY < rect.top - 24 || clientY > rect.bottom + 36) {
        stopTabBarAutoScroll();
        return;
      }
      const edge = 56;
      let vel = 0;
      if (clientX >= rect.left - 12 && clientX < rect.left + edge) {
        const ratio = Math.min(1, Math.max(0, (rect.left + edge - clientX) / edge));
        vel = -(3 + ratio * 10);
      } else if (clientX > rect.right - edge && clientX <= rect.right + 12) {
        const ratio = Math.min(1, Math.max(0, (clientX - (rect.right - edge)) / edge));
        vel = 3 + ratio * 10;
      }
      tabAutoScrollVelRef.current = vel;
      if (vel !== 0 && tabAutoScrollRafRef.current === null) {
        const tick = () => {
          const el = tabsScrollRef.current;
          const v = tabAutoScrollVelRef.current;
          if (!el || v === 0) {
            tabAutoScrollRafRef.current = null;
            return;
          }
          el.scrollLeft += v;
          tabAutoScrollRafRef.current = requestAnimationFrame(tick);
        };
        tabAutoScrollRafRef.current = requestAnimationFrame(tick);
      } else if (vel === 0) {
        stopTabBarAutoScroll();
      }
    },
    [stopTabBarAutoScroll]
  );

  const handleLoadPickerFolder = useCallback(
    (folder: FileNode) => {
      if (isNativeMode && folder.nativePath) {
        loadNativeFolder(folder.nativePath, folder.volumeId, true);
      }
    },
    [isNativeMode, loadNativeFolder]
  );

  const isTabKeyActive = useCallback(
    (tabKey: string) => {
      if (tabKey.startsWith('extra:')) {
        return activeExtraTabId === tabKey.slice(6);
      }
      if (tabKey.startsWith('base:')) {
        return !activeExtraTabId && activeSection === tabKey.slice(5);
      }
      return false;
    },
    [activeExtraTabId, activeSection]
  );

  const resolveTabTargetFolderId = useCallback(
    (tabKey: string): string | null => {
      if (tabKey === 'base:internal') return primaryRootId;
      if (tabKey === 'base:sdcard') return secondaryRootId;
      if (tabKey.startsWith('extra:')) {
        const tid = tabKey.slice(6);
        const tab = extraStorageTabs.find((t) => t.id === tid);
        return tab ? tab.history.stack[tab.history.index] || null : null;
      }
      return null;
    },
    [primaryRootId, secondaryRootId, extraStorageTabs]
  );

  const activateTabByKeyRef = useRef<(tabKey: string, preserveSelection: boolean) => void>(() => {});
  activateTabByKeyRef.current = (tabKey, preserveSelection) => {
    if (tabKey === 'base:internal') {
      handleSelectSection('internal', { preserveSelection });
    } else if (tabKey === 'base:sdcard') {
      handleSelectSection('sdcard', { preserveSelection });
    } else if (tabKey === 'base:tools') {
      handleSelectSection('tools', { preserveSelection });
    } else if (tabKey.startsWith('extra:')) {
      handleActivateExtraTab(tabKey.slice(6), { preserveSelection });
    }
  };

  const handleTabDragHover = useCallback(
    (tabKey: string | null) => {
      if (dragHoverTabKeyRef.current === tabKey) return;
      dragHoverTabKeyRef.current = tabKey;
      if (dragHoverTimerRef.current) {
        window.clearTimeout(dragHoverTimerRef.current);
        dragHoverTimerRef.current = null;
      }
      setDragHoverTabKey(tabKey);
      if (tabKey && !isTabKeyActive(tabKey)) {
        dragHoverTimerRef.current = window.setTimeout(() => {
          dragHoverTimerRef.current = null;
          activateTabByKeyRef.current(tabKey, true);
          dragHoverTabKeyRef.current = null;
          setDragHoverTabKey(null);
        }, 2000);
      }
    },
    [isTabKeyActive]
  );

  const moveNodesToFolderRef = useRef<
    (ids: string[], targetFolderId: string, extraNodes?: FileNode[]) => void
  >(() => {});

  const sendNodeToTools = useCallback(
    async (node: FileNode) => {
      const file = await resolveNodeToFile(node);
      if (!file) {
        showToast('Could not read file for Tools');
        return;
      }
      const ext = getExtension(file.name);
      const cat = detectCategory(file.name, file.type);
      const targetTool: ToolId =
        ext === 'html' || ext === 'htm' || ext === 'xhtml'
          ? 'html2apk'
          : cat === 'images'
            ? 'image'
            : cat === 'audio'
              ? 'audio'
              : ['txt', 'json', 'csv', 'tsv', 'md', 'xml', 'yaml', 'yml', 'log', 'ini', 'js', 'ts', 'css'].includes(ext)
                ? 'text'
                : 'hash';
      droppedToolSeqRef.current += 1;
      setActiveToolId(targetTool);
      setDroppedToolFile({ file, toolId: targetTool, seq: droppedToolSeqRef.current });
      setActiveExtraTabId(null);
      setActiveSection('tools');
      setSelectedIds(new Set());
      showToast(`Opened "${file.name}" in Tools`);
    },
    []
  );

  const handleTabDrop = useCallback(
    (dragIds: string[], tabKey: string) => {
      if (dragHoverTimerRef.current) {
        window.clearTimeout(dragHoverTimerRef.current);
        dragHoverTimerRef.current = null;
      }
      dragHoverTabKeyRef.current = null;
      setDragHoverTabKey(null);
      if (tabKey === 'base:tools') {
        const firstFile = dragIds.map((id) => nodesById[id]).find((n) => n && n.kind === 'file');
        if (firstFile) {
          sendNodeToTools(firstFile);
        } else {
          showToast('Drop a file (not a folder) onto Tools');
        }
        return;
      }
      const targetFolderId = resolveTabTargetFolderId(tabKey);
      if (!targetFolderId || dragIds.length === 0) return;
      if (dragIds.every((id) => nodesById[id]?.parentId === targetFolderId)) return;
      moveNodesToFolderRef.current(dragIds, targetFolderId);
    },
    [resolveTabTargetFolderId, nodesById, sendNodeToTools]
  );

  const handleHeaderTabDragOver = (tabKey: string, e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    updateTabBarAutoScroll(e.clientX, e.clientY);
    if (dragHoverTabKeyRef.current !== tabKey) {
      handleTabDragHover(tabKey);
    }
  };

  const handleHeaderTabDragLeave = (tabKey: string, e: React.DragEvent) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    if (dragHoverTabKeyRef.current === tabKey) {
      handleTabDragHover(null);
    }
  };

  const handleHeaderTabDrop = (tabKey: string, e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const osFile = e.dataTransfer.files?.[0];
    if (osFile && tabKey === 'base:tools') {
      if (dragHoverTimerRef.current) {
        window.clearTimeout(dragHoverTimerRef.current);
        dragHoverTimerRef.current = null;
      }
      dragHoverTabKeyRef.current = null;
      setDragHoverTabKey(null);
      draggingIdsRef.current = null;
      const ext = getExtension(osFile.name);
      const cat = detectCategory(osFile.name, osFile.type);
      const targetTool: ToolId =
        ext === 'html' || ext === 'htm' || ext === 'xhtml'
          ? 'html2apk'
          : cat === 'images'
            ? 'image'
            : cat === 'audio'
              ? 'audio'
              : ['txt', 'json', 'csv', 'tsv', 'md', 'xml', 'yaml', 'yml', 'log', 'ini', 'js', 'ts', 'css'].includes(ext)
                ? 'text'
                : 'hash';
      droppedToolSeqRef.current += 1;
      setActiveToolId(targetTool);
      setDroppedToolFile({ file: osFile, toolId: targetTool, seq: droppedToolSeqRef.current });
      setActiveExtraTabId(null);
      setActiveSection('tools');
      setSelectedIds(new Set());
      showToast(`Opened "${osFile.name}" in Tools`);
      return;
    }
    let dragIds = draggingIdsRef.current || [];
    const raw = e.dataTransfer.getData('application/x-exfm-nodes');
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as string[];
        if (Array.isArray(parsed) && parsed.length > 0) dragIds = parsed;
      } catch {
        // ignore
      }
    }
    draggingIdsRef.current = null;
    handleTabDrop(dragIds, tabKey);
  };

  const handleToggleDualPane = () => {
    setSettings((prev) => {
      const nextDual = !prev.dualPane;
      if (nextDual && ['home', 'analyzer', 'apps', 'tools'].includes(activeSection)) {
        setActiveSection('internal');
      }
      return { ...prev, dualPane: nextDual };
    });
  };

  const getEffectivePrefs = useCallback(
    (scopeKey: string) => {
      const pref = settings.folderSorts?.[scopeKey];
      return {
        sortKey: pref?.sortKey || settings.sortKey,
        sortDir: pref?.sortDir || settings.sortDir,
        viewMode: pref?.viewMode || settings.viewMode,
        itemSize: pref?.itemSize || settings.itemSize || 'md',
      };
    },
    [settings.folderSorts, settings.sortKey, settings.sortDir, settings.viewMode, settings.itemSize]
  );

  const primaryScopeKey =
    activeSection === 'internal' || activeSection === 'sdcard'
      ? primaryFolderId
      : activeSection === 'downloads'
        ? nativeInternalRootPath
          ? nativeNodeId(`${nativeInternalRootPath}/Download`)
          : 'f-download'
        : activeSection;
  const secondaryScopeKey = secondaryFolderId;
  const activeScopeKey =
    settings.dualPane && activePane === 'secondary' ? secondaryScopeKey : primaryScopeKey;
  const activePrefs = getEffectivePrefs(activeScopeKey);
  const primaryPrefs = getEffectivePrefs(primaryScopeKey);
  const secondaryPrefs = getEffectivePrefs(secondaryScopeKey);

  const updateFolderPref = (
    patch: Partial<{ sortKey: SortKey; sortDir: SortDir; viewMode: ViewMode; itemSize: ItemSize }>,
    scopeKey = activeScopeKey
  ) => {
    setSettings((prev) => {
      const existing = prev.folderSorts?.[scopeKey];
      return {
        ...prev,
        folderSorts: {
          ...(prev.folderSorts || {}),
          [scopeKey]: {
            sortKey: patch.sortKey ?? existing?.sortKey ?? prev.sortKey,
            sortDir: patch.sortDir ?? existing?.sortDir ?? prev.sortDir,
            viewMode: patch.viewMode ?? existing?.viewMode ?? prev.viewMode,
            itemSize: patch.itemSize ?? existing?.itemSize ?? prev.itemSize ?? 'md',
          },
        },
      };
    });
  };

  const handleApplyViewToAll = () => {
    setSettings((prev) => ({
      ...prev,
      viewMode: activePrefs.viewMode,
      itemSize: activePrefs.itemSize,
      sortKey: activePrefs.sortKey,
      sortDir: activePrefs.sortDir,
      folderSorts: {},
    }));
    showToast('Applied view & sort settings to all folders');
  };

  const handleSortChange = (key: SortKey, scopeKey = activeScopeKey) => {
    const current = getEffectivePrefs(scopeKey);
    const nextDir = current.sortKey === key && current.sortDir === 'asc' ? 'desc' : 'asc';
    updateFolderPref({ sortKey: key, sortDir: nextDir }, scopeKey);
  };

  const activeFolderLabel = (() => {
    if (settings.dualPane && activePane === 'secondary') {
      return nodesById[secondaryFolderId]?.name || 'SD Card';
    }
    if (activeSection === 'internal' || activeSection === 'sdcard') {
      return nodesById[primaryFolderId]?.name || 'this folder';
    }
    return getSectionContext(activeSection, primaryFolderId, nodesById, nativeInternalRootPath).title;
  })();

  const handleSaveConvertedFile = async (fileName: string, blob: Blob) => {
    if (isNativeMode && nativeInternalRootPath) {
      const dlDir = `${nativeInternalRootPath}/Download`;
      const res = await writeNativeFileBlob(dlDir, fileName, blob);
      if (res.ok) {
        loadNativeFolder(dlDir, 'internal');
        showToast(`Saved "${fileName}" to Download`);
      } else {
        showToast(res.error || 'Could not save file');
      }
      return;
    }
    const targetParent = nodesById['f-download'] ? 'f-download' : 'root-internal';
    const existingNames = new Set(
      nodes.filter((n) => !n.trashed && n.parentId === targetParent).map((n) => n.name)
    );
    const uniqueName = resolveUniqueName(fileName, existingNames, false);
    const id = createNodeId('conv');
    await putBlob(id, blob);
    const now = Date.now();
    const mimeType = blob.type || inferMimeType(uniqueName);
    setNodes((prev) => [
      ...prev,
      {
        id,
        name: uniqueName,
        kind: 'file',
        parentId: targetParent,
        volumeId: 'internal',
        size: blob.size,
        mimeType,
        category: detectCategory(uniqueName, mimeType),
        createdAt: now,
        modifiedAt: now,
        hasBlob: true,
      },
    ]);
    showToast(`Saved "${uniqueName}" to Downloads`);
  };

  // File Creation
  const handleCreateNode = (name: string, kind: 'folder' | 'file') => {
    const parentId = createModal.parentId;
    const parentNode = nodesById[parentId];
    if (isNativeMode && parentNode?.nativePath) {
      const res =
        kind === 'folder'
          ? createNativeFolder(parentNode.nativePath, name)
          : createNativeFile(parentNode.nativePath, name);
      if (!res.ok) {
        showToast(res.error || `Could not create ${kind}`);
        return;
      }
      loadNativeFolder(parentNode.nativePath, parentNode.volumeId);
      showToast(`Created ${kind === 'folder' ? 'folder' : 'file'} "${name}"`);
      return;
    }

    const volumeId: StorageVolumeId = parentNode?.volumeId || 'internal';
    const siblings = new Set(
      nodes.filter((n) => !n.trashed && n.parentId === parentId).map((n) => n.name)
    );
    const uniqueName = resolveUniqueName(name, siblings, kind === 'folder');
    const now = Date.now();
    const mimeType = kind === 'folder' ? 'inode/directory' : inferMimeType(uniqueName);
    const newNode: FileNode = {
      id: createNodeId(kind === 'folder' ? 'dir' : 'file'),
      name: uniqueName,
      kind,
      parentId,
      volumeId,
      size: 0,
      mimeType,
      category: kind === 'file' ? detectCategory(uniqueName, mimeType) : undefined,
      createdAt: now,
      modifiedAt: now,
      textContent: kind === 'file' ? '' : undefined,
    };
    setNodes((prev) => [...prev, newNode]);
    showToast(`Created ${kind === 'folder' ? 'folder' : 'file'} "${uniqueName}"`);
  };

  // Upload real files (from picker or drag-and-drop)
  const handleImportFiles = useCallback(
    async (fileList: FileList | File[], targetFolderId: string) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;

      const parentNode = nodesById[targetFolderId] || nodesById[primaryRootId];
      if (isNativeMode && parentNode?.nativePath) {
        let savedCount = 0;
        for (const file of files) {
          const res = await writeNativeFileBlob(parentNode.nativePath, file.name, file);
          if (res.ok) savedCount++;
        }
        loadNativeFolder(parentNode.nativePath, parentNode.volumeId);
        showToast(
          `Saved ${savedCount} ${savedCount === 1 ? 'file' : 'files'} to ${parentNode.name}`
        );
        return;
      }

      const volumeId: StorageVolumeId = parentNode?.volumeId || 'internal';
      const now = Date.now();
      const existingNames = new Set(
        nodes.filter((n) => !n.trashed && n.parentId === parentNode.id).map((n) => n.name)
      );

      const newNodes: FileNode[] = [];
      for (const file of files) {
        const uniqueName = resolveUniqueName(file.name, existingNames, false);
        existingNames.add(uniqueName);
        const id = createNodeId('up');
        const mimeType = file.type || inferMimeType(uniqueName);
        const category = detectCategory(uniqueName, mimeType);
        await putBlob(id, file);

        let textContent: string | undefined;
        if (
          (mimeType.startsWith('text/') || mimeType === 'application/json') &&
          file.size < 250 * 1024
        ) {
          try {
            textContent = await file.text();
          } catch {
            // ignore
          }
        }

        newNodes.push({
          id,
          name: uniqueName,
          kind: 'file',
          parentId: parentNode.id,
          volumeId,
          size: file.size,
          mimeType,
          category,
          createdAt: now,
          modifiedAt: file.lastModified || now,
          hasBlob: true,
          textContent,
        });
      }

      setNodes((prev) => [...prev, ...newNodes]);
      showToast(
        `Uploaded ${newNodes.length} ${newNodes.length === 1 ? 'file' : 'files'} to ${parentNode.name}`
      );
      if (activeSection === 'home' || activeSection === 'analyzer') {
        navigateToFolder(parentNode.id, 'primary');
      }
    },
    [nodes, nodesById, showToast, activeSection, navigateToFolder]
  );

  // Import a real local folder via File System Access API (with webkitdirectory fallback)
  const handleOpenLocalFolder = async () => {
    const pickerFn = (window as unknown as {
      showDirectoryPicker?: () => Promise<{
        name: string;
        values: () => AsyncIterable<{
          kind: 'file' | 'directory';
          name: string;
          getFile?: () => Promise<File>;
          values?: () => AsyncIterable<unknown>;
        }>;
      }>;
    }).showDirectoryPicker;

    if (pickerFn) {
      try {
        const dirHandle = await pickerFn();
        const rootFolderId = createNodeId('dir');
        const now = Date.now();
        const existingNames = new Set(
          nodes.filter((n) => !n.trashed && n.parentId === 'root-internal').map((n) => n.name)
        );
        const rootFolderName = resolveUniqueName(dirHandle.name, existingNames, true);
        const createdNodes: FileNode[] = [
          {
            id: rootFolderId,
            name: rootFolderName,
            kind: 'folder',
            parentId: 'root-internal',
            volumeId: 'internal',
            size: 0,
            mimeType: 'inode/directory',
            createdAt: now,
            modifiedAt: now,
          },
        ];

        let importedFiles = 0;
        const MAX_FILES = 150;

        const walk = async (handle: typeof dirHandle, parentId: string, depth: number) => {
          if (depth > 4 || importedFiles >= MAX_FILES) return;
          for await (const entry of handle.values()) {
            if (importedFiles >= MAX_FILES) break;
            if (entry.kind === 'directory') {
              const subId = createNodeId('dir');
              createdNodes.push({
                id: subId,
                name: entry.name,
                kind: 'folder',
                parentId,
                volumeId: 'internal',
                size: 0,
                mimeType: 'inode/directory',
                createdAt: now,
                modifiedAt: now,
              });
              await walk(entry as typeof dirHandle, subId, depth + 1);
            } else if (entry.getFile) {
              const file = await entry.getFile();
              const id = createNodeId('up');
              const mimeType = file.type || inferMimeType(file.name);
              await putBlob(id, file);
              createdNodes.push({
                id,
                name: file.name,
                kind: 'file',
                parentId,
                volumeId: 'internal',
                size: file.size,
                mimeType,
                category: detectCategory(file.name, mimeType),
                createdAt: now,
                modifiedAt: file.lastModified || now,
                hasBlob: true,
              });
              importedFiles++;
            }
          }
        };

        await walk(dirHandle, rootFolderId, 0);
        setNodes((prev) => [...prev, ...createdNodes]);
        navigateToFolder(rootFolderId, 'primary');
        showToast(`Imported "${rootFolderName}" (${importedFiles} files)`);
        return;
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        // Fall through to webkitdirectory input if blocked (e.g. inside iframe)
      }
    }

    folderInputRef.current?.click();
  };

  const handleFolderInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    const files = Array.from(fileList).slice(0, 150);
    const now = Date.now();
    const folderIdMap = new Map<string, string>();
    const createdNodes: FileNode[] = [];
    const rootExistingNames = new Set(
      nodes.filter((n) => !n.trashed && n.parentId === 'root-internal').map((n) => n.name)
    );

    let topFolderId = 'root-internal';
    const ensurePath = (relDir: string): string => {
      if (!relDir) return 'root-internal';
      const existing = folderIdMap.get(relDir);
      if (existing) return existing;
      const parts = relDir.split('/');
      const name = parts.pop()!;
      const parentPath = parts.join('/');
      const parentId = ensurePath(parentPath);
      const finalName =
        parentId === 'root-internal'
          ? resolveUniqueName(name, rootExistingNames, true)
          : name;
      if (parentId === 'root-internal') rootExistingNames.add(finalName);

      const id = createNodeId('dir');
      folderIdMap.set(relDir, id);
      if (parentId === 'root-internal' && topFolderId === 'root-internal') {
        topFolderId = id;
      }
      createdNodes.push({
        id,
        name: finalName,
        kind: 'folder',
        parentId,
        volumeId: 'internal',
        size: 0,
        mimeType: 'inode/directory',
        createdAt: now,
        modifiedAt: now,
      });
      return id;
    };

    for (const file of files) {
      const relPath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
      const parts = relPath.split('/');
      const fileName = parts.pop()!;
      const parentId = ensurePath(parts.join('/'));
      const id = createNodeId('up');
      const mimeType = file.type || inferMimeType(fileName);
      await putBlob(id, file);
      createdNodes.push({
        id,
        name: fileName,
        kind: 'file',
        parentId,
        volumeId: 'internal',
        size: file.size,
        mimeType,
        category: detectCategory(fileName, mimeType),
        createdAt: now,
        modifiedAt: file.lastModified || now,
        hasBlob: true,
      });
    }

    setNodes((prev) => [...prev, ...createdNodes]);
    navigateToFolder(topFolderId, 'primary');
    showToast(`Imported ${files.length} files from local folder`);
    e.target.value = '';
  };

  // Move / Copy helpers
  const moveNodesToFolder = useCallback(
    (ids: string[], targetFolderId: string, extraNodes?: FileNode[]) => {
      const extraMap = new Map<string, FileNode>();
      if (extraNodes) {
        for (const n of extraNodes) extraMap.set(n.id, n);
      }
      const getNode = (id: string) => nodesById[id] || extraMap.get(id);
      const target = getNode(targetFolderId);
      if (!target || target.kind !== 'folder') return;
      const excluded = collectSubtreeIds(ids);
      if (excluded.has(targetFolderId)) {
        showToast('Cannot move a folder into itself');
        return;
      }

      if (isNativeMode && target.nativePath) {
        let movedCount = 0;
        const parentsToRefresh = new Set<string>();
        for (const id of ids) {
          const src = getNode(id);
          if (!src?.nativePath) continue;
          const res = moveNativeItem(src.nativePath, target.nativePath);
          if (res.ok) {
            movedCount++;
            const parentPath = src.parentId
              ? getNode(src.parentId)?.nativePath
              : src.nativePath.includes('/')
                ? src.nativePath.slice(0, src.nativePath.lastIndexOf('/'))
                : undefined;
            if (parentPath && parentPath !== target.nativePath) parentsToRefresh.add(parentPath);
          } else if (res.error) showToast(res.error);
        }
        loadNativeFolder(target.nativePath, target.volumeId);
        for (const p of parentsToRefresh) {
          loadNativeFolder(p, 'internal');
        }
        setSelectedIds(new Set());
        setClipboard((prev) => (prev?.mode === 'cut' ? null : prev));
        if (movedCount > 0) {
          setAnalyzerRefreshTick((t) => t + 1);
          showToast(`Moved ${movedCount} ${movedCount === 1 ? 'item' : 'items'} to ${target.name}`);
        }
        return;
      }

      const existingNames = new Set(
        nodes
          .filter((n) => !n.trashed && n.parentId === targetFolderId && !ids.includes(n.id))
          .map((n) => n.name)
      );

      setNodes((prev) =>
        prev.map((n) => {
          if (ids.includes(n.id)) {
            const uniqueName = resolveUniqueName(n.name, existingNames, n.kind === 'folder');
            existingNames.add(uniqueName);
            return {
              ...n,
              name: uniqueName,
              parentId: targetFolderId,
              volumeId: target.volumeId,
              modifiedAt: Date.now(),
            };
          }
          if (excluded.has(n.id)) {
            return { ...n, volumeId: target.volumeId };
          }
          return n;
        })
      );

      setSelectedIds(new Set());
      setClipboard((prev) => (prev?.mode === 'cut' ? null : prev));
      setAnalyzerRefreshTick((t) => t + 1);
      showToast(`Moved ${ids.length} ${ids.length === 1 ? 'item' : 'items'} to ${target.name}`);
    },
    [nodes, nodesById, collectSubtreeIds, showToast, isNativeMode, loadNativeFolder]
  );
  moveNodesToFolderRef.current = moveNodesToFolder;

  const copyNodesToFolder = useCallback(
    async (ids: string[], targetFolderId: string) => {
      const target = nodesById[targetFolderId];
      if (!target || target.kind !== 'folder') return;
      if (isNativeMode && target.nativePath) {
        let copiedCount = 0;
        for (const id of ids) {
          const src = nodesById[id];
          if (!src?.nativePath) continue;
          const res = copyNativeItem(src.nativePath, target.nativePath);
          if (res.ok) copiedCount++;
          else if (res.error) showToast(res.error);
        }
        loadNativeFolder(target.nativePath, target.volumeId);
        setSelectedIds(new Set());
        if (copiedCount > 0) {
          showToast(`Copied ${copiedCount} ${copiedCount === 1 ? 'item' : 'items'} to ${target.name}`);
        }
        return;
      }

      const now = Date.now();
      const existingNames = new Set(
        nodes.filter((n) => !n.trashed && n.parentId === targetFolderId).map((n) => n.name)
      );
      const clones: FileNode[] = [];

      const cloneRecursive = async (source: FileNode, newParentId: string, isRootItem: boolean) => {
        const newId = createNodeId(source.kind === 'folder' ? 'dir' : 'file');
        const newName = isRootItem
          ? resolveUniqueName(source.name, existingNames, source.kind === 'folder')
          : source.name;
        if (isRootItem) existingNames.add(newName);

        let clonedHasBlob = false;
        if (source.hasBlob) {
          const b = await getBlob(source.id);
          if (b) {
            await putBlob(newId, b);
            clonedHasBlob = true;
          }
        }

        clones.push({
          ...source,
          id: newId,
          name: newName,
          parentId: newParentId,
          volumeId: target.volumeId,
          createdAt: now,
          modifiedAt: now,
          hasBlob: clonedHasBlob,
          starred: false,
        });

        if (source.kind === 'folder') {
          const children = nodes.filter((n) => !n.trashed && n.parentId === source.id);
          for (const child of children) {
            await cloneRecursive(child, newId, false);
          }
        }
      };

      for (const id of ids) {
        const src = nodesById[id];
        if (src) await cloneRecursive(src, targetFolderId, true);
      }

      setNodes((prev) => [...prev, ...clones]);
      setSelectedIds(new Set());
      showToast(`Copied ${ids.length} ${ids.length === 1 ? 'item' : 'items'} to ${target.name}`);
    },
    [nodes, nodesById, showToast, isNativeMode, loadNativeFolder]
  );

  const pushToClipboard = useCallback(
    (mode: 'copy' | 'cut', ids: string[]) => {
      if (ids.length === 0) return;
      setClipboard({ mode, nodeIds: ids });
      const firstNode = nodesById[ids[0]];
      const label =
        ids.length === 1 && firstNode
          ? firstNode.name
          : firstNode
            ? `${firstNode.name} + ${ids.length - 1} more`
            : `${ids.length} items`;
      const key = `${mode}:${[...ids].sort().join('|')}`;
      setClipboardHistory((prev) => {
        const filtered = prev.filter(
          (e) => `${e.mode}:${[...e.nodeIds].sort().join('|')}` !== key
        );
        return [
          {
            id: createNodeId('clip'),
            mode,
            nodeIds: ids,
            label,
            count: ids.length,
            createdAt: Date.now(),
          },
          ...filtered,
        ].slice(0, 25);
      });
    },
    [nodesById]
  );

  const handlePaste = () => {
    if (!clipboard) return;
    if (clipboard.mode === 'cut') {
      moveNodesToFolder(clipboard.nodeIds, activeTargetFolderId);
      setClipboardHistory((prev) =>
        prev.filter(
          (e) =>
            !(
              e.mode === 'cut' &&
              e.nodeIds.length === clipboard.nodeIds.length &&
              e.nodeIds.every((id) => clipboard.nodeIds.includes(id))
            )
        )
      );
    } else {
      copyNodesToFolder(clipboard.nodeIds, activeTargetFolderId);
    }
  };

  const handlePasteClipboardEntry = (entry: ClipboardEntry) => {
    if (entry.mode === 'cut') {
      moveNodesToFolder(entry.nodeIds, activeTargetFolderId);
      setClipboardHistory((prev) => prev.filter((e) => e.id !== entry.id));
      if (clipboard?.mode === 'cut') setClipboard(null);
    } else {
      copyNodesToFolder(entry.nodeIds, activeTargetFolderId);
    }
    setClipboardOpen(false);
  };

  const handleExtractSelectedZipEntries = async (
    zipNode: FileNode,
    entryPaths: string[],
    webZip: JSZip | null,
    targetFolderId: string
  ) => {
    const destFolder = nodesById[targetFolderId];
    if (!destFolder) return;

    if (isNativeMode && zipNode.nativePath && destFolder.nativePath) {
      const res = extractNativeZipEntriesToDir(
        zipNode.nativePath,
        entryPaths,
        destFolder.nativePath
      );
      if (res.ok) {
        loadNativeFolder(destFolder.nativePath, destFolder.volumeId);
        navigateToFolder(destFolder.id, activePane);
        showToast(
          `Extracted ${res.count || entryPaths.length} item(s) to ${destFolder.name}`
        );
      } else {
        showToast(res.error || 'Could not extract selected items');
      }
      return;
    }

    // Web / IndexedDB fallback via JSZip
    let zip = webZip;
    if (!zip && zipNode.hasBlob) {
      const blob = await getBlob(zipNode.id);
      if (blob) zip = await JSZip.loadAsync(blob);
    }
    if (!zip) {
      showToast('Archive data unavailable for extraction');
      return;
    }

    const folderCache = new Map<string, string>();
    const newNodes: FileNode[] = [];
    const now = Date.now();
    const ensureFolderChain = (relDir: string): string => {
      if (!relDir) return targetFolderId;
      const existingId = folderCache.get(relDir);
      if (existingId) return existingId;
      const parts = relDir.split('/').filter(Boolean);
      let parentId = targetFolderId;
      let built = '';
      for (const part of parts) {
        built = built ? `${built}/${part}` : part;
        const cached = folderCache.get(built);
        if (cached) {
          parentId = cached;
          continue;
        }
        const siblingNames = new Set(
          [...nodes, ...newNodes]
            .filter((n) => !n.trashed && n.parentId === parentId)
            .map((n) => n.name)
        );
        const dirName = resolveUniqueName(part, siblingNames, true);
        const dirId = createNodeId('dir');
        newNodes.push({
          id: dirId,
          name: dirName,
          kind: 'folder',
          parentId,
          volumeId: destFolder.volumeId,
          size: 0,
          mimeType: 'inode/directory',
          createdAt: now,
          modifiedAt: now,
        });
        folderCache.set(built, dirId);
        parentId = dirId;
      }
      return parentId;
    };

    const allZipFiles: Array<{ rel: string; outRel: string; obj: JSZip.JSZipObject }> = [];
    zip.forEach((rawPath, obj) => {
      if (obj.dir) return;
      const clean = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
      for (const t of entryPaths) {
        if (t.endsWith('/')) {
          if (clean.startsWith(t)) {
            const prevSlash = t.slice(0, -1).lastIndexOf('/');
            const outRel = prevSlash >= 0 ? clean.slice(prevSlash + 1) : clean;
            allZipFiles.push({ rel: clean, outRel, obj });
            break;
          }
        } else if (clean === t) {
          const slash = clean.lastIndexOf('/');
          const outRel = slash >= 0 ? clean.slice(slash + 1) : clean;
          allZipFiles.push({ rel: clean, outRel, obj });
          break;
        }
      }
    });

    if (allZipFiles.length === 0) {
      showToast('No files matched selection');
      return;
    }

    for (const item of allZipFiles) {
      const slash = item.outRel.lastIndexOf('/');
      const relDir = slash >= 0 ? item.outRel.slice(0, slash) : '';
      const rawName = slash >= 0 ? item.outRel.slice(slash + 1) : item.outRel;
      if (!rawName) continue;
      const parentId = ensureFolderChain(relDir);
      const siblingNames = new Set(
        [...nodes, ...newNodes]
          .filter((n) => !n.trashed && n.parentId === parentId)
          .map((n) => n.name)
      );
      const finalName = resolveUniqueName(rawName, siblingNames, false);
      const blob = await item.obj.async('blob');
      const id = createNodeId('ext');
      const mimeType = inferMimeType(finalName);
      await putBlob(id, new Blob([blob], { type: mimeType }));
      newNodes.push({
        id,
        name: finalName,
        kind: 'file',
        parentId,
        volumeId: destFolder.volumeId,
        size: blob.size,
        mimeType,
        category: detectCategory(finalName, mimeType),
        createdAt: now,
        modifiedAt: now,
        hasBlob: true,
      });
    }

    setNodes((prev) => [...prev, ...newNodes]);
    navigateToFolder(destFolder.id, activePane);
    showToast(`Extracted ${allZipFiles.length} file(s) to ${destFolder.name}`);
  };

  // Rename
  const handleRenameNode = (nodeId: string, newName: string) => {
    const target = nodesById[nodeId];
    if (!target) return;
    if (isNativeMode && target.nativePath) {
      const res = renameNativeItem(target.nativePath, newName);
      if (!res.ok) {
        showToast(res.error || 'Rename failed');
        return;
      }
      const parentPath = target.parentId ? nodesById[target.parentId]?.nativePath : null;
      if (parentPath) loadNativeFolder(parentPath, target.volumeId);
      showToast(`Renamed to "${newName}"`);
      return;
    }

    const siblings = new Set(
      nodes
        .filter((n) => !n.trashed && n.parentId === target.parentId && n.id !== nodeId)
        .map((n) => n.name)
    );
    const uniqueName = resolveUniqueName(newName, siblings, target.kind === 'folder');
    setNodes((prev) =>
      prev.map((n) =>
        n.id === nodeId
          ? {
              ...n,
              name: uniqueName,
              modifiedAt: Date.now(),
              mimeType: n.kind === 'file' ? inferMimeType(uniqueName) : n.mimeType,
              category:
                n.kind === 'file'
                  ? detectCategory(uniqueName, inferMimeType(uniqueName))
                  : undefined,
            }
          : n
      )
    );
    showToast(`Renamed to "${uniqueName}"`);
  };

  // Save edited text file
  const handleSaveText = async (nodeId: string, content: string) => {
    const target = nodesById[nodeId];
    if (!target) return;
    if (isNativeMode && target.nativePath) {
      const res = writeNativeTextFile(target.nativePath, content);
      if (!res.ok) {
        showToast(res.error || 'Failed to save file');
        return;
      }
      setNodes((prev) =>
        prev.map((n) =>
          n.id === nodeId
            ? {
                ...n,
                textContent: content,
                size: res.size ?? content.length,
                modifiedAt: Date.now(),
              }
            : n
        )
      );
      showToast(`Saved "${target.name}"`);
      return;
    }

    const blob = new Blob([content], { type: target.mimeType || 'text/plain' });
    await putBlob(nodeId, blob);
    setNodes((prev) =>
      prev.map((n) =>
        n.id === nodeId
          ? {
              ...n,
              textContent: content,
              size: blob.size,
              hasBlob: true,
              modifiedAt: Date.now(),
            }
          : n
      )
    );
    showToast(`Saved "${target.name}"`);
  };

  // Star toggle
  const handleToggleStar = (nodeId: string) => {
    setNodes((prev) =>
      prev.map((n) => (n.id === nodeId ? { ...n, starred: !n.starred } : n))
    );
  };

  // Pin / Unpin folder helpers
  const pinnedFolders = useMemo<PinnedFolder[]>(
    () => settings.pinnedFolders || [],
    [settings.pinnedFolders]
  );

  const pinnedFolderIds = useMemo(
    () => new Set(pinnedFolders.map((p) => p.id)),
    [pinnedFolders]
  );

  const handleTogglePinFolder = (node: FileNode) => {
    if (node.kind !== 'folder') return;
    setSettings((prev) => {
      const current = prev.pinnedFolders || [];
      const exists = current.some((p) => p.id === node.id);
      if (exists) {
        showToast(`Unpinned "${node.name}"`);
        return { ...prev, pinnedFolders: current.filter((p) => p.id !== node.id) };
      }
      showToast(`Pinned "${node.name}" to sidebar`);
      return {
        ...prev,
        pinnedFolders: [
          ...current,
          {
            id: node.id,
            name: node.name,
            nativePath: node.nativePath,
            volumeId: node.volumeId,
          },
        ],
      };
    });
  };

  const handleUnpinFolder = (pinId: string) => {
    setSettings((prev) => {
      const current = prev.pinnedFolders || [];
      const target = current.find((p) => p.id === pinId);
      if (target) showToast(`Unpinned "${target.name}"`);
      return { ...prev, pinnedFolders: current.filter((p) => p.id !== pinId) };
    });
  };

  const handleOpenPinnedFolder = (pin: PinnedFolder) => {
    if (isNativeMode && pin.nativePath) {
      const existing = nodesById[pin.id];
      if (!existing) {
        const parentPath = pin.nativePath.slice(0, pin.nativePath.lastIndexOf('/'));
        const now = Date.now();
        setNodes((prev) =>
          prev.some((n) => n.id === pin.id)
            ? prev
            : [
                ...prev,
                {
                  id: pin.id,
                  name: pin.name,
                  kind: 'folder',
                  parentId: parentPath ? nativeNodeId(parentPath) : primaryRootId,
                  volumeId: pin.volumeId,
                  size: 0,
                  mimeType: 'inode/directory',
                  createdAt: now,
                  modifiedAt: now,
                  nativePath: pin.nativePath,
                },
              ]
        );
      }
      loadNativeFolder(pin.nativePath, pin.volumeId, true);
      pushPaneHistory('primary', pin.id);
      setActiveExtraTabId(null);
      setActiveSection(pin.volumeId === 'sdcard' ? 'sdcard' : 'internal');
      setSelectedIds(new Set());
      setSearchQuery('');
      setActivePane('primary');
      return;
    }
    if (nodesById[pin.id] && !nodesById[pin.id].trashed) {
      navigateToFolder(pin.id, 'primary');
    } else {
      showToast(`Folder "${pin.name}" is no longer available`);
    }
  };

  // Share selected file(s) via native Android share sheet or Web Share API
  const handleShareNodes = async (ids: string[]) => {
    const selected = ids.map((id) => nodesById[id]).filter(Boolean);
    if (selected.length === 0) return;

    const files = selected.filter((n) => n.kind === 'file');
    if (files.length === 0) {
      showToast('Select files to share (or zip a folder first)');
      return;
    }

    if (isNativeMode) {
      const paths = files.map((f) => f.nativePath).filter((p): p is string => Boolean(p));
      if (paths.length === 0) {
        showToast('No shareable files found');
        return;
      }
      const res = shareNativeFiles(paths);
      if (!res.ok) {
        showToast(res.error || 'Could not share file(s)');
      }
      return;
    }

    // Web Share API / download fallback
    try {
      const webFiles: File[] = [];
      for (const f of files) {
        let blob: Blob | null = null;
        if (f.hasBlob) {
          blob = (await getBlob(f.id)) || null;
        } else if (typeof f.textContent === 'string') {
          blob = new Blob([f.textContent], { type: f.mimeType || 'text/plain' });
        } else if (f.previewUrl) {
          const resp = await fetch(f.previewUrl);
          if (resp.ok) blob = await resp.blob();
        } else if (f.isSample && isPdfFile(f)) {
          blob = generateSampleManualPdfBlob();
        } else {
          blob = new Blob([`FS File Manager sample file: ${f.name}\n`], {
            type: 'text/plain',
          });
        }
        if (blob) {
          webFiles.push(new File([blob], f.name, { type: f.mimeType || blob.type || 'application/octet-stream' }));
        }
      }
      if (webFiles.length === 0) {
        showToast('Could not prepare file(s) to share');
        return;
      }
      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function' &&
        (!navigator.canShare || navigator.canShare({ files: webFiles }))
      ) {
        await navigator.share({ files: webFiles });
      } else if (webFiles.length === 1) {
        triggerDownload(webFiles[0], webFiles[0].name);
        showToast(`Downloaded "${webFiles[0].name}" (sharing unsupported here)`);
      } else {
        showToast('Sharing multiple files is supported in the Android app');
      }
    } catch (err) {
      if ((err as { name?: string })?.name !== 'AbortError') {
        showToast('Could not share selected file(s)');
      }
    }
  };

  // Compress to .zip
  const handleCompress = async (ids: string[]) => {
    if (ids.length === 0) return;
    try {
      const first = nodesById[ids[0]];
      const parentId = first?.parentId || activeTargetFolderId;
      const volumeId = nodesById[parentId]?.volumeId || 'internal';
      const baseName =
        ids.length === 1 && first ? first.name.replace(/\.[^.]+$/, '') : 'Archive';
      const existingNames = new Set(
        nodes.filter((n) => !n.trashed && n.parentId === parentId).map((n) => n.name)
      );
      const zipName = resolveUniqueName(`${baseName}.zip`, existingNames, false);

      showToast(`Compressing ${ids.length} ${ids.length === 1 ? 'item' : 'items'}…`);
      const { blob, size } = await createZipFromNodes(ids, nodes);
      const id = createNodeId('zip');
      await putBlob(id, blob);

      const now = Date.now();
      const newZip: FileNode = {
        id,
        name: zipName,
        kind: 'file',
        parentId,
        volumeId,
        size,
        mimeType: 'application/zip',
        category: 'archives',
        createdAt: now,
        modifiedAt: now,
        hasBlob: true,
      };
      setNodes((prev) => [...prev, newZip]);
      setSelectedIds(new Set([id]));
      showToast(`Created "${zipName}"`);
    } catch {
      showToast('Failed to compress selected items');
    }
  };

  // Extract .zip
  const handleExtractZip = async (node: FileNode) => {
    let blob: Blob | null = null;
    if (isNativeMode && node.nativePath) {
      const res = readNativeFileBlob(node.nativePath, 'application/zip');
      if (!res.ok || !res.blob) {
        showToast(res.error || 'Could not read archive');
        return;
      }
      blob = res.blob;
    } else if (node.hasBlob) {
      blob = (await getBlob(node.id)) || null;
    } else {
      showToast('Sample archive cannot be extracted. Upload or compress a real .zip file.');
      return;
    }
    if (!blob) return;

    try {
      const parentId = node.parentId || primaryRootId;
      const folderName = node.name.replace(/\.[^.]+$/, '') || 'Extracted';
      const siblings = new Set(
        nodes.filter((n) => !n.trashed && n.parentId === parentId).map((n) => n.name)
      );
      const extractFolderName = resolveUniqueName(folderName, siblings, true);

      if (isNativeMode && nodesById[parentId]?.nativePath) {
        const parentPath = nodesById[parentId].nativePath!;
        const mkRes = createNativeFolder(parentPath, extractFolderName);
        if (!mkRes.ok || !mkRes.path) {
          showToast(mkRes.error || 'Could not create extract folder');
          return;
        }
        const tempRootId = createNodeId('dir');
        const { nodes: extractedNodes, blobs } = await extractZipBlob(
          blob,
          tempRootId,
          node.volumeId
        );
        const blobMap = new Map(blobs.map((b) => [b.id, b.blob]));
        const folderPathMap = new Map<string, string>([[tempRootId, mkRes.path]]);
        for (const item of extractedNodes) {
          if (item.kind === 'folder' && item.parentId) {
            const pPath = folderPathMap.get(item.parentId) || mkRes.path;
            const sub = createNativeFolder(pPath, item.name);
            if (sub.ok && sub.path) folderPathMap.set(item.id, sub.path);
          }
        }
        for (const item of extractedNodes) {
          if (item.kind === 'file' && item.parentId) {
            const fileBlob = blobMap.get(item.id);
            const pPath = folderPathMap.get(item.parentId) || mkRes.path;
            if (fileBlob) await writeNativeFileBlob(pPath, item.name, fileBlob);
          }
        }
        loadNativeFolder(parentPath, node.volumeId);
        showToast(`Extracted to "${extractFolderName}"`);
        return;
      }

      const extractFolderId = createNodeId('dir');
      const now = Date.now();

      const { nodes: extractedNodes, blobs } = await extractZipBlob(
        blob,
        extractFolderId,
        node.volumeId
      );
      for (const b of blobs) await putBlob(b.id, b.blob);

      const wrapper: FileNode = {
        id: extractFolderId,
        name: extractFolderName,
        kind: 'folder',
        parentId,
        volumeId: node.volumeId,
        size: 0,
        mimeType: 'inode/directory',
        createdAt: now,
        modifiedAt: now,
      };
      setNodes((prev) => [...prev, wrapper, ...extractedNodes]);
      showToast(`Extracted to "${extractFolderName}"`);
    } catch {
      showToast('Could not extract this archive');
    }
  };

  // Move items to Recycle Bin (30-day retention) on web or native Android
  const executeMoveToRecycleBin = (safeIds: string[], extraNodes?: FileNode[]) => {
    const extraMap = new Map<string, FileNode>();
    if (extraNodes) {
      for (const n of extraNodes) extraMap.set(n.id, n);
    }
    const getNode = (id: string) => nodesById[id] || extraMap.get(id);

    if (isNativeMode) {
      let moved = 0;
      const parentsToRefresh = new Set<string>();
      for (const id of safeIds) {
        const target = getNode(id);
        if (!target?.nativePath) continue;
        const res = moveNativeToRecycleBin(target.nativePath);
        if (res.ok) {
          moved++;
          const parentPath = target.parentId
            ? getNode(target.parentId)?.nativePath
            : target.nativePath.includes('/')
              ? target.nativePath.slice(0, target.nativePath.lastIndexOf('/'))
              : undefined;
          if (parentPath) parentsToRefresh.add(parentPath);
        } else if (res.error) {
          showToast(res.error);
        }
      }
      for (const p of parentsToRefresh) loadNativeFolder(p, 'internal');
      loadNativeRecycleBinItems();
      setSelectedIds(new Set());
      if (moved > 0) {
        setAnalyzerRefreshTick((t) => t + 1);
        showToast(
          `Moved ${moved} ${moved === 1 ? 'item' : 'items'} to Recycle Bin (kept 30 days)`
        );
      }
      return;
    }

    const subtree = collectSubtreeIds(safeIds);
    const now = Date.now();
    setNodes((prev) =>
      prev.map((n) => {
        if (!subtree.has(n.id)) return n;
        return {
          ...n,
          trashed: true,
          trashedAt: now,
          originalParentId: safeIds.includes(n.id) ? n.parentId : n.originalParentId ?? n.parentId,
        };
      })
    );
    setSelectedIds(new Set());
    setAnalyzerRefreshTick((t) => t + 1);
    showToast(
      `Moved ${safeIds.length} ${safeIds.length === 1 ? 'item' : 'items'} to Recycle Bin (kept 30 days)`
    );
  };

  // Delete action always opens confirm popup with "Move to Recycle Bin (keep for 30 days)" checkbox
  const handleTrashNodes = (ids: string[], extraNodes?: FileNode[]) => {
    const extraMap = new Map<string, FileNode>();
    if (extraNodes) {
      for (const n of extraNodes) extraMap.set(n.id, n);
    }
    const safeIds = ids.filter((id) => (nodesById[id] || extraMap.get(id))?.parentId !== null);
    if (safeIds.length === 0) return;
    setRecycleChecked(true);
    setConfirmModal({
      open: true,
      title: `Delete ${safeIds.length} ${safeIds.length === 1 ? 'item' : 'items'}?`,
      description: 'Choose whether to move selected items to the Recycle Bin or delete them permanently.',
      confirmLabel: 'Delete Permanently',
      showRecycleCheckbox: true,
      action: (moveToRecycle) => {
        if (moveToRecycle) executeMoveToRecycleBin(safeIds, extraNodes);
        else executePermanentDelete(safeIds, extraNodes);
      },
    });
  };

  // Restore from Recycle Bin
  const handleRestoreNodes = (ids: string[]) => {
    if (isNativeMode) {
      let restored = 0;
      for (const id of ids) {
        const target = nodesById[id];
        if (!target?.recycleBinId) continue;
        const res = restoreNativeRecycleBinItem(target.recycleBinId);
        if (res.ok) restored++;
        else if (res.error) showToast(res.error);
      }
      loadNativeRecycleBinItems();
      setSelectedIds(new Set());
      if (restored > 0) showToast(`Restored ${restored} ${restored === 1 ? 'item' : 'items'}`);
      return;
    }

    const subtree = collectSubtreeIds(ids);
    setNodes((prev) =>
      prev.map((n) => {
        if (!subtree.has(n.id)) return n;
        const origParent = n.originalParentId || n.parentId;
        const parentExists = prev.some((p) => p.id === origParent && !p.trashed);
        return {
          ...n,
          trashed: false,
          trashedAt: undefined,
          parentId: ids.includes(n.id)
            ? parentExists
              ? origParent
              : n.volumeId === 'sdcard'
                ? 'root-sdcard'
                : 'root-internal'
            : n.parentId,
        };
      })
    );
    setSelectedIds(new Set());
    showToast(`Restored ${ids.length} ${ids.length === 1 ? 'item' : 'items'}`);
  };

  // Permanent delete
  const executePermanentDelete = async (ids: string[], extraNodes?: FileNode[]) => {
    const extraMap = new Map<string, FileNode>();
    if (extraNodes) {
      for (const n of extraNodes) extraMap.set(n.id, n);
    }
    const getNode = (id: string) => nodesById[id] || extraMap.get(id);

    if (isNativeMode) {
      let deletedCount = 0;
      let binChanged = false;
      const parentsToRefresh = new Set<string>();
      for (const id of ids) {
        const target = getNode(id);
        if (!target) continue;
        if (target.recycleBinId) {
          const res = deleteNativeRecycleBinItem(target.recycleBinId);
          if (res.ok) {
            deletedCount++;
            binChanged = true;
          } else if (res.error) {
            showToast(res.error);
          }
          continue;
        }
        if (!target.nativePath) continue;
        const res = deleteNativeItem(target.nativePath);
        if (res.ok) {
          deletedCount++;
          const parentPath = target.parentId
            ? getNode(target.parentId)?.nativePath
            : target.nativePath.includes('/')
              ? target.nativePath.slice(0, target.nativePath.lastIndexOf('/'))
              : undefined;
          if (parentPath) parentsToRefresh.add(parentPath);
        } else if (res.error) {
          showToast(res.error);
        }
      }
      for (const p of parentsToRefresh) {
        loadNativeFolder(p, 'internal');
      }
      if (binChanged) loadNativeRecycleBinItems();
      setSelectedIds(new Set());
      if (deletedCount > 0) {
        setAnalyzerRefreshTick((t) => t + 1);
        showToast(`Deleted ${deletedCount} ${deletedCount === 1 ? 'item' : 'items'} permanently`);
      }
      return;
    }

    const subtree = collectSubtreeIds(ids);
    for (const id of subtree) {
      if (getNode(id)?.hasBlob) await deleteBlob(id);
    }
    setNodes((prev) => prev.filter((n) => !subtree.has(n.id)));
    setSelectedIds(new Set());
    setAnalyzerRefreshTick((t) => t + 1);
    showToast('Deleted permanently');
  };

  const requestPermanentDelete = (ids: string[]) => {
    setConfirmModal({
      open: true,
      title: `Delete ${ids.length} ${ids.length === 1 ? 'item' : 'items'} permanently?`,
      description: 'This action cannot be undone and will remove the files from storage.',
      confirmLabel: 'Delete Permanently',
      showRecycleCheckbox: false,
      action: () => executePermanentDelete(ids),
    });
  };

  const requestEmptyTrash = () => {
    const trashedIds = nodes.filter((n) => n.trashed).map((n) => n.id);
    if (trashedIds.length === 0) return;
    setConfirmModal({
      open: true,
      title: 'Empty Recycle Bin?',
      description: `All ${trashedIds.length} items in the Recycle Bin will be permanently deleted.`,
      confirmLabel: 'Empty Bin',
      showRecycleCheckbox: false,
      action: () => {
        if (isNativeMode) {
          emptyNativeRecycleBin();
          loadNativeRecycleBinItems();
          setSelectedIds(new Set());
          showToast('Recycle Bin emptied');
        } else {
          executePermanentDelete(trashedIds);
        }
      },
    });
  };

  // Open node (navigate folder, prompt APK install on Android, browse ZIP-like files as folders, or open preview)
  const handleOpenNode = (node: FileNode, visibleFiles: FileNode[], pane: 'primary' | 'secondary' = 'primary') => {
    if (node.kind === 'folder') {
      navigateToFolder(node.id, pane);
      return;
    }
    const ext = getExtension(node.name);
    if (ext === 'apk') {
      setApkPrompt({ node });
      return;
    }
    // Route FolioPressStudio (.fps) books directly to the dedicated reader BEFORE generic ZIP handling
    if (isFpsFile(node)) {
      setPreviewState({
        nodeId: node.id,
        galleryIds: visibleFiles.map((f) => f.id),
      });
      return;
    }
    // Dedicated rich readers for Office/PDF stay in PreviewModal
    const isRichDoc = ['pdf', 'docx', 'xlsx', 'xls', 'ods', 'pptx'].includes(ext);
    if (
      !isRichDoc &&
      ext !== 'apk' &&
      (isAutoBrowsableZipExtension(node.name) ||
        node.isZipLike ||
        (node.nativePath && isNativeZipArchive(node.nativePath)))
    ) {
      setZipBrowserNode(node);
      return;
    }
    setPreviewState({
      nodeId: node.id,
      galleryIds: visibleFiles.map((f) => f.id),
    });
  };

  // Refresh native storage volumes (free/used space, SD card mount state) and reload active folder(s)
  const refreshNativeRoots = useCallback(() => {
    if (!isNativeFsAvailable()) return;
    const roots = getNativeStorageRoots();
    if (roots.length === 0) return;
    setNativeVolumes(roots);
    setNodes((prev) => {
      const byId = new Map<string, FileNode>();
      for (const n of prev) byId.set(n.id, n);
      for (const r of roots) {
        const existing = byId.get(r.rootId);
        byId.set(
          r.rootId,
          existing
            ? { ...existing, name: r.label, nativePath: r.rootPath, volumeId: r.id }
            : {
                id: r.rootId,
                name: r.label,
                kind: 'folder',
                parentId: null,
                volumeId: r.id,
                size: 0,
                mimeType: 'inode/directory',
                createdAt: Date.now(),
                modifiedAt: Date.now(),
                nativePath: r.rootPath,
              }
        );
      }
      return Array.from(byId.values());
    });
    for (const r of roots) {
      loadNativeFolder(r.rootPath, r.id);
    }
  }, [loadNativeFolder]);

  const handleRefreshPane = useCallback(
    (pane: 'primary' | 'secondary' = 'primary') => {
      if (!isNativeMode) return;
      refreshNativeRoots();
      if (pane === 'secondary') {
        const secNode = nodesById[secondaryFolderId];
        if (secNode?.nativePath) {
          loadNativeFolder(secNode.nativePath, secNode.volumeId, true);
        }
        return;
      }
      const ctx = getSectionContext(activeSection, primaryFolderId, nodesById, nativeInternalRootPath);
      if (ctx.mode === 'trash') {
        loadNativeRecycleBinItems();
        return;
      }
      if (ctx.mode === 'downloads' && nativeInternalRootPath) {
        const dlPath = `${nativeInternalRootPath}/Download`;
        loadNativeFolder(dlPath, 'internal', true);
        return;
      }
      if (ctx.mode === 'folder' && ctx.folderId) {
        const curNode = nodesById[ctx.folderId];
        if (curNode?.nativePath) {
          loadNativeFolder(curNode.nativePath, curNode.volumeId, true);
        }
        return;
      }
      loadNativeRecycleBinItems();
    },
    [
      isNativeMode,
      refreshNativeRoots,
      nodesById,
      secondaryFolderId,
      activeSection,
      primaryFolderId,
      nativeInternalRootPath,
      loadNativeFolder,
      loadNativeRecycleBinItems,
    ]
  );

  const handleRefreshHome = useCallback(() => {
    if (!isNativeMode) return;
    refreshNativeRoots();
    loadNativeRecycleBinItems();
  }, [isNativeMode, refreshNativeRoots, loadNativeRecycleBinItems]);

  const handleRefreshApps = useCallback(async () => {
    if (isNativeMode) {
      refreshNativeRoots();
    }
    if (appsRefreshRef.current) {
      await appsRefreshRef.current();
    }
  }, [isNativeMode, refreshNativeRoots]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const inInput =
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable;
      if (inInput || previewState || renameNode || createModal.open || pickerModal.open) return;

      if (e.key === 'Escape') {
        setSelectedIds(new Set());
      } else if (e.key === 'F2' && selectedIds.size === 1) {
        const id = Array.from(selectedIds)[0];
        if (nodesById[id]) setRenameNode(nodesById[id]);
      } else if (e.key === 'Delete' && selectedIds.size > 0) {
        const ids = Array.from(selectedIds);
        if (activeSection === 'trash') requestPermanentDelete(ids);
        else handleTrashNodes(ids);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedIds, previewState, renameNode, createModal.open, pickerModal.open, activeSection, nodesById]);

  // Native Android Back button integration (called from MainActivity.java OnBackPressedCallback)
  const backHandlerRef = useRef<() => boolean>(() => false);
  backHandlerRef.current = () => {
    if (permissionOpen) {
      setPermissionOpen(false);
      return true;
    }
    if (zipBrowserNode) {
      if (zipBackRef.current) return zipBackRef.current();
      setNativeImmersiveFullscreen(false);
      setZipBrowserNode(null);
      return true;
    }
    if (previewState) {
      if (previewBackRef.current) return previewBackRef.current();
      setNativeImmersiveFullscreen(false);
      setPreviewState(null);
      return true;
    }
    if (apkPrompt) {
      setApkPrompt(null);
      return true;
    }
    if (clipboardOpen) {
      setClipboardOpen(false);
      return true;
    }
    if (folderAnalyzerOpen) {
      setFolderAnalyzerOpen(false);
      return true;
    }
    if (propertiesNodeId) {
      setPropertiesNodeId(null);
      return true;
    }
    if (renameNode) {
      setRenameNode(null);
      return true;
    }
    if (createModal.open) {
      setCreateModal((prev) => ({ ...prev, open: false }));
      return true;
    }
    if (pickerModal.open) {
      setPickerModal((prev) => ({ ...prev, open: false }));
      return true;
    }
    if (confirmModal.open) {
      setConfirmModal((prev) => ({ ...prev, open: false }));
      return true;
    }
    if (viewOptionsOpen) {
      setViewOptionsOpen(false);
      return true;
    }
    if (mobileMenuOpen) {
      setMobileMenuOpen(false);
      return true;
    }
    if (selectedIds.size > 0) {
      setSelectedIds(new Set());
      return true;
    }
    if (searchQuery.trim() || searchExpanded) {
      setSearchQuery('');
      setSearchExpanded(false);
      return true;
    }
    if (activeSection === 'internal' || activeSection === 'sdcard' || activeSection === 'downloads') {
      const isSecondary = activePane === 'secondary' && settings.dualPane;
      const history = isSecondary ? secondaryHistory : effectivePrimaryHistory;
      if (history.index > 0) {
        if (isSecondary) {
          setSecondaryHistory((p) => ({ ...p, index: Math.max(0, p.index - 1) }));
        } else {
          updatePrimaryHistory((p) => ({ ...p, index: Math.max(0, p.index - 1) }));
        }
        return true;
      }
      if (!isSecondary && activeExtraTabId) {
        handleCloseExtraTab(activeExtraTabId);
        return true;
      }
      const curId = history.stack[history.index];
      const curNode = curId ? nodesById[curId] : null;
      if (curNode?.parentId && nodesById[curNode.parentId]) {
        navigateToFolder(curNode.parentId, isSecondary ? 'secondary' : 'primary');
        return true;
      }
      setActiveExtraTabId(null);
      setActiveSection('home');
      return true;
    }
    if (activeSection !== 'home') {
      setActiveSection('home');
      return true;
    }
    return false;
  };

  useEffect(() => {
    window.__fsHandleBack = () => backHandlerRef.current();
    return () => {
      delete window.__fsHandleBack;
    };
  }, []);

  const cutIdSet = useMemo(
    () => new Set(clipboard?.mode === 'cut' ? clipboard.nodeIds : []),
    [clipboard]
  );

  const previewNode = previewState ? nodesById[previewState.nodeId] || null : null;
  const previewGallery = previewState
    ? previewState.galleryIds.map((id) => nodesById[id]).filter(Boolean)
    : [];

  const isExplorerView = !['home', 'analyzer', 'apps', 'tools'].includes(activeSection);
  const apkNodes = useMemo(
    () =>
      nodes.filter(
        (n) =>
          !n.trashed &&
          n.kind === 'file' &&
          (n.category === 'apks' || getExtension(n.name) === 'apk')
      ),
    [nodes]
  );

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-[#F4F6F9] dark:bg-[#0E1117] text-slate-900 dark:text-slate-100">
      {/* Hidden local folder picker */}
      <input
        ref={folderInputRef}
        type="file"
        multiple
        webkitdirectory=""
        className="hidden"
        onChange={handleFolderInputChange}
      />

      {/* Left Sidebar */}
      <Sidebar
        activeSection={activeSection}
        onSelectSection={handleSelectSection}
        volumes={activeVolumes}
        volumeUsedBytes={volumeUsedBytes}
        counts={sidebarCounts}
        theme={settings.theme}
        onToggleTheme={() =>
          setSettings((prev) => ({ ...prev, theme: prev.theme === 'dark' ? 'light' : 'dark' }))
        }
        showHidden={settings.showHidden}
        onToggleShowHidden={() =>
          setSettings((prev) => ({ ...prev, showHidden: !prev.showHidden }))
        }
        pinnedFolders={pinnedFolders}
        onOpenPinnedFolder={handleOpenPinnedFolder}
        onUnpinFolder={handleUnpinFolder}
        clipboardCount={clipboardHistory.length}
        onOpenClipboard={() => setClipboardOpen(true)}
        onOpenLocalFolder={handleOpenLocalFolder}
        onOpenPermissions={() => setPermissionOpen(true)}
        permissionStatus={permissionStatus}
        isOpenMobile={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      {/* Main Workspace */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Compact Single-Row Blue Top Bar with Icon-Only Tabs + Slide-Left Clipboard Gesture */}
        <header
          className={`bg-[#1D6FD8] dark:bg-[#132238] text-white shrink-0 pt-safe select-none ${
            activeSection === 'home' ? '' : 'shadow-xs'
          }`}
          onTouchStart={(e) => {
            if (e.touches.length === 1) {
              topSwipeRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
            }
          }}
          onTouchEnd={(e) => {
            if (!topSwipeRef.current || e.changedTouches.length === 0) return;
            const dx = e.changedTouches[0].clientX - topSwipeRef.current.x;
            const dy = e.changedTouches[0].clientY - topSwipeRef.current.y;
            topSwipeRef.current = null;
            if (dx < -45 && Math.abs(dx) > Math.abs(dy) * 1.2 && !draggingIdsRef.current) {
              setClipboardOpen(true);
            }
          }}
          onMouseDown={(e) => {
            if (e.button === 0 && (e.target as HTMLElement).tagName !== 'INPUT') {
              topSwipeRef.current = { x: e.clientX, y: e.clientY };
            }
          }}
          onMouseUp={(e) => {
            if (!topSwipeRef.current) return;
            const dx = e.clientX - topSwipeRef.current.x;
            const dy = e.clientY - topSwipeRef.current.y;
            topSwipeRef.current = null;
            if (dx < -55 && Math.abs(dx) > Math.abs(dy) * 1.2 && !draggingIdsRef.current) {
              setClipboardOpen(true);
            }
          }}
          onMouseLeave={() => {
            topSwipeRef.current = null;
          }}
        >
          <div className="h-14 px-2 sm:px-4 flex items-center justify-between gap-1.5">
            {/* Left zone: Menu button + Compact selection badge (when selecting) + Tabs always visible */}
            <div
              ref={tabsScrollRef}
              onDragOver={(e) => {
                if (e.dataTransfer.types.includes('application/x-exfm-nodes')) {
                  e.preventDefault();
                  updateTabBarAutoScroll(e.clientX, e.clientY);
                }
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                  stopTabBarAutoScroll();
                }
              }}
              onDrop={() => stopTabBarAutoScroll()}
              className="flex items-center gap-1 min-w-0 flex-1 overflow-x-auto explorer-scroll"
            >
              <button
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open navigation menu"
                className="lg:hidden p-2 rounded-full text-white/90 hover:bg-white/15 shrink-0"
              >
                <Menu className="w-5 h-5" />
              </button>

              {selectedIds.size > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  title="Clear selection"
                  aria-label={`Clear ${selectedIds.size} selected`}
                  className="h-8 pl-2 pr-2.5 mr-0.5 rounded-full bg-white/25 hover:bg-white/35 text-white flex items-center gap-1 shrink-0 transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                  <span className="text-[12px] font-semibold leading-none tabular-nums">
                    {selectedIds.size}
                  </span>
                </button>
              )}

              <nav
                aria-label="Workspace tabs"
                className="flex items-center gap-1 min-w-0"
              >
                {(
                  [
                    { id: 'home', label: 'Home', Icon: Home, droppable: false },
                    { id: 'internal', label: 'Internal', Icon: HardDrive, droppable: true },
                    ...(hasSdCard
                      ? [{ id: 'sdcard' as NavSection, label: 'SD Card', Icon: MemoryStick, droppable: true }]
                      : []),
                    { id: 'tools', label: 'Tools', Icon: Wrench, droppable: true },
                  ] as Array<{
                    id: NavSection;
                    label: string;
                    Icon: React.ComponentType<{ className?: string }>;
                    droppable: boolean;
                  }>
                ).map((tab) => {
                  const tabKey = `base:${tab.id}`;
                  const isActive = !activeExtraTabId && activeSection === tab.id;
                  const isDragHover = tab.droppable && dragHoverTabKey === tabKey;
                  const showLabel = isActive || isDragHover;
                  const Icon = tab.Icon;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      data-tab-drop-key={tab.droppable ? tabKey : undefined}
                      onClick={() => handleSelectSection(tab.id)}
                      onDragOver={tab.droppable ? (e) => handleHeaderTabDragOver(tabKey, e) : undefined}
                      onDragLeave={tab.droppable ? (e) => handleHeaderTabDragLeave(tabKey, e) : undefined}
                      onDrop={tab.droppable ? (e) => handleHeaderTabDrop(tabKey, e) : undefined}
                      title={tab.label}
                      aria-label={tab.label}
                      className={`relative overflow-hidden h-9 rounded-full flex items-center gap-1.5 shrink-0 transition-all duration-200 whitespace-nowrap ${
                        isDragHover
                          ? 'px-3 bg-white/35 ring-2 ring-white text-white font-semibold scale-[1.03]'
                          : showLabel
                            ? 'px-3 bg-white/20 text-white font-semibold'
                            : 'w-9 justify-center text-white/75 hover:text-white hover:bg-white/10'
                      }`}
                    >
                      <Icon className="w-[18px] h-[18px] shrink-0 pointer-events-none" />
                      {showLabel && (
                        <span className="text-[13px] leading-none pointer-events-none">
                          {tab.label}
                        </span>
                      )}
                      {isDragHover && !isActive && (
                        <span
                          key={tabKey}
                          aria-hidden="true"
                          className="absolute bottom-0 left-0 right-0 h-[3px] bg-white tab-hover-progress pointer-events-none"
                        />
                      )}
                    </button>
                  );
                })}

                {/* Dynamic folder storage tabs opened from Internal Storage or SD Card */}
                {extraStorageTabs.map((tab) => {
                  const tabKey = `extra:${tab.id}`;
                  const isActive = activeExtraTabId === tab.id;
                  const isDragHover = dragHoverTabKey === tabKey;
                  const folderId = tab.history.stack[tab.history.index];
                  const folderLabel = nodesById[folderId]?.name || 'Folder';
                  return isActive ? (
                    <div
                      key={tab.id}
                      data-tab-drop-key={tabKey}
                      onDragOver={(e) => handleHeaderTabDragOver(tabKey, e)}
                      onDragLeave={(e) => handleHeaderTabDragLeave(tabKey, e)}
                      onDrop={(e) => handleHeaderTabDrop(tabKey, e)}
                      className={`h-9 pl-3 pr-1.5 rounded-full text-white font-semibold flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-all ${
                        isDragHover ? 'bg-white/35 ring-2 ring-white scale-[1.03]' : 'bg-white/20'
                      }`}
                    >
                      <Folder className="w-[17px] h-[17px] shrink-0 pointer-events-none" />
                      <span className="text-[13px] leading-none max-w-[96px] sm:max-w-[150px] truncate pointer-events-none">
                        {folderLabel}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCloseExtraTab(tab.id)}
                        aria-label={`Close ${folderLabel} tab`}
                        className="p-0.5 rounded-full hover:bg-white/20 text-white/85 hover:text-white"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <button
                      key={tab.id}
                      type="button"
                      data-tab-drop-key={tabKey}
                      onClick={() => handleActivateExtraTab(tab.id)}
                      onDragOver={(e) => handleHeaderTabDragOver(tabKey, e)}
                      onDragLeave={(e) => handleHeaderTabDragLeave(tabKey, e)}
                      onDrop={(e) => handleHeaderTabDrop(tabKey, e)}
                      title={folderLabel}
                      aria-label={folderLabel}
                      className={`relative overflow-hidden h-9 rounded-full flex items-center justify-center shrink-0 transition-all duration-200 whitespace-nowrap ${
                        isDragHover
                          ? 'px-3 gap-1.5 bg-white/35 ring-2 ring-white text-white font-semibold scale-[1.03]'
                          : 'w-9 text-white/75 hover:text-white hover:bg-white/10'
                      }`}
                    >
                      <Folder className="w-[18px] h-[18px] shrink-0 pointer-events-none" />
                      {isDragHover && (
                        <span className="text-[13px] leading-none max-w-[96px] sm:max-w-[140px] truncate pointer-events-none">
                          {folderLabel}
                        </span>
                      )}
                      {isDragHover && (
                        <span
                          key={tabKey}
                          aria-hidden="true"
                          className="absolute bottom-0 left-0 right-0 h-[3px] bg-white tab-hover-progress pointer-events-none"
                        />
                      )}
                    </button>
                  );
                })}

                  {!['home', 'internal', 'sdcard', 'tools'].includes(activeSection) && !activeExtraTabId && (() => {
                    const extraMeta: Record<string, { label: string; Icon: React.ComponentType<{ className?: string }> }> = {
                      apps: { label: 'Apps', Icon: AppWindow },
                      tools: { label: 'Tools', Icon: Wrench },
                      retro: { label: 'Retro Games', Icon: Gamepad2 },
                      analyzer: { label: 'Analyse', Icon: PieChart },
                      images: { label: 'Images', Icon: ImageIcon },
                      audio: { label: 'Audio', Icon: Music },
                      videos: { label: 'Video', Icon: Film },
                      documents: { label: 'Docs', Icon: FileText },
                      archives: { label: 'Archive', Icon: Archive },
                      apks: { label: 'APKs', Icon: Package },
                      downloads: { label: 'Downloads', Icon: FolderDown },
                      recent: { label: 'Recent', Icon: Clock },
                      favorites: { label: 'Starred', Icon: Star },
                      trash: { label: 'Bin', Icon: Trash2 },
                    };
                    const meta = extraMeta[activeSection] || {
                      label: getSectionContext(activeSection, primaryFolderId, nodesById).title,
                      Icon: HardDrive,
                    };
                    const ExtraIcon = meta.Icon;
                    return (
                      <div className="h-9 pl-3 pr-1.5 rounded-full bg-white/20 text-white font-semibold flex items-center gap-1.5 shrink-0 whitespace-nowrap">
                        <ExtraIcon className="w-[17px] h-[17px] shrink-0" />
                        <span className="text-[13px] leading-none max-w-[100px] sm:max-w-[160px] truncate">
                          {meta.label}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleSelectSection('home')}
                          aria-label="Close tab"
                          className="p-0.5 rounded-full hover:bg-white/20 text-white/85 hover:text-white"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })()}
                </nav>
            </div>

            {/* Right zone: Search, New, View Options, Dual Pane (no Clipboard button — swipe left on header!) */}
            <div className="flex items-center gap-0.5 shrink-0">
              {searchExpanded || searchQuery ? (
                <div className="relative w-32 sm:w-52 md:w-60 min-w-0">
                  <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    autoFocus
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      if (
                        e.target.value.trim() &&
                        ['home', 'analyzer', 'apps', 'tools'].includes(activeSection)
                      ) {
                        setActiveSection('internal');
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setSearchQuery('');
                        setSearchExpanded(false);
                      }
                    }}
                    placeholder="Search…"
                    className="w-full h-8.5 pl-8 pr-7 rounded-lg bg-white text-[13px] text-slate-900 placeholder:text-slate-400 focus:outline-none shadow-xs"
                  />
                  <button
                    onClick={() => {
                      setSearchQuery('');
                      setSearchExpanded(false);
                    }}
                    aria-label="Close search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setSearchExpanded(true)}
                  title="Search files"
                  aria-label="Search files"
                  className="p-2 rounded-full text-white/90 hover:bg-white/15 shrink-0"
                >
                  <Search className="w-[18px] h-[18px]" />
                </button>
              )}

              {isExplorerView && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setCreateModal({ open: true, mode: 'folder', parentId: activeTargetFolderId })
                    }
                    title="New Folder"
                    aria-label="New Folder"
                    className="inline-flex items-center gap-1 p-2 sm:px-2.5 sm:py-1.5 rounded-full text-white/95 hover:bg-white/15 shrink-0"
                  >
                    <FolderPlus className="w-[18px] h-[18px]" />
                    <span className="hidden sm:inline text-[12.5px] font-medium">New</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setViewOptionsOpen(true)}
                    title="View and sort options"
                    aria-label="View and sort options"
                    className="p-2 rounded-full text-white/90 hover:bg-white/15 shrink-0"
                  >
                    <SlidersHorizontal className="w-[18px] h-[18px]" />
                  </button>

                  <button
                    type="button"
                    onClick={handleToggleDualPane}
                    title="Toggle dual-pane split view"
                    className={`hidden md:flex p-2 rounded-full shrink-0 transition-colors ${
                      settings.dualPane
                        ? 'bg-white/25 text-white'
                        : 'text-white/90 hover:bg-white/15'
                    }`}
                  >
                    <Columns2 className="w-[18px] h-[18px]" />
                  </button>
                </>
              )}
            </div>
          </div>
        </header>

        {/* Main Viewport (swipe left/right to switch between Home, Internal, and SD Card tabs) */}
        <main
          className="flex-1 min-h-0 overflow-hidden relative flex flex-col"
          onTouchStart={(e) => {
            if (e.touches.length !== 1) {
              tabSwipeRef.current = null;
              return;
            }
            if (
              settings.dualPane ||
              selectedIds.size > 0 ||
              previewState ||
              zipBrowserNode ||
              folderAnalyzerOpen ||
              apkPrompt ||
              clipboardOpen ||
              createModal.open ||
              renameNode ||
              pickerModal.open ||
              confirmModal.open ||
              viewOptionsOpen ||
              mobileMenuOpen ||
              permissionOpen
            ) {
              tabSwipeRef.current = null;
              return;
            }
            if (!['home', 'internal', 'sdcard', 'tools'].includes(activeSection)) {
              tabSwipeRef.current = null;
              return;
            }
            const target = e.target as HTMLElement | null;
            if (
              target?.closest(
                'input, textarea, select, [data-no-tab-swipe], .overflow-x-auto, .explorer-scroll.overflow-x-auto'
              )
            ) {
              tabSwipeRef.current = null;
              return;
            }
            tabSwipeRef.current = {
              x: e.touches[0].clientX,
              y: e.touches[0].clientY,
              time: Date.now(),
              locked: null,
            };
          }}
          onTouchMove={(e) => {
            const start = tabSwipeRef.current;
            if (!start || e.touches.length !== 1) return;
            if (document.querySelector('.drag-pop-active, .item-drag-source')) {
              tabSwipeRef.current = null;
              setSwipeLiveX(0);
              return;
            }
            const dx = e.touches[0].clientX - start.x;
            const dy = e.touches[0].clientY - start.y;
            if (!start.locked && (Math.abs(dx) > 12 || Math.abs(dy) > 12)) {
              start.locked = Math.abs(dx) > Math.abs(dy) * 1.3 ? 'x' : 'y';
            }
            if (start.locked === 'x') {
              const clamped = Math.max(-72, Math.min(72, dx * 0.32));
              setSwipeLiveX(clamped);
            }
          }}
          onTouchEnd={(e) => {
            const start = tabSwipeRef.current;
            tabSwipeRef.current = null;
            setSwipeLiveX(0);
            if (!start || e.changedTouches.length === 0) return;
            // Skip if a file/folder drag gesture is active
            if (document.querySelector('.drag-pop-active, .item-drag-source')) return;
            const elapsed = Date.now() - start.time;
            if (elapsed > 600) return;
            const dx = e.changedTouches[0].clientX - start.x;
            const dy = e.changedTouches[0].clientY - start.y;
            if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.6) return;

            const orderedTabs: Array<{ kind: 'base'; id: NavSection } | { kind: 'extra'; id: string }> = [
              { kind: 'base', id: 'home' },
              { kind: 'base', id: 'internal' },
              ...(hasSdCard ? [{ kind: 'base' as const, id: 'sdcard' as NavSection }] : []),
              { kind: 'base', id: 'tools' },
              ...extraStorageTabs.map((t) => ({ kind: 'extra' as const, id: t.id })),
            ];
            const idx = activeExtraTabId
              ? orderedTabs.findIndex((t) => t.kind === 'extra' && t.id === activeExtraTabId)
              : orderedTabs.findIndex((t) => t.kind === 'base' && t.id === activeSection);
            if (idx === -1) return;

            const targetTab =
              dx < 0 && idx < orderedTabs.length - 1
                ? orderedTabs[idx + 1]
                : dx > 0 && idx > 0
                  ? orderedTabs[idx - 1]
                  : null;
            if (!targetTab) return;

            setTabAnimDir(dx < 0 ? 'right' : 'left');
            setTabAnimKey((k) => k + 1);
            if (targetTab.kind === 'extra') handleActivateExtraTab(targetTab.id);
            else handleSelectSection(targetTab.id);
          }}
          onTouchCancel={() => {
            tabSwipeRef.current = null;
            setSwipeLiveX(0);
          }}
        >
          {isNativeAndroid && !nativeHasPermission && (
            <div className="px-3 sm:px-4 py-2.5 bg-amber-50 dark:bg-amber-500/10 border-b border-amber-200 dark:border-amber-500/25 flex items-center justify-between gap-3 text-[12.5px] text-amber-900 dark:text-amber-200 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <span className="truncate">
                  Grant All Files Access to read your phone&apos;s real storage.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setPermissionOpen(true)}
                className="px-3 py-1 rounded-lg bg-[#1D6FD8] text-white text-[12px] font-semibold shrink-0 hover:bg-blue-700"
              >
                Grant Access
              </button>
            </div>
          )}

          <div
            key={tabAnimKey}
            className={`flex-1 min-h-0 flex flex-col ${
              tabAnimDir === 'right'
                ? 'tab-enter-from-right'
                : tabAnimDir === 'left'
                  ? 'tab-enter-from-left'
                  : tabAnimDir === 'fade'
                    ? 'tab-enter-fade'
                    : ''
            }`}
            style={{
              transform: swipeLiveX !== 0 ? `translateX(${swipeLiveX}px)` : undefined,
              transition: swipeLiveX === 0 ? 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
            }}
          >
          {activeSection === 'home' ? (
            <PullToRefresh
              onRefresh={handleRefreshHome}
              scrollClassName="flex-1 overflow-y-auto no-scrollbar"
            >
              <HomeDashboard
                volumes={activeVolumes}
                volumeStats={volumeStats}
                categoryStats={categoryStats}
                recentCount={recentFiles.length}
                adVisible={
                  activeSection === 'home' &&
                  splashPhase === 'done' &&
                  !previewState &&
                  !zipBrowserNode &&
                  !folderAnalyzerOpen &&
                  !apkPrompt &&
                  !clipboardOpen &&
                  !createModal.open &&
                  !renameNode &&
                  !pickerModal.open &&
                  !confirmModal.open &&
                  !viewOptionsOpen &&
                  !mobileMenuOpen &&
                  !permissionOpen &&
                  !propertiesNodeId
                }
                onNavigateSection={handleSelectSection}
                onOpenTool={(tool) => {
                  setActiveToolId(tool);
                  setActiveSection('tools');
                }}
                onOpenAnalyzer={(initialTab = 'all') => {
                  setAnalyzerInitialTab(initialTab);
                  setFolderAnalyzerOpen(true);
                }}
              />
            </PullToRefresh>
          ) : activeSection === 'analyzer' ? (
            <PullToRefresh
              onRefresh={handleRefreshHome}
              scrollClassName="flex-1 overflow-y-auto explorer-scroll"
            >
              <StorageAnalyzer
                nodes={nodes}
                nodesById={nodesById}
                onPreviewFile={(file) =>
                  setPreviewState({ nodeId: file.id, galleryIds: [file.id] })
                }
                onOpenFolder={(fid) => navigateToFolder(fid, 'primary')}
                onTrashNodes={handleTrashNodes}
              />
            </PullToRefresh>
          ) : activeSection === 'apps' ? (
            <PullToRefresh
              onRefresh={handleRefreshApps}
              scrollClassName="flex-1 overflow-y-auto explorer-scroll"
            >
              <AppsViewer
                apkNodes={apkNodes}
                onPreviewNode={(file) =>
                  setPreviewState({ nodeId: file.id, galleryIds: apkNodes.map((a) => a.id) })
                }
                onNotify={showToast}
                refreshRef={appsRefreshRef}
              />
            </PullToRefresh>
          ) : activeSection === 'tools' ? (
            <div className="flex-1 overflow-y-auto explorer-scroll">
              <ToolsHub
                initialTool={activeToolId}
                droppedFile={droppedToolFile}
                nodes={nodes}
                nodesById={nodesById}
                volumes={activeVolumes}
                onLoadFolder={handleLoadPickerFolder}
                onSaveConvertedFile={handleSaveConvertedFile}
                onOpenFolder={(fid) => navigateToFolder(fid, 'primary')}
                onDeleteNodes={handleTrashNodes}
                onNotify={showToast}
              />
            </div>
          ) : activeSection === 'retro' ? (
            <div className="flex-1 min-h-0 overflow-y-auto explorer-scroll">
              <RetroEmulator
                nodes={nodes}
                nodesById={nodesById}
                volumes={activeVolumes}
                onLoadFolder={handleLoadPickerFolder}
                onNotify={showToast}
              />
            </div>
          ) : (
            <div
              className={`flex-1 flex min-h-0 ${
                settings.dualPane ? 'p-2.5 gap-2.5 flex-col md:flex-row' : 'flex-col'
              }`}
            >
              <ExplorerPane
                paneId="primary"
                isActivePane={activePane === 'primary'}
                onFocusPane={() => setActivePane('primary')}
                context={getSectionContext(activeSection, primaryFolderId, nodesById, nativeInternalRootPath)}
                allNodes={nodes}
                nodesById={nodesById}
                loadedFolderIds={loadedFolderIds}
                viewMode={primaryPrefs.viewMode}
                itemSize={primaryPrefs.itemSize}
                sortKey={primaryPrefs.sortKey}
                sortDir={primaryPrefs.sortDir}
                showHidden={settings.showHidden}
                selectedIds={selectedIds}
                cutIds={cutIdSet}
                canGoBack={effectivePrimaryHistory.index > 0}
                canGoForward={effectivePrimaryHistory.index < effectivePrimaryHistory.stack.length - 1}
                onBack={() =>
                  updatePrimaryHistory((p) => ({ ...p, index: Math.max(0, p.index - 1) }))
                }
                onForward={() =>
                  updatePrimaryHistory((p) => ({
                    ...p,
                    index: Math.min(p.stack.length - 1, p.index + 1),
                  }))
                }
                onNavigateFolder={(fid) => navigateToFolder(fid, 'primary')}
                onSelectChange={setSelectedIds}
                onOpenNode={(n, vf) => handleOpenNode(n, vf, 'primary')}
                onToggleStar={handleToggleStar}
                onCopy={(ids) => {
                  pushToClipboard('copy', ids);
                  showToast(`Copied ${ids.length} item(s)`);
                }}
                onCut={(ids) => {
                  pushToClipboard('cut', ids);
                  showToast(`Cut ${ids.length} item(s)`);
                }}
                onMoveTo={(ids) => setPickerModal({ open: true, mode: 'move', ids })}
                onCopyTo={(ids) => setPickerModal({ open: true, mode: 'copy', ids })}
                onRename={(node) => setRenameNode(node)}
                onCompress={handleCompress}
                onExtract={handleExtractZip}
                onProperties={(node) => setPropertiesNodeId(node.id)}
                onTrash={handleTrashNodes}
                onRestore={handleRestoreNodes}
                onDeletePermanent={requestPermanentDelete}
                onEmptyTrash={requestEmptyTrash}
                onMoveDrop={moveNodesToFolder}
                onExternalFilesDrop={handleImportFiles}
                onTriggerNewFolder={(tid) =>
                  setCreateModal({ open: true, mode: 'folder', parentId: tid })
                }
                onSortChange={(k) => handleSortChange(k, primaryScopeKey)}
                onAnalyzeFolder={() => {
                  setActivePane('primary');
                  setAnalyzerInitialTab('all');
                  setFolderAnalyzerOpen(true);
                }}
                onOpenAsZip={(n) => setZipBrowserNode(n)}
                pinnedFolderIds={pinnedFolderIds}
                onTogglePinFolder={handleTogglePinFolder}
                onShare={handleShareNodes}
                onDragStateChange={(ids) => {
                  draggingIdsRef.current = ids;
                  if (!ids) {
                    handleTabDragHover(null);
                    stopTabBarAutoScroll();
                  }
                }}
                onTouchTabHover={handleTabDragHover}
                onTouchTabDrop={handleTabDrop}
                onTouchTabDragMove={updateTabBarAutoScroll}
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                compact={settings.dualPane}
                onRefresh={() => handleRefreshPane('primary')}
              />

              {settings.dualPane && (
                <ExplorerPane
                  paneId="secondary"
                  isActivePane={activePane === 'secondary'}
                  onFocusPane={() => setActivePane('secondary')}
                  context={{
                    mode: 'folder',
                    folderId: secondaryFolderId,
                    title: nodesById[secondaryFolderId]?.name || 'SD Card',
                  }}
                  allNodes={nodes}
                  nodesById={nodesById}
                  loadedFolderIds={loadedFolderIds}
                  viewMode={secondaryPrefs.viewMode}
                  itemSize={secondaryPrefs.itemSize}
                  sortKey={secondaryPrefs.sortKey}
                  sortDir={secondaryPrefs.sortDir}
                  showHidden={settings.showHidden}
                  selectedIds={selectedIds}
                  cutIds={cutIdSet}
                  canGoBack={secondaryHistory.index > 0}
                  canGoForward={secondaryHistory.index < secondaryHistory.stack.length - 1}
                  onBack={() =>
                    setSecondaryHistory((p) => ({ ...p, index: Math.max(0, p.index - 1) }))
                  }
                  onForward={() =>
                    setSecondaryHistory((p) => ({
                      ...p,
                      index: Math.min(p.stack.length - 1, p.index + 1),
                    }))
                  }
                  onNavigateFolder={(fid) => navigateToFolder(fid, 'secondary')}
                  onSelectChange={setSelectedIds}
                  onOpenNode={(n, vf) => handleOpenNode(n, vf, 'secondary')}
                  onToggleStar={handleToggleStar}
                  onCopy={(ids) => {
                    pushToClipboard('copy', ids);
                    showToast(`Copied ${ids.length} item(s)`);
                  }}
                  onCut={(ids) => {
                    pushToClipboard('cut', ids);
                    showToast(`Cut ${ids.length} item(s)`);
                  }}
                  onMoveTo={(ids) => setPickerModal({ open: true, mode: 'move', ids })}
                  onCopyTo={(ids) => setPickerModal({ open: true, mode: 'copy', ids })}
                  onRename={(node) => setRenameNode(node)}
                  onCompress={handleCompress}
                  onExtract={handleExtractZip}
                  onProperties={(node) => setPropertiesNodeId(node.id)}
                  onTrash={handleTrashNodes}
                  onRestore={handleRestoreNodes}
                  onDeletePermanent={requestPermanentDelete}
                  onEmptyTrash={requestEmptyTrash}
                  onMoveDrop={moveNodesToFolder}
                  onExternalFilesDrop={handleImportFiles}
                  onTriggerNewFolder={(tid) =>
                    setCreateModal({ open: true, mode: 'folder', parentId: tid })
                  }
                  onSortChange={(k) => handleSortChange(k, secondaryScopeKey)}
                  onAnalyzeFolder={() => {
                    setActivePane('secondary');
                    setAnalyzerInitialTab('all');
                    setFolderAnalyzerOpen(true);
                  }}
                  onOpenAsZip={(n) => setZipBrowserNode(n)}
                  pinnedFolderIds={pinnedFolderIds}
                  onTogglePinFolder={handleTogglePinFolder}
                  onShare={handleShareNodes}
                  onDragStateChange={(ids) => {
                    draggingIdsRef.current = ids;
                    if (!ids) {
                      handleTabDragHover(null);
                      stopTabBarAutoScroll();
                    }
                  }}
                  onTouchTabHover={handleTabDragHover}
                  onTouchTabDrop={handleTabDrop}
                  onTouchTabDragMove={updateTabBarAutoScroll}
                  searchQuery=""
                  compact
                  onClosePane={() => setSettings((prev) => ({ ...prev, dualPane: false }))}
                  onRefresh={() => handleRefreshPane('secondary')}
                />
              )}
            </div>
          )}
          </div>

          {/* Contextual Bottom Action Bar (shown ONLY during clipboard or selection) */}
          {(clipboard || selectedIds.size > 0) && (
            <footer className="min-h-[58px] pb-safe bg-white dark:bg-[#161B22] border-t border-slate-200 dark:border-slate-800 px-2 sm:px-4 pt-1.5 pb-[calc(6px+var(--safe-bottom))] flex items-center overflow-x-auto explorer-scroll justify-start sm:justify-center gap-0.5 sm:gap-1.5 shrink-0 select-none">
                {clipboard ? (
                  <>
                    <div className="hidden sm:flex items-center gap-2 mr-3 text-[13px] text-slate-600 dark:text-slate-300 min-w-0">
                      <span className="font-medium whitespace-nowrap">
                        {clipboard.mode === 'cut' ? 'Cut' : 'Copy'} {clipboard.nodeIds.length}{' '}
                        {clipboard.nodeIds.length === 1 ? 'item' : 'items'}
                      </span>
                      <span className="text-slate-400 font-mono text-[12px] truncate max-w-[180px]">
                        → {nodesById[activeTargetFolderId]?.name || 'Internal Storage'}
                      </span>
                    </div>
                    <button
                      onClick={handlePaste}
                      className="shrink-0 flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 px-5 py-1.5 rounded-lg bg-[#1D6FD8] text-white hover:bg-blue-700 text-[12.5px] font-semibold transition-colors"
                    >
                      <ClipboardPaste className="w-[18px] h-[18px]" />
                      <span>Paste</span>
                    </button>
                    <button
                      onClick={() => setClipboard(null)}
                      className="shrink-0 flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 px-4 py-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-[12.5px] font-medium transition-colors"
                    >
                      <X className="w-[18px] h-[18px]" />
                      <span>Cancel</span>
                    </button>
                  </>
                ) : selectedIds.size > 0 ? (
                  activeSection === 'trash' ? (
                    <>
                      <button
                        onClick={() => handleRestoreNodes(Array.from(selectedIds))}
                        className="shrink-0 flex flex-col items-center justify-center gap-0.5 px-4 sm:px-6 py-1 rounded-lg text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-500/10 text-[11px] font-medium"
                      >
                        <RotateCcw className="w-[19px] h-[19px]" />
                        <span>Restore</span>
                      </button>
                      {selectedIds.size === 1 && (
                        <button
                          onClick={() => {
                            const id = Array.from(selectedIds)[0];
                            if (nodesById[id]) setPropertiesNodeId(id);
                          }}
                          className="shrink-0 flex flex-col items-center justify-center gap-0.5 px-4 sm:px-6 py-1 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium"
                        >
                          <Info className="w-[19px] h-[19px]" />
                          <span>Properties</span>
                        </button>
                      )}
                      <button
                        onClick={() => requestPermanentDelete(Array.from(selectedIds))}
                        className="shrink-0 flex flex-col items-center justify-center gap-0.5 px-4 sm:px-6 py-1 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 text-[11px] font-medium"
                      >
                        <Trash2 className="w-[19px] h-[19px]" />
                        <span>Delete</span>
                      </button>
                    </>
                  ) : (() => {
                    const firstSelectedId = Array.from(selectedIds)[0];
                    const singleNode = selectedIds.size === 1 ? nodesById[firstSelectedId] : null;
                    const singleFolder = singleNode?.kind === 'folder' ? singleNode : null;
                    const isPinned = singleFolder ? pinnedFolderIds.has(singleFolder.id) : false;
                    return (
                      <>
                        <button
                          onClick={() => {
                            pushToClipboard('copy', Array.from(selectedIds));
                            showToast(`Copied ${selectedIds.size} item(s)`);
                          }}
                          className="shrink-0 flex flex-col items-center justify-center gap-0.5 px-3 sm:px-4 py-1 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium"
                        >
                          <ClipboardCopy className="w-[19px] h-[19px]" />
                          <span>Copy</span>
                        </button>
                        <button
                          onClick={() => {
                            pushToClipboard('cut', Array.from(selectedIds));
                            showToast(`Cut ${selectedIds.size} item(s)`);
                          }}
                          className="shrink-0 flex flex-col items-center justify-center gap-0.5 px-3 sm:px-4 py-1 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium"
                        >
                          <Scissors className="w-[19px] h-[19px]" />
                          <span>Cut</span>
                        </button>
                        <button
                          onClick={() =>
                            setPickerModal({ open: true, mode: 'move', ids: Array.from(selectedIds) })
                          }
                          className="shrink-0 flex flex-col items-center justify-center gap-0.5 px-3 sm:px-4 py-1 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium"
                        >
                          <FolderInput className="w-[19px] h-[19px]" />
                          <span>Move</span>
                        </button>
                        <button
                          onClick={() => handleShareNodes(Array.from(selectedIds))}
                          className="shrink-0 flex flex-col items-center justify-center gap-0.5 px-3 sm:px-4 py-1 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium"
                        >
                          <Share2 className="w-[19px] h-[19px]" />
                          <span>Share</span>
                        </button>
                        {singleFolder && (
                          <button
                            onClick={() => handleTogglePinFolder(singleFolder)}
                            className={`shrink-0 flex flex-col items-center justify-center gap-0.5 px-3 sm:px-4 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium ${
                              isPinned
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-slate-700 dark:text-slate-200'
                            }`}
                          >
                            {isPinned ? (
                              <PinOff className="w-[19px] h-[19px]" />
                            ) : (
                              <Pin className="w-[19px] h-[19px]" />
                            )}
                            <span>{isPinned ? 'Unpin' : 'Pin'}</span>
                          </button>
                        )}
                        {singleNode && (
                          <button
                            onClick={() => setRenameNode(singleNode)}
                            className="shrink-0 flex flex-col items-center justify-center gap-0.5 px-3 sm:px-4 py-1 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium"
                          >
                            <Edit3 className="w-[19px] h-[19px]" />
                            <span>Rename</span>
                          </button>
                        )}
                        <button
                          onClick={() => handleCompress(Array.from(selectedIds))}
                          className="shrink-0 flex flex-col items-center justify-center gap-0.5 px-3 sm:px-4 py-1 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium"
                        >
                          <Archive className="w-[19px] h-[19px]" />
                          <span>Zip</span>
                        </button>
                        {singleNode && (
                          <button
                            onClick={() => setPropertiesNodeId(singleNode.id)}
                            className="shrink-0 flex flex-col items-center justify-center gap-0.5 px-3 sm:px-4 py-1 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium"
                          >
                            <Info className="w-[19px] h-[19px]" />
                            <span>Properties</span>
                          </button>
                        )}
                        <button
                          onClick={() => handleTrashNodes(Array.from(selectedIds))}
                          className="shrink-0 flex flex-col items-center justify-center gap-0.5 px-3 sm:px-4 py-1 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 text-[11px] font-medium"
                        >
                          <Trash2 className="w-[19px] h-[19px]" />
                          <span>Delete</span>
                        </button>
                      </>
                    );
                  })()
                ) : null}
              </footer>
            )}

          {/* Subtle Toast positioned cleanly above bottom safe area / dock */}
          {toast && (
            <div
              key={toast.id}
              role="status"
              className={`fixed ${
                clipboard || selectedIds.size > 0
                  ? 'bottom-[calc(72px+var(--safe-bottom))]'
                  : 'bottom-[calc(18px+var(--safe-bottom))]'
              } left-1/2 -translate-x-1/2 z-[80] px-4 py-2 rounded-full bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-[13px] font-medium shadow-lg whitespace-nowrap`}
            >
              {toast.text}
            </div>
          )}
        </main>
      </div>

      {/* Preview / Editor Modal */}
      <PreviewModal
        node={previewNode}
        galleryNodes={previewGallery}
        onClose={() => setPreviewState(null)}
        onSelectNode={(n) =>
          setPreviewState((prev) => (prev ? { ...prev, nodeId: n.id } : null))
        }
        onSaveText={handleSaveText}
        onExtractZip={handleExtractZip}
        onOpenAsZip={(n) => {
          setPreviewState(null);
          setZipBrowserNode(n);
        }}
        onOpenProperties={(n) => setPropertiesNodeId(n.id)}
        onNotify={showToast}
        backRef={previewBackRef}
      />

      {/* ZIP / Archive Folder Browser Modal */}
      <ZipBrowserModal
        node={zipBrowserNode}
        onClose={() => {
          setNativeImmersiveFullscreen(false);
          setZipBrowserNode(null);
        }}
        onExtractAll={handleExtractZip}
        onMoveOutEntries={(zNode, entryPaths, webZip) => {
          setPendingZipExtract({ node: zNode, entryPaths, webZip });
          setZipBrowserNode(null);
        }}
        onPromptApk={(target) => setApkPrompt(target)}
        onNotify={showToast}
        backRef={zipBackRef}
      />

      {/* APK Properties & Install Prompt Modal */}
      <ApkInstallModal
        target={apkPrompt}
        onClose={() => setApkPrompt(null)}
        onNotify={showToast}
      />

      {/* ES File Explorer Style Clipboard Drawer */}
      <ClipboardDrawer
        open={clipboardOpen}
        entries={clipboardHistory}
        targetFolderName={nodesById[activeTargetFolderId]?.name || 'Internal Storage'}
        onClose={() => setClipboardOpen(false)}
        onPasteEntry={handlePasteClipboardEntry}
        onRemoveEntry={(entryId) =>
          setClipboardHistory((prev) => prev.filter((e) => e.id !== entryId))
        }
        onClearAll={() => {
          setClipboardHistory([]);
          setClipboard(null);
        }}
      />

      {/* Current Folder Storage Analyzer (Full Screen) */}
      <FolderAnalyzerModal
        open={folderAnalyzerOpen}
        folderNode={nodesById[activeTargetFolderId] || null}
        allNodes={nodes}
        nodesById={nodesById}
        refreshToken={analyzerRefreshTick}
        initialTab={analyzerInitialTab}
        onClose={() => setFolderAnalyzerOpen(false)}
        onOpenFolder={(fid) => navigateToFolder(fid, activePane)}
        onPreviewFile={(file) => {
          setNodes((prev) => (prev.some((n) => n.id === file.id) ? prev : [...prev, file]));
          handleOpenNode(file, [file], activePane);
        }}
        onMoveNodes={(items) => {
          pickerExtraNodesRef.current = items;
          setNodes((prev) => {
            const existing = new Set(prev.map((n) => n.id));
            const additions = items.filter((it) => !existing.has(it.id));
            return additions.length > 0 ? [...prev, ...additions] : prev;
          });
          setPickerModal({ open: true, mode: 'move', ids: items.map((it) => it.id) });
        }}
        onDeleteNodes={(items) => {
          setNodes((prev) => {
            const existing = new Set(prev.map((n) => n.id));
            const additions = items.filter((it) => !existing.has(it.id));
            return additions.length > 0 ? [...prev, ...additions] : prev;
          });
          handleTrashNodes(items.map((it) => it.id), items);
        }}
      />

      {/* Create Folder / File Modal */}
      <CreateModal
        open={createModal.open}
        initialMode={createModal.mode}
        parentPath={buildNodePath(createModal.parentId, nodesById)}
        onClose={() => setCreateModal((prev) => ({ ...prev, open: false }))}
        onCreate={handleCreateNode}
      />

      {/* Rename Modal */}
      <RenameModal
        node={renameNode}
        onClose={() => setRenameNode(null)}
        onRename={handleRenameNode}
      />

      {/* Move / Copy / Extract-from-ZIP Folder Tree Picker */}
      <FolderPickerModal
        open={pickerModal.open || Boolean(pendingZipExtract)}
        mode={pendingZipExtract ? 'copy' : pickerModal.mode}
        itemCount={pendingZipExtract ? pendingZipExtract.entryPaths.length : pickerModal.ids.length}
        allNodes={nodes}
        excludedIds={
          !pendingZipExtract && pickerModal.mode === 'move'
            ? collectSubtreeIds(pickerModal.ids)
            : new Set()
        }
        onClose={() => {
          pickerExtraNodesRef.current = [];
          setPickerModal((prev) => ({ ...prev, open: false }));
          setPendingZipExtract(null);
        }}
        onConfirm={(targetId) => {
          if (pendingZipExtract) {
            void handleExtractSelectedZipEntries(
              pendingZipExtract.node,
              pendingZipExtract.entryPaths,
              pendingZipExtract.webZip,
              targetId
            );
            setPendingZipExtract(null);
            return;
          }
          const extras = pickerExtraNodesRef.current;
          pickerExtraNodesRef.current = [];
          if (pickerModal.mode === 'move') moveNodesToFolder(pickerModal.ids, targetId, extras);
          else copyNodesToFolder(pickerModal.ids, targetId);
        }}
      />

      {/* Properties Drawer */}
      <PropertiesDrawer
        node={propertiesNodeId ? nodesById[propertiesNodeId] || null : null}
        allNodes={nodes}
        nodesById={nodesById}
        onClose={() => setPropertiesNodeId(null)}
      />

      {/* Confirm Delete Modal */}
      <ConfirmModal
        open={confirmModal.open}
        title={confirmModal.title}
        description={confirmModal.description}
        confirmLabel={confirmModal.confirmLabel}
        showRecycleCheckbox={confirmModal.showRecycleCheckbox}
        recycleChecked={recycleChecked}
        onRecycleCheckedChange={setRecycleChecked}
        onClose={() => setConfirmModal((prev) => ({ ...prev, open: false }))}
        onConfirm={() => confirmModal.action(recycleChecked)}
      />

      {/* Storage Access Permission Modal */}
      <PermissionModal
        open={permissionOpen}
        status={permissionStatus}
        isNativeAndroid={isNativeAndroid}
        onAllow={() => {
          const bridge = window.FSNativeBridge;
          if (isNativeAndroid && bridge) {
            if (bridge.openAllFilesAccessSettings) {
              bridge.openAllFilesAccessSettings();
            } else {
              bridge.requestStoragePermission?.();
            }
            setPermissionOpen(false);
            showToast('Grant storage access in Android settings');
            return;
          }
          setPermissionStatus('granted');
          setPermissionOpen(false);
          try {
            localStorage.setItem(PERMISSION_STORAGE_KEY, 'granted');
          } catch {
            // ignore
          }
          showToast('Storage access enabled');
        }}
        onOpenFolderAccess={() => {
          setPermissionStatus('granted');
          setPermissionOpen(false);
          try {
            localStorage.setItem(PERMISSION_STORAGE_KEY, 'granted');
          } catch {
            // ignore
          }
          handleOpenLocalFolder();
        }}
        onDeny={() => {
          setPermissionStatus('denied');
          setPermissionOpen(false);
          try {
            localStorage.setItem(PERMISSION_STORAGE_KEY, 'denied');
          } catch {
            // ignore
          }
        }}
        onClose={() => setPermissionOpen(false)}
      />

      {/* View & Sort Options Pop-up */}
      <ViewOptionsModal
        open={viewOptionsOpen}
        folderLabel={activeFolderLabel}
        viewMode={activePrefs.viewMode}
        itemSize={activePrefs.itemSize}
        sortKey={activePrefs.sortKey}
        sortDir={activePrefs.sortDir}
        onClose={() => setViewOptionsOpen(false)}
        onChangeViewMode={(mode) => updateFolderPref({ viewMode: mode })}
        onChangeItemSize={(size) => updateFolderPref({ itemSize: size })}
        onChangeSortKey={(key) => updateFolderPref({ sortKey: key })}
        onChangeSortDir={(dir) => updateFolderPref({ sortDir: dir })}
        onApplyToAll={handleApplyViewToAll}
      />

      {/* Cold-Boot Splash Screen */}
      {splashPhase !== 'done' && (
        <div
          aria-hidden="true"
          className={`fixed inset-0 z-[100] bg-white flex flex-col items-center justify-center transition-opacity duration-300 ${
            splashPhase === 'fading' ? 'opacity-0 pointer-events-none' : 'opacity-100'
          }`}
        >
          <img
            src="/assets/splash-screen.jpg"
            alt=""
            className="w-full h-full object-contain"
          />
        </div>
      )}
    </div>
  );
}
