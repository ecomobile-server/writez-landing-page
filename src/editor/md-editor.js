/* Markdown textarea editor: overlay sync, auto-list/quote continuation, renumbering, and paste. */

import { markdownOverlay } from "./markdown.js";
import { applyEdits, emphasisAt, lineStyle, toggleDelimited, toggleEmphasis } from "./md-format.js";
import { doc, readImage, uid } from "./state.js";

const HEADING_IDS = { h1: "h1", heading: "h2", h2: "h2", subheading: "h3", h3: "h3", h4: "h4", h5: "h5", normal: "normal" };
const LIST_LINE = /^(\s*)([-*+]|\d+[.)])([ \t]+)(\[[ xX]\][ \t]+)?/;
const QUOTE_LINE = /^( {0,3}>[ \t]?)/;
const INDENT = "  ";

export function createMarkdownEditor({
  mdInput,
  mdArea,
  mdOverlay,
  main,
  page,
  isMarkdown,
  isSlashOpen,
  formatShortcut,
  onAfterEdit,
  onUpdatePressed,
  onMenuUpdate,
  onMenuKeydown,
  onOpenLink,
  onPickImage,
  onAddSection,
}) {
  let overlaySource = null;

  const lineStart = (position = mdArea.selectionStart) => mdArea.value.lastIndexOf("\n", position - 1) + 1;
  const lineAt = (position) => {
    const start = lineStart(position);
    const end = mdArea.value.indexOf("\n", position);
    return { start, end: end < 0 ? mdArea.value.length : end, text: mdArea.value.slice(start, end < 0 ? undefined : end) };
  };

  function growTextarea() {
    const top = main.scrollTop;
    mdArea.style.height = "auto";
    mdArea.style.height = Math.max(320, mdArea.scrollHeight) + "px";
    main.scrollTop = top;
  }

  function highlightActiveLines() {
    if (document.activeElement !== mdArea) {
      mdOverlay.querySelectorAll(".is-active").forEach((marker) => marker.classList.remove("is-active"));
      return;
    }
    const first = mdArea.value.slice(0, mdArea.selectionStart).split("\n").length - 1;
    const last = mdArea.value.slice(0, Math.max(mdArea.selectionStart, mdArea.selectionEnd - 1)).split("\n").length - 1;
    mdOverlay.querySelectorAll("[data-md-line]").forEach((marker) => {
      const line = Number(marker.dataset.mdLine);
      marker.classList.toggle("is-active", line >= first && line <= last);
    });
  }

  function updateOverlay() {
    if (overlaySource !== mdArea.value) {
      mdOverlay.innerHTML = markdownOverlay(mdArea.value).split("\n").map((line, index) =>
        line.replaceAll('<span class="wz-md-marker', `<span data-md-line="${index}" class="wz-md-marker`),
      ).join("\n");
      overlaySource = mdArea.value;
    }
    highlightActiveLines();
  }

  function resetOverlay() {
    overlaySource = null;
  }

  function keepPageStill(fn) {
    const before = [main.scrollTop, scrollX, scrollY];
    fn();
    main.scrollTop = before[0];
    if (scrollX !== before[1] || scrollY !== before[2]) window.scrollTo(before[1], before[2]);
  }

  function replaceRange(start, end, text, selStart = start + text.length, selEnd = selStart) {
    keepPageStill(() => {
      mdArea.focus({ preventScroll: true });
      mdArea.setSelectionRange(start, end);
      const done = text ? document.execCommand("insertText", false, text) : start === end || document.execCommand("delete");
      if (!done) mdArea.setRangeText(text, start, end, "end");
      mdArea.setSelectionRange(selStart, selEnd);
    });
    onAfterEdit();
  }

  function mdInsertBlock(text, selectOffset = text.length, selectLength = 0) {
    const position = mdArea.selectionStart;
    const before = mdArea.value.slice(lineStart(position), position);
    const lead = before.trim() ? "\n\n" : "";
    const start = position + lead.length + selectOffset;
    replaceRange(position, mdArea.selectionEnd, lead + text, start, start + selectLength);
  }

  function applyMd(change) {
    if (!change.edits.length) {
      keepPageStill(() => mdArea.setSelectionRange(change.start, change.end));
      return;
    }
    const value = mdArea.value;
    const from = Math.min(...change.edits.map((e) => e.start));
    const to = Math.max(...change.edits.map((e) => e.end));
    const next = applyEdits(value, change.edits);
    const replacement = next.slice(from, next.length - (value.length - to));
    replaceRange(from, to, replacement, change.start, change.end);
  }

  function renumberFrom(position) {
    const lines = mdArea.value.split("\n");
    let index = mdArea.value.slice(0, position).split("\n").length - 1;
    const first = lines[index]?.match(LIST_LINE);
    if (!first || !/^\d/.test(first[2])) return;
    const indent = first[1];
    while (index > 0) {
      const previous = lines[index - 1].match(LIST_LINE);
      if (!previous || previous[1].length < indent.length) break;
      if (previous[1] === indent && !/^\d/.test(previous[2])) break;
      index--;
    }
    const original = lines.slice();
    let number = 0;
    let firstChanged = -1;
    let lastChanged = -1;
    for (; index < lines.length; index++) {
      const match = lines[index].match(LIST_LINE);
      if (!match || match[1].length < indent.length) break;
      if (match[1] !== indent) continue;
      if (!/^\d/.test(match[2])) break;
      number = number ? number + 1 : Number.parseInt(match[2], 10);
      const marker = number + match[2].slice(-1);
      if (marker === match[2]) continue;
      lines[index] = indent + marker + lines[index].slice(indent.length + match[2].length);
      if (firstChanged < 0) firstChanged = index;
      lastChanged = index;
    }
    if (firstChanged < 0) return;
    const offsetOf = (list, line) => list.slice(0, line).reduce((sum, text) => sum + text.length + 1, 0);
    const caret = mdArea.selectionStart;
    const caretLine = mdArea.value.slice(0, caret).split("\n").length - 1;
    const column = caret - offsetOf(original, caretLine);
    const growth = lines[caretLine].length - original[caretLine].length;
    const from = offsetOf(original, firstChanged);
    const to = offsetOf(original, lastChanged) + original[lastChanged].length;
    const slice = lines.slice(firstChanged, lastChanged + 1).join("\n");
    const caretAfter = offsetOf(lines, caretLine) + Math.max(0, column + (column > 0 ? growth : 0));
    replaceRange(from, to, slice, caretAfter);
  }

  function runTool(id, { force = false } = {}) {
    if (document.activeElement !== mdArea) mdArea.focus({ preventScroll: true });
    const { value, selectionStart: start, selectionEnd: end } = mdArea;
    if (id === "bold" || id === "italic") applyMd(toggleEmphasis(value, start, end, id));
    else if (id === "underline") applyMd(toggleDelimited(value, start, end, "<u>", "</u>"));
    else if (HEADING_IDS[id]) applyMd(lineStyle(value, start, end, HEADING_IDS[id], { force }));
    else if (id === "list" || id === "numbered" || id === "quote") {
      applyMd(lineStyle(value, start, end, id, { force }));
      if (id === "numbered") renumberFrom(mdArea.selectionStart);
    } else if (id === "divider") mdInsertBlock("---\n");
    else if (id === "link") onOpenLink();
    else if (id === "image") {
      onPickImage((src, alt) => {
        const ref = "image-" + uid();
        doc.images[ref] = src;
        mdInsertBlock(`![${alt.replace(/[[\]]/g, "")}](${ref})\n`);
      });
    }
    onUpdatePressed();
  }

  function applySlash(id, context) {
    replaceRange(context.start, context.end, "");
    if (id === "section") { onAddSection(); return; }
    runTool(id, { force: true });
  }

  function currentHeading() {
    const start = mdArea.value.lastIndexOf("\n", mdArea.selectionStart - 1) + 1;
    const level = mdArea.value.slice(start).match(/^[\t ]*(#{1,6})[\t ]/)?.[1].length;
    return level ? "h" + level : "normal";
  }

  function states() {
    if (document.activeElement !== mdArea) return null;
    const value = mdArea.value;
    const caret = mdArea.selectionStart;
    const start = value.lastIndexOf("\n", caret - 1) + 1;
    const endIndex = value.indexOf("\n", caret);
    const line = value.slice(start, endIndex < 0 ? undefined : endIndex);
    const before = value.slice(start, caret);
    const emphasis = emphasisAt(value, mdArea.selectionStart, mdArea.selectionEnd);
    return {
      bold: emphasis.bold,
      italic: emphasis.italic,
      underline: before.lastIndexOf("<u>") > before.lastIndexOf("</u>"),
      heading: /^ {0,3}#{1,6}[ \t]/.test(line),
      list: /^\s*[-*+][ \t]/.test(line),
      numbered: /^\s*\d+[.)][ \t]/.test(line),
      quote: /^ {0,3}>/.test(line),
    };
  }

  function caretBox() {
    const offset = mdArea.selectionEnd;
    const walker = document.createTreeWalker(mdOverlay, NodeFilter.SHOW_TEXT);
    let seen = 0;
    let node;
    while ((node = walker.nextNode())) {
      if (seen + node.length >= offset) {
        const range = document.createRange();
        range.setStart(node, offset - seen);
        range.collapse(true);
        return range.getClientRects()[0] || node.parentElement.getBoundingClientRect();
      }
      seen += node.length;
    }
    const last = mdOverlay.getBoundingClientRect();
    return { top: last.bottom - 28, bottom: last.bottom };
  }

  /* ───────── Keyboard & paste behavior ───────── */
  function continueBlock(event) {
    const caret = mdArea.selectionStart;
    if (caret !== mdArea.selectionEnd) return false;
    const line = lineAt(caret);
    const list = line.text.match(LIST_LINE);
    const quoteMatch = !list && line.text.match(QUOTE_LINE);
    const marker = list?.[0] ?? (quoteMatch ? quoteMatch[0] : "");
    if (!marker || caret - line.start < marker.length) return false;
    event.preventDefault();
    const body = line.text.slice(marker.length);
    if (!body.trim()) {
      if (list && list[1].length >= INDENT.length) {
        replaceRange(line.start, line.start + INDENT.length, "", caret - INDENT.length);
      } else {
        replaceRange(line.start, line.end, "", line.start);
      }
      renumberFrom(line.start);
      return true;
    }
    let next = marker;
    if (list) {
      const ordered = /^\d/.test(list[2]);
      const bullet = ordered ? Number.parseInt(list[2], 10) + 1 + list[2].slice(-1) : list[2];
      next = list[1] + bullet + list[3] + (list[4] ? "[ ] " : "");
    }
    replaceRange(caret, caret, "\n" + next);
    if (list && /^\d/.test(list[2])) renumberFrom(mdArea.selectionStart);
    return true;
  }

  function indentLines(event) {
    const { selectionStart: start, selectionEnd: end } = mdArea;
    const first = lineStart(start);
    const lastEnd = lineAt(Math.max(start, end - (end > start && mdArea.value[end - 1] === "\n" ? 1 : 0))).end;
    const block = mdArea.value.slice(first, lastEnd);
    const lines = block.split("\n");
    if (!lines.every((text) => LIST_LINE.test(text) || !text.trim())) return false;
    event.preventDefault();
    const outdent = event.shiftKey;
    let delta0 = 0;
    const changed = lines.map((text, index) => {
      if (!text.trim()) return text;
      if (!outdent) { if (index === 0) delta0 = INDENT.length; return INDENT + text; }
      const remove = text.startsWith(INDENT) ? INDENT.length : text.startsWith(" ") ? 1 : 0;
      if (index === 0) delta0 = -remove;
      return text.slice(remove);
    }).join("\n");
    if (changed === block) return true;
    const caretStart = Math.max(first, start + delta0);
    replaceRange(first, lastEnd, changed, caretStart, start === end ? caretStart : end + (changed.length - block.length));
    renumberFrom(first);
    return true;
  }

  function removeMarker(event) {
    const caret = mdArea.selectionStart;
    if (caret !== mdArea.selectionEnd) return false;
    const line = lineAt(caret);
    const match = line.text.match(LIST_LINE) ?? line.text.match(QUOTE_LINE);
    if (!match || caret - line.start !== match[0].length) return false;
    event.preventDefault();
    const indent = match[1] && LIST_LINE.test(line.text) ? match[1] : "";
    replaceRange(line.start + indent.length, caret, "", line.start + indent.length);
    renumberFrom(line.start);
    return true;
  }

  mdArea.addEventListener("input", () => { onAfterEdit(); onMenuUpdate(); });
  mdArea.addEventListener("keydown", onMenuKeydown);
  mdArea.addEventListener("keydown", (event) => {
    if (isSlashOpen() || event.isComposing || event.defaultPrevented) return;
    if (formatShortcut(event)) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === "Enter" && !event.shiftKey) continueBlock(event);
    else if (event.key === "Tab") indentLines(event);
    else if (event.key === "Backspace") removeMarker(event);
  });

  mdArea.addEventListener("paste", (event) => {
    const data = event.clipboardData;
    if (!data) return;
    const file = [...data.files].find((item) => item.type.startsWith("image/"));
    if (file) {
      event.preventDefault();
      readImage(file, (src, alt) => {
        const ref = "image-" + uid();
        doc.images[ref] = src;
        mdArea.focus({ preventScroll: true });
        mdInsertBlock(`![${alt.replace(/[[\]]/g, "")}](${ref})\n`);
      });
      return;
    }
    const text = data.getData("text/plain").trim();
    const { selectionStart: start, selectionEnd: end, value } = mdArea;
    if (start !== end && /^https?:\/\/\S+$/i.test(text) && !value.slice(start, end).includes("\n")) {
      event.preventDefault();
      const label = value.slice(start, end);
      replaceRange(start, end, `[${label}](${text})`, start + label.length + 3 + text.length + 1);
    }
  });

  mdArea.addEventListener("compositionstart", () => mdInput.classList.add("is-composing"));
  mdArea.addEventListener("compositionend", () => {
    mdInput.classList.remove("is-composing");
    onAfterEdit();
  });

  for (const type of ["keyup", "click", "select", "focus", "blur"]) {
    mdArea.addEventListener(type, highlightActiveLines);
  }
  for (const type of ["keyup", "click", "select", "focus", "input"]) {
    mdArea.addEventListener(type, onUpdatePressed);
  }
  mdArea.addEventListener("keyup", (event) => { if (event.key.startsWith("Arrow")) onMenuUpdate(); });
  new ResizeObserver(() => { if (isMarkdown()) growTextarea(); }).observe(page);

  return {
    lineStart,
    growTextarea,
    updateOverlay,
    resetOverlay,
    replaceRange,
    runTool,
    applySlash,
    currentHeading,
    states,
    caretBox,
  };
}
