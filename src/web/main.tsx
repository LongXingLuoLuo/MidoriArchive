import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import "@/styles/app.css";
import { App } from "@/web/App";

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error("Missing root container element with id 'root'.");
}

createRoot(rootElement).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>
);
