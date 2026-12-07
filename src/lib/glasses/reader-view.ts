import type { EvenAppBridge, EvenHubEvent } from '@evenrealities/even_hub_sdk';
import { composeReaderPage, type TextBoxSpec } from '../compositor/compositor.js';
import {
  MAX_CONTAINER_BYTES,
  MAX_LIST_ITEM_BYTES,
  alignLeftRight,
  fitToBytes,
  fitToPx,
  resolveViewportLayout,
  utf8Bytes,
} from '../markdown/metrics.js';
import { toggleTaskInMarkdown } from '../markdown/parser.js';
import { formatProgressBar, renderMarkdownForGlasses } from '../markdown/renderer.js';
import type {
  BrightnessLevel,
  RenderedDocument,
  RenderStyle,
  ScrollStep,
  TaskEntry,
  ViewportLayout,
  ViewportOptions,
} from '../markdown/types.js';
import {
  EvenMarkPagePusher,
  type EvenMarkBridgeLike,
  type MenuItemSpec,
  parseGlassesEvent,
} from './bridge-adapter.js';

export type ReaderSubMode = 'reader' | 'headings' | 'checklists';

export const DEFAULT_READER_MENU_IDS = {
  HEADINGS: 2,
  CHECKLISTS: 3,
  TOGGLE_STYLE: 4,
  CYCLE_SCROLL: 5,
  CYCLE_BRIGHTNESS: 6,
  BACK_TO_TOP: 7,
} as const;

export interface ReaderChromeContext {
  title: string;
  currentPage: number;
  totalPages: number;
  scrollLine: number;
  maxScrollLine: number;
  progressPercent: number;
  progressRatio: number;
  style: RenderStyle;
  activeHeading: string;
  rendered: RenderedDocument;
  layout: ViewportLayout;
}

export interface ReaderScreenSnapshot {
  mode: ReaderSubMode;
  headerText: string;
  bodyText: string;
  footerText: string;
  bodyBrightness: BrightnessLevel;
  boxes: TextBoxSpec[];
  layoutSignature: string;
  listTitle?: string;
  listItems?: string[];
  listSelectedIndex?: number;
  payloadBytes: number;
}

export interface ReaderViewState {
  title: string;
  markdown: string;
  mode: ReaderSubMode;
  style: RenderStyle;
  scrollStep: ScrollStep;
  brightness: BrightnessLevel;
  scrollLine: number;
  rendered: RenderedDocument;
  layout: ViewportLayout;
  screen: ReaderScreenSnapshot;
  lastEventLog: string;
}

export interface TaskToggleDetail {
  sourceLine: number;
  markdown: string;
  task: TaskEntry;
}

export interface MarkdownReaderViewOptions {
  bridge?: EvenMarkBridgeLike | EvenAppBridge | null;
  /** Set true only if this view owns the app's very first `createStartUpPageContainer` call. */
  useStartupPage?: boolean;
  title?: string;
  markdown?: string;
  style?: RenderStyle;
  scrollStep?: ScrollStep;
  brightness?: BrightnessLevel;
  layout?: ViewportOptions | ViewportLayout;
  formatHeader?: (ctx: ReaderChromeContext) => string;
  formatFooter?: (ctx: ReaderChromeContext) => string;
  buildMenuItems?: (state: ReaderViewState) => MenuItemSpec[];
  onTaskToggle?: (detail: TaskToggleDetail) => void;
  /** Return `true` to indicate the host handled this menu item ID. */
  onMenuSelect?: (itemID: number) => boolean | void;
  /** Called on double-tap while in `reader` mode (e.g., to navigate back in a host app). */
  onDoubleTap?: () => void;
  onPrefsChange?: (prefs: {
    style: RenderStyle;
    scrollStep: ScrollStep;
    brightness: BrightnessLevel;
  }) => void;
}

type ReaderListener = (state: ReaderViewState) => void;

