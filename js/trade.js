// Formulaire d'ordre (achat / vente) partagé par les pages Portefeuille et Comptes.
// Un ordre relié à un actif porte sa quantité et son prix : la position de l'actif (quantité,
// prix de revient) et la plus-value des ventes sont alors calculées automatiquement (js/positions.js).
import { esc, money, num, modal, fieldValue, numValue, today, $, term } from "./util.js";
import { CONFIG } from "./config.js";
import { MARKETS, findOffer, computeFee, marketOf, peaWarning } from "./brokers.js";
import { ACCOUNT_TYPES, rateFor } from "./accounts.js";
import { latestFx } from "./market.js";
import { replay, availableAt, rawAsset, legacyBuy } from "./positions.js";

const BASE = CONFIG.BASE_CURRENCY;
const r2 = (v) => (v == null ? null : Math.round(v * 100) / 100);
const v = (x) => (x == null || x === "" ? "" : esc(String(x).replace(".", ",")));
const rate = (r) => num(r, 1) + " %";

// Retourne true si un ordre a été enregistré.
// account : compte imposé (page Comptes) ; asset : actif imposé (boutons Acheter / Vendre)
export async function orderDialog({ backend, accounts, assets, account = null, asset = null, entry = null, side = "buy" }) {
  const isNew = !entry;
  entry ??= { entry_date: today(), side, label: "", amount: null, fees: null, cost_basis: null, notes: "", asset_id: asset?.id ?? null, quantity: null, price: null, market: null };
  asset ??= assets.find((a) => a.id === entry.asset_id) ?? null;
  account ??= accounts.find((c) => c.id === (entry.account_id ?? asset?.account_id)) ?? null;
  const fixedAsset = !!asset;
  const fixedAccount = !!account && (!asset || !!asset.account_id || !!entry.id);
  const fxCache = new Map();
  const fxOf = async (cur) => { if (!fxCache.has(cur)) fxCache.set(cur, await latestFx(backend, cur)); return fxCache.get(cur); };

  const assetOptions = (accId) => assets.filter((a) => !a.account_id || a.account_id === accId);
  const accLabel = (c) => { const f = findOffer(c.broker_offer); return `${c.name}${f ? ` · ${f.broker.name}` : c.broker ? ` · ${c.broker}` : ""}`; };

  return modal({
    title: !isNew ? `Modifier l'ordre${asset ? ` · ${asset.name}` : ""}` : asset ? `${entry.side === "sell" ? "Vendre" : "Acheter"} · ${asset.name}` : `Nouvel ordre${account ? ` · ${account.name}` : ""}`,
    submitLabel: isNew ? "Enregistrer l'ordre" : "Enregistrer",
    wide: true,
    body: `
      <fieldset class="type-pick"><legend class="small" style="margin-bottom:6px;font-weight:500">Sens de l'ordre</legend><div class="seg">
        <label><input type="radio" name="side" value="buy" ${entry.side !== "sell" ? "checked" : ""}><span>Achat</span></label>
        <label><input type="radio" name="side" value="sell" ${entry.side === "sell" ? "checked" : ""}><span>Vente</span></label></div></fieldset>
      <div class="grid2">
        ${fixedAccount ? `<div class="field static"><span>Compte</span><b>${esc(accLabel(account))}</b></div>` : `<label class="field"><span>Compte</span><select name="account_id" required>
          ${accounts.length > 1 ? `<option value="">— Choisir —</option>` : ""}${accounts.map((c) => `<option value="${esc(c.id)}" ${account?.id === c.id ? "selected" : ""}>${esc(accLabel(c))}</option>`).join("")}</select></label>`}
        ${fixedAsset ? `<div class="field static"><span>Actif</span><b>${esc(asset.name)} <span class="muted small">${esc(asset.symbol ?? "")}</span></b></div>`
          : `<label class="field"><span>Actif du portefeuille</span><select name="asset_id"></select></label>`}
      </div>
      <p class="notice small" id="o-warn" hidden></p>
      <div class="grid2">
        <label class="field" id="o-label"><span>Titre</span><input type="text" name="label" value="${esc(entry.label ?? "")}" maxlength="120" placeholder="ex. Amundi MSCI World"></label>
        <label class="field"><span>Date</span><input type="date" name="entry_date" value="${esc(entry.entry_date)}" max="${today()}" required></label>
        <label class="field" id="o-market"><span>Marché</span><select name="market"></select></label>
      </div>
      <div class="grid3" id="o-qty">
        <label class="field"><span>Quantité</span><input type="text" inputmode="decimal" name="quantity" value="${v(entry.quantity)}" placeholder="ex. 10"></label>
        <label class="field"><span id="o-price-l">Prix unitaire</span><input type="text" inputmode="decimal" name="price" value="${v(entry.price)}" placeholder="cours d'exécution"></label>
        <p class="small muted" id="o-fx" style="align-self:end"></p>
      </div>
      <div class="grid2">
        <label class="field"><span>Montant de l'ordre (${BASE})</span><input type="text" inputmode="decimal" name="amount" value="${v(entry.amount)}" required placeholder="ex. 1 000"></label>
        <label class="field"><span>${term("courtage", "Frais de courtage")} (${BASE})</span><input type="text" inputmode="decimal" name="fees" value="${v(entry.fees)}" placeholder="ex. 5 (0 si gratuit)"></label>
      </div>
      <p class="small muted" id="o-fee"></p>
      <div id="o-cost" class="stake-box">
        <label class="field"><span>Prix d'achat des titres vendus (${BASE})</span><input type="text" inputmode="decimal" name="cost_basis" value="${v(entry.cost_basis)}" placeholder="ex. 800"></label>
        <p class="small muted">Ce que tu avais payé pour ces titres, frais d'achat compris. Laisse vide si tu ne sais pas : la vente ne sera pas comptée dans l'impôt estimé. Astuce : relie l'ordre à un actif du portefeuille pour que ce soit calculé tout seul.</p>
      </div>
      <p class="small" id="o-gain"></p>
      <label class="field"><span>Notes</span><textarea name="notes" maxlength="1000">${esc(entry.notes ?? "")}</textarea></label>`,
    onOpen: (form) => {
      let feesTouched = !isNew, amountTouched = !isNew;
      const n = (k) => { try { return form.elements[k] ? numValue(form, k) : null; } catch { return null; } };
      const curAcc = () => fixedAccount ? account : accounts.find((c) => c.id === form.account_id?.value) ?? null;
      const curAsset = () => fixedAsset ? asset : assets.find((a) => a.id === form.asset_id?.value) ?? null;
      let lastAcc = null, lastAsset;

      const fillAssets = () => {
        if (fixedAsset) return;
        const acc = curAcc(), keep = form.asset_id.value || entry.asset_id || "";
        form.asset_id.innerHTML = `<option value="">Aucun : je saisis le titre et le montant</option>` +
          assetOptions(acc?.id).map((a) => `<option value="${esc(a.id)}" ${a.id === keep ? "selected" : ""}>${esc(a.name)}${a.symbol ? ` (${esc(a.symbol)})` : ""}</option>`).join("");
      };
      const fillMarkets = () => {
        const acc = curAcc(), grid = acc ? findOffer(acc.broker_offer) : null, a = curAsset();
        const guess = (a && marketOf(a.symbol, a.asset_type)) || entry.market || (grid?.offer.eu ? "eu" : grid?.offer.crypto ? "crypto" : "other");
        const opts = Object.entries(MARKETS).filter(([k]) => !grid || grid.offer[k]);
        form.market.innerHTML = opts.map(([k, l]) => `<option value="${k}" ${guess === k ? "selected" : ""}>${esc(l)}</option>`).join("") +
          `<option value="other" ${guess === "other" || !opts.some(([k]) => k === guess) ? "selected" : ""}>Autre · autre bourse (ex. Francfort, Londres)</option>`;
        $("#o-market", form).hidden = !grid;
      };

      const upd = async () => {
        const acc = curAcc(), a = curAsset(), sell = form.side.value === "sell";
        if (acc?.id !== lastAcc) { lastAcc = acc?.id; fillAssets(); }
        const a2 = curAsset();
        if (a2?.id !== lastAsset) { lastAsset = a2?.id; fillMarkets(); if (a2 && !fieldValue(form, "label")) form.label.value = a2.name; }
        const type = ACCOUNT_TYPES[acc?.account_type] ?? ACCOUNT_TYPES.autre;
        const grid = acc ? findOffer(acc.broker_offer) : null;
        const cur = a2?.currency ?? BASE;
        $("#o-qty", form).hidden = !a2;
        $("#o-label", form).hidden = !!a2;
        $("#o-price-l", form).textContent = `Prix unitaire (${cur})`;
        const fx = a2 ? await fxOf(cur) : 1;
        $("#o-fx", form).textContent = a2 && cur !== BASE ? (fx ? `1 ${cur} = ${num(fx, 4)} ${BASE} (dernier cours)` : `Taux ${cur}/${BASE} indisponible : saisis le montant en euros.`) : "";
        const q = n("quantity"), p = n("price");
        if (a2 && q && p && fx && !amountTouched) form.amount.value = String(r2(q * p * fx)).replace(".", ",");
        const amount = n("amount");
        let auto = null;
        if (grid && amount) {
          auto = computeFee(acc.broker_offer, form.market.value, amount, acc.account_type, a2?.symbol);
          if (!feesTouched) form.fees.value = auto != null ? String(auto).replace(".", ",") : "";
        }
        const f = n("fees");
        $("#o-fee", form).innerHTML = [
          grid && amount ? (auto != null ? `Grille ${esc(grid.broker.name)} ${esc(grid.offer.name)} : <b>${esc(money(auto, BASE))}</b>${acc.account_type === "pea" ? " (plafond PEA 0,5 %)" : ""}${feesTouched && f !== auto ? ` (tu as saisi ${esc(money(f ?? 0, BASE))})` : ""}.` : `Pas de tarif connu pour ce marché chez ${esc(grid.broker.name)} : saisis les frais.`) : "",
          amount && f != null ? `Les frais représentent ${esc(num((f / amount) * 100, 2))} % de l'ordre.` : "",
        ].filter(Boolean).join(" ");

        // Avertissements : PEA, position initiale, quantité disponible
        const warns = [];
        if (a2 && acc?.account_type === "pea") { const w = peaWarning(a2); if (w) warns.push("⚠ " + esc(w)); }
        const legacy = a2 && isNew ? legacyBuy(a2, acc?.id, fx || 1) : null;
        if (legacy) warns.push(`Ta position actuelle (${esc(num(legacy.quantity, 8))} à ${esc(money(legacy.price, cur))}, le ${esc(legacy.entry_date)}) sera enregistrée comme premier achat dans ce compte, puis la quantité et le ${term("pru")} seront calculés à partir des ordres.`);
        let available = null;
        if (a2 && sell) {
          const orders = a2._orders ?? (legacy ? [legacy] : []);
          available = availableAt(orders, form.entry_date.value || today(), cur, entry.id);
          warns.push(`Quantité détenue à cette date : <b>${esc(num(available, 8))}</b>.`);
        }
        const w = $("#o-warn", form);
        w.innerHTML = warns.join("<br>");
        w.hidden = !warns.length;

        // Plus-value d'une vente
        const box = $("#o-cost", form);
        box.hidden = !(sell && !a2 && type.taxOn === "sale");
        const gp = $("#o-gain", form);
        gp.innerHTML = "";
        if (!sell || amount == null) return;
        if (type.taxOn === "withdrawal") { gp.innerHTML = `<span class="muted">Dans un ${esc(type.label)}, vendre ne déclenche pas d'impôt tant que l'argent reste dans l'enveloppe : seul un retrait est imposé.</span>`; return; }
        let cost = null;
        if (a2 && q) {
          const orders = (a2._orders ?? (legacy ? [legacy] : [])).filter((o) => o.id !== entry.id);
          cost = replay([...orders, { id: "__new", side: "sell", quantity: q, entry_date: form.entry_date.value || today(), amount, fees: f ?? 0, price: p }], cur).sellCost.get("__new") ?? null;
        } else cost = n("cost_basis");
        if (cost == null) return;
        const g = amount - (f ?? 0) - cost, date = form.entry_date.value || today();
        const t = type.taxOn === "sale" ? (Math.max(0, g) * rateFor(acc ?? {}, date)) / 100 : 0;
        gp.innerHTML = (a2 ? `Prix de revient des titres vendus (${term("pmp")}) : <b>${esc(money(cost, BASE))}</b>. ` : "") +
          (g >= 0 ? `${term("realisee", "Plus-value")} : <b class="up">+${esc(money(g, BASE))}</b>${type.taxOn === "sale" ? ` → impôt estimé ≈ <b>${esc(money(t, BASE))}</b> (${esc(rate(rateFor(acc ?? {}, date)))})` : ""}`
            : `Moins-value : <b class="down">−${esc(money(-g, BASE))}</b>${type.taxOn === "sale" ? " → pas d'impôt, et elle réduit l'impôt sur tes autres gains de l'année" : ""}.`);
      };
      form.addEventListener("input", (ev) => {
        if (ev.target.name === "fees") feesTouched = form.fees.value.trim() !== "";
        if (ev.target.name === "amount") amountTouched = form.amount.value.trim() !== "";
        if (ev.target.name === "quantity" || ev.target.name === "price") amountTouched = false;
        upd();
      });
      form.addEventListener("change", upd);
      upd();
      // Prix pré-rempli avec le dernier cours connu (à corriger avec le cours réel d'exécution)
      let quoteFor = null;
      const prefill = async () => {
        const a = curAsset();
        if (!isNew || !a?.symbol || a.id === quoteFor || fieldValue(form, "price")) return;
        quoteFor = a.id;
        try {
          const pts = (await backend.history([a.symbol], "1mo")).series[a.symbol]?.points ?? [];
          if (pts.length && !fieldValue(form, "price") && curAsset()?.id === a.id) {
            form.price.value = String(+pts[pts.length - 1][1].toFixed(4)).replace(".", ",");
            amountTouched = false;
            upd();
          }
        } catch { /* pas de cours : saisie manuelle */ }
      };
      form.addEventListener("change", prefill);
      prefill();
    },
    onSubmit: async (form) => {
      const acc = fixedAccount ? account : accounts.find((c) => c.id === form.account_id?.value);
      const a = fixedAsset ? asset : assets.find((x) => x.id === form.asset_id?.value) ?? null;
      if (!acc) throw new Error("Choisis le compte sur lequel l'ordre a été passé.");
      const n = (k) => (form.elements[k] ? numValue(form, k) : null);
      const sideV = form.side.value, date = fieldValue(form, "entry_date");
      const row = {
        ...(isNew ? {} : { id: entry.id }),
        account_id: acc.id, kind: "order", side: sideV, entry_date: date,
        label: a ? a.name : fieldValue(form, "label") || null,
        market: findOffer(acc.broker_offer) ? form.market.value : (a ? marketOf(a.symbol, a.asset_type) : null) ?? "other",
        amount: r2(n("amount")), fees: r2(n("fees") ?? 0),
        cost_basis: null, gain: null, category: null, tax_year: null,
        asset_id: a?.id ?? null, quantity: a ? n("quantity") : null, price: a ? n("price") : null,
        notes: fieldValue(form, "notes"),
      };
      if (!date) throw new Error("Indique la date.");
      if (date > today()) throw new Error("La date ne peut pas être dans le futur.");
      if (row.amount == null || row.amount < 0) throw new Error("Montant invalide.");
      if (row.fees < 0) throw new Error("Les frais ne peuvent pas être négatifs.");
      if (!a && !row.label) throw new Error("Indique le titre acheté ou vendu, ou choisis un actif.");
      const fx = a ? (await latestFx(backend, a.currency)) || 1 : 1;
      const legacy = a && isNew ? legacyBuy(a, acc.id, fx) : null;
      if (a) {
        if (!(row.quantity > 0)) throw new Error("Indique la quantité achetée ou vendue.");
        if (row.price == null || row.price < 0) throw new Error("Indique le prix unitaire.");
        if (legacy && date < legacy.entry_date) throw new Error(`Ta position actuelle date du ${legacy.entry_date} : l'ordre doit être postérieur, ou corrige d'abord la date d'achat de l'actif.`);
        const orders = a._orders ?? (legacy ? [legacy] : []);
        if (sideV === "sell") {
          const avail = availableAt(orders, date, a.currency, entry.id);
          if (row.quantity > avail + 1e-9) throw new Error(`Tu ne détenais que ${num(avail, 8)} ${a.name} à cette date.`);
          row.cost_basis = replay([...orders.filter((o) => o.id !== entry.id), { ...row, id: "__new" }], a.currency).sellCost.get("__new") ?? null;
        }
      } else if (sideV === "sell") row.cost_basis = r2(n("cost_basis"));
      if (row.cost_basis != null && row.cost_basis < 0) throw new Error("Le prix d'achat ne peut pas être négatif.");
      if (legacy) await backend.saveAccountEntry(legacy);
      if (a && a.account_id !== acc.id) await backend.saveAsset({ ...rawAsset(a), account_id: acc.id });
      await backend.saveAccountEntry(row);
      return true;
    },
  });
}

// Premier achat d'un nouvel actif rattaché à un compte : enregistré comme ordre relié à l'actif.
// row = ligne d'actif (devise de l'actif), id = identifiant de l'actif enregistré.
export async function recordBuy(backend, row, id) {
  if (!row.account_id || !row.symbol || !(row.quantity > 0)) return;
  const fx = (await latestFx(backend, row.currency)) || 1;
  await backend.saveAccountEntry({
    account_id: row.account_id, kind: "order", side: "buy", asset_id: id,
    entry_date: row.purchase_date || today(), label: row.name,
    market: marketOf(row.symbol, row.asset_type) || "other",
    quantity: row.quantity, price: row.unit_price,
    amount: r2(row.quantity * row.unit_price * fx),
    fees: r2((Number(row.purchase_fees) || 0) * fx),
    cost_basis: null, gain: null, category: null, tax_year: null, notes: "",
  });
}
