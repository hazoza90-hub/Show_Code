import { useAppStore } from '../store/useAppStore';
import { translations, type TranslationKey } from './translations';

export function useTranslation() {
  const language = useAppStore((s) => s.settings.language);
  const dict = translations[language] ?? translations.en;

  const t = (key: TranslationKey): string => dict[key];

  return {
    t,
    language,
    isRtl: language === 'ar',
  };
}
