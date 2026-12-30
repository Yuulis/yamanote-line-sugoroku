import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { RenderErrorBoundary } from "./app/RenderErrorBoundary";
import "./styles.css";
import "./app/renderError.css";
// After styles.css so its clear-screen rules keep their original cascade position.
import "./features/game/components/clearScreen.css";
import "./features/game/components/titleTicket.css";
import "./features/game/components/guideScreens.css";
import "./features/game/components/itemDecisions.css";
import "./features/records/records.css";
import "./features/releases/releases.css";

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("Root element #root not found");

createRoot(rootElement).render(
  <StrictMode>
    <RenderErrorBoundary>
      <App />
    </RenderErrorBoundary>
  </StrictMode>,
);
