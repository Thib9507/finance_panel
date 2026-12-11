# CLAUDE.md — Panel finance

Application web statique de gestion de finances personnelles, hébergée sur **GitHub Pages**,
avec **Supabase** pour l'authentification (e-mail + mot de passe), la base Postgres et une
Edge Function qui récupère les cours de marché. L'interface est entièrement en **français**.

## Règles de travail (demandées par l'utilisateur)

- **Avant tout commit**, publier un artefact de test (mode démo) et attendre la validation de
  l'utilisateur. Regrouper les modifications pour limiter le nombre de commits.
- Répondre en français.
- Tenir ce fichier à jour quand l'architecture ou les conventions changent.

## Architecture

```
index.html                 Coquille HTML : polices, Chart.js (vendor), js/app.js en module
css/style.css              Tout le style (thème clair/sombre via light-dark(), responsive)
js/config.js               URL + clé publique Supabase, devise de base (EUR). Vide => mode démo
js/app.js                  Démarrage, écran de connexion, barre de navigation + menu « Compte »
                           (e-mail, mot de passe, déconnexion), routage par hash
js/util.js                 Échappement HTML, formatage (fr-FR), dates locales, modal, toast, icônes
js/market.js               Calculs portefeuille : conversion devise, alignement des dates, sommes
js/cryptos.js              Listes rapides du formulaire : cryptos, matières premières, devises (symboles Yahoo)
js/market-demo.js          Cours simulés déterministes pour le mode démo (PAS des cours réels)
js/backend/index.js        Choisit le backend : Supabase si configuré, sinon démo (?demo force la démo)
js/backend/supabase.js     Backend réel (supabase-js 2 chargé depuis jsDelivr en ESM)
js/backend/demo.js         Backend local (localStorage) avec la même interface
js/pages/auth.js           Connexion / création de compte / mot de passe oublié
js/pages/portfolio.js      Page « Portefeuille » : actifs, groupes, valeur et plus-values
js/pages/tracking.js       Page « Suivi des cours » : graphe Chart.js + cases à cocher
js/pages/budget.js         Page « Budget » : revenus, abonnements, charges, échéances
vendor/chart-4.5.1.umd.min.js  Chart.js vendored (licence MIT dans vendor/chart-LICENSE.md)
supabase/migrations/       Schéma SQL + RLS (à appliquer dans l'ordre)
supabase/functions/market-data/index.ts  Edge Function proxy des cours (Yahoo Finance)
```

Pas de build, pas de framework, pas de npm : des modules ES servis tels quels.
Routes : `#portefeuille` (défaut), `#suivi`, `#budget`.

### Interface d'un backend

Les deux backends (`demo.js`, `supabase.js`) exposent exactement les mêmes méthodes, toutes
asynchrones sauf `getUser`/`onAuth` :

- Auth : `init`, `getUser`, `onAuth(cb)`, `signUp`, `signIn`, `signOut`, `resetPassword`, `updatePassword`, `updateEmail -> {needsConfirmation}`
- Groupes : `listGroups`, `saveGroup(g) -> id`, `deleteGroup(id)`
- Actifs : `listAssets` (avec `group_ids`), `saveAsset(asset, groupIds) -> id`, `setMembership(assetId, groupId, on)`, `deleteAsset(id)`
- Budget : `listBudget`, `saveBudget(item)`, `deleteBudget(id)`
- Marché : `searchSymbols(q)`, `history(symbols, range)` → `{ series: {SYM: {currency, name, points: [[ms, close]]}}, errors }`
- Démo seulement : `seedExample("portfolio" | "budget")`

Toute nouvelle fonctionnalité de données doit être ajoutée **aux deux** backends.

### Données de marché

- Source : endpoints publics Yahoo Finance (`v8/finance/chart` pour l'historique,
  `v1/finance/search` pour la recherche), sans clé API. Ils ne sont pas officiels et peuvent
  changer : tout passe par l'Edge Function `market-data`, seul endroit à adapter.
- Le navigateur ne peut pas appeler Yahoo (CORS) → l'Edge Function sert de proxy et met en
  cache dans `public.market_cache` (TTL 1 h pour le quotidien, plus long pour 5 ans / max).
- Symboles Yahoo : actions `AAPL`, `MC.PA` (Paris), ETF `CW8.PA`, matières premières `GC=F`
  (or), `SI=F` (argent), `CL=F` (WTI), `BZ=F` (Brent), crypto `BTC-USD`, devises `USDEUR=X`.
- Cryptos à ticker ambigu : Yahoo ajoute un numéro (io.net = `IO29835-USD`, Toncoin =
  `TON11419-USD`, Sui = `SUI20947-USD`, Uniswap = `UNI7083-USD`).
- Conversion en EUR : historique `{DEVISE}EUR=X` récupéré automatiquement.
- Cotations en pence (`GBp`) / cents (`ZAc`) ramenées à l'unité principale dans la fonction.
- Ranges acceptés : `1mo 3mo 6mo 1y` (quotidien), `5y` (hebdo), `max` (mensuel).

### Calculs (js/market.js)

- Valeur d'un actif à une date = quantité actuelle × cours × taux de change du jour.
  On ne gère pas (encore) l'historique des transactions : le graphe montre la valeur des
  positions **actuelles** dans le passé.
- Axe des dates = union des jours de cotation ; chaque série est complétée vers l'avant
  (dernier cours connu). Avant la première cotation : `null`.
