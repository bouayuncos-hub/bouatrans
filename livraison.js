/* BOUA Trans — Livraison signée sur le téléphone + lien de suivi pour le client */
import { tr } from './langue.js';
import { $, esc, fmtDate, openModal, closeModal, toast } from './outils.js';
import { donnees, enregistrer, publierSuivi, espaceId } from './cloud.js';

const heure = () => new Date().toTimeString().slice(0, 5);
const code32 = () => { const a = 'abcdefghijklmnopqrstuvwxyz234567'; return [...crypto.getRandomValues(new Uint8Array(32))].map((x) => a[x % 32]).join(''); };
const position = () => new Promise((ok) => {
  if (!navigator.geolocation) return ok(null);
  navigator.geolocation.getCurrentPosition((p) => ok({ lat: +p.coords.latitude.toFixed(5), lng: +p.coords.longitude.toFixed(5), precision: Math.round(p.coords.accuracy) }), () => ok(null), { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 });
});

/* ---------- Signature ---------- */
function pave(canvas) {
  const g = canvas.getContext('2d'); let trace = false; let vide = true; let dernier = null;
  const ajuster = () => { const r = canvas.getBoundingClientRect(); const k = devicePixelRatio || 1; canvas.width = r.width * k; canvas.height = r.height * k; g.setTransform(k, 0, 0, k, 0, 0); g.fillStyle = '#fff'; g.fillRect(0, 0, r.width, r.height); g.lineWidth = 2.6; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#0f2a4a'; vide = true; };
  const point = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  canvas.onpointerdown = (e) => { canvas.setPointerCapture(e.pointerId); trace = true; dernier = point(e); vide = false; };
  canvas.onpointermove = (e) => { if (!trace) return; const p = point(e); g.beginPath(); g.moveTo(...dernier); g.lineTo(...p); g.stroke(); dernier = p; };
  canvas.onpointerup = canvas.onpointercancel = () => { trace = false; };
  requestAnimationFrame(ajuster);
  return { effacer: ajuster, vide: () => vide, image: () => { const c = document.createElement('canvas'); const k = Math.min(1, 700 / canvas.width); c.width = canvas.width * k; c.height = canvas.height * k; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(canvas, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.75); } };
}

export function faireSigner(v, apres = () => {}) {
  const carte = openModal(`<h2 class="modal-titre">✍️ ${tr('Livraison')} : ${esc(v.origine)} → ${esc(v.destination)}</h2>
    <p class="aide">${tr('Le destinataire écrit son nom et signe avec le doigt. L’heure et la position sont ajoutées toutes seules.')}</p>
    <form id="form-signe" class="form-grid">
      <div class="form-field"><label for="sg-nom">${tr('Nom de la personne qui reçoit')} *</label><input id="sg-nom" class="input" maxlength="120" required autocomplete="off"></div>
      <div class="form-field"><label for="sg-dni">${tr('DNI / pièce d’identité (facultatif)')}</label><input id="sg-dni" class="input" maxlength="40" autocomplete="off"></div>
      <div class="form-field large"><label for="sg-obs">${tr('Réserves (colis abîmés, manquants…)')}</label><input id="sg-obs" class="input" maxlength="300"></div>
      <div class="form-field large"><label>${tr('Signature')} *</label><canvas class="signature-pave" aria-label="${tr('Zone de signature')}"></canvas>
        <div class="btn-row"><button type="button" class="btn-secondary btn-sm" data-sg="effacer">↺ ${tr('Effacer')}</button></div></div>
      <p class="form-erreur large hidden" role="alert"></p>
      <div class="form-actions large"><button type="button" class="btn-secondary" data-action="close-modal">${tr('Annuler')}</button><button type="submit" class="btn-primary">✔ ${tr('Valider la livraison')}</button></div>
    </form>`, { large: true });
  const form = $('#form-signe', carte); const p = pave($('.signature-pave', form));
  $('[data-sg=effacer]', form).onclick = () => p.effacer();
  const pos = position();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const err = $('.form-erreur', form); const nom = $('#sg-nom', form).value.trim();
    if (!nom || p.vide()) { err.textContent = tr(!nom ? 'Écrivez le nom de la personne qui reçoit.' : 'La signature est vide.'); err.classList.remove('hidden'); return; }
    const b = $('[type=submit]', form); b.disabled = true; b.textContent = tr('Position GPS…');
    const ou = await pos;
    const livraison = { nom, dni: $('#sg-dni', form).value.trim(), reserves: $('#sg-obs', form).value.trim(), signature: p.image(), le: new Date().toISOString(), ...(ou || {}) };
    const fin = v.finDate ? {} : { finDate: livraison.le.slice(0, 10), finHeure: heure() };
    const nv = { ...v, ...fin, livraison };
    enregistrer('voyages', nv); majSuivi(nv);
    closeModal(); toast('Livraison signée et enregistrée', 'success', 5000);
    if (fin.finDate) toast('Pensez à écrire les kilomètres d’arrivée (bouton « Terminer » ou « Modifier »).', '', 8000);
    apres(nv);
  };
}

