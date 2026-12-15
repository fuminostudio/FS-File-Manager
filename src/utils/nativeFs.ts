import { FileCategory, FileNode, StorageVolumeId, StorageVolumeInfo } from '../types/fs';
import { detectCategory, inferMimeType } from './format';

export interface NativePermissionBridge {
  isAndroid?: () => boolean;
  hasStoragePermission?: () => boolean;
  requestStoragePermission?: () => void;
  openAllFilesAccessSettings?: () => void;
  getStorageRoots?: () => string;
  listDirectory?: (dirPath: string) => string;
  createFolder?: (parentPath: string, name: string) => string;
  createFile?: (parentPath: string, name: string) => string;
  renameItem?: (itemPath: string, newName: string) => string;
  deleteItem?: (itemPath: string) => string;
  moveItem?: (srcPath: string, destDirPath: string) => string;
  copyItem?: (srcPath: string, destDirPath: string) => string;
  readTextFile?: (filePath: string, maxBytes: number) => string;
  writeTextFile?: (filePath: string, content: string) => string;
  readFileBase64?: (filePath: string, maxBytes: number) => string;
  writeFileBase64?: (dirPath: string, fileName: string, base64: string) => string;
  openFileExternally?: (filePath: string, mimeType: string) => string;
  scanCategory?: (category: string, maxResults: number) => string;
  getMediaServerInfo?: () => string;
  installApk?: (filePath: string) => string;
  listZipEntries?: (zipPath: string) => string;
  extractZipEntryAndInstallApk?: (zipPath: string, entryName: string) => string;
  moveToRecycleBin?: (itemPath: string) => string;
  listRecycleBin?: () => string;
  restoreFromRecycleBin?: (id: string) => string;
  deleteRecycleBinItem?: (id: string) => string;
  emptyRecycleBin?: () => string;
  purgeExpiredRecycleBin?: () => string;
  listInstalledApps?: () => string;
  launchApp?: (packageName: string) => string;
  openAppInfo?: (packageName: string) => string;
  uninstallApp?: (packageName: string) => string;
  backupAppApk?: (packageName: string) => string;
  setImmersiveFullscreen?: (enabled: boolean) => void;
  isZipArchive?: (filePath: string) => boolean;
  readZipEntryText?: (zipPath: string, entryName: string, maxBytes: number) => string;
  extractZipEntryToCache?: (zipPath: string, entryName: string) => string;
  analyzeFolder?: (dirPath: string) => string;
  shareFiles?: (pathsJson: string) => string;
  getApkInfo?: (filePath: string) => string;
  getZipApkInfo?: (zipPath: string, entryName: string) => string;
  extractZipEntriesToDir?: (zipPath: string, entryPathsJson: string, destDirPath: string) => string;
}

declare global {
  interface Window {
    FSNativeBridge?: NativePermissionBridge;
    __fsHandleBack?: () => boolean;
  }
}

export interface NativeDirEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  modifiedAt: number;
  readable?: boolean;
  itemCount?: number;
  visibleItemCount?: number;
  isZipLike?: boolean;
}

export interface FolderAnalyzeEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  category: FileCategory;
  modifiedAt: number;
  dupHash?: string;
}

export interface FolderAnalyzeResult {
  ok: boolean;
  totalBytes: number;
  fileCount: number;
  folderCount: number;
  items: FolderAnalyzeEntry[];
  allFiles?: FolderAnalyzeEntry[];
  error?: string;
}

export interface InstalledAppInfo {
  packageName: string;
  label: string;
  versionName: string;
  versionCode: number;
  isSystem: boolean;
  size: number;
  installedAt: number;
  updatedAt: number;
  apkPath: string;
  canLaunch: boolean;
}

interface NativeResult<T = unknown> {
  ok: boolean;
  error?: string;
  items?: T;
  path?: string;
  content?: string;
  truncated?: boolean;
  base64?: string;
  size?: number;
  baseUrl?: string;
  token?: string;
  needsPermission?: boolean;
  purged?: number;
  id?: string;
  info?: NativeApkInfo;
  cachedPath?: string;
  count?: number;
}

export interface NativeApkInfo {
  label: string;
  packageName: string;
  versionName: string;
  versionCode: number;
  minSdk?: string;
  targetSdk?: string;
  size: number;
  modifiedAt: number;
  permissions: string[];
}

