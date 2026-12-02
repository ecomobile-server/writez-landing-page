/* Waitlist form → Google Sheet via Apps Script (reference: docs/waitlist-apps-script.gs).
   Only email, optional note, and page URL are sent; editor drafts never leave the browser. */

const WAITLIST_URL =
  import.meta.env.VITE_WAITLIST_URL ??
  "https://script.google.com/macros/s/AKfycbwkKTdEFrzfrlBI0Pnc8rd_CCfPC66tGbirLb0gGN_jQpuwiA3iVWtN_kpIBmE4BwdQ/exec";

const COOLDOWN_MS = 30_000;
const validEmail = (value) => value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim());

export function initWaitlist({ showToast }) {
  const waitlistForm = document.querySelector("#waitlistForm");
  const waitlistThanks = document.querySelector("#waitlistThanks");
  const wlEmail = document.querySelector("#wlEmail");
  const wlNote = document.querySelector("#wlNote");
  const wlTrap = document.querySelector("#wlWebsite");
  const wlError = document.querySelector("#wlEmailError");
  const wlSubmit = document.querySelector("#waitlistSubmit");
  const wlConsent = document.querySelector("#wlConsent");
  const wlConsentError = document.querySelector("#wlConsentError");

  wlConsent.addEventListener("change", () => {
    if (wlConsent.checked) wlConsentError.hidden = true;
  });

  function setEmailError(on) {
    wlError.hidden = !on;
    wlEmail.setAttribute("aria-invalid", String(on));
  }

  wlEmail.addEventListener("input", () => {
    if (!wlError.hidden && validEmail(wlEmail.value)) setEmailError(false);
  });

  function showThanks(email, hasNote) {
    waitlistThanks.querySelector("[data-waitlist-email]").textContent = email;
    waitlistThanks.querySelector("[data-waitlist-note-thanks]").hidden = !hasNote;
    if (typeof waitlistThanks.showModal === "function") waitlistThanks.showModal();
    else waitlistThanks.setAttribute("open", "");
  }

  waitlistThanks.addEventListener("click", (event) => {
    if (event.target === waitlistThanks) waitlistThanks.close();
  });
  waitlistThanks.addEventListener("close", () => wlEmail.focus({ preventScroll: true }));

  let lastSentAt = 0;

  waitlistForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const email = wlEmail.value.trim();
    const note = wlNote.value.trim();
    if (!validEmail(email)) { setEmailError(true); wlEmail.focus(); return; }
    setEmailError(false);
    if (!wlConsent.checked) { wlConsentError.hidden = false; wlConsent.focus(); return; }
    if (wlTrap.value) { waitlistForm.reset(); return; }
    if (!WAITLIST_URL) { showToast("Sign-up isn’t connected yet. Please try again soon."); return; }
    if (Date.now() - lastSentAt < COOLDOWN_MS) {
      showToast("Already sent — please wait a moment before sending again.");
      return;
    }

    wlSubmit.disabled = true;
    wlSubmit.textContent = "Sending…";
    try {
      await fetch(WAITLIST_URL, {
        method: "POST",
        mode: "no-cors",
        body: new URLSearchParams({
          email,
          note: note.slice(0, 1000),
          page: location.origin + location.pathname,
          website: "",
        }),
      });
      lastSentAt = Date.now();
      waitlistForm.reset();
      showThanks(email, Boolean(note));
    } catch {
      showToast("Couldn’t send. Check your connection and try again.");
    } finally {
      wlSubmit.disabled = false;
      wlSubmit.textContent = "Notify me";
    }
  });
}
