/**
 * Browser bundle entry for @honua/sdk-js used by honua.io/demo.html.
 *
 * The SDK ships ESM + TypeScript only (no UMD/browser bundle), so this file
 * cherry-picks the surface the demo needs and esbuild compiles it into a
 * single IIFE exposed as `window.HonuaSDK`.
 *
 * Rebuild instructions live in assets/vendor/README.md in the honua-site repo.
 */

// Native control kit (custom elements) — MUST stay the FIRST import in this
// file. Importing the controls module registers <honua-basemap-switcher> and
// <honua-legend> as a side effect, and those registrations are if-missing
// guarded: whichever module is bundled/executed first owns the tag names
// (the SDK's `web-components` entry registers its own controller-driven
// `honua-legend`). Keeping controls first guarantees the controls-entry
// elements own the tags in this bundle.
export {
  HonuaBasemapStyleBinding,
  HonuaBasemapSwitcherElement,
  HonuaLegendElement,
  defineHonuaControls,
  deriveLegendEntries,
} from "../honua-sdk-js/src/controls/index.js";
export type {
  HonuaBasemapDefinition,
  HonuaBasemapKind,
  HonuaBasemapLayerSpecification,
  HonuaBasemapSwitcherChangeDetail,
  HonuaBasemapSwitcherMap,
  HonuaLegendEntry,
  HonuaLegendMap,
  HonuaLegendSection,
  HonuaLegendSwatchColor,
  HonuaLegendSwatchShape,
} from "../honua-sdk-js/src/controls/index.js";

// Core client + errors + spatial filter helpers
export { HonuaClient, HONUA_MINIMUM_SUPPORTED_SERVER_VERSION } from "../honua-sdk-js/src/core/client.js";
export {
  HonuaHttpError,
  HonuaNetworkError,
  HonuaTimeoutError,
  HonuaAbortError,
  HonuaCapabilityNotSupportedError,
  isHonuaError,
} from "../honua-sdk-js/src/core/errors.js";
export { envelope, point, spatialIntersects } from "../honua-sdk-js/src/core/spatial-filter.js";

// Protocol-neutral dataset/source contract (feature queries)
export { createDataset } from "../honua-sdk-js/src/contract/source.js";
export { PROTOCOL_DEFAULT_CAPABILITIES } from "../honua-sdk-js/src/contract/types.js";

// MapLibre style/source helpers
export {
  createHonuaFeatureServiceLayer,
  createHonuaMapServiceLayer,
  createHonuaTileServiceLayer,
  createHonuaMapLibreStyle,
  createHonuaMapLibreMapOptions,
} from "../honua-sdk-js/src/map/maplibre-target.js";

// client-compat (migration lane): API-compatible widget shims (state + events,
// no DOM). Imports stay per-file, not a barrel, to limit bundle growth; the
// full surface lives in @honua/sdk-js/client-compat.
export {
  AttributionCompat,
  BasemapToggleCompat,
  CompassCompat,
  FullscreenCompat,
  HomeCompat,
  LocateCompat,
  ScaleBarCompat,
  ZoomCompat,
} from "../honua-sdk-js/src/client-compat/controls.js";
export { BookmarksCompat } from "../honua-sdk-js/src/client-compat/bookmarks.js";
export { SwipeCompat } from "../honua-sdk-js/src/client-compat/swipe.js";
export { ExpandCompat } from "../honua-sdk-js/src/client-compat/expand.js";
export { LayerListCompat } from "../honua-sdk-js/src/client-compat/layer-list.js";
export {
  AreaMeasurement2DCompat,
  DistanceMeasurement2DCompat,
} from "../honua-sdk-js/src/client-compat/measurement-2d.js";
export { SketchCompat } from "../honua-sdk-js/src/client-compat/sketch.js";
export { PopupCompat } from "../honua-sdk-js/src/client-compat/popup.js";
export { PopupTemplateCompat } from "../honua-sdk-js/src/client-compat/popup-template.js";
export { PrintCompat } from "../honua-sdk-js/src/client-compat/print.js";
export { FeatureLayerCompat } from "../honua-sdk-js/src/client-compat/feature-layer.js";
export { FeatureTableCompat } from "../honua-sdk-js/src/client-compat/feature-table.js";
export { CompatEventBus } from "../honua-sdk-js/src/client-compat/event-bus.js";
