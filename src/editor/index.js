/* Writez for Web · interactive composer orchestrator.
   Browser-only: everything stays in sessionStorage and never leaves the tab. */

import { createImagePicker, createLinkController, keepScrollAcross } from "./dialogs.js";
import { cleanHtml, htmlToMd } from "./html-to-md.js";
import { mdToHtml as renderMarkdown } from "./markdown.js";
import { createMarkdownEditor } from "./md-editor.js";
import { createPlainEditor } from "./plain-editor.js";
import { sanitizeHtml } from "./sanitize.js";
import { createSidebar } from "./sidebar.js";
import { createSlashMenu } from "./slash-menu.js";
import { chapterName, currentSection, doc, isMarkdown, persist, toast, wordCount, wordLabel } from "./state.js";
import { createToolbar } from "./toolbar.js";

const $ = (selector, root = document) => root.querySelector(selector);
const CARET_GAP = 28;

const root = $("#composer");
const page = $("#czPage");
const main = page.parentElement;
const rich = $("#czRich");
const mdInput = $("#czMdInput");
const mdArea = $("#czMd");
const mdOverlay = $("#czMdOverlay");
const titleInput = $("#czTitle");
const pinnedTitle = $("#czPinned");
const previewButton = $("#czPreview");
const previewPane = $("#czPreviewPane");
const rendered = $("#czRendered");
const toolbarEl = $("#czToolbar");
const side = $("#czSide");
const chapterList = $("#czChapters");
const chapterCount = $("#czChapterCount");
const chapterBadge = $("#czChapterBadge");
const outlineList = $("#czOutline");
const outlineEmpty = $("#czOutlineEmpty");
const sideToggle = $("#czSideToggle");
const sideClose = $("#czSideClose");
const addChapterButton = $("#czAddChapter");
const switchEl = $("#czSwitch");
const modeButtons = [...switchEl.querySelectorAll("[data-mode]")];
const fullscreenButton = $("#czFullscreen");
const saveDialog = $("#saveDialog");

const listeners = new Set();

const mdToHtml = (md) => renderMarkdown(md, (ref) => (Object.hasOwn(doc.images, ref) ? doc.images[ref] : null));
const sectionHtml = (section) => (isMarkdown() ? mdToHtml(section.md) : section.html);

function snapshot() {
  const section = currentSection();
  return {
    title: section.title.trim(),
    html: sectionHtml(section),
    index: doc.sections.indexOf(section),
    count: doc.sections.length,
  };
}

function notifyListeners() {
  const data = snapshot();
  listeners.forEach((fn) => fn(data));
}

function capture() {
  const section = currentSection();
  section.title = titleInput.value;
  if (isMarkdown()) section.md = mdArea.value;
  else section.html = cleanHtml(rich.innerHTML);
}

function focusEditor({ end = false, keepScroll = false } = {}) {
  const target = isMarkdown() ? mdArea : rich;
  if (!target.offsetParent) return;
  const before = keepScroll ? [main.scrollTop, scrollX, scrollY] : null;
  target.focus({ preventScroll: true });
  if (before) requestAnimationFrame(() => { main.scrollTop = before[0]; window.scrollTo(before[1], before[2]); });
  if (!end) return;
  if (isMarkdown()) {
    mdArea.setSelectionRange(mdArea.value.length, mdArea.value.length);
  } else {
    const range = document.createRange();
    range.selectNodeContents(rich);
    range.collapse(false);
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }
}

export function focusComposer() {
  root.scrollIntoView({
    block: "start",
    behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
  });
  setTimeout(() => focusEditor({ end: true }), 350);
}

export function onDraftChange(fn) {
  listeners.add(fn);
  fn(snapshot());
}

/* ───────── Subsystems ───────── */
let plainEditor;
let mdEditor;
let slashMenu;
let sidebar;

const linkController = createLinkController({
  rich,
  mdArea,
  main,
  isMarkdown,
  onApplyMarkdown: (start, end, text) => mdEditor.replaceRange(start, end, text),
  onApplyPlain: (payload) => plainEditor.applyLink(payload),
});

const imagePicker = createImagePicker({
  rich,
  mdArea,
  isMarkdown,
  onPicked: () => refresh(),
});

