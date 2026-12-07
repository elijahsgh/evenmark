import type {
  FooterBarLayout,
  HeaderBarLayout,
  ViewportLayout,
  ViewportOptions,
} from './types.js';

/**
 * Empirically calibrated pixel advance widths for the Even Realities G2 LVGL
 * system font (576 x 288 monochrome display, 27px line pitch).
 *
 * Every printable ASCII character (32..126) and supported Unicode glyph was
 * measured directly from evenhub-simulator's LVGL v9 framebuffer.
 */

export const GLASSES_WIDTH = 576;
export const GLASSES_HEIGHT = 288;

/** Default body container geometry (paddingLength = 0 for exact overlay registration) */
export const BODY_X = 4;
export const BODY_Y = 44;
export const BODY_WIDTH = 568;
export const BODY_HEIGHT = 196;

/** Exact line-to-line vertical pitch measured from LVGL framebuffer */
export const LINE_HEIGHT_PX = 27;

/** Safe usable wrapping width inside the default 568px body container */
export const BODY_MAX_PX = 556;

/** Safe usable inner width inside bordered header container */
export const HEADER_MAX_PX = 550;

/** 7 visual lines fit in 196px (7 * 27 = 189px <= 196px, zero scrollbar) */
export const BODY_VISIBLE_LINES = 7;

/** Maximum native TextContainerProperty boxes per page */
export const MAX_TEXT_CONTAINERS = 8;

/** Firmware limit for a single text container payload (safety margin below 999 bytes) */
export const MAX_CONTAINER_BYTES = 960;

/** Firmware limit for a single list item label */
export const MAX_LIST_ITEM_BYTES = 60;

export const DEFAULT_HEADER_LAYOUT: HeaderBarLayout = {
  x: 0,
  y: 0,
  width: GLASSES_WIDTH,
  height: 38,
  paddingLength: 3,
  borderWidth: 1,
  borderColor: 5,
  borderRadius: 4,
  textColor: 4,
  maxTextPx: HEADER_MAX_PX,
};

export const DEFAULT_FOOTER_LAYOUT: FooterBarLayout = {
  x: 0,
  y: 252,
  width: GLASSES_WIDTH,
  height: 36,
  paddingLength: 2,
  textColor: 2,
  maxTextPx: BODY_MAX_PX,
};

/**
 * Resolve partial viewport overrides into a complete, self-consistent G2 viewport layout.
 * Passing no arguments yields the exact standard 7-line EvenMark full-screen layout.
 */
export function resolveViewportLayout(options?: ViewportOptions | ViewportLayout): ViewportLayout {
  if (
    options &&
    'visibleLines' in options &&
    'bodyBottomY' in options &&
    'header' in options &&
    'footer' in options
  ) {
    return options;
  }

  const opts = options ?? {};
  const screenWidth = opts.screenWidth ?? GLASSES_WIDTH;
  const screenHeight = opts.screenHeight ?? GLASSES_HEIGHT;
  const lineHeightPx = opts.lineHeightPx ?? LINE_HEIGHT_PX;
  const maxContainers = opts.maxContainers ?? MAX_TEXT_CONTAINERS;

  const showHeader = opts.showHeader ?? true;
  const showFooter = opts.showFooter ?? true;

  const header: HeaderBarLayout | null = showHeader
    ? {
        ...DEFAULT_HEADER_LAYOUT,
        width: screenWidth,
        maxTextPx: Math.max(40, screenWidth - 26),
        ...opts.header,
      }
    : null;

  const footerHeight = opts.footer?.height ?? DEFAULT_FOOTER_LAYOUT.height;
  const footer: FooterBarLayout | null = showFooter
    ? {
        ...DEFAULT_FOOTER_LAYOUT,
        y: screenHeight - footerHeight,
        width: screenWidth,
        maxTextPx: Math.max(40, screenWidth - 20),
        ...opts.footer,
      }
    : null;

  const bodyX = opts.bodyX ?? BODY_X;
  const bodyWidth = opts.bodyWidth ?? Math.max(40, screenWidth - bodyX * 2);
  const bodyY = opts.bodyY ?? (header ? header.y + header.height + 6 : 4);
  const bodyBottomY = opts.bodyBottomY ?? (footer ? footer.y - 4 : screenHeight - 4);
  const defaultBodyHeight =
    header && footer && bodyY === BODY_Y && bodyBottomY === 248
      ? BODY_HEIGHT
      : Math.max(lineHeightPx, bodyBottomY - bodyY);
  const bodyHeight = opts.bodyHeight ?? defaultBodyHeight;
  const bodyMaxPx = opts.bodyMaxPx ?? Math.max(40, bodyWidth - 12);
  const visibleLines = Math.max(1, Math.floor(bodyHeight / lineHeightPx));

  return {
    screenWidth,
    screenHeight,
    bodyX,
    bodyY,
    bodyWidth,
    bodyHeight,
    bodyMaxPx,
    bodyBottomY,
    lineHeightPx,
    visibleLines,
    maxContainers,
    header,
    footer,
  };
}