export interface NativeRecycleEntry {
  id: string;
  name: string;
  originalPath: string;
  isDirectory: boolean;
  size: number;
  trashedAt: number;
}

export interface NativeZipEntry {
  name: string;
  size: number;
  compressedSize: number;
  isDir: boolean;
}

interface NativeRootRaw {
  id: string;
  label: string;
  rootPath: string;
  capacityBytes: number;
  freeBytes: number;
  usedBytes: number;
}

const DEFAULT_TEXT_MAX_BYTES = 2 * 1024 * 1024; // 2 MB
const DEFAULT_BINARY_MAX_BYTES = 18 * 1024 * 1024; // 18 MB

export function isNativeFsAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.FSNativeBridge?.listDirectory === 'function';
}

export function isNativeAndroidEnv(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.FSNativeBridge?.isAndroid?.()) return true;
  const cap = (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return Boolean(cap?.isNativePlatform?.());
}

export function nativeNodeId(filePath: string): string {
  return `native:${normalizeNativePath(filePath)}`;
}

export function normalizeNativePath(p: string): string {
  const cleaned = p.replace(/\/+/g, '/');
  if (cleaned.length > 1 && cleaned.endsWith('/')) return cleaned.slice(0, -1);
  return cleaned || '/';
}

export function getNativeParentPath(filePath: string): string | null {
  const norm = normalizeNativePath(filePath);
  const idx = norm.lastIndexOf('/');
  if (idx <= 0) return null;
  return norm.slice(0, idx);
}

function parseResult<T = unknown>(raw?: string): NativeResult<T> {
  if (!raw) return { ok: false, error: 'Bridge unavailable' };
  try {
    return JSON.parse(raw) as NativeResult<T>;
  } catch {
    return { ok: false, error: 'Invalid response from Android bridge' };
  }
}

export function getNativeStorageRoots(): StorageVolumeInfo[] {
  const raw = window.FSNativeBridge?.getStorageRoots?.();
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as NativeRootRaw[];
    if (!Array.isArray(parsed)) return [];
    return parsed.map((r, idx) => {
      const volId: StorageVolumeId = idx === 0 ? 'internal' : 'sdcard';
      return {
        id: volId,
        label: r.label || (volId === 'internal' ? 'Internal Storage' : 'SD Card'),
        rootPath: normalizeNativePath(r.rootPath),
        rootId: nativeNodeId(r.rootPath),
        capacityBytes: Math.max(1, Number(r.capacityBytes) || 0),
        systemReservedBytes: 0,
        realUsedBytes: Math.max(0, Number(r.usedBytes) || 0),
        realFreeBytes: Math.max(0, Number(r.freeBytes) || 0),
      };
    });
  } catch {
    return [];
  }
}

export function listNativeDirectory(dirPath: string): {
  ok: boolean;
  items: NativeDirEntry[];
  error?: string;
} {
  const res = parseResult<NativeDirEntry[]>(window.FSNativeBridge?.listDirectory?.(dirPath));
  return {
    ok: res.ok,
    items: Array.isArray(res.items) ? res.items : [],
    error: res.error,
  };
}

export function createNativeFolder(parentPath: string, name: string): NativeResult {
  return parseResult(window.FSNativeBridge?.createFolder?.(parentPath, name));
}

export function createNativeFile(parentPath: string, name: string): NativeResult {
  return parseResult(window.FSNativeBridge?.createFile?.(parentPath, name));
}

export function renameNativeItem(itemPath: string, newName: string): NativeResult {
  return parseResult(window.FSNativeBridge?.renameItem?.(itemPath, newName));
}

export function deleteNativeItem(itemPath: string): NativeResult {
  return parseResult(window.FSNativeBridge?.deleteItem?.(itemPath));
}

export function moveNativeItem(srcPath: string, destDirPath: string): NativeResult {
  return parseResult(window.FSNativeBridge?.moveItem?.(srcPath, destDirPath));
}

export function copyNativeItem(srcPath: string, destDirPath: string): NativeResult {
  return parseResult(window.FSNativeBridge?.copyItem?.(srcPath, destDirPath));
}

