# Kit de soumission et de lancement, décembre 2026

Textes prêts à coller, vérifiés le 6 décembre 2026 contre l'app publiée (2.9.27) et le site. Rien n'a été soumis ni posté : c'est Axel qui valide, crée les comptes et publie.

Ce fichier remplace les anciens kits de ce dossier, qui contiennent des erreurs (GitHub Copilot présenté comme pris en charge, licence GPL-3.0, 16 formats, « presse-papiers illimité »). Ne plus les recopier.

Règles pour tous les textes ci-dessous : pas de Copilot, pas de « fork », pas de « premier » ni de « seul », pas de faux avis, pas de vote demandé, pas de tiret cadratin. Les fonctions de la 2.9.28 (onglet Jeux, onglets masquables, notification de question) ne s'ajoutent qu'une fois la release en ligne sur github.com/coaxel2/NotchIA : des lignes optionnelles sont prévues à la fin.

## Faits de référence (à ne pas modifier sans vérifier)

- App macOS indépendante (éditeur en France), version 2.9.27 du 28 octobre 2026.
- macOS 15 ou plus récent, Apple Silicon et Intel. Interface en français, anglais, espagnol, allemand.
- Gratuit (Essentiel, sans limite de durée) : musique multi-source avec paroles, calendrier et rappels, HUD système, Sneak Peek, détections (appels, AirPods, enregistrement d'écran), concentration avec statistiques, Digest d'actualité résumé par Apple Intelligence sur le Mac (macOS 26+), personnalisation.
- Pro : suivi en direct de Claude Code et Codex (15 états d'activité, jetons, contexte, quotas 5 h et 7 j, un créneau par terminal, notification de fin de tour, clic vers le bon terminal), étagère de fichiers, convertisseur à 13 formats de sortie, résumé de PDF (même scanné) et de fichiers texte par Apple Intelligence, historique du presse-papiers jusqu'à 100 entrées.
- Prix : Pro 2,99 €/mois (1 Mac) ou 24,99 € à vie (2 Mac). Paiement Stripe, clé par e-mail.
- Distribution : DMG sur notchia.app/install ou `brew install --cask coaxel2/notchia/notchia`. Hors Mac App Store, DMG signé non notarisé (autorisation au premier lancement).
- Code source : **propriétaire**. Le dépôt public github.com/coaxel2/NotchIA ne contient que les versions publiées, pas le code.
- Ce que l'app ne fait pas : elle n'approuve pas les demandes d'autorisation de Claude Code depuis l'encoche (elle les signale et ramène le terminal).

## 1. AlternativeTo : corriger la fiche existante

La fiche https://alternativeto.net/software/notchia/about/ existe déjà (créée en juin 2026) et affiche trois erreurs reprises par les moteurs de recherche et les IA : « Open Source (GPL-3.0) », le suivi de GitHub Copilot, et une seule alternative listée (Tendedero). Bouton « Edit » ou « Suggest changes » sur la fiche, connecté au compte d'Axel.

**License** : Proprietary (Freemium : Free + Paid)

**Pricing** : Freemium. Free version with no time limit. Pro: €2.99/month (1 Mac) or €24.99 one-time (2 Macs).

**Short description (≤ 270 caractères)**
NotchIA turns the MacBook notch into a control center: media with lyrics, calendar, focus timer, on-device Apple Intelligence news digest, file shelf and converter, clipboard history, and live tracking of Claude Code and Codex sessions.

**Description longue**
NotchIA is an independent macOS app that turns the MacBook notch (or a menu-bar area on Macs without a notch) into a control center. The free version covers multi-source media with synced lyrics, calendar and reminders, system HUD, focus timer with statistics, live activities and an Apple Intelligence news digest generated on your Mac from your own RSS feeds. Pro adds live tracking of Claude Code and Codex (15 activity states, tokens, context window, 5-hour and 7-day quotas, one slot per terminal, end-of-turn notifications), a file shelf with a 13-format converter and on-device PDF summaries, and clipboard history up to 100 entries. Everything runs locally, with no telemetry. macOS 15+, Apple Silicon and Intel, English, French, Spanish and German.

**Source code** : retirer le lien de code source (le dépôt public ne contient que les versions publiées).

**Tags** : macos, macbook-notch, menu-bar, productivity, claude-code, codex, apple-intelligence, clipboard-manager, file-converter, pomodoro, media-controller, privacy

**Ajouter NotchIA comme alternative** (bouton « Add alternative » sur chaque page, une phrase factuelle par page) :
- NotchNook : « Free version with no time limit, detailed Claude Code and Codex activity, on-device Apple Intelligence summaries, Intel support in Pro, 4 languages. »
- Alcove : « Adds a file shelf, clipboard history, focus timer, calendar and Claude Code / Codex tracking, with a free version. »
- MediaMate : « Goes beyond media: calendar, focus timer, file shelf, clipboard history and AI agent tracking, with a free version. »
- Boring Notch : « Proprietary alternative with a free version, Claude Code and Codex tracking, on-device Apple Intelligence digest and PDF summaries. »
- Claude Island / Vibe Notch, Notchi : « Tracks Claude Code and Codex in the notch (15 states, tokens, quotas) inside a full notch app with media, calendar and files. »

## 2. Product Hunt

La page https://www.producthunt.com/products/notchia existe et affiche « Free ». À corriger dans les réglages du produit : **Pricing : Freemium**.

Un nouveau lancement est possible pour une mise à jour importante. Moment conseillé : après la publication de la 2.9.28 (nouveautés à montrer). Texte prêt, à compléter avec les lignes optionnelles de la fin si la 2.9.28 est en ligne.

**Nom** : NotchIA
**Tagline (≤ 60 caractères)** : Your MacBook notch as a control center for AI and focus
**Topics** : Mac, Productivity, Developer Tools, Artificial Intelligence
**Description (≤ 260 caractères)**
NotchIA turns the MacBook notch into a control center: media, calendar, focus timer, file shelf, clipboard, and live tracking of Claude Code and Codex. Apple Intelligence summaries run on your Mac. Free version, Pro from €2.99/month or €24.99 for life.

**Premier commentaire du créateur**
Hi Product Hunt, I'm the developer of NotchIA, an independent macOS app made in France.
I spend my days with Claude Code running in a terminal while I work in other windows. I kept switching back to check whether it was done or waiting for me. The notch is the only part of the screen that is always visible, so I put the agent's status there: the current tool (15 states), tokens, context usage, 5-hour and 7-day quotas, one slot per terminal, a notification when Claude is done, and one click to get back to the right terminal. It reads the session files on your Mac; nothing goes to a server.
Around that, NotchIA does what you expect from a notch app: media with lyrics, calendar, focus timer, file shelf with a converter, clipboard history, and an Apple Intelligence news digest generated on device.
The free version has no time limit. Pro is €2.99/month or €24.99 once for 2 Macs.
What it does not do yet: approve Claude Code permission requests from the notch. Feedback welcome, I read everything.

**Visuels** : press-kit/screenshots/01 (onglet IA), 02 (Digest), 04 (étagère), 05 (concentration), 06 (calendrier), 07 (lecteur), 12.mp4 (changement d'onglet). Vidéos : celles du sous-agent vidéo quand elles seront prêtes.

## 3. Reddit

Comptes : poster depuis le compte personnel d'Axel, ancien et avec un historique de commentaires. Dire clairement qu'il est le développeur. Une seule communauté par jour, répondre à tous les commentaires. Ne jamais demander de vote.

### r/macapps (lire les règles du jour avant : les posts de développeurs ont un format imposé et une limite de fréquence)

**Titre** : I made NotchIA, a notch app that shows what Claude Code is doing (free version, Pro €24.99 lifetime)

**Texte**
I'm the developer. NotchIA turns the MacBook notch into a small control center.

Free version (no time limit): media with synced lyrics (Apple Music, Spotify, YouTube Music and other Now Playing apps), calendar and reminders, system HUD, focus timer with stats, live activities (calls, AirPods battery, screen recording), and a news digest summarized on your Mac by Apple Intelligence from your own RSS feeds (macOS 26).

Pro: live tracking of Claude Code and Codex in the notch (current tool among 15 states, tokens, context, 5h and 7d quotas, one slot per terminal, notification when Claude is done, click to jump back to the terminal), a file shelf with a converter (13 output formats) and on-device PDF summaries, clipboard history up to 100 items.

Details: macOS 15+, Apple Silicon and Intel, EN/FR/ES/DE, no telemetry, outside the App Store (signed DMG or Homebrew cask). Pro is €2.99/month or €24.99 lifetime for 2 Macs.

Honest limits: it doesn't approve Claude Code permission prompts from the notch (it tells you and brings the terminal forward), and there is no Pro trial.

Site: notchia.app. Happy to answer anything, and bug reports are very welcome.

### r/ClaudeAI ou r/ClaudeCode (vérifier que les outils tiers sont autorisés, utiliser le flair prévu)

**Titre** : I built a way to see what Claude Code is doing from the MacBook notch

**Texte**
Disclosure: I'm the developer, it's a paid feature of my Mac app (there is a free version for the rest).
Problem: Claude Code works for minutes at a time, and I kept switching back to the terminal to see if it was done or waiting for me.
What NotchIA shows in the notch: the current tool (Reading, Editing, Terminal, Web search, Sub-agent… 15 states), tokens, how full the context window is, the 5h and 7d quotas when Claude Code reports them, and one slot per running terminal. You get a macOS notification when a turn ends; clicking it brings the right terminal tab forward (Terminal, iTerm2) or the editor.
How: it only reads the session files Claude Code already writes in ~/.claude/projects. No hooks, nothing added to your projects, no network calls to Anthropic. Codex is supported the same way.
Limit: it doesn't approve permission prompts from the notch.
Guide with screenshots: notchia.app/blog/track-claude-code-macbook-notch

### r/SideProject (ton récit, liens autorisés)

**Titre** : Building a paid macOS notch app alone since spring 2026: what worked, what didn't

**Texte** (à adapter avec les vrais chiffres d'Axel, ne rien inventer)
I'm a solo developer in France. Since spring 2026 I've shipped more than 40 releases of NotchIA, a macOS app that turns the MacBook notch into a control center (media, calendar, focus, files, clipboard, and live tracking of Claude Code and Codex).
What worked: [à remplir par Axel avec des faits réels].
What didn't: the "notch + AI agent" niche filled up fast with free open-source tools, and larger notch apps added agent features too. Being honest on the site about what NotchIA doesn't do helped more than claiming to be the best.
Model: free version with no time limit, Pro at €2.99/month or €24.99 lifetime.
Happy to share numbers on distribution outside the App Store (signed DMG, Homebrew cask, Sparkle updates).

## 4. Annuaires et listes d'apps Mac (gratuits)

Texte court commun (EN, 160 caractères) :
Turn your MacBook notch into a control center: media, calendar, focus, files, clipboard and live Claude Code and Codex tracking. Free version, Pro €24.99 lifetime.

Texte moyen commun (EN) : reprendre la description longue AlternativeTo ci-dessus.

Les adresses de soumission ci-dessous n'ont pas été ouvertes une à une : les vérifier au moment de soumettre.

| Site | Lien de soumission | Remarques |
|---|---|---|
| MacUpdate | https://www.macupdate.com/developers | Compte développeur gratuit ; fournir le lien DMG `https://github.com/coaxel2/NotchIA/releases/latest`, catégorie Productivity. |
| Softpedia (Mac) | https://www.softpedia.com/progDownload/submit.shtml | Formulaire gratuit ; licence « Freemium ». |
| Uneed | https://www.uneed.best/submit-a-tool | File d'attente gratuite (lancement daté). |
| SaaSHub | https://www.saashub.com/submit | Ajouter aussi NotchIA comme alternative à NotchNook et Alcove. |
| Toolify | fiche existante https://www.toolify.ai/tool/notchia | Contenu périmé (Copilot, « payments coming soon ») : écrire d'abord au contact gratuit pour signaler l'erreur ; la mise à jour payante (49 $) reste une décision d'Axel. Texte : `toolify-update-kit.md`, à relire avec les faits ci-dessus. |
| awesome-mac (GitHub) | PR jaywcjlove/awesome-mac#2065 | Ouverte depuis le 18 juillet, aucun commentaire. Une relance polie en commentaire est possible ; ne pas ouvrir de doublon. |
| Homebrew | cask déjà publié dans le tap `coaxel2/notchia` | Rien à faire. |

Avant chaque soumission : vérifier que le formulaire ne demande pas de déclarer l'app open source, et choisir « Proprietary » ou « Freemium ».

## 5. Lignes optionnelles 2.9.28 (seulement après la release publique)

À n'ajouter que lorsque la 2.9.28 est visible sur https://github.com/coaxel2/NotchIA/releases :
- EN : « New in 2.9.28: a free Games tab, tabs you can hide to make the notch narrower, and a notification when Claude asks you a question. »
- FR : « Nouveau dans la 2.9.28 : un onglet Jeux gratuit, des onglets que l'on peut masquer pour rétrécir l'encoche, et une notification quand Claude vous pose une question. »
Relire l'article de version publié pour reprendre ses termes exacts avant de coller.
