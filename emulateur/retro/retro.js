// Émulateur web Player Time : les consoles en plus de BlastEm.
// Un cœur libretro compilé en WebAssembly (avec notre petit frontal pt_retro.c) par console :
//   Game Boy / Game Boy Color (+ Game Boy Camera) : Gambatte, avec la caméra du téléphone
//   Mega Drive, Master System, Game Gear, 32X, Mega CD : PicoDrive (léger, fait pour les petites machines)
//   PC Engine / TurboGrafx-16 : Beetle PCE Fast
//   Super Nintendo : Snes9x
// La page avance l'émulation image par image (pt_run), ce qui permet aussi de sauver l'état en
// mémoire à chaque image : c'est la base du jeu en ligne avec retour arrière (rollback).

export const CONSOLES = {
  gb:   { nom: 'Game Boy', coeur: 'gambatte', manette: 'gb' },
  gbc:  { nom: 'Game Boy Color', coeur: 'gambatte', manette: 'gb' },
  md:   { nom: 'Mega Drive', coeur: 'picodrive', manette: 'md' },
  sms:  { nom: 'Master System', coeur: 'picodrive', manette: 'sms' },
  gg:   { nom: 'Game Gear', coeur: 'picodrive', manette: 'gg' },
  '32x': { nom: '32X', coeur: 'picodrive', manette: 'md' },
  mcd:  { nom: 'Mega CD', coeur: 'picodrive', manette: 'md' },
  pce:  { nom: 'PC Engine', coeur: 'pce', manette: 'pce' },
  snes: { nom: 'Super Nintendo', coeur: 'snes9x', manette: 'snes' },
  nes:  { nom: 'NES', coeur: 'fceumm', manette: 'nes' },
  gba:  { nom: 'Game Boy Advance', coeur: 'mgba', manette: 'gba' },
  sg:   { nom: 'SG-1000', coeur: 'gpgx', manette: 'sms' }, // comme l'émulateur PC (PicoDrive affiche un écran noir)
  ngp:  { nom: 'Neo Geo Pocket', coeur: 'ngp', manette: 'ngp' },
  ngc:  { nom: 'Neo Geo Pocket Color', coeur: 'ngp', manette: 'ngp' },
  ws:   { nom: 'WonderSwan', coeur: 'wswan', manette: 'ws' },
  wsc:  { nom: 'WonderSwan Color', coeur: 'wswan', manette: 'ws' },
  a26:  { nom: 'Atari 2600', coeur: 'stella2014', manette: 'a26' },
  lynx: { nom: 'Lynx', coeur: 'handy', manette: 'lynx' },
};

export const COEURS = {
  gambatte:  { nom: 'Gambatte', licence: 'GPL v2' },
  picodrive: { nom: 'PicoDrive', licence: 'non commerciale (MAME)' },
  pce:       { nom: 'Beetle PCE Fast', licence: 'GPL v2' },
  snes9x:    { nom: 'Snes9x', licence: 'non commerciale' },
  fceumm:    { nom: 'FCEUmm', licence: 'GPL v2' },
  mgba:      { nom: 'mGBA', licence: 'MPL 2.0' },
  ngp:       { nom: 'Beetle NeoPop', licence: 'GPL v2' },
  wswan:     { nom: 'Beetle Cygne', licence: 'GPL v2' },
  stella2014: { nom: 'Stella 2014', licence: 'GPL v2' },
  handy:     { nom: 'Handy', licence: 'zlib' },
  gpgx:      { nom: 'Genesis Plus GX', licence: 'non commerciale' },
};

// FLASH TIME (Game Gear, Player Time) : cartouche caméra imaginaire, reconnue par « PTCAMERA » en $0040 de la ROM.
// Seul le cœur Genesis Plus GX de Player Time la connaît (core/cart_hw/ptcam.c), comme sur l'émulateur PC.
export function estFlashTime(octets) {
  if (!octets || octets.length < 0x8000) return false;
  for (let i = 0; i < 8; i++) if (octets[0x40 + i] !== 'PTCAMERA'.charCodeAt(i)) return false;
  return true;
}
// Cœur d'une console pour ce jeu (Flash Time : Genesis Plus GX à la place de PicoDrive)
export function coeurDe(console, octets) {
  return console === 'gg' && estFlashTime(octets) ? 'gpgx' : CONSOLES[console].coeur;
}

