#!/usr/bin/env node
// Bloc « À lire aussi » + offre en bas de chaque article du blog (maillage interne et accès au prix).
// Idempotent : le bloc vit entre <!-- liens:debut --> et <!-- liens:fin -->, juste avant </main>.
// Usage : node scripts/build-blog-links.mjs   (à relancer après tout ajout d'article, puis build-sitemap)
import fs from 'node:fs';
import path from 'node:path';

const BLOG = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'blog');
const files = fs.readdirSync(BLOG).filter(f => f.endsWith('.html') && f !== 'index.html' && !/ cop(ie|y)\./.test(f));

const info = {};
for (const f of files) {
  const s = fs.readFileSync(path.join(BLOG, f), 'utf8');
  const lang = (s.match(/<html lang="([a-z]{2})/) || [, 'fr'])[1];
  let title = (s.match(/<title>([^<]*)<\/title>/) || [, f])[1].trim();
  title = title.replace(/\s*[|·]\s*notchia\.app\s*$/i, '').replace(/\s+-\s+notchia\.app$/i, '');
  const slug = f.replace(/\.html$/, '');
  const v = slug.match(/(\d+)-(\d+)-(\d+)$/);
  info[slug] = { lang, title, release: v ? v.slice(1).map(Number) : null };
}
const has = s => s in info;

const PILLAR = { fr: 'meilleure-app-encoche-macbook-2026', en: 'best-macbook-notch-app-2026', es: 'mejor-app-muesca-macbook-2026', de: 'beste-macbook-notch-app-2026' };
const CUSTOM = { fr: 'personnaliser-encoche-macbook-2026', en: 'customize-macbook-notch-2026', es: 'personalizar-muesca-macbook-2026', de: 'macbook-aussparung-anpassen-2026' };
const CLAUDE = { fr: ['suivre-claude-code-encoche-macbook', 'meilleur-compagnon-claude-code-encoche-2026'], en: ['track-claude-code-macbook-notch', 'best-claude-code-notch-companion-2026'], es: [], de: [] };
const VS_SUFFIX = { fr: '2026', en: 'comparison-2026', es: 'comparativa-2026', de: 'vergleich-2026' };
const vs = lang => ['notchnook', 'alcove', 'mediamate', 'topnotch'].map(c => `notchia-vs-${c}-${VS_SUFFIX[lang]}`)
  .concat(lang === 'fr' ? ['boring-notch-vs-notchia-2026'] : [`boring-notch-vs-notchia-${VS_SUFFIX[lang]}`]);

const releases = Object.keys(info).filter(s => info[s].release)
  .sort((a, b) => { const x = info[a].release, y = info[b].release; return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; });
const latest = releases[releases.length - 1];

const L = {
  fr: { more: 'À lire aussi', offer: 'NotchIA est gratuit. Le Pro (IA en direct, fichiers, presse-papiers) coûte 2,99 €/mois ou 24,99 € à vie.', dl: 'Télécharger NotchIA', price: 'Voir les tarifs', pricing: '/pricing', changelog: 'Journal de toutes les versions', prev: 'Version précédente', next: 'Version suivante', latest: 'Dernière version' },
  en: { more: 'Read next', offer: 'NotchIA is free. Pro (live AI, files, clipboard) costs €2.99/month or €24.99 for life.', dl: 'Download NotchIA', price: 'See pricing', pricing: '/en/pricing', changelog: 'Full changelog', prev: 'Previous version', next: 'Next version', latest: 'Latest version' },
  es: { more: 'Sigue leyendo', offer: 'NotchIA es gratis. El Pro (IA en directo, archivos, portapapeles) cuesta 2,99 €/mes o 24,99 € de por vida.', dl: 'Descargar NotchIA', price: 'Ver precios', pricing: '/es/pricing', changelog: 'Historial de versiones', prev: 'Versión anterior', next: 'Versión siguiente', latest: 'Última versión' },
  de: { more: 'Weiterlesen', offer: 'NotchIA ist kostenlos. Pro (Live-KI, Dateien, Zwischenablage) kostet 2,99 €/Monat oder einmalig 24,99 €.', dl: 'NotchIA herunterladen', price: 'Preise ansehen', pricing: '/de/pricing', changelog: 'Versionsverlauf', prev: 'Vorherige Version', next: 'Nächste Version', latest: 'Neueste Version' },
};

function related(slug) {
  const { lang, release } = info[slug];
  const out = [];
  const add = (s, label) => { if (s && s !== slug && has(s) && !out.some(o => o[0] === s)) out.push([s, label]); };
  if (release) {
    const i = releases.indexOf(slug);
    add(releases[i - 1], L[lang].prev); add(releases[i + 1], L[lang].next);
    if (latest !== releases[i + 1]) add(latest, L[lang].latest);
    add(CLAUDE.fr[0]); add(PILLAR.fr);
  } else if (/-vs-/.test(slug)) {
    add(PILLAR[lang]); vs(lang).forEach(s => add(s)); (CLAUDE[lang] || []).slice(0, 1).forEach(s => add(s));
  } else {
    add(PILLAR[lang]); (CLAUDE[lang] || []).forEach(s => add(s)); add(vs(lang)[0]); add(CUSTOM[lang]); add(vs(lang)[1]);
  }
  return out.slice(0, 6);
}

const esc = s => s.replace(/&(?!amp;|lt;|gt;|quot;|#)/g, '&amp;').replace(/</g, '&lt;');
let n = 0;
for (const slug of Object.keys(info)) {
  const p = path.join(BLOG, slug + '.html');
  let s = fs.readFileSync(p, 'utf8');
  const { lang, release } = info[slug];
  const t = L[lang];
  const items = related(slug).map(([s2, label]) => `      <li><a href="/blog/${s2}">${label ? label + ' : ' : ''}${esc(info[s2].title)}</a></li>`);
  if (release) items.push(`      <li><a href="/changelog">${t.changelog}</a></li>`);
  const block = `<!-- liens:debut -->
  <aside class="nia-more" aria-label="${t.more}">
    <style>.nia-more{margin-top:3rem;padding-top:1.5rem;border-top:1px solid rgba(237,232,220,.1)}.nia-more h2{font-family:'Fraunces',serif;font-size:1.4rem;margin:0 0 .75rem}.nia-more ul{list-style:disc;padding-left:1.4rem;margin:0 0 1.5rem}.nia-more li{margin-bottom:.4rem;color:rgba(237,232,220,.78)}.nia-more li a{color:#FF7A2D;text-decoration:underline;text-underline-offset:3px}.nia-offer{background:linear-gradient(180deg,#14171F 0%,#0F1218 100%);border:1px solid rgba(168,85,247,.25);border-radius:14px;padding:1.2rem 1.3rem}.nia-offer p{margin:0 0 .9rem;color:rgba(237,232,220,.85)}.nia-offer .nia-btns{display:flex;flex-wrap:wrap;gap:.6rem}.nia-offer a{display:inline-block;padding:.65rem 1.2rem;border-radius:10px;font-weight:600;text-decoration:none!important}.nia-offer a.nia-p{background-image:linear-gradient(90deg,#A855F7 0%,#FF4D88 30%,#FF7A2D 60%,#4DA8FF 100%);color:#0B0D12!important}.nia-offer a.nia-s{border:1px solid rgba(237,232,220,.25);color:#EDE8DC!important}</style>
    <h2>${t.more}</h2>
    <ul>
${items.join('\n')}
    </ul>
    <div class="nia-offer">
      <p>${t.offer}</p>
      <div class="nia-btns"><a class="nia-p" href="/install">${t.dl}</a><a class="nia-s" href="${t.pricing}">${t.price}</a></div>
    </div>
  </aside>
  <!-- liens:fin -->`;
  if (s.includes('<!-- liens:debut -->')) s = s.replace(/<!-- liens:debut -->[\s\S]*?<!-- liens:fin -->/, block);
  else s = s.replace(/\n<\/main>/, `\n  ${block}\n</main>`);
  fs.writeFileSync(p, s); n++;
}
console.log(`build-blog-links : ${n} articles`);
