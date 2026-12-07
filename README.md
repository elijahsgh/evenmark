# EvenMark — Zero-Bitmap Markdown Library & Reader for Even Realities G2

A lightweight, zero-bitmap Markdown rendering library and companion demo app built for Even Realities G2 smart glasses (`576×288` monochrome green display) over BTLE.

## Screenshots

All glasses screenshots below are captured directly from the **EvenHub Simulator** (`576×288` LVGL display, zero bitmaps):

![EvenMark Markdown Showcase on Even Realities G2](docs/screenshots/reader-headings.png)

| Checkboxes & Inline Styles | Callouts & Vertical Accent Bars |
| :---: | :---: |
| ![Checkboxes and inline styles](docs/screenshots/reader-typography.png) | ![TIP callout with vertical accent bar](docs/screenshots/reader-callout.png) |

| Fenced Code Blocks | Multi-Column GFM Tables |
| :---: | :---: |
| ![Fenced code block in rounded frame](docs/screenshots/reader-code-block.png) | ![Multi-column bordered GFM table](docs/screenshots/reader-table.png) |

| Native Context Menu | Native Document Library List |
| :---: | :---: |
| ![Glasses context menu](docs/screenshots/glasses-menu.png) | ![Native OS list document library](docs/screenshots/glasses-library.png) |

<details>
<summary>Companion WebView (live 576×288 HUD preview, library &amp; Markdown editor)</summary>

<br />

<img src="docs/screenshots/companion-webview.png" alt="EvenMark companion WebView" width="460" />

</details>

## Why Zero Bitmaps?

Transferring grayscale images over BTLE requires fragmented packets and adds noticeable latency. EvenMark renders Markdown using **only native text containers (`TextContainerProperty`) and OS lists (`ListContainerProperty`)**:

- **~300–600 bytes** per full screen update (flicker-free `textContainerUpgrade`, 0 bytes of bitmap transfer)
- **Empirically calibrated G2 LVGL font metrics** for accurate word-wrapping and pixel-exact overlays
- **Rich Markdown rendering without images:**
  - Headings (`H1`–`H4`) with 2px faux-bold overlays and continuous rules (`═`, `─`)
  - Inline **bold** (zero-ghosting paired overlays), *italic* underlines, ~~strikethrough~~ bars, `[inline code]`, and links (`label →`)
  - Interactive checkboxes (`□` / `■`, auto-remapping unsupported G2 glyphs like `☐`/`☑`/`✓`)
  - Blockquotes & GitHub callouts (`[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]`) with continuous native vertical accent bars
  - Fenced code blocks inside native rounded frames
  - GFM tables as native multi-column bordered containers (automatically falling back to stacked cards on wide/narrow layouts)
  - Optional **Pure ASCII** mode (`----`, `[ ]`/`[x]`, `|`, `+--`)
- **Firmware-safe budgets:** clamps every screen to `≤ 8` text containers and `≤ 960` UTF-8 bytes per container

---

## Installation

If using EvenMark locally in a workspace or monorepo:

```bash
# Inside evenmark/, build dist-lib/ first
npm run build:lib

# In your app's directory, install from local path (or git/npm once published)
npm install ../evenmark
```

> `@evenrealities/even_hub_sdk` is an **optional peer dependency**. You only need it if you import from `evenmark/glasses` (or the root `evenmark` barrel). `evenmark/markdown`, `evenmark/compositor`, and `evenmark/preview` have **zero dependencies**.

---

## Subpath Exports

