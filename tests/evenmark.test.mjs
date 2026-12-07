import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BODY_VISIBLE_LINES,
  MAX_CONTAINER_BYTES,
  MAX_TEXT_CONTAINERS,
  measureTextPx,
  parseMarkdown,
  renderMarkdownForGlasses,
  resolveViewportLayout,
  sanitizeForGlasses,
  toggleTaskInMarkdown,
  utf8Bytes,
} from '../dist-lib/markdown/index.js';
import {
  composeMarkdownViewport,
  composeReaderPage,
} from '../dist-lib/compositor/index.js';
import {
  EvenMarkPagePusher,
  MarkdownReaderView,
  diffBoxUpgrades,
  parseGlassesEvent,
} from '../dist-lib/glasses/index.js';
import {
  renderBoxesToHtml,
  renderListToHtml,
} from '../dist-lib/preview/index.js';

test('parseMarkdown extracts headings, callouts, tables, code, and tasks with source lines', () => {
  const md = [
    '# Title',
    '',
    '- [ ] First task',
    '- [x] Done task',
    '',
    '> [!WARNING]',
    '> Watch out',
    '',
    '| A | B |',
    '| - | - |',
    '| 1 | 2 |',
    '',
    '```ts',
    'const x = 1;',
    '```',
  ].join('\n');

  const blocks = parseMarkdown(md);
  assert.deepEqual(
    blocks.map((b) => b.type),
    ['heading', 'task', 'task', 'blockquote', 'table', 'code'],
  );
  assert.equal(blocks[1].sourceLine, 2);
  assert.equal(blocks[2].checked, true);
  assert.equal(blocks[3].callout, 'WARNING');
  assert.equal(blocks[4].headers.length, 2);
  assert.equal(blocks[5].lang, 'ts');
});

test('toggleTaskInMarkdown flips checkbox state on exact 0-based line', () => {
  const md = '- [ ] Alpha\n- [x] Beta';
  const t1 = toggleTaskInMarkdown(md, 0);
  assert.equal(t1, '- [x] Alpha\n- [x] Beta');
  const t2 = toggleTaskInMarkdown(t1, 1);
  assert.equal(t2, '- [x] Alpha\n- [ ] Beta');
});

test('sanitizeForGlasses maps unsupported G2 glyphs and enforces ASCII mode', () => {
  assert.equal(sanitizeForGlasses('☐ ☑ ✓ ✗', 'unicode'), '□ ■ √ ×');
  assert.equal(sanitizeForGlasses('☐ ☑ → —', 'ascii'), '[ ] [x] -> -');
});

test('renderMarkdownForGlasses respects custom narrow width for wrapping and tables', () => {
  const md = [
    '| Column One | Column Two |',
    '| --- | --- |',
    '| Value A | Value B |',
    '',
    'A paragraph with **bold words** and *italic words* that wraps cleanly.',
  ].join('\n');

  const narrowLayout = resolveViewportLayout({ bodyX: 10, bodyWidth: 300 });
  const doc = renderMarkdownForGlasses(md, { style: 'unicode', layout: narrowLayout });

  // Table columns must sum to <= usable table width (300 - 4px gap = 296px)
  const tableLine = doc.lines.find((l) => l.table);
  assert.ok(tableLine?.table);
  const colSum = tableLine.table.colWidths.reduce((a, b) => a + b, 0);
  assert.equal(colSum, 300 - 4);

  // Every prose line must fit within bodyMaxPx (288px)
  for (const line of doc.lines.filter((l) => l.kind === 'para')) {
    assert.ok(
      measureTextPx(line.text) <= narrowLayout.bodyMaxPx,
      `Line exceeded bodyMaxPx: "${line.text}" (${measureTextPx(line.text)}px > ${narrowLayout.bodyMaxPx}px)`,
    );
  }
});

test('resolveViewportLayout supports headerless/footerless 10-line layout and default 7-line layout', () => {
  const def = resolveViewportLayout();
  assert.equal(def.visibleLines, BODY_VISIBLE_LINES);
  assert.ok(def.header !== null);
  assert.ok(def.footer !== null);

  const fullBody = resolveViewportLayout({ showHeader: false, showFooter: false });
  assert.equal(fullBody.header, null);
  assert.equal(fullBody.footer, null);
  assert.equal(fullBody.visibleLines, 10);

  const doc = renderMarkdownForGlasses(
    Array.from({ length: 12 }, (_, i) => `Line ${i + 1}`).join('\n\n'),
    { layout: fullBody },
  );
  const page = composeMarkdownViewport(doc, { scrollLine: 0, layout: fullBody });
  assert.equal(page.boxes.some((b) => b.previewRole === 'header'), false);
  assert.equal(page.boxes.some((b) => b.previewRole === 'footer'), false);
  assert.equal(page.boxes[0].content.split('\n').length, 10);
});

