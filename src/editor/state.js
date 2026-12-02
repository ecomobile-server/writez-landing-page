/* Document state, sessionStorage persistence, and shared text/image helpers. */

import { isSafeImageUrl, parseInertHtml, sanitizeHtml } from "./sanitize.js";

export const STORE_KEY = "writez-composer-v1";
export const MAX_IMAGE_BYTES = 2.5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"]);

export const uid = () => Math.random().toString(36).slice(2, 10);
export const newSection = () => ({ id: uid(), title: "", html: "", md: "" });

export const toast = (message) =>
  document.dispatchEvent(new CustomEvent("writez:toast", { detail: message }));

function load() {
  const fallback = () => {
    const first = newSection();
    return { mode: "plain", current: first.id, sections: [first], images: {}, preview: null };
  };
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORE_KEY));
    if (!saved || !Array.isArray(saved.sections) || !saved.sections.length) return fallback();
    const sections = saved.sections
      .filter((s) => s && typeof s.id === "string")
      .map((s) => ({
        ...newSection(),
        id: s.id.slice(0, 32),
        title: typeof s.title === "string" ? s.title.slice(0, 120) : "",
        html: typeof s.html === "string" ? sanitizeHtml(s.html) : "",
        md: typeof s.md === "string" ? s.md : "",
      }));
    if (!sections.length) return fallback();
    const images = {};
    if (saved.images && typeof saved.images === "object") {
      for (const [key, value] of Object.entries(saved.images)) {
        if (/^image-[a-z0-9-]+$/i.test(key) && isSafeImageUrl(value)) images[key] = value;
      }
    }
    return {
      mode: saved.mode === "markdown" ? "markdown" : "plain",
      current: sections.some((s) => s.id === saved.current) ? saved.current : sections[0].id,
      sections,
      images,
      preview: typeof saved.preview === "boolean" ? saved.preview : null,
      sideCollapsed: saved.sideCollapsed === true,
    };
  } catch {
    return fallback();
  }
}

export const doc = load();

export function persist() {
  try {
    sessionStorage.setItem(STORE_KEY, JSON.stringify(doc));
  } catch {
    /* Storage full or blocked: the demo still works in memory. */
  }
}

export const isMarkdown = () => doc.mode === "markdown";
export const currentSection = () => doc.sections.find((s) => s.id === doc.current) ?? doc.sections[0];
export const chapterName = (section) => section.title.trim() || "Untitled chapter";

/* Text of a chapter with spaces around block tags so adjacent lines don't glue together. */
export function plainText(html) {
  const holder = parseInertHtml(html);
  holder.querySelectorAll("br, p, div, ul, ol, li, h1, h2, h3, h4, h5, h6, blockquote, pre, td, th, hr, img")
    .forEach((el) => {
      el.before(" ");
      el.after(" ");
    });
  return holder.textContent.replace(/\s+/g, " ").trim();
}

export function wordCount(html) {
  const text = plainText(html);
  return text ? text.split(/\s+/).length : 0;
}

export const wordLabel = (n) =>
  new Intl.NumberFormat("en").format(n) + (n === 1 ? " word" : " words");

export function readImage(file, done) {
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    toast("Pick a PNG, JPG, GIF, WebP, or AVIF image.");
    return;
  }
  if (file.size > MAX_IMAGE_BYTES) {
    toast("Pick an image under 2.5 MB for this preview.");
    return;
  }
  const reader = new FileReader();
  reader.addEventListener("load", () =>
    done(String(reader.result), file.name.replace(/\.[^.]+$/, "").slice(0, 80) || "image"),
  );
  reader.readAsDataURL(file);
}
