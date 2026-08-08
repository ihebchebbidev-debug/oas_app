import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { DICTS, LANGS, type Lang } from './translations';
import { I18nContext, type I18nCtx } from './context';

export { useI18n, useT } from './context';

const STORAGE_KEY = 'oas.lang';

function detectInitial(): Lang {
  if (typeof window === 'undefined') return 'fr';
  const stored = window.localStorage.getItem(STORAGE_KEY) as Lang | null;
  if (stored && DICTS[stored]) return stored;
  const nav = window.navigator?.language?.slice(0, 2);
  if (nav === 'ar' || nav === 'en' || nav === 'fr') return nav;
  return 'fr';
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(detectInitial);

  const dir = useMemo(() => LANGS.find((l) => l.code === lang)?.dir ?? 'ltr', [lang]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.lang = lang;
    document.documentElement.dir = dir;
  }, [lang, dir]);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try { window.localStorage.setItem(STORAGE_KEY, l); } catch { /* ignore */ }
  }, []);

  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) => {
      const raw = DICTS[lang]?.[key] ?? DICTS.fr[key] ?? key;
      if (!vars) return raw;
      return raw.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? String(vars[k]) : `{${k}}`));
    },
    [lang],
  );

  const value = useMemo<I18nCtx>(() => ({ lang, dir, setLang, t }), [lang, dir, setLang, t]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}