test('composeReaderPage never exceeds maxContainers or MAX_CONTAINER_BYTES', () => {
  const md = [
    '# Heading One',
    'Has **bold one**, **bold two**, ~~strike one~~, ~~strike two~~, *italic one*, *italic two*, **bold three**.',
    '> Quote line',
    '```js',
    'const longLine = "' + 'x'.repeat(200) + '";',
    '```',
  ].join('\n');

  const doc = renderMarkdownForGlasses(md, 'unicode');
  const page = composeReaderPage(doc.lines.slice(0, 7), 'Header', 'Footer', 'unicode', 4);
  assert.ok(page.boxes.length <= MAX_TEXT_CONTAINERS);
  for (const box of page.boxes) {
    assert.ok(utf8Bytes(box.content) <= MAX_CONTAINER_BYTES);
  }
});

test('parseGlassesEvent handles omitted Protobuf3 enum 0 as click', () => {
  assert.deepEqual(parseGlassesEvent({ textEvent: {} }), { type: 'click' });
  assert.deepEqual(parseGlassesEvent({ sysEvent: { eventSource: 1 } }), { type: 'click' });
  assert.deepEqual(parseGlassesEvent({ menuItemClickEvent: { itemID: 4 } }), {
    type: 'menu_click',
    itemID: 4,
  });
});

test('EvenMarkPagePusher uses incremental textContainerUpgrade when layout matches and rebuilds after reset', async () => {
  const calls = [];
  const mockBridge = {
    async createStartUpPageContainer(c) {
      calls.push({ op: 'startup', c });
      return 0; // StartUpPageCreateResult.success
    },
    async rebuildPageContainer(c) {
      calls.push({ op: 'rebuild', c });
      return true;
    },
    async textContainerUpgrade(c) {
      calls.push({ op: 'upgrade', c });
      return true;
    },
  };

  const pusher = new EvenMarkPagePusher(mockBridge, { useStartupPage: false });
  const doc = renderMarkdownForGlasses(
    Array.from({ length: 20 }, (_, i) => `Paragraph number ${i + 1}.`).join('\n\n'),
    'ascii',
  );

  const page1 = composeMarkdownViewport(doc, {
    scrollLine: 0,
    headerText: 'H1',
    footerText: 'F1',
    style: 'ascii',
  });
  await pusher.pushTextPage(page1.boxes, page1.layoutSignature, []);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].op, 'rebuild');

  // Same layout signature, different content -> incremental textContainerUpgrade only
  const page2 = composeMarkdownViewport(doc, {
    scrollLine: 3,
    headerText: 'H1',
    footerText: 'F2',
    style: 'ascii',
  });
  assert.equal(page1.layoutSignature, page2.layoutSignature);
  await pusher.pushTextPage(page2.boxes, page2.layoutSignature, []);
  // Only body and footer changed (header stayed 'H1')
  const upgrades = calls.slice(1);
  assert.equal(upgrades.length, 2);
  assert.ok(upgrades.every((u) => u.op === 'upgrade'));

  // After reset(), next push rebuilds cleanly
  pusher.reset();
  await pusher.pushTextPage(page2.boxes, page2.layoutSignature, []);
  assert.equal(calls[calls.length - 1].op, 'rebuild');
});

test('diffBoxUpgrades filters unchanged containers', () => {
  const prev = new Map([
    [1, { content: 'Header', textColor: 4 }],
    [2, { content: 'Old body', textColor: 4 }],
  ]);
  const next = [
    { containerID: 1, content: 'Header', textColor: 4 },
    { containerID: 2, content: 'New body', textColor: 4 },
  ];
  const diff = diffBoxUpgrades(next, prev);
  assert.equal(diff.length, 1);
  assert.equal(diff[0].containerID, 2);
});

test('MarkdownReaderView fires callbacks for task toggles and double-tap without demo storage', () => {
  let toggledMarkdown = '';
  let exited = false;
  const view = new MarkdownReaderView({
    title: 'Spec',
    markdown: '# Spec\n\n- [ ] Ship library',
    onTaskToggle: ({ markdown }) => {
      toggledMarkdown = markdown;
    },
    onDoubleTap: () => {
      exited = true;
    },
  });

  assert.equal(view.getState().rendered.tasks.length, 1);
  assert.equal(view.toggleTask(2), true);
  assert.match(toggledMarkdown, /- \[x\] Ship library/);

  view.simulateInput('double_click');
  assert.equal(exited, true);
});

test('preview helpers escape HTML and render boxes/lists cleanly', () => {
  const html = renderBoxesToHtml([
    {
      containerID: 1,
      containerName: 'body',
      xPosition: 4,
      yPosition: 44,
      width: 568,
      height: 196,
      borderWidth: 1,
      borderColor: 5,
      borderRadius: 4,
      paddingLength: 2,
      content: '<script>alert(1)</script>',
      textColor: 4,
      isEventCapture: 1,
      zOrderIndex: 1,
      previewRole: 'body',
    },
  ]);
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!html.includes('<script>'));

  const listHtml = renderListToHtml('Tasks', ['Item A', 'Item B'], 1);
  assert.ok(listHtml.includes('g-list-item selected'));
  assert.ok(listHtml.includes('data-list-idx="1"'));
});
