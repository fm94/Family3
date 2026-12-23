import type en from './ops.en';

const opsFr: Record<keyof typeof en, string> = {
  'ops.rolePerson': 'Personne',
  'ops.roleLink': 'Personne à relier',
  'ops.roleParent': 'Parent',
  'ops.roleOtherParent': 'Autre parent',
  'ops.notFound': '{role} introuvable.',
  'ops.selfPartner': 'Une personne ne peut pas être son propre partenaire.',
  'ops.alreadyPartners': '{a} et {b} sont déjà partenaires.',
  'ops.ancestorPartners': 'Un ancêtre et un descendant ne peuvent pas être reliés comme partenaires.',
  'ops.selfParent': 'Une personne ne peut pas être son propre parent.',
  'ops.twoDifferentParents': 'Un enfant a besoin de deux parents différents.',
  'ops.ancestorCoParents': 'Un ancêtre et un descendant ne peuvent pas être co-parents.',
  'ops.needChild': 'Ajoutez au moins un enfant.',
  'ops.alreadyHasParents': '{name} a déjà des parents dans cet arbre. Supprimez d’abord ce lien pour le déplacer.',
  'ops.partnerAndChild': 'Une personne ne peut pas être à la fois partenaire et enfant dans la même famille.',
  'ops.loop': 'Ce lien créerait une boucle dans l’arbre généalogique.',
  'ops.alreadyTwoParents': '{name} a déjà deux parents.',
  'ops.alreadyParentOf': '{parent} est déjà un parent de {child}.',
  'ops.partnerAndParent': 'Une personne ne peut pas être à la fois partenaire et parent de la même personne.',
  'ops.relationshipNotFound': 'Relation introuvable.',
  'ops.notPartOfPartnership': 'Cette personne ne fait pas partie de ce couple.',
  'ops.noParentsLinked': 'Cette personne n’a aucun parent relié.',
  'ops.untitledFamily': 'Famille sans titre',
};
export default opsFr;
