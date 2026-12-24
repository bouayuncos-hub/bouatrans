/* BOUA Trans — Formulaires et listes réutilisés par tous les modules */
import { tr } from './langue.js';
import { $, esc, openModal, closeModal, toast, table, bouton, exportCSV, nombre } from './outils.js';
import { scannerVersChamp } from './scanner.js';
import { donnees, enregistrer, mettreCorbeille, peutModifier, envoyerFichier, supprimerFichier, urlFichier } from './cloud.js';

/* ---------- Pièce jointe : Scanner, Photo ou Fichier, avec aperçu ----------
   Le vrai champ fichier reste caché : le scan, la photo ou le fichier choisi le remplissent. */
const icone = (t) => /^image\//.test(t) ? '🖼️' : /pdf/.test(t) ? '📄' : /video/.test(t) ? '🎬' : /sheet|excel/.test(t) ? '📊' : /word|document/.test(t) ? '📝' : '📎';
const taille = (o) => o > 1048576 ? `${(o / 1048576).toFixed(1)} Mo` : `${Math.max(1, Math.round(o / 1024))} Ko`;
export function remplirPiece(input, f) {
  const dt = new DataTransfer(); if (f) dt.items.add(f); input.files = dt.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
}
function montrerPiece(input) {
  const zone = input.closest('.piece'); if (!zone) return;
  const ap = zone.querySelector('.piece-apercu'); const f = input.files[0];
  if (ap._url) { URL.revokeObjectURL(ap._url); ap._url = null; }
  zone.classList.toggle('pleine', !!f);
  if (!f) { ap.innerHTML = ap.dataset.actuel || ''; return; }
  const img = /^image\//.test(f.type) ? (ap._url = URL.createObjectURL(f)) : '';
  ap.innerHTML = `<div class="piece-fichier">${img ? `<img src="${img}" alt="">` : `<span class="piece-icone">${icone(f.type)}</span>`}<span class="piece-nom"><strong>${esc(f.name)}</strong><small>✅ ${tr('Prêt')} · ${taille(f.size)}</small></span><button type="button" class="piece-x" data-piece-x aria-label="${tr('Retirer')}">✕</button></div>`;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-scan], [data-photo], [data-choisir], [data-piece-x]'); if (!b) return;
  const zone = b.closest('.piece'); const form = b.closest('form');
  if (b.dataset.scan != null) { const i = form?.elements[b.dataset.scan]; if (i) scannerVersChamp(i, `scan-${b.dataset.scan}`); return; }
  if (b.dataset.photo != null) { zone?.querySelector('.piece-camera')?.click(); return; }
  if (b.dataset.choisir != null) { form?.elements[b.dataset.choisir]?.click(); return; }
  if (b.dataset.pieceX != null) { const i = zone?.querySelector('.piece-vrai'); if (i) remplirPiece(i, null); }
});
document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.classList?.contains('piece-camera')) { const f = t.files[0]; t.value = ''; const i = t.closest('.piece')?.querySelector('.piece-vrai'); if (f && i) remplirPiece(i, new File([f], `scan-photo-${new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-')}.jpg`, { type: f.type || 'image/jpeg' })); return; }
  if (t.classList?.contains('piece-vrai')) montrerPiece(t);
});
// Glisser-déposer un fichier sur la zone
document.addEventListener('dragover', (e) => { const z = e.target.closest?.('.piece'); if (z) { e.preventDefault(); z.classList.add('survol'); } });
document.addEventListener('dragleave', (e) => e.target.closest?.('.piece')?.classList.remove('survol'));
document.addEventListener('drop', (e) => { const z = e.target.closest?.('.piece'); if (!z) return; e.preventDefault(); z.classList.remove('survol'); const f = e.dataTransfer.files[0]; if (f) remplirPiece(z.querySelector('.piece-vrai'), f); });

// Actions permises à un employé qui peut seulement consulter
const LECTURE = ['csv', 'voir', 'fichier', 'lire', 'vue', 'mois', 'album', 'partager', 'dossier', 'carte', 'carteUn'];

const options = (c, v) => (typeof c.options === 'function' ? c.options() : c.options)
  .map(([val, lab]) => `<option value="${esc(val)}" ${String(val) === String(v ?? '') ? 'selected' : ''}>${esc(c.brut ? lab : tr(lab))}</option>`).join('');

