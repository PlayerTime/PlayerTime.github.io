// Garde l'émulateur sur le téléphone : après la première visite, il marche hors ligne.
// Changer VERSION à chaque mise à jour (et VERSION_APPLI dans emu.js) des fichiers pour que les téléphones la récupèrent.
const VERSION = 'pt-emu-35';
const FICHIERS = [
  './', 'index.html', 'emu.css', 'emu.js', 'manifest.webmanifest', 'licences.html',
  '../recette.js',   // patchs « .recette » (dessins refaits à partir de la ROM du joueur), partagé avec le site
  'icone-192.png', 'icone-512.png', 'icone-maskable.png', 'icone-apple.png',
  'blastem/blastem.sdk.js', 'blastem/blastem.controls.js', 'blastem/blastem.options.js',
  'blastem/blastem.video.js', 'blastem/engine-specs.js', 'blastem/blastem.js', 'blastem/blastem-pt.js', 'kit-psta.js',
  'blastem/blastem.wasm.gz',
  'bios_playertime/bios_mega_cd_playertime.bin',
  'retro/retro.js', 'retro/en_ligne.js', 'retro/imprimante.js', 'retro/picodrive.js', 'retro/picodrive.wasm',
];
// Les autres cœurs (Game Boy, PC Engine, Super Nintendo) sont gardés au premier lancement d'un de leurs jeux.
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FICHIERS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((cles) => Promise.all(cles.filter((k) => k.startsWith('pt-emu-') && k !== VERSION && k !== 'pt-emu-donnees').map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const racineSite = new URL('../', self.registration.scope).pathname;
  // Liste des traductions, patchs, jeux gratuits et vignettes du site : on prend la version en ligne, et on garde une copie
  // pour pouvoir encore patcher et reconnaître les jeux sans connexion.
  if (url.pathname === racineSite + 'data/projets.json' || url.pathname.startsWith(racineSite + 'patchs/') || url.pathname.startsWith(racineSite + 'kits/')
      || url.pathname === racineSite + 'emulateur/jeux-gratuits.json' || url.pathname.startsWith(racineSite + 'images/')) {
    e.respondWith(
      fetch(e.request).then((r) => {
        if (r.ok) { const copie = r.clone(); caches.open('pt-emu-donnees').then((c) => c.put(url.pathname, copie)); }
        return r;
      }).catch(() => caches.open('pt-emu-donnees').then((c) => c.match(url.pathname)).then((r) => r || Response.error()))
    );
    return;
  }
  // recette.js est à la racine du site (hors du dossier de l'émulateur) : version en ligne d'abord, copie gardée pour le hors ligne
  if (url.pathname === racineSite + 'recette.js') {
    e.respondWith(
      fetch(e.request).then((r) => {
        if (r.ok) { const copie = r.clone(); caches.open(VERSION).then((c) => c.put(racineSite + 'recette.js', copie)); }
        return r;
      }).catch(() => caches.match(racineSite + 'recette.js', { ignoreSearch: true }).then((r) => r || Response.error()))
    );
    return;
  }
  if (!url.pathname.startsWith(new URL('./', self.registration.scope).pathname)) return;
  if (url.pathname.startsWith(new URL('retro/', self.registration.scope).pathname)) {
    e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((r) => r || fetch(e.request).then((rep) => {
      if (rep.ok) { const copie = rep.clone(); caches.open(VERSION).then((c) => c.put(e.request, copie)); }
      return rep;
    })));
    return;
  }
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then((r) => r || fetch(e.request))
  );
});
