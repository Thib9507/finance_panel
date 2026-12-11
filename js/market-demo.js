// Cours simulés pour le mode démo : marche aléatoire déterministe (même symbole => même courbe).
// Les niveaux de prix sont indicatifs et NE sont PAS des cours réels.

const CATALOG = [
  ["AAPL", "US0378331005", "Apple Inc.", "action", "NASDAQ", "USD", 255, 0.017, 0.12],
  ["MSFT", "US5949181045", "Microsoft Corporation", "action", "NASDAQ", "USD", 470, 0.015, 0.14],
  ["NVDA", "US67066G1040", "NVIDIA Corporation", "action", "NASDAQ", "USD", 170, 0.03, 0.45],
  ["AMZN", "US0231351067", "Amazon.com, Inc.", "action", "NASDAQ", "USD", 225, 0.019, 0.15],
  ["GOOGL", "US02079K3059", "Alphabet Inc.", "action", "NASDAQ", "USD", 250, 0.018, 0.16],
  ["TSLA", "US88160R1014", "Tesla, Inc.", "action", "NASDAQ", "USD", 400, 0.035, 0.1],
  ["MC.PA", "FR0000121014", "LVMH Moët Hennessy Louis Vuitton", "action", "Paris", "EUR", 610, 0.017, 0.02],
  ["AI.PA", "FR0000120073", "Air Liquide", "action", "Paris", "EUR", 170, 0.011, 0.08],
  ["TTE.PA", "FR0000120271", "TotalEnergies SE", "action", "Paris", "EUR", 55, 0.014, 0.04],
  ["OR.PA", "FR0000120321", "L'Oréal", "action", "Paris", "EUR", 370, 0.013, 0.03],
  ["SAN.PA", "FR0000120578", "Sanofi", "action", "Paris", "EUR", 88, 0.012, 0.02],
  ["AIR.PA", "NL0000235190", "Airbus SE", "action", "Paris", "EUR", 200, 0.017, 0.12],
  ["BNP.PA", "FR0000131104", "BNP Paribas", "action", "Paris", "EUR", 72, 0.016, 0.07],
  ["CW8.PA", "LU1681043599", "Amundi MSCI World UCITS ETF", "etf", "Paris", "EUR", 560, 0.009, 0.1],
  ["ESE.PA", "FR0011550185", "BNP Paribas Easy S&P 500 UCITS ETF", "etf", "Paris", "EUR", 29, 0.01, 0.12],
  ["PAEEM.PA", "FR0013412020", "Amundi PEA Emerging Markets ESG", "etf", "Paris", "EUR", 26, 0.011, 0.06],
  ["^FCHI", null, "CAC 40", "autre", "Paris", "EUR", 7900, 0.01, 0.05],
  ["^GSPC", null, "S&P 500", "autre", "SNP", "USD", 6400, 0.01, 0.11],
  ["GC=F", null, "Or (Gold futures)", "matiere", "COMEX", "USD", 4100, 0.01, 0.2],
  ["SI=F", null, "Argent (Silver futures)", "matiere", "COMEX", "USD", 50, 0.018, 0.2],
  ["CL=F", null, "Pétrole WTI (Crude oil futures)", "matiere", "NYMEX", "USD", 60, 0.02, -0.05],
  ["BZ=F", null, "Pétrole Brent (futures)", "matiere", "ICE", "USD", 64, 0.019, -0.05],
  ["PL=F", null, "Platine (futures)", "matiere", "NYMEX", "USD", 1500, 0.016, 0.1],
  ["PA=F", null, "Palladium (futures)", "matiere", "NYMEX", "USD", 1350, 0.02, 0],
  ["NG=F", null, "Gaz naturel (futures)", "matiere", "NYMEX", "USD", 4.2, 0.035, 0.05],
  ["HG=F", null, "Cuivre (futures)", "matiere", "COMEX", "USD", 5.1, 0.015, 0.08],
  ["BTC-USD", null, "Bitcoin USD", "crypto", "CCC", "USD", 92000, 0.03, 0.35],
  ["ETH-USD", null, "Ethereum USD", "crypto", "CCC", "USD", 3100, 0.038, 0.2],
  ["SOL-USD", null, "Solana USD", "crypto", "CCC", "USD", 140, 0.045, 0.3],
  ["XRP-USD", null, "XRP USD", "crypto", "CCC", "USD", 2.1, 0.04, 0.2],
  ["BNB-USD", null, "BNB USD", "crypto", "CCC", "USD", 880, 0.028, 0.25],
  ["DOGE-USD", null, "Dogecoin USD", "crypto", "CCC", "USD", 0.15, 0.05, 0.1],
  ["ADA-USD", null, "Cardano USD", "crypto", "CCC", "USD", 0.45, 0.045, 0],
  ["TRX-USD", null, "TRON USD", "crypto", "CCC", "USD", 0.28, 0.03, 0.2],
  ["AVAX-USD", null, "Avalanche USD", "crypto", "CCC", "USD", 14, 0.05, -0.05],
  ["LINK-USD", null, "Chainlink USD", "crypto", "CCC", "USD", 14, 0.045, 0.05],
  ["TON11419-USD", null, "Toncoin USD", "crypto", "CCC", "USD", 1.6, 0.045, -0.1],
  ["SUI20947-USD", null, "Sui USD", "crypto", "CCC", "USD", 1.6, 0.055, 0.2],
  ["DOT-USD", null, "Polkadot USD", "crypto", "CCC", "USD", 2.5, 0.045, -0.15],
  ["LTC-USD", null, "Litecoin USD", "crypto", "CCC", "USD", 85, 0.035, 0],
  ["XLM-USD", null, "Stellar USD", "crypto", "CCC", "USD", 0.25, 0.04, 0.05],
  ["SHIB-USD", null, "Shiba Inu USD", "crypto", "CCC", "USD", 0.0000085, 0.05, -0.05],
  ["UNI7083-USD", null, "Uniswap USD", "crypto", "CCC", "USD", 6, 0.05, 0],
  ["ATOM-USD", null, "Cosmos USD", "crypto", "CCC", "USD", 2.7, 0.045, -0.15],
  ["NEAR-USD", null, "NEAR Protocol USD", "crypto", "CCC", "USD", 1.9, 0.05, -0.05],
  ["IO29835-USD", null, "io.net USD", "crypto", "CCC", "USD", 0.3, 0.06, -0.2],
  ["EURUSD=X", null, "EUR/USD", "devise", "CCY", "USD", 1.16, 0.004, 0.02],
  ["USDEUR=X", null, "USD/EUR", "devise", "CCY", "EUR", 0.862, 0.004, -0.02],
  ["GBPEUR=X", null, "GBP/EUR", "devise", "CCY", "EUR", 1.14, 0.004, 0],
  ["CHFEUR=X", null, "CHF/EUR", "devise", "CCY", "EUR", 1.07, 0.003, 0.01],
  ["CADEUR=X", null, "CAD/EUR", "devise", "CCY", "EUR", 0.62, 0.004, 0],
  ["JPYEUR=X", null, "JPY/EUR", "devise", "CCY", "EUR", 0.0056, 0.005, -0.03],
].map(([symbol, isin, name, type, exchange, currency, price, vol, drift]) => ({ symbol, isin, name, type, exchange, currency, price, vol, drift }));

