import type { MarkdownDoc } from '../lib/index';

const now = Date.now();

export const SAMPLE_DOCS: MarkdownDoc[] = [
  {
    id: 'showcase',
    title: 'Markdown Showcase',
    updatedAt: now,
    content: `# EvenMark Showcase

Zero-bitmap Markdown reader for **Even Realities G2** glasses. Every heading, rule, checkbox, quote, code block, and table renders as pure text over BTLE.

---

## Task Checklist

- [x] Verify G2 LVGL font glyphs in simulator
- [x] Draw continuous horizontal rules with box glyphs
- [ ] Toggle this checkbox from the glasses menu
- [ ] Load your own .md file from phone or desktop

## Typography & Inline Styles

Supports **bold emphasis**, *italic notes*, ~~struck items~~, \`inline code\`, and [clickable labels](https://evenrealities.com).

> [!TIP]
> Open the glasses context menu to switch between **Unicode Crisp** and **Pure ASCII** modes on the fly.

---

## Nested Lists

- Pure text containers (~350 bytes per page)
  - Zero ImageContainer bitmap transfers
  - Flicker-free scrolling via \`textContainerUpgrade\`
    - Instant response over BTLE
- Native OS lists for Library, Headings, and Checklists

1. Swipe down or tap to read forward
2. Double-tap to open the Document Library
3. Long-press for Headings, Checklists, and Style

## Fenced Code Block

\`\`\`ts
const payload = renderPage(doc, scrollLine);
await bridge.textContainerUpgrade({
  containerID: 2,
  containerName: 'body',
  content: payload,
});
\`\`\`

## Compact Table

| Element | Unicode | ASCII |
| :--- | :---: | :---: |
| Rule | ──── | ---- |
| Todo | □ / ■ | [ ] / [x] |
| Quote | ┃ bar | \\| bar |

> [!WARNING]
> Standard Unicode checkboxes like ☐ ☑ and checkmarks like ✓ are missing in the G2 font. EvenMark automatically maps them to crisp supported glyphs (□ ■ √).
`,
  },
  {
    id: 'guide',
    title: 'EvenMark Field Guide',
    updatedAt: now - 1000,
    content: `# EvenMark Field Guide

A fast, battery-friendly Markdown reader built around how **Even Realities G2** displays text.

## Why No Bitmaps?

Sending grayscale images over BTLE takes many fragmented packets and noticeable latency. Text containers use the on-device LVGL font directly:

- Full screen update: **~300 to 600 bytes**
- Image transfer overhead: **0 bytes**
- Native container borders draw on-device for free

---

## Glasses Controls

| Input | Action |
| :--- | :--- |
| Scroll Up / Down | Move 3 lines (configurable) |
| Single Tap | Advance one full page |
| Double Tap | Open Document Library |
| Context Menu | Headings, Checklists, Style |

## Interactive Checklists

- [x] Open Context Menu while reading
- [ ] Choose **Checklists** to view all tasks
- [ ] Tap any task to toggle done/undone
- [ ] Double-tap to return to the document

> [!NOTE]
> Toggled checkboxes update the underlying Markdown source and sync automatically to local storage.
`,
  },
  {
    id: 'daily-notes',
    title: 'Daily Field Notes',
    updatedAt: now - 2000,
    content: `# Daily Field Notes

## Morning Priorities

- [x] Review architecture notes
- [x] Test BTLE text payload size
- [ ] Pack \`.ehpk\` build for sideloading
- [ ] Test sunlight readability at brightness 4
- [ ] Share build notes with team

---

## Quick Reference

> Simplicity is prerequisite for reliability.
> — Edsger W. Dijkstra

### Meeting Agenda

1. Display typography & glyph coverage
2. Scroll step ergonomics on Ring1 vs temple touch
3. File import workflow on mobile WebView

\`\`\`sh
npm run build
npm run pack
\`\`\`
`,
  },
];