export function champHtml(c, v) {
  const attrs = `name="${c.n}" id="f-${c.n}" class="input" ${c.req ? 'required' : ''}`;
  let html;
  if (c.t === 'select') html = `<select ${attrs}>${options(c, v)}</select>`;
  else if (c.t === 'textarea') html = `<textarea ${attrs} maxlength="${c.max || 5000}" rows="${c.rows || 3}">${esc(v)}</textarea>`;
  else if (c.t === 'file') {
    const actuel = v ? `<div class="piece-fichier actuel"><span class="piece-icone">${icone(v.type || '')}</span><span class="piece-nom"><strong>${esc(v.nom)}</strong><small>${tr('Fichier actuel')}</small></span></div>` : '';
    const photo = !c.accept || /image/.test(c.accept);
    html = `<div class="piece">
      <input type="file" ${attrs.replace('class="input"', 'class="input piece-vrai visuel-cache"')} tabindex="-1" accept="${c.accept || ''}">
      ${photo ? '<input type="file" class="piece-camera visuel-cache" accept="image/*" capture="environment" tabindex="-1" aria-hidden="true">' : ''}
      <div class="piece-boutons">
        <button type="button" class="piece-btn" data-scan="${c.n}"><span>📄</span>${tr('Scanner')}</button>
        ${photo ? `<button type="button" class="piece-btn" data-photo="${c.n}"><span>📷</span>${tr('Photo')}</button>` : ''}
        <button type="button" class="piece-btn" data-choisir="${c.n}"><span>📁</span>${tr('Fichier')}</button>
      </div>
      <div class="piece-apercu" aria-live="polite" data-actuel="${esc(actuel)}">${actuel}</div>
    </div>`;
  }
  else if (c.t === 'number') html = `<input type="number" ${attrs} step="${c.step || '0.01'}" ${c.min != null ? `min="${c.min}"` : ''} ${c.maxi != null ? `max="${c.maxi}"` : ''} inputmode="decimal" value="${esc(v)}">`;
  else html = `<input type="${c.t || 'text'}" ${attrs} maxlength="${c.max || 200}" value="${esc(v)}">`;
  return `<div class="form-field ${c.large ? 'large' : ''}"><label for="f-${c.n}">${esc(tr(c.l))}${c.req ? ' *' : ''}</label>${html}</div>`;
}

export function lireFormulaire(form, champs) {
  const out = {};
  for (const c of champs) {
    if (c.t === 'file') continue;
    const v = form.elements[c.n].value.trim();
    out[c.n] = c.t === 'number' ? nombre(v) : v;
  }
  return out;
}

/* Ouvre un formulaire. valider(valeurs) renvoie un message d'erreur ou rien. */
export function formulaire({ titre, champs, valeur = {}, dossier = 'documents', valider, surEnvoi }) {
  const carte = openModal(`
    <h2 class="modal-titre">${esc(titre)}</h2>
    <form id="form-item" class="form-grid">
      ${champs.map((c) => champHtml(c, valeur[c.n] ?? (typeof c.def === 'function' ? c.def() : c.def))).join('')}
      <p class="form-erreur large hidden" role="alert"></p>
      <div class="form-actions large">
        <button type="button" class="btn-secondary" data-action="close-modal">${tr('Annuler')}</button>
        <button type="submit" class="btn-primary">${tr('Enregistrer')}</button>
      </div>
    </form>`);
  const form = $('#form-item', carte);
  const erreur = (m) => { const p = $('.form-erreur', form); p.textContent = tr(m || ''); p.classList.toggle('hidden', !m); };
  form.onsubmit = async (e) => {
    e.preventDefault();
    erreur('');
    const v = { ...valeur, ...lireFormulaire(form, champs) };
    const vide = champs.find((c) => c.req && c.t !== 'file' && v[c.n] === '');
    if (vide) return erreur(tr('Le champ « {champ} » est obligatoire.', { champ: tr(vide.l) }));
    const pb = valider && valider(v);
    if (pb) return erreur(pb);
    const btn = $('[type=submit]', form);
    btn.disabled = true;
    try {
      for (const c of champs.filter((x) => x.t === 'file')) {
        const f = form.elements[c.n].files[0];
        if (!f) continue;
        btn.textContent = tr('Envoi…');
        const neuf = await envoyerFichier(f, dossier, (p) => { btn.textContent = `${tr('Envoi…')} ${p} %`; });
        if (valeur[c.n]) supprimerFichier(valeur[c.n]);
        v[c.n] = neuf;
      }
      if (!form.isConnected) { champs.filter((c) => c.t === 'file' && v[c.n] !== valeur[c.n]).forEach((c) => supprimerFichier(v[c.n])); return; }
      closeModal();
      surEnvoi(v);
    } catch (err) {
      erreur(err.message || 'Enregistrement impossible.');
      btn.disabled = false; btn.textContent = tr('Enregistrer');
    }
  };
}

export async function ouvrirFichier(f) {
  const onglet = window.open('', '_blank'); // ouvert tout de suite, sinon le navigateur le bloque
  try {
    const url = await urlFichier(f);
    if (!url) throw new Error('absent');
    if (onglet) { onglet.opener = null; onglet.location.href = url; } else location.href = url;
  } catch {
    if (onglet) onglet.close();
    toast('Fichier indisponible. Vérifiez votre connexion.', 'error');
  }
}