| Import | What's inside | SDK required? |
| --- | --- | --- |
| `evenmark` | Full library barrel | Optional peer |
| `evenmark/markdown` | `parseMarkdown`, `renderMarkdownForGlasses`, `toggleTaskInMarkdown`, `sanitizeForGlasses`, G2 font `metrics`, `resolveViewportLayout` | No |
| `evenmark/compositor` | `composeReaderPage`, `composeMarkdownViewport` → `TextBoxSpec[]` | No |
| `evenmark/glasses` | `MarkdownReaderView`, `EvenMarkPagePusher`, `parseGlassesEvent`, `buildTextPageInit`, `buildListPageInit`, `diffBoxUpgrades` | Yes |
| `evenmark/preview` | `renderBoxesToHtml`, `renderListToHtml` (576×288 HTML preview) | No |

---

## Using EvenMark in Your Project

### 1. Drop-in Reader View (recommended for multi-screen G2 apps)

Attach `MarkdownReaderView` to your app's **existing** `EvenAppBridge`. By default `useStartupPage` is `false`, so it uses `rebuildPageContainer` / `textContainerUpgrade` without colliding with your app's own startup page.

```ts
import { waitForEvenAppBridge, type EvenHubEvent } from '@evenrealities/even_hub_sdk';
import { MarkdownReaderView, DEFAULT_READER_MENU_IDS } from 'evenmark/glasses';

const bridge = await waitForEvenAppBridge();
let activeScreen: 'home' | 'reader' = 'home';

const reader = new MarkdownReaderView({
  bridge,
  title: 'Daily Briefing',
  markdown: '# Briefing\n\n- [ ] Review PRs\n- [x] Deploy build',
  style: 'unicode',      // 'unicode' | 'ascii'
  scrollStep: 3,         // 1 | 3 | 6 lines per scroll event
  brightness: 4,         // 2 | 3 | 4
  onTaskToggle: ({ sourceLine, markdown, task }) => {
    // Persist the updated Markdown whenever the user toggles a checkbox on glasses
    saveNoteToBackend(markdown);
  },
  onDoubleTap: () => {
    // Return control to your host app
    activeScreen = 'home';
    renderMyHomeScreen(bridge);
  },
});

// Route glasses events to EvenMark only while the reader screen is active
bridge.onEvenHubEvent((event: EvenHubEvent) => {
  if (activeScreen === 'reader') {
    reader.handleEvent(event);
  } else {
    handleMyHomeEvent(event);
  }
});

// When entering the reader from another screen in your app:
async function openNote(title: string, markdown: string) {
  activeScreen = 'reader';
  reader.resetPusherState(); // forces a clean rebuild since another screen owned the display
  reader.setDocument(markdown, title, { resetScroll: true, sync: false });
  await reader.sync(true);
}
```

#### Updating content live (e.g. streaming AI / live-edited notes)

Pass `resetScroll: false` to update the active document without jumping back to the top; `EvenMarkPagePusher` automatically sends only incremental `textContainerUpgrade` packets when container geometry hasn't changed:

```ts
reader.setDocument(updatedMarkdown, undefined, {
  resetScroll: false,
  sync: true,
  forceRebuild: false,
});
```

#### Customizing the glasses context menu & chrome

```ts
const MENU_BACK = 100;

const reader = new MarkdownReaderView({
  bridge,
  title: 'Docs',
  markdown,
  formatHeader: (ctx) => `${ctx.title} (${ctx.progressPercent}%)`,
  formatFooter: (ctx) => `Page ${ctx.currentPage}/${ctx.totalPages}`,
  buildMenuItems: (state) => [
    { itemID: MENU_BACK, itemName: 'Back to App' },
    { itemID: DEFAULT_READER_MENU_IDS.HEADINGS, itemName: `Headings (${state.rendered.headings.length})` },
    { itemID: DEFAULT_READER_MENU_IDS.CHECKLISTS, itemName: `Tasks (${state.rendered.tasks.length})` },
    { itemID: DEFAULT_READER_MENU_IDS.TOGGLE_STYLE, itemName: state.style === 'unicode' ? 'ASCII' : 'Unicode' },
  ],
  onMenuSelect: (itemID) => {
    if (itemID === MENU_BACK) {
      returnToHostApp();
      return true; // tells MarkdownReaderView you handled this item
    }
  },
});
```

