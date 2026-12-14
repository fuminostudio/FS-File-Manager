import React, { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { Search } from 'lucide-react';

interface SpreadsheetReaderProps {
  blob?: Blob | null;
  textContent?: string;
  filename: string;
}

export const SpreadsheetReader: React.FC<SpreadsheetReaderProps> = ({
  blob,
  textContent,
  filename,
}) => {
  const [sheets, setSheets] = useState<Array<{ name: string; rows: string[][] }>>([]);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [filter, setFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setActiveSheetIdx(0);
    setFilter('');

    const parse = async () => {
      try {
        let workbook: XLSX.WorkBook;
        if (typeof textContent === 'string') {
          workbook = XLSX.read(textContent, { type: 'string' });
        } else if (blob) {
          const buf = await blob.arrayBuffer();
          workbook = XLSX.read(new Uint8Array(buf), { type: 'array' });
        } else {
          throw new Error('No spreadsheet data available.');
        }

        const parsed = workbook.SheetNames.map((name) => {
          const sheet = workbook.Sheets[name];
          const rawRows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
            header: 1,
            defval: '',
            blankrows: false,
          });
          const maxCols = rawRows.reduce((m, r) => Math.max(m, r.length), 0);
          const rows = rawRows.slice(0, 500).map((r) =>
            Array.from({ length: maxCols }, (_, i) => String(r[i] ?? ''))
          );
          return { name, rows };
        });

        if (!cancelled) {
          setSheets(parsed);
          setLoading(false);
        }
      } catch {
        if (!cancelled) {
          setError(`Could not parse ${filename}. Try viewing raw source or downloading.`);
          setLoading(false);
        }
      }
    };

    parse();
    return () => {
      cancelled = true;
    };
  }, [blob, textContent, filename]);

  const currentSheet = sheets[activeSheetIdx];
  const headers = currentSheet?.rows[0] || [];
  const bodyRows = currentSheet?.rows.slice(1) || [];

  const filteredRows = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return bodyRows;
    return bodyRows.filter((row) => row.some((cell) => cell.toLowerCase().includes(q)));
  }, [bodyRows, filter]);

  if (loading) {
    return (
      <div className="min-h-[380px] flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
        Parsing spreadsheet…
      </div>
    );
  }

  if (error || !currentSheet) {
    return (
      <div className="min-h-[380px] flex items-center justify-center p-8 text-center text-sm text-slate-500 dark:text-slate-400">
        {error || 'This spreadsheet has no readable rows.'}
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full min-h-[420px] bg-white dark:bg-[#0E1117]">
      {/* Toolbar */}
      <div className="px-3 py-2 bg-slate-50 dark:bg-[#161B22] border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1 overflow-x-auto">
          {sheets.map((sheet, idx) => (
            <button
              key={sheet.name}
              type="button"
              onClick={() => setActiveSheetIdx(idx)}
              className={`px-3 py-1 rounded-md text-[12.5px] font-medium whitespace-nowrap transition-colors ${
                idx === activeSheetIdx
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              {sheet.name}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3 ml-auto">
          <div className="relative w-44">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter rows…"
              className="w-full h-7.5 pl-8 pr-2.5 rounded-md text-[12.5px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <span className="text-[12px] font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
            {filteredRows.length} rows
          </span>
        </div>
      </div>

      {/* Table */}
      <div className="flex-1 overflow-auto explorer-scroll">
        <table className="w-full text-left border-collapse text-[13px]">
          <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-[#1C2128] border-b border-slate-200 dark:border-slate-700">
            <tr>
              <th className="py-2 px-3 w-12 text-right font-mono text-[11.5px] text-slate-400 border-r border-slate-200 dark:border-slate-700">
                #
              </th>
              {headers.map((col, idx) => (
                <th
                  key={idx}
                  className="py-2 px-3 font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap border-r border-slate-200/70 dark:border-slate-700/70 last:border-r-0"
                >
                  {col || `Col ${idx + 1}`}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
            {filteredRows.map((row, rIdx) => (
              <tr
                key={rIdx}
                className="hover:bg-blue-50/40 dark:hover:bg-blue-500/5"
              >
                <td className="py-1.5 px-3 text-right font-mono tabular-nums text-[11.5px] text-slate-400 bg-slate-50/70 dark:bg-[#161B22]/50 border-r border-slate-200/70 dark:border-slate-800">
                  {rIdx + 1}
                </td>
                {row.map((cell, cIdx) => {
                  const isNum = cell !== '' && !Number.isNaN(Number(cell));
                  return (
                    <td
                      key={cIdx}
                      className={`py-1.5 px-3 text-slate-700 dark:text-slate-200 border-r border-slate-100 dark:border-slate-800/60 last:border-r-0 whitespace-nowrap max-w-[320px] truncate ${
                        isNum ? 'font-mono tabular-nums text-right' : ''
                      }`}
                    >
                      {cell}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
