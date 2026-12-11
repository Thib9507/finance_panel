// Page "Portefeuille" : saisie des actifs, des groupes d'actifs et vue de leur valeur actuelle.
import { esc, money, num, pct, signCls, modal, confirmDialog, toast, fieldValue, numValue, today, $, $$, ICONS, isValidIsin, looksLikeIsin } from "../util.js";
import { loadPortfolio, quantityAt, isStaking } from "../market.js";
import { CONFIG } from "../config.js";
import { POPULAR_CRYPTOS } from "../cryptos.js";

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
        <label class="field suggest"><span>Rechercher un titre, une matière première, une crypto…</span>
          <input type="search" name="q" placeholder="ex. Apple, LVMH, FR0000121014, or, pétrole, bitcoin" autocomplete="off" ${manual ? "disabled" : ""}>
          <ul role="listbox" hidden></ul></label>
        <label class="field"><span>… ou choisis une crypto connue</span>
          <select name="crypto_pick" ${manual ? "disabled" : ""}>
            <option value="">Liste des cryptos les plus connues</option>
            ${POPULAR_CRYPTOS.map(([s, n]) => `<option value="${esc(s)}">${esc(n)}</option>`).join("")}
          </select></label>
        <label class="small" style="display:flex;gap:10px;align-items:center;min-height:36px"><input type="checkbox" name="manual" ${manual ? "checked" : ""}> Actif sans cotation (livret, immobilier, objet…) : valeur saisie à la main</label>
        <div class="grid3">
          <label class="field"><span>Symbole (ticker)</span><input type="text" name="symbol" value="${esc(a.symbol ?? "")}" placeholder="AAPL, MC.PA, GC=F" ${manual ? "disabled" : ""}></label>
          <label class="field"><span>Code ISIN</span><input type="text" name="isin" value="${esc(a.isin ?? "")}" maxlength="12" placeholder="ex. FR0000121014" autocapitalize="characters" spellcheck="false"></label>
          <label class="field"><span>Nom</span><input type="text" name="name" value="${esc(a.name)}" required maxlength="120"></label>
        </div>
        <p class="small muted" style="margin-top:-6px">L'ISIN est l'identifiant unique international du titre (12 caractères). Les matières premières et cryptos n'en ont pas.</p>
        <p class="small muted" id="quote-info">${a.symbol ? "" : "Choisis un résultat de recherche pour remplir le symbole et la devise."}</p>
        <div class="grid3">
          <label class="field"><span>Type</span><select name="asset_type">${Object.entries(TYPES).map(([k, v]) => `<option value="${k}" ${a.asset_type === k ? "selected" : ""}>${v}</option>`).join("")}</select></label>
          <label class="field"><span>Devise de cotation</span><select name="currency">${[...new Set([a.currency, ...CURRENCIES])].map((c) => `<option ${a.currency === c ? "selected" : ""}>${esc(c)}</option>`).join("")}</select></label>
          <label class="field"><span>Date d'achat</span><input type="date" name="purchase_date" value="${esc(a.purchase_date ?? "")}"></label>
        </div>
        <div class="grid3">
          <label class="field"><span>Quantité</span><input type="text" inputmode="decimal" name="quantity" value="${esc(a.quantity)}" required placeholder="ex. 10 ou 0,05"></label>
          <label class="field"><span>Prix d'achat unitaire</span><input type="text" inputmode="decimal" name="unit_price" value="${esc(a.unit_price)}" required placeholder="dans la devise"></label>
          <label class="field" id="manual-price" ${manual ? "" : "hidden"}><span>Valeur unitaire actuelle</span><input type="text" inputmode="decimal" name="manual_price" value="${esc(a.manual_price ?? "")}" placeholder="vide = prix d'achat"></label>
        </div>
        <div class="grid3">
          <label class="field"><span>Frais d'achat (courtage)</span><input type="text" inputmode="decimal" name="purchase_fees" value="${esc(Number(a.purchase_fees) || "")}" placeholder="total, dans la devise"></label>
          <label class="field" id="ter-field" ${["etf", "obligation"].includes(a.asset_type) ? "" : "hidden"}><span>Frais de gestion annuels (TER, %)</span><input type="text" inputmode="decimal" name="ter" value="${esc(a.ter ?? "")}" placeholder="ex. 0,38"></label>
          <p class="small muted" id="fees-info" style="align-self:end"></p>
        </div>
        <fieldset class="stake-box" id="stake-box" ${a.asset_type === "crypto" ? "" : "hidden"}>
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
      onOpen: (form) => { setupSearch(form); setupStaking(form); setupFees(form); },
      onSubmit: async (form) => {
        const isManual = form.manual.checked;
        const row = {
          ...(isNew ? {} : { id: a.id }),
          symbol: isManual ? null : fieldValue(form, "symbol").toUpperCase() || null,
          isin: fieldValue(form, "isin").replace(/\s/g, "").toUpperCase() || null,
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
        if (!isManual && !row.symbol) throw new Error("Indique un symbole (ou coche « Actif sans cotation »).");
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

  function setupFees(form) {
    const infoEl = $("#fees-info", form);
    const upd = () => {
      const etf = ["etf", "obligation"].includes(form.asset_type.value);
      $("#ter-field", form).hidden = !etf;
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
    const box = $("#stake-box", form), fields = $("#stake-fields", form), infoEl = $("#stake-info", form);
    const upd = () => {
      box.hidden = form.asset_type.value !== "crypto";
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
    form.manual.addEventListener("change", () => {
      const m = form.manual.checked;
      q.disabled = m; form.symbol.disabled = m; form.crypto_pick.disabled = m;
      $("#manual-price", form).hidden = !m;
      if (m) { form.asset_type.value = "autre"; infoEl.textContent = ""; }
    });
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
    form.crypto_pick.addEventListener("change", () => {
      const s = form.crypto_pick.value;
      const c = POPULAR_CRYPTOS.find(([x]) => x === s);
      if (c) pick({ symbol: c[0], name: c[1], type: "crypto", exchange: "Crypto" });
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
      if (r.type) { form.asset_type.value = r.type; form.asset_type.dispatchEvent(new Event("change", { bubbles: true })); }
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
