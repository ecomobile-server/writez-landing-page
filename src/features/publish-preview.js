/* Live reading-page card and full-page preview dialog.
   Shows a sample chapter until the visitor writes in the editor above. */

import { onDraftChange } from "../editor/index.js";
import { sanitizeHtml } from "../editor/sanitize.js";
import { wordCount } from "../editor/state.js";

const SAMPLE_TITLE = "The Quiet Hours";
const SAMPLE_HTML = `
  <h2>Before the city wakes</h2>
  <p>At 5:42 a.m., the street outside Mara’s window belonged to no one. The bakery lights were still dark, and even the buses seemed to be holding their breath.</p>
  <p>She opened the notebook and found the line she had written three years ago: <em>Begin where the light changes.</em></p>
  <blockquote>Some thoughts only arrive when the rest of the world is quiet enough to hear them.</blockquote>
  <p>Mara placed her hands on the keys. This time, she did not close the page.</p>
`;

const slugify = (text) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);

export function initPublishPreview({ onWrite, showToast }) {
  const publishDialog = document.querySelector("#publishDialog");
  const publicTitles = [...document.querySelectorAll("[data-public-title], [data-dialog-title]")];
  const publicWordCounters = [...document.querySelectorAll("[data-public-word-count], [data-dialog-word-count]")];
  const publicExcerpt = document.querySelector("[data-public-excerpt]");
  const dialogContent = document.querySelector("[data-dialog-content]");
  const publicLabel = document.querySelector("[data-public-label]");
  const publicUrl = document.querySelector("[data-public-url]");
  const publishNote = document.querySelector("[data-publish-note]");
  const dialogBook = document.querySelector("[data-dialog-book]");
  const dialogLabel = document.querySelector("[data-dialog-label]");
  const dialogUrl = document.querySelector("[data-dialog-url]");
  const dialogEmpty = document.querySelector("[data-dialog-empty]");
  const openPreviewButton = document.querySelector("#openPublishPreviewTwo");

  onDraftChange(({ title, html, index, count }) => {
    const hasWords = wordCount(html) > 0;
    const words = wordCount(hasWords ? html : SAMPLE_HTML);
    const shownTitle = hasWords ? title || "Untitled chapter" : SAMPLE_TITLE;
    const url = "writez.com/read/" + (hasWords ? slugify(title) || "untitled-chapter" : "the-quiet-hours");
    const label = hasWords ? `Your book · Chapter ${index + 1} of ${count}` : "Sample chapter";

    const safeHtml = hasWords ? sanitizeHtml(html) : SAMPLE_HTML;
    publicTitles.forEach((node) => (node.textContent = shownTitle));
    publicWordCounters.forEach((node) => (node.textContent = `${words} ${words === 1 ? "word" : "words"}`));
    if (publicExcerpt) publicExcerpt.innerHTML = safeHtml;
    if (publicLabel) publicLabel.textContent = label;
    if (publicUrl) publicUrl.textContent = url;
    if (publishNote) {
      publishNote.textContent = hasWords
        ? "Showing the chapter you’re writing above. Nothing is published."
        : "Write something in the editor above, then preview it here. Nothing is published.";
    }
    openPreviewButton.textContent = hasWords ? "Preview my chapter as a web page" : "Preview the reading page";

    if (dialogContent) dialogContent.innerHTML = hasWords ? safeHtml : "";
    if (dialogContent) dialogContent.hidden = !hasWords;
    if (dialogEmpty) dialogEmpty.hidden = hasWords;
    if (dialogBook) dialogBook.textContent = hasWords ? `Chapter ${index + 1} of ${count}` : "Your book";
    if (dialogLabel) dialogLabel.textContent = "Your book";
    if (dialogUrl) dialogUrl.textContent = hasWords ? url : "writez.com/read/your-chapter";
    publicTitles.forEach((node) => {
      if (node.matches("[data-dialog-title]")) node.textContent = hasWords ? shownTitle : "Your chapter goes here";
    });
    publicWordCounters.forEach((node) => {
      if (node.matches("[data-dialog-word-count]")) node.textContent = hasWords ? `${words} ${words === 1 ? "word" : "words"}` : "0 words";
    });
  });

  document.querySelector("[data-dialog-write]")?.addEventListener("click", (event) => {
    event.preventDefault();
    publishDialog.close();
    onWrite();
  });

  openPreviewButton.addEventListener("click", () => {
    if (typeof publishDialog.showModal === "function") publishDialog.showModal();
    else publishDialog.setAttribute("open", "");
  });
  document.querySelector("#closePublishPreview").addEventListener("click", () => publishDialog.close());
  publishDialog.addEventListener("click", (event) => {
    const rect = publishDialog.getBoundingClientRect();
    const outside = event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
    if (outside) publishDialog.close();
  });

  document.querySelector("#dialogCopyLink").addEventListener("click", () => {
    showToast("Preview only — no public link has been created.");
  });

  const cardCopy = document.querySelector("#fakeCopyLink");
  let copyTimer = null;
  cardCopy.addEventListener("click", () => {
    clearTimeout(copyTimer);
    cardCopy.textContent = "Link copied";
    cardCopy.classList.add("is-copied");
    copyTimer = setTimeout(() => {
      cardCopy.textContent = "Copy link";
      cardCopy.classList.remove("is-copied");
    }, 2000);
    showToast("Preview only — no public link has been created.");
  });
}
