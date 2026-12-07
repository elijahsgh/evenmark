import {
  BODY_MAX_PX,
  BODY_WIDTH,
  charWidthPx,
  fitToPx,
  makeRule,
  measureTextPx,
  resolveViewportLayout,
  wrapText,
} from './metrics.js';
import { type CalloutKind, type MdBlock, parseMarkdown } from './parser.js';
import type {
  HeadingEntry,
  InlineOverlaySpan,
  InlineStyleKind,
  RenderedDocument,
  RenderedLine,
  RenderStyle,
  TaskEntry,
  ViewportLayout,
  ViewportOptions,
} from './types.js';

export interface RenderMarkdownOptions {
  style?: RenderStyle;
  maxPx?: number;
  tableWidthPx?: number;
  layout?: ViewportOptions | ViewportLayout;
}

/**
 * Map Unicode characters that are NOT in the Even G2 LVGL font
 * (empirically verified via evenhub-simulator) to crisp supported glyphs.
 */
const G2_GLYPH_FALLBACKS: Record<string, string> = {
  '☐': '□',
  '☑': '■',
  '☒': '■',
  '✓': '√',
  '✔': '√',
  '✗': '×',
  '✕': '×',
  '◦': '◇',
  '▸': '▶',
  '▹': '▷',
  '►': '▶',
  '▪': '■',
  '▫': '□',
  '◉': '●',
  '┄': '─',
  '┅': '━',
  '╔': '┌',
  '╗': '┐',
  '╚': '└',
  '╝': '┘',
  '║': '│',
  '▒': '─',
  '░': '─',
  '–': '-',
  '—': '-',
  '‘': "'",
  '’': "'",
  '“': '"',
  '”': '"',
};

const ASCII_GLYPH_FALLBACKS: Record<string, string> = {
  '□': '[ ]',
  '■': '[x]',
  '√': 'v',
  '×': 'x',
  '•': '-',
  '·': '.',
  '◇': '*',
  '◆': '*',
  '◈': '*',
  '▶': '>',
  '▷': '>',
  '◀': '<',
  '◁': '<',
  '▲': '^',
  '▼': 'v',
  '→': '->',
  '←': '<-',
  '↑': '^',
  '↓': 'v',
  '★': '*',
  '☆': '*',
  '…': '...',
  '«': '*',
  '»': '*',
  '›': '>',
  '─': '-',
  '━': '=',
  '═': '=',
  '│': '|',
  '┃': '|',
  '┌': '+',
  '┐': '+',
  '└': '+',
  '┘': '+',
  '╭': '+',
  '╮': '+',
  '╰': '+',
  '╯': '+',
  '├': '+',
  '┤': '+',
  '┬': '+',
  '┴': '+',
  '┼': '+',
  '●': '*',
  '○': 'o',
  '█': '#',
};

export function sanitizeForGlasses(text: string, style: RenderStyle): string {
  let out = '';
  for (const ch of text) {
    const normalized = G2_GLYPH_FALLBACKS[ch] ?? ch;
    if (style === 'ascii') {
      if (ASCII_GLYPH_FALLBACKS[normalized] !== undefined) {
        out += ASCII_GLYPH_FALLBACKS[normalized];
        continue;
      }
      const code = normalized.codePointAt(0) ?? 32;
      if (code >= 32 && code <= 126) {
        out += normalized;
      } else if (normalized === '\t') {
        out += '  ';
      } else {
        out += ' ';
      }
    } else {
      const code = normalized.codePointAt(0) ?? 32;
      if (code > 0xffff) continue;
      out += normalized;
    }
  }
  return out;
}

interface StyledRun {
  text: string;
  inline?: InlineStyleKind;
}

/**
 * Tokenize inline Markdown into clean runs with style tags.
 * In Unicode mode, bold/italic/strikethrough render as clean text plus exact
 * visual overlay spans (2px faux-bold, centerline strike bar, subtle underline).
 */
function parseInlineRuns(raw: string, style: RenderStyle): StyledRun[] {
  const runs: StyledRun[] = [];
  let i = 0;

  const pushText = (text: string, inline?: InlineStyleKind) => {
    const clean = sanitizeForGlasses(text, style);
    if (!clean) return;
    const prev = runs[runs.length - 1];
    if (prev && prev.inline === inline) {
      prev.text += clean;
    } else {
      runs.push({ text: clean, inline });
    }
  };

  while (i < raw.length) {
    // Escaped character
    if (raw[i] === '\\' && i + 1 < raw.length && /[\\`*_{}[\]()#+\-.!|>]/.test(raw[i + 1])) {
      pushText(raw[i + 1]);
      i += 2;
      continue;
    }

    // Inline code (`code`) — G2 font lacks backtick glyph, so use crisp brackets
    if (raw[i] === '`') {
      const end = raw.indexOf('`', i + 1);
      if (end !== -1) {
        const inner = raw.slice(i + 1, end).trim();
        pushText(`[${inner}]`);
        i = end + 1;
        continue;
      }
    }

    // Image ![alt](url) -> [IMG: alt]
    if (raw[i] === '!' && raw[i + 1] === '[') {
      const m = raw.slice(i).match(/^!\[([^\]]*)\]\([^)]+\)/);
      if (m) {
        pushText(`[IMG: ${m[1].trim() || 'image'}]`);
        i += m[0].length;
        continue;
      }
    }

    // Link [label](url) -> label →
    if (raw[i] === '[') {
      const m = raw.slice(i).match(/^\[([^\]]+)\]\(([^)]+)\)/);
      if (m) {
        const label = m[1].trim();
        const arrow = style === 'unicode' ? ' →' : ' ->';
        pushText(label ? `${label}${arrow}` : m[2].trim());
        i += m[0].length;
        continue;
      }
    }

    // Bold + Italic (***text*** or ___text___)
    if (raw.startsWith('***', i) || raw.startsWith('___', i)) {
      const delim = raw.slice(i, i + 3);
      const end = raw.indexOf(delim, i + 3);
      if (end !== -1 && end > i + 3) {
        const inner = raw.slice(i + 3, end);
        if (style === 'unicode') {
          pushText(inner, 'bold_italic');
        } else {
          pushText(`*${inner}*`);
        }
        i = end + 3;
        continue;
      }
    }

    // Bold (**text** or __text__)
    if (raw.startsWith('**', i) || raw.startsWith('__', i)) {
      const delim = raw.slice(i, i + 2);
      const end = raw.indexOf(delim, i + 2);
      if (end !== -1 && end > i + 2) {
        const inner = raw.slice(i + 2, end);
        if (style === 'unicode') {
          pushText(inner, 'bold');
        } else {
          pushText(`*${inner}*`);
        }
        i = end + 2;
        continue;
      }
    }

    // Strikethrough (~~text~~)
    if (raw.startsWith('~~', i)) {
      const end = raw.indexOf('~~', i + 2);
      if (end !== -1 && end > i + 2) {
        const inner = raw.slice(i + 2, end);
        if (style === 'unicode') {
          pushText(inner, 'strike');
        } else {
          pushText(`~${inner}~`);
        }
        i = end + 2;
        continue;
      }
    }

    // Italic (*text* or _text_)
    if (raw[i] === '*' || (raw[i] === '_' && (i === 0 || /\s/.test(raw[i - 1])))) {
      const delim = raw[i];
      if (raw[i + 1] !== delim && raw[i + 1] !== ' ') {
        const end = raw.indexOf(delim, i + 1);
        if (end !== -1 && end > i + 1 && raw[end - 1] !== ' ') {
          const inner = raw.slice(i + 1, end);
          if (style === 'unicode') {
            pushText(inner, 'italic');
          } else {
            pushText(`_${inner}_`);
          }
          i = end + 1;
          continue;
        }
      }
    }

    pushText(raw[i]);
    i++;
  }

  return runs;
}

export function renderInlinePlain(raw: string, style: RenderStyle): string {
  return parseInlineRuns(raw, style)
    .map((r) => r.text)
    .join('');
}

interface WrappedStyledLine {
  text: string;
  spans: InlineOverlaySpan[];
}

interface WordToken {
  text: string;
  inline?: InlineStyleKind;
  leadingSpace: boolean;
}

/**
 * Word-wrap styled inline runs to maxPx and record exact pixel (xPx, widthPx)
 * coordinates for every styled span on each resulting visual line.
 */
function wrapStyledRuns(
  runs: StyledRun[],
  maxPx: number,
  firstPrefix = '',
  contPrefix = '',
): WrappedStyledLine[] {
  const tokens: WordToken[] = [];
  let pendingSpace = false;

  for (const run of runs) {
    const parts = run.text.split(/(\s+)/);
    for (const part of parts) {
      if (!part) continue;
      if (/^\s+$/.test(part)) {
        pendingSpace = true;
      } else {
        tokens.push({
          text: part,
          inline: run.inline,
          leadingSpace: pendingSpace && tokens.length > 0,
        });
        pendingSpace = false;
      }
    }
  }

  if (tokens.length === 0) {
    return [{ text: firstPrefix.trimEnd(), spans: [] }];
  }

  const out: WrappedStyledLine[] = [];
  let curPrefix = firstPrefix;
  let curText = curPrefix;
  let curPx = measureTextPx(curPrefix);
  let curSpans: InlineOverlaySpan[] = [];
  let hasWord = false;
  const spacePx = charWidthPx(' ');

  const appendSpanPart = (
    text: string,
    startPx: number,
    widthPx: number,
    inline: InlineStyleKind | undefined,
    joinedWithSpace: boolean,
  ) => {
    if (!inline) return;
    const prev = curSpans[curSpans.length - 1];
    if (
      prev &&
      prev.kind === inline &&
      Math.abs(prev.xPx + prev.widthPx + (joinedWithSpace ? spacePx : 0) - startPx) <= 1
    ) {
      prev.text += (joinedWithSpace ? ' ' : '') + text;
      prev.widthPx = startPx + widthPx - prev.xPx;
    } else {
      curSpans.push({ kind: inline, text, xPx: startPx, widthPx });
    }
  };

  const flushLine = () => {
    out.push({ text: curText, spans: curSpans });
    curPrefix = contPrefix;
    curText = curPrefix;
    curPx = measureTextPx(curPrefix);
    curSpans = [];
    hasWord = false;
  };

  for (const tok of tokens) {
    const wordPx = measureTextPx(tok.text);
    const addSpace = hasWord && tok.leadingSpace;
    const needed = (addSpace ? spacePx : 0) + wordPx;

    if (curPx + needed <= maxPx) {
      if (addSpace) {
        curText += ' ';
        curPx += spacePx;
      }
      const startPx = curPx;
      curText += tok.text;
      curPx += wordPx;
      appendSpanPart(tok.text, startPx, wordPx, tok.inline, addSpace);
      hasWord = true;
      continue;
    }

    if (hasWord) {
      flushLine();
    }

    if (curPx + wordPx <= maxPx) {
      const startPx = curPx;
      curText += tok.text;
      curPx += wordPx;
      appendSpanPart(tok.text, startPx, wordPx, tok.inline, false);
      hasWord = true;
      continue;
    }

    // Hard-break an overly long word (e.g. URL)
    let chunk = '';
    let chunkPx = 0;
    for (const ch of tok.text) {
      const cw = charWidthPx(ch);
      if (curPx + chunkPx + cw > maxPx && chunk.length > 0) {
        const startPx = curPx;
        curText += chunk;
        curPx += chunkPx;
        appendSpanPart(chunk, startPx, chunkPx, tok.inline, false);
        flushLine();
        chunk = ch;
        chunkPx = cw;
      } else {
        chunk += ch;
        chunkPx += cw;
      }
    }
    if (chunk.length > 0) {
      const startPx = curPx;
      curText += chunk;
      curPx += chunkPx;
      appendSpanPart(chunk, startPx, chunkPx, tok.inline, false);
      hasWord = true;
    }
  }

  if (hasWord || out.length === 0) {
    out.push({ text: curText, spans: curSpans });
  }

  return out;
}

function calloutBadge(kind: CalloutKind, style: RenderStyle): string {
  if (style === 'ascii') {
    return `[${kind}]`;
  }
  switch (kind) {
    case 'NOTE':
      return '◈ NOTE';
    case 'TIP':
      return '★ TIP';
    case 'IMPORTANT':
      return '◆ IMPORTANT';
    case 'WARNING':
      return '▲ WARNING';
    case 'CAUTION':
      return '× CAUTION';
  }
}

function renderTableBlock(
  block: Extract<MdBlock, { type: 'table' }>,
  style: RenderStyle,
  maxPx: number,
  tableWidthPx: number,
  tableId: number,
): RenderedLine[] {
  const out: RenderedLine[] = [];
  const colCount = block.headers.length;
  if (colCount === 0) return out;

  const headers = block.headers.map((h) => renderInlinePlain(h, style));
  const rows = block.rows.map((r) => {
    const normalized: string[] = [];
    for (let c = 0; c < colCount; c++) {
      normalized.push(renderInlinePlain(r[c] ?? '', style));
    }
    return normalized;
  });

  // 2..4 columns render as crisp native multi-container bordered columns on glasses!
  const gapPx = 4;
  const minColPx = 84;
  const usableW = tableWidthPx - gapPx * (colCount - 1);
  if (colCount >= 2 && colCount <= 4 && usableW >= colCount * minColPx) {
    // Measure natural pixel widths (plus 14px horizontal border+padding inside each column box)
    const boxPad = 14;
    const naturalPx = headers.map((h, c) => {
      let maxW = measureTextPx(h);
      for (const r of rows) {
        maxW = Math.max(maxW, measureTextPx(r[c]));
      }
      return Math.max(minColPx, maxW + boxPad + 12);
    });

    const sumNatural = naturalPx.reduce((a, b) => a + b, 0);
    const colWidths = naturalPx.map((w) =>
      Math.max(minColPx, Math.floor((w / sumNatural) * usableW)),
    );
    // Distribute remaining pixels cleanly so columns span the full table width
    const used = colWidths.reduce((a, b) => a + b, 0);
    const diff = usableW - used;
    if (diff !== 0) {
      colWidths[colCount - 1] += diff;
    }

    const fitCells = (cells: string[]) =>
      cells.map((cell, c) => fitToPx(cell, Math.max(40, colWidths[c] - boxPad)));

    const fittedHeaders = fitCells(headers);
    const sepChar = style === 'unicode' ? '─' : '-';
    const dividerCells = colWidths.map((w) => makeRule(sepChar, Math.max(20, w - boxPad)));

    // Header row
    out.push({
      text: fittedHeaders.join(' | '),
      kind: 'table',
      sourceLine: block.sourceLine,
      boldLine: style === 'unicode',
      table: {
        tableId,
        isHeader: true,
        isDivider: false,
        cells: fittedHeaders,
        colWidths,
      },
    });

    // Divider row inside each column box
    out.push({
      text: dividerCells.join('-+-'),
      kind: 'table',
      sourceLine: block.sourceLine,
      table: {
        tableId,
        isHeader: false,
        isDivider: true,
        cells: dividerCells,
        colWidths,
      },
    });

    // Data rows
    for (const r of rows) {
      const fitted = fitCells(r);
      out.push({
        text: fitted.join(' | '),
        kind: 'table',
        sourceLine: block.sourceLine,
        table: {
          tableId,
          isHeader: false,
          isDivider: false,
          cells: fitted,
          colWidths,
        },
      });
    }
    return out;
  }

  // Fallback for 1-column, 5+-column, or narrow-pane tables: clean stacked key-value cards
  const cardBullet = style === 'unicode' ? '◆ ' : '* ';
  for (let rIdx = 0; rIdx < rows.length; rIdx++) {
    const r = rows[rIdx];
    const lead = r[0] || `Row ${rIdx + 1}`;
    for (const l of wrapText(lead, maxPx, cardBullet, '  ')) {
      out.push({
        text: l,
        kind: 'table',
        sourceLine: block.sourceLine,
        boldLine: style === 'unicode',
      });
    }
    for (let c = 1; c < colCount; c++) {
      const pair = `${headers[c]}: ${r[c]}`;
      for (const l of wrapText(pair, maxPx, '  ', '    ')) {
        out.push({ text: l, kind: 'table', sourceLine: block.sourceLine });
      }
    }
  }
  return out;
}

/**
 * Render raw Markdown source into pre-wrapped glasses display lines,
 * with exact pixel overlay spans for true bold/strikethrough/emphasis
 * and structured metadata for native multi-container tables.
 */
export function renderMarkdownForGlasses(
  source: string,
  styleOrOptions: RenderStyle | RenderMarkdownOptions = 'unicode',
  maxPxArg?: number,
): RenderedDocument {
  let style: RenderStyle = 'unicode';
  let maxPx = BODY_MAX_PX;
  let tableWidthPx = BODY_WIDTH;

  if (typeof styleOrOptions === 'string') {
    style = styleOrOptions;
    if (maxPxArg !== undefined) {
      maxPx = maxPxArg;
      tableWidthPx = maxPxArg === BODY_MAX_PX ? BODY_WIDTH : maxPxArg + 12;
    }
  } else {
    const resolvedLayout = styleOrOptions.layout
      ? resolveViewportLayout(styleOrOptions.layout)
      : null;
    style = styleOrOptions.style ?? 'unicode';
    maxPx = styleOrOptions.maxPx ?? resolvedLayout?.bodyMaxPx ?? BODY_MAX_PX;
    tableWidthPx =
      styleOrOptions.tableWidthPx ??
      resolvedLayout?.bodyWidth ??
      (maxPx === BODY_MAX_PX ? BODY_WIDTH : maxPx + 12);
  }

  const blocks = parseMarkdown(source);
  const lines: RenderedLine[] = [];
  const headings: HeadingEntry[] = [];
  const tasks: TaskEntry[] = [];
  let nextTableId = 1;
  let nextQuoteId = 1;
  let nextCodeId = 1;

  const pushBlank = () => {
    if (lines.length > 0 && lines[lines.length - 1].kind !== 'blank') {
      lines.push({ text: '', kind: 'blank' });
    }
  };

  for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
    const block = blocks[bIdx];
    const prevBlock = bIdx > 0 ? blocks[bIdx - 1] : null;

    switch (block.type) {
      case 'heading': {
        if (prevBlock && prevBlock.type !== 'hr') {
          pushBlank();
        }
        const renderedText = renderInlinePlain(block.text, style);
        const startIdx = lines.length;
        headings.push({
          level: block.level,
          text: renderedText,
          lineIndex: startIdx,
        });

        if (block.level === 1) {
          const title = renderedText.toUpperCase();
          const prefix = style === 'unicode' ? '◆ ' : '# ';
          for (const l of wrapText(title, maxPx, prefix, '  ')) {
            lines.push({
              text: l,
              kind: 'h1',
              sourceLine: block.sourceLine,
              boldLine: style === 'unicode',
            });
          }
          const ruleCh = style === 'unicode' ? '═' : '=';
          lines.push({
            text: makeRule(ruleCh, maxPx),
            kind: 'h1',
            sourceLine: block.sourceLine,
          });
        } else if (block.level === 2) {
          const prefix = style === 'unicode' ? '▶ ' : '## ';
          for (const l of wrapText(renderedText, maxPx, prefix, '  ')) {
            lines.push({
              text: l,
              kind: 'h2',
              sourceLine: block.sourceLine,
              boldLine: style === 'unicode',
            });
          }
          const ruleCh = style === 'unicode' ? '─' : '-';
          lines.push({
            text: makeRule(ruleCh, maxPx),
            kind: 'h2',
            sourceLine: block.sourceLine,
          });
        } else if (block.level === 3) {
          const prefix = style === 'unicode' ? '◈ ' : '### ';
          for (const l of wrapText(renderedText, maxPx, prefix, '  ')) {
            lines.push({
              text: l,
              kind: 'h3',
              sourceLine: block.sourceLine,
              boldLine: style === 'unicode',
            });
          }
        } else {
          const prefix = style === 'unicode' ? '› ' : `${'#'.repeat(block.level)} `;
          for (const l of wrapText(renderedText, maxPx, prefix, '  ')) {
            lines.push({ text: l, kind: 'h4', sourceLine: block.sourceLine });
          }
        }
        break;
      }

      case 'hr': {
        const ch = style === 'unicode' ? '─' : '-';
        lines.push({ text: makeRule(ch, maxPx), kind: 'hr', sourceLine: block.sourceLine });
        break;
      }

      case 'task': {
        if (
          prevBlock &&
          prevBlock.type !== 'task' &&
          prevBlock.type !== 'list' &&
          prevBlock.type !== 'heading' &&
          prevBlock.type !== 'hr'
        ) {
          pushBlank();
        }
        const runs = parseInlineRuns(block.text, style);
        const plainText = runs.map((r) => r.text).join('');
        const taskIndex = tasks.length;
        const startLine = lines.length;
        tasks.push({
          text: plainText,
          checked: block.checked,
          sourceLine: block.sourceLine,
          renderedLine: startLine,
        });

        const indent = '  '.repeat(block.indent);
        const box =
          style === 'unicode'
            ? block.checked
              ? '■ '
              : '□ '
            : block.checked
              ? '[x] '
              : '[ ] ';
        const contIndent = indent + (style === 'unicode' ? '     ' : '    ');

        for (const wl of wrapStyledRuns(runs, maxPx, indent + box, contIndent)) {
          lines.push({
            text: wl.text,
            kind: 'task',
            sourceLine: block.sourceLine,
            taskIndex,
            spans: wl.spans.length > 0 ? wl.spans : undefined,
          });
        }
        break;
      }

      case 'list': {
        if (
          prevBlock &&
          prevBlock.type !== 'list' &&
          prevBlock.type !== 'task' &&
          prevBlock.type !== 'heading' &&
          prevBlock.type !== 'hr'
        ) {
          pushBlank();
        }
        const runs = parseInlineRuns(block.text, style);
        const indent = '  '.repeat(block.indent);
        let prefix: string;
        if (block.ordered) {
          prefix = `${indent}${block.marker} `;
        } else if (style === 'unicode') {
          const bullets = ['• ', '◇ ', '› ', '· '];
          prefix = indent + bullets[Math.min(block.indent, bullets.length - 1)];
        } else {
          const bullets = ['- ', '* ', '+ ', '- '];
          prefix = indent + bullets[Math.min(block.indent, bullets.length - 1)];
        }
        const contPrefix = indent + '  ';

        for (const wl of wrapStyledRuns(runs, maxPx, prefix, contPrefix)) {
          lines.push({
            text: wl.text,
            kind: 'list',
            sourceLine: block.sourceLine,
            spans: wl.spans.length > 0 ? wl.spans : undefined,
          });
        }
        break;
      }

      case 'blockquote': {
        if (prevBlock && prevBlock.type !== 'heading' && prevBlock.type !== 'hr') {
          pushBlank();
        }
        if (style === 'unicode') {
          // Indent cleanly beside the continuous native 4px vertical accent bar
          const quoteBlockId = nextQuoteId++;
          const indent = '   ';
          if (block.callout) {
            lines.push({
              text: `${indent}${calloutBadge(block.callout, style)}`,
              kind: 'quote',
              sourceLine: block.sourceLine,
              boldLine: true,
              quoteBlockId,
            });
          }
          for (const qLine of block.lines) {
            if (qLine.trim() === '') {
              lines.push({ text: '', kind: 'quote', sourceLine: block.sourceLine, quoteBlockId });
              continue;
            }
            const runs = parseInlineRuns(qLine, style);
            for (const wl of wrapStyledRuns(runs, maxPx, indent, indent)) {
              lines.push({
                text: wl.text,
                kind: 'quote',
                sourceLine: block.sourceLine,
                spans: wl.spans.length > 0 ? wl.spans : undefined,
                quoteBlockId,
              });
            }
          }
        } else {
          const bar = '| ';
          if (block.callout) {
            lines.push({
              text: `${bar}${calloutBadge(block.callout, style)}`,
              kind: 'quote',
              sourceLine: block.sourceLine,
            });
          }
          for (const qLine of block.lines) {
            if (qLine.trim() === '') {
              lines.push({ text: bar.trimEnd(), kind: 'quote', sourceLine: block.sourceLine });
              continue;
            }
            const runs = parseInlineRuns(qLine, style);
            for (const wl of wrapStyledRuns(runs, maxPx, bar, bar)) {
              lines.push({
                text: wl.text,
                kind: 'quote',
                sourceLine: block.sourceLine,
                spans: wl.spans.length > 0 ? wl.spans : undefined,
              });
            }
          }
        }
        break;
      }

      case 'code': {
        if (prevBlock && prevBlock.type !== 'heading' && prevBlock.type !== 'hr') {
          pushBlank();
        }
        const langTag = block.lang ? sanitizeForGlasses(block.lang, style) : '';
        if (style === 'unicode') {
          // Framed by a continuous native rounded LVGL container border (zero broken │ glyphs)
          const codeBlockId = nextCodeId++;
          const pad = '  ';
          const innerMaxPx = maxPx - 14;
          if (langTag) {
            const lead = `${pad}${langTag} `;
            const remPx = Math.max(0, innerMaxPx - measureTextPx(lead));
            const hdrLine = lead + (remPx >= charWidthPx('─') ? makeRule('─', remPx) : '');
            lines.push({
              text: hdrLine,
              kind: 'code',
              sourceLine: block.sourceLine,
              boldLine: false,
              codeBlockId,
            });
          }
          for (const rawCodeLine of block.lines) {
            const expanded = sanitizeForGlasses(rawCodeLine.replace(/\t/g, '  '), style);
            if (!expanded) {
              lines.push({ text: '', kind: 'code', sourceLine: block.sourceLine, codeBlockId });
              continue;
            }
            const indentMatch = expanded.match(/^(\s*)(.*)$/);
            const leadSpaces = indentMatch ? indentMatch[1] : '';
            const rest = indentMatch ? indentMatch[2] : expanded;
            for (const l of wrapText(rest, innerMaxPx, `${pad}${leadSpaces}`, `${pad}${leadSpaces}  `)) {
              lines.push({ text: l, kind: 'code', sourceLine: block.sourceLine, codeBlockId });
            }
          }
        } else {
          const lead = langTag ? `+-- ${langTag} ` : '+--';
          const remPx = Math.max(0, maxPx - measureTextPx(lead));
          const topBorder = lead + (remPx >= charWidthPx('-') ? makeRule('-', remPx) : '');
          lines.push({ text: topBorder, kind: 'code', sourceLine: block.sourceLine });
          for (const rawCodeLine of block.lines) {
            const expanded = sanitizeForGlasses(rawCodeLine.replace(/\t/g, '  '), style);
            if (!expanded) {
              lines.push({ text: '|', kind: 'code', sourceLine: block.sourceLine });
              continue;
            }
            const indentMatch = expanded.match(/^(\s*)(.*)$/);
            const leadSpaces = indentMatch ? indentMatch[1] : '';
            const rest = indentMatch ? indentMatch[2] : expanded;
            for (const l of wrapText(rest, maxPx, `| ${leadSpaces}`, `| ${leadSpaces}  `)) {
              lines.push({ text: l, kind: 'code', sourceLine: block.sourceLine });
            }
          }
          const botLead = '+';
          const botRem = Math.max(0, maxPx - measureTextPx(botLead));
          lines.push({
            text: botLead + makeRule('-', botRem),
            kind: 'code',
            sourceLine: block.sourceLine,
          });
        }
        break;
      }

      case 'table': {
        if (prevBlock && prevBlock.type !== 'heading' && prevBlock.type !== 'hr') {
          pushBlank();
        }
        lines.push(...renderTableBlock(block, style, maxPx, tableWidthPx, nextTableId++));
        break;
      }

      case 'paragraph': {
        if (prevBlock && prevBlock.type !== 'heading' && prevBlock.type !== 'hr') {
          pushBlank();
        }
        const runs = parseInlineRuns(block.text, style);
        for (const wl of wrapStyledRuns(runs, maxPx)) {
          lines.push({
            text: wl.text,
            kind: 'para',
            sourceLine: block.sourceLine,
            spans: wl.spans.length > 0 ? wl.spans : undefined,
          });
        }
        break;
      }
    }
  }

  while (lines.length > 0 && lines[lines.length - 1].kind === 'blank') {
    lines.pop();
  }

  if (lines.length === 0) {
    lines.push({ text: '(Empty document)', kind: 'para' });
  }

  return { lines, headings, tasks };
}

/**
 * Format a compact monochrome progress bar using verified G2 glyphs or pure ASCII.
 */
export function formatProgressBar(
  ratio: number,
  style: RenderStyle,
  slots = 8,
): string {
  const clamped = Math.max(0, Math.min(1, ratio));
  const filled = Math.round(clamped * slots);
  const empty = Math.max(0, slots - filled);
  if (style === 'unicode') {
    return `${'█'.repeat(filled)}${'─'.repeat(empty)}`;
  }
  return `[${'='.repeat(filled)}${'-'.repeat(empty)}]`;
}
