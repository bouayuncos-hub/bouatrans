/* BOUA Trans — Fichiers en attente (hors ligne)
   Sans réseau, le scan ou la photo est gardé sur le téléphone ; la fiche est enregistrée tout de suite.
   Dès que le réseau revient, le fichier est envoyé et rattaché à sa fiche. */
import { toast } from './outils.js';
import { envoyerFichier, majChamp } from './cloud.js';

const BASE = 'boua-envois'; const BOITE = 'fichiers';
const ouvrir = () => new Promise((ok, ko) => {
  const r = indexedDB.open(BASE, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(BOITE, { keyPath: 'cle' });
  r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
});
const faire = async (mode, action) => { const db = await ouvrir(); return new Promise((ok, ko) => { const t = db.transaction(BOITE, mode); const r = action(t.objectStore(BOITE)); t.oncomplete = () => ok(r?.result); t.onerror = () => ko(t.error); }); };

export async function mettreEnAttente(fichier, dossier, col, id, champ) {
  await faire('readwrite', (s) => s.put({ cle: `${col}/${id}/${champ}`, blob: fichier, nom: fichier.name, type: fichier.type, dossier, col, id, champ, date: Date.now() }));
}
export const enAttente = () => faire('readonly', (s) => s.getAll()).catch(() => []);

let enCours = false;
export async function envoyerAttente() {
  if (enCours || !navigator.onLine || !('indexedDB' in window)) return;
  enCours = true;
  try {
    const l = await enAttente(); let n = 0;
    for (const x of l || []) {
      try {
        const f = await envoyerFichier(new File([x.blob], x.nom, { type: x.type }), x.dossier);
        await majChamp(x.col, x.id, x.champ, f);
        await faire('readwrite', (s) => s.delete(x.cle)); n++;
      } catch (e) { console.warn('[Envoi en attente]', x.nom, e); }
    }
    if (n) toast(`✔ ${n} fichier(s) envoyé(s) au retour du réseau`, 'success', 5000);
  } finally { enCours = false; }
}
window.addEventListener('online', () => setTimeout(envoyerAttente, 1500));
