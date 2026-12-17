// Backend Supabase : authentification e-mail / mot de passe, données en base Postgres (RLS),
// cours via l'Edge Function "market-data".
import { CONFIG } from "../config.js";

const SUPABASE_JS = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm";
let sb = null;
let user = null;
const listeners = new Set();

// Le projet Supabase gratuit se met en veille après une période d'inactivité : pendant son
// réveil (~1 à 2 min), les requêtes échouent (« Failed to fetch », 5xx sans en-têtes CORS).
// On réessaie toutes les 5 s pendant 2 min 30 en prévenant l'utilisateur (événement fp:waking).
async function wakingFetch(input, init) {
  const started = Date.now();
  let warned = false;
  for (;;) {
    try {
      const res = await fetch(input, init);
      if (![502, 503, 504, 520, 522, 526].includes(res.status) || Date.now() - started > 150000) {
        if (warned) window.dispatchEvent(new CustomEvent("fp:waking", { detail: false }));
        return res;
      }
    } catch (e) {
      if (e?.name === "AbortError" || Date.now() - started > 150000) {
        if (warned) window.dispatchEvent(new CustomEvent("fp:waking", { detail: false }));
        throw e;
      }
    }
    if (!warned) { warned = true; window.dispatchEvent(new CustomEvent("fp:waking", { detail: true })); }
    await new Promise((r) => setTimeout(r, 5000));
  }
}

function check({ data, error }) {
  if (error) throw new Error(translate(error.message));
  return data;
}

function translate(msg = "") {
  const m = msg.toLowerCase();
  if (m.includes("invalid login credentials")) return "E-mail ou mot de passe incorrect.";
  if (m.includes("email not confirmed")) return "Ton adresse e-mail n'est pas encore confirmée : clique sur le lien reçu par e-mail.";
  if (m.includes("user already registered")) return "Un compte existe déjà avec cet e-mail.";
  if (m.includes("password should be at least")) return "Le mot de passe est trop court.";
  if (m.includes("rate limit")) return "Trop de tentatives, réessaie dans quelques minutes.";
  if (m.includes("failed to fetch") || m.includes("networkerror")) return "Le serveur ne répond pas : vérifie ta connexion, ou réessaie dans une minute (il se réveille peut-être après une période d'inactivité).";
  return msg;
}

