// Émulateur Mega Drive Player Time — page autour du cœur BlastEm (WebAssembly).
// Le cœur : BlastEm 1.0 de Michael Pavone (GPL v3), compilé par wasm-gaming/blastem-wasm.
// Ici : chargement léger du cœur (.wasm.gz décompressé dans le navigateur), manette tactile,
// dernière ROM gardée sur l'appareil, sauvegardes d'état, mode appli (PWA, hors ligne).

import BlastemSDK, { BLASTEM_CONTROLS } from './blastem/blastem.sdk.js';
import * as PSTA from './kit-psta.js';
import { PartieRetro, CONSOLES, COEURS, ETIQUETTES, consoleDe, prechargerCoeur, Camera, estFlashTime, coeurDe } from './retro/retro.js';
import { Liaison, PiloteRollback, nouveauCode, codePropre, lienInvitation } from './retro/en_ligne.js';
import { dessinerTicket, bruitImprimante, PAPIERS } from './retro/imprimante.js';

const $ = (s) => document.querySelector(s);
const VERSION_COEUR = 'blastem-1.0.0+22';
// Version de l'appli : à changer à chaque mise à jour, en même temps que VERSION dans sw.js
export const VERSION_APPLI = '2.5.1';
const DATE_APPLI = '30/12/2026';
const OWNER = 'menu';

// ------------------------------------------------------------------ réglages
const DEFAUTS = { v: 2, coeurMD: 'picodrive', camFace: 'user', camOk: false, region: 'auto', shader: 'standard', lisse: false, scan: false, six: false, vibre: false, diag: false, taille: 100, opacite: 75, disp: {}, clavier: {}, papier: 'blanc', biosMCD: 'playertime' };
function lireReglages() {
  try {
    const lu = JSON.parse(localStorage.getItem('pt-emu-reglages') || '{}');
    // v2 : la vibration coupait le son sur Android, elle est désormais coupée par défaut
    if ((lu.v || 1) < 2) { delete lu.vibre; lu.v = 2; }
    return { ...DEFAUTS, ...lu };
  }
  catch { return { ...DEFAUTS }; }
}
function ecrireReglages() {
  try { localStorage.setItem('pt-emu-reglages', JSON.stringify(R)); } catch { /* navigation privée */ }
}
const R = lireReglages();

function appliquerReglagesVisuels() {
  document.documentElement.style.setProperty('--tr', R.taille / 100);
  document.documentElement.style.setProperty('--o', R.opacite / 100);
  document.body.classList.toggle('six', R.six);
  document.body.classList.toggle('diag', R.diag);
}
function brancherReglages() {
  const lien = [
    ['#r-region', 'region', 'value'], ['#r-shader', 'shader', 'value'], ['#r-coeur-md', 'coeurMD', 'value'], ['#r-bios-mcd', 'biosMCD', 'value'],
    ['#r-lisse', 'lisse', 'checked'], ['#r-scan', 'scan', 'checked'],
    ['#r-six', 'six', 'checked'], ['#r-vibre', 'vibre', 'checked'], ['#r-diag', 'diag', 'checked'],
    ['#r-taille', 'taille', 'value'], ['#r-opacite', 'opacite', 'value'],
  ];
  for (const [sel, cle, prop] of lien) {
    const el = $(sel);
    el[prop] = R[cle];
    el.addEventListener('input', () => {
      R[cle] = prop === 'checked' ? el.checked : (typeof DEFAUTS[cle] === 'number' ? Number(el.value) : el.value);
      ecrireReglages();
      appliquerReglagesVisuels();
    });
  }
  appliquerReglagesVisuels();
}

// ------------------------------------------------------------------ messages
function message(texte, type = '') {
  const m = $('#message');
  m.textContent = texte;
  m.className = 'message ' + type;
}
let minuteurBulle = 0;
function bulle(texte) {
  const b = $('#bulle');
  b.textContent = texte;
  b.hidden = false;
  clearTimeout(minuteurBulle);
  minuteurBulle = setTimeout(() => (b.hidden = true), 1800);
}

// ------------------------------------------------------------------ le cœur (léger : 2,4 Mo)
// Le .wasm fait 31 Mo brut mais 2,4 Mo compressé : on télécharge la version .gz et on la
// décompresse dans le navigateur. Ça marche sur n'importe quel hébergeur (GitHub Pages compris).
let coeurPromesse = null;
function chargerCoeur() {
  if (coeurPromesse) return coeurPromesse;
  coeurPromesse = (async () => {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('Navigateur trop ancien (il faut Chrome 80+, Safari 16.4+ ou Firefox 113+).');
    }
    const rep = await fetch('blastem/blastem.wasm.gz');
    if (!rep.ok) throw new Error('Cœur introuvable (' + rep.status + ').');
    const total = Number(rep.headers.get('content-length')) || 2368234;
    const lecteur = rep.body.getReader();
    const morceaux = [];
    let recu = 0;
    for (;;) {
      const { done, value } = await lecteur.read();
      if (done) break;
      morceaux.push(value);
      recu += value.length;
      $('#coeur-barre').style.width = Math.min(100, (recu / total) * 100) + '%';
      $('#coeur-texte').textContent = `Téléchargement du cœur BlastEm… ${(recu / 1048576).toFixed(1)} / ${(total / 1048576).toFixed(1)} Mo`;
    }
    $('#coeur-texte').textContent = 'Décompression du cœur…';
    const flux = new Blob(morceaux).stream().pipeThrough(new DecompressionStream('gzip'));
    const wasm = await new Response(flux).arrayBuffer();
    const url = URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' }));
    $('#coeur').classList.add('pret');
    $('#coeur-texte').textContent = 'Cœur BlastEm prêt ✔ (fonctionne aussi hors ligne)';
    return url;
  })();
  coeurPromesse.catch((e) => {
    $('#coeur-texte').textContent = e.message;
    message(e.message, 'erreur');
  });
  return coeurPromesse;
}

// ------------------------------------------------------------------ ROM : lecture, zip, mémoire
function nomPropre(nom) {
  return nom.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N} _\-().[\]!]/gu, '').trim().slice(0, 80) || 'jeu';
}
function espace(nom) { // dossier des sauvegardes de ce jeu
  return nomPropre(nom).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'jeu';
}
// Copie les sauvegardes d'un ancien dossier vers le nouveau, seulement là où le nouveau est vide
// (rien n'est effacé : l'ancien dossier reste tel quel). Toutes les consoles + BlastEm.
async function reprendreAnciennesSauvegardes(ancien, nouveau) {
  if (!ancien || ancien === nouveau) return;
  try {
    const racine = await navigator.storage.getDirectory();
    const sous = async (d, nom) => { try { return await d.getDirectoryHandle(nom); } catch { return null; } };
    const paires = [];
    const be = await sous(racine, 'blastem');
    if (be) paires.push([be, 'blastem']);
    const retro = await sous(await sous(racine, 'playertime-emu') || racine, 'retro');
    if (retro) for await (const [nom, h] of retro.entries()) if (h.kind === 'directory') paires.push([h, nom]);
    for (const [parent] of paires) {
      const vieux = await sous(parent, ancien);
      if (!vieux) continue;
      const neuf = await parent.getDirectoryHandle(nouveau, { create: true });
      let vide = true;
      for await (const _ of neuf.keys()) { vide = false; break; }
      if (!vide) continue; // le jeu d'origine a déjà ses sauvegardes : on n'y touche pas
      for await (const [nom, h] of vieux.entries()) {
        if (h.kind !== 'file') continue;
        const f = await h.getFile();
        const w = await (await neuf.getFileHandle(nom, { create: true })).createWritable();
        await w.write(await f.arrayBuffer()); await w.close();
      }
    }
  } catch (e) { console.warn('sauvegardes', e); }
}

