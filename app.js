'use strict';

const $ = (s, el = document) => el.querySelector(s);
// append / replaceChildren ignorent les éléments absents (null) au lieu d'écrire « null » dans la page
for (const m of ['append', 'replaceChildren']) {
  const f = Element.prototype[m];
  Element.prototype[m] = function (...a) { return f.apply(this, a.filter(x => x != null)); };
}
const el = (tag, attrs = {}, ...enfants) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = typo(v);
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of enfants.flat()) if (c != null) e.append(c);
  return e;
};
const typo = s => String(s ?? '').replace(/« /g, '«\u00a0').replace(/ ([»:;?!])/g, '\u00a0$1');
const slug = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-');
const ko = n => n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} Ko` : `${(n / 1048576).toFixed(1).replace('.', ',')} Mo`;

let DONNEES = null;
// préfixe des chemins : '' à l'accueil, '../../' sur la page d'un jeu (jeu/<id>/)
const BASE = document.documentElement.dataset.base || '';
const ACCUEIL = BASE || './';

/* ---------- Statistiques (GoatCounter : gratuit, sans cookies) ---------- */
const Stats = (() => {
  let code = null, pret = false;
  const attente = [], cache = new Map();
  function init(c) {
    if (!c || !/^[a-z0-9-]+$/i.test(c)) return;
    code = c.toLowerCase();
    window.goatcounter = { no_onload: true };
    const s = el('script', { async: true, src: 'https://gc.zgo.at/count.js', 'data-goatcounter': `https://${code}.goatcounter.com/count` });
    s.onload = () => { pret = true; attente.splice(0).forEach(a => compter(a)); };
    document.head.append(s);
  }
  function compter(a) {
    if (!code) return;
    if (!pret || !window.goatcounter.count) { attente.push(a); return; }
    try { window.goatcounter.count(a); } catch (e) { /* bloqueur de publicité : on ignore */ }
  }
  async function lire(chemin) {
    if (!code) return null;
    if (!cache.has(chemin)) {
      cache.set(chemin, fetch(`https://${code}.goatcounter.com/counter/${encodeURIComponent(chemin)}.json`)
        .then(r => r.status === 404 ? { count: '0' } : r.json())
        .then(j => parseInt(String(j.count).replace(/[^\d]/g, ''), 10) || 0)
        .catch(() => null));
    }
    return cache.get(chemin);
  }
  return {
    init,
    actif: () => !!code,
    vue: (path, title) => compter({ path, title }),
    evenement: (chemin, titre) => {
      compter({ path: chemin, title: titre, event: true });
      const c = cache.get(chemin);
      if (c) cache.set(chemin, c.then(n => (n || 0) + 1));
    },
    lire,
  };
})();
const estJeu = p => p.patch && p.patch.format === 'jeu';
// fiche « vitrine » : jeu publié sur le site d'un partenaire (la carte mène directement là-bas)
const estExterne = p => !!(p.patch && p.patch.format === 'externe' && p.patch.lien);
const cheminCompteur = p => (estJeu(p) ? 'telechargement-' : 'patch-') + p.id;
const nbFois = (n, jeu) => `${jeu ? 'Téléchargé' : 'Patché'} ${n.toLocaleString('fr-FR')} fois`;
async function remplirCompteur(span, p) {
  const n = await Stats.lire(cheminCompteur(p));
  if (n == null) { span.remove(); return; }
  span.textContent = nbFois(n, estJeu(p));
  span.hidden = false;
}

async function charger() {
  try {
    // « no-store » : on récupère toujours la dernière version publiée des patchs
    const r = await fetch(BASE + 'data/projets.json', { cache: 'no-store' });
    DONNEES = await r.json();
    for (const p of DONNEES.projets) {
      (p.images || []).forEach(im => { im.src = BASE + im.src; });
      if (p.patch && p.patch.fichier && !/^https?:/.test(p.patch.fichier)) p.patch.fichier = BASE + p.patch.fichier;
      if (p.patch && Array.isArray(p.patch.variantes)) p.patch.variantes.forEach(v => {
        v.fichier = BASE + v.fichier;
        if (v.voix && v.voix.fichier) v.voix.fichier = BASE + v.voix.fichier;
      });
      if (p.patch && p.patch.voix && p.patch.voix.fichier) p.patch.voix.fichier = BASE + p.patch.voix.fichier;
    }
  } catch (e) {
    $('#liste-vide').hidden = false;
    $('#liste-vide').textContent = "Impossible de charger la liste des projets. Recharge la page dans un instant.";
    return;
  }
  Stats.init(DONNEES.compteur);
  if (lienDiscord()) $('#zone-don').append(boutonDiscord('Rejoindre le Discord'), ' ');
  if (lienDon()) $('#zone-don').append(boutonDon('Faire un don à Player Time'));
  // boutons qui suivent l'écran en bas à droite : Discord au-dessus, don en dessous
  const flottants = el('div', { class: 'boutons-flottants' });
  if (lienDiscord()) flottants.append(boutonDiscord('Discord'));
  if (lienDon()) flottants.append(boutonDon('Faire un don'));
  if (flottants.children.length) document.body.append(flottants);
  dessinerListe();
  router();
  if (Stats.actif()) {
    Stats.lire('TOTAL').then(n => {
      if (n == null) return;
      const v = $('#visites');
      v.textContent = n === 1 ? '1 visite sur le site.' : `${n.toLocaleString('fr-FR')} visites sur le site.`;
      v.hidden = false;
    });
  }
}

