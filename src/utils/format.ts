import { FileCategory, FileNode } from '../types/fs';

export const CATEGORY_LABELS: Record<FileCategory, string> = {
  images: 'Images',
  audio: 'Audio',
  videos: 'Videos',
  documents: 'Documents',
  archives: 'Archives',
  apks: 'APKs',
  other: 'Other',
};

export function getExtension(name: string): string {
  const dot = name.lastIndexOf('.');
  if (dot <= 0 || dot === name.length - 1) return '';
  return name.slice(dot + 1).toLowerCase();
}

export const KNOWN_ZIP_EXTENSIONS = new Set([
  'zip', 'zipx', 'jar', 'war', 'ear', 'aar', 'whl',
  'mcpack', 'mcaddon', 'mcworld', 'mctemplate',
  'cbz', 'fps', 'epub', 'kmz', 'crx', 'xpi', 'ipa', 'pk3', 'pk4',
  'xapk', 'apkm', 'apks', 'theme', 'sketch', 'fig',
  'docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp',
]);

export const BROWSABLE_ZIP_EXTENSIONS = new Set([
  'zip', 'zipx', 'jar', 'war', 'ear', 'aar', 'whl',
  'mcpack', 'mcaddon', 'mcworld', 'mctemplate',
  'epub', 'kmz', 'crx', 'xpi', 'ipa', 'pk3', 'pk4',
  'xapk', 'apkm', 'apks', 'theme',
]);

export function isKnownZipExtension(name: string): boolean {
  return KNOWN_ZIP_EXTENSIONS.has(getExtension(name));
}

export function isAutoBrowsableZipExtension(name: string): boolean {
  return BROWSABLE_ZIP_EXTENSIONS.has(getExtension(name));
}

export function isHiddenFile(name: string): boolean {
  return name.startsWith('.');
}

export function detectCategory(name: string, mimeType = ''): FileCategory {
  const ext = getExtension(name);
  const mime = mimeType.toLowerCase();

  if (
    mime.startsWith('image/') ||
    ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp', 'heic', 'avif'].includes(ext)
  ) {
    return 'images';
  }
  if (
    mime.startsWith('audio/') ||
    ['mp3', 'wav', 'flac', 'aac', 'm4a', 'ogg', 'opus'].includes(ext)
  ) {
    return 'audio';
  }
  if (
    mime.startsWith('video/') ||
    ['mp4', 'mkv', 'mov', 'webm', 'avi', 'm4v'].includes(ext)
  ) {
    return 'videos';
  }
  if (ext === 'apk' || mime === 'application/vnd.android.package-archive') {
    return 'apks';
  }
  if (ext === 'fps' || mime === 'application/vnd.foliopress.book+zip') {
    return 'documents';
  }
  if (
    ['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz'].includes(ext) ||
    mime.includes('zip') ||
    mime.includes('compressed') ||
    mime.includes('tar')
  ) {
    return 'archives';
  }
  if (
    mime.startsWith('text/') ||
    mime === 'application/pdf' ||
    mime === 'application/json' ||
    mime === 'application/xml' ||
    [
      'pdf',
      'doc',
      'docx',
      'xls',
      'xlsx',
      'ppt',
      'pptx',
      'txt',
      'md',
      'csv',
      'json',
      'xml',
      'yaml',
      'yml',
      'log',
      'ini',
      'cfg',
      'conf',
      'js',
      'ts',
      'tsx',
      'jsx',
      'html',
      'css',
      'py',
      'java',
      'kt',
      'sh',
      'sql',
      'rtf',
    ].includes(ext)
  ) {
    return 'documents';
  }
  return 'other';
}