// Console d'après l'extension (et le contenu pour .bin)
export function consoleDe(nom, octets) {
  const ext = (nom.match(/\.([^.]+)$/) || [])[1]?.toLowerCase() || '';
  if (ext === 'gb') return (octets[0x143] & 0x80) ? 'gbc' : 'gb';
  if (ext === 'gbc' || ext === 'cgb') return 'gbc';
  if (ext === 'sms') return 'sms';
  if (ext === 'gg') return 'gg';
  if (ext === '32x') return '32x';
  if (ext === 'pce' || ext === 'sgx') return 'pce';
  if (['sfc', 'smc', 'swc', 'fig'].includes(ext)) return 'snes';
  if (ext === 'nes' || ext === 'fds' || ext === 'unf' || ext === 'unif') return 'nes';
  if (ext === 'gba') return 'gba';
  if (ext === 'sg' || ext === 'sc') return 'sg';
  if (ext === 'ngp') return 'ngp';
  if (ext === 'ngc') return 'ngc';
  if (ext === 'ws') return 'ws';
  if (ext === 'wsc') return 'wsc';
  if (ext === 'a26') return 'a26';
  if (ext === 'lnx' || ext === 'lyx') return 'lynx';
  return null;
}

// Options données aux cœurs (mêmes choix que l'émulateur PC quand il y en a)
function optionsDe(console, reglages, coeur = CONSOLES[console]?.coeur) {
  const o = {};
  if (console === 'gb' || console === 'gbc') {
    o.gambatte_gb_colorization = 'GBC'; // jeux noir et blanc colorés comme sur Game Boy Color
    o.gambatte_gb_internal_palette = 'GBC - Grayscale';
    o.gambatte_gbc_color_correction = 'GBC only';
  }
  if (coeur === 'picodrive') {
    o.picodrive_input1 = reglages.six ? '6 button pad' : '3 button pad';
    o.picodrive_input2 = reglages.six ? '6 button pad' : '3 button pad';
    o.picodrive_region = { eu: 'Europe', us: 'US', jp: 'Japan NTSC' }[reglages.region] || 'Auto';
    o.picodrive_sprlim = 'disabled';
    o.picodrive_audio_filter = 'disabled';
    o.picodrive_sound_rate = '44100';
    o.picodrive_renderer = 'accurate';
    o.picodrive_smstype = 'Auto';
    o.picodrive_ggghost = 'off';
  }
  if (console === 'snes') o.snes9x_overclock_superfx = '100%';
  return Object.entries(o).map(([k, v]) => k + '=' + v).join('\n');
}

// Bits libretro de la manette
const B = 0, Y = 1, SELECT = 2, START = 3, UP = 4, DOWN = 5, LEFT = 6, RIGHT = 7, A = 8, X = 9, L = 10, R = 11;
// Touches de la manette tactile (a b c x y z start mode + croix) -> bit libretro, par manette
const CARTES = {
  md:   { a: Y, b: B, c: A, x: L, y: X, z: R, start: START, mode: SELECT },
  sms:  { a: B, b: A, start: START },
  gg:   { a: B, b: A, start: START },
  gb:   { a: B, b: A, start: START, mode: SELECT },
  pce:  { a: B, b: A, start: START, mode: SELECT },
  snes: { a: Y, b: B, c: A, x: L, y: X, z: R, start: START, mode: SELECT },
  nes:  { a: B, b: A, start: START, mode: SELECT },
  gba:  { a: B, b: A, x: L, z: R, start: START, mode: SELECT },
  ngp:  { a: B, b: A, start: START },               // Beetle NeoPop : bouton A = B libretro, B = A, OPTION = START
  ws:   { a: B, b: A, start: START },               // WonderSwan : B à gauche, A à droite
  a26:  { b: B, start: START, mode: SELECT },       // Atari 2600 : bouton feu ; RESET et SELECT de la console
  lynx: { a: B, b: A, x: L, z: R, start: START },   // Lynx : OPTION 1 / 2 = L / R, PAUSE = START
};
const CROIX = { up: UP, down: DOWN, left: LEFT, right: RIGHT };
// Ce qui est écrit sur les boutons de la manette tactile
export const ETIQUETTES = {
  md:   null, // les boutons d'origine
  sms:  { a: '1', b: '2', start: 'PAUSE', cacher: ['c', 'x', 'y', 'z', 'mode'] },
  gg:   { a: '1', b: '2', start: 'START', cacher: ['c', 'x', 'y', 'z', 'mode'] },
  gb:   { a: 'B', b: 'A', start: 'START', mode: 'SELECT', cacher: ['c', 'x', 'y', 'z'] },
  pce:  { a: 'II', b: 'I', start: 'RUN', mode: 'SELECT', cacher: ['c', 'x', 'y', 'z'] },
  snes: { a: 'Y', b: 'B', c: 'A', x: 'L', y: 'X', z: 'R', start: 'START', mode: 'SELECT' },
  nes:  { a: 'B', b: 'A', start: 'START', mode: 'SELECT', cacher: ['c', 'x', 'y', 'z'] },
  gba:  { a: 'B', b: 'A', x: 'L', z: 'R', start: 'START', mode: 'SELECT', cacher: ['c', 'y'] },
  ngp:  { a: 'A', b: 'B', start: 'OPTION', cacher: ['c', 'x', 'y', 'z', 'mode'] },
  ws:   { a: 'B', b: 'A', start: 'START', cacher: ['c', 'x', 'y', 'z', 'mode'] },
  a26:  { b: 'FEU', start: 'RESET', mode: 'SELECT', cacher: ['a', 'c', 'x', 'y', 'z'] },
  lynx: { a: 'B', b: 'A', x: 'OPT 1', z: 'OPT 2', start: 'PAUSE', cacher: ['c', 'y', 'mode'] },
};

