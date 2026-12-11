// Page "Portefeuille" : saisie des actifs, des groupes d'actifs et vue de leur valeur actuelle.
import { esc, money, num, pct, signCls, modal, confirmDialog, toast, fieldValue, numValue, today, $, $$, ICONS, isValidIsin, looksLikeIsin } from "../util.js";
import { loadPortfolio, quantityAt, isStaking } from "../market.js";
import { CONFIG } from "../config.js";
import { POPULAR_CRYPTOS, COMMODITIES, CURRENCY_PAIRS } from "../cryptos.js";

// Ce que le formulaire d'actif affiche selon le type choisi
const TYPE_UI = {
  action: { q: "Rechercher une action", ph: "ex. Apple, LVMH, Air Liquide, FR0000121014", sym: "AAPL, MC.PA, AI.PA", qty: "ex. 10", fees: "Frais d'achat (courtage)" },
  etf: { q: "Rechercher un ETF ou un fonds", ph: "ex. MSCI World, S&P 500, CW8, LU1681043599", sym: "CW8.PA, ESE.PA", qty: "ex. 25", fees: "Frais d'achat (courtage)" },
  obligation: { q: "Rechercher une obligation ou un fonds obligataire", ph: "ex. nom ou ISIN", sym: "ticker Yahoo", qty: "ex. 5", fees: "Frais d'achat (courtage)" },
  crypto: { q: "Rechercher une crypto", ph: "ex. bitcoin, solana, io.net", sym: "BTC-USD, IO29835-USD", qty: "ex. 0,05", fees: "Frais d'achat (plateforme)", list: ["Cryptos les plus connues", POPULAR_CRYPTOS] },
  matiere: { q: "Rechercher une matière première", ph: "ex. or, argent, pétrole, cuivre", sym: "GC=F, BZ=F", qty: "ex. 2 (onces, barils…)", fees: "Frais d'achat", list: ["Matières premières courantes", COMMODITIES] },
  devise: { q: "Rechercher une devise", ph: "ex. dollar, livre, franc suisse", sym: "USDEUR=X", qty: "montant détenu, ex. 1000", fees: "Frais de change", list: ["Devises courantes", CURRENCY_PAIRS] },
  autre: { q: "Rechercher un actif coté", ph: "nom, ticker ou ISIN", sym: "ticker Yahoo", qty: "ex. 1", fees: "Frais d'achat" },
};

export const TYPES = {
  action: "Action", etf: "ETF / fonds", matiere: "Matière première", crypto: "Crypto",
  devise: "Devise", obligation: "Obligation", autre: "Autre",
};
const CURRENCIES = ["EUR", "USD", "GBP", "CHF", "JPY", "CAD", "AUD", "SEK", "NOK", "DKK", "HKD"];
const BASE = CONFIG.BASE_CURRENCY;