export function defaultFormatHeader(ctx: ReaderChromeContext): string {
  const ellipsis = ctx.style === 'unicode' ? '…' : '...';
  const titleBadge = ctx.style === 'unicode' ? '◆ ' : '# ';
  const maxPx = ctx.layout.header?.maxTextPx ?? ctx.layout.bodyMaxPx;
  return fitToBytes(
    alignLeftRight(`${titleBadge}${ctx.title}`, `P.${ctx.currentPage}/${ctx.totalPages}`, maxPx, ellipsis),
    MAX_CONTAINER_BYTES,
    ellipsis,
  );
}

export function defaultFormatFooter(ctx: ReaderChromeContext): string {
  const ellipsis = ctx.style === 'unicode' ? '…' : '...';
  const maxPx = ctx.layout.footer?.maxTextPx ?? ctx.layout.bodyMaxPx;
  const bar = formatProgressBar(ctx.progressRatio, ctx.style, 8);
  const modeTag = ctx.style === 'unicode' ? 'UNI' : 'ASC';
  const doneTasks = ctx.rendered.tasks.filter((t) => t.checked).length;
  const taskTag =
    ctx.rendered.tasks.length > 0
      ? ctx.style === 'unicode'
        ? ` · ■${doneTasks}/${ctx.rendered.tasks.length}`
        : ` | [${doneTasks}/${ctx.rendered.tasks.length}]`
      : '';
  const rightHint = ctx.activeHeading ? `${ctx.activeHeading}${taskTag}` : `${modeTag}${taskTag}`;
  const footerLeft = `${bar} ${ctx.progressPercent}%`;
  return fitToBytes(
    alignLeftRight(
      footerLeft,
      fitToPx(rightHint, Math.max(80, Math.floor(maxPx * 0.52)), ellipsis),
      maxPx,
      ellipsis,
    ),
    MAX_CONTAINER_BYTES,
    ellipsis,
  );
}

/**
 * Composable, host-agnostic Markdown reader view for Even Realities G2 glasses.
 * Works headless (browser preview / tests) or attached to any existing `EvenAppBridge`.
 */
export class MarkdownReaderView {
  private pusher: EvenMarkPagePusher;
  private listeners = new Set<ReaderListener>();
  private layout: ViewportLayout;
  private title: string;
  private markdown: string;
  private style: RenderStyle;
  private scrollStep: ScrollStep;
  private brightness: BrightnessLevel;
  private mode: ReaderSubMode = 'reader';
  private scrollLine = 0;
  private listSelectedIndex = 0;
  private lastEventLog = 'Ready';
  private rendered: RenderedDocument;

  private readonly formatHeaderFn: (ctx: ReaderChromeContext) => string;
  private readonly formatFooterFn: (ctx: ReaderChromeContext) => string;
  private readonly buildMenuItemsFn?: (state: ReaderViewState) => MenuItemSpec[];
  private readonly onTaskToggleCb?: (detail: TaskToggleDetail) => void;
  private readonly onMenuSelectCb?: (itemID: number) => boolean | void;
  private readonly onDoubleTapCb?: () => void;
  private readonly onPrefsChangeCb?: (prefs: {
    style: RenderStyle;
    scrollStep: ScrollStep;
    brightness: BrightnessLevel;
  }) => void;

  constructor(options: MarkdownReaderViewOptions = {}) {
    this.pusher = new EvenMarkPagePusher(options.bridge ?? null, {
      useStartupPage: options.useStartupPage ?? false,
    });
    this.layout = resolveViewportLayout(options.layout);
    this.title = options.title ?? 'Document';
    this.markdown = options.markdown ?? '';
    this.style = options.style ?? 'unicode';
    this.scrollStep = options.scrollStep ?? 3;
    this.brightness = options.brightness ?? 4;
    this.formatHeaderFn = options.formatHeader ?? defaultFormatHeader;
    this.formatFooterFn = options.formatFooter ?? defaultFormatFooter;
    this.buildMenuItemsFn = options.buildMenuItems;
    this.onTaskToggleCb = options.onTaskToggle;
    this.onMenuSelectCb = options.onMenuSelect;
    this.onDoubleTapCb = options.onDoubleTap;
    this.onPrefsChangeCb = options.onPrefsChange;

    this.rendered = renderMarkdownForGlasses(this.markdown, {
      style: this.style,
      layout: this.layout,
    });
  }

  getPusher(): EvenMarkPagePusher {
    return this.pusher;
  }

