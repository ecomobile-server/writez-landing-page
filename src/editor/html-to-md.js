/* Converts Plain text DOM HTML back to clean HTML and Markdown. */

import { isSafeImageUrl, parseInertHtml, sanitizeHtml } from "./sanitize.js";
import { doc, uid } from "./state.js";

/* Chrome sometimes nests a list or quote inside a <p> after a format command;
   unwrap those so the saved chapter (and its Markdown export) stays clean. */
export function cleanHtml(html) {
  const holder = parseInertHtml(sanitizeHtml(html));
  holder.querySelectorAll("p").forEach((paragraph) => {
    if (!paragraph.querySelector(":scope > :is(ul, ol, blockquote, h1, h2, h3, hr, p)")) return;
    paragraph.replaceWith(...paragraph.childNodes);
  });
  holder.querySelectorAll(".is-selected").forEach((el) => {
    el.classList.remove("is-selected");
    if (!el.classList.length) el.removeAttribute("class");
  });
  return holder.innerHTML;
}

export function htmlToMd(html) {
  const holder = parseInertHtml(sanitizeHtml(html));

  const inline = (node) => {
    if (node.nodeType === 3) return node.textContent.replace(/\s+/g, " ");
    if (node.nodeType !== 1) return "";
    const tag = node.tagName.toLowerCase();
    const inner = [...node.childNodes].map(inline).join("");
    const wrap = (mark) => (inner.trim() ? mark + inner.trim() + mark : inner);
    if (tag === "b" || tag === "strong") return wrap("**");
    if (tag === "i" || tag === "em") return wrap("*");
    if (tag === "s" || tag === "del" || tag === "strike") return wrap("~~");
    if (tag === "u") return inner.trim() ? "<u>" + inner.trim() + "</u>" : inner;
    if (tag === "code") return "`" + node.textContent + "`";
    if (tag === "a" && /^https?:\/\//i.test(node.getAttribute("href") || "")) {
      return "[" + inner + "](" + node.getAttribute("href") + ")";
    }
    if (tag === "br") return "\n";
    if (tag === "input" && node.type === "checkbox") return node.checked ? "[x]" : "[ ]";
    if (tag === "img") {
      const src = node.getAttribute("src") || "";
      if (!isSafeImageUrl(src)) return "";
      let id = node.dataset.wzId;
      if (!id) {
        id = "image-" + uid();
        doc.images[id] = src;
      }
      return "![" + (node.getAttribute("alt") || "image") + "](" + id + ")";
    }
    return inner;
  };

  const blocks = [];
  [...holder.childNodes].forEach((node) => {
    if (node.nodeType === 3) {
      const text = node.textContent.trim();
      if (text) blocks.push(text);
      return;
    }
    if (node.nodeType !== 1) return;
    const tag = node.tagName.toLowerCase();
    if (/^h[1-6]$/.test(tag)) {
      blocks.push("#".repeat(Number(tag[1])) + " " + inline(node).trim());
    } else if (tag === "blockquote") {
      blocks.push("> " + inline(node).trim().replace(/\n/g, "\n> "));
    } else if (tag === "ul" || tag === "ol") {
      const listLines = (list, depth) => {
        const lines = [];
        let number = 0;
        [...list.children].forEach((child) => {
          const childTag = child.tagName.toLowerCase();
          if (childTag === "ul" || childTag === "ol") {
            lines.push(...listLines(child, depth + 1));
            return;
          }
          const nested = [...child.children].filter((el) => /^(ul|ol)$/i.test(el.tagName));
          const text = [...child.childNodes].filter((n) => !nested.includes(n)).map(inline).join("").trim();
          lines.push("  ".repeat(depth) + (list.tagName === "OL" ? ++number + ". " : "- ") + text);
          nested.forEach((sub) => lines.push(...listLines(sub, depth + 1)));
        });
        return lines;
      };
      blocks.push(listLines(node, 0).join("\n"));
    } else if (tag === "pre") {
      blocks.push("```\n" + node.textContent + "\n```");
    } else if (tag === "hr") {
      blocks.push("---");
    } else {
      const text = inline(node).trim();
      if (text) blocks.push(text);
    }
  });
  return blocks.join("\n\n");
}
