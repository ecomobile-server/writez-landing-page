/* Safe DOM-based HTML parsing and sanitization (prevents XSS / inline handler execution). */

const ALLOWED_TAGS = new Set([
  "P", "BR", "H1", "H2", "H3", "H4", "H5", "H6",
  "BLOCKQUOTE", "UL", "OL", "LI", "PRE", "CODE", "HR",
  "STRONG", "B", "EM", "I", "U", "S", "DEL", "STRIKE",
  "A", "IMG", "TABLE", "THEAD", "TBODY", "TR", "TH", "TD",
  "INPUT",
]);

const SAFE_IMAGE_DATA = /^data:image\/(?:png|jpe?g|gif|webp|avif);base64,[a-z0-9+/=\s]+$/i;
const SAFE_HTTP_URL = /^https?:\/\/\S+$/i;

export function isSafeImageUrl(src) {
  if (typeof src !== "string") return false;
  const trimmed = src.trim();
  return SAFE_HTTP_URL.test(trimmed) || SAFE_IMAGE_DATA.test(trimmed);
}

export function isSafeLinkUrl(href) {
  return typeof href === "string" && SAFE_HTTP_URL.test(href.trim());
}

/* Parses HTML in an inert document so detached <img onerror=...> never executes. */
export function parseInertHtml(html) {
  const doc = new DOMParser().parseFromString(String(html || ""), "text/html");
  return doc.body;
}

function sanitizeNode(node) {
  if (node.nodeType === Node.TEXT_NODE) {
    return document.createTextNode(node.textContent || "");
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return null;

  const tag = node.tagName;
  if (tag === "SCRIPT" || tag === "STYLE" || tag === "IFRAME" || tag === "OBJECT" || tag === "EMBED" || tag === "SVG") {
    return null;
  }

  if (!ALLOWED_TAGS.has(tag)) {
    const frag = document.createDocumentFragment();
    for (const child of [...node.childNodes]) {
      const cleanChild = sanitizeNode(child);
      if (cleanChild) frag.append(cleanChild);
    }
    return frag;
  }

  if (tag === "INPUT") {
    if (node.getAttribute("type")?.toLowerCase() !== "checkbox") return null;
    const input = document.createElement("input");
    input.type = "checkbox";
    if (node.hasAttribute("checked")) input.checked = true;
    input.disabled = true;
    if (node.hasAttribute("aria-label")) input.setAttribute("aria-label", node.getAttribute("aria-label"));
    return input;
  }

  const el = document.createElement(tag.toLowerCase());

  if (tag === "A") {
    const href = node.getAttribute("href") || "";
    if (!isSafeLinkUrl(href)) {
      const frag = document.createDocumentFragment();
      for (const child of [...node.childNodes]) {
        const cleanChild = sanitizeNode(child);
        if (cleanChild) frag.append(cleanChild);
      }
      return frag;
    }
    el.setAttribute("href", href.trim());
    el.setAttribute("rel", "noopener noreferrer");
  } else if (tag === "IMG") {
    const src = node.getAttribute("src") || "";
    if (!isSafeImageUrl(src)) return null;
    el.setAttribute("src", src.trim());
    el.setAttribute("alt", node.getAttribute("alt") || "");
    if (node.dataset.wzId && /^image-[a-z0-9-]+$/i.test(node.dataset.wzId)) {
      el.dataset.wzId = node.dataset.wzId;
    }
  } else if (tag === "OL" && node.hasAttribute("start")) {
    const start = Number.parseInt(node.getAttribute("start"), 10);
    if (Number.isFinite(start) && start > 0) el.setAttribute("start", String(start));
  } else if (tag === "TH" && node.getAttribute("scope") === "col") {
    el.setAttribute("scope", "col");
  }

  const align = node.dataset.align;
  if (align === "center" || align === "right") el.dataset.align = align;

  const indent = Number.parseInt(node.dataset.indent || "", 10);
  if (Number.isInteger(indent) && indent >= 1 && indent <= 6) {
    el.dataset.indent = String(indent);
  }

  for (const child of [...node.childNodes]) {
    const cleanChild = sanitizeNode(child);
    if (cleanChild) el.append(cleanChild);
  }
  return el;
}

export function sanitizeHtml(html) {
  const parsed = parseInertHtml(html);
  const out = document.createElement("div");
  for (const child of [...parsed.childNodes]) {
    const cleanChild = sanitizeNode(child);
    if (cleanChild) out.append(cleanChild);
  }
  return out.innerHTML;
}
