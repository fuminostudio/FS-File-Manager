import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronRight,
  ClipboardCopy,
  Edit3,
  Eye,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Info,
  MoreVertical,
  PieChart,
  Pin,
  PinOff,
  RotateCcw,
  Scissors,
  Search,
  Share2,
  ShieldAlert,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  FileCategory,
  FileNode,
  ItemSize,
  NavSection,
  SortDir,
  SortKey,
  ViewMode,
} from '../types/fs';
import {
  buildNodePath,
  detectCategory,
  findNodeByPath,
  formatBytes,
  formatDateShort,
  getExtension,
  isHiddenFile,
  isKnownZipExtension,
} from '../utils/format';
import { FileIcon } from './FileIcon';
import { PullToRefresh } from './PullToRefresh';

export interface PaneContext {
  mode: 'folder' | 'category' | 'favorites' | 'recent' | 'trash' | 'downloads';
  folderId?: string;
  category?: FileCategory;
  title: string;
}

interface ExplorerPaneProps {
  paneId: 'primary' | 'secondary';
  isActivePane: boolean;
  onFocusPane: () => void;
  context: PaneContext;
  allNodes: FileNode[];
  nodesById: Record<string, FileNode>;
  loadedFolderIds?: Set<string>;
  viewMode: ViewMode;
  itemSize: ItemSize;
  sortKey: SortKey;
  sortDir: SortDir;
  showHidden: boolean;
  selectedIds: Set<string>;
  cutIds: Set<string>;
  canGoBack: boolean;
  canGoForward: boolean;
  onBack: () => void;
  onForward: () => void;
  onNavigateFolder: (folderId: string) => void;
  onSelectChange: (ids: Set<string>) => void;
  onOpenNode: (node: FileNode, visibleFiles: FileNode[]) => void;
  onToggleStar: (nodeId: string) => void;
  onCopy: (ids: string[]) => void;
  onCut: (ids: string[]) => void;
  onMoveTo: (ids: string[]) => void;
  onCopyTo: (ids: string[]) => void;
  onRename: (node: FileNode) => void;
  onCompress: (ids: string[]) => void;
  onExtract: (node: FileNode) => void;
  onProperties: (node: FileNode) => void;
  onTrash: (ids: string[]) => void;
  onRestore: (ids: string[]) => void;
  onDeletePermanent: (ids: string[]) => void;
  onEmptyTrash: () => void;
  onMoveDrop: (draggedIds: string[], targetFolderId: string) => void;
  onExternalFilesDrop: (files: FileList, targetFolderId: string) => void;
  onTriggerNewFolder: (targetFolderId: string) => void;
  onSortChange: (key: SortKey) => void;
  onAnalyzeFolder?: () => void;
  onOpenAsZip?: (node: FileNode) => void;
  pinnedFolderIds?: Set<string>;
  onTogglePinFolder?: (node: FileNode) => void;
  onShare?: (ids: string[]) => void;
  onDragStateChange?: (dragIds: string[] | null) => void;
  onTouchTabHover?: (tabKey: string | null) => void;
  onTouchTabDrop?: (dragIds: string[], tabKey: string) => void;
  onTouchTabDragMove?: (clientX: number, clientY: number) => void;
  searchQuery: string;
  onSearchChange?: (q: string) => void;
  compact?: boolean;
  onClosePane?: () => void;
  onSectionJump?: (section: NavSection) => void;
  onRefresh?: () => void | Promise<void>;
}

interface MenuPos {
  x: number;
  y: number;
  node: FileNode;
}