// ------------------------------------------------------------------ son : un petit lecteur en continu
const CODE_LECTEUR = `
class Lecteur extends AudioWorkletProcessor {
  constructor() {
    super();
    this.tampon = new Float32Array(48000 * 2); this.lu = 0; this.ecrit = 0; this.n = 0; this.compte = 0;
    this.port.onmessage = (e) => {
      const d = e.data; if (d === 'vider') { this.lu = this.ecrit = this.n = 0; return; }
      const t = this.tampon, cap = t.length;
      for (let i = 0; i < d.length; i++) {
        if (this.n >= cap) break;
        t[this.ecrit] = d[i]; this.ecrit = (this.ecrit + 1) % cap; this.n++;
      }
    };
  }
  process(_, sorties) {
    const g = sorties[0][0], dr = sorties[0][1] || g, t = this.tampon, cap = t.length;
    for (let i = 0; i < g.length; i++) {
      if (this.n >= 2) { g[i] = t[this.lu]; dr[i] = t[(this.lu + 1) % cap]; this.lu = (this.lu + 2) % cap; this.n -= 2; }
      else { g[i] = 0; dr[i] = 0; }
    }
    if (++this.compte % 8 === 0) this.port.postMessage(this.n / 2);
    return true;
  }
}
registerProcessor('pt-lecteur', Lecteur);`;

class Son {
  constructor() {
    this.ctx = null; this.noeud = null; this.niveau = 0; this.pos = 0; this.dernier = [0, 0];
  }
  async ouvrir() {
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    this.ctx = new AC({ latencyHint: 'interactive' });
    const url = URL.createObjectURL(new Blob([CODE_LECTEUR], { type: 'text/javascript' }));
    await this.ctx.audioWorklet.addModule(url);
    this.noeud = new AudioWorkletNode(this.ctx, 'pt-lecteur', { outputChannelCount: [2] });
    this.noeud.port.onmessage = (e) => { this.niveau = e.data; };
    this.noeud.connect(this.ctx.destination);
    // le son ne démarre qu'après un toucher : on réessaie à chaque geste
    const relancer = () => { if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {}); };
    addEventListener('pointerdown', relancer, { passive: true });
    addEventListener('keydown', relancer, { passive: true });
    relancer();
  }
  // échantillons 16 bits stéréo du cœur (fréquence f) -> fréquence de la carte son
  envoyer(s16, n, f) {
    if (!this.noeud || this.ctx.state !== 'running' || !n) return;
    const pas = f / this.ctx.sampleRate;
    const sortie = new Float32Array(Math.ceil(n / pas + 2) * 2);
    let k = 0, pos = this.pos;
    let [pg, pd] = this.dernier;
    while (pos < n) {
      const i = Math.floor(pos), fr = pos - i;
      const g0 = i > 0 ? s16[(i - 1) * 2] : pg, d0 = i > 0 ? s16[(i - 1) * 2 + 1] : pd;
      const g1 = s16[i * 2], d1 = s16[i * 2 + 1];
      sortie[k++] = (g0 + (g1 - g0) * fr) / 32768;
      sortie[k++] = (d0 + (d1 - d0) * fr) / 32768;
      pos += pas;
    }
    this.pos = pos - n;
    this.dernier = [s16[(n - 1) * 2], s16[(n - 1) * 2 + 1]];
    this.noeud.port.postMessage(sortie.subarray(0, k));
    this.niveau += k / 2;
  }
  vider() { this.noeud?.port.postMessage('vider'); this.niveau = 0; }
  // en secondes
  get retard() { return this.ctx ? this.niveau / this.ctx.sampleRate : 0; }
  pause() { this.ctx?.suspend().catch(() => {}); }
  reprendre() { this.ctx?.resume().catch(() => {}); }
}

// ------------------------------------------------------------------ fichiers gardés sur l'appareil (OPFS)
async function dossier(chemin) {
  let d = await navigator.storage.getDirectory();
  for (const p of chemin) d = await d.getDirectoryHandle(p, { create: true });
  return d;
}
async function lire(d, nom) {
  try { return new Uint8Array(await (await (await d.getFileHandle(nom)).getFile()).arrayBuffer()); } catch { return null; }
}
async function ecrire(d, nom, octets) {
  const f = await (await d.getFileHandle(nom, { create: true })).createWritable();
  await f.write(octets); await f.close();
}
async function dateDe(d, nom) {
  try { return new Date((await (await d.getFileHandle(nom)).getFile()).lastModified); } catch { return null; }
}