// ROM de cartouche reconnues (Mega Drive et les autres consoles de retro/retro.js)
const EXT_ROM = /\.(bin|gen|md|smd|gb|gbc|cgb|sms|gg|32x|pce|sgx|sfc|smc|swc|fig|nes|fds|unf|unif|gba|sg|sc|ngp|ngc|ws|wsc|a26|lnx|lyx)$/i;
// .zip : on prend la première ROM du fichier (stockée ou « deflate »)
async function dezipper(octets) {
  const v = new DataView(octets.buffer, octets.byteOffset, octets.byteLength);
  let fin = -1;
  for (let i = octets.length - 22; i >= Math.max(0, octets.length - 65557); i--) {
    if (v.getUint32(i, true) === 0x06054b50) { fin = i; break; }
  }
  if (fin < 0) throw new Error('Fichier .zip illisible.');
  const nb = v.getUint16(fin + 10, true);
  let p = v.getUint32(fin + 16, true);
  const dec = new TextDecoder();
  for (let n = 0; n < nb; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const methode = v.getUint16(p + 10, true);
    const csize = v.getUint32(p + 20, true);
    const taille = v.getUint32(p + 24, true);
    const lnom = v.getUint16(p + 28, true), lext = v.getUint16(p + 30, true), lcom = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const nom = dec.decode(octets.subarray(p + 46, p + 46 + lnom));
    p += 46 + lnom + lext + lcom;
    if (!EXT_ROM.test(nom)) continue;
    const debut = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const brut = octets.subarray(debut, debut + csize);
    if (methode === 0) return { octets: brut.slice(), nom: nom.split('/').pop() };
    if (methode === 8) {
      const flux = new Blob([brut]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      const out = new Uint8Array(await new Response(flux).arrayBuffer());
      if (taille && out.length !== taille) throw new Error('Fichier .zip abîmé.');
      return { octets: out, nom: nom.split('/').pop() };
    }
    throw new Error('Compression .zip non gérée : décompresse la ROM d\'abord.');
  }
  throw new Error('Aucune ROM de cartouche dans ce .zip.');
}

async function preparerRom(octets, nom) {
  if (octets[0] === 0x50 && octets[1] === 0x4b && octets[2] === 3 && octets[3] === 4) {
    ({ octets, nom } = await dezipper(octets));
  }
  if (octets.length < 0x200) throw new Error('Ce fichier est trop petit pour être une ROM.');
  if (octets.length > 12 * 1048576) throw new Error('Fichier trop gros pour une cartouche.');
  return { octets, nom };
}

// ------------------------------------------------------------------ Mega CD
// BlastEm 1.0 émule le Mega CD avec notre BIOS Player Time (fait maison, distribuable, démarre le jeu
// tout de suite) ou, au choix, le BIOS de Sega fourni par le joueur (gardé sur son téléphone, jamais
// sur le site), et l'image du disque : .cue + .bin, .iso, .chd, ou un .zip.
// Un .iso ne contient que les données : les musiques en pistes audio CD manquent. Le .cue + .bin
// (ou le .chd) est le disque complet.
const REGIONS_BIOS = { us: 'USA', eu: 'Europe', jp: 'Japon' };

// Un BIOS Mega CD se reconnaît à son en-tête : « MEGA-CD BOOT ROM » ou « SEGA-CD BOOT ROM »
function regionBios(o) {
  if (o.length < 0x20000 || o.length > 0x40000) return null;
  const t = String.fromCharCode(...o.subarray(0x120, 0x130));
  if (!/(MEGA|SEGA)-CD BOOT ROM/.test(t) && !/CD BOOT|BOOT ROM/.test(t)) return null;
  const r = String.fromCharCode(o[0x1f0]);
  return r === 'J' ? 'jp' : r === 'U' ? 'us' : 'eu';
}
async function lireBios() {
  const bios = {};
  try {
    const d = await dossierAppli();
    for (const r of Object.keys(REGIONS_BIOS)) {
      try { bios[r] = new Uint8Array(await (await (await d.getFileHandle('bios-' + r + '.md')).getFile()).arrayBuffer()); } catch { /* absent */ }
    }
  } catch { /* stockage indisponible */ }
  return bios;
}
async function afficherBios() {
  const bios = await lireBios();
  const ok = Object.keys(bios);
  $('#bios-etat').textContent = ok.length
    ? 'BIOS gardés sur ce téléphone : ' + Object.entries(REGIONS_BIOS).map(([r, n]) => n + (bios[r] ? ' ✔' : ' ✗')).join(' · ')
    : 'Aucun BIOS Mega CD pour l\'instant.';
  return bios;
}
async function ajouterBios(fichiers) {
  const ajoutes = [], refuses = [];
  const d = await dossierAppli();
  for (const f of fichiers) {
    let entrees = [{ nom: f.name, octets: new Uint8Array(await f.arrayBuffer()) }];
    if (estZip(entrees[0].octets)) entrees = await Promise.all((await listerZip(entrees[0].octets)).map(async (e) => ({ nom: e.nom, octets: await e.extraire() })));
    for (const { nom, octets } of entrees) {
      const r = regionBios(octets);
      if (!r) { refuses.push(nom); continue; }
      await ecrireFichier(d, 'bios-' + r + '.md', octets);
      ajoutes.push(REGIONS_BIOS[r]);
    }
  }
  await afficherBios();
  if (ajoutes.length) message('BIOS Mega CD ajouté : ' + ajoutes.join(', ') + '.', 'ok');
  if (refuses.length) message('Pas un BIOS Mega CD : ' + refuses.join(', ') + '.', 'erreur');
}

// .zip : liste des fichiers, chacun extrait à la demande (stocké ou « deflate »)
const estZip = (o) => o[0] === 0x50 && o[1] === 0x4b && o[2] === 3 && o[3] === 4;
async function listerZip(octets) {
  const v = new DataView(octets.buffer, octets.byteOffset, octets.byteLength);
  let fin = -1;
  for (let i = octets.length - 22; i >= Math.max(0, octets.length - 65557); i--) {
    if (v.getUint32(i, true) === 0x06054b50) { fin = i; break; }
  }
  if (fin < 0) throw new Error('Fichier .zip illisible.');
  const nb = v.getUint16(fin + 10, true);
  let p = v.getUint32(fin + 16, true);
  const dec = new TextDecoder();
  const liste = [];
  for (let n = 0; n < nb; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const methode = v.getUint16(p + 10, true);
    const csize = v.getUint32(p + 20, true), taille = v.getUint32(p + 24, true);
    const lnom = v.getUint16(p + 28, true), lext = v.getUint16(p + 30, true), lcom = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const nom = dec.decode(octets.subarray(p + 46, p + 46 + lnom)).split('/').pop();
    p += 46 + lnom + lext + lcom;
    if (!nom) continue;
    liste.push({
      nom, taille,
      async extraire() {
        const debut = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
        const brut = octets.subarray(debut, debut + csize);
        if (methode === 0) return brut.slice();
        if (methode !== 8) throw new Error('Compression .zip non gérée (' + nom + ') : décompresse-le d\'abord.');
        const out = new Uint8Array(await new Response(new Blob([brut]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
        if (taille && out.length !== taille) throw new Error('Fichier .zip abîmé.');
        return out;
      },
    });
  }
  return liste;
}

// Fichiers choisis -> disque Mega CD complet, ou null si ce n'est pas un disque
// entrees : [{ nom, taille, lire: async () => Uint8Array }]
async function preparerDisque(entrees) {
  const ext = (n) => (n.match(/\.([^.]+)$/) || [])[1]?.toLowerCase();
  const cue = entrees.find((e) => ext(e.nom) === 'cue');
  const seul = entrees.find((e) => ['iso', 'chd'].includes(ext(e.nom)));
  if (!cue && !seul) return null;
  if (!cue) return { principal: seul.nom, fichiers: [{ nom: seul.nom, octets: await seul.lire() }], titre: seul.nom };
  const texte = new TextDecoder().decode(await cue.lire());
  const voulus = [...texte.matchAll(/^\s*FILE\s+(?:"([^"]+)"|(\S+))/gim)].map((m) => (m[1] || m[2]).split(/[\\/]/).pop());
  const fichiers = [{ nom: cue.nom, octets: new TextEncoder().encode(texte) }];
  const manquants = [];
  for (const v of voulus) {
    const e = entrees.find((x) => x.nom.toLowerCase() === v.toLowerCase());
    if (!e) { manquants.push(v); continue; }
    fichiers.push({ nom: v, octets: await e.lire() });
  }
  if (manquants.length) {
    throw new Error('Il manque des fichiers du disque : ' + manquants.join(', ') +
      '. Choisis le .cue ET tous ses .bin en même temps (ou un .zip qui les contient).');
  }
  return { principal: cue.nom, fichiers, titre: cue.nom };
}
// Une piste .bin de disque choisie seule (sans son .cue) : on prévient au lieu de la lancer en cartouche
function ressembleAPisteCD(o) {
  const t = (a) => String.fromCharCode(...o.subarray(a, a + 14));
  return t(0) === 'SEGADISCSYSTEM' || t(0x10) === 'SEGADISCSYSTEM';
}

// ------------------------------------------------------------------ kit Phantasy Star II – Aventures textuelles
// La traduction n'est pas un patch mais un kit : une ROM menu (sans jeu de Sega) + une recette
// pour y ajouter chaque aventure à partir des ROM japonaises du joueur (kit-psta.js, traduction
// fidèle de outils/assembler.py). Le site décrit le kit dans kits/<id>/kit.json.
const KIT = {
  id: 'phantasy-star-2-aventures-textuelles',
  titre: 'Phantasy Star II – Aventures textuelles',
  // nom fixe : la sauvegarde de la cartouche (SRAM) reste la même quand on ajoute une aventure
  nomJeu: 'Phantasy Star II Aventures (FR).bin',
};
const kitUrl = (f) => '../kits/' + KIT.id + '/' + f;
let kitDossier = null, kitInfoSite = null, kitRecette = null;

async function kitDossierOPFS() {
  if (!kitDossier) kitDossier = await (await dossierAppli()).getDirectoryHandle('kit-psta', { create: true });
  return kitDossier;
}
async function kitLire(nom) {
  try { return new Uint8Array(await (await (await (await kitDossierOPFS()).getFileHandle(nom)).getFile()).arrayBuffer()); }
  catch { return null; }
}
async function kitEcrire(nom, octets) { await ecrireFichier(await kitDossierOPFS(), nom, octets); }
async function kitLireJSON(nom) {
  const o = await kitLire(nom);
  try { return o ? JSON.parse(new TextDecoder().decode(o)) : null; } catch { return null; }
}
async function kitEcrireJSON(nom, obj) { await kitEcrire(nom, new TextEncoder().encode(JSON.stringify(obj))); }

// Ce que le site propose (kit.json), et la recette (gardée sur l'appareil pour le hors-ligne)
async function kitChargerSite() {
  if (!kitInfoSite) {
    try {
      const r = await fetch(kitUrl('kit.json'), { cache: 'no-cache' });
      if (r.ok) kitInfoSite = await r.json();
    } catch { /* hors ligne */ }
  }
  return kitInfoSite;
}
async function kitChargerRecette() {
  if (kitRecette) return kitRecette;
  const info = await kitChargerSite();
  const locale = await kitLireJSON('recette.json');
  const localeInfo = await kitLireJSON('info.json');
  // on reprend la recette du site si elle a changé (nouvelle version du kit)
  if (info && (!locale || localeInfo?.versionRecette !== info.version)) {
    try {
      const r = await fetch(kitUrl(info.recette || 'recette.json'), { cache: 'no-cache' });
      if (r.ok) {
        const texte = await r.text();
        kitRecette = JSON.parse(texte);
        await kitEcrire('recette.json', new TextEncoder().encode(texte));
        await kitEcrireJSON('info.json', { ...(localeInfo || {}), versionRecette: info.version });
        return kitRecette;
      }
    } catch { /* on garde la recette locale */ }
  }
  kitRecette = locale;
  return kitRecette;
}

async function kitEtat() {
  const rec = await kitChargerRecette();
  const info = (await kitLireJSON('info.json')) || {};
  const menu = await kitLire('menu.bin');
  const rom = (await kitLire('assemblee.bin')) || menu;
  const pres = rom && rec ? PSTA.presentes(rom, rec) : [];
  return { rec, info, menu, rom, pres };
}

async function kitAfficher() {
  const { rec, info, menu, rom, pres } = await kitEtat();
  const site = await kitChargerSite();
  const etat = $('#kit-menu-etat'), btn = $('#btn-kit-menu');
  if (menu) {
    etat.textContent = 'ROM menu ✔ ' + (info.versionMenu || '');
    const maj = site && site.crc_menu && info.crcMenu && site.crc_menu !== info.crcMenu;
    btn.hidden = !maj;
    if (maj) btn.textContent = '⬇ Mettre à jour la ROM menu (' + site.version + ')';
  } else {
    etat.textContent = 'ROM menu : pas encore chargée';
    btn.hidden = false;
    btn.textContent = site ? '⬇ Télécharger la ROM menu (' + site.version + ', 2 Mo)' : '⬇ Télécharger la ROM menu';
  }
  const ordre = rec?.ordre || Object.keys(PSTA.HEROS);
  $('#kit-aventures').replaceChildren(...ordre.map((g) => {
    const li = document.createElement('li');
    const ok = pres.includes(g);
    li.className = ok ? 'ok' : '';
    li.textContent = (ok ? '✔ ' : '') + PSTA.HEROS[g];
    li.title = ok ? 'L\'aventure de ' + PSTA.HEROS[g] + ' est présente' : 'Manquante : il faut « ' + g + ' Adventure »';
    return li;
  }));
  $('#kit-complet').hidden = !(rom && rec && pres.length === 8 && PSTA.crc32(rom) === rec.crc_complete);
  $('#btn-kit-jouer').disabled = !rom;
  if (menu && !pres.length) kitMessage('Ajoute au moins une ROM japonaise (manquantes : ' + ordre.map((g) => PSTA.HEROS[g]).join(', ') + ').');
  else if (pres.length && pres.length < 8) kitMessage('Aventures présentes : ' + pres.map((g) => PSTA.HEROS[g]).join(', ') + ' (' + pres.length + ' sur 8). Manquantes : ' + ordre.filter((g) => !pres.includes(g)).map((g) => PSTA.HEROS[g]).join(', ') + '.');
  else if (pres.length === 8) kitMessage('Les 8 aventures sont présentes.', 'ok');
}
function kitMessage(texte, type = '') {
  const m = $('#kit-message');
  m.textContent = texte;
  m.className = 'message ' + type;
}
function kitProgres(texte, part) {
  $('#kit-progres').hidden = texte === null;
  if (texte === null) return;
  $('#kit-texte').textContent = texte;
  $('#kit-barre').style.width = Math.round((part || 0) * 100) + '%';
}

// ROM menu téléchargée depuis le site
async function kitTelechargerMenu() {
  const site = await kitChargerSite();
  if (!site) throw new Error('Impossible de joindre le site pour télécharger la ROM menu (connexion internet ?).');
  const rep = await fetch(kitUrl(site.menu), { cache: 'no-cache' });
  if (!rep.ok) throw new Error('ROM menu introuvable sur le site (' + rep.status + ').');
  const total = Number(rep.headers.get('content-length')) || 2097152;
  const lecteur = rep.body.getReader();
  const morceaux = [];
  let recu = 0;
  for (;;) {
    const { done, value } = await lecteur.read();
    if (done) break;
    morceaux.push(value);
    recu += value.length;
    kitProgres('Téléchargement de la ROM menu… ' + (recu / 1048576).toFixed(1) + ' / ' + (total / 1048576).toFixed(1) + ' Mo', recu / total);
  }
  const menu = new Uint8Array(await new Blob(morceaux).arrayBuffer());
  await kitRecevoirMenu(menu, site.version);
}

// Une ROM menu (téléchargée ou choisie) : on la garde et on refait la compilation avec les ROM japonaises déjà données
async function kitRecevoirMenu(menu, version) {
  const rec = await kitChargerRecette();
  if (!rec) throw new Error('Recette du kit introuvable (connexion internet ?).');
  if (PSTA.identifier(menu, rec)?.type !== 'fr') throw new Error('Ce fichier n\'est pas la ROM menu de Phantasy Star II – Aventures textuelles.');
  const info = (await kitLireJSON('info.json')) || {};
  const crc = PSTA.crc32(menu);
  await kitEcrire('menu.bin', menu);
  await kitEcrireJSON('info.json', { ...info, versionMenu: version || info.versionMenu || '', crcMenu: crc });
  await kitAssembler(true);
}

// Fichiers donnés par le joueur : ROM japonaises (et éventuellement la ROM menu)
async function kitAjouterFichiers(fichiers) {
  const rec = await kitChargerRecette();
  if (!rec) throw new Error('Recette du kit introuvable : ouvre l\'émulateur une fois avec une connexion internet.');
  let entrees = [];
  for (const f of fichiers) {
    const o = new Uint8Array(await f.arrayBuffer());
    if (estZip(o)) {
      for (const e of await listerZip(o)) if (/\.(bin|md|gen|smd)$/i.test(e.nom)) entrees.push({ nom: e.nom, octets: await e.extraire() });
    } else entrees.push({ nom: f.name, octets: o });
  }
  const refusees = [], ajoutees = [];
  for (const { nom, octets } of entrees) {
    const id = PSTA.identifier(octets, rec);
    if (!id) { refusees.push(nom); continue; }
    if (id.type === 'fr') { await kitRecevoirMenu(octets, (nom.match(/PSTAv\d+/i) || [])[0]); continue; }
    await kitEcrire('jp-' + id.aventure + '.bin', id.octets.slice());
    ajoutees.push(id.aventure);
  }
  if (ajoutees.length) await kitAssembler(false, ajoutees);
  else await kitAfficher();
  // le refus s'affiche en dernier, pour ne pas être effacé par le résumé
  if (refusees.length) {
    kitMessage('ROM inconnue, refusée : ' + refusees.join(', ') + '. Il faut une des 8 ROM japonaises attendues (Amia, Shilka, Kinds, Anne, Huey, Eusis, Rudger ou Nei Adventure).' +
      (ajoutees.length ? ' Ajoutée(s) : ' + ajoutees.map((g) => PSTA.HEROS[g]).join(', ') + '.' : ''), 'erreur');
  }
}

// Assemblage : à partir de la ROM déjà assemblée (ou de la ROM menu), on ajoute les aventures nouvelles.
// toutRefaire : nouvelle ROM menu -> on repart d'elle avec toutes les ROM japonaises gardées.
async function kitAssembler(toutRefaire, nouvelles = []) {
  const rec = await kitChargerRecette();
  const menu = await kitLire('menu.bin');
  if (!menu) {
    await kitAfficher();
    if (nouvelles.length) kitMessage('ROM japonaise gardée (' + nouvelles.map((g) => PSTA.HEROS[g]).join(', ') + '). Il manque encore la ROM menu : touche « Télécharger la ROM menu ».', 'erreur');
    return;
  }
  let rom = toutRefaire ? null : await kitLire('assemblee.bin');
  let aFaire;
  if (!rom) {
    rom = menu.slice();
    aFaire = [];
    for (const g of rec.ordre) if (await kitLire('jp-' + g + '.bin')) aFaire.push(g);
  } else {
    const deja = PSTA.presentes(rom, rec);
    aFaire = rec.ordre.filter((g) => nouvelles.includes(g) && !deja.includes(g));
  }
  for (let i = 0; i < aFaire.length; i++) {
    const g = aFaire[i];
    const src = await kitLire('jp-' + g + '.bin');
    kitProgres('Ajout de L\'aventure de ' + PSTA.HEROS[g] + '… (' + (i + 1) + ' sur ' + aFaire.length + ', quelques secondes)', 0);
    await PSTA.ajouter(rom, g, src, rec, (p) => kitProgres('Ajout de L\'aventure de ' + PSTA.HEROS[g] + '… (' + (i + 1) + ' sur ' + aFaire.length + ', quelques secondes)', p));
  }
  PSTA.somme(rom);
  await kitEcrire('assemblee.bin', rom);
  kitProgres(null);
  await kitAfficher();
}

async function kitJouer() {
  const { info, rom } = await kitEtat();
  if (!rom) throw new Error('ROM menu manquante : touche « Télécharger la ROM menu ».');
  await lancer(rom.slice(), KIT.nomJeu, KIT.titre + ' (FR)', { version: info.versionMenu || '' });
}

function brancherKit() {
  const garde = (f) => async (...a) => { try { await f(...a); } catch (e) { kitProgres(null); kitMessage(e.message, 'erreur'); } };
  // Le panneau n'est pas affiché en permanence : il s'ouvre depuis « Jeux gratuits », depuis la
  // page du jeu sur le site, ou quand on choisit une ROM de Phantasy Star II – Aventures textuelles.
  $('#btn-kit-psta').addEventListener('click', garde(async () => {
    choisirOnglet('jouer');
    const p = $('#kit-psta');
    p.hidden = false;
    await kitAfficher();
    p.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
  $('#btn-kit-fermer').addEventListener('click', () => { $('#kit-psta').hidden = true; });
  $('#btn-kit-menu').addEventListener('click', garde(kitTelechargerMenu));
  $('#fichier-kit').addEventListener('change', garde(async (e) => {
    const f = [...e.target.files];
    e.target.value = '';
    if (f.length) await kitAjouterFichiers(f);
  }));
  $('#btn-kit-jouer').addEventListener('click', garde(kitJouer));
}
// Depuis « Choisir une ROM… » : une ROM du kit (japonaise ou menu) est envoyée au kit
async function estFichierDuKit(octets) {
  if (octets.length > 0x300000) return false;
  const rec = await kitChargerRecette();
  return !!(rec && PSTA.identifier(octets, rec));
}

// ------------------------------------------------------------------ traductions du site
// Le site range chaque traduction avec l'empreinte (CRC32) de la ROM officielle qu'elle attend
// (data/projets.json). L'émulateur calcule l'empreinte de la ROM choisie et propose la version
// française s'il y en a une : il télécharge le patch, l'applique ici, et lance le jeu.
const TABLE_CRC = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
  TABLE_CRC[i] = c >>> 0;
}
function crc32(u8) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < u8.length; i++) c = TABLE_CRC[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
  return (~c >>> 0).toString(16).toUpperCase().padStart(8, '0');
}
// Consoles du site que l'émulateur sait lancer -> extension de la ROM
function extDe(plateforme) {
  const p = (plateforme || '').toLowerCase();
  if (/mega ?drive|genesis/.test(p)) return '.bin';
  if (/master ?system/.test(p)) return '.sms';
  if (/game ?gear/.test(p)) return '.gg';
  if (/game ?boy ?advance|\bgba\b/.test(p)) return '.gba';
  if (/game ?boy ?color/.test(p)) return '.gbc';
  if (/game ?boy/.test(p)) return '.gb';
  if (/pc ?engine|turbografx/.test(p)) return '.pce';
  if (/super ?nintendo|super ?famicom|snes/.test(p)) return '.sfc';
  if (/32x/.test(p)) return '.32x';
  if (/\bnes\b|famicom|nintendo entertainment/.test(p)) return '.nes';
  if (/sg-?1000/.test(p)) return '.sg';
  if (/neo ?geo ?pocket ?colou?r/.test(p)) return '.ngc';
  if (/neo ?geo ?pocket/.test(p)) return '.ngp';
  if (/wonder ?swan ?colou?r/.test(p)) return '.wsc';
  if (/wonder ?swan/.test(p)) return '.ws';
  if (/atari ?2600/.test(p)) return '.a26';
  if (/lynx/.test(p)) return '.lnx';
  return '';
}
function nomSortie(p) {
  const ext = extDe(p.plateforme);
  const nom = p.nom_sortie || p.id + ext;
  return ext && ext !== '.bin' && !nom.toLowerCase().endsWith(ext) ? nom.replace(/\.[^.]*$/, '') + ext : nom;
}
function appliquerIPS(src, patch) {
  if (String.fromCharCode(...patch.subarray(0, 5)) !== 'PATCH') throw new Error('Patch invalide.');
  let dst = src.slice(), o = 5;
  const agrandir = (n) => { if (n > dst.length) { const d = new Uint8Array(n); d.set(dst); dst = d; } };
  while (o + 3 <= patch.length) {
    const adr = (patch[o] << 16) | (patch[o + 1] << 8) | patch[o + 2]; o += 3;
    if (adr === 0x454F46) { // « EOF », éventuellement suivi de la taille finale
      if (o + 3 <= patch.length) dst = dst.slice(0, (patch[o] << 16) | (patch[o + 1] << 8) | patch[o + 2]);
      break;
    }
    const n = (patch[o] << 8) | patch[o + 1]; o += 2;
    if (n) { agrandir(adr + n); dst.set(patch.subarray(o, o + n), adr); o += n; }
    else { const r = (patch[o] << 8) | patch[o + 1], v = patch[o + 2]; o += 3; agrandir(adr + r); dst.fill(v, adr, adr + r); }
  }
  return dst;
}
function appliquerBPS(src, patch) {
  if (patch[0] !== 0x42 || patch[1] !== 0x50 || patch[2] !== 0x53 || patch[3] !== 0x31) throw new Error('Patch invalide.');
  let o = 4;
  const num = () => {
    let d = 0, s = 1;
    for (;;) { const x = patch[o++]; d += (x & 0x7F) * s; if (x & 0x80) return d; s *= 128; d += s; }
  };
  num(); const nt = num(), nm = num();
  o += nm;
  const dst = new Uint8Array(nt);
  let w = 0, sr = 0, tr = 0;
  const fin = patch.length - 12;
  while (o < fin) {
    const a = num(), m = a % 4, ln = Math.floor(a / 4) + 1;
    if (m === 0) { dst.set(src.subarray(w, w + ln), w); w += ln; }
    else if (m === 1) { dst.set(patch.subarray(o, o + ln), w); o += ln; w += ln; }
    else {
      const d = num(), dd = d & 1 ? -Math.floor(d / 2) : Math.floor(d / 2);
      if (m === 2) { sr += dd; dst.set(src.subarray(sr, sr + ln), w); sr += ln; w += ln; }
      else { tr += dd; for (let k = 0; k < ln; k++) dst[w++] = dst[tr++]; }
    }
  }
  return dst;
}
// ROM « propre » : sans l'en-tête de 512 octets des copieurs (.smd) si c'est lui qui gêne
function versionPropre(octets) {
  const crc = crc32(octets);
  if (octets.length % 1024 === 512) {
    const sans = octets.subarray(512);
    return { octets, crc, sans, crcSans: crc32(sans) };
  }
  return { octets, crc };
}

let catalogue = null;
async function chargerCatalogue() {
  if (catalogue) return catalogue;
  try {
    const r = await fetch('../data/projets.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error();
    const d = await r.json();
    catalogue = (d.projets || []).filter((p) => p.patch && ['bps', 'ips', 'recette'].includes(p.patch.format)
      && extDe(p.plateforme) && p.patch.crc_source);
  } catch {
    catalogue = []; // hors ligne et jamais chargé : on joue sans proposer de traduction
  }
  return catalogue;
}
// Traductions qui s'appliquent à cette ROM (il peut y en avoir plusieurs : Dune et DuneRazorOpti…)
async function traductionsPour(octets) {
  const cat = await chargerCatalogue();
  const v = versionPropre(octets);
  const res = [];
  for (const p of cat) {
    if (p.patch.crc_source === v.crc) res.push({ p, source: v.octets });
    else if (v.sans && p.patch.crc_source === v.crcSans) res.push({ p, source: v.sans });
  }
  const dejaFr = cat.find((p) => p.patch.crc_sortie === v.crc);
  return { res, dejaFr };
}
// En-tête Mega Drive : nom japonais (0x120), nom international (0x150), numéro de série
// avec révision (0x180), régions (0x1F0). Sert seulement à prévenir le joueur quand sa ROM est
// le bon jeu mais pas la bonne version : la vraie vérification reste l'empreinte CRC32.
function lireEntete(octets) {
  const v = versionPropre(octets);
  const r = v.sans && !/SEGA/.test(String.fromCharCode(...v.octets.subarray(0x100, 0x110))) ? v.sans : v.octets;
  if (r.length < 0x200) return null;
  const txt = (a, n) => String.fromCharCode(...r.subarray(a, a + n)).replace(/[^\x20-\x7e]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!/SEGA/.test(txt(0x100, 16))) return null;
  const serie = txt(0x180, 14);
  const reg = txt(0x1f0, 3);
  const regions = [];
  if (/^[0-9A-F]$/.test(reg)) { // nouveau format : un chiffre hexadécimal
    const n = parseInt(reg, 16);
    if (n & 1) regions.push('Japon'); if (n & 4) regions.push('USA'); if (n & 8) regions.push('Europe');
  } else {
    if (reg.includes('J')) regions.push('Japon'); if (reg.includes('U')) regions.push('USA'); if (reg.includes('E')) regions.push('Europe');
  }
  return {
    nomJp: txt(0x120, 48), nomMonde: txt(0x150, 48), serie,
    revision: (serie.match(/-(\d\d)\s*$/) || [])[1] || '',
    regions,
  };
}
const normaliser = (t) => (t || '').toUpperCase().normalize('NFD').replace(/[^A-Z0-9]/g, '')
  .replace(/III$/, '3').replace(/II$/, '2');
function memeJeu(p, e) {
  // 1) le site connaît l'en-tête exact de la ROM attendue (champ patch.entete) : on compare le n° de série
  const att = p.patch.entete;
  if (att?.serie && e.serie) {
    const coeur = (s) => normaliser(s.replace(/-\d\d\s*$/, '')).replace(/^GM/, '');
    if (coeur(att.serie) && coeur(att.serie) === coeur(e.serie)) return true;
  }
  if (att && (att.nom_monde || att.nom_jp)) {
    const a = [normaliser(att.nom_monde), normaliser(att.nom_jp)].filter((x) => x.length >= 4);
    const b = [normaliser(e.nomMonde), normaliser(e.nomJp)].filter((x) => x.length >= 4);
    if (a.some((x) => b.includes(x))) return true;
    if (att.serie) return false; // en-tête connu et différent : ce n'est pas ce jeu
  }
  // 2) sinon, on compare le titre du projet aux noms de l'en-tête (moins sûr, d'où le message prudent)
  const t = normaliser(p.titre);
  if (t.length < 4) return false;
  return [normaliser(e.nomMonde), normaliser(e.nomJp)].some((n) => n.length >= 4 && (n === t || n.startsWith(t) || t.startsWith(n)));
}
async function versionsProches(octets) {
  const e = lireEntete(octets);
  if (!e) return { e: null, proches: [] };
  const vus = new Set();
  const proches = (await chargerCatalogue()).filter((p) => {
    if (!memeJeu(p, e) || vus.has(p.id)) return false;
    vus.add(p.id); return true;
  });
  return { e, proches };
}
function decrireRom(e, titre) {
  // le nom de l'en-tête qui ressemble le plus au titre du jeu (certains jeux mettent autre chose)
  const t = normaliser(titre);
  const nom = [e.nomMonde, e.nomJp].find((n) => t && normaliser(n).includes(t.slice(0, 6))) || e.nomMonde || e.nomJp;
  const morceaux = [];
  if (e.regions.length) morceaux.push('version ' + e.regions.join(' / '));
  if (e.revision) morceaux.push('révision ' + Number(e.revision));
  return nom + (morceaux.length ? ' (' + morceaux.join(', ') + ')' : '');
}

// Version d'une traduction du site d'après l'empreinte de la ROM traduite (crc_sortie = derniere_version.crc32)
async function versionParEmpreinte(octets) {
  try {
    const cat = await chargerCatalogue();
    const v = versionPropre(octets);
    const p = cat.find((x) => x.patch.crc_sortie === v.crc || (v.sans && x.patch.crc_sortie === v.crcSans));
    return p?.version || '';
  } catch { return ''; }
}

async function patcher(p, source) {
  const r = await fetch('../' + p.patch.fichier + (p.revision ? '?r=' + p.revision : ''), { cache: 'no-cache' });
  if (!r.ok) throw new Error('patch introuvable sur le site (connexion internet ?)');
  const brut = new Uint8Array(await r.arrayBuffer());
  const out = p.patch.format === 'recette' ? await Recette.appliquer(source, brut) : p.patch.format === 'ips' ? appliquerIPS(source, brut) : appliquerBPS(source, brut);
  if (p.patch.crc_sortie && crc32(out) !== p.patch.crc_sortie) throw new Error('la vérification après le patch a échoué');
  return out;
}
// La sauvegarde d'une traduction suit la ROM d'origine (comme l'émulateur PC) : elle reste
// la même quand la traduction change de version, et c'est celle du jeu d'origine.
async function jouerTraduction(p, source, nomOrigine = '') {
  try {
    message('Téléchargement de la traduction « ' + p.titre + ' »…');
    const fr = await patcher(p, source);
    await lancer(fr, nomSortie(p), p.titre + ' (FR)', { pid: p.id, rev: p.revision || 0, origine: source, version: p.version || '', nomSauve: nomOrigine || p.rom_attendue || '' });
  } catch (e) {
    message('Impossible d\'appliquer la traduction : ' + e.message, 'erreur');
  }
}
function libelleTrad(p) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'bouton bouton-or';
  b.textContent = '▶ Jouer en français : ' + p.titre;
  const sm = document.createElement('small');
  sm.textContent = [p.sous_titre, p.statut, p.version ? 'version ' + p.version : '', p.date_maj ? 'du ' + p.date_maj : '']
    .filter(Boolean).join(' · ');
  b.append(sm);
  return b;
}

// Dernière ROM gardée sur l'appareil (OPFS) pour la relancer d'un geste
async function dossierAppli() {
  const racine = await navigator.storage.getDirectory();
  return racine.getDirectoryHandle('playertime-emu', { create: true });
}
async function ecrireFichier(d, nom, octets) {
  const f = await (await d.getFileHandle(nom, { create: true })).createWritable();
  await f.write(octets); await f.close();
}
async function memoriserRom(octets, nom, titre, trad) {
  try {
    const d = await dossierAppli();
    await ecrireFichier(d, 'derniere.rom', octets);
    // pour une traduction, on garde aussi la ROM d'origine : si la traduction est mise à jour
    // sur le site, l'émulateur refait le patch tout seul au prochain lancement
    if (trad?.origine) await ecrireFichier(d, 'origine.rom', trad.origine);
    localStorage.setItem('pt-emu-derniere', nom);
    localStorage.setItem('pt-emu-derniere-info', JSON.stringify({ titre: titre || '', pid: trad?.pid || '', rev: trad?.rev || 0, version: trad?.version || '', nomSauve: trad?.nomSauve || '' }));
  } catch { /* stockage indisponible : tant pis, on joue quand même */ }
}
async function relireRom() {
  try {
    const nom = localStorage.getItem('pt-emu-derniere');
    if (!nom) return null;
    let info = {};
    try { info = JSON.parse(localStorage.getItem('pt-emu-derniere-info') || '{}'); } catch { /* */ }
    const d = await dossierAppli();
    const f = await (await d.getFileHandle('derniere.rom')).getFile();
    return { octets: new Uint8Array(await f.arrayBuffer()), nom, info, dossier: d };
  } catch { return null; }
}
// Reprendre la dernière partie ; si c'est une traduction mise à jour depuis, on la repatche
async function reprendre(derniere) {
  const { info } = derniere;
  if (info.pid) {
    const p = (await chargerCatalogue()).find((x) => x.id === info.pid);
    if (p && (p.revision || 0) !== info.rev) {
      try {
        const f = await (await derniere.dossier.getFileHandle('origine.rom')).getFile();
        const origine = new Uint8Array(await f.arrayBuffer());
        message('Nouvelle version de la traduction : mise à jour…');
        const fr = await patcher(p, origine);
        await lancer(fr, nomSortie(p), p.titre + ' (FR)', { pid: p.id, rev: p.revision || 0, origine, version: p.version || '', nomSauve: info.nomSauve || p.rom_attendue || '' });
        bulle('Traduction mise à jour ✔');
        return;
      } catch { /* pas possible maintenant : on joue l'ancienne version */ }
    }
  }
  lancer(derniere.octets, derniere.nom, info.titre || '', (info.version || info.nomSauve) ? { version: info.version || '', nomSauve: info.nomSauve || '' } : null);
}

// ------------------------------------------------------------------ lancement
let partie = null;
let romCourante = null;

async function lancer(octets, nom, titre, trad, estDisque = false) {
  message('');
  // Un seul BlastEm par page : pour changer de jeu, on recharge la page.
  if (partie && estDisque) {
    message('Pour changer de jeu, passe par le menu ☰ → Changer de jeu.', 'erreur');
    return;
  }
  if (partie) {
    await memoriserRom(octets, nom, titre, trad);
    sessionStorage.setItem('pt-emu-relancer', '1');
    location.reload();
    return;
  }
  romCourante = { octets, nom, titre, version: trad?.version || '', espace: espace(trad?.nomSauve || nom) };
  // sauvegardes faites avant la 2.5.0 au nom de la traduction : reprises sous le nom de la ROM d'origine
  if (trad?.nomSauve && !estDisque) await reprendreAnciennesSauvegardes(espace(nom), romCourante.espace);
  if (!estDisque && !romCourante.version) {
    // ROM chargée directement (déjà traduite) : on la reconnaît par son CRC32
    const v = await versionParEmpreinte(octets);
    if (v) { romCourante.version = v; trad = { ...(trad || {}), version: v }; }
  }
  if (!estDisque) memoriserRom(octets, nom, titre, trad); // un disque est trop gros pour être gardé
  $('#accueil').hidden = true;
  $('#jeu').hidden = false;
  document.title = (titre || nomPropre(nom)) + ' – Émulateur Player Time';
  pleinEcran(true);
  const cons = estDisque ? null : (consoleDe(nom, octets) || (R.coeurMD === 'picodrive' ? 'md' : null));
  if (cons) return lancerRetro(cons, octets, nom, titre);
  montrerManette('md-blastem');
  try {
    const wasmUrl = await chargerCoeur();
    partie = await new BlastemSDK()
      .config({
        region: R.region,
        shader: R.shader,
        scanlines: R.scan,
        renderFilter: R.lisse ? 'smooth' : 'pixelated',
        border: 'hidden',
        wasmUrl,
        // notre enveloppe du cœur : sauvegarde de la cartouche sans le message « Saved SRAM »
        jsUrl: new URL('blastem/blastem-pt.js', location.href).href,
      })
      .assets({ rom: octets })
      .storage({ namespace: romCourante.espace })
      .on('error', ({ detail }) => bulle('Erreur : ' + (detail?.message || detail)))
      .mount($('#ecran'))
      .start();
    appliquerClavier();
    garderEcranAllume();
    bulle(titre || nomPropre(nom));
  } catch (e) {
    console.error(e);
    $('#jeu').hidden = true;
    $('#accueil').hidden = false;
    message('Impossible de lancer le jeu : ' + e.message, 'erreur');
  }
}

// Les autres consoles (et la Mega Drive avec PicoDrive) : retro/retro.js
async function lancerRetro(cons, octets, nom, titre, enLigne = null, disque = null) {
  montrerManette(CONSOLES[cons].manette);
  const info = { ...CONSOLES[cons], coeur: coeurDe(cons, octets) }; // Flash Time : Genesis Plus GX
  try {
    // Game Boy Camera (et Flash Time, la caméra Game Gear Player Time) : la caméra du téléphone, seulement si le joueur dit oui
    const flashTime = cons === 'gg' && estFlashTime(octets);
    const estCamera = !enLigne && (((cons === 'gb' || cons === 'gbc') && octets[0x147] === 0xFC) || flashTime);
    let camera = null;
    if (estCamera) camera = await demanderCamera(flashTime);
    message('');
    const p = new PartieRetro();
    $('#ecran').replaceChildren(Object.assign(document.createElement('p'), { className: 'chargement-coeur', textContent: 'Chargement du cœur ' + COEURS[info.coeur].nom + '…' }));
    await p.demarrer({
      console: cons, octets, nom, ecran: $('#ecran'), espace: (romCourante?.nom === nom && romCourante.espace) || espace(nom), reglages: enLigne?.reglages || R,
      camera: !!camera, sansSauvegarde: !!enLigne,
      fichiers: disque?.fichiers, principal: disque?.principal, bios: disque?.bios,
      imprimante: !enLigne && (cons === 'gb' || cons === 'gbc'),
      progres: (r, t) => { const e = $('#ecran .chargement-coeur'); if (e) e.textContent = `Chargement du cœur ${COEURS[info.coeur].nom}… ${(r / 1048576).toFixed(1)}${t ? ' / ' + (t / 1048576).toFixed(1) : ''} Mo`; },
    });
    p.camera = camera;
    p.surImpression = (px, lignes) => recevoirTicket(px, lignes);
    partie = p;
    $('#ecran canvas').tabIndex = 0;
    document.body.classList.toggle('jeu-camera', !!camera);
    document.body.classList.add('jeu-retro');
    garderEcranAllume();
    bulle((titre || nomPropre(nom)) + ' · ' + info.nom);
    return p;
  } catch (e) {
    console.error(e);
    $('#jeu').hidden = true;
    $('#accueil').hidden = false;
    message('Impossible de lancer le jeu : ' + e.message, 'erreur');
  }
}

// ------------------------------------------------------------------ jeu en ligne (retro/en_ligne.js)
let liaison = null, pilote = null, minuteurAttente = 0;
const rappelsEnLigne = {
  attente(oui) {
    if (!oui) { clearTimeout(minuteurAttente); minuteurAttente = 0; return; }
    minuteurAttente ||= setTimeout(() => bulle('En attente de l\'autre joueur…'), 1200);
  },
  desynchro() { bulle('Attention : les deux consoles ne montrent plus la même chose.'); },
};
function finEnLigne(texte) {
  if (partie) partie.pilote = null;
  pilote?.detruire(); pilote = null;
  liaison?.fermer(); liaison = null;
  document.body.classList.remove('en-ligne');
  if (partie?.pausedBy.has('en-ligne')) partie.resume('en-ligne');
  if (texte) bulle(texte);
}
function etatEnLigne(texte) { $('#en-ligne-etat').textContent = texte; }
// L'hôte : la partie tourne déjà sur son téléphone
async function hebergerEnLigne() {
  if (!partie?.estRetro) return;
  if (partie.console === 'mcd') { $('#menu-info').textContent = 'Pas de jeu en ligne pour le Mega CD (le disque est trop gros à envoyer).'; return; }
  if (liaison) { $('#dialogue-en-ligne').showModal(); return; }
  const code = nouveauCode();
  $('#en-ligne-code').textContent = code;
  $('#en-ligne-hote').hidden = false;
  etatEnLigne('Connexion…');
  fermerMenu();
  partie.pause('en-ligne');
  $('#dialogue-en-ligne').showModal();
  liaison = new Liaison();
  liaison.surFin = () => finEnLigne('L\'autre joueur est parti : tu continues seul.');
  try {
    await liaison.heberger(code, () => {
      etatEnLigne('Ton ami arrive : envoi du jeu…');
      liaison.surMessage = (m) => {
        if (m?.t !== 'pret') return;
        pilote = new PiloteRollback(partie, liaison, 0, rappelsEnLigne);
        partie.pilote = pilote;
        liaison.envoyer({ t: 'go' });
        document.body.classList.add('en-ligne');
        $('#dialogue-en-ligne').close();
        partie.resume('en-ligne');
        bulle('Partie en ligne : tu es le joueur 1');
      };
      const etat = partie.etat();
      liaison.envoyer({
        t: 'debut', console: partie.console, nom: romCourante.nom, titre: romCourante.titre || '',
        rom: romCourante.octets, etat, reglages: { region: R.region, six: R.six },
      });
    });
    etatEnLigne('Donne ce code à ton ami, ou envoie-lui le lien. Il n\'a pas besoin du jeu.');
  } catch (e) {
    etatEnLigne(e.message);
    liaison?.fermer(); liaison = null;
  }
}
// L'invité : il reçoit le jeu et l'état de l'hôte
async function rejoindreEnLigne(code) {
  code = codePropre(code);
  if (code.length !== 6) { message('Le code de partie a 6 lettres ou chiffres (ex. K7M-Q2P).', 'erreur'); return; }
  message('Connexion à la partie ' + code.slice(0, 3) + '-' + code.slice(3) + '…');
  liaison = new Liaison();
  try {
    const debut = new Promise((ok) => { liaison.surMessage = (m) => { if (m?.t === 'debut') ok(m); }; });
    liaison.surFin = () => finEnLigne('L\'hôte est parti : la partie en ligne est finie.');
    await liaison.rejoindre(code);
    message('Réception du jeu…');
    const m = await debut;
    const rom = new Uint8Array(m.rom);
    romCourante = { octets: rom, nom: m.nom, titre: m.titre, version: '' };
    $('#accueil').hidden = true;
    $('#jeu').hidden = false;
    pleinEcran(true);
    const p = await lancerRetro(m.console, rom, m.nom, m.titre, { reglages: { ...R, ...m.reglages } });
    if (!p) throw new Error('le jeu n\'a pas pu démarrer');
    p.pause('en-ligne');
    if (!p.chargerEtat(new Uint8Array(m.etat))) throw new Error('état de la partie illisible');
    pilote = new PiloteRollback(p, liaison, 1, { ...rappelsEnLigne, message: (x) => {
      if (x?.t === 'go') { document.body.classList.add('en-ligne'); p.resume('en-ligne'); bulle('Partie en ligne : tu es le joueur 2'); }
    } });
    p.pilote = pilote;
    liaison.envoyer({ t: 'pret' });
  } catch (e) {
    liaison?.fermer(); liaison = null;
    $('#jeu').hidden = true; $('#accueil').hidden = false;
    message('Partie en ligne impossible : ' + e.message, 'erreur');
  }
}
function brancherEnLigne() {
  $('#en-ligne-copier').addEventListener('click', async () => {
    const lien = lienInvitation($('#en-ligne-code').textContent);
    try { await navigator.clipboard.writeText(lien); etatEnLigne('Lien copié ! Colle-le à ton ami (Messenger, Discord, SMS…).'); }
    catch { etatEnLigne(lien); }
  });
  $('#en-ligne-partager').hidden = !navigator.share;
  $('#en-ligne-partager').addEventListener('click', () => {
    const code = $('#en-ligne-code').textContent;
    navigator.share?.({ title: 'Partie Player Time', text: 'Viens jouer avec moi ! Code : ' + code, url: lienInvitation(code) }).catch(() => {});
  });
  $('#en-ligne-annuler').addEventListener('click', () => { $('#dialogue-en-ligne').close(); if (!pilote) finEnLigne(''); });
  $('#btn-rejoindre').addEventListener('click', () => rejoindreEnLigne($('#code-rejoindre').value));
  $('#code-rejoindre').addEventListener('keydown', (e) => { if (e.key === 'Enter') rejoindreEnLigne(e.target.value); });
  const invite = new URLSearchParams(location.search).get('rejoindre');
  if (invite) {
    $('#code-rejoindre').value = codePropre(invite).replace(/^(...)(...)$/, '$1-$2');
    $('#bloc-rejoindre').open = true;
    $('#bloc-rejoindre').classList.add('invite');
    $('#btn-rejoindre').textContent = '▶ Rejoindre la partie de mon ami';
  }
}

// Les nouvelles manettes reprennent la forme d'une manette déjà dessinée :
// boutons droits (comme la PC Engine) ou penchés (comme la Game Boy)
const STYLE_MANETTE = { nes: 'pce', ngp: 'pce', ws: 'pce', a26: 'pce', lynx: 'pce', gba: 'gb' };
// Manette tactile : les boutons et leurs noms suivent la console
function montrerManette(type) {
  const et = ETIQUETTES[type] || null;
  document.body.dataset.manette = type;               // placement gardé par console
  document.body.dataset.style = STYLE_MANETTE[type] || type; // forme de la manette (CSS)
  document.body.classList.toggle('epaules', ['snes', 'gba', 'lynx'].includes(type));
  for (const b of document.querySelectorAll('#manette [data-k]')) {
    b.dataset.nom ??= b.textContent;
    b.textContent = et?.[b.dataset.k] || b.dataset.nom;
    b.classList.toggle('cache', !!et?.cacher?.includes(b.dataset.k));
  }
  // Super Nintendo : 6 boutons et Select toujours là ; Game Boy / PC Engine : Select toujours là
  document.body.classList.toggle('six-force', type === 'snes');
  document.body.classList.toggle('mode-force', ['gb', 'pce', 'snes', 'nes', 'gba', 'a26'].includes(type));
  appliquerDisposition(); // chaque console a sa disposition (celle de sa vraie manette, ou celle choisie)
}

// Caméra du téléphone pour la Game Boy Camera et Flash Time : on demande d'abord (une fois, réponse gardée, la même pour les deux)
function demanderCamera(flashTime = false) {
  $('#cam-titre').textContent = flashTime ? '📷 Flash Time (caméra Game Gear)' : '📷 Game Boy Camera';
  $('#cam-comme').textContent = flashTime ? 'comme une caméra branchée sur la Game Gear' : 'comme la vraie caméra de la Game Boy';
  return new Promise((ok) => {
    if (!navigator.mediaDevices?.getUserMedia) { bulle('Pas de caméra disponible ici : l\'objectif sera « couvert ».'); ok(null); return; }
    const d = $('#dialogue-camera');
    const ouvrir = async (face) => {
      d.close();
      R.camOk = true; R.camFace = face; ecrireReglages();
      const c = new Camera();
      if (R.camObjectif?.id && R.camObjectif.face === face) c.choix = R.camObjectif;
      try { await c.ouvrir(face); ok(c); }
      catch (e) { bulle('Caméra refusée ou absente : l\'objectif sera « couvert ».'); ok(null); }
    };
    if (R.camOk) { ouvrir(R.camFace); return; }
    $('#cam-avant').onclick = () => ouvrir('user');
    $('#cam-arriere').onclick = () => ouvrir('environment');
    $('#cam-non').onclick = () => { d.close(); ok(null); };
    d.showModal();
  });
}

let patchDemande = null; // emulateur/?patch=ristar : le joueur vient de la page d'une traduction

async function depuisFichiers(fichiers) {
  try {
    fichiers = [...fichiers];
    message('Lecture de ' + fichiers.map((f) => f.name).join(', ') + '…');
    // les fichiers choisis, ou le contenu du .zip
    let entrees = fichiers.map((f) => ({ nom: f.name, taille: f.size, lire: async () => new Uint8Array(await f.arrayBuffer()) }));
    if (entrees.length === 1 && /\.zip$/i.test(entrees[0].nom)) {
      const contenu = await listerZip(await entrees[0].lire());
      if (contenu.some((e) => /\.(cue|iso|chd)$/i.test(e.nom))) {
        entrees = contenu.map((e) => ({ nom: e.nom, taille: e.taille, lire: e.extraire }));
      }
    }
    // ROM du kit Phantasy Star II – Aventures textuelles (japonaises ou ROM menu) ?
    if (!entrees.some((e) => /\.(cue|iso|chd)$/i.test(e.nom)) && entrees.every((e) => e.taille < 0x300000)) {
      const lues = await Promise.all(entrees.map((e) => e.lire()));
      const duKit = await Promise.all(lues.map(estFichierDuKit));
      if (duKit.some(Boolean)) {
        message('');
        $('#kit-psta').hidden = false;
        $('#kit-psta').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        await kitAjouterFichiers(entrees.map((e, i) => ({ name: e.nom, arrayBuffer: async () => lues[i].buffer.slice(lues[i].byteOffset, lues[i].byteOffset + lues[i].byteLength) })));
        return;
      }
    }
    // Mega CD ?
    const disque = await preparerDisque(entrees);
    if (disque) return await lancerDisque(disque);
    if (entrees.length > 1) throw new Error('Choisis un seul jeu à la fois (pour un disque Mega CD : le .cue et ses .bin).');
    const fichier = fichiers[0];
    const brut = new Uint8Array(await fichier.arrayBuffer());
    if (ressembleAPisteCD(brut)) {
      throw new Error('Ce .bin est une piste de disque Mega CD : choisis le .cue avec tous ses .bin en même temps (ou un .zip qui les contient).');
    }
    const { octets, nom } = await preparerRom(brut, fichier.name);
    message('Recherche d\'une traduction…');
    const { res, dejaFr } = await traductionsPour(octets);
    message('');
    if (patchDemande) {
      const bon = res.find((t) => t.p.id === patchDemande.id);
      if (bon) return jouerTraduction(bon.p, bon.source, nom);
      if (dejaFr?.id === patchDemande.id) return lancer(octets, nom, patchDemande.titre + ' (FR)', { nomSauve: dejaFr.rom_attendue || '' });
      const e = lireEntete(octets);
      return message('Ce n\'est pas la bonne ROM pour « ' + patchDemande.titre + ' » : il faut ' +
        (patchDemande.rom_attendue || 'la ROM officielle') + ' (CRC32 ' + patchDemande.patch.crc_source + ').' +
        (e ? ' Ta ROM : ' + decrireRom(e, patchDemande.titre) + '.' : ''), 'erreur');
    }
    if (!res.length && !dejaFr) {
      // pas la bonne ROM… mais peut-être le bon jeu dans une autre version
      const { e, proches } = await versionsProches(octets);
      if (e && proches.length) return autreVersion(octets, nom, e, proches);
    }
    if (!res.length) return lancer(octets, nom, dejaFr ? dejaFr.titre + ' (FR)' : '', dejaFr?.rom_attendue ? { nomSauve: dejaFr.rom_attendue } : null);
    // une ou plusieurs traductions pour ce jeu : on laisse choisir
    const liste = $('#choix-liste');
    liste.replaceChildren(...res.map(({ p, source }) => {
      const b = libelleTrad(p);
      b.addEventListener('click', () => jouerTraduction(p, source, nom));
      return b;
    }));
    $('#choix-titre').textContent = res.length > 1
      ? 'Ce jeu a ' + res.length + ' versions françaises sur le site !'
      : 'Ce jeu existe en français sur le site !';
    $('#btn-origine').onclick = () => { $('#choix').hidden = true; lancer(octets, nom, ''); };
    $('#choix').hidden = false;
    $('#choix').scrollIntoView({ behavior: 'smooth', block: 'center' });
  } catch (e) {
    message(e.message, 'erreur');
  }
}

// Le bon jeu, mais pas la version que demande la traduction
function autreVersion(octets, nom, e, proches) {
  const liste = $('#autre-liste');
  liste.replaceChildren(...proches.map((p) => {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = '../jeu/' + encodeURIComponent(p.id) + '/';
    a.textContent = p.titre + (p.sous_titre ? ' – ' + p.sous_titre : '');
    li.append(a, document.createElement('br'),
      'Version attendue : ' + (p.rom_attendue || 'voir la page du jeu'));
    return li;
  }));
  $('#autre-ta-rom').textContent = 'Ta ROM : ' + decrireRom(e, proches[0].titre) + '.';
  $('#btn-autre-jouer').onclick = () => { $('#autre-version').hidden = true; lancer(octets, nom, ''); };
  $('#autre-version').hidden = false;
  $('#autre-version').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

// Notre BIOS Mega CD (le même pour l'Europe, les USA et le Japon)
async function biosPlayerTime() {
  const rep = await fetch('bios_playertime/bios_mega_cd_playertime.bin');
  if (!rep.ok) throw new Error('BIOS Mega CD Player Time introuvable (' + rep.status + ').');
  const o = new Uint8Array(await rep.arrayBuffer());
  return { eu: o, us: o, jp: o };
}
async function lancerDisque(disque) {
  let bios;
  if (R.biosMCD === 'origine') {
    bios = await lireBios();
    if (!Object.keys(bios).length) {
      $('#reglages').open = true;
      $('#bloc-bios').scrollIntoView({ behavior: 'smooth', block: 'center' });
      throw new Error('Tu as choisi le BIOS d\'origine de Sega : ajoute-le d\'abord (Réglages → BIOS Mega CD), ou reprends le BIOS Player Time.');
    }
  } else {
    bios = await biosPlayerTime();
  }
  const taille = disque.fichiers.reduce((t, f) => t + f.octets.length, 0);
  message('Démarrage du Mega CD (' + (taille / 1048576).toFixed(0) + ' Mo)…');
  const titre = nomPropre(disque.titre);
  if (partie) { message('Pour changer de jeu, passe par le menu ☰ → Changer de jeu.', 'erreur'); return; }
  // Le Mega CD passe par PicoDrive (son lecteur CD vient de Genesis Plus GX, comme l'émulateur PC) :
  // le BIOS est rangé sous les noms que le cœur cherche, un par région.
  const parRegion = { bios_CD_E: bios.eu, bios_CD_U: bios.us, bios_CD_J: bios.jp };
  const unBios = bios.eu || bios.us || bios.jp;
  const fichiersBios = {};
  for (const [nom, o] of Object.entries(parRegion)) fichiersBios[nom + '.bin'] = o || unBios;
  romCourante = { octets: new Uint8Array(0), nom: titre + '.cd', titre, version: '' };
  $('#accueil').hidden = true;
  $('#jeu').hidden = false;
  document.title = titre + ' – Émulateur Player Time';
  pleinEcran(true);
  const premier = disque.fichiers[disque.fichiers.length > 1 ? 1 : 0].octets.subarray(0, 0x200);
  return lancerRetro('mcd', premier, titre + '.cd', titre, null, { fichiers: disque.fichiers, principal: disque.principal, bios: fichiersBios });
}

async function depuisAdresse(url, titre) {
  try {
    message('Téléchargement du jeu…');
    const rep = await fetch(url);
    if (!rep.ok) throw new Error('jeu introuvable (' + rep.status + ')');
    const nom = decodeURIComponent(new URL(url, location.href).pathname.split('/').pop() || 'jeu.bin');
    const { octets, nom: n } = await preparerRom(new Uint8Array(await rep.arrayBuffer()), nom);
    await lancer(octets, n, titre);
  } catch (e) {
    message('Impossible de charger le jeu : ' + e.message, 'erreur');
  }
}

// ------------------------------------------------------------------ touches du clavier (ordinateur)
// Chaque commande de la manette peut être mise sur la touche de son choix. Le kit BlastEm se
// charge de traduire : la touche choisie arrive à BlastEm comme sa touche d'origine.
const ORDRE_CLAVIER = ['up', 'down', 'left', 'right', 'a', 'b', 'c', 'start', 'x', 'y', 'z', 'mode'];
const NOMS_COMMANDES = { up: 'Haut', down: 'Bas', left: 'Gauche', right: 'Droite', a: 'A', b: 'B', c: 'C', start: 'Start', x: 'X', y: 'Y', z: 'Z', mode: 'Mode' };
const NOMS_TOUCHES = {
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Enter: 'Entrée', NumpadEnter: 'Entrée (pavé)',
  Space: 'Espace', ShiftLeft: 'Maj gauche', ShiftRight: 'Maj droite', ControlLeft: 'Ctrl gauche', ControlRight: 'Ctrl droite',
  AltLeft: 'Alt', AltRight: 'Alt Gr', Backspace: 'Retour arrière', Tab: 'Tab',
};
// Le navigateur repère une touche par sa position (codes d'un clavier anglais QWERTY) : on
// demande la lettre vraiment imprimée dessus quand c'est possible (Chrome, Edge), pour l'AZERTY.
let lettresClavier = null;
async function chargerLettresClavier() {
  try { lettresClavier = await navigator.keyboard?.getLayoutMap?.(); } catch { /* */ }
}
function nomTouche(code) {
  if (NOMS_TOUCHES[code]) return NOMS_TOUCHES[code];
  const lettre = lettresClavier?.get(code);
  if (lettre && lettre.trim()) return lettre.length === 1 ? lettre.toUpperCase() : lettre;
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^Numpad\d$/.test(code)) return code.slice(6) + ' (pavé)';
  return code;
}
// Touches par défaut, pensées pour un clavier français AZERTY : A B C sur A Z E, X Y Z sur Q S D
// (positions KeyQ KeyW KeyE et KeyA KeyS KeyD), flèches, Entrée pour Start, F pour Mode.
const CLAVIER_DEFAUT = { a: 'KeyQ', b: 'KeyW', c: 'KeyE', x: 'KeyA', y: 'KeyS', z: 'KeyD' };
const toucheParDefaut = (id) => CLAVIER_DEFAUT[id] || TOUCHES[id].code;
const toucheDe = (id) => R.clavier?.[id] || toucheParDefaut(id);
function appliquerClavier() {
  try { partie?.setControls?.({ keys: Object.fromEntries(ORDRE_CLAVIER.map((id) => [id, toucheDe(id)])) }); } catch { /* */ }
}
let commandeEnAttente = null;
function afficherClavier() {
  const zone = $('#liste-clavier');
  zone.replaceChildren(...ORDRE_CLAVIER.map((id) => {
    const l = document.createElement('label');
    const nom = document.createElement('span'); nom.textContent = NOMS_COMMANDES[id];
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'touche-clavier'; b.dataset.commande = id;
    b.textContent = commandeEnAttente === id ? 'Appuie sur une touche…' : nomTouche(toucheDe(id));
    b.classList.toggle('attente', commandeEnAttente === id);
    b.addEventListener('click', () => { commandeEnAttente = id; afficherClavier(); b.focus(); });
    l.append(nom, b);
    return l;
  }));
}
function brancherClavier() {
  afficherClavier();
  chargerLettresClavier().then(afficherClavier);
  // on écoute avant tout le monde pour capter la touche choisie
  addEventListener('keydown', (e) => {
    if (!commandeEnAttente || !e.isTrusted) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.code === 'Escape') { commandeEnAttente = null; afficherClavier(); return; }
    const id = commandeEnAttente;
    R.clavier = { ...(R.clavier || {}) };
    // une touche ne sert qu'à une commande : si elle était prise, l'autre commande reprend sa touche d'origine
    for (const autre of ORDRE_CLAVIER) if (autre !== id && toucheDe(autre) === e.code) delete R.clavier[autre];
    if (e.code === toucheParDefaut(id)) delete R.clavier[id]; else R.clavier[id] = e.code;
    commandeEnAttente = null;
    ecrireReglages(); afficherClavier(); appliquerClavier();
  }, true);
  $('#clavier-defaut').addEventListener('click', () => {
    R.clavier = {}; commandeEnAttente = null;
    ecrireReglages(); afficherClavier(); appliquerClavier();
  });
}

// ------------------------------------------------------------------ jeux gratuits
// « Mes jeux » : les jeux Player Time du site (data/projets.json, format "jeu").
// « Jeux d'autres créateurs » : emulateur/jeux-gratuits.json, rempli à la main, uniquement avec
// des jeux dont l'auteur autorise la diffusion (fichier hébergé sur le site, avec son accord).
function choisirOnglet(nom) {
  for (const b of document.querySelectorAll('.onglet')) b.classList.toggle('actif', b.dataset.onglet === nom);
  $('#onglet-jouer').hidden = nom !== 'jouer';
  $('#onglet-gratuits').hidden = nom !== 'gratuits';
  if (nom === 'gratuits') afficherJeuxGratuits();
}
function carteJeu({ titre, infos, image, fichier, page, lienPage }) {
  const c = document.createElement('div');
  c.className = 'carte';
  const img = document.createElement('img');
  img.alt = ''; img.loading = 'lazy';
  if (image) img.src = image; else img.style.visibility = 'hidden';
  img.onerror = () => (img.style.visibility = 'hidden');
  const droite = document.createElement('div');
  const h = document.createElement('h3'); h.textContent = titre;
  const i = document.createElement('p'); i.className = 'infos'; i.textContent = infos;
  const actions = document.createElement('div'); actions.className = 'actions';
  const jouer = document.createElement('button');
  jouer.type = 'button'; jouer.className = 'bouton bouton-or'; jouer.textContent = '▶ Jouer';
  jouer.addEventListener('click', () => { choisirOnglet('jouer'); depuisAdresse(fichier, titre); });
  actions.append(jouer);
  if (page) {
    const a = document.createElement('a');
    a.className = 'petit-lien'; a.href = page; a.textContent = lienPage || 'Page du jeu';
    if (/^https?:/.test(page)) { a.target = '_blank'; a.rel = 'noopener'; }
    actions.append(a);
  }
  droite.append(h, i, actions);
  c.append(img, droite);
  return c;
}
let jeuxAffiches = false;
async function afficherJeuxGratuits() {
  if (jeuxAffiches) return;
  jeuxAffiches = true;
  // mes jeux, depuis la liste du site
  let mes = [];
  try {
    const d = await (await fetch('../data/projets.json', { cache: 'no-cache' })).json();
    mes = (d.projets || [])
      .filter((p) => p.patch?.format === 'jeu' && !p.patch.externe && /mega ?drive|genesis/i.test(p.plateforme || ''))
      .sort((a, b) => (a.ordre ?? 99) - (b.ordre ?? 99));
  } catch { /* hors ligne */ }
  const liste = $('#liste-mes-jeux');
  liste.replaceChildren(...mes.map((p) => {
    const images = Array.isArray(p.images) ? p.images : [];
    return carteJeu({
      titre: p.titre,
      infos: ['par Player Time', p.sous_titre, p.version || p.statut].filter(Boolean).join(' · '),
      image: images[0]?.src ? '../' + images[0].src : '',
      fichier: '../' + p.patch.fichier + (p.revision ? '?r=' + p.revision : ''),
      page: '../jeu/' + encodeURIComponent(p.id) + '/',
    });
  }));
  if (!mes.length) liste.innerHTML = '<p class="aide">Liste indisponible (pas de connexion ?).</p>';
  // jeux d'autres créateurs
  try {
    const d = await (await fetch('jeux-gratuits.json', { cache: 'no-cache' })).json();
    const autres = (d.jeux || []).filter((j) => j.titre && j.fichier);
    if (autres.length) {
      $('#liste-autres').replaceChildren(...autres.map((j) => carteJeu({
        titre: j.titre,
        infos: ['par ' + (j.auteur || '?'), j.sous_titre, j.licence].filter(Boolean).join(' · '),
        image: j.image ? '../' + j.image : '',
        fichier: '../' + j.fichier,
        page: j.page, lienPage: 'Site de l\'auteur',
      })));
      $('#section-autres').hidden = false;
    }
  } catch { /* pas de liste */ }
}

// ------------------------------------------------------------------ manette tactile
const TOUCHES = Object.fromEntries(BLASTEM_CONTROLS.map((c) => [c.id, c]));
const CODES_CLAVIER = { Enter: 13, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 };
const enfonce = new Set();

function envoyerTouche(id, bas) {
  Diag.touche(id, bas);
  if (partie?.estRetro) { partie.toucher(id, bas); return; }
  const c = TOUCHES[id];
  const canvas = $('#ecran canvas');
  if (!c || !canvas) return;
  // Même méthode que le SDK pour rejouer une touche : un vrai KeyboardEvent que SDL lit.
  const ev = new KeyboardEvent(bas ? 'keydown' : 'keyup', { code: c.code, key: c.key, bubbles: true, cancelable: true });
  const kc = CODES_CLAVIER[c.code] ?? c.key.toUpperCase().charCodeAt(0);
  Object.defineProperty(ev, 'keyCode', { get: () => kc });
  Object.defineProperty(ev, 'which', { get: () => kc });
  canvas.dispatchEvent(ev);
}

function directionsCroix(x, y) {
  const r = $('#croix').getBoundingClientRect();
  const dx = x - (r.left + r.width / 2), dy = y - (r.top + r.height / 2);
  const rayon = r.width / 2;
  if (Math.hypot(dx, dy) < rayon * 0.18) return [];
  // 8 directions : secteurs de 45°, diagonales comprises
  const a = (Math.atan2(dy, dx) * 180) / Math.PI; // 0 = droite, 90 = bas
  const out = [];
  if (a > -67.5 && a < 67.5) out.push('right');
  if (a > 112.5 || a < -112.5) out.push('left');
  if (a > 22.5 && a < 157.5) out.push('down');
  if (a < -22.5 && a > -157.5) out.push('up');
  return out;
}

const doigts = new Map(); // pointerId -> {x, y, surCroix}
function touchesSousDoigt({ x, y, surCroix }) {
  if (surCroix) return directionsCroix(x, y);
  const el = document.elementFromPoint(x, y);
  const b = el?.closest?.('[data-k]');
  return b ? [b.dataset.k] : [];
}
// Une touche reste enfoncée au moins 4 images affichées. Sur téléphone, l'émulation avance par
// à-coups : avec une durée en millisecondes, l'appui et le relâché pouvaient arriver ensemble,
// entre deux lectures de la manette, et le jeu ne voyait rien. Compter les images du navigateur
// garantit que la boucle de l'émulateur a tourné plusieurs fois entre les deux.
const IMAGES_MINI = 4;
let image = 0;
const appuiImage = new Map(); // touche -> numéro d'image de l'appui
const relachesEnAttente = new Set();
function boucleImages() {
  image++;
  for (const k of relachesEnAttente) {
    if (image - (appuiImage.get(k) || 0) >= IMAGES_MINI) { relachesEnAttente.delete(k); envoyerTouche(k, false); }
  }
  Diag.image();
  requestAnimationFrame(boucleImages);
}
requestAnimationFrame(boucleImages);
function appuyer(k) {
  if (relachesEnAttente.delete(k)) return; // ré-appui avant la fin : la touche n'a jamais été relâchée
  appuiImage.set(k, image);
  envoyerTouche(k, true);
}
function relacher(k) {
  if (image - (appuiImage.get(k) || 0) >= IMAGES_MINI) envoyerTouche(k, false);
  else relachesEnAttente.add(k);
}
let boutonsManette = null;
function recalculer() {
  const voulu = new Set();
  for (const d of doigts.values()) for (const k of touchesSousDoigt(d)) voulu.add(k);
  let change = false, nouveau = false;
  for (const k of enfonce) if (!voulu.has(k)) { enfonce.delete(k); relacher(k); change = true; }
  for (const k of voulu) if (!enfonce.has(k)) { enfonce.add(k); appuyer(k); nouveau = change = true; }
  if (!change) return; // le doigt a bougé sans changer de touche : rien à faire
  if (nouveau && R.vibre && navigator.vibrate) navigator.vibrate(10);
  const croix = $('#croix');
  for (const dir of ['up', 'down', 'left', 'right']) croix.classList.toggle(dir, enfonce.has(dir));
  boutonsManette ??= [...document.querySelectorAll('#manette [data-k]')];
  for (const b of boutonsManette) b.classList.toggle('appui', enfonce.has(b.dataset.k));
}
function brancherManette() {
  const zone = $('#manette');
  // Pas de setPointerCapture : sur un vrai téléphone, le navigateur garde déjà le doigt sur
  // l'élément touché (et ses mouvements remontent jusqu'ici). Le reprendre envoyait un
  // « lostpointercapture » qui relâchait la touche aussitôt : rien n'arrivait au jeu.
  const debut = (e) => {
    if (document.body.classList.contains('placement')) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const surCroix = !!e.target.closest('#croix');
    if (!surCroix && !e.target.closest('[data-k]')) return;
    e.preventDefault();
    doigts.set(e.pointerId, { x: e.clientX, y: e.clientY, surCroix });
    recalculer();
  };
  const bouge = (e) => {
    const d = doigts.get(e.pointerId);
    if (!d) return;
    e.preventDefault();
    d.x = e.clientX; d.y = e.clientY;
    recalculer();
  };
  const fin = (e) => {
    if (!doigts.delete(e.pointerId)) return;
    recalculer();
  };
  zone.addEventListener('pointerdown', debut);
  zone.addEventListener('pointermove', bouge);
  zone.addEventListener('pointerup', fin);
  zone.addEventListener('pointercancel', fin);
  // le doigt qui sort de l'écran ou part ailleurs : on relâche (pointerup peut ne pas arriver ici)
  addEventListener('pointerup', fin);
  addEventListener('pointercancel', fin);
  // aucun geste du navigateur (zoom, défilement, menu de sélection) sur la manette
  for (const t of ['touchstart', 'touchmove', 'touchend']) {
    zone.addEventListener(t, (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
  }
  zone.addEventListener('contextmenu', (e) => e.preventDefault());
  // Un écran tactile détecté : on montre la manette même sur une tablette / PC tactile
  addEventListener('touchstart', () => document.body.classList.add('tactile'), { once: true, passive: true });
}
function relacherTout() {
  doigts.clear();
  recalculer();
}

// ------------------------------------------------------------------ test des touches
// Panneau affiché par-dessus le jeu (menu ☰ → Test des touches, ou Réglages) :
// - les 12 commandes s'allument quand la page les envoie à l'émulateur ;
// - la durée de chaque appui, en millisecondes et en images ;
// - la vitesse de l'émulateur (images/s annoncées par BlastEm) et de l'écran du téléphone.
// Si une touche s'allume ici mais que le jeu ne réagit pas, le souci est du côté de l'émulateur.
const Diag = (() => {
  const ORDRE = ['up', 'down', 'left', 'right', 'a', 'b', 'c', 'start', 'x', 'y', 'z', 'mode'];
  const NOMS = { up: '↑', down: '↓', left: '←', right: '→', start: 'ST', mode: 'MD' };
  let cases = null, journal = null, ligne = null;
  const debut = new Map();
  let images = 0, t0 = performance.now(), hz = 0, pire = 0, dernier = performance.now();
  function monter() {
    const p = $('#diag');
    p.querySelector('.diag-touches').replaceChildren(...ORDRE.map((k) => {
      const c = document.createElement('span'); c.dataset.d = k; c.textContent = NOMS[k] || k.toUpperCase(); return c;
    }));
    cases = Object.fromEntries([...p.querySelectorAll('.diag-touches span')].map((c) => [c.dataset.d, c]));
    journal = p.querySelector('.diag-journal');
    ligne = p.querySelector('.diag-ligne');
  }
  function touche(k, bas) {
    if (!R.diag) return;
    if (!cases) monter();
    cases[k]?.classList.toggle('on', bas);
    const maintenant = performance.now();
    if (bas) { debut.set(k, { t: maintenant, i: image }); return; }
    const d = debut.get(k);
    if (!d) return;
    const li = document.createElement('li');
    li.textContent = `${NOMS[k] || k.toUpperCase()} : ${Math.round(maintenant - d.t)} ms, ${image - d.i} images`;
    journal.prepend(li);
    while (journal.children.length > 5) journal.lastChild.remove();
  }
  function image_() {
    const maintenant = performance.now();
    pire = Math.max(pire, maintenant - dernier);
    dernier = maintenant;
    images++;
    if (maintenant - t0 < 1000) return;
    hz = Math.round((images * 1000) / (maintenant - t0));
    if (R.diag && partie) {
      if (!cases) monter();
      const fps = (document.title.match(/([\d.]+)\s*fps/) || [])[1];
      ligne.textContent = `v${VERSION_APPLI} · jeu ${fps ? Math.round(fps) + ' im/s' : '…'} · écran ${hz} Hz · pire pause ${Math.round(pire)} ms`;
    }
    images = 0; t0 = maintenant; pire = 0;
  }
  return { touche, image: image_ };
})();

// ------------------------------------------------------------------ placer les touches
// Chaque bloc (croix, boutons A B C / X Y Z, START, MODE) peut être glissé au doigt.
// Position gardée en fraction de la zone de la manette, à part pour le portrait et le paysage.
// Boutons en biais seulement pour les manettes qui les ont en biais (Mega Drive, Game Boy)
const EN_BIAIS = ['md', 'md-blastem', 'gb'];
const TRANSFORMS = { get boutons() { return EN_BIAIS.includes(document.body.dataset.style || 'md') ? ' rotate(-18deg)' : ''; } };
const orientation = () => (matchMedia('(orientation: landscape)').matches ? 'paysage' : 'portrait');
// Placement gardé à part pour chaque console (la Mega Drive garde ses anciennes clés portrait / paysage)
const cleDisp = () => {
  const m = document.body.dataset.manette || 'md';
  return (m === 'md' || m === 'md-blastem') ? orientation() : m + '-' + orientation();
};
function placer(el, pos) {
  if (pos) {
    el.style.left = (pos.x * 100) + '%';
    el.style.top = (pos.y * 100) + '%';
    el.style.right = 'auto';
    el.style.bottom = 'auto';
    el.style.transform = 'translate(-50%, -50%)' + (TRANSFORMS[el.dataset.place] || '');
  } else {
    for (const p of ['left', 'top', 'right', 'bottom', 'transform']) el.style[p] = '';
  }
}
function appliquerDisposition() {
  const d = (R.disp || {})[cleDisp()] || {};
  const t = (R.tailles || {})[cleDisp()] || {};
  for (const el of document.querySelectorAll('#manette [data-place]')) {
    placer(el, d[el.dataset.place]);
    el.style.scale = t[el.dataset.place] ? String(t[el.dataset.place] / 100) : ''; // taille de cette touche
  }
}
// nom lisible d'une touche dans l'écran de placement
const NOMS_PLACE = { croix: 'Croix', boutons: 'Boutons', start: 'START', mode: 'SELECT / MODE', l: 'L', r: 'R', camera: 'Changer de caméra', photos: 'Enregistrer mes photos' };
let placeChoisie = null;
function choisirPlace(el) {
  for (const x of document.querySelectorAll('#manette .choisi')) x.classList.remove('choisi');
  placeChoisie = el?.dataset.place || null;
  $('#p-une').hidden = !placeChoisie;
  if (!placeChoisie) return;
  el.classList.add('choisi');
  const nom = NOMS_PLACE[placeChoisie] || (el.textContent.trim().split(/\s+/).join(' ') || placeChoisie);
  $('#p-une-nom').textContent = (placeChoisie === 'mode' && el.textContent.trim()) ? el.textContent.trim() : nom;
  $('#p-taille-une').value = ((R.tailles || {})[cleDisp()] || {})[placeChoisie] || 100;
}
addEventListener('resize', appliquerDisposition);
matchMedia('(orientation: landscape)').addEventListener?.('change', appliquerDisposition);

function brancherPlacement() {
  const zone = $('#manette');
  let tenu = null; // { el, id, dx, dy }
  zone.addEventListener('pointerdown', (e) => {
    if (!document.body.classList.contains('placement')) return;
    const el = e.target.closest('[data-place]');
    if (!el) return;
    e.preventDefault(); e.stopPropagation();
    const r = el.getBoundingClientRect();
    choisirPlace(el);
    tenu = { el, id: el.dataset.place, pid: e.pointerId, dx: e.clientX - (r.left + r.width / 2), dy: e.clientY - (r.top + r.height / 2) };
    el.classList.add('tenu');
  }, true);
  const bouge = (e) => {
    if (!tenu || e.pointerId !== tenu.pid) return;
    e.preventDefault();
    const z = zone.getBoundingClientRect();
    const x = Math.min(0.98, Math.max(0.02, (e.clientX - tenu.dx - z.left) / z.width));
    const y = Math.min(0.98, Math.max(0.02, (e.clientY - tenu.dy - z.top) / z.height));
    tenu.pos = { x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 };
    placer(tenu.el, tenu.pos);
  };
  const lache = (e) => {
    if (!tenu || e.pointerId !== tenu.pid) return;
    tenu.el.classList.remove('tenu');
    if (tenu.pos) {
      const o = cleDisp();
      R.disp = R.disp || {};
      R.disp[o] = { ...(R.disp[o] || {}), [tenu.id]: tenu.pos };
      ecrireReglages();
    }
    tenu = null;
  };
  addEventListener('pointermove', bouge, { passive: false });
  addEventListener('pointerup', lache);
  addEventListener('pointercancel', lache);

  $('#p-taille').addEventListener('input', (e) => {
    R.taille = Number(e.target.value); $('#r-taille').value = R.taille;
    ecrireReglages(); appliquerReglagesVisuels();
  });
  $('#p-taille-une').addEventListener('input', (e) => {
    if (!placeChoisie) return;
    const o = cleDisp(), v = Number(e.target.value);
    R.tailles = R.tailles || {};
    R.tailles[o] = { ...(R.tailles[o] || {}), [placeChoisie]: v === 100 ? undefined : v };
    ecrireReglages(); appliquerDisposition();
  });
  $('#p-bouger').addEventListener('click', () => $('#placement').classList.toggle('bas'));
  $('#p-reset').addEventListener('click', () => {
    if (R.disp) delete R.disp[cleDisp()];
    if (R.tailles) delete R.tailles[cleDisp()];
    choisirPlace(null);
    ecrireReglages(); appliquerDisposition();
    bulle('Disposition d\'origine de la console (' + orientation() + ')');
  });
  $('#p-ok').addEventListener('click', () => {
    choisirPlace(null);
    document.body.classList.remove('placement');
    $('#placement').hidden = true;
    partie?.resume(OWNER);
    bulle('Placement enregistré');
  });
}
function ouvrirPlacement() {
  relacherTout();
  partie?.pause(OWNER); // déjà en pause par le menu : le jeu reste figé pendant le placement
  $('#p-taille').value = R.taille;
  choisirPlace(null);
  document.body.classList.add('placement');
  $('#placement').hidden = false;
}

// ------------------------------------------------------------------ menu pause
function ouvrirMenu() {
  if (!partie) return;
  relacherTout();
  partie.pause(OWNER);
  $('#menu-titre').textContent = romCourante ? (romCourante.titre || nomPropre(romCourante.nom)) : 'Pause';
  const version = romCourante?.version || '';
  $('#menu-version').textContent = version ? 'Version ' + version : '';
  $('#menu-version').hidden = !version;
  majInfoSlot();
  $('#menu').showModal();
}
function fermerMenu() {
  $('#menu').close();
}
function majInfoSlot() {
  try {
    const s = partie.states.get(Number($('#slot').value));
    $('#menu-info').textContent = s.savedAt
      ? 'État sauvé le ' + s.savedAt.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })
      : 'Emplacement vide';
  } catch { $('#menu-info').textContent = ''; }
}
async function action(nom) {
  const slot = Number($('#slot').value);
  if (pilote && ['sauver', 'charger', 'reset'].includes(nom)) { $('#menu-info').textContent = 'Pas pendant une partie en ligne.'; return; }
  try {
    switch (nom) {
      case 'menu': ouvrirMenu(); break;
      case 'reprendre': fermerMenu(); break;
      case 'sauver':
        $('#menu-info').textContent = 'Sauvegarde…';
        await partie.states.save(slot);
        fermerMenu(); bulle('État sauvé (emplacement ' + (slot + 1) + ')');
        break;
      case 'charger':
        if (await partie.states.load(slot)) { fermerMenu(); bulle('État chargé (emplacement ' + (slot + 1) + ')'); }
        else $('#menu-info').textContent = 'Rien dans cet emplacement.';
        break;
      case 'reset': fermerMenu(); await partie.restart(); bulle('Reset'); break;
      case 'plein': fermerMenu(); pleinEcran(!document.fullscreenElement); break;
      case 'placer': ouvrirPlacement(); $('#menu').close(); break;
      case 'installer': {
        const astuce = await installer();
        if (astuce) $('#menu-info').textContent = astuce; else fermerMenu();
        break;
      }
      case 'camera':
        if (partie?.camera) {
          const o = await partie.camera.suivant(); // objectif suivant (caméra éteinte : gardé pour le viseur)
          R.camFace = o.face; R.camObjectif = o.id ? { id: o.id, face: o.face, zoom: o.zoom || 0, nom: o.nom } : null;
          ecrireReglages();
          fermerMenu(); bulle(o.nom);
        }
        break;
      case 'en-ligne':
        await hebergerEnLigne();
        break;
      case 'photos':
        await montrerPhotosGB();
        break;
      case 'test':
        R.diag = !R.diag; ecrireReglages(); appliquerReglagesVisuels();
        $('#r-diag').checked = R.diag;
        fermerMenu(); bulle(R.diag ? 'Test des touches affiché' : 'Test des touches masqué');
        break;
      case 'changer':
        globalThis.ptForcerSauvegarde = true;
        await partie.flushSaves?.();
        partie.camera?.fermer();
        location.href = location.pathname; // retour à l'accueil (page neuve)
        break;
    }
  } catch (e) {
    $('#menu-info').textContent = e.message;
  }
}

// Game Boy Camera : les photos de l'album en vraies images (PNG), à garder sur le téléphone.
// Album à $11B2 (30 cases : numéro de la photo, $FF = vide), photo n°i à $2000 + i*$1000 :
// 16×14 tuiles Game Boy de 2 bits (128×112 pixels). Comme l'export de l'émulateur PC.
async function photosGB() {
  if (partie?.console === 'gg') return photosFlashTime();
  const o = partie?.sramActuelle?.();
  if (!o || o.length < 0x20000) return [];
  const album = o.subarray(0x11B2, 0x11B2 + 30);
  const liste = [...album].map((n, i) => [n, i]).filter(([n]) => n !== 0xFF).sort((a, b) => a[0] - b[0]);
  const gris = [255, 170, 85, 0];
  const photos = [];
  for (const [n, i] of liste) {
    const d = o.subarray(0x2000 + i * 0x1000, 0x2000 + i * 0x1000 + 0xE00);
    const petit = new ImageData(128, 112);
    for (let t = 0; t < 16 * 14; t++) {
      const tx = t % 16, ty = Math.floor(t / 16);
      for (let l = 0; l < 8; l++) {
        const lo = d[t * 16 + l * 2], hi = d[t * 16 + l * 2 + 1];
        for (let b = 0; b < 8; b++) {
          const v = gris[((lo >> (7 - b)) & 1) | (((hi >> (7 - b)) & 1) << 1)];
          const k = ((ty * 8 + l) * 128 + tx * 8 + b) * 4;
          petit.data[k] = petit.data[k + 1] = petit.data[k + 2] = v; petit.data[k + 3] = 255;
        }
      }
    }
    const c1 = document.createElement('canvas'); c1.width = 128; c1.height = 112;
    c1.getContext('2d').putImageData(petit, 0, 0);
    const c = document.createElement('canvas'); c.width = 512; c.height = 448; // ×4, pixels nets
    const x = c.getContext('2d'); x.imageSmoothingEnabled = false; x.drawImage(c1, 0, 0, 512, 448);
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/png'));
    photos.push({ numero: n + 1, blob, nom: `Game Boy Camera - photo ${String(n + 1).padStart(2, '0')}.png` });
  }
  return photos;
}
// Flash Time (Game Gear) : 30 pages de 16 Ko dans la sauvegarde (512 Ko), « FT » en $3E00 = photo gardée.
// Chaque page : 360 tuiles mode 4 ($0000), table des noms 20 x 18 ($2D00), 2 palettes Game Gear ($3000).
// 160 x 144 pixels agrandis en 960 x 720 (4:3, la forme de l'écran). Comme l'export de l'émulateur PC.
async function photosFlashTime() {
  const o = partie?.sramActuelle?.();
  if (!o || o.length < 30 * 0x4000) return [];
  const photos = [];
  for (let i = 0; i < 30; i++) {
    const g = o.subarray(i * 0x4000, (i + 1) * 0x4000);
    if (g[0x3E00] !== 0x46 || g[0x3E01] !== 0x54) continue; // « FT »
    const pal = [];
    for (let a = 0x3000; a < 0x3040; a += 2) pal.push([(g[a] & 15) * 17, (g[a] >> 4) * 17, (g[a + 1] & 15) * 17]);
    const petit = new ImageData(160, 144);
    for (let y = 0; y < 144; y++) {
      for (let x = 0; x < 20; x++) {
        const m = 0x2D00 + ((y >> 3) * 20 + x) * 2;
        const t = (g[m] | ((g[m + 1] & 1) << 8)) * 32 + (y & 7) * 4, p = g[m + 1] & 8 ? 16 : 0;
        for (let b = 7; b >= 0; b--) {
          let v = 0;
          for (let k = 0; k < 4; k++) v |= ((g[t + k] >> b) & 1) << k;
          const c = pal[p + v], d = (y * 160 + x * 8 + 7 - b) * 4;
          petit.data[d] = c[0]; petit.data[d + 1] = c[1]; petit.data[d + 2] = c[2]; petit.data[d + 3] = 255;
        }
      }
    }
    const c1 = document.createElement('canvas'); c1.width = 160; c1.height = 144;
    c1.getContext('2d').putImageData(petit, 0, 0);
    const c = document.createElement('canvas'); c.width = 960; c.height = 720;
    const x = c.getContext('2d'); x.imageSmoothingEnabled = false; x.drawImage(c1, 0, 0, 960, 720);
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/png'));
    photos.push({ numero: i + 1, blob, nom: `Flash Time - photo ${String(i + 1).padStart(2, '0')}.png` });
  }
  return photos;
}
// Bouton de l'écran de jeu : enregistre sur le téléphone les photos pas encore enregistrées
// ------------------------------------------------------------------ imprimante Game Boy
// Le jeu imprime (Game Boy Camera, Pokémon, Zelda DX…) : le ticket sort de l'imprimante à l'écran,
// sur le papier choisi, avec l'animation et le bruit, puis on l'enregistre ou on le partage.
let ticket = null, arretBruit = null, numTicket = 0;
function recevoirTicket(px, lignes) {
  ticket = { px, lignes, n: ++numTicket };
  if (!PAPIERS[R.papier]) R.papier = 'blanc';
  const d = $('#dialogue-imprimante');
  if (!d.open) { partie?.pause('imprimante'); d.showModal(); }
  montrerTicket(true); // le papier sort toujours avec son bruit, comme la vraie imprimante
}
function montrerTicket(anime) {
  if (!ticket) return;
  const toile = dessinerTicket(ticket.px, ticket.lignes, R.papier, 3);
  toile.className = 'ticket';
  const zone = $('#ticket-papier');
  zone.replaceChildren(toile);
  arretBruit?.(); arretBruit = null;
  for (const b of document.querySelectorAll('#ticket-couleurs button')) b.classList.toggle('choisi', b.dataset.papier === R.papier);
  if (anime && toile.animate) {
    const duree = Math.min(6, Math.max(1.4, ticket.lignes / 36));
    toile.animate([{ transform: 'translateY(-100%)' }, { transform: 'translateY(0)' }],
      { duration: duree * 1000, easing: `steps(${Math.max(8, Math.round(duree * 9))}, end)` });
    arretBruit = bruitImprimante(partie?.son?.ctx, duree);
  }
}
function nomTicket() {
  const t = romCourante ? nomPropre(romCourante.nom).replace(/\s*\(.*$/, '') : 'Game Boy';
  return `${t} - impression ${ticket.n}.png`;
}
function brancherImprimante() {
  const d = $('#dialogue-imprimante');
  $('#ticket-couleurs').replaceChildren(...Object.entries(PAPIERS).map(([k, p]) => {
    const b = document.createElement('button');
    b.type = 'button'; b.dataset.papier = k; b.title = p.nom; b.textContent = p.nom;
    b.style.setProperty('--papier', p.fond);
    b.onclick = () => { R.papier = k; ecrireReglages(); montrerTicket(false); };
    return b;
  }));
  $('#ticket-enregistrer').onclick = () => {
    $('#ticket-papier canvas')?.toBlob((blob) => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = nomTicket(); a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      bulle('Impression enregistrée dans Téléchargements');
    }, 'image/png');
  };
  $('#ticket-partager').hidden = !navigator.share;
  $('#ticket-partager').onclick = () => {
    $('#ticket-papier canvas')?.toBlob((blob) => {
      const f = new File([blob], nomTicket(), { type: 'image/png' });
      navigator.share({ files: [f], title: 'Impression Game Boy' }).catch(() => {});
    }, 'image/png');
  };
  $('#ticket-fermer').onclick = () => d.close();
  d.addEventListener('close', () => { arretBruit?.(); arretBruit = null; partie?.resume('imprimante'); });
}

async function enregistrerNouvellesPhotos() {
  await partie?.flushSaves?.();
  const photos = await photosGB();
  let deja = [];
  try { deja = JSON.parse(localStorage.getItem('pt-emu-photos-gardees') || '[]'); } catch { /* */ }
  const nouvelles = [];
  for (const p of photos) {
    const h = crc32(new Uint8Array(await p.blob.arrayBuffer()));
    if (!deja.includes(h)) nouvelles.push({ ...p, h });
  }
  if (!nouvelles.length) {
    bulle(photos.length ? 'Toutes tes photos sont déjà enregistrées' : partie?.console === 'gg'
      ? 'Pas encore de photo : prends-en une (bouton 1), puis GARDER LA PHOTO' : 'Pas encore de photo : prends-en une, puis A pour la garder dans le jeu');
    return;
  }
  for (const p of nouvelles) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(p.blob);
    a.download = p.nom.replace('.png', ' - ' + p.h.slice(0, 4) + '.png');
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    await new Promise((r) => setTimeout(r, 400));
  }
  localStorage.setItem('pt-emu-photos-gardees', JSON.stringify([...deja, ...nouvelles.map((p) => p.h)].slice(-200)));
  bulle(nouvelles.length > 1 ? nouvelles.length + ' photos enregistrées dans Téléchargements' : 'Photo enregistrée dans Téléchargements');
}
async function montrerPhotosGB() {
  await partie?.flushSaves?.();
  const photos = await photosGB();
  const ft = partie?.console === 'gg';
  $('#photos-titre').textContent = ft ? '🖼 Mes photos Flash Time' : '🖼 Mes photos Game Boy Camera';
  $('#photos-vide-texte').textContent = ft ? 'L\'album est vide : prends une photo dans le jeu (bouton 1), puis choisis GARDER LA PHOTO.'
    : 'L\'album est vide : prends une photo dans le jeu (SHOOT), puis enregistre-la avec A.';
  const grille = $('#photos-grille');
  for (const im of grille.querySelectorAll('img')) URL.revokeObjectURL(im.src);
  grille.replaceChildren(...photos.map((p) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(p.blob); a.download = p.nom; a.title = p.nom;
    const im = document.createElement('img'); im.src = a.href; im.alt = 'Photo ' + p.numero;
    a.append(im);
    return a;
  }));
  $('#photos-vide').hidden = photos.length > 0;
  $('#photos-tout').hidden = !photos.length;
  // Enregistrer : téléchargement direct (dossier Téléchargements, visible dans la Galerie)
  $('#photos-tout').onclick = async () => {
    for (const a of grille.querySelectorAll('a')) { a.click(); await new Promise((r) => setTimeout(r, 400)); }
    bulle(photos.length > 1 ? photos.length + ' photos enregistrées dans Téléchargements' : 'Photo enregistrée dans Téléchargements');
  };
  // Partager : Messenger, Discord… (bouton à part)
  const fichiers = photos.map((p) => new File([p.blob], p.nom, { type: 'image/png' }));
  $('#photos-partager').hidden = !photos.length || !navigator.canShare?.({ files: fichiers });
  $('#photos-partager').onclick = () => navigator.share({ files: fichiers, title: ft ? 'Mes photos Flash Time' : 'Mes photos Game Boy Camera' }).catch(() => {});
  $('#photos-sav').onclick = () => exporterPhotosGB();
  fermerMenu();
  partie.pause('photos');
  $('#dialogue-photos').showModal();
}

// Game Boy Camera : la sauvegarde de la cartouche (photos comprises) téléchargée en .sav,
// à ouvrir dans l'émulateur PC ou un outil d'export de photos
async function exporterPhotosGB() {
  await partie?.flushSaves?.();
  const o = partie?.sramActuelle?.();
  if (!o) { $('#menu-info').textContent = 'Pas de sauvegarde dans ce jeu.'; return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([o], { type: 'application/octet-stream' }));
  a.download = (romCourante ? nomPropre(romCourante.nom) : 'game-boy-camera') + '.sav';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  bulle('Sauvegarde de la cartouche téléchargée (.sav)');
}

// ------------------------------------------------------------------ confort téléphone
// Plein écran voulu : si le navigateur en sort (autre appli, téléphone tourné), on y revient
// au premier toucher (le navigateur exige un geste de la personne pour repasser en plein écran).
let veutPleinEcran = false;
let retourArme = false;
function revenirPleinEcran() {
  retourArme = false;
  removeEventListener('pointerup', revenirPleinEcran, true);
  removeEventListener('touchend', revenirPleinEcran, true);
  if (!veutPleinEcran || document.fullscreenElement || $('#jeu').hidden) return;
  try { document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })?.catch(() => {}); } catch { /* */ }
}
function armerPleinEcran() {
  if (retourArme || !veutPleinEcran || document.fullscreenElement || $('#jeu').hidden) return;
  if (!document.documentElement.requestFullscreen) return;
  retourArme = true;
  addEventListener('pointerup', revenirPleinEcran, true);
  addEventListener('touchend', revenirPleinEcran, true);
}
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) armerPleinEcran(); });
matchMedia('(orientation: landscape)').addEventListener?.('change', () => setTimeout(armerPleinEcran, 300));
function pleinEcran(oui) {
  veutPleinEcran = oui;
  try {
    if (oui && !document.fullscreenElement) {
      const p = document.documentElement.requestFullscreen?.({ navigationUI: 'hide' });
      // pas de verrou de sens : l'affichage suit le téléphone, debout comme couché
      p?.then(() => { try { screen.orientation?.unlock?.(); } catch { /* */ } }).catch(() => {});
    } else if (!oui && document.fullscreenElement) {
      document.exitFullscreen?.();
    }
  } catch { /* iPhone : pas de plein écran pour les pages, l'appli installée en tient lieu */ }
}
let verrou = null;
async function garderEcranAllume() {
  try { verrou = await navigator.wakeLock?.request('screen'); } catch { /* */ }
}
// Écran éteint, bouton carré, autre appli : le jeu se met en pause et le son se coupe.
// Il repart tout seul au retour (sauf si le menu ☰ était ouvert : il reste en pause).
const FOND = 'arriere-plan';
function mettreEnFond() {
  relacherTout();
  if (!partie) return;
  partie.pause(FOND); // sans effet si le menu tient déjà la pause
  partie.flushSaves?.();
  partie.camera?.fermer(); // on quitte le jeu : la caméra s'éteint (rallumée au retour)
}
// Page quittée (accueil, onglet fermé) : la caméra s'éteint tout de suite.
addEventListener('pagehide', () => partie?.camera?.fermer());
function revenir() {
  if (!partie || document.hidden) return;
  partie.resume(FOND); // sans effet si c'est le menu qui tient la pause
  partie.camera?.relancer();
  garderEcranAllume();
  armerPleinEcran();
}
document.addEventListener('visibilitychange', () => (document.hidden ? mettreEnFond() : revenir()));
// pour le diagnostic (console du navigateur) : ptEmu.partie.pausedBy
window.ptEmu = { get partie() { return partie; } };
addEventListener('pagehide', mettreEnFond);
document.addEventListener('freeze', mettreEnFond); // Chrome Android gèle la page en arrière-plan
addEventListener('blur', mettreEnFond);   // volet des notifications, appel entrant…
addEventListener('focus', revenir);