export function readNativeTextFile(
  filePath: string,
  maxBytes = DEFAULT_TEXT_MAX_BYTES
): { ok: boolean; content: string; truncated?: boolean; error?: string } {
  const res = parseResult(window.FSNativeBridge?.readTextFile?.(filePath, maxBytes));
  return {
    ok: res.ok,
    content: typeof res.content === 'string' ? res.content : '',
    truncated: res.truncated,
    error: res.error,
  };
}

export function writeNativeTextFile(filePath: string, content: string): NativeResult {
  return parseResult(window.FSNativeBridge?.writeTextFile?.(filePath, content));
}

export function readNativeFileBlob(
  filePath: string,
  mimeType: string,
  maxBytes = DEFAULT_BINARY_MAX_BYTES
): { ok: boolean; blob?: Blob; error?: string } {
  const res = parseResult(window.FSNativeBridge?.readFileBase64?.(filePath, maxBytes));
  if (!res.ok || !res.base64) {
    return { ok: false, error: res.error || 'Could not read file' };
  }
  try {
    const binStr = atob(res.base64);
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) {
      bytes[i] = binStr.charCodeAt(i);
    }
    return { ok: true, blob: new Blob([bytes], { type: mimeType || 'application/octet-stream' }) };
  } catch {
    return { ok: false, error: 'Failed to decode file bytes' };
  }
}

export async function writeNativeFileBlob(
  dirPath: string,
  fileName: string,
  blob: Blob
): Promise<NativeResult> {
  if (!window.FSNativeBridge?.writeFileBase64) {
    return { ok: false, error: 'Native write unavailable' };
  }
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  const base64 = btoa(binary);
  return parseResult(window.FSNativeBridge.writeFileBase64(dirPath, fileName, base64));
}

export function openNativeFileExternally(filePath: string, mimeType: string): NativeResult {
  return parseResult(window.FSNativeBridge?.openFileExternally?.(filePath, mimeType || '*/*'));
}

export function shareNativeFiles(paths: string[]): NativeResult {
  if (!window.FSNativeBridge?.shareFiles) {
    return { ok: false, error: 'Native share unavailable' };
  }
  return parseResult(window.FSNativeBridge.shareFiles(JSON.stringify(paths)));
}

export function scanNativeCategory(
  category: FileCategory | 'recent',
  maxResults = 200
): NativeDirEntry[] {
  const res = parseResult<NativeDirEntry[]>(
    window.FSNativeBridge?.scanCategory?.(category, maxResults)
  );
  return res.ok && Array.isArray(res.items) ? res.items : [];
}

export function getNativeMediaUrl(filePath: string): string | null {
  if (!window.FSNativeBridge?.getMediaServerInfo) return null;
  const info = parseResult(window.FSNativeBridge.getMediaServerInfo());
  if (!info.ok || !info.baseUrl || !info.token) return null;
  return `${info.baseUrl}/media?token=${encodeURIComponent(info.token)}&path=${encodeURIComponent(
    filePath
  )}`;
}

export function getNativeVideoThumbUrl(filePath: string): string | null {
  if (!window.FSNativeBridge?.getMediaServerInfo) return null;
  const info = parseResult(window.FSNativeBridge.getMediaServerInfo());
  if (!info.ok || !info.baseUrl || !info.token) return null;
  return `${info.baseUrl}/thumb?token=${encodeURIComponent(info.token)}&path=${encodeURIComponent(
    filePath
  )}`;
}

export function getNativeAppIconUrl(packageName: string): string | null {
  if (!window.FSNativeBridge?.getMediaServerInfo) return null;
  const info = parseResult(window.FSNativeBridge.getMediaServerInfo());
  if (!info.ok || !info.baseUrl || !info.token) return null;
  return `${info.baseUrl}/app-icon?token=${encodeURIComponent(info.token)}&pkg=${encodeURIComponent(
    packageName
  )}`;
}

export function getNativeApkIconUrl(filePath: string): string | null {
  if (!window.FSNativeBridge?.getMediaServerInfo) return null;
  const info = parseResult(window.FSNativeBridge.getMediaServerInfo());
  if (!info.ok || !info.baseUrl || !info.token) return null;
  return `${info.baseUrl}/apk-icon?token=${encodeURIComponent(info.token)}&path=${encodeURIComponent(
    filePath
  )}`;
}