// ------------------------------------------------------------------ caméra du téléphone (Game Boy Camera)
export class Camera {
  constructor() {
    this.flux = null; this.video = null; this.face = 'user'; this.toile = null; this.veut = false;
    this.choix = null;      // objectif choisi : { id, face, zoom, nom } (null = avant ou arrière par défaut)
    this.zooms = {};        // zoom possible de chaque objectif déjà ouvert (grand-angle, ×2…)
    this.idOuvert = null;
  }
  // le jeu ne prend des photos que dans le viseur : la caméra n'est allumée que pendant ce temps
  // (le cœur la demande à la 1re prise de vue et la rend 2 s après la dernière), pour la batterie
  vouloir(oui) {
    this.veut = oui;
    if (!oui) { this.fermer(); return; }
    if (this.flux || this.ouverture) return;
    this.ouverture = this.ouvrir(this.face).catch((e) => console.warn('caméra', e)).finally(() => {
      this.ouverture = null;
      if (!this.veut) this.fermer();
    });
  }
  async ouvrir(face = this.face) {
    this.fermer();
    this.face = face;
    const c = this.choix, taille = { width: { ideal: 640 }, height: { ideal: 480 } };
    try {
      this.flux = await navigator.mediaDevices.getUserMedia({
        audio: false, video: c?.id ? { deviceId: { exact: c.id }, ...taille } : { facingMode: face, ...taille },
      });
    } catch (e) {
      if (!c?.id) throw e;
      this.choix = null; // objectif disparu (autre téléphone, autre navigateur) : avant / arrière par défaut
      this.flux = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: face, ...taille } });
    }
    const piste = this.flux.getVideoTracks()[0];
    this.idOuvert = piste?.getSettings?.().deviceId || null;
    const zoom = piste?.getCapabilities?.().zoom;
    if (this.idOuvert && zoom && zoom.max > zoom.min) this.zooms[this.idOuvert] = zoom;
    if (c?.zoom && zoom) await piste.applyConstraints({ advanced: [{ zoom: c.zoom }] }).catch(() => {});
    this.video = document.createElement('video');
    this.video.playsInline = true; this.video.muted = true;
    this.video.srcObject = this.flux;
    await this.video.play().catch(() => {});
    this.toile = new OffscreenCanvas(256, 224);
    this.ctx2d = this.toile.getContext('2d', { willReadFrequently: true });
  }
  // retour dans l'émulateur après une autre appli : Android coupe la caméra, on la rallume
  async relancer() {
    if (!this.veut) return;
    const piste = this.flux?.getVideoTracks()[0];
    if (piste && piste.readyState === 'live' && !piste.muted && this.video && !this.video.paused) return;
    try { await this.ouvrir(this.face); } catch (e) { console.warn('caméra', e); }
  }
  // les objectifs du téléphone : avant, arrière (et les autres objectifs arrière quand le navigateur
  // les montre à part), plus grand-angle / zoom ×2 quand le téléphone les regroupe en une caméra à zoom
  async objectifs() {
    let appareils = [];
    try { appareils = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput' && d.deviceId); } catch {}
    const liste = [], compte = { user: 0, environment: 0 };
    for (const d of appareils) {
      const nom = d.label || '';
      const face = /front|avant|user|facetime|selfie/i.test(nom) ? 'user'
        : /back|rear|arri|environment/i.test(nom) ? 'environment'
        : (appareils.length === 1 ? 'user' : (compte.user ? 'environment' : 'user'));
      compte[face]++;
      liste.push({ id: d.deviceId, face, zoom: 0, rang: compte[face] });
    }
    const tout = [];
    for (const o of liste) {
      const base = o.face === 'user' ? 'Caméra avant' : 'Caméra arrière';
      o.nom = compte[o.face] > 1 ? `${base} ${o.rang}` : base;
      const z = this.zooms[o.id];
      if (z && z.min < 1) tout.push({ ...o, zoom: z.min, nom: o.nom + ' grand-angle' });
      tout.push(o);
      if (z && z.max >= 2) tout.push({ ...o, zoom: 2, nom: o.nom + ' zoom ×2' });
      if (z && z.max >= 5) tout.push({ ...o, zoom: 5, nom: o.nom + ' zoom ×5' });
    }
    if (!tout.length) { // navigateur sans liste : on alterne avant / arrière comme avant
      tout.push({ id: null, face: 'user', zoom: 0, nom: 'Caméra avant (selfie)' }, { id: null, face: 'environment', zoom: 0, nom: 'Caméra arrière' });
    }
    return tout;
  }
  // bouton « Changer de caméra » : objectif suivant (la caméra éteinte s'allumera directement dessus)
  async suivant() {
    const l = await this.objectifs();
    const id = this.choix?.id || this.idOuvert, zoom = this.choix?.zoom || 0;
    let i = l.findIndex((o) => o.id === id && (o.zoom || 0) === zoom);
    if (i < 0) i = l.findIndex((o) => o.face === this.face && !o.zoom);
    const o = l[(i + 1) % l.length];
    this.choix = o.id ? o : null; this.face = o.face;
    const piste = this.flux?.getVideoTracks()[0];
    if (piste && o.id && o.id === this.idOuvert && this.zooms[o.id]) {
      // même objectif, autre zoom : pas besoin de rallumer la caméra
      await piste.applyConstraints({ advanced: [{ zoom: o.zoom || 1 }] }).catch(() => {});
    } else if (this.veut) await this.ouvrir(o.face);
    // l'objectif ouvert peut révéler son zoom : la liste suivante en tiendra compte
    return o;
  }
  fermer() {
    this.flux?.getTracks().forEach((t) => t.stop());
    this.flux = null; this.video = null;
  }
  // image XRGB8888 (Uint32, petit-boutiste) recadrée au format de la caméra Game Boy (256 x 224, 8:7)
  // ou de l'écran de la Game Gear pour Flash Time (512 x 384, 4:3 : le cœur PTCAM2 garde l'image entière)
  image(H = 224, L = 256) {
    const v = this.video;
    if (v && v.currentTime === this.dernierTemps && performance.now() - (this.depuis || 0) > 1500 && !this.relance) {
      this.relance = this.relancer().finally(() => { this.relance = null; this.depuis = performance.now(); });
    } else if (v && v.currentTime !== this.dernierTemps) { this.dernierTemps = v.currentTime; this.depuis = performance.now(); }
    if (!v || v.readyState < 2 || !v.videoWidth) return null;
    if (this.toile.height !== H || this.toile.width !== L) { this.toile = new OffscreenCanvas(L, H); this.ctx2d = this.toile.getContext('2d', { willReadFrequently: true }); }
    const c = this.ctx2d;
    const vw = v.videoWidth, vh = v.videoHeight;
    let sw = vw, sh = vw * H / L;
    if (sh > vh) { sh = vh; sw = vh * L / H; }
    c.save();
    if (this.face === 'user') { c.translate(L, 0); c.scale(-1, 1); } // en miroir, comme un selfie
    c.drawImage(v, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, L, H);
    c.restore();
    const px = new Uint32Array(c.getImageData(0, 0, L, H).data.buffer);
    // RGBA (octets R,G,B,A) -> XRGB8888 (octets B,G,R,X)
    for (let i = 0; i < px.length; i++) {
      const p = px[i];
      px[i] = ((p & 0xFF) << 16) | (p & 0xFF00) | ((p >> 16) & 0xFF);
    }
    return { px, l: L, h: H };
  }
}

