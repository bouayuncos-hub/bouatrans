/* BOUA Trans — Scanner de documents (ticket, feuille de route, DeCA, facture…)
   Caméra ou photo existante → recadrage par les 4 coins → redressement → effet « document »
   → une ou plusieurs pages → PDF (ou JPEG pour les médias). Tout se fait sur l'appareil. */
import { tr } from './langue.js';
import { $, $$, esc, toast } from './outils.js';
import { Pdf } from './pdf.js';

const MAX = 1700; // grand côté d'une page scannée, en pixels
const charger = (src) => new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = src; });
const toile = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
const versBlob = (c, q = 0.82) => new Promise((ok) => c.toBlob(ok, 'image/jpeg', q));
const octets = async (b) => { const u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return s; };

// Matrice qui envoie le rectangle de sortie (0,0)-(w,h) sur le quadrilatère choisi
function homographie(q, w, h) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q; // haut-gauche, haut-droite, bas-droite, bas-gauche
  const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
  const d = dx1 * dy2 - dx2 * dy1;
  const g = (dx3 * dy2 - dx2 * dy3) / d, k = (dx1 * dy3 - dx3 * dy1) / d;
  const a = x1 - x0 + g * x1, b = x3 - x0 + k * x3, c = x0, e = y1 - y0 + g * y1, f = y3 - y0 + k * y3, i = y0;
  return (u, v) => { u /= w; v /= h; const z = g * u + k * v + 1; return [(a * u + b * v + c) / z, (e * u + f * v + i) / z]; };
}
const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
function redresser(img, q) {
  let w = Math.max(dist(q[0], q[1]), dist(q[3], q[2])); let h = Math.max(dist(q[0], q[3]), dist(q[1], q[2]));
  const k = Math.min(1, MAX / Math.max(w, h)); w = Math.max(1, Math.round(w * k)); h = Math.max(1, Math.round(h * k));
  const src = toile(img.width, img.height); const gs = src.getContext('2d'); gs.drawImage(img, 0, 0);
  const S = gs.getImageData(0, 0, img.width, img.height).data; const W = img.width; const H = img.height;
  const out = toile(w, h); const go = out.getContext('2d'); const O = go.createImageData(w, h); const D = O.data;
  const m = homographie(q, w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let [sx, sy] = m(x + 0.5, y + 0.5); sx = Math.min(W - 1.001, Math.max(0, sx - 0.5)); sy = Math.min(H - 1.001, Math.max(0, sy - 0.5));
    const xi = sx | 0, yi = sy | 0, fx = sx - xi, fy = sy - yi; const p = (yi * W + xi) * 4; const o = (y * w + x) * 4;
    for (let c = 0; c < 3; c++) D[o + c] = (S[p + c] * (1 - fx) + S[p + 4 + c] * fx) * (1 - fy) + (S[p + W * 4 + c] * (1 - fx) + S[p + W * 4 + 4 + c] * fx) * fy;
    D[o + 3] = 255;
  }
  go.putImageData(O, 0, 0); return out;
}
/* ---------- Détection automatique du document ----------
   Image réduite → gris → seuil d'Otsu → plus grande zone claire → ses 4 coins.
   Renvoie les coins (dans l'image d'origine) ou null si rien de net. */
