import React, { createContext, useContext } from "react";
import { Language } from "../types/telemetry";
import { zhCN } from "./zh-CN";
import { enUS } from "./en-US";

const DICTS = {
  "zh-CN": zhCN,
  "en-US": enUS,
};

export type I18nDict = {
  [K in keyof typeof zhCN]: (typeof zhCN)[K] extends (...args: infer A) => string
    ? (...args: A) => string
    : (typeof zhCN)[K] extends Record<string, unknown>
      ? (typeof zhCN)[K]
      : string;
};

interface I18nContextValue {
  lang: Language;
  t: I18nDict;
  setLang: (lang: Language) => void;
}

const I18nContext = createContext<I18nContextValue>({
  lang: "zh-CN",
  t: zhCN as unknown as I18nDict,
  setLang: () => {},
});

export const I18nProvider: React.FC<{
  lang: Language;
  onChangeLang: (lang: Language) => void;
  children: React.ReactNode;
}> = ({ lang, onChangeLang, children }) => {
  return (
    <I18nContext.Provider
      value={{
        lang,
        t: (DICTS[lang] ?? zhCN) as unknown as I18nDict,
        setLang: onChangeLang,
      }}
    >
      {children}
    </I18nContext.Provider>
  );
};

export function useI18n() {
  return useContext(I18nContext);
}