function etiquettes(p, surFiche = false) {
  return el('div', { class: 'etiquettes' },
    p.plateforme ? el('span', { class: 'etiquette etiquette-console' }, iconeConsole(p.plateforme), p.plateforme) : null,
    // « Édition Player Time » (reglages_site.json, « editions_player_time ») : sur la fiche, un clic explique le badge
    p.edition ? (surFiche
      ? el('button', { type: 'button', class: 'etiquette etiquette-edition', title: 'À quoi sert ce badge ?', onclick: ouvrirEdition }, '★ Édition Player Time')
      : survolEdition(el('span', { class: 'etiquette etiquette-edition', tabindex: '0' }, '★ Édition Player Time'), p)) : null,
    estExterne(p) ? el('span', { class: 'etiquette etiquette-externe', text: '↗ Sur le site ' + (p.patch.site || 'partenaire') }) : null,
    el('span', { class: 'etiquette statut-' + slug(p.statut || ''), text: p.statut }),
    p.credit ? etiquetteMembre(p.credit, nomCredit(p.credit)) : null,
    p.teste_par ? etiquetteMembre('Testé par ' + p.teste_par, p.teste_par) : null,
    p.version ? el('span', { class: 'etiquette etiquette-version', text: 'Version ' + p.version }) : null,
    p.date_maj ? el('span', { class: 'etiquette', text: 'Mis à jour le ' + p.date_maj }) : null,
    compteur(p),
    barre(p));
}
/* barre d'avancement (avancement.json → « avancement » de 0 à 100) */
function barre(p) {
  if (typeof p.avancement !== 'number') return null;
  const a = Math.max(0, Math.min(100, Math.round(p.avancement)));
  const t = el('span', { class: 'avancement-texte', text: 'Avancement ' });
  t.append(el('b', { text: a + ' %' }));
  return el('div', { class: 'avancement', role: 'progressbar', 'aria-label': 'Avancement du projet',
                     'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(a) },
    t,
    el('span', { class: 'avancement-piste' }, el('span', { class: 'avancement-plein', style: 'width:' + a + '%' })));
}
function compteur(p) {
  if (!Stats.actif() || !p.patch || p.patch.format === 'lien' || estExterne(p)) return null;
  const span = el('span', { class: 'etiquette etiquette-compteur', 'data-id': p.id, hidden: true });
  remplirCompteur(span, p);
  return span;
}

function vignette(p) {
  const img = p.images && p.images[0];
  return el('div', { class: 'vignette' },
    img ? el('img', { src: img.src, alt: '', loading: 'lazy', width: 512, height: 448 })
        : el('div', { class: 'vignette-vide', style: `--teinte:${p.couleur || ''}`, text: p.titre }),
    // petite icône de la console dans le coin, pour ne pas confondre deux jeux du même nom
    p.plateforme && p.plateforme !== 'Windows' ? el('span', { class: 'badge-console', title: p.plateforme }, iconeConsole(p.plateforme)) : null,
    p.edition ? survolEdition(el('span', { class: 'ruban-edition', tabindex: '0', 'aria-label': 'Édition Player Time' }, '★'), p) : null);
}

/* ---------- Édition Player Time : jeux qui vont plus loin qu'une traduction ---------- */
// Sur les cartes : survoler l'étoile ou l'étiquette affiche la fiche « Édition Player Time » (la liste des ajouts).
// Au doigt (pas de survol) : un premier appui l'affiche au lieu d'ouvrir le jeu, un appui ailleurs la ferme.
let bulleEdition = null, bulleCible = null;
function fermerBulleEdition() {
  if (bulleEdition) bulleEdition.remove();
  if (bulleCible) delete bulleCible.dataset.appui;
  bulleEdition = bulleCible = null;
}
function montrerBulleEdition(cible, p) {
  montrerBulle(cible, () => el('div', { class: 'fenetre bulle-edition', role: 'tooltip' },
    el('h3', {}, el('span', { class: 'etoile-edition', 'aria-hidden': 'true', text: '★ ' }), 'Édition Player Time'),
    el('p', { text: p.titre + ' : plus qu’une traduction, cette version ajoute au jeu d’origine' }),
    el('ul', {}, p.edition.map(t => el('li', { text: t })))));
}
function montrerBulle(cible, fabriquer) {
  if (bulleCible === cible) return;
  fermerBulleEdition();
  bulleCible = cible;
  bulleEdition = fabriquer();
  document.body.append(bulleEdition);
  const r = cible.getBoundingClientRect(), b = bulleEdition.getBoundingClientRect();
  const marge = 8, large = document.documentElement.clientWidth, haut = document.documentElement.clientHeight;
  let x = Math.min(Math.max(marge, r.left + r.width / 2 - b.width / 2), large - b.width - marge);
  let y = r.bottom + 8;
  if (y + b.height > haut - marge && r.top - b.height - 8 > marge) y = r.top - b.height - 8;
  bulleEdition.style.left = (x + window.scrollX) + 'px';
  bulleEdition.style.top = (y + window.scrollY) + 'px';
}
function survolEdition(cible, p) {
  const souris = () => matchMedia('(hover: hover)').matches;    // au doigt, le navigateur imite des survols : on les ignore
  cible.addEventListener('mouseenter', () => { if (souris()) montrerBulleEdition(cible, p); });
  cible.addEventListener('mouseleave', () => { if (souris()) fermerBulleEdition(); });
  cible.addEventListener('focus', () => montrerBulleEdition(cible, p));
  cible.addEventListener('blur', fermerBulleEdition);
  cible.addEventListener('click', (e) => {
    if (matchMedia('(hover: hover)').matches) return;          // à la souris, le clic ouvre le jeu comme avant
    if (bulleCible === cible && cible.dataset.appui) return;    // 2e appui : on laisse ouvrir le jeu
    e.preventDefault(); e.stopPropagation(); montrerBulleEdition(cible, p);
    cible.dataset.appui = '1';
  });
  return cible;
}
document.addEventListener('pointerdown', (e) => { if (bulleCible && !bulleCible.contains(e.target)) fermerBulleEdition(); }, true);

/* ---------- « Traduction : Alucard73 », « Testé par … » : la fiche du membre de l'équipe ---------- */
// au survol (ou au clavier) : sa fiche de grades dans une bulle ; au clic : sa fiche sur la page de l'équipe
function nomCredit(c) { const m = /^\s*(?:Traduction|Traduit|Testé)[^:]*:\s*(.+)$/i.exec(c || ''); return m ? m[1].trim() : (c || '').trim(); }
function membreDe(nom) {
  const n = (nom || '').trim().toLowerCase();
  return (DONNEES.equipe || []).find(m => (m.nom || '').toLowerCase() === n && m.fiche);
}
function etiquetteMembre(texte, nom) {
  const m = membreDe(nom);
  if (!m) return el('span', { class: 'etiquette etiquette-credit', text: texte });
  const lien = BASE + 'equipe/#' + m.ancre;
  const span = el('span', { class: 'etiquette etiquette-credit etiquette-membre', tabindex: '0', role: 'link',
                            title: 'Voir la fiche de ' + m.nom, text: texte });
  const montrer = () => montrerBulle(span, () => {
    const b = el('div', { class: 'fenetre bulle-membre membre', role: 'tooltip' }, el('h3', { text: m.nom }));
    const corps = el('div');
    corps.innerHTML = m.fiche;                         // HTML fabriqué par publier.py (noms échappés)
    b.append(corps, el('p', { class: 'bulle-membre-aide', text: 'Cliquez pour ouvrir sa fiche dans l’équipe' }));
    return b;
  });
  const souris = () => matchMedia('(hover: hover)').matches;
  span.addEventListener('mouseenter', () => { if (souris()) montrer(); });
  span.addEventListener('mouseleave', () => { if (souris()) fermerBulleEdition(); });
  span.addEventListener('focus', montrer);
  span.addEventListener('blur', fermerBulleEdition);
  const ouvrir = (e) => { e.preventDefault(); e.stopPropagation(); fermerBulleEdition(); location.href = lien; };
  span.addEventListener('click', ouvrir);
  span.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') ouvrir(e); });
  return span;
}
window.addEventListener('scroll', () => { if (!matchMedia('(hover: hover)').matches) return; fermerBulleEdition(); }, { passive: true });
function encartEdition(p) {
  if (!p.edition) return null;
  return el('section', { class: 'fenetre encart-edition' },
    el('h2', {}, el('span', { class: 'etoile-edition', 'aria-hidden': 'true', text: '★ ' }), 'Édition Player Time'),
    el('p', { text: 'Plus qu’une traduction : cette version ajoute au jeu d’origine' }),
    el('ul', {}, p.edition.map(t => el('li', { text: t }))),
    el('button', { type: 'button', class: 'bouton bouton-secondaire', onclick: ouvrirEdition, text: 'À quoi sert ce badge ?' }));
}
function ouvrirEdition() {
  const jeux = (DONNEES.projets || []).filter(x => x.edition);
  const d = el('dialog', { class: 'fenetre fenetre-grades fenetre-edition', 'aria-label': 'Édition Player Time' },
    el('div', { class: 'grades-tete' },
      el('h3', { text: '★ Édition Player Time' }),
      el('button', { type: 'button', class: 'bouton bouton-fermer', 'data-fermer': '', text: 'Fermer' })),
    el('p', { text: 'Ce badge est réservé aux jeux qui ont reçu un vrai travail d’amélioration, en plus de la traduction : '
      + 'nouveaux modes, aides pour jouer, succès à décrocher, contenu ajouté ou rétabli…' }),
    el('p', { text: 'Une traduction, même très soignée, ne le reçoit pas à elle seule. Les petits bonus présents dans beaucoup de jeux '
      + '(mode debug, écran SITE avec QR code) ne suffisent pas non plus.' }),
    el('p', { text: 'C’est Player Time qui choisit les jeux, un par un. Chaque fiche explique ce que l’édition ajoute.' }),
    el('h4', { text: jeux.length > 1 ? `Les ${jeux.length} jeux en Édition Player Time` : 'Le jeu en Édition Player Time' }),
    el('ul', { class: 'liste-edition' }, jeux.map(x => el('li', {}, el('a', { href: BASE + 'jeu/' + x.id + '/', text: x.titre + (x.plateforme ? ' (' + x.plateforme + ')' : '') })))));
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  d.showModal();
}

/* jeux en plusieurs versions (reglages_site.json, « groupes_versions ») : une carte, puis « Quelle version ? » */
function groupeDe(id) {
  return (DONNEES.groupes || []).find(g => g.versions.some(v => v.id === id)) || null;
}
const membresGroupe = g => g.versions.map(v => DONNEES.projets.find(p => p.id === v.id)).filter(Boolean);
// projets montrés sur l'accueil : une seule carte par groupe (la première version)
const projetsAccueil = () => DONNEES.projets.filter(p => { const g = groupeDe(p.id); return !g || g.versions[0].id === p.id; });

function carte(p) {
  const g = groupeDe(p.id);
  if (g) return carteGroupe(p, g);
  return el('li', { 'data-plateforme': p.plateforme || '', 'data-lettre': lettreDe(p.titre), 'data-id': p.id, 'data-fini': estFini(p) ? '1' : '',
                    'data-edition': p.edition ? '1' : '' },
    el('a', estExterne(p) ? { class: 'fenetre carte-jeu', href: p.patch.lien, target: '_blank', rel: 'noopener' }
                          : { class: 'fenetre carte-jeu', href: BASE + 'jeu/' + p.id + '/' },
      vignette(p),
      el('div', { class: 'carte-corps' },
        el('h3', { text: p.titre }),
        p.sous_titre ? el('p', { class: 'sous', text: p.sous_titre }) : null,
        el('p', { class: 'resume', text: p.resume || '' }),
        etiquettes(p))));
}

function carteGroupe(p, g) {
  const membres = membresGroupe(g);
  const titre = g.titre || p.titre;
  const statuts = [...new Set(membres.map(m => m.statut).filter(Boolean))];
  return el('li', { 'data-plateforme': p.plateforme || '', 'data-lettre': lettreDe(titre), 'data-id': p.id,
                    'data-fini': membres.some(estFini) ? '1' : '', 'data-edition': membres.some(m => m.edition) ? '1' : '' },
    el('a', { class: 'fenetre carte-jeu carte-groupe', href: BASE + 'jeu/' + p.id + '/',
              onclick: e => { e.preventDefault(); choisirVersion(g); } },
      vignette(p),
      el('div', { class: 'carte-corps' },
        el('h3', { text: titre }),
        el('p', { class: 'sous', text: `${membres.length} versions : ` + g.versions.map(v => v.libelle).join(' / ') }),
        el('p', { class: 'resume', text: p.resume || '' }),
        el('div', { class: 'etiquettes' },
          p.plateforme ? el('span', { class: 'etiquette etiquette-console' }, iconeConsole(p.plateforme), p.plateforme) : null,
          el('span', { class: 'etiquette etiquette-versions', text: membres.length + ' versions' }),
          statuts.length === 1 ? el('span', { class: 'etiquette statut-' + slug(statuts[0]), text: statuts[0] }) : null,
          barre(p)))));
}

function choisirVersion(g) {
  const membres = membresGroupe(g);
  const d = el('dialog', { class: 'fenetre fenetre-grades fenetre-versions', 'aria-label': 'Quelle version ?' },
    el('div', { class: 'grades-tete' },
      el('h3', { text: (g.titre || membres[0].titre) + ' – quelle version ?' }),
      el('button', { type: 'button', class: 'bouton bouton-fermer', 'data-fermer': '', text: 'Fermer' })),
    el('ul', { class: 'choix-versions' }, membres.map((m, k) =>
      el('li', {},
        el('a', { class: 'version-choix', href: BASE + 'jeu/' + m.id + '/' },
          vignette(m),
          el('span', { class: 'version-nom', text: g.versions[k].libelle || m.titre }),
          el('span', { class: 'version-titre', text: m.titre }),
          el('span', { class: 'version-etat', text: [m.statut, m.version ? 'version ' + m.version : ''].filter(Boolean).join(' · ') }))))));
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  d.showModal();
}

function dessinerListe() {
  const zone = $('#listes');
  zone.replaceChildren();
  // un groupe par catégorie (« categorie » dans fiche.json), dans l'ordre d'apparition
  const groupes = new Map();
  for (const p of projetsAccueil()) {
    const c = p.categorie || 'Traductions et améliorations';
    if (!groupes.has(c)) groupes.set(c, []);
    groupes.get(c).push(p);
  }
  let i = 0;
  for (const [nom, liste] of groupes) {
    const id = 'groupe-' + (i++);
    const ul = el('ul', { class: 'grille' }, liste.map(carte));
    ul.querySelectorAll('li[data-plateforme]').forEach(li => { li._maison = ul; });
    zone.append(el('section', { 'aria-labelledby': id, class: 'groupe-categorie' },
      el('h2', { id, class: 'titre-section', text: nom }), ul));
  }
  // vue « récents » : une seule liste, du plus récemment ajouté ou mis à jour au plus ancien
  zone.append(el('section', { 'aria-labelledby': 'groupe-recents', class: 'groupe-recents', hidden: '' },
    el('h2', { id: 'groupe-recents', class: 'titre-section', text: 'Derniers ajouts et mises à jour' }),
    el('ul', { class: 'grille', id: 'liste-recents' })));
  $('#liste-vide').hidden = DONNEES.projets.length > 0;
  $('#liste-vide').textContent = 'Aucun projet pour le moment.';
  ongletsConsoles(zone);
}

/* ---------- Choix par console (grandes vignettes) + choix par lettre ---------- */
const ICONES = {
  'Game Boy': "<svg viewBox=\"0 0 32 32\" shape-rendering=\"crispEdges\"><path fill=\"#16161d\" d=\"M10 6h12v1H10zM9 7h1v1H9zM22 7h1v1H22zM9 8h1v1H9zM22 8h1v1H22zM9 9h1v1H9zM22 9h1v1H22zM9 10h1v1H9zM22 10h1v1H22zM9 11h1v1H9zM22 11h1v1H22zM9 12h1v1H9zM22 12h1v1H22zM9 13h1v1H9zM22 13h1v1H22zM9 14h1v1H9zM22 14h1v1H22zM9 15h1v1H9zM22 15h1v1H22zM9 16h1v1H9zM22 16h1v1H22zM9 17h1v1H9zM11 17h1v1H11zM22 17h1v1H22zM9 18h4v1H9zM22 18h1v1H22zM9 19h1v1H9zM11 19h1v1H11zM22 19h1v1H22zM9 20h1v1H9zM22 20h1v1H22zM9 21h1v1H9zM22 21h1v1H22zM9 22h1v1H9zM22 22h1v1H22zM10 23h1v1H10zM21 23h1v1H21zM11 24h10v1H11z\"/><path fill=\"#c9cfdc\" d=\"M10 7h12v1H10zM10 8h1v1H10zM20 8h2v1H20zM10 9h1v1H10zM21 9h1v1H21zM10 10h1v1H10zM21 10h1v1H21zM10 11h1v1H10zM21 11h1v1H21zM10 12h1v1H10zM21 12h1v1H21zM10 13h1v1H10zM21 13h1v1H21zM10 14h1v1H10zM21 14h1v1H21zM10 15h1v1H10zM20 15h2v1H20zM10 16h12v1H10zM10 17h1v1H10zM12 17h10v1H12zM13 18h5v1H13zM20 18h2v1H20zM10 19h1v1H10zM12 19h4v1H12zM18 19h4v1H18zM10 20h12v1H10zM10 21h5v1H10zM19 21h3v1H19zM10 22h11v1H10zM11 23h10v1H11z\"/><path fill=\"#9a9aae\" d=\"M11 8h9v1H11zM11 9h1v1H11zM20 9h1v1H20zM11 10h1v1H11zM20 10h1v1H20zM11 11h1v1H11zM20 11h1v1H20zM11 12h1v1H11zM20 12h1v1H20zM11 13h1v1H11zM20 13h1v1H20zM11 14h1v1H11zM20 14h1v1H20zM11 15h9v1H11z\"/><path fill=\"#55556a\" d=\"M12 9h8v1H12zM12 10h1v1H12zM19 10h1v1H19zM12 11h1v1H12zM19 11h1v1H19zM12 12h1v1H12zM19 12h1v1H19zM12 13h1v1H12zM19 13h1v1H19zM12 14h8v1H12zM15 21h4v1H15zM21 22h1v1H21z\"/><path fill=\"#7fbf7f\" d=\"M13 10h6v1H13zM13 11h6v1H13zM13 12h6v1H13zM13 13h6v1H13z\"/><path fill=\"#8a5cc7\" d=\"M18 18h2v1H18zM16 19h2v1H16z\"/></svg>",
  // dessins pixel originaux inspirés de l'allure des consoles, sans logo (remplaçables par console-<nom>.png)
  'Mega Drive': '<svg viewBox="0 0 32 32" shape-rendering="crispEdges"><path fill="#2c2c38" d="M11 7h8v1H11zM11 8h1v1H11zM18 8h1v1H18zM11 9h1v1H11zM18 9h1v1H18zM11 10h1v1H11zM18 10h1v1H18zM12 11h7v1H12zM25 20h3v1H25zM4 22h24v1H4z"/><path fill="#55556a" d="M12 8h6v1H12zM12 9h1v1H12zM17 9h1v1H17zM12 10h1v1H12zM17 10h1v1H17zM11 13h8v1H11zM9 14h2v1H9zM19 14h2v1H19zM8 15h1v1H8zM21 15h1v1H21zM7 16h1v1H7zM22 16h1v1H22zM7 17h1v1H7zM22 17h1v1H22zM8 18h1v1H8zM21 18h1v1H21zM9 19h2v1H9zM19 19h2v1H19zM11 20h8v1H11z"/><path fill="#f2c94c" d="M13 9h4v1H13z"/><path fill="#d0312d" d="M13 10h4v1H13zM4 20h1v1H4z"/><path fill="#16161d" d="M6 11h6v1H6zM19 11h6v1H19zM4 12h23v1H4zM3 13h8v1H3zM19 13h9v1H19zM2 14h7v1H2zM11 14h8v1H11zM21 14h8v1H21zM2 15h6v1H2zM9 15h12v1H9zM22 15h7v1H22zM2 16h5v1H2zM8 16h14v1H8zM23 16h6v1H23zM2 17h5v1H2zM8 17h14v1H8zM23 17h6v1H23zM2 18h6v1H2zM9 18h12v1H9zM22 18h7v1H22zM2 19h7v1H2zM11 19h8v1H11zM21 19h8v1H21zM2 20h2v1H2zM5 20h6v1H5zM19 20h6v1H19zM28 20h1v1H28zM2 21h27v1H2zM3 22h1v1H3zM28 22h1v1H28zM4 23h24v1H4z"/></svg>',
  'Master System': '<svg viewBox="0 0 32 32" shape-rendering="crispEdges"><path fill="#2c2c38" d="M19 8h8v1H19zM19 9h1v1H19zM26 9h1v1H26zM20 10h6v1H20zM24 18h4v1H24zM24 19h4v1H24zM3 21h26v1H3z"/><path fill="#55556a" d="M20 9h6v1H20zM4 14h24v1H4zM4 16h24v1H4z"/><path fill="#16161d" d="M3 10h17v1H3zM26 10h3v1H26zM2 11h28v1H2zM2 12h2v1H2zM28 12h2v1H28zM2 13h28v1H2zM2 14h2v1H2zM28 14h2v1H28zM2 15h28v1H2zM2 16h2v1H2zM28 16h2v1H28zM2 17h28v1H2zM2 18h2v1H2zM6 18h2v1H6zM10 18h14v1H10zM28 18h2v1H28zM2 19h2v1H2zM6 19h2v1H6zM10 19h14v1H10zM28 19h2v1H28zM2 20h28v1H2zM2 21h1v1H2zM29 21h1v1H29zM3 22h26v1H3z"/><path fill="#d0312d" d="M4 12h24v1H4zM4 18h2v1H4zM8 18h2v1H8zM4 19h2v1H4zM8 19h2v1H8z"/></svg>',
  'Mega CD': '<svg viewBox="0 0 32 32" shape-rendering="crispEdges"><path fill="#2c2c38" d="M8 7h6v1H8zM8 8h1v1H8zM13 8h1v1H13zM9 9h4v1H9zM3 13h24v1H3z"/><path fill="#55556a" d="M9 8h1v1H9zM12 8h1v1H12zM11 11h8v1H11zM4 17h22v1H4zM4 18h1v1H4zM25 18h1v1H25zM4 19h22v1H4z"/><path fill="#f2c94c" d="M10 8h2v1H10z"/><path fill="#16161d" d="M3 9h6v1H3zM13 9h14v1H13zM2 10h26v1H2zM2 11h9v1H2zM19 11h9v1H19zM2 12h2v1H2zM5 12h23v1H5zM2 13h1v1H2zM27 13h1v1H27zM5 18h20v1H5z"/><path fill="#d0312d" d="M4 12h1v1H4z"/><path fill="#9a9aae" d="M2 14h27v1H2zM2 15h1v1H2zM28 15h1v1H28zM2 16h1v1H2zM28 16h1v1H28zM2 17h1v1H2zM28 17h1v1H28zM2 18h1v1H2zM28 18h1v1H28zM2 19h1v1H2zM28 19h1v1H28zM2 20h1v1H2zM28 20h1v1H28zM2 21h1v1H2zM28 21h1v1H28zM2 22h1v1H2zM28 22h1v1H28zM3 23h24v1H3z"/><path fill="#c9cfdc" d="M3 15h25v1H3zM3 16h25v1H3zM3 17h1v1H3zM26 17h2v1H26zM3 18h1v1H3zM26 18h2v1H26zM3 19h1v1H3zM26 19h2v1H26zM3 20h24v1H3zM3 21h25v1H3z"/><path fill="#3a7bd5" d="M27 20h1v1H27z"/><path fill="#b9b9c6" d="M3 22h25v1H3z"/></svg>',
  'Super Nintendo': '<svg viewBox="0 0 32 32" shape-rendering="crispEdges"><path fill="#16161d" d="M9 10h14v1H9zM9 11h1v1H9zM22 11h1v1H22zM3 12h7v1H3zM22 12h7v1H22zM3 13h1v1H3zM28 13h1v1H28zM3 14h1v1H3zM28 14h1v1H28zM3 15h1v1H3zM28 15h1v1H28zM3 16h1v1H3zM28 16h1v1H28zM3 17h1v1H3zM28 17h1v1H28zM3 18h1v1H3zM28 18h1v1H28zM3 19h1v1H3zM28 19h1v1H28zM3 20h1v1H3zM28 20h1v1H28zM3 21h1v1H3zM28 21h1v1H28zM3 22h1v1H3zM28 22h1v1H28zM3 23h26v1H3z"/><path fill="#8f8fa3" d="M10 11h1v1H10zM21 11h1v1H21zM10 12h12v1H10z"/><path fill="#55556a" d="M11 11h10v1H11zM7 21h3v1H7zM12 21h3v1H12z"/><path fill="#d9d9e2" d="M4 13h24v1H4zM4 14h24v1H4zM4 15h2v1H4zM9 15h4v1H9zM19 15h4v1H19zM26 15h2v1H26zM4 16h2v1H4zM9 16h14v1H9zM26 16h2v1H26zM4 17h24v1H4zM4 18h24v1H4zM4 19h24v1H4z"/><path fill="#9a82d0" d="M6 15h3v1H6zM23 15h3v1H23z"/><path fill="#b4b4c2" d="M13 15h6v1H13zM4 20h24v1H4zM4 21h3v1H4zM10 21h2v1H10zM15 21h10v1H15zM26 21h2v1H26zM4 22h24v1H4z"/><path fill="#6b4fa8" d="M6 16h3v1H6zM23 16h3v1H23z"/><path fill="#d0312d" d="M25 21h1v1H25z"/></svg>',
  'PlayStation': '<svg viewBox="0 0 32 32" shape-rendering="crispEdges"><path fill="#16161d" d="M4 10h24v1H4zM4 11h1v1H4zM27 11h1v1H27zM4 12h1v1H4zM27 12h1v1H27zM4 13h1v1H4zM27 13h1v1H27zM4 14h1v1H4zM27 14h1v1H27zM4 15h1v1H4zM27 15h1v1H27zM4 16h1v1H4zM27 16h1v1H27zM4 17h1v1H4zM27 17h1v1H27zM4 18h1v1H4zM27 18h1v1H27zM4 19h1v1H4zM27 19h1v1H27zM4 20h1v1H4zM27 20h1v1H27zM4 21h1v1H4zM27 21h1v1H27zM4 22h24v1H4z"/><path fill="#ecedf3" d="M5 11h9v1H5zM18 11h9v1H18zM5 12h8v1H5zM19 12h2v1H19zM25 12h2v1H25zM5 13h7v1H5zM20 13h7v1H20zM5 14h7v1H5zM20 14h1v1H20zM25 14h2v1H25zM5 15h7v1H5zM20 15h7v1H20zM5 16h7v1H5zM20 16h7v1H20zM5 17h8v1H5zM19 17h8v1H19zM5 18h9v1H5zM18 18h9v1H18z"/><path fill="#9a9aae" d="M14 11h4v1H14zM13 12h1v1H13zM18 12h1v1H18zM12 13h1v1H12zM19 13h1v1H19zM12 14h1v1H12zM19 14h1v1H19zM12 15h1v1H12zM19 15h1v1H19zM12 16h1v1H12zM19 16h1v1H19zM13 17h1v1H13zM18 17h1v1H18zM14 18h4v1H14z"/><path fill="#b9b9c6" d="M14 12h4v1H14zM13 13h6v1H13zM13 14h2v1H13zM17 14h2v1H17zM13 15h2v1H13zM17 15h2v1H17zM13 16h6v1H13zM14 17h4v1H14zM5 19h22v1H5zM5 20h2v1H5zM10 20h2v1H10zM15 20h9v1H15zM25 20h2v1H25zM5 21h22v1H5z"/><path fill="#55556a" d="M21 12h4v1H21zM15 14h2v1H15zM21 14h4v1H21zM15 15h2v1H15zM7 20h3v1H7zM12 20h3v1H12z"/><path fill="#d0312d" d="M24 20h1v1H24z"/></svg>',
  'Saturn': '<svg viewBox="0 0 32 32" shape-rendering="crispEdges"><path fill="#16161d" d="M3 9h26v1H3zM3 10h1v1H3zM28 10h1v1H28zM3 11h1v1H3zM18 11h9v1H18zM28 11h1v1H28zM3 12h1v1H3zM28 12h1v1H28zM3 13h1v1H3zM28 13h1v1H28zM3 14h1v1H3zM28 14h1v1H28zM3 15h1v1H3zM28 15h1v1H28zM3 16h1v1H3zM28 16h1v1H28zM3 17h1v1H3zM28 17h1v1H28zM3 18h1v1H3zM28 18h1v1H28zM3 19h1v1H3zM28 19h1v1H28zM3 20h1v1H3zM28 20h1v1H28zM3 21h1v1H3zM28 21h1v1H28zM3 22h1v1H3zM28 22h1v1H28zM3 23h1v1H3zM28 23h1v1H28zM3 24h26v1H3z"/><path fill="#55556a" d="M4 10h6v1H4zM15 10h13v1H15zM4 11h4v1H4zM17 11h1v1H17zM27 11h1v1H27zM12 15h1v1H12zM24 15h2v1H24zM11 16h3v1H11zM24 16h2v1H24zM12 17h1v1H12z"/><path fill="#9a9aae" d="M10 10h5v1H10zM8 11h2v1H8zM15 11h2v1H15zM7 12h2v1H7zM16 12h2v1H16zM7 13h1v1H7zM17 13h1v1H17zM6 14h1v1H6zM18 14h1v1H18zM6 15h1v1H6zM18 15h1v1H18zM6 16h1v1H6zM18 16h1v1H18zM6 17h1v1H6zM18 17h1v1H18zM6 18h1v1H6zM18 18h1v1H18zM7 19h1v1H7zM17 19h1v1H17zM7 20h2v1H7zM16 20h2v1H16zM8 21h2v1H8zM15 21h2v1H15zM10 22h5v1H10z"/><path fill="#2c2c38" d="M10 11h5v1H10zM9 12h7v1H9zM8 13h9v1H8zM7 14h11v1H7zM7 15h5v1H7zM13 15h5v1H13zM7 16h4v1H7zM14 16h4v1H14zM7 17h5v1H7zM13 17h5v1H13zM7 18h11v1H7zM8 19h9v1H8zM9 20h7v1H9zM10 21h5v1H10z"/><path fill="#3a3a48" d="M4 12h3v1H4zM18 12h10v1H18zM4 13h3v1H4zM18 13h10v1H18zM4 14h2v1H4zM19 14h9v1H19zM4 15h2v1H4zM23 15h1v1H23zM26 15h2v1H26zM4 16h2v1H4zM23 16h1v1H23zM26 16h2v1H26zM4 17h2v1H4zM19 17h9v1H19zM4 18h2v1H4zM23 18h5v1H23zM4 19h3v1H4zM18 19h1v1H18zM23 19h5v1H23zM4 20h3v1H4zM18 20h10v1H18zM4 21h4v1H4zM17 21h6v1H17zM24 21h1v1H24zM26 21h2v1H26zM4 22h6v1H4zM15 22h13v1H15z"/><path fill="#c9cfdc" d="M19 15h4v1H19zM19 16h4v1H19zM19 18h4v1H19zM19 19h4v1H19z"/><path fill="#3a7bd5" d="M23 21h1v1H23z"/><path fill="#d0312d" d="M25 21h1v1H25z"/><path fill="#2a2a34" d="M4 23h24v1H4z"/></svg>',
  'PC Engine CD': '<svg viewBox="0 0 32 32" shape-rendering="crispEdges"><path fill="#16161d" d="M2 9h11v1H2zM2 10h1v1H2zM12 10h1v1H12zM2 11h1v1H2zM12 11h1v1H12zM2 12h1v1H2zM12 12h18v1H12zM2 13h1v1H2zM12 13h1v1H12zM29 13h1v1H29zM2 14h1v1H2zM12 14h1v1H12zM29 14h1v1H29zM2 15h1v1H2zM12 15h1v1H12zM29 15h1v1H29zM2 16h11v1H2zM21 16h1v1H21zM29 16h1v1H29zM2 17h1v1H2zM21 17h1v1H21zM29 17h1v1H29zM2 18h1v1H2zM29 18h1v1H29zM2 19h1v1H2zM29 19h1v1H29zM2 20h1v1H2zM29 20h1v1H29zM2 21h1v1H2zM29 21h1v1H29zM2 22h1v1H2zM29 22h1v1H29zM2 23h28v1H2z"/><path fill="#f1f1f6" d="M3 10h9v1H3zM3 11h9v1H3zM3 12h1v1H3zM11 12h1v1H11zM3 13h9v1H3zM3 14h1v1H3zM8 14h4v1H8zM3 15h9v1H3z"/><path fill="#f08a24" d="M4 12h7v1H4z"/><path fill="#9c9cae" d="M13 13h6v1H13zM24 13h5v1H24zM13 14h5v1H13zM25 14h4v1H25zM13 15h5v1H13zM25 15h4v1H25zM13 16h4v1H13zM26 16h3v1H26zM3 17h14v1H3zM26 17h3v1H26zM3 18h14v1H3zM26 18h3v1H26zM3 19h15v1H3zM25 19h4v1H25zM3 20h16v1H3zM24 20h5v1H24z"/><path fill="#4a4a5e" d="M19 13h5v1H19zM4 14h4v1H4zM18 14h2v1H18zM23 14h2v1H23zM18 15h1v1H18zM24 15h1v1H24zM17 16h1v1H17zM25 16h1v1H25zM17 17h1v1H17zM25 17h1v1H25zM17 18h2v1H17zM24 18h2v1H24zM18 19h1v1H18zM24 19h1v1H24zM19 20h2v1H19zM22 20h2v1H22z"/><path fill="#7a7a8e" d="M20 14h3v1H20zM19 15h5v1H19zM18 16h3v1H18zM22 16h3v1H22zM18 17h3v1H18zM22 17h3v1H22zM19 18h5v1H19zM19 19h5v1H19zM21 20h1v1H21zM3 21h23v1H3zM27 21h2v1H27zM3 22h26v1H3z"/><path fill="#d0312d" d="M26 21h1v1H26z"/></svg>',
  'PC Engine': '<svg viewBox="0 0 32 32" shape-rendering="crispEdges"><path fill="#b9b9c6" d="M8 8h14v1H8zM7 9h1v1H7zM22 9h1v1H22zM6 10h1v1H6zM23 10h1v1H23zM6 11h1v1H6zM24 11h1v1H24zM6 12h1v1H6zM24 12h1v1H24zM6 13h1v1H6zM24 13h1v1H24zM6 14h1v1H6zM24 14h1v1H24zM6 15h1v1H6zM24 15h1v1H24zM6 16h1v1H6zM24 16h1v1H24zM6 17h1v1H6zM24 17h1v1H24zM6 18h1v1H6zM24 18h1v1H24zM6 19h4v1H6zM22 19h3v1H22z"/><path fill="#ecedf3" d="M8 9h14v1H8zM7 10h16v1H7zM7 11h2v1H7zM22 11h2v1H22zM7 12h2v1H7zM23 12h1v1H23zM7 13h2v1H7zM22 13h2v1H22zM7 14h17v1H7zM7 15h17v1H7zM7 16h1v1H7zM11 16h13v1H11zM7 17h17v1H7zM7 18h4v1H7zM21 18h3v1H21z"/><path fill="#9a9aae" d="M9 11h13v1H9zM9 12h1v1H9zM22 12h1v1H22zM9 13h13v1H9z"/><path fill="#2c2c38" d="M10 12h12v1H10z"/><path fill="#55556a" d="M8 16h3v1H8z"/><path fill="#16161d" d="M11 18h10v1H11zM10 19h1v1H10zM21 19h1v1H21zM10 20h1v1H10zM21 20h2v1H21zM10 21h1v1H10zM21 21h1v1H21zM10 22h12v1H10z"/><path fill="#f2c94c" d="M11 19h10v1H11zM11 20h1v1H11zM20 20h1v1H20zM11 21h10v1H11z"/><path fill="#d0312d" d="M12 20h8v1H12z"/></svg>',
  'Game Gear': '<svg viewBox="0 0 32 32" shape-rendering="crispEdges"><path fill="#16161d" d="M5 9h22v1H5zM3 10h26v1H3zM2 11h9v1H2zM21 11h9v1H21zM1 12h9v1H1zM22 12h9v1H22zM1 13h4v1H1zM7 13h3v1H7zM22 13h9v1H22zM1 14h4v1H1zM7 14h3v1H7zM22 14h5v1H22zM29 14h2v1H29zM1 15h2v1H1zM9 15h1v1H9zM22 15h2v1H22zM26 15h1v1H26zM29 15h2v1H29zM1 16h2v1H1zM9 16h1v1H9zM22 16h2v1H22zM26 16h5v1H26zM1 17h4v1H1zM7 17h3v1H7zM22 17h9v1H22zM1 18h4v1H1zM7 18h3v1H7zM22 18h9v1H22zM1 19h9v1H1zM22 19h9v1H22zM2 20h28v1H2zM3 21h26v1H3zM5 22h22v1H5z"/><path fill="#2c2c38" d="M11 11h10v1H11zM10 12h1v1H10zM21 12h1v1H21zM10 13h1v1H10zM21 13h1v1H21zM10 14h1v1H10zM21 14h1v1H21zM10 15h1v1H10zM21 15h1v1H21zM10 16h1v1H10zM21 16h1v1H21zM10 17h1v1H10zM21 17h1v1H21zM10 18h1v1H10zM21 18h1v1H21zM10 19h12v1H10z"/><path fill="#6fd0e8" d="M11 12h10v1H11zM11 13h2v1H11zM19 13h2v1H19zM11 14h1v1H11zM20 14h1v1H20zM11 15h1v1H11zM20 15h1v1H20zM11 16h1v1H11zM20 16h1v1H20zM11 17h1v1H11zM20 17h1v1H20zM11 18h10v1H11z"/><path fill="#55556a" d="M5 13h2v1H5zM5 14h2v1H5zM3 15h6v1H3zM3 16h6v1H3zM5 17h2v1H5zM5 18h2v1H5z"/><path fill="#7fbf7f" d="M13 13h6v1H13zM12 14h8v1H12zM12 15h8v1H12zM12 16h8v1H12zM12 17h8v1H12z"/><path fill="#d0312d" d="M27 14h2v1H27zM24 15h2v1H24zM27 15h2v1H27zM24 16h2v1H24z"/></svg>',
  'Navigateur (Android, iPhone, PC)': '<svg viewBox="0 0 32 32" shape-rendering="crispEdges"><path fill="#16161d" d="M4 7h22v1H4zM4 8h1v1H4zM26 8h1v1H26zM4 9h1v1H4zM12 9h12v1H12zM26 9h1v1H26zM4 10h1v1H4zM26 10h1v1H26zM4 11h1v1H4zM26 11h1v1H26zM4 12h1v1H4zM26 12h1v1H26zM4 13h1v1H4zM26 13h1v1H26zM4 14h1v1H4zM26 14h1v1H26zM4 15h1v1H4zM18 15h8v1H18zM4 16h1v1H4zM18 16h1v1H18zM25 16h1v1H25zM4 17h1v1H4zM18 17h1v1H18zM25 17h1v1H25zM4 18h1v1H4zM24 18h1v1H24zM4 19h1v1H4zM18 19h1v1H18zM25 19h1v1H25zM4 20h15v1H4zM25 20h1v1H25zM18 21h1v1H18zM25 21h1v1H25zM18 22h1v1H18zM18 23h8v1H18z"/><path fill="#55556a" d="M5 8h21v1H5zM5 9h1v1H5zM7 9h1v1H7zM9 9h1v1H9zM11 9h1v1H11zM24 9h2v1H24zM5 10h21v1H5zM19 16h6v1H19zM19 17h1v1H19zM24 17h1v1H24zM18 18h1v1H18zM23 18h1v1H23zM19 19h1v1H19zM24 19h1v1H24zM19 20h1v1H19zM24 20h1v1H24zM19 21h1v1H19zM24 21h1v1H24zM19 22h2v1H19zM22 22h3v1H22z"/><path fill="#d0312d" d="M6 9h1v1H6zM21 22h1v1H21z"/><path fill="#f2c94c" d="M8 9h1v1H8zM8 14h5v1H8zM8 15h5v1H8z"/><path fill="#7fbf7f" d="M10 9h1v1H10z"/><path fill="#3a7bd5" d="M5 11h21v1H5zM5 12h1v1H5zM24 12h2v1H24zM5 13h1v1H5zM7 13h16v1H7zM24 13h2v1H24zM5 14h1v1H5zM7 14h1v1H7zM13 14h10v1H13zM24 14h2v1H24zM5 15h1v1H5zM7 15h1v1H7zM13 15h5v1H13zM5 16h1v1H5zM7 16h11v1H7zM5 17h1v1H5zM7 17h11v1H7zM20 17h4v1H20zM5 18h1v1H5zM19 18h1v1H19zM22 18h1v1H22zM5 19h13v1H5zM20 19h1v1H20zM23 19h1v1H23zM20 20h4v1H20zM20 21h4v1H20z"/><path fill="#6fd0e8" d="M6 12h18v1H6zM6 13h1v1H6zM23 13h1v1H23zM6 14h1v1H6zM23 14h1v1H23zM6 15h1v1H6zM6 16h1v1H6zM6 17h1v1H6zM6 18h12v1H6zM20 18h2v1H20zM21 19h2v1H21z"/></svg>',
  'Windows': '<svg viewBox="0 0 32 32" shape-rendering="crispEdges"><path fill="#1b1b22" d="M3 5h26v18H3z"/><path fill="#1d2f8f" d="M5 7h22v14H5z"/><path fill="#e8c46a" d="M8 10h7v5H8z"/><path fill="#c0392b" d="M17 10h7v5h-7z"/><path fill="#f4f2ea" d="M8 17h16v2H8z"/><path fill="#555566" d="M13 23h6v3h-6zM9 26h14v2H9z"/></svg>',
  'Toutes': '<svg viewBox="0 0 32 32" shape-rendering="crispEdges"><path fill="#e8c46a" d="M4 4h10v10H4zM18 4h10v10H18zM4 18h10v10H4zM18 18h10v10H18z"/><path fill="#1d2f8f" d="M6 6h6v6H6zM20 6h6v6h-6zM6 20h6v6H6zM20 20h6v6h-6z"/></svg>',
};
/* date de dernier ajout ou de dernière mise à jour d'un jeu, pour le tri « Récents » (jj/mm/aaaa -> aaaammjj) */
const cleDate = d => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(d || ''); return m ? m[3] + m[2] + m[1] : ''; };
const estFini = p => typeof p.avancement === 'number' && p.avancement >= 100;
const dateRecente = p => [cleDate(p.date_maj), cleDate(p.date_version)].sort().pop() || '';
const sansAccent = t => (t || '').normalize('NFD').replace(/[̀-ͯ]/g, '');
const lettreDe = titre => {
  const c = sansAccent(titre).trim().charAt(0).toUpperCase();
  return /[A-Z]/.test(c) ? c : '#';
};
function iconeConsole(nom) {
  const fichier = (DONNEES.images_consoles || {})[nom];
  if (fichier) return el('img', { src: BASE + fichier, alt: '', class: 'icone-image' });
  const span = el('span', { class: 'icone-svg', 'aria-hidden': 'true' });
  span.innerHTML = ICONES[nom] || ICONES['Toutes'];
  return span;
}

