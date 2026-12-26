/* BOUA Trans — Export trimestriel pour la gestoría (Excel) + chaîne d'empreintes des factures
   Le fichier Excel est créé sur le téléphone (bibliothèque SheetJS hébergée sur le site). */
import { tr } from './langue.js';
import { $, today, nombre, arrondi, openModal, closeModal, toast, telecharger } from './outils.js';
import { donnees } from './cloud.js';
import { totaux } from './document.js';

const charger = () => (window.XLSX ? Promise.resolve() : new Promise((ok, ko) => {
  const s = Object.assign(document.createElement('script'), { src: '/vendor/xlsx.mini.min.js' });
  s.onload = ok; s.onerror = () => ko(new Error('Export Excel indisponible hors ligne la première fois.')); document.head.append(s);
}));
const TRIM = { 1: ['01', '03'], 2: ['04', '06'], 3: ['07', '09'], 4: ['10', '12'] };
const fin = (an, m) => `${an}-${m}-${new Date(+an, +m, 0).getDate()}`;
const emise = (f) => f.type === 'facture' && f.numero && !['brouillon'].includes(f.statut);
const STATUT = { envoyee: 'Emitida', payee: 'Cobrada', rectificative: 'Rectificativa', rectifiee: 'Rectificada' };

export function lignesExport(an, t) {
  const [m1, m2] = TRIM[t]; const de = `${an}-${m1}-01`; const a = fin(an, m2);
  const dans = (d) => (d || '') >= de && (d || '') <= a;
  const fact = donnees.factures.filter((f) => emise(f) && dans(f.date)).sort((x, y) => (x.numero || '').localeCompare(y.numero || ''));
  const dep = donnees.depenses.filter((d) => dans(d.date)).sort((x, y) => (x.date || '').localeCompare(y.date || ''));
  const F = fact.map((f) => { const s = totaux(f); return { 'Número': f.numero, 'Fecha': f.date, 'Cliente': f.client?.nom || '', 'NIF cliente': f.client?.nif || '', 'Base imponible': s.ht, 'IVA %': nombre(f.tva), 'Cuota IVA': s.tva, 'Retención IRPF': s.retenue, 'Total': s.ttc, 'A cobrar': s.net, 'Estado': STATUT[f.statut] || f.statut, 'Fecha de cobro': f.datePaiement || '', 'Huella (hash)': f.empreinte || '' }; });
  const D = dep.map((d) => { const ttc = nombre(d.montant); const base = arrondi(ttc / (1 + nombre(d.tva) / 100)); return { 'Fecha': d.date, 'Proveedor': d.fournisseur || '', 'Concepto': d.libelle || '', 'Categoría': d.categorie || '', 'Base imponible': base, 'IVA %': nombre(d.tva), 'Cuota IVA': arrondi(ttc - base), 'Total': ttc, 'Pago': d.paiement || '', 'Justificante': d.justificatif ? 'Sí' : 'No' }; });
  const som = (l, k) => arrondi(l.reduce((s, x) => s + nombre(x[k]), 0));
  const R = [
    { 'Concepto': `Periodo`, 'Importe': `${t}T ${an} (${de} → ${a})` },
    { 'Concepto': 'Número de facturas emitidas', 'Importe': F.length },
    { 'Concepto': 'Ingresos (base imponible)', 'Importe': som(F, 'Base imponible') },
    { 'Concepto': 'IVA repercutido (facturas)', 'Importe': som(F, 'Cuota IVA') },
    { 'Concepto': 'Retenciones IRPF soportadas', 'Importe': som(F, 'Retención IRPF') },
    { 'Concepto': 'Número de gastos', 'Importe': D.length },
    { 'Concepto': 'Gastos (base imponible)', 'Importe': som(D, 'Base imponible') },
    { 'Concepto': 'IVA soportado (gastos)', 'Importe': som(D, 'Cuota IVA') },
    { 'Concepto': 'Diferencia IVA (orientativa, modelo 303)', 'Importe': arrondi(som(F, 'Cuota IVA') - som(D, 'Cuota IVA')) },
    { 'Concepto': 'Rendimiento (ingresos − gastos)', 'Importe': arrondi(som(F, 'Base imponible') - som(D, 'Base imponible')) },
    { 'Concepto': 'Aviso', 'Importe': 'Cifras orientativas: la gestoría revisa y presenta los modelos.' }
  ];
  return { F, D, R, nom: `BOUA-Trans_${an}-${t}T_gestoria.xlsx` };
}