// ------------------------------------------------------------------ la partie
const modules = {};
async function chargerModule(coeur, progres) {
  if (!modules[coeur]) {
    modules[coeur] = (async () => {
      const base = new URL('./', import.meta.url);
      const fabrique = (await import(new URL(coeur + '.js', base).href)).default;
      // téléchargement du .wasm avec une barre d'avancement
      const rep = await fetch(new URL(coeur + '.wasm', base));
      if (!rep.ok) throw new Error('Cœur ' + coeur + ' introuvable (' + rep.status + ').');
      const total = Number(rep.headers.get('content-length')) || 0;
      const lecteur = rep.body.getReader();
      const morceaux = []; let recu = 0;
      for (;;) {
        const { done, value } = await lecteur.read();
        if (done) break;
        morceaux.push(value); recu += value.length;
        progres?.(recu, total);
      }
      const wasmBinary = await new Blob(morceaux).arrayBuffer();
      return { fabrique, wasmBinary };
    })();
    modules[coeur].catch(() => { delete modules[coeur]; });
  }
  return modules[coeur];
}
export function prechargerCoeur(coeur, progres) { return chargerModule(coeur, progres); }

export class PartieRetro {
  constructor() {
    this.estRetro = true;
    this.pausedBy = new Set();
    this.masques = [0, 0, 0, 0];
    this.tactile = 0; this.clavierMasque = 0;
    this.son = new Son();
    this.camera = null;
    this.pilote = null; // jeu en ligne (en_ligne.js)
  }