function ongletsConsoles(zone) {
  const consoles = [...new Set(DONNEES.projets.map(p => p.plateforme).filter(Boolean))];
  let choix = { console: 'Toutes', lettre: 'Tout', tri: 'recents', fini: false, edition: false };   // par défaut : les nouveautés d'abord
  try { choix = Object.assign(choix, JSON.parse(sessionStorage.getItem('filtre') || '{}')); } catch (e) { /* rien */ }
  if (choix.console !== 'Toutes' && !consoles.includes(choix.console)) choix.console = 'Toutes';

  const tuiles = el('div', { class: 'consoles', role: 'group', 'aria-label': 'Choisir une console' });
  const lettres = el('div', { class: 'alphabet', role: 'group', 'aria-label': 'Choisir une lettre' });
  const resultat = el('p', { class: 'resultat', 'aria-live': 'polite' });
  const tri = el('div', { class: 'tri', role: 'group', 'aria-label': 'Trier les jeux' },
    el('span', { class: 'tri-titre', text: 'Trier :' }),
    el('button', { type: 'button', class: 'touche-tri', 'data-tri': 'recents', onclick: () => { choix.tri = 'recents'; appliquer(); } }, 'Ajouts et mises à jour récents'),
    el('button', { type: 'button', class: 'touche-tri', 'data-tri': 'categorie', onclick: () => { choix.tri = 'categorie'; appliquer(); } }, 'Par catégorie'));
  // filtre « terminés » : seulement les jeux dont la barre d'avancement est à 100 %
  const nbFinis = projetsAccueil().filter(estFini).length;
  const toucheFini = nbFinis ? el('button', { type: 'button', class: 'touche-tri touche-fini',
    onclick: () => { choix.fini = !choix.fini; appliquer(); } }, `✔ Terminés à 100 % (${nbFinis})`) : null;
  if (toucheFini) tri.append(el('span', { class: 'tri-separateur', 'aria-hidden': 'true' }), toucheFini);
  // filtre « Édition Player Time » : seulement les jeux qui ont le badge (reglages_site.json, « editions_player_time »)
  const nbEditions = projetsAccueil().filter(p => p.edition).length;
  const toucheEdition = nbEditions ? el('button', { type: 'button', class: 'touche-tri touche-edition',
    onclick: () => { choix.edition = !choix.edition; appliquer(); } }, `★ Édition Player Time (${nbEditions})`) : null;
  if (toucheEdition) tri.append(toucheFini ? '' : el('span', { class: 'tri-separateur', 'aria-hidden': 'true' }), toucheEdition);
  const ranger = () => {
    // les cartes sont déplacées (pas recopiées) entre les listes par catégorie et la liste « récents »
    const toutes = [...zone.querySelectorAll('li[data-plateforme]')];
    const recents = zone.querySelector('#liste-recents');
    if (choix.tri === 'recents') {
      const date = li => dateRecente(DONNEES.projets.find(p => p.id === li.dataset.id) || {});
      toutes.sort((a, b) => date(b).localeCompare(date(a)) || a.textContent.localeCompare(b.textContent, 'fr'));
      toutes.forEach(li => recents.append(li));
    } else {
      toutes.forEach(li => li._maison && li._maison.append(li));
      zone.querySelectorAll('.groupe-categorie ul').forEach(ul => {
        [...ul.children].sort((a, b) => (+a.dataset.rang) - (+b.dataset.rang)).forEach(li => ul.append(li));
      });
    }
    zone.querySelector('.groupe-recents').dataset.actif = choix.tri === 'recents' ? '1' : '';
    zone.querySelectorAll('.groupe-categorie').forEach(sec => { sec.dataset.actif = choix.tri === 'recents' ? '' : '1'; });
    tri.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.tri === choix.tri ? 'true' : 'false'));
  };

  const appliquer = () => {
    try { sessionStorage.setItem('filtre', JSON.stringify(choix)); } catch (e) { /* rien */ }
    ranger();
    tuiles.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.console === choix.console ? 'true' : 'false'));
    if (choix.fini && !nbFinis) choix.fini = false;
    if (toucheFini) toucheFini.setAttribute('aria-pressed', choix.fini ? 'true' : 'false');
    if (choix.edition && !nbEditions) choix.edition = false;
    if (toucheEdition) toucheEdition.setAttribute('aria-pressed', choix.edition ? 'true' : 'false');
    const dansConsole = p => (choix.console === 'Toutes' || p.plateforme === choix.console) && (!choix.fini || estFini(p))
      && (!choix.edition || !!p.edition);
    // lettres disponibles pour la console choisie
    const dispo = new Set(DONNEES.projets.filter(dansConsole).map(p => lettreDe(p.titre)));
    if (choix.lettre !== 'Tout' && !dispo.has(choix.lettre)) choix.lettre = 'Tout';
    lettres.querySelectorAll('button').forEach(b => {
      const l = b.dataset.lettre;
      b.disabled = l !== 'Tout' && !dispo.has(l);
      b.setAttribute('aria-pressed', l === choix.lettre ? 'true' : 'false');
    });
    let n = 0;
    zone.querySelectorAll('li[data-plateforme]').forEach(li => {
      const ok = (choix.console === 'Toutes' || li.dataset.plateforme === choix.console) &&
                 (choix.lettre === 'Tout' || li.dataset.lettre === choix.lettre) &&
                 (!choix.fini || li.dataset.fini === '1') &&
                 (!choix.edition || li.dataset.edition === '1');
      li.hidden = !ok; if (ok) n++;
    });
    zone.querySelectorAll('section').forEach(sec => { sec.hidden = !sec.dataset.actif || !sec.querySelector('li[data-plateforme]:not([hidden])'); });
    const quoi = choix.console === 'Toutes' ? 'toutes consoles' : choix.console;
    resultat.textContent = `${n} jeu${n > 1 ? 'x' : ''}${choix.fini ? ' terminé' + (n > 1 ? 's' : '') + ' à 100 %' : ''}${choix.edition ? ' en Édition Player Time' : ''} (${quoi}${choix.lettre !== 'Tout' ? ', lettre ' + choix.lettre : ''})`;
  };

  for (const c of ['Toutes', ...consoles]) {
    const nb = c === 'Toutes' ? projetsAccueil().length : projetsAccueil().filter(p => p.plateforme === c).length;
    tuiles.append(el('button', { type: 'button', class: 'tuile-console', 'data-console': c,
      onclick: () => { choix.console = c; choix.lettre = 'Tout'; appliquer(); } },
      iconeConsole(c),
      el('span', { class: 'nom-console', text: c === 'Toutes' ? 'Toutes les consoles' : c }),
      el('span', { class: 'nombre', text: c === 'Windows' ? `${nb} logiciel${nb > 1 ? 's' : ''}` : `${nb} jeu${nb > 1 ? 'x' : ''}` })));
  }
  for (const l of ['Tout', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', '#']) {
    lettres.append(el('button', { type: 'button', class: 'touche-lettre', 'data-lettre': l,
      'aria-label': l === 'Tout' ? 'Toutes les lettres' : l === '#' ? 'Chiffres et symboles' : 'Lettre ' + l,
      onclick: () => { choix.lettre = l; appliquer(); } }, l === 'Tout' ? 'Tout' : l));
  }
  // rang d'origine de chaque carte, pour revenir à l'ordre « par catégorie »
  zone.querySelectorAll('li[data-plateforme]').forEach((li, k) => { li.dataset.rang = k; });
  zone.prepend(el('div', { class: 'filtres' }, tuiles, lettres, tri, resultat));
  appliquer();
}