export async function exporterTrimestre(an, t) {
  await charger();
  const X = window.XLSX; const { F, D, R, nom } = lignesExport(an, t);
  const wb = X.utils.book_new();
  const feuille = (l, vide) => { const ws = X.utils.json_to_sheet(l.length ? l : [vide]); ws['!cols'] = Object.keys(l[0] || vide).map((k) => ({ wch: Math.max(12, k.length + 2) })); return ws; };
  X.utils.book_append_sheet(wb, feuille(R, { Concepto: '', Importe: '' }), 'Resumen');
  X.utils.book_append_sheet(wb, feuille(F, { 'Número': 'Sin facturas en este periodo' }), 'Facturas emitidas');
  X.utils.book_append_sheet(wb, feuille(D, { 'Fecha': 'Sin gastos en este periodo' }), 'Gastos');
  const out = X.write(wb, { bookType: 'xlsx', type: 'array' });
  telecharger(nom, new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  return { nom, factures: F.length, depenses: D.length };
}

export function ouvrirExport() {
  const an = +today().slice(0, 4); const t = Math.ceil(+today().slice(5, 7) / 3);
  const carte = openModal(`<h2 class="modal-titre">📊 ${tr('Export pour la gestoría')}</h2>
    <p class="aide">${tr('Un fichier Excel avec 3 feuilles : résumé (TVA, revenus, dépenses), factures émises et dépenses du trimestre.')}</p>
    <form id="form-gest" class="form-grid">
      <div class="form-field"><label for="g-an">${tr('Année')}</label><select id="g-an" class="input">${[an, an - 1, an - 2].map((x) => `<option>${x}</option>`).join('')}</select></div>
      <div class="form-field"><label for="g-t">${tr('Trimestre')}</label><select id="g-t" class="input">${[1, 2, 3, 4].map((x) => `<option value="${x}"${x === t ? ' selected' : ''}>${x}T (${tr(['janvier – mars', 'avril – juin', 'juillet – septembre', 'octobre – décembre'][x - 1])})</option>`).join('')}</select></div>
      <p class="aide large">${tr('Les chiffres sont indicatifs : la gestoría les vérifie avant de présenter les déclarations.')}</p>
      <div class="form-actions large"><button type="button" class="btn-secondary" data-action="close-modal">${tr('Annuler')}</button><button type="submit" class="btn-primary">⬇️ ${tr('Télécharger le fichier Excel')}</button></div>
    </form>`);
  const form = $('#form-gest', carte);
  form.onsubmit = async (e) => {
    e.preventDefault(); const b = $('[type=submit]', form); b.disabled = true;
    try { const r = await exporterTrimestre($('#g-an', form).value, $('#g-t', form).value); closeModal(); toast(tr('{f} facture(s) et {d} dépense(s) exportées.', { f: r.factures, d: r.depenses }), 'success', 6000); }
    catch (x) { toast(x.message || 'Export impossible.', 'error'); b.disabled = false; }
  };
}

/* ---------- Chaîne d'empreintes (préparation Verifactu) ----------
   Chaque facture émise reçoit une empreinte SHA-256 qui inclut celle de la précédente :
   modifier une facture après coup casserait la chaîne. Ce n'est pas une déclaration à l'AEAT. */
export async function empreinteFacture(f, e) {
  const prec = donnees.factures.filter((x) => x.empreinte && x.id !== f.id).sort((a, b) => (b.horodatage || '').localeCompare(a.horodatage || ''))[0];
  const s = totaux(f); const horodatage = new Date().toISOString();
  const texte = [e.nif || '', f.numero, f.date, f.statut === 'rectificative' ? 'R1' : 'F1', s.tva.toFixed(2), s.ttc.toFixed(2), prec?.empreinte || '', horodatage].join('|');
  const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texte)))].map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();
  return { empreinte: h, empreintePrecedente: prec?.empreinte || '', horodatage };
}
export const empreinteCourte = (f) => (f.empreinte ? `${f.empreinte.slice(0, 8)}…${f.empreinte.slice(-6)}` : '');
