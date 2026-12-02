/* Chapters sidebar (create, rename, delete, drag-reorder, collapse) and heading outline. */

import { chapterName, currentSection, doc, isMarkdown, newSection, persist, plainText, toast, wordCount, wordLabel } from "./state.js";

const ACT_ICONS = {
  rename: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z" /></svg>',
  remove: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>',
};

export function createSidebar({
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
  caretRect,
}) {
  let dragId = null;
  let outlineKey = "";

  const narrow = () => root.offsetWidth <= 740;
  const sideIsOpen = () => (narrow() ? root.classList.contains("is-side-open") : !root.classList.contains("is-side-collapsed"));

  function syncSideToggle() {
    const open = sideIsOpen();
    side.dataset.state = open ? "expanded" : "collapsed";
    const label = open ? "Hide chapters" : "Show chapters";
    for (const button of [sideToggle, sideClose]) {
      button.setAttribute("aria-expanded", String(open));
      button.setAttribute("aria-label", label);
      button.title = label;
    }
  }

  function setSide(open, { focus = false } = {}) {
    if (narrow()) root.classList.toggle("is-side-open", open);
    else {
      root.classList.toggle("is-side-collapsed", !open);
      doc.sideCollapsed = !open;
      persist();
    }
    syncSideToggle();
    if (!focus) return;
    const target = narrow() && !open ? sideToggle : sideClose;
    target.focus({ preventScroll: true });
  }

  function renderChips() {
    chapterList.innerHTML = "";
    chapterCount.textContent = String(doc.sections.length);
    chapterBadge.textContent = String(doc.sections.length);
    doc.sections.forEach((section, index) => {
      const isCurrent = section.id === doc.current;
      const item = document.createElement("li");
      item.className = "cz-chapter" + (isCurrent ? " is-current" : "");
      item.dataset.id = section.id;
      item.dataset.state = isCurrent ? "active" : "default";
      item.draggable = true;

      const button = document.createElement("button");
      button.type = "button";
      button.className = "cz-chapter-btn";
      button.title = `${chapterName(section)} · double-click to rename · Alt+↑/↓ to move`;

      const number = document.createElement("span");
      number.className = "cz-chapter-icon";
      number.textContent = String(index + 1);
      number.setAttribute("aria-hidden", "true");

      const text = document.createElement("span");
      text.className = "cz-chapter-text";
      const name = document.createElement("span");
      name.className = "cz-chapter-name";
      name.textContent = chapterName(section);
      const meta = document.createElement("span");
      meta.className = "cz-chapter-meta";
      meta.textContent = wordLabel(wordCount(sectionHtml(section)));
      text.append(name, meta);

      button.append(number, text);
      if (isCurrent) button.setAttribute("aria-current", "true");
      item.append(button);

      const actions = [["rename", "Rename"]];
      if (doc.sections.length > 1) actions.push(["remove", "Delete"]);
      for (const [act, label] of actions) {
        const control = document.createElement("button");
        control.type = "button";
        control.className = "cz-chapter-act" + (act === "remove" ? " cz-chapter-remove" : "");
        control.dataset.act = act;
        control.innerHTML = ACT_ICONS[act];
        control.setAttribute("aria-label", `${label} chapter ${chapterName(section)}`);
        control.title = label;
        item.append(control);
      }
      chapterList.append(item);
    });
  }

  function headingsOf() {
    if (isMarkdown()) {
      const found = [];
      let offset = 0;
      let fenced = false;
      for (const line of mdArea.value.split("\n")) {
        if (/^ {0,3}(`{3,}|~{3,})/.test(line)) fenced = !fenced;
        const match = !fenced && line.match(/^ {0,3}(#{1,3})[ \t]+(.+?)[ \t#]*$/);
        if (match) found.push({ level: match[1].length, text: match[2].replace(/[*_`~]/g, ""), offset });
        offset += line.length + 1;
      }
      return found;
    }
    return [...rich.querySelectorAll("h1, h2, h3")].map((node, index) => ({
      level: Number(node.tagName[1]),
      text: node.textContent,
      index,
    }));
  }

  function renderOutline() {
    const items = headingsOf().filter((item) => item.text.trim());
    const key = JSON.stringify(items.map((item) => [item.level, item.text]));
    if (key === outlineKey) return;
    outlineKey = key;
    outlineList.innerHTML = "";
    const top = Math.min(...items.map((item) => item.level));
    items.forEach((item, position) => {
      const li = document.createElement("li");
      if (item.level > top) li.className = "is-sub";
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = item.text.trim();
      button.dataset.position = String(position);
      li.append(button);
      outlineList.append(li);
    });
    outlineEmpty.hidden = items.length > 0;
  }

  function toChapterTop() {
    main.scrollTo({ top: 0, behavior: "instant" });
    requestAnimationFrame(() => main.scrollTo({ top: 0, behavior: "instant" }));
  }

  function switchSection(id) {
    if (id === doc.current) return;
    capture();
    doc.current = id;
    outlineKey = "";
    toChapterTop();
    showSection();
  }

  function addSection() {
    capture();
    const section = newSection();
    doc.sections.splice(doc.sections.indexOf(currentSection()) + 1, 0, section);
    doc.current = section.id;
    outlineKey = "";
    toChapterTop();
    showSection();
    titleInput.focus();
    toast("New chapter added. Give it a title.");
  }

  function removeSection(id) {
    const index = doc.sections.findIndex((s) => s.id === id);
    const section = doc.sections[index];
    if (!section || doc.sections.length < 2) return;
    capture();
    const hasWords = section.title.trim() || plainText(sectionHtml(section));
    if (hasWords && !confirm(`Delete “${chapterName(section)}”? This can’t be undone.`)) return;
    doc.sections.splice(index, 1);
    doc.current = doc.sections[Math.max(0, index - 1)].id;
    outlineKey = "";
    toChapterTop();
    showSection();
    chapterList.querySelector(".is-current .cz-chapter-btn")?.focus();
  }

  function renameSection(item) {
    const section = doc.sections.find((s) => s.id === item.dataset.id);
    const button = item.querySelector(".cz-chapter-btn");
    const input = document.createElement("input");
    input.className = "cz-chapter-input";
    input.value = section.title;
    input.placeholder = "Untitled chapter";
    input.maxLength = 120;
    input.setAttribute("aria-label", "Chapter name");
    item.draggable = false;
    item.dataset.state = "renaming";
    item.querySelectorAll(".cz-chapter-act").forEach((node) => node.remove());
    button.replaceWith(input);
    input.focus();
    input.select();

    let done = false;
    const finish = (save) => {
      if (done) return;
      done = true;
      if (save) {
        section.title = input.value;
        if (section.id === doc.current) titleInput.value = input.value;
        persist();
        notifyListeners();
      }
      renderChips();
      chapterList.querySelector(`[data-id="${section.id}"] .cz-chapter-btn`)?.focus();
    };
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") { event.preventDefault(); finish(true); }
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); finish(false); }
    });
    input.addEventListener("blur", () => finish(true));
  }

  function moveSection(id, toIndex) {
    const from = doc.sections.findIndex((s) => s.id === id);
    if (from < 0) return;
    const [section] = doc.sections.splice(from, 1);
    doc.sections.splice(Math.max(0, Math.min(toIndex, doc.sections.length)), 0, section);
    persist();
    renderChips();
    notifyListeners();
  }

  outlineList.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    const item = headingsOf().filter((entry) => entry.text.trim())[Number(button.dataset.position)];
    if (!item) return;
    if (narrow()) setSide(false);
    let rect;
    if (isMarkdown()) {
      if (doc.preview && !previewPane.hidden && getComputedStyle(mdInput.parentElement).display === "none") setPreview(false);
      mdArea.focus({ preventScroll: true });
      mdArea.setSelectionRange(item.offset, item.offset);
      rect = caretRect({ start: item.offset, end: item.offset });
    } else {
      const node = rich.querySelectorAll("h1, h2, h3")[item.index];
      if (!node) return;
      rich.focus({ preventScroll: true });
      const range = document.createRange();
      range.selectNodeContents(node);
      range.collapse(false);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      rect = node.getBoundingClientRect();
    }
    const scroller = document.documentElement.classList.contains("cz-fullscreen") ? main : null;
    if (scroller) scroller.scrollBy({ top: rect.top - scroller.getBoundingClientRect().top - 40, behavior: "smooth" });
    else window.scrollBy({ top: rect.top - 180, behavior: "smooth" });
  });

  chapterList.addEventListener("click", (event) => {
    const item = event.target.closest(".cz-chapter");
    if (!item) return;
    if (event.target.closest(".cz-chapter-remove")) removeSection(item.dataset.id);
    else if (event.target.closest('[data-act="rename"]')) renameSection(item);
    else if (event.target.closest(".cz-chapter-btn") && event.detail <= 1) {
      const changed = item.dataset.id !== doc.current;
      switchSection(item.dataset.id);
      if (changed) {
        if (narrow()) setSide(false);
        focusEditor();
      }
    }
  });
  chapterList.addEventListener("dblclick", (event) => {
    const item = event.target.closest(".cz-chapter");
    if (item && event.target.closest(".cz-chapter-btn")) renameSection(item);
  });
  chapterList.addEventListener("keydown", (event) => {
    const item = event.target.closest(".cz-chapter");
    if (!item || !event.target.matches(".cz-chapter-btn")) return;
    if (event.key === "F2") { event.preventDefault(); renameSection(item); }
    if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault();
      const index = doc.sections.findIndex((s) => s.id === item.dataset.id);
      moveSection(item.dataset.id, index + (event.key === "ArrowDown" ? 1 : -1));
      chapterList.querySelector(`[data-id="${item.dataset.id}"] .cz-chapter-btn`)?.focus();
    }
  });
  chapterList.addEventListener("dragstart", (event) => {
    const item = event.target.closest(".cz-chapter");
    if (!item) return;
    dragId = item.dataset.id;
    item.classList.add("is-dragging");
    item.dataset.state = "dragging";
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", chapterName(doc.sections.find((s) => s.id === dragId)));
  });
  chapterList.addEventListener("dragover", (event) => {
    const item = event.target.closest(".cz-chapter");
    if (!dragId || !item) return;
    event.preventDefault();
    chapterList.querySelectorAll(".is-drop-target").forEach((node) => node.classList.remove("is-drop-target"));
    if (item.dataset.id !== dragId) item.classList.add("is-drop-target");
  });
  chapterList.addEventListener("drop", (event) => {
    const item = event.target.closest(".cz-chapter");
    if (!dragId || !item) return;
    event.preventDefault();
    const from = doc.sections.findIndex((s) => s.id === dragId);
    let to = doc.sections.findIndex((s) => s.id === item.dataset.id);
    if (from < to) to -= 1;
    moveSection(dragId, to);
  });
  chapterList.addEventListener("dragend", () => {
    dragId = null;
    chapterList.querySelectorAll(".is-dragging, .is-drop-target").forEach((node) => node.classList.remove("is-dragging", "is-drop-target"));
  });

  addChapterButton.addEventListener("click", addSection);

  document.querySelectorAll(".cz-section-toggle").forEach((toggle) => {
    const group = document.getElementById(toggle.getAttribute("aria-controls"));
    toggle.addEventListener("click", () => {
      const open = toggle.getAttribute("aria-expanded") !== "true";
      toggle.setAttribute("aria-expanded", String(open));
      group.hidden = !open;
    });
  });

  sideToggle.addEventListener("click", () => setSide(!sideIsOpen(), { focus: true }));
  sideClose.addEventListener("click", () => setSide(!sideIsOpen(), { focus: true }));
  root.classList.toggle("is-side-collapsed", doc.sideCollapsed ?? (innerWidth > 760 && innerWidth <= 1000));
  syncSideToggle();
  new ResizeObserver(syncSideToggle).observe(root);

  return { renderChips, renderOutline, addSection };
}
