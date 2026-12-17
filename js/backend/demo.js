// Backend de démonstration : comptes et données stockés dans le navigateur (localStorage),
// cours simulés. Sert à tester l'application sans Supabase (artefact, développement local).
// Même interface que backend/supabase.js.
import { uid } from "../util.js";
import { demoSearch, demoHistory } from "../market-demo.js";
import { computeFee } from "../brokers.js";

const KEY = "finance-panel-demo-v1";
let mem = null; // repli si localStorage indisponible

function load() {
  try { const raw = localStorage.getItem(KEY); if (raw) return JSON.parse(raw); } catch {}
  return mem ?? { users: {}, data: {}, session: null };
}
function save(db) { mem = db; try { localStorage.setItem(KEY, JSON.stringify(db)); } catch {} }

async function hash(pw) {
  try {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("fp-demo:" + pw));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch { return "plain:" + pw; }
}

const listeners = new Set();
const emit = (u) => listeners.forEach((cb) => cb(u));
const delay = (ms = 120) => new Promise((r) => setTimeout(r, ms));

function userData(db, userId) {
  const d = (db.data[userId] ??= { groups: [], assets: [], members: [], budget: [] });
  d.accounts ??= [];
  d.entries ??= [];
  return d;
}
function current() {
  const db = load();
  if (!db.session) throw new Error("Non connecté");
  return { db, d: userData(db, db.session) };
}

