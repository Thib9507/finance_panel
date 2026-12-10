// Edge Function "market-data" : proxy vers les données de marché (Yahoo Finance, sans clé API).
// Le navigateur ne peut pas appeler Yahoo directement (CORS) : la page passe par cette fonction.
// Appels (POST JSON, JWT Supabase requis) :
//   { action: "search",  query: "total" }
//   { action: "history", symbols: ["AAPL","GC=F"], range: "1y" }
// Les réponses sont mises en cache dans public.market_cache (clé service uniquement).

import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

// range demandé -> intervalle Yahoo + durée de cache (secondes)
const RANGES: Record<string, { interval: string; ttl: number }> = {
  "1mo": { interval: "1d", ttl: 3600 },
  "3mo": { interval: "1d", ttl: 3600 },
  "6mo": { interval: "1d", ttl: 3600 },
  "1y": { interval: "1d", ttl: 3600 },
  "5y": { interval: "1wk", ttl: 6 * 3600 },
  "max": { interval: "1mo", ttl: 24 * 3600 },
};

const SYMBOL_RE = /^[A-Za-z0-9.\-=^]{1,32}$/;

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

async function cached<T>(key: string, ttl: number, load: () => Promise<T>): Promise<T> {
  const { data } = await admin.from("market_cache").select("payload, fetched_at").eq("key", key).maybeSingle();
  if (data && Date.now() - new Date(data.fetched_at).getTime() < ttl * 1000) return data.payload as T;
  try {
    const payload = await load();
    await admin.from("market_cache").upsert({ key, payload, fetched_at: new Date().toISOString() });
    return payload;
  } catch (e) {
    if (data) return data.payload as T; // cache périmé plutôt que rien
    throw e;
  }
}

async function yahoo(url: string) {
  const res = await fetch(url, { headers: { "User-Agent": UA, "Accept": "application/json" } });
  if (!res.ok) throw new Error(`Yahoo ${res.status}`);
  return res.json();
}

const TYPE_MAP: Record<string, string> = {
  EQUITY: "action", ETF: "etf", MUTUALFUND: "etf", FUTURE: "matiere",
  CRYPTOCURRENCY: "crypto", CURRENCY: "devise", INDEX: "autre",
};

async function search(query: string) {
  const q = query.trim().slice(0, 60);
  if (!q) return [];
  return cached(`search:${q.toLowerCase()}`, 7 * 86400, async () => {
    const d = await yahoo(`https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=10&newsCount=0&listsCount=0`);
    return (d.quotes ?? [])
      .filter((x: any) => x.symbol && TYPE_MAP[x.quoteType])
      .map((x: any) => ({
        symbol: x.symbol,
        name: x.longname || x.shortname || x.symbol,
        exchange: x.exchDisp || x.exchange || "",
        type: TYPE_MAP[x.quoteType],
      }));
  });
}

async function history(symbol: string, range: string) {
  const { interval, ttl } = RANGES[range];
  return cached(`hist:${symbol}:${range}`, ttl, async () => {
    const d = await yahoo(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=${interval}`);
    const r = d?.chart?.result?.[0];
    if (!r) throw new Error(`Aucune donnée pour ${symbol}`);
    let currency: string = r.meta?.currency ?? "USD";
    let factor = 1;
    // Cotations en pence (Londres) / cents (Johannesburg) -> unité principale
    if (currency === "GBp") { currency = "GBP"; factor = 0.01; }
    if (currency === "ZAc") { currency = "ZAR"; factor = 0.01; }
    const ts: number[] = r.timestamp ?? [];
    const closes: (number | null)[] = r.indicators?.adjclose?.[0]?.adjclose ?? r.indicators?.quote?.[0]?.close ?? [];
    const points: [number, number][] = [];
    ts.forEach((t, i) => { const c = closes[i]; if (c != null && isFinite(c)) points.push([t * 1000, +(c * factor).toFixed(6)]); });
    const last = r.meta?.regularMarketPrice;
    if (last != null && points.length) {
      const lastTs = (r.meta.regularMarketTime ?? 0) * 1000;
      if (lastTs > points[points.length - 1][0]) points.push([lastTs, +(last * factor).toFixed(6)]);
    }
    return { symbol, currency, name: r.meta?.longName ?? r.meta?.shortName ?? symbol, points };
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST attendu" }, 405);
  let body: any;
  try { body = await req.json(); } catch { return json({ error: "JSON invalide" }, 400); }

  try {
    if (body.action === "search") {
      return json({ results: await search(String(body.query ?? "")) });
    }
    if (body.action === "history") {
      const range = RANGES[body.range] ? body.range : "1y";
      const symbols: string[] = Array.isArray(body.symbols) ? body.symbols : [];
      const clean = [...new Set(symbols.map(String))].filter((s) => SYMBOL_RE.test(s)).slice(0, 40);
      const out: Record<string, unknown> = {};
      const errors: Record<string, string> = {};
      await Promise.all(clean.map(async (s) => {
        try { out[s] = await history(s, range); } catch (e) { errors[s] = String((e as Error).message ?? e); }
      }));
      return json({ series: out, errors });
    }
    return json({ error: "action inconnue" }, 400);
  } catch (e) {
    return json({ error: String((e as Error).message ?? e) }, 502);
  }
});
