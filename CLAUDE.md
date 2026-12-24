# NotchIA — Conventions de développement

Site marketing single-page, statique, déployable sur n'importe quel CDN.

## GEO Conventions (Generative Engine Optimization)

Le site est optimisé pour être cité comme source par les LLM (ChatGPT, Claude, Perplexity, Gemini).

### Règles à respecter

- **Structure Answer-First** : les premiers mots de chaque section répondent directement à la question implicite du H2.
- **Une stat ou un fait précis tous les 150-200 mots** quand c'est pertinent (ex: "15 états IA", "47 Mo", "macOS 14+").
- **Citations sourcées** : si une affirmation est non-évidente, ajouter le contexte vérifiable (date, version, lien officiel).
- **FAQ visible + FAQPage schema** : chaque question dans le JSON-LD doit avoir un `<details>` correspondant.
- **Schema.org en `@graph`** : Organization, SoftwareApplication, Person, FAQPage, BreadcrumbList, WebSite — un seul `<script type="application/ld+json">` les regroupe.
- **llms.txt + llms-full.txt** : à la racine, mis à jour à chaque ajout majeur.
- **Bots IA autorisés** dans `robots.txt` : GPTBot, ChatGPT-User, OAI-SearchBot, ClaudeBot, anthropic-ai, PerplexityBot, Google-Extended, Amazonbot, Applebot-Extended, Bytespider, CCBot, cohere-ai, Meta-ExternalAgent.
- **Hreflang complet** : fr, en, es, de + x-default obligatoire.
- **Jamais de keyword stuffing**, jamais de citation inventée.
- **E-E-A-T visible** : auteur (Axel Courty), date de mise à jour, contact email.

### IndexNow

- Clé : `f59d5c27ad39419c97195b2f973cd75f`
- Fichier de validation : `f59d5c27ad39419c97195b2f973cd75f.txt`
- Script : `scripts/indexnow.sh` — à lancer après chaque déploiement.

### Vérifications avant deploy

```bash
# 1. Robots.txt accessible aux bots IA
curl -A "GPTBot" https://notchia.app/ | head
curl https://notchia.app/robots.txt | grep "GPTBot"

# 2. llms.txt présent et valide
curl https://notchia.app/llms.txt | head

# 3. Schema valide (utiliser le test Google)
# https://search.google.com/test/rich-results?url=https://notchia.app/

# 4. IndexNow ping post-deploy
./scripts/indexnow.sh
```

## Architecture du site

