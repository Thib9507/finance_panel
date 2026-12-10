# Panel finance

Application web de gestion de finances personnelles (comptes e-mail + mot de passe) :

- **Portefeuille** : saisie des actifs (actions, ETF, or, pétrole, crypto, devises, actifs sans cotation) et de groupes d'actifs.
- **Suivi des cours** : graphe de l'évolution du portefeuille, des groupes et des actifs, avec cases à cocher pour choisir ce qui s'affiche (valeur en € ou performance en %).
- **Budget** : revenus, abonnements et charges récurrentes ramenés au mois, répartition par catégorie, prochaines échéances.

Site statique (GitHub Pages) + Supabase (auth, Postgres avec RLS, Edge Function `market-data` pour les cours Yahoo Finance).

Essayer sans compte Supabase : ajouter `?demo` à l'URL (données locales, cours simulés).

Documentation technique : [CLAUDE.md](CLAUDE.md).
