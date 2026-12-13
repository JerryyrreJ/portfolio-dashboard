export const MAX_FILE_BYTES = 2 * 1024 * 1024;

export class StatementError extends Error {
  constructor(readonly code: 'csv' | 'limit' | 'header' | 'account' | 'secure' | 'unreadable') {
    super(code);
  }
}

// Commas, double-quoted fields (including newlines), escaped quotes, and UTF-8 BOM.
// Fail closed on broken quotes: resyncing at a newline could manufacture a trade.
export function readCsv(input: string) {
  if (input.length > MAX_FILE_BYTES) throw new StatementError('limit');
  if (input.includes('\0') || input.includes('\uFFFD')) throw new StatementError('csv');
  const text = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const rows: { line: number; cells: string[] }[] = [];
  let line = 1;
  let cellCount = 0;
  let i = 0;
  while (i < text.length) {
    const start = line;
    const cells: string[] = [];
    while (true) {
      if (++cellCount > 250_000 || cells.length >= 256) throw new StatementError('limit');
      let value: string;
      if (text[i] === '"') {
        const from = ++i;
        while (true) {
          if (i >= text.length) throw new StatementError('csv');
          if (text[i] === '"') {
            if (text[i + 1] !== '"') break;
            i += 2;
          } else {
            if (text[i++] === '\n') line++;
          }
        }
        value = text.slice(from, i++).replace(/""/g, '"');
      } else {
        const from = i;
        while (i < text.length && text[i] !== ',' && text[i] !== '\n') {
          if (text[i++] === '"') throw new StatementError('csv');
        }
        value = text.slice(from, i);
      }
      cells.push(value.trim());
      if (text[i] !== ',') break;
      i++;
    }
    if (i < text.length && text[i++] !== '\n') throw new StatementError('csv');
    if (cells.length > 1 || cells[0]) rows.push({ line: start, cells });
    if (rows.length > 10_000) throw new StatementError('limit');
    line++;
  }
  return rows;
}
