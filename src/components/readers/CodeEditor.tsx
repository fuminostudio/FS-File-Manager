import React, { useEffect, useMemo, useRef, useState } from 'react';
import { EditorState, Compartment } from '@codemirror/state';
import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
  drawSelection,
  rectangularSelection,
  crosshairCursor,
} from '@codemirror/view';
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from '@codemirror/commands';
import {
  bracketMatching,
  foldGutter,
  foldKeymap,
  indentOnInput,
  syntaxHighlighting,
  defaultHighlightStyle,
} from '@codemirror/language';
import { searchKeymap, openSearchPanel, highlightSelectionMatches } from '@codemirror/search';
import { oneDark } from '@codemirror/theme-one-dark';
import { json } from '@codemirror/lang-json';
import { javascript } from '@codemirror/lang-javascript';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { python } from '@codemirror/lang-python';
import { xml } from '@codemirror/lang-xml';
import { markdown } from '@codemirror/lang-markdown';
import { sql } from '@codemirror/lang-sql';
import { java } from '@codemirror/lang-java';
import { cpp } from '@codemirror/lang-cpp';
import { rust } from '@codemirror/lang-rust';
import { go } from '@codemirror/lang-go';
import { php } from '@codemirror/lang-php';
import { yaml } from '@codemirror/lang-yaml';
import type { Extension } from '@codemirror/state';
import {
  AlertCircle,
  Braces,
  CheckCircle2,
  Minimize2,
  Search,
  WrapText,
} from 'lucide-react';
import { getEffectiveExtension, getLanguageLabel } from '../../utils/format';

function getLanguageExtension(filename: string): Extension | null {
  const ext = getEffectiveExtension(filename);
  switch (ext) {
    case 'json':
    case 'jsonc':
    case 'geojson':
      return json();
    case 'js':
    case 'mjs':
    case 'cjs':
      return javascript();
    case 'jsx':
      return javascript({ jsx: true });
    case 'ts':
    case 'mts':
    case 'cts':
      return javascript({ typescript: true });
    case 'tsx':
      return javascript({ typescript: true, jsx: true });
    case 'html':
    case 'htm':
    case 'xhtml':
      return html();
    case 'css':
    case 'scss':
    case 'sass':
    case 'less':
      return css();
    case 'py':
    case 'pyw':
    case 'pyi':
      return python();
    case 'xml':
    case 'svg':
    case 'xsl':
    case 'plist':
    case 'xaml':
      return xml();
    case 'md':
    case 'mdx':
    case 'markdown':
      return markdown();
    case 'sql':
      return sql();
    case 'java':
    case 'kt':
    case 'kts':
    case 'scala':
    case 'gradle':
      return java();
    case 'c':
    case 'h':
    case 'cpp':
    case 'cc':
    case 'cxx':
    case 'hpp':
    case 'cs':
      return cpp();
    case 'rs':
      return rust();
    case 'go':
      return go();
    case 'php':
      return php();
    case 'yaml':
    case 'yml':
      return yaml();
    default:
      return null;
  }
}

interface CodeEditorProps {
  filename: string;
  value: string;
  dirty: boolean;
  onChange: (nextValue: string) => void;
  onSave: () => void;
}

