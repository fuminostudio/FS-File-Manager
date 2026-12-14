import React, { useEffect, useState } from 'react';
import mammoth from 'mammoth';
import DOMPurify from 'dompurify';

interface DocxReaderProps {
  blob: Blob;
  filename: string;
}

export const DocxReader: React.FC<DocxReaderProps> = ({ blob, filename }) => {
  const [html, setHtml] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    blob
      .arrayBuffer()
      .then((arrayBuffer) => mammoth.convertToHtml({ arrayBuffer }))
      .then((result) => {
        if (cancelled) return;
        const clean = DOMPurify.sanitize(result.value, {
          USE_PROFILES: { html: true },
        });
        setHtml(clean);
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) {
          setError(`Could not read Word document "${filename}".`);
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [blob, filename]);

  if (loading) {
    return (
      <div className="min-h-[380px] flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
        Opening document…
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-[380px] flex items-center justify-center p-8 text-center text-sm text-slate-500 dark:text-slate-400">
        {error}
      </div>
    );
  }

  return (
    <div className="min-h-[420px] p-5 sm:p-8 bg-slate-100 dark:bg-[#0E1117]">
      <article
        className="max-w-3xl mx-auto bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl p-6 sm:p-10 shadow-xs text-[15px] leading-relaxed text-slate-800 dark:text-slate-200 [&_h1]:font-display [&_h1]:text-2xl [&_h1]:font-bold [&_h1]:mb-4 [&_h2]:font-display [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:mt-6 [&_h2]:mb-2 [&_h3]:font-semibold [&_h3]:mt-4 [&_h3]:mb-1.5 [&_p]:mb-3 [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:mb-3 [&_ol]:list-decimal [&_ol]:pl-6 [&_ol]:mb-3 [&_table]:w-full [&_table]:border-collapse [&_table]:my-4 [&_td]:border [&_td]:border-slate-200 [&_td]:dark:border-slate-700 [&_td]:px-2.5 [&_td]:py-1.5 [&_th]:border [&_th]:border-slate-200 [&_th]:dark:border-slate-700 [&_th]:px-2.5 [&_th]:py-1.5 [&_th]:bg-slate-50 [&_th]:dark:bg-slate-800"
        dangerouslySetInnerHTML={{ __html: html || '<p>(Empty document)</p>' }}
      />
    </div>
  );
};
