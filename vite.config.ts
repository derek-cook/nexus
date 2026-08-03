import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { nitro } from "nitro/vite";
import { viteStaticCopy } from "vite-plugin-static-copy";
import { fileURLToPath } from "node:url";
import path from "node:path";

const cesiumBuild = fileURLToPath(
  new URL("./node_modules/cesium/Build/Cesium", import.meta.url)
);

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
  define: {
    CESIUM_BASE_URL: JSON.stringify("/cesium/"),
  },
  build: {
    sourcemap: true,
  },
  plugins: [
    {
      // Nitro's dev SSR catch-all only treats requests as static assets by an
      // extension allowlist that misses .json/.glb/etc. Cesium loads both.
      // Mounting middlewares on these bases makes nitro skip the URLs entirely
      // (it defers to any route-mounted middleware), letting the static-copy
      // and public-dir middlewares serve them.
      name: "cesium-static-passthrough",
      configureServer(server) {
        server.middlewares.use("/cesium", (_req, _res, next) => next());
        server.middlewares.use("/models", (_req, _res, next) => next());
      },
    },
    tailwindcss(),
    tanstackStart({
      spa: {
        enabled: true,
      },
    }),
    nitro(),
    react(),
    viteStaticCopy({
      targets: [
        // stripBase drops the node_modules/cesium/Build/Cesium prefix so files
        // land at cesium/Workers/**, cesium/Assets/**, etc.
        { src: `${cesiumBuild}/Workers`, dest: "cesium", rename: { stripBase: 4 } },
        { src: `${cesiumBuild}/Assets`, dest: "cesium", rename: { stripBase: 4 } },
        { src: `${cesiumBuild}/ThirdParty`, dest: "cesium", rename: { stripBase: 4 } },
        { src: `${cesiumBuild}/Widgets`, dest: "cesium", rename: { stripBase: 4 } },
      ],
    }),
  ],
  server: {
    port: 5173,
  },
});
