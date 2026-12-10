// Configuration publique de l'application.
// La clé "anon" / "publishable" de Supabase est faite pour être exposée côté navigateur :
// la sécurité des données repose sur les policies RLS (voir supabase/migrations).
// Laisser SUPABASE_URL vide => l'application tourne en mode démo (données locales, cours simulés).
export const CONFIG = {
  SUPABASE_URL: "https://yjjvnrobtngtqscbursn.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_KnK5jdyK_uMPzAdHhTUw5A_5WXgHE50",
  BASE_CURRENCY: "EUR",
  MARKET_FUNCTION: "market-data",
};
