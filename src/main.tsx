import React from "react";
import ReactDOM from "react-dom/client";
import { keepSystemBarsInDeviceSchemeAtStart } from "./state/system-bars";
import { AppShell } from "./ui/shell/AppShell";
import "./index.css";

keepSystemBarsInDeviceSchemeAtStart();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <AppShell />
  </React.StrictMode>,
);
  