export const DEFAULT_VIEWPORT_LAYOUT: ViewportLayout = resolveViewportLayout();

const encoder = new TextEncoder();

export function utf8Bytes(str: string): number {
  return encoder.encode(str).length;
}

/**
 * Exact integer advance widths calibrated directly from the G2 LVGL font.
 */
const EXACT_CHAR_WIDTHS: Record<string, number> = {
  ' ': 5.0,
  '!': 4.0,
  '"': 6.0,
  '#': 13.9,
  '$': 12.0,
  '%': 14.0,
  '&': 15.0,
  "'": 4.0,
  '(': 6.0,
  ')': 6.0,
  '*': 8.0,
  '+': 10.0,
  ',': 5.0,
  '-': 10.0,
  '.': 5.0,
  '/': 5.0,
  '0': 12.0,
  '1': 7.0,
  '2': 11.0,
  '3': 12.0,
  '4': 11.9,
  '5': 12.0,
  '6': 12.0,
  '7': 11.9,
  '8': 12.0,
  '9': 12.0,
  ':': 4.0,
  ';': 5.0,
  '<': 10.0,
  '=': 10.0,
  '>': 10.0,
  '?': 12.0,
  '@': 17.0,
  A: 12.9,
  B: 12.0,
  C: 11.0,
  D: 12.0,
  E: 10.0,
  F: 10.0,
  G: 12.0,
  H: 12.0,
  I: 5.0,
  J: 8.0,
  K: 12.0,
  L: 9.0,
  M: 16.0,
  N: 12.0,
  O: 12.0,
  P: 12.0,
  Q: 12.0,
  R: 12.0,
  S: 10.6,
  T: 10.0,
  U: 12.0,
  V: 12.9,
  W: 16.0,
  X: 13.0,
  Y: 12.9,
  Z: 12.0,
  '[': 7.0,
  '\\': 5.0,
  ']': 7.0,
  '^': 10.0,
  _: 9.0,
  '`': 4.0,
  a: 10.9,
  b: 11.0,
  c: 10.0,
  d: 11.0,
  e: 10.0,
  f: 7.0,
  g: 11.0,
  h: 11.0,
  i: 4.9,
  j: 4.9,
  k: 9.0,
  l: 4.0,
  m: 16.0,
  n: 11.0,
  o: 10.0,
  p: 10.8,
  q: 11.0,
  r: 6.9,
  s: 9.9,
  t: 6.0,
  u: 10.8,
  v: 10.9,
  w: 14.9,
  x: 10.9,
  y: 10.9,
  z: 8.9,
  '{': 8,
  '|': 4,
  '}': 8,
  '~': 16,
  // Verified G2 Unicode glyphs
  '─': 20,
  '═': 20,
  '━': 20,
  '│': 20,
  '┃': 20,
  '□': 20,
  '■': 20,
  '○': 20,
  '●': 20,
  '◆': 20,
  '◇': 20,
  '◈': 20,
  '▶': 20,
  '▷': 20,
  '◀': 20,
  '◁': 20,
  '★': 20,
  '☆': 20,
  '×': 10,
  '√': 9,
  '•': 9,
  '·': 5,
  '›': 8,
  '»': 12,
  '«': 12,
  '→': 17,
  '←': 17,
  '↑': 14,
  '↓': 14,
  '▲': 20,
  '▼': 20,
  '█': 20,
  '╭': 20,
  '╮': 20,
  '╰': 20,
  '╯': 20,
  '┌': 20,
  '┐': 20,
  '└': 20,
  '┘': 20,
  '├': 20,
  '┤': 20,
  '┬': 20,
  '┴': 20,
  '┼': 20,
  '…': 10,
};

export function charWidthPx(ch: string): number {
  const exact = EXACT_CHAR_WIDTHS[ch];
  if (exact !== undefined) return exact;
  const code = ch.codePointAt(0) ?? 32;
  if (
    (code >= 0x2500 && code <= 0x26ff) ||
    (code >= 0x2e80 && code <= 0x9fff) ||
    (code >= 0xff00 && code <= 0xffef)
  ) {
    return 20;
  }
  return 11;
}

export function measureTextPx(text: string): number {
  let width = 0;
  for (const ch of text) {
    width += charWidthPx(ch);
  }
  return width;
}

/**
 * Repeat a rule character so it fills targetPx cleanly without overflowing.
 */
