import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { safeLocalStorage } from '@/lib/safeStorage';
export const STORAGE_KEY = 'chemctrl-locale';
export const DEFAULT_LOCALE = 'pt-BR';
export const SUPPORTED_LANGUAGES = ['pt-BR', 'en'];
export const LANGUAGE_LABELS = {
    'pt-BR': 'Português (Brasil)',
    en: 'English',
};
export const LANGUAGE_FLAGS = {
    'pt-BR': '🇧🇷',
    en: '🇺🇸',
};
const localeLoaders = {
    'pt-BR': () => import('./pt-BR.json'),
    en: () => import('./en.json'),
};
const loadedLocales = new Set();
export function isSupportedLocale(value) {
    return SUPPORTED_LANGUAGES.includes(value);
}
export async function loadLocale(locale) {
    if (loadedLocales.has(locale))
        return;
    const mod = await localeLoaders[locale]();
    i18n.addResourceBundle(locale, 'translation', mod.default, true, true);
    loadedLocales.add(locale);
}
export async function applyLanguage(locale) {
    await loadLocale(locale);
    await i18n.changeLanguage(locale);
    document.documentElement.lang = locale;
    safeLocalStorage.setItem(STORAGE_KEY, locale);
}
export function resolveInitialLocale(storedPreference) {
    if (isSupportedLocale(storedPreference))
        return storedPreference;
    const fromStorage = safeLocalStorage.getItem(STORAGE_KEY);
    if (isSupportedLocale(fromStorage))
        return fromStorage;
    return DEFAULT_LOCALE;
}
export async function initI18n(preferredLocale) {
    if (!i18n.isInitialized) {
        await i18n.use(initReactI18next).init({
            lng: DEFAULT_LOCALE,
            fallbackLng: DEFAULT_LOCALE,
            interpolation: { escapeValue: false },
            react: { useSuspense: false },
            resources: {},
        });
    }
    const locale = resolveInitialLocale(preferredLocale);
    await applyLanguage(locale);
    return i18n;
}
export default i18n;
