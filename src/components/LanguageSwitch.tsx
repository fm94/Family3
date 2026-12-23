import { setAppLocale, useI18n } from '../lib/locale';
import type { Locale } from '../shared/i18n';

const OPTIONS: Array<{ locale: Locale; short: string; titleKey: 'common.langFr' | 'common.langEn' }> = [
  { locale: 'fr', short: 'FR', titleKey: 'common.langFr' },
  { locale: 'en', short: 'EN', titleKey: 'common.langEn' },
];

/**
 * Compact FR / EN switch shown in the library and editor headers. The choice is stored in
 * localStorage and survives reloads; the first visit starts in French.
 */
export function LanguageSwitch({ className }: { className?: string }) {
  const { locale, t } = useI18n();
  return (
    <div
      className={`lang-switch${className ? ` ${className}` : ''}`}
      role="group"
      aria-label={t('common.switchLanguage')}
      data-testid="language-switch"
    >
      {OPTIONS.map((option) => {
        const active = option.locale === locale;
        return (
          <button
            key={option.locale}
            type="button"
            className={`lang-switch-option${active ? ' is-active' : ''}`}
            aria-pressed={active}
            title={t(option.titleKey)}
            data-testid={`language-${option.locale}`}
            onClick={() => setAppLocale(option.locale)}
          >
            {option.short}
          </button>
        );
      })}
    </div>
  );
}
