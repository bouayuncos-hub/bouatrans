/* Configuration web Firebase (publique par conception, la sécurité vient des règles) */
export const firebaseConfig = {
  apiKey: 'AIzaSyCP2UoD8ZQFIfGSrwlNSL4Hg3QyxJXQTrU',
  authDomain: 'plateforme-ee894.firebaseapp.com',
  projectId: 'plateforme-ee894',
  storageBucket: 'plateforme-ee894.firebasestorage.app',
  messagingSenderId: '894660290152',
  appId: '1:894660290152:web:d13535721eb2f3e39abddd'
};

/* Compte unique du site : on se connecte en tapant seulement le mot de passe.
   L'adresse n'est pas secrète ; le mot de passe n'est jamais écrit dans le code (vérifié par Firebase). */
export const COMPTES = ['bouadiakite@gmail.com', 'bouatrans@gmail.com', 'bouayuncos@gmail.com'];