const toolbar = createToolbar({
  toolbar: toolbarEl,
  getMode: () => doc.mode,
  isMarkdown,
  isSlashOpen: () => slashMenu.isOpen(),
  onRunTool: (id) => {
    if (isMarkdown()) mdEditor.runTool(id);
    else plainEditor.runTool(id);
    updatePressed();
  },
  getCurrentHeading: () => (isMarkdown() ? mdEditor.currentHeading() : plainEditor.currentHeading()),
  getCurrentAlign: () => (isMarkdown() ? "alignLeft" : plainEditor.currentAlign()),
});

function updatePressed() {
  const states = isMarkdown() ? mdEditor.states() : plainEditor.states();
  if (states) toolbar.setPressed(states);
}
document.addEventListener("selectionchange", updatePressed);

function keepCaretVisible() {
  const editor = isMarkdown() ? mdArea : rich;
  if (document.activeElement !== editor || !toolbarEl.offsetParent) return;
  const box = isMarkdown() ? mdEditor.caretBox() : plainEditor.caretBox();
  if (!box) return;
  const scroller = main.scrollHeight > main.clientHeight + 1 ? main : document.scrollingElement;
  const smooth = matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
  const limit = toolbarEl.getBoundingClientRect().top - CARET_GAP;
  if (box.bottom > limit) {
    scroller.scrollBy({ top: box.bottom - limit, behavior: smooth });
    return;
  }
  if (root.classList.contains("is-title-pinned")) {
    const top = pinnedTitle.getBoundingClientRect().bottom + 8;
    if (box.top < top) scroller.scrollBy({ top: box.top - top, behavior: smooth });
  }
}
const keepCaretSoon = () => requestAnimationFrame(keepCaretVisible);

function refresh() {
  capture();
  const html = sectionHtml(currentSection());
  const words = wordCount(html);
  toolbar.setWordCount(words);
  const liveMeta = chapterList.querySelector(".is-current .cz-chapter-meta");
  if (liveMeta) liveMeta.textContent = wordLabel(words);

  pinnedTitle.textContent = currentSection().title.trim() || "Untitled chapter";
  rich.classList.toggle("is-empty", !rich.textContent.trim() && !rich.querySelector("img, hr, li"));
  sidebar.renderOutline();
  if (isMarkdown()) {
    mdEditor.updateOverlay();
    mdEditor.growTextarea();
    if (!previewPane.hidden) rendered.innerHTML = sanitizeHtml(html);
  }
  persist();
  notifyListeners();
}

plainEditor = createPlainEditor({
  rich,
  main,
  isMarkdown,
  isSlashOpen: () => slashMenu.isOpen(),
  formatShortcut: toolbar.formatShortcut,
  onAfterEdit: ({ refreshOnly = true } = {}) => {
    updatePressed();
    if (refreshOnly) {
      refresh();
      keepCaretSoon();
    }
  },
  onMenuUpdate: () => slashMenu.update(),
  onMenuKeydown: (event) => slashMenu.handleKeydown(event),
  onFocusEditor: focusEditor,
  onOpenLink: () => linkController.open(),
  onPickImage: (cb) => imagePicker.pick(cb),
  onAddSection: () => sidebar.addSection(),
});

mdEditor = createMarkdownEditor({
  mdInput,
  mdArea,
  mdOverlay,
  main,
  page,
  isMarkdown,
  isSlashOpen: () => slashMenu.isOpen(),
  formatShortcut: toolbar.formatShortcut,
  onAfterEdit: () => {
    refresh();
    keepCaretSoon();
  },
  onUpdatePressed: updatePressed,
  onMenuUpdate: () => slashMenu.update(),
  onMenuKeydown: (event) => slashMenu.handleKeydown(event),
  onOpenLink: () => linkController.open(),
  onPickImage: (cb) => imagePicker.pick(cb),
  onAddSection: () => sidebar.addSection(),
});

slashMenu = createSlashMenu({
  root,
  rich,
  mdArea,
  mdInput,
  isMarkdown,
  lineStart: mdEditor.lineStart,
  onSelect: (id, context) => {
    if (isMarkdown()) mdEditor.applySlash(id, context);
    else plainEditor.applySlash(id, context);
  },
});