export const CodeEditor: React.FC<CodeEditorProps> = ({
  filename,
  value,
  dirty,
  onChange,
  onSave,
}) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const onSaveRef = useRef(onSave);
  onChangeRef.current = onChange;
  onSaveRef.current = onSave;

  const themeCompRef = useRef(new Compartment());
  const wrapCompRef = useRef(new Compartment());

  const [wordWrap, setWordWrap] = useState(true);
  const [cursor, setCursor] = useState({ line: 1, col: 1 });
  const [isDark, setIsDark] = useState(() =>
    document.documentElement.classList.contains('dark')
  );

  const ext = getEffectiveExtension(filename);
  const langLabel = getLanguageLabel(filename);
  const isJson = ['json', 'geojson'].includes(ext);

  const jsonValidation = useMemo(() => {
    if (!isJson) return null;
    if (!value.trim()) return { ok: true, message: 'Empty JSON' };
    try {
      JSON.parse(value);
      return { ok: true, message: 'Valid JSON' };
    } catch (err) {
      return { ok: false, message: (err as Error).message };
    }
  }, [isJson, value]);

  // Observe dark mode class changes on <html>
  useEffect(() => {
    const observer = new MutationObserver(() => {
      setIsDark(document.documentElement.classList.contains('dark'));
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });
    return () => observer.disconnect();
  }, []);

  const lightTheme = useMemo(
    () =>
      EditorView.theme({
        '&': {
          backgroundColor: '#FFFFFF',
          color: '#1E293B',
          height: '100%',
          fontSize: '13.5px',
        },
        '.cm-content': {
          fontFamily: '"IBM Plex Mono", ui-monospace, SFMono-Regular, monospace',
          padding: '12px 0',
        },
        '.cm-gutters': {
          backgroundColor: '#F8FAFC',
          color: '#94A3B8',
          borderRight: '1px solid #E2E8F0',
          fontFamily: '"IBM Plex Mono", ui-monospace, SFMono-Regular, monospace',
          fontSize: '12.5px',
        },
        '.cm-activeLine': {
          backgroundColor: '#F1F5F9',
        },
        '.cm-activeLineGutter': {
          backgroundColor: '#E2E8F0',
          color: '#0F172A',
        },
        '.cm-cursor': {
          borderLeftColor: '#1D6FD8',
          borderLeftWidth: '2px',
        },
        '.cm-selectionBackground, ::selection': {
          backgroundColor: '#BFDBFE !important',
        },
        '.cm-panels': {
          backgroundColor: '#F8FAFC',
          color: '#0F172A',
          borderBottom: '1px solid #E2E8F0',
        },
      }),
    []
  );

  const darkOverrides = useMemo(
    () =>
      EditorView.theme({
        '&': {
          height: '100%',
          fontSize: '13.5px',
        },
        '.cm-content': {
          fontFamily: '"IBM Plex Mono", ui-monospace, SFMono-Regular, monospace',
          padding: '12px 0',
        },
        '.cm-gutters': {
          fontFamily: '"IBM Plex Mono", ui-monospace, SFMono-Regular, monospace',
          fontSize: '12.5px',
        },
      }),
    []
  );

  // Mount CodeMirror editor
  useEffect(() => {
    if (!hostRef.current) return;

    const langExt = getLanguageExtension(filename);

    const state = EditorState.create({
      doc: value,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        history(),
        foldGutter(),
        drawSelection(),
        rectangularSelection(),
        crosshairCursor(),
        indentOnInput(),
        bracketMatching(),
        highlightSelectionMatches(),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        ...(langExt ? [langExt] : []),
        themeCompRef.current.of(isDark ? [oneDark, darkOverrides] : lightTheme),
        wrapCompRef.current.of(wordWrap ? EditorView.lineWrapping : []),
        keymap.of([
          {
            key: 'Mod-s',
            run: () => {
              onSaveRef.current();
              return true;
            },
          },
          indentWithTab,
          ...defaultKeymap,
          ...historyKeymap,
          ...foldKeymap,
          ...searchKeymap,
        ]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChangeRef.current(update.state.doc.toString());
          }
          if (update.selectionSet || update.docChanged) {
            const head = update.state.selection.main.head;
            const line = update.state.doc.lineAt(head);
            setCursor({ line: line.number, col: head - line.from + 1 });
          }
        }),
      ],
    });

    const view = new EditorView({ state, parent: hostRef.current });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [filename]);

  // Sync external value changes (e.g., Format JSON button)
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== value) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
      });
    }
  }, [value]);

  // Sync theme
  useEffect(() => {
    viewRef.current?.dispatch({
      effects: themeCompRef.current.reconfigure(
        isDark ? [oneDark, darkOverrides] : lightTheme
      ),
    });
  }, [isDark, lightTheme, darkOverrides]);

  // Sync word wrap
  useEffect(() => {
    viewRef.current?.dispatch({
      effects: wrapCompRef.current.reconfigure(wordWrap ? EditorView.lineWrapping : []),
    });
  }, [wordWrap]);

  const handleFormatJson = () => {
    try {
      const formatted = JSON.stringify(JSON.parse(value), null, 2);
      onChange(formatted);
    } catch {
      // invalid JSON - validation banner already explains error
    }
  };

  const handleMinifyJson = () => {
    try {
      const minified = JSON.stringify(JSON.parse(value));
      onChange(minified);
    } catch {
      // ignore
    }
  };

  const lineCount = value ? value.split('\n').length : 1;

  return (
    <div className="flex flex-col h-full min-h-[440px] bg-white dark:bg-[#282C34]">
      {/* Compact IDE Sub-toolbar */}
      <div className="h-9 px-3 border-b border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-[#21252B] flex items-center justify-between gap-3 shrink-0 text-[12px]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-mono font-medium text-blue-700 dark:text-blue-300 shrink-0">
            {langLabel}
          </span>
          {jsonValidation && (
            <span
              className={`inline-flex items-center gap-1 truncate ${
                jsonValidation.ok
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-red-600 dark:text-red-400'
              }`}
              title={jsonValidation.message}
            >
              {jsonValidation.ok ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="truncate">{jsonValidation.message}</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {isJson && (
            <>
              <button
                type="button"
                onClick={handleFormatJson}
                disabled={!jsonValidation?.ok}
                title="Format JSON (pretty print)"
                className="inline-flex items-center gap-1 px-2 py-1 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-700/70 disabled:opacity-35 whitespace-nowrap"
              >
                <Braces className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Format</span>
              </button>
              <button
                type="button"
                onClick={handleMinifyJson}
                disabled={!jsonValidation?.ok}
                title="Minify JSON"
                className="inline-flex items-center gap-1 px-2 py-1 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-700/70 disabled:opacity-35 whitespace-nowrap"
              >
                <Minimize2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Minify</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => viewRef.current && openSearchPanel(viewRef.current)}
            title="Find & Replace (Ctrl/Cmd + F)"
            className="inline-flex items-center gap-1 px-2 py-1 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-700/70 whitespace-nowrap"
          >
            <Search className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Find</span>
          </button>
          <button
            type="button"
            onClick={() => setWordWrap((w) => !w)}
            title="Toggle word wrap"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded whitespace-nowrap ${
              wordWrap
                ? 'bg-blue-50 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-700/70'
            }`}
          >
            <WrapText className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Wrap</span>
          </button>
        </div>
      </div>

      {/* CodeMirror Mount Point */}
      <div
        ref={hostRef}
        className="flex-1 min-h-[380px] overflow-auto explorer-scroll"
      />

      {/* IDE Status Bar */}
      <div className="h-7 px-3 border-t border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-[#21252B] flex items-center justify-between gap-4 text-[11.5px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
        <div className="flex items-center gap-3">
          <span>
            Ln {cursor.line}, Col {cursor.col}
          </span>
          <span>
            {lineCount} {lineCount === 1 ? 'line' : 'lines'}
          </span>
          <span className="hidden sm:inline">{value.length.toLocaleString()} chars</span>
        </div>
        <div className="flex items-center gap-3">
          <span>{dirty ? 'Modified · Ctrl+S to save' : 'Saved'}</span>
          <span className="hidden sm:inline">UTF-8</span>
          <span>{langLabel}</span>
        </div>
      </div>
    </div>
  );
};
