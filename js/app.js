// Point d'entrée : choix du backend, écran de connexion, navigation par hash entre les pages.
import { createBackend } from "./backend/index.js";
import { esc, $, toast, modal, ICONS } from "./util.js";
import { renderAuth } from "./pages/auth.js";
import { VERSION, REPO } from "./version.js";
import { renderPortfolio } from "./pages/portfolio.js";
import { renderTracking } from "./pages/tracking.js";
import { renderBudget } from "./pages/budget.js";
import { renderAccounts } from "./pages/accounts.js";

const ROUTES = {
  portefeuille: { title: "Portefeuille", render: renderPortfolio },
  suivi: { title: "Suivi des cours", render: renderTracking },
  comptes: { title: "Comptes", render: renderAccounts },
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
      <a class="version" id="version" href="https://github.com/${REPO}/commits/main" target="_blank" rel="noopener" data-tip="Version ${VERSION}">v${VERSION}</a>
      <nav class="nav" aria-label="Pages">
        ${Object.entries(ROUTES).map(([k, r]) => `<a href="#${k}" data-route="${k}">${r.title}</a>`).join("")}
      </nav>
      <div class="account">
        <button class="btn small" id="account-btn" aria-haspopup="menu" aria-expanded="false" aria-controls="account-menu">${ICONS.gear}<span>Paramètres</span>${ICONS.chevron}</button>
        <div class="account-menu" id="account-menu" role="menu" hidden>
          <div class="account-who"><span class="small muted">Connecté en tant que</span><b id="account-email"></b></div>
          <button role="menuitem" data-acc="email">Modifier l'adresse e-mail</button>
          <button role="menuitem" data-acc="password">Modifier le mot de passe</button>
          <hr>
          <button role="menuitem" data-acc="export">Exporter mes données (Excel)</button>
          <button role="menuitem" data-acc="import">Importer un fichier Excel</button>
          <hr>
          <button role="menuitem" data-acc="logout" class="danger-item">Se déconnecter</button>
        </div>
      </div>
    </div>
    ${backend.mode === "demo" ? `<div class="demo-strip">Mode démo : les comptes et données restent dans ce navigateur, les cours sont simulés.</div>` : ""}
    </header>
    <main id="page"></main>`;
  $("#account-email").textContent = user.email;
  bindVersion();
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

// Au survol de la version : commit qui a modifié js/version.js en dernier (API GitHub publique,
// 60 requêtes/h par IP : résultat gardé en sessionStorage).
function bindVersion() {
  const el = $("#version");
  const KEY = "finance-panel-commit:" + VERSION;
  let loading = false;
  const show = (c) => {
    const when = new Date(c.date).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
    el.dataset.tip = `Version ${VERSION} · commit ${c.sha.slice(0, 7)} du ${when}`;
    el.href = c.url;
    el.setAttribute("aria-label", el.dataset.tip);
  };
  try { const c = JSON.parse(sessionStorage.getItem(KEY)); if (c) return show(c); } catch {}
  const load = async () => {
    if (loading) return;
    loading = true;
    el.dataset.tip = `Version ${VERSION} · recherche du commit…`;
    try {
      const r = await fetch(`https://api.github.com/repos/${REPO}/commits?path=js/version.js&per_page=1`, { headers: { Accept: "application/vnd.github+json" } });
      if (!r.ok) throw new Error(r.status);
      const [c] = await r.json();
      const info = { sha: c.sha, date: c.commit.committer.date, url: c.html_url };
      try { sessionStorage.setItem(KEY, JSON.stringify(info)); } catch {}
      show(info);
    } catch {
      el.dataset.tip = `Version ${VERSION} · commit indisponible${backend.mode === "demo" ? " en mode démo" : ""}`;
      loading = false;
    }
  };
  el.addEventListener("mouseenter", load);
  el.addEventListener("focus", load);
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
    else if (act === "export") exportExcel();
    else if (act === "import") import("./import.js").then((m) => m.importDialog(backend)).catch((e) => toast("Import indisponible : " + e.message, "error"));
  });
}

async function exportExcel() {
  toast("Préparation du fichier Excel…");
  try {
    const { downloadExport } = await import("./export.js");
    const name = await downloadExport(backend);
    toast(`Fichier ${name} enregistré`);
  } catch (e) {
    if (e?.code === "declined") return;
    console.error(e);
    toast("Export impossible : " + (e?.message || e), "error");
  }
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
    // Tableaux empilés sur mobile : chaque cellule reçoit l'intitulé de sa colonne (data-l)
    new MutationObserver(() => {
      for (const c of document.querySelectorAll(".stack td:not([data-l])")) {
        let i = 0, p = c;
        while ((p = p.previousElementSibling)) i += p.colSpan;
        c.dataset.l = c.closest("table").tHead?.rows[0]?.cells[i]?.textContent.trim() || "";
      }
    }).observe(document.body, { childList: true, subtree: true });
    window.addEventListener("fp:password-recovery", () => changePassword(true));
    window.addEventListener("fp:waking", (e) => {
      let el = document.getElementById("waking");
      if (!e.detail) { el?.remove(); return; }
      if (el) return;
      el = Object.assign(document.createElement("div"), { id: "waking", className: "waking", role: "status",
        textContent: "Le serveur se réveille après une période d'inactivité, ça peut prendre jusqu'à 2 minutes…" });
      document.body.appendChild(el);
    });
    window.addEventListener("unhandledrejection", (e) => toast(e.reason?.message || "Erreur inattendue", "error"));
  })();
}
