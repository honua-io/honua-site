/*
 * Browser bundle entry for demo-webmap-app.html.
 *
 * Every import below is a PUBLIC @honua/sdk-js or @honua/app-platform 0.7.0
 * subpath export, resolved from the published npm tarballs (tag js-sdk-v0.7.0).
 * Nothing reaches into src/ or dist/ internals. The published root browser
 * bundle (dist/browser/honua-sdk.min.js) only carries the root entry, so this
 * page needs its own bundle for the subpath kits. Rebuild recipe: README.md in
 * this directory. Exposed as window.HonuaWebMap.
 */

// MUST stay the first import: claims <honua-legend> for the controls kit
// before the web-components entry auto-registers the rest of its tags.
import "./claim-legend.mjs";

// App framework: the controller-driven web-components kit (importing it
// registers <honua-map>, <honua-layer-list>, <honua-search>, <honua-measurement>,
// <honua-time-slider>, map chrome, ...) and the framework-free controls kit
// (<honua-swipe-control>, <honua-legend> derive mode).
export { createHonuaWebComponentController } from "@honua/app-platform/web-components";
export { HonuaSwipeControlElement, deriveLegendEntries } from "@honua/app-platform/controls";

// Runtime: multi-layer hit-testing, popup detail models, share-state codecs,
// and the unified filter registry (server where + MapLibre filter + URL state).
export {
  hitTestMap,
  preparePrimaryDetailModel,
  serializeSelection,
  parseSelection,
  createFilterRegistry,
  projectFilterRegistryToQuery,
  serializeFilterRegistry,
  parseFilterRegistry,
} from "@honua/sdk-js/runtime";

// Styling & expressions: typed MapLibre expression builder (paint + legend share one expression).
export { get, matchExpr, slice, coalesce, interpolate, linear, zoom, exprToString } from "@honua/sdk-js/style";

// Geocoding client (structurally satisfies <honua-search>'s geocoder slot).
export { HonuaGeocodingClient } from "@honua/sdk-js/geocoding";

// Temporal playback controller behind <honua-time-slider>.
export { createTemporalPlayback } from "@honua/sdk-js/map";

// Root: protocol-neutral connect() for the live filter count.
export { connect } from "@honua/sdk-js";
