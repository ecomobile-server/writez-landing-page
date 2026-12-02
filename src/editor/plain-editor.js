/* Plain text (contenteditable) line model, selection preservation, undo/redo, and formatting. */

import { readImage } from "./state.js";

const BLOCK_TAG = /^(P|DIV|H[1-6]|BLOCKQUOTE|UL|OL|LI|PRE|HR|TABLE|FIGURE|SECTION|ARTICLE)$/;
const ATOMIC = new Set(["hr", "img", "pre", "table"]);
const HEADS = new Set(["list", "numbered", "quote"]);
const MAX_INDENT = 6;
const HISTORY_LIMIT = 60;

const BLOCK_IDS = {
  h1: "h1",
  heading: "h2",
  h2: "h2",
  subheading: "h3",
  h3: "h3",
  h4: "h4",
  h5: "h5",
  quote: "quote",
  list: "list",
  numbered: "numbered",
};

const SHORTCUTS = [
  [/^### $/, "h3"],
  [/^## $/, "h2"],
  [/^# $/, "h1"],
  [/^[-*+] $/, "list"],
  [/^1[.)] $/, "numbered"],
  [/^> $/, "quote"],
];

const hasContent = (nodes) => nodes.some((n) => (n.nodeType === 3 ? n.length > 0 : true));
const lineText = (line) => (line.nodes || []).map((n) => n.textContent).join("");

export function createPlainEditor({
  rich,
  main,
  isMarkdown,
  isSlashOpen,
  formatShortcut,
  onAfterEdit,
  onMenuUpdate,
  onMenuKeydown,
  onFocusEditor,
  onOpenLink,
  onPickImage,
  onAddSection,
}) {
  document.execCommand("defaultParagraphSeparator", false, "p");

  let pendingMarks = {};
  let pendingAt = null;
  const history = { undo: [], redo: [], lastKind: null, lastTime: 0 };

  /* ───────── Line model & selection ───────── */
  function readLines() {
    const lines = [];
    const add = (line) => { lines.push(line); return line; };
    const isBlank = (nodes) => nodes.every((n) => n.nodeType === 3 && !n.textContent.trim());

    const walkList = (list, depth) => {
      for (const child of [...list.children]) {
        if (child.tagName === "LI") walk(child, { type: list.tagName === "OL" ? "numbered" : "list", indent: depth });
        else if (/^(UL|OL)$/.test(child.tagName)) walkList(child, depth + 1);
      }
    };

    function walk(container, base) {
      const count = lines.length;
      let pending = [];
      const flush = () => {
        if (pending.length && !isBlank(pending)) {
          add({ type: base.type, indent: base.indent, align: base.align, nodes: pending, src: container });
        }
        pending = [];
      };
      for (const node of [...container.childNodes]) {
        if (node.nodeType === 1 && node.tagName === "IMG" && base.type === "p" && container.childNodes.length === 1) {
          add({ type: "img", indent: 0, node, src: container });
          continue;
        }
        if (node.nodeType !== 1 || !BLOCK_TAG.test(node.tagName)) {
          if (node.nodeType === 1 && node.tagName === "IMG" && container === rich) {
            flush();
            add({ type: "img", indent: 0, node, src: container });
            continue;
          }
          pending.push(node);
          continue;
        }
        flush();
        const tag = node.tagName;
        const indent = Number(node.dataset.indent) || base.indent;
        const align = node.dataset.align || base.align;
        if (tag === "UL" || tag === "OL") walkList(node, container.tagName === "LI" ? base.indent + 1 : 0);
        else if (tag === "HR" || tag === "PRE" || tag === "TABLE") add({ type: tag.toLowerCase(), indent: 0, node, src: container });
        else if (/^H[1-6]$/.test(tag)) walk(node, { type: tag.toLowerCase(), indent, align });
        else if (tag === "BLOCKQUOTE") walk(node, { type: "quote", indent });
        else if (tag === "LI") walk(node, { type: base.type === "numbered" ? "numbered" : "list", indent });
        else walk(node, { type: base.type, indent, align });
      }
      flush();
      if (lines.length === count && container !== rich) {
        add({ type: base.type, indent: base.indent, align: base.align, nodes: [], src: container });
      }
    }

    walk(rich, { type: "p", indent: 0 });
    if (!lines.length) add({ type: "p", indent: 0, nodes: [], src: rich });
    return lines;
  }

  function renderLines(lines) {
    const out = document.createDocumentFragment();
    let stack = [];
    for (const line of lines) {
      if (ATOMIC.has(line.type)) {
        stack = [];
        out.append(line.node);
        line.el = line.node;
        continue;
      }
      let el;
      if (line.type === "list" || line.type === "numbered") {
        const tag = line.type === "list" ? "UL" : "OL";
        while (stack.length && (stack.at(-1).indent > line.indent || (stack.at(-1).indent === line.indent && stack.at(-1).tag !== tag))) {
          stack.pop();
        }
        if (!stack.length || stack.at(-1).indent < line.indent) {
          const list = document.createElement(tag);
          if (!stack.length) out.append(list);
          else {
            let parent = stack.at(-1).list.lastElementChild;
            if (!parent) {
              parent = document.createElement("li");
              stack.at(-1).list.append(parent);
            }
            parent.append(list);
          }
          stack.push({ list, indent: line.indent, tag });
        }
        el = document.createElement("li");
        stack.at(-1).list.append(el);
      } else {
        stack = [];
        el = document.createElement(line.type === "quote" ? "blockquote" : line.type);
        if (line.indent > 0) el.dataset.indent = String(line.indent);
        if (line.align && line.align !== "left" && !HEADS.has(line.type)) el.dataset.align = line.align;
        out.append(el);
      }
      const nestedList = el.firstChild;
      line.nodes.forEach((node) => el.insertBefore(node, nestedList));
      if (!line.nodes.length || !hasContent(line.nodes)) el.insertBefore(document.createElement("br"), nestedList);
      line.el = el;
    }
    rich.replaceChildren(out);
  }

  function lineIndexOf(lines, node) {
    if (node === rich) return -1;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line.node && (line.node === node || line.node.contains(node))) return i;
      if (line.nodes?.some((n) => n === node || n.contains(node))) return i;
    }
    for (let i = 0; i < lines.length; i++) if (lines[i].src === node) return i;
    for (let i = 0; i < lines.length; i++) if (lines[i].src?.contains(node) && node.contains?.(lines[i].nodes?.[0] ?? null)) return i;
    return -1;
  }

  function offsetInLine(line, node, offset) {
    if (!line.nodes?.length) return 0;
    try {
      const range = document.createRange();
      range.setStartBefore(line.nodes[0]);
      range.setEnd(node, offset);
      return range.toString().length;
    } catch {
      return 0;
    }
  }

  function savePoint(lines, node, offset) {
    let index = lineIndexOf(lines, node);
    if (index < 0 && node === rich) {
      const child = rich.childNodes[Math.min(offset, rich.childNodes.length - 1)];
      index = child ? lineIndexOf(lines, child) : lines.length - 1;
      if (index < 0) index = lines.length - 1;
      return offset >= rich.childNodes.length ? { line: index, at: "end" } : { line: index, at: "start", chars: 0 };
    }
    if (index < 0) index = 0;
    const line = lines[index];
    if (node.nodeType === 3) return { line: index, node, offset, raw: [node, offset], chars: offsetInLine(line, node, offset) };
    return { line: index, raw: [node, offset], chars: offsetInLine(line, node, offset) };
  }

  function saveSelection(lines) {
    const selection = getSelection();
    if (!selection.rangeCount || !rich.contains(selection.anchorNode)) {
      return { start: { line: lines.length - 1, at: "end" }, end: { line: lines.length - 1, at: "end" }, collapsed: true };
    }
    const range = selection.getRangeAt(0);
    return {
      start: savePoint(lines, range.startContainer, range.startOffset),
      end: savePoint(lines, range.endContainer, range.endOffset),
      collapsed: range.collapsed,
    };
  }

  function pointAt(el, chars) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node;
    let last = null;
    while ((node = walker.nextNode())) {
      if (el.tagName === "LI" && node.parentElement.closest("li") !== el) continue;
      if (chars <= node.length) return [node, chars];
      chars -= node.length;
      last = node;
    }
    return last ? [last, last.length] : [el, 0];
  }

  function restorePoint(lines, point) {
    const line = lines[Math.max(0, Math.min(point.line, lines.length - 1))];
    if (point.node && rich.contains(point.node)) return [point.node, Math.min(point.offset, point.node.length)];
    const el = line.el;
    if (ATOMIC.has(line.type)) {
      const parent = el.parentNode;
      const index = [...parent.childNodes].indexOf(el);
      return [parent, point.at === "start" ? index : index + 1];
    }
    if (point.at === "end") return pointAt(el, Infinity);
    if (point.at === "start") return [el, 0];
    return pointAt(el, point.chars ?? 0);
  }

  function restoreSelection(lines, saved) {
    const [startNode, startOffset] = restorePoint(lines, saved.start);
    const [endNode, endOffset] = saved.collapsed ? [startNode, startOffset] : restorePoint(lines, saved.end);
    const range = document.createRange();
    range.setStart(startNode, startOffset);
    try { range.setEnd(endNode, endOffset); } catch { range.collapse(true); }
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }

  function selectedRange(lines, saved) {
    const from = saved.start.line;
    let to = saved.end.line;
    if (!saved.collapsed && to > from && saved.end.chars === 0) to--;
    return [from, to];
  }

  /* ───────── Undo / redo history ───────── */
  function pathOf(node) {
    const path = [];
    while (node && node !== rich) {
      path.unshift([...node.parentNode.childNodes].indexOf(node));
      node = node.parentNode;
    }
    return node === rich ? path : null;
  }

  function nodeAt(path) {
    let node = rich;
    for (const index of path) node = node?.childNodes[index];
    return node;
  }

  function historyState() {
    const selection = getSelection();
    let sel = null;
    if (selection.rangeCount && rich.contains(selection.anchorNode)) {
      const range = selection.getRangeAt(0);
      sel = {
        start: pathOf(range.startContainer),
        startOffset: range.startOffset,
        end: pathOf(range.endContainer),
        endOffset: range.endOffset,
      };
    }
    return { html: rich.innerHTML, sel };
  }

  function pushHistory(state, kind = "command") {
    const now = Date.now();
    if (kind === "typing" && history.lastKind === "typing" && now - history.lastTime < 1000) {
      history.lastTime = now;
      return;
    }
    if (history.undo.at(-1)?.html === state.html && kind === "typing") return;
    history.undo.push(state);
    if (history.undo.length > HISTORY_LIMIT) history.undo.shift();
    history.redo = [];
    history.lastKind = kind;
    history.lastTime = now;
  }

  function resetHistory() {
    history.undo = [];
    history.redo = [];
    history.lastKind = null;
  }

  const breakTyping = () => { history.lastKind = null; };

  function applyHistory(state) {
    const scrollTop = main.scrollTop;
    rich.innerHTML = state.html;
    main.scrollTop = scrollTop;
    if (state.sel) {
      try {
        const range = document.createRange();
        range.setStart(nodeAt(state.sel.start), state.sel.startOffset);
        range.setEnd(nodeAt(state.sel.end), state.sel.endOffset);
        getSelection().removeAllRanges();
        getSelection().addRange(range);
      } catch {
        onFocusEditor({ end: true });
      }
    }
    history.lastKind = null;
    onAfterEdit();
  }

  function undoPlain() {
    const state = history.undo.pop();
    if (!state) return;
    history.redo.push(historyState());
    applyHistory(state);
  }

  function redoPlain() {
    const state = history.redo.pop();
    if (!state) return;
    history.undo.push(historyState());
    applyHistory(state);
  }

  /* ───────── Block commands ───────── */
  function editLines(fn) {
    if (document.activeElement !== rich) rich.focus({ preventScroll: true });
    const before = historyState();
    const lines = readLines();
    const saved = saveSelection(lines);
    const [from, to] = selectedRange(lines, saved);
    const outcome = fn(lines, from, to, saved);
    if (outcome === false) return false;
    pushHistory(before);
    const scrollTop = main.scrollTop;
    renderLines(lines);
    restoreSelection(lines, outcome && outcome.start ? outcome : saved);
    main.scrollTop = scrollTop;
    onAfterEdit();
    return true;
  }

  function headingsToNormal() {
    return editLines((lines, from, to) => {
      const headings = lines.slice(from, to + 1).filter((line) => /^h[1-6]$/.test(line.type));
      if (!headings.length) return false;
      headings.forEach((line) => { line.type = "p"; });
    });
  }

  function alignLines(value) {
    return editLines((lines, from, to) => {
      let changed = false;
      lines.slice(from, to + 1).forEach((line) => {
        if (line.type === "img") {
          if (value === "left") delete line.node.dataset.align;
          else line.node.dataset.align = value;
          changed = true;
          return;
        }
        if (ATOMIC.has(line.type)) return;
        if (value !== "left" && HEADS.has(line.type)) line.type = "p";
        line.align = value === "left" ? undefined : value;
        changed = true;
      });
      return changed;
    });
  }

  function toggleLines(type, { force = false } = {}) {
    return editLines((lines, from, to) => {
      const targets = lines.slice(from, to + 1).filter((line) => !ATOMIC.has(line.type));
      if (!targets.length) return false;
      const all = targets.every((line) => line.type === type);
      if (all && force) return false;
      targets.forEach((line) => { line.type = all ? "p" : type; });
    });
  }

  function indentPlainLines(outdent) {
    return editLines((lines, from, to) => {
      let changed = false;
      lines.slice(from, to + 1).forEach((line) => {
        if (ATOMIC.has(line.type)) return;
        const next = Math.max(0, Math.min(MAX_INDENT, line.indent + (outdent ? -1 : 1)));
        if (next !== line.indent) { line.indent = next; changed = true; }
      });
      return changed;
    });
  }

  function restorePointRaw(line, point) {
    if (!line.nodes.length) return [line.src, 0];
    if (point.at === "end") {
      const last = line.nodes.at(-1);
      return [last.parentNode, [...last.parentNode.childNodes].indexOf(last) + 1];
    }
    const first = line.nodes[0];
    return [first.parentNode, [...first.parentNode.childNodes].indexOf(first)];
  }

  function splitLine() {
    const selection = getSelection();
    if (!selection.isCollapsed) {
      pushHistory(historyState());
      document.execCommand("delete");
    }
    return editLines((lines, from, _to, saved) => {
      const line = lines[from];
      if (ATOMIC.has(line.type)) {
        lines.splice(from + 1, 0, { type: "p", indent: 0, nodes: [] });
        return { start: { line: from + 1, at: "start" }, end: { line: from + 1, at: "start" }, collapsed: true };
      }
      const hasImage = line.nodes.some((n) => n.nodeName === "IMG" || n.querySelector?.("img"));
      if (!lineText(line).trim() && !hasImage && (line.indent > 0 || line.type !== "p")) {
        if (line.indent > 0) line.indent--;
        else line.type = "p";
        return { start: { line: from, at: "start" }, end: { line: from, at: "start" }, collapsed: true };
      }
      const range = document.createRange();
      const point = saved.start.raw ?? restorePointRaw(line, saved.start);
      range.setStart(point[0], point[1]);
      if (line.nodes.length) range.setEndAfter(line.nodes.at(-1));
      else range.collapse(true);
      const tail = range.extractContents();
      line.nodes = line.nodes.filter((n) =>
        n.isConnected && (n.nodeType === 3 ? n.length > 0 : n.nodeName === "BR" || n.textContent !== "" || n.querySelector?.("img, br, input")),
      );
      const tailNodes = [...tail.childNodes].filter((n) =>
        n.nodeType === 3 ? n.length > 0 : n.textContent !== "" || /^(BR|IMG|INPUT)$/.test(n.nodeName) || n.querySelector?.("img, input, br"),
      );
      const nextType = /^h[1-6]$/.test(line.type) ? "p" : line.type;
      lines.splice(from + 1, 0, {
        type: nextType,
        indent: line.indent,
        align: /^h[1-6]$/.test(line.type) ? undefined : line.align,
        nodes: tailNodes,
      });
      return { start: { line: from + 1, at: "start" }, end: { line: from + 1, at: "start" }, collapsed: true };
    });
  }

  function clearLineStart() {
    const selection = getSelection();
    if (!selection.isCollapsed) return false;
    const lines = readLines();
    const saved = saveSelection(lines);
    const line = lines[saved.start.line];
    if (!line || ATOMIC.has(line.type)) return false;
    if (saved.start.at !== "start" && saved.start.chars !== 0) return false;
    const empty = !lineText(line).trim();
    if (!(line.indent > 0 || HEADS.has(line.type) || (empty && line.type !== "p"))) return false;
    return editLines((fresh, from) => {
      const target = fresh[from];
      if (target.indent > 0) target.indent--;
      else target.type = "p";
      return { start: { line: from, at: "start" }, end: { line: from, at: "start" }, collapsed: true };
    });
  }

  function normalizeRich() {
    const spans = rich.querySelectorAll("span[style], font");
    const stray = [...rich.childNodes].some(
      (n) => (n.nodeType === 3 && n.textContent.trim()) || (n.nodeType === 1 && !BLOCK_TAG.test(n.tagName) && n.tagName !== "IMG" && n.tagName !== "BR"),
    );
    const empty = !rich.textContent.trim() && !rich.querySelector("img, hr, input");
    if (empty) {
      const only = rich.children.length === 1 ? rich.firstElementChild : null;
      if (only && only.tagName === "P" && !only.dataset.indent && only.children.length <= 1) return;
      if (!rich.childNodes.length) return;
      rich.innerHTML = "<p><br></p>";
      const range = document.createRange();
      range.setStart(rich.firstChild, 0);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      return;
    }
    if (!spans.length && !stray) return;
    const lines = readLines();
    const saved = saveSelection(lines);
    spans.forEach((span) => span.replaceWith(...span.childNodes));
    const scrollTop = main.scrollTop;
    if (stray) renderLines(lines);
    else lines.forEach((line) => { line.el = line.node ?? line.src; });
    main.scrollTop = scrollTop;
    if (document.activeElement === rich) restoreSelection(lines, saved);
  }

  function trimSelection() {
    const selection = getSelection();
    if (!selection.rangeCount || selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    const text = range.toString();
    const lead = text.length - text.replace(/^[ \t\u00a0]+/, "").length;
    const trail = text.length - text.replace(/[ \t\u00a0]+$/, "").length;
    if ((!lead && !trail) || lead + trail >= text.length) return;
    const walker = document.createTreeWalker(
      range.commonAncestorContainer.nodeType === 3 ? range.commonAncestorContainer.parentNode : range.commonAncestorContainer,
      NodeFilter.SHOW_TEXT,
    );
    const texts = [];
    let node;
    while ((node = walker.nextNode())) if (range.intersectsNode(node)) texts.push(node);
    const startIn = (n) => (n === range.startContainer ? range.startOffset : 0);
    const endIn = (n) => (n === range.endContainer ? range.endOffset : n.length);
    let skip = lead;
    for (const n of texts) {
      const available = endIn(n) - startIn(n);
      if (skip < available || (skip === available && skip === 0)) { range.setStart(n, startIn(n) + skip); break; }
      skip -= available;
    }
    skip = trail;
    for (const n of [...texts].reverse()) {
      const available = endIn(n) - startIn(n);
      if (skip < available) { range.setEnd(n, endIn(n) - skip); break; }
      skip -= available;
    }
    selection.removeAllRanges();
    selection.addRange(range);
  }

  function insertAtomic(node) {
    return editLines((lines, _from, to) => {
      const line = lines[to];
      let at = to + 1;
      if (!ATOMIC.has(line.type) && !lineText(line).trim() && !line.nodes.some((n) => n.nodeName === "IMG")) {
        lines.splice(to, 1, { type: node.tagName.toLowerCase(), indent: 0, node });
        at = to + 1;
        if (!lines[at] || ATOMIC.has(lines[at].type)) lines.splice(at, 0, { type: "p", indent: 0, nodes: [] });
      } else {
        lines.splice(at, 0, { type: node.tagName.toLowerCase(), indent: 0, node }, { type: "p", indent: 0, nodes: [] });
        at += 1;
      }
      return { start: { line: at, at: "start" }, end: { line: at, at: "start" }, collapsed: true };
    });
  }

  function runTool(id, { force = false } = {}) {
    if (document.activeElement !== rich) rich.focus();
    if (id === "bold" || id === "italic" || id === "underline") {
      pushHistory(historyState());
      trimSelection();
      document.execCommand(id);
      const selection = getSelection();
      if (selection.isCollapsed) {
        pendingMarks = {
          ...(pendingAt === selection.anchorNode + ":" + selection.anchorOffset ? pendingMarks : {}),
          [id]: document.queryCommandState(id),
        };
        pendingAt = selection.anchorNode + ":" + selection.anchorOffset;
      } else {
        pendingMarks = {};
      }
    } else if (id === "normal") headingsToNormal();
    else if (id === "alignLeft" || id === "alignCenter" || id === "alignRight") alignLines(id.slice(5).toLowerCase());
    else if (BLOCK_IDS[id]) toggleLines(BLOCK_IDS[id], { force });
    else if (id === "divider") insertAtomic(document.createElement("hr"));
    else if (id === "link") onOpenLink();
    else if (id === "image") onPickImage((src, alt) => insertAtomic(Object.assign(document.createElement("img"), { src, alt })));
    onAfterEdit();
  }

  function applyLink({ target, savedRange, url, label, escapeHtml }) {
    rich.focus({ preventScroll: true });
    if (target && rich.contains(target)) {
      pushHistory(historyState());
      target.setAttribute("href", url);
      target.textContent = label;
      const after = document.createRange();
      after.setStartAfter(target);
      getSelection().removeAllRanges();
      getSelection().addRange(after);
      onAfterEdit();
      return;
    }
    const selection = getSelection();
    selection.removeAllRanges();
    if (savedRange) selection.addRange(savedRange);
    pushHistory(historyState());
    document.execCommand("insertHTML", false, `<a href="${escapeHtml(url)}" rel="noopener noreferrer">${escapeHtml(label)}</a>`);
    onAfterEdit();
  }

  function applySlash(id, context) {
    const range = document.createRange();
    range.setStart(context.node, context.start);
    range.setEnd(context.node, context.end);
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    pushHistory(historyState());
    document.execCommand("delete");
    if (id === "section") { onAfterEdit(); onAddSection(); return; }
    runTool(id, { force: true });
  }

  /* ───────── Caret inspection ───────── */
  function currentHeading() {
    const node = getSelection().anchorNode;
    const element = node?.nodeType === 3 ? node.parentElement : node;
    const heading = element?.closest?.("h1, h2, h3, h4, h5, h6");
    return heading && rich.contains(heading) ? heading.tagName.toLowerCase() : "normal";
  }

  function currentAlign() {
    const selection = getSelection();
    let node = selection.anchorNode;
    if (node === rich) node = rich.childNodes[selection.anchorOffset] ?? rich.lastChild;
    const element = node?.nodeType === 3 ? node.parentElement : node;
    const line = element?.closest?.("[data-align]");
    const value = line && rich.contains(line) ? line.dataset.align : "left";
    return "align" + value[0].toUpperCase() + value.slice(1);
  }

  function states() {
    const selection = getSelection();
    if (!rich.contains(selection.anchorNode)) return null;
    const anchor = selection.anchorNode;
    const element = anchor?.nodeType === 3 ? anchor.parentElement : anchor;
    const inRich = (selector) => {
      const found = element?.closest(selector);
      return found && rich.contains(found) ? found : null;
    };
    const where = selection.anchorNode + ":" + selection.anchorOffset;
    if (pendingAt !== where) { pendingMarks = {}; pendingAt = where; }
    const item = inRich("li");
    const mark = (id, tags) =>
      id in pendingMarks
        ? pendingMarks[id]
        : Boolean(inRich(tags)) || (document.queryCommandState(id) && !(id === "bold" && inRich("h1, h2, h3, h4, h5, h6")) && !(id === "italic" && inRich("blockquote")));
    return {
      bold: mark("bold", "b, strong"),
      italic: mark("italic", "i, em"),
      underline: mark("underline", "u"),
      list: item?.parentElement.tagName === "UL",
      numbered: item?.parentElement.tagName === "OL",
      heading: Boolean(inRich("h1, h2, h3, h4, h5, h6")),
      quote: Boolean(inRich("blockquote")),
      align: currentAlign() !== "alignLeft",
    };
  }

  function caretBox() {
    const selection = getSelection();
    if (!selection.rangeCount || !rich.contains(selection.focusNode)) return null;
    const range = document.createRange();
    range.setStart(selection.focusNode, selection.focusOffset);
    range.collapse(true);
    const rect = range.getClientRects()[0];
    if (rect && rect.height) return rect;
    const element = selection.focusNode.nodeType === 1 ? selection.focusNode : selection.focusNode.parentElement;
    return element?.getBoundingClientRect() ?? null;
  }

  /* ───────── Typing shortcuts & DOM events ───────── */
  function caretBlock() {
    const selection = getSelection();
    if (!selection.rangeCount || !selection.isCollapsed || !rich.contains(selection.anchorNode)) return null;
    let node = selection.anchorNode;
    while (node && node !== rich && !(node.nodeType === 1 && /^(P|DIV|H[1-6]|BLOCKQUOTE|LI)$/.test(node.tagName))) {
      node = node.parentNode;
    }
    if (!node || node === rich) return null;
    const before = document.createRange();
    before.selectNodeContents(node);
    before.setEnd(selection.anchorNode, selection.anchorOffset);
    return { node, before: before.toString(), atStart: before.toString() === "" };
  }

  function selectBlockStart(block, length) {
    const range = document.createRange();
    range.selectNodeContents(block.node);
    const walker = document.createTreeWalker(block.node, NodeFilter.SHOW_TEXT);
    let remaining = length;
    let text;
    while (remaining > 0 && (text = walker.nextNode())) {
      const take = Math.min(remaining, text.length);
      range.setEnd(text, take);
      remaining -= take;
    }
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }

  rich.addEventListener("beforeinput", (event) => {
    if (event.inputType === "historyUndo") { event.preventDefault(); undoPlain(); return; }
    if (event.inputType === "historyRedo") { event.preventDefault(); redoPlain(); return; }
    const typing = /^(insertText|insertCompositionText|deleteContentBackward|deleteContentForward)$/.test(event.inputType);
    pushHistory(historyState(), typing ? "typing" : "command");
  });

  rich.addEventListener("input", (event) => {
    if (!event.isComposing) normalizeRich();
    onAfterEdit();
    onMenuUpdate();
    if (event.inputType === "insertText" && /[ \u00a0]$/.test(event.data || "") && !isSlashOpen()) {
      const block = caretBlock();
      if (block && block.node.tagName !== "LI" && !block.node.closest("li")) {
        const typed = block.before.replace(/\u00a0/g, " ");
        const shortcut = SHORTCUTS.find(([pattern]) => pattern.test(typed));
        if (shortcut) {
          selectBlockStart(block, block.before.length);
          document.execCommand("delete");
          toggleLines(shortcut[1], { force: true });
        }
      }
    }
  });

  rich.addEventListener("keydown", onMenuKeydown);
  rich.addEventListener("keydown", (event) => {
    if (isSlashOpen() || event.isComposing || event.defaultPrevented) return;
    const mod = event.metaKey || event.ctrlKey;
    if (mod && !event.altKey && event.key.toLowerCase() === "z") {
      event.preventDefault();
      if (event.shiftKey) redoPlain();
      else undoPlain();
      return;
    }
    if (mod && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "y") {
      event.preventDefault();
      redoPlain();
      return;
    }
    if (formatShortcut(event)) return;
    if (mod || event.altKey) return;

    if (event.key === "Enter" && !event.shiftKey) {
      const block = caretBlock();
      if (block && /^(-{3,}|\*{3,})$/.test(block.node.textContent.trim()) && block.node.tagName !== "LI") {
        event.preventDefault();
        pushHistory(historyState());
        selectBlockStart(block, block.node.textContent.length);
        document.execCommand("delete");
        insertAtomic(document.createElement("hr"));
        return;
      }
      event.preventDefault();
      splitLine();
    } else if (event.key === "Tab") {
      event.preventDefault();
      indentPlainLines(event.shiftKey);
    } else if (event.key === "Backspace") {
      if (clearLineStart()) event.preventDefault();
    } else if (/^(Arrow|Home|End|Page)/.test(event.key)) {
      breakTyping();
    }
  });

  rich.addEventListener("keyup", (event) => { if (event.key.startsWith("Arrow")) onMenuUpdate(); });
  rich.addEventListener("focus", () => {
    if (rich.innerHTML.trim() && rich.innerHTML !== "<br>") return;
    rich.innerHTML = "<p><br></p>";
    const range = document.createRange();
    range.setStart(rich.firstChild, 0);
    range.collapse(true);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  });
  rich.addEventListener("blur", () => { if (rich.classList.contains("is-empty")) rich.innerHTML = ""; });
  rich.addEventListener("mousedown", breakTyping);

  rich.addEventListener("paste", (event) => {
    event.preventDefault();
    const data = event.clipboardData;
    if (!data) return;
    const file = [...data.files].find((item) => item.type.startsWith("image/"));
    if (file) {
      const selection = getSelection();
      const saved = selection.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
      readImage(file, (src, alt) => {
        rich.focus({ preventScroll: true });
        if (saved) { selection.removeAllRanges(); selection.addRange(saved); }
        insertAtomic(Object.assign(document.createElement("img"), { src, alt }));
      });
      return;
    }
    const text = data.getData("text/plain");
    const selection = getSelection();
    pushHistory(historyState());
    if (!selection.isCollapsed && /^https?:\/\/\S+$/i.test(text.trim()) && !selection.toString().includes("\n")) {
      document.execCommand("createLink", false, text.trim());
      rich.querySelectorAll("a:not([rel])").forEach((link) => link.setAttribute("rel", "noopener noreferrer"));
    } else {
      document.execCommand("insertText", false, text);
    }
    onAfterEdit();
  });

  rich.addEventListener("click", (event) => {
    const image = event.target.closest("img");
    rich.querySelectorAll("img.is-selected").forEach((img) => { if (img !== image) img.classList.remove("is-selected"); });
    if (!image || !rich.contains(image)) return;
    image.classList.add("is-selected");
    const range = document.createRange();
    range.selectNode(image);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    onAfterEdit({ refreshOnly: false });
  });

  document.addEventListener("selectionchange", () => {
    if (isMarkdown()) return;
    const selection = getSelection();
    const picked = selection.rangeCount && !selection.isCollapsed && selection.toString() === ""
      ? selection.getRangeAt(0).cloneContents().querySelector?.("img")
      : null;
    if (!picked) rich.querySelectorAll("img.is-selected").forEach((img) => img.classList.remove("is-selected"));
  });

  return {
    resetHistory,
    runTool,
    applyLink,
    applySlash,
    currentHeading,
    currentAlign,
    states,
    caretBox,
  };
}