export const supabaseBackend = {
  mode: "supabase",
  async init() {
    const { createClient } = await import(SUPABASE_JS);
    sb = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
      global: { fetch: wakingFetch },
    });
    const { data } = await sb.auth.getSession();
    user = data.session?.user ? { id: data.session.user.id, email: data.session.user.email } : null;
    sb.auth.onAuthStateChange((evt, session) => {
      if (evt === "PASSWORD_RECOVERY") setTimeout(() => window.dispatchEvent(new CustomEvent("fp:password-recovery")), 0);
      const next = session?.user ? { id: session.user.id, email: session.user.email } : null;
      if (next?.id === user?.id && next?.email === user?.email) return;
      user = next;
      listeners.forEach((cb) => cb(user));
    });
  },
  getUser() { return user; },
  onAuth(cb) { listeners.add(cb); return () => listeners.delete(cb); },

  async signUp(email, password) {
    const redirect = location.origin + location.pathname;
    const data = check(await sb.auth.signUp({ email, password, options: { emailRedirectTo: redirect } }));
    return { needsConfirmation: !data.session };
  },
  async signIn(email, password) { check(await sb.auth.signInWithPassword({ email, password })); },
  async signOut() { await sb.auth.signOut(); },
  async updateEmail(email) {
    const data = check(await sb.auth.updateUser({ email }, { emailRedirectTo: location.origin + location.pathname }));
    // Supabase envoie un lien de confirmation : l'adresse ne change qu'après le clic
    return { needsConfirmation: data.user?.email !== email };
  },
  async updatePassword(password) { check(await sb.auth.updateUser({ password })); },
  async resetPassword(email) {
    check(await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname }));
  },

  // ---------- Groupes ----------
  async listGroups() { return check(await sb.from("asset_groups").select("id,name,created_at").order("created_at")); },
  async saveGroup(g) {
    if (g.id) { check(await sb.from("asset_groups").update({ name: g.name }).eq("id", g.id)); return g.id; }
    return check(await sb.from("asset_groups").insert({ name: g.name }).select("id").single()).id;
  },
  async deleteGroup(id) { check(await sb.from("asset_groups").delete().eq("id", id)); },

  // ---------- Actifs ----------
  async listAssets() {
    const rows = check(await sb.from("assets").select("*, asset_group_members(group_id)").order("created_at"));
    return rows.map(({ asset_group_members, ...a }) => ({
      ...a,
      quantity: Number(a.quantity), unit_price: Number(a.unit_price),
      manual_price: a.manual_price == null ? null : Number(a.manual_price),
      staking_apy: a.staking_apy == null ? null : Number(a.staking_apy),
      purchase_fees: Number(a.purchase_fees ?? 0),
      ter: a.ter == null ? null : Number(a.ter),
      group_ids: (asset_group_members ?? []).map((m) => m.group_id),
    }));
  },
  async saveAsset(a, groupIds) {
    const { id, group_ids, created_at, user_id, ...row } = a;
    let assetId = id;
    if (id) check(await sb.from("assets").update(row).eq("id", id));
    else assetId = check(await sb.from("assets").insert(row).select("id").single()).id;
    if (groupIds) {
      check(await sb.from("asset_group_members").delete().eq("asset_id", assetId));
      if (groupIds.length) check(await sb.from("asset_group_members").insert(groupIds.map((g) => ({ asset_id: assetId, group_id: g }))));
    }
    return assetId;
  },
  async setMembership(assetId, groupId, on) {
    if (on) check(await sb.from("asset_group_members").upsert({ asset_id: assetId, group_id: groupId }));
    else check(await sb.from("asset_group_members").delete().eq("asset_id", assetId).eq("group_id", groupId));
  },
  async deleteAsset(id) { check(await sb.from("assets").delete().eq("id", id)); },

  // ---------- Budget ----------
  async listBudget() {
    return check(await sb.from("budget_items").select("*").order("created_at")).map((b) => ({ ...b, amount: Number(b.amount) }));
  },
  async saveBudget(item) {
    const { id, created_at, user_id, ...row } = item;
    if (id) check(await sb.from("budget_items").update(row).eq("id", id));
    else check(await sb.from("budget_items").insert(row));
  },
  async deleteBudget(id) { check(await sb.from("budget_items").delete().eq("id", id)); },

  // ---------- Comptes ----------
  async listAccounts() {
    return check(await sb.from("accounts").select("*").order("created_at"))
      .map((a) => ({ ...a, tax_rate: a.tax_rate == null ? null : Number(a.tax_rate) }));
  },
  async saveAccount(a) {
    const { id, created_at, user_id, ...row } = a;
    if (id) { check(await sb.from("accounts").update(row).eq("id", id)); return id; }
    return check(await sb.from("accounts").insert(row).select("id").single()).id;
  },
  async deleteAccount(id) { check(await sb.from("accounts").delete().eq("id", id)); },
  async listAccountEntries() {
    const n = (v) => (v == null ? null : Number(v));
    return check(await sb.from("account_entries").select("*").order("entry_date"))
      .map((e) => ({ ...e, amount: Number(e.amount), fees: Number(e.fees), cost_basis: n(e.cost_basis), gain: n(e.gain), quantity: n(e.quantity), price: n(e.price) }));
  },
  async saveAccountEntry(e) {
    const { id, created_at, user_id, ...row } = e;
    if (id) { check(await sb.from("account_entries").update(row).eq("id", id)); return id; }
    return check(await sb.from("account_entries").insert(row).select("id").single()).id;
  },
  async deleteAccountEntry(id) { check(await sb.from("account_entries").delete().eq("id", id)); },

  // ---------- Marché ----------
  async searchSymbols(query) {
    const data = check(await sb.functions.invoke(CONFIG.MARKET_FUNCTION, { body: { action: "search", query } }));
    return data.results ?? [];
  },
  async history(symbols, range) {
    if (!symbols.length) return { series: {}, errors: {} };
    return check(await sb.functions.invoke(CONFIG.MARKET_FUNCTION, { body: { action: "history", symbols, range } }));
  },

  async seedExample() { throw new Error("Les données d'exemple ne sont disponibles qu'en mode démo."); },
};
