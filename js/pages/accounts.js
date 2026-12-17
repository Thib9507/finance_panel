// Page « Comptes » : comptes (PEA, compte-titres, assurance-vie…), frais de chaque ordre,
// frais annuels, retraits et estimation des impôts sur les plus-values, par année.
import { esc, money, num, pct, signCls, modal, confirmDialog, toast, fieldValue, numValue, today, frDate, $, $$, ICONS, term } from "../util.js";
import { orderDialog } from "../trade.js";
import { applyOrders, enrichEntries } from "../positions.js";
import { loadPortfolio } from "../market.js";
import { CONFIG } from "../config.js";
import { BROKERS, MARKETS, findBroker, findOffer, computeFee, describeRule } from "../brokers.js";
import { ACCOUNT_TYPES, FEE_CATEGORIES, FEE_EXAMPLES, defaultRate, rateFor, entryGain, entryFees, yearOf, yearSummary, yearsBetween, depositSummary, PEA_CAP, dividendTax, dividendTaxed } from "../accounts.js";

const BASE = CONFIG.BASE_CURRENCY;
const SEL_KEY = "fp-accounts-selected";
const OTHER_BROKERS = ["Linxea", "Lucya Cardif", "Yomoni", "Crédit Agricole", "BNP Paribas", "Société Générale", "Binance", "Kraken", "Coinbase", "Bitpanda"];
const offerName = (a) => { const f = findOffer(a.broker_offer); return f ? `${f.broker.name} · ${f.offer.name}` : a.broker || ""; };
const KIND_LABEL = { order: "Ordre", fee: "Frais", withdrawal: "Retrait", tax: "Impôt payé", deposit: "Versement", dividend: "Dividende" };
const FILTERS = [["all", "Tout"], ["order", "Ordres"], ["deposit", "Versements"], ["dividend", "Dividendes"], ["fee", "Frais"], ["withdrawal", "Retraits"], ["tax", "Impôts payés"]];
const rate = (r) => num(r, 1) + " %";
const signed = (v) => (v > 0 ? "+" : v < 0 ? "−" : "") + money(Math.abs(v), BASE);
const r2 = (v) => (v == null ? null : Math.round(v * 100) / 100);

// Explication en français simple de la fiscalité d'un type de compte
function taxHint(acc) {
  const t = acc.account_type, y = new Date().getFullYear();
  const age = yearsBetween(acc.opened_on, today());
  const custom = acc.tax_rate != null ? ` Tu as choisi un taux personnalisé de <b>${rate(acc.tax_rate)}</b>.` : "";
  switch (t) {
    case "cto": return `Chaque <b>vente avec un gain</b> est imposée à la « flat tax » de <b>${rate(defaultRate(acc, today()))}</b> (30 % jusqu'en 2025). Les pertes de l'année viennent en déduction. Tu déclares les ventes de ${y} au printemps ${y + 1} ; ton courtier t'envoie un récapitulatif (IFU).${custom}`;
    case "crypto": return `Seules les <b>ventes contre des euros</b> sont imposées (échanger une crypto contre une autre ne compte pas), à <b>${rate(defaultRate(acc, today()))}</b>. Si tu vends moins de 305 € dans l'année, c'est exonéré. Indique la plus-value que calcule ta plateforme dans « prix d'achat ».${custom}`;
    case "pea": return `Vendre <b>à l'intérieur</b> du PEA n'est pas imposé. L'impôt ne tombe que quand tu <b>retires de l'argent</b>, et seulement sur la part de gain : ${age == null ? "indique la date d'ouverture pour savoir si ton PEA a plus de 5 ans (" : ""}après 5 ans, <b>${rate(defaultRate({ account_type: "pea", opened_on: "1900-01-01" }, today()))}</b> de prélèvements sociaux ; avant 5 ans, <b>${rate(defaultRate({ account_type: "pea", opened_on: null }, today()))}</b>${age == null ? ")" : age >= 5 ? ` (ton PEA a ${age} ans)` : ` (ton PEA a ${age} an${age > 1 ? "s" : ""})`}.${custom}`;
    case "av": return `Comme pour le PEA, rien n'est imposé tant que tu ne <b>retires</b> pas. Sur la part de gain d'un retrait : après 8 ans, <b>17,2 %</b> de prélèvements sociaux (un abattement de 4 600 € par an, 9 200 € pour un couple, couvre souvent l'impôt sur le revenu) ; avant 8 ans, environ <b>30 %</b>. Ajuste le taux si ton cas est différent.${custom}`;
    case "per": return `L'argent est bloqué jusqu'à la retraite (sauf cas comme l'achat de la résidence principale). À la sortie, la part de gain est imposée à <b>${rate(defaultRate(acc, today()))}</b> par défaut ; si tu as déduit tes versements de tes impôts, ils seront aussi imposés : ajuste le taux.${custom}`;
    case "livret": return `Les livrets réglementés (Livret A, LDDS, LEP) ne sont <b>pas imposés</b>. Tu peux quand même y noter des frais.`;
    default: return `Par défaut, chaque vente avec gain est estimée à la flat tax de <b>${rate(defaultRate(acc, today()))}</b>. Ajuste le taux si besoin.${custom}`;
  }
}