/* Crée un module complet : liste, recherche, filtre, ajout, modification, suppression, CSV */
// Défilement infini : on affiche les lignes par paquets, le paquet suivant arrive en approchant du bas
export const PAQUET = 30;
export function suiteInfinie(zone, reste, plus) {
  if (!reste) return;
  const s = document.createElement('div'); s.className = 'infini';
  s.innerHTML = `<button type="button" class="btn-secondary btn-sm">${tr('Afficher plus ({n} restants)', { n: reste })}</button>`;
  zone.append(s);
  const obs = 'IntersectionObserver' in window && new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { obs.disconnect(); plus(); } }, { rootMargin: '400px' });
  if (obs) obs.observe(s);
  s.firstChild.onclick = () => { if (obs) obs.disconnect(); plus(); };
}
export function creerModule(def) {
  let montres = PAQUET;
  let recherche = '';
  let filtre = '';
  let zone = null;
  const { col } = def;

  const lignes = () => {
    const q = recherche.toLowerCase();
    const source = def.source && def.source(filtre);
    return [...(source || donnees[col])]
      .filter((r) => source || !filtre || (def.filtre.test ? def.filtre.test(r, filtre) : def.filtre.valeur(r) === filtre))
      .filter((r) => !def.garder || def.garder(r))
      .filter((r) => !q || def.texte(r).toLowerCase().includes(q))
      .sort(def.tri);
  };
  const api = {
    titre: def.titre,
    element: (id) => donnees[col].find((x) => x.id === id),
    ouvrir(valeur) {
      formulaire({
        titre: `${tr(valeur?.id ? 'Modifier' : 'Ajouter')} : ${tr(def.singulier)}`,
        champs: def.champs, valeur: valeur || {}, dossier: col, valider: def.valider,
        surEnvoi(v) {
          if (!v.id) v.creeLe = new Date().toISOString();
          enregistrer(col, def.avantEnvoi ? def.avantEnvoi(v) : v);
          toast('Enregistré', 'success');
        }
      });
    },
    effacer(r) {
      if (!confirm(tr('Mettre « {nom} » à la corbeille ?', { nom: def.nom(r) }))) return false;
      mettreCorbeille(col, r);
      toast('Déplacé dans la corbeille', 'success');
      return true;
    },
    rafraichir() {
      if (!zone || !zone.isConnected) return;
      const rs = lignes();
      const vide = recherche || filtre ? 'Aucun résultat pour cette recherche.' : def.vide;
      $('#compte', zone).textContent = donnees[col].length;
      const vus = rs.slice(0, montres);
      $('#liste', zone).innerHTML = (def.haut ? def.haut() : '') + ((def.liste && def.liste(vus, vide, rs)) ?? table(vus, [
        ...def.colonnes,
        { label: 'Actions', render: (r) => `<div class="actions">${def.actions ? def.actions(r) : ''}${def.standard && !def.standard(r) ? '' : bouton('modifier', r.id, '✏️', 'Modifier') + bouton('supprimer', r.id, '🗑️', 'Supprimer', 'danger')}</div>` }
      ], vide));
      suiteInfinie($('#liste', zone), rs.length - vus.length, () => { montres += PAQUET; api.rafraichir(); });
      if (def.apres) def.apres($('#liste', zone));
    },
    rendre(el) {
      zone = el; recherche = ''; filtre = ''; montres = PAQUET;
      const lecture = !peutModifier(col);
      el.classList.toggle('lecture', lecture);
      el.innerHTML = `
        <div class="section-head">
          <h2>${def.icone} ${esc(tr(def.titre))} <span class="compteur" id="compte"></span></h2>
          <div class="btn-row">
            ${def.csv ? `<button type="button" class="btn-secondary btn-sm" data-do="csv">${tr('⬇️ CSV')}</button>` : ''}
            ${def.plus || ''}
            ${def.boutons || `<button type="button" class="btn-primary btn-sm" data-do="ajouter">${tr('➕ Ajouter')}</button>`}
          </div>
        </div>
        <div class="filtres">
          <input type="search" id="recherche" class="input" placeholder="${tr('Rechercher…')}" aria-label="${tr('Rechercher')}">
          ${def.filtre ? `<select id="filtre" class="input" aria-label="${tr('Filtrer')}"><option value="">${esc(tr(def.filtre.tous))}</option>${def.filtre.options.map(([v, l, brut]) => `<option value="${esc(v)}">${esc((brut ? l : tr(l)))}</option>`).join('')}</select>` : ''}
        </div>
        <div id="liste"></div>`;
      $('#recherche', el).oninput = (e) => { recherche = e.target.value.trim(); montres = PAQUET; api.rafraichir(); };
      if (def.filtre) $('#filtre', el).onchange = (e) => { filtre = e.target.value; montres = PAQUET; api.rafraichir(); };
      el.onclick = (e) => {
        const b = e.target.closest('[data-do]');
        if (!b) return;
        const r = donnees[col].find((x) => x.id === b.dataset.id) || (def.source && def.source(filtre)?.find((x) => x.id === b.dataset.id));
        const a = b.dataset.do;
        if (lecture && !LECTURE.includes(a)) return;
        if (def.faire && def.faire(a, r, api, b)) return;
        if (a === 'ajouter') return api.ouvrir();
        if (a === 'csv' && def.csv) return exportCSV(col, def.csv.map((c) => c[0]), lignes().map((x) => def.csv.map((c) => c[1](x))));
        if (!r) return;
        if (a === 'modifier') api.ouvrir(r);
        if (a === 'supprimer') api.effacer(r);
      };
      api.rafraichir();
    }
  };
  return api;
}
