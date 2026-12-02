/* Writez for Web · Markdown toolbar commands as pure functions.
   Each command takes (source, start, end) and returns { edits, start, end }: the smallest
   set of text edits plus where the selection goes. Ported from the Writez Android
   formatter: never inserts placeholder text, never wraps a marker across a line break,
   and reads emphasis the way CommonMark does so ***both*** styles can be toggled apart. */

/* ───────── Helpers ───────── */
export function applyEdits(source, edits) {
  let out = source;
  [...edits].sort((a, b) => b.start - a.start || b.end - a.end).forEach((edit) => {
    out = out.slice(0, edit.start) + edit.text + out.slice(edit.end);
  });
  return out;
}

/* Where a position lands after the edits. At an insertion point, moveAfter decides
   whether it ends up after the inserted text (selection start) or before it (selection end). */
export function mapOffset(position, edits, moveAfter) {
  let delta = 0;
  for (const edit of edits) {
    const removed = edit.end - edit.start;
    if (position > edit.end || (position === edit.end && (removed > 0 || moveAfter))) delta += edit.text.length - removed;
    else if (position > edit.start) delta -= position - edit.start;
  }
  return position + delta;
}

const lineStartOf = (source, position) => source.lastIndexOf("\n", position - 1) + 1;
const lineEndOf = (source, position) => {
  const end = source.indexOf("\n", position);
  return end < 0 ? source.length : end;
};

/* Lines touched by the selection; a selection that ends right at the start of a line
   does not pull that line in. */
export function selectedLines(source, start, end) {
  const last = end > start && source[end - 1] === "\n" ? end - 1 : end;
  const lines = [];
  let at = lineStartOf(source, start);
  while (true) {
    const lineEnd = lineEndOf(source, at);
    lines.push({ start: at, end: lineEnd, text: source.slice(at, lineEnd) });
    if (lineEnd >= last || lineEnd >= source.length) break;
    at = lineEnd + 1;
  }
  return lines;
}

const result = (edits, start, end) => (start === end
  ? { edits, start: mapOffset(start, edits, true), end: mapOffset(start, edits, true) }
  : { edits, start: mapOffset(start, edits, true), end: mapOffset(end, edits, false) });

/* Per-line pieces of the selection, without surrounding spaces; blank lines are skipped. */
function segments(source, start, end) {
  if (start === end) return [];
  return selectedLines(source, start, end).map((line) => {
    let from = Math.max(start, line.start);
    let to = Math.min(end, line.end);
    while (from < to && /[ \t]/.test(source[from])) from++;
    while (to > from && /[ \t]/.test(source[to - 1])) to--;
    return { start: from, end: to, line };
  }).filter((segment) => segment.end > segment.start);
}

/* ───────── Emphasis (** bold, * italic) ───────── */
const isSpace = (ch) => ch === undefined || /\s/.test(ch);
const isPunct = (ch) => ch !== undefined && /[\p{P}\p{S}]/u.test(ch);

/* Finds emphasis on one line, CommonMark style: delimiter runs with flanking rules, the
   rule of three, and code spans / escapes skipped. "***x***" gives a bold construct inside
   an italic one. Offsets are absolute (base = where the line starts). */
