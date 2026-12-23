import type en from './render.en';

const renderFr: Record<keyof typeof en, string> = {
  'render.eyebrow': 'ARBRE GÉNÉALOGIQUE · ROOTLINE',
  'render.legendLiving': 'Vivants',
  'render.legendDeceased': 'Décédés',
  'render.legendFemale': 'Femmes',
  'render.legendMale': 'Hommes',
  'render.people_one': '{count} personne',
  'render.people_other': '{count} personnes',
  'render.generations_one': '{count} génération',
  'render.generations_other': '{count} générations',
  'render.living_one': '{count} vivant',
  'render.living_other': '{count} vivants',
  'render.deceased_one': '{count} décédé',
  'render.deceased_other': '{count} décédés',
  'render.subtitle': '{people} · {generations} · {living} · {deceased}',
  'render.footerDrawn': 'Dessiné avec Rootline',
  'render.toggleShow_one': 'Afficher {count} personne masquée sous {couple}',
  'render.toggleShow_other': 'Afficher {count} personnes masquées sous {couple}',
  'render.toggleHide': 'Masquer les enfants de {couple}',
};
export default renderFr;