export function setNativeImmersiveFullscreen(enabled: boolean): void {
  try {
    window.FSNativeBridge?.setImmersiveFullscreen?.(enabled);
  } catch {
    // ignore
  }
}

export function isNativeZipArchive(filePath: string): boolean {
  try {
    return Boolean(window.FSNativeBridge?.isZipArchive?.(filePath));
  } catch {
    return false;
  }
}

export function readNativeZipEntryText(
  zipPath: string,
  entryName: string,
  maxBytes = 2 * 1024 * 1024
): { ok: boolean; content: string; truncated?: boolean; error?: string } {
  const res = parseResult(window.FSNativeBridge?.readZipEntryText?.(zipPath, entryName, maxBytes));
  return {
    ok: res.ok,
    content: typeof res.content === 'string' ? res.content : '',
    truncated: res.truncated,
    error: res.error,
  };
}

export function extractNativeZipEntryToCache(
  zipPath: string,
  entryName: string
): { ok: boolean; path?: string; error?: string } {
  const res = parseResult(window.FSNativeBridge?.extractZipEntryToCache?.(zipPath, entryName));
  return { ok: res.ok, path: res.path, error: res.error };
}

export function getNativeApkInfo(filePath: string): {
  ok: boolean;
  info?: NativeApkInfo;
  error?: string;
} {
  const res = parseResult(window.FSNativeBridge?.getApkInfo?.(filePath));
  return { ok: res.ok, info: res.info, error: res.error };
}

export function getNativeZipApkInfo(
  zipPath: string,
  entryName: string
): { ok: boolean; info?: NativeApkInfo; cachedPath?: string; error?: string } {
  const res = parseResult(window.FSNativeBridge?.getZipApkInfo?.(zipPath, entryName));
  return { ok: res.ok, info: res.info, cachedPath: res.cachedPath, error: res.error };
}

export function extractNativeZipEntriesToDir(
  zipPath: string,
  entryPaths: string[],
  destDirPath: string
): { ok: boolean; count?: number; error?: string } {
  const res = parseResult(
    window.FSNativeBridge?.extractZipEntriesToDir?.(
      zipPath,
      JSON.stringify(entryPaths),
      destDirPath
    )
  );
  return { ok: res.ok, count: res.count, error: res.error };
}

export function analyzeNativeFolder(dirPath: string): FolderAnalyzeResult {
  const raw = window.FSNativeBridge?.analyzeFolder?.(dirPath);
  if (!raw) {
    return { ok: false, totalBytes: 0, fileCount: 0, folderCount: 0, items: [], error: 'Bridge unavailable' };
  }
  try {
    const parsed = JSON.parse(raw) as {
      ok: boolean;
      totalBytes?: number;
      fileCount?: number;
      folderCount?: number;
      items?: Array<{
        name: string;
        path: string;
        isDirectory: boolean;
        size: number;
        modifiedAt: number;
        dupHash?: string;
      }>;
      allFiles?: Array<{
        name: string;
        path: string;
        isDirectory: boolean;
        size: number;
        modifiedAt: number;
        dupHash?: string;
      }>;
      error?: string;
    };
    if (!parsed.ok) {
      return {
        ok: false,
        totalBytes: 0,
        fileCount: 0,
        folderCount: 0,
        items: [],
        error: parsed.error || 'Scan failed',
      };
    }
    const mapEntry = (it: {
      name: string;
      path: string;
      isDirectory: boolean;
      size: number;
      modifiedAt: number;
      dupHash?: string;
    }): FolderAnalyzeEntry => ({
      name: it.name,
      path: it.path,
      isDirectory: Boolean(it.isDirectory),
      size: Number(it.size) || 0,
      modifiedAt: Number(it.modifiedAt) || 0,
      category: it.isDirectory ? 'other' : detectCategory(it.name, inferMimeType(it.name)),
      dupHash: it.dupHash || undefined,
    });
    const items: FolderAnalyzeEntry[] = (Array.isArray(parsed.items) ? parsed.items : []).map(mapEntry);
    const allFiles: FolderAnalyzeEntry[] = Array.isArray(parsed.allFiles)
      ? parsed.allFiles.map(mapEntry)
      : items.filter((i) => !i.isDirectory);
    return {
      ok: true,
      totalBytes: Number(parsed.totalBytes) || 0,
      fileCount: Number(parsed.fileCount) || 0,
      folderCount: Number(parsed.folderCount) || 0,
      items,
      allFiles,
    };
  } catch {
    return { ok: false, totalBytes: 0, fileCount: 0, folderCount: 0, items: [], error: 'Parse error' };
  }
}

