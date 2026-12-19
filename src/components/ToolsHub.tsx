import React, { useEffect, useMemo, useState } from 'react';
import JSZip from 'jszip';
import {
  AudioLines,
  Check,
  Code2,
  Copy,
  FileCode2,
  Files,
  FolderOpen,
  Image as ImageIcon,
  Info,
  KeyRound,
  Package,
  Save,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { FileNode, StorageVolumeInfo } from '../types/fs';
import { buildNodePath, detectCategory, formatBytes, getExtension } from '../utils/format';
import { InAppFilePickerModal, resolveNodeToFile } from './InAppFilePickerModal';
import { KeystoreTool } from './KeystoreTool';

export type ToolId = 'image' | 'audio' | 'hash' | 'duplicates' | 'text' | 'html2apk' | 'keystore';

export interface DroppedToolFile {
  file: File;
  toolId?: ToolId;
  seq: number;
}

interface ToolsHubProps {
  initialTool?: ToolId;
  droppedFile?: DroppedToolFile | null;
  nodes: FileNode[];
  nodesById: Record<string, FileNode>;
  volumes: StorageVolumeInfo[];
  onLoadFolder?: (folder: FileNode) => void;
  onSaveConvertedFile: (fileName: string, blob: Blob) => Promise<void>;
  onOpenFolder: (folderId: string) => void;
  onDeleteNodes: (ids: string[]) => void;
  onNotify: (msg: string) => void;
}

const TOOL_TABS: Array<{
  id: ToolId;
  label: string;
  desc: string;
  Icon: React.ComponentType<{ className?: string }>;
  colorCls: string;
}> = [
  {
    id: 'image',
    label: 'Image Converter',
    desc: 'PNG, JPG, WebP & resize',
    Icon: ImageIcon,
    colorCls: 'text-sky-500',
  },
  {
    id: 'audio',
    label: 'Audio Converter',
    desc: 'Trim, gain & export WAV',
    Icon: AudioLines,
    colorCls: 'text-violet-500',
  },
  {
    id: 'hash',
    label: 'Hash Verifier',
    desc: 'SHA-1, SHA-256, SHA-512',
    Icon: ShieldCheck,
    colorCls: 'text-emerald-500',
  },
  {
    id: 'duplicates',
    label: 'Duplicates',
    desc: 'Find identical files',
    Icon: Files,
    colorCls: 'text-amber-500',
  },
  {
    id: 'text',
    label: 'Text / JSON / Base64',
    desc: 'Encode, decode & format',
    Icon: Code2,
    colorCls: 'text-indigo-500',
  },
  {
    id: 'html2apk',
    label: 'HTML to APK',
    desc: 'Build Android app project',
    Icon: Package,
    colorCls: 'text-emerald-600 dark:text-emerald-400',
  },
  {
    id: 'keystore',
    label: 'Keystore',
    desc: 'Signing key & Base64',
    Icon: KeyRound,
    colorCls: 'text-amber-500',
  },
];

/** Encode AudioBuffer to uncompressed 16-bit PCM WAV Blob */
function encodeWav(buffer: AudioBuffer, targetRate: number, mono: boolean): Blob {
  const srcRate = buffer.sampleRate;
  const numChannels = mono ? 1 : Math.min(2, buffer.numberOfChannels);
  const ratio = srcRate / targetRate;
  const outLength = Math.max(1, Math.floor(buffer.length / ratio));
  const bytesPerSample = 2;
  const dataSize = outLength * numChannels * bytesPerSample;
  const wav = new ArrayBuffer(44 + dataSize);
  const view = new DataView(wav);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const chData: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c++) chData.push(buffer.getChannelData(c));

  let offset = 44;
  for (let i = 0; i < outLength; i++) {
    const srcIdx = Math.min(buffer.length - 1, Math.floor(i * ratio));
    for (let c = 0; c < numChannels; c++) {
      let sample = 0;
      if (mono && chData.length > 1) {
        for (let k = 0; k < chData.length; k++) sample += chData[k][srcIdx];
        sample /= chData.length;
      } else {
        sample = chData[Math.min(c, chData.length - 1)][srcIdx];
      }
      const clamped = Math.max(-1, Math.min(1, sample));
      view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([wav], { type: 'audio/wav' });
}

function bufToHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function detectToolForFile(file: File): ToolId {
  const ext = getExtension(file.name);
  if (['keystore', 'jks', 'p12', 'pfx'].includes(ext)) return 'keystore';
  if (ext === 'html' || ext === 'htm' || ext === 'xhtml') return 'html2apk';
  const cat = detectCategory(file.name, file.type);
  if (cat === 'images') return 'image';
  if (cat === 'audio') return 'audio';
  if (
    ['txt', 'json', 'csv', 'tsv', 'md', 'xml', 'yaml', 'yml', 'log', 'ini', 'js', 'ts', 'css'].includes(ext)
  ) {
    return 'text';
  }
  return 'hash';
}

export const ToolsHub: React.FC<ToolsHubProps> = ({
  initialTool = 'image',
  droppedFile,
  nodes,
  nodesById,
  volumes,
  onLoadFolder,
  onSaveConvertedFile,
  onOpenFolder,
  onDeleteNodes,
  onNotify,
}) => {
  const [activeTool, setActiveTool] = useState<ToolId>(initialTool);
  const [incomingByTool, setIncomingByTool] = useState<{
    toolId: ToolId;
    file: File;
    seq: number;
  } | null>(null);
  const [dragOverTool, setDragOverTool] = useState<ToolId | null>(null);
  const localSeqRef = React.useRef(1000);

  useEffect(() => {
    setActiveTool(initialTool);
  }, [initialTool]);

  useEffect(() => {
    if (!droppedFile) return;
    const target = droppedFile.toolId || detectToolForFile(droppedFile.file);
    setActiveTool(target);
    setIncomingByTool({ toolId: target, file: droppedFile.file, seq: droppedFile.seq });
  }, [droppedFile?.seq]);

  const dispatchFileToTool = (targetTool: ToolId, file: File) => {
    const tool = targetTool === 'duplicates' ? 'hash' : targetTool;
    setActiveTool(tool);
    localSeqRef.current += 1;
    setIncomingByTool({ toolId: tool, file, seq: localSeqRef.current });
    const label = TOOL_TABS.find((t) => t.id === tool)?.label || 'Tool';
    onNotify(`Loaded "${file.name}" into ${label}`);
  };

  const handleToolCardDrop = async (targetTool: ToolId, e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverTool(null);
    const osFile = e.dataTransfer.files?.[0];
    if (osFile) {
      dispatchFileToTool(targetTool, osFile);
      return;
    }
    const rawIds = e.dataTransfer.getData('application/x-exfm-nodes');
    if (rawIds) {
      try {
        const ids = JSON.parse(rawIds) as string[];
        const node = ids.map((id) => nodesById[id]).find((n) => n && n.kind === 'file');
        if (node) {
          const resolved = await resolveNodeToFile(node);
          if (resolved) dispatchFileToTool(targetTool, resolved);
          else onNotify('Could not read dropped file');
        }
      } catch {
        // ignore invalid payload
      }
    }
  };

  const pickerBaseProps = { nodes, nodesById, volumes, onLoadFolder, onNotify };

  return (
    <div className="max-w-[1040px] mx-auto px-3 sm:px-5 py-4 space-y-4">
      {/* Tool Selector Strip (each tool card also accepts dropped files) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
        {TOOL_TABS.map((t) => {
          const active = activeTool === t.id;
          const isOver = dragOverTool === t.id;
          const canDrop = t.id !== 'duplicates';
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTool(t.id)}
              onDragOver={
                canDrop
                  ? (e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      e.dataTransfer.dropEffect = 'copy';
                      if (dragOverTool !== t.id) setDragOverTool(t.id);
                    }
                  : undefined
              }
              onDragLeave={
                canDrop
                  ? (e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                        setDragOverTool((cur) => (cur === t.id ? null : cur));
                      }
                    }
                  : undefined
              }
              onDrop={canDrop ? (e) => handleToolCardDrop(t.id, e) : undefined}
              className={`text-left p-3 rounded-xl border transition-all ${
                isOver
                  ? 'border-[#1D6FD8] ring-2 ring-blue-500/40 bg-blue-50 dark:bg-blue-500/25 scale-[1.02]'
                  : active
                    ? 'border-[#1D6FD8] bg-blue-50/70 dark:bg-blue-500/15'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#161B22] hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <t.Icon className={`w-5 h-5 ${t.colorCls}`} />
              <div className="mt-2 text-[13px] font-semibold text-slate-900 dark:text-white leading-tight">
                {t.label}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {t.desc}
              </div>
            </button>
          );
        })}
      </div>

      {activeTool === 'image' && (
        <ImageConverterTool
          onSave={onSaveConvertedFile}
          onNotify={onNotify}
          pickerBaseProps={pickerBaseProps}
          incomingFile={incomingByTool?.toolId === 'image' ? incomingByTool : null}
        />
      )}
      {activeTool === 'audio' && (
        <AudioConverterTool
          onSave={onSaveConvertedFile}
          onNotify={onNotify}
          pickerBaseProps={pickerBaseProps}
          incomingFile={incomingByTool?.toolId === 'audio' ? incomingByTool : null}
        />
      )}
      {activeTool === 'hash' && (
        <HashTool
          onNotify={onNotify}
          pickerBaseProps={pickerBaseProps}
          incomingFile={incomingByTool?.toolId === 'hash' ? incomingByTool : null}
        />
      )}
      {activeTool === 'duplicates' && (
        <DuplicateFinderTool
          nodes={nodes}
          nodesById={nodesById}
          onOpenFolder={onOpenFolder}
          onDeleteNodes={onDeleteNodes}
        />
      )}
      {activeTool === 'text' && (
        <TextUtilityTool
          onSave={onSaveConvertedFile}
          onNotify={onNotify}
          incomingFile={incomingByTool?.toolId === 'text' ? incomingByTool : null}
        />
      )}
      {activeTool === 'html2apk' && (
        <HtmlToApkTool
          onSave={onSaveConvertedFile}
          onNotify={onNotify}
          pickerBaseProps={pickerBaseProps}
          incomingFile={incomingByTool?.toolId === 'html2apk' ? incomingByTool : null}
        />
      )}
      {activeTool === 'keystore' && (
        <KeystoreTool
          onSave={onSaveConvertedFile}
          onNotify={onNotify}
          pickerBaseProps={pickerBaseProps}
          incomingFile={incomingByTool?.toolId === 'keystore' ? incomingByTool : null}
        />
      )}
    </div>
  );
};

interface PickerBaseProps {
  nodes: FileNode[];
  nodesById: Record<string, FileNode>;
  volumes: StorageVolumeInfo[];
  onLoadFolder?: (folder: FileNode) => void;
  onNotify: (msg: string) => void;
}

interface IncomingFileProp {
  file: File;
  seq: number;
}

/* ---------- 1. Image Converter ---------- */
const ImageConverterTool: React.FC<{
  onSave: (name: string, blob: Blob) => Promise<void>;
  onNotify: (msg: string) => void;
  pickerBaseProps: PickerBaseProps;
  incomingFile?: IncomingFileProp | null;
}> = ({ onSave, onNotify, pickerBaseProps, incomingFile }) => {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [srcFile, setSrcFile] = useState<File | null>(null);
  const [srcPreview, setSrcPreview] = useState<string | null>(null);
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  const [format, setFormat] = useState<'image/jpeg' | 'image/png' | 'image/webp'>('image/webp');
  const [quality, setQuality] = useState(0.85);
  const [maxWidth, setMaxWidth] = useState(0);
  const [grayscale, setGrayscale] = useState(false);
  const [outBlob, setOutBlob] = useState<Blob | null>(null);
  const [outName, setOutName] = useState('');
  const [busy, setBusy] = useState(false);

  const handlePick = (file?: File) => {
    if (!file) return;
    setSrcFile(file);
    setOutBlob(null);
    const url = URL.createObjectURL(file);
    setSrcPreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return url;
    });
    const img = new Image();
    img.onload = () => setDims({ w: img.naturalWidth, h: img.naturalHeight });
    img.src = url;
  };

  useEffect(() => {
    if (incomingFile) handlePick(incomingFile.file);
  }, [incomingFile?.seq]);

  const handleConvert = async () => {
    if (!srcFile || !srcPreview) return;
    setBusy(true);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Failed to load image'));
        el.src = srcPreview;
      });
      const scale = maxWidth > 0 && img.naturalWidth > maxWidth ? maxWidth / img.naturalWidth : 1;
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');
      if (format === 'image/jpeg') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
      }
      if (grayscale) ctx.filter = 'grayscale(100%)';
      ctx.drawImage(img, 0, 0, w, h);

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, format, format === 'image/png' ? undefined : quality)
      );
      if (!blob) throw new Error('Conversion failed');
      const ext = format === 'image/jpeg' ? 'jpg' : format === 'image/webp' ? 'webp' : 'png';
      const base = srcFile.name.replace(/\.[^.]+$/, '') || 'image';
      setOutBlob(blob);
      setOutName(`${base}_converted.${ext}`);
      onNotify(`Converted to ${ext.toUpperCase()} (${formatBytes(blob.size)})`);
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'Image conversion failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="font-display text-[16px] font-semibold text-slate-900 dark:text-white">
            Image Converter &amp; Resizer
          </h2>
          <p className="text-[12.5px] text-slate-500 dark:text-slate-400">
            Convert photos locally to PNG, JPG, or WebP with optional resizing.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setPickerOpen(true)}
          className="px-4 py-2 rounded-xl text-[13px] font-semibold bg-[#1D6FD8] text-white hover:bg-blue-700"
        >
          Choose Image
        </button>
        <InAppFilePickerModal
          open={pickerOpen}
          title="Choose Image from Storage"
          {...pickerBaseProps}
          acceptCategory="images"
          onSelect={(_node, file) => {
            setPickerOpen(false);
            handlePick(file);
          }}
          onClose={() => setPickerOpen(false)}
        />
      </div>

      {srcFile && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-2">
          <div className="space-y-2">
            {srcPreview && (
              <div className="rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 aspect-video flex items-center justify-center">
                <img
                  src={srcPreview}
                  alt={srcFile.name}
                  className={`max-w-full max-h-full object-contain ${grayscale ? 'grayscale' : ''}`}
                />
              </div>
            )}
            <div className="text-[12px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
              {srcFile.name} · {formatBytes(srcFile.size)}
              {dims ? ` · ${dims.w}×${dims.h}` : ''}
            </div>
          </div>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-[12px] font-semibold text-slate-600 dark:text-slate-300">
                Output Format
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { v: 'image/webp', l: 'WebP' },
                    { v: 'image/jpeg', l: 'JPG' },
                    { v: 'image/png', l: 'PNG' },
                  ] as const
                ).map((o) => (
                  <button
                    key={o.v}
                    type="button"
                    onClick={() => setFormat(o.v)}
                    className={`min-h-[40px] rounded-xl border text-[13px] font-medium ${
                      format === o.v
                        ? 'border-[#1D6FD8] bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {o.l}
                  </button>
                ))}
              </div>
            </div>

            {format !== 'image/png' && (
              <div className="space-y-1">
                <div className="flex justify-between text-[12px]">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">Quality</span>
                  <span className="font-mono tabular-nums text-slate-500">
                    {Math.round(quality * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={1}
                  step={0.05}
                  value={quality}
                  onChange={(e) => setQuality(Number(e.target.value))}
                  className="w-full accent-[#1D6FD8]"
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[12px] font-semibold text-slate-600 dark:text-slate-300">
                  Max Width (px)
                </label>
                <input
                  type="number"
                  min={0}
                  max={8000}
                  value={maxWidth}
                  onChange={(e) => setMaxWidth(Math.max(0, Number(e.target.value) || 0))}
                  placeholder="0 = Original"
                  className="w-full px-3 py-2 rounded-xl text-[13px] font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                />
              </div>
              <label className="flex items-center gap-2.5 self-end pb-2 cursor-pointer text-[13px] text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={grayscale}
                  onChange={(e) => setGrayscale(e.target.checked)}
                  className="w-4 h-4 accent-[#1D6FD8]"
                />
                <span>Grayscale</span>
              </label>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={handleConvert}
              className="w-full min-h-[44px] rounded-xl bg-[#1D6FD8] text-white text-[13.5px] font-semibold hover:bg-blue-700 disabled:opacity-50"
            >
              {busy ? 'Converting…' : 'Convert Image'}
            </button>

            {outBlob && (
              <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/25 flex flex-col gap-2.5">
                <div className="text-[12.5px] font-mono tabular-nums text-emerald-800 dark:text-emerald-200">
                  {outName} · {formatBytes(outBlob.size)} (
                  {srcFile.size > 0
                    ? `${Math.round(((outBlob.size - srcFile.size) / srcFile.size) * 100)}%`
                    : '0%'}
                  )
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => onSave(outName, outBlob)}
                    className="flex-1 min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 text-white text-[12.5px] font-semibold hover:bg-emerald-700"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Save to Storage</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

/* ---------- 2. Audio Converter & Trimmer ---------- */
const AudioConverterTool: React.FC<{
  onSave: (name: string, blob: Blob) => Promise<void>;
  onNotify: (msg: string) => void;
  pickerBaseProps: PickerBaseProps;
  incomingFile?: IncomingFileProp | null;
}> = ({ onSave, onNotify, pickerBaseProps, incomingFile }) => {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [srcFile, setSrcFile] = useState<File | null>(null);
  const [duration, setDuration] = useState(0);
  const [decoded, setDecoded] = useState<AudioBuffer | null>(null);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(0);
  const [gainPct, setGainPct] = useState(100);
  const [sampleRate, setSampleRate] = useState(44100);
  const [mono, setMono] = useState(false);
  const [busy, setBusy] = useState(false);
  const [outBlob, setOutBlob] = useState<Blob | null>(null);
  const [outUrl, setOutUrl] = useState<string | null>(null);
  const [outName, setOutName] = useState('');

  const handlePick = async (file?: File) => {
    if (!file) return;
    setSrcFile(file);
    setOutBlob(null);
    if (outUrl) {
      URL.revokeObjectURL(outUrl);
      setOutUrl(null);
    }
    setBusy(true);
    try {
      const ctx = new AudioContext();
      const arr = await file.arrayBuffer();
      const buf = await ctx.decodeAudioData(arr);
      await ctx.close();
      setDecoded(buf);
      setDuration(buf.duration);
      setTrimStart(0);
      setTrimEnd(Number(buf.duration.toFixed(1)));
      setSampleRate(Math.min(44100, buf.sampleRate));
    } catch {
      setDecoded(null);
      onNotify('Could not decode that audio format in this WebView');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (incomingFile) handlePick(incomingFile.file);
  }, [incomingFile?.seq]);

  const handleExport = () => {
    if (!decoded || !srcFile) return;
    const start = Math.max(0, Math.min(decoded.duration, trimStart));
    const end = Math.max(start + 0.1, Math.min(decoded.duration, trimEnd || decoded.duration));
    const startFrame = Math.floor(start * decoded.sampleRate);
    const endFrame = Math.min(decoded.length, Math.floor(end * decoded.sampleRate));
    const frameCount = Math.max(1, endFrame - startFrame);

    const ctx = new OfflineAudioContext(decoded.numberOfChannels, frameCount, decoded.sampleRate);
    const slice = ctx.createBuffer(decoded.numberOfChannels, frameCount, decoded.sampleRate);
    const gain = gainPct / 100;
    for (let c = 0; c < decoded.numberOfChannels; c++) {
      const src = decoded.getChannelData(c);
      const dst = slice.getChannelData(c);
      for (let i = 0; i < frameCount; i++) {
        dst[i] = src[startFrame + i] * gain;
      }
    }

    const wav = encodeWav(slice, sampleRate, mono);
    const base = srcFile.name.replace(/\.[^.]+$/, '') || 'audio';
    const name = `${base}_${sampleRate}Hz.wav`;
    setOutBlob(wav);
    setOutName(name);
    setOutUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return URL.createObjectURL(wav);
    });
    onNotify(`Exported WAV (${formatBytes(wav.size)})`);
  };

  return (
    <div className="bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="font-display text-[16px] font-semibold text-slate-900 dark:text-white">
            Audio Converter &amp; Trimmer
          </h2>
          <p className="text-[12.5px] text-slate-500 dark:text-slate-400">
            Decode MP3/OGG/M4A/WAV, trim start/end, adjust volume, and export PCM WAV offline.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setPickerOpen(true)}
          className="px-4 py-2 rounded-xl text-[13px] font-semibold bg-[#1D6FD8] text-white hover:bg-blue-700"
        >
          Choose Audio
        </button>
        <InAppFilePickerModal
          open={pickerOpen}
          title="Choose Audio from Storage"
          {...pickerBaseProps}
          acceptCategory="audio"
          onSelect={(_node, file) => {
            setPickerOpen(false);
            handlePick(file);
          }}
          onClose={() => setPickerOpen(false)}
        />
      </div>

      {busy && (
        <div className="text-sm text-slate-500 dark:text-slate-400 py-4">Decoding audio…</div>
      )}

      {decoded && srcFile && !busy && (
        <div className="space-y-4 pt-1">
          <div className="text-[12.5px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
            {srcFile.name} · {duration.toFixed(1)}s · {decoded.sampleRate} Hz ·{' '}
            {decoded.numberOfChannels}ch
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <label className="space-y-1 text-[12px]">
              <span className="font-semibold text-slate-600 dark:text-slate-300">Start (s)</span>
              <input
                type="number"
                step={0.1}
                min={0}
                max={duration}
                value={trimStart}
                onChange={(e) => setTrimStart(Number(e.target.value) || 0)}
                className="w-full px-3 py-2 rounded-xl font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
              />
            </label>
            <label className="space-y-1 text-[12px]">
              <span className="font-semibold text-slate-600 dark:text-slate-300">End (s)</span>
              <input
                type="number"
                step={0.1}
                min={0.1}
                max={duration}
                value={trimEnd}
                onChange={(e) => setTrimEnd(Number(e.target.value) || duration)}
                className="w-full px-3 py-2 rounded-xl font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
              />
            </label>
            <label className="space-y-1 text-[12px]">
              <span className="font-semibold text-slate-600 dark:text-slate-300">Sample Rate</span>
              <select
                value={sampleRate}
                onChange={(e) => setSampleRate(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
              >
                <option value={44100}>44.1 kHz</option>
                <option value={22050}>22.05 kHz</option>
                <option value={16000}>16 kHz</option>
              </select>
            </label>
            <label className="space-y-1 text-[12px]">
              <span className="font-semibold text-slate-600 dark:text-slate-300">
                Volume ({gainPct}%)
              </span>
              <input
                type="range"
                min={10}
                max={200}
                step={5}
                value={gainPct}
                onChange={(e) => setGainPct(Number(e.target.value))}
                className="w-full mt-2 accent-[#1D6FD8]"
              />
            </label>
          </div>

          <label className="inline-flex items-center gap-2 text-[13px] text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={mono}
              onChange={(e) => setMono(e.target.checked)}
              className="w-4 h-4 accent-[#1D6FD8]"
            />
            <span>Downmix to Mono (smaller file size)</span>
          </label>

          <button
            type="button"
            onClick={handleExport}
            className="w-full sm:w-auto px-5 min-h-[44px] rounded-xl bg-[#1D6FD8] text-white text-[13.5px] font-semibold hover:bg-blue-700"
          >
            Convert to WAV
          </button>

          {outBlob && outUrl && (
            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/25 space-y-3">
              <div className="text-[12.5px] font-mono tabular-nums text-emerald-800 dark:text-emerald-200">
                {outName} · {formatBytes(outBlob.size)}
              </div>
              <audio controls src={outUrl} className="w-full" />
              <div className="flex gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => onSave(outName, outBlob)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 text-white text-[12.5px] font-semibold hover:bg-emerald-700"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save to Storage</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

/* ---------- 3. Checksum / Hash Verifier ---------- */
const HashTool: React.FC<{
  onNotify: (msg: string) => void;
  pickerBaseProps: PickerBaseProps;
  incomingFile?: IncomingFileProp | null;
}> = ({ onNotify, pickerBaseProps, incomingFile }) => {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileSize, setFileSize] = useState(0);
  const [hashes, setHashes] = useState<{ sha1: string; sha256: string; sha512: string } | null>(
    null
  );
  const [compare, setCompare] = useState('');
  const [busy, setBusy] = useState(false);

  const handleFile = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    setFileName(file.name);
    setFileSize(file.size);
    try {
      const buf = await file.arrayBuffer();
      const [h1, h256, h512] = await Promise.all([
        crypto.subtle.digest('SHA-1', buf),
        crypto.subtle.digest('SHA-256', buf),
        crypto.subtle.digest('SHA-512', buf),
      ]);
      setHashes({ sha1: bufToHex(h1), sha256: bufToHex(h256), sha512: bufToHex(h512) });
    } catch {
      onNotify('Hashing unavailable in this context');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (incomingFile) handleFile(incomingFile.file);
  }, [incomingFile?.seq]);

  const normalizedCompare = compare.trim().toLowerCase();
  const matchAlgo =
    normalizedCompare && hashes
      ? hashes.sha1 === normalizedCompare
        ? 'SHA-1'
        : hashes.sha256 === normalizedCompare
          ? 'SHA-256'
          : hashes.sha512 === normalizedCompare
            ? 'SHA-512'
            : null
      : null;

  return (
    <div className="bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="font-display text-[16px] font-semibold text-slate-900 dark:text-white">
            Checksum &amp; Hash Verifier
          </h2>
          <p className="text-[12.5px] text-slate-500 dark:text-slate-400">
            Compute cryptographic hashes locally and verify APKs, ZIPs, or downloads.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setPickerOpen(true)}
          className="px-4 py-2 rounded-xl text-[13px] font-semibold bg-[#1D6FD8] text-white hover:bg-blue-700"
        >
          Pick File
        </button>
        <InAppFilePickerModal
          open={pickerOpen}
          title="Pick File to Hash"
          {...pickerBaseProps}
          onSelect={(_node, file) => {
            setPickerOpen(false);
            handleFile(file);
          }}
          onClose={() => setPickerOpen(false)}
        />
      </div>

      {busy && <div className="text-sm text-slate-500">Computing hashes…</div>}

      {hashes && !busy && (
        <div className="space-y-3">
          <div className="text-[12.5px] font-mono text-slate-500 dark:text-slate-400">
            {fileName} · {formatBytes(fileSize)}
          </div>
          {(
            [
              { label: 'SHA-256', value: hashes.sha256 },
              { label: 'SHA-1', value: hashes.sha1 },
              { label: 'SHA-512', value: hashes.sha512 },
            ] as const
          ).map((row) => (
            <div
              key={row.label}
              className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800"
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-[11.5px] font-semibold text-slate-500 dark:text-slate-400">
                  {row.label}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(row.value);
                    onNotify(`${row.label} copied`);
                  }}
                  className="inline-flex items-center gap-1 text-[11.5px] text-blue-600 dark:text-blue-400 hover:underline"
                >
                  <Copy className="w-3 h-3" />
                  <span>Copy</span>
                </button>
              </div>
              <div className="font-mono text-[11.5px] text-slate-800 dark:text-slate-200 break-all">
                {row.value}
              </div>
            </div>
          ))}

          <div className="space-y-1.5 pt-2">
            <label className="text-[12px] font-semibold text-slate-600 dark:text-slate-300">
              Compare Expected Checksum
            </label>
            <input
              type="text"
              value={compare}
              onChange={(e) => setCompare(e.target.value)}
              placeholder="Paste SHA-1, SHA-256, or SHA-512 hex string…"
              className="w-full px-3 py-2 rounded-xl font-mono text-[12px] bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
            />
            {normalizedCompare && (
              <div
                className={`text-[12.5px] font-medium flex items-center gap-1.5 ${
                  matchAlgo
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {matchAlgo ? (
                  <>
                    <Check className="w-4 h-4" />
                    <span>Matches {matchAlgo} checksum</span>
                  </>
                ) : (
                  <span>Does not match any computed hash</span>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

/* ---------- 4. Duplicate Finder ---------- */
const DuplicateFinderTool: React.FC<{
  nodes: FileNode[];
  nodesById: Record<string, FileNode>;
  onOpenFolder: (folderId: string) => void;
  onDeleteNodes: (ids: string[]) => void;
}> = ({ nodes, nodesById, onOpenFolder, onDeleteNodes }) => {
  const groups = useMemo(() => {
    const map = new Map<string, FileNode[]>();
    for (const n of nodes) {
      if (n.trashed || n.kind !== 'file' || n.size <= 0) continue;
      const key = `${n.name.toLowerCase()}::${n.size}`;
      const list = map.get(key) || [];
      list.push(n);
      map.set(key, list);
    }
    return Array.from(map.values())
      .filter((g) => g.length > 1)
      .sort((a, b) => b[0].size * (b.length - 1) - a[0].size * (a.length - 1));
  }, [nodes]);

  const reclaimable = useMemo(
    () => groups.reduce((acc, g) => acc + g[0].size * (g.length - 1), 0),
    [groups]
  );

  return (
    <div className="bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="font-display text-[16px] font-semibold text-slate-900 dark:text-white">
            Duplicate File Finder
          </h2>
          <p className="text-[12.5px] text-slate-500 dark:text-slate-400">
            Groups indexed files sharing identical name and byte size.
          </p>
        </div>
        <span className="text-[12.5px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
          {groups.length} groups · {formatBytes(reclaimable)} extra
        </span>
      </div>

      {groups.length === 0 ? (
        <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          No duplicate files found across loaded folders.
        </div>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
          {groups.map((group) => (
            <div key={`${group[0].name}-${group[0].size}`} className="p-4 space-y-2">
              <div className="flex items-center justify-between gap-2 text-[13px]">
                <span className="font-semibold text-slate-900 dark:text-white truncate">
                  {group[0].name}
                </span>
                <span className="font-mono tabular-nums text-[12px] text-slate-500 shrink-0">
                  {group.length}× · {formatBytes(group[0].size)}
                </span>
              </div>
              <div className="space-y-1.5 pl-2 border-l-2 border-slate-200 dark:border-slate-700">
                {group.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 text-[12px]"
                  >
                    <span className="font-mono text-slate-600 dark:text-slate-400 truncate">
                      {item.nativePath ||
                        (item.parentId ? buildNodePath(item.parentId, nodesById) : '/')}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      {item.parentId && (
                        <button
                          type="button"
                          onClick={() => onOpenFolder(item.parentId!)}
                          title="Open containing folder"
                          className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onDeleteNodes([item.id])}
                        title="Delete copy"
                        className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-500/15"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

/* ---------- 5. Text / Base64 / JSON Utility ---------- */
const TextUtilityTool: React.FC<{
  onSave: (name: string, blob: Blob) => Promise<void>;
  onNotify: (msg: string) => void;
  incomingFile?: IncomingFileProp | null;
}> = ({ onSave, onNotify, incomingFile }) => {
  const [input, setInput] = useState('');
  const [output, setOutput] = useState('');

  useEffect(() => {
    if (!incomingFile) return;
    incomingFile.file.text().then((txt) => {
      setInput(txt);
      setOutput('');
    });
  }, [incomingFile?.seq]);

  const run = (fn: () => string) => {
    try {
      setOutput(fn());
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'Transform failed');
    }
  };

  return (
    <div className="bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
      <div>
        <h2 className="font-display text-[16px] font-semibold text-slate-900 dark:text-white">
          Text, Base64 &amp; JSON Utility
        </h2>
        <p className="text-[12.5px] text-slate-500 dark:text-slate-400">
          Format JSON, encode/decode Base64 or URL strings, and save output directly to storage.
        </p>
      </div>

      <textarea
        value={input}
        onChange={(e) => setInput(e.target.value)}
        placeholder="Paste text, JSON, or Base64 here…"
        rows={5}
        className="w-full p-3 rounded-xl font-mono text-[12.5px] bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
      />

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => run(() => JSON.stringify(JSON.parse(input), null, 2))}
          className="px-3 py-1.5 rounded-lg text-[12.5px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
        >
          JSON Pretty
        </button>
        <button
          type="button"
          onClick={() => run(() => JSON.stringify(JSON.parse(input)))}
          className="px-3 py-1.5 rounded-lg text-[12.5px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
        >
          JSON Minify
        </button>
        <button
          type="button"
          onClick={() => run(() => btoa(unescape(encodeURIComponent(input))))}
          className="px-3 py-1.5 rounded-lg text-[12.5px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
        >
          Base64 Encode
        </button>
        <button
          type="button"
          onClick={() => run(() => decodeURIComponent(escape(atob(input.trim()))))}
          className="px-3 py-1.5 rounded-lg text-[12.5px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
        >
          Base64 Decode
        </button>
        <button
          type="button"
          onClick={() => run(() => encodeURIComponent(input))}
          className="px-3 py-1.5 rounded-lg text-[12.5px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
        >
          URL Encode
        </button>
        <button
          type="button"
          onClick={() => run(() => decodeURIComponent(input))}
          className="px-3 py-1.5 rounded-lg text-[12.5px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
        >
          URL Decode
        </button>
      </div>

      {output && (
        <div className="space-y-2">
          <textarea
            readOnly
            value={output}
            rows={5}
            className="w-full p-3 rounded-xl font-mono text-[12.5px] bg-slate-100 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(output);
                onNotify('Output copied');
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-[12.5px] font-medium bg-[#1D6FD8] text-white hover:bg-blue-700"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copy</span>
            </button>
            <button
              type="button"
              onClick={() =>
                onSave(`utility_${Date.now()}.txt`, new Blob([output], { type: 'text/plain' }))
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-[12.5px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save as .txt</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

/* ---------- 6. HTML to APK Android Project Builder ---------- */
const SAMPLE_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>My HTML App</title>
  <style>
    body { margin: 0; font-family: system-ui, sans-serif; display: grid; place-items: center; min-height: 100vh; background: #0f172a; color: #f8fafc; }
    .card { text-align: center; padding: 2rem; border-radius: 1rem; background: #1e293b; box-shadow: 0 10px 30px rgba(0,0,0,.35); }
    button { margin-top: 1rem; padding: .7rem 1.4rem; border: 0; border-radius: .6rem; background: #2563eb; color: #fff; font-weight: 600; font-size: 1rem; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Hello Android!</h1>
    <p>Built from a single HTML file.</p>
    <button onclick="document.querySelector('h1').textContent='It Works!'">Tap Me</button>
  </div>
</body>
</html>`;

async function resizeImageToPngBytes(dataUrl: string, size: number): Promise<Uint8Array> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid icon image'));
    el.src = dataUrl;
  });
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  const scale = Math.max(size / img.naturalWidth, size / img.naturalHeight);
  const w = img.naturalWidth * scale;
  const h = img.naturalHeight * scale;
  ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Failed to encode PNG icon');
  return new Uint8Array(await blob.arrayBuffer());
}

const HtmlToApkTool: React.FC<{
  onSave: (name: string, blob: Blob) => Promise<void>;
  onNotify: (msg: string) => void;
  pickerBaseProps: PickerBaseProps;
  incomingFile?: IncomingFileProp | null;
}> = ({ onSave, onNotify, pickerBaseProps, incomingFile }) => {
  const [htmlPickerOpen, setHtmlPickerOpen] = useState(false);
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const [appName, setAppName] = useState('My HTML App');
  const [packageName, setPackageName] = useState('com.example.myhtmlapp');
  const [versionName, setVersionName] = useState('1.0.0');
  const [versionCode, setVersionCode] = useState(1);
  const [orientation, setOrientation] = useState<'sensor' | 'portrait' | 'landscape'>('sensor');
  const [fullscreen, setFullscreen] = useState(true);
  const [htmlContent, setHtmlContent] = useState(SAMPLE_HTML);
  const [htmlFileName, setHtmlFileName] = useState('index.html');
  const [iconDataUrl, setIconDataUrl] = useState<string | null>(null);
  const [building, setBuilding] = useState(false);
  const [outBlob, setOutBlob] = useState<Blob | null>(null);
  const [outName, setOutName] = useState('');

  const sanitizePkg = (val: string) =>
    val
      .toLowerCase()
      .replace(/[^a-z0-9._]/g, '')
      .replace(/\.+/g, '.');

  const handlePickHtml = async (file?: File) => {
    if (!file) return;
    const text = await file.text();
    setHtmlContent(text);
    setHtmlFileName(file.name);
    const titleMatch = text.match(/<title[^>]*>([^<]+)<\/title>/i);
    if (titleMatch?.[1]?.trim()) {
      const cleanTitle = titleMatch[1].trim().slice(0, 40);
      setAppName(cleanTitle);
      const slug = cleanTitle.toLowerCase().replace(/[^a-z0-9]+/g, '') || 'app';
      setPackageName(`com.example.${slug}`);
    }
    setOutBlob(null);
    onNotify(`Loaded ${file.name}`);
  };

  useEffect(() => {
    if (!incomingFile) return;
    if (incomingFile.file.type.startsWith('image/')) {
      handlePickIcon(incomingFile.file);
    } else {
      handlePickHtml(incomingFile.file);
    }
  }, [incomingFile?.seq]);

  const handlePickIcon = (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setIconDataUrl(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleGenerate = async () => {
    const cleanName = appName.trim() || 'My HTML App';
    const cleanPkg = sanitizePkg(packageName.trim());
    if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(cleanPkg)) {
      onNotify('Package ID must look like com.example.myapp');
      return;
    }
    if (!htmlContent.trim()) {
      onNotify('Please paste or select HTML content first');
      return;
    }

    setBuilding(true);
    try {
      const zip = new JSZip();
      const slug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'html-app';

      zip.file('www/index.html', htmlContent);
      zip.file(
        'package.json',
        JSON.stringify(
          {
            name: slug,
            version: versionName.trim() || '1.0.0',
            private: true,
            scripts: {
              setup: 'node scripts/setup-app.mjs',
            },
            dependencies: {
              '@capacitor/core': '^7.0.0',
              '@capacitor/android': '^7.0.0',
            },
            devDependencies: {
              '@capacitor/cli': '^7.0.0',
            },
          },
          null,
          2
        )
      );

      zip.file(
        'capacitor.config.json',
        JSON.stringify(
          {
            appId: cleanPkg,
            appName: cleanName,
            webDir: 'www',
            android: {
              allowMixedContent: true,
            },
          },
          null,
          2
        )
      );

      const setupScript = `import fs from 'node:fs';
import path from 'node:path';

const manifestPath = path.join('android', 'app', 'src', 'main', 'AndroidManifest.xml');
if (fs.existsSync(manifestPath)) {
  let xml = fs.readFileSync(manifestPath, 'utf8');
  xml = xml.replace(/<activity([\\s\\S]*?)android:name="\\.MainActivity"/, (m, rest) => {
    if (rest.includes('android:screenOrientation')) return m;
    return \`<activity\${rest}android:screenOrientation="${orientation}" android:name=".MainActivity"\`;
  });
  fs.writeFileSync(manifestPath, xml, 'utf8');
}

const buildGradle = path.join('android', 'app', 'build.gradle');
if (fs.existsSync(buildGradle)) {
  let g = fs.readFileSync(buildGradle, 'utf8');
  g = g.replace(/versionCode\\s+\\d+/, 'versionCode ${Math.max(1, Math.floor(versionCode) || 1)}');
  g = g.replace(/versionName\\s+"[^"]+"/, 'versionName "${(versionName.trim() || '1.0.0').replace(/"/g, '')}"');
  fs.writeFileSync(buildGradle, g, 'utf8');
}

const iconRoot = 'android-icons';
if (fs.existsSync(iconRoot)) {
  for (const dir of fs.readdirSync(iconRoot)) {
    const src = path.join(iconRoot, dir, 'ic_launcher.png');
    const dstDir = path.join('android', 'app', 'src', 'main', 'res', dir);
    if (fs.existsSync(src) && fs.existsSync(dstDir)) {
      fs.copyFileSync(src, path.join(dstDir, 'ic_launcher.png'));
      fs.copyFileSync(src, path.join(dstDir, 'ic_launcher_round.png'));
    }
  }
}

${fullscreen ? `
// Enable immersive fullscreen with auto-hiding status bar on swipe
const javaRoot = path.join('android', 'app', 'src', 'main', 'java');
function findMainActivity(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const hit = findMainActivity(full);
      if (hit) return hit;
    } else if (entry.name === 'MainActivity.java') return full;
  }
  return null;
}
if (fs.existsSync(javaRoot)) {
  const ma = findMainActivity(javaRoot);
  if (ma) {
    const pkgLine = fs.readFileSync(ma, 'utf8').match(/^package\\s+[^;]+;/m)?.[0] || 'package ${cleanPkg};';
    fs.writeFileSync(ma, \`\${pkgLine}

import android.os.Bundle;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        hideSystemBars();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemBars();
    }

    private void hideSystemBars() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (controller != null) {
            controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            controller.hide(WindowInsetsCompat.Type.statusBars());
        }
    }
}
\`, 'utf8');
  }
}
` : ''}
console.log('Configured Android wrapper for ${cleanName}');
`;
      zip.file('scripts/setup-app.mjs', setupScript);

      if (iconDataUrl) {
        const densities: Array<[string, number]> = [
          ['mipmap-mdpi', 48],
          ['mipmap-hdpi', 72],
          ['mipmap-xhdpi', 96],
          ['mipmap-xxhdpi', 144],
          ['mipmap-xxxhdpi', 192],
        ];
        for (const [folder, px] of densities) {
          const bytes = await resizeImageToPngBytes(iconDataUrl, px);
          zip.file(`android-icons/${folder}/ic_launcher.png`, bytes);
        }
      }

      zip.file(
        '.github/workflows/build-apk.yml',
        `name: Build Signed APK
on:
  push:
    branches: [ main, master ]
  workflow_dispatch:

jobs:
  build:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@v5
      - uses: actions/setup-node@v5
        with:
          node-version: 24
      - uses: actions/setup-java@v5
        with:
          distribution: temurin
          java-version: 21
      - uses: android-actions/setup-android@v3
      - name: Cache debug keystore (enables in-place APK updates)
        uses: actions/cache@v5
        with:
          path: ~/.android/debug.keystore
          key: html2apk-keystore-${cleanPkg}
      - run: npm install
      - run: npx cap add android
      - run: node scripts/setup-app.mjs
      - run: npx cap sync android
      - name: Build Debug APK
        working-directory: android
        run: ./gradlew assembleDebug --no-daemon
      - uses: actions/upload-artifact@v5
        with:
          name: ${slug}-apk
          path: android/app/build/outputs/apk/debug/app-debug.apk
`
      );

      zip.file(
        'README.md',
        `# ${cleanName} (Android APK Project)

Package ID: \`${cleanPkg}\`  
Version: \`${versionName.trim() || '1.0.0'}\` (code \`${versionCode}\`)  
Fullscreen Auto-Hide Status Bar: \`${fullscreen ? 'Enabled' : 'Disabled'}\`  
Orientation: \`${orientation}\`

## Build your installable .APK in 3 steps (no Android Studio needed)
1. Unzip this folder and push it to a new GitHub repository.
2. Open the **Actions** tab on GitHub — the included workflow compiles and signs \`app-debug.apk\` automatically.
3. Download the APK artifact from the completed run and install it on your Android phone.

Because the workflow caches \`~/.android/debug.keystore\`, future pushes update the installed app in place without uninstalling.
`
      );

      const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
      const fileName = `${slug}-apk-project.zip`;
      setOutBlob(blob);
      setOutName(fileName);
      onNotify(`Generated ${fileName} (${formatBytes(blob.size)})`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to build APK project');
    } finally {
      setBuilding(false);
    }
  };

  return (
    <div className="bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h2 className="font-display text-[16px] font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Package className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <span>HTML to APK Project Builder</span>
          </h2>
          <p className="mt-0.5 text-[12.5px] text-slate-500 dark:text-slate-400">
            Package any HTML file into a ready-to-build Android APK project with custom icon,
            fullscreen mode, and automatic GitHub Actions signing.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setHtmlPickerOpen(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[13px] font-semibold bg-[#1D6FD8] text-white hover:bg-blue-700"
        >
          <FileCode2 className="w-4 h-4" />
          <span>Load .html</span>
        </button>
        <InAppFilePickerModal
          open={htmlPickerOpen}
          title="Choose HTML File"
          {...pickerBaseProps}
          acceptExtensions={['html', 'htm', 'xhtml']}
          onSelect={(_node, file) => {
            setHtmlPickerOpen(false);
            handlePickHtml(file);
          }}
          onClose={() => setHtmlPickerOpen(false)}
        />
      </div>

      {/* Honest build note */}
      <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-500/10 border border-blue-200/80 dark:border-blue-500/25 flex items-start gap-2.5 text-[12px] text-blue-900 dark:text-blue-200">
        <Info className="w-4 h-4 shrink-0 mt-0.5 text-blue-600 dark:text-blue-400" />
        <span>
          Compiling and cryptographically signing a binary Android <code>.apk</code> requires the
          Android SDK compiler (<code>aapt2</code> / <code>d8</code> / <code>apksigner</code>). This
          tool outputs a complete <strong>APK project .zip</strong> with a pre-configured GitHub
          Actions workflow that builds a real signed <code>.apk</code> automatically in the cloud.
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <label className="space-y-1 text-[12px]">
          <span className="font-semibold text-slate-600 dark:text-slate-300">App Name</span>
          <input
            type="text"
            value={appName}
            onChange={(e) => setAppName(e.target.value)}
            placeholder="My HTML App"
            className="w-full px-3 py-2 rounded-xl text-[13px] bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
          />
        </label>
        <label className="space-y-1 text-[12px]">
          <span className="font-semibold text-slate-600 dark:text-slate-300">Package ID</span>
          <input
            type="text"
            value={packageName}
            onChange={(e) => setPackageName(sanitizePkg(e.target.value))}
            placeholder="com.example.myhtmlapp"
            className="w-full px-3 py-2 rounded-xl text-[13px] font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
          />
        </label>
        <label className="space-y-1 text-[12px]">
          <span className="font-semibold text-slate-600 dark:text-slate-300">Version Name</span>
          <input
            type="text"
            value={versionName}
            onChange={(e) => setVersionName(e.target.value)}
            className="w-full px-3 py-2 rounded-xl text-[13px] font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
          />
        </label>
        <div className="grid grid-cols-2 gap-2.5">
          <label className="space-y-1 text-[12px]">
            <span className="font-semibold text-slate-600 dark:text-slate-300">Version Code</span>
            <input
              type="number"
              min={1}
              value={versionCode}
              onChange={(e) => setVersionCode(Math.max(1, Number(e.target.value) || 1))}
              className="w-full px-3 py-2 rounded-xl text-[13px] font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
            />
          </label>
          <label className="space-y-1 text-[12px]">
            <span className="font-semibold text-slate-600 dark:text-slate-300">Orientation</span>
            <select
              value={orientation}
              onChange={(e) => setOrientation(e.target.value as 'sensor' | 'portrait' | 'landscape')}
              className="w-full px-2.5 py-2 rounded-xl text-[13px] bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
            >
              <option value="sensor">Auto</option>
              <option value="portrait">Portrait</option>
              <option value="landscape">Landscape</option>
            </select>
          </label>
        </div>
      </div>

      {/* App icon + Fullscreen toggle */}
      <div className="flex flex-wrap items-center justify-between gap-4 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 overflow-hidden flex items-center justify-center shrink-0">
            {iconDataUrl ? (
              <img src={iconDataUrl} alt="App icon preview" className="w-full h-full object-cover" />
            ) : (
              <ImageIcon className="w-5 h-5 text-slate-400" />
            )}
          </div>
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => setIconPickerOpen(true)}
              className="px-3 py-1.5 rounded-lg text-[12px] font-medium bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200"
            >
              {iconDataUrl ? 'Change App Icon' : 'Choose App Icon'}
            </button>
            <div className="text-[11px] text-slate-400">Auto-resized to mdpi–xxxhdpi PNGs</div>
          </div>
          <InAppFilePickerModal
            open={iconPickerOpen}
            title="Choose App Icon Image"
            {...pickerBaseProps}
            acceptCategory="images"
            onSelect={(_node, file) => {
              setIconPickerOpen(false);
              handlePickIcon(file);
            }}
            onClose={() => setIconPickerOpen(false)}
          />
        </div>

        <label className="inline-flex items-center gap-2.5 text-[13px] text-slate-700 dark:text-slate-200 cursor-pointer">
          <input
            type="checkbox"
            checked={fullscreen}
            onChange={(e) => setFullscreen(e.target.checked)}
            className="w-4 h-4 accent-[#1D6FD8]"
          />
          <span>Fullscreen (auto-hide status bar)</span>
        </label>
      </div>

      {/* HTML source box */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[12px]">
          <span className="font-semibold text-slate-600 dark:text-slate-300">
            HTML Source ({htmlFileName})
          </span>
          <span className="font-mono text-slate-400">{formatBytes(htmlContent.length)}</span>
        </div>
        <textarea
          value={htmlContent}
          onChange={(e) => setHtmlContent(e.target.value)}
          rows={7}
          spellCheck={false}
          className="w-full p-3 rounded-xl font-mono text-[12px] bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
      </div>

      <button
        type="button"
        disabled={building}
        onClick={handleGenerate}
        className="w-full sm:w-auto px-6 min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[13.5px] font-semibold disabled:opacity-50 inline-flex items-center justify-center gap-2"
      >
        <Package className="w-4 h-4" />
        <span>{building ? 'Generating Project…' : 'Build APK Project (.zip)'}</span>
      </button>

      {outBlob && (
        <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-[12.5px] font-mono tabular-nums text-emerald-800 dark:text-emerald-200 truncate">
            {outName} · {formatBytes(outBlob.size)}
          </div>
          <div className="flex gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onSave(outName, outBlob)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 text-white text-[12.5px] font-semibold hover:bg-emerald-700"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save to Storage</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