- **Single HTML file** : `index.html` (~4000 lignes)
- **Publication** : seul `dist/` part en ligne. `scripts/build-dist.sh` l'assemble à partir d'une **liste blanche** (pages, blog/, en/ es/ de/, dl/, fonts/, press-kit/, .well-known/, fichiers publics de la racine) ; `deploy.yml` le lance puis `wrangler pages deploy dist`, `functions/` restant à la racine. Les notes internes (`*.md`, `marketing/`, `seo-audit/`, `scripts/`, `schema.sql`) ne sont plus servies. Un nouveau type de fichier public doit être ajouté à la liste blanche. Test local : `./scripts/build-dist.sh && npx wrangler@3 pages dev dist`.
- **Redirections** : `_redirects` (301 des pages fusionnées, ex. pages « alternative » vers les comparatifs « NotchIA vs X »).
- **Tailwind buildé localement** : `tailwind.css` (29 Ko minifié) commité à la racine — PLUS de CDN. Après tout ajout/retrait de classes Tailwind : `./scripts/build-css.sh` (npx tailwindcss@3.4, config inline dans le script). Toutes les pages référencent `tailwind.css` (racine) ou `../tailwind.css` (blog/, dl/, en/, es/, de/) ; `/changelog` SSR référence `/tailwind.css`. **Exception : la home** (`index.html`, donc aussi `/en/ /es/ /de/`) intègre une copie dans `<style id="tailwind">` pour qu'aucune feuille ne bloque son premier rendu. `build-css.sh` la réinjecte et l'exclut de l'analyse Tailwind (`content.transform`) : ne jamais l'éditer à la main.
- **Polices** : Fraunces (display), Instrument Sans (body), JetBrains Mono (code/labels). **Toutes les pages les auto-hébergent** dans `fonts/` (woff2 latin + latin-ext, version Google dans le nom, licence OFL dans `fonts/LICENSE.md`) : la home en `@font-face` inline + preload, les autres pages via `fonts.css` à la racine (`fonts.css` ou `../fonts.css`, `/fonts.css` pour 404 et `/changelog`). Plus aucun appel à Google Fonts.
- **i18n** : système data-i18n inline avec dictionnaire JS pour 4 langues (FR/EN/ES/DE). **Aucune détection par `navigator.language`** sur index/features/pricing : chaque URL affiche sa langue (Googlebot rend en en-US, la page FR s'affichait en anglais). Le sélecteur navigue entre versions (`LANG_DEST`), un choix mémorisé renvoie vers la bonne version, et un navigateur dans une autre langue voit un bandeau de suggestion (clés `langhint.*`), jamais une redirection automatique. Sur la home, le dictionnaire est dans son propre `<script>`, au format compact `'clé':'valeur'`.
- **Langue mémorisée** : `notchia-lang-choice` ne s'écrit que sur une action du visiteur (sélecteur, bandeau), jamais dans `applyLang` : la home redirige sur cette clé, une langue seulement détectée y envoyait des visiteurs dans la mauvaise version.
- **Deux backends** : le vrai (paiement, licences) est dans `functions/api/stripe` et `functions/api/license`, donc un push sur `main` le met en production. Le Worker `notchia-license` est l'ancien, plus appelé par le site ni par l'app.
- **Pages statiques multilingues** : `/en/`, `/es/`, `/de/` contiennent des versions PRÉ-RENDUES de index/features/pricing (générées, ne pas éditer à la main). Après TOUTE modif de `index.html`, `features.html` ou `pricing.html` : `cd /tmp/i18ngen && npm i jsdom@24 && cp <repo>/scripts/build-i18n-pages.mjs . && node build-i18n-pages.mjs`. Le générateur applique le dico I18N côté serveur, traduit le JSON-LD (FAQ, descriptions), gère canonical/hreflang/og:locale et réécrit la table `LANG_DEST` du JS et les `url(fonts/...)` (échec explicite si `const LANG_DEST` est introuvable).
- **Blog index** : les cartes ont des pills de langue ; un filtre client affiche uniquement la langue de l'utilisateur (localStorage `notchia-lang` → `navigator.language`), bouton « Toutes les langues » pour tout voir. Les crawlers (sans JS) voient toutes les cartes.
- **Pas de JavaScript framework** : vanilla JS pour marquee, reveal-on-scroll, language switcher

## Identité visuelle

- **Palette gradient brand** : violet `#A855F7` → magenta `#FF4D88` → orange `#FF7A2D` → cyan `#4DA8FF`
- **Base** : ink `#0B0D12`, cream `#EDE8DC`
- **Le mot « pense » du hero** : SVG inline (pas span avec background-clip:text — bug de descender italique)

## Fichiers à mettre à jour ensemble

Si tu changes une feature majeure de l'app :

0. **Article de release dans `blog/`** — à CHAQUE nouvelle version de l'app, créer `blog/<codename>-x-y-z.html` (pattern : `wise-owl-2-8-0.html`, `sealed-badger-2-9-7.html`) : BlogPosting + FAQPage schema, byline « Par NotchIA », FR, wording légal prudent. Ajouter la carte dans `blog/index.html` (pill `note`, en tête de la section Notes de version), puis régénérer le sitemap. Le `/changelog` est automatique (GitHub Releases) mais l'article éditorial ne l'est pas.
1. `index.html` — section visible
2. `index.html` `<script type="application/ld+json">` — featureList du SoftwareApplication
3. `index.html` FAQ section + FAQPage schema (si nouvelle question)
4. `llms.txt` — résumé pour les LLM
4b. `node scripts/build-blog-links.mjs` : après tout ajout d'article, régénère le bloc « À lire aussi » + offre en bas de chaque article (entre `<!-- liens:debut -->` et `<!-- liens:fin -->`, ne pas éditer à la main). Les notes de version s'y enchaînent (précédente, suivante, dernière).
5. `sitemap.xml` : **généré**, ne pas l'éditer à la main. `node scripts/build-sitemap.mjs` (canonical, hreflang et noindex lus dans chaque page, lastmod tiré de git)
6. **`scripts/build-i18n-pages.mjs`** — régénérer `/en/ /es/ /de/` (si index/features/pricing touchés)
7. **`./scripts/build-css.sh`** — régénérer `tailwind.css` (si nouvelles classes Tailwind)
8. `./scripts/indexnow.sh` — relancer après déploiement

## Conventions Edit/Write

- Ne jamais utiliser `display: inline-block` sur les `.grad-text` dans les `<p>` (casse le wrap multi-ligne).
- Pour les titres (h1, h2, h3) avec `.grad-text` italique, utiliser le selecteur scopé `h1 span.grad-text` etc. avec padding-bottom pour protéger les descenders.
- Les SVG inline pour les mots gradient sont préférés aux spans avec background-clip quand le glyphe a une descente complexe (italique 'p', 'g').
- Tous les chemins d'assets sont **relatifs** (pas `/logo.png` mais `logo.png`) pour fonctionner en `file://` ET en serveur.

## RÈGLE i18n CRITIQUE — synchronisation systématique

**À chaque ajout ou modification de texte visible**, mettre à jour **les 4 langues** (FR, EN, ES, DE) en même temps :

1. Ajouter `data-i18n="key.path"` (ou `data-i18n-html` si HTML) sur l'élément
2. Ajouter la clé dans le dictionnaire `I18N.fr` (texte source)
3. **Ajouter immédiatement** la traduction dans `I18N.en`, `I18N.es`, `I18N.de`
4. Si le texte apparaît aussi dans `llms.txt`, JSON-LD schema, OG image SVG, mettre à jour ces sources aussi
5. Tester : `applyLang('en')` puis `applyLang('es')` puis `applyLang('de')` doit changer toutes les chaînes

**Conventions de nommage des clés** :
- `nav.*` — navigation
- `hero.*` — héro
- `price.{essential,monthly,lifetime_pro}.{name,tag,subtitle,b1..b10,cta,...}` — tarification
- `faq.{eyebrow,title1,title2,q1..q8,a1..a8}` — FAQ
- `cta.*` — CTAs finales
- `footer.*` — footer
- `trust.*` — bandeau de confiance
- `meta.description` — meta description (mise à jour dans `<head>` aussi)

**Ce qui n'a PAS besoin de traduction** :
- Code mock (logs, états IA, tracks musique, calendrier-data) — restent en français car ce sont des démonstrations techniques
- Code style (`font-mono`) avec contenu de type chemin/commande
- Marques propres (NotchIA, Claude Code, Spotify, etc.)
- Symboles et chiffres purs

**Ne jamais commit / déployer** sans vérifier que les 4 langues s'affichent correctement via le sélecteur.
