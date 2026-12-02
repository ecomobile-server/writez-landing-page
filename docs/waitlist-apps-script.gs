/**
 * Writez for Web · waitlist receiver (Google Apps Script)
 *
 * This script does NOT run on GitHub Pages. It is kept here as reference code for the
 * Google Apps Script web app that receives the "Notify me" form and appends rows to a
 * private Google Sheet (Time | Email | Note | Page).
 *
 * Setup:
 *   1. Open your private Google Sheet → Extensions → Apps Script
 *   2. Paste this file → Save
 *   3. (Optional if standalone) Project Settings → Script Properties → add SHEET_ID
 *   4. Deploy → New deployment → Web app (Execute as: Me, Who has access: Anyone)
 *   5. Put the /exec URL in WAITLIST_URL in src/features/waitlist.js (or VITE_WAITLIST_URL).
 */

var MAX_EMAIL = 254;
var MAX_NOTE = 1000;
var DEDUPE_SECONDS = 600; // ignore duplicate submissions for the same email within 10 min

function openTargetSheet_() {
  var id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  var book = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
  if (!book) throw new Error('Missing SHEET_ID script property or bound spreadsheet.');
  return book.getSheets()[0];
}

function doPost(e) {
  var p = (e && e.parameter) || {};

  // Bots fill the hidden "website" honeypot field; reply ok without storing.
  if (p.website) return reply_('ok');

  var email = String(p.email || '').trim().toLowerCase().slice(0, MAX_EMAIL);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return reply_('invalid email');

  var cache = CacheService.getScriptCache();
  var cacheKey = 'wl_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, email));
  if (cache.get(cacheKey)) return reply_('ok');

  var note = String(p.note || '').trim().slice(0, MAX_NOTE);
  var rawPage = String(p.page || '').trim().slice(0, 200);
  var page = /^https?:\/\//i.test(rawPage) ? rawPage : '';

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    openTargetSheet_().appendRow([new Date(), safe_(email), safe_(note), safe_(page)]);
    cache.put(cacheKey, '1', DEDUPE_SECONDS);
  } finally {
    lock.releaseLock();
  }
  return reply_('ok');
}

function doGet() {
  return reply_('Writez waitlist is running.');
}

// Prefix spreadsheet formula triggers (= + - @ tab CR LF) so cells stay plain text.
function safe_(value) {
  return /^[=+\-@\t\r\n]/.test(value) ? "'" + value : value;
}

function reply_(text) {
  return ContentService.createTextOutput(text);
}
