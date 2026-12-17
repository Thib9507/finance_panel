// Écran de connexion / création de compte (e-mail + mot de passe).
import { esc, $ } from "../util.js";

const ART = `<svg viewBox="0 0 480 240" role="img" aria-label="Courbe de portefeuille en hausse">
  <defs><linearGradient id="ag" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
  <g stroke="#fff" stroke-opacity=".18">${[40, 90, 140, 190].map((y) => `<line x1="0" x2="480" y1="${y}" y2="${y}"/>`).join("")}</g>
  <path d="M0 190 L40 176 L80 182 L120 150 L160 158 L200 120 L240 128 L280 96 L320 104 L360 70 L400 78 L440 44 L480 36 L480 240 L0 240Z" fill="url(#ag)"/>
  <path d="M0 190 L40 176 L80 182 L120 150 L160 158 L200 120 L240 128 L280 96 L320 104 L360 70 L400 78 L440 44 L480 36" fill="none" stroke="#fff" stroke-width="3" stroke-linejoin="round"/>
  <path d="M0 214 L60 206 L120 210 L180 196 L240 200 L300 186 L360 190 L420 176 L480 170" fill="none" stroke="#ffe08a" stroke-width="2" stroke-dasharray="6 6"/>
  <circle cx="440" cy="44" r="6" fill="#fff"/><circle cx="440" cy="44" r="12" fill="none" stroke="#fff" stroke-opacity=".5"/>
</svg>`;

export function renderAuth(root, { backend }) {
  let mode = "login"; // login | signup | reset
  root.innerHTML = `
  <div class="auth">
    <div class="auth-art">
      <div><h1>Tes finances, sur une seule page.</h1>
      <p>Portefeuille d'actifs et groupes, suivi des cours des actions, ETF et cryptos, frais et impôts de tes comptes, abonnements et revenus du mois.</p></div>
      ${ART}
    </div>
    <div class="auth-form">
      <div><h2 id="auth-title"></h2><p class="muted small" id="auth-sub" style="margin-top:6px"></p></div>
      ${backend.mode === "demo" ? `<p class="notice">Mode démo : crée un compte de test avec n'importe quel e-mail. Tout reste stocké dans ce navigateur.</p>` : ""}
      <form id="auth-form" novalidate>
        <label class="field"><span>E-mail</span><input type="email" name="email" autocomplete="email" required></label>
        <label class="field" id="pw-field"><span>Mot de passe</span><input type="password" name="password" autocomplete="current-password" minlength="8" required></label>
        <label class="field" id="pw2-field"><span>Confirme le mot de passe</span><input type="password" name="password2" autocomplete="new-password" minlength="8"></label>
        <p class="form-error" role="alert" hidden></p>
        <p class="notice" id="auth-ok" hidden></p>
        <button class="btn primary" type="submit" id="auth-submit"></button>
      </form>
      <div class="switch" id="auth-switch"></div>
    </div>
  </div>`;

  const form = $("#auth-form", root);
  const err = $(".form-error", form);
  const ok = $("#auth-ok", root);

  function paint() {
    const t = { login: ["Connexion", "Content de te revoir.", "Se connecter"], signup: ["Créer un compte", "Un e-mail et un mot de passe d'au moins 8 caractères suffisent.", "Créer mon compte"], reset: ["Mot de passe oublié", "On t'envoie un lien pour en choisir un nouveau.", "Envoyer le lien"] }[mode];
    $("#auth-title", root).textContent = t[0];
    $("#auth-sub", root).textContent = t[1];
    $("#auth-submit", root).textContent = t[2];
    $("#pw-field", root).hidden = mode === "reset";
    $("#pw2-field", root).hidden = mode !== "signup";
    form.password.autocomplete = mode === "signup" ? "new-password" : "current-password";
    err.hidden = true; ok.hidden = true;
    const sw = $("#auth-switch", root);
    sw.innerHTML = mode === "login"
      ? `Pas encore de compte ? <button type="button" data-m="signup">Créer un compte</button><br><button type="button" data-m="reset">Mot de passe oublié ?</button>`
      : `Déjà inscrit ? <button type="button" data-m="login">Se connecter</button>`;
    sw.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => { mode = b.dataset.m; paint(); }));
  }
  paint();

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    err.hidden = true; ok.hidden = true;
    const email = form.email.value.trim();
    const pw = form.password.value;
    const fail = (m) => { err.textContent = m; err.hidden = false; };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("Adresse e-mail invalide.");
    if (mode !== "reset" && pw.length < 8) return fail("Le mot de passe doit contenir au moins 8 caractères.");
    if (mode === "signup" && pw !== form.password2.value) return fail("Les deux mots de passe ne correspondent pas.");
    const btn = $("#auth-submit", root);
    btn.disabled = true;
    try {
      if (mode === "login") await backend.signIn(email, pw);
      else if (mode === "signup") {
        const r = await backend.signUp(email, pw);
        if (r.needsConfirmation) { ok.innerHTML = `Compte créé. Un e-mail de confirmation a été envoyé à <b>${esc(email)}</b> : clique sur le lien puis connecte-toi.`; ok.hidden = false; }
      } else {
        await backend.resetPassword(email);
        ok.textContent = "Si un compte existe pour cette adresse, un lien de réinitialisation vient d'être envoyé.";
        ok.hidden = false;
      }
    } catch (ex) { fail(ex.message || String(ex)); }
    finally { btn.disabled = false; }
  });
}