// « Ajouter à l'écran d'accueil » : l'émulateur devient une appli (icône, plein écran, hors ligne).
// Chrome / Edge / Samsung Internet sur Android ouvrent leur fenêtre d'installation ; ailleurs
// (iPhone, Firefox, navigateur Xiaomi…), le bouton explique où toucher. Caché une fois installé.
let invite = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); invite = e; });
addEventListener('appinstalled', () => { cacherInstallation(); bulle('Émulateur ajouté à l\'écran d\'accueil'); });
function astuceInstallation() {
  const ua = navigator.userAgent;
  if (/iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))
    return 'Sur iPhone et iPad : touche le bouton Partager (le carré avec une flèche vers le haut), puis « Sur l\'écran d\'accueil ».';
  if (/firefox/i.test(ua)) return 'Dans Firefox : menu ⋮ → « Installer » (ou « Ajouter à l\'écran d\'accueil »).';
  if (/miuibrowser|xiaomi/i.test(ua)) return 'Dans le navigateur Xiaomi : menu ☰ en bas → « Ajouter à l\'écran d\'accueil ». Avec Chrome, le bouton marche directement.';
  if (/samsungbrowser/i.test(ua)) return 'Dans Samsung Internet : menu ☰ en bas → « Ajouter la page à » → « Écran d\'accueil ».';
  if (/android/i.test(ua)) return 'Dans le menu ⋮ du navigateur (en haut à droite) → « Ajouter à l\'écran d\'accueil » ou « Installer l\'appli ».';
  return 'Dans le menu du navigateur → « Installer Émulateur Player Time » (ou l\'icône d\'installation dans la barre d\'adresse).';
}
// ouvre la fenêtre d'installation du navigateur ; rend l'explication à afficher quand il n'en a pas
async function installer() {
  if (invite) {
    const i = invite; invite = null;
    i.prompt();
    const choix = await Promise.race([i.userChoice, new Promise((ok) => setTimeout(() => ok(null), 30000))]);
    if (choix?.outcome === 'accepted') { cacherInstallation(); return ''; }
    if (choix?.outcome === 'dismissed') return '';
  }
  return astuceInstallation();
}
// déjà installé : à la place du bouton, une ligne qui le dit (sinon on croit qu'il manque)
function cacherInstallation() {
  $('#btn-installer').hidden = true;
  const a = $('#astuce-installer');
  a.textContent = '✔ L\'émulateur est installé sur ton téléphone : ouvre-le depuis son icône « Émulateur PT ».';
  a.hidden = false;
  $('#menu-installer').hidden = true;
}
function brancherInstallation() {
  // ouvert depuis l'icône : plein écran (notre manifeste), ou fenêtre d'appli selon le téléphone
  const installee = ['fullscreen', 'standalone', 'minimal-ui'].some((m) => matchMedia(`(display-mode: ${m})`).matches) || navigator.standalone;
  if (installee) cacherInstallation();
  $('#btn-installer').addEventListener('click', async () => {
    const astuce = await installer();
    const a = $('#astuce-installer');
    a.textContent = astuce;
    a.hidden = !astuce;
  });
}

