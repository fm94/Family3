import type en from './timeline.en';

const timelineFr: Record<keyof typeof en, string> = {
  'timeline.eyebrow': 'FRISE CHRONOLOGIQUE',
  'timeline.aria': 'Frise chronologique',
  'timeline.legendLifespan': 'Durée de vie',
  'timeline.legendOngoing': 'En cours',
  'timeline.legendBirthOnly': 'Naissance seule',
  'timeline.legendDeathOnly': 'Décès seul',
  'timeline.legendLiving': 'Vivant',
  'timeline.legendDeceased': 'Décédé',
  'timeline.summaryEmpty': '{project} · Aucune personne datée pour l’instant',
  'timeline.people_one': '{count} personne',
  'timeline.people_other': '{count} personnes',
  'timeline.summary': '{people} sur {total} avec une année de naissance ou de décès · {min}–{max} · {parts}',
  'timeline.lifespan_one': '{count} durée de vie',
  'timeline.lifespan_other': '{count} durées de vie',
  'timeline.ongoing_one': '{count} en cours',
  'timeline.ongoing_other': '{count} en cours',
  'timeline.singleDate_one': '{count} date seule',
  'timeline.singleDate_other': '{count} dates seules',
  'timeline.today': 'AUJOURD’HUI',
  'timeline.emptyTitle': 'Aucune année de naissance ou de décès',
  'timeline.emptyBody': 'Ajoutez une année à la date de naissance ou de décès d’une personne dans l’arbre et elle apparaîtra sur cette frise.',
};
export default timelineFr;
