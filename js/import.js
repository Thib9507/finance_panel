// Import Excel / CSV (menu Paramètres) :
//  - un export de l'application (feuilles Portefeuille, Comptes, Mouvements, Budget…) est
//    restauré entièrement, liens entre actifs, comptes et ordres compris ;
//  - n'importe quel autre tableau (ton ancien fichier de suivi) : choix de la feuille, colonnes
//    reconnues automatiquement (modifiables), aperçu, puis création des actifs.
// Les données importées s'ajoutent à celles du compte : rien n'est supprimé.
import { esc, modal, toast, num, money, today, $, $$, isValidIsin } from "./util.js";
import { readSpreadsheet, toNum, toDate, toText } from "./xlsx-read.js";
import { ACCOUNT_TYPES } from "./accounts.js";
import { BROKERS, MARKETS } from "./brokers.js";
import { ASSET_TYPES, KINDS, BUDGET_KINDS, FREQ } from "./export.js";
import { recordBuy } from "./trade.js";

const norm = (s) => toText(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ");
const reverse = (obj) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [norm(v), k]));

// Champs d'un actif et mots reconnus dans les en-têtes de colonnes
const FIELDS = [
  ["name", "Nom de l'actif", ["actif", "nom", "libelle", "titre", "valeur", "name", "produit", "support"], true],
  ["symbol", "Symbole / ticker", ["symbole", "ticker", "code", "mnemo", "symbol"]],
  ["isin", "Code ISIN", ["isin"]],
  ["asset_type", "Type", ["type", "classe", "categorie"]],
  ["quantity", "Quantité", ["quantite", "qte", "nombre", "nb", "parts", "quantity", "qty"], true],
  ["unit_price", "Prix d'achat unitaire", ["pru", "prix de revient", "prix d'achat", "prix achat", "cout unitaire", "prix moyen", "pam", "price"], true],
  ["currency", "Devise", ["devise", "currency", "monnaie"]],
  ["purchase_date", "Date d'achat", ["date"]],
  ["purchase_fees", "Frais d'achat", ["frais", "courtage", "fees"]],
];

function detect(headers) {
  const used = new Set(), map = {};
  for (const [key, , words] of FIELDS) {
    const i = headers.findIndex((h, j) => !used.has(j) && words.some((w) => norm(h).includes(w)));
    if (i >= 0) { map[key] = i; used.add(i); }
  }
  return map;
}
const headerRow = (rows) => {
  const i = rows.findIndex((r) => r.filter((c) => typeof c === "string" && c.trim()).length >= 2);
  return i < 0 ? 0 : i;
};
const guessType = (v, symbol) => {
  const t = norm(v);
  if (/crypto|bitcoin/.test(t) || /-(USD|EUR)$/.test(symbol || "")) return "crypto";
  if (/etf|tracker|fonds|opcvm|sicav/.test(t)) return "etf";
  if (/oblig/.test(t)) return "obligation";
  if (/action|stock|equity/.test(t)) return "action";
  return t ? "autre" : "action";
};

// Restauration d'un export de l'application
function isOurExport(sheets) {
  const names = new Set(sheets.map((s) => s.name));
  return names.has("Portefeuille") && names.has("À propos") && norm(sheets.find((s) => s.name === "Portefeuille").rows[0]?.[0]) === "actif";
}
function table(sheets, name) {
  const sh = sheets.find((s) => s.name === name);
  if (!sh || !sh.rows.length) return [];
  const head = sh.rows[0].map(norm);
  return sh.rows.slice(1).filter((r) => r.some((c) => c != null && c !== "") && norm(r[0]) !== "total").map((r) => {
    const o = {};
    head.forEach((h, i) => { o[h] = r[i]; });
    return o;
  });
}
const col = (o, start) => { const k = Object.keys(o).find((h) => h.startsWith(norm(start))); return k ? o[k] : null; };

