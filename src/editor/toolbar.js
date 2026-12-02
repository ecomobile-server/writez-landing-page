/* Icons, keyboard shortcut registry, floating toolbar, and heading/align menus. */

import { wordLabel } from "./state.js";

export const ICONS = {
  bold: '<path d="M7 5h6a3.5 3.5 0 0 1 0 7H7z"/><path d="M7 12h7a3.5 3.5 0 0 1 0 7H7z"/>',
  italic: '<path d="M10 5h8M6 19h8M14 5l-4 14"/>',
  underline: '<path d="M7 4v7a5 5 0 0 0 10 0V4"/><path d="M5 20h14"/>',
  heading: '<path d="M6 5v14M16 5v14M6 12h10"/><path d="M19 13.5l2-1.5v7"/>',
  subheading: '<path d="M5 6v12M13 6v12M5 12h8"/><path d="M17 11h3l-2 3a2 2 0 1 1-1.6 3.2"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r=".8"/><circle cx="4.5" cy="12" r=".8"/><circle cx="4.5" cy="18" r=".8"/>',
  numbered: '<path d="M10 6h10M10 12h10M10 18h10"/><path d="M4 5l1.5-1v5M3.5 13.5a1.4 1.4 0 0 1 2.6.7c0 1-2.6 1.8-2.6 2.8h2.6"/>',
  quote: '<path d="M7 7c-2 1-3 3-3 6v4h5v-5H6"/><path d="M17 7c-2 1-3 3-3 6v4h5v-5h-3"/>',
  divider: '<path d="M4 12h16"/><path d="M8 7h8M8 17h8" opacity=".45"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.1 0l3-3a5 5 0 0 0-7.1-7.1l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.1 0l-3 3a5 5 0 0 0 7.1 7.1l1.7-1.7"/>',
  image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="10" r="1.6"/><path d="m4 18 5.5-5 4 3.5 2.5-2 4 3.5"/>',
  section: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M12.5 11v6M9.5 14h6"/>',
  h1: '<path d="M4 6v12M12 6v12M4 12h8"/><path d="M17 10l2.5-1.5V18"/>',
  h2: '<path d="M4 6v12M12 6v12M4 12h8"/><path d="M16 10.5a2 2 0 1 1 3.6 1.4L16 17.5h4.5"/>',
  h3: '<path d="M4 6v12M12 6v12M4 12h8"/><path d="M16 9h4l-2.3 3a2.3 2.3 0 1 1-1.9 3.7"/>',
  align: '<path d="M4 6h16M4 10h10M4 14h16M4 18h10"/>',
  alignLeft: '<path d="M4 6h16M4 10h10M4 14h16M4 18h10"/>',
  alignCenter: '<path d="M4 6h16M7 10h10M4 14h16M7 18h10"/>',
  alignRight: '<path d="M4 6h16M10 10h10M4 14h16M10 18h10"/>',
};

export const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

const TOOLS = {
  plain: ["bold", "italic", "underline", "|", "heading", "list", "numbered", "quote", "align", "|", "link", "image"],
  markdown: ["bold", "italic", "underline", "|", "heading", "list", "numbered", "quote", "|", "link", "image"],
};

const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const keys = (combo) =>
  IS_MAC
    ? combo.replace("Mod+", "⌘").replace("Alt+", "⌥").replace("Shift+", "⇧")
    : combo.replace("Mod+", "Ctrl+");

