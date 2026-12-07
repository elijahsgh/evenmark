export type RenderStyle = 'unicode' | 'ascii';

export type BrightnessLevel = 2 | 3 | 4;

export type ScrollStep = 1 | 3 | 6;

export type LineKind =
  | 'h1'
  | 'h2'
  | 'h3'
  | 'h4'
  | 'hr'
  | 'task'
  | 'list'
  | 'quote'
  | 'code'
  | 'table'
  | 'para'
  | 'blank';

export type InlineStyleKind = 'bold' | 'italic' | 'strike' | 'bold_italic';

export interface InlineOverlaySpan {
  kind: InlineStyleKind;
  text: string;
  xPx: number;
  widthPx: number;
}

export interface TableLineMeta {
  tableId: number;
  isHeader: boolean;
  isDivider: boolean;
  cells: string[];
  colWidths: number[];
}

export interface HeadingEntry {
  level: number;
  text: string;
  lineIndex: number;
}

export interface TaskEntry {
  text: string;
  checked: boolean;
  sourceLine: number;
  renderedLine: number;
}

export interface RenderedLine {
  text: string;
  kind: LineKind;
  sourceLine?: number;
  taskIndex?: number;
  /** Whole line should be 2px faux-bolded (e.g., H1/H2/H3) */
  boldLine?: boolean;
  /** Pixel-positioned inline overlays (bold, strikethrough, italic underline) */
  spans?: InlineOverlaySpan[];
  /** Structured table row data for native multi-container bordered columns */
  table?: TableLineMeta;
  /** Contiguous blockquote group ID for rendering a continuous native left accent bar */
  quoteBlockId?: number;
  /** Contiguous fenced code block group ID for rendering a continuous native rounded frame */
  codeBlockId?: number;
}

export interface RenderedDocument {
  lines: RenderedLine[];
  headings: HeadingEntry[];
  tasks: TaskEntry[];
}

export interface MarkdownDoc {
  id: string;
  title: string;
  content: string;
  updatedAt: number;
}

export interface HeaderBarLayout {
  x: number;
  y: number;
  width: number;
  height: number;
  paddingLength: number;
  borderWidth: number;
  borderColor: number;
  borderRadius: number;
  textColor: number;
  maxTextPx: number;
}

export interface FooterBarLayout {
  x: number;
  y: number;
  width: number;
  height: number;
  paddingLength: number;
  textColor: number;
  maxTextPx: number;
}

export interface ViewportLayout {
  screenWidth: number;
  screenHeight: number;
  bodyX: number;
  bodyY: number;
  bodyWidth: number;
  bodyHeight: number;
  bodyMaxPx: number;
  bodyBottomY: number;
  lineHeightPx: number;
  visibleLines: number;
  maxContainers: number;
  header: HeaderBarLayout | null;
  footer: FooterBarLayout | null;
}

export interface ViewportOptions {
  /** Include the top bordered header bar (default: true). */
  showHeader?: boolean;
  /** Include the bottom footer bar (default: true). */
  showFooter?: boolean;
  screenWidth?: number;
  screenHeight?: number;
  bodyX?: number;
  bodyY?: number;
  bodyWidth?: number;
  bodyHeight?: number;
  bodyMaxPx?: number;
  bodyBottomY?: number;
  lineHeightPx?: number;
  maxContainers?: number;
  header?: Partial<HeaderBarLayout>;
  footer?: Partial<FooterBarLayout>;
}
