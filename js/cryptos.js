// Cryptos les plus connues, avec leur symbole Yahoo Finance.
// Attention : quand le ticker est ambigu, Yahoo ajoute un numéro (ex. io.net = IO29835-USD,
// car « IO » est une action). Vérifier le symbole sur finance.yahoo.com avant d'en ajouter.
export const POPULAR_CRYPTOS = [
  ["BTC-USD", "Bitcoin (BTC)"],
  ["ETH-USD", "Ethereum (ETH)"],
  ["XRP-USD", "XRP (XRP)"],
  ["BNB-USD", "BNB (BNB)"],
  ["SOL-USD", "Solana (SOL)"],
  ["DOGE-USD", "Dogecoin (DOGE)"],
  ["ADA-USD", "Cardano (ADA)"],
  ["TRX-USD", "TRON (TRX)"],
  ["AVAX-USD", "Avalanche (AVAX)"],
  ["LINK-USD", "Chainlink (LINK)"],
  ["TON11419-USD", "Toncoin (TON)"],
  ["SUI20947-USD", "Sui (SUI)"],
  ["DOT-USD", "Polkadot (DOT)"],
  ["LTC-USD", "Litecoin (LTC)"],
  ["XLM-USD", "Stellar (XLM)"],
  ["SHIB-USD", "Shiba Inu (SHIB)"],
  ["UNI7083-USD", "Uniswap (UNI)"],
  ["ATOM-USD", "Cosmos (ATOM)"],
  ["NEAR-USD", "NEAR Protocol (NEAR)"],
  ["IO29835-USD", "io.net (IO)"],
];

// Matières premières (contrats à terme Yahoo, cotés en USD)
export const COMMODITIES = [
  ["GC=F", "Or (once)"],
  ["SI=F", "Argent (once)"],
  ["PL=F", "Platine (once)"],
  ["PA=F", "Palladium (once)"],
  ["CL=F", "Pétrole WTI (baril)"],
  ["BZ=F", "Pétrole Brent (baril)"],
  ["NG=F", "Gaz naturel (MMBtu)"],
  ["HG=F", "Cuivre (livre)"],
];

// Devises : cours exprimé en euros (1 unité = x EUR)
export const CURRENCY_PAIRS = [
  ["USDEUR=X", "Dollar américain (USD)"],
  ["GBPEUR=X", "Livre sterling (GBP)"],
  ["CHFEUR=X", "Franc suisse (CHF)"],
  ["JPYEUR=X", "Yen (JPY)"],
  ["CADEUR=X", "Dollar canadien (CAD)"],
];
