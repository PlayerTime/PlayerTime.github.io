/* Patcheur dans le navigateur : BPS (cartouches) et SFCDFR01 (Shining Force CD, Shining Force III Saturn), avec les pistes audio
   des voix françaises lues dans une archive .zip publiée à côté du patch.
   Tout se passe sur l'ordinateur du visiteur : la ROM n'est jamais envoyée. */
'use strict';

const Patcheur = (() => {
  // ---------- CRC32 ----------
  const TABLE = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    TABLE[i] = c >>> 0;
  }
  function crc32(u8, crc = 0) {
    crc = ~crc >>> 0;
    for (let i = 0; i < u8.length; i++) crc = TABLE[(crc ^ u8[i]) & 0xFF] ^ (crc >>> 8);
    return (~crc) >>> 0;
  }
  const hex = n => n.toString(16).toUpperCase().padStart(8, '0');

  class ErreurPatch extends Error {}

  // ---------- ZIP (lecture de la première ROM d'une archive) ----------
  async function inflateRaw(u8) {
    const s = new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(s).arrayBuffer());
  }
  async function lireZip(file, extensions) {
    const fin = new Uint8Array(await file.slice(Math.max(0, file.size - 65558)).arrayBuffer());
    let e = -1;
    for (let i = fin.length - 22; i >= 0; i--) {
      if (fin[i] === 0x50 && fin[i + 1] === 0x4B && fin[i + 2] === 5 && fin[i + 3] === 6) { e = i; break; }
    }
    if (e < 0) throw new ErreurPatch("Cette archive .zip est illisible.");
    const dv = new DataView(fin.buffer, e);
    const n = dv.getUint16(10, true), cdTaille = dv.getUint32(12, true), cdOff = dv.getUint32(16, true);
    const cd = new Uint8Array(await file.slice(cdOff, cdOff + cdTaille).arrayBuffer());
    const v = new DataView(cd.buffer);
    let o = 0;
    const entrees = [];
    for (let i = 0; i < n; i++) {
      const meth = v.getUint16(o + 10, true), comp = v.getUint32(o + 20, true), brut = v.getUint32(o + 24, true);
      const ln = v.getUint16(o + 28, true), le = v.getUint16(o + 30, true), lc = v.getUint16(o + 32, true);
      const loc = v.getUint32(o + 42, true);
      const nom = new TextDecoder().decode(cd.subarray(o + 46, o + 46 + ln));
      entrees.push({ nom, meth, comp, brut, loc });
      o += 46 + ln + le + lc;
    }
    const ent = entrees.find(x => extensions.some(ext => x.nom.toLowerCase().endsWith(ext)));
    if (!ent) throw new ErreurPatch("Aucune ROM trouvée dans l'archive .zip.");
    const lh = new DataView(await file.slice(ent.loc, ent.loc + 30).arrayBuffer());
    const debut = ent.loc + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
    const data = new Uint8Array(await file.slice(debut, debut + ent.comp).arrayBuffer());
    if (ent.meth === 0) return { nom: ent.nom.split('/').pop(), data };
    if (ent.meth === 8) return { nom: ent.nom.split('/').pop(), data: await inflateRaw(data) };
    throw new ErreurPatch("Méthode de compression du .zip non prise en charge : décompresse-le d'abord.");
  }

  // ---------- BPS ----------
  function appliquerBPS(src, patch) {
    if (patch[0] !== 0x42 || patch[1] !== 0x50 || patch[2] !== 0x53 || patch[3] !== 0x31)
      throw new ErreurPatch('Fichier de patch invalide.');
    let o = 4;
    const num = () => {
      let d = 0, s = 1;
      for (;;) {
        const x = patch[o++];
        d += (x & 0x7F) * s;
        if (x & 0x80) return d;
        s *= 128;
        d += s;
      }
    };
    const ns = num(), nt = num(), nm = num();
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

  // ---------- IPS ----------
  function appliquerIPS(src, patch) {
    const txt = String.fromCharCode(...patch.subarray(0, 5));
    if (txt !== 'PATCH') throw new ErreurPatch('Le patch IPS est invalide.');
    let out = new Uint8Array(src), o = 5;
    const grandir = n => { if (n > out.length) { const t = new Uint8Array(n); t.set(out); out = t; } };
    while (o + 3 <= patch.length) {
      if (patch[o] === 0x45 && patch[o + 1] === 0x4F && patch[o + 2] === 0x46) {   // « EOF »
        if (patch.length >= o + 6) out = out.slice(0, (patch[o + 3] << 16) | (patch[o + 4] << 8) | patch[o + 5]);
        return out;
      }
      const off = (patch[o] << 16) | (patch[o + 1] << 8) | patch[o + 2];
      const n = (patch[o + 3] << 8) | patch[o + 4]; o += 5;
      if (n) { grandir(off + n); out.set(patch.subarray(o, o + n), off); o += n; }
      else {
        const r = (patch[o] << 8) | patch[o + 1], v = patch[o + 2]; o += 3;
        grandir(off + r); out.fill(v, off, off + r);
      }
    }
    throw new ErreurPatch('Le patch IPS est incomplet.');
  }

  /* Prépare la ROM d'une cartouche : .zip, en-tête SMD de 512 octets, vérification du CRC. */
  async function patcherCartouche(file, patch, info, log) {
    let nom = file.name, data;
    if (nom.toLowerCase().endsWith('.zip')) {
      log("Lecture de l'archive .zip…");
      const z = await lireZip(file, ['.bin', '.md', '.gen', '.smd', '.68k', '.sms', '.gg', '.32x', '.sg', '.pce', '.gb', '.gbc']);
      nom = z.nom; data = z.data;
    } else {
      data = new Uint8Array(await file.arrayBuffer());
    }
    log('Vérification de la ROM…');
    let crc = crc32(data);
    if (crc !== parseInt(info.crc_source, 16) && data.length % 1024 === 512) {
      data = data.subarray(512);  // en-tête de copieur
      crc = crc32(data);
    }
    if (crc !== parseInt(info.crc_source, 16)) {
      const sortie = parseInt(info.crc_sortie, 16);
      if (crc === sortie) throw new ErreurPatch('Cette ROM est déjà patchée avec cette version.');
      throw new ErreurPatch(`Ce n'est pas la ROM attendue (CRC32 ${hex(crc)} au lieu de ${info.crc_source}). ` +
        'Choisis la ROM officielle sans modification.');
    }
    log('ROM reconnue. Application du patch…');
    if (info.format === 'recette') {        // dessins refaits à partir de la ROM du joueur (recette.js)
      let faite;
      try { faite = await Recette.appliquer(data, patch); }
      catch (e) { throw e instanceof Recette.ErreurRecette ? new ErreurPatch(e.message) : e; }
      log('Patch appliqué et vérifié.');
      return [{ blob: new Blob([faite], { type: 'application/octet-stream' }) }];
    }
    if (info.format === 'ips') {
      const out = appliquerIPS(data, patch);
      log('Patch appliqué.');
      return [{ blob: new Blob([out], { type: 'application/octet-stream' }) }];
    }
    const out = appliquerBPS(data, patch);
    if (crc32(out) !== parseInt(info.crc_sortie, 16)) throw new ErreurPatch('La vérification après le patch a échoué.');
    log('Patch appliqué et vérifié.');
    return [{ blob: new Blob([out], { type: 'application/octet-stream' }) }];
  }

  // ---------- SFCDFR01 (Mega CD) ----------
  const EDC = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let e = i;
    for (let k = 0; k < 8; k++) e = (e >>> 1) ^ (e & 1 ? 0xD8018001 : 0);
    EDC[i] = e >>> 0;
  }
  const FF = new Uint8Array(256), FB = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    const j = (i << 1) ^ (i & 0x80 ? 0x11D : 0);
    FF[i] = j & 0xFF; FB[i ^ FF[i]] = i;
  }
  function edc(u8, n) {
    let e = 0;
    for (let i = 0; i < n; i++) e = (e >>> 8) ^ EDC[(e ^ u8[i]) & 0xFF];
    return e >>> 0;
  }
  function ecc(sec, major, minor, mmul, minc, dst) {
    const size = major * minor;
    for (let mj = 0; mj < major; mj++) {
      let idx = (mj >> 1) * mmul + (mj & 1), a = 0, b = 0;
      for (let mn = 0; mn < minor; mn++) {
        const t = idx < 2340 ? sec[12 + idx] : 0;
        idx += minc; if (idx >= size) idx -= size;
        a ^= t; b ^= t; a = FF[a];
      }
      a = FB[FF[a] ^ b];
      sec[dst + mj] = a; sec[dst + mj + major] = a ^ b;
    }
  }
  function fixer(sec) {
    const e = edc(sec, 2064);
    sec[2064] = e & 0xFF; sec[2065] = (e >>> 8) & 0xFF; sec[2066] = (e >>> 16) & 0xFF; sec[2067] = e >>> 24;
    sec.fill(0, 2068, 2076);
    ecc(sec, 86, 24, 2, 86, 2076);
    ecc(sec, 52, 43, 86, 88, 2076 + 172);
  }
  async function inflate(u8) {
    const s = new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate'));
    return new Uint8Array(await new Response(s).arrayBuffer());
  }
  const sha1 = async u8 => new Uint8Array(await crypto.subtle.digest('SHA-1', u8));

  // lecture d'une archive .zip (méthodes « stockée » et « deflate ») : [{nom, donnees}]
  async function lireZip(u8) {
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let fin = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { fin = i; break; }
    if (fin < 0) throw new ErreurPatch('Archive des voix illisible.');
    const nb = dv.getUint16(fin + 10, true);
    let o = dv.getUint32(fin + 16, true);
    const res = [];
    for (let k = 0; k < nb; k++) {
      if (dv.getUint32(o, true) !== 0x02014b50) throw new ErreurPatch('Archive des voix illisible.');
      const methode = dv.getUint16(o + 10, true), tc = dv.getUint32(o + 20, true), tu = dv.getUint32(o + 24, true);
      const ln = dv.getUint16(o + 28, true), le = dv.getUint16(o + 30, true), lc = dv.getUint16(o + 32, true);
      const loc = dv.getUint32(o + 42, true);
      const nom = new TextDecoder().decode(u8.subarray(o + 46, o + 46 + ln));
      o += 46 + ln + le + lc;
      const debut = loc + 30 + dv.getUint16(loc + 26, true) + dv.getUint16(loc + 28, true);
      const brut = u8.subarray(debut, debut + tc);
      let donnees;
      if (methode === 0) donnees = brut;
      else if (methode === 8) {
        const s = new Blob([brut]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        donnees = new Uint8Array(await new Response(s).arrayBuffer());
      } else throw new ErreurPatch('Archive des voix : compression non gérée.');
      if (donnees.length !== tu) throw new ErreurPatch('Archive des voix abîmée.');
      res.push({ nom, donnees });
    }
    return res;
  }
  const msf = s => [Math.floor(s / 4500), Math.floor(s / 75) % 60, s % 75].map(x => String(x).padStart(2, '0')).join(':');
  const egal = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

  // piste de données d'une image en plusieurs fichiers : celle du 1er « FILE » du .cue, sinon « (Track 1) », sinon la 1re
  async function choisirPiste(fichiers) {
    const bins = fichiers.filter(f => /\.(bin|iso|img)$/i.test(f.name));
    if (bins.length < 2) return bins[0];
    for (const c of fichiers.filter(f => /\.cue$/i.test(f.name))) {
      const m = /^\s*FILE\s+"([^"]+)"/im.exec(await c.text());
      const b = m && bins.find(f => f.name === m[1]);
      if (b) return b;
    }
    return bins.find(f => /\(Track 0?1\)/i.test(f.name)) || bins[0];
  }

  // numéro du disque inscrit dans le premier secteur (ex. Saturn « GS-9175 ») : renvoie l'indice du code trouvé, ou -1
  async function reconnaitreDisque(fichiers, codes) {
    for (const f of fichiers.filter(f => /\.(bin|iso|img)$/i.test(f.name))) {
      const t = new Uint8Array(await f.slice(0, 2352).arrayBuffer());
      if (t.length < 272) continue;
      const brut = t[0] === 0 && t.subarray(1, 11).every(x => x === 0xFF) && t[11] === 0;
      const entete = new TextDecoder('latin1').decode(t.subarray(brut ? 16 : 0, (brut ? 16 : 0) + 256));
      const k = codes.findIndex(c => c && entete.includes(c));
      if (k >= 0) return k;
    }
    return -1;
  }

  async function patcherSFCD(fichiers, patchBrut, nomSortie, log, progres, voix, opts) {
    const jeu = (opts && opts.jeu) || 'Shining Force CD (USA)';
    const bin = await choisirPiste(fichiers);
    const cue = fichiers.find(f => /\.cue$/i.test(f.name));
    if (!bin) throw new ErreurPatch(`Choisis l'image .bin (ou .iso) de ${jeu}.`);
    const blob = await inflate(patchBrut);
    const dv = new DataView(blob.buffer);
    if (new TextDecoder().decode(blob.subarray(0, 8)) !== 'SFCDFR01') throw new ErreurPatch('Fichier de patch invalide.');
    let o = 8;
    const verifs = [];
    let n = dv.getUint32(o); o += 4;
    for (let i = 0; i < n; i++) {
      verifs.push({ lba: dv.getUint32(o), sz: dv.getUint32(o + 4), us: blob.subarray(o + 8, o + 28), fr: blob.subarray(o + 28, o + 48) });
      o += 48;
    }
    n = dv.getUint32(o); o += 4;
    const recs = [];
    for (let i = 0; i < n; i++) {
      const off = dv.getUint32(o), ln = dv.getUint32(o + 4); o += 8;
      recs.push({ off, data: blob.subarray(o, o + ln) }); o += ln;
    }

    const tete = new Uint8Array(await bin.slice(0, 16).arrayBuffer());
    const brut = tete[0] === 0 && tete.subarray(1, 11).every(x => x === 0xFF) && tete[11] === 0;
    const T = brut ? 2352 : 2048, B = brut ? 16 : 0;
    log(`Image : ${bin.name} (${brut ? 'BIN 2352' : 'ISO 2048'})`);

    // lecture des données utiles (2048 octets/secteur) dans une image ou un Blob
    async function lireISO(source, off, len) {
      const l0 = Math.floor(off / 2048), l1 = Math.floor((off + len - 1) / 2048);
      const raw = new Uint8Array(await source.slice(l0 * T, (l1 + 1) * T).arrayBuffer());
      const out = new Uint8Array(len);
      let w = 0;
      for (let l = l0; l <= l1; l++) {
        const r = l === l0 ? off % 2048 : 0;
        const k = Math.min(len - w, 2048 - r);
        out.set(raw.subarray((l - l0) * T + B + r, (l - l0) * T + B + r + k), w);
        w += k;
      }
      return out;
    }

    log("Vérification de l'image…");
    let deja = 0;
    for (const v of verifs) {
      const h = await sha1(await lireISO(bin, v.lba * 2048, v.sz));
      if (egal(h, v.fr)) deja++;
      else if (!egal(h, v.us)) throw new ErreurPatch(`Cette image ne correspond pas à ${jeu} d'origine (fichier au secteur ${v.lba} différent).`);
    }
    if (deja === verifs.length) throw new ErreurPatch('Cette image est déjà patchée avec cette version.');
    if (deja) throw new ErreurPatch(`Image déjà patchée (autre version) : repars de l'image d'origine de ${jeu}.`);
    progres(10);

    // secteurs touchés
    const lbas = new Set();
    for (const r of recs) {
      for (let l = Math.floor(r.off / 2048); l <= Math.floor((r.off + r.data.length - 1) / 2048); l++) lbas.add(l);
    }
    const liste = [...lbas].sort((a, b) => a - b);
    const secteurs = new Map();
    log(`Lecture de ${liste.length} secteurs…`);
    for (let i = 0; i < liste.length;) {
      let j = i;
      while (j + 1 < liste.length && liste[j + 1] === liste[j] + 1 && j - i < 255) j++;
      const raw = new Uint8Array(await bin.slice(liste[i] * T, (liste[j] + 1) * T).arrayBuffer());
      for (let k = i; k <= j; k++) secteurs.set(liste[k], raw.slice((k - i) * T, (k - i + 1) * T));
      i = j + 1;
    }
    progres(40);
    log('Application du patch…');
    for (const r of recs) {
      let i = 0;
      while (i < r.data.length) {
        const pos = r.off + i, l = Math.floor(pos / 2048), rr = pos % 2048;
        const k = Math.min(r.data.length - i, 2048 - rr);
        secteurs.get(l).set(r.data.subarray(i, i + k), B + rr);
        i += k;
      }
    }
    if (brut) {
      let c = 0;
      for (const s of secteurs.values()) {
        fixer(s);
        if (++c % 400 === 0) { progres(40 + 40 * c / secteurs.size); await new Promise(r => setTimeout(r)); }
      }
    }
    // image de sortie = morceaux de l'image d'origine + secteurs modifiés (aucune copie complète en mémoire)
    const parts = [];
    let prev = 0;
    for (const l of liste) {
      if (l * T > prev) parts.push(bin.slice(prev, l * T));
      parts.push(secteurs.get(l));
      prev = (l + 1) * T;
    }
    if (prev < bin.size) parts.push(bin.slice(prev));
    const sortie = new Blob(parts, { type: 'application/octet-stream' });
    // pistes audio des voix françaises (archive .zip publiée à côté du patch)
    let pistes = [];
    const langue = (voix && voix.langue) || 'françaises';
    if (voix && voix.url) {
      log(`Téléchargement des voix ${langue}…`);
      const r = await fetch(voix.url, { cache: 'no-store' });
      if (!r.ok) throw new ErreurPatch(`Les voix ${langue} sont introuvables sur le site. Réessaie plus tard.`);
      pistes = (await lireZip(new Uint8Array(await r.arrayBuffer())))
        .filter(f => /Piste (\d+)\)\.bin$/i.test(f.nom))
        .map(f => ({ num: +f.nom.match(/Piste (\d+)\)\.bin$/i)[1], donnees: f.donnees }));
      log(`Voix ${langue} : ${pistes.length} piste${pistes.length > 1 ? 's' : ''} audio.`);
    }
    progres(85);
    log('Vérification du résultat…');
    for (const v of verifs) {
      if (!egal(await sha1(await lireISO(sortie, v.lba * 2048, v.sz)), v.fr))
        throw new ErreurPatch(`La vérification après le patch a échoué (secteur ${v.lba}).`);
    }
    const nomBin = brut ? nomSortie : nomSortie.replace(/\.bin$/i, '.iso');
    const baseNom = nomBin.replace(/\.(bin|iso)$/i, '');
    // image complète (.bin unique, toutes les pistes) : les voix vont à la fin du .bin ; sinon, en fichiers à part
    const complete = brut && bin.size > 29194 * 2352;
    const ajoutCue = [], fichiersPistes = [];
    let imageFinale = sortie;
    if (pistes.length) {
      if (complete) {
        const morceaux = [sortie];
        let taille = sortie.size;
        for (const pi of pistes) {
          const debut = taille / 2352;
          ajoutCue.push(`    TRACK ${String(pi.num).padStart(2, '0')} AUDIO`, `      INDEX 00 ${msf(debut)}`, `      INDEX 01 ${msf(debut + 150)}`);
          morceaux.push(pi.donnees); taille += pi.donnees.length;
        }
        imageFinale = new Blob(morceaux, { type: 'application/octet-stream' });
        log(`Voix ${langue} ajoutées à la fin du .bin.`);
      } else {
        for (const pi of pistes) {
          const nom = `${baseNom} (Piste ${String(pi.num).padStart(2, '0')}).bin`;
          fichiersPistes.push({ blob: new Blob([pi.donnees], { type: 'application/octet-stream' }), nom });
          ajoutCue.push(`FILE "${nom}" BINARY`, `  TRACK ${String(pi.num).padStart(2, '0')} AUDIO`, '    INDEX 00 00:00:00', '    INDEX 01 00:02:00');
        }
        log(`Voix ${langue} : télécharge aussi les fichiers « (Piste NN).bin » et mets-les à côté du jeu.`);
      }
    }
    const res = [{ blob: imageFinale, nom: nomBin }];
    if (cue && brut) {
      const txt = await cue.text();
      const lignes = txt.split(/\r?\n/).map(l => (/^\s*FILE\s/i.test(l) && l.includes(bin.name)) ? l.replace(bin.name, nomBin) : l);
      while (lignes.length && !lignes[lignes.length - 1].trim()) lignes.pop();
      // « Jeu (Track 1).bin » -> « Jeu.cue » (image en pistes séparées)
      res.push({ blob: new Blob([lignes.concat(ajoutCue).join('\r\n') + '\r\n'], { type: 'text/plain' }), nom: baseNom.replace(/\s*\(Track 0?1\)$/i, '') + '.cue' });
      log('Fichier .cue créé' + (ajoutCue.length ? ` (avec les pistes des voix ${langue}) : ouvre ce .cue pour jouer.` : '.'));
    } else if (brut) {
      log(`Pense à copier ton .cue et à remplacer le nom du .bin par « ${nomBin} ».`);
      if (ajoutCue.length) log('Puis ajoute à la fin du .cue : ' + ajoutCue.map(l => l.trim()).join(' / '));
    } else if (ajoutCue.length) {
      log('Ajoute à la fin de ton .cue : ' + ajoutCue.map(l => l.trim()).join(' / '));
    }
    res.push(...fichiersPistes);
    progres(100);
    log('Patch appliqué et vérifié.');
    return res;
  }

  return { crc32, appliquerBPS, appliquerIPS, patcherCartouche, patcherSFCD, reconnaitreDisque, ErreurPatch };
})();
