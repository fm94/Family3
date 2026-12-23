import type en from './api.en';

const apiFr: Record<keyof typeof en, string> = {
  'api.unreachable': 'Impossible de joindre le serveur Rootline. Vérifiez votre connexion et réessayez.',
  'api.timeout': 'La requête a expiré. Veuillez réessayer.',
  'api.failed': 'Échec de la requête ({status}).',
};
export default apiFr;
