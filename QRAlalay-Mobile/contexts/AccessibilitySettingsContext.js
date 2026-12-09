import React, { createContext, useContext, useEffect, useState, useCallback, useMemo } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { translate } from "../constants/translations";

const KEY = 'resqr.accessibilitySettings';

export const FONT_SCALES = [
  { key: 'small', label: 'Small', labelKey: 'fontSmall', value: 0.88 },
  { key: 'default', label: 'Default', labelKey: 'fontDefault', value: 1 },
  { key: 'large', label: 'Large', labelKey: 'fontLarge', value: 1.18 },
  { key: 'xlarge', label: 'Extra Large', labelKey: 'fontExtraLarge', value: 1.38 },
];

export const FONT_FAMILIES = [
  { key: 'poppins', label: 'Poppins (default)', labelKey: 'fontPoppins' },
  { key: 'system', label: 'System Default', labelKey: 'fontSystem' },
];

// English and Filipino cover the app's own text (constants/translations.js).
// Names, addresses, notes and other text people typed are shown as written.
export const LANGUAGES = [
  { key: 'en', label: 'English', labelKey: 'languageEnglish' },
  { key: 'fil', label: 'Filipino', labelKey: 'languageFilipino' },
];

const DEFAULTS = { fontScaleKey: 'default', fontFamilyKey: 'poppins', languageKey: 'en' };

const AccessibilitySettingsContext = createContext({
  ...DEFAULTS,
  fontScale: 1,
  setFontScaleKey: () => {},
  setFontFamilyKey: () => {},
  setLanguageKey: () => {},
  ready: false,
  t: (key, params) => translate('en', key, params),
});

export function AccessibilitySettingsProvider({ children }) {
  const [settings, setSettings] = useState(DEFAULTS);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(KEY)
      .then((raw) => {
        if (!active || !raw) return;
        try {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') setSettings((prev) => ({ ...prev, ...parsed }));
        } catch { /* Ignore malformed saved preferences and keep defaults. */ }
      })
      .catch(() => {})
      .finally(() => { if (active) setReady(true); });
    return () => { active = false; };
  }, []);

  const updateSetting = useCallback((patch) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  const setFontScaleKey = useCallback((fontScaleKey) => updateSetting({ fontScaleKey }), [updateSetting]);
  const setFontFamilyKey = useCallback((fontFamilyKey) => updateSetting({ fontFamilyKey }), [updateSetting]);
  const setLanguageKey = useCallback((languageKey) => updateSetting({ languageKey }), [updateSetting]);

  const fontScale = FONT_SCALES.find((s) => s.key === settings.fontScaleKey)?.value ?? 1;
  const t = useCallback((key, params) => translate(settings.languageKey, key, params), [settings.languageKey]);

  const value = useMemo(() => ({
    ...settings,
    fontScale,
    setFontScaleKey,
    setFontFamilyKey,
    setLanguageKey,
    ready,
    t,
  }), [settings, fontScale, setFontScaleKey, setFontFamilyKey, setLanguageKey, ready, t]);

  return <AccessibilitySettingsContext.Provider value={value}>{children}</AccessibilitySettingsContext.Provider>;
}

export function useAccessibilitySettings() {
  return useContext(AccessibilitySettingsContext);
}