function setPreview(on) {
  doc.preview = on;
  root.dataset.preview = on ? "on" : "off";
  previewButton.setAttribute("aria-pressed", String(on));
  previewPane.hidden = !isMarkdown() || !on;
  if (!previewPane.hidden) rendered.innerHTML = sanitizeHtml(mdToHtml(mdArea.value));
}

function showSection() {
  const section = currentSection();
  plainEditor.resetHistory();
  titleInput.value = section.title;
  rich.innerHTML = sanitizeHtml(section.html);
  mdArea.value = section.md;
  mdEditor.resetOverlay();
  slashMenu.close();
  refresh();
  sidebar.renderChips();
}

sidebar = createSidebar({
  root,
  main,
  side,
  chapterList,
  chapterCount,
  chapterBadge,
  outlineList,
  outlineEmpty,
  sideToggle,
  sideClose,
  addChapterButton,
  titleInput,
  rich,
  mdArea,
  mdInput,
  previewPane,
  sectionHtml,
  capture,
  showSection,
  focusEditor,
  notifyListeners,
  setPreview,
  caretRect: (context) => slashMenu.caretRect(context),
});

/* ───────── Modes & paper focus ───────── */
function setMode(next, { focus = true, initial = false } = {}) {
  if (!initial) {
    capture();
    if (next === doc.mode) return;
    doc.sections.forEach((section) => {
      if (next === "markdown") section.md = htmlToMd(section.html);
      else section.html = mdToHtml(section.md);
    });
  }
  doc.mode = next;
  root.dataset.mode = next;
  modeButtons.forEach((button) => {
    const on = button.dataset.mode === next;
    button.setAttribute("aria-checked", String(on));
    button.tabIndex = on ? 0 : -1;
  });
  rich.hidden = isMarkdown();
  mdInput.hidden = !isMarkdown();
  previewButton.hidden = !isMarkdown();
  const wide = root.offsetWidth > 1000;
  setPreview(initial && doc.preview !== null ? doc.preview && wide : wide);
  toolbar.build();
  showSection();
  if (focus) focusEditor();
}

modeButtons.forEach((button, index) => {
  button.addEventListener("click", () => setMode(button.dataset.mode));
  button.addEventListener("keydown", (event) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    const target = modeButtons[(index + 1) % modeButtons.length];
    target.focus();
    setMode(target.dataset.mode, { focus: false });
  });
});
previewButton.addEventListener("click", () => setPreview(previewButton.getAttribute("aria-pressed") !== "true"));

page.addEventListener("mousedown", (event) => {
  if (event.target.closest("input, textarea, [contenteditable], .cz-preview, button, a")) return;
  event.preventDefault();
  const target = isMarkdown() ? mdArea : rich;
  const box = target.getBoundingClientRect();
  if (event.clientY > box.bottom - 4) { focusEditor({ end: true, keepScroll: true }); return; }
  if (isMarkdown()) { mdArea.focus({ preventScroll: true }); return; }
  const x = Math.min(Math.max(event.clientX, box.left + 2), box.right - 2);
  const y = Math.min(Math.max(event.clientY, box.top + 2), box.bottom - 2);
  const range = document.caretRangeFromPoint?.(x, y)
    ?? (() => {
      const p = document.caretPositionFromPoint?.(x, y);
      if (!p) return null;
      const r = document.createRange();
      r.setStart(p.offsetNode, p.offset);
      return r;
    })();
  rich.focus({ preventScroll: true });
  if (range && rich.contains(range.startContainer)) {
    range.collapse(true);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  }
});

for (const editor of [rich, mdArea]) {
  editor.addEventListener("keyup", (event) => {
    if (/^(ArrowUp|ArrowDown|PageUp|PageDown)$/.test(event.key) && !event.shiftKey && getSelection().isCollapsed) {
      keepCaretSoon();
    }
  });
}

titleInput.addEventListener("input", () => { refresh(); sidebar.renderChips(); });
titleInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter" || (event.key === "ArrowDown" && !event.shiftKey)) {
    event.preventDefault();
    focusEditor();
  }
});

