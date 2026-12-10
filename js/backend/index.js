// Choix du backend : Supabase si configuré, sinon mode démo local.
import { CONFIG } from "../config.js";
import { demoBackend } from "./demo.js";

export async function createBackend() {
  const forceDemo = new URLSearchParams(location.search).has("demo");
  if (CONFIG.SUPABASE_URL && CONFIG.SUPABASE_ANON_KEY && !forceDemo) {
    // Pas de repli silencieux vers la démo : on ne veut pas que des données réelles
    // soient saisies dans le stockage local par erreur.
    const { supabaseBackend } = await import("./supabase.js");
    await supabaseBackend.init();
    return supabaseBackend;
  }
  await demoBackend.init();
  return demoBackend;
}
