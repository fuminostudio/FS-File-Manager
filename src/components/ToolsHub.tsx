import React, { useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  Check,
  Code2,
  Copy,
  Download,
  Files,
  FolderOpen,
  Image as ImageIcon,
  Save,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { FileNode } from '../types/fs';
import { buildNodePath, formatBytes } from '../utils/format';

export type ToolId = 'image' | 'audio' | 'hash' | 'duplicates' | 'text';

interface ToolsHubProps {
  initialTool?: ToolId;
  nodes: FileNode[];
  nodesById: Record<string, FileNode>;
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
];

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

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

export const ToolsHub: React.FC<ToolsHubProps> = ({
  initialTool = 'image',
  nodes,
  nodesById,
  onSaveConvertedFile,
  onOpenFolder,
  onDeleteNodes,
  onNotify,
}) => {
  const [activeTool, setActiveTool] = useState<ToolId>(initialTool);

  return (
    <div className="max-w-[1040px] mx-auto px-3 sm:px-5 py-4 space-y-4">
      {/* Tool Selector Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
        {TOOL_TABS.map((t) => {
          const active = activeTool === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTool(t.id)}
              className={`text-left p-3 rounded-xl border transition-colors ${
                active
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
        <ImageConverterTool onSave={onSaveConvertedFile} onNotify={onNotify} />
      )}
      {activeTool === 'audio' && (
        <AudioConverterTool onSave={onSaveConvertedFile} onNotify={onNotify} />
      )}
      {activeTool === 'hash' && <HashTool onNotify={onNotify} />}
      {activeTool === 'duplicates' && (
        <DuplicateFinderTool
          nodes={nodes}
          nodesById={nodesById}
          onOpenFolder={onOpenFolder}
          onDeleteNodes={onDeleteNodes}
        />
      )}
      {activeTool === 'text' && (
        <TextUtilityTool onSave={onSaveConvertedFile} onNotify={onNotify} />
      )}
    </div>
  );
};

/* ---------- 1. Image Converter ---------- */
const ImageConverterTool: React.FC<{
  onSave: (name: string, blob: Blob) => Promise<void>;
  onNotify: (msg: string) => void;
}> = ({ onSave, onNotify }) => {
  const inputRef = useRef<HTMLInputElement>(null);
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
          onClick={() => inputRef.current?.click()}
          className="px-4 py-2 rounded-xl text-[13px] font-semibold bg-[#1D6FD8] text-white hover:bg-blue-700"
        >
          Choose Image
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            handlePick(e.target.files?.[0]);
            e.target.value = '';
          }}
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
                  <button
                    type="button"
                    onClick={() => triggerBlobDownload(outBlob, outName)}
                    className="min-h-[38px] px-3 inline-flex items-center justify-center gap-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[12.5px] font-medium text-slate-800 dark:text-slate-200"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download</span>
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
}> = ({ onSave, onNotify }) => {
  const inputRef = useRef<HTMLInputElement>(null);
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
          onClick={() => inputRef.current?.click()}
          className="px-4 py-2 rounded-xl text-[13px] font-semibold bg-[#1D6FD8] text-white hover:bg-blue-700"
        >
          Choose Audio
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="audio/*"
          className="hidden"
          onChange={(e) => {
            handlePick(e.target.files?.[0]);
            e.target.value = '';
          }}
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
                <button
                  type="button"
                  onClick={() => triggerBlobDownload(outBlob, outName)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[12.5px] font-medium text-slate-800 dark:text-slate-200"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download</span>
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
const HashTool: React.FC<{ onNotify: (msg: string) => void }> = ({ onNotify }) => {
  const inputRef = useRef<HTMLInputElement>(null);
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
          onClick={() => inputRef.current?.click()}
          className="px-4 py-2 rounded-xl text-[13px] font-semibold bg-[#1D6FD8] text-white hover:bg-blue-700"
        >
          Pick File
        </button>
        <input
          ref={inputRef}
          type="file"
          className="hidden"
          onChange={(e) => {
            handleFile(e.target.files?.[0]);
            e.target.value = '';
          }}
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
}> = ({ onSave, onNotify }) => {
  const [input, setInput] = useState('');
  const [output, setOutput] = useState('');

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