  // options : { console, octets, nom, ecran, espace, reglages, bios: {nom: octets}, camera: bool, progres }
  async demarrer(o) {
    this.console = o.console;
    this.info = { ...CONSOLES[o.console], coeur: coeurDe(o.console, o.octets) };
    this.carte = CARTES[this.info.manette];
    this.espace = o.espace;
    this.entete = o.octets.slice(0, 0x200);
    const { fabrique, wasmBinary } = await chargerModule(this.info.coeur, o.progres);
    const M = this.M = await fabrique({ wasmBinary, print: (t) => console.log('[cœur]', t), printErr: (t) => console.warn('[cœur]', t) });
    for (const d of ['/systeme', '/sauvegardes', '/jeux']) { try { M.FS.mkdir(d); } catch { /* */ } }
    for (const [nom, octets] of Object.entries(o.bios || {})) M.FS.writeFile('/systeme/' + nom, octets);
    const options = M.stringToNewUTF8(optionsDe(o.console, o.reglages || {}, this.info.coeur));
    M._pt_options(options); M._pt_free(options);
    M._pt_camera_permise(o.camera ? 1 : 0);
    const propre = (n) => n.replace(/[^\w.\-() ]/g, '_');
    let chemin, pDonnees = 0, taille = 0;
    if (o.fichiers) {
      // Mega CD : le disque (.cue + pistes) rangé tel quel ; le cœur le lit par son chemin.
      // canOwn : pas de copie en plus (un disque pèse des centaines de Mo)
      for (const f of o.fichiers) {
        const flux = M.FS.open('/jeux/' + propre(f.nom), 'w');
        M.FS.write(flux, f.octets, 0, f.octets.length, 0, true);
        M.FS.close(flux);
      }
      chemin = '/jeux/' + propre(o.principal);
    } else {
      chemin = '/jeux/' + (propre(o.nom) || 'jeu.bin');
      M.FS.writeFile(chemin, o.octets);
      taille = o.octets.length;
      pDonnees = M._pt_malloc(taille);
      M.HEAPU8.set(o.octets, pDonnees);
    }
    const pChemin = M.stringToNewUTF8(chemin);
    if (!M._pt_charger(pChemin, pDonnees, taille)) throw new Error('Le cœur ' + COEURS[this.info.coeur].nom + ' refuse ce jeu.');
    // Imprimante Game Boy branchée sur le port série (cœur Gambatte seulement, jamais en ligne)
    this.imprimante = null;
    if (o.imprimante && M._pt_imprimante_brancher) { M._pt_imprimante_brancher(1); this.imprimante = { vues: 0 }; }
    this.ips = M._pt_ips() || 60;
    this.frequence = M._pt_frequence() || 44100;

    // écran
    this.toile = document.createElement('canvas');
    this.toile.className = 'ecran-retro';
    this.ctx = this.toile.getContext('2d', { alpha: false });
    o.ecran.replaceChildren(this.toile);
    this.ecran = o.ecran;
    this.appliquerVisuel(o.reglages || {});
    this.redim = () => this.ajuster();
    addEventListener('resize', this.redim);

    // sauvegarde de la cartouche
    // invité d'une partie en ligne : on ne touche pas à ses propres sauvegardes
    this.dossier = o.sansSauvegarde ? null : await dossier(['playertime-emu', 'retro', o.console, o.espace]).catch(() => null);
    await this.chargerSRAM();
    this.minuteurSRAM = setInterval(() => this.sauverSRAM(), 4000);

    await this.son.ouvrir().catch((e) => console.warn('son', e));
    this.boucle = this.boucle.bind(this);
    this.dernierTemps = performance.now();
    this.dette = 0;
    requestAnimationFrame(this.boucle);
    return this;
  }

  appliquerVisuel(r) {
    if (!this.toile) return;
    this.toile.style.imageRendering = r.lisse ? 'auto' : 'pixelated';
    this.ecran.classList.toggle('scan-retro', !!r.scan);
  }
  ajuster() {
    const l = this.toile.width, h = this.toile.height;
    if (!l || !h) return;
    const rapport = this.M._pt_rapport() || l / h;
    const zone = this.ecran.getBoundingClientRect();
    let L = zone.width, H = L / rapport;
    if (H > zone.height) { H = zone.height; L = H * rapport; }
    this.toile.style.width = Math.floor(L) + 'px';
    this.toile.style.height = Math.floor(H) + 'px';
  }