export const ExplorerPane: React.FC<ExplorerPaneProps> = ({
  paneId,
  isActivePane,
  onFocusPane,
  context,
  allNodes,
  nodesById,
  loadedFolderIds,
  viewMode,
  itemSize,
  sortKey,
  sortDir,
  showHidden,
  selectedIds,
  cutIds,
  canGoBack,
  canGoForward,
  onBack,
  onForward,
  onNavigateFolder,
  onSelectChange,
  onOpenNode,
  onToggleStar,
  onCopy,
  onCut,
  onMoveTo,
  onCopyTo,
  onRename,
  onCompress,
  onExtract,
  onProperties,
  onTrash,
  onRestore,
  onDeletePermanent,
  onEmptyTrash,
  onMoveDrop,
  onExternalFilesDrop,
  onTriggerNewFolder,
  onAnalyzeFolder,
  onOpenAsZip,
  pinnedFolderIds,
  onTogglePinFolder,
  onShare,
  onDragStateChange,
  onTouchTabHover,
  onTouchTabDrop,
  onTouchTabDragMove,
  searchQuery,
  onSearchChange,
  compact = false,
  onClosePane,
  onRefresh,
}) => {
  const [editingPath, setEditingPath] = useState(false);
  const [pathDraft, setPathDraft] = useState('');
  const [pathError, setPathError] = useState<string | null>(null);
  const [dropTargetFolderId, setDropTargetFolderId] = useState<string | null>(null);
  const [isPaneDragOver, setIsPaneDragOver] = useState(false);
  const [contextMenu, setContextMenu] = useState<MenuPos | null>(null);
  const [paneSearch, setPaneSearch] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(80);
  const [touchDragGhost, setTouchDragGhost] = useState<{
    ids: string[];
    label: string;
    x: number;
    y: number;
  } | null>(null);
  const dragCounter = useRef(0);
  const suppressClickRef = useRef(false);
  const lastTouchTimeRef = useRef(0);
  const lastGestureEndRef = useRef(0);
  const isTouchDevice = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia?.('(pointer: coarse)').matches ||
      navigator.maxTouchPoints > 0
    );
  }, []);
  const touchStateRef = useRef<{
    item: FileNode;
    startX: number;
    startY: number;
    curX: number;
    curY: number;
    dragOriginX: number;
    dragOriginY: number;
    timer: number | null;
    longPressed: boolean;
    selectedAt: number;
    dragging: boolean;
    dragIds: string[];
    lastTargetId: string | null;
    lastPaneTargetId: string | null;
    lastTabKey: string | null;
  } | null>(null);

  const effectiveQuery = (onSearchChange ? searchQuery : paneSearch).trim().toLowerCase();

  // Reset progressive render window when folder/mode/query/sort changes
  useEffect(() => {
    setVisibleLimit(80);
  }, [context.mode, context.folderId, context.category, effectiveQuery, sortKey, sortDir]);

  const currentFolder = context.folderId ? nodesById[context.folderId] : null;
  const currentPath =
    context.mode === 'folder' && currentFolder
      ? buildNodePath(currentFolder.id, nodesById)
      : context.mode === 'downloads'
        ? '/storage/emulated/0/Download'
        : context.title;

  const isRestrictedAndroidPath =
    context.mode === 'folder' &&
    /^\/storage\/emulated\/0\/Android\/(data|obb)(\/|$)/i.test(currentPath);

  const breadcrumbs = useMemo(() => {
    if (context.mode !== 'folder' || !context.folderId) return [];
    const trail: FileNode[] = [];
    let cur: FileNode | undefined = nodesById[context.folderId];
    let guard = 0;
    while (cur && guard < 100) {
      trail.unshift(cur);
      if (!cur.parentId) break;
      cur = nodesById[cur.parentId];
      guard++;
    }
    return trail;
  }, [context.mode, context.folderId, nodesById]);

  const folderItemCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const n of allNodes) {
      if (n.trashed || !n.parentId) continue;
      if (!showHidden && isHiddenFile(n.name)) continue;
      counts.set(n.parentId, (counts.get(n.parentId) || 0) + 1);
    }
    return counts;
  }, [allNodes, showHidden]);

  const getFolderCountLabel = (folder: FileNode): string => {
    // Prefer live loaded child count if this folder has been opened or has loaded children in memory
    if (!folder.nativePath || loadedFolderIds?.has(folder.id)) {
      const n = folderItemCounts.get(folder.id) || 0;
      return `${n} ${n === 1 ? 'item' : 'items'}`;
    }
    const nativeCount = showHidden ? folder.itemCount : folder.visibleItemCount;
    if (typeof nativeCount === 'number') {
      if (nativeCount < 0) return 'Restricted';
      return `${nativeCount} ${nativeCount === 1 ? 'item' : 'items'}`;
    }
    const live = folderItemCounts.get(folder.id) || 0;
    return `${live} ${live === 1 ? 'item' : 'items'}`;
  };

  const items = useMemo(() => {
    let list: FileNode[] = [];

    if (effectiveQuery && context.mode !== 'trash') {
      if (context.mode === 'folder' && context.folderId) {
        const descendants = new Set<string>([context.folderId]);
        let added = true;
        while (added) {
          added = false;
          for (const n of allNodes) {
            if (!n.trashed && n.parentId && descendants.has(n.parentId) && !descendants.has(n.id)) {
              if (n.kind === 'folder') {
                descendants.add(n.id);
                added = true;
              }
            }
          }
        }
        list = allNodes.filter(
          (n) =>
            !n.trashed &&
            n.parentId &&
            descendants.has(n.parentId) &&
            n.name.toLowerCase().includes(effectiveQuery)
        );
      } else {
        list = allNodes.filter(
          (n) => !n.trashed && n.parentId !== null && n.name.toLowerCase().includes(effectiveQuery)
        );
      }
    } else if (context.mode === 'folder' && context.folderId) {
      list = allNodes.filter((n) => !n.trashed && n.parentId === context.folderId);
    } else if (context.mode === 'downloads') {
      list = allNodes.filter((n) => !n.trashed && n.parentId === 'f-download');
    } else if (context.mode === 'category' && context.category) {
      list = allNodes.filter(
        (n) =>
          !n.trashed &&
          n.kind === 'file' &&
          (n.category || detectCategory(n.name, n.mimeType)) === context.category
      );
    } else if (context.mode === 'favorites') {
      list = allNodes.filter((n) => !n.trashed && n.starred);
    } else if (context.mode === 'recent') {
      list = allNodes
        .filter((n) => !n.trashed && n.kind === 'file')
        .sort((a, b) => b.modifiedAt - a.modifiedAt)
        .slice(0, 30);
    } else if (context.mode === 'trash') {
      list = allNodes.filter((n) => n.trashed);
      if (effectiveQuery) {
        list = list.filter((n) => n.name.toLowerCase().includes(effectiveQuery));
      }
    }

    if (!showHidden && context.mode !== 'trash') {
      list = list.filter((n) => !isHiddenFile(n.name));
    }

    return [...list].sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
      if (a.kind === 'folder' && b.kind === 'folder') {
        const aPinned = Boolean(pinnedFolderIds?.has(a.id));
        const bPinned = Boolean(pinnedFolderIds?.has(b.id));
        if (aPinned !== bPinned) return aPinned ? -1 : 1;
      }
      let cmp = 0;
      if (sortKey === 'name') {
        cmp = a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
      } else if (sortKey === 'size') {
        cmp = a.size - b.size;
      } else if (sortKey === 'modifiedAt') {
        cmp = a.modifiedAt - b.modifiedAt;
      } else if (sortKey === 'type') {
        cmp = getExtension(a.name).localeCompare(getExtension(b.name));
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [allNodes, context, effectiveQuery, showHidden, sortKey, sortDir, pinnedFolderIds]);

  const visibleFiles = useMemo(() => items.filter((i) => i.kind === 'file'), [items]);
  const displayedItems = useMemo(() => items.slice(0, visibleLimit), [items, visibleLimit]);
  const remainingCount = Math.max(0, items.length - displayedItems.length);
  const allVisibleSelected =
    items.length > 0 && items.every((item) => selectedIds.has(item.id));

  const targetUploadFolderId =
    context.mode === 'folder' && context.folderId
      ? context.folderId
      : context.mode === 'downloads'
        ? 'f-download'
        : 'root-internal';

  const handleToggleSelectAll = () => {
    if (allVisibleSelected) {
      const next = new Set(selectedIds);
      for (const it of items) next.delete(it.id);
      onSelectChange(next);
    } else {
      const next = new Set(selectedIds);
      for (const it of items) next.add(it.id);
      onSelectChange(next);
    }
  };

  const handleToggleOne = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onSelectChange(next);
  };

  const handleRowClick = (node: FileNode, e: React.MouseEvent) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    onFocusPane();
    if (e.metaKey || e.ctrlKey || selectedIds.size > 0 || context.mode === 'trash') {
      handleToggleOne(node.id, e);
      return;
    }
    onOpenNode(node, visibleFiles);
  };

  // Cleanup any pending long-press timer on unmount
  useEffect(() => {
    return () => {
      if (touchStateRef.current?.timer) {
        window.clearTimeout(touchStateRef.current.timer);
      }
    };
  }, []);

  // Touch tap-and-hold selects item silently (NO pop / NO menu).
  // After a 320ms delay, moving finger >18px from selection point pops the drag preview.
  const handleItemTouchStart = (item: FileNode, e: React.TouchEvent) => {
    lastTouchTimeRef.current = Date.now();
    if (context.mode === 'trash' || e.touches.length !== 1) return;
    // Brief cooldown between consecutive actions so rapid touches don't chain immediately
    if (Date.now() - lastGestureEndRef.current < 260) return;
    if (touchStateRef.current?.timer) {
      window.clearTimeout(touchStateRef.current.timer);
    }
    const touch = e.touches[0];
    const startX = touch.clientX;
    const startY = touch.clientY;
    const state = {
      item,
      startX,
      startY,
      curX: startX,
      curY: startY,
      dragOriginX: startX,
      dragOriginY: startY,
      timer: null as number | null,
      longPressed: false,
      selectedAt: 0,
      dragging: false,
      dragIds: [] as string[],
      lastTargetId: null as string | null,
      lastPaneTargetId: null as string | null,
      lastTabKey: null as string | null,
    };

    state.timer = window.setTimeout(() => {
      state.timer = null;
      state.longPressed = true;
      state.selectedAt = Date.now();
      state.dragOriginX = state.curX;
      state.dragOriginY = state.curY;
      suppressClickRef.current = true;
      try {
        navigator.vibrate?.(16);
      } catch {
        // ignore
      }
      const next = new Set(selectedIds);
      next.add(item.id);
      state.dragIds = Array.from(next);
      onSelectChange(next);
    }, 450);

    touchStateRef.current = state;
  };

  const handleItemTouchMove = (e: React.TouchEvent) => {
    lastTouchTimeRef.current = Date.now();
    const st = touchStateRef.current;
    if (!st || e.touches.length !== 1) return;
    const touch = e.touches[0];
    st.curX = touch.clientX;
    st.curY = touch.clientY;

    // Before long-press completes, moving finger cancels hold so normal scrolling works
    if (!st.longPressed) {
      const distFromStart = Math.hypot(touch.clientX - st.startX, touch.clientY - st.startY);
      if (distFromStart > 12 && st.timer) {
        window.clearTimeout(st.timer);
        st.timer = null;
        touchStateRef.current = null;
      }
      return;
    }

    // Wait for cooldown delay between selecting and popping/dragging so it never pops during hold
    if (!st.dragging) {
      const elapsedSinceSelect = Date.now() - st.selectedAt;
      if (elapsedSinceSelect < 320) {
        // Keep updating origin while inside the settle delay so minor finger drift doesn't trigger a pop
        st.dragOriginX = touch.clientX;
        st.dragOriginY = touch.clientY;
        return;
      }
      const distFromOrigin = Math.hypot(
        touch.clientX - st.dragOriginX,
        touch.clientY - st.dragOriginY
      );
      if (distFromOrigin > 18) {
        st.dragging = true;
        onDragStateChange?.(st.dragIds);
        try {
          navigator.vibrate?.(12);
        } catch {
          // ignore
        }
      } else {
        return;
      }
    }

    e.preventDefault();
    const label =
      st.dragIds.length > 1 ? `${st.dragIds.length} items` : st.item.name;
    setTouchDragGhost({
      ids: st.dragIds,
      label,
      x: touch.clientX,
      y: touch.clientY,
    });

    onTouchTabDragMove?.(touch.clientX, touch.clientY);

    const el = document.elementFromPoint(touch.clientX, touch.clientY);
    const tabEl = el?.closest?.('[data-tab-drop-key]') as HTMLElement | null;
    const tabKey = tabEl?.getAttribute('data-tab-drop-key') || null;
    if (tabKey) {
      if (st.lastTabKey !== tabKey) {
        st.lastTabKey = tabKey;
        onTouchTabHover?.(tabKey);
      }
      st.lastTargetId = null;
      st.lastPaneTargetId = null;
      setDropTargetFolderId(null);
      setIsPaneDragOver(false);
      return;
    }
    if (st.lastTabKey !== null) {
      st.lastTabKey = null;
      onTouchTabHover?.(null);
    }

    const folderEl = el?.closest?.('[data-drop-folder-id]') as HTMLElement | null;
    const targetId = folderEl?.getAttribute('data-drop-folder-id') || null;
    const validTarget = targetId && !st.dragIds.includes(targetId) ? targetId : null;
    st.lastTargetId = validTarget;
    setDropTargetFolderId(validTarget);

    if (!validTarget) {
      const paneEl = el?.closest?.('[data-drop-pane-folder-id]') as HTMLElement | null;
      const paneFolderId = paneEl?.getAttribute('data-drop-pane-folder-id') || null;
      const allAlreadyHere =
        paneFolderId !== null &&
        st.dragIds.every((id) => nodesById[id]?.parentId === paneFolderId);
      const validPaneTarget =
        paneFolderId && !st.dragIds.includes(paneFolderId) && !allAlreadyHere
          ? paneFolderId
          : null;
      st.lastPaneTargetId = validPaneTarget;
      setIsPaneDragOver(Boolean(validPaneTarget));
    } else {
      st.lastPaneTargetId = null;
      setIsPaneDragOver(false);
    }
  };

  const handleItemTouchEnd = () => {
    lastTouchTimeRef.current = Date.now();
    const st = touchStateRef.current;
    if (!st) return;
    if (st.timer) {
      window.clearTimeout(st.timer);
      st.timer = null;
    }
    const didLongPress = st.longPressed;
    const didDrag = st.dragging;
    if (didDrag && st.dragIds.length > 0) {
      if (st.lastTabKey) {
        onTouchTabDrop?.(st.dragIds, st.lastTabKey);
      } else if (st.lastTargetId) {
        onMoveDrop(st.dragIds, st.lastTargetId);
      } else if (st.lastPaneTargetId) {
        onMoveDrop(st.dragIds, st.lastPaneTargetId);
      }
    }
    if (didDrag) {
      onTouchTabHover?.(null);
      onDragStateChange?.(null);
    }
    setTouchDragGhost(null);
    setDropTargetFolderId(null);
    setIsPaneDragOver(false);
    touchStateRef.current = null;
    if (didLongPress || didDrag) {
      lastGestureEndRef.current = Date.now();
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 380);
    }
  };

  const handleContextMenu = (node: FileNode, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    // Never pop the context menu from a touch long-press (only allow explicit mouse right-click or 3-dot button)
    const fromButton = e.currentTarget.tagName === 'BUTTON';
    if (!fromButton && (touchStateRef.current || Date.now() - lastTouchTimeRef.current < 1000)) {
      return;
    }
    onFocusPane();
    if (!selectedIds.has(node.id)) {
      onSelectChange(new Set([node.id]));
    }
    const maxW = 220;
    const maxH = 380;
    const x = Math.min(e.clientX, window.innerWidth - maxW - 12);
    const y = Math.min(e.clientY, window.innerHeight - maxH - 12);
    setContextMenu({ x: Math.max(8, x), y: Math.max(8, y), node });
  };

  const handlePathSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const match = findNodeByPath(pathDraft, allNodes);
    if (match && match.kind === 'folder') {
      setPathError(null);
      setEditingPath(false);
      onNavigateFolder(match.id);
    } else {
      setPathError('Folder not found');
    }
  };

  const handleDragStart = (node: FileNode, e: React.DragEvent) => {
    const dragIds = selectedIds.has(node.id) ? Array.from(selectedIds) : [node.id];
    e.dataTransfer.setData('application/x-exfm-nodes', JSON.stringify(dragIds));
    e.dataTransfer.effectAllowed = 'move';
    if (!selectedIds.has(node.id)) {
      onSelectChange(new Set([node.id]));
    }
    onDragStateChange?.(dragIds);
  };

  const handleDragEnd = () => {
    setDropTargetFolderId(null);
    setIsPaneDragOver(false);
    dragCounter.current = 0;
    onTouchTabHover?.(null);
    onDragStateChange?.(null);
  };

  const handlePaneDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    dragCounter.current += 1;
    if (e.dataTransfer.types.includes('Files') || e.dataTransfer.types.includes('application/x-exfm-nodes')) {
      setIsPaneDragOver(true);
    }
  };

  const handlePaneDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    dragCounter.current -= 1;
    if (dragCounter.current <= 0) {
      dragCounter.current = 0;
      setIsPaneDragOver(false);
    }
  };

  const handlePaneDrop = (e: React.DragEvent) => {
    e.preventDefault();
    dragCounter.current = 0;
    setIsPaneDragOver(false);
    setDropTargetFolderId(null);

    if (context.mode === 'trash') return;

    const internalRaw = e.dataTransfer.getData('application/x-exfm-nodes');
    if (internalRaw) {
      try {
        const draggedIds = JSON.parse(internalRaw) as string[];
        if (Array.isArray(draggedIds) && draggedIds.length > 0 && targetUploadFolderId) {
          onMoveDrop(draggedIds, targetUploadFolderId);
        }
      } catch {
        // ignore
      }
      return;
    }

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onExternalFilesDrop(e.dataTransfer.files, targetUploadFolderId);
    }
  };

  const handleFolderRowDrop = (folder: FileNode, e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current = 0;
    setIsPaneDragOver(false);
    setDropTargetFolderId(null);

    const internalRaw = e.dataTransfer.getData('application/x-exfm-nodes');
    if (internalRaw) {
      try {
        const draggedIds = JSON.parse(internalRaw) as string[];
        if (Array.isArray(draggedIds) && draggedIds.length > 0) {
          onMoveDrop(draggedIds, folder.id);
        }
      } catch {
        // ignore
      }
      return;
    }

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onExternalFilesDrop(e.dataTransfer.files, folder.id);
    }
  };

  const canGoUp =
    context.mode === 'folder' && currentFolder && currentFolder.parentId !== null;

  const contextMenuIds = contextMenu
    ? selectedIds.has(contextMenu.node.id)
      ? Array.from(selectedIds)
      : [contextMenu.node.id]
    : [];

  return (
    <div
      data-drop-pane-folder-id={context.mode !== 'trash' ? targetUploadFolderId : undefined}
      onMouseDown={onFocusPane}
      onDragEnter={handlePaneDragEnter}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={handlePaneDragLeave}
      onDrop={handlePaneDrop}
      className={`relative flex flex-col flex-1 min-w-0 min-h-0 h-full bg-white dark:bg-[#161B22] transition-colors overflow-hidden ${
        compact
          ? `rounded-lg border ${
              isActivePane
                ? 'border-blue-500/70'
                : 'border-slate-200 dark:border-slate-800'
            }`
          : 'border-t-0'
      } ${
        isPaneDragOver && context.mode !== 'trash'
          ? 'ring-2 ring-inset ring-blue-500'
          : ''
      }`}
    >
      {/* Classic EX File Manager Flat Breadcrumb Path Bar */}
      <div className="px-3 sm:px-4 h-11 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#11161D] flex items-center gap-2 shrink-0">
        <div className="flex items-center shrink-0">
          <button
            onClick={onBack}
            disabled={!canGoBack}
            title="Back"
            className="p-1.5 rounded-full text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-30 disabled:pointer-events-none"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <button
            onClick={onForward}
            disabled={!canGoForward}
            title="Forward"
            className="p-1.5 rounded-full text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-30 disabled:pointer-events-none"
          >
            <ArrowRight className="w-4 h-4" />
          </button>
          <button
            onClick={() => canGoUp && onNavigateFolder(currentFolder!.parentId!)}
            disabled={!canGoUp}
            title="Up one folder"
            className="p-1.5 rounded-full text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-30 disabled:pointer-events-none"
          >
            <ArrowUp className="w-4 h-4" />
          </button>
        </div>

        <div className="h-4 w-px bg-slate-200 dark:bg-slate-700 shrink-0" />

        {editingPath ? (
          <form onSubmit={handlePathSubmit} className="flex-1 flex items-center gap-2 min-w-0">
            <input
              type="text"
              autoFocus
              value={pathDraft}
              onChange={(e) => {
                setPathDraft(e.target.value);
                setPathError(null);
              }}
              onBlur={() => {
                setEditingPath(false);
                setPathError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setEditingPath(false);
                  setPathError(null);
                }
              }}
              className={`flex-1 min-w-0 px-2 py-1 text-[13px] font-mono bg-white dark:bg-slate-900 rounded border focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white ${
                pathError ? 'border-red-500' : 'border-slate-300 dark:border-slate-700'
              }`}
            />
            {pathError && (
              <span className="text-[11px] text-red-600 dark:text-red-400 shrink-0">
                {pathError}
              </span>
            )}
          </form>
        ) : (
          <div
            onClick={() => {
              if (context.mode === 'folder') {
                setPathDraft(currentPath);
                setEditingPath(true);
              }
            }}
            title={context.mode === 'folder' ? 'Click to edit path' : currentPath}
            className="flex-1 min-w-0 flex items-center gap-1 text-[13px] overflow-x-auto explorer-scroll cursor-text py-1"
          >
            {context.mode === 'folder' && breadcrumbs.length > 0 ? (
              breadcrumbs.map((crumb, idx) => (
                <React.Fragment key={crumb.id}>
                  {idx > 0 && (
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onNavigateFolder(crumb.id);
                    }}
                    className={`whitespace-nowrap shrink-0 hover:text-blue-600 dark:hover:text-blue-400 transition-colors ${
                      idx === breadcrumbs.length - 1
                        ? 'font-semibold text-slate-900 dark:text-white'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {crumb.name}
                  </button>
                </React.Fragment>
              ))
            ) : (
              <span className="font-semibold text-slate-900 dark:text-white truncate">
                {context.title}
              </span>
            )}
          </div>
        )}

        {/* Item count + Select All on right of path bar */}
        <div className="flex items-center gap-2 shrink-0">
          {compact && !onSearchChange && (
            <div className="relative hidden sm:block w-32">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={paneSearch}
                onChange={(e) => setPaneSearch(e.target.value)}
                placeholder="Filter"
                className="w-full pl-7 pr-2 py-1 text-[12px] rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          )}

          {context.mode === 'trash' && items.length > 0 && (
            <button
              onClick={onEmptyTrash}
              className="px-2.5 py-1 rounded text-[12px] font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 whitespace-nowrap"
            >
              Empty Bin
            </button>
          )}

          {onAnalyzeFolder && context.mode === 'folder' && (
            <button
              type="button"
              onClick={onAnalyzeFolder}
              title="Analyze current folder storage"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11.5px] font-medium text-[#1D6FD8] dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-500/15 whitespace-nowrap"
            >
              <PieChart className="w-3.5 h-3.5" />
              <span>Analyze</span>
            </button>
          )}

          {items.length > 0 && (
            <button
              onClick={handleToggleSelectAll}
              title={allVisibleSelected ? 'Deselect all' : 'Select all'}
              className={`hidden sm:inline-flex items-center gap-1.5 text-[12px] font-medium px-2 py-1 rounded transition-colors whitespace-nowrap ${
                allVisibleSelected
                  ? 'text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-500/15'
                  : 'text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              <span className="font-mono tabular-nums">{items.length}</span>
              <span>{items.length === 1 ? 'item' : 'items'}</span>
            </button>
          )}

          {compact && onClosePane && (
            <button
              onClick={onClosePane}
              title="Close split pane"
              className="p-1 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Android 11+ Scoped Storage Notice */}
      {isRestrictedAndroidPath && (
        <div className="px-3 sm:px-4 py-2 bg-amber-50 dark:bg-amber-500/10 border-b border-amber-200/80 dark:border-amber-500/25 flex items-start gap-2.5 text-[12px] text-amber-800 dark:text-amber-200 shrink-0">
          <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <p className="leading-snug">
            On <strong>Android 11+</strong>, Google restricts direct access to{' '}
            <code className="font-mono text-[11.5px]">Android/data</code> and{' '}
            <code className="font-mono text-[11.5px]">Android/obb</code> even with All Files Access.
            Use <code className="font-mono text-[11.5px]">Android/media</code> for normal app media access.
          </p>
        </div>
      )}

      {/* Main Directory List / Grid */}
      <PullToRefresh
        onRefresh={() => onRefresh?.()}
        disabled={!onRefresh || Boolean(touchDragGhost)}
        className="flex-1 min-h-0 flex flex-col"
        scrollClassName="flex-1 overflow-y-auto explorer-scroll relative"
        onScroll={(e) => {
          if (remainingCount <= 0) return;
          const el = e.currentTarget;
          if (el.scrollHeight - el.scrollTop - el.clientHeight < 320) {
            setVisibleLimit((prev) => prev + 80);
          }
        }}
      >
        {items.length === 0 ? (
          <div className="h-full min-h-[280px] flex flex-col items-center justify-center px-6 py-12 text-center">
            <div className="w-14 h-14 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 dark:text-slate-500 mb-3">
              <FolderOpen className="w-7 h-7" />
            </div>
            <p className="font-display text-[15px] font-semibold text-slate-800 dark:text-slate-200">
              {effectiveQuery
                ? 'No matching files'
                : context.mode === 'trash'
                  ? 'Recycle Bin is empty'
                  : context.mode === 'favorites'
                    ? 'No favorites yet'
                    : 'Empty folder'}
            </p>
            <p className="mt-1 text-[13px] text-slate-500 dark:text-slate-400 max-w-xs">
              {effectiveQuery
                ? `No files matched "${effectiveQuery}".`
                : context.mode === 'trash'
                  ? 'Deleted items are kept here for 30 days before permanent deletion.'
                : context.mode === 'favorites'
                  ? 'Tap the star icon on any file or folder to pin it here.'
                  : 'Create a new folder or drag files here.'}
            </p>
            {!effectiveQuery && context.mode === 'folder' && (
              <div className="mt-4 flex items-center gap-2">
                <button
                  onClick={() => onTriggerNewFolder(targetUploadFolderId)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-[13px] font-medium bg-[#1D6FD8] text-white hover:bg-blue-700 transition-colors"
                >
                  <FolderPlus className="w-4 h-4" />
                  <span>New Folder</span>
                </button>
              </div>
            )}
          </div>
        ) : viewMode === 'list' ? (
          /* Authentic EX File Manager 2-line rows with right-side circular checkboxes */
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {displayedItems.map((item) => {
              const isSelected = selectedIds.has(item.id);
              const isCut = cutIds.has(item.id);
              const isDropHere = dropTargetFolderId === item.id;
              const dateText = formatDateShort(
                item.trashed && item.trashedAt ? item.trashedAt : item.modifiedAt
              );
              const rowPad =
                itemSize === 'sm' ? 'py-1.5 px-3 gap-2.5' : itemSize === 'lg' ? 'py-3.5 px-4 gap-4' : 'py-2.5 px-4 gap-3.5';
              const iconSz = itemSize === 'sm' ? 'sm' : itemSize === 'lg' ? 'lg' : 'md';
              const titleCls =
                itemSize === 'sm' ? 'text-[13px]' : itemSize === 'lg' ? 'text-[15px]' : 'text-[14px]';

              return (
                <div
                  key={item.id}
                  data-drop-folder-id={item.kind === 'folder' ? item.id : undefined}
                  draggable={!isTouchDevice && context.mode !== 'trash'}
                  onDragStart={(e) => handleDragStart(item, e)}
                  onDragEnd={handleDragEnd}
                  onDragOver={(e) => {
                    if (item.kind === 'folder' && context.mode !== 'trash') {
                      e.preventDefault();
                      e.stopPropagation();
                      setDropTargetFolderId(item.id);
                    }
                  }}
                  onDragLeave={() => {
                    if (dropTargetFolderId === item.id) setDropTargetFolderId(null);
                  }}
                  onDrop={(e) => {
                    if (item.kind === 'folder' && context.mode !== 'trash') {
                      handleFolderRowDrop(item, e);
                    }
                  }}
                  onTouchStart={(e) => handleItemTouchStart(item, e)}
                  onTouchMove={handleItemTouchMove}
                  onTouchEnd={handleItemTouchEnd}
                  onTouchCancel={handleItemTouchEnd}
                  onClick={(e) => handleRowClick(item, e)}
                  onContextMenu={(e) => handleContextMenu(item, e)}
                  className={`group flex items-center ${rowPad} transition-colors cursor-pointer no-touch-callout ${
                    isDropHere
                      ? 'bg-blue-50 dark:bg-blue-500/20 ring-1 ring-inset ring-blue-500'
                      : isSelected
                        ? 'bg-blue-50/80 dark:bg-blue-500/12'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/45'
                  } ${touchDragGhost?.ids.includes(item.id) ? 'item-drag-source' : ''} ${isCut ? 'opacity-50' : ''}`}
                >
                  <div className={itemSize === 'lg' ? 'w-16 shrink-0 flex items-center justify-center' : 'shrink-0 flex items-center justify-center'}>
                    <FileIcon node={item} size={iconSz} />
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className={`${titleCls} font-medium text-slate-900 dark:text-slate-100 flex items-center gap-1.5 min-w-0`}>
                      <span className="truncate">{item.name}</span>
                      {item.kind === 'folder' && pinnedFolderIds?.has(item.id) && (
                        <Pin className="w-3.5 h-3.5 shrink-0 text-amber-500 fill-amber-400/30" />
                      )}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[12px] text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
                      <span>
                        {item.kind === 'folder'
                          ? getFolderCountLabel(item)
                          : formatBytes(item.size)}
                      </span>
                      <span aria-hidden="true">|</span>
                      <span>{dateText}</span>
                      {(effectiveQuery || context.mode !== 'folder') && (item.originalPath || item.parentId) && (
                        <>
                          <span aria-hidden="true" className="hidden sm:inline">|</span>
                          <span className="hidden sm:inline truncate text-slate-400 dark:text-slate-500">
                            {item.originalPath
                              ? item.originalPath
                              : item.parentId
                                ? buildNodePath(item.parentId, nodesById)
                                : ''}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Right-aligned EX File Manager controls: star, overflow menu, circular checkbox */}
                  <div className="flex items-center gap-1 sm:gap-2 shrink-0">
                    {context.mode !== 'trash' && (
                      <button
                        type="button"
                        aria-label={item.starred ? 'Remove favorite' : 'Add favorite'}
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleStar(item.id);
                        }}
                        className={`p-1.5 rounded-full transition-colors ${
                          item.starred
                            ? 'text-amber-500'
                            : 'text-slate-300 dark:text-slate-600 opacity-0 group-hover:opacity-100 hover:text-amber-500'
                        }`}
                      >
                        <Star className={`w-4 h-4 ${item.starred ? 'fill-amber-400' : ''}`} />
                      </button>
                    )}

                    <button
                      type="button"
                      aria-label={`More actions for ${item.name}`}
                      onClick={(e) => handleContextMenu(item, e)}
                      className="p-1.5 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700/70"
                    >
                      <MoreVertical className="w-4 h-4" />
                    </button>

                    {/* Iconic EX File Manager Circular Checkbox on far right */}
                    <button
                      type="button"
                      aria-label={`Select ${item.name}`}
                      onClick={(e) => handleToggleOne(item.id, e)}
                      className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-colors ${
                        isSelected
                          ? 'bg-[#1D6FD8] border-[#1D6FD8] text-white'
                          : 'border-slate-300 dark:border-slate-600 hover:border-blue-500'
                      }`}
                    >
                      {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* EX File Manager Grid View scaled by itemSize */
          <div
            className={`p-2 sm:p-4 grid ${
              compact
                ? itemSize === 'lg'
                  ? 'grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-3'
                  : itemSize === 'sm'
                    ? 'grid-cols-5 sm:grid-cols-4 gap-1 sm:gap-2'
                    : 'grid-cols-4 sm:grid-cols-3 gap-1.5 sm:gap-3'
                : itemSize === 'sm'
                  ? 'grid-cols-5 sm:grid-cols-5 md:grid-cols-7 xl:grid-cols-8 gap-1 sm:gap-2'
                  : itemSize === 'lg'
                    ? 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-2.5 sm:gap-4'
                    : 'grid-cols-4 sm:grid-cols-4 md:grid-cols-5 xl:grid-cols-6 gap-1.5 sm:gap-3'
            }`}
          >
            {displayedItems.map((item) => {
              const isSelected = selectedIds.has(item.id);
              const isCut = cutIds.has(item.id);
              const isDropHere = dropTargetFolderId === item.id;

              return (
                <div
                  key={item.id}
                  data-drop-folder-id={item.kind === 'folder' ? item.id : undefined}
                  draggable={!isTouchDevice && context.mode !== 'trash'}
                  onDragStart={(e) => handleDragStart(item, e)}
                  onDragEnd={handleDragEnd}
                  onDragOver={(e) => {
                    if (item.kind === 'folder' && context.mode !== 'trash') {
                      e.preventDefault();
                      e.stopPropagation();
                      setDropTargetFolderId(item.id);
                    }
                  }}
                  onDragLeave={() => {
                    if (dropTargetFolderId === item.id) setDropTargetFolderId(null);
                  }}
                  onDrop={(e) => {
                    if (item.kind === 'folder' && context.mode !== 'trash') {
                      handleFolderRowDrop(item, e);
                    }
                  }}
                  onTouchStart={(e) => handleItemTouchStart(item, e)}
                  onTouchMove={handleItemTouchMove}
                  onTouchEnd={handleItemTouchEnd}
                  onTouchCancel={handleItemTouchEnd}
                  onClick={(e) => handleRowClick(item, e)}
                  onContextMenu={(e) => handleContextMenu(item, e)}
                  className={`group relative rounded-xl ${
                    itemSize === 'sm' ? 'p-1' : itemSize === 'lg' ? 'p-2 sm:p-3' : 'p-1 sm:p-2'
                  } transition-colors cursor-pointer no-touch-callout flex flex-col items-center text-center border ${
                    isDropHere
                      ? 'border-blue-500 bg-blue-50 dark:bg-blue-500/20'
                      : isSelected
                        ? 'border-blue-500 bg-blue-50/60 dark:bg-blue-500/12'
                        : 'border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/50 hover:border-slate-200 dark:hover:border-slate-700'
                  } ${touchDragGhost?.ids.includes(item.id) ? 'item-drag-source' : ''} ${isCut ? 'opacity-50' : ''}`}
                >
                  <div className="relative w-full mb-1 sm:mb-2 flex items-center justify-center">
                    <FileIcon
                      node={item}
                      size={itemSize === 'sm' ? 'md' : 'lg'}
                    />
                    {item.kind === 'folder' && pinnedFolderIds?.has(item.id) && (
                      <span
                        title="Pinned"
                        className="absolute top-0.5 left-0.5 sm:top-1.5 sm:left-1.5 w-4 h-4 rounded-full bg-white/90 dark:bg-slate-900/90 flex items-center justify-center text-amber-500 shadow-xs"
                      >
                        <Pin className="w-2.5 h-2.5 fill-amber-400/40" />
                      </span>
                    )}
                    <button
                      type="button"
                      aria-label={`Select ${item.name}`}
                      onClick={(e) => handleToggleOne(item.id, e)}
                      className={`absolute top-0.5 right-0.5 sm:top-1.5 sm:right-1.5 w-4 h-4 sm:w-5 sm:h-5 rounded-full border-2 flex items-center justify-center transition-all ${
                        isSelected
                          ? 'bg-[#1D6FD8] border-[#1D6FD8] text-white opacity-100'
                          : 'bg-white/90 dark:bg-slate-900/90 border-slate-300 dark:border-slate-600 opacity-0 group-hover:opacity-100'
                      }`}
                    >
                      {isSelected && <Check className="w-2.5 h-2.5 sm:w-3 sm:h-3 stroke-[3]" />}
                    </button>
                  </div>
                  <div
                    className={`${
                      itemSize === 'sm'
                        ? 'text-[10.5px] sm:text-[11.5px]'
                        : itemSize === 'lg'
                          ? 'text-[12.5px] sm:text-[13.5px]'
                          : 'text-[11px] sm:text-[12.5px]'
                    } font-medium text-slate-900 dark:text-slate-100 truncate w-full px-0.5 leading-tight`}
                  >
                    {item.name}
                  </div>
                  <div className="mt-0.5 text-[9.5px] sm:text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500 truncate w-full">
                    {item.kind === 'folder'
                      ? getFolderCountLabel(item)
                      : formatBytes(item.size)}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {remainingCount > 0 && (
          <div className="py-4 flex justify-center">
            <button
              type="button"
              onClick={() => setVisibleLimit((prev) => prev + 80)}
              className="px-4 py-2 rounded-lg text-[12.5px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
            >
              Show more ({remainingCount} remaining)
            </button>
          </div>
        )}

        {isPaneDragOver && context.mode !== 'trash' && (
          <div className="absolute inset-2 z-20 rounded-lg border-2 border-dashed border-blue-500 bg-blue-50/80 dark:bg-blue-950/60 backdrop-blur-[1px] flex items-center justify-center pointer-events-none">
            <div className="px-4 py-2.5 rounded-lg bg-white dark:bg-slate-900 shadow-sm text-[13.5px] font-medium text-blue-700 dark:text-blue-300 flex items-center gap-2">
              <Upload className="w-4 h-4" />
              <span>Drop to place in {currentFolder?.name || 'this folder'}</span>
            </div>
          </div>
        )}
      </PullToRefresh>
      {touchDragGhost && (
        <div
          style={{
            left: touchDragGhost.x,
            top: touchDragGhost.y - 44,
          }}
          className="fixed z-[90] drag-pop-active pointer-events-none px-3.5 py-1.5 rounded-full bg-[#1D6FD8] text-white text-[12.5px] font-semibold shadow-xl max-w-[220px] truncate"
        >
          Moving {touchDragGhost.label}
        </div>
      )}

      {/* Context Menu */}
      {contextMenu && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setContextMenu(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setContextMenu(null);
            }}
          />
          <div
            role="menu"
            style={{ left: contextMenu.x, top: contextMenu.y }}
            className="fixed z-50 w-52 py-1.5 rounded-xl bg-white dark:bg-[#1E242E] border border-slate-200 dark:border-slate-700 shadow-xl text-[13px] text-slate-700 dark:text-slate-200"
          >
            {context.mode === 'trash' ? (
              <>
                <button
                  onClick={() => {
                    onRestore(contextMenuIds);
                    setContextMenu(null);
                  }}
                  className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-slate-800 text-left"
                >
                  <RotateCcw className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span>Restore</span>
                </button>
                <button
                  onClick={() => {
                    onDeletePermanent(contextMenuIds);
                    setContextMenu(null);
                  }}
                  className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-red-50 dark:hover:bg-red-500/10 text-red-600 dark:text-red-400 text-left"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Delete Permanently</span>
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={() => {
                    onOpenNode(contextMenu.node, visibleFiles);
                    setContextMenu(null);
                  }}
                  className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-slate-800 text-left font-medium"
                >
                  {contextMenu.node.kind === 'folder' ? (
                    <FolderOpen className="w-4 h-4 text-amber-500" />
                  ) : (
                    <Eye className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  )}
                  <span>{contextMenu.node.kind === 'folder' ? 'Open' : 'Preview'}</span>
                </button>
                <div className="my-1 border-t border-slate-100 dark:border-slate-700/80" />
                <button
                  onClick={() => {
                    onCopy(contextMenuIds);
                    setContextMenu(null);
                  }}
                  className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-slate-800 text-left"
                >
                  <ClipboardCopy className="w-4 h-4 text-slate-400" />
                  <span>Copy</span>
                </button>
                <button
                  onClick={() => {
                    onCut(contextMenuIds);
                    setContextMenu(null);
                  }}
                  className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-slate-800 text-left"
                >
                  <Scissors className="w-4 h-4 text-slate-400" />
                  <span>Cut</span>
                </button>
                <button
                  onClick={() => {
                    onMoveTo(contextMenuIds);
                    setContextMenu(null);
                  }}
                  className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-slate-800 text-left"
                >
                  <FolderInput className="w-4 h-4 text-slate-400" />
                  <span>Move to…</span>
                </button>
                <button
                  onClick={() => {
                    onCopyTo(contextMenuIds);
                    setContextMenu(null);
                  }}
                  className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-slate-800 text-left"
                >
                  <FolderOpen className="w-4 h-4 text-slate-400" />
                  <span>Copy to…</span>
                </button>
                <div className="my-1 border-t border-slate-100 dark:border-slate-700/80" />
                {contextMenuIds.length === 1 && (
                  <button
                    onClick={() => {
                      onRename(contextMenu.node);
                      setContextMenu(null);
                    }}
                    className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-slate-800 text-left"
                  >
                    <Edit3 className="w-4 h-4 text-slate-400" />
                    <span>Rename</span>
                  </button>
                )}
                <button
                  onClick={() => {
                    onToggleStar(contextMenu.node.id);
                    setContextMenu(null);
                  }}
                  className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-slate-800 text-left"
                >
                  <Star
                    className={`w-4 h-4 ${
                      contextMenu.node.starred
                        ? 'text-amber-500 fill-amber-400'
                        : 'text-slate-400'
                    }`}
                  />
                  <span>{contextMenu.node.starred ? 'Remove Favorite' : 'Add to Favorites'}</span>
                </button>
                {contextMenuIds.length === 1 &&
                  contextMenu.node.kind === 'folder' &&
                  onTogglePinFolder && (
                    <button
                      onClick={() => {
                        onTogglePinFolder(contextMenu.node);
                        setContextMenu(null);
                      }}
                      className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-slate-800 text-left"
                    >
                      {pinnedFolderIds?.has(contextMenu.node.id) ? (
                        <>
                          <PinOff className="w-4 h-4 text-amber-500" />
                          <span>Unpin Folder</span>
                        </>
                      ) : (
                        <>
                          <Pin className="w-4 h-4 text-slate-400" />
                          <span>Pin to Sidebar</span>
                        </>
                      )}
                    </button>
                  )}
                {onShare && (
                  <button
                    onClick={() => {
                      onShare(contextMenuIds);
                      setContextMenu(null);
                    }}
                    className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-slate-800 text-left"
                  >
                    <Share2 className="w-4 h-4 text-slate-400" />
                    <span>Share</span>
                  </button>
                )}
                <button
                  onClick={() => {
                    onCompress(contextMenuIds);
                    setContextMenu(null);
                  }}
                  className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-slate-800 text-left"
                >
                  <Archive className="w-4 h-4 text-orange-500" />
                  <span>Compress</span>
                </button>
                {contextMenu.node.kind === 'file' &&
                  onOpenAsZip &&
                  (contextMenu.node.isZipLike || isKnownZipExtension(contextMenu.node.name)) && (
                    <button
                      onClick={() => {
                        onOpenAsZip(contextMenu.node);
                        setContextMenu(null);
                      }}
                      className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-slate-800 text-left"
                    >
                      <Archive className="w-4 h-4 text-orange-500" />
                      <span>Open as Folder (ZIP)</span>
                    </button>
                  )}
                {contextMenu.node.kind === 'file' &&
                  (getExtension(contextMenu.node.name) === 'zip' || contextMenu.node.isZipLike) &&
                  (contextMenu.node.hasBlob || contextMenu.node.nativePath) && (
                    <button
                      onClick={() => {
                        onExtract(contextMenu.node);
                        setContextMenu(null);
                      }}
                      className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-slate-800 text-left"
                    >
                      <FolderOpen className="w-4 h-4 text-orange-500" />
                      <span>Extract Here</span>
                    </button>
                  )}
                {contextMenuIds.length === 1 && (
                  <button
                    onClick={() => {
                      onProperties(contextMenu.node);
                      setContextMenu(null);
                    }}
                    className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-slate-800 text-left"
                  >
                    <Info className="w-4 h-4 text-slate-400" />
                    <span>Properties</span>
                  </button>
                )}
                <div className="my-1 border-t border-slate-100 dark:border-slate-700/80" />
                <button
                  onClick={() => {
                    onTrash(contextMenuIds);
                    setContextMenu(null);
                  }}
                  className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-red-50 dark:hover:bg-red-500/10 text-red-600 dark:text-red-400 text-left"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Delete</span>
                </button>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
};