async function restore(backend, sheets, parts, progress) {
  const stats = { accounts: 0, groups: 0, assets: 0, entries: 0, budget: 0 };
  const accIds = new Map(), groupIds = new Map(), assetIds = new Map();
  const typeKey = Object.fromEntries(Object.entries(ACCOUNT_TYPES).map(([k, t]) => [norm(t.long), k]));
  const assetType = reverse(ASSET_TYPES), kindKey = reverse(KINDS), budKind = reverse(BUDGET_KINDS), freqKey = reverse(FREQ);
  const marketKey = { ...Object.fromEntries(Object.entries(MARKETS).map(([k, v]) => [norm(v.split(" ·")[0]), k])), autre: "other" };
  for (const a of await backend.listAccounts()) accIds.set(a.name, a.id);
  for (const g of await backend.listGroups()) groupIds.set(g.name, g.id);

  if (parts.accounts) for (const r of table(sheets, "Comptes")) {
    const name = toText(col(r, "compte"));
    if (!name || accIds.has(name)) continue;
    const brokerName = toText(col(r, "etablissement")), offerName = toText(col(r, "offre"));
    const b = BROKERS.find((x) => norm(x.name) === norm(brokerName));
    const o = b?.offers.find((x) => norm(x.name) === norm(offerName));
    progress(`Compte « ${name} »…`);
    accIds.set(name, await backend.saveAccount({
      name, account_type: typeKey[norm(col(r, "type"))] ?? "autre", broker: brokerName || null,
      broker_offer: b && o ? `${b.id}:${o.id}` : null, opened_on: toDate(col(r, "ouverture")),
      tax_rate: toNum(col(r, "taux")), notes: toText(col(r, "notes")),
    }));
    stats.accounts++;
  }
  if (parts.portfolio) {
    for (const r of table(sheets, "Groupes")) {
      const name = toText(col(r, "groupe"));
      if (name && !groupIds.has(name)) { groupIds.set(name, await backend.saveGroup({ name })); stats.groups++; }
    }
    for (const r of table(sheets, "Portefeuille")) {
      const name = toText(col(r, "actif"));
      if (!name) continue;
      const sym = toText(col(r, "symbole"));
      const symbol = !sym || norm(sym) === "sans cotation" ? null : sym.toUpperCase();
      const groups = toText(col(r, "groupes")).split(",").map((s) => s.trim()).filter(Boolean);
      for (const g of groups) if (!groupIds.has(g)) { groupIds.set(g, await backend.saveGroup({ name: g })); stats.groups++; }
      const isin = toText(col(r, "isin")).toUpperCase();
      const unit = toNum(col(r, "prix d'achat")) ?? 0;
      progress(`Actif « ${name} »…`);
      const id = await backend.saveAsset({
        symbol, isin: isValidIsin(isin) ? isin : null, name, asset_type: assetType[norm(col(r, "type"))] ?? "autre",
        currency: toText(col(r, "devise")) || "EUR",
        quantity: toNum(col(r, "quantite hors staking")) ?? toNum(col(r, "quantite")) ?? 0,
        unit_price: unit, manual_price: symbol ? null : toNum(col(r, "cours actuel")),
        purchase_date: toDate(col(r, "date d'achat")), purchase_fees: toNum(col(r, "frais d'achat")) ?? 0,
        ter: toNum(col(r, "ter")), staking_apy: toNum(col(r, "staking (")), staking_since: toDate(col(r, "staking depuis")),
        account_id: accIds.get(toText(col(r, "compte"))) ?? null, notes: toText(col(r, "notes")),
      }, groups.map((g) => groupIds.get(g)));
      assetIds.set(name + "|" + (symbol ?? ""), id);
      stats.assets++;
    }
  }
  if (parts.accounts) for (const r of table(sheets, "Mouvements")) {
    const account_id = accIds.get(toText(col(r, "compte")));
    const kind = kindKey[norm(col(r, "type"))];
    if (!account_id || !kind) continue;
    const sens = norm(col(r, "sens"));
    const aName = toText(col(r, "actif")), aSym = toText(col(r, "symbole"));
    const amount = toNum(col(r, "montant")) ?? 0, fees = toNum(col(r, "frais")) ?? 0;
    await backend.saveAccountEntry({
      account_id, kind, entry_date: toDate(col(r, "date")) ?? today(),
      label: toText(col(r, "libelle")) || null, side: kind === "order" ? (sens === "vente" ? "sell" : "buy") : null,
      market: kind === "order" ? marketKey[norm(col(r, "marche"))] ?? "other" : null,
      amount, fees: kind === "order" ? fees : 0, cost_basis: kind === "order" ? toNum(col(r, "prix de revient")) : null,
      gain: kind === "withdrawal" ? toNum(col(r, "plus-value")) : null, category: toText(col(r, "categorie")) || null,
      tax_year: kind === "tax" ? toNum(col(r, "annee")) : null,
      asset_id: aName ? assetIds.get(aName + "|" + aSym) ?? null : null,
      quantity: toNum(col(r, "quantite")), price: toNum(col(r, "prix unitaire")), notes: toText(col(r, "notes")),
    });
    stats.entries++;
    if (stats.entries % 10 === 0) progress(`${stats.entries} mouvements…`);
  }
  if (parts.budget) for (const r of table(sheets, "Budget")) {
    const label = toText(col(r, "libelle"));
    if (!label) continue;
    await backend.saveBudget({
      kind: budKind[norm(col(r, "type"))] ?? "expense", label, category: toText(col(r, "categorie")) || null,
      amount: toNum(col(r, "montant")) ?? 0, frequency: freqKey[norm(col(r, "frequence"))] ?? "monthly",
      start_date: toDate(col(r, "debut")) ?? today(), end_date: toDate(col(r, "fin")),
      active: norm(col(r, "actif")) !== "non", notes: toText(col(r, "notes")),
    });
    stats.budget++;
  }
  return stats;
}

