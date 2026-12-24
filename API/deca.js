/* BOUA Trans — Téléchargement direct d'un DeCA
   1) Nouveau format : /d/{entreprise}.{code}.pdf  (base plateforme-ee894)
      Un agent scanne le QR et reçoit le PDF, sans page intermédiaire ni mot de passe.
      Le code secret (32 caractères) est vérifié par les règles Firestore.
   2) Ancien format BOUA Trans : /api/deca?id=XXXXXXXX  (base boua-trans)
      Gardé pour que les QR déjà imprimés continuent de fonctionner. */
const BASE = 'https://firestore.googleapis.com/v1/projects/plateforme-ee894/databases/(default)/documents';
const ANCIENNE_BASE = 'https://firestore.googleapis.com/v1/projects/boua-trans/databases/(default)/documents';
const ANCIENNE_CLE = 'AIzaSyCHwmEXwt67fDeUC8J3cBtN3bNJ555Po6Q';

const envoyerPdf = (req, res, pdf, nom, telecharger) => {
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Length', pdf.length);
  res.setHeader('Content-Disposition', `${telecharger ? 'attachment' : 'inline'}; filename="${nom}.pdf"`);
  return res.end(req.method === 'HEAD' ? undefined : pdf);
};

async function lireAncien(chemin) {
  for (let essai = 0; essai < 3; essai++) {
    try {
      const r = await fetch(`${ANCIENNE_BASE}/${chemin}?key=${ANCIENNE_CLE}`, { signal: AbortSignal.timeout(8000) });
      if (r.status === 404) return null;
      if (r.ok) return await r.json();
      if (r.status < 500 && r.status !== 429) return null;
    } catch (e) { console.error(e); }
    await new Promise((ok) => setTimeout(ok, 300 * (essai + 1)));
  }
  throw new Error('Firestore indisponible');
}

async function ancienDeca(req, res, u, fin) {
  const id = String(u.searchParams.get('id') || '').trim();
  if (!/^[A-Za-z0-9]{10,40}$/.test(id)) return fin(400, 'Identificador de documento no válido.');
  try {
    const [infos, fichier] = await Promise.all([lireAncien(`deca/${id}`).catch(() => null), lireAncien(`deca_pdf/${id}`)]);
    const champs = (infos && infos.fields) || {};
    if (champs.statut && champs.statut.stringValue === 'annule') return fin(410, 'Este documento de control ha sido anulado.');
    const contenu = fichier && fichier.fields && fichier.fields.contenu && fichier.fields.contenu.stringValue;
    if (!contenu) return fin(404, 'Documento de control no encontrado.');
    const pdf = Buffer.from(contenu, 'base64');
    if (pdf.slice(0, 5).toString() !== '%PDF-') return fin(500, 'Documento dañado. Contacte con el transportista.');
    const numero = String((champs.numero && champs.numero.stringValue) || id).replace(/[^\w-]/g, '');
    return envoyerPdf(req, res, pdf, `DeCA-${numero}`, !!u.searchParams.get('dl'));
  } catch (e) {
    console.error(e);
    return fin(503, 'Servicio no disponible. Inténtelo de nuevo en unos segundos.');
  }
}

module.exports = async (req, res) => {
  const fin = (code, texte) => { res.statusCode = code; res.setHeader('Content-Type', 'text/plain; charset=utf-8'); res.end(texte); };
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  if (req.method !== 'GET' && req.method !== 'HEAD') return fin(405, 'Método no permitido');
  const u = new URL(req.url, 'https://x');
  if (u.searchParams.get('id') && !u.searchParams.get('cle')) return ancienDeca(req, res, u, fin);
  const cle = String((req.query && req.query.cle) || u.searchParams.get('cle') || u.pathname.split('/').pop() || '');
  const m = cle.match(/^([A-Za-z0-9]{10,60})\.([a-z2-7]{32})(?:\.pdf)?$/);
  if (!m) return fin(404, 'Documento no encontrado');
  for (let essai = 0; essai < 2; essai++) {
    try {
      const r = await fetch(`${BASE}/users/${m[1]}/decapub/${m[2]}`, { signal: AbortSignal.timeout(4000) });
      if (r.status === 404 || r.status === 403) return fin(404, 'Documento no encontrado');
      if (!r.ok) throw new Error('Firestore ' + r.status);
      const { fields } = await r.json();
      const pdf = Buffer.from(fields.pdf.stringValue, 'base64');
      const nom = String(fields.numero && fields.numero.stringValue || 'DeCA').replace(/[^A-Za-z0-9-]/g, '');
      return envoyerPdf(req, res, pdf, nom, true);
    } catch (e) { console.error(e); }
  }
  return fin(503, 'Servicio no disponible. Inténtelo de nuevo en unos segundos.');
};