export async function renderAccounts(root, { backend }) {
  let accounts = [], entries = [], assets = [], prices = null, pricesFor = "";
  let selected = localStorage.getItem(SEL_KEY + ":" + (backend.getUser()?.id ?? "")) || null;
  let filter = "all";
  const Y = new Date().getFullYear();

  async function reload() {
    let rawEntries, rawAssets;
    [accounts, rawEntries, rawAssets] = await Promise.all([backend.listAccounts(), backend.listAccountEntries(), backend.listAssets().catch(() => [])]);
    // Positions recalculées à partir des ordres, et prix de revient des ventes reliées à un actif
    assets = applyOrders(rawAssets, rawEntries);
    entries = enrichEntries(rawEntries, rawAssets);
    if (!accounts.some((a) => a.id === selected)) selected = accounts[0]?.id ?? null;
    paint();
    // Valeur actuelle des titres de chaque compte (cours du jour)
    const linked = assets.filter((a) => a.account_id && a.quantity > 0);
    const key = linked.map((a) => a.id + ":" + a.quantity).join("|");
    if (linked.length && key !== pricesFor) {
      try { prices = await loadPortfolio(backend, linked, "1mo"); pricesFor = key; paint(); } catch { /* sans cours : pas de valeur affichée */ }
    }
  }
  // Bilan d'un compte : valeur des titres reliés, coût de revient, plus-values, dividendes
  function accountValue(acc) {
    const list = assets.filter((a) => a.account_id === acc.id && a.quantity > 0);
    let value = 0, cost = 0, ok = list.length > 0;
    for (const a of list) {
      const p = prices?.assets.get(a.id);
      if (!p || p.value == null) { ok = false; continue; }
      value += p.value; cost += p.cost ?? 0;
    }
    const realized = assets.filter((a) => a.account_id === acc.id).reduce((s, a) => s + (a._realized ?? 0), 0);
    return { n: list.length, value, cost, ok, pl: value - cost, plPct: cost ? (value / cost - 1) * 100 : null, realized };
  }
  const select = (id) => { selected = id; try { localStorage.setItem(SEL_KEY + ":" + (backend.getUser()?.id ?? ""), id); } catch {} paint(); };

  function paint() {
    const sums = Object.fromEntries(accounts.map((a) => [a.id, yearSummary(a, entries)]));
    const tot = (fn) => accounts.reduce((s, a) => s + Object.entries(sums[a.id]).reduce((t, [y, r]) => t + fn(r, +y), 0), 0);
    const feesY = tot((r, y) => (y === Y ? r.fees : 0)), feesAll = tot((r) => r.fees);
    const netY = tot((r, y) => (y === Y ? r.net : 0)), taxY = tot((r, y) => (y === Y ? r.tax : 0));
    const paidPrev = tot((r, y) => (y === Y - 1 ? r.paid : 0)), taxPrev = tot((r, y) => (y === Y - 1 ? r.tax : 0));
    const brokers = new Set(accounts.map((a) => (a.broker || "").trim().toLowerCase()).filter(Boolean));
    const acc = accounts.find((a) => a.id === selected);

    // Récapitulatif toutes années / tous comptes
    const years = {};
    for (const a of accounts) for (const [y, r] of Object.entries(sums[a.id])) {
      const t = (years[y] ??= { fees: 0, net: 0, tax: 0, paid: 0 });
      t.fees += r.fees; t.net += r.net; t.tax += r.tax; t.paid += r.paid;
    }
    const yearRows = Object.entries(years).sort((a, b) => b[0] - a[0]);

    root.innerHTML = `
      <div class="page-head">
        <div><h1>Comptes</h1><p>Tes comptes (PEA, compte-titres, assurance-vie…), les frais payés à chaque ordre et une estimation des impôts sur ce que tu as vendu avec un gain.</p></div>
        ${accounts.length ? `<div class="actions"><button class="btn primary" id="add-acc">Ajouter un compte</button></div>` : ""}
      </div>
      ${accounts.length ? `
      <div class="figures">
        <div class="figure"><div class="label">Frais payés en ${Y}</div><div class="value">${money(feesY, BASE)}</div><div class="sub muted">depuis le début : ${money(feesAll, BASE)}</div></div>
        <div class="figure"><div class="label">Gains imposables en ${Y}</div><div class="value ${netY > 0 ? "up" : netY < 0 ? "down" : ""}">${signed(netY)}</div><div class="sub muted">ventes et retraits, pertes déduites</div></div>
        <div class="figure"><div class="label">Impôt estimé sur ${Y}</div><div class="value">${money(taxY, BASE)}</div><div class="sub muted">à déclarer au printemps ${Y + 1}</div></div>
        <div class="figure"><div class="label">Impôt sur ${Y - 1}</div><div class="value">${money(paidPrev || taxPrev, BASE)}</div><div class="sub muted">${paidPrev ? `payé (estimé : ${money(taxPrev, BASE)})` : "estimé, pas encore saisi comme payé"}</div></div>
      </div>

      <section style="margin-top:0">
        <div class="section-head"><h2>Tes comptes</h2><span class="small muted">${accounts.length} compte${accounts.length > 1 ? "s" : ""}${brokers.size ? ` chez ${brokers.size} établissement${brokers.size > 1 ? "s" : ""}` : ""}</span></div>
        <div class="acc-cards" role="list">${accounts.map((a) => {
          const r = sums[a.id][Y] ?? { fees: 0, tax: 0 };
          return `<button type="button" role="listitem" class="acc-card" data-sel="${esc(a.id)}" aria-pressed="${a.id === selected}">
            <span class="acc-top"><b>${esc(a.name)}</b><span class="chip">${esc(ACCOUNT_TYPES[a.account_type]?.label ?? a.account_type)}</span></span>
            <span class="small muted">${esc(offerName(a) || "Établissement non précisé")}</span>
            ${(() => { const v = accountValue(a); return v.n ? `<span class="acc-val"><b>${v.ok ? money(v.value, BASE) : "…"}</b>${v.ok ? ` <span class="small ${signCls(v.pl)}">${pct(v.plPct)}</span>` : ""}<small class="muted"> · ${v.n} ligne${v.n > 1 ? "s" : ""}</small></span>` : ""; })()}
            <span class="acc-nums"><span><small>Frais ${Y}</small>${money(r.fees, BASE)}</span><span><small>Impôt estimé ${Y}</small>${money(r.tax, BASE)}</span></span>
          </button>`;
        }).join("")}</div>
      </section>

      ${acc ? accountDetail(acc, sums[acc.id]) : ""}

      ${yearRows.length ? `<section>
        <div class="section-head"><h2>Tous comptes, par année</h2><span class="small muted">l'impôt d'une année se déclare au printemps suivant</span></div>
        <div class="scroll"><table class="stack">
          <thead><tr><th>Année</th><th class="num">Frais payés</th><th class="num">Gains imposables</th><th class="num">Impôt estimé</th><th class="num">Impôt payé</th></tr></thead>
          <tbody>${yearRows.map(([y, t]) => `<tr>
            <td data-l="Année"><b>${esc(y)}</b></td><td class="num" data-l="Frais payés">${money(t.fees, BASE)}</td>
            <td class="num ${t.net > 0 ? "up" : t.net < 0 ? "down" : ""}" data-l="Gains imposables">${signed(t.net)}</td>
            <td class="num" data-l="Impôt estimé">${money(t.tax, BASE)}</td><td class="num" data-l="Impôt payé">${t.paid ? money(t.paid, BASE) : "—"}</td></tr>`).join("")}</tbody>
        </table></div>
      </section>` : ""}
      ${helpBlock()}` : `
      <div class="empty"><h3>Aucun compte pour l'instant</h3><p>Ajoute tes comptes (PEA, compte-titres, assurance-vie, plateforme crypto…) pour suivre les frais de chaque ordre et estimer tes impôts quand tu vends.</p>
        <div class="actions"><button class="btn primary" id="add-acc2">Ajouter un compte</button>
        ${backend.mode === "demo" ? `<button class="btn" id="seed">Charger un exemple</button>` : ""}</div></div>
      ${helpBlock()}`}`;
    bind();
  }

  function accountDetail(acc, sum) {
    const type = ACCOUNT_TYPES[acc.account_type] ?? ACCOUNT_TYPES.autre;
    const mine = entries.filter((e) => e.account_id === acc.id);
    const list = mine.filter((e) => filter === "all" || e.kind === filter)
      .sort((a, b) => (b.entry_date || "").localeCompare(a.entry_date || "") || (b.created_at || "").localeCompare(a.created_at || ""));
    const taxYears = Object.entries(sum).filter(([, r]) => r.gains || r.losses || r.paid || r.dividends).sort((a, b) => b[0] - a[0]);
    const age = yearsBetween(acc.opened_on, today());
    return `<section class="acc-detail">
      <div class="section-head">
        <div><h2>${esc(acc.name)}</h2>
          <p class="small muted" style="margin-top:4px">${esc(type.long)}${offerName(acc) ? ` · ${esc(offerName(acc))}` : ""}${acc.opened_on ? ` · ouvert le ${esc(frDate(acc.opened_on))}${age != null ? ` (${age} an${age > 1 ? "s" : ""})` : ""}` : ""}</p></div>
        <span class="row-actions">
          <button class="icon-btn" id="edit-acc" title="Modifier le compte" aria-label="Modifier le compte ${esc(acc.name)}">${ICONS.edit}</button>
          <button class="icon-btn" id="del-acc" title="Supprimer le compte" aria-label="Supprimer le compte ${esc(acc.name)}">${ICONS.trash}</button></span>
      </div>
      ${bilan(acc, mine)}
      <p class="notice" style="margin-top:14px">${taxHint(acc)}</p>
      ${feeGrid(acc)}
      <div class="actions" style="margin-top:16px">
        <button class="btn primary" data-new="order">Ajouter un ordre</button>
        <button class="btn" data-new="deposit">Noter un versement</button>
        ${acc.account_type !== "livret" ? `<button class="btn" data-new="dividend">Noter un dividende</button>` : ""}
        <button class="btn" data-new="fee">Ajouter des frais</button>
        ${type.taxOn === "withdrawal" ? `<button class="btn" data-new="withdrawal">Ajouter un retrait</button>` : ""}
        ${type.taxOn !== "none" ? `<button class="btn" data-new="tax">Noter un impôt payé</button>` : ""}
      </div>

      ${taxYears.length ? `<h3 style="margin-top:28px">Impôts par année</h3>
      <div class="scroll"><table class="stack">
        <thead><tr><th>Année</th><th class="num">Gains</th><th class="num">Pertes</th><th class="num">Net imposable</th><th class="num">Dividendes</th><th class="num">Taux</th><th class="num">Impôt estimé</th><th class="num">Impôt payé</th></tr></thead>
        <tbody>${taxYears.map(([y, r]) => `<tr>
          <td data-l="Année"><b>${esc(y)}</b></td>
          <td class="num up" data-l="Gains">${r.gains ? "+" + money(r.gains, BASE) : "—"}</td>
          <td class="num down" data-l="Pertes">${r.losses ? "−" + money(r.losses, BASE) : "—"}</td>
          <td class="num" data-l="Net imposable">${signed(r.net)}</td>
          <td class="num" data-l="Dividendes">${r.dividends ? money(r.dividends, BASE) + (dividendTaxed(acc) ? "" : `<br><small class="muted">non imposés</small>`) : "—"}</td>
          <td class="num" data-l="Taux">${r.rates.size ? [...r.rates].map(rate).join(" / ") : "—"}</td>
          <td class="num" data-l="Impôt estimé"><b>${money(r.tax, BASE)}</b></td>
          <td class="num" data-l="Impôt payé">${r.paid ? money(r.paid, BASE) : "—"}</td></tr>`).join("")}</tbody>
      </table></div>` : ""}

      <h3 style="margin-top:28px">Mouvements</h3>
      <div class="filters"><div class="seg" role="group" aria-label="Type de mouvement">
        ${FILTERS.filter(([k]) => k === "all" || k === "order" || k === "fee" || ((k === "deposit" || k === "dividend") && mine.some((e) => e.kind === k)) || (k === "withdrawal" && type.taxOn === "withdrawal") || (k === "tax" && type.taxOn !== "none"))
          .map(([k, l]) => `<button type="button" data-filter="${k}" aria-pressed="${filter === k}">${l}</button>`).join("")}
      </div></div>
      <div class="scroll"><table class="stack">
        <thead><tr><th>Date</th><th>Type</th><th>Libellé</th><th class="num">Montant</th><th class="num">Frais</th><th class="num">Plus-value</th><th class="num">Impôt estimé</th><th><span hidden>Actions</span></th></tr></thead>
        <tbody>${list.map((e) => {
          const g = entryGain(acc, e), f = entryFees(e);
          const kind = e.kind === "order" ? (e.side === "sell" ? "Vente" : "Achat") : KIND_LABEL[e.kind];
          const linkedA = e.asset_id ? assets.find((x) => x.id === e.asset_id) : null;
          const label = e.label || linkedA?.name || (e.kind === "fee" ? e.category : e.kind === "tax" ? `Impôt sur ${e.tax_year}` : e.kind === "deposit" ? "Versement" : "") || "—";
          const qtyNote = e.kind === "order" && e.quantity ? `${num(e.quantity, 8)} × ${money(e.price, linkedA?.currency ?? BASE)}${linkedA ? " · relié au portefeuille" : ""}` : "";
          const note = e.kind === "fee" && e.label && e.category ? e.category : e.kind === "tax" ? `revenus ${e.tax_year}` : e.kind === "order" && e.side === "sell" && type.taxOn === "sale" && e.cost_basis == null ? "prix d'achat non renseigné : pas compté dans l'impôt" : e.kind === "dividend" && !dividendTaxed(acc) ? "dans l'enveloppe : pas d'impôt tant que tu ne retires pas" : [qtyNote, e.notes].filter(Boolean).join(" · ");
          const tax = e.kind === "dividend" ? dividendTax(acc, e) : g != null && g > 0 ? (g * rateFor(acc, e.entry_date)) / 100 : null;
          return `<tr>
            <td data-l="Date">${esc(frDate(e.entry_date))}</td>
            <td data-l="Type"><span class="chip kind-${esc(e.kind)}">${esc(kind)}</span></td>
            <td data-l="Libellé"><b>${esc(label)}</b>${note ? `<br><span class="small muted">${esc(note)}</span>` : ""}</td>
            <td class="num" data-l="Montant">${money(e.amount, BASE)}</td>
            <td class="num" data-l="Frais">${f ? money(f, BASE) : "—"}</td>
            <td class="num ${g > 0 ? "up" : g < 0 ? "down" : ""}" data-l="Plus-value">${g != null ? signed(g) : "—"}</td>
            <td class="num" data-l="Impôt estimé">${tax ? money(tax, BASE) : "—"}</td>
            <td class="row-actions">
              <button class="icon-btn" data-edit="${esc(e.id)}" title="Modifier" aria-label="Modifier ${esc(label)}">${ICONS.edit}</button>
              <button class="icon-btn" data-del="${esc(e.id)}" title="Supprimer" aria-label="Supprimer ${esc(label)}">${ICONS.trash}</button></td>
          </tr>`;
        }).join("") || `<tr><td colspan="8" class="muted">${mine.length ? "Aucun mouvement de ce type." : "Aucun mouvement : commence par ajouter un ordre (achat ou vente)."}</td></tr>`}</tbody>
      </table></div>
      <p class="small muted" style="margin-top:10px">Impôt de chaque ligne : avant déduction des pertes de l'année. Le total par année, lui, en tient compte.</p>
    </section>`;
  }

  function bilan(acc, mine) {
    const v = accountValue(acc), d = depositSummary(acc, entries);
    const div = mine.filter((e) => e.kind === "dividend").reduce((s, e) => s + e.amount, 0);
    const fees = mine.reduce((s, e) => s + entryFees(e), 0);
    const pea = acc.account_type === "pea";
    if (!v.n && !d.deposited && !div && !v.realized && !pea) return "";
    const stat = (label, val, sub = "", cls = "") => `<div><small>${label}</small><b class="${cls}">${val}</b>${sub ? `<small class="muted">${sub}</small>` : ""}</div>`;
    const gainVsDeposits = d.deposited && v.ok ? v.value - d.net : null;
    const used = Math.min(1, d.deposited / PEA_CAP);
    return `<div class="bilan">
      ${v.n ? stat("Valeur des titres", v.ok ? money(v.value, BASE) : "…", `${v.n} ligne${v.n > 1 ? "s" : ""} du portefeuille`) : ""}
      ${v.n ? stat(term("latente", "Plus-value latente"), v.ok ? `${v.pl >= 0 ? "+" : ""}${money(v.pl, BASE)}` : "…", v.ok ? pct(v.plPct) : "", v.ok ? signCls(v.pl) : "") : ""}
      ${v.realized ? stat(term("realisee", "Plus-values réalisées"), `${v.realized >= 0 ? "+" : ""}${money(v.realized, BASE)}`, "ventes reliées au portefeuille", signCls(v.realized)) : ""}
      ${div ? stat(term("dividende", "Dividendes reçus"), money(div, BASE), dividendTaxed(acc) ? "imposés à la flat tax" : "non imposés dans l'enveloppe") : ""}
      ${d.deposited ? stat(term("versement", "Versements nets"), money(d.net, BASE), d.withdrawn ? `${money(d.deposited, BASE)} versés − ${money(d.withdrawn, BASE)} retirés` : "") : ""}
      ${gainVsDeposits != null ? stat("Gain par rapport aux versements", `${gainVsDeposits >= 0 ? "+" : ""}${money(gainVsDeposits, BASE)}`, d.net > 0 ? `${pct((gainVsDeposits / d.net) * 100)} · hors argent non investi` : "hors argent non investi", signCls(gainVsDeposits)) : ""}
      ${fees ? stat("Frais payés", money(fees, BASE), "depuis le début") : ""}
    </div>
    ${pea ? `<div class="cap"><div class="small">${d.deposited ? `Plafond du ${term("pea")} : <b>${money(d.deposited, BASE)}</b> versés sur ${money(PEA_CAP, BASE)} (${pct(used * 100, false)}), il te reste ${money(Math.max(0, PEA_CAP - d.deposited), BASE)}.` : `Le ${term("pea")} accepte au plus ${money(PEA_CAP, BASE)} de versements : note tes versements pour suivre ce plafond.`}</div>
      ${d.deposited ? `<span class="alloc-bar" role="img" aria-label="${esc(pct(used * 100, false))} du plafond utilisé"><span class="${used >= 1 ? "over" : ""}" style="width:${(used * 100).toFixed(1)}%"></span></span>` : ""}</div>` : ""}`;
  }

  function feeGrid(acc) {
    const f = findOffer(acc.broker_offer);
    if (!f) return acc.broker ? `<p class="small muted" style="margin-top:10px">Pas de grille tarifaire enregistrée pour cet établissement : saisis les frais de chaque ordre à la main.</p>` : "";
    return `<div class="fee-grid"><b>Frais ${f.broker.kind === "crypto" ? "d'achat" : "de courtage"} ${esc(f.broker.name)} · ${esc(f.offer.name)}</b>
      <ul>${Object.entries(MARKETS).filter(([m]) => f.offer[m]).map(([m, l]) => `<li><span class="muted">${esc(l.split(" (")[0])} :</span> ${esc(describeRule(f.offer[m]))}</li>`).join("")}
      ${acc.account_type === "pea" ? `<li><span class="muted">PEA :</span> plafonnés à 0,5 % du montant de l'ordre</li>` : ""}</ul>
      ${f.offer.note ? `<p class="small muted">${esc(f.offer.note)}</p>` : ""}
      <p class="small muted">Tarifs relevés le ${esc(frDate(f.broker.checked))} (<a href="${esc(f.broker.source)}" target="_blank" rel="noopener">source</a>). Les frais sont pré-remplis à chaque ordre, tu peux les corriger.</p></div>`;
  }

  function helpBlock() {
    return `<section><details class="help">
      <summary>Comprendre les frais et les impôts</summary>
      <div class="help-body">
        <p><b>Les frais de courtage</b> : à chaque achat ou vente, ton courtier prend une commission. Exemple : tu achètes 1 000 € d'actions LVMH, il prend 5 € ; ces 5 € sont des frais. Il existe aussi des frais annuels : droits de garde, frais de gestion d'une assurance-vie.</p>
        <p><b>La plus-value</b> : c'est ton gain quand tu vends plus cher que tu as acheté. Tu as payé 1 000 € (frais compris), tu revends 1 300 € et le courtier prend 5 € : ta plus-value est de 295 €. Tant que tu ne vends pas, tu ne paies rien.</p>
        <p><b>L'impôt</b> se calcule par année civile, sur le total des gains moins les pertes, et se déclare au printemps de l'année suivante. Sur un compte-titres en 2026, 295 € de plus-value donnent environ 93 € d'impôt (31,4 %).</p>
        <p><b>PEA et assurance-vie</b> sont des « enveloppes » : tu peux vendre et racheter à l'intérieur sans impôt. Tu n'es imposé que sur la part de gain de ce que tu retires, à un taux réduit après 5 ans (PEA) ou 8 ans (assurance-vie).</p>
        <p class="small muted">Les montants affichés sont des estimations pour t'aider à anticiper, pas un calcul officiel. Non gérés : le report des pertes sur 10 ans, la compensation entre plusieurs comptes-titres et l'option pour le barème progressif. En cas de doute, fie-toi à l'IFU envoyé par ton courtier.</p>
      </div></details></section>`;
  }

  function bind() {
    $("#add-acc", root)?.addEventListener("click", () => editAccount(null));
    $("#add-acc2", root)?.addEventListener("click", () => editAccount(null));
    $("#seed", root)?.addEventListener("click", async () => { await backend.seedExample("accounts"); toast("Exemple chargé"); reload(); });
    $$("[data-sel]", root).forEach((b) => b.addEventListener("click", () => select(b.dataset.sel)));
    $$("[data-filter]", root).forEach((b) => b.addEventListener("click", () => { filter = b.dataset.filter; paint(); }));
    const acc = accounts.find((a) => a.id === selected);
    $("#edit-acc", root)?.addEventListener("click", () => editAccount(acc));
    $("#del-acc", root)?.addEventListener("click", async () => {
      const n = entries.filter((e) => e.account_id === acc.id).length;
      if (await confirmDialog("Supprimer le compte", `Supprimer « ${acc.name} »${n ? ` et ses ${n} mouvement${n > 1 ? "s" : ""}` : ""} ? C'est définitif.`)) {
        await backend.deleteAccount(acc.id); toast("Compte supprimé"); reload();
      }
    });
    $$("[data-new]", root).forEach((b) => b.addEventListener("click", () => editEntry(acc, null, b.dataset.new)));
    $$("[data-edit]", root).forEach((b) => b.addEventListener("click", () => { const e = entries.find((x) => x.id === b.dataset.edit); editEntry(acc, e, e.kind); }));
    $$("[data-del]", root).forEach((b) => b.addEventListener("click", async () => {
      const e = entries.find((x) => x.id === b.dataset.del);
      if (await confirmDialog("Supprimer le mouvement", `Supprimer ce mouvement du ${frDate(e.entry_date)} ?`)) { await backend.deleteAccountEntry(e.id); toast("Mouvement supprimé"); reload(); }
    }));
  }

  async function editAccount(acc) {
    const isNew = !acc;
    acc ??= { name: "", account_type: "pea", broker: "", broker_offer: null, opened_on: null, tax_rate: null, notes: "" };
    const curFound = findOffer(acc.broker_offer);
    const curBroker = curFound ? curFound.broker.id : acc.broker ? "__other" : "";
    const id = await modal({
      title: isNew ? "Ajouter un compte" : `Modifier : ${acc.name}`,
      submitLabel: isNew ? "Ajouter" : "Enregistrer",
      body: `
        <label class="field"><span>Type de compte</span><select name="account_type">${Object.entries(ACCOUNT_TYPES).map(([k, t]) => `<option value="${k}" ${acc.account_type === k ? "selected" : ""}>${esc(t.option)}</option>`).join("")}</select></label>
        <label class="field"><span>Nom</span><input type="text" name="name" value="${esc(acc.name)}" maxlength="80" required placeholder="ex. PEA Boursorama"></label>
        <div class="grid2">
          <label class="field"><span>Banque ou courtier</span><select name="broker_id">
            <option value="">— Choisir —</option>
            ${[["broker", "Courtiers en ligne · actions, ETF (frais calculés)"], ["crypto", "Plateformes crypto (frais calculés)"]].map(([k, l]) => `<optgroup label="${l}">${BROKERS.filter((b) => b.kind === k).map((b) => `<option value="${b.id}" ${curBroker === b.id ? "selected" : ""}>${esc(b.name)}</option>`).join("")}</optgroup>`).join("")}
            <option value="__other" ${curBroker === "__other" ? "selected" : ""}>Autre établissement… (ex. banque, assureur)</option></select></label>
          <label class="field" id="offer-f"><span>Offre / formule</span><select name="offer"></select></label>
          <label class="field" id="other-f" hidden><span>Nom de l'établissement</span><input type="text" name="broker" value="${esc(curBroker === "__other" ? acc.broker ?? "" : "")}" maxlength="80" list="brokers" placeholder="ex. Linxea, Crédit Agricole"></label>
        </div>
        <datalist id="brokers">${OTHER_BROKERS.map((b) => `<option value="${esc(b)}">`).join("")}</datalist>
        <p class="small muted" id="offer-hint"></p>
        <label class="field"><span>Date d'ouverture</span><input type="date" name="opened_on" value="${esc(acc.opened_on ?? "")}" max="${today()}"></label>
        <p class="small muted" id="open-hint"></p>
        <label class="field"><span>Taux d'imposition personnalisé (%, facultatif)</span><input type="text" inputmode="decimal" name="tax_rate" value="${acc.tax_rate != null ? esc(String(acc.tax_rate).replace(".", ",")) : ""}" placeholder=""></label>
        <p class="small muted" id="rate-hint"></p>
        <label class="field"><span>Notes</span><textarea name="notes" maxlength="1000">${esc(acc.notes ?? "")}</textarea></label>`,
      onOpen: (form) => {
        const upd = () => {
          const a = { account_type: form.account_type.value, opened_on: form.opened_on.value || null };
          const d = defaultRate(a, today());
          form.tax_rate.placeholder = `Automatique : ${num(d, 1)} % aujourd'hui`;
          $("#rate-hint", form).textContent = a.account_type === "livret" ? "Livret réglementé : pas d'impôt." : "Laisse vide pour utiliser le taux légal, calculé selon le type, l'année et l'âge du compte.";
          $("#open-hint", form).textContent = a.account_type === "pea" ? "Importante pour un PEA : après 5 ans, l'impôt sur les retraits baisse fortement."
            : a.account_type === "av" ? "Importante pour une assurance-vie : après 8 ans, la fiscalité des retraits est allégée." : "";
        };
        form.account_type.addEventListener("change", upd);
        form.opened_on.addEventListener("change", upd);
        upd();
        const syncBroker = (keepOffer) => {
          const bid = form.broker_id.value, b = findBroker(bid);
          $("#offer-f", form).hidden = !b;
          $("#other-f", form).hidden = bid !== "__other";
          if (b) {
            const cur = keepOffer && curFound?.broker.id === bid ? curFound.offer.id : b.offers[0].id;
            form.offer.innerHTML = b.offers.map((o) => `<option value="${o.id}" ${o.id === cur ? "selected" : ""}>${esc(o.name)}${b.offers.length > 1 && (o.eu || o.crypto) ? ` (${esc(describeRule(o.eu ?? o.crypto))})` : ""}</option>`).join("");
          }
          syncOffer();
        };
        const syncOffer = () => {
          const f = findOffer(form.broker_id.value + ":" + form.offer.value);
          $("#offer-hint", form).textContent = f && !$("#offer-f", form).hidden
            ? `${f.offer.eu ? "Euronext" : "Crypto"} : ${describeRule(f.offer.eu ?? f.offer.crypto)}.${f.offer.note ? " " + f.offer.note : ""} Si tu ne connais pas ton offre, regarde dans ton espace client (rubrique tarifs).` : "";
        };
        form.broker_id.addEventListener("change", () => { syncBroker(false); if (form.broker_id.value === "__other") form.broker.focus(); });
        form.offer.addEventListener("change", syncOffer);
        syncBroker(true);
      },
      onSubmit: async (form) => {
        const row = {
          ...(isNew ? {} : { id: acc.id }),
          name: fieldValue(form, "name"),
          account_type: form.account_type.value,
          broker: findBroker(form.broker_id.value)?.name ?? (form.broker_id.value === "__other" ? fieldValue(form, "broker") || null : null),
          broker_offer: findBroker(form.broker_id.value) ? form.broker_id.value + ":" + form.offer.value : null,
          opened_on: fieldValue(form, "opened_on") || null,
          tax_rate: numValue(form, "tax_rate"),
          notes: fieldValue(form, "notes"),
        };
        if (!row.name) throw new Error("Donne un nom au compte.");
        if (row.tax_rate != null && (row.tax_rate < 0 || row.tax_rate > 100)) throw new Error("Le taux doit être entre 0 et 100 %.");
        if (row.opened_on && row.opened_on > today()) throw new Error("La date d'ouverture ne peut pas être dans le futur.");
        return await backend.saveAccount(row);
      },
    });
    if (id) { toast(isNew ? "Compte ajouté" : "Compte modifié"); if (isNew) selected = id; await reload(); if (isNew) select(id); }
  }

  async function editEntry(acc, e, kind) {
    if (kind === "order") {
      const ok = await orderDialog({ backend, accounts, assets, account: acc, entry: e });
      if (ok) { toast(e ? "Ordre modifié" : "Ordre ajouté"); reload(); }
      return;
    }
    const isNew = !e;
    const type = ACCOUNT_TYPES[acc.account_type] ?? ACCOUNT_TYPES.autre;
    e ??= { kind, entry_date: today(), label: "", side: "buy", amount: null, fees: kind === "order" ? null : 0, cost_basis: null, gain: null, category: kind === "fee" ? FEE_CATEGORIES[0] : null, tax_year: kind === "tax" ? Y - 1 : null, notes: "" };
    const v = (x) => (x == null ? "" : esc(String(x).replace(".", ",")));
    const titles = { order: "un ordre", fee: "des frais", withdrawal: "un retrait", tax: "un impôt payé", deposit: "un versement", dividend: "un dividende" };
    const own = assets.filter((a) => a.account_id === acc.id);
    let body = "";
    if (kind === "fee") body = `
      <div class="grid2">
        <label class="field"><span>Type de frais</span><select name="category">${[...new Set([...FEE_CATEGORIES, e.category].filter(Boolean))].map((c) => `<option value="${esc(c)}" ${c === e.category ? "selected" : ""}>${esc(c)}${FEE_EXAMPLES[c] ? ` (${esc(FEE_EXAMPLES[c])})` : ""}</option>`).join("")}</select></label>
        <label class="field"><span>Date</span><input type="date" name="entry_date" value="${esc(e.entry_date)}" required></label>
      </div>
      <div class="grid2">
        <label class="field"><span>Montant (${BASE})</span><input type="text" inputmode="decimal" name="amount" value="${v(e.amount)}" required placeholder="ex. 30"></label>
        <label class="field"><span>Libellé (facultatif)</span><input type="text" name="label" value="${esc(e.label ?? "")}" maxlength="120" placeholder="ex. Droits de garde 2026"></label>
      </div>`;
    else if (kind === "deposit") body = `
      <div class="grid2">
        <label class="field"><span>Date du versement</span><input type="date" name="entry_date" value="${esc(e.entry_date)}" max="${today()}" required></label>
        <label class="field"><span>Montant versé (${BASE})</span><input type="text" inputmode="decimal" name="amount" value="${v(e.amount)}" required placeholder="ex. 200"></label>
      </div>
      <p class="small muted">Un ${term("versement")}, c'est l'argent que tu envoies de ton compte bancaire vers ce compte. ${acc.account_type === "pea" ? `Sur un PEA, le total des versements est limité à ${money(PEA_CAP, BASE)}.` : "Il sert à comparer la valeur du compte à ce que tu y as mis."} Astuce : pour un versement mensuel, une seule ligne par an avec le total suffit.</p>
      <label class="field"><span>Libellé (facultatif)</span><input type="text" name="label" value="${esc(e.label ?? "")}" maxlength="120" placeholder="ex. Virement mensuel"></label>`;
    else if (kind === "dividend") body = `
      <div class="grid2">
        <label class="field"><span>Titre</span><select name="asset_id"><option value="">Autre / non précisé</option>${own.map((a) => `<option value="${esc(a.id)}" ${e.asset_id === a.id ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select></label>
        <label class="field"><span>Date de versement</span><input type="date" name="entry_date" value="${esc(e.entry_date)}" max="${today()}" required></label>
      </div>
      <div class="grid2">
        <label class="field"><span>Montant brut (${BASE})</span><input type="text" inputmode="decimal" name="amount" value="${v(e.amount)}" required placeholder="ex. 42,50"></label>
        <label class="field" id="div-label"><span>Libellé (facultatif)</span><input type="text" name="label" value="${esc(e.label ?? "")}" maxlength="120" placeholder="ex. Dividende Air Liquide"></label>
      </div>
      <p class="small muted">Le montant <b>brut</b> figure sur l'avis d'opéré de ton courtier, avant prélèvements. ${dividendTaxed(acc) ? `Sur un compte-titres, un ${term("dividende")} est imposé à la ${term("flat")} (${rate(rateFor(acc, today()))}) ; ton courtier en prélève généralement une partie dès le versement.` : `Dans un ${esc(type.label)}, les dividendes restent dans l'enveloppe et ne sont pas imposés tant que tu ne retires pas.`}</p>
      <p class="small" id="gain-preview"></p>`;
    else if (kind === "withdrawal") body = `
      <div class="grid2">
        <label class="field"><span>Date du retrait</span><input type="date" name="entry_date" value="${esc(e.entry_date)}" required></label>
        <label class="field"><span>Montant retiré (${BASE})</span><input type="text" inputmode="decimal" name="amount" value="${v(e.amount)}" required placeholder="ex. 3 000"></label>
      </div>
      <label class="field"><span>Dont plus-value (${BASE})</span><input type="text" inputmode="decimal" name="gain" value="${v(e.gain)}" placeholder="ex. 600"></label>
      <p class="small muted">Seule la part de gain est imposée. Ta banque l'indique sur l'avis d'opération du retrait. À défaut : montant retiré × (gain total ÷ valeur totale du compte).</p>
      <p class="small" id="gain-preview"></p>
      <label class="field"><span>Libellé (facultatif)</span><input type="text" name="label" value="${esc(e.label ?? "")}" maxlength="120" placeholder="ex. Retrait partiel"></label>`;
    else body = `
      <div class="grid2">
        <label class="field"><span>Revenus de l'année</span><input type="number" name="tax_year" value="${esc(e.tax_year ?? Y - 1)}" min="1990" max="2100" step="1" required></label>
        <label class="field"><span>Date du paiement</span><input type="date" name="entry_date" value="${esc(e.entry_date)}" required></label>
      </div>
      <label class="field"><span>Montant payé (${BASE})</span><input type="text" inputmode="decimal" name="amount" value="${v(e.amount)}" required placeholder="ex. 120"></label>
      <p class="small muted">Exemple : les ventes de 2025 sont déclarées au printemps 2026 et l'impôt est prélevé vers septembre 2026. Saisis alors « 2025 ». Le montant figure sur ton avis d'imposition.</p>
      <label class="field"><span>Libellé (facultatif)</span><input type="text" name="label" value="${esc(e.label ?? "")}" maxlength="120"></label>`;

    const saved = await modal({
      title: `${isNew ? "Ajouter" : "Modifier"} ${titles[kind]} · ${acc.name}`,
      submitLabel: isNew ? "Ajouter" : "Enregistrer",
      body: body + `<label class="field"><span>Notes</span><textarea name="notes" maxlength="1000">${esc(e.notes ?? "")}</textarea></label>`,
      onOpen: (form) => {
        const n = (k) => { try { return form.elements[k] ? numValue(form, k) : null; } catch { return null; } };
        const upd = () => {
          const date = form.entry_date.value || today();
          if (kind === "dividend") {
            const a = n("amount"), gp = $("#gain-preview", form);
            gp.innerHTML = a && dividendTaxed(acc) ? `Impôt estimé ≈ <b>${esc(money(dividendTax(acc, { amount: a, entry_date: date }), BASE))}</b>` : "";
          } else if (kind === "withdrawal") {
            const g = n("gain"), gp = $("#gain-preview", form);
            gp.innerHTML = g != null && g > 0 ? `Impôt estimé ≈ <b>${esc(money((g * rateFor(acc, date)) / 100, BASE))}</b> (${esc(rate(rateFor(acc, date)))} à cette date)` : "";
          }
        };
        form.addEventListener("input", upd);
        form.addEventListener("change", upd);
        upd();
      },
      onSubmit: async (form) => {
        const n = (k) => (form.elements[k] ? numValue(form, k) : null);
        const row = {
          ...(isNew ? {} : { id: e.id }),
          account_id: acc.id, kind,
          entry_date: fieldValue(form, "entry_date"),
          label: fieldValue(form, "label") || null,
          side: kind === "order" ? form.side.value : null,
          market: kind === "order" && form.elements.market ? form.market.value : null,
          amount: r2(n("amount")),
          fees: kind === "order" ? r2(n("fees") ?? 0) : 0,
          cost_basis: kind === "order" && form.side.value === "sell" ? r2(n("cost_basis")) : null,
          gain: kind === "withdrawal" ? r2(n("gain")) : null,
          category: kind === "fee" ? form.category.value : null,
          tax_year: kind === "tax" ? Number(form.tax_year.value) : null,
          asset_id: kind === "dividend" ? form.asset_id.value || null : e.asset_id ?? null,
          notes: fieldValue(form, "notes"),
        };
        if (kind === "dividend" && !row.label && row.asset_id) row.label = "Dividende " + (own.find((a) => a.id === row.asset_id)?.name ?? "");
        if (!row.entry_date) throw new Error("Indique la date.");
        if (row.amount == null || row.amount < 0) throw new Error("Montant invalide.");
        if (row.fees < 0 || (row.cost_basis != null && row.cost_basis < 0)) throw new Error("Les montants ne peuvent pas être négatifs.");
        if (kind === "order" && !row.label) throw new Error("Indique le titre acheté ou vendu.");
        if (kind === "withdrawal" && row.gain != null && row.gain > row.amount) throw new Error("La part de plus-value ne peut pas dépasser le montant retiré.");
        if (kind === "tax" && !(row.tax_year >= 1990 && row.tax_year <= 2100)) throw new Error("Année invalide.");
        await backend.saveAccountEntry(row);
        return true;
      },
    });
    if (saved) { toast(isNew ? "Mouvement ajouté" : "Mouvement modifié"); reload(); }
  }

  await reload();
}