export function listNativeInstalledApps(): {
  ok: boolean;
  apps: InstalledAppInfo[];
  error?: string;
} {
  const res = parseResult<InstalledAppInfo[]>(window.FSNativeBridge?.listInstalledApps?.());
  return {
    ok: res.ok,
    apps: Array.isArray(res.items) ? res.items : [],
    error: res.error,
  };
}

export function launchNativeApp(packageName: string): NativeResult {
  return parseResult(window.FSNativeBridge?.launchApp?.(packageName));
}

export function openNativeAppInfo(packageName: string): NativeResult {
  return parseResult(window.FSNativeBridge?.openAppInfo?.(packageName));
}

export function uninstallNativeApp(packageName: string): NativeResult {
  return parseResult(window.FSNativeBridge?.uninstallApp?.(packageName));
}

export function backupNativeAppApk(packageName: string): NativeResult {
  return parseResult(window.FSNativeBridge?.backupAppApk?.(packageName));
}

export function installNativeApk(filePath: string): NativeResult {
  return parseResult(window.FSNativeBridge?.installApk?.(filePath));
}

export function listNativeZipEntries(zipPath: string): {
  ok: boolean;
  entries: NativeZipEntry[];
  error?: string;
} {
  const res = parseResult<NativeZipEntry[]>(window.FSNativeBridge?.listZipEntries?.(zipPath));
  return {
    ok: res.ok,
    entries: Array.isArray(res.items) ? res.items : [],
    error: res.error,
  };
}

export function installNativeApkFromZip(zipPath: string, entryName: string): NativeResult {
  return parseResult(window.FSNativeBridge?.extractZipEntryAndInstallApk?.(zipPath, entryName));
}

export function moveNativeToRecycleBin(itemPath: string): NativeResult {
  return parseResult(window.FSNativeBridge?.moveToRecycleBin?.(itemPath));
}

export function listNativeRecycleBin(): NativeRecycleEntry[] {
  const res = parseResult<NativeRecycleEntry[]>(window.FSNativeBridge?.listRecycleBin?.());
  return res.ok && Array.isArray(res.items) ? res.items : [];
}

export function restoreNativeRecycleBinItem(id: string): NativeResult {
  return parseResult(window.FSNativeBridge?.restoreFromRecycleBin?.(id));
}

export function deleteNativeRecycleBinItem(id: string): NativeResult {
  return parseResult(window.FSNativeBridge?.deleteRecycleBinItem?.(id));
}

export function emptyNativeRecycleBin(): NativeResult {
  return parseResult(window.FSNativeBridge?.emptyRecycleBin?.());
}

export function purgeExpiredNativeRecycleBin(): number {
  const res = parseResult(window.FSNativeBridge?.purgeExpiredRecycleBin?.());
  return typeof res.purged === 'number' ? res.purged : 0;
}

export const RECYCLE_BIN_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export function entryToFileNode(
  entry: NativeDirEntry,
  parentId: string | null,
  volumeId: StorageVolumeId
): FileNode {
  const normPath = normalizeNativePath(entry.path);
  const mimeType = entry.isDirectory ? 'inode/directory' : inferMimeType(entry.name);
  return {
    id: nativeNodeId(normPath),
    name: entry.name,
    kind: entry.isDirectory ? 'folder' : 'file',
    parentId,
    volumeId,
    size: Number(entry.size) || 0,
    mimeType,
    category: entry.isDirectory ? undefined : detectCategory(entry.name, mimeType),
    createdAt: Number(entry.modifiedAt) || Date.now(),
    modifiedAt: Number(entry.modifiedAt) || Date.now(),
    nativePath: normPath,
    itemCount: typeof entry.itemCount === 'number' ? entry.itemCount : undefined,
    visibleItemCount:
      typeof entry.visibleItemCount === 'number' ? entry.visibleItemCount : undefined,
    isZipLike: Boolean(entry.isZipLike),
  };
}