export async function importDialog(backend) {
  const accounts = await backend.listAccounts().catch(() => []);
  let sheets = null, ours = false;
  const ok = await modal({
    title: "Importer un fichier Excel",
    submitLabel: "Importer",
    wide: true,
    body: `
      <p class="small muted">Deux possibilités : réimporter un <b>export de Panel finance</b> (tout est restauré : comptes, actifs, ordres, budget), ou importer <b>ton propre fichier de suivi</b> (Excel .xlsx ou CSV) pour créer tes actifs. Les données importées s'ajoutent aux tiennes, rien n'est supprimé.</p>
      <label class="field"><span>Fichier (.xlsx ou .csv)</span><input type="file" name="file" accept=".xlsx,.csv,.txt"></label>
      <div id="imp-area"></div>
      <p class="small" id="imp-progress" aria-live="polite"></p>`,
    onOpen: (form) => {
      form.file.addEventListener("change", async () => {
        const area = $("#imp-area", form);
        const f = form.file.files[0];
        if (!f) return;
        area.innerHTML = `<p class="small muted">Lecture du fichier…</p>`;
        try { sheets = (await readSpreadsheet(f)).filter((s) => s.rows.length); }
        catch (e) { area.innerHTML = `<p class="notice small">${esc(e.message)}</p>`; sheets = null; return; }
        if (!sheets.length) { area.innerHTML = `<p class="notice small">Ce fichier ne contient aucune donnée.</p>`; return; }
        ours = isOurExport(sheets);
        if (ours) {
          const n = (name) => table(sheets, name).length;
          area.innerHTML = `<p class="notice small">C'est un export de Panel finance. Choisis ce que tu veux restaurer :</p>
            <div class="checks">
              <label><input type="checkbox" name="p_accounts" checked> Comptes (${n("Comptes")}) et mouvements (${n("Mouvements")})</label>
              <label><input type="checkbox" name="p_portfolio" checked> Portefeuille (${n("Portefeuille")} actifs, ${n("Groupes")} groupes)</label>
              <label><input type="checkbox" name="p_budget" checked> Budget (${n("Budget")} lignes)</label></div>
            <p class="small muted">Les comptes et groupes qui portent déjà le même nom sont réutilisés ; les actifs, mouvements et lignes de budget sont ajoutés (attention aux doublons si tu restaures deux fois le même fichier).</p>`;
          return;
        }
        area.innerHTML = `
          <label class="field"><span>Feuille</span><select name="sheet">${sheets.map((s, i) => `<option value="${i}">${esc(s.name)} (${s.rows.length} lignes)</option>`).join("")}</select></label>
          <div id="imp-map"></div>`;
        const paintMap = () => {
          const sh = sheets[+form.sheet.value], h = headerRow(sh.rows), headers = (sh.rows[h] ?? []).map(toText);
          const map = detect(headers);
          const opts = (sel) => `<option value="">— aucune —</option>` + headers.map((x, i) => `<option value="${i}" ${sel === i ? "selected" : ""}>${esc(x || "Colonne " + (i + 1))}</option>`).join("");
          $("#imp-map", form).innerHTML = `
            <p class="small muted">Ligne d'en-têtes détectée : ligne ${h + 1}. Vérifie à quelle colonne correspond chaque information (${FIELDS.filter((f) => f[3]).map((f) => f[1]).join(", ")} sont nécessaires).</p>
            <div class="grid3">${FIELDS.map(([k, l, , req]) => `<label class="field"><span>${esc(l)}${req ? " *" : ""}</span><select name="m_${k}" data-h="${h}">${opts(map[k])}</select></label>`).join("")}</div>
            <label class="field"><span>Compte de ces actifs (facultatif)</span><select name="account_id"><option value="">Aucun</option>${accounts.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join("")}</select></label>
            <p class="small muted">Avec un compte, chaque ligne devient aussi un achat dans ce compte (pour les frais, la plus-value et l'impôt). Les lignes sans symbole sont recherchées par ISIN ; sinon elles sont créées « sans cotation » (valeur = prix d'achat), à compléter ensuite.</p>
            <div id="imp-preview"></div>`;
          $$("select", $("#imp-map", form)).forEach((s) => s.addEventListener("change", preview));
          preview();
        };
        const preview = () => {
          const rows = mapped(form, sheets).slice(0, 5);
          $("#imp-preview", form).innerHTML = rows.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Nom</th><th>Symbole</th><th>ISIN</th><th class="num">Quantité</th><th class="num">Prix</th><th>Devise</th><th>Date</th></tr></thead>
            <tbody>${rows.map((r) => `<tr><td data-l="Nom">${esc(r.name)}</td><td data-l="Symbole">${esc(r.symbol ?? "")}</td><td data-l="ISIN">${esc(r.isin ?? "")}</td><td class="num" data-l="Quantité">${esc(num(r.quantity, 8))}</td><td class="num" data-l="Prix">${esc(money(r.unit_price, r.currency))}</td><td data-l="Devise">${esc(r.currency)}</td><td data-l="Date">${esc(r.purchase_date ?? "")}</td></tr>`).join("")}</tbody></table></div>
            <p class="small muted">Aperçu des 5 premières lignes sur ${mapped(form, sheets).length} reconnues.</p>` : `<p class="notice small">Aucune ligne reconnue : indique au moins les colonnes Nom, Quantité et Prix d'achat.</p>`;
        };
        form.sheet.addEventListener("change", paintMap);
        paintMap();
      });
    },
    onSubmit: async (form) => {
      if (!sheets) throw new Error("Choisis d'abord un fichier.");
      const progress = (t) => { $("#imp-progress", form).textContent = t; };
      if (ours) {
        const parts = { accounts: form.p_accounts.checked, portfolio: form.p_portfolio.checked, budget: form.p_budget.checked };
        if (!parts.accounts && !parts.portfolio && !parts.budget) throw new Error("Coche au moins une partie à restaurer.");
        const s = await restore(backend, sheets, parts, progress);
        return `Restauré : ${s.accounts} compte(s), ${s.assets} actif(s), ${s.entries} mouvement(s), ${s.budget} ligne(s) de budget`;
      }
      const rows = mapped(form, sheets);
      if (!rows.length) throw new Error("Aucune ligne à importer : vérifie les colonnes.");
      const account_id = form.account_id.value || null;
      let n = 0, manual = 0;
      for (const r of rows) {
        progress(`Import ${++n}/${rows.length} : ${r.name}…`);
        if (!r.symbol && r.isin) {
          const found = (await backend.searchSymbols(r.isin).catch(() => []))[0];
          if (found) { r.symbol = found.symbol; if (!r.typeGiven && found.type) r.asset_type = found.type; }
        }
        if (!r.symbol) { r.asset_type = "autre"; r.manual_price = r.unit_price; manual++; }
        const { typeGiven, ...row } = r;
        const id = await backend.saveAsset({ ...row, account_id, staking_apy: null, staking_since: null, ter: null, notes: "Importé" }, []);
        if (account_id) await recordBuy(backend, { ...row, account_id }, id);
      }
      return `${rows.length} actif(s) importé(s)${manual ? `, dont ${manual} sans cotation à compléter` : ""}`;
    },
  });
  if (ok) { toast(ok); window.dispatchEvent(new HashChangeEvent("hashchange")); }
}

