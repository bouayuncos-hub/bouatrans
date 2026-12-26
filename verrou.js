/* BOUA Trans — Déverrouillage par empreinte ou visage (sur cet appareil)
   La session reste ouverte sur le téléphone ; à chaque ouverture (ou après 5 minutes
   en arrière-plan), l'application demande l'empreinte, le visage ou le code du téléphone.
   Rien n'est envoyé : la vérification est faite par le téléphone lui-même. */
import { tr } from './langue.js';
import { toast } from './outils.js';

const CLE = 'boua_verrou'; const OUVERT = 'boua_verrou_ok'; const DELAI = 5 * 60000;
const lire = (k, s = localStorage) => { try { return s.getItem(k); } catch { return null; } };
const ecrire = (k, v, s = localStorage) => { try { if (v == null) s.removeItem(k); else s.setItem(k, v); } catch { /* mode privé */ } };
const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const deB64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const hasard = (n) => crypto.getRandomValues(new Uint8Array(n));

export const verrouPossible = async () => !!window.PublicKeyCredential && !!PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(() => false);
export const verrouActif = () => !!lire(CLE);

export async function activerVerrou() {
  const c = await navigator.credentials.create({ publicKey: {
    challenge: hasard(32), rp: { name: 'BOUA Trans', id: location.hostname },
    user: { id: hasard(16), name: 'BOUA Trans', displayName: 'BOUA Trans' },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' }, timeout: 60000, attestation: 'none'
  } });
  ecrire(CLE, b64(c.rawId)); ecrire(OUVERT, String(Date.now()), sessionStorage);
}
export function desactiverVerrou() { ecrire(CLE, null); ecrire(OUVERT, null, sessionStorage); }

async function verifier() {
  await navigator.credentials.get({ publicKey: { challenge: hasard(32), rpId: location.hostname, allowCredentials: [{ type: 'public-key', id: deB64(lire(CLE)), transports: ['internal'] }], userVerification: 'required', timeout: 60000 } });
}

let ecran = null;
function montrer(surMotDePasse) {
  if (ecran) return;
  ecran = document.createElement('div'); ecran.className = 'verrou'; ecran.setAttribute('role', 'dialog'); ecran.setAttribute('aria-modal', 'true');
  ecran.innerHTML = `<div class="verrou-carte"><img src="/logo-192.png" alt="" width="84" height="84"><h1>BOUA Trans</h1>
    <p>${tr('Application verrouillée')}</p>
    <button type="button" class="btn-primary verrou-btn" data-v="ouvrir">👆 ${tr('Déverrouiller')}</button>
    <p class="verrou-msg" role="status"></p>
    <button type="button" class="btn-lien" data-v="mdp">${tr('Utiliser le mot de passe')}</button></div>`;
  document.body.append(ecran);
  const msg = ecran.querySelector('.verrou-msg');
  const essayer = async () => {
    try { await verifier(); ecrire(OUVERT, String(Date.now()), sessionStorage); ecran.remove(); ecran = null; }
    catch (e) { msg.textContent = tr(e.name === 'NotAllowedError' ? 'Non reconnu ou annulé. Réessayez.' : 'Empreinte indisponible. Utilisez le mot de passe.'); }
  };
  ecran.onclick = (e) => {
    const b = e.target.closest('[data-v]'); if (!b) return;
    if (b.dataset.v === 'ouvrir') essayer();
    else { desactiverVerrou(); ecran.remove(); ecran = null; surMotDePasse(); toast('Déverrouillage par empreinte désactivé sur cet appareil. Reconnectez-vous.', '', 6000); }
  };
  setTimeout(essayer, 300);
}

// À appeler une fois connecté : verrouille si l'empreinte est activée sur cet appareil
let cache = 0;
export function surveillerVerrou(surMotDePasse) {
  if (verrouActif() && !lire(OUVERT, sessionStorage)) montrer(surMotDePasse);
  if (surveillerVerrou.branche) return; surveillerVerrou.branche = true;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { cache = Date.now(); return; }
    if (verrouActif() && cache && Date.now() - cache > DELAI) { ecrire(OUVERT, null, sessionStorage); montrer(surMotDePasse); }
    cache = 0;
  });
}

export const sectionVerrou = () => `<section class="bloc" id="verrou"><h2>👆 ${tr('Empreinte ou visage')}</h2>
  <p class="aide">${tr('Ouvrez BOUA Trans avec l’empreinte, le visage ou le code de ce téléphone, sans taper le mot de passe. Rien n’est envoyé : c’est le téléphone qui vérifie.')}</p><div id="verrou-zone"></div></section>`;
export async function brancherVerrou(el) {
  const z = el.querySelector('#verrou-zone'); if (!z) return;
  const dessiner = async () => {
    if (!(await verrouPossible())) { z.innerHTML = `<p>${tr('Cet appareil ou ce navigateur ne permet pas le déverrouillage par empreinte.')}</p>`; return; }
    z.innerHTML = verrouActif()
      ? `<p>✅ ${tr('Activé sur cet appareil.')}</p><button type="button" class="btn-secondary" data-vr="non">${tr('Désactiver')}</button>`
      : `<button type="button" class="btn-primary" data-vr="oui">👆 ${tr('Activer sur cet appareil')}</button>`;
  };
  await dessiner();
  z.onclick = async (e) => {
    const b = e.target.closest('[data-vr]'); if (!b) return;
    b.disabled = true;
    try { if (b.dataset.vr === 'oui') { await activerVerrou(); toast('Empreinte activée sur cet appareil.', 'success'); } else desactiverVerrou(); }
    catch (x) { toast(x.name === 'NotAllowedError' ? 'Activation annulée.' : 'Activation impossible sur cet appareil.', 'error', 6000); }
    dessiner();
  };
}
