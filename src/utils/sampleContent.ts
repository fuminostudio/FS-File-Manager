/**
 * Generates a real, valid, multi-page PDF Blob for the starter Field_Manual_v2.pdf
 * so the PDF reader renders real readable pages out of the box without needing external URLs.
 */
export function generateSampleManualPdfBlob(): Blob {
  const escapePdfText = (str: string) =>
    str.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

  const makePageContent = (lines: Array<{ text: string; size: number; y: number; bold?: boolean }>) => {
    const cmds = ['BT'];
    for (const line of lines) {
      const font = line.bold ? '/F2' : '/F1';
      cmds.push(`${font} ${line.size} Tf`);
      cmds.push(`1 0 0 1 56 ${line.y} Tm`);
      cmds.push(`(${escapePdfText(line.text)}) Tj`);
    }
    cmds.push('ET');
    return cmds.join('\n');
  };

  const page1Stream = makePageContent([
    { text: 'FS File Manager', size: 12, y: 740, bold: true },
    { text: 'Field Manual & Quick Reference', size: 22, y: 706, bold: true },
    { text: 'Edition 2  |  December 2026', size: 11, y: 682 },
    { text: '1. Supported File Formats', size: 15, y: 636, bold: true },
    { text: 'FS File Manager opens and previews virtually any local file format directly', size: 11, y: 612 },
    { text: 'in your browser with zero server uploads required.', size: 11, y: 595 },
    { text: '- Documents: PDF reader with zoom & pagination, Word (.docx), Markdown.', size: 11, y: 565 },
    { text: '- Spreadsheets: Excel (.xlsx, .xls, .ods), CSV, and TSV table viewer.', size: 11, y: 547 },
    { text: '- Code Editor: JSON, TypeScript, JavaScript, Python, HTML, CSS, SQL, YAML,', size: 11, y: 529 },
    { text: '  XML, Rust, Go, Java, C/C++, PHP, Shell scripts, and configuration dotfiles.', size: 11, y: 512 },
    { text: '- Media: Images with zoom/rotate, SVG code/preview, Audio, and Video.', size: 11, y: 494 },
    { text: '- Archives & Binary: ZIP inspector/extractor, APK inspector, and Hex Viewer.', size: 11, y: 476 },
    { text: '2. Code Editor Shortcuts', size: 15, y: 432, bold: true },
    { text: '- Ctrl / Cmd + F : Find and replace inside the active file.', size: 11, y: 408 },
    { text: '- Ctrl / Cmd + S : Save edits straight back to browser storage.', size: 11, y: 390 },
    { text: '- Ctrl / Cmd + Z / Y : Undo and redo edits with full history.', size: 11, y: 372 },
    { text: '- JSON files include live syntax validation plus Format and Minify buttons.', size: 11, y: 354 },
    { text: 'Page 1 of 2', size: 10, y: 56 },
  ]);

  const page2Stream = makePageContent([
    { text: 'FS File Manager  |  Field Manual', size: 11, y: 740, bold: true },
    { text: '3. Local Storage & Privacy', size: 15, y: 700, bold: true },
    { text: 'All files you upload, create, extract, or edit are stored locally inside your', size: 11, y: 676 },
    { text: 'browser using IndexedDB and localStorage. Nothing leaves your device.', size: 11, y: 659 },
    { text: '4. Organizing Large Libraries', size: 15, y: 616, bold: true },
    { text: '- Toggle Dual Pane (Split) to browse two folders side by side and drag files.', size: 11, y: 592 },
    { text: '- Open Storage Analyzer to locate files over 500 KB, duplicates, and empty', size: 11, y: 574 },
    { text: '  folders across both Internal Storage and SD Card.', size: 11, y: 557 },
    { text: '- Enable Hidden in the bottom toolbar to inspect dotfiles like .nomedia.', size: 11, y: 539 },
    { text: '- Select multiple files and press Zip to create a real downloadable archive.', size: 11, y: 521 },
    { text: '5. Tips for Fast Navigation', size: 15, y: 478, bold: true },
    { text: '- Click any segment in the path bar to jump back, or click empty space in', size: 11, y: 454 },
    { text: '  the path bar to type a path like /storage/emulated/0/Documents directly.', size: 11, y: 437 },
    { text: '- Press F2 on a single selected item to rename it quickly.', size: 11, y: 419 },
    { text: '- Right-click any row or tap the menu icon for full file actions.', size: 11, y: 401 },
    { text: 'Page 2 of 2', size: 10, y: 56 },
  ]);

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>\nendobj',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 7 0 R >>\nendobj',
    '4 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 8 0 R >>\nendobj',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj',
    '6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj',
    `7 0 obj\n<< /Length ${page1Stream.length} >>\nstream\n${page1Stream}\nendstream\nendobj`,
    `8 0 obj\n<< /Length ${page2Stream.length} >>\nstream\n${page2Stream}\nendstream\nendobj`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj + '\n';
  }

  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${offsets[i].toString().padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

  return new Blob([pdf], { type: 'application/pdf' });
}
