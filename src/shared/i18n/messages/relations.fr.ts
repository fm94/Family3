import type en from './relations.en';

const relationsFr: Record<keyof typeof en, string> = {
  'relations.eyebrowNewChapter': 'UN NOUVEAU CHAPITRE',
  'relations.eyebrowGrowFamily': 'AGRANDIR LA FAMILLE',
  'relations.ctaAddPerson': 'Ajouter une personne',
  'relations.linkCtaLinkPerson': 'Relier une personne',
  'relations.titleAddPerson': 'Ajouter une personne',
  'relations.ctaAddPartner': 'Ajouter un partenaire',
  'relations.linkCtaLinkAsPartner': 'Relier comme partenaire',
  'relations.titleAddPartner': 'Ajouter un partenaire',
  'relations.ctaAddChild': 'Ajouter un enfant',
  'relations.linkCtaLinkAsChild': 'Relier comme enfant',
  'relations.titleAddChildren': 'Ajouter des enfants',
  'relations.ctaAddParent': 'Ajouter un parent',
  'relations.linkCtaLinkAsParent': 'Relier comme parent',
  'relations.titleAddParent': 'Ajouter un parent',
  'relations.errorChildNameRequired': 'Saisissez au moins le prénom d’un enfant.',
  'relations.errorNameRequired': 'Veuillez saisir au moins un prénom ou un nom de famille.',
  'relations.errorChoosePerson': 'Choisissez une personne existante à relier.',
  'relations.titleAddPartnerTo': 'Ajouter un partenaire à {name}',
  'relations.titleAddChildTo': 'Ajouter un enfant à {name}',
  'relations.titleAddChildrenTo': 'Ajouter des enfants à {name}',
  'relations.titleAddParentTo': 'Ajouter un parent à {name}',
  'relations.subtitleStandalone':
    'Commencez par quelqu’un que vous connaissez — un parent, un grand-parent ou vous-même. Vous pourrez ajouter d’autres personnes dans un instant.',
  'relations.subtitlePartner':
    'Un partenaire se place à côté de {name}. Vous pourrez ensuite ajouter des enfants au couple.',
  'relations.subtitleChildWithPartner':
    'Ajoutez un ou plusieurs enfants sous {name} et {partner}. L’autre parent est présélectionné — les prénoms et le sexe suffisent, et vous pourrez modifier chaque enfant séparément plus tard.',
  'relations.subtitleChild':
    'Ajoutez un ou plusieurs enfants sous {name}. Les prénoms et le sexe suffisent ; les dates, les photos et les notes pourront être ajoutées ensuite.',
  'relations.subtitleParentSecond':
    '{name} a déjà un parent, {parent}. Cette action ajoute un second parent à ses côtés.',
  'relations.subtitleParent': 'Le nouveau parent apparaît au-dessus de {name}.',
  'relations.modeTabsAria': 'Comment voulez-vous ajouter cette personne ?',
  'relations.tabNewPerson': 'Nouvelle personne',
  'relations.tabLinkExisting': 'Relier une personne existante',
  'relations.otherParent': 'Autre parent',
  'relations.withPerson': 'Avec {name}',
  'relations.noSecondParent': 'Pas de second parent — parent seul',
  'relations.otherParentPreselectedHint':
    'Présélectionné à partir du partenaire de {name} — modifiez-le si nécessaire.',
  'relations.noPartnerBatchHint':
    '{name} n’a pas encore de partenaire dans l’arbre ; ces enfants n’auront donc qu’un seul parent.',
  'relations.noPartnerSingleHint':
    '{name} n’a pas encore de partenaire dans l’arbre ; il s’agira donc d’une famille monoparentale.',
  'relations.familyName': 'Nom de famille',
  'relations.optionalUsedForAll': 'facultatif · repris pour tous',
  'relations.placeholderFamilyName': 'p. ex. Rossi',
  'relations.children': 'Enfants',
  'relations.childrenHint':
    'Les prénoms et le sexe suffisent pour l’instant — vous pourrez modifier chaque enfant plus tard.',
  'relations.childNamePlaceholderFirst': 'Prénom du premier enfant',
  'relations.childNamePlaceholderOther': 'Prénom d’un autre enfant',
  'relations.childNameAria': 'Prénom de l’enfant {number}',
  'relations.childSexAria': 'Sexe de l’enfant {number}',
  'relations.removeChildAria': 'Retirer l’enfant {number}',
  'relations.removeRowTitle': 'Retirer cette ligne',
  'relations.addAnotherChild': 'Ajouter un autre enfant',
  'relations.childBatchHint':
    'Laissez une ligne vide pour l’ignorer. Chaque enfant est ajouté séparément sous {name} et pourra recevoir des dates, une photo et des notes par la suite.',
  'relations.theParent': 'le parent',
  'relations.addChildrenBatch_one': 'Ajouter un enfant',
  'relations.addChildrenBatch_other': 'Ajouter {count} enfants',
  'relations.givenNames': 'Prénoms',
  'relations.placeholderGivenName': 'p. ex. Elena Maria',
  'relations.sex': 'Sexe',
  'relations.lifeStatus': 'Statut de vie',
  'relations.living': 'Vivant(e)',
  'relations.livingHint': 'Affiché en vert',
  'relations.deceased': 'Décédé(e)',
  'relations.deceasedHint': 'Affiché en rose',
  'relations.birthDate': 'Date de naissance',
  'relations.deathDate': 'Date de décès',
  'relations.optional': 'facultative',
  'relations.birthDatePlaceholder': '1952 ou 1952-04-12',
  'relations.deathDatePlaceholder': '2021 ou 2021-03-08',
  'relations.datesHint':
    'Les dates sont flexibles — une année suffit, ou utilisez AAAA-MM-JJ pour des dates exactes.',
  'relations.findExistingLabel': 'Rechercher une personne déjà présente dans cet arbre',
  'relations.searchPlaceholder': 'Rechercher par nom…',
  'relations.pickerAria': 'Personnes disponibles à relier',
  'relations.emptyPartner':
    'Aucune personne de cet arbre ne peut être reliée comme partenaire de cette personne. Ajoutez plutôt une nouvelle personne.',
  'relations.emptyChild':
    'Aucune personne éligible pour l’instant — une personne reliée comme enfant ne doit pas déjà avoir de parents, et ne peut être ni partenaire ni ancêtre des parents.',
  'relations.emptyParent':
    'Aucune personne éligible pour l’instant. Ajoutez plutôt une nouvelle personne.',
  'relations.noMatch': 'Aucune personne ne correspond à « {query} ».',
  'relations.linkNotePrefix': 'Vous reliez',
  'relations.linkNoteAsPartner': 'en tant que partenaire sans créer de nouvelle personne.',
  'relations.linkNoteAsChild': 'en tant qu’enfant sans créer de nouvelle personne.',
  'relations.linkNoteAsParent': 'en tant que parent sans créer de nouvelle personne.',
  'conflict.title': 'Cet arbre a été enregistré ailleurs',
  'conflict.eyebrow': 'CONFLIT D’ENREGISTREMENT',
  'conflict.bodyPrefix': 'Une version plus récente de',
  'conflict.bodySaved': ' a été enregistrée',
  'conflict.bodyAt': ' à {time}',
  'conflict.bodyFrom': ' depuis un autre onglet ou navigateur',
  'conflict.bodyVersion': ' (version {version})',
  'conflict.bodySuffix':
    '. Vos modifications dans cet onglet sont toujours là et rien n’a encore été perdu.',
  'conflict.subtitle':
    'Choisissez comment continuer. Pour conserver les deux versions, enregistrez vos modifications dans une copie distincte.',
  'conflict.overwriteFailed':
    'Vos modifications n’ont pas pu être enregistrées par-dessus la version plus récente. Vérifiez votre connexion et réessayez, ou enregistrez une copie.',
  'conflict.copyFailed': 'La copie n’a pas pu être enregistrée.',
  'conflict.reload': 'Charger la version plus récente',
  'conflict.saveCopy': 'Enregistrer ma version comme copie',
  'conflict.overwrite': 'Écraser avec ma version',
  'conflict.footnote':
    '« Charger la version plus récente » abandonne les modifications faites dans cet onglet. « Écraser avec ma version » remplace la version du serveur par ce que vous voyez ici. « Enregistrer ma version comme copie » conserve les deux versions.',
  'conflict.copySuffix': ' (copie)',
};
export default relationsFr;