export function voirLivraison(v) {
  const l = v.livraison; if (!l) return;
  const carte = (l.lat != null) ? `<a href="https://www.openstreetmap.org/?mlat=${l.lat}&mlon=${l.lng}#map=16/${l.lat}/${l.lng}" target="_blank" rel="noopener">📍 ${l.lat}, ${l.lng}</a>${l.precision ? ` (± ${l.precision} m)` : ''}` : tr('Position non disponible');
  openModal(`<div class="bon-livraison" id="bon-livraison">
    <h2 class="modal-titre">🧾 ${tr('Bon de livraison signé')}</h2>
    <p><strong>${esc(donnees.entreprise.nom || 'BOUA Trans')}</strong>${donnees.entreprise.nif ? ` · NIF ${esc(donnees.entreprise.nif)}` : ''}</p>
    <p>${tr('Trajet')} : <strong>${esc(v.origine)} → ${esc(v.destination)}</strong>${v.chargeur ? ` · ${esc(v.chargeur)}` : ''}</p>
    <p>${tr('Départ')} : ${fmtDate(v.date)} ${esc(v.heure || '')}${v.plaque ? ` · ${esc(v.plaque)}` : ''}</p>
    <p>${tr('Livré le')} : <strong>${fmtDate(l.le.slice(0, 10))} ${new Date(l.le).toTimeString().slice(0, 5)}</strong></p>
    <p>${tr('Reçu par')} : <strong>${esc(l.nom)}</strong>${l.dni ? ` · ${esc(l.dni)}` : ''}</p>
    ${l.reserves ? `<p>${tr('Réserves')} : ${esc(l.reserves)}</p>` : `<p>${tr('Sans réserves')}</p>`}
    <p>${carte}</p>
    <img src="${l.signature}" alt="${tr('Signature')}" class="signature-image">
  </div>
  <div class="form-actions"><button type="button" class="btn-secondary" data-action="close-modal">${tr('Fermer')}</button><button type="button" class="btn-primary" data-bl="imprimer">🖨️ ${tr('Imprimer ou PDF')}</button></div>`, { large: true });
  document.querySelector('[data-bl=imprimer]').onclick = () => {
    const w = window.open('', '_blank'); if (!w) return;
    w.document.write(`<!doctype html><meta charset="utf-8"><title>${tr('Bon de livraison')}</title><style>body{font:15px system-ui;margin:32px;color:#111}img{max-width:420px;border:1px solid #ccc;margin-top:8px}a{color:#111}</style>${document.getElementById('bon-livraison').innerHTML}`);
    w.document.close(); w.focus(); setTimeout(() => w.print(), 300);
  };
}

/* ---------- Suivi client : page publique avec un code secret ---------- */
const etatDe = (v) => (v.livraison ? 'livre' : v.finDate ? 'arrive' : 'route');
function donneesSuivi(v) {
  const e = donnees.entreprise;
  return { entreprise: { nom: e.nom || 'BOUA Trans', telephone: e.telephone || '' }, origine: v.origine || '', destination: v.destination || '', depart: `${v.date || ''} ${v.heure || ''}`.trim(),
    arrivee: v.finDate ? `${v.finDate} ${v.finHeure || ''}`.trim() : '', etat: etatDe(v), recu: v.livraison ? v.livraison.nom : '', maj: new Date().toISOString() };
}
export function majSuivi(v) { if (v.suivi) publierSuivi(v.suivi, donneesSuivi(v)); }
export const lienSuivi = (code) => `${location.origin}/t/${espaceId()}.${code}`;

export async function partagerSuivi(v) {
  let code = v.suivi;
  if (!code) { code = code32(); const nv = { ...v, suivi: code }; enregistrer('voyages', nv, { silencieux: true }); v = nv; }
  majSuivi(v);
  const url = lienSuivi(code);
  const texte = `${tr('Suivi de votre transport')} ${v.origine} → ${v.destination} : ${url}`;
  openModal(`<h2 class="modal-titre">📍 ${tr('Lien de suivi pour le client')}</h2>
    <p class="aide">${tr('Le client voit seulement ce trajet : en route, arrivé ou livré. Il ne voit ni vos prix ni vos autres voyages.')}</p>
    <input class="input" readonly value="${esc(url)}"   aria-label="${tr('Lien de suivi')}">
    <div class="btn-row espace">
      <a class="btn-primary" href="https://wa.me/?text=${encodeURIComponent(texte)}" target="_blank" rel="noopener">💬 WhatsApp</a>
      <button type="button" class="btn-secondary" data-su="copier">📋 ${tr('Copier')}</button>
      ${navigator.share ? `<button type="button" class="btn-secondary" data-su="partager">📤 ${tr('Partager')}</button>` : ''}
      <a class="btn-secondary" href="${esc(url)}" target="_blank" rel="noopener">👁️ ${tr('Voir')}</a>
    </div>`);
  document.querySelector('[data-su=copier]').onclick = () => navigator.clipboard?.writeText(url).then(() => toast('Lien copié', 'success'));
  const s = document.querySelector('[data-su=partager]'); if (s) s.onclick = () => navigator.share({ title: tr('Suivi de votre transport'), text: texte }).catch(() => {});
}
