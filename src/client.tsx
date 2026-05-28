window.CESIUM_BASE_URL = "/cesium/";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "@tanstack/react-router";
import "cesium/Build/Cesium/Widgets/widgets.css";
import "./index.css";
import { router } from "./router";

const elem = document.getElementById("root");
if (!elem) throw new Error("Root element not found");

createRoot(elem).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>
);
