/*
 * Shared Pacific/Honolulu date formatting for Maui demo pages.
 * Keeps evening HST edits on their Hawaii calendar day instead of rolling over
 * to tomorrow's UTC date, with an explicit UTC fallback if Intl lacks IANA data.
 */
(function (root) {
  "use strict";

  var formatter = null;
  try {
    formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Pacific/Honolulu",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
  } catch (_err) {
    formatter = null;
  }

  function formatMauiDate(value) {
    var timestamp = typeof value === "number" ? value : Date.parse(value);
    if (!Number.isFinite(timestamp)) return String(value);
    if (formatter) {
      var parts = {};
      formatter.formatToParts(new Date(timestamp)).forEach(function (part) {
        parts[part.type] = part.value;
      });
      if (parts.year && parts.month && parts.day) {
        return parts.year + "-" + parts.month + "-" + parts.day + " HST";
      }
    }
    return new Date(timestamp).toISOString().slice(0, 10) + " UTC";
  }

  root.HonuaDemoDate = { formatMauiDate: formatMauiDate };
})(typeof window !== "undefined" ? window : globalThis);
