import JSZip from 'jszip';
import { FileNode } from '../types/fs';
import { getBlob } from '../db/storage';
import { createNodeId, detectCategory, inferMimeType } from './format';

export interface ZipEntryInfo {
  name: string;
  size: number;
  isDir: boolean;
  date: Date;
}

async function resolveFileBytes(node: FileNode): Promise<Blob | string | null> {
  if (node.hasBlob) {
    const blob = await getBlob(node.id);
    if (blob) return blob;
  }
  if (typeof node.textContent === 'string') {
    return node.textContent;
  }
  if (node.previewUrl) {
    try {
      const res = await fetch(node.previewUrl);
      if (res.ok) return await res.blob();
    } catch {
      // fall through
    }
  }
  return `Sample placeholder for ${node.name} (${node.size} bytes metadata).\n`;
}

export async function createZipFromNodes(
  targetIds: string[],
  allNodes: FileNode[]
): Promise<{ blob: Blob; size: number }> {
  const zip = new JSZip();

  const addRecursive = async (node: FileNode, prefix: string) => {
    const entryPath = prefix ? `${prefix}/${node.name}` : node.name;
    if (node.kind === 'folder') {
      const folder = zip.folder(entryPath);
      const children = allNodes.filter((n) => !n.trashed && n.parentId === node.id);
      if (children.length === 0 && folder) {
        // Keep empty folder entry in archive
        return;
      }
      for (const child of children) {
        await addRecursive(child, entryPath);
      }
    } else {
      const data = await resolveFileBytes(node);
      if (data !== null) {
        zip.file(entryPath, data);
      }
    }
  };

  for (const id of targetIds) {
    const node = allNodes.find((n) => n.id === id);
    if (node) {
      await addRecursive(node, '');
    }
  }

  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  return { blob, size: blob.size };
}

export async function inspectZipBlob(blob: Blob): Promise<ZipEntryInfo[]> {
  const zip = await JSZip.loadAsync(blob);
  const entries: ZipEntryInfo[] = [];
  zip.forEach((relativePath, file) => {
    entries.push({
      name: relativePath,
      size: (file as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0,
      isDir: file.dir,
      date: file.date,
    });
  });
  return entries.sort((a, b) => a.name.localeCompare(b.name));
}

export async function extractZipBlob(
  blob: Blob,
  parentId: string,
  volumeId: 'internal' | 'sdcard'
): Promise<{ nodes: FileNode[]; blobs: Array<{ id: string; blob: Blob }> }> {
  const zip = await JSZip.loadAsync(blob);
  const folderIdMap = new Map<string, string>();
  const newNodes: FileNode[] = [];
  const newBlobs: Array<{ id: string; blob: Blob }> = [];
  const now = Date.now();

  const ensureFolder = (folderPath: string): string => {
    const normalized = folderPath.replace(/\/+$/, '');
    if (!normalized) return parentId;
    const existing = folderIdMap.get(normalized);
    if (existing) return existing;

    const parts = normalized.split('/');
    const name = parts.pop()!;
    const parentPath = parts.join('/');
    const resolvedParentId = ensureFolder(parentPath);

    const id = createNodeId('dir');
    folderIdMap.set(normalized, id);
    newNodes.push({
      id,
      name,
      kind: 'folder',
      parentId: resolvedParentId,
      volumeId,
      size: 0,
      mimeType: 'inode/directory',
      createdAt: now,
      modifiedAt: now,
    });
    return id;
  };

  const entries = Object.values(zip.files);
  for (const entry of entries) {
    if (entry.dir) {
      ensureFolder(entry.name);
      continue;
    }
    const cleanPath = entry.name.replace(/^\/+/, '');
    const parts = cleanPath.split('/');
    const fileName = parts.pop()!;
    if (!fileName) continue;
    const dirPath = parts.join('/');
    const targetParentId = ensureFolder(dirPath);

    const extractedBlob = await entry.async('blob');
    const id = createNodeId('file');
    const mimeType = inferMimeType(fileName);
    const category = detectCategory(fileName, mimeType);
    const isText = mimeType.startsWith('text/') || mimeType === 'application/json';
    let textContent: string | undefined;
    if (isText && extractedBlob.size < 250 * 1024) {
      textContent = await extractedBlob.text();
    }

    newNodes.push({
      id,
      name: fileName,
      kind: 'file',
      parentId: targetParentId,
      volumeId,
      size: extractedBlob.size,
      mimeType,
      category,
      createdAt: now,
      modifiedAt: entry.date ? entry.date.getTime() : now,
      hasBlob: true,
      textContent,
    });
    newBlobs.push({ id, blob: extractedBlob });
  }

  return { nodes: newNodes, blobs: newBlobs };
}
