export type FileCategory =
  | 'images'
  | 'audio'
  | 'videos'
  | 'documents'
  | 'archives'
  | 'apks'
  | 'other';

export type NodeKind = 'folder' | 'file';

export type StorageVolumeId = 'internal' | 'sdcard';

export interface ApkMetadata {
  packageName: string;
  versionName: string;
  versionCode: number;
  minSdk: string;
  permissions: string[];
}

export interface FileNode {
  id: string;
  name: string;
  kind: NodeKind;
  parentId: string | null;
  volumeId: StorageVolumeId;
  size: number; // bytes
  mimeType: string;
  category?: FileCategory;
  createdAt: number;
  modifiedAt: number;
  starred?: boolean;
  trashed?: boolean;
  trashedAt?: number;
  originalParentId?: string | null;
  /** True when binary content is stored in IndexedDB under node.id */
  hasBlob?: boolean;
  /** Inline text content for lightweight editable text files */
  textContent?: string;
  /** Bundled preview asset URL (for starter photos) */
  previewUrl?: string;
  /** Optional APK inspection metadata */
  apkMeta?: ApkMetadata;
  /** Optional media duration label for sample audio/video files */
  durationLabel?: string;
  /** Optional image dimension metadata */
  dimensions?: string;
  /** Flag marking virtual sample files that can synthesize downloadable content */
  isSample?: boolean;
  /** Absolute Android filesystem path when running inside native APK */
  nativePath?: string;
  /** Original path or Recycle Bin entry ID for native Recycle Bin items */
  originalPath?: string;
  recycleBinId?: string;
  /** Child counts reported directly by Android filesystem so unopened folders show real counts */
  itemCount?: number;
  visibleItemCount?: number;
  /** True when file header matches PK zip format (even with custom extension) */
  isZipLike?: boolean;
}

export type NavSection =
  | 'home'
  | 'internal'
  | 'sdcard'
  | 'images'
  | 'audio'
  | 'videos'
  | 'documents'
  | 'archives'
  | 'apks'
  | 'downloads'
  | 'favorites'
  | 'recent'
  | 'trash'
  | 'analyzer'
  | 'apps'
  | 'tools'
  | 'retro';

export type ViewMode = 'list' | 'grid';
export type ItemSize = 'sm' | 'md' | 'lg';
export type SortKey = 'name' | 'size' | 'modifiedAt' | 'type';
export type SortDir = 'asc' | 'desc';

export interface ClipboardState {
  mode: 'copy' | 'cut';
  nodeIds: string[];
}

export interface ClipboardEntry {
  id: string;
  mode: 'copy' | 'cut';
  nodeIds: string[];
  label: string;
  count: number;
  createdAt: number;
}

export interface FolderSortPref {
  sortKey: SortKey;
  sortDir: SortDir;
  viewMode?: ViewMode;
  itemSize?: ItemSize;
}

export interface PinnedFolder {
  id: string;
  name: string;
  nativePath?: string;
  volumeId: StorageVolumeId;
}

export interface AppSettings {
  theme: 'light' | 'dark';
  viewMode: ViewMode;
  itemSize: ItemSize;
  sortKey: SortKey;
  sortDir: SortDir;
  folderSorts?: Record<string, FolderSortPref>;
  pinnedFolders?: PinnedFolder[];
  showHidden: boolean;
  dualPane: boolean;
}

export interface StorageVolumeInfo {
  id: StorageVolumeId;
  label: string;
  rootPath: string;
  rootId: string;
  /** Nominal total capacity in bytes for realistic usage visualization */
  capacityBytes: number;
  /** Reserved OS/system overhead bytes so Internal Storage reflects realistic device use */
  systemReservedBytes: number;
  /** Real used bytes from Android StatFs when available */
  realUsedBytes?: number;
  /** Real free bytes from Android StatFs when available */
  realFreeBytes?: number;
}