export function resolveEmphasis(line, base = 0) {
  const runs = [];
  for (let i = 0; i < line.length;) {
    const ch = line[i];
    if (ch === "\\") { i += 2; continue; }
    if (ch === "`") {
      let j = i;
      while (line[j] === "`") j++;
      const ticks = line.slice(i, j);
      let close = line.indexOf(ticks, j);
      while (close >= 0 && line[close + ticks.length] === "`") close = line.indexOf(ticks, close + ticks.length + 1);
      i = close >= 0 ? close + ticks.length : j;
      continue;
    }
    if (ch === "*" || ch === "_") {
      let j = i;
      while (line[j] === ch) j++;
      const before = line[i - 1];
      const after = line[j];
      const left = !isSpace(after) && (!isPunct(after) || isSpace(before) || isPunct(before));
      const right = !isSpace(before) && (!isPunct(before) || isSpace(after) || isPunct(after));
      const canOpen = ch === "*" ? left : left && (!right || isPunct(before));
      const canClose = ch === "*" ? right : right && (!left || isPunct(after));
      runs.push({ ch, start: i, end: j, length: j - i, left: j - i, right: j - i, canOpen, canClose });
      i = j;
      continue;
    }
    i++;
  }

  const constructs = [];
  const openers = [];
  for (const run of runs) {
    if (run.canClose) {
      while (run.right > 0) {
        let found = -1;
        for (let k = openers.length - 1; k >= 0; k--) {
          const opener = openers[k];
          if (opener.ch !== run.ch || opener.left === 0) continue;
          const oddMatch = (opener.canClose || run.canOpen) && (opener.length + run.length) % 3 === 0
            && !(opener.length % 3 === 0 && run.length % 3 === 0);
          if (oddMatch) continue;
          found = k;
          break;
        }
        if (found < 0) break;
        const opener = openers[found];
        openers.length = found + 1; // openers in between can no longer match
        const width = opener.left >= 2 && run.right >= 2 ? 2 : 1;
        const openEnd = opener.start + opener.left;
        const closeStart = run.end - run.right;
        constructs.push({
          style: width === 2 ? "bold" : "italic",
          openStart: base + openEnd - width, openEnd: base + openEnd,
          closeStart: base + closeStart, closeEnd: base + closeStart + width,
          contentStart: base + openEnd, contentEnd: base + closeStart,
        });
        opener.left -= width;
        run.right -= width;
        if (opener.left === 0) openers.splice(found, 1);
      }
    }
    if (run.canOpen && run.right > 0) {
      run.left = run.right; // what's left of the run can still open
      openers.push(run);
    }
  }
  // "***x***": the italic's text is "x", not "**x**" (its markers sit right outside the bold's).
  for (const outer of constructs) {
    let inner;
    while ((inner = constructs.find((c) => c !== outer && c.openStart === outer.contentStart && c.closeEnd === outer.contentEnd))) {
      outer.contentStart = inner.contentStart;
      outer.contentEnd = inner.contentEnd;
    }
  }
  return constructs;
}

function constructsFor(source, lines) {
  return lines.flatMap((line) => resolveEmphasis(line.text, line.start));
}

/* Which emphasis surrounds the caret / selection (for the toolbar's pressed state). */
export function emphasisAt(source, start, end) {
  const lines = selectedLines(source, start, end);
  const constructs = constructsFor(source, lines);
  const covered = (style) => constructs.some((c) => c.style === style && c.contentStart <= start && c.contentEnd >= end);
  return { bold: covered("bold"), italic: covered("italic") };
}

