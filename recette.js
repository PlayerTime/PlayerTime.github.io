/* Recettes Player Time (.recette) : la ROM du joueur est transformée dans son navigateur, sans aucun dessin du jeu dans le fichier.
   Le format est décrit en tête de recette.py. Rien n'est envoyé : tout se passe sur l'appareil du joueur.
   Recette.est(octets) ; Recette.infos(octets) ; await Recette.appliquer(rom, octets) -> Uint8Array (vérifiée), ou une erreur en français. */
'use strict';
const Recette = (() => {
  const T = new Uint32Array(256);
  for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; T[i] = c >>> 0; }
  const crc = u => { let c = 0xFFFFFFFF; for (let i = 0; i < u.length; i++) c = T[(c ^ u[i]) & 255] ^ (c >>> 8); return ((~c) >>> 0).toString(16).toUpperCase().padStart(8, '0'); };
  class ErreurRecette extends Error {}
  const est = u => u.length > 12 && u[0] === 0x50 && u[1] === 0x54 && u[2] === 0x52 && u[3] === 0x43;   // « PTRC »
  function infos(u) {
    if (!est(u)) throw new ErreurRecette("Ce fichier n'est pas une recette Player Time.");
    if (u[4] !== 1) throw new ErreurRecette('Cette recette est trop récente pour cette page : recharge-la.');
    const n = ((u[8] << 24) | (u[9] << 16) | (u[10] << 8) | u[11]) >>> 0;
    const j = JSON.parse(new TextDecoder().decode(u.subarray(12, 12 + n)));
    j.suite = 12 + n; return j;
  }
  function nemesis(d, a) {                       // compression de dessins de Sega
    const h = d[a] << 8 | d[a + 1]; let p = a + 2, val = 0; const codes = new Int16Array(9 * 256).fill(-1);
    while (d[p] !== 0xFF) {
      const b = d[p++];
      if (b & 0x80) { val = b & 15; continue; }
      codes[(b & 15) * 256 + d[p++]] = val << 4 | (b >> 4 & 7) + 1;
    }
    let q = (p + 1) * 8; const total = (h & 0x7FFF) * 64, o = new Uint8Array(total / 2);
    const bits = k => { let v = 0; while (k--) { v = v << 1 | (d[q >> 3] >> (7 - (q & 7)) & 1); q++; } return v; };
    let w = 0;
    while (w < total) {
      let c = 0, l = 0, v, n;
      for (;;) {
        c = c << 1 | bits(1); l++;
        if (l === 6 && c === 0x3F) { n = bits(3) + 1; v = bits(4); break; }
        if (l > 8 || q > d.length * 8) throw new ErreurRecette('Dessins illisibles dans la ROM.');
        const x = codes[l * 256 + c];
        if (x >= 0) { v = x >> 4; n = x & 15; break; }
      }
      for (; n && w < total; n--, w++) o[w >> 1] |= w & 1 ? v : v << 4;
    }
    if (h & 0x8000) for (let i = 4; i < o.length; i++) o[i] ^= o[i - 4];
    return o;
  }
  function travail(src, taille, etapes) {
    const I = new Uint8Array(taille).fill(0xFF); I.set(src); const vu = new Map();
    for (const [de, type, ad, n, co] of etapes) {
      let b;
      if (type === 'nemesis') { if (!vu.has(ad)) vu.set(ad, nemesis(src, ad)); b = vu.get(ad).subarray(0, n); }
      else if (type === 'brut') b = src.subarray(ad, ad + n);
      else throw new ErreurRecette('Cette recette est trop récente pour cette page : recharge-la.');
      if (co) {
        const t = [...co].map(c => parseInt(c, 16)), m = new Uint8Array(256);
        for (let v = 0; v < 256; v++) m[v] = t[v >> 4] << 4 | t[v & 15];
        b = b.map(v => m[v]);
      }
      I.set(b, de);
    }
    return I;
  }
  function bps(src, p) {
    let k = 4;
    const num = () => { let d = 0, s = 1; for (;;) { const x = p[k++]; d += (x & 127) * s; if (x & 128) return d; s *= 128; d += s; } };
    num(); const nt = num(), nm = num(); k += nm;
    const o = new Uint8Array(nt), fin = p.length - 12; let w = 0, a = 0, b = 0;
    while (k < fin) {
      const c = num(), m = c % 4, l = Math.floor(c / 4) + 1;
      if (m === 0) { o.set(src.subarray(w, w + l), w); w += l; }
      else if (m === 1) { o.set(p.subarray(k, k + l), w); k += l; w += l; }
      else {
        const v = num(), d = v & 1 ? -Math.floor(v / 2) : Math.floor(v / 2);
        if (m === 2) { a += d; o.set(src.subarray(a, a + l), w); a += l; w += l; }
        else { b += d; for (let i = 0; i < l; i++) o[w++] = o[b++]; }
      }
    }
    return o;
  }
  async function appliquer(rom, recette) {
    const j = infos(recette);
    let src = rom;
    if (crc(src) !== j.crc_source && src.length % 1024 === 512) src = src.subarray(512);       // en-tête de copieur
    const c = crc(src);
    if (c === j.crc_sortie) throw new ErreurRecette('Cette ROM est déjà patchée avec cette version.');
    if (c !== j.crc_source) throw new ErreurRecette(`Ce n'est pas la ROM attendue (CRC32 ${c} au lieu de ${j.crc_source}). Choisis la ROM officielle sans modification.`);
    const s = new Blob([recette.subarray(j.suite)]).stream().pipeThrough(new DecompressionStream('deflate'));
    const patch = new Uint8Array(await new Response(s).arrayBuffer());
    const I = travail(src, j.taille_sortie, j.etapes);
    if (crc(I) !== j.crc_travail) throw new ErreurRecette('La préparation des dessins a échoué.');
    const o = bps(I, patch);
    if (crc(o) !== j.crc_sortie) throw new ErreurRecette('La vérification après le patch a échoué.');
    return o;
  }
  return { est, infos, appliquer, ErreurRecette };
})();
if (typeof module !== 'undefined') module.exports = Recette;