  setBridge(
    bridge: EvenMarkBridgeLike | EvenAppBridge | null,
    options?: { useStartupPage?: boolean },
  ): void {
    this.pusher.setBridge(bridge, options);
  }

  resetPusherState(): void {
    this.pusher.reset();
  }

  subscribe(listener: ReaderListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => this.listeners.delete(listener);
  }

  getState(): ReaderViewState {
    return {
      title: this.title,
      markdown: this.markdown,
      mode: this.mode,
      style: this.style,
      scrollStep: this.scrollStep,
      brightness: this.brightness,
      scrollLine: this.scrollLine,
      rendered: this.rendered,
      layout: this.layout,
      screen: this.buildScreenSnapshot(),
      lastEventLog: this.lastEventLog,
    };
  }

  setLayout(layout: ViewportOptions | ViewportLayout, sync = true): void {
    this.layout = resolveViewportLayout(layout);
    this.recomputeRendered(false);
    this.notify();
    if (sync) void this.sync(true);
  }

  setDocument(
    markdown: string,
    title?: string,
    options: { resetScroll?: boolean; sync?: boolean; forceRebuild?: boolean } = {},
  ): void {
    this.markdown = markdown;
    if (title !== undefined) this.title = title;
    this.recomputeRendered(options.resetScroll ?? true);
    this.notify();
    if (options.sync ?? true) {
      void this.sync(options.forceRebuild ?? (options.resetScroll ?? true));
    }
  }

  setPreferences(
    prefs: Partial<{ style: RenderStyle; scrollStep: ScrollStep; brightness: BrightnessLevel }>,
    sync = false,
  ): void {
    const styleChanged = prefs.style !== undefined && prefs.style !== this.style;
    const prevRatio = this.maxScrollLine() > 0 ? this.scrollLine / this.maxScrollLine() : 0;
    if (prefs.style !== undefined) this.style = prefs.style;
    if (prefs.scrollStep !== undefined) this.scrollStep = prefs.scrollStep;
    if (prefs.brightness !== undefined) this.brightness = prefs.brightness;
    if (styleChanged) {
      this.recomputeRendered(false);
      this.scrollLine = this.clampScroll(Math.round(prevRatio * this.maxScrollLine()));
    }
    this.notify();
    if (sync) void this.sync(false);
  }

  setStyle(style: RenderStyle): void {
    if (this.style === style) return;
    const prevRatio = this.maxScrollLine() > 0 ? this.scrollLine / this.maxScrollLine() : 0;
    this.style = style;
    this.recomputeRendered(false);
    this.scrollLine = this.clampScroll(Math.round(prevRatio * this.maxScrollLine()));
    this.lastEventLog = `Style -> ${style.toUpperCase()}`;
    this.emitPrefsChange();
    this.notify();
    void this.sync(false);
  }

  setScrollStep(step: ScrollStep): void {
    this.scrollStep = step;
    this.lastEventLog = `Scroll step -> ${step} lines`;
    this.emitPrefsChange();
    this.notify();
    void this.sync(false);
  }

  setBrightness(brightness: BrightnessLevel): void {
    this.brightness = brightness;
    this.lastEventLog = `Brightness -> ${brightness}/4`;
    this.emitPrefsChange();
    this.notify();
    void this.sync(false);
  }

  setMode(mode: ReaderSubMode): void {
    this.mode = mode;
    this.listSelectedIndex = 0;
    this.notify();
    void this.sync(true);
  }

  scrollBy(delta: number): void {
    if (this.mode !== 'reader') {
      this.mode = 'reader';
    }
    const next = this.clampScroll(this.scrollLine + delta);
    this.scrollLine = next;
    this.lastEventLog = `Scroll -> line ${next + 1}/${this.rendered.lines.length}`;
    this.notify();
    void this.sync(false);
  }

  nextPage(): void {
    this.scrollBy(Math.max(1, this.layout.visibleLines - 1));
  }

  prevPage(): void {
    this.scrollBy(-Math.max(1, this.layout.visibleLines - 1));
  }

  jumpToLine(lineIndex: number): void {
    this.mode = 'reader';
    this.scrollLine = this.clampScroll(lineIndex);
    this.lastEventLog = `Jump -> line ${this.scrollLine + 1}`;
    this.notify();
    void this.sync(false);
  }

