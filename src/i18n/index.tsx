import React, { createContext, useContext } from "react";
import { Language } from "../types/telemetry";
import { zhCN } from "./zh-CN";
import { enUS } from "./en-US";

const DICTS = {
  "zh-CN": zhCN,
  "en-US": enUS,
};

interface I18nContextValue {
  lang: Language;
  t: (typeof zhCN) | (typeof enUS);
  setLang: (lang: Language) => void;
}

const I18nContext = createContext<I18nContextValue>({
  lang: "zh-CN",
  t: zhCN,
  setLang: () => {},
});

export const I18nProvider: React.FC<{
  lang: Language;
  onChangeLang: (lang: Language) => void;
  children: React.ReactNode;
}> = ({ lang, onChangeLang, children }) => {
  return (
    <I18nContext.Provider
      value={{ lang, t: DICTS[lang] ?? zhCN, setLang: onChangeLang }}
    >
      {children}
    </I18nContext.Provider>
  );
};

export function useI18n() {
  return useContext(I18nContext);
}
