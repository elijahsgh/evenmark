export type CalloutKind = 'NOTE' | 'TIP' | 'IMPORTANT' | 'WARNING' | 'CAUTION';

export type TableAlign = 'left' | 'center' | 'right';

export type MdBlock =
  | { type: 'heading'; level: number; text: string; sourceLine: number }
  | { type: 'hr'; sourceLine: number }
  | { type: 'code'; lang: string; lines: string[]; sourceLine: number }
  | { type: 'blockquote'; callout?: CalloutKind; lines: string[]; sourceLine: number }
  | {
      type: 'table';
      headers: string[];
      alignments: TableAlign[];
      rows: string[][];
      sourceLine: number;
    }
  | {
      type: 'task';
      checked: boolean;
      indent: number;
      text: string;
      sourceLine: number;
    }
  | {
      type: 'list';
      ordered: boolean;
      marker: string;
      indent: number;
      text: string;
      sourceLine: number;
    }
  | { type: 'paragraph'; text: string; sourceLine: number };

const CALLOUT_RE = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i;
const HR_RE = /^\s{0,3}(?:(\*\s*){3,}|(-\s*){3,}|(_\s*){3,})$/;
const HEADING_RE = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const FENCE_RE = /^\s{0,3}(`{3,}|~{3,})\s*([^\s`~]*)\s*$/;
const TASK_RE = /^(\s*)[-*+]\s+\[([ xX])\]\s+(.*)$/;
const UL_RE = /^(\s*)[-*+]\s+(.*)$/;
const OL_RE = /^(\s*)(\d+[.)])\s+(.*)$/;
const QUOTE_RE = /^\s{0,3}>\s?(.*)$/;
const TABLE_SEP_RE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)+\|?\s*$/;

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) trimmed = trimmed.slice(0, -1);

  const cells: string[] = [];
  let cur = '';
  for (let i = 0; i < trimmed.length; i++) {
    if (trimmed[i] === '\\' && trimmed[i + 1] === '|') {
      cur += '|';
      i++;
    } else if (trimmed[i] === '|') {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += trimmed[i];
    }
  }
  cells.push(cur.trim());
  return cells;
}

function parseTableAlignments(line: string): TableAlign[] {
  return splitTableRow(line).map((cell) => {
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    if (left && right) return 'center';
    if (right) return 'right';
    return 'left';
  });
}

function indentLevel(spaces: string): number {
  const expanded = spaces.replace(/\t/g, '  ').length;
  return Math.min(3, Math.floor(expanded / 2));
}

function isBlockStarter(line: string): boolean {
  return (
    line.trim() === '' ||
    HEADING_RE.test(line) ||
    HR_RE.test(line) ||
    FENCE_RE.test(line) ||
    QUOTE_RE.test(line) ||
    TASK_RE.test(line) ||
    UL_RE.test(line) ||
    OL_RE.test(line)
  );
}

/**
 * Parse a Markdown document into an ordered list of block nodes,
 * retaining original 0-based source line indices for interactive tasks.
 */