export const CODE_EXTENSIONS = new Set([
  'json', 'jsonc', 'geojson', 'js', 'mjs', 'cjs', 'jsx', 'ts', 'mts', 'cts', 'tsx',
  'html', 'htm', 'xhtml', 'css', 'scss', 'sass', 'less',
  'xml', 'svg', 'xsl', 'plist', 'xaml', 'gradle', 'groovy',
  'yaml', 'yml', 'toml', 'ini', 'cfg', 'conf', 'properties', 'env', 'editorconfig',
  'sh', 'bash', 'zsh', 'fish', 'ps1', 'bat', 'cmd',
  'py', 'pyw', 'pyi', 'rb', 'php', 'pl', 'lua', 'r',
  'java', 'kt', 'kts', 'scala', 'swift', 'dart', 'go', 'rs',
  'c', 'h', 'cpp', 'cc', 'cxx', 'hpp', 'hh', 'cs', 'fs',
  'sql', 'prisma', 'graphql', 'gql', 'proto', 'dockerfile', 'makefile',
  'md', 'mdx', 'markdown', 'rst', 'tex', 'csv', 'tsv', 'log', 'txt',
  'gitignore', 'gitattributes', 'npmrc', 'babelrc', 'prettierrc', 'eslintrc',
  'nomedia', 'ex_preferences',
]);

export function getEffectiveExtension(name: string): string {
  const lower = name.toLowerCase();
  if (lower === 'dockerfile' || lower.startsWith('dockerfile.')) return 'dockerfile';
  if (lower === 'makefile' || lower === 'gnumakefile') return 'makefile';
  if (lower === '.env' || lower.startsWith('.env.')) return 'env';
  if (lower === '.gitignore') return 'gitignore';
  if (lower === '.ex_preferences') return 'ex_preferences';
  if (lower === '.nomedia') return 'nomedia';
  if (lower.startsWith('.') && !lower.slice(1).includes('.')) {
    return lower.slice(1);
  }
  return getExtension(name);
}

export function isTextEditable(node: FileNode): boolean {
  if (node.kind !== 'file') return false;
  if (typeof node.textContent === 'string') return true;
  const rawExt = getExtension(node.name);
  const ext = getEffectiveExtension(node.name);
  if (
    node.mimeType.startsWith('text/') ||
    node.mimeType === 'application/json' ||
    node.mimeType === 'application/xml' ||
    node.mimeType === 'application/javascript' ||
    node.mimeType === 'application/typescript' ||
    node.mimeType === 'image/svg+xml'
  ) {
    return true;
  }
  if (CODE_EXTENSIONS.has(ext)) return true;
  // Files without any "." extension default to plain text reader/editor
  if (
    rawExt === '' &&
    !node.mimeType.startsWith('image/') &&
    !node.mimeType.startsWith('audio/') &&
    !node.mimeType.startsWith('video/') &&
    node.mimeType !== 'application/pdf' &&
    node.mimeType !== 'application/vnd.android.package-archive'
  ) {
    return true;
  }
  return false;
}

export function isCodeLanguage(name: string): boolean {
  const ext = getEffectiveExtension(name);
  return !['txt', 'log', 'nomedia'].includes(ext) && CODE_EXTENSIONS.has(ext);
}

export function isSpreadsheetFile(node: FileNode): boolean {
  const ext = getEffectiveExtension(node.name);
  return ['csv', 'tsv', 'xlsx', 'xls', 'ods'].includes(ext);
}

export function isDocxFile(node: FileNode): boolean {
  const ext = getEffectiveExtension(node.name);
  return ext === 'docx' || node.mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
}

export function isPdfFile(node: FileNode): boolean {
  const ext = getEffectiveExtension(node.name);
  return ext === 'pdf' || node.mimeType === 'application/pdf';
}

export function isGlbFile(node: FileNode): boolean {
  const ext = getExtension(node.name);
  return ext === 'glb' || ext === 'gltf' || node.mimeType === 'model/gltf-binary' || node.mimeType === 'model/gltf+json';
}

export function isCbzFile(node: FileNode): boolean {
  const ext = getExtension(node.name);
  return ext === 'cbz' || node.mimeType === 'application/vnd.comicbook+zip' || node.mimeType === 'application/x-cbz';
}

export function isFpsFile(node: FileNode): boolean {
  const ext = getExtension(node.name);
  return ext === 'fps' || node.mimeType?.toLowerCase() === 'application/vnd.foliopress.book+zip';
}