const PETIT = 160;
function gris(source, w, h) {
  const c = toile(w, h); const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(source, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data; const out = new Uint8Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11;
  return out;
}
function otsu(v) {
  const h = new Array(256).fill(0); v.forEach((x) => h[x]++);
  let tot = 0; h.forEach((n, i) => { tot += n * i; });
  let sB = 0, wB = 0, best = 0, seuil = 128, m0 = 0, m1 = 0;
  for (let t = 0; t < 256; t++) {
    wB += h[t]; if (!wB) continue; const wF = v.length - wB; if (!wF) break;
    sB += t * h[t]; const mB = sB / wB, mF = (tot - sB) / wF; const e = wB * wF * (mB - mF) ** 2;
    if (e > best) { best = e; seuil = t; m0 = mB; m1 = mF; }
  }
  return { seuil, ecart: m1 - m0 };
}
export function detecter(source, W, H) {
  const k = PETIT / Math.max(W, H); const w = Math.max(8, Math.round(W * k)); const h = Math.max(8, Math.round(H * k));
  const v = gris(source, w, h); const { seuil, ecart } = otsu(v);
  if (ecart < 45) return null; // pas assez de différence entre la feuille et le fond
  const vu = new Uint8Array(w * h); let meilleure = null;
  for (let i0 = 0; i0 < v.length; i0++) {
    if (vu[i0] || v[i0] <= seuil) continue;
    const pile = [i0]; vu[i0] = 1; const z = []; let bord = false;
    while (pile.length) {
      const i = pile.pop(); z.push(i); const x = i % w, y = (i / w) | 0;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) bord = true;
      for (const j of [i - 1, i + 1, i - w, i + w]) if (j >= 0 && j < v.length && !vu[j] && v[j] > seuil && Math.abs((j % w) - x) <= 1) { vu[j] = 1; pile.push(j); }
    }
    if (!meilleure || z.length > meilleure.z.length) meilleure = { z, bord };
  }
  if (!meilleure) return null;
  const n = meilleure.z.length; const part = n / v.length;
  if (part < 0.12 || part > 0.93) return null;
  let tl, tr, br, bl; let a = Infinity, b = -Infinity, c = -Infinity, d = Infinity;
  for (const i of meilleure.z) { const x = i % w, y = (i / w) | 0; if (x + y < a) { a = x + y; tl = [x, y]; } if (x + y > c) { c = x + y; br = [x, y]; } if (x - y > b) { b = x - y; tr = [x, y]; } if (x - y < d) { d = x - y; bl = [x, y]; } }
  const q = [tl, tr, br, bl];
  const aire = Math.abs(q.reduce((s, p, i) => { const r = q[(i + 1) % 4]; return s + p[0] * r[1] - r[0] * p[1]; }, 0)) / 2;
  if (aire < n * 0.8 || aire > n * 1.25) return null; // la zone n'a pas une forme de feuille
  return q.map(([x, y]) => [Math.min(W, Math.max(0, (x + 0.5) / k)), Math.min(H, Math.max(0, (y + 0.5) / k))]);
}
const lireAuto = () => { try { return localStorage.getItem('boua_scan_auto') !== 'non'; } catch { return true; } };
const noterAuto = (v) => { try { localStorage.setItem('boua_scan_auto', v ? 'oui' : 'non'); } catch { /* mode privé */ } };
const MODES = [['document', 'Document'], ['vif', 'Couleur+'], ['gris', 'Gris'], ['couleur', 'Original']];
const lireMode = () => { try { const m = localStorage.getItem('boua_scan_mode'); return MODES.some(([k]) => k === m) ? m : 'document'; } catch { return 'document'; } };
const noterMode = (m) => { try { localStorage.setItem('boua_scan_mode', m); } catch { /* mode privé */ } };