---

### 2. Custom Viewport Layouts (headerless 10-line view or embedded pane)

By default EvenMark renders a header bar, a 7-line body (`568×196`), and a footer bar. Pass `layout` to reclaim vertical space or embed Markdown inside your own screen region:

```ts
import { MarkdownReaderView } from 'evenmark/glasses';

// Full-height 10-line reader (no header or footer bars)
const fullScreenReader = new MarkdownReaderView({
  bridge,
  markdown,
  layout: {
    showHeader: false,
    showFooter: false,
  },
});

// Or embed Markdown inside a custom sub-region of the 576x288 display
const embeddedReader = new MarkdownReaderView({
  bridge,
  markdown,
  layout: {
    showHeader: false,
    showFooter: false,
    bodyX: 12,
    bodyY: 60,
    bodyWidth: 552,
    bodyHeight: 162, // 6 visible lines at 27px pitch
  },
});
```

---

### 3. Low-Level Pure Pipeline (zero SDK dependency)

If you manage EvenHub containers yourself (or want to render Markdown on a server / in tests), use the pure functions directly:

```ts
import { renderMarkdownForGlasses, resolveViewportLayout } from 'evenmark/markdown';
import { composeMarkdownViewport } from 'evenmark/compositor';

const layout = resolveViewportLayout({ showHeader: false, showFooter: false });
const rendered = renderMarkdownForGlasses(markdown, { style: 'unicode', layout });

// Compose a single viewport slice into TextBoxSpec[] (max 8 containers, <= 960B each)
const page = composeMarkdownViewport(rendered, {
  scrollLine: 0,
  style: 'unicode',
  brightness: 4,
  layout,
});

console.log(page.boxes, page.payloadBytes, page.layoutSignature);
```

To push composed `TextBoxSpec[]` to an `EvenAppBridge` with automatic flicker-free diffing:

```ts
import { EvenMarkPagePusher } from 'evenmark/glasses';

const pusher = new EvenMarkPagePusher(bridge, { useStartupPage: false });
await pusher.pushTextPage(page.boxes, page.layoutSignature);
```

---

### 4. Browser 576×288 HUD Preview

Render the exact composed `TextBoxSpec[]` or list screens inside a companion phone/desktop WebView:

```ts
import { renderBoxesToHtml, renderListToHtml } from 'evenmark/preview';

reader.subscribe((state) => {
  if (state.screen.mode === 'reader') {
    previewEl.innerHTML = renderBoxesToHtml(state.screen.boxes);
  } else {
    previewEl.innerHTML = renderListToHtml(
      state.screen.headerText,
      state.screen.listItems ?? [],
      state.screen.listSelectedIndex ?? 0,
    );
  }
});
```

---

## Demo App Controls

| Input | Action |
| --- | --- |
| Scroll Up / Down | Scroll document (1, 3, or 6 lines — configurable) |
| Single Tap | Advance one full page (or select/toggle in list views) |
| Double Tap | Open Document Library (or return to Reader) |
| Context Menu | Library, Headings Jump, Interactive Tasks, Unicode/ASCII style, Scroll Step, Brightness, Back to Top |

## Development, Testing & Packaging

Run all commands from the `evenmark/` directory:

```bash
# Install dependencies
npm install

# Run Vite dev server + EvenHub Simulator together
npm start

# Run in a desktop/mobile browser only (with live 576x288 HUD preview)
npm run dev

# Build the reusable library (dist-lib/ ESM + .d.ts) and run unit tests
npm test

# Typecheck only
npm run typecheck

# Build library (dist-lib/) + demo production bundle (dist/)
npm run build

# Package the demo into evenmark.ehpk for sideloading / EvenHub CLI
npm run pack
```

## License

Licensed under the [GNU General Public License v3.0](LICENSE) (`GPL-3.0-only`).
