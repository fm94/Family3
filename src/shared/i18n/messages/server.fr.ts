import type en from './server.en';

const serverFr: Record<keyof typeof en, string> = {
  'server.routeNotFound': 'Route d’API introuvable.',
  'server.uiNotBuilt': 'L’API Rootline fonctionne, mais l’interface web n’a pas été compilée. Lancez « npm run build » (ou « npm run dev » en développement).',
  'server.notFound': 'Introuvable.',
  'server.tooLarge': 'La requête est trop volumineuse. Essayez avec des photos plus légères.',
  'server.invalidJson': 'Le corps de la requête n’est pas un JSON valide.',
  'server.unexpected': 'Un problème est survenu sur le serveur. Veuillez réessayer.',
  'server.projectNotFound': 'Projet introuvable.',
  'server.damaged': 'Ce fichier de projet est endommagé et n’a pas pu être lu.',
  'server.unreadable': 'Ce fichier de projet n’a pas pu être lu : {error}',
  'server.mismatchedId': 'L’identifiant de ce fichier de projet ne correspond pas.',
  'server.nameRequired': 'Donnez un nom à votre arbre généalogique (1 à 100 caractères).',
  'server.descriptionTooLong': 'La description est trop longue (600 caractères maximum).',
  'server.unknownTemplate': 'Modèle de projet inconnu.',
  'server.createFailed': 'Impossible de créer le projet : {error}',
  'server.baseRevisionRequired': 'Le champ baseRevision est obligatoire lors de l’enregistrement.',
  'server.conflict': 'Cet arbre généalogique a été modifié dans un autre onglet ou navigateur.',
  'server.idMismatch': 'L’identifiant du projet ne correspond pas à l’URL.',
  'server.nameLength': 'Saisissez un nom de 1 à 100 caractères.',
  'server.copySingle': '{base} (copie)',
  'server.copyNumbered': '{base} (copie {n})',
  'server.duplicateFailed': 'Impossible de dupliquer le projet : {error}',
  'server.tooManyPeople': 'Ce projet contient trop de personnes.',
};
export default serverFr;
