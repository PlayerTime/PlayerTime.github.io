// Jeu en ligne à deux dans l'émulateur web Player Time (consoles de retro.js).
//
// Se retrouver : un code de partie (ex. K7M-Q2P). Le navigateur qui héberge s'inscrit sous ce
// code auprès du service public gratuit PeerJS (il ne sert qu'à se présenter) ; ensuite les deux
// navigateurs se parlent en direct (WebRTC), rien ne passe par un serveur Player Time.
//
// Jouer sans attendre : rollback, comme l'émulateur PC (rollback.py). Chacun fait tourner la même
// console ; seules les manettes voyagent, avec 2 images de délai. Si la manette de l'autre arrive
// en retard et n'est pas celle qu'on avait devinée, on recharge l'état d'avant (gardé en mémoire
// pour chaque image) et on recalcule les images jusqu'à maintenant.
//
// Au début, l'hôte envoie à l'invité : la ROM, la console, les réglages utiles et l'état de la
// console. Les deux partent donc exactement de la même image.

const PREFIXE = 'playertime-emu-v1-';
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const DELAI = 2;          // images de délai des manettes
const FENETRE = 12;       // avance maximale sans nouvelles de l'autre (en images)
const ANNEAU = FENETRE + DELAI + 4;

export function nouveauCode() {
  const a = crypto.getRandomValues(new Uint8Array(6));
  const c = [...a].map((v) => ALPHABET[v % ALPHABET.length]).join('');
  return c.slice(0, 3) + '-' + c.slice(3);
}
export const codePropre = (c) => (c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
export const lienInvitation = (code) => new URL('./?rejoindre=' + codePropre(code), location.href.split('?')[0]).href;

let peerPromesse = null;
function chargerPeer() {
  peerPromesse ??= new Promise((ok, ko) => {
    if (globalThis.Peer) { ok(globalThis.Peer); return; }
    const s = document.createElement('script');
    s.src = new URL('peerjs.min.js', import.meta.url).href;
    s.onload = () => ok(globalThis.Peer);
    s.onerror = () => { peerPromesse = null; ko(new Error('Impossible de charger la liaison en ligne (connexion internet ?).')); };
    document.head.append(s);
  });
  return peerPromesse;
}
// ?peer=localhost:9000 : serveur PeerJS local (essais)
function optionsPeer() {
  const o = {
    debug: 1,
    config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }] },
  };
  const local = new URLSearchParams(location.search).get('peer');
  if (local) { const [host, port] = local.split(':'); Object.assign(o, { host, port: Number(port) || 9000, path: '/', secure: false }); }
  return o;
}

// ------------------------------------------------------------------ liaison
export class Liaison {
  constructor() { this.peer = null; this.conn = null; this.surMessage = null; this.surFin = null; }

  // hôte : attend un invité sous ce code ; rappel quand il arrive
  async heberger(code, surArrivee) {
    const Peer = await chargerPeer();
    await new Promise((ok, ko) => {
      this.peer = new Peer(PREFIXE + codePropre(code), optionsPeer());
      this.peer.on('open', ok);
      this.peer.on('error', (e) => ko(new Error(e.type === 'unavailable-id' ? 'Ce code est déjà pris, réessaie.' : 'Liaison impossible : ' + (e.type || e.message))));
    });
    this.peer.on('connection', (c) => {
      if (this.conn) { c.close(); return; } // déjà un invité
      this.brancher(c);
      c.on('open', () => surArrivee?.());
    });
  }
  // invité : rejoint le code
  async rejoindre(code) {
    const Peer = await chargerPeer();
    this.peer = new Peer(optionsPeer());
    await new Promise((ok, ko) => {
      this.peer.on('open', ok);
      this.peer.on('error', (e) => ko(new Error('Liaison impossible : ' + (e.type || e.message))));
    });
    await new Promise((ok, ko) => {
      const c = this.peer.connect(PREFIXE + codePropre(code), { reliable: true, serialization: 'binary' });
      const minuteur = setTimeout(() => ko(new Error('Personne ne répond à ce code. Vérifie-le, et que l\'hôte a bien lancé la partie.')), 20000);
      this.peer.on('error', (e) => { clearTimeout(minuteur); ko(new Error(e.type === 'peer-unavailable' ? 'Aucune partie avec ce code.' : 'Liaison impossible : ' + (e.type || e.message))); });
      c.on('open', () => { clearTimeout(minuteur); ok(); });
      this.brancher(c);
    });
  }
  brancher(c) {
    this.conn = c;
    c.on('data', (d) => this.surMessage?.(d));
    c.on('close', () => this.surFin?.());
    c.on('error', () => this.surFin?.());
  }
  envoyer(m) {
    const r = globalThis.ptRetardReseau; // essais : latence imitée (ms)
    if (r) { setTimeout(() => { try { this.conn?.send(m); } catch { /* */ } }, r * (0.7 + Math.random() * 0.6)); return; }
    try { this.conn?.send(m); } catch { /* liaison coupée */ }
  }
  fermer() { try { this.conn?.close(); } catch { /* */ } try { this.peer?.destroy(); } catch { /* */ } }
}