  toggleTask(sourceLine: number): boolean {
    const updated = toggleTaskInMarkdown(this.markdown, sourceLine);
    if (updated === this.markdown) return false;
    this.markdown = updated;
    this.recomputeRendered(false);
    const task = this.rendered.tasks.find((t) => t.sourceLine === sourceLine);
    this.lastEventLog = `Toggled task (line ${sourceLine + 1})`;
    if (task) {
      this.onTaskToggleCb?.({ sourceLine, markdown: updated, task });
    }
    this.notify();
    void this.sync(this.mode === 'checklists');
    return true;
  }

  handleListSelect(index: number): void {
    if (this.mode === 'headings') {
      const heading = this.rendered.headings[index];
      if (heading) {
        this.mode = 'reader';
        this.scrollLine = this.clampScroll(heading.lineIndex);
        this.lastEventLog = `Jump -> ${heading.text}`;
        this.notify();
        void this.sync(true);
      } else {
        this.setMode('reader');
      }
      return;
    }

    if (this.mode === 'checklists') {
      const task = this.rendered.tasks[index];
      if (task) {
        this.toggleTask(task.sourceLine);
      } else {
        this.setMode('reader');
      }
    }
  }

  handleMenuClick(itemID: number): void {
    if (this.onMenuSelectCb?.(itemID) === true) {
      return;
    }
    switch (itemID) {
      case DEFAULT_READER_MENU_IDS.HEADINGS:
        this.lastEventLog = 'Menu -> Headings';
        this.setMode('headings');
        break;
      case DEFAULT_READER_MENU_IDS.CHECKLISTS:
        this.lastEventLog = 'Menu -> Tasks';
        this.setMode('checklists');
        break;
      case DEFAULT_READER_MENU_IDS.TOGGLE_STYLE:
        this.setStyle(this.style === 'unicode' ? 'ascii' : 'unicode');
        break;
      case DEFAULT_READER_MENU_IDS.CYCLE_SCROLL: {
        const next: ScrollStep = this.scrollStep === 3 ? 6 : this.scrollStep === 6 ? 1 : 3;
        this.setScrollStep(next);
        break;
      }
      case DEFAULT_READER_MENU_IDS.CYCLE_BRIGHTNESS: {
        const next: BrightnessLevel = this.brightness === 4 ? 3 : this.brightness === 3 ? 2 : 4;
        this.setBrightness(next);
        break;
      }
      case DEFAULT_READER_MENU_IDS.BACK_TO_TOP:
        this.jumpToLine(0);
        break;
    }
  }

  handleEvent(event: EvenHubEvent): void {
    const parsed = parseGlassesEvent(event);
    if (!parsed) return;

    switch (parsed.type) {
      case 'menu_click':
        this.handleMenuClick(parsed.itemID);
        break;
      case 'list_double_click':
        this.lastEventLog = 'List double-tap -> Reader';
        this.setMode('reader');
        break;
      case 'list_scroll':
        this.listSelectedIndex = parsed.index;
        this.notify();
        break;
      case 'list_select':
        this.handleListSelect(parsed.index);
        break;
      case 'scroll':
        this.scrollBy(parsed.direction === 'down' ? this.scrollStep : -this.scrollStep);
        break;
      case 'click':
        if (this.mode === 'reader') {
          this.nextPage();
        } else {
          this.handleListSelect(this.listSelectedIndex);
        }
        break;
      case 'double_click':
        if (this.mode === 'reader') {
          this.onDoubleTapCb?.();
        } else {
          this.lastEventLog = 'Double-tap -> Reader';
          this.setMode('reader');
        }
        break;
    }
  }

