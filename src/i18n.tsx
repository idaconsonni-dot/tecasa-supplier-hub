import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { ZH, ZH_PATTERNS } from './i18n-zh';

/**
 * Supplier portal language: English (source) or Simplified Chinese.
 * The English UI texts are translated on screen (text nodes and placeholders/titles),
 * so data such as references, descriptions, numbers and dates is never touched.
 */
export type Lang = 'en' | 'zh';
const KEY = 'supplier-lang';

const readLang = (): Lang => {
  try {
    return localStorage.getItem(KEY) === 'zh' ? 'zh' : 'en';
  } catch {
    return 'en';
  }
};

const LangCtx = createContext<{ lang: Lang; setLang: (l: Lang) => void }>({ lang: 'en', setLang: () => {} });
export const useLang = () => useContext(LangCtx);

/** Translate one English UI string (exact text or known pattern). Returns null if unknown. */
export function translate(text: string): string | null {
  const s = text.trim();
  if (!s) return null;
  if (ZH[s]) return text.replace(s, ZH[s]);
  for (const [re, fn] of ZH_PATTERNS) {
    const m = s.match(re);
    if (m) return text.replace(s, fn(m));
  }
  return null;
}

/** For texts the screen translator cannot reach (confirm/prompt dialogs, toasts built in code). */
export function useT(es = false) {
  const { lang } = useLang();
  return (s: string) => (!es && lang === 'zh' ? translate(s) ?? s : s);
}
let currentLang: Lang = readLang();
export const tr = (s: string) => (currentLang === 'zh' ? translate(s) ?? s : s);

const ATTRS = ['placeholder', 'title', 'aria-label'];
const done = new WeakMap<Node, string>(); // node -> translated text we set (avoid loops)

function translateNode(node: Node) {
  if (node.nodeType === Node.TEXT_NODE) {
    const v = node.nodeValue ?? '';
    if (done.get(node) === v) return;
    const t = translate(v);
    if (t !== null && t !== v) {
      done.set(node, t);
      node.nodeValue = t;
    }
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  const el = node as Element;
  if (el.closest('[data-no-translate]') || el.tagName === 'SCRIPT' || el.tagName === 'STYLE') return;
  for (const a of ATTRS) {
    const v = el.getAttribute(a);
    if (v) {
      const t = translate(v);
      if (t !== null && t !== v) el.setAttribute(a, t);
    }
  }
  el.childNodes.forEach(translateNode);
}

/** Wrap the supplier portal: translates the screen while Chinese is selected. */
export function LangProvider({ children, active }: { children: ReactNode; active: boolean }) {
  const [lang, setLangState] = useState<Lang>(readLang);
  const setLang = (l: Lang) => {
    try {
      localStorage.setItem(KEY, l);
    } catch {
      /* storage unavailable: keep for this visit only */
    }
    currentLang = l;
    setLangState(l);
    if (l === 'en') window.location.reload(); // restore the original English texts cleanly
  };
  currentLang = active ? lang : 'en';

  useEffect(() => {
    document.documentElement.lang = active && lang === 'zh' ? 'zh-CN' : 'en';
    if (!active || lang !== 'zh') return;
    const root = document.body;
    translateNode(root);
    const obs = new MutationObserver((muts) => {
      for (const m of muts) {
        if (m.type === 'characterData') translateNode(m.target);
        else if (m.type === 'attributes') translateNode(m.target);
        else m.addedNodes.forEach(translateNode);
      }
    });
    obs.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    return () => obs.disconnect();
  }, [lang, active]);

  return <LangCtx.Provider value={{ lang: active ? lang : 'en', setLang }}>{children}</LangCtx.Provider>;
}