// ------------------------------------------------------------------ démarrage de la page
async function demarrer() {
  for (const e of document.querySelectorAll('.version-appli')) e.textContent = `Version ${VERSION_APPLI} du ${DATE_APPLI}`;
  brancherReglages();
  brancherManette();
  brancherPlacement();
  brancherClavier();
  brancherKit();
  brancherEnLigne();
  brancherImprimante();
  $('#photos-fermer').addEventListener('click', () => $('#dialogue-photos').close());
  // bouton caméra sur la manette : pointerup (la manette bloque les « click » du tactile)
  // (pas en mode « placer les touches » : là, on les déplace)
  const enPlacement = () => document.body.classList.contains('placement');
  $('#b-camera').addEventListener('pointerup', (e) => { e.preventDefault(); if (!enPlacement()) action('camera'); });
  $('#b-photos').addEventListener('pointerup', (e) => { e.preventDefault(); if (!enPlacement()) enregistrerNouvellesPhotos(); });
  $('#dialogue-photos').addEventListener('close', () => partie?.resume('photos'));
  appliquerDisposition();
  brancherInstallation();

  if ('serviceWorker' in navigator) {
    // Nouvelle version publiée : dès qu'elle est prête, la page se recharge toute seule
    // (seulement depuis l'accueil, jamais pendant une partie).
    const avait = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (avait && !partie && !sessionStorage.getItem('pt-emu-maj')) {
        sessionStorage.setItem('pt-emu-maj', '1');
        location.reload();
      }
    });
    navigator.serviceWorker.register('sw.js').then((r) => r.update()).catch(() => {});
  }
  // On prépare le cœur tout de suite : le jeu démarrera sans attente.
  if (R.coeurMD === 'picodrive') {
    prechargerCoeur('picodrive', (r, t) => {
      $('#coeur-barre').style.width = (t ? Math.min(100, (r / t) * 100) : 50) + '%';
      $('#coeur-texte').textContent = `Téléchargement du cœur PicoDrive… ${(r / 1048576).toFixed(1)}${t ? ' / ' + (t / 1048576).toFixed(1) : ''} Mo`;
    }).then(() => {
      $('#coeur').classList.add('pret');
      $('#coeur-texte').textContent = 'Cœur PicoDrive prêt ✔ (les autres consoles se chargent à la demande)';
    }).catch((e) => { $('#coeur-texte').textContent = e.message; });
  }
  else chargerCoeur().catch(() => {});

  $('#fichier').addEventListener('change', (e) => {
    const f = [...e.target.files];
    e.target.value = '';
    if (f.length) depuisFichiers(f);
  });
  $('#fichier-bios').addEventListener('change', async (e) => {
    const f = [...e.target.files];
    e.target.value = '';
    if (f.length) { try { await ajouterBios(f); } catch (err) { message(err.message, 'erreur'); } }
  });
  afficherBios();
  const montrerOrigine = () => { $('#bios-origine').hidden = R.biosMCD !== 'origine'; };
  $('#r-bios-mcd').addEventListener('change', () => setTimeout(montrerOrigine));
  montrerOrigine();

  for (const b of document.querySelectorAll('.onglet')) b.addEventListener('click', () => choisirOnglet(b.dataset.onglet));
  if (new URLSearchParams(location.search).get('onglet') === 'gratuits') choisirOnglet('gratuits');
  for (const b of document.querySelectorAll('[data-action]')) {
    b.addEventListener('click', () => action(b.dataset.action));
  }
  $('#slot').addEventListener('change', majInfoSlot);
  $('#menu').addEventListener('close', () => { if (!document.body.classList.contains('placement')) partie?.resume(OWNER); });
  $('#menu').addEventListener('click', (e) => { if (e.target === $('#menu')) fermerMenu(); });

  // Clavier pour les cœurs libretro : la touche choisie dans les réglages -> la commande
  const commandeDe = (code) => ORDRE_CLAVIER.find((id) => toucheDe(id) === code);
  for (const t of ['keydown', 'keyup']) {
    addEventListener(t, (e) => {
      if (!partie?.estRetro || $('#menu').open || commandeEnAttente) return;
      const id = commandeDe(e.code);
      if (!id) return;
      e.preventDefault();
      if (e.repeat) return;
      envoyerTouche(id, t === 'keydown');
    });
  }
  // Touche Échap / bouton retour de la manette : menu (au clavier BlastEm garde ses touches)
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && partie && !$('#menu').open) { e.preventDefault(); e.stopImmediatePropagation(); ouvrirMenu(); }
  }, true);

  // Venu de la page d'une traduction : emulateur/?patch=ristar
  const idPatch = new URLSearchParams(location.search).get('patch');
  // la page de Phantasy Star II – Aventures textuelles ouvre le kit (emulateur/?patch=… ou ?kit=…)
  const idKit = new URLSearchParams(location.search).get('kit') || idPatch;
  if (idKit === KIT.id) {
    $('#kit-psta').hidden = false;
    kitAfficher().catch(() => {});
  } else if (idPatch) {
    const p = (await chargerCatalogue()).find((x) => x.id === idPatch);
    if (p) {
      patchDemande = p;
      $('#demande-patch-texte').textContent = 'Pour jouer à « ' + p.titre + ' » en français, choisis ta ROM officielle : '
        + (p.rom_attendue || 'le jeu d\'origine') + '. La traduction s\'applique toute seule.';
      $('#demande-patch').hidden = false;
      $('#btn-rom').firstChild.textContent = 'Choisir ma ROM de ' + p.titre + '…';
    }
  }
  chargerCatalogue(); // en avance, pour reconnaître les jeux sans attendre

  // Un jeu passé dans l'adresse : emulateur/?rom=../jeux/gem-assault.bin (même site uniquement)
  const param = new URLSearchParams(location.search).get('rom');
  const titreJeu = (new URLSearchParams(location.search).get('titre') || '').slice(0, 80);
  if (param) {
    try {
      const url = new URL(param, location.href);
      if (url.origin !== location.origin) throw new Error();
      const nom = decodeURIComponent(url.pathname.split('/').pop());
      $('#btn-url').textContent = '▶ Jouer à ' + (titreJeu || nomPropre(nom));
      $('#lancer-url').hidden = false;
      $('#btn-url').addEventListener('click', () => depuisAdresse(url.href, titreJeu));
    } catch { message('Adresse de jeu refusée (seuls les jeux de ce site).', 'erreur'); }
  }

  // Changement de jeu demandé avant le rechargement : un toucher pour relancer (le son l'exige)
  const derniere = await relireRom();
  if (sessionStorage.getItem('pt-emu-relancer') && derniere) {
    sessionStorage.removeItem('pt-emu-relancer');
    $('#accueil').hidden = true;
    $('#jeu').hidden = false;
    $('#toucher').hidden = false;
    $('#toucher').addEventListener('click', () => {
      $('#toucher').hidden = true;
      lancer(derniere.octets, derniere.nom, derniere.info.titre || '', derniere.info.version ? { version: derniere.info.version } : null);
    }, { once: true });
    return;
  }
  if (derniere) {
    $('#btn-reprendre').textContent = '▶ Reprendre : ' + (derniere.info.titre || nomPropre(derniere.nom));
    $('#reprendre').hidden = false;
    $('#btn-reprendre').addEventListener('click', () => reprendre(derniere));
  }
}

demarrer();
