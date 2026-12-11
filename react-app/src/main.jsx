import React from "react";
import { createRoot } from "react-dom/client";
import "./styles/shared.css";
import "./styles/phase2.css";
import App from "./App.jsx";

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js")
      .then(() => window.dispatchEvent(new Event("edtech-pwa-ready")))
      .catch((error) => {
        console.error("YigaTech offline support could not be registered.", error);
        window.dispatchEvent(new CustomEvent("edtech-pwa-error", {
          detail: { message: error.message || "Offline support could not be registered." },
        }));
      });
  });
}
