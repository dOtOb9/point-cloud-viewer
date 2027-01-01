import React from "react";
import ReactDOM from "react-dom/client";
import { blockPageZoom } from "./state/page-zoom";
import { keepSystemBarsInDeviceSchemeAtStart } from "./state/system-bars";
import { AppShell } from "./ui/shell/AppShell";
import "./index.css";

keepSystemBarsInDeviceSchemeAtStart();
blockPageZoom(window);

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <AppShell />
  </React.StrictMode>,
);
  