// Lignes de la feuille choisie, converties en actifs selon les colonnes indiquées
function mapped(form, sheets) {
  const sel = (k) => form.elements["m_" + k];
  if (!sel("name")) return [];
  const h = +sel("name").dataset.h;
  const idx = (k) => (sel(k).value === "" ? null : +sel(k).value);
  const rows = (sheets ?? [])[+form.sheet.value]?.rows.slice(h + 1) ?? [];
  const out = [];
  for (const r of rows) {
    const get = (k) => (idx(k) == null ? null : r[idx(k)]);
    const name = toText(get("name")), quantity = toNum(get("quantity")), unit = toNum(get("unit_price"));
    if (!name || !(quantity > 0) || unit == null || /^total/i.test(name)) continue;
    const symbol = toText(get("symbol")).toUpperCase() || null;
    const isin = toText(get("isin")).replace(/\s/g, "").toUpperCase();
    const typeRaw = get("asset_type");
    const cur = toText(get("currency")).toUpperCase();
    out.push({
      name: name.slice(0, 120), symbol: symbol && /^[A-Z0-9.\-=^]{1,32}$/.test(symbol) ? symbol : null,
      isin: isValidIsin(isin) ? isin : null, asset_type: guessType(typeRaw, symbol), typeGiven: !!toText(typeRaw),
      quantity, unit_price: unit, currency: /^[A-Z]{3}$/.test(cur) ? cur : cur === "€" || !cur ? "EUR" : cur === "$" ? "USD" : "EUR",
      purchase_date: toDate(get("purchase_date")), purchase_fees: toNum(get("purchase_fees")) ?? 0, manual_price: null,
    });
  }
  return out;
}