export const demoBackend = {
  mode: "demo",
  async init() {},
  getUser() {
    const db = load();
    if (!db.session) return null;
    const email = Object.keys(db.users).find((e) => db.users[e].id === db.session);
    return email ? { id: db.session, email } : null;
  },
  onAuth(cb) { listeners.add(cb); return () => listeners.delete(cb); },

  async signUp(email, password) {
    await delay();
    const db = load();
    email = email.toLowerCase();
    if (db.users[email]) throw new Error("Un compte existe déjà avec cet e-mail.");
    if (password.length < 8) throw new Error("Le mot de passe doit contenir au moins 8 caractères.");
    const id = uid();
    db.users[email] = { id, pw: await hash(password) };
    db.session = id;
    save(db);
    emit(this.getUser());
    return { needsConfirmation: false };
  },
  async signIn(email, password) {
    await delay();
    const db = load();
    const u = db.users[email.toLowerCase()];
    if (!u || u.pw !== (await hash(password))) throw new Error("E-mail ou mot de passe incorrect.");
    db.session = u.id;
    save(db);
    emit(this.getUser());
  },
  async signOut() { const db = load(); db.session = null; save(db); emit(null); },
  async updatePassword(password) {
    const db = load();
    const email = Object.keys(db.users).find((e) => db.users[e].id === db.session);
    if (!email) throw new Error("Non connecté");
    db.users[email].pw = await hash(password);
    save(db);
  },
  async updateEmail(email) {
    const db = load();
    email = email.toLowerCase();
    const old = Object.keys(db.users).find((e) => db.users[e].id === db.session);
    if (!old) throw new Error("Non connecté");
    if (db.users[email]) throw new Error("Un compte existe déjà avec cet e-mail.");
    db.users[email] = db.users[old];
    delete db.users[old];
    save(db);
    emit(this.getUser());
    return { needsConfirmation: false };
  },
  async resetPassword() { throw new Error("En mode démo, il n'y a pas d'envoi d'e-mail : crée simplement un nouveau compte."); },

  // ---------- Groupes ----------
  async listGroups() { const { d } = current(); return d.groups.slice().sort((a, b) => a.created_at.localeCompare(b.created_at)); },
  async saveGroup(g) {
    const { db, d } = current();
    let id = g.id;
    if (id) Object.assign(d.groups.find((x) => x.id === id) ?? {}, { name: g.name });
    else { id = uid(); d.groups.push({ id, name: g.name, created_at: new Date().toISOString() }); }
    save(db);
    return id;
  },
  async deleteGroup(id) {
    const { db, d } = current();
    d.groups = d.groups.filter((g) => g.id !== id);
    d.members = d.members.filter((m) => m.group_id !== id);
    save(db);
  },

  // ---------- Actifs ----------
  async listAssets() {
    const { d } = current();
    return d.assets
      .slice().sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((a) => ({ ...a, group_ids: d.members.filter((m) => m.asset_id === a.id).map((m) => m.group_id) }));
  },
  async saveAsset(a, groupIds) {
    const { db, d } = current();
    const { group_ids, ...row } = a;
    let id = row.id;
    if (id) Object.assign(d.assets.find((x) => x.id === id), row);
    else { id = uid(); d.assets.push({ ...row, id, created_at: new Date().toISOString() }); }
    if (groupIds) {
      d.members = d.members.filter((m) => m.asset_id !== id);
      groupIds.forEach((g) => d.members.push({ asset_id: id, group_id: g }));
    }
    save(db);
    return id;
  },
  async setMembership(assetId, groupId, on) {
    const { db, d } = current();
    d.members = d.members.filter((m) => !(m.asset_id === assetId && m.group_id === groupId));
    if (on) d.members.push({ asset_id: assetId, group_id: groupId });
    save(db);
  },
  async deleteAsset(id) {
    const { db, d } = current();
    d.assets = d.assets.filter((a) => a.id !== id);
    d.members = d.members.filter((m) => m.asset_id !== id);
    d.entries.forEach((e) => { if (e.asset_id === id) e.asset_id = null; });
    save(db);
  },

  // ---------- Budget ----------
  async listBudget() { const { d } = current(); return d.budget.slice(); },
  async saveBudget(item) {
    const { db, d } = current();
    if (item.id) Object.assign(d.budget.find((x) => x.id === item.id), item);
    else d.budget.push({ ...item, id: uid(), created_at: new Date().toISOString() });
    save(db);
  },
  async deleteBudget(id) { const { db, d } = current(); d.budget = d.budget.filter((b) => b.id !== id); save(db); },

  // ---------- Comptes ----------
  async listAccounts() { const { d } = current(); return d.accounts.slice().sort((a, b) => a.created_at.localeCompare(b.created_at)); },
  async saveAccount(a) {
    const { db, d } = current();
    let id = a.id;
    if (id) Object.assign(d.accounts.find((x) => x.id === id), a);
    else { id = uid(); d.accounts.push({ ...a, id, created_at: new Date().toISOString() }); }
    save(db);
    return id;
  },
  async deleteAccount(id) {
    const { db, d } = current();
    d.accounts = d.accounts.filter((a) => a.id !== id);
    d.entries = d.entries.filter((e) => e.account_id !== id);
    d.assets.forEach((x) => { if (x.account_id === id) x.account_id = null; });
    save(db);
  },
  async listAccountEntries() { const { d } = current(); return d.entries.slice(); },
  async saveAccountEntry(e) {
    const { db, d } = current();
    if (!d.accounts.some((a) => a.id === e.account_id)) throw new Error("Compte introuvable.");
    let id = e.id;
    if (id) Object.assign(d.entries.find((x) => x.id === id), e);
    else { id = uid(); d.entries.push({ ...e, id, created_at: new Date().toISOString() }); }
    save(db);
    return id;
  },
  async deleteAccountEntry(id) { const { db, d } = current(); d.entries = d.entries.filter((e) => e.id !== id); save(db); },

  // ---------- Marché ----------
  async searchSymbols(q) { await delay(80); return demoSearch(q); },
  async history(symbols, range) { await delay(150); return demoHistory(symbols, range); },

  // ---------- Données d'exemple ----------
  // « Portefeuille » et « Comptes » chargent le même exemple cohérent : actifs rangés dans des
  // comptes, et achats / ventes enregistrés comme ordres reliés aux actifs.
  async seedExample(part) {
    const { db, d } = current();
    if (part === "budget") return this._seedBudget(db, d);
    return this._seedAll(db, d);
  },
  _seedAll(db, d) {
    const now = () => new Date().toISOString();
    const accByName = (n) => d.accounts.find((a) => a.name === n)?.id;
    const acc = (name, account_type, broker, broker_offer, opened_on) => accByName(name) ?? (() => {
      const id = uid();
      d.accounts.push({ id, name, account_type, broker, broker_offer, opened_on, tax_rate: null, notes: "", created_at: now() });
      return id;
    })();
    const pea = acc("PEA Boursorama", "pea", "BoursoBank (Boursorama)", "boursobank:decouverte", "2019-04-02");
    const cto = acc("Compte-titres", "cto", "Trade Republic", "traderepublic:standard", "2023-01-10");
    const cry = acc("Crypto", "crypto", "Kraken", "kraken:simple", "2024-01-20");
    const av = acc("Assurance-vie Linxea", "av", "Linxea Spirit 2", null, "2021-06-15");
    const offer = { [pea]: ["boursobank:decouverte", "pea"], [cto]: ["traderepublic:standard", "cto"], [cry]: ["kraken:simple", "crypto"] };

    const grp = (name) => d.groups.find((g) => g.name === name)?.id ?? (() => { const id = uid(); d.groups.push({ id, name, created_at: now() }); return id; })();
    const gPea = grp("PEA"), gTech = grp("Tech US"), gCry = grp("Crypto");
    const entry = (account_id, kind, entry_date, x = {}) =>
      d.entries.push({ id: uid(), account_id, kind, entry_date, label: "", side: null, market: null, amount: 0, fees: 0, cost_basis: null, gain: null, category: null, tax_year: null, asset_id: null, quantity: null, price: null, notes: "", ...x, created_at: now() });

    // Actif + ses ordres : [date, sens, quantité, prix (devise), taux de change]
    const asset = (account_id, symbol, isin, name, asset_type, currency, groups, orders, extra = {}) => {
      if (d.assets.some((x) => x.symbol === symbol)) return;
      const id = uid();
      let qty = 0;
      for (const [, side, q] of orders) qty += side === "sell" ? -q : q;
      const [d0, , q0, p0] = orders[0];
      d.assets.push({ id, account_id, symbol, isin, name, asset_type, currency, quantity: qty, unit_price: p0, manual_price: null, purchase_date: d0,
        staking_apy: null, staking_since: null, purchase_fees: 0, ter: null, notes: "", ...extra, created_at: now() });
      groups.forEach((g) => d.members.push({ asset_id: id, group_id: g }));
      const market = asset_type === "crypto" ? "crypto" : /\.PA$/.test(symbol) ? "eu" : "us";
      for (const [date, side, q, p, fx = 1] of orders) {
        const amount = Math.round(q * p * fx * 100) / 100;
        const [key, type] = offer[account_id];
        entry(account_id, "order", date, { side, market, label: name, asset_id: id, quantity: q, price: p, amount, fees: computeFee(key, market, amount, type, symbol) ?? 0 });
      }
    };
    asset(pea, "CW8.PA", "LU1681043599", "Amundi MSCI World", "etf", "EUR", [gPea], [["2024-03-12", "buy", 20, 480]], { ter: 0.38 });
    asset(pea, "ESE.PA", "FR0011550185", "BNP Paribas Easy S&P 500", "etf", "EUR", [gPea], [["2024-07-01", "buy", 120, 24.5]], { ter: 0.15 });
    asset(pea, "MC.PA", "FR0000121014", "LVMH", "action", "EUR", [gPea], [["2026-03-04", "buy", 4, 690]]);
    asset(pea, "AI.PA", "FR0000120073", "Air Liquide", "action", "EUR", [gPea], [["2023-11-20", "buy", 20, 165], ["2025-02-18", "sell", 10, 190]]);
    asset(cto, "AAPL", "US0378331005", "Apple", "action", "USD", [gTech], [["2024-01-15", "buy", 20, 190, 0.92], ["2026-04-22", "sell", 5, 215, 0.86]]);
    asset(cto, "NVDA", "US67066G1040", "NVIDIA", "action", "USD", [gTech], [["2024-06-03", "buy", 43, 95, 0.92], ["2025-05-20", "sell", 10, 125, 0.88], ["2026-10-08", "sell", 8, 180, 0.86]]);
    asset(cry, "BTC-USD", null, "Bitcoin", "crypto", "USD", [gCry], [["2024-02-01", "buy", 0.07, 40000, 0.92], ["2026-06-12", "sell", 0.02, 95000, 0.86]]);
    asset(cry, "ETH-USD", null, "Ethereum (staking)", "crypto", "USD", [gCry], [["2025-03-03", "buy", 1.5, 2400, 0.95]], { staking_apy: 3.2, staking_since: "2025-03-03" });

    if (!d.entries.some((e) => e.kind === "deposit")) {
      [["2023-11-15", 4000], ["2024-03-01", 10000], ["2024-06-20", 3000], ["2026-03-01", 2800]].forEach(([dt, v]) => entry(pea, "deposit", dt, { amount: v, label: "Virement" }));
      entry(cto, "deposit", "2023-01-10", { amount: 10000, label: "Virement" });
      entry(cry, "deposit", "2024-01-25", { amount: 6000, label: "Virement SEPA" });
      [["2021-06-15", 10000], ["2023-06-15", 5000]].forEach(([dt, v]) => entry(av, "deposit", dt, { amount: v, label: "Versement" }));
      entry(pea, "dividend", "2025-05-20", { amount: 32, label: "Dividende Air Liquide", asset_id: d.assets.find((x) => x.symbol === "AI.PA")?.id ?? null });
      entry(cto, "dividend", "2025-05-15", { amount: 3.6, label: "Dividende Apple", asset_id: d.assets.find((x) => x.symbol === "AAPL")?.id ?? null });
      entry(cto, "dividend", "2026-05-14", { amount: 3.9, label: "Dividende Apple", asset_id: d.assets.find((x) => x.symbol === "AAPL")?.id ?? null });
      entry(pea, "withdrawal", "2026-09-15", { label: "Retrait partiel", amount: 3000, gain: 820 });
      entry(cto, "order", "2025-11-03", { market: "us", side: "sell", label: "Tesla (acheté ailleurs)", amount: 640, fees: 1, cost_basis: 910 });
      entry(cto, "fee", "2025-12-31", { category: "Frais de change", label: "Conversion EUR/USD", amount: 7.4 });
      entry(cto, "tax", "2026-09-10", { tax_year: 2025, label: "Avis d'imposition 2026", amount: 1 });
      entry(av, "fee", "2025-12-31", { category: "Frais de gestion", label: "Frais de gestion annuels (0,5 %)", amount: 62 });
      entry(av, "fee", "2026-12-01", { category: "Frais de gestion", label: "Frais de gestion annuels (0,5 %)", amount: 71 });
    }
    save(db);
  },
  _seedBudget(db, d) {
    const b = (kind, label, amount, frequency, category, start_date) =>
      d.budget.push({ id: uid(), kind, label, amount, frequency, category, start_date, end_date: null, active: true, notes: "", created_at: new Date().toISOString() });
    b("income", "Salaire", 2850, "monthly", "Salaire", "2025-01-28");
    b("income", "Loyer perçu (studio)", 520, "monthly", "Immobilier", "2025-01-05");
    b("income", "Prime annuelle", 2400, "yearly", "Salaire", "2025-03-31");
    b("expense", "Loyer", 980, "monthly", "Logement", "2025-01-01");
    b("expense", "Électricité", 68, "monthly", "Logement", "2025-01-12");
    b("expense", "Assurance auto", 210, "quarterly", "Transport", "2025-01-15");
    b("subscription", "Netflix", 13.49, "monthly", "Loisirs", "2024-06-17");
    b("subscription", "Spotify", 11.12, "monthly", "Loisirs", "2023-10-04");
    b("subscription", "Forfait mobile", 15.99, "monthly", "Télécom", "2024-02-22");
    b("subscription", "Box internet", 29.99, "monthly", "Télécom", "2024-02-09");
    b("subscription", "Salle de sport", 34.9, "monthly", "Santé", "2025-09-01");
    b("subscription", "Amazon Prime", 69.9, "yearly", "Shopping", "2025-04-14");
    b("subscription", "iCloud 200 Go", 2.99, "monthly", "Télécom", "2023-05-30");
    save(db);
  },
};
