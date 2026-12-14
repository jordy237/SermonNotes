import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { DEFAULT_LOCALE, setLocale } from "./i18n";
import "./styles/index.css";

setLocale(DEFAULT_LOCALE);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
