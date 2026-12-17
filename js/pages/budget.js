// Page "Budget" : revenus, abonnements et charges récurrentes, ramenés au mois,
// avec répartition par catégorie et prochaines échéances.
import { esc, money, pct, modal, confirmDialog, toast, fieldValue, numValue, today, parseYmd, $, $$, ICONS } from "../util.js";
import { CONFIG } from "../config.js";

const BASE = CONFIG.BASE_CURRENCY;
const KINDS = {
  income: { one: "Revenu", many: "Revenus", add: "Ajouter un revenu" },
  subscription: { one: "Abonnement", many: "Abonnements", add: "Ajouter un abonnement" },
  expense: { one: "Charge", many: "Charges fixes", add: "Ajouter une charge" },
};
const FREQ = { weekly: "Hebdomadaire", monthly: "Mensuel", quarterly: "Trimestriel", yearly: "Annuel" };
const PER_MONTH = { weekly: 52 / 12, monthly: 1, quarterly: 1 / 3, yearly: 1 / 12 };
const CATEGORIES = {
  income: ["Salaire", "Indépendant", "Immobilier", "Dividendes", "Aides", "Autre"],
  subscription: ["Loisirs", "Télécom", "Logiciels", "Santé", "Presse", "Shopping", "Autre"],
  expense: ["Logement", "Transport", "Assurances", "Énergie", "Crédit", "Courses", "Impôts", "Autre"],
};

export const monthly = (b) => b.amount * PER_MONTH[b.frequency];
const isLive = (b, t = today()) => b.active && (!b.end_date || b.end_date >= t);

function addPeriod(d, freq, n, anchorDay) {
  const x = new Date(d);
  if (freq === "weekly") { x.setDate(x.getDate() + 7 * n); return x; }
  const months = freq === "monthly" ? n : freq === "quarterly" ? 3 * n : 12 * n;
  const y = x.getFullYear(), m = x.getMonth() + months;
  const last = new Date(y, m + 1, 0).getDate();
  return new Date(y, m, Math.min(anchorDay, last));
}

// Échéances d'un élément entre deux dates (incluses)
export function occurrences(b, from, to) {
  const start = parseYmd(b.start_date), anchor = start.getDate();
  const end = b.end_date ? parseYmd(b.end_date) : null;
  const out = [];
  let i = 0, d = start;
  // saut rapide vers la période utile
  if (d < from) {
    const per = { weekly: 7, monthly: 30.44, quarterly: 91.3, yearly: 365.25 }[b.frequency];
    i = Math.max(0, Math.floor((from - start) / 86400000 / per) - 1);
    d = addPeriod(start, b.frequency, i, anchor);
  }
  while (d <= to && i < 2000) {
    if (d >= from && (!end || d <= end)) out.push(d);
    i++;
    d = addPeriod(start, b.frequency, i, anchor);
  }
  return out;
}