  // ---------------------------------------------------------------- manettes
  toucher(id, bas) {
    const bit = id in CROIX ? CROIX[id] : this.carte[id];
    if (bit === undefined) return;
    if (bas) this.tactile |= 1 << bit; else this.tactile &= ~(1 << bit);
  }
  lireManettesUSB() {
    let m = [0, 0];
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let n = 0;
    for (const p of pads) {
      if (!p || !p.connected || n > 1) continue;
      const b = (i) => p.buttons[i]?.pressed;
      let v = 0;
      if (b(0)) v |= 1 << B; if (b(1)) v |= 1 << A; if (b(2)) v |= 1 << Y; if (b(3)) v |= 1 << X;
      if (b(4)) v |= 1 << L; if (b(5)) v |= 1 << R; if (b(8)) v |= 1 << SELECT; if (b(9)) v |= 1 << START;
      if (b(12) || p.axes[1] < -0.5) v |= 1 << UP; if (b(13) || p.axes[1] > 0.5) v |= 1 << DOWN;
      if (b(14) || p.axes[0] < -0.5) v |= 1 << LEFT; if (b(15) || p.axes[0] > 0.5) v |= 1 << RIGHT;
      m[n++] = v;
    }
    return m;
  }
  // manettes de cette image : joueur 1 = écran tactile + clavier + 1re manette USB, joueur 2 = 2e manette
  manettesLocales() {
    const usb = this.lireManettesUSB();
    return [this.tactile | usb[0], usb[1]];
  }

  // ---------------------------------------------------------------- boucle
  uneImage(manettes) {
    const M = this.M;
    for (let p = 0; p < manettes.length; p++) M._pt_manette(p, manettes[p] | 0);
    M._pt_run();
    if (this.imprimante) {
      M._pt_imprimante_image();
      const n = M._pt_imprimante_feuilles();
      if (n !== this.imprimante.vues) {
        this.imprimante.vues = n;
        const l = M._pt_imprimante_lignes(), p = M._pt_imprimante_papier();
        if (l) this.surImpression?.(M.HEAPU8.slice(p, p + 160 * l), l);
      }
    }
  }
  afficher() {
    const M = this.M;
    const l = M._pt_image_l(), h = M._pt_image_h(), p = M._pt_image();
    if (!p || !l || !h) return;
    if (this.toile.width !== l || this.toile.height !== h) {
      this.toile.width = l; this.toile.height = h;
      this.imageData = this.ctx.createImageData(l, h);
      this.ajuster();
    }
    this.imageData.data.set(M.HEAPU8.subarray(p, p + l * h * 4));
    this.ctx.putImageData(this.imageData, 0, 0);
  }
  envoyerSon() {
    const M = this.M;
    const n = M._pt_son_n();
    if (n) this.son.envoyer(M.HEAP16.subarray(M._pt_son() >> 1, (M._pt_son() >> 1) + n * 2), n, this.frequence);
  }
  envoyerCamera() {
    if (!this.camera) return;
    const veut = !!this.M._pt_camera_allumee();
    if (veut !== this.cameraVoulue) { this.cameraVoulue = veut; this.camera.vouloir(veut); }
    if (!veut) return;
    if ((this.numero & 1) === 0) this.imageCamera = (this.console === 'gg' ? this.camera.image(384, 512) : this.camera.image());
    const im = this.imageCamera;
    if (!im) return;
    const M = this.M;
    if (!this.tamponCamera) this.tamponCamera = M._pt_malloc(im.l * im.h * 4);
    M.HEAPU32.set(im.px, this.tamponCamera >> 2);
    M._pt_camera_image(this.tamponCamera, im.l, im.h);
  }
  boucle(t) {
    if (this.fini) return;
    requestAnimationFrame(this.boucle);
    const dt = Math.min(0.1, (t - this.dernierTemps) / 1000);
    this.dernierTemps = t;
    if (this.pausedBy.size) { this.dette = 0; return; }
    this.dette += dt * this.ips;
    // le son règle la vitesse : trop d'avance -> on attend, pas assez -> une image de plus
    const r = this.son.retard;
    if (this.son.ctx?.state === 'running') {
      if (r > 0.12) this.dette -= 0.5;
      else if (r < 0.03) this.dette += 0.5;
    }
    let n = Math.min(4, Math.floor(this.dette));
    if (n <= 0) return;
    this.dette -= n;
    if (this.dette > 4) this.dette = 0;
    for (let i = 0; i < n; i++) {
      const locales = this.manettesLocales();
      if (this.pilote) { // jeu en ligne : le pilote fait avancer (et recalcule) les images
        if (!this.pilote.avancer(locales[0] | locales[1])) { this.dette = 0; break; }
        this.numero = (this.numero || 0) + 1;
        continue;
      }
      this.numero = (this.numero || 0) + 1;
      this.envoyerCamera();
      this.uneImage(locales);
      this.envoyerSon();
    }
    this.afficher();
  }

  // ---------------------------------------------------------------- comme le SDK BlastEm
  pause(qui = 'menu') { this.pausedBy.add(qui); this.son.pause(); }
  resume(qui = 'menu') {
    this.pausedBy.delete(qui);
    if (!this.pausedBy.size) { this.son.vider(); this.son.reprendre(); this.dernierTemps = performance.now(); }
  }
  async restart() { this.M._pt_reset(); }

