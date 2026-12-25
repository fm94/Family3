import type en from './fan.en';

const fanFr: Record<keyof typeof en, string> = {
  'fan.personMissing': 'Choisissez une personne présente dans cet arbre pour centrer l’éventail.',
  'fan.eyebrow': 'ÉVENTAIL DES ANCÊTRES',
  'fan.title': 'Ancêtres de {name}',
  'fan.generation_one': '{count} génération',
  'fan.generation_other': '{count} générations',
  'fan.ancestor_one': '{count} ancêtre',
  'fan.ancestor_other': '{count} ancêtres',
  'fan.noAncestorsSubtitle': '{project} · Aucun ancêtre enregistré pour l’instant',
  'fan.subtitle': '{project} · {generations} · {ancestors}',
  'fan.legendDad': 'Côté paternel',
  'fan.legendMom': 'Côté maternel',
  'fan.legendNotRecorded': 'Non renseigné',
  'fan.aria': 'Éventail des ancêtres de {name}',
  'fan.noneTitle': 'Aucun parent enregistré pour l’instant',
  'fan.noneBody': 'Ajoutez des parents à cette personne dans l’arbre et ils apparaîtront autour de cet éventail.',
  'fan.bornWordMale': 'né en {year}',
  'fan.bornWordFemale': 'née en {year}',
  'fan.fullEyebrow': 'ÉVENTAIL CIRCULAIRE DES ANCÊTRES',
  'fan.fullAria': 'Éventail circulaire des ancêtres de {name}',
  'fan.fullSideMom': 'CÔTÉ MATERNEL · MOITIÉ SUPÉRIEURE',
  'fan.fullSideDad': 'CÔTÉ PATERNEL · MOITIÉ INFÉRIEURE',
};
export default fanFr;