// ------------------------------------------------------------------ rollback
// partie : PartieRetro ; joueur : 0 (hôte, manette 1) ou 1 (invité, manette 2)
export class PiloteRollback {
  constructor(partie, liaison, joueur, rappels = {}) {
    this.p = partie; this.l = liaison; this.joueur = joueur; this.rappels = rappels;
    this.f = 0;                      // prochaine image à calculer
    this.locales = new Map();        // image -> ma manette
    this.distantes = new Map();      // image -> manette de l'autre (confirmée)
    this.devinees = new Map();       // image -> manette de l'autre utilisée (devinée ou non)
    this.confirme = DELAI - 1;       // dernière image dont on connaît la manette de l'autre
    this.derniere = 0;               // dernière manette connue de l'autre (pour deviner)
    this.aRecalculer = Infinity;
    this.dernierRecu = 0;            // pour régler la vitesse sur celle de l'autre
    this.crcs = new Map();
    this.recalculs = 0;
    for (let i = 0; i < DELAI; i++) { this.locales.set(i, 0); this.distantes.set(i, 0); }
    // anneau d'états dans la mémoire du cœur
    this.taille = partie.M._pt_etat_taille() + 1024;
    this.anneau = [];
    for (let i = 0; i < ANNEAU; i++) this.anneau.push(partie.M._pt_malloc(this.taille));
    liaison.surMessage = (m) => this.recevoir(m);
  }
  detruire() { for (const p of this.anneau) this.p.M._pt_free(p); this.anneau = []; }

  recevoir(m) {
    if (m?.t === 'm') {
      // plusieurs images à la fois : [première image, manettes...]
      const [debut, ...ms] = m.v;
      ms.forEach((v, i) => {
        const g = debut + i;
        if (g <= this.confirme) return;
        this.distantes.set(g, v);
        this.confirme = g; this.derniere = v;
        if (g < this.f && this.devinees.get(g) !== v) this.aRecalculer = Math.min(this.aRecalculer, g);
      });
      this.dernierRecu = debut + ms.length - 1;
    } else if (m?.t === 'crc') {
      const c = this.crcs.get(m.f);
      if (c !== undefined && c !== m.c) this.rappels.desynchro?.(m.f);
    } else this.rappels.message?.(m);
  }

  manettes(k) {
    const loc = this.locales.get(k) ?? 0;
    let dist = this.distantes.get(k);
    if (dist === undefined) dist = this.derniere;
    this.devinees.set(k, dist);
    return this.joueur === 0 ? [loc, dist] : [dist, loc];
  }
  calculer(k, avecSon) {
    const p = this.p;
    p.sauverEtatDans(this.anneau[k % ANNEAU], this.taille);
    p.uneImage(this.manettes(k));
    if (avecSon) p.envoyerSon();
    // contrôle : empreinte de la RAM sur les images confirmées
    if (k % 240 === 0 && k <= this.confirme && !this.crcs.has(k)) {
      const c = p.crcRAM();
      this.crcs.set(k, c);
      this.l.envoyer({ t: 'crc', f: k, c });
      if (this.crcs.size > 8) this.crcs.delete(this.crcs.keys().next().value);
    }
  }

  // une image demandée par l'horloge ; faux = on attend l'autre joueur
  avancer(maManette) {
    if (globalThis.ptArretImage && this.f >= globalThis.ptArretImage) return false; // essais
    if (this.f - this.confirme > FENETRE) { this.rappels.attente?.(true); return false; }
    this.rappels.attente?.(false);
    // un peu trop d'avance sur l'autre : on lui laisse une image pour rattraper
    if (this.f - (this.dernierRecu - DELAI) > DELAI + 3 && (this.saut = !this.saut)) return false;
    // la manette de l'autre est arrivée et ne correspond pas : on recalcule
    if (this.aRecalculer < this.f) {
      const g = this.aRecalculer;
      if (this.p.chargerEtatDe(this.anneau[g % ANNEAU], this.taille)) {
        for (let k = g; k < this.f; k++) this.calculer(k, false);
        this.recalculs++;
      }
    }
    this.aRecalculer = Infinity;
    // ma manette pour dans DELAI images, envoyée avec les 3 précédentes (si un paquet se perd)
    const cible = this.f + DELAI;
    this.locales.set(cible, maManette | 0);
    const debut = Math.max(DELAI, cible - 3);
    const v = [debut];
    for (let g = debut; g <= cible; g++) v.push(this.locales.get(g) ?? 0);
    this.l.envoyer({ t: 'm', v });
    this.calculer(this.f, true);
    this.f++;
    // ménage
    const vieux = this.f - ANNEAU - 8;
    this.locales.delete(vieux); this.distantes.delete(vieux); this.devinees.delete(vieux);
    return true;
  }
}