// « Document » : on retire les ombres (fond estimé flou) puis on renforce le contraste
function effet(c, mode) {
  if (mode === 'couleur') return c;
  const { width: w, height: h } = c; const g = c.getContext('2d'); const I = g.getImageData(0, 0, w, h); const D = I.data;
  if (mode === 'vif') {
    const p = toile(Math.max(1, w >> 4), Math.max(1, h >> 4)); p.getContext('2d').drawImage(c, 0, 0, p.width, p.height);
    const f = toile(w, h); const gf = f.getContext('2d'); gf.filter = 'blur(6px)'; gf.drawImage(p, 0, 0, w, h); const B = gf.getImageData(0, 0, w, h).data;
    for (let i = 0; i < D.length; i += 4) for (let k = 0; k < 3; k++) {
      let n = (D[i + k] / Math.max(40, B[i + k])) * 255; n = (n - 40) * 255 / 215; n = n * 1.08 - 10;
      D[i + k] = n < 0 ? 0 : n > 255 ? 255 : n;
    }
    g.putImageData(I, 0, 0); return c;
  }
  if (mode === 'gris') { for (let i = 0; i < D.length; i += 4) { const v = D[i] * 0.3 + D[i + 1] * 0.59 + D[i + 2] * 0.11; D[i] = D[i + 1] = D[i + 2] = v; } g.putImageData(I, 0, 0); return c; }
  const p = toile(Math.max(1, w >> 4), Math.max(1, h >> 4)); p.getContext('2d').drawImage(c, 0, 0, p.width, p.height);
  const f = toile(w, h); const gf = f.getContext('2d'); gf.filter = 'blur(6px)'; gf.drawImage(p, 0, 0, w, h); const B = gf.getImageData(0, 0, w, h).data;
  for (let i = 0; i < D.length; i += 4) {
    const v = D[i] * 0.3 + D[i + 1] * 0.59 + D[i + 2] * 0.11; const fond = Math.max(40, B[i] * 0.3 + B[i + 1] * 0.59 + B[i + 2] * 0.11);
    let n = (v / fond) * 255; n = (n - 150) * 255 / 95; n = n < 0 ? 0 : n > 255 ? 255 : n;
    D[i] = D[i + 1] = D[i + 2] = n;
  }
  g.putImageData(I, 0, 0); return c;
}
const tourner = (c) => { const o = toile(c.height, c.width); const g = o.getContext('2d'); g.translate(o.width, 0); g.rotate(Math.PI / 2); g.drawImage(c, 0, 0); return o; };

const reduire = (c, k) => { const o = toile(Math.round(c.width * k), Math.round(c.height * k)); o.getContext('2d').drawImage(c, 0, 0, o.width, o.height); return o; };
// Un PDF léger (moins de 650 Ko si possible) passe partout, même sans Firebase Storage
async function enPdf(pages) {
  let jpeg = await Promise.all(pages.map(async (c) => [c, await octets(await versBlob(c))]));
  if (jpeg.reduce((s, [, j]) => s + j.length, 0) > 650000) jpeg = await Promise.all(pages.map(async (c) => { const r = reduire(c, 0.75); return [r, await octets(await versBlob(r, 0.6))]; }));
  const p = new Pdf();
  jpeg.forEach(([c, j], i) => {
    const H = Math.round(595 * c.height / c.width);
    if (i) p.nouvelle(595, H); else Object.assign(p.p, { w: 595, h: H });
    p.image(j, c.width, c.height, 0, 0, 595, H);
  });
  const t = p.octets({ titre: 'Scan', auteur: 'BOUA Trans' }); const u = new Uint8Array(t.length);
  for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i);
  return new Blob([u], { type: 'application/pdf' });
}

/* Ouvre le scanner. sortie : 'pdf' (un fichier, plusieurs pages) ou 'jpg' (un fichier par page).
   Renvoie une liste de fichiers, vide si la personne annule. */