export function toggleEmphasis(source, start, end, style) {
  const width = style === "bold" ? 2 : 1;
  const token = "*".repeat(width);

  if (start === end) {
    let before = 0;
    while (source[start - 1 - before] === "*") before++;
    let after = 0;
    while (source[start + after] === "*") after++;
    if (before === width && after === width) {
      return result([{ start: start - width, end: start + width, text: "" }], start, end);
    }
    // Caret at the end of bold text ("**abc|**"): step out past the closing marker.
    const [line] = selectedLines(source, start, start);
    const exit = resolveEmphasis(line.text, line.start).find((c) => c.style === style && c.contentEnd === start && c.contentStart < start);
    if (exit) return { edits: [], start: exit.closeEnd, end: exit.closeEnd };
    const edits = [{ start, end: start, text: token + token }];
    return { edits, start: start + width, end: start + width };
  }

  const lines = selectedLines(source, start, end);
  const constructs = constructsFor(source, lines);
  const pieces = segments(source, start, end);
  if (!pieces.length) return { edits: [], start, end };

  // If the writer selected the markers too, work on the text inside them.
  for (const piece of pieces) {
    let changed = true;
    while (changed) {
      changed = false;
      for (const c of constructs) {
        if (piece.start === c.openStart && c.contentStart < piece.end) { piece.start = c.openEnd; changed = true; }
        if (piece.end === c.closeEnd && c.contentEnd > piece.start) { piece.end = c.closeStart; changed = true; }
      }
    }
  }

  const covering = (piece) => constructs.filter((c) => c.style === style && c.contentStart <= piece.start && c.contentEnd >= piece.end);
  const removes = pieces.every((piece) => covering(piece).length > 0);
  const edits = [];

  if (removes) {
    const seen = new Set();
    for (const piece of pieces) {
      for (const c of covering(piece)) {
        const key = c.openStart + ":" + piece.start;
        if (seen.has(key)) continue;
        seen.add(key);
        if (piece.start === c.contentStart) edits.push({ start: c.openStart, end: c.openEnd, text: "" });
        else edits.push({ start: piece.start, end: piece.start, text: token });
        if (piece.end === c.contentEnd) edits.push({ start: c.closeStart, end: c.closeEnd, text: "" });
        else edits.push({ start: piece.end, end: piece.end, text: token });
      }
    }
    return result(edits, start, end);
  }

  // One line, and the selection also holds another style's markers: wrap the whole thing.
  if (pieces.length === 1 && (start < pieces[0].start || end > pieces[0].end)) {
    const raw = source.slice(start, end);
    if (!raw.includes("\n") && raw.trim() === raw) {
      return result([{ start, end: start, text: token }, { start: end, end, text: token }], start, end);
    }
  }
  for (const piece of pieces) {
    if (covering(piece).length) continue;
    edits.push({ start: piece.start, end: piece.start, text: token }, { start: piece.end, end: piece.end, text: token });
  }
  return result(edits, start, end);
}

/* ───────── Delimited styles: <u></u>, ~~ ~~, ` ` ───────── */
export function toggleDelimited(source, start, end, prefix, suffix = prefix) {
  if (start === end) {
    if (source.slice(start - prefix.length, start) === prefix && source.slice(start, start + suffix.length) === suffix) {
      return result([{ start: start - prefix.length, end: start + suffix.length, text: "" }], start, end);
    }
    return { edits: [{ start, end, text: prefix + suffix }], start: start + prefix.length, end: start + prefix.length };
  }
  const pieces = segments(source, start, end);
  if (!pieces.length) return { edits: [], start, end };
  // A piece that includes its own markers counts as wrapped from the inside.
  pieces.forEach((piece) => {
    const text = source.slice(piece.start, piece.end);
    if (text.length > prefix.length + suffix.length && text.startsWith(prefix) && text.endsWith(suffix)) {
      piece.start += prefix.length;
      piece.end -= suffix.length;
    }
  });
  const wrapped = (piece) => source.slice(piece.start - prefix.length, piece.start) === prefix
    && source.slice(piece.end, piece.end + suffix.length) === suffix;
  const remove = pieces.every(wrapped);
  const edits = [];
  for (const piece of pieces) {
    if (remove) {
      edits.push({ start: piece.start - prefix.length, end: piece.start, text: "" }, { start: piece.end, end: piece.end + suffix.length, text: "" });
    } else if (!wrapped(piece)) {
      edits.push({ start: piece.start, end: piece.start, text: prefix }, { start: piece.end, end: piece.end, text: suffix });
    }
  }
  return result(edits, start, end);
}

