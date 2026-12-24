/* BOUA Trans — Fichiers et messages reçus par « Partager » (WhatsApp, Galerie, Gmail…)
   Le service worker garde ce qui a été partagé ; ici on le montre puis on le range dans Documents. */
import { tr } from './langue.js';
import { $, esc, openModal, closeModal, toast, today } from './outils.js';
import { enregistrer, envoyerFichier } from './cloud.js';
import { CATS, categorieDe } from './medias.js';

const BOITE = 'boua-partage';
const taille = (o) => o > 1048576 ? `${(o / 1048576).toFixed(1)} Mo` : `${Math.max(1, Math.round(o / 1024))} Ko`;
const icone = (t) => /^image\//.test(t) ? '🖼️' : /pdf/.test(t) ? '📄' : /video/.test(t) ? '🎬' : /sheet|excel/.test(t) ? '📊' : /word|document/.test(t) ? '📝' : '📎';

async function lire() {
  if (!('caches' in window) || !(await caches.has(BOITE))) return null;
  const c = await caches.open(BOITE);
  const m = await c.match('/partage/meta'); if (!m) return null;
  const meta = await m.json(); const fichiers = [];
  for (const [i, f] of (meta.fichiers || []).entries()) {
    const r = await c.match(`/partage/f/${i}`);
    if (r) fichiers.push(new File([await r.blob()], f.nom || `fichier-${i + 1}`, { type: f.type || r.headers.get('Content-Type') || '' }));
  }
  const texte = [meta.titre, meta.texte, meta.lien].map((x) => String(x || '').trim()).filter((x, i, l) => x && l.indexOf(x) === i).join('\n');
  return (fichiers.length || texte) ? { fichiers, texte } : null;
}
const vider = () => caches.delete(BOITE).catch(() => {});

export async function recevoirPartage(aller) {
  let p; try { p = await lire(); } catch (e) { console.warn('[Partage]', e); return; }
  if (!p) return;
  const urls = [];
  const lignes = p.fichiers.map((f) => {
    const img = /^image\//.test(f.type) ? URL.createObjectURL(f) : ''; if (img) urls.push(img);
    return `<div class="piece-fichier">${img ? `<img src="${img}" alt="">` : `<span class="piece-icone">${icone(f.type)}</span>`}<span class="piece-nom"><strong>${esc(f.name)}</strong><small>${taille(f.size)} · ${esc(tr(categorieDe(f)))}</small></span></div>`;
  }).join('');
  const carte = openModal(`
    <h2 class="modal-titre">📥 ${tr('Reçu par partage')}</h2>
    <p class="aide">${tr('Vérifiez puis enregistrez : tout sera rangé dans Documents.')}</p>
    <form id="form-partage" class="form-grid">
      ${p.fichiers.length ? `<div class="large partage-liste">${lignes}</div>` : ''}
      <div class="form-field large"><label for="partage-titre">${tr(p.fichiers.length > 1 ? 'Titre (facultatif, sinon le nom de chaque fichier)' : 'Titre')}</label><input id="partage-titre" class="input" maxlength="200" value="${p.fichiers.length ? '' : esc(p.texte.split('\n')[0].slice(0, 80) || tr('Message'))}"></div>
      <div class="form-field"><label for="partage-cat">${tr('Catégorie')}</label><select id="partage-cat" class="input"><option value="">${tr('Automatique')}</option>${CATS.map(([v, l]) => `<option value="${esc(v)}">${esc(tr(l))}</option>`).join('')}</select></div>
      <div class="form-field"><label for="partage-date">${tr('Date')}</label><input id="partage-date" type="date" class="input" value="${today()}"></div>
      <div class="form-field large"><label for="partage-texte">${tr('Message / notes')}</label><textarea id="partage-texte" class="input" rows="4" maxlength="5000">${esc(p.texte)}</textarea></div>
      <p class="form-erreur large hidden" role="alert"></p>
      <div class="form-actions large"><button type="button" class="btn-secondary" data-partage="annuler">${tr('Ne pas garder')}</button><button type="submit" class="btn-primary">💾 ${tr('Enregistrer dans Documents')}</button></div>
    </form>`);
  const form = $('#form-partage', carte);
  const fin = () => { urls.forEach((u) => URL.revokeObjectURL(u)); vider(); };
  $('[data-partage=annuler]', form).onclick = () => { fin(); closeModal(); toast('Partage ignoré'); };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const b = $('[type=submit]', form); b.disabled = true;
    const titre = $('#partage-titre', form).value.trim(); const cat = $('#partage-cat', form).value;
    const date = $('#partage-date', form).value || today(); const notes = $('#partage-texte', form).value.trim();
    const base = { date, notes, source: 'partage', creeLe: new Date().toISOString() };
    let ok = 0; const ratés = [];
    try {
      if (!p.fichiers.length) {
        if (!notes && !titre) throw new Error('Rien à enregistrer.');
        enregistrer('documents', { ...base, titre: titre || notes.slice(0, 80), categorie: cat || 'Autre' }); ok = 1;
      }
      for (const [n, f] of p.fichiers.entries()) {
        b.textContent = `${tr('Envoi…')} ${n + 1} / ${p.fichiers.length}`;
        try {
          const fichier = await envoyerFichier(f, 'documents', (pc) => { b.textContent = `${tr('Envoi…')} ${n + 1} / ${p.fichiers.length} · ${pc} %`; });
          const nom = f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || f.name;
          enregistrer('documents', { ...base, titre: titre ? (p.fichiers.length > 1 ? `${titre} (${n + 1})` : titre) : nom, categorie: cat || categorieDe(f), fichier });
          ok++;
        } catch (err) { ratés.push(`${f.name} : ${tr(err.message || 'Envoi impossible.')}`); }
      }
    } catch (err) {
      const pe = $('.form-erreur', form); pe.textContent = tr(err.message); pe.classList.remove('hidden'); b.disabled = false; b.textContent = `💾 ${tr('Enregistrer dans Documents')}`; return;
    }
    if (ratés.length && !ok) { const pe = $('.form-erreur', form); pe.textContent = ratés.join(' — '); pe.classList.remove('hidden'); b.disabled = false; b.textContent = `💾 ${tr('Réessayer')}`; return; }
    fin(); closeModal();
    ratés.forEach((m) => toast(m, 'error', 8000));
    toast(tr('{n} élément(s) rangé(s) dans Documents.', { n: ok }), 'success', 5000);
    if (aller) aller('documents');
  };
}