export function makeRule(ch: string, targetPx: number): string {
  const unit = charWidthPx(ch);
  const count = Math.max(1, Math.floor(targetPx / unit));
  return ch.repeat(count);
}

/**
 * Truncate text to fit within maxPx, appending ellipsis if truncated.
 */
export function fitToPx(text: string, maxPx: number, ellipsis = '…'): string {
  if (measureTextPx(text) <= maxPx) return text;
  const ellPx = measureTextPx(ellipsis);
  const budget = Math.max(0, maxPx - ellPx);
  let out = '';
  let w = 0;
  for (const ch of text) {
    const cw = charWidthPx(ch);
    if (w + cw > budget) break;
    out += ch;
    w += cw;
  }
  return out.trimEnd() + ellipsis;
}

/**
 * Truncate a string to fit within a strict UTF-8 byte budget.
 */
export function fitToBytes(text: string, maxBytes: number, ellipsis = '…'): string {
  if (utf8Bytes(text) <= maxBytes) return text;
  const ellBytes = utf8Bytes(ellipsis);
  const budget = Math.max(0, maxBytes - ellBytes);
  let out = '';
  let used = 0;
  for (const ch of text) {
    const b = utf8Bytes(ch);
    if (used + b > budget) break;
    out += ch;
    used += b;
  }
  return out.trimEnd() + ellipsis;
}

/**
 * Pad with spaces to align left and right strings inside a single line of width totalPx.
 */
export function alignLeftRight(
  left: string,
  right: string,
  totalPx: number,
  ellipsis = '…',
): string {
  const rightPx = measureTextPx(right);
  const minGapPx = charWidthPx(' ') * 2;
  const leftBudget = Math.max(40, totalPx - rightPx - minGapPx);
  const clippedLeft = fitToPx(left, leftBudget, ellipsis);
  const usedPx = measureTextPx(clippedLeft) + rightPx;
  const remainingPx = Math.max(minGapPx, totalPx - usedPx);
  const spaces = Math.max(1, Math.floor(remainingPx / charWidthPx(' ')));
  return `${clippedLeft}${' '.repeat(spaces)}${right}`;
}

/**
 * Word-wrap plain text into lines that strictly fit within maxPx.
 */
export function wrapText(
  text: string,
  maxPx: number,
  firstPrefix = '',
  contPrefix = '',
): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) {
    return firstPrefix ? [firstPrefix.trimEnd()] : [''];
  }

  const words = clean.split(' ');
  const lines: string[] = [];

  let currentPrefix = firstPrefix;
  let currentLine = currentPrefix;
  let currentPx = measureTextPx(currentPrefix);
  let hasWord = false;
  const spacePx = charWidthPx(' ');

  const pushCurrent = () => {
    lines.push(currentLine);
    currentPrefix = contPrefix;
    currentLine = currentPrefix;
    currentPx = measureTextPx(currentPrefix);
    hasWord = false;
  };

  for (const word of words) {
    const wordPx = measureTextPx(word);
    const needed = hasWord ? spacePx + wordPx : wordPx;

    if (currentPx + needed <= maxPx) {
      currentLine += (hasWord ? ' ' : '') + word;
      currentPx += needed;
      hasWord = true;
      continue;
    }

    if (hasWord) {
      pushCurrent();
    }

    if (currentPx + wordPx <= maxPx) {
      currentLine += word;
      currentPx += wordPx;
      hasWord = true;
      continue;
    }

    let chunk = '';
    let chunkPx = 0;
    for (const ch of word) {
      const cw = charWidthPx(ch);
      if (currentPx + chunkPx + cw > maxPx && chunk.length > 0) {
        currentLine += chunk;
        pushCurrent();
        chunk = ch;
        chunkPx = cw;
      } else {
        chunk += ch;
        chunkPx += cw;
      }
    }
    if (chunk.length > 0) {
      currentLine += chunk;
      currentPx += chunkPx;
      hasWord = true;
    }
  }

  if (hasWord || lines.length === 0) {
    lines.push(currentLine);
  }

  return lines;
}

/**
 * Clamp a slice of lines so its UTF-8 byte length stays under MAX_CONTAINER_BYTES.
 */
export function joinLinesWithinByteBudget(lines: string[], maxBytes = MAX_CONTAINER_BYTES): string {
  const out: string[] = [];
  let bytes = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const sep = i === 0 ? 0 : 1;
    const lb = utf8Bytes(line);
    if (bytes + sep + lb <= maxBytes) {
      out.push(line);
      bytes += sep + lb;
    } else {
      const rem = maxBytes - bytes - sep;
      if (rem > 6) {
        out.push(fitToBytes(line, rem));
      }
      break;
    }
  }
  return out.join('\n');
}
