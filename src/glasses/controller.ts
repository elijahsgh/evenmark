import {
  type EvenAppBridge,
  type EvenHubEvent,
  waitForEvenAppBridge,
} from '@evenrealities/even_hub_sdk';
import {
  type BrightnessLevel,
  DEFAULT_READER_MENU_IDS,
  HEADER_MAX_PX,
  MAX_LIST_ITEM_BYTES,
  type MarkdownDoc,
  MarkdownReaderView,
  type ReaderScreenSnapshot,
  type RenderedDocument,
  type RenderStyle,
  type ScrollStep,
  alignLeftRight,
  fitToBytes,
  parseGlassesEvent,
  utf8Bytes,
  waitForFlutterBridge,
} from '../lib/index';
import { SAMPLE_DOCS } from '../data/samples';
import {
  DEFAULT_PREFS,
  type ReaderPrefs,
  loadDocuments,
  loadPrefs,
  saveDocuments,
  savePrefs,
} from '../data/storage';

export type GlassesViewMode = 'reader' | 'library' | 'headings' | 'checklists';

export const MENU_IDS = {
  LIBRARY: 1,
  ...DEFAULT_READER_MENU_IDS,
} as const;

export type GlassesScreenSnapshot = Omit<ReaderScreenSnapshot, 'mode'> & {
  mode: GlassesViewMode;
};

export interface AppState {
  connected: boolean;
  connectionLabel: string;
  docs: MarkdownDoc[];
  prefs: ReaderPrefs;
  mode: GlassesViewMode;
  scrollLine: number;
  rendered: RenderedDocument;
  screen: GlassesScreenSnapshot;
  lastEventLog: string;
}

type StateListener = (state: AppState) => void;

/**
 * Demo companion controller built on top of EvenMark's reusable `MarkdownReaderView`.
 * Adds multi-document Library mode, local persistence, and sample documents.
 */
export class EvenMarkController {
  private bridge: EvenAppBridge | null = null;
  private reader: MarkdownReaderView;
  private listeners = new Set<StateListener>();

  private docs: MarkdownDoc[] = SAMPLE_DOCS.map((d) => ({ ...d }));
  private prefs: ReaderPrefs = { ...DEFAULT_PREFS };
  private inLibrary = false;
  private librarySelectedIndex = 0;
  private connected = false;
  private connectionLabel = 'Initializing…';
  private customEventLog: string | null = null;

  constructor() {
    this.reader = new MarkdownReaderView({
      useStartupPage: true,
      title: SAMPLE_DOCS[0].title,
      markdown: SAMPLE_DOCS[0].content,
      style: DEFAULT_PREFS.style,
      scrollStep: DEFAULT_PREFS.scrollStep,
      brightness: DEFAULT_PREFS.brightness,
      buildMenuItems: (state) => {
        const nextStyle = state.style === 'unicode' ? 'ASCII' : 'Unicode';
        return [
          { itemID: MENU_IDS.LIBRARY, itemName: 'Library' },
          { itemID: MENU_IDS.HEADINGS, itemName: `Headings (${state.rendered.headings.length})` },
          { itemID: MENU_IDS.CHECKLISTS, itemName: `Tasks (${state.rendered.tasks.length})` },
          { itemID: MENU_IDS.TOGGLE_STYLE, itemName: `Style: ${nextStyle}` },
          { itemID: MENU_IDS.CYCLE_SCROLL, itemName: `Step: ${state.scrollStep} lines` },
          { itemID: MENU_IDS.CYCLE_BRIGHTNESS, itemName: `Bright: ${state.brightness}/4` },
          { itemID: MENU_IDS.BACK_TO_TOP, itemName: 'Back to Top' },
        ];
      },
      onMenuSelect: (itemID) => {
        if (itemID === MENU_IDS.LIBRARY) {
          this.customEventLog = 'Menu -> Library';
          this.setMode('library');
          return true;
        }
        return false;
      },
      onDoubleTap: () => {
        this.customEventLog = 'Double-tap -> Library';
        this.setMode('library');
      },
      onTaskToggle: ({ markdown }) => {
        const active = this.getActiveDoc();
        this.docs = this.docs.map((d) =>
          d.id === active.id ? { ...d, content: markdown, updatedAt: Date.now() } : d,
        );
        void saveDocuments(this.bridge, this.docs);
      },
      onPrefsChange: ({ style, scrollStep, brightness }) => {
        this.prefs = { ...this.prefs, style, scrollStep, brightness };
        void savePrefs(this.bridge, this.prefs);
      },
    });

    this.reader.subscribe(() => {
      if (!this.inLibrary) {
        this.customEventLog = null;
      }
      this.notify();
    });
  }

  subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => this.listeners.delete(listener);
  }

  getActiveDoc(): MarkdownDoc {
    return this.docs.find((d) => d.id === this.prefs.activeDocId) ?? this.docs[0];
  }

  getState(): AppState {
    const readerState = this.reader.getState();
    const mode: GlassesViewMode = this.inLibrary ? 'library' : readerState.mode;
    const screen = this.inLibrary ? this.buildLibrarySnapshot() : readerState.screen;
    return {
      connected: this.connected,
      connectionLabel: this.connectionLabel,
      docs: this.docs,
      prefs: { ...this.prefs },
      mode,
      scrollLine: readerState.scrollLine,
      rendered: readerState.rendered,
      screen,
      lastEventLog: this.customEventLog ?? readerState.lastEventLog,
    };
  }

  async init(): Promise<void> {
    if (await waitForFlutterBridge(600)) {
      try {
        this.bridge = await waitForEvenAppBridge();
        this.connected = true;
        this.connectionLabel = 'Connected to EvenHub';
        this.reader.setBridge(this.bridge, { useStartupPage: true });
        this.bridge.onEvenHubEvent((event) => this.handleGlassesEvent(event));
      } catch (err) {
        this.bridge = null;
        this.connected = false;
        this.connectionLabel = `Browser Preview (${String(err)})`;
      }
    } else {
      this.bridge = null;
      this.connected = false;
      this.connectionLabel = 'Browser Preview (No Glasses Bridge)';
    }

    this.docs = await loadDocuments(this.bridge);
    this.prefs = await loadPrefs(this.bridge);
    if (!this.docs.some((d) => d.id === this.prefs.activeDocId)) {
      this.prefs.activeDocId = this.docs[0].id;
    }

    const active = this.getActiveDoc();
    this.reader.setPreferences(
      {
        style: this.prefs.style,
        scrollStep: this.prefs.scrollStep,
        brightness: this.prefs.brightness,
      },
      false,
    );
    this.reader.setDocument(active.content, active.title, { resetScroll: true, sync: false });
    this.notify();
    await this.reader.sync(true);
  }

  handleGlassesEvent(event: EvenHubEvent): void {
    if (this.inLibrary) {
      const parsed = parseGlassesEvent(event);
      if (!parsed) return;
      if (parsed.type === 'list_double_click' || parsed.type === 'double_click') {
        this.customEventLog = 'Double-tap -> Reader';
        this.setMode('reader');
      } else if (parsed.type === 'list_scroll') {
        this.librarySelectedIndex = parsed.index;
        this.notify();
      } else if (parsed.type === 'list_select') {
        this.handleListSelect(parsed.index);
      } else if (parsed.type === 'click') {
        this.handleListSelect(this.librarySelectedIndex);
      } else if (parsed.type === 'scroll') {
        const delta = parsed.direction === 'down' ? 1 : -1;
        this.librarySelectedIndex = Math.max(
          0,
          Math.min(this.docs.length - 1, this.librarySelectedIndex + delta),
        );
        this.notify();
      }
      return;
    }
    this.reader.handleEvent(event);
  }

  handleListSelect(index: number): void {
    if (this.inLibrary) {
      const target = this.docs[index];
      if (target) {
        this.selectDocument(target.id);
      }
      return;
    }
    this.reader.handleListSelect(index);
  }

  simulateInput(action: 'up' | 'down' | 'click' | 'double_click'): void {
    if (this.inLibrary) {
      if (action === 'up' && this.docs.length > 0) {
        this.librarySelectedIndex = Math.max(0, this.librarySelectedIndex - 1);
        this.notify();
      } else if (action === 'down' && this.docs.length > 0) {
        this.librarySelectedIndex = Math.min(this.docs.length - 1, this.librarySelectedIndex + 1);
        this.notify();
      } else if (action === 'click') {
        this.handleListSelect(this.librarySelectedIndex);
      } else if (action === 'double_click') {
        this.setMode('reader');
      }
      return;
    }
    this.reader.simulateInput(action);
  }

  setMode(mode: GlassesViewMode): void {
    if (mode === 'library') {
      this.inLibrary = true;
      this.librarySelectedIndex = 0;
      const snap = this.buildLibrarySnapshot();
      this.notify();
      void this.reader.getPusher().pushListPage('library', {
        headerText: snap.headerText,
        listItems: snap.listItems ?? [],
        containerName: 'list-library',
      });
      return;
    }
    this.inLibrary = false;
    this.customEventLog = null;
    this.reader.setMode(mode);
  }

  scrollBy(delta: number): void {
    this.inLibrary = false;
    this.customEventLog = null;
    this.reader.scrollBy(delta);
  }

  jumpToLine(lineIndex: number): void {
    this.inLibrary = false;
    this.customEventLog = null;
    this.reader.jumpToLine(lineIndex);
  }

  setStyle(style: RenderStyle): void {
    this.reader.setStyle(style);
  }

  setScrollStep(step: ScrollStep): void {
    this.reader.setScrollStep(step);
  }

  setBrightness(brightness: BrightnessLevel): void {
    this.reader.setBrightness(brightness);
  }

  selectDocument(docId: string): void {
    if (!this.docs.some((d) => d.id === docId)) return;
    this.prefs = { ...this.prefs, activeDocId: docId };
    this.inLibrary = false;
    const active = this.getActiveDoc();
    this.customEventLog = `Opened -> ${active.title}`;
    void savePrefs(this.bridge, this.prefs);
    this.reader.setMode('reader');
    this.reader.setDocument(active.content, active.title, {
      resetScroll: true,
      sync: true,
      forceRebuild: true,
    });
  }

  updateActiveDocContent(content: string, title?: string): void {
    const active = this.getActiveDoc();
    const nextTitle = title ?? active.title;
    this.docs = this.docs.map((d) =>
      d.id === active.id ? { ...d, title: nextTitle, content, updatedAt: Date.now() } : d,
    );
    void saveDocuments(this.bridge, this.docs);
    this.reader.setDocument(content, nextTitle, {
      resetScroll: false,
      sync: !this.inLibrary,
      forceRebuild: false,
    });
  }

  toggleTask(sourceLine: number): void {
    this.reader.toggleTask(sourceLine);
  }

  addDocument(title: string, content: string): MarkdownDoc {
    const cleanTitle = title.trim() || 'Untitled Note';
    const doc: MarkdownDoc = {
      id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: cleanTitle,
      content,
      updatedAt: Date.now(),
    };
    this.docs = [doc, ...this.docs];
    this.prefs = { ...this.prefs, activeDocId: doc.id };
    this.inLibrary = false;
    this.customEventLog = `Imported -> ${cleanTitle}`;
    void saveDocuments(this.bridge, this.docs);
    void savePrefs(this.bridge, this.prefs);
    this.reader.setMode('reader');
    this.reader.setDocument(doc.content, doc.title, {
      resetScroll: true,
      sync: true,
      forceRebuild: true,
    });
    return doc;
  }

  deleteDocument(docId: string): void {
    if (this.docs.length <= 1) return;
    this.docs = this.docs.filter((d) => d.id !== docId);
    if (this.prefs.activeDocId === docId) {
      this.prefs = { ...this.prefs, activeDocId: this.docs[0].id };
    }
    this.inLibrary = false;
    this.customEventLog = 'Deleted document';
    const active = this.getActiveDoc();
    void saveDocuments(this.bridge, this.docs);
    void savePrefs(this.bridge, this.prefs);
    this.reader.setMode('reader');
    this.reader.setDocument(active.content, active.title, {
      resetScroll: true,
      sync: true,
      forceRebuild: true,
    });
  }

  resetSamples(): void {
    this.docs = SAMPLE_DOCS.map((d) => ({ ...d, updatedAt: Date.now() }));
    this.prefs = { ...DEFAULT_PREFS };
    this.inLibrary = false;
    this.customEventLog = 'Restored sample documents';
    const active = this.getActiveDoc();
    void saveDocuments(this.bridge, this.docs);
    void savePrefs(this.bridge, this.prefs);
    this.reader.setPreferences(
      {
        style: this.prefs.style,
        scrollStep: this.prefs.scrollStep,
        brightness: this.prefs.brightness,
      },
      false,
    );
    this.reader.setMode('reader');
    this.reader.setDocument(active.content, active.title, {
      resetScroll: true,
      sync: true,
      forceRebuild: true,
    });
  }

  private buildLibrarySnapshot(): GlassesScreenSnapshot {
    const style = this.prefs.style;
    const doc = this.getActiveDoc();
    const ellipsis = style === 'unicode' ? '…' : '...';
    const icon = style === 'unicode' ? '◆ ' : '# ';
    const headerText = alignLeftRight(
      `${icon}LIBRARY (${this.docs.length})`,
      '2xTap: Back',
      HEADER_MAX_PX,
      ellipsis,
    );
    const listItems = this.docs.slice(0, 20).map((d) => {
      const mark = d.id === doc.id ? (style === 'unicode' ? '▶ ' : '> ') : '  ';
      return fitToBytes(`${mark}${d.title}`, MAX_LIST_ITEM_BYTES, ellipsis);
    });
    return {
      mode: 'library',
      headerText,
      bodyText: listItems.join('\n'),
      footerText: '',
      bodyBrightness: this.prefs.brightness,
      boxes: [],
      layoutSignature: 'library',
      listTitle: headerText,
      listItems,
      listSelectedIndex: Math.min(this.librarySelectedIndex, Math.max(0, listItems.length - 1)),
      payloadBytes: utf8Bytes(headerText) + listItems.reduce((s, x) => s + utf8Bytes(x), 0),
    };
  }

  private notify(): void {
    const snap = this.getState();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }
}