function router() {
  if (!DONNEES) return;
  // pages à part (équipe, tableau des scores) : rien à dessiner
  const vuePage = document.getElementById('vue-page');
  if (vuePage && !vuePage.hidden) { Stats.vue(location.pathname.replace(/^.*?\/(equipe|scores)\/.*$/, '/$1'), document.title); return; }
  // anciens liens « #/jeu/<id> » : redirigés vers la vraie page du jeu
  const ancien = location.hash.match(/^#\/jeu\/([\w-]+)/);
  if (ancien) { location.replace(BASE + 'jeu/' + ancien[1] + '/'); return; }
  const m = location.pathname.match(/\/jeu\/([\w-]+)\/?(index\.html)?$/);
  const p = m && DONNEES.projets.find(x => x.id === m[1]);
  $('#vue-liste').hidden = !!p;
  $('#vue-jeu').hidden = !p;
  Stats.vue(p ? '/jeu/' + p.id : '/', p ? p.titre : 'Accueil');
  if (p) {
    dessinerJeu(p);
    document.title = titrePage(p);
  } else {
    document.title = DONNEES.titre_page || document.title;
  }
}

function titrePage(p) {
  const st = p.sous_titre || '';
  const nom = p.titre + (st && st.length < 40 && !/traduction/i.test(st) ? ' – ' + st : '');
  if (p.titre_page) return p.titre_page;
  return p.patch && p.patch.format === 'jeu'
    ? `${p.titre} : jeu ${p.plateforme} gratuit | Player Time`
    : `${nom} : patch de traduction française (${p.plateforme}) | Player Time`;
}

function galerie(p) {
  const imgs = p.images || [];
  if (!imgs.length) {
    return el('div', { class: 'fenetre galerie-vide' },
      el('p', { text: 'Les captures de ce projet arrivent bientôt.' }));
  }
  const grandeImg = el('img', { src: imgs[0].src, alt: imgs[0].legende || p.titre, width: 512, height: 448 });
  const legende = el('p', { class: 'legende', text: imgs[0].legende || '' });
  let courant = 0;
  const grande = el('button', { type: 'button', class: 'grande', 'aria-label': 'Afficher en grand', onclick: () => ouvrir(imgs[courant]) }, grandeImg);
  const minis = el('ul', { class: 'miniatures' });
  imgs.forEach((im, i) => {
    minis.append(el('li', {}, el('button', {
      type: 'button', 'aria-current': i === 0 ? 'true' : 'false', 'aria-label': im.legende || `Capture ${i + 1}`,
      onclick: e => {
        courant = i;
        grandeImg.src = im.src; grandeImg.alt = im.legende || p.titre; legende.textContent = im.legende || '';
        minis.querySelectorAll('button').forEach(b => b.setAttribute('aria-current', 'false'));
        e.currentTarget.setAttribute('aria-current', 'true');
      }
    }, el('img', { src: im.src, alt: '', loading: 'lazy' }))));
  });
  return el('div', { class: 'galerie' }, grande, legende, imgs.length > 1 ? minis : null);
}

function ouvrir(im) {
  const d = $('#visionneuse');
  $('img', d).src = im.src; $('img', d).alt = im.legende || '';
  $('.legende-grande', d).textContent = im.legende || '';
  d.showModal();
}

function notes(p) {
  const bloc = el('section', { class: 'fenetre notes', 'aria-labelledby': 'titre-notes' },
    el('h2', { id: 'titre-notes', text: p.titre_notes || (estJeu(p) ? 'À propos du jeu' : 'Modifications apportées') }));
  for (const partie of p.notes || []) {
    if (partie.titre) bloc.append(el('h3', { text: partie.titre }));
    let ul = null;
    for (const b of partie.blocs) {
      if (b.puce != null) {
        if (!ul) { ul = el('ul'); bloc.append(ul); }
        ul.append(el('li', { text: b.puce }));
      } else {
        ul = null;
        bloc.append(el('p', { text: b.texte }));
      }
    }
  }
  // traductions : ce qui est modifié, et à qui appartient le jeu (même texte que TEXTE_DROITS de publier.py)
  if (p.patch && !estJeu(p) && p.patch.format !== 'lien')
    bloc.append(el('p', { class: 'note-droits', text: `Cette traduction adapte vers le français les textes et les graphismes (tuiles) de « ${p.titre} ». Le jeu original, ses personnages, ses musiques et ses marques restent la propriété de leurs ayants droit légitimes. Le patch ne contient aucune partie du jeu : il s'applique à ta propre copie. Traduction non officielle et gratuite, réalisée par des fans.` }));
  return bloc;
}

function panneau(p) {
  const info = p.patch;
  const box = el('section', { class: 'fenetre panneau', 'aria-labelledby': 'titre-patch' },
    el('h2', { id: 'titre-patch', text: 'Patcher la ROM' }));
  if (!info) {
    box.append(el('p', { text: 'Le patch de ce projet sera bientôt disponible ici.' }),
      el('p', { class: 'attendue', text: `ROM à prévoir : ${p.rom_attendue}.` }));
    return box;
  }
  if (info.format === 'jeu') return panneauJeu(p, box);
  if (info.format === 'lien') return panneauLien(p, box);
  if (info.format === 'kit') return panneauKit(p, box);
  if (info.format === 'telechargement') return panneauTelechargement(p, box);
  const cd = info.format === 'sfcd';
  // Mega CD : un patch par console (le jeu traduit est le même, seul le démarrage change) ;
  // ou, avec « choix » = "disque", un patch par disque (Shining Force III : 3 scénarios + Premium Disc)
  const variantes = cd && Array.isArray(info.variantes) && info.variantes.length > 1 ? info.variantes : null;
  const parDisque = cd && info.choix === 'disque';
  const jeuSource = jeuDeLImage(p);
  let variante = variantes ? variantes[0] : null;
  const blocCD = cd ? blocBpsCD(p, info) : null;
  const choisirVariante = k => {
    variante = variantes[k];
    const r = box.querySelector(`input[name="console-${p.id}"][value="${k}"]`);
    if (r) r.checked = true;
    if (blocCD) blocCD.choisir(k);
  };
  const choixConsole = variantes ? el('fieldset', { class: 'choix-console' },
    el('legend', { text: parDisque ? '1. Ton disque' : '1. Ta console' }),
    ...variantes.map((v, k) => el('label', {},
      el('input', { type: 'radio', name: 'console-' + p.id, value: String(k), checked: k === 0 ? '' : null,
        onchange: () => choisirVariante(k) }),
      ' ' + v.console))) : null;
  const journal = el('ul', { class: 'journal', 'aria-live': 'polite' });
  const barre = el('div', { class: 'barre', hidden: true }, el('div'));
  const sorties = el('div', { class: 'telechargements' });
  const input = el('input', { type: 'file', multiple: cd, accept: cd ? '.bin,.iso,.img,.cue' : '.bin,.md,.gen,.smd,.sms,.gg,.32x,.sg,.pce,.gb,.gbc,.zip' });
  const depot = el('label', { class: 'depot' },
    input,
    el('strong', { text: cd ? (parDisque ? '2. Choisir l’image du disque (.cue et .bin)'
      : (variantes ? '2. Choisir l’image du jeu (.bin et .cue)' : 'Choisir l’image du jeu (.bin et .cue)')) : 'Choisir la ROM officielle' }),
    el('span', { text: 'ou la glisser ici' }));

  const log = (t, cls) => journal.append(el('li', { class: cls || '', text: t }));
  const progres = v => { barre.hidden = false; barre.firstChild.style.width = v + '%'; };

  async function traiter(fichiers) {
    if (!fichiers.length) return;
    journal.replaceChildren(); sorties.replaceChildren(); barre.hidden = true;
    try {
      if (parDisque && variantes) {
        // le disque est reconnu à son numéro (premier secteur) : on prend son patch, quel que soit le bouton coché
        const k = await Patcheur.reconnaitreDisque([...fichiers], variantes.map(v => v.code || ''));
        if (k >= 0) {
          if (variantes[k] !== variante) choisirVariante(k);
          log('Disque reconnu : ' + variante.console);
        }
      }
      log('Téléchargement du patch…');
      const r = await fetch((variante ? variante.fichier : info.fichier) + '?r=' + p.revision, { cache: 'no-store' });
      if (variante) log('Patch pour : ' + variante.console);
      if (!r.ok) throw new Patcheur.ErreurPatch('Le patch est introuvable sur le site. Réessaie plus tard.');
      const patch = new Uint8Array(await r.arrayBuffer());
      let res;
      if (cd) {
        // pistes audio (et donc .cue) du patch choisi : voix françaises ou voix japonaises (undub)
        const voix = (variante && variante.voix) || (variantes ? null : info.voix);
        res = await Patcheur.patcherSFCD([...fichiers], patch, (variante && variante.nom_sortie) || p.nom_sortie, log, progres,
          voix ? { url: voix.fichier + '?r=' + p.revision, langue: voix.langue } : null,
          { jeu: parDisque && variante ? `${p.titre} – ${variante.console}` : jeuSource });
      } else {
        res = await Patcheur.patcherCartouche(fichiers[0], patch, info, log);
        res[0].nom = p.nom_sortie;
      }
      log('Ta ROM française est prête.', 'ok');
      Stats.evenement(cheminCompteur(p), 'Patch : ' + p.titre);
      document.querySelectorAll(`.etiquette-compteur[data-id="${p.id}"]`).forEach(sp => remplirCompteur(sp, p));
      for (const f of res) {
        const url = URL.createObjectURL(f.blob);
        sorties.append(el('a', { class: 'bouton', href: url, download: f.nom, text: 'Télécharger ' + f.nom }));
      }
      sorties.querySelector('a').click();
      const merci = encartDon('Merci ! Si la traduction te plaît, tu peux soutenir mon travail.');
      if (merci) { sorties.append(merci); box.querySelectorAll('.encart-don-fixe').forEach(x => x.remove()); }
    } catch (e) {
      console.error(e);
      log(e instanceof Patcheur.ErreurPatch ? e.message : 'Erreur inattendue : ' + e.message, 'erreur');
    }
  }

  input.addEventListener('change', () => traiter(input.files));
  depot.addEventListener('dragover', e => { e.preventDefault(); depot.classList.add('survol'); });
  depot.addEventListener('dragleave', () => depot.classList.remove('survol'));
  depot.addEventListener('drop', e => { e.preventDefault(); depot.classList.remove('survol'); traiter(e.dataTransfer.files); });

  box.append(
    el('p', { text: cd
      ? `Sélectionne ton image de ${jeuSource}. Le patch vérifie le jeu puis crée la version française, que tu télécharges.`
        + (variantes ? (parDisque
          ? ' Il y a un patch par disque : un disque à la fois, avec son .cue et ses .bin. Le disque est reconnu tout seul ; sinon, coche-le d’abord.'
          : ' Choisis d’abord ta console et la langue des voix : le jeu traduit est le même, seuls le démarrage du disque et les voix des scènes parlées changent.') : '')
      : 'Sélectionne ta ROM officielle. Le patch la vérifie puis crée la version française, que tu télécharges.' }),
    el('p', { class: 'attendue', text: `ROM attendue : ${p.rom_attendue}` + (info.crc_source ? ` (CRC32 ${info.crc_source}).` : '.') }),
    choixConsole, depot, barre, journal, sorties,
    // Consoles de l'émulateur en ligne : on peut aussi jouer tout de suite en français
    (!cd && ['bps', 'ips', 'recette'].includes(info.format) && info.crc_source
      && /mega ?drive|genesis|master ?system|game ?gear|game ?boy|pc ?engine|turbografx|super ?nintendo|super ?famicom|32x/i.test(p.plateforme || ''))
      ? el('div', { class: 'telechargements' }, el('a', { class: 'bouton', href: BASE + 'emulateur/?patch=' + encodeURIComponent(p.id),
          text: '▶ Jouer en français dans l’émulateur (téléphone ou PC)',
          onclick: () => Stats.evenement(cheminCompteur(p) + '-emulateur', 'Partie en ligne : ' + p.titre) }))
      : null,
    (() => { const e = encartDon('Ce patch est gratuit. Si tu veux soutenir mon travail, tu peux faire un don.'); if (e) e.classList.add('encart-don-fixe'); return e; })(),
    el('p', { class: 'meta-patch', text:
      `Patch ${p.date_maj ? 'du ' + p.date_maj : ''}${p.revision ? ', révision ' + p.revision : ''}, ${ko(info.taille_patch)}. ` +
      'Le patch se fait dans ton navigateur : ta ROM ne quitte pas ton ordinateur.' }),
    cd ? blocCD : blocBps(p, info));
  return box;
}

/* ---------- Téléchargement du patch .bps, pour patcher soi-même ---------- */
function blocBps(p, info) {
  if (info.format !== 'bps' && info.format !== 'ips') return null;
  const ips = info.format === 'ips';
  const nom = (p.nom_sortie || p.id).replace(/\.[^.]+$/, '') + (ips ? '.ips' : '.bps');
  return el('div', { class: 'bloc-bps' },
    el('h3', { text: 'Ou télécharger le patch' }),
    el('p', { text: 'Pour patcher toi-même avec Floating IPS (Flips), Beat, ou directement dans RetroArch, '
      + 'MiSTer ou une cartouche flash qui accepte les patchs. ' + (ips
        ? 'Format IPS : il ne vérifie pas ta ROM, contrôle bien qu’elle correspond à celle indiquée.'
        : 'Format BPS : il vérifie que ta ROM est la bonne.') }),
    el('p', { class: 'attendue', text: `À appliquer sur : ${p.rom_attendue}` + (info.crc_source ? ` (CRC32 ${info.crc_source})` : '') + '.' }),
    el('a', { class: 'bouton bouton-secondaire', href: info.fichier + '?r=' + p.revision, download: nom,
      text: `Télécharger ${nom} (${ko(info.taille_patch)})`,
      onclick: () => {
        // compté avec les patchs faits en ligne : le compteur de la page reste le total des téléchargements
        Stats.evenement(cheminCompteur(p), (ips ? 'Patch IPS : ' : 'Patch BPS : ') + p.titre);
        setTimeout(() => document.querySelectorAll(`.etiquette-compteur[data-id="${p.id}"]`).forEach(sp => remplirCompteur(sp, p)), 300);
      } }));
}

/* jeu à patcher, d'après la ROM attendue (« Shining Force CD (USA) - image redump .bin/.cue » -> « Shining Force CD (USA) ») */
const jeuDeLImage = p => (p.rom_attendue || p.titre || '').split(/\s+-\s+image\b/i)[0].trim() || p.titre;

/* ---------- Mega CD : .bps à télécharger, pour la console choisie ---------- */
function blocBpsCD(p, info) {
  const liste = Array.isArray(info.bps_megacd) ? info.bps_megacd.filter(b => b.bps_piste || b.bps_image) : [];
  if (!liste.length) return null;
  const base = (p.nom_sortie || p.id).replace(/\.[^.]+$/, '');
  const zone = el('div');
  const zoneVoix = el('div');
  // pistes audio de la console choisie (voix françaises ou voix japonaises / undub)
  const voixDe = k => {
    const vs = Array.isArray(info.variantes) ? info.variantes : null;
    return vs ? (vs[Math.min(k, vs.length - 1)] || {}).voix : info.voix;
  };
  const bloc = el('div', { class: 'bloc-bps' },
    el('h3', { text: 'Ou télécharger le patch' }),
    el('p', { text: 'Pour patcher toi-même avec Floating IPS (Flips) ou Beat : ouvre le patch, puis choisis le fichier .bin '
      + `de ton image ${jeuDeLImage(p)} redump. Le format BPS vérifie que ton image est la bonne.` }),
    zone,
    el('p', { class: 'meta-patch', text: 'Garde ensuite ton .cue : renomme le .bin patché comme dans le .cue, '
      + 'ou change le nom du fichier dans la ligne FILE du .cue. Les pistes audio d’origine ne changent pas.' }),
    zoneVoix);
  const lien = (fichier, nom, taille) => el('a', { class: 'bouton bouton-secondaire', href: BASE + fichier + '?r=' + p.revision, download: nom,
    text: `${nom} (${ko(taille)})`,
    onclick: () => {
      Stats.evenement(cheminCompteur(p), 'Patch BPS : ' + p.titre);
      setTimeout(() => document.querySelectorAll(`.etiquette-compteur[data-id="${p.id}"]`).forEach(sp => remplirCompteur(sp, p)), 300);
    } });
  bloc.choisir = k => {
    const b = liste[Math.min(k, liste.length - 1)];
    const v = voixDe(k);
    const jp = v && v.langue === 'japonaises';
    zoneVoix.replaceChildren(v ? el('div', { class: 'ligne-bps' },
      el('p', { text: (jp ? 'Voix japonaises (undub)' : 'Voix françaises') + ' (intro et fins des livres 1 à 3) : des pistes audio en plus, '
        + 'propres à ce patch. Mets-les à côté de ton jeu et ajoute les lignes du LISEZMOI à la fin de ton .cue (sinon ces scènes sont muettes).' }),
      el('a', { class: 'bouton bouton-secondaire', href: v.fichier + '?r=' + p.revision,
        download: base + (jp ? ' - voix japonaises.zip' : ' - voix francaises.zip'),
        text: `${jp ? 'Voix japonaises' : 'Voix françaises'} (.zip, ${ko(v.taille)})`,
        onclick: () => Stats.evenement(cheminCompteur(p) + '-voix', (jp ? 'Voix JP : ' : 'Voix FR : ') + p.titre) })) : null);
    const suffixe = liste.length > 1 && b.console ? ` [${b.console}]` : '';
    zone.replaceChildren(
      b.console && liste.length > 1 ? el('p', { class: 'attendue', text: 'Console choisie : ' + b.console }) : null,
      b.bps_image ? el('div', { class: 'ligne-bps' },
        el('p', { text: 'Ton image est un seul fichier .bin (toutes les pistes) :' }),
        lien(b.bps_image, `${base}${suffixe} (image complete).bps`, b.taille_image)) : null,
      b.bps_piste ? el('div', { class: 'ligne-bps' },
        el('p', { text: 'Ton image est en pistes séparées : patch à appliquer sur « (Track 01).bin »'
          + (info.crc_piste01 ? ` (CRC32 ${info.crc_piste01})` : '') + ' :' }),
        lien(b.bps_piste, `${base}${suffixe} (Track 01).bps`, b.taille_piste)) : null);
  };
  bloc.choisir(0);
  return bloc;
}

/* ---------- Discord (lien_discord dans reglages_site.json) ---------- */
const lienDiscord = () => DONNEES && /^https:\/\/(discord\.gg|discord\.com)\//.test(DONNEES.discord || '') ? DONNEES.discord : null;
function boutonDiscord(texte) {
  return el('a', { class: 'bouton bouton-discord', href: lienDiscord(), target: '_blank', rel: 'noopener', text: texte,
    onclick: () => Stats.evenement('discord-clic', 'Clic sur le lien Discord') });
}

/* ---------- Don (lien_don dans config.json : PayPal, Ko-fi, Tipeee...) ---------- */
const lienDon = () => DONNEES && /^https:\/\//.test(DONNEES.don || '') ? DONNEES.don : null;
function boutonDon(texte) {
  return el('a', { class: 'bouton bouton-don', href: lienDon(), target: '_blank', rel: 'noopener', text: '♥ ' + texte,
    onclick: () => Stats.evenement('don-clic', 'Clic sur le lien de don') });
}
function encartDon(phrase) {
  if (!lienDon()) return null;
  return el('div', { class: 'encart-don' }, el('p', { text: phrase }), boutonDon('Faire un don'));
}

// « kit » (ex. Phantasy Star II – Aventures textuelles) : une ROM menu sans jeu de Sega, à compléter avec
// les ROM du joueur, soit dans l'émulateur du site, soit sur PC avec le kit téléchargé (Assembler.bat)
function panneauKit(p, box) {
  const info = p.patch;
  $('h2', box).textContent = 'Jouer en français';
  const jouer = el('a', { class: 'bouton bouton-ouvrir', href: BASE + (info.jouer || ('emulateur/?kit=' + p.id)),
    text: '▶ Jouer dans l’émulateur du site',
    onclick: () => Stats.evenement('ouverture-kit-' + p.id, 'Kit (émulateur) : ' + p.titre) });
  const kit = el('a', { class: 'bouton bouton-secondaire', href: info.fichier + '?r=' + p.revision,
    download: (p.nom_sortie || p.id).replace(/\.bin$/i, '') + ' ' + (p.version || '') + ' - kit.zip',
    text: `⬇ Télécharger le kit (.zip, ${ko(info.taille_patch)})`,
    onclick: () => Stats.evenement(cheminCompteur(p), 'Kit : ' + p.titre) });
  box.append(
    el('p', { text: 'Ici, pas de patch classique : un kit. La ROM menu, traduite en français, ne contient aucun jeu de Sega. '
      + 'Tu y ajoutes toi-même tes ROM japonaises, une par une, dans n’importe quel ordre.' }),
    el('div', { class: 'telechargements' }, jouer),
    el('p', { class: 'meta-patch', text: 'Dans l’émulateur : choisis tes ROM japonaises, la compilation se fait toute seule sur ton appareil (téléphone ou PC).' }),
    el('div', { class: 'ligne-bps' },
      el('p', { text: 'Sur PC, avec ton émulateur ou ta cartouche : télécharge le kit, glisse tes ROM japonaises sur « Assembler.bat » (Python nécessaire), puis lance la ROM obtenue.' }),
      kit),
    p.rom_attendue ? el('p', { class: 'attendue', text: `ROM à prévoir : les ROM japonaises (ex. ${p.rom_attendue}).` }) : null,
    encartDon('C\u2019est gratuit. Si tu veux m\u2019aider à continuer, tu peux faire un don.'),
    el('p', { class: 'meta-patch', text: `Version ${p.version || ''}${p.date_maj ? ' du ' + p.date_maj : ''}.` }));
  return box;
}

// patch d'un autre format (ex. .xdelta PlayStation) : téléchargement et mode d'emploi, pas de patch en ligne
function panneauTelechargement(p, box) {
  const info = p.patch;
  $('h2', box).textContent = 'Télécharger le patch';
  const outil = info.lien_outil
    ? el('a', { href: info.lien_outil, target: '_blank', rel: 'noopener', text: info.outil }) : info.outil;
  const lien = el('a', { class: 'bouton', href: info.fichier + '?r=' + p.revision, download: info.nom,
    text: `⬇ Télécharger le patch (${ko(info.taille_patch)})`,
    onclick: () => {
      Stats.evenement(cheminCompteur(p), 'Patch : ' + p.titre);
      setTimeout(() => document.querySelectorAll(`.etiquette-compteur[data-id="${p.id}"]`).forEach(sp => remplirCompteur(sp, p)), 300);
    } });
  box.append(
    el('p', { text: 'Ce jeu est trop gros pour être patché directement sur le site : télécharge le patch et applique-le toi-même, c\u2019est rapide.' }),
    el('div', { class: 'telechargements' }, lien),
    el('ol', { class: 'etapes-patch' },
      el('li', {}, 'Télécharge et ouvre ', outil, '.'),
      ...((info.etapes && info.etapes.length) ? info.etapes.map(t => el('li', { text: t })) : [
        el('li', { text: `Choisis ton image du jeu original : ${p.rom_attendue}.` }),
        el('li', { text: `Choisis le patch ${info.nom}, puis clique sur « Apply patch ».` }),
        el('li', { text: 'Garde ton fichier .cue : le .bin patché garde le même nom, ou modifie la ligne FILE du .cue.' })])),
    encartDon('C\u2019est gratuit. Si tu veux aider à continuer, tu peux faire un don.'),
    el('p', { class: 'meta-patch', text: `Version ${p.version || ''}${p.date_maj ? ' du ' + p.date_maj : ''}.` }));
  return box;
}

// outil en ligne (ex. l'émulateur) : pas de téléchargement, un gros bouton qui l'ouvre
function panneauLien(p, box) {
  const info = p.patch;
  $('h2', box).textContent = p.titre_panneau || 'Ouvrir';
  const lien = el('a', { class: 'bouton bouton-ouvrir', href: BASE + info.lien, text: p.texte_bouton || '▶ Ouvrir',
    onclick: () => Stats.evenement('ouverture-' + p.id, 'Ouverture : ' + p.titre) });
  const points = (p.points_lien || []).length
    ? el('ul', { class: 'points-lien' }, ...p.points_lien.map(t => el('li', { text: t }))) : null;
  box.append(
    p.texte_lien ? el('p', { text: p.texte_lien }) : null,
    el('div', { class: 'telechargements' }, lien),
    points,
    encartDon(p.texte_don || 'C\u2019est gratuit. Si tu veux m\u2019aider à continuer, tu peux faire un don.'),
    el('p', { class: 'meta-patch', text: `Version ${p.version || ''}${p.date_maj ? ' du ' + p.date_maj : ''}.` }));
  return box;
}

function panneauJeu(p, box) {
  const info = p.patch;
  $('h2', box).textContent = p.titre_panneau || 'Télécharger le jeu';
  const lien = el('a', { class: 'bouton', href: info.externe ? info.fichier : info.fichier + '?r=' + p.revision, download: p.nom_sortie,
    text: 'Télécharger ' + p.nom_sortie,
    onclick: () => {
      Stats.evenement(cheminCompteur(p), 'Téléchargement : ' + p.titre);
      setTimeout(() => document.querySelectorAll(`.etiquette-compteur[data-id="${p.id}"]`).forEach(sp => remplirCompteur(sp, p)), 300);
    } });
  // Jeu Mega Drive hébergé sur le site : on peut aussi y jouer tout de suite dans l'émulateur en ligne
  const jouer = (!info.externe && /mega ?drive|genesis/i.test(p.plateforme || 'Mega Drive'))
    ? el('a', { class: 'bouton', href: BASE + 'emulateur/?rom=' + encodeURIComponent('../' + info.fichier + (p.revision ? '?r=' + p.revision : '')) + '&titre=' + encodeURIComponent(p.titre),
        text: '▶ Jouer maintenant (téléphone ou PC)',
        onclick: () => Stats.evenement(cheminCompteur(p) + '-emulateur', 'Partie en ligne : ' + p.titre) })
    : null;
  box.append(
    el('p', { text: p.texte_telechargement || 'Jeu gratuit : télécharge la ROM et lance-la dans un émulateur Mega Drive ou sur une cartouche flash.' }),
    el('div', { class: 'telechargements' }, lien, jouer),
    encartDon(p.texte_don || 'Le jeu est gratuit. Si tu veux m\u2019aider à le continuer, tu peux faire un don.'),
    el('p', { class: 'meta-patch', text:
      `Version ${p.date_maj ? 'du ' + p.date_maj : ''}${p.revision ? ', révision ' + p.revision : ''}, ${ko(info.taille_patch)}.` }));
  return box;
}

function encartDiscord(p) {
  if (!lienDiscord()) return null;
  return el('section', { class: 'fenetre encart-discord' },
    el('h2', { text: 'Une question, un bug ?' }),
    el('p', { text: `Viens en parler sur le Discord de Player Time, en précisant « ${p.titre}${p.version ? ' ' + p.version : ''} ».` }),
    boutonDiscord('Rejoindre le Discord'));
}

/* bande-annonce YouTube (« video » : identifiant de la vidéo), en haut de la page du jeu */
function video(p) {
  if (!p.video || !/^[A-Za-z0-9_-]{11}$/.test(p.video)) return null;
  return el('section', { class: 'fenetre video-jeu' },
    el('h2', { text: 'Bande-annonce' }),
    el('div', { class: 'video-cadre' },
      el('iframe', { src: 'https://www.youtube-nocookie.com/embed/' + p.video, title: 'Bande-annonce de ' + p.titre,
        loading: 'lazy', allow: 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share',
        referrerpolicy: 'strict-origin-when-cross-origin', allowfullscreen: true })));
}

function dessinerJeu(p) {
  const v = $('#vue-jeu');
  v.replaceChildren(
    el('a', { class: 'retour', href: ACCUEIL, text: '◂ Tous les projets' }),
    el('div', { class: 'jeu-tete' },
      el('h2', { class: 'jeu-titre', text: p.titre }),
      p.sous_titre ? el('p', { class: 'jeu-sous', text: p.sous_titre }) : null,
      etiquettes(p, true)),
    video(p),
    encartEdition(p),
    el('div', { class: 'jeu-grille' }, galerie(p), panneau(p)),
    notes(p),
    encartDiscord(p));
}

/* titre écrit lettre par lettre, comme une réplique */
function ecrireTitre() {
  const h = $('#titre-site');
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const texte = h.textContent;
  h.setAttribute('aria-label', texte);
  const span = el('span', { class: 'ecrit', 'aria-hidden': 'true' });
  const lettres = [...texte].map(c => el('span', { class: 'lettre', text: c }));
  span.append(...lettres);
  h.replaceChildren(span);
  let i = 0;
  const t = setInterval(() => { if (i >= lettres.length) return clearInterval(t); lettres[i++].classList.add('vue'); }, 32);
}

$('#visionneuse').addEventListener('click', e => {
  if (e.target.matches('[data-fermer]') || e.target === e.currentTarget) e.currentTarget.close();
});
// icônes de console des spécialités (page de l'équipe)
document.querySelectorAll('[data-icone-console]').forEach(el => { el.innerHTML = ICONES[el.dataset.iconeConsole] || ICONES['Toutes'] || ''; });

// fenêtre « tous les grades » d'un membre de l'équipe ; bouton « Retour » des pages à part
document.addEventListener('click', e => {
  const r = e.target.closest('[data-retour]');
  if (r) {
    let memeSite = false;
    try { memeSite = !!document.referrer && new URL(document.referrer).origin === location.origin; } catch (x) { /* rien */ }
    if (memeSite && history.length > 1) { e.preventDefault(); history.back(); }
    return;
  }
  const b = e.target.closest('[data-grades]');
  if (b) { const d = document.getElementById(b.dataset.grades); if (d && d.showModal) d.showModal(); return; }
  const d = e.target.closest('dialog.fenetre-grades');
  if (d && (e.target.matches('[data-fermer]') || e.target === d)) d.close();
});
window.addEventListener('hashchange', router);
ecrireTitre();
charger();