  simulateInput(action: 'up' | 'down' | 'click' | 'double_click'): void {
    if (this.mode !== 'reader') {
      const snap = this.buildScreenSnapshot();
      const count = snap.listItems?.length ?? 0;
      if (action === 'up' && count > 0) {
        this.listSelectedIndex = Math.max(0, this.listSelectedIndex - 1);
        this.notify();
        return;
      }
      if (action === 'down' && count > 0) {
        this.listSelectedIndex = Math.min(count - 1, this.listSelectedIndex + 1);
        this.notify();
        return;
      }
      if (action === 'click') {
        this.handleListSelect(this.listSelectedIndex);
        return;
      }
      if (action === 'double_click') {
        this.setMode('reader');
        return;
      }
    }

    if (action === 'up') this.scrollBy(-this.scrollStep);
    if (action === 'down') this.scrollBy(this.scrollStep);
    if (action === 'click') this.nextPage();
    if (action === 'double_click') this.onDoubleTapCb?.();
  }

  sync(forceRebuild = false): Promise<void> {
    const state = this.getState();
    const snap = state.screen;
    if (snap.mode === 'reader') {
      const menuItems = this.buildReaderMenuItems(state);
      return this.pusher.pushTextPage(snap.boxes, snap.layoutSignature, menuItems, forceRebuild);
    }
    return this.pusher.pushListPage(snap.mode, {
      headerText: snap.headerText,
      listItems: snap.listItems ?? [],
      containerName: `list-${snap.mode}`,
      screenWidth: this.layout.screenWidth,
      screenHeight: this.layout.screenHeight,
    });
  }

  private buildReaderMenuItems(state: ReaderViewState): MenuItemSpec[] {
    if (this.buildMenuItemsFn) {
      return this.buildMenuItemsFn(state).map((it) => ({
        itemID: it.itemID,
        itemName: fitToBytes(it.itemName, 30, '..'),
      }));
    }
    const nextStyle = this.style === 'unicode' ? 'ASCII' : 'Unicode';
    const items: MenuItemSpec[] = [
      { itemID: DEFAULT_READER_MENU_IDS.HEADINGS, itemName: `Headings (${this.rendered.headings.length})` },
      { itemID: DEFAULT_READER_MENU_IDS.CHECKLISTS, itemName: `Tasks (${this.rendered.tasks.length})` },
      { itemID: DEFAULT_READER_MENU_IDS.TOGGLE_STYLE, itemName: `Style: ${nextStyle}` },
      { itemID: DEFAULT_READER_MENU_IDS.CYCLE_SCROLL, itemName: `Step: ${this.scrollStep} lines` },
      { itemID: DEFAULT_READER_MENU_IDS.CYCLE_BRIGHTNESS, itemName: `Bright: ${this.brightness}/4` },
      { itemID: DEFAULT_READER_MENU_IDS.BACK_TO_TOP, itemName: 'Back to Top' },
    ];
    return items.map((it) => ({
      itemID: it.itemID,
      itemName: fitToBytes(it.itemName, 30, '..'),
    }));
  }