const norm = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function demoSearch(q) {
  const n = norm(q.trim());
  if (!n) return [];
  return CATALOG.filter((c) => norm(c.symbol).includes(n) || norm(c.name).includes(n) || (c.isin && norm(c.isin) === n))
    .slice(0, 10)
    .map(({ symbol, isin, name, exchange, type }) => ({ symbol, isin, name, exchange, type }));
}

// PRNG déterministe
function hashStr(s) { let h = 2166136261; for (const ch of s) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
function mulberry(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const DAYS = { "1mo": 31, "3mo": 92, "6mo": 183, "1y": 366, "5y": 1827, "max": 7300 };
const STEP = { "1mo": 1, "3mo": 1, "6mo": 1, "1y": 1, "5y": 7, "max": 30 };
const cache = new Map();

function fullPath(info) {
  // Trajectoire quotidienne sur 20 ans, calculée en remontant le temps depuis le prix actuel.
  if (cache.has(info.symbol)) return cache.get(info.symbol);
  const rnd = mulberry(hashStr(info.symbol));
  const n = DAYS.max;
  const out = new Float64Array(n + 1);
  out[n] = info.price;
  const mu = info.drift / 252;
  for (let i = n - 1; i >= 0; i--) {
    const z = Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd());
    out[i] = out[i + 1] / Math.exp(mu + info.vol * z);
  }
  cache.set(info.symbol, out);
  return out;
}

function infoFor(symbol) {
  const c = CATALOG.find((x) => x.symbol === symbol);
  if (c) return c;
  // Symbole inconnu : on invente un profil stable à partir du nom
  const r = mulberry(hashStr("profile:" + symbol));
  const fx = symbol.match(/^([A-Z]{3})EUR=X$/);
  if (fx) return { symbol, name: symbol, currency: "EUR", price: 0.5 + r(), vol: 0.004, drift: 0 };
  return { symbol, name: symbol, currency: /\.(PA|DE|AS|MI|MC|BR)$/.test(symbol) ? "EUR" : "USD", price: 20 + r() * 300, vol: 0.012 + r() * 0.02, drift: r() * 0.2 - 0.05 };
}

export function demoHistory(symbols, range) {
  const days = DAYS[range] ?? 366, step = STEP[range] ?? 1;
  const now = new Date(); now.setHours(17, 30, 0, 0);
  const series = {};
  for (const s of symbols) {
    const info = infoFor(s);
    const path = fullPath(info);
    const crypto = info.type === "crypto";
    const points = [];
    for (let back = Math.floor(days / step) * step; back >= 0; back -= step) {
      const d = new Date(now); d.setDate(d.getDate() - back);
      if (step === 1 && !crypto && (d.getDay() === 0 || d.getDay() === 6)) continue;
      points.push([d.getTime(), +path[DAYS.max - back].toPrecision(6)]);
    }
    series[s] = { symbol: s, currency: info.currency, name: info.name, points };
  }
  return { series, errors: {} };
}
