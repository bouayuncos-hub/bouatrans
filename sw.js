/* BOUA Trans — Fonctionnement hors ligne.
   Réseau d'abord (toujours la dernière version), cache en secours.
   Changez le numéro si vous ajoutez des fichiers à la liste. */
const CACHE = 'bouatrans-v20';
const FB = 'https://www.gstatic.com/firebasejs/10.14.1/';
const LOCAL = ['/', '/tailwind.css', '/style.css', '/app.js', '/cloud.js', '/vendor/qrcode.js', '/langues/es.js', '/langues/ar.js', '/langues/en.js', '/manifest.json', '/favicon.ico', '/icon.svg', '/menu.svg', '/polices/archivo.woff2', '/leaflet/leaflet.js', '/leaflet/leaflet.css', '/donnees-carte/villes.js', '/donnees-carte/pays.js', '/logo-192.png', '/logo-complet.webp',
  ...['ocr', 'verrou', 'envois', 'livraison', 'gestoria', 'partage', 'document', 'creneaux', 'liens', 'ressources', 'equipe', 'synchro', 'langue', 'config', 'travail', 'voyages', 'deca', 'pdf', 'reseaux', 'scanner', 'carburant', 'couts', 'carte', 'bilan', 'notifications', 'public', 'barre', 'outils', 'crud', 'gestion', 'factures', 'medias', 'tableau', 'parametres'].map((m) => `/${m}.js`)];
const FIREBASE = ['app', 'auth', 'firestore', 'storage'].map((m) => `${FB}firebase-${m}.js`);

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE)
    .then(async (c) => { await c.addAll(LOCAL); await c.addAll(FIREBASE).catch(() => {}); })
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k !== PARTAGE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

/* ---------- « Partager → BOUA Trans » (WhatsApp, Galerie, Gmail…) ----------
   Android envoie ici les fichiers et le texte partagés. On les garde de côté,
   puis l'application les montre après la connexion et les range dans Documents. */
const PARTAGE = 'boua-partage';
async function recevoirPartage(r) {
  try {
    const d = await r.formData();
    const fichiers = d.getAll('fichiers').filter((f) => f && typeof f !== 'string' && f.size);
    await caches.delete(PARTAGE);
    const c = await caches.open(PARTAGE);
    await Promise.all(fichiers.map((f, i) => c.put(`/partage/f/${i}`, new Response(f, { headers: { 'Content-Type': f.type || 'application/octet-stream' } }))));
    const meta = { titre: d.get('title') || '', texte: d.get('text') || '', lien: d.get('url') || '', date: Date.now(), fichiers: fichiers.map((f) => ({ nom: f.name || 'fichier', type: f.type || '' })) };
    await c.put('/partage/meta', new Response(JSON.stringify(meta), { headers: { 'Content-Type': 'application/json' } }));
  } catch (err) { console.warn('[Partage]', err); }
  return Response.redirect('/?partage=1#/documents', 303);
}

self.addEventListener('fetch', (e) => {
  const { request: r } = e;
  if (r.method === 'POST' && r.url.startsWith(self.location.origin) && new URL(r.url).pathname === '/partage') { e.respondWith(recevoirPartage(r)); return; }
  if (r.method !== 'GET') return;
  const local = r.url.startsWith(self.location.origin);
  const sdk = r.url.startsWith(FB);
  if (local && /^\/(d|api)\//.test(new URL(r.url).pathname)) return; // un DeCA vient toujours du serveur
  if (!local && !sdk) return; // Firebase gère lui-même ses données
  const garder = (rep) => { if (rep.ok) { const k = rep.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(r, k))); } return rep; };
  if (sdk) { e.respondWith(caches.match(r).then((c) => c || fetch(r).then(garder))); return; }
  e.respondWith(fetch(r).then(garder).catch(async () => (await caches.match(r)) || (r.mode === 'navigate' && !/^\/[psc]\//.test(new URL(r.url).pathname) && await caches.match('/')) || Response.error()));
});

/* ---------- Notifications envoyées par api/rappels.js ---------- */
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data.json(); } catch { /* message vide */ }
  e.waitUntil(self.registration.showNotification(d.titre || 'BOUA Trans', { body: d.texte || '', icon: '/logo-192.png', badge: '/favicon-48.png', tag: d.tag || 'boua', data: { url: d.url || '/' } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const u = new URL(e.notification.data?.url || '/', self.location.origin);
  if (u.origin !== self.location.origin) return;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((l) => {
    const c = l.find((x) => !/^\/(p|s|c)\//.test(new URL(x.url).pathname));
    return c ? c.focus().then((x) => x.navigate(u.href)).catch(() => self.clients.openWindow(u.href)) : self.clients.openWindow(u.href);
  }));
});