/* ───────── Line styles: headings, lists, quote ───────── */
const STRUCTURE = /^(#{1,6}[\t ]+|[-*+][\t ]+\[[ xX]\][\t ]+|[-*+][\t ]+|[0-9]+[.)][\t ]+|(?:>[\t ]*)+)/;
const indentOf = (text) => text.match(/^[\t ]*/)[0];

function prefixEdits(lines, replacementFor) {
  const edits = [];
  lines.forEach((line, index) => {
    if (!line.text.trim() && lines.length > 1) return;
    const indent = indentOf(line.text);
    const existing = line.text.slice(indent.length).match(STRUCTURE)?.[0] ?? "";
    const next = replacementFor(index, line);
    if (next === existing) return;
    edits.push({ start: line.start + indent.length, end: line.start + indent.length + existing.length, text: next });
  });
  return edits;
}

const MATCHERS = {
  list: /^[-*+][\t ]+(?!\[[ xX]\][\t ])/,
  numbered: /^[0-9]+[.)][\t ]+/,
  checklist: /^[-*+][\t ]+\[[ xX]\][\t ]+/,
};

export function lineStyle(source, start, end, style, { force = false } = {}) {
  const lines = selectedLines(source, start, end);
  const filled = lines.filter((line) => line.text.trim() || lines.length === 1);
  const body = (line) => line.text.slice(indentOf(line.text).length);
  let edits;

  if (style === "normal") {
    // Headings back to plain text; other lines (lists, quotes) stay as they are.
    edits = [];
    lines.forEach((line) => {
      const indent = indentOf(line.text);
      const prefix = line.text.slice(indent.length).match(/^#{1,6}[\t ]+/)?.[0];
      if (prefix) edits.push({ start: line.start + indent.length, end: line.start + indent.length + prefix.length, text: "" });
    });
  } else if (/^h[1-6]$/.test(style)) {
    const prefix = "#".repeat(Number(style[1])) + " ";
    const remove = !force && filled.every((line) => body(line).startsWith(prefix));
    edits = prefixEdits(lines, () => (remove ? "" : prefix));
  } else if (style === "quote") {
    // > → >> → off
    const depth = (line) => (body(line).match(/^((?:>[\t ]*)*>)[\t ]*/)?.[1].replace(/[\t ]/g, "").length ?? 0);
    const depths = filled.map(depth);
    let target = depths.some((d) => d === 0) ? 1 : depths.every((d) => d === 1) ? 2 : 0;
    if (force) target = Math.max(1, Math.min(...depths, 1));
    edits = prefixEdits(lines, () => (target ? ">".repeat(target) + " " : ""));
  } else {
    const matcher = MATCHERS[style];
    const remove = !force && filled.every((line) => matcher.test(body(line)));
    if (remove) {
      edits = prefixEdits(lines, () => "");
    } else if (style === "numbered") {
      // Continue the numbering of the list right above, at the same indent.
      let number = 0;
      const first = lines[0];
      if (first.start > 0) {
        const above = selectedLines(source, first.start - 1, first.start - 1)[0];
        const match = above.text.match(/^([\t ]*)(\d+)[.)][\t ]/);
        if (match && match[1] === indentOf(first.text)) number = Number(match[2]);
      }
      edits = prefixEdits(lines, () => ++number + ". ");
    } else {
      edits = prefixEdits(lines, () => (style === "checklist" ? "- [ ] " : "- "));
    }
  }
  return result(edits, start, end);
}

/* ───────── Links ───────── */
/* The [text](url) link around a position, if any (images and code spans don't count). */
export function linkAt(source, start, end = start) {
  const line = selectedLines(source, start, start)[0];
  const pattern = /(!?)\[((?:\\.|[^\]\\])*)\]\((<[^>]*>|[^)\s]*)\)/g;
  let match;
  while ((match = pattern.exec(line.text))) {
    if (match[1]) continue;
    const from = line.start + match.index;
    const to = from + match[0].length;
    if (start >= from && end <= to) {
      const url = match[3].replace(/^<|>$/g, "");
      return { start: from, end: to, title: match[2].replace(/\\([\\[\]])/g, "$1"), url };
    }
  }
  return null;
}

export function formatLink(title, url) {
  const safeTitle = (title.trim() || url).replace(/[\r\n]+/g, " ").replace(/([\\[\]])/g, "\\$1");
  const safeUrl = /[\s()]/.test(url) ? "<" + url + ">" : url;
  return "[" + safeTitle + "](" + safeUrl + ")";
}
