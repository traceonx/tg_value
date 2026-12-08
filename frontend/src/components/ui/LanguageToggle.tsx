import { Languages } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { localeRegistry, normalizeLocale, type AppLocale } from '../../i18n/registry';
import { cn } from '../../lib/utils';

export const LanguageToggle = ({ compact = false, className }: { compact?: boolean; className?: string }) => {
  const { t, i18n } = useTranslation();
  const current = normalizeLocale(i18n.resolvedLanguage || i18n.language);
  return (
    <label className={cn('mp-glass-popup inline-flex min-w-0 items-center gap-2 rounded-xl px-2.5 text-muted-foreground transition-colors duration-[180ms]', compact ? 'h-10' : 'h-10', className)}>
      <Languages className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="sr-only">{t('common.language.label')}</span>
      <select
        className={cn('min-w-0 bg-transparent text-sm font-medium text-foreground outline-none', compact && 'max-w-24 text-xs')}
        aria-label={t('common.language.select')}
        value={current}
        onChange={event => void i18n.changeLanguage(event.target.value as AppLocale)}
      >
        {localeRegistry.map(locale => <option key={locale.code} value={locale.code}>{locale.nativeName}</option>)}
      </select>
    </label>
  );
};