export function parseMarkdown(source: string): MdBlock[] {
  const rawLines = source.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const blocks: MdBlock[] = [];
  let i = 0;

  while (i < rawLines.length) {
    const line = rawLines[i];

    // Blank line
    if (line.trim() === '') {
      i++;
      continue;
    }

    // Fenced code block
    const fenceMatch = line.match(FENCE_RE);
    if (fenceMatch) {
      const fenceChar = fenceMatch[1][0];
      const fenceLen = fenceMatch[1].length;
      const lang = fenceMatch[2] || '';
      const startLine = i;
      const codeLines: string[] = [];
      i++;
      while (i < rawLines.length) {
        const closeRe = new RegExp(`^\\s{0,3}${fenceChar}{${fenceLen},}\\s*$`);
        if (closeRe.test(rawLines[i])) {
          i++;
          break;
        }
        codeLines.push(rawLines[i]);
        i++;
      }
      blocks.push({ type: 'code', lang, lines: codeLines, sourceLine: startLine });
      continue;
    }

    // Heading (# through ######)
    const headingMatch = line.match(HEADING_RE);
    if (headingMatch) {
      blocks.push({
        type: 'heading',
        level: headingMatch[1].length,
        text: headingMatch[2],
        sourceLine: i,
      });
      i++;
      continue;
    }

    // Setext heading (Title\n=== or Title\n---)
    if (i + 1 < rawLines.length && !isBlockStarter(line)) {
      const next = rawLines[i + 1].trim();
      if (/^={3,}$/.test(next)) {
        blocks.push({ type: 'heading', level: 1, text: line.trim(), sourceLine: i });
        i += 2;
        continue;
      }
      if (/^-{3,}$/.test(next) && !line.includes('|')) {
        blocks.push({ type: 'heading', level: 2, text: line.trim(), sourceLine: i });
        i += 2;
        continue;
      }
    }

    // Horizontal rule
    if (HR_RE.test(line)) {
      blocks.push({ type: 'hr', sourceLine: i });
      i++;
      continue;
    }

    // GFM Table
    if (line.includes('|') && i + 1 < rawLines.length && TABLE_SEP_RE.test(rawLines[i + 1])) {
      const startLine = i;
      const headers = splitTableRow(line);
      const alignments = parseTableAlignments(rawLines[i + 1]);
      const rows: string[][] = [];
      i += 2;
      while (i < rawLines.length && rawLines[i].trim() !== '' && rawLines[i].includes('|')) {
        rows.push(splitTableRow(rawLines[i]));
        i++;
      }
      blocks.push({ type: 'table', headers, alignments, rows, sourceLine: startLine });
      continue;
    }

    // Blockquote (with GitHub-style [!NOTE]/[!WARNING]/etc. callout detection)
    if (QUOTE_RE.test(line)) {
      const startLine = i;
      const quoteLines: string[] = [];
      let callout: CalloutKind | undefined;
      while (i < rawLines.length && QUOTE_RE.test(rawLines[i])) {
        const m = rawLines[i].match(QUOTE_RE)!;
        const inner = m[1];
        if (quoteLines.length === 0 && !callout) {
          const cm = inner.trim().match(CALLOUT_RE);
          if (cm) {
            callout = cm[1].toUpperCase() as CalloutKind;
            if (cm[2].trim()) quoteLines.push(cm[2].trim());
            i++;
            continue;
          }
        }
        quoteLines.push(inner);
        i++;
      }
      blocks.push({ type: 'blockquote', callout, lines: quoteLines, sourceLine: startLine });
      continue;
    }

    // Task list item (- [ ] / - [x])
    const taskMatch = line.match(TASK_RE);
    if (taskMatch) {
      const startLine = i;
      const indent = indentLevel(taskMatch[1]);
      const checked = taskMatch[2].toLowerCase() === 'x';
      const parts = [taskMatch[3].trim()];
      i++;
      while (i < rawLines.length && /^\s{2,}\S/.test(rawLines[i]) && !isBlockStarter(rawLines[i])) {
        parts.push(rawLines[i].trim());
        i++;
      }
      blocks.push({
        type: 'task',
        checked,
        indent,
        text: parts.join(' '),
        sourceLine: startLine,
      });
      continue;
    }

    // Unordered list item
    const ulMatch = line.match(UL_RE);
    if (ulMatch) {
      const startLine = i;
      const indent = indentLevel(ulMatch[1]);
      const parts = [ulMatch[2].trim()];
      i++;
      while (i < rawLines.length && /^\s{2,}\S/.test(rawLines[i]) && !isBlockStarter(rawLines[i])) {
        parts.push(rawLines[i].trim());
        i++;
      }
      blocks.push({
        type: 'list',
        ordered: false,
        marker: '-',
        indent,
        text: parts.join(' '),
        sourceLine: startLine,
      });
      continue;
    }

    // Ordered list item
    const olMatch = line.match(OL_RE);
    if (olMatch) {
      const startLine = i;
      const indent = indentLevel(olMatch[1]);
      const marker = olMatch[2];
      const parts = [olMatch[3].trim()];
      i++;
      while (i < rawLines.length && /^\s{2,}\S/.test(rawLines[i]) && !isBlockStarter(rawLines[i])) {
        parts.push(rawLines[i].trim());
        i++;
      }
      blocks.push({
        type: 'list',
        ordered: true,
        marker,
        indent,
        text: parts.join(' '),
        sourceLine: startLine,
      });
      continue;
    }

    // Paragraph (join consecutive plain text lines)
    const startLine = i;
    const paraLines: string[] = [line.trim()];
    i++;
    while (i < rawLines.length) {
      const next = rawLines[i];
      if (isBlockStarter(next)) break;
      // Stop if next line starts a table
      if (next.includes('|') && i + 1 < rawLines.length && TABLE_SEP_RE.test(rawLines[i + 1])) {
        break;
      }
      paraLines.push(next.trim());
      i++;
    }
    blocks.push({
      type: 'paragraph',
      text: paraLines.join(' '),
      sourceLine: startLine,
    });
  }

  return blocks;
}

/**
 * Toggle the checkbox state ([ ] <-> [x]) on a specific 0-based line in raw Markdown.
 */
export function toggleTaskInMarkdown(markdown: string, sourceLine: number): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  if (sourceLine < 0 || sourceLine >= lines.length) return markdown;
  lines[sourceLine] = lines[sourceLine].replace(
    /^(\s*[-*+]\s+\[)([ xX])(\]\s+)/,
    (_full, pre, mark, post) => `${pre}${mark === ' ' ? 'x' : ' '}${post}`,
  );
  return lines.join('\n');
}
