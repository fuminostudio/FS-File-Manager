import React, { useEffect, useState } from 'react';
import { formatBytes } from '../../utils/format';

interface HexViewerProps {
  blob: Blob;
  totalSize: number;
}

const MAX_BYTES = 16 * 1024; // 16 KB instant hex preview

export const HexViewer: React.FC<HexViewerProps> = ({ blob, totalSize }) => {
  const [bytes, setBytes] = useState<Uint8Array | null>(null);

  useEffect(() => {
    let cancelled = false;
    blob
      .slice(0, MAX_BYTES)
      .arrayBuffer()
      .then((buf) => {
        if (!cancelled) setBytes(new Uint8Array(buf));
      });
    return () => {
      cancelled = true;
    };
  }, [blob]);

  if (!bytes) {
    return (
      <div className="min-h-[340px] flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
        Reading binary bytes…
      </div>
    );
  }

  const rows: Array<{ offset: string; hex: string[]; ascii: string }> = [];
  for (let i = 0; i < bytes.length; i += 16) {
    const slice = bytes.slice(i, i + 16);
    const hex: string[] = [];
    let ascii = '';
    for (let j = 0; j < 16; j++) {
      if (j < slice.length) {
        const b = slice[j];
        hex.push(b.toString(16).padStart(2, '0').toUpperCase());
        ascii += b >= 32 && b <= 126 ? String.fromCharCode(b) : '.';
      } else {
        hex.push('  ');
        ascii += ' ';
      }
    }
    rows.push({
      offset: i.toString(16).padStart(8, '0').toUpperCase(),
      hex,
      ascii,
    });
  }

  return (
    <div className="flex flex-col h-full min-h-[380px] bg-white dark:bg-[#0E1117]">
      <div className="px-4 py-2 bg-slate-50 dark:bg-[#161B22] border-b border-slate-200 dark:border-slate-800 text-[12px] font-mono tabular-nums text-slate-500 dark:text-slate-400 flex items-center justify-between">
        <span>Hex & ASCII Inspector</span>
        <span>
          Showing first {formatBytes(bytes.length)} of {formatBytes(totalSize)}
        </span>
      </div>
      <div className="flex-1 overflow-auto explorer-scroll p-4 font-mono text-[12.5px] leading-6 tabular-nums">
        <div className="min-w-[680px]">
          <div className="flex gap-4 pb-1.5 mb-1 border-b border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500">
            <span className="w-20 shrink-0">Offset</span>
            <span className="flex-1">00 01 02 03 04 05 06 07  08 09 0A 0B 0C 0D 0E 0F</span>
            <span className="w-40 shrink-0">ASCII</span>
          </div>
          {rows.map((row) => (
            <div
              key={row.offset}
              className="flex gap-4 hover:bg-slate-100/70 dark:hover:bg-slate-800/50 rounded px-1 -mx-1"
            >
              <span className="w-20 shrink-0 text-blue-600 dark:text-blue-400">
                {row.offset}
              </span>
              <span className="flex-1 text-slate-700 dark:text-slate-200 whitespace-pre">
                {row.hex.slice(0, 8).join(' ')}  {row.hex.slice(8, 16).join(' ')}
              </span>
              <span className="w-40 shrink-0 text-slate-500 dark:text-slate-400 whitespace-pre">
                {row.ascii}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