  private buildScreenSnapshot(): ReaderScreenSnapshot {
    const style = this.style;
    const ellipsis = style === 'unicode' ? '…' : '...';
    const headerMaxPx = this.layout.header?.maxTextPx ?? this.layout.bodyMaxPx;

    if (this.mode === 'headings') {
      const icon = style === 'unicode' ? '▶ ' : '## ';
      const headerText = alignLeftRight(
        `${icon}HEADINGS (${this.rendered.headings.length})`,
        '2xTap: Back',
        headerMaxPx,
        ellipsis,
      );
      const listItems =
        this.rendered.headings.length > 0
          ? this.rendered.headings.slice(0, 20).map((h) => {
              const indent = '  '.repeat(Math.max(0, h.level - 1));
              const marker =
                h.level === 1
                  ? style === 'unicode'
                    ? '◆ '
                    : '# '
                  : style === 'unicode'
                    ? '› '
                    : '- ';
              return fitToBytes(`${indent}${marker}${h.text}`, MAX_LIST_ITEM_BYTES, ellipsis);
            })
          : ['(No headings in document)'];
      return {
        mode: 'headings',
        headerText,
        bodyText: listItems.join('\n'),
        footerText: '',
        bodyBrightness: this.brightness,
        boxes: [],
        layoutSignature: 'headings',
        listTitle: headerText,
        listItems,
        listSelectedIndex: Math.min(this.listSelectedIndex, Math.max(0, listItems.length - 1)),
        payloadBytes: utf8Bytes(headerText) + listItems.reduce((s, x) => s + utf8Bytes(x), 0),
      };
    }

    if (this.mode === 'checklists') {
      const done = this.rendered.tasks.filter((t) => t.checked).length;
      const total = this.rendered.tasks.length;
      const icon = style === 'unicode' ? '□ ' : '[ ] ';
      const headerText = alignLeftRight(
        `${icon}TASKS (${done}/${total})`,
        'Tap: Toggle',
        headerMaxPx,
        ellipsis,
      );
      const listItems =
        total > 0
          ? this.rendered.tasks.slice(0, 20).map((t) => {
              const box =
                style === 'unicode'
                  ? t.checked
                    ? '■ '
                    : '□ '
                  : t.checked
                    ? '[x] '
                    : '[ ] ';
              return fitToBytes(`${box}${t.text}`, MAX_LIST_ITEM_BYTES, ellipsis);
            })
          : ['(No checkboxes in document)'];
      return {
        mode: 'checklists',
        headerText,
        bodyText: listItems.join('\n'),
        footerText: '',
        bodyBrightness: this.brightness,
        boxes: [],
        layoutSignature: 'checklists',
        listTitle: headerText,
        listItems,
        listSelectedIndex: Math.min(this.listSelectedIndex, Math.max(0, listItems.length - 1)),
        payloadBytes: utf8Bytes(headerText) + listItems.reduce((s, x) => s + utf8Bytes(x), 0),
      };
    }

    const totalLines = this.rendered.lines.length;
    const maxScroll = this.maxScrollLine();
    const visibleCount = this.layout.visibleLines;
    const totalPages = Math.max(1, Math.ceil(totalLines / visibleCount));
    const currentPage = Math.min(totalPages, Math.floor(this.scrollLine / visibleCount) + 1);
    const progressRatio = maxScroll === 0 ? 1 : this.scrollLine / maxScroll;
    const progressPercent = Math.round(progressRatio * 100);

    const chromeCtx: ReaderChromeContext = {
      title: this.title,
      currentPage,
      totalPages,
      scrollLine: this.scrollLine,
      maxScrollLine: maxScroll,
      progressPercent,
      progressRatio,
      style,
      activeHeading: this.currentHeadingLabel(),
      rendered: this.rendered,
      layout: this.layout,
    };

    const headerText = this.layout.header ? this.formatHeaderFn(chromeCtx) : '';
    const footerText = this.layout.footer ? this.formatFooterFn(chromeCtx) : '';

    const visibleLines = this.rendered.lines.slice(this.scrollLine, this.scrollLine + visibleCount);
    const composed = composeReaderPage(
      visibleLines,
      headerText,
      footerText,
      style,
      this.brightness,
      this.layout,
    );

    return {
      mode: 'reader',
      headerText,
      bodyText: visibleLines.map((l) => l.text).join('\n'),
      footerText,
      bodyBrightness: this.brightness,
      boxes: composed.boxes,
      layoutSignature: composed.layoutSignature,
      payloadBytes: composed.payloadBytes,
    };
  }

  private recomputeRendered(resetScroll: boolean): void {
    this.rendered = renderMarkdownForGlasses(this.markdown, {
      style: this.style,
      layout: this.layout,
    });
    this.scrollLine = resetScroll ? 0 : this.clampScroll(this.scrollLine);
  }

  private maxScrollLine(): number {
    return Math.max(0, this.rendered.lines.length - this.layout.visibleLines);
  }

  private clampScroll(line: number): number {
    return Math.max(0, Math.min(this.maxScrollLine(), line));
  }

  private currentHeadingLabel(): string {
    const headings = this.rendered.headings;
    if (headings.length === 0) return '';
    let active = headings[0].text;
    for (const h of headings) {
      if (h.lineIndex <= this.scrollLine + 1) {
        active = h.text;
      } else {
        break;
      }
    }
    return active;
  }

  private emitPrefsChange(): void {
    this.onPrefsChangeCb?.({
      style: this.style,
      scrollStep: this.scrollStep,
      brightness: this.brightness,
    });
  }

  private notify(): void {
    const state = this.getState();
    for (const listener of this.listeners) {
      listener(state);
    }
  }
}
