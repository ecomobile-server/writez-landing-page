import { isSafeImageUrl } from "./sanitize.js";

export const escapeHtml = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const heading = /^( {0,3}#{1,6})([ \t]+)(.*)$/;
const quote = /^( {0,3}>[ \t]?)(.*)$/;
const listItem = /^( {0,12})([-*+]|\d+[.)])([ \t]+)(.*)$/; // nested items step in by 2+ spaces
const taskMarker = /^(\[[ xX]\](?:[ \t]+|$))(.*)$/;
const divider = /^ {0,3}(?:-{3,}|\*{3,}|_{3,})[ \t]*$/;
const fence = /^( {0,3})(\x60{3,}|~{3,})(.*)$/;
const image = /!\[((?:\\[^\n]|[^\]\\\n])*)\]\(([^)\s]+)\)/y;
const link = /\[((?:\\[^\n]|[^\]\\\n])+)\]\((https?:\/\/[^)\s]+)\)/iy;
const standaloneImage = new RegExp("^" + image.source + "$");
const punctuation = /[\p{P}\p{S}]/u;
const escapable = /[!-/:-@[-`{-~]/;

function makeDelimiter(value, before, after, position) {
  const marker = value[0];
  const beforeSpace = !before || /\s/.test(before);
  const afterSpace = !after || /\s/.test(after);
  const beforePunctuation = punctuation.test(before);
  const afterPunctuation = punctuation.test(after);
  const left = !afterSpace && (!afterPunctuation || beforeSpace || beforePunctuation);
  const right = !beforeSpace && (!beforePunctuation || afterSpace || afterPunctuation);
  return {
    marker,
    position,
    value,
    remaining: value.length,
    canOpen: left && (marker !== "_" || !right || beforePunctuation),
    canClose: right && (marker !== "_" || !left || afterPunctuation),
    openings: [],
    closings: [],
  };
}

function matchDelimiter(closer, openers, ignoredOpeners) {
  const signature = closer.marker + Number(closer.canOpen) + (closer.value.length % 3);
  const ignoredThrough = ignoredOpeners.get(signature) ?? -1;
  const newestOpener = openers.at(-1)?.position;
  let index = openers.length - 1;
  let matched = false;
  while (closer.remaining && index >= 0 && openers[index].position > ignoredThrough) {
    const opener = openers[index];
    const combined = opener.value.length + closer.value.length;
    const mismatchedRun = (closer.canOpen || opener.canClose) && combined % 3 === 0
      && (opener.value.length % 3 !== 0 || closer.value.length % 3 !== 0);
    if (opener.marker !== closer.marker || (opener.marker !== "~" && mismatchedRun)) {
      index--;
      continue;
    }
    const size = Math.min(opener.remaining, closer.remaining) >= 2 ? 2 : 1;
    const tag = closer.marker === "~" ? "s" : size === 2 ? "strong" : "em";
    opener.openings.unshift({ tag, marker: opener.marker.repeat(size) });
    closer.closings.push({ tag, marker: closer.marker.repeat(size) });
    opener.remaining -= size;
    closer.remaining -= size;
    matched = true;
    openers.length = opener.remaining ? index + 1 : index;
    index = openers.length - 1;
  }
  // A later closer with the same rules can skip openers already ruled out.
  if (!matched && newestOpener !== undefined) ignoredOpeners.set(signature, newestOpener);
}

function closingTicks(text) {
  const runs = [...text.matchAll(/\x60+/g)];
  const nextByLength = new Map();
  const nextByIndex = new Map();
  for (const run of runs.reverse()) {
    const size = run[0].length;
    nextByIndex.set(run.index, nextByLength.get(size));
    nextByLength.set(size, run.index);
  }
  return nextByIndex;
}

function renderInline(text, render, { allowLinks = true, depth = 0 } = {}) {
  if (depth > 12) return render.text(text);
  const tokens = [];
  const openers = [];
  const ignoredOpeners = new Map();
  const tickClosers = closingTicks(text);
  const symbols = /[\\\x60![_*~<\n]/g;
  let start = 0;
  let symbol;
  while ((symbol = symbols.exec(text))) {
    const index = symbol.index;
    let end = index + 1;
    const value = symbol[0];
    let token;
    if (value === "\\" && escapable.test(text[end] || "")) {
      token = render.marker(value) + render.text(text[end++]);
    } else if (value === "\\") {
      continue;
    } else if (value === "\x60") {
      while (text[end] === value) end++;
      const close = tickClosers.get(index);
      if (close !== undefined) {
        token = render.code(text.slice(index, end), text.slice(end, close));
        end = close + end - index;
      } else {
        token = render.text(text.slice(index, end));
      }
    } else if (value === "!" || value === "[") {
      if (value === "[" && !allowLinks) continue;
      const pattern = value === "!" ? image : link;
      pattern.lastIndex = index;
      const match = pattern.exec(text);
      if (!match) continue;
      token = render.link(match, value === "!", () => renderInline(match[1], render, { allowLinks: false, depth: depth + 1 }));
      end = pattern.lastIndex;
    } else if (value === "*" || value === "_" || value === "~") {
      while (text[end] === value) end++;
      const run = text.slice(index, end);
      if (value === "~" && run.length !== 2) {
        token = render.text(run);
      } else {
        token = makeDelimiter(run, text[index - 1], text[end], index);
        if (token.canClose) matchDelimiter(token, openers, ignoredOpeners);
        if (token.canOpen && token.remaining) openers.push(token);
      }
    } else if (value === "<" && text.slice(index, index + 3).toLowerCase() === "<u>") {
      const close = /<\/u>/ig;
      close.lastIndex = index + 3;
      const ending = close.exec(text);
      if (!ending || ending.index === index + 3) continue;
      const inner = renderInline(text.slice(index + 3, ending.index), render, { allowLinks, depth: depth + 1 });
      token = render.marker(text.slice(index, index + 3)) + "<u>" + inner + "</u>" + render.marker(ending[0]);
      end = close.lastIndex;
    } else if (value === "\n") {
      // Preserve the source in the editor. In Preview, Markdown soft breaks
      // collapse to spaces and explicit hard breaks produce a line break.
      const prefix = text.slice(start, index);
      const spaces = prefix.match(/ {2,}$/)?.[0] || "";
      token = render.break(spaces, prefix.endsWith("\\"));
      const remove = render.removeHardBreakMarker ? spaces.length || Number(prefix.endsWith("\\")) : 0;
      tokens.push(render.text(prefix.slice(0, prefix.length - remove)), token);
      symbols.lastIndex = start = end;
      continue;
    } else {
      continue;
    }
    tokens.push(render.text(text.slice(start, index)), token);
    symbols.lastIndex = start = end;
  }
  tokens.push(render.text(text.slice(start)));
  return tokens.map((token) => {
    if (typeof token === "string") return token;
    const close = token.closings.map(({ tag, marker }) => "</" + tag + ">" + render.marker(marker)).join("");
    const open = token.openings.map(({ tag, marker }) => render.marker(marker) + "<" + tag + ">").join("");
    return close + render.text(token.marker.repeat(token.remaining)) + open;
  }).join("");
}

function isClosingFence(line, opener) {
  const match = line.match(fence);
  return match && match[2][0] === opener[0] && match[2].length >= opener.length && !match[3].trim();
}

const splitCells = (line) => {
  const trimmed = line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "");
  return trimmed.split(/(?<!\\)\|/).map((cell) => cell.trim());
};

function tableHeader(line, nextLine) {
  if (!line.includes("|") || !nextLine?.includes("|")) return null;
  const cells = splitCells(line);
  const separators = splitCells(nextLine);
  return cells.length === separators.length && separators.every((cell) => /^:?-{3,}:?$/.test(cell)) ? cells : null;
}

function mark(text, { display, divider = false } = {}) {
  const visual = display ? ' data-marker="' + escapeHtml(display) + '"' : "";
  const style = divider ? " wz-md-marker--divider" : "";
  return '<span class="wz-md-marker' + style + '"' + visual + ">" + escapeHtml(text) + "</span>";
}
const overlayInline = {
  text: escapeHtml,
  marker: mark,
  code: (delimiter, text) => mark(delimiter) + "<code>" + escapeHtml(text) + "</code>" + mark(delimiter),
  link: (match, isImage, label) => mark(isImage ? "![" : "[") + '<span class="wz-md-link">' + label() + "</span>" + mark("](" + match[2] + ")"),
  break: () => "\n",
};

function startsBlock(line, nextLine) {
  return !line.trim() || fence.test(line) || heading.test(line) || divider.test(line)
    || quote.test(line) || tableHeader(line, nextLine) || listItem.test(line) || standaloneImage.test(line);
}

export function markdownOverlay(source) {
  const lines = source.split("\n");
  const out = [];
  const inline = (text) => renderInline(text, overlayInline);
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    let match = line.match(fence);
    if (match) {
      const opener = match[2];
      out.push(mark(line));
      while (index + 1 < lines.length && !isClosingFence(lines[index + 1], opener)) {
        out.push("<code>" + escapeHtml(lines[++index]) + "</code>");
      }
      if (index + 1 < lines.length) out.push(mark(lines[++index]));
      continue;
    }
    match = line.match(heading);
    if (match) {
      out.push(mark(match[1]) + escapeHtml(match[2]) + "<strong>" + inline(match[3]) + "</strong>");
    } else if (divider.test(line)) {
      out.push(mark(line, { divider: true }));
    } else if ((match = line.match(quote))) {
      const prefixes = [mark(match[1])];
      const bodies = [match[2]];
      while ((match = lines[index + 1]?.match(quote))) {
        prefixes.push(mark(match[1]));
        bodies.push(match[2]);
        index++;
      }
      let prefixIndex = 0;
      out.push(prefixes[prefixIndex++] + "<em>" + inline(bodies.join("\n")).replace(/\n/g, () => "\n" + prefixes[prefixIndex++]) + "</em>");
    } else if ((match = tableHeader(line, lines[index + 1]))) {
      out.push("<strong>" + inline(line) + "</strong>", mark(lines[++index]));
      while (isTableRow(lines[index + 1], match.length)) out.push(inline(lines[++index]));
    } else if ((match = line.match(listItem))) {
      const task = match[4].match(taskMarker);
      const listMark = task ? "" : /^\d/.test(match[2]) ? match[2] : "•";
      const checkbox = task ? mark(task[1], { display: task[1][1].toLowerCase() === "x" ? "☑" : "☐" }) : "";
      out.push(escapeHtml(match[1]) + mark(match[2], { display: listMark }) + escapeHtml(match[3]) + checkbox + inline(task ? task[2] : match[4]));
    } else if (!line.trim() || standaloneImage.test(line)) {
      out.push(inline(line));
    } else {
      const paragraph = [line];
      while (index + 1 < lines.length && !startsBlock(lines[index + 1], lines[index + 2])) paragraph.push(lines[++index]);
      out.push(inline(paragraph.join("\n")));
    }
  }
  return out.join("\n");
}

function renderHtmlInline(resolveImage) {
  return {
    text: escapeHtml,
    marker: () => "",
    removeHardBreakMarker: true,
    break: (spaces, slash) => spaces || slash ? "<br>" : " ",
    code: (_delimiter, source) => {
      const text = source.replace(/\n/g, " ");
      const trimmed = text.startsWith(" ") && text.endsWith(" ") && /[^ ]/.test(text) ? text.slice(1, -1) : text;
      return "<code>" + escapeHtml(trimmed) + "</code>";
    },
    link: (match, isImage, label) => {
      if (!isImage) return '<a href="' + escapeHtml(match[2]) + '" rel="noopener noreferrer">' + label() + "</a>";
      const image = resolveImage(match[2]);
      const src = image || match[2];
      if (/[\u0000-\u001f\u007f]/.test(src) || !isSafeImageUrl(src)) {
        return escapeHtml(match[0]);
      }
      const imageId = image ? ' data-wz-id="' + escapeHtml(match[2]) + '"' : "";
      const alt = match[1].replace(/\\([!-/:-@\x5b-\x60{-~])/g, "$1");
      return '<img src="' + escapeHtml(src) + '" alt="' + escapeHtml(alt) + '"' + imageId + ">";
    },
  };
}

/* Builds <ul>/<ol> from list entries starting at `from`; deeper-indented entries
   become a list inside the previous item. Returns the HTML and the next index. */
function renderList(entries, from, inline) {
  const first = entries[from];
  const level = first.indent;
  const tag = first.ordered ? "ol" : "ul";
  const start = first.ordered ? Number.parseInt(first.marker, 10) : 1;
  const items = [];
  let index = from;
  while (index < entries.length && entries[index].indent >= level) {
    const entry = entries[index];
    if (entry.indent > level) {
      const nested = renderList(entries, index, inline);
      if (items.length) items[items.length - 1] = items[items.length - 1].replace(/<\/li>$/, nested.html + "</li>");
      else items.push("<li>" + nested.html + "</li>");
      index = nested.next;
      continue;
    }
    if (entry.ordered !== first.ordered) break;
    const task = entry.body.match(taskMarker);
    const checkbox = task ? '<input type="checkbox" aria-label="Task"' + (task[1][1].toLowerCase() === "x" ? " checked" : "") + " disabled> " : "";
    items.push((task ? '<li class="wz-task">' : "<li>") + checkbox + inline(task ? task[2] : entry.body) + "</li>");
    index++;
  }
  const startAt = first.ordered && start !== 1 ? ' start="' + start + '"' : "";
  return { html: "<" + tag + startAt + ">" + items.join("") + "</" + tag + ">", next: index };
}

function isTableRow(line, columns) {
  return line?.includes("|") && splitCells(line).length === columns;
}

export function mdToHtml(source, resolveImage = () => null) {
  const out = [];
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const render = renderHtmlInline(resolveImage);
  const inline = (text) => renderInline(text, render);
  let paragraph = [];
  const flushParagraph = () => {
    if (paragraph.length) out.push("<p>" + inline(paragraph.join("\n").trimEnd()) + "</p>");
    paragraph = [];
  };

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    let match;
    if (!line.trim()) {
      flushParagraph();
    } else if ((match = line.match(fence))) {
      flushParagraph();
      const code = [];
      const opener = match[2];
      while (index + 1 < lines.length && !isClosingFence(lines[index + 1], opener)) code.push(lines[++index]);
      if (index + 1 < lines.length) index++;
      out.push("<pre><code>" + escapeHtml(code.join("\n")) + "</code></pre>");
    } else if ((match = line.match(heading))) {
      flushParagraph();
      const level = match[1].trim().length;
      out.push("<h" + level + ">" + inline(match[3]) + "</h" + level + ">");
    } else if (divider.test(line)) {
      flushParagraph();
      out.push("<hr>");
    } else if ((match = line.match(quote))) {
      flushParagraph();
      const quoted = [match[2]];
      while ((match = lines[index + 1]?.match(quote))) {
        quoted.push(match[2]);
        index++;
      }
      out.push("<blockquote>" + inline(quoted.join("\n")) + "</blockquote>");
    } else if ((match = tableHeader(line, lines[index + 1]))) {
      flushParagraph();
      const headers = match.map((cell) => "<th scope=\"col\">" + inline(cell) + "</th>").join("");
      index++;
      const rows = [];
      while (isTableRow(lines[index + 1], match.length)) {
        rows.push("<tr>" + splitCells(lines[++index]).map((cell) => "<td>" + inline(cell) + "</td>").join("") + "</tr>");
      }
      out.push("<table><thead><tr>" + headers + "</tr></thead><tbody>" + rows.join("") + "</tbody></table>");
    } else if ((match = line.match(listItem))) {
      flushParagraph();
      // Collect the whole list, nested items included (more indent = one level deeper).
      const entries = [];
      const baseOrdered = /^\d/.test(match[2]);
      const baseIndent = match[1].length;
      do {
        entries.push({ indent: match[1].length, ordered: /^\d/.test(match[2]), marker: match[2], body: match[4] });
        match = lines[index + 1]?.match(listItem);
        if (!match) break;
        if (match[1].length <= baseIndent && /^\d/.test(match[2]) !== baseOrdered) break;
        index++;
      } while (true);
      out.push(renderList(entries, 0, inline).html);
    } else if (standaloneImage.test(line)) {
      flushParagraph();
      out.push(inline(line));
    } else {
      paragraph.push(line.trimStart());
    }
  }
  flushParagraph();
  return out.join("\n");
}
