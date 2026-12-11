/*
 * GeoServices FeatureServer layer ids belong to each service: a service's first layer is 0 on
 * Honua Server, whatever ids other services hold. The demos read the id from the service's own
 * layer list (GET .../FeatureServer?f=json) instead of hard-coding it; the service-local index in
 * their config is only the fallback when that list cannot be read.
 *
 * A config object with a string `serviceId` and a numeric `layerId` names a feature layer. Its
 * `path`, when it is a FeatureServer path, follows the resolved id.
 *
 * Dependency-free ES5, loaded with a plain <script> before each demo; node tests load it in a vm.
 */
(function (root) {
  "use strict";

  var FEATURE_SERVER_INDEX = /\/FeatureServer(?:\/\d+)?(?=\/|$)/;
  var LAYER_LIST_TIMEOUT_MS = 8000;
  var pending = {};

  /* The id of the layer named `name` in FeatureServer metadata, or of its only layer. */
  function layerIdFrom(metadata, name) {
    var layers = (metadata && metadata.layers) || [];
    for (var i = 0; i < layers.length; i++) {
      if (layers[i].name === name) return layers[i].id;
    }
    if (layers.length === 1) return layers[0].id;
    throw new Error("FeatureServer lists no layer named " + name);
  }

  function defaultLayerName(serviceId) {
    return serviceId.slice(serviceId.lastIndexOf("/") + 1);
  }

  /* A slow layer list must not hold a demo back: past the timeout the configured id is used. */
  function withinTimeout(promise, label) {
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () { reject(new Error(label + " timed out")); }, LAYER_LIST_TIMEOUT_MS);
      promise.then(
        function (value) { clearTimeout(timer); resolve(value); },
        function (error) { clearTimeout(timer); reject(error); }
      );
    });
  }

  function resolveLayerId(base, serviceId, fetchFn) {
    var url = base + "/rest/services/" + serviceId + "/FeatureServer?f=json";
    if (!pending[url]) {
      var read = fetchFn(url, { headers: { Accept: "application/json" } })
        .then(function (response) {
          if (!response.ok) throw new Error(serviceId + " FeatureServer → HTTP " + response.status);
          return response.json();
        })
        .then(function (metadata) {
          return layerIdFrom(metadata, defaultLayerName(serviceId));
        });
      pending[url] = withinTimeout(read, serviceId + " FeatureServer");
      pending[url].catch(function () { delete pending[url]; });
    }
    return pending[url];
  }

  function withLayerId(path, layerId) {
    return path.replace(FEATURE_SERVER_INDEX, "/FeatureServer/" + layerId);
  }

  function featureLayerRefs(value, found) {
    if (Array.isArray(value)) {
      for (var i = 0; i < value.length; i++) featureLayerRefs(value[i], found);
    } else if (value && typeof value === "object") {
      if (typeof value.serviceId === "string" && typeof value.layerId === "number") found.push(value);
      for (var key in value) {
        if (Object.prototype.hasOwnProperty.call(value, key)) featureLayerRefs(value[key], found);
      }
    }
    return found;
  }

  /* Points every feature layer in `config` at the id its service lists. A service that cannot be
   * read keeps its configured id, so the demo's own availability probe reports it as before. */
  function resolveConfig(config, base, fetchFn) {
    var refs = featureLayerRefs(config, []);
    return Promise.all(refs.map(function (ref) {
      return resolveLayerId(base, ref.serviceId, fetchFn).then(
        function (layerId) {
          ref.layerId = layerId;
          if (typeof ref.path === "string") ref.path = withLayerId(ref.path, layerId);
        },
        function () {}
      );
    })).then(function () { return config; });
  }

  /* The FeatureServer layer URL of `serviceId` on `base`, resolved from its layer list. */
  function layerUrl(base, serviceId, fetchFn) {
    return resolveLayerId(base, serviceId, fetchFn).then(function (layerId) {
      return base + "/rest/services/" + serviceId + "/FeatureServer/" + layerId;
    });
  }

  root.HonuaFeatureLayers = {
    layerIdFrom: layerIdFrom,
    withLayerId: withLayerId,
    resolveConfig: resolveConfig,
    layerUrl: layerUrl,
  };
})(typeof window !== "undefined" ? window : globalThis);