const SHORTCUTS_BY_TOOL = {
  bold: { mod: true, key: "b", label: "Mod+B" },
  italic: { mod: true, key: "i", label: "Mod+I" },
  underline: { mod: true, key: "u", label: "Mod+U" },
  link: { mod: true, key: "k", label: "Mod+K" },
  h1: { mod: true, alt: true, code: "Digit1", label: "Mod+Alt+1" },
  heading: { mod: true, alt: true, code: "Digit2", label: "Mod+Alt+2" },
  subheading: { mod: true, alt: true, code: "Digit3", label: "Mod+Alt+3" },
  numbered: { mod: true, shift: true, code: "Digit7", label: "Mod+Shift+7" },
  list: { mod: true, shift: true, code: "Digit8", label: "Mod+Shift+8" },
  quote: { mod: true, shift: true, code: "Digit9", label: "Mod+Shift+9" },
  normal: { mod: true, alt: true, code: "Digit0", label: "Mod+Alt+0" },
  alignLeft: { mod: true, shift: true, key: "l", label: "Mod+Shift+L" },
  alignCenter: { mod: true, shift: true, key: "e", label: "Mod+Shift+E" },
  alignRight: { mod: true, shift: true, key: "r", label: "Mod+Shift+R" },
};

const TOOL_NAMES = {
  bold: "Bold",
  italic: "Italic",
  underline: "Underline",
  heading: "Heading",
  list: "Bulleted list",
  numbered: "Numbered list",
  quote: "Quote",
  align: "Align",
  link: "Link",
  image: "Image",
};

const TOOL_LABELS = Object.fromEntries(
  Object.entries(TOOL_NAMES).map(([id, name]) => [
    id,
    SHORTCUTS_BY_TOOL[id] ? `${name} (${keys(SHORTCUTS_BY_TOOL[id].label)})` : name,
  ]),
);

const TOGGLES = new Set(["bold", "italic", "underline", "heading", "list", "numbered", "quote", "align"]);

function shortcutTool(event) {
  if (!(event.metaKey || event.ctrlKey)) return null;
  for (const [id, combo] of Object.entries(SHORTCUTS_BY_TOOL)) {
    if (Boolean(combo.alt) !== event.altKey || Boolean(combo.shift) !== event.shiftKey) continue;
    if (combo.key ? event.key.toLowerCase() === combo.key : event.code === combo.code) return id;
  }
  return null;
}

