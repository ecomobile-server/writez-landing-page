/* Writez for Web · application entry point. */

import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/landing.css";
import "./styles/showcase.css";
import "./styles/composer.css";
import "./styles/markdown.css";

import { focusComposer } from "./editor/index.js";
import { initPublishPreview } from "./features/publish-preview.js";
import { initWaitlist } from "./features/waitlist.js";

/* ───────── Toast ───────── */
const toastEl = document.querySelector("#toast");
let toastTimer = null;

function showToast(message) {
  clearTimeout(toastTimer);
  toastEl.textContent = message;
  toastEl.classList.add("is-visible");
  toastTimer = setTimeout(() => toastEl.classList.remove("is-visible"), 2800);
}
document.addEventListener("writez:toast", (event) => showToast(event.detail));

/* ───────── Hero: "Continue anywhere." retypes where you might be writing ───────── */
const typed = document.querySelector("[data-typed]");
const PLACES = ["anywhere.", "on the bus.", "at your desk.", "on the couch.", "at 2 a.m."];
if (typed && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
  let place = 0;
  let shown = PLACES[0].length;
  let deleting = false;
  let hold = 30;
  setInterval(() => {
    const word = PLACES[place];
    if (hold > 0) hold -= 1;
    else if (!deleting) {
      if (shown < word.length) shown += 1;
      else { deleting = true; hold = 30; }
    } else if (shown > 0) shown -= 1;
    else { deleting = false; place = (place + 1) % PLACES.length; hold = 4; }
    typed.textContent = PLACES[place].slice(0, shown);
  }, 75);
}

/* ───────── Reveal on scroll ───────── */
const revealObserver = new IntersectionObserver(
  (entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("is-visible");
        revealObserver.unobserve(entry.target);
      }
    });
  },
  { threshold: 0.08 },
);
document.querySelectorAll(".reveal").forEach((node) => revealObserver.observe(node));

/* ───────── Features ───────── */
initPublishPreview({ onWrite: focusComposer, showToast });
initWaitlist({ showToast });
