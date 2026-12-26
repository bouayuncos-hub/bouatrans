/* BOUA Trans — Lecture automatique des tickets, factures et albaranes
   Tout se passe sur le téléphone (Tesseract, gratuit, sans compte) : la photo n'est envoyée à personne.
   La première fois, le moteur de lecture (~3 Mo) est téléchargé puis gardé en cache. */
const VERSION = '5.1.1';
const CDN = 'https://cdn.jsdelivr.net/npm';
let moteur = null; let suivre = () => {};

function chargerScript() {
  if (window.Tesseract) return Promise.resolve();
  return new Promise((ok, ko) => {
    const s = Object.assign(document.createElement('script'), { src: `${CDN}/tesseract.js@${VERSION}/dist/tesseract.min.js`, crossOrigin: 'anonymous' });
    s.onload = ok; s.onerror = () => ko(new Error('Lecture automatique indisponible : il faut internet la première fois.'));
    document.head.append(s);
  });
}
async function obtenirMoteur() {
  if (moteur) return moteur;
  await chargerScript();
  moteur = window.Tesseract.createWorker('spa', 1, {
    workerPath: `${CDN}/tesseract.js@${VERSION}/dist/worker.min.js`,
    corePath: `${CDN}/tesseract.js-core@${VERSION}`,
    langPath: `${CDN}/@tesseract.js-data/spa/4.0.0_best_int`,
    logger: (m) => { if (m.status === 'recognizing text') suivre(Math.round(m.progress * 100)); }
  }).catch((e) => { moteur = null; throw e; });
  return moteur;
}

// Image prête pour la lecture : 2000 px max, en gris, contraste renforcé
async function preparer(source) {
  let img = source;
  if (source instanceof Blob) img = await createImageBitmap(source);
  const w0 = img.width; const h0 = img.height; const k = Math.min(1, 2000 / Math.max(w0, h0));
  const c = document.createElement('canvas'); c.width = Math.round(w0 * k); c.height = Math.round(h0 * k);
  const g = c.getContext('2d'); g.filter = 'grayscale(1) contrast(1.35)'; g.drawImage(img, 0, 0, c.width, c.height);
  return c;
}
export async function lireTexte(source, progres = () => {}) {
  suivre = progres;
  const w = await obtenirMoteur();
  const { data } = await w.recognize(await preparer(source));
  return data.text || '';
}

