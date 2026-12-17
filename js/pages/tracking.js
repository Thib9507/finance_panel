// Page "Suivi des cours" : graphe de l'évolution du portefeuille, des groupes et des actifs,
// avec des cases à cocher sous le graphe pour choisir ce qui est affiché.
import { esc, money, pct, signCls, $, $$, parseYmd } from "../util.js";
import { loadPortfolio, sumSeries, seriesStats, flowFreePerf } from "../market.js";
import { CONFIG } from "../config.js";
import { applyOrders } from "../positions.js";

const BASE = CONFIG.BASE_CURRENCY;
const RANGES = [["1mo", "1 mois"], ["3mo", "3 mois"], ["6mo", "6 mois"], ["1y", "1 an"], ["5y", "5 ans"], ["max", "Max"]];
// Palette catégorielle validée (ordre fixe, jamais recyclée sans motif de trait différent)
const PALETTE = {
  light: ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"],
  dark: ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"],
};
const DASHES = [[], [7, 4], [2, 3]];
const PREF_KEY = "finance-panel-tracking";

function isDark() {
  const t = document.documentElement.dataset.theme;
  if (t === "dark") return true;
  if (t === "light") return false;
  return matchMedia("(prefers-color-scheme: dark)").matches;
}

function loadPrefs(userId) {
  try { return JSON.parse(localStorage.getItem(PREF_KEY + ":" + userId)) ?? {}; } catch { return {}; }
}
function savePrefs(userId, p) { try { localStorage.setItem(PREF_KEY + ":" + userId, JSON.stringify(p)); } catch {} }