- Groupe / total = somme point par point, `null` tant qu'un membre n'a pas de cours.
- Plus-value = valeur actuelle − coût de revient ; coût = prix d'achat × quantité +
  `purchase_fees` (frais d'achat / courtage, montant total dans la devise de l'actif),
  converti au taux de change actuel.
- `ter` : frais de gestion annuels (%) d'un ETF / fonds / obligation. Déjà inclus dans le cours,
  donc **non déduit** de la valeur : seulement affiché (badge + estimation €/an).
- Actif « sans cotation » (`symbol = null`) : valeur constante = `manual_price` ou `unit_price`.
- Staking (cryptos) : `staking_apy` (%/an) + `staking_since`. `quantity` = quantité mise en
  staking à cette date ; `quantityAt(a, jour)` ajoute les récompenses estimées (APY composé
  quotidiennement). Utilisé pour la valeur, le graphe et la colonne Quantité. Le coût d'achat
  reste `unit_price × quantity` : les récompenses comptent donc en plus-value.
- `isin` : identifiant unique international du titre, facultatif, validé (format + clé de
  contrôle Luhn, `isValidIsin`). Yahoo ne renvoie pas l'ISIN : il est rempli quand l'utilisateur
  recherche par ISIN, sinon saisi à la main. Matières premières / cryptos : pas d'ISIN.

### Formulaire d'actif (js/pages/portfolio.js)

- On choisit d'abord le type (boutons), puis `TYPE_UI` adapte libellés, exemples et liste
  rapide ; les champs portant `data-for="types…"` ne s'affichent que pour ces types :
  ISIN (action, etf, obligation), TER (etf, obligation), staking (crypto),
  « sans cotation » (autre, obligation). Choisir un résultat de recherche d'un autre type
  bascule le type.

### Budget (js/pages/budget.js)

- `kind` : `income` (revenu), `subscription` (abonnement), `expense` (charge fixe).
- `frequency` : `weekly`, `monthly`, `quarterly`, `yearly` ; équivalent mensuel = montant ×
  (52/12, 1, 1/3, 1/12).
- Les échéances sont calculées depuis `start_date` (jour du mois conservé, borné à la fin du
  mois) jusqu'à `end_date`. Une ligne en pause (`active = false`) ou terminée ne compte pas.
- Catégories : texte libre en base. Le formulaire propose une liste déroulante (catégories
  déjà utilisées dans le budget, puis suggestions du type, puis « + Nouvelle catégorie… »).
  Le tableau « Toutes les lignes » a un filtre par catégorie.

## Base de données (Supabase)

Tables : `asset_groups`, `assets`, `asset_group_members` (n-n), `budget_items`, `market_cache`.
- Chaque table métier a `user_id uuid default auth.uid()` et **RLS activée** avec 4 policies
  `own_*` (`(select auth.uid()) = user_id`) : un compte ne voit que ses lignes.
- `asset_group_members` a un trigger qui vérifie que l'actif et le groupe appartiennent au
  même utilisateur.
- `market_cache` : RLS activée **sans policy** → accessible uniquement par la clé service
  (Edge Function).
- Ne jamais mettre la clé `service_role` côté client. La clé publique (anon/publishable) dans
  `js/config.js` est faite pour être exposée.

Modifier le schéma = ajouter un nouveau fichier dans `supabase/migrations/` (horodaté) et
l'appliquer ; ne pas réécrire une migration déjà appliquée.

## Conventions de code

- JavaScript moderne en modules ES, pas de dépendance hors Chart.js et supabase-js.
- **Toujours échapper** les données utilisateur insérées en HTML (`esc()` de util.js).
- Dates : chaînes `YYYY-MM-DD` locales (`ymd`, `parseYmd`, `today`) — jamais `toISOString()`
  pour une date du jour (décalage UTC).
- Nombres saisis : `numValue()` accepte la virgule décimale.
- Pas de `alert/confirm/prompt` : utiliser `modal()` / `confirmDialog()`.
- Formatage monétaire et dates en `fr-FR`.
- Couleurs des séries du graphe : palette catégorielle fixe (8 teintes validées daltonisme),
  attribuée par entité (ordre de création), jamais par rang ; au-delà de 8, même teinte avec
  un trait pointillé. Le total est toujours à l'encre (noir / blanc).
- Préférences d'affichage du suivi (période, mode, séries cochées) en localStorage par compte.

## Tester

- Local : `python3 -m http.server 8000` puis http://localhost:8000/?demo (mode démo forcé).
- Le mode démo stocke tout dans `localStorage` (clé `finance-panel-demo-v1`) ; cours simulés.
- Artefact de test : l'artefact ne peut pas joindre Supabase (CSP). Publier les fichiers du site
  avec un `js/config.js` aux valeurs vides pour qu'il démarre en mode démo (slug artefact :
  c8de27bc-f264-4ea9-a7af-13240dd998cb).
- Vérifier desktop + mobile (390 px) + thème sombre, et l'isolation entre deux comptes.

## Déploiement

- Projet Supabase : `finance-panel`, ref `yjjvnrobtngtqscbursn`, région eu-west-3 (Paris).

- GitHub Pages : branche `main`, dossier racine (`.nojekyll` présent).
- Supabase → Authentication → URL Configuration : mettre l'URL GitHub Pages
  (`https://thib9507.github.io/finance_panel/`) en Site URL et Redirect URL, sinon les liens
  de confirmation / réinitialisation d'e-mail pointent vers localhost.
- Edge Function : `supabase functions deploy market-data` (vérification JWT activée).