export function scanner({ titre = 'Scanner un document', sortie = 'pdf', nom = 'scan' } = {}) {
  return new Promise((fini) => {
    const fond = document.createElement('div'); fond.className = 'scanner'; fond.setAttribute('role', 'dialog'); fond.setAttribute('aria-modal', 'true'); fond.setAttribute('aria-label', tr(titre));
    document.body.append(fond);
    const avant = document.activeElement;
    let flux = null; let pages = []; let image = null; let coins = null; let mode = lireMode(); let lampe = false;
    let auto = lireAuto(); let minuteur = null;
    const arreterAuto = () => { clearInterval(minuteur); minuteur = null; };
    // Prise automatique : quand une feuille est trouvée et que l'image ne bouge plus pendant ~1 seconde
    function demarrerAuto(v) {
      arreterAuto(); let avant = null; let stable = 0;
      minuteur = setInterval(() => {
        if (!v.isConnected) return arreterAuto();
        if (!v.videoWidth || v.readyState < 2) return;
        const W = v.videoWidth, H = v.videoHeight; const q = detecter(v, W, H);
        const k = 48 / Math.max(W, H); const g = gris(v, Math.round(W * k), Math.round(H * k));
        let diff = 255; if (avant && avant.length === g.length) { diff = 0; for (let i = 0; i < g.length; i++) diff += Math.abs(g[i] - avant[i]); diff /= g.length; }
        avant = g;
        const r = v.getBoundingClientRect(); const z = v.parentElement.getBoundingClientRect(); const sv = $('#scan-vise', fond); const aide = $('.scan-aide', fond);
        if (sv) sv.innerHTML = q ? `<polygon class="${stable >= 2 ? 'pret' : ''}" points="${q.map(([x, y]) => `${r.left - z.left + x * r.width / W},${r.top - z.top + y * r.height / H}`).join(' ')}"/>` : '';
        if (q && diff < 7) stable++; else stable = 0;
        if (aide) aide.textContent = tr(q ? (stable ? 'Document trouvé. Ne bougez plus…' : 'Document trouvé. Tenez le téléphone immobile.') : 'Cherche le document… Posez-le sur un fond plus sombre.');
        const jauge = $('.scan-jauge i', fond); if (jauge) jauge.style.width = `${Math.min(100, stable * 25)}%`;
        if (stable >= 4) { arreterAuto(); prendre(v, q); }
      }, 250);
    }
    function prendre(v, q) {
      const c = toile(v.videoWidth, v.videoHeight); c.getContext('2d').drawImage(v, 0, 0);
      if (navigator.vibrate) try { navigator.vibrate(60); } catch { /* sans vibreur */ }
      const fl = Object.assign(document.createElement('div'), { className: 'scan-flash' }); fond.append(fl); setTimeout(() => fl.remove(), 450);
      recadrer(c, q || detecter(c, c.width, c.height));
    }
    const couper = () => flux && flux.getTracks().forEach((t) => t.stop());
    const fermer = (res) => { arreterAuto(); if (lampe) allumer(false); couper(); fond.remove(); document.removeEventListener('keydown', touche, true); avant?.focus?.(); fini(res); };
    const touche = (e) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); fermer([]); } else if (e.key === ' ' && $('#scan-video', fond) && !e.target.closest('input,textarea')) { e.preventDefault(); $('[data-s=declic]', fond)?.click(); } };
    const piste = () => flux && flux.getVideoTracks()[0];
    const aLampe = () => { try { return !!piste()?.getCapabilities?.().torch; } catch { return false; } };
    async function allumer(oui) { try { await piste().applyConstraints({ advanced: [{ torch: oui }] }); lampe = oui; } catch { lampe = false; } const b = $('[data-s=lampe]', fond); if (b) { b.setAttribute('aria-pressed', lampe); b.classList.toggle('active', lampe); } }
    document.addEventListener('keydown', touche, true);
    const vignettes = () => pages.length ? `<div class="scan-pages">${pages.map((c, i) => `<span><img src="${c.toDataURL('image/jpeg', 0.5)}" alt="${tr('Page')} ${i + 1}"><b>${i + 1}</b><button type="button" data-s="sup" data-i="${i}" aria-label="${tr('Retirer la page')} ${i + 1}">✕</button>${i ? `<button type="button" class="scan-avant" data-s="avant" data-i="${i}" aria-label="${tr('Avancer la page')} ${i + 1}">◀</button>` : ''}</span>`).join('')}</div>` : '';
    const barre = (milieu) => `<div class="scan-tete"><button type="button" class="btn-secondary btn-sm" data-s="annuler">✕ ${tr('Annuler')}</button><strong>📄 ${esc(tr(titre))}</strong>${pages.length ? `<button type="button" class="btn-primary btn-sm" data-s="fin">✔ ${tr('Terminer')} (${pages.length})</button>` : '<span></span>'}</div>${milieu}`;
    const fichierPhoto = '<input type="file" accept="image/*" multiple class="visuel-cache" id="scan-photo" tabindex="-1" aria-hidden="true">';

    async function viseur() {
      arreterAuto();
      fond.innerHTML = barre(`<div class="scan-zone"><video id="scan-video" autoplay playsinline muted></video><div class="scan-cadre"><i></i><i></i><i></i><i></i></div><svg id="scan-vise" aria-hidden="true"></svg>
          <div class="scan-outils"><button type="button" class="scan-rond hidden" data-s="lampe" aria-pressed="false" aria-label="${tr('Lampe')}" title="${tr('Lampe')}">🔦</button><button type="button" class="scan-rond scan-auto ${auto ? 'active' : ''}" data-s="auto" aria-pressed="${auto}" title="${tr('Prise automatique')}">⚡ ${tr(auto ? 'Auto' : 'Manuel')}</button></div>
          <div class="scan-jauge" aria-hidden="true"><i></i></div></div>
        <p class="scan-aide" role="status">${tr('Posez le document à plat, bien éclairé, et visez-le en entier.')}</p>${vignettes()}
        <div class="scan-actions"><button type="button" class="scan-rond large" data-s="galerie">🖼️ ${tr('Galerie')}</button><button type="button" class="scan-declic" data-s="declic" aria-label="${tr('Prendre la page')}">${pages.length ? `<b>${pages.length}</b>` : ''}</button>${pages.length ? `<button type="button" class="scan-rond large fini" data-s="fin">✔ ${tr('Terminer')}</button>` : '<span class="scan-rond large vide" aria-hidden="true"></span>'}</div>${fichierPhoto}`);
      $('#scan-photo', fond).onchange = (e) => { const l = [...e.target.files]; e.target.value = ''; if (l.length === 1) ouvrirPhoto(l[0]); else if (l.length) plusieursPhotos(l); };
      $('[data-s=declic]', fond).focus();
      if (!navigator.mediaDevices?.getUserMedia) { $('.scan-aide', fond).textContent = tr('Caméra indisponible : choisissez une photo.'); return; }
      try {
        if (!flux) { flux = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 3840 }, height: { ideal: 2160 } } }); piste()?.applyConstraints?.({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {}); }
        if (aLampe()) $('[data-s=lampe]', fond)?.classList.remove('hidden');
        const v = $('#scan-video', fond); if (v) { v.srcObject = flux; if (auto) demarrerAuto(v); }
      } catch (e) { console.warn(e); const a = $('.scan-aide', fond); if (a) a.textContent = tr(e.name === 'NotAllowedError' ? 'Accès à la caméra refusé. Autorisez-la dans les réglages du navigateur, ou choisissez une photo.' : 'Caméra indisponible : choisissez une photo.'); }
    }
    // Plusieurs photos de la galerie : chacune est recadrée et redressée toute seule
    async function plusieursPhotos(l) {
      arreterAuto(); const a = $('.scan-aide', fond);
      for (const [n, f] of l.entries()) {
        if (a) a.textContent = `${tr('Traitement…')} ${n + 1} / ${l.length}`;
        const u = URL.createObjectURL(f);
        try { const i = await charger(u); const c = toile(i.naturalWidth, i.naturalHeight); c.getContext('2d').drawImage(i, 0, 0); const q = detecter(c, c.width, c.height) || [[0, 0], [c.width, 0], [c.width, c.height], [0, c.height]]; pages.push(effet(redresser(c, q), mode)); }
        catch { toast(`${f.name} : ${tr('Image illisible')}`, 'error'); } finally { URL.revokeObjectURL(u); }
        await new Promise((r) => setTimeout(r, 0));
      }
      toast(tr('{n} pages ajoutées.', { n: l.length }), 'success'); viseur();
    }
    async function ouvrirPhoto(f) {
      const u = URL.createObjectURL(f);
      try { const i = await charger(u); const c = toile(i.naturalWidth, i.naturalHeight); c.getContext('2d').drawImage(i, 0, 0); recadrer(c, detecter(c, c.width, c.height)); }
      catch { toast('Image illisible', 'error'); } finally { URL.revokeObjectURL(u); }
    }
    function recadrer(c, trouve) {
      arreterAuto();
      image = c; const m = 0.04; const W = c.width; const H = c.height;
      coins = trouve || [[W * m, H * m], [W * (1 - m), H * m], [W * (1 - m), H * (1 - m)], [W * m, H * (1 - m)]];
      fond.innerHTML = barre(`<div class="scan-zone recadrage"><div class="scan-image"><canvas id="scan-vue"></canvas><canvas id="scan-rendu" class="hidden"></canvas><svg id="scan-traits" aria-hidden="true"></svg>${coins.map((_, i) => `<button type="button" class="scan-coin" data-c="${i}" aria-label="${tr('Coin')} ${i + 1}"></button>`).join('')}</div></div>
        <p class="scan-aide">${tr(trouve ? 'Bords trouvés automatiquement. Corrigez les coins si besoin.' : 'Glissez les 4 coins sur les bords du document.')}</p>
        <div class="scan-modes" role="group" aria-label="${tr('Rendu')}">${MODES.map(([k, l]) => `<button type="button" class="puce ${k === mode ? 'active' : ''}" data-s="mode" data-m="${k}">${tr(l)}</button>`).join('')}<button type="button" class="puce" data-s="tourner">↻ ${tr('Tourner')}</button><button type="button" class="puce" data-s="auto-coins">⚡ ${tr('Bords auto')}</button><button type="button" class="puce" data-s="tout">⛶ ${tr('Page entière')}</button><button type="button" class="puce" data-s="apercu" aria-pressed="false">👁️ ${tr('Aperçu')}</button></div>
        <div class="scan-actions"><button type="button" class="btn-secondary" data-s="refaire">↺ ${tr('Reprendre')}</button><button type="button" class="btn-primary" data-s="garder">✔ ${tr('Garder cette page')}</button></div>`);
      const vue = $('#scan-vue', fond); const zone = $('.scan-image', fond);
      const k = Math.min(1, 1400 / Math.max(W, H)); vue.width = Math.round(W * k); vue.height = Math.round(H * k); vue.getContext('2d').drawImage(c, 0, 0, vue.width, vue.height);
      const placer = () => {
        if (!vue.isConnected) { obs.disconnect(); return; }
        const r = vue.getBoundingClientRect(); const z = zone.getBoundingClientRect(); const sx = r.width / W; const sy = r.height / H;
        $$('.scan-coin', fond).forEach((b, i) => { b.style.left = `${r.left - z.left + coins[i][0] * sx}px`; b.style.top = `${r.top - z.top + coins[i][1] * sy}px`; });
        $('#scan-traits', fond).innerHTML = `<polygon points="${coins.map(([x, y]) => `${r.left - z.left + x * sx},${r.top - z.top + y * sy}`).join(' ')}"/>`;
      };
      const obs = new ResizeObserver(() => placer()); requestAnimationFrame(placer); obs.observe(vue);
      $$('.scan-coin', fond).forEach((b) => {
        const i = +b.dataset.c;
        b.onpointerdown = (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); b.classList.add('tenu'); };
        b.onpointermove = (e) => { if (!b.hasPointerCapture(e.pointerId)) return; const r = vue.getBoundingClientRect(); coins[i] = [Math.min(W, Math.max(0, (e.clientX - r.left) * W / r.width)), Math.min(H, Math.max(0, (e.clientY - r.top) * H / r.height))]; placer(); };
        b.onpointerup = () => b.classList.remove('tenu');
        b.onkeydown = (e) => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return; e.preventDefault(); const pas = Math.max(W, H) / 100; coins[i] = [Math.min(W, Math.max(0, coins[i][0] + d[0] * pas)), Math.min(H, Math.max(0, coins[i][1] + d[1] * pas))]; placer(); };
      });
      fond._placer = placer;
    }
    fond.onclick = async (e) => {
      const b = e.target.closest('[data-s]'); if (!b) return;
      const s = b.dataset.s;
      if (s === 'annuler') return fermer([]);
      if (s === 'galerie') return $('#scan-photo', fond).click();
      if (s === 'declic') { const v = $('#scan-video', fond); if (!v?.videoWidth) return toast('La caméra n’est pas prête.', 'error'); return prendre(v); }
      if (s === 'auto') { auto = !auto; noterAuto(auto); b.setAttribute('aria-pressed', auto); b.textContent = `⚡ ${tr(auto ? 'Auto : oui' : 'Auto : non')}`; const v = $('#scan-video', fond); if (auto && v) demarrerAuto(v); else { arreterAuto(); const sv = $('#scan-vise', fond); if (sv) sv.innerHTML = ''; } return; }
      if (s === 'lampe') return allumer(!lampe);
      if (s === 'avant') { const i = +b.dataset.i; [pages[i - 1], pages[i]] = [pages[i], pages[i - 1]]; return viseur(); }
      if (s === 'mode') { mode = b.dataset.m; noterMode(mode); $$('[data-s=mode]', fond).forEach((x) => x.classList.toggle('active', x === b)); if ($('[data-s=apercu]', fond)?.getAttribute('aria-pressed') === 'true') montrerRendu(true); return; }
      if (s === 'apercu') { const oui = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', oui); b.classList.toggle('active', oui); return montrerRendu(oui); }
      if (s === 'tourner') { const H = image.height; const r_ = ([x, y]) => [H - y, x]; coins = [r_(coins[3]), r_(coins[0]), r_(coins[1]), r_(coins[2])]; image = tourner(image); const vue = $('#scan-vue', fond); const r = tourner(vue); vue.width = r.width; vue.height = r.height; vue.getContext('2d').drawImage(r, 0, 0); return fond._placer(); }
      if (s === 'auto-coins') { const q = detecter(image, image.width, image.height); if (q) { coins = q; fond._placer(); } else toast('Bords du document introuvables. Placez les coins à la main.'); return; }
      if (s === 'tout') { coins = [[0, 0], [image.width, 0], [image.width, image.height], [0, image.height]]; return fond._placer(); }
      if (s === 'refaire') return viseur();
      if (s === 'sup') { pages.splice(+b.dataset.i, 1); return viseur(); }
      if (s === 'garder') {
        b.disabled = true; b.textContent = tr('Traitement…');
        await new Promise((r) => setTimeout(r, 30));
        pages.push(effet(redresser(image, coins), mode));
        toast('Page ajoutée. Scannez la suivante ou touchez « Terminer ».', 'success', 4000);
        return viseur();
      }
      if (s === 'fin') return terminer();
    };
    // Aperçu du résultat final (recadré, redressé, avec le rendu choisi) avant de garder la page
    function montrerRendu(oui) {
      const vue = $('#scan-vue', fond); const r = $('#scan-rendu', fond); if (!vue || !r) return;
      vue.classList.toggle('hidden', oui); $$('.scan-coin, #scan-traits', fond).forEach((x) => x.classList.toggle('hidden', oui));
      r.classList.toggle('hidden', !oui); if (!oui) return fond._placer();
      const k = Math.min(1, 900 / Math.max(image.width, image.height)); const petit = reduire(image, k);
      const c = effet(redresser(petit, coins.map(([x, y]) => [x * k, y * k])), mode); r.width = c.width; r.height = c.height; r.getContext('2d').drawImage(c, 0, 0);
    }
    async function terminer() {
      const date = new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-');
      if (sortie === 'jpg') return fermer(await Promise.all(pages.map(async (c, i) => Object.assign(new File([await versBlob(c, 0.85)], `${nom}-${date}${pages.length > 1 ? `-${i + 1}` : ''}.jpg`, { type: 'image/jpeg' }), { _toile: c }))));
      const premiere = pages[0];
      fermer([Object.assign(new File([await enPdf(pages)], `${nom}-${date}.pdf`, { type: 'application/pdf' }), { _toile: premiere })]);
    }
    viseur();
  });
}

/* Bouton « Scanner » à côté d'un champ fichier : le scan remplace le fichier choisi */
export async function scannerVersChamp(input, nom) {
  const pdf = !input.accept || /pdf/.test(input.accept);
  const [f] = await scanner({ sortie: pdf ? 'pdf' : 'jpg', nom });
  if (!f) return;
  const dt = new DataTransfer(); dt.items.add(f); input.files = dt.files;
  input._toile = f._toile || null; // première page, pour la lecture automatique
  if (!input.closest('.piece')) {
    const info = input.parentElement.querySelector('.scan-pret') || Object.assign(document.createElement('small'), { className: 'scan-pret' });
    info.textContent = `✅ ${tr('Scan prêt :')} ${f.name} (${Math.round(f.size / 1024)} Ko)`;
    input.parentElement.append(info);
  }
  input.dispatchEvent(new Event('change', { bubbles: true }));
}