export function createToolbar({ toolbar, getMode, isMarkdown, isSlashOpen, onRunTool, getCurrentHeading, getCurrentAlign }) {
  const menus = {};
  let menuTimer = null;

  const MENUS = {
    heading: [
      ["normal", "<span>T</span>Normal text", "Mod+Alt+0"],
      ...[1, 2, 3, 4, 5].map((n) => [`h${n}`, `<span>H${n}</span>Heading ${n}`, "#".repeat(n)]),
    ],
    align: [
      ["alignLeft", `${icon("alignLeft")}Align left`, "Mod+Shift+L"],
      ["alignCenter", `${icon("alignCenter")}Align center`, "Mod+Shift+E"],
      ["alignRight", `${icon("alignRight")}Align right`, "Mod+Shift+R"],
    ],
  };

  function hideMenus() {
    menuTimer = setTimeout(() => Object.values(menus).forEach((menu) => { menu.hidden = true; }), 180);
  }

  function showMenu(name, button) {
    clearTimeout(menuTimer);
    Object.entries(menus).forEach(([other, menu]) => { if (other !== name) menu.hidden = true; });
    const menu = menus[name];
    const current = name === "heading" ? getCurrentHeading() : getCurrentAlign();
    menu.querySelectorAll("[data-tool]").forEach((option) => {
      const on = option.dataset.tool === current;
      option.setAttribute("aria-checked", String(on));
      option.classList.toggle("is-current", on);
    });
    const dock = toolbar.parentElement.getBoundingClientRect();
    const rect = button.getBoundingClientRect();
    menu.hidden = false;
    menu.style.left =
      Math.max(8, Math.min(dock.width - menu.offsetWidth - 8, rect.left - dock.left + rect.width / 2 - menu.offsetWidth / 2)) + "px";
  }

  for (const [name, items] of Object.entries(MENUS)) {
    const menu = document.createElement("div");
    menu.className = "cz-heading-menu cz-tool-menu";
    menu.setAttribute("role", "menu");
    menu.hidden = true;
    menu.innerHTML = items.map(([id, label, hint]) =>
      `<button type="button" role="menuitemradio" aria-checked="false" data-tool="${id}" class="cz-heading-opt cz-opt-${id}">${label}<kbd>${hint.startsWith("Mod") ? keys(hint) : hint}</kbd></button>`,
    ).join("");
    menu.addEventListener("mouseenter", () => clearTimeout(menuTimer));
    menu.addEventListener("mouseleave", hideMenus);
    menu.addEventListener("mousedown", (event) => event.preventDefault());
    menu.addEventListener("click", (event) => {
      const option = event.target.closest("[data-tool]");
      if (!option) return;
      menu.hidden = true;
      onRunTool(option.dataset.tool);
    });
    toolbar.parentElement.append(menu);
    menus[name] = menu;
  }

  function build() {
    toolbar.innerHTML = TOOLS[getMode()].map((id) =>
      id === "|"
        ? '<span class="cz-tool-sep" aria-hidden="true"></span>'
        : `<button type="button" class="cz-tool" data-tool="${id}" aria-label="${TOOL_LABELS[id]}" title="${TOOL_LABELS[id]}"${TOGGLES.has(id) ? ' aria-pressed="false"' : ""}>${icon(id)}</button>`,
    ).join("") + '<span class="cz-tool-sep" aria-hidden="true"></span><span class="cz-count" aria-live="off">0 words</span>';
  }

  const menuButton = (event) => event.target.closest('[data-tool="heading"], [data-tool="align"]');

  toolbar.addEventListener("mousedown", (event) => {
    if (event.target.closest(".cz-tool")) event.preventDefault();
  });
  toolbar.addEventListener("mouseover", (event) => { const b = menuButton(event); if (b) showMenu(b.dataset.tool, b); });
  toolbar.addEventListener("focusin", (event) => { const b = menuButton(event); if (b) showMenu(b.dataset.tool, b); });
  toolbar.addEventListener("mouseout", (event) => { if (menuButton(event)) hideMenus(); });

  toolbar.addEventListener("click", (event) => {
    const button = event.target.closest(".cz-tool");
    if (!button) return;
    if (menus[button.dataset.tool]) {
      const menu = menus[button.dataset.tool];
      if (menu.hidden) showMenu(button.dataset.tool, button);
      else menu.hidden = true;
      return;
    }
    onRunTool(button.dataset.tool);
  });

  toolbar.addEventListener("keydown", (event) => {
    if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
    const buttons = [...toolbar.querySelectorAll(".cz-tool")];
    const index = buttons.indexOf(document.activeElement);
    if (index < 0) return;
    event.preventDefault();
    buttons[(index + (event.key === "ArrowRight" ? 1 : buttons.length - 1)) % buttons.length].focus();
  });

  function syncToolbarFade() {
    toolbar.classList.toggle("has-more", toolbar.scrollLeft + toolbar.clientWidth < toolbar.scrollWidth - 2);
  }
  toolbar.addEventListener("scroll", syncToolbarFade, { passive: true });
  new ResizeObserver(syncToolbarFade).observe(toolbar);

  function setPressed(states) {
    toolbar.querySelectorAll("[aria-pressed]").forEach((button) => {
      button.setAttribute("aria-pressed", String(Boolean(states[button.dataset.tool])));
    });
  }

  function setWordCount(words) {
    const counter = toolbar.querySelector(".cz-count");
    if (counter) counter.textContent = wordLabel(words);
  }

  function formatShortcut(event) {
    if (isSlashOpen() || event.isComposing) return false;
    const id = shortcutTool(event);
    if (!id) return false;
    if (isMarkdown() && id.startsWith("align")) return false;
    event.preventDefault();
    onRunTool(id);
    return true;
  }

  return { build, setPressed, setWordCount, formatShortcut };
}
