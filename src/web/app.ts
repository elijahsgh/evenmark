import type { AppState, EvenMarkController } from '../glasses/controller';
import { renderBoxesToHtml, renderListToHtml } from '../lib/index';

type EditorTab = 'editor' | 'outline' | 'tasks';

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function mountWebApp(root: HTMLElement, controller: EvenMarkController): void {
  let activeTab: EditorTab = 'editor';
  let editTimer: number | null = null;
  let lastDocId = '';
  let isEditingText = false;

  root.innerHTML = `
    <div class="app-shell">
      <header class="topbar">
        <div class="brand">
          <span class="brand-mark">M↓</span>
          <h1>EvenMark</h1>
        </div>
        <div class="badges">
          <span class="badge" id="conn-badge">Connecting…</span>
          <span class="badge ok" id="btle-badge">0 B text · 0 B img</span>
          <span class="badge" id="event-badge">Ready</span>
        </div>
      </header>

      <section class="card">
        <div class="card-header">
          <span class="card-title">Glasses HUD (576×288 · Zero-Bitmap Text)</span>
          <div class="control-row">
            <div class="segmented" id="style-seg">
              <button data-style="unicode" type="button">Unicode Crisp</button>
              <button data-style="ascii" type="button">Pure ASCII</button>
            </div>
            <div class="segmented" id="step-seg" title="Scroll step">
              <button data-step="1" type="button">1L</button>
              <button data-step="3" type="button">3L</button>
              <button data-step="6" type="button">6L</button>
            </div>
            <div class="segmented" id="bright-seg" title="Text brightness (textColor)">
              <button data-bright="2" type="button">B2</button>
              <button data-bright="3" type="button">B3</button>
              <button data-bright="4" type="button">B4</button>
            </div>
          </div>
        </div>

        <div class="glasses-stage" id="glasses-stage">
          <div class="glasses-scale-wrap" id="glasses-scale-wrap">
            <div class="glasses-screen" id="glasses-screen"></div>
          </div>
        </div>

        <div class="control-row">
          <button type="button" id="btn-up">▲ Up</button>
          <button type="button" id="btn-down">▼ Down</button>
          <button type="button" id="btn-click">Tap (Next)</button>
          <button type="button" id="btn-dbl">2×Tap (Library)</button>
          <span class="spacer"></span>
          <button type="button" id="btn-mode-reader">Reader</button>
          <button type="button" id="btn-mode-headings">Headings</button>
          <button type="button" id="btn-mode-tasks">Tasks</button>
        </div>
      </section>

      <section class="card">
        <div class="card-header">
          <span class="card-title">Document Library</span>
          <div class="control-row">
            <label class="file-btn">
              Open .md File
              <input type="file" id="file-input" accept=".md,.markdown,.txt,text/markdown,text/plain" />
            </label>
            <button type="button" id="btn-new-doc">+ New</button>
            <button type="button" id="btn-export-doc">Export .md</button>
            <button type="button" id="btn-reset-docs">Reset Samples</button>
          </div>
        </div>
        <div class="doc-list" id="doc-list"></div>
      </section>

      <section class="card">
        <div class="card-header">
          <div class="segmented" id="tab-seg">
            <button data-tab="editor" type="button" class="active">Markdown Source</button>
            <button data-tab="outline" type="button">Headings</button>
            <button data-tab="tasks" type="button">Checkboxes</button>
          </div>
          <span class="muted" id="doc-stats"></span>
        </div>

        <div class="tab-panel" id="panel-editor">
          <input class="title-input" id="doc-title-input" type="text" placeholder="Document title" />
          <textarea class="md-editor" id="md-editor" spellcheck="false" placeholder="Write or paste Markdown here…"></textarea>
        </div>

        <div class="tab-panel" id="panel-outline" style="display:none">
          <div class="outline-list" id="outline-list"></div>
        </div>

        <div class="tab-panel" id="panel-tasks" style="display:none">
          <div class="task-list" id="task-list"></div>
        </div>
      </section>
    </div>
  `;

  const connBadge = root.querySelector<HTMLElement>('#conn-badge')!;
  const btleBadge = root.querySelector<HTMLElement>('#btle-badge')!;
  const eventBadge = root.querySelector<HTMLElement>('#event-badge')!;
  const glassesStage = root.querySelector<HTMLElement>('#glasses-stage')!;
  const glassesScaleWrap = root.querySelector<HTMLElement>('#glasses-scale-wrap')!;
  const glassesScreen = root.querySelector<HTMLElement>('#glasses-screen')!;

  const updatePreviewScale = () => {
    const avail = Math.max(240, glassesStage.clientWidth - 20);
    const scale = Math.min(1, avail / 576);
    glassesScaleWrap.style.width = `${Math.round(576 * scale)}px`;
    glassesScaleWrap.style.height = `${Math.round(288 * scale)}px`;
    glassesScreen.style.transform = `scale(${scale})`;
  };
  updatePreviewScale();
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(updatePreviewScale).observe(glassesStage);
  } else {
    window.addEventListener('resize', updatePreviewScale);
  }
  const docListEl = root.querySelector<HTMLElement>('#doc-list')!;
  const docStatsEl = root.querySelector<HTMLElement>('#doc-stats')!;
  const titleInput = root.querySelector<HTMLInputElement>('#doc-title-input')!;
  const mdEditor = root.querySelector<HTMLTextAreaElement>('#md-editor')!;
  const outlineList = root.querySelector<HTMLElement>('#outline-list')!;
  const taskList = root.querySelector<HTMLElement>('#task-list')!;
  const panelEditor = root.querySelector<HTMLElement>('#panel-editor')!;
  const panelOutline = root.querySelector<HTMLElement>('#panel-outline')!;
  const panelTasks = root.querySelector<HTMLElement>('#panel-tasks')!;
  const fileInput = root.querySelector<HTMLInputElement>('#file-input')!;

  // Wire buttons
  root.querySelector('#btn-up')!.addEventListener('click', () => controller.simulateInput('up'));
  root.querySelector('#btn-down')!.addEventListener('click', () => controller.simulateInput('down'));
  root.querySelector('#btn-click')!.addEventListener('click', () => controller.simulateInput('click'));
  root.querySelector('#btn-dbl')!.addEventListener('click', () => controller.simulateInput('double_click'));
  root.querySelector('#btn-mode-reader')!.addEventListener('click', () => controller.setMode('reader'));
  root.querySelector('#btn-mode-headings')!.addEventListener('click', () => controller.setMode('headings'));
  root.querySelector('#btn-mode-tasks')!.addEventListener('click', () => controller.setMode('checklists'));

  root.querySelectorAll<HTMLButtonElement>('#style-seg button').forEach((btn) => {
    btn.addEventListener('click', () => {
      const style = btn.dataset.style as 'unicode' | 'ascii';
      controller.setStyle(style);
    });
  });

  root.querySelectorAll<HTMLButtonElement>('#step-seg button').forEach((btn) => {
    btn.addEventListener('click', () => {
      const step = Number(btn.dataset.step) as 1 | 3 | 6;
      controller.setScrollStep(step);
    });
  });

  root.querySelectorAll<HTMLButtonElement>('#bright-seg button').forEach((btn) => {
    btn.addEventListener('click', () => {
      const bright = Number(btn.dataset.bright) as 2 | 3 | 4;
      controller.setBrightness(bright);
    });
  });

  root.querySelectorAll<HTMLButtonElement>('#tab-seg button').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = btn.dataset.tab as EditorTab;
      root.querySelectorAll<HTMLButtonElement>('#tab-seg button').forEach((b) => {
        b.classList.toggle('active', b.dataset.tab === activeTab);
      });
      panelEditor.style.display = activeTab === 'editor' ? 'flex' : 'none';
      panelOutline.style.display = activeTab === 'outline' ? 'flex' : 'none';
      panelTasks.style.display = activeTab === 'tasks' ? 'flex' : 'none';
    });
  });

  // Live Markdown editing (debounced so typing never floods BTLE)
  const scheduleDocUpdate = () => {
    isEditingText = true;
    if (editTimer !== null) window.clearTimeout(editTimer);
    editTimer = window.setTimeout(() => {
      controller.updateActiveDocContent(mdEditor.value, titleInput.value.trim() || 'Untitled');
      isEditingText = false;
    }, 160);
  };

  mdEditor.addEventListener('input', scheduleDocUpdate);
  titleInput.addEventListener('input', scheduleDocUpdate);

  // File import helper
  async function importMarkdownFile(file: File): Promise<void> {
    const text = await file.text();
    const title = file.name.replace(/\.(md|markdown|txt)$/i, '');
    controller.addDocument(title, text);
  }

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (file) {
      await importMarkdownFile(file);
      fileInput.value = '';
    }
  });

  // Drag & drop .md files anywhere on the window
  window.addEventListener('dragover', (e) => {
    e.preventDefault();
    document.body.classList.add('drag-active');
  });
  window.addEventListener('dragleave', (e) => {
    if (e.relatedTarget === null) {
      document.body.classList.remove('drag-active');
    }
  });
  window.addEventListener('drop', async (e) => {
    e.preventDefault();
    document.body.classList.remove('drag-active');
    const file = e.dataTransfer?.files?.[0];
    if (file) {
      await importMarkdownFile(file);
    }
  });

  root.querySelector('#btn-new-doc')!.addEventListener('click', () => {
    controller.addDocument(
      'New Note',
      `# New Note\n\nWrite Markdown here and read it on your glasses.\n\n- [ ] First task\n- [ ] Second task\n`,
    );
  });

  root.querySelector('#btn-export-doc')!.addEventListener('click', () => {
    const doc = controller.getActiveDoc();
    const blob = new Blob([doc.content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${doc.title.replace(/[^a-z0-9-_]+/gi, '-').toLowerCase() || 'note'}.md`;
    a.click();
    URL.revokeObjectURL(url);
  });

  root.querySelector('#btn-reset-docs')!.addEventListener('click', () => {
    controller.resetSamples();
  });

  // Keyboard shortcuts when not focused in an input/textarea
  window.addEventListener('keydown', (e) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'TEXTAREA' || tag === 'INPUT') return;
    if (e.key === 'ArrowDown' || e.key === 'j') {
      e.preventDefault();
      controller.simulateInput('down');
    } else if (e.key === 'ArrowUp' || e.key === 'k') {
      e.preventDefault();
      controller.simulateInput('up');
    } else if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      controller.simulateInput('click');
    } else if (e.key === 'Escape') {
      e.preventDefault();
      controller.simulateInput('double_click');
    }
  });

  // Render subscription
  controller.subscribe((state: AppState) => {
    const activeDoc = controller.getActiveDoc();

    connBadge.textContent = state.connectionLabel;
    connBadge.classList.toggle('ok', state.connected);
    btleBadge.textContent = `${state.screen.payloadBytes} B text · 0 B img`;
    eventBadge.textContent = state.lastEventLog;

    // Segmented controls state
    root.querySelectorAll<HTMLButtonElement>('#style-seg button').forEach((b) => {
      b.classList.toggle('active', b.dataset.style === state.prefs.style);
    });
    root.querySelectorAll<HTMLButtonElement>('#step-seg button').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.step) === state.prefs.scrollStep);
    });
    root.querySelectorAll<HTMLButtonElement>('#bright-seg button').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.bright) === state.prefs.brightness);
    });

    root.querySelector('#btn-mode-reader')!.classList.toggle('active', state.mode === 'reader');
    root.querySelector('#btn-mode-headings')!.classList.toggle('active', state.mode === 'headings');
    root.querySelector('#btn-mode-tasks')!.classList.toggle('active', state.mode === 'checklists');

    // Glasses 576x288 preview (renders exact composed native containers)
    const scr = state.screen;
    if (scr.mode === 'reader') {
      glassesScreen.innerHTML = renderBoxesToHtml(scr.boxes);
    } else {
      glassesScreen.innerHTML = renderListToHtml(
        scr.headerText,
        scr.listItems ?? [],
        scr.listSelectedIndex ?? 0,
      );
      glassesScreen.querySelectorAll<HTMLElement>('.g-list-item').forEach((el) => {
        el.addEventListener('click', () => {
          controller.handleListSelect(Number(el.dataset.listIdx));
        });
      });
    }

    // Document library chips
    docListEl.innerHTML = state.docs
      .map((d) => {
        const active = d.id === activeDoc.id ? 'active' : '';
        const delBtn =
          state.docs.length > 1
            ? `<button type="button" class="doc-chip-del" data-del-id="${escapeHtml(d.id)}" title="Delete">×</button>`
            : '';
        return `<div class="doc-chip ${active}" data-doc-id="${escapeHtml(d.id)}">
          <span>${escapeHtml(d.title)}</span>
          ${delBtn}
        </div>`;
      })
      .join('');

    docListEl.querySelectorAll<HTMLElement>('.doc-chip').forEach((chip) => {
      chip.addEventListener('click', (e) => {
        const target = e.target as HTMLElement;
        if (target.dataset.delId) {
          e.stopPropagation();
          controller.deleteDocument(target.dataset.delId);
          return;
        }
        if (chip.dataset.docId) {
          controller.selectDocument(chip.dataset.docId);
        }
      });
    });

    // Stats
    const doneTasks = state.rendered.tasks.filter((t) => t.checked).length;
    docStatsEl.textContent = `${state.rendered.lines.length} wrapped lines · ${state.rendered.headings.length} headings · ${doneTasks}/${state.rendered.tasks.length} tasks`;

    // Sync editor inputs only when switching docs or external change (e.g., toggled task on glasses)
    if (!isEditingText || lastDocId !== activeDoc.id) {
      if (titleInput.value !== activeDoc.title) titleInput.value = activeDoc.title;
      if (mdEditor.value !== activeDoc.content) mdEditor.value = activeDoc.content;
      lastDocId = activeDoc.id;
    }

    // Headings outline tab
    if (state.rendered.headings.length === 0) {
      outlineList.innerHTML = `<div class="muted">No headings in this document.</div>`;
    } else {
      outlineList.innerHTML = state.rendered.headings
        .map(
          (h) => `
          <button type="button" class="outline-item" data-jump-line="${h.lineIndex}" style="padding-left:${10 + (h.level - 1) * 14}px">
            <span>H${h.level} · ${escapeHtml(h.text)}</span>
            <span class="muted">L${h.lineIndex + 1}</span>
          </button>
        `,
        )
        .join('');
      outlineList.querySelectorAll<HTMLElement>('.outline-item').forEach((el) => {
        el.addEventListener('click', () => {
          controller.jumpToLine(Number(el.dataset.jumpLine));
        });
      });
    }

    // Tasks tab
    if (state.rendered.tasks.length === 0) {
      taskList.innerHTML = `<div class="muted">No Markdown checkboxes (- [ ] / - [x]) in this document.</div>`;
    } else {
      taskList.innerHTML = state.rendered.tasks
        .map(
          (t) => `
          <button type="button" class="task-item ${t.checked ? 'done' : ''}" data-task-line="${t.sourceLine}">
            <span>${t.checked ? '■' : '□'} ${escapeHtml(t.text)}</span>
            <span class="muted">${t.checked ? 'Done' : 'Open'}</span>
          </button>
        `,
        )
        .join('');
      taskList.querySelectorAll<HTMLElement>('.task-item').forEach((el) => {
        el.addEventListener('click', () => {
          controller.toggleTask(Number(el.dataset.taskLine));
        });
      });
    }
  });
}