export function isSvgFile(node: FileNode): boolean {
  const ext = getExtension(node.name);
  return ext === 'svg' || node.mimeType === 'image/svg+xml';
}

export const ROM_EXTENSIONS = new Set([
  'nes', 'unf', 'fds',
  'sfc', 'smc', 'fig',
  'gb', 'gbc', 'gba', 'agb',
  'md', 'gen', 'smd', 'gg', 'sms',
  'n64', 'z64', 'v64',
  'a26', 'a78', 'lnx',
  'iso', 'cue', 'chd', 'pbp', 'cso',
  'nds', 'psp',
]);

export function isRomFile(node: FileNode): boolean {
  return ROM_EXTENSIONS.has(getExtension(node.name));
}

export function getLanguageLabel(name: string): string {
  const ext = getEffectiveExtension(name);
  const labels: Record<string, string> = {
    json: 'JSON', jsonc: 'JSON', geojson: 'GeoJSON',
    js: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript', jsx: 'JSX',
    ts: 'TypeScript', mts: 'TypeScript', cts: 'TypeScript', tsx: 'TSX',
    html: 'HTML', htm: 'HTML', xhtml: 'HTML',
    css: 'CSS', scss: 'SCSS', sass: 'Sass', less: 'Less',
    xml: 'XML', svg: 'SVG', plist: 'XML Plist', xaml: 'XAML',
    yaml: 'YAML', yml: 'YAML', toml: 'TOML',
    ini: 'INI', cfg: 'Config', conf: 'Config', properties: 'Properties',
    ex_preferences: 'Config', env: 'Env',
    sh: 'Shell', bash: 'Bash', zsh: 'Zsh', fish: 'Fish', ps1: 'PowerShell', bat: 'Batch', cmd: 'Batch',
    py: 'Python', pyw: 'Python', pyi: 'Python',
    rb: 'Ruby', php: 'PHP', pl: 'Perl', lua: 'Lua', r: 'R',
    java: 'Java', kt: 'Kotlin', kts: 'Kotlin', scala: 'Scala', swift: 'Swift', dart: 'Dart',
    go: 'Go', rs: 'Rust',
    c: 'C', h: 'C Header', cpp: 'C++', cc: 'C++', cxx: 'C++', hpp: 'C++ Header',
    cs: 'C#', fs: 'F#',
    sql: 'SQL', prisma: 'Prisma', graphql: 'GraphQL', gql: 'GraphQL', proto: 'Protobuf',
    dockerfile: 'Dockerfile', makefile: 'Makefile',
    md: 'Markdown', mdx: 'MDX', markdown: 'Markdown',
    csv: 'CSV', tsv: 'TSV', log: 'Log', txt: 'Plain Text',
    gitignore: 'Git Ignore', nomedia: 'NoMedia',
  };
  return labels[ext] || 'Plain Text';
}

export function inferMimeType(name: string): string {
  const ext = getExtension(name);
  const map: Record<string, string> = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    gif: 'image/gif',
    webp: 'image/webp',
    svg: 'image/svg+xml',
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    flac: 'audio/flac',
    m4a: 'audio/mp4',
    ogg: 'audio/ogg',
    mp4: 'video/mp4',
    webm: 'video/webm',
    mov: 'video/quicktime',
    mkv: 'video/x-matroska',
    pdf: 'application/pdf',
    txt: 'text/plain',
    md: 'text/markdown',
    json: 'application/json',
    csv: 'text/csv',
    html: 'text/html',
    css: 'text/css',
    js: 'text/javascript',
    ts: 'text/typescript',
    xml: 'application/xml',
    zip: 'application/zip',
    rar: 'application/vnd.rar',
    '7z': 'application/x-7z-compressed',
    tar: 'application/x-tar',
    gz: 'application/gzip',
    apk: 'application/vnd.android.package-archive',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    glb: 'model/gltf-binary',
    gltf: 'model/gltf+json',
    cbz: 'application/vnd.comicbook+zip',
    cbr: 'application/vnd.comicbook-rar',
    fps: 'application/vnd.foliopress.book+zip',
    nes: 'application/x-nes-rom',
    sfc: 'application/x-snes-rom',
    smc: 'application/x-snes-rom',
    gb: 'application/x-gameboy-rom',
    gbc: 'application/x-gameboy-color-rom',
    gba: 'application/x-gba-rom',
    gen: 'application/x-genesis-rom',
    n64: 'application/x-n64-rom',
    z64: 'application/x-n64-rom',
    a26: 'application/x-atari-2600-rom',
  };
  return map[ext] || 'application/octet-stream';
}

