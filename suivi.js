/* BOUA Trans — Page de suivi d'un transport pour le client : /t/{entreprise}.{code} */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import { getFirestore, doc, getDoc } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore-lite.js';
import { tr, traduirePage } from './langue.js';
import { $, esc, fmtDate } from './outils.js';
import { firebaseConfig } from './config.js';

const db = getFirestore(initializeApp(firebaseConfig));
const zone = $('#pp');
const [, cle = ''] = location.pathname.split('/').filter(Boolean);
const [owner, code] = cle.split('.');
traduirePage();
const ETAPES = [['route', '🚚', 'Chargé, en route'], ['arrive', '📍', 'Arrivé à destination'], ['livre', '✅', 'Livré']];
const quand = (s) => { if (!s) return ''; const [d, h] = s.split(' '); return `${fmtDate(d)}${h ? ` ${h}` : ''}`; };

async function montrer() {
  if (!/^[A-Za-z0-9]{10,60}$/.test(owner || '') || !/^[a-z2-7]{32}$/.test(code || '')) throw new Error('lien');
  const s = await getDoc(doc(db, 'users', owner, 'suivivoyage', code));
  if (!s.exists()) throw new Error('lien');
  const d = s.data(); const n = ETAPES.findIndex(([k]) => k === d.etat);
  $('#pp-nom').textContent = d.entreprise?.nom || 'BOUA Trans';
  document.title = `${tr('Suivi du transport')} – ${d.entreprise?.nom || 'BOUA Trans'}`;
  zone.innerHTML = `<section class="suivi">
    <h1>${tr('Suivi de votre transport')}</h1>
    <p class="suivi-trajet"><strong>${esc(d.origine)}</strong> → <strong>${esc(d.destination)}</strong></p>
    <ol class="suivi-etapes">${ETAPES.map(([k, ic, l], i) => `<li class="${i <= n ? 'fait' : ''}${i === n ? ' actuel' : ''}"><span>${ic}</span><div><strong>${tr(l)}</strong>${
      k === 'route' && d.depart ? `<small>${tr('Départ')} : ${quand(d.depart)}</small>` : k === 'arrive' && d.arrivee ? `<small>${quand(d.arrivee)}</small>` : k === 'livre' && d.recu ? `<small>${tr('Reçu par')} ${esc(d.recu)}</small>` : ''}</div></li>`).join('')}</ol>
    <p class="aide">${tr('Mis à jour le')} ${fmtDate(String(d.maj).slice(0, 10))} ${String(d.maj).slice(11, 16)} UTC</p>
    ${d.entreprise?.telephone ? `<p><a class="btn-primary" href="tel:${esc(String(d.entreprise.telephone).replace(/[^\d+]/g, ''))}">📞 ${tr('Appeler le transporteur')}</a></p>` : ''}
  </section>`;
}
montrer().catch((e) => {
  zone.innerHTML = `<div class="pp-attente"><h1>${tr(e.message === 'lien' ? 'Lien non valable' : 'Connexion impossible')}</h1><p>${tr(e.message === 'lien' ? 'Ce lien n’existe pas ou a été retiré. Demandez un nouveau lien à l’entreprise.' : 'Vérifiez votre connexion internet puis rechargez la page.')}</p></div>`;
});
