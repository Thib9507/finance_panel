// Petits utilitaires partagés (formatage, échappement, dates, dialogues).

export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const nf = new Map();
export function money(v, cur = "EUR", digits) {
  const k = cur + "|" + digits;
  if (!nf.has(k)) {
    try {
      nf.set(k, new Intl.NumberFormat("fr-FR", { style: "currency", currency: cur, minimumFractionDigits: digits ?? 2, maximumFractionDigits: digits ?? 2 }));
    } catch { nf.set(k, new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })); }
  }
  return Number.isFinite(v) ? nf.get(k).format(v) : "—";
}
export const num = (v, d = 2) => Number.isFinite(v) ? v.toLocaleString("fr-FR", { minimumFractionDigits: 0, maximumFractionDigits: d }) : "—";
export const pct = (v, sign = true) => Number.isFinite(v) ? (sign && v > 0 ? "+" : "") + v.toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " %" : "—";
export const signCls = (v) => (v > 0 ? "up" : v < 0 ? "down" : "");

// Dates locales (jamais toISOString, qui passe en UTC)
export const pad = (n) => String(n).padStart(2, "0");
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => ymd(new Date());
export const parseYmd = (s) => { const [y, m, d] = String(s).split("-").map(Number); return new Date(y, (m || 1) - 1, d || 1); };
export const frDate = (s) => s ? parseYmd(s).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" }) : "—";

const svg = (d) => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const ICONS = {
  edit: svg('<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>'),
  trash: svg('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'),
  pause: svg('<path d="M9 5v14M15 5v14"/>'),
  play: svg('<path d="M7 5l12 7-12 7V5z"/>'),
  user: svg('<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>'),
  chevron: svg('<path d="M6 9l6 6 6-6"/>'),
};

// ISIN : 2 lettres pays + 9 caractères + chiffre de contrôle (Luhn sur les chiffres convertis)
export function isValidIsin(v) {
  const s = String(v || "").toUpperCase();
  if (!/^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(s)) return false;
  const digits = [...s].map((c) => (/[0-9]/.test(c) ? c : String(c.charCodeAt(0) - 55))).join("");
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = +digits[digits.length - 1 - i];
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return sum % 10 === 0;
}
export const looksLikeIsin = (v) => /^[A-Za-z]{2}[A-Za-z0-9]{9}[0-9]$/.test(String(v || "").trim());

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : "id-" + Math.random().toString(36).slice(2) + Date.now().toString(36));

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// Notification éphémère
export function toast(msg, kind = "") {
  const t = document.createElement("div");
  t.className = "toast " + kind;
  t.textContent = msg;
  document.body.appendChild(t);
  requestAnimationFrame(() => t.classList.add("show"));
  setTimeout(() => { t.classList.remove("show"); setTimeout(() => t.remove(), 300); }, 3200);
}

// Dialogue modal maison (alert/confirm sont bloqués dans certains contextes)
export function modal({ title, body, submitLabel = "Enregistrer", danger = false, onOpen, onSubmit, wide = false }) {
  return new Promise((resolve) => {
    const dlg = document.createElement("dialog");
    dlg.className = "modal" + (wide ? " wide" : "");
    dlg.innerHTML = `<form method="dialog" novalidate>
      <header><h2></h2><button type="button" class="icon-btn" data-close aria-label="Fermer">✕</button></header>
      <div class="modal-body">${body}</div>
      <p class="form-error" role="alert" hidden></p>
      <footer><button type="button" class="btn ghost" data-close>Annuler</button>
      <button type="submit" class="btn ${danger ? "danger" : "primary"}">${esc(submitLabel)}</button></footer></form>`;
    dlg.querySelector("h2").textContent = title;
    document.body.appendChild(dlg);
    const form = dlg.querySelector("form");
    const err = dlg.querySelector(".form-error");
    const close = (val) => { dlg.close(); dlg.remove(); resolve(val); };
    dlg.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => close(null)));
    dlg.addEventListener("cancel", (e) => { e.preventDefault(); close(null); });
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      err.hidden = true;
      const btn = form.querySelector("[type=submit]");
      btn.disabled = true;
      try {
        const out = onSubmit ? await onSubmit(form) : true;
        if (out !== false) close(out ?? true);
      } catch (ex) {
        err.textContent = ex.message || String(ex);
        err.hidden = false;
      } finally { btn.disabled = false; }
    });
    dlg.showModal();
    onOpen?.(form);
    form.querySelector("input:not([type=hidden]):not([type=checkbox]),select,textarea")?.focus();
  });
}

export const confirmDialog = (title, text, label = "Supprimer") =>
  modal({ title, body: `<p>${esc(text)}</p>`, submitLabel: label, danger: true });

export function fieldValue(form, name) { return form.elements[name]?.value?.trim() ?? ""; }
export function numValue(form, name) {
  const raw = fieldValue(form, name).replace(/\s/g, "").replace(",", ".");
  if (raw === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new Error("Nombre invalide : " + raw);
  return n;
}
