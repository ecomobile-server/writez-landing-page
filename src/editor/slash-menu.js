/* "/" slash block-insertion menu for both Plain text and Markdown modes. */

import { escapeHtml } from "./markdown.js";
import { icon } from "./toolbar.js";

const BLOCKS = [
  { id: "h1", label: "Heading 1", hint: "#", words: "heading 1 h1 title big" },
  { id: "h2", label: "Heading 2", hint: "##", words: "heading 2 h2 section" },
  { id: "h3", label: "Heading 3", hint: "###", words: "heading 3 h3 subheading small" },
  { id: "list", label: "Bulleted list", hint: "-", words: "bulleted list bullet unordered" },
  { id: "numbered", label: "Numbered list", hint: "1.", words: "numbered list ordered" },
  { id: "quote", label: "Quote", hint: ">", words: "quote blockquote" },
  { id: "divider", label: "Divider", hint: "---", words: "divider line separator hr" },
  { id: "image", label: "Image", hint: "", words: "image picture photo" },
  { id: "section", label: "New chapter", hint: "", words: "new chapter section part page" },
];

export function createSlashMenu({ root, rich, mdArea, mdInput, isMarkdown, lineStart, onSelect }) {
  const menu = document.createElement("div");
  menu.className = "cz-menu";
  menu.id = "czSlashMenu";
  menu.hidden = true;
  menu.setAttribute("role", "listbox");
  menu.setAttribute("aria-label", "Insert block");
  root.append(menu);

  const slash = { open: false, items: [], active: 0, anchor: null, dismissedAt: -1 };

  function contextAtCaret() {
    if (isMarkdown()) {
      if (mdArea.selectionStart !== mdArea.selectionEnd) return null;
      const caret = mdArea.selectionStart;
      const match = mdArea.value.slice(lineStart(caret), caret).match(/(?:^|\s)\/([a-z]{0,20})$/i);
      if (!match) return null;
      return { start: caret - match[1].length - 1, end: caret, query: match[1] };
    }
    const selection = getSelection();
    if (!selection.isCollapsed || !selection.rangeCount) return null;
    const node = selection.anchorNode;
    if (node?.nodeType !== 3 || !rich.contains(node)) return null;
    const offset = selection.anchorOffset;
    const match = node.textContent.slice(0, offset).match(/(?:^|\s)\/([a-z]{0,20})$/i);
    if (!match) return null;
    return { node, start: offset - match[1].length - 1, end: offset, query: match[1] };
  }

  function caretRect(context) {
    if (!isMarkdown()) {
      const range = document.createRange();
      range.setStart(context.node, context.start);
      range.setEnd(context.node, context.end);
      return range.getBoundingClientRect();
    }
    const mirror = document.createElement("div");
    const style = getComputedStyle(mdArea);
    for (const prop of [
      "boxSizing", "width", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
      "borderTopWidth", "borderLeftWidth", "fontFamily", "fontSize", "fontWeight", "fontStyle",
      "lineHeight", "letterSpacing", "tabSize", "fontKerning", "fontVariantLigatures",
    ]) {
      mirror.style[prop] = style[prop];
    }
    Object.assign(mirror.style, {
      position: "absolute",
      top: "0",
      left: "0",
      visibility: "hidden",
      whiteSpace: "pre-wrap",
      overflowWrap: "break-word",
    });
    mirror.textContent = mdArea.value.slice(0, context.start);
    const marker = document.createElement("span");
    marker.textContent = "/";
    mirror.append(marker);
    mdInput.append(mirror);
    const rect = marker.getBoundingClientRect();
    mirror.remove();
    return rect;
  }

  function render() {
    menu.innerHTML = '<p class="cz-menu-label">Insert</p>' + (slash.items.length
      ? slash.items.map((item, index) =>
        `<button type="button" role="option" class="cz-menu-item" id="czSlash-${item.id}" data-block="${item.id}" aria-selected="${index === slash.active}" tabindex="-1">${icon(item.id)}<span>${item.label}</span>${item.hint && isMarkdown() ? `<kbd>${escapeHtml(item.hint)}</kbd>` : ""}</button>`,
      ).join("")
      : '<p class="cz-menu-empty">No matching block</p>');
    const active = slash.items[slash.active];
    const target = isMarkdown() ? mdArea : rich;
    if (active) target.setAttribute("aria-activedescendant", "czSlash-" + active.id);
    else target.removeAttribute("aria-activedescendant");
    menu.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }

  function open(context) {
    const query = context.query.toLowerCase();
    slash.items = BLOCKS.filter((item) => !query || item.words.split(" ").some((word) => word.startsWith(query)));
    if (!slash.open || slash.anchor?.start !== context.start) slash.active = 0;
    slash.active = Math.min(slash.active, Math.max(0, slash.items.length - 1));
    slash.anchor = context;
    slash.open = true;
    menu.hidden = false;
    const target = isMarkdown() ? mdArea : rich;
    target.setAttribute("aria-controls", menu.id);
    target.setAttribute("aria-expanded", "true");
    render();

    const caret = caretRect(context);
    const box = root.getBoundingClientRect();
    const width = menu.offsetWidth;
    const left = Math.min(Math.max(8, caret.left - box.left), box.width - width - 8);
    const below = caret.bottom - box.top + 8;
    const fitsBelow = caret.bottom + menu.offsetHeight + 16 < innerHeight;
    menu.style.left = left + "px";
    menu.style.top = (fitsBelow ? below : caret.top - box.top - menu.offsetHeight - 8) + "px";
  }

  function close() {
    if (!slash.open) return;
    slash.open = false;
    menu.hidden = true;
    for (const target of [rich, mdArea]) {
      target.removeAttribute("aria-activedescendant");
      target.setAttribute("aria-expanded", "false");
    }
  }

  function update() {
    const context = contextAtCaret();
    if (!context) { slash.dismissedAt = -1; close(); return; }
    if (context.start === slash.dismissedAt) return;
    open(context);
  }

  function choose(id) {
    const context = slash.anchor;
    close();
    if (!context) return;
    onSelect(id, context);
  }

  function handleKeydown(event) {
    if (!slash.open) return;
    const count = slash.items.length;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!count) return;
      event.preventDefault();
      slash.active = (slash.active + (event.key === "ArrowDown" ? 1 : count - 1)) % count;
      render();
    } else if ((event.key === "Enter" || event.key === "Tab") && count) {
      event.preventDefault();
      choose(slash.items[slash.active].id);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      slash.dismissedAt = slash.anchor.start;
      close();
    }
  }

  menu.addEventListener("mousedown", (event) => event.preventDefault());
  menu.addEventListener("click", (event) => {
    const item = event.target.closest("[data-block]");
    if (item) choose(item.dataset.block);
  });
  document.addEventListener("pointerdown", (event) => {
    if (slash.open && !menu.contains(event.target)) close();
  });

  return {
    isOpen: () => slash.open,
    update,
    close,
    handleKeydown,
    caretRect,
  };
}
