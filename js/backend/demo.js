// Backend de démonstration : comptes et données stockés dans le navigateur (localStorage),
// cours simulés. Sert à tester l'application sans Supabase (artefact, développement local).
// Même interface que backend/supabase.js.
import { uid } from "../util.js";
import { demoSearch, demoHistory } from "../market-demo.js";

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
  db.data[userId] ??= { groups: [], assets: [], members: [], budget: [] };
  return db.data[userId];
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

  // ---------- Marché ----------
  async searchSymbols(q) { await delay(80); return demoSearch(q); },
  async history(symbols, range) { await delay(150); return demoHistory(symbols, range); },

  // ---------- Données d'exemple ----------
  async seedExample(part) {
    const { db, d } = current();
    if (part === "budget") return this._seedBudget(db, d);
    const g = (name) => { const id = uid(); d.groups.push({ id, name, created_at: new Date().toISOString() }); return id; };
    const gPea = g("PEA"), gTech = g("Tech US"), gRef = g("Valeurs refuges");
    const a = (symbol, isin, name, asset_type, currency, quantity, unit_price, purchase_date, groups, stake, fees = 0, ter = null) => {
      const id = uid();
      d.assets.push({ id, symbol, isin, name, asset_type, currency, quantity, unit_price, manual_price: null, purchase_date, staking_apy: stake?.[0] ?? null, staking_since: stake?.[1] ?? null, purchase_fees: fees, ter, notes: "", created_at: new Date().toISOString() });
      groups.forEach((gid) => d.members.push({ asset_id: id, group_id: gid }));
    };
    a("CW8.PA", "LU1681043599", "Amundi MSCI World", "etf", "EUR", 20, 480, "2024-03-12", [gPea], null, 9.6, 0.38);
    a("ESE.PA", "FR0011550185", "BNP Paribas Easy S&P 500", "etf", "EUR", 120, 24.5, "2024-07-01", [gPea], null, 5.88, 0.15);
    a("MC.PA", "FR0000121014", "LVMH", "action", "EUR", 4, 690, "2024-09-02", [gPea], null, 5.52);
    a("AI.PA", "FR0000120073", "Air Liquide", "action", "EUR", 10, 165, "2023-11-20", [gPea]);
    a("AAPL", "US0378331005", "Apple", "action", "USD", 15, 190, "2024-01-15", [gTech]);
    a("NVDA", "US67066G1040", "NVIDIA", "action", "USD", 25, 95, "2024-06-03", [gTech]);
    a("GC=F", null, "Or (contrat à terme)", "matiere", "USD", 0.5, 2350, "2024-05-10", [gRef]);
    a("BTC-USD", null, "Bitcoin", "crypto", "USD", 0.05, 52000, "2024-02-01", [gRef]);
    a("ETH-USD", null, "Ethereum (staking)", "crypto", "USD", 1.5, 2400, "2025-03-03", [gRef], [3.2, "2025-03-03"]);
    a("BZ=F", null, "Pétrole Brent", "matiere", "USD", 10, 82, "2024-04-08", []);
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