export async function renderTracking(root, { backend, go }) {
  const user = backend.getUser();
  const prefs = loadPrefs(user.id);
  let range = prefs.range ?? "1y";
  let mode = prefs.mode ?? "value"; // value | perf
  let selected = new Set(prefs.selected ?? []);
  let firstVisit = !prefs.selected;
  let groups = [], assets = [], data = null, chart = null, seq = 0;

  let entries;
  [groups, assets, entries] = await Promise.all([backend.listGroups(), backend.listAssets(), backend.listAccountEntries().catch(() => [])]);
  // Quantités réelles dans le temps pour les actifs reliés à des ordres d'achat / vente
  assets = applyOrders(assets, entries);

  if (!assets.length) {
    root.innerHTML = `<div class="page-head"><div><h1>Suivi des cours</h1></div></div>
      <div class="empty"><h3>Rien à suivre pour l'instant</h3><p>Ajoute des actifs à ton portefeuille pour voir leur évolution ici.</p>
      <div class="actions"><a class="btn primary" href="#portefeuille">Aller au portefeuille</a></div></div>`;
    return;
  }

  // Toutes les séries possibles, avec une couleur attachée à l'entité (pas au rang)
  function buildSeries() {
    const n = data.days.length;
    const fp = (list) => flowFreePerf(list.map((a) => data.assets.get(a.id)), n);
    const out = [{ key: "total", kind: "total", label: "Portefeuille total", values: sumSeries(assets.map((a) => data.assets.get(a.id).values), n), ...fp(assets) }];
    let slot = 0;
    for (const g of groups) {
      const members = assets.filter((a) => a.group_ids.includes(g.id));
      out.push({ key: "g:" + g.id, kind: "group", label: g.name, sub: `${members.length} actif${members.length > 1 ? "s" : ""}`, slot: slot++,
        values: members.length ? sumSeries(members.map((a) => data.assets.get(a.id).values), n) : Array(n).fill(null), ...fp(members) });
    }
    for (const a of assets) {
      const d = data.assets.get(a.id);
      out.push({ key: "a:" + a.id, kind: "asset", label: a.name, sub: a.symbol ?? "manuel", slot: slot++, values: d.values, missing: d.missing, ...fp([a]) });
    }
    return out;
  }

  root.innerHTML = `
    <div class="page-head">
      <div><h1>Suivi des cours</h1><p>Valeur de tes positions dans le temps (quantités réellement détenues chaque jour d'après tes achats et ventes, × cours, convertis en ${BASE}). Les pourcentages mesurent la performance des cours, sans compter l'argent ajouté ou retiré. Coche ci-dessous ce que tu veux voir.</p></div>
    </div>
    <div class="figures" id="figs"></div>
    <div class="toolbar">
      <div class="seg" role="group" aria-label="Période">${RANGES.map(([k, l]) => `<button type="button" data-range="${k}" aria-pressed="${k === range}">${l}</button>`).join("")}</div>
      <div class="seg" role="group" aria-label="Affichage">
        <button type="button" data-mode="value" aria-pressed="${mode === "value"}">Valeur (${BASE})</button>
        <button type="button" data-mode="perf" aria-pressed="${mode === "perf"}">Performance (%)</button>
      </div>
    </div>
    <div class="chart-wrap"><canvas id="chart" aria-label="Graphe d'évolution du portefeuille" role="img"></canvas><div class="chart-msg" id="chart-msg">Chargement des cours…</div></div>
    <div class="series-list" id="series"></div>`;

  $$("[data-range]", root).forEach((b) => b.addEventListener("click", () => { range = b.dataset.range; $$("[data-range]", root).forEach((x) => x.setAttribute("aria-pressed", x === b)); persist(); load(); }));
  $$("[data-mode]", root).forEach((b) => b.addEventListener("click", () => { mode = b.dataset.mode; $$("[data-mode]", root).forEach((x) => x.setAttribute("aria-pressed", x === b)); persist(); draw(); }));

  function persist() { savePrefs(user.id, { range, mode, selected: [...selected] }); }

  async function load() {
    const my = ++seq;
    $("#chart-msg", root).hidden = false;
    $("#chart-msg", root).textContent = "Chargement des cours…";
    try {
      const d = await loadPortfolio(backend, assets, range);
      if (my !== seq) return;
      data = d;
      draw();
    } catch (e) {
      $("#chart-msg", root).textContent = "Cours indisponibles : " + e.message;
    }
  }

  function colorOf(s, dark) {
    if (s.kind === "total") return getComputedStyle(document.documentElement).getPropertyValue("--ink").trim() || (dark ? "#e9eeee" : "#14161a");
    return PALETTE[dark ? "dark" : "light"][s.slot % 8];
  }
  const dashOf = (s) => (s.kind === "total" ? [] : DASHES[Math.floor(s.slot / 8) % DASHES.length]);

  function draw() {
    if (!data) return;
    const all = buildSeries();
    const valid = new Set(all.map((s) => s.key));
    selected = new Set([...selected].filter((k) => valid.has(k)));
    if (firstVisit) {
      selected = new Set(["total", ...all.filter((s) => s.kind === "group").map((s) => s.key)]);
      if (selected.size === 1) all.filter((s) => s.kind === "asset").forEach((s) => selected.add(s.key));
      firstVisit = false;
      persist();
    }
    const dark = isDark();
    const t = seriesStats(all[0].values);
    // Variation = performance des cours, sans compter l'argent ajouté (achats) ou retiré (ventes)
    const lastOf = (arr) => { for (let i = arr.length - 1; i >= 0; i--) if (arr[i] != null) return arr[i]; return null; };
    const chg = (s) => lastOf(s.perf);

    // Chiffres clés de la période
    const assetStats = all.filter((s) => s.kind === "asset").map((s) => ({ s, st: { change: chg(s) } })).filter((x) => x.st.change != null);
    assetStats.sort((a, b) => b.st.change - a.st.change);
    const best = assetStats[0], worst = assetStats[assetStats.length - 1];
    const rl = RANGES.find(([k]) => k === range)[1].toLowerCase();
    $("#figs", root).innerHTML = `
      <div class="figure"><div class="label">Valeur du portefeuille</div><div class="value">${money(t.last, BASE)}</div><div class="sub muted">au ${esc(new Date(parseYmd(data.days[data.days.length - 1])).toLocaleDateString("fr-FR", { day: "numeric", month: "long" }))}</div></div>
      <div class="figure"><div class="label">Variation sur ${esc(rl)}</div><div class="value ${signCls(all[0].pnl)}">${(all[0].pnl >= 0 ? "+" : "") + money(all[0].pnl, BASE)}</div><div class="sub"><span class="${signCls(chg(all[0]))}">${pct(chg(all[0]))}</span> <span class="muted">hors achats et ventes</span></div></div>
      ${best ? `<div class="figure"><div class="label">Meilleur actif</div><div class="value ${signCls(best.st.change)}" style="font-size:24px">${pct(best.st.change)}</div><div class="sub">${esc(best.s.label)}</div></div>` : ""}
      ${worst && worst !== best ? `<div class="figure"><div class="label">Moins bon actif</div><div class="value ${signCls(worst.st.change)}" style="font-size:24px">${pct(worst.st.change)}</div><div class="sub">${esc(worst.s.label)}</div></div>` : ""}`;

    // Liste à cocher
    const block = (title, kind, items) => items.length ? `<div class="series-block">
      <h3><span>${title}</span>${kind !== "total" ? `<span class="links"><button type="button" data-all="${kind}">Tout cocher</button><button type="button" data-none="${kind}">Tout décocher</button></span>` : ""}</h3>
      ${items.map((s) => {
        const st = seriesStats(s.values);
        return `<label class="series-row">
          <input type="checkbox" data-key="${esc(s.key)}" ${selected.has(s.key) ? "checked" : ""}>
          <span class="lbl"><span class="swatch" style="background:${colorOf(s, dark)};${dashOf(s).length ? `background:repeating-linear-gradient(90deg,${colorOf(s, dark)} 0 ${dashOf(s)[0]}px,transparent ${dashOf(s)[0]}px ${dashOf(s)[0] + dashOf(s)[1]}px)` : ""}"></span>${esc(s.label)}${s.sub ? `<small>${esc(s.sub)}</small>` : ""}${s.missing ? ` <small class="down">cours indisponible</small>` : ""}</span>
          <span class="v">${money(st.last, BASE)}</span>
          <span class="c ${signCls(chg(s))}">${pct(chg(s))}</span>
        </label>`;
      }).join("")}</div>` : "";
    $("#series", root).innerHTML =
      block("Portefeuille", "total", all.filter((s) => s.kind === "total")) +
      block("Groupes d'actifs", "group", all.filter((s) => s.kind === "group")) +
      block("Actifs", "asset", all.filter((s) => s.kind === "asset"));
    $$("#series input[data-key]", root).forEach((c) => c.addEventListener("change", () => {
      c.checked ? selected.add(c.dataset.key) : selected.delete(c.dataset.key);
      persist(); updateChart(all, dark);
    }));
    $$("[data-all],[data-none]", root).forEach((b) => b.addEventListener("click", () => {
      const kind = b.dataset.all || b.dataset.none;
      all.filter((s) => s.kind === kind).forEach((s) => (b.dataset.all ? selected.add(s.key) : selected.delete(s.key)));
      $$("#series input[data-key]", root).forEach((c) => (c.checked = selected.has(c.dataset.key)));
      persist(); updateChart(all, dark);
    }));
    updateChart(all, dark);
  }

  function updateChart(all, dark) {
    const shown = all.filter((s) => selected.has(s.key));
    const msg = $("#chart-msg", root);
    msg.hidden = shown.length > 0;
    msg.textContent = "Coche au moins une série sous le graphe.";
    const muted = dark ? "#9aa7aa" : "#5b6168", grid = dark ? "rgba(255,255,255,.08)" : "rgba(20,22,26,.08)";
    const labels = data.days;
    const datasets = shown.map((s) => ({
      label: s.label,
      data: mode === "perf" ? s.perf : s.values,
      borderColor: colorOf(s, dark),
      backgroundColor: colorOf(s, dark),
      borderWidth: s.kind === "total" ? 2.5 : s.kind === "group" ? 2 : 1.5,
      borderDash: dashOf(s),
      pointRadius: 0, pointHoverRadius: 4, pointHitRadius: 6,
      tension: 0, spanGaps: false,
      order: s.kind === "total" ? 0 : 1,
    }));
    const long = range === "5y" || range === "max";
    const fmtY = (v) => (mode === "perf" ? (v > 0 ? "+" : "") + v.toLocaleString("fr-FR", { maximumFractionDigits: 0 }) + " %" : money(v, BASE, 0));
    const narrow = () => (chart?.width ?? root.clientWidth) < 520;
    const fmtTick = (i) => {
      const d = parseYmd(labels[i]);
      if (long && narrow()) return String(d.getFullYear());
      return d.toLocaleDateString("fr-FR", long ? { month: "short", year: "numeric" } : { day: "numeric", month: "short" });
    };
    if (!chart) {
      chart = new Chart($("#chart", root), {
        type: "line",
        data: { labels, datasets },
        options: {
          responsive: true, maintainAspectRatio: false, animation: false, normalized: true,
          interaction: { mode: "index", intersect: false },
          plugins: {
            legend: { display: false },
            tooltip: {
              itemSort: (a, b) => (b.parsed.y ?? 0) - (a.parsed.y ?? 0),
              callbacks: {
                title: (items) => parseYmd(labels[items[0].dataIndex]).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "long", year: "numeric" }),
                label: (c) => ` ${c.dataset.label} : ${c.parsed.y == null ? "—" : mode === "perf" ? pct(c.parsed.y) : money(c.parsed.y, BASE)}`,
              },
            },
          },
          scales: {
            x: { grid: { display: false }, ticks: { color: muted, maxRotation: 0, autoSkip: true, autoSkipPadding: 16, maxTicksLimit: narrow() ? 4 : 7, callback: (v, i) => fmtTick(i) }, border: { color: grid } },
            y: { position: "right", grid: { color: grid }, border: { display: false }, ticks: { color: muted, maxTicksLimit: 6, callback: fmtY } },
          },
        },
      });
    } else {
      chart.data.labels = labels;
      chart.data.datasets = datasets;
      chart.options.scales.x.ticks.callback = (v, i) => fmtTick(i);
      chart.options.scales.x.ticks.maxTicksLimit = narrow() ? 4 : 7;
      chart.options.scales.y.ticks.callback = fmtY;
      chart.options.scales.x.ticks.color = muted; chart.options.scales.y.ticks.color = muted;
      chart.options.scales.y.grid.color = grid;
      chart.update("none");
    }
  }

  await load();
  const mq = matchMedia("(prefers-color-scheme: dark)");
  const onTheme = () => draw();
  mq.addEventListener?.("change", onTheme);
  const themeObs = new MutationObserver(onTheme);
  themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => { chart?.destroy(); chart = null; mq.removeEventListener?.("change", onTheme); themeObs.disconnect(); seq++; };
}
