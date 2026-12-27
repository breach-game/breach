# Déployer BREACH

Le jeu est un site statique : `pnpm build` produit `apps/game/dist`, qui se dépose tel quel sur n'importe quel hébergeur de fichiers. Il n'y a ni serveur de jeu, ni compte, ni base de données. Tous les chemins sont relatifs, donc le site fonctionne aussi bien à la racine d'un domaine que dans un sous-dossier.

Le jeu est en ligne sur **https://breach.insertnocoin.eu**, publié par Cloudflare Pages après chaque fusion sur `main`. Son ancienne adresse, https://breach-game.github.io/breach/, reste sur GitHub Pages et ne sert plus qu'à y conduire les joueurs.

## Le jeu : Cloudflare Pages

1. Dans Cloudflare, créer un projet Pages relié au dépôt `breach-game/breach`, branche de production `main`.
2. Commande de build : `pnpm install --frozen-lockfile && pnpm test && pnpm packs:check && VITE_APP_VERSION=$CF_PAGES_COMMIT_SHA pnpm build`. Dossier de sortie : `apps/game/dist`. Variables : `NODE_VERSION` = `26`, et `VITE_RUM_TOKEN`, le jeton public d'écriture du RUM OpenObserve de `rum.mornati.net`. C'est un jeton client, visible dans le code servi au joueur. Sans lui, le build ne mesure rien. Le serveur RUM doit accepter l'origine `https://breach.insertnocoin.eu` (CORS).
3. Brancher le domaine `breach.insertnocoin.eu` dans l'onglet « Domaines personnalisés ».

Le build écrit un fichier `_headers` que Cloudflare Pages applique : politique de sécurité du contenu en en-tête (avec `frame-ancestors 'none'`, que la balise meta ne peut pas exprimer), `nosniff`, pas de référent, permissions fermées, cache long sur `/assets/` et pas de cache sur le catalogue des packs. Sur un hébergeur qui ignore ce fichier, la balise meta de `index.html` s'applique seule et le jeu refuse de démarrer dans le cadre d'un autre site.

## L'ancienne adresse : GitHub Pages

Un navigateur lie les sauvegardes à une adresse. Le workflow « Old address » publie donc `apps/passage` : une page qui lit les sauvegardes et les réglages, puis ouvre la nouvelle adresse avec eux dans le fragment de l'URL, qui n'est jamais envoyé à un serveur. Le jeu les range à l'arrivée (`apps/game/src/passage.ts`), sans rien remplacer. La clé d'API du joueur n'est pas transportée : il la saisit de nouveau.

Ne pas renseigner de domaine personnalisé dans les réglages Pages de ce dépôt : GitHub redirigerait lui-même l'ancienne adresse, sans les sauvegardes.

## Ce que vit un joueur pendant une mise à jour

Rien ne recharge la page d'un joueur en pleine partie : il continue sur la version qu'il a chargée, et la nouvelle arrive à sa prochaine visite ou à son prochain rechargement.

- **Sa sauvegarde.** Elle note la version du monde et de chaque mission. Si la mise à jour ne change ni le monde ni la mission en cours, la partie reprend exactement où elle en était. Sinon, les missions terminées et leurs scores sont gardés, la mission en cours reprend à son début, et Ada le dit au joueur. Le moteur décide avec `planResume` (`packages/engine/src/progress.ts`). Changer la version d'un pack quand une modification rend ses anciennes sauvegardes incohérentes (objectifs, règles, fichiers) ; une correction de texte n'en a pas besoin.
- **Une page restée ouverte sur l'ancienne version.** Les écrans chargés à la demande (démarrage, bureau, missions de la communauté) ont des noms de fichiers qui changent à chaque build, et le catalogue des packs change avec eux. Une page chargée avant la mise à jour ne les trouve plus : au lieu d'une page blanche, le jeu affiche « Une nouvelle version de BREACH est en ligne » avec un bouton qui enregistre la partie puis recharge la page.
- **Changer de navigateur.** Depuis l'écran titre, le joueur peut télécharger sa progression (missions terminées et scores, dans un petit fichier JSON) et l'importer ailleurs. Le fichier importé est vérifié strictement (`parseProgressFile`) ; une mission en cours n'y figure pas et reprend à son début.

## À vérifier après la mise en ligne

- L'écran titre s'affiche, une nouvelle partie démarre, la mission 0 se termine.
- Dans l'onglet réseau du navigateur, aucune requête ne sort du domaine tant qu'aucune clé d'API n'est réglée, sauf la mesure des visites vers `rum.mornati.net` (aucune avec Do Not Track, Global Privacy Control ou la mesure coupée dans les réglages). Aucun cookie n'est posé ; aucune requête ne part vers `browsersdk.openobserve.ai` ni un autre CDN.
- La console n'affiche aucune erreur de politique de sécurité du contenu ni de Trusted Types.
- Les packs officiels sont épinglés au build : déposer le catalogue et les packs du même build que le code, sinon le jeu les refuse.
- La sauvegarde survit à un rechargement de la page.
- « Missions de la communauté » affiche le catalogue de `breach-game/packs` (publié par le dépôt `packs` lui-même, avec sa signature). C'est la seule requête vers une autre adresse, et seulement à l'ouverture de cet écran.

## Ce qui reste à décider

- La passerelle LLM (après la v1) aura son propre déploiement et sa propre origine à ajouter à `connect-src`.
