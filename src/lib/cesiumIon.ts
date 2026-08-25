import * as Cesium from "cesium";

/**
 * Cesium ion access token, used for ion-hosted imagery/terrain assets.
 * Set VITE_CESIUM_ION_TOKEN in .env; without it Cesium falls back to its
 * built-in default token, which is rate limited and shows a warning.
 */
const token = import.meta.env.VITE_CESIUM_ION_TOKEN;

if (token) {
  Cesium.Ion.defaultAccessToken = token;
}