/* ───────── Pinned title & mobile keyboard ───────── */
new IntersectionObserver(([entry]) => {
  const above = entry.boundingClientRect.bottom <= (entry.rootBounds?.top ?? 0) + 4;
  root.classList.toggle("is-title-pinned", !entry.isIntersecting && above);
}, { root: main, threshold: 0 }).observe(titleInput);

pinnedTitle.addEventListener("click", () => {
  main.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  titleInput.focus({ preventScroll: true });
});

const viewport = window.visualViewport;
let fullHeight = viewport ? viewport.height : innerHeight;
function syncKeyboard() {
  if (!viewport) return;
  const editing = [rich, mdArea, titleInput].includes(document.activeElement);
  if (!editing) fullHeight = Math.max(viewport.height, innerHeight);
  const covered = Math.max(fullHeight, innerHeight) - viewport.height > 150;
  const on = editing && covered && matchMedia("(pointer: coarse)").matches && !document.documentElement.classList.contains("cz-fullscreen");
  if (on) root.style.setProperty("--cz-kb-h", Math.round(viewport.height) + "px");
  if (on !== root.classList.contains("is-keyboard")) {
    root.classList.toggle("is-keyboard", on);
    if (on) {
      root.classList.remove("is-side-open");
      const headerH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--header-h")) || 64;
      window.scrollTo({ top: root.getBoundingClientRect().top + scrollY - headerH });
    } else {
      root.style.removeProperty("--cz-kb-h");
    }
  }
  keepCaretSoon();
}
if (viewport) {
  viewport.addEventListener("resize", syncKeyboard);
  document.addEventListener("focusin", () => setTimeout(syncKeyboard, 60));
  document.addEventListener("focusout", () => setTimeout(syncKeyboard, 60));
}

/* ───────── Full screen ───────── */
function setFullscreen(open) {
  document.documentElement.classList.toggle("cz-fullscreen", open);
  fullscreenButton.setAttribute("aria-pressed", String(open));
  const label = open ? "Exit full screen" : "Full screen";
  fullscreenButton.setAttribute("aria-label", label);
  fullscreenButton.title = label;
  if (!open) root.scrollIntoView({ block: "start", behavior: "instant" });
  focusEditor();
}
fullscreenButton.addEventListener("click", () => setFullscreen(fullscreenButton.getAttribute("aria-pressed") !== "true"));
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !slashMenu.isOpen() && !document.querySelector("dialog[open]") && fullscreenButton.getAttribute("aria-pressed") === "true") {
    setFullscreen(false);
    fullscreenButton.focus({ preventScroll: true });
  }
});

/* ───────── Save dialog & .md export ───────── */
keepScrollAcross(saveDialog, main);
function openSaveDialog() {
  capture();
  slashMenu.close();
  saveDialog.showModal();
}
$("#czSave").addEventListener("click", openSaveDialog);
document.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s" && root.contains(document.activeElement)) {
    event.preventDefault();
    openSaveDialog();
  }
});
saveDialog.addEventListener("click", (event) => {
  if (event.target === saveDialog) saveDialog.close();
});
saveDialog.addEventListener("close", () => focusEditor({ keepScroll: true }));
$("#czRoadmapLink").addEventListener("click", () => {
  saveDialog.close();
  if (fullscreenButton.getAttribute("aria-pressed") === "true") setFullscreen(false);
});

function draftAsMarkdown() {
  capture();
  const inlineImages = (md) =>
    md.replace(/\]\((image-[\w-]+)\)/g, (match, ref) => (Object.hasOwn(doc.images, ref) ? `](${doc.images[ref]})` : match));
  return doc.sections.map((section) => {
    const body = isMarkdown() ? section.md : htmlToMd(section.html);
    const head = "# " + chapterName(section);
    return head + (body.trim() ? "\n\n" + inlineImages(body.trim()) : "");
  }).join("\n\n---\n\n") + "\n";
}

$("#czDownload").addEventListener("click", () => {
  const name = (doc.sections[0].title.trim() || "writez-draft")
    .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "writez-draft";
  const url = URL.createObjectURL(new Blob([draftAsMarkdown()], { type: "text/markdown;charset=utf-8" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: name + ".md" });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast("Draft downloaded to your device.");
});

/* ───────── Boot ───────── */
setMode(doc.mode, { focus: false, initial: true });
