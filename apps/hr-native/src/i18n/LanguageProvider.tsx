import { getLocales } from 'expo-localization';
import { I18nManager } from 'react-native';
import React, { createContext, useContext, useMemo, useState } from 'react';
import { messages, type Language, type TranslationKey } from './messages';

I18nManager.allowRTL(true);
I18nManager.swapLeftAndRightInRTL(true);

type LanguageContextValue = {
  language: Language;
  isRTL: boolean;
  toggleLanguage: () => void;
  t: (key: TranslationKey) => string;
};

const LanguageContext = createContext<LanguageContextValue | null>(null);

function getInitialLanguage(): Language {
  const code = getLocales()[0]?.languageCode?.toLowerCase();
  return code === 'ar' ? 'ar' : 'en';
}

export function LanguageProvider({ children }: React.PropsWithChildren) {
  const [language, setLanguage] = useState<Language>(getInitialLanguage);
  const value = useMemo<LanguageContextValue>(() => ({
    language,
    isRTL: language === 'ar',
    toggleLanguage: () => setLanguage(current => current === 'en' ? 'ar' : 'en'),
    t: key => messages[language][key],
  }), [language]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  const value = useContext(LanguageContext);
  if (!value) throw new Error('useLanguage must be used inside LanguageProvider.');
  return value;
}