export async function renderBudget(root, { backend }) {
  let items = [], tab = "all", query = "", catFilter = "";
  const usedCategories = () => [...new Set(items.map((b) => b.category))].sort((a, b) => a.localeCompare(b, "fr"));

  async function reload() { items = await backend.listBudget(); paint(); }

  function paint() {
    const live = items.filter((b) => isLive(b));
    const sum = (k) => live.filter((b) => k.includes(b.kind)).reduce((s, b) => s + monthly(b), 0);
    const inc = sum(["income"]), subs = sum(["subscription"]), exp = sum(["expense"]);
    const out = subs + exp, net = inc - out;
    const subCount = live.filter((b) => b.kind === "subscription").length;

    // Répartition par catégorie des sorties
    const cats = {};
    for (const b of live.filter((x) => x.kind !== "income")) {
      cats[b.category] ??= { total: 0, subs: 0 };
      cats[b.category].total += monthly(b);
      if (b.kind === "subscription") cats[b.category].subs += monthly(b);
    }
    const catRows = Object.entries(cats).sort((a, b) => b[1].total - a[1].total);
    const maxCat = Math.max(1, ...catRows.map(([, v]) => v.total));
    const maxFlow = Math.max(1, inc, out);

    // Échéances des 30 prochains jours
    const from = parseYmd(today()), to = new Date(from); to.setDate(to.getDate() + 30);
    const upcoming = live.flatMap((b) => occurrences(b, from, to).map((d) => ({ b, d }))).sort((x, y) => x.d - y.d);

    const filtered = items
      .filter((b) => tab === "all" || b.kind === tab)
      .filter((b) => !catFilter || b.category === catFilter)
      .filter((b) => !query || (b.label + " " + b.category).toLowerCase().includes(query.toLowerCase()))
      .sort((a, b) => (a.kind === b.kind ? monthly(b) - monthly(a) : Object.keys(KINDS).indexOf(a.kind) - Object.keys(KINDS).indexOf(b.kind)));

    root.innerHTML = `
      <div class="page-head">
        <div><h1>Budget</h1><p>Tes revenus, abonnements et charges récurrentes, ramenés à un mois pour voir ce qu'il te reste vraiment.</p></div>
        ${items.length ? `<div class="actions">
          <button class="btn" data-add="income">${KINDS.income.add}</button>
          <button class="btn" data-add="expense">${KINDS.expense.add}</button>
          <button class="btn primary" data-add="subscription">${KINDS.subscription.add}</button>
        </div>` : ""}
      </div>
      ${items.length ? `
      <div class="figures">
        <div class="figure"><div class="label">Revenus par mois</div><div class="value">${money(inc, BASE)}</div><div class="sub muted">${live.filter((b) => b.kind === "income").length} source(s)</div></div>
        <div class="figure"><div class="label">Dépenses par mois</div><div class="value">${money(out, BASE)}</div><div class="sub muted">dont ${money(subs, BASE)} d'abonnements</div></div>
        <div class="figure"><div class="label">Reste chaque mois</div><div class="value ${net >= 0 ? "up" : "down"}">${(net >= 0 ? "+" : "") + money(net, BASE)}</div><div class="sub muted">${inc ? `soit ${pct((net / inc) * 100, false)} des revenus` : "&nbsp;"}</div></div>
        <div class="figure"><div class="label">Abonnements sur un an</div><div class="value">${money(subs * 12, BASE)}</div><div class="sub muted">${subCount} abonnement${subCount > 1 ? "s" : ""} actif${subCount > 1 ? "s" : ""}</div></div>
      </div>

      <div class="budget-grid">
        <section>
          <div class="section-head"><h2>Où va l'argent</h2><span class="small muted">équivalent mensuel</span></div>
          <div class="flow">
            <div class="flow-row"><span>Revenus</span><span class="bar"><i style="width:${(inc / maxFlow) * 100}%"></i></span><span class="num">${money(inc, BASE)}</span></div>
            <div class="flow-row"><span>Dépenses</span><span class="bar"><i class="out" style="width:${(out / maxFlow) * 100}%"></i></span><span class="num">${money(out, BASE)}</span></div>
          </div>
          <h3 style="margin-top:28px">Par catégorie</h3>
          ${catRows.length ? `<div class="flow">${catRows.map(([c, v]) => `
            <div class="flow-row" title="${esc(c)} : ${esc(money(v.total, BASE))} par mois${v.subs ? `, dont ${esc(money(v.subs, BASE))} d'abonnements` : ""}">
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(c)}</span>
              <span class="bar"><i class="${v.subs === v.total ? "sub" : "out"}" style="width:${(v.total / maxCat) * 100}%"></i></span>
              <span class="num">${money(v.total, BASE)}</span></div>`).join("")}</div>
            <p class="small muted" style="margin-top:10px">Barres claires : catégories composées uniquement d'abonnements.</p>`
            : `<p class="muted small" style="margin-top:10px">Aucune dépense active.</p>`}
        </section>
        <section style="margin-top:0">
          <div class="section-head"><h2>Prochaines échéances</h2><span class="small muted">30 jours</span></div>
          ${upcoming.length ? `<ul class="upcoming">${upcoming.slice(0, 14).map(({ b, d }) => `
            <li><span class="when">${d.getDate()}<small>${esc(d.toLocaleDateString("fr-FR", { month: "short" }))}</small></span>
              <span><b>${esc(b.label)}</b><br><span class="small muted">${esc(KINDS[b.kind].one)} · ${esc(b.category)}</span></span>
              <span class="num ${b.kind === "income" ? "up" : ""}">${b.kind === "income" ? "+" : "−"}${money(b.amount, BASE)}</span></li>`).join("")}</ul>
            ${upcoming.length > 14 ? `<p class="small muted" style="margin-top:8px">et ${upcoming.length - 14} autre(s)…</p>` : ""}`
            : `<p class="muted small" style="margin-top:14px">Rien de prévu dans les 30 prochains jours.</p>`}
        </section>
      </div>

      <section>
        <div class="section-head"><h2>Toutes les lignes</h2></div>
        <div class="filters">
          <div class="seg" role="group" aria-label="Type">
            ${[["all", "Tout"], ...Object.entries(KINDS).map(([k, v]) => [k, v.many])].map(([k, l]) => `<button type="button" data-tab="${k}" aria-pressed="${tab === k}">${esc(l)}</button>`).join("")}
          </div>
          <select id="cat-filter" aria-label="Filtrer par catégorie" style="width:auto">
            <option value="">Toutes les catégories</option>
            ${usedCategories().map((c) => `<option value="${esc(c)}" ${c === catFilter ? "selected" : ""}>${esc(c)}</option>`).join("")}
          </select>
          <input type="search" id="q" placeholder="Rechercher…" value="${esc(query)}" aria-label="Rechercher une ligne">
        </div>
        <div class="scroll"><table class="stack">
          <thead><tr><th>Libellé</th><th>Type</th><th>Catégorie</th><th class="num">Montant</th><th>Fréquence</th><th class="num">Par mois</th><th>Prochaine échéance</th><th><span hidden>Actions</span></th></tr></thead>
          <tbody>${filtered.map((b) => {
            const next = isLive(b) ? occurrences(b, from, new Date(from.getFullYear() + 2, from.getMonth(), from.getDate()))[0] : null;
            return `<tr class="${isLive(b) ? "" : "inactive"}">
              <td><b>${esc(b.label)}</b>${b.notes ? `<br><span class="small muted">${esc(b.notes)}</span>` : ""}</td>
              <td>${esc(KINDS[b.kind].one)}</td>
              <td>${esc(b.category)}</td>
              <td class="num">${money(b.amount, BASE)}</td>
              <td>${esc(FREQ[b.frequency])}</td>
              <td class="num ${b.kind === "income" ? "up" : ""}">${b.kind === "income" ? "+" : "−"}${money(monthly(b), BASE)}</td>
              <td>${!b.active ? "En pause" : b.end_date && b.end_date < today() ? "Terminé" : next ? esc(next.toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" })) : "—"}</td>
              <td class="row-actions">
                <button class="icon-btn" data-toggle="${esc(b.id)}" title="${b.active ? "Mettre en pause" : "Réactiver"}" aria-label="${b.active ? "Mettre en pause" : "Réactiver"} ${esc(b.label)}">${b.active ? ICONS.pause : ICONS.play}</button>
                <button class="icon-btn" data-edit="${esc(b.id)}" title="Modifier" aria-label="Modifier ${esc(b.label)}">${ICONS.edit}</button>
                <button class="icon-btn" data-del="${esc(b.id)}" title="Supprimer" aria-label="Supprimer ${esc(b.label)}">${ICONS.trash}</button></td>
            </tr>`;
          }).join("") || `<tr><td colspan="8" class="muted">Aucune ligne ne correspond.</td></tr>`}</tbody>
        </table></div>
      </section>` : `
      <div class="empty"><h3>Ton budget est vide</h3><p>Commence par ton salaire, puis ajoute tes abonnements (streaming, téléphone, salle de sport…) et tes charges fixes.</p>
        <div class="actions"><button class="btn primary" data-add="income">${KINDS.income.add}</button><button class="btn" data-add="subscription">${KINDS.subscription.add}</button><button class="btn" data-add="expense">${KINDS.expense.add}</button>
        ${backend.mode === "demo" ? `<button class="btn" id="seed">Charger un exemple</button>` : ""}</div></div>`}`;
    bind();
  }

  function bind() {
    $$("[data-add]", root).forEach((b) => b.addEventListener("click", () => edit(null, b.dataset.add)));
    $("#seed", root)?.addEventListener("click", async () => { await backend.seedExample("budget"); toast("Exemple chargé"); reload(); });
    $$("[data-tab]", root).forEach((b) => b.addEventListener("click", () => { tab = b.dataset.tab; paint(); }));
    $("#cat-filter", root)?.addEventListener("change", (e) => { catFilter = e.target.value; paint(); });
    const q = $("#q", root);
    q?.addEventListener("input", () => { query = q.value; const pos = q.selectionStart; paint(); const nq = $("#q", root); nq.focus(); nq.setSelectionRange(pos, pos); });
    $$("[data-edit]", root).forEach((b) => b.addEventListener("click", () => edit(items.find((x) => x.id === b.dataset.edit))));
    $$("[data-toggle]", root).forEach((b) => b.addEventListener("click", async () => {
      const it = items.find((x) => x.id === b.dataset.toggle);
      await backend.saveBudget({ ...it, active: !it.active });
      toast(it.active ? "Mis en pause" : "Réactivé");
      reload();
    }));
    $$("[data-del]", root).forEach((b) => b.addEventListener("click", async () => {
      const it = items.find((x) => x.id === b.dataset.del);
      if (await confirmDialog("Supprimer la ligne", `Supprimer « ${it.label} » du budget ?`)) { await backend.deleteBudget(it.id); toast("Ligne supprimée"); reload(); }
    }));
  }

  async function edit(it, kind) {
    const isNew = !it;
    it ??= { kind, label: "", amount: "", frequency: "monthly", category: CATEGORIES[kind][0], start_date: today(), end_date: null, active: true, notes: "" };
    // Liste déroulante : catégories déjà créées dans le budget, puis suggestions du type choisi
    const catSelect = (k, cur) => {
      const used = usedCategories();
      if (cur && !used.includes(cur)) used.push(cur);
      const sugg = CATEGORIES[k].filter((c) => !used.includes(c));
      const opt = (c) => `<option value="${esc(c)}" ${c === cur ? "selected" : ""}>${esc(c)}</option>`;
      return (used.length ? `<optgroup label="Tes catégories">${used.map(opt).join("")}</optgroup>` : "")
        + (sugg.length ? `<optgroup label="Suggestions">${sugg.map(opt).join("")}</optgroup>` : "")
        + `<option value="__new">+ Nouvelle catégorie…</option>`;
    };
    const saved = await modal({
      title: isNew ? KINDS[it.kind].add : `Modifier : ${it.label}`,
      submitLabel: isNew ? "Ajouter" : "Enregistrer",
      body: `
        <div class="grid2">
          <label class="field"><span>Type</span><select name="kind">${Object.entries(KINDS).map(([k, v]) => `<option value="${k}" ${it.kind === k ? "selected" : ""}>${v.one}</option>`).join("")}</select></label>
          <label class="field"><span>Libellé</span><input type="text" name="label" value="${esc(it.label)}" maxlength="120" required placeholder="ex. Netflix, Salaire, Loyer"></label>
        </div>
        <div class="grid2">
          <label class="field"><span>Montant (${BASE})</span><input type="text" inputmode="decimal" name="amount" value="${esc(it.amount)}" required placeholder="ex. 13,49"></label>
          <label class="field"><span>Fréquence</span><select name="frequency">${Object.entries(FREQ).map(([k, v]) => `<option value="${k}" ${it.frequency === k ? "selected" : ""}>${v}</option>`).join("")}</select></label>
        </div>
        <div class="grid2">
          <label class="field"><span>Catégorie</span><select name="category">${catSelect(it.kind, it.category)}</select></label>
          <label class="field" id="new-cat" hidden><span>Nom de la nouvelle catégorie</span><input type="text" name="category_new" maxlength="60" placeholder="ex. Animaux, Épargne"></label>
        </div>
        <div class="grid2">
          <label class="field"><span>Première échéance</span><input type="date" name="start_date" value="${esc(it.start_date)}" required></label>
          <label class="field"><span>Fin (facultatif)</span><input type="date" name="end_date" value="${esc(it.end_date ?? "")}"></label>
        </div>
        <p class="small muted" id="eq"></p>
        <label class="field"><span>Notes</span><textarea name="notes" maxlength="1000">${esc(it.notes ?? "")}</textarea></label>`,
      onOpen: (form) => {
        const upd = () => {
          let a = null; try { a = numValue(form, "amount"); } catch {}
          $("#eq", form).textContent = a ? `Soit ${money(a * PER_MONTH[form.frequency.value], BASE)} par mois et ${money(a * PER_MONTH[form.frequency.value] * 12, BASE)} par an.` : "";
        };
        form.amount.addEventListener("input", upd);
        form.frequency.addEventListener("change", upd);
        const syncNew = () => {
          const isNewCat = form.category.value === "__new";
          $("#new-cat", form).hidden = !isNewCat;
          if (isNewCat) form.category_new.focus();
        };
        form.category.addEventListener("change", syncNew);
        form.kind.addEventListener("change", () => {
          const keep = form.category.value;
          form.category.innerHTML = catSelect(form.kind.value, isNew ? CATEGORIES[form.kind.value][0] : keep === "__new" ? "" : keep);
          syncNew();
        });
        upd();
      },
      onSubmit: async (form) => {
        const row = {
          ...(isNew ? {} : { id: it.id }),
          kind: form.kind.value,
          label: fieldValue(form, "label"),
          amount: numValue(form, "amount"),
          frequency: form.frequency.value,
          category: form.category.value === "__new" ? fieldValue(form, "category_new") : form.category.value,
          start_date: fieldValue(form, "start_date"),
          end_date: fieldValue(form, "end_date") || null,
          active: it.active,
          notes: fieldValue(form, "notes"),
        };
        if (!row.label) throw new Error("Indique un libellé.");
        if (!row.category) throw new Error("Donne un nom à la nouvelle catégorie.");
        if (row.amount == null || row.amount < 0) throw new Error("Montant invalide.");
        if (!row.start_date) throw new Error("Indique la date de première échéance.");
        if (row.end_date && row.end_date < row.start_date) throw new Error("La date de fin doit être après la première échéance.");
        row.amount = Math.round(row.amount * 100) / 100;
        await backend.saveBudget(row);
        return true;
      },
    });
    if (saved) { toast(isNew ? "Ligne ajoutée" : "Ligne modifiée"); reload(); }
  }

  await reload();
}
