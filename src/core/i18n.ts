export type Language = 'en' | 'tr';

const STORAGE_KEY = 'bloodyfingers_lang';

function loadInitialLang(): Language {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'en' || saved === 'tr') {
      return saved;
    }
  } catch {
    // Ignore storage access errors in restricted contexts
  }
  return 'en';
}

let currentLang: Language = loadInitialLang();
const listeners = new Set<(lang: Language) => void>();

function syncDocumentMeta(): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = currentLang;
    document.title =
      currentLang === 'en' ? 'BLOODYFINGERS // TAPE #049' : 'BLOODYFINGERS // KASET #049';
  }
}

syncDocumentMeta();

export function getLang(): Language {
  return currentLang;
}

export function setLang(lang: Language): void {
  if (currentLang === lang) return;
  currentLang = lang;
  try {
    window.localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // Ignore storage access errors
  }
  syncDocumentMeta();
  for (const listener of listeners) {
    listener(lang);
  }
}

export function toggleLang(): Language {
  const next: Language = currentLang === 'en' ? 'tr' : 'en';
  setLang(next);
  return next;
}

export function onLangChange(listener: (lang: Language) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function L(en: string, tr: string): string {
  return currentLang === 'en' ? en : tr;
}
