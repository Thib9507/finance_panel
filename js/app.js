// Point d'entrée : choix du backend, écran de connexion, navigation par hash entre les pages.
import { createBackend } from "./backend/index.js";
import { esc, $, toast, modal, ICONS } from "./util.js";
import { renderAuth } from "./pages/auth.js";
import { renderPortfolio } from "./pages/portfolio.js";
import { renderTracking } from "./pages/tracking.js";
import { renderBudget } from "./pages/budget.js";

const ROUTES = {
  portefeuille: { title: "Portefeuille", render: renderPortfolio },
  suivi: { title: "Suivi des cours", render: renderTracking },
  budget: { title: "Budget", render: renderBudget },
};
const DEFAULT_ROUTE = "portefeuille";

const LOGO = `<svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="7" fill="var(--teal)"/><path d="M6 22l6-7 5 4 9-10" stroke="var(--bg)" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

let backend;
let cleanup = null;
const app = document.getElementById("app");

function currentRoute() {
  const h = location.hash.replace(/^#/, "");
  return ROUTES[h] ? h : DEFAULT_ROUTE;
}

function renderShell(user) {
  app.innerHTML = `
    <header class="topbar"><div class="topbar-in">
      <a class="brand" href="#portefeuille">${LOGO}<span>Panel finance</span></a>
      <nav class="nav" aria-label="Pages">
        ${Object.entries(ROUTES).map(([k, r]) => `<a href="#${k}" data-route="${k}">${r.title}</a>`).join("")}
      </nav>
      <div class="account">
        <button class="btn small" id="account-btn" aria-haspopup="menu" aria-expanded="false" aria-controls="account-menu">${ICONS.user}<span>Compte</span>${ICONS.chevron}</button>
        <div class="account-menu" id="account-menu" role="menu" hidden>
          <div class="account-who"><span class="small muted">Connecté en tant que</span><b id="account-email"></b></div>
          <button role="menuitem" data-acc="email">Modifier l'adresse e-mail</button>
          <button role="menuitem" data-acc="password">Modifier le mot de passe</button>
          <hr>
          <button role="menuitem" data-acc="logout" class="danger-item">Se déconnecter</button>
        </div>
      </div>
    </div>
    ${backend.mode === "demo" ? `<div class="demo-strip">Mode démo : les comptes et données restent dans ce navigateur, les cours sont simulés.</div>` : ""}
    </header>
    <main id="page"></main>`;
  $("#account-email").textContent = user.email;
  bindAccountMenu();
  renderRoute();
}

async function renderRoute() {
  const page = $("#page");
  if (!page) return;
  const key = currentRoute();
  document.querySelectorAll(".nav a").forEach((a) => {
    if (a.dataset.route === key) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
  document.title = `${ROUTES[key].title} · Panel finance`;
  if (typeof cleanup === "function") cleanup();
  cleanup = null;
  page.innerHTML = `<p class="loading">Chargement…</p>`;
  try {
    cleanup = await ROUTES[key].render(page, { backend, go: (r) => (location.hash = r) });
  } catch (e) {
    console.error(e);
    page.innerHTML = `<div class="empty"><h3>Impossible de charger la page</h3><p>${esc(e.message || e)}</p></div>`;
  }
}

function bindAccountMenu() {
  const btn = $("#account-btn"), menu = $("#account-menu");
  const items = () => [...menu.querySelectorAll("[role=menuitem]")];
  const open = (focusFirst) => { menu.hidden = false; btn.setAttribute("aria-expanded", "true"); if (focusFirst) items()[0].focus(); };
  const close = (refocus) => { menu.hidden = true; btn.setAttribute("aria-expanded", "false"); if (refocus) btn.focus(); };
  btn.addEventListener("click", () => (menu.hidden ? open(false) : close(false)));
  btn.addEventListener("keydown", (e) => { if (e.key === "ArrowDown") { e.preventDefault(); open(true); } });
  menu.addEventListener("keydown", (e) => {
    const list = items(), i = list.indexOf(document.activeElement);
    if (e.key === "Escape") { e.preventDefault(); close(true); }
    else if (e.key === "ArrowDown") { e.preventDefault(); list[(i + 1) % list.length].focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); list[(i - 1 + list.length) % list.length].focus(); }
  });
  document.addEventListener("click", (e) => { if (!menu.hidden && !e.target.closest(".account")) close(false); });
  menu.addEventListener("click", (e) => {
    const act = e.target.closest("[data-acc]")?.dataset.acc;
    if (!act) return;
    close(false);
    if (act === "logout") backend.signOut();
    else if (act === "password") changePassword();
    else if (act === "email") changeEmail();
  });
}

async function changeEmail() {
  const user = backend.getUser();
  const res = await modal({
    title: "Modifier l'adresse e-mail",
    submitLabel: "Enregistrer",
    body: `<p class="small muted">Adresse actuelle : <b>${esc(user.email)}</b></p>
      <label class="field"><span>Nouvelle adresse e-mail</span><input type="email" name="email" autocomplete="email" required></label>`,
    onSubmit: async (form) => {
      const email = form.email.value.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Adresse e-mail invalide.");
      if (email === user.email.toLowerCase()) throw new Error("C'est déjà ton adresse actuelle.");
      return await backend.updateEmail(email);
    },
  });
  if (!res) return;
  if (res.needsConfirmation) toast("Un lien de confirmation a été envoyé : l'adresse changera après le clic.");
  else { toast("Adresse e-mail modifiée"); const el = $("#account-email"); if (el) el.textContent = backend.getUser().email; }
}

async function changePassword(recovery = false) {
  const ok = await modal({
    title: recovery ? "Choisis un nouveau mot de passe" : "Changer le mot de passe",
    submitLabel: "Enregistrer",
    body: `<label class="field"><span>Nouveau mot de passe</span><input type="password" name="pw" autocomplete="new-password" minlength="8" required></label>
      <label class="field"><span>Confirmation</span><input type="password" name="pw2" autocomplete="new-password" minlength="8" required></label>`,
    onSubmit: async (form) => {
      const pw = form.pw.value;
      if (pw.length < 8) throw new Error("Au moins 8 caractères.");
      if (pw !== form.pw2.value) throw new Error("Les deux mots de passe ne correspondent pas.");
      await backend.updatePassword(pw);
      return true;
    },
  });
  if (ok) toast("Mot de passe modifié");
}

function renderForUser(user) {
  if (typeof cleanup === "function") cleanup();
  cleanup = null;
  if (user) renderShell(user);
  else renderAuth(app, { backend });
}

{
  (async () => {
    try {
      backend = await createBackend();
    } catch (e) {
      console.error(e);
      app.innerHTML = `<main><div class="empty"><h3>Connexion au serveur impossible</h3><p>${esc(e.message || e)}</p>
        <p class="small" style="margin-top:10px">Vérifie ta connexion puis recharge la page.</p></div></main>`;
      return;
    }
    backend.onAuth(renderForUser);
    renderForUser(backend.getUser());
    window.addEventListener("hashchange", () => { if (backend.getUser()) renderRoute(); });
    window.addEventListener("fp:password-recovery", () => changePassword(true));
    window.addEventListener("unhandledrejection", (e) => toast(e.reason?.message || "Erreur inattendue", "error"));
  })();
}
