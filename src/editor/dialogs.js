/* Link dialog, Plain text link popover, image file picker, and scroll preservation. */

import { escapeHtml } from "./markdown.js";
import { formatLink, linkAt } from "./md-format.js";
import { readImage } from "./state.js";

/* A dialog hands focus back when it closes, and the browser scrolls to it.
   Put the page back exactly where it was when the dialog opened. */
export function keepScrollAcross(dialog, main) {
  let saved = null;
  const open = dialog.showModal.bind(dialog);
  dialog.showModal = () => {
    saved = [main.scrollTop, scrollX, scrollY];
    open();
  };
  dialog.addEventListener("close", () => {
    if (!saved) return;
    const [top, x, y] = saved;
    const restore = () => {
      main.scrollTop = top;
      window.scrollTo(x, y);
    };
    restore();
    requestAnimationFrame(restore);
  });
}

export function createLinkController({ rich, mdArea, main, isMarkdown, onApplyMarkdown, onApplyPlain }) {
  const linkDialog = document.createElement("dialog");
  linkDialog.className = "cz-dialog cz-mini";
  linkDialog.setAttribute("aria-labelledby", "czLinkTitle");
  linkDialog.innerHTML = `
    <form method="dialog">
      <h2 id="czLinkTitle">Add a link</h2>
      <label class="cz-field">Text<input name="label" autocomplete="off" /></label>
      <label class="cz-field">Web address<input name="url" type="url" inputmode="url" placeholder="https://" required autocomplete="off" /></label>
      <div class="cz-dialog-actions">
        <button class="cz-btn cz-btn-secondary" type="button" data-cancel>Cancel</button>
        <button class="cz-btn" value="ok">Add link</button>
      </div>
    </form>`;
  document.body.append(linkDialog);
  keepScrollAcross(linkDialog, main);

  const linkForm = linkDialog.querySelector("form");
  const linkLabel = linkForm.elements.namedItem("label");
  const linkUrl = linkForm.elements.namedItem("url");
  const dialogTitle = linkDialog.querySelector("#czLinkTitle");
  const submitButton = linkDialog.querySelector('[value="ok"]');
  let linkSelection = null;
  let linkEditing = null;
  let linkTitleEdited = false;

  function linkInRich(node) {
    const element = node?.nodeType === 3 ? node.parentElement : node;
    const link = element?.closest?.("a");
    return link && rich.contains(link) ? link : null;
  }

  function open() {
    linkUrl.value = "";
    linkEditing = null;
    if (isMarkdown()) {
      const existing = linkAt(mdArea.value, mdArea.selectionStart, mdArea.selectionEnd);
      linkSelection = existing ?? { start: mdArea.selectionStart, end: mdArea.selectionEnd };
      const selected = mdArea.value.slice(linkSelection.start, linkSelection.end);
      linkLabel.value = existing ? existing.title : selected.includes("\n") ? "" : selected;
      if (existing) linkUrl.value = existing.url;
    } else {
      const selection = getSelection();
      linkSelection = selection.rangeCount && rich.contains(selection.anchorNode) ? selection.getRangeAt(0).cloneRange() : null;
      const existing = linkSelection && linkInRich(linkSelection.startContainer);
      linkEditing = existing;
      if (existing) {
        linkSelection.selectNode(existing);
        linkLabel.value = existing.textContent;
        linkUrl.value = existing.getAttribute("href") || "";
      } else {
        const selected = linkSelection ? linkSelection.toString() : "";
        linkLabel.value = selected.includes("\n") ? "" : selected;
      }
    }
    linkTitleEdited = Boolean(linkLabel.value) && linkLabel.value !== linkUrl.value;
    dialogTitle.textContent = linkUrl.value ? "Edit link" : "Add a link";
    submitButton.textContent = linkUrl.value ? "Save link" : "Add link";
    linkDialog.showModal();
    (linkLabel.value ? linkUrl : linkLabel).focus();
  }

  linkDialog.querySelector("[data-cancel]").addEventListener("click", () => linkDialog.close());
  linkUrl.addEventListener("input", () => {
    linkUrl.setCustomValidity("");
    if (!linkTitleEdited) linkLabel.value = linkUrl.value;
  });
  linkLabel.addEventListener("input", () => { linkTitleEdited = linkLabel.value !== ""; });
  linkForm.addEventListener("submit", (event) => {
    const url = linkUrl.value.trim();
    if (!/^https?:\/\/\S+$/i.test(url)) {
      event.preventDefault();
      linkUrl.setCustomValidity("Use a web address that starts with http:// or https://");
      linkUrl.reportValidity();
      return;
    }
    const label = linkLabel.value.trim() || url;
    if (isMarkdown()) {
      const { start, end } = linkSelection;
      const text = formatLink(label, url);
      requestAnimationFrame(() => onApplyMarkdown(start, end, text));
    } else {
      const target = linkEditing;
      const savedRange = linkSelection;
      requestAnimationFrame(() => onApplyPlain({ target, savedRange, url, label, escapeHtml }));
    }
  });

  /* Clicking a link in Plain text shows "Edit link · Open link" under it. */
  const linkPop = document.createElement("div");
  linkPop.className = "cz-link-pop";
  linkPop.hidden = true;
  linkPop.innerHTML = '<button type="button" data-link="edit">Edit link</button><a data-link="open" target="_blank" rel="noopener noreferrer">Open link ↗</a>';
  document.body.append(linkPop);
  let poppedLink = null;

  function hidePop() {
    linkPop.hidden = true;
    poppedLink = null;
  }

  rich.addEventListener("click", (event) => {
    const link = linkInRich(event.target);
    if (!link || isMarkdown()) { hidePop(); return; }
    poppedLink = link;
    const href = link.getAttribute("href") || "";
    const openLink = linkPop.querySelector('[data-link="open"]');
    if (/^(https?:|mailto:|tel:)/i.test(href)) {
      openLink.href = href;
      openLink.hidden = false;
    } else {
      openLink.hidden = true;
    }
    const rect = link.getBoundingClientRect();
    linkPop.hidden = false;
    linkPop.style.left = Math.max(8, Math.min(innerWidth - linkPop.offsetWidth - 8, rect.left + scrollX)) + "px";
    linkPop.style.top = rect.bottom + scrollY + 6 + "px";
  });

  linkPop.addEventListener("mousedown", (event) => {
    if (event.target.closest("button")) event.preventDefault();
  });
  linkPop.querySelector('[data-link="edit"]').addEventListener("click", () => {
    const link = poppedLink;
    hidePop();
    if (!link) return;
    const range = document.createRange();
    range.selectNodeContents(link);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    open();
  });
  linkPop.querySelector('[data-link="open"]').addEventListener("click", hidePop);
  document.addEventListener("mousedown", (event) => {
    if (!linkPop.hidden && !linkPop.contains(event.target) && !linkInRich(event.target)) hidePop();
  });
  rich.addEventListener("keydown", hidePop);
  main.addEventListener("scroll", hidePop, { passive: true });

  return { open, hidePop };
}

export function createImagePicker({ rich, mdArea, isMarkdown, onPicked }) {
  const picker = Object.assign(document.createElement("input"), { type: "file", accept: "image/*", hidden: true });
  document.body.append(picker);
  let pickerCallback = null;
  let pickerSelection = null;

  function pick(callback) {
    pickerCallback = callback;
    const selection = getSelection();
    pickerSelection = !isMarkdown() && selection.rangeCount && rich.contains(selection.anchorNode)
      ? selection.getRangeAt(0).cloneRange()
      : null;
    picker.value = "";
    picker.click();
  }

  picker.addEventListener("change", () => {
    const file = picker.files?.[0];
    if (!file || !pickerCallback) return;
    readImage(file, (src, alt) => {
      if (isMarkdown()) mdArea.focus({ preventScroll: true });
      else {
        rich.focus({ preventScroll: true });
        if (pickerSelection) {
          const selection = getSelection();
          selection.removeAllRanges();
          selection.addRange(pickerSelection);
        }
      }
      pickerCallback(src, alt);
      onPicked();
    });
  });

  return { pick };
}
