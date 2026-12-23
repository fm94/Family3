import type en from './dates.en';

const datesFr: Record<keyof typeof en, string> = {
  'dates.justNow': 'à l’instant',
  'dates.minutesAgo': 'il y a {count} min',
  'dates.hoursAgo': 'il y a {count} h',
  'dates.yesterday': 'hier',
  'dates.daysAgo': 'il y a {count} jours',
  'dates.bornInMale': 'Né en {date}',
  'dates.bornInFemale': 'Née en {date}',
  'dates.bornOnMale': 'Né le {date}',
  'dates.bornOnFemale': 'Née le {date}',
  'dates.diedOnMale': 'Décédé le {date}',
  'dates.diedOnFemale': 'Décédée le {date}',
  'dates.livingMale': 'Vivant',
  'dates.livingFemale': 'Vivante',
  'dates.deceasedMale': 'Décédé',
  'dates.deceasedFemale': 'Décédée',
  'dates.bornShort': 'n. {year}',
  'dates.bornShortDeceased': 'n. {year} †',
  'dates.diedShort': '† {year}',
  'dates.yearsRange': '{birth} – {death}',
};
export default datesFr;