export async function renderPortfolio(root, { backend, go }) {
  let groups = [], assets = [], prices = null, filter = "";

  async function reload() {
    [groups, assets] = await Promise.all([backend.listGroups(), backend.listAssets()]);
    prices = null;
    paint();
    try {
      prices = await loadPortfolio(backend, assets, "1mo");
      const errs = Object.keys(prices.errors);
      if (errs.length) toast(`Cours indisponibles pour : ${errs.join(", ")}`, "error");
    } catch (e) {
      toast("Cours indisponibles : " + e.message, "error");
    }
    paint();
  }

  const info = (a) => prices?.assets.get(a.id);

  function totals(list) {
    let value = 0, cost = 0, prev = 0, fees = 0, ter = 0, ok = true;
    for (const a of list) {
      const p = info(a);
      if (!p || p.value == null) { ok = false; continue; }
      value += p.value;
      cost += p.cost ?? 0;
      fees += p.fees ?? 0;
      ter += p.terYear ?? 0;
      prev += p.dayChange != null ? p.value / (1 + p.dayChange / 100) : p.value;
    }
    return { value, cost, fees, ter, pl: value - cost, plPct: cost ? (value / cost - 1) * 100 : null, day: value - prev, dayPct: prev ? (value / prev - 1) * 100 : null, ok };
  }

  function stakingIncome() {
    let year = 0, n = 0;
    for (const a of assets.filter(isStaking)) {
      const p = info(a);
      n++;
      if (p?.value != null) year += p.value * (Number(a.staking_apy) / 100);
    }
    return { year, n };
  }

  function paint() {
    const t = totals(assets);
    const st = stakingIncome();
    const loading = !prices && assets.length;
    const shown = filter ? assets.filter((a) => a.group_ids.includes(filter)) : assets;
    root.innerHTML = `
      <div class="page-head">
        <div><h1>Portefeuille</h1><p>Renseigne tes actifs (actions, ETF, or, pétrole, crypto…) et range-les dans des groupes pour les suivre ensemble.</p></div>
        <div class="actions">
          <button class="btn" id="add-group">Nouveau groupe</button>
          <button class="btn primary" id="add-asset">Ajouter un actif</button>
        </div>
      </div>
      ${assets.length ? `
      <div class="figures">
        <div class="figure"><div class="label">Valeur actuelle</div><div class="value">${loading ? "…" : money(t.value, BASE)}</div>
          <div class="sub ${signCls(t.day)}">${loading ? "&nbsp;" : `${t.day >= 0 ? "+" : ""}${money(t.day, BASE)} (${pct(t.dayPct)}) sur la dernière séance`}</div></div>
        <div class="figure"><div class="label">Montant investi</div><div class="value">${loading ? "…" : money(t.cost, BASE)}</div>
          <div class="sub muted">${assets.length} actif${assets.length > 1 ? "s" : ""} · ${groups.length} groupe${groups.length > 1 ? "s" : ""}</div></div>
        <div class="figure"><div class="label">Plus-value latente</div><div class="value ${signCls(t.pl)}">${loading ? "…" : (t.pl >= 0 ? "+" : "") + money(t.pl, BASE)}</div>
          <div class="sub ${signCls(t.pl)}">${loading ? "&nbsp;" : pct(t.plPct)}</div></div>
        ${t.fees || t.ter ? `<div class="figure"><div class="label">Frais</div><div class="value">${loading ? "…" : money(t.fees, BASE)}</div>
          <div class="sub muted">${loading ? "&nbsp;" : `de frais d'achat payés${t.ter ? ` · frais de gestion ETF ≈ ${money(t.ter, BASE)}/an` : ""}`}</div></div>` : ""}
        ${st.n ? `<div class="figure"><div class="label">Récompenses de staking</div><div class="value up">${loading ? "…" : "+" + money(st.year, BASE)}</div>
          <div class="sub muted">par an au cours actuel · ${st.n} actif${st.n > 1 ? "s" : ""} en staking</div></div>` : ""}
      </div>` : ""}

      <section>
        <div class="section-head"><h2>Actifs</h2>
          ${groups.length && assets.length ? `<label class="small muted">Filtrer&nbsp;
            <select id="filter" style="width:auto;min-height:36px;padding:4px 8px">
              <option value="">Tous les actifs</option>
              ${groups.map((g) => `<option value="${esc(g.id)}" ${filter === g.id ? "selected" : ""}>${esc(g.name)}</option>`).join("")}
            </select></label>` : ""}
        </div>
        ${assets.length ? assetTable(shown) : `
          <div class="empty"><h3>Ton portefeuille est vide</h3>
            <p>Ajoute une action, un ETF, de l'or ou une crypto : le cours sera récupéré automatiquement.</p>
            <div class="actions"><button class="btn primary" data-act="add-asset">Ajouter un actif</button>
            ${backend.mode === "demo" ? `<button class="btn" id="seed">Charger un exemple</button>` : ""}</div></div>`}
      </section>

      <section>
        <div class="section-head"><h2>Groupes d'actifs</h2><span class="small muted">Un actif peut appartenir à plusieurs groupes.</span></div>
        ${groups.length ? `<div class="groups">${groups.map(groupCard).join("")}</div>` : `
          <div class="empty"><h3>Aucun groupe</h3><p>Crée des groupes (PEA, Tech US, Valeurs refuges…) pour suivre plusieurs actifs comme un seul.</p>
          <div class="actions"><button class="btn" data-act="add-group">Créer un groupe</button></div></div>`}
      </section>`;
    bind();
  }

  function assetTable(list) {
    const totalValue = totals(assets).value;
    if (!list.length) return `<p class="empty">Aucun actif dans ce groupe.</p>`;
    return `<div class="scroll"><table class="stack">
      <thead><tr><th>Actif</th><th>Type</th><th class="num">Quantité</th><th class="num">Prix d'achat</th><th class="num">Cours</th><th class="num">Valeur</th><th class="num">+/- value</th><th class="num">Poids</th><th><span hidden>Actions</span></th></tr></thead>
      <tbody>${list.map((a) => {
        const p = info(a);
        const pl = p?.value != null && p.cost != null ? p.value - p.cost : null;
        const plPct = p?.cost ? (p.value / p.cost - 1) * 100 : null;
        const chips = a.group_ids.map((gid) => groups.find((g) => g.id === gid)).filter(Boolean).map((g) => `<span class="chip">${esc(g.name)}</span>`).join(" ");
        return `<tr>
          <td><div class="name">${esc(a.name)}</div><div class="sym">${Number(a.ter) > 0 ? `<span class="chip" title="Frais de gestion annuels (TER), déjà inclus dans le cours">TER ${esc(num(Number(a.ter), 2))} %</span> ` : ""}${isStaking(a) ? `<span class="chip stake" title="Rendement annuel du staking">Staking ${esc(num(Number(a.staking_apy), 2))} %</span> ` : ""}${a.symbol ? esc(a.symbol) : "Sans cotation"}${a.isin ? ` · <span class="isin" title="Code ISIN">ISIN ${esc(a.isin)}</span>` : ""}${chips ? " · " + chips : ""}</div></td>
          <td>${esc(TYPES[a.asset_type] ?? a.asset_type)}</td>
          <td class="num">${isStaking(a) ? `${num(quantityAt(a), 6)}<br><small class="up" title="Quantité initiale ${esc(num(a.quantity, 8))}, récompenses estimées depuis le ${esc(a.staking_since)}">+${esc(num(quantityAt(a) - a.quantity, 6))} staking</small>` : num(a.quantity, 8)}</td>
          <td class="num">${money(a.unit_price, a.currency)}${Number(a.purchase_fees) ? `<br><small class="muted" title="Frais d'achat inclus dans le coût de revient">+ ${esc(money(Number(a.purchase_fees), a.currency))} frais</small>` : ""}</td>
          <td class="num">${!prices ? "…" : p?.missing ? `<span class="down" title="Symbole introuvable">indispo.</span>` : money(p?.price, p?.currency ?? a.currency)}</td>
          <td class="num"><b>${!prices ? "…" : money(p?.value, BASE)}</b></td>
          <td class="num ${signCls(pl)}">${!prices ? "…" : pl == null ? "—" : `${pl >= 0 ? "+" : ""}${money(pl, BASE)}<br><small>${pct(plPct)}</small>`}</td>
          <td class="num">${!prices || !totalValue || p?.value == null ? "—" : pct((p.value / totalValue) * 100, false)}</td>
          <td class="row-actions"><button class="icon-btn" data-edit="${esc(a.id)}" aria-label="Modifier ${esc(a.name)}" title="Modifier">${ICONS.edit}</button>
            <button class="icon-btn" data-del="${esc(a.id)}" aria-label="Supprimer ${esc(a.name)}" title="Supprimer">${ICONS.trash}</button></td>
        </tr>`;
      }).join("")}</tbody></table></div>`;
  }

  function groupCard(g) {
    const members = assets.filter((a) => a.group_ids.includes(g.id));
    const t = totals(members);
    const all = totals(assets).value;
    return `<article class="group-card">
      <header><h3>${esc(g.name)}</h3><span>
        <button class="icon-btn" data-gedit="${esc(g.id)}" aria-label="Modifier le groupe ${esc(g.name)}" title="Modifier">${ICONS.edit}</button>
        <button class="icon-btn" data-gdel="${esc(g.id)}" aria-label="Supprimer le groupe ${esc(g.name)}" title="Supprimer">${ICONS.trash}</button></span></header>
      <div><div class="total">${!prices && members.length ? "…" : money(t.value, BASE)}</div>
        <div class="small ${signCls(t.pl)}">${members.length && prices ? `${t.pl >= 0 ? "+" : ""}${money(t.pl, BASE)} (${pct(t.plPct)})` : "&nbsp;"}
        <span class="muted">${members.length && prices && all ? ` · ${pct((t.value / all) * 100, false)} du total` : ""}</span></div></div>
      ${members.length ? `<ul>${members.map((a) => `<li class="chip">${esc(a.symbol || a.name)}</li>`).join("")}</ul>` : `<p class="small muted">Aucun actif : utilise le crayon pour en ajouter.</p>`}
    </article>`;
  }

  function bind() {
    $$("#add-asset,[data-act=add-asset]", root).forEach((b) => b.addEventListener("click", () => editAsset()));
    $$("#add-group,[data-act=add-group]", root).forEach((b) => b.addEventListener("click", () => editGroup()));
    $("#seed", root)?.addEventListener("click", async () => { await backend.seedExample("portfolio"); toast("Exemple chargé"); reload(); });
    $("#filter", root)?.addEventListener("change", (e) => { filter = e.target.value; paint(); });
    $$("[data-edit]", root).forEach((b) => b.addEventListener("click", () => editAsset(assets.find((a) => a.id === b.dataset.edit))));
    $$("[data-del]", root).forEach((b) => b.addEventListener("click", async () => {
      const a = assets.find((x) => x.id === b.dataset.del);
      if (await confirmDialog("Supprimer l'actif", `Supprimer « ${a.name} » du portefeuille ?`)) { await backend.deleteAsset(a.id); toast("Actif supprimé"); reload(); }
    }));
    $$("[data-gedit]", root).forEach((b) => b.addEventListener("click", () => editGroup(groups.find((g) => g.id === b.dataset.gedit))));
    $$("[data-gdel]", root).forEach((b) => b.addEventListener("click", async () => {
      const g = groups.find((x) => x.id === b.dataset.gdel);
      if (await confirmDialog("Supprimer le groupe", `Supprimer le groupe « ${g.name} » ? Les actifs qu'il contient sont conservés.`)) {
        await backend.deleteGroup(g.id); if (filter === g.id) filter = ""; toast("Groupe supprimé"); reload();
      }
    }));
  }

  // ---------- Formulaire actif ----------
  async function editAsset(a) {
    const isNew = !a;
    a ??= { symbol: "", isin: "", name: "", asset_type: "action", currency: BASE, quantity: "", unit_price: "", manual_price: null, purchase_date: today(), staking_apy: null, staking_since: null, purchase_fees: 0, ter: null, notes: "", group_ids: [] };
    const staked = isStaking(a);
    const manual = !isNew && !a.symbol;
    const saved = await modal({
      title: isNew ? "Ajouter un actif" : "Modifier l'actif",
      submitLabel: isNew ? "Ajouter" : "Enregistrer",
      wide: true,
      body: `
        <fieldset class="type-pick"><legend class="small" style="font-weight:500;margin-bottom:6px">Type d'actif</legend>
          <div class="seg">${Object.entries(TYPES).map(([k, v]) => `<label><input type="radio" name="asset_type" value="${k}" ${a.asset_type === k ? "checked" : ""}><span>${v}</span></label>`).join("")}</div>
        </fieldset>
        <label class="small" data-for="autre obligation" style="display:flex;gap:10px;align-items:center;min-height:36px"><input type="checkbox" name="manual" ${manual ? "checked" : ""}> Sans cotation (livret, immobilier, objet…) : valeur saisie à la main</label>
        <div class="grid2" data-quote>
          <label class="field suggest"><span id="q-label">Rechercher</span>
            <input type="search" name="q" autocomplete="off">
            <ul role="listbox" hidden></ul></label>
          <label class="field" id="quick-field"><span id="quick-label">… ou choisis dans la liste</span>
            <select name="quick_pick"></select></label>
        </div>
        <div class="grid3">
          <label class="field" data-quote><span>Symbole (ticker Yahoo)</span><input type="text" name="symbol" value="${esc(a.symbol ?? "")}"></label>
          <label class="field" data-for="action etf obligation"><span>Code ISIN</span><input type="text" name="isin" value="${esc(a.isin ?? "")}" maxlength="12" placeholder="ex. FR0000121014" autocapitalize="characters" spellcheck="false"></label>
          <label class="field"><span>Nom</span><input type="text" name="name" value="${esc(a.name)}" required maxlength="120"></label>
        </div>
        <p class="small muted" data-for="action etf obligation" style="margin-top:-6px">L'ISIN est l'identifiant unique international du titre (12 caractères), facultatif.</p>
        <p class="small muted" id="quote-info" data-quote></p>
        <div class="grid3">
          <label class="field"><span>Devise de cotation</span><select name="currency">${[...new Set([a.currency, ...CURRENCIES])].map((c) => `<option ${a.currency === c ? "selected" : ""}>${esc(c)}</option>`).join("")}</select></label>
          <label class="field"><span>Date d'achat</span><input type="date" name="purchase_date" value="${esc(a.purchase_date ?? "")}"></label>
        </div>
        <div class="grid3">
          <label class="field"><span id="qty-label">Quantité</span><input type="text" inputmode="decimal" name="quantity" value="${esc(a.quantity)}" required></label>
          <label class="field"><span>Prix d'achat unitaire</span><input type="text" inputmode="decimal" name="unit_price" value="${esc(a.unit_price)}" required placeholder="dans la devise"></label>
          <label class="field" id="manual-price"><span>Valeur unitaire actuelle</span><input type="text" inputmode="decimal" name="manual_price" value="${esc(a.manual_price ?? "")}" placeholder="vide = prix d'achat"></label>
        </div>
        <div class="grid3">
          <label class="field"><span id="fees-label">Frais d'achat (courtage)</span><input type="text" inputmode="decimal" name="purchase_fees" value="${esc(Number(a.purchase_fees) || "")}" placeholder="total, dans la devise"></label>
          <label class="field" data-for="etf obligation"><span>Frais de gestion annuels (TER, %)</span><input type="text" inputmode="decimal" name="ter" value="${esc(a.ter ?? "")}" placeholder="ex. 0,38"></label>
          <p class="small muted" id="fees-info" style="align-self:end"></p>
        </div>
        <fieldset class="stake-box" data-for="crypto">
          <label class="small" style="display:flex;gap:10px;align-items:center;min-height:36px;font-weight:500"><input type="checkbox" name="staking" ${staked ? "checked" : ""}> Cette crypto est en staking</label>
          <div class="grid3" id="stake-fields" ${staked ? "" : "hidden"}>
            <label class="field"><span>Rendement annuel (APY, %)</span><input type="text" inputmode="decimal" name="staking_apy" value="${esc(a.staking_apy ?? "")}" placeholder="ex. 3,5"></label>
            <label class="field"><span>En staking depuis le</span><input type="date" name="staking_since" value="${esc(a.staking_since ?? a.purchase_date ?? today())}"></label>
            <p class="small muted" id="stake-info" style="align-self:end"></p>
          </div>
          <p class="small muted">La quantité saisie est celle mise en staking à cette date. Les récompenses sont estimées (intérêts composés chaque jour) et ajoutées à la quantité et au graphe.</p>
        </fieldset>
        ${groups.length ? `<fieldset style="border:0;padding:0;margin:0"><legend class="small" style="font-weight:500;margin-bottom:6px">Groupes</legend>
          <div class="checks">${groups.map((g) => `<label><input type="checkbox" name="groups" value="${esc(g.id)}" ${a.group_ids.includes(g.id) ? "checked" : ""}> ${esc(g.name)}</label>`).join("")}</div></fieldset>` : ""}
        <label class="field"><span>Notes</span><textarea name="notes" maxlength="1000">${esc(a.notes ?? "")}</textarea></label>`,
      onOpen: (form) => { setupType(form); setupSearch(form); setupStaking(form); setupFees(form); },
      onSubmit: async (form) => {
        const isManual = form.manual.checked && ["autre", "obligation"].includes(form.asset_type.value);
        const row = {
          ...(isNew ? {} : { id: a.id }),
          symbol: isManual ? null : fieldValue(form, "symbol").toUpperCase() || null,
          isin: ["action", "etf", "obligation"].includes(form.asset_type.value) ? fieldValue(form, "isin").replace(/\s/g, "").toUpperCase() || null : null,
          name: fieldValue(form, "name"),
          asset_type: form.asset_type.value,
          currency: form.currency.value,
          quantity: numValue(form, "quantity"),
          unit_price: numValue(form, "unit_price"),
          manual_price: isManual ? numValue(form, "manual_price") : null,
          purchase_date: fieldValue(form, "purchase_date") || null,
          staking_apy: null,
          staking_since: null,
          purchase_fees: numValue(form, "purchase_fees") ?? 0,
          ter: ["etf", "obligation"].includes(form.asset_type.value) ? numValue(form, "ter") : null,
          notes: fieldValue(form, "notes"),
        };
        if (form.asset_type.value === "crypto" && form.staking.checked) {
          row.staking_apy = numValue(form, "staking_apy");
          row.staking_since = fieldValue(form, "staking_since") || null;
          if (!row.staking_apy || row.staking_apy <= 0 || row.staking_apy > 1000) throw new Error("Indique un rendement de staking entre 0 et 1000 %.");
          if (!row.staking_since) throw new Error("Indique la date de début du staking.");
          if (row.staking_since > today()) throw new Error("La date de début du staking ne peut pas être dans le futur.");
        }
        if (!row.name) throw new Error("Donne un nom à l'actif.");
        if (!isManual && !row.symbol) throw new Error("Choisis l'actif dans la recherche ou la liste, ou indique son symbole.");
        if (row.symbol && !/^[A-Z0-9.\-=^]{1,32}$/.test(row.symbol)) throw new Error("Symbole invalide.");
        if (row.isin && !isValidIsin(row.isin)) throw new Error("Code ISIN invalide : 12 caractères, ex. FR0000121014 (vérifie le dernier chiffre).");
        if (row.quantity == null || row.quantity < 0) throw new Error("Quantité invalide.");
        if (row.unit_price == null || row.unit_price < 0) throw new Error("Prix d'achat invalide.");
        if (row.purchase_fees < 0) throw new Error("Frais d'achat invalides.");
        if (row.ter != null && (row.ter < 0 || row.ter > 10)) throw new Error("Le TER doit être compris entre 0 et 10 %.");
        const groupIds = $$("input[name=groups]:checked", form).map((c) => c.value);
        await backend.saveAsset(row, groupIds);
        return true;
      },
    });
    if (saved) { toast(isNew ? "Actif ajouté" : "Actif modifié"); reload(); }
  }

  const setType = (form, t) => { form.asset_type.value = t; form.dispatchEvent(new Event("change")); };

  function setupType(form) {
    let lastType = null;
    const upd = () => {
      const t = form.asset_type.value || "action";
      const ui = TYPE_UI[t];
      const manual = form.manual.checked && ["autre", "obligation"].includes(t);
      $$("[data-for]", form).forEach((el) => (el.hidden = !el.dataset.for.split(" ").includes(t)));
      $$("[data-quote]", form).forEach((el) => (el.hidden = manual));
      $("#manual-price", form).hidden = !manual;
      if (t === lastType) return;
      lastType = t;
      $("#q-label", form).textContent = ui.q;
      form.q.placeholder = ui.ph;
      form.symbol.placeholder = ui.sym;
      form.quantity.placeholder = ui.qty;
      $("#fees-label", form).textContent = ui.fees;
      const qf = $("#quick-field", form);
      qf.hidden = !ui.list;
      if (ui.list) {
        $("#quick-label", form).textContent = "… ou choisis dans la liste";
        form.quick_pick.innerHTML = `<option value="">${esc(ui.list[0])}</option>` + ui.list[1].map(([sym, n]) => `<option value="${esc(sym)}">${esc(n)}</option>`).join("");
      }
      $("[data-quote].grid2", form).style.gridTemplateColumns = ui.list ? "" : "minmax(0,1fr)";
    };
    form.addEventListener("change", upd);
    upd();
  }

  function setupFees(form) {
    const infoEl = $("#fees-info", form);
    const upd = () => {
      const etf = ["etf", "obligation"].includes(form.asset_type.value);
      let q = null, pu = null, f = null, ter = null;
      try { q = numValue(form, "quantity"); pu = numValue(form, "unit_price"); f = numValue(form, "purchase_fees"); ter = numValue(form, "ter"); } catch {}
      const cur = form.currency.value, base = q && pu ? q * pu : null;
      const parts = [];
      if (base && f) parts.push(`Coût de revient : ${money(base + f, cur)} (frais ${num((f / base) * 100, 2)} %)`);
      if (etf && base && ter) parts.push(`TER ≈ ${money(base * ter / 100, cur)}/an, déjà déduit du cours`);
      infoEl.textContent = parts.join(". ");
    };
    ["change", "input"].forEach((ev) => form.addEventListener(ev, upd));
    upd();
  }

  function setupStaking(form) {
    const fields = $("#stake-fields", form), infoEl = $("#stake-info", form);
    const upd = () => {
      fields.hidden = !form.staking.checked;
      let q = null, apy = null;
      try { q = numValue(form, "quantity"); apy = numValue(form, "staking_apy"); } catch {}
      const since = fieldValue(form, "staking_since");
      if (q && apy && since) {
        const now = quantityAt({ quantity: q, staking_apy: apy, staking_since: since });
        infoEl.textContent = `Aujourd'hui : environ ${num(now, 6)} (+${num(now - q, 6)}).`;
      } else infoEl.textContent = "";
    };
    ["change", "input"].forEach((ev) => form.addEventListener(ev, upd));
    upd();
  }

  function setupSearch(form) {
    const q = form.q, list = q.parentElement.querySelector("ul"), infoEl = $("#quote-info", form);
    let timer, seq = 0, lastQuery = "";
    const prevSymbol = form.symbol.value;
    if (!form.symbol.value) infoEl.textContent = "Choisis un résultat pour remplir le symbole et la devise.";
    const close = () => { list.hidden = true; list.innerHTML = ""; };
    q.addEventListener("input", () => {
      clearTimeout(timer);
      const v = q.value.trim();
      if (v.length < 2) return close();
      timer = setTimeout(async () => {
        const my = ++seq;
        lastQuery = v;
        try {
          const res = await backend.searchSymbols(v);
          if (my !== seq) return;
          list.innerHTML = res.length ? res.map((r, i) => `<li><button type="button" data-i="${i}"><span><b>${esc(r.symbol)}</b> ${esc(r.name)}</span><small>${esc(TYPES[r.type] ?? "")} · ${esc(r.exchange)}</small></button></li>`).join("")
            : `<li class="small muted" style="padding:10px">Aucun résultat. Tu peux saisir le symbole Yahoo Finance à la main.</li>`;
          list.hidden = false;
          $$("button", list).forEach((b) => b.addEventListener("click", () => pick(res[+b.dataset.i])));
        } catch (e) { infoEl.textContent = "Recherche indisponible : " + e.message; }
      }, 250);
    });
    form.quick_pick.addEventListener("change", (e) => {
      e.stopPropagation();
      const t = form.asset_type.value, list = TYPE_UI[t].list?.[1] ?? [];
      const c = list.find(([x]) => x === form.quick_pick.value);
      if (c) pick({ symbol: c[0], name: c[1], type: t, exchange: "" });
    });
    q.addEventListener("keydown", (e) => { if (e.key === "Escape" && !list.hidden) { e.stopPropagation(); e.preventDefault(); close(); } });
    async function pick(r) {
      close();
      q.value = "";
      form.symbol.value = r.symbol;
      form.name.value = r.name;
      if (r.isin) form.isin.value = r.isin;
      else if (looksLikeIsin(lastQuery) && isValidIsin(lastQuery.toUpperCase())) form.isin.value = lastQuery.toUpperCase();
      else if (r.symbol !== prevSymbol) form.isin.value = "";
      if (r.type && r.type !== form.asset_type.value) setType(form, r.type);
      infoEl.textContent = "Récupération du cours…";
      try {
        const h = await backend.history([r.symbol], "1mo");
        const s = h.series[r.symbol];
        if (!s?.points.length) { infoEl.textContent = "Pas de cours récent pour ce symbole."; return; }
        const last = s.points[s.points.length - 1][1];
        if (![...form.currency.options].some((o) => o.value === s.currency)) form.currency.add(new Option(s.currency, s.currency));
        form.currency.value = s.currency;
        infoEl.innerHTML = `Dernier cours : <b>${esc(money(last, s.currency))}</b>${s.currency !== BASE ? ` (converti en ${BASE} automatiquement)` : ""}.`;
        if (!fieldValue(form, "unit_price")) form.unit_price.value = String(+last.toFixed(4)).replace(".", ",");
      } catch (e) { infoEl.textContent = "Cours indisponible : " + e.message; }
    }
  }

  // ---------- Formulaire groupe ----------
  async function editGroup(g) {
    const isNew = !g;
    const members = new Set(isNew ? [] : assets.filter((a) => a.group_ids.includes(g.id)).map((a) => a.id));
    const saved = await modal({
      title: isNew ? "Nouveau groupe" : "Modifier le groupe",
      submitLabel: isNew ? "Créer" : "Enregistrer",
      body: `<label class="field"><span>Nom du groupe</span><input type="text" name="name" value="${esc(g?.name ?? "")}" maxlength="80" required placeholder="ex. PEA, Tech US, Valeurs refuges"></label>
        ${assets.length ? `<fieldset style="border:0;padding:0;margin:0"><legend class="small" style="font-weight:500;margin-bottom:6px">Actifs du groupe</legend>
        <div class="checks">${assets.map((a) => `<label><input type="checkbox" name="assets" value="${esc(a.id)}" ${members.has(a.id) ? "checked" : ""}> ${esc(a.name)} <span class="muted small">${esc(a.symbol ?? "")}</span></label>`).join("")}</div></fieldset>` : `<p class="small muted">Ajoute des actifs pour pouvoir les ranger dans ce groupe.</p>`}`,
      onSubmit: async (form) => {
        const name = fieldValue(form, "name");
        if (!name) throw new Error("Donne un nom au groupe.");
        if (groups.some((x) => x.name.toLowerCase() === name.toLowerCase() && x.id !== g?.id)) throw new Error("Un groupe porte déjà ce nom.");
        let id = g?.id;
        id = await backend.saveGroup(isNew ? { name } : { id, name });
        const wanted = new Set($$("input[name=assets]:checked", form).map((c) => c.value));
        for (const a of assets) {
          const had = members.has(a.id), want = wanted.has(a.id);
          if (had !== want && id) await backend.setMembership(a.id, id, want);
        }
        return true;
      },
    });
    if (saved) { toast(isNew ? "Groupe créé" : "Groupe modifié"); reload(); }
  }

  await reload();
  return () => {};
}