/* ---------- Ce qu'on cherche dans le texte ---------- */
const nb = (s) => { const t = String(s).replace(/\s/g, ''); const v = Number(/,\d{1,3}$/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '')); return Number.isFinite(v) ? v : NaN; };
const MONTANT = /(\d{1,3}(?:[ .]\d{3})*[.,]\d{2}|\d+[.,]\d{2})(?!\d)/g;
function trouverDate(t) {
  const m = t.match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b/);
  if (!m) return '';
  let [, j, mo, a] = m; if (a.length === 2) a = `20${a}`;
  const d = `${a}-${mo.padStart(2, '0')}-${j.padStart(2, '0')}`;
  return /^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(d) ? d : '';
}
const trouverHeure = (t) => (t.match(/\b([01]?\d|2[0-3])[:h]([0-5]\d)(?::[0-5]\d)?\b/) || []).slice(1, 3).map((x) => x.padStart(2, '0')).join(':');
function trouverTotal(lignes) {
  const cles = /(total|importe|a pagar|à payer|montant|tot\.|eur\b|€)/i;
  for (const l of lignes) if (cles.test(l) && !/(base|iva|i\.v\.a|tva|subtotal|cambio|entregado|efectivo)/i.test(l)) {
    const v = [...l.matchAll(MONTANT)].map((m) => nb(m[1])).filter((x) => x > 0);
    if (v.length) return Math.max(...v);
  }
  const tous = lignes.flatMap((l) => [...l.matchAll(MONTANT)].map((m) => nb(m[1]))).filter((x) => x > 0 && x < 100000);
  return tous.length ? Math.max(...tous) : NaN;
}
const trouverTva = (t) => { const m = t.match(/(?:iva|i\.v\.a\.?|tva)[^\d\n]{0,12}(\d{1,2})(?:[.,]\d+)?\s*%/i) || t.match(/\b(21|10|4)\s*%/); return m ? Number(m[1]) : NaN; };
const STATIONS = ['REPSOL', 'CEPSA', 'MOEVE', 'BP', 'GALP', 'SHELL', 'PLENOIL', 'BALLENOIL', 'PETRONOR', 'AS 24', 'AS24', 'ESSO', 'TOTALENERGIES', 'TOTAL', 'IDS', 'ALCAMPO', 'CARREFOUR', 'EROSKI', 'DISA', 'Q8', 'AVIA', 'PETROPRIX', 'BONAREA', 'VALCARCE'];
const premiereLigne = (lignes) => (lignes.find((l) => /[A-Za-zÀ-ÿ]{3,}/.test(l) && !/(ticket|factura|fecha|hora|nif|cif|tel)/i.test(l)) || '').replace(/[^\wÀ-ÿ&.,' -]/g, '').trim().slice(0, 80);
function valeurApres(lignes, motif) {
  for (const [i, l] of lignes.entries()) {
    const m = l.match(motif); if (!m) continue;
    const reste = l.slice(m.index + m[0].length).replace(/^[\s:.\-–]+/, '').trim();
    const v = reste.length > 2 ? reste : (lignes[i + 1] || '').trim();
    if (v.length > 2) return v.replace(/\s{2,}.*$/, '').slice(0, 120);
  }
  return '';
}

// Ticket de station : litres, montant, produit, station, date
export function analyserTicketCarburant(t) {
  const lignes = t.split('\n').map((l) => l.trim()).filter(Boolean); const r = {};
  const total = trouverTotal(lignes); if (total > 0) r.montant = total;
  const l = t.match(/(\d+[.,]\d{1,3})\s*(?:l\b|lts?\b|litros?\b|ltrs?\b)/i) || t.match(/(?:litros?|volumen|cantidad|lts?)\s*[:.]?\s*(\d+[.,]\d{1,3})/i);
  if (l) { const v = nb(l[1]); if (v > 0 && v < 2000) r.litres = v; }
  if (/ad\s?blue/i.test(t)) r.produit = 'adblue'; else if (/(gas[oó]leo|di[eé]sel|gasoil|e\+?\s?diesel)/i.test(t)) r.produit = 'gasoil'; else if (/(gasolina|sin plomo|sp\s?9[58])/i.test(t)) r.produit = 'essence';
  const st = STATIONS.find((s) => new RegExp(`\\b${s.replace(' ', '\\s?')}\\b`, 'i').test(t)); r.station = st || premiereLigne(lignes);
  const d = trouverDate(t); if (d) r.date = d;
  const h = trouverHeure(t); if (h) r.heure = h;
  const tv = trouverTva(t); if (tv >= 0 && tv <= 30) r.tva = tv;
  return r;
}
// Ticket ou facture d'achat : montant, fournisseur, date, TVA
export function analyserDepense(t) {
  const lignes = t.split('\n').map((l) => l.trim()).filter(Boolean); const r = {};
  const total = trouverTotal(lignes); if (total > 0) r.montant = total;
  const st = STATIONS.find((s) => new RegExp(`\\b${s.replace(' ', '\\s?')}\\b`, 'i').test(t));
  r.fournisseur = st || premiereLigne(lignes);
  if (st || /(gas[oó]leo|di[eé]sel|litros)/i.test(t)) r.categorie = 'Carburant';
  else if (/(peaje|autopista|autoroute|p[eé]age)/i.test(t)) r.categorie = 'Péage';
  else if (/(taller|neum[aá]tico|recambio|reparaci[oó]n|garage)/i.test(t)) r.categorie = 'Entretien véhicule';
  else if (/(restaurante|bar |caf[eé]|men[uú]|comida)/i.test(t)) r.categorie = 'Déplacements';
  const d = trouverDate(t); if (d) r.date = d;
  const tv = trouverTva(t); if (tv >= 0 && tv <= 30) r.tva = tv;
  if (r.fournisseur) r.libelle = r.fournisseur;
  return r;
}
// Albarán / CMR / feuille de route : départ, arrivée, client, date
export function analyserAlbaran(t) {
  const lignes = t.split('\n').map((l) => l.trim()).filter(Boolean); const r = {};
  const o = valeurApres(lignes, /(lugar de carga|origen|punto de carga|carga en|recogida|lieu de chargement|expedici[oó]n desde)/i);
  const de = valeurApres(lignes, /(lugar de (?:descarga|entrega)|destino|punto de descarga|entrega en|descarga en|lieu de livraison|lieu de d[eé]chargement)/i);
  const c = valeurApres(lignes, /(cargador|cliente|remitente|expedidor|ordenante|exp[eé]diteur|donneur d.ordre)/i);
  if (o) r.origine = o; if (de) r.destination = de; if (c) r.chargeur = c;
  const d = trouverDate(t); if (d) r.date = d;
  return r;
}
export const ANALYSES = { carburant: analyserTicketCarburant, depense: analyserDepense, albaran: analyserAlbaran };