  etat() {
    const M = this.M, n = M._pt_etat_taille();
    if (!n) return null;
    const p = M._pt_malloc(n);
    try { return M._pt_etat_sauver(p, n) ? M.HEAPU8.slice(p, p + n) : null; } finally { M._pt_free(p); }
  }
  chargerEtat(octets) {
    const M = this.M, p = M._pt_malloc(octets.length);
    M.HEAPU8.set(octets, p);
    try { return !!M._pt_etat_charger(p, octets.length); } finally { M._pt_free(p); }
  }
  // pour le rollback : états rangés directement dans la mémoire du cœur
  sauverEtatDans(ptr, n) { return this.M._pt_etat_sauver(ptr, n); }
  chargerEtatDe(ptr, n) { return this.M._pt_etat_charger(ptr, n); }
  crcRAM() {
    const n = this.M._pt_memoire_taille(2), p = this.M._pt_memoire(2);
    if (!n || !p) return 0;
    const v = this.M.HEAPU8.subarray(p, p + n);
    let h = 0x811C9DC5;
    for (let i = 0; i < n; i++) { h ^= v[i]; h = Math.imul(h, 0x01000193); }
    return h >>> 0;
  }
  get states() {
    const self = this;
    return {
      async save(slot) {
        const e = self.etat();
        if (!e) throw new Error('Ce cœur ne sait pas sauver l\'état.');
        self.dates = self.dates || {};
        self.dates[slot] = new Date();
        if (self.dossier) await ecrire(self.dossier, 'etat' + slot + '.state', e);
        else (self.memoire ||= {})[slot] = e;
      },
      async load(slot) {
        const e = self.dossier ? await lire(self.dossier, 'etat' + slot + '.state') : self.memoire?.[slot];
        return e ? self.chargerEtat(e) : false;
      },
      get(slot) { return { savedAt: self.dates?.[slot] || null }; },
    };
  }
  async lireDates() {
    this.dates = {};
    if (!this.dossier) return;
    for (let s = 0; s < 4; s++) this.dates[s] = await dateDe(this.dossier, 'etat' + s + '.state');
  }

  // sauvegarde de la cartouche (piles) + horloge des jeux Game Boy
  async chargerSRAM() {
    if (!this.dossier) return;
    for (const [type, nom] of [[0, 'cartouche.srm'], [1, 'horloge.rtc']]) {
      const n = this.M._pt_memoire_taille(type), p = this.M._pt_memoire(type);
      if (!n || !p) continue;
      let o = await lire(this.dossier, nom);
      if (!o && type === 0 && this.console === 'md') o = await this.sramBlastem(n);
      if (o) this.M.HEAPU8.set(o.subarray(0, n), p);
    }
    await this.lireDates();
  }
  // Mega Drive : une partie sauvegardée avant, quand le site utilisait BlastEm, est reprise
  async sramBlastem(n) {
    try {
      const d = await dossier(['blastem', this.espace]);
      for await (const [nom, h] of d.entries()) {
        if (h.kind !== 'file' || /^slot_/.test(nom)) continue;
        let o = new Uint8Array(await (await h.getFile()).arrayBuffer());
        if (!o.length) continue;
        // BlastEm range une SRAM 8 bits sans trous ; PicoDrive la range à son adresse (un octet sur
        // deux : adresses impaires, ou paires selon l'en-tête de la cartouche)
        if (n === o.length * 2) {
          const h = this.entete, impaire = h && h[0x1B0] === 0x52 && h[0x1B1] === 0x41 ? (h[0x1B7] & 1) : 1;
          const e = new Uint8Array(n);
          for (let i = 0; i < o.length; i++) e[i * 2 + impaire] = o[i];
          o = e;
        }
        console.log('Sauvegarde BlastEm reprise :', nom, o.length, 'octets');
        return o;
      }
    } catch { /* pas de sauvegarde BlastEm */ }
    return null;
  }
  async sauverSRAM() {
    if (!this.dossier || !this.M) return;
    for (const [type, nom] of [[0, 'cartouche.srm'], [1, 'horloge.rtc']]) {
      const n = this.M._pt_memoire_taille(type), p = this.M._pt_memoire(type);
      if (!n || !p) continue;
      const o = this.M.HEAPU8.slice(p, p + n);
      const ancien = (this.derniereSRAM ||= {})[type];
      if (ancien && ancien.length === o.length && ancien.every((v, i) => v === o[i])) continue;
      this.derniereSRAM[type] = o;
      await ecrire(this.dossier, nom, o).catch(() => {});
    }
  }
  async flushSaves() { await this.sauverSRAM(); }
  // photos et sauvegarde Game Boy Camera : la sauvegarde de la cartouche (128 Ko)
  sramActuelle() {
    const n = this.M._pt_memoire_taille(0), p = this.M._pt_memoire(0);
    return n && p ? this.M.HEAPU8.slice(p, p + n) : null;
  }
}