export function formatBytes(bytes: number, decimals = 1): string {
  if (bytes <= 0) return '0 B';
  const k = 1024;
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), units.length - 1);
  const value = bytes / Math.pow(k, i);
  return `${i === 0 ? Math.round(value) : value.toFixed(decimals)} ${units[i]}`;
}

export function formatDateShort(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (sameDay) {
    return `Today ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  }

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate();

  if (isYesterday) {
    return `Yesterday ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  }

  return date.toLocaleDateString([], {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function formatDateExact(timestamp: number): string {
  return new Date(timestamp).toLocaleString([], {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function resolveUniqueName(
  desiredName: string,
  siblingNames: Set<string>,
  isFolder: boolean
): string {
  if (!siblingNames.has(desiredName)) return desiredName;
  const dot = !isFolder ? desiredName.lastIndexOf('.') : -1;
  const base = dot > 0 ? desiredName.slice(0, dot) : desiredName;
  const ext = dot > 0 ? desiredName.slice(dot) : '';
  let counter = 1;
  while (siblingNames.has(`${base} (${counter})${ext}`)) {
    counter++;
  }
  return `${base} (${counter})${ext}`;
}

export function buildNodePath(nodeId: string, nodesById: Record<string, FileNode>): string {
  const start = nodesById[nodeId];
  if (start?.nativePath) return start.nativePath;
  const parts: string[] = [];
  let current: FileNode | undefined = start;
  let guard = 0;
  while (current && guard < 100) {
    if (current.parentId === null) {
      parts.unshift(
        current.volumeId === 'sdcard' ? '/storage/sdcard1' : '/storage/emulated/0'
      );
      break;
    }
    parts.unshift(current.name);
    current = nodesById[current.parentId];
    guard++;
  }
  if (parts.length === 0) return '/storage/emulated/0';
  if (parts.length === 1) return parts[0];
  return `${parts[0]}/${parts.slice(1).join('/')}`;
}

export function findNodeByPath(
  rawPath: string,
  nodes: FileNode[]
): FileNode | null {
  const cleaned = rawPath.trim().replace(/\/+/g, '/').replace(/\/$/, '');
  if (!cleaned) return null;

  let rootId: string | null = null;
  let relative = '';

  if (cleaned === '/storage/emulated/0' || cleaned === '/' || cleaned === '/internal') {
    rootId = 'root-internal';
  } else if (cleaned.startsWith('/storage/emulated/0/')) {
    rootId = 'root-internal';
    relative = cleaned.slice('/storage/emulated/0/'.length);
  } else if (cleaned === '/storage/sdcard1' || cleaned === '/sdcard') {
    rootId = 'root-sdcard';
  } else if (cleaned.startsWith('/storage/sdcard1/')) {
    rootId = 'root-sdcard';
    relative = cleaned.slice('/storage/sdcard1/'.length);
  } else {
    return null;
  }

  let current = nodes.find((n) => n.id === rootId && !n.trashed) || null;
  if (!current || !relative) return current;

  const segments = relative.split('/').filter(Boolean);
  for (const seg of segments) {
    const next = nodes.find(
      (n) =>
        !n.trashed &&
        n.parentId === current!.id &&
        n.name.toLowerCase() === seg.toLowerCase()
    );
    if (!next) return null;
    current = next;
  }
  return current;
}

export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function computeSha256Hex(blob: Blob): Promise<string> {
  try {
    const buffer = await blob.arrayBuffer();
    const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return '';
  }
}

export function createNodeId(prefix = 'n'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
