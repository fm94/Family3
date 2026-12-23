import type en from './app.en';

const appFr: Record<keyof typeof en, string> = {
  'app.title': 'Rootline — Studio d’arbres généalogiques',
  'app.errorEyebrow': 'ERREUR INATTENDUE',
  'app.errorTitle': 'Un problème est survenu dans l’interface',
  'app.errorBody': 'Vos arbres enregistrés sont en sécurité sur le serveur. Rechargez Rootline pour continuer — les modifications qui n’avaient pas encore été enregistrées devront peut-être être saisies à nouveau.',
  'app.errorReload': 'Recharger Rootline',
  'app.errorBack': 'Retour aux projets',
  'app.notFoundEyebrow': '404 · PAGE INTROUVABLE',
  'app.notFoundTitle': 'Cette branche ne mène nulle part',
  'app.notFoundBody': 'La page a peut-être été déplacée, ou le lien est incomplet. Vos archives familiales vous attendent dans la bibliothèque.',
  'app.notFoundAction': 'Aller à mes projets',
  'app.loading': 'Chargement…',
};
export default appFr;
