// Imprimante Game Boy (Game Boy Printer) : le ticket imprimé par le jeu, dessiné sur du papier,
// avec ses petites bordures dentelées, et le bruit de l'imprimante thermique.
// Le cœur (imprimante_gb.c) donne le papier : 160 pixels de large, une teinte 0 à 3 par pixel.

// Les trois papiers thermiques vendus par Nintendo (paquet de 3 rouleaux : un blanc, un jaune, un bleu).
// Teintes relevées sur des scans de vrais tickets par Raphaël Boichot (GameboyPrinterPaperSimulation) :
// blanc pur, jaune très pâle 247,250,220 et bleu pâle tirant sur le vert d'eau 220,250,242.
// Rouleau de 38 mm de large, image imprimée de 27,1 mm (160 pixels) au milieu (mesures de Raphaël Boichot sur de vrais tickets).
export const PAPIERS = {
  blanc: { nom: 'Blanc', fond: '#ffffff' },
  jaune: { nom: 'Jaune', fond: '#f7fadc' },
  bleu: { nom: 'Bleu', fond: '#dcfaf2' },
};
// L'impression thermique n'est pas d'un noir franc : gris très foncé, avec des points irréguliers.
const ENCRE = [0x26, 0x29, 0x26];
const FORCE = [0, 0.36, 0.68, 1]; // teinte 0 (papier) à 3 (noir)

function rvb(hex) { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; }

// Dessine le ticket : papier aux bords dentelés en haut et en bas, marges blanches, image agrandie.
export function dessinerTicket(px, lignes, papier = 'blanc', echelle = 3) {
  const fond = rvb((PAPIERS[papier] || PAPIERS.blanc).fond);
  // 38 mm de papier pour 27,1 mm d'image : 160 px d'image -> 224 px de papier, 32 px de chaque côté
  const marge = 32, margeH = 8, dent = 4, ombre = 3;
  const L = (160 + marge * 2) * echelle, Hpapier = (lignes + margeH * 2) * echelle;
  const D = dent * echelle;
  const toile = document.createElement('canvas');
  toile.width = L + ombre * 2; toile.height = Hpapier + D * 2 + ombre * 2;
  const c = toile.getContext('2d');
  // forme du papier : dents en haut et en bas, comme un ticket arraché
  const forme = () => {
    c.beginPath();
    const n = Math.round(L / (D * 1.5)), pas = L / n;
    c.moveTo(0, D);
    for (let i = 0; i < n; i++) { c.lineTo(i * pas + pas / 2, 0); c.lineTo((i + 1) * pas, D); }
    c.lineTo(L, D + Hpapier);
    for (let i = n; i > 0; i--) { c.lineTo(i * pas - pas / 2, D * 2 + Hpapier); c.lineTo((i - 1) * pas, D + Hpapier); }
    c.closePath();
  };
  c.save(); c.translate(ombre, ombre);
  c.shadowColor = 'rgba(0,0,0,.35)'; c.shadowBlur = ombre * 2; c.shadowOffsetY = 1;
  c.fillStyle = `rgb(${fond})`; forme(); c.fill();
  c.restore();
  // l'image, pixel par pixel, mélangée à la couleur du papier (encre thermique)
  const img = c.createImageData(160 * echelle, lignes * echelle);
  const teintes = FORCE.map((f) => fond.map((v, i) => Math.round(v + (ENCRE[i] - v) * f)));
  const d = img.data, lw = 160 * echelle;
  for (let y = 0; y < lignes; y++) {
    for (let x = 0; x < 160; x++) {
      const v = px[y * 160 + x] & 3;
      let t = teintes[v];
      if (v) { // grain de l'impression : chaque point brûle un peu plus ou un peu moins
        const g = (((x * 73856093) ^ (y * 19349663)) >>> 0) % 1000 / 1000 - 0.5;
        const f = Math.min(1, Math.max(0, FORCE[v] + g * 0.22));
        t = fond.map((c0, i) => Math.round(c0 + (ENCRE[i] - c0) * f));
      }
      for (let sy = 0; sy < echelle; sy++) {
        let o = ((y * echelle + sy) * lw + x * echelle) * 4;
        for (let sx = 0; sx < echelle; sx++, o += 4) { d[o] = t[0]; d[o + 1] = t[1]; d[o + 2] = t[2]; d[o + 3] = 255; }
      }
    }
  }
  c.putImageData(img, ombre + marge * echelle, ombre + D + margeH * echelle);
  return toile;
}

// Bruit de l'imprimante thermique : un bourdonnement haché, ligne après ligne.
export function bruitImprimante(ctx, duree) {
  if (!ctx || ctx.state !== 'running') return () => {};
  const t0 = ctx.currentTime;
  const gain = ctx.createGain(); gain.gain.value = 0; gain.connect(ctx.destination);
  const osc = ctx.createOscillator(); osc.type = 'square'; osc.frequency.value = 118;
  const taille = ctx.sampleRate;
  const buf = ctx.createBuffer(1, taille, ctx.sampleRate), b = buf.getChannelData(0);
  for (let i = 0; i < taille; i++) b[i] = Math.random() * 2 - 1;
  const bruit = ctx.createBufferSource(); bruit.buffer = buf; bruit.loop = true;
  const filtre = ctx.createBiquadFilter(); filtre.type = 'bandpass'; filtre.frequency.value = 2400; filtre.Q.value = 0.8;
  const gBruit = ctx.createGain(); gBruit.gain.value = 0.5;
  osc.connect(gain); bruit.connect(filtre).connect(gBruit).connect(gain);
  // la tête avance par à-coups : environ 9 lignes par seconde
  for (let t = 0; t < duree; t += 0.11) {
    gain.gain.setValueAtTime(0.05, t0 + t);
    gain.gain.setValueAtTime(0.012, t0 + t + 0.07);
  }
  gain.gain.setValueAtTime(0, t0 + duree);
  osc.start(t0); bruit.start(t0); osc.stop(t0 + duree + 0.05); bruit.stop(t0 + duree + 0.05);
  return () => { try { gain.gain.cancelScheduledValues(0); gain.gain.value = 0; osc.stop(); bruit.stop(); } catch { /* */ } };
}
