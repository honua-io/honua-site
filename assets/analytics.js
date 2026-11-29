(function () {
  const consentKey = "honua_cookie_consent";
  const accepted = "accepted";
  const declined = "declined";
  const bannerId = "honua-cookie-banner";
  const analyticsId = "G-V7YTZL98ML";
  const attributionKey = "honua_lead_attribution";
  const utmFields = ["source", "medium", "campaign", "term", "content"];
  const leadAttributionFields = [
    "lead_landing_page",
    "lead_current_page",
    "lead_referrer",
    "lead_utm_source",
    "lead_utm_medium",
    "lead_utm_campaign",
    "lead_utm_term",
    "lead_utm_content",
    "lead_cta_label",
    "lead_cta_page",
    "lead_cta_href"
  ];
  let analyticsLoaded = false;
  let currentConsent = null;
  let bannerResizeObserver = null;

  function syncBannerSpace(banner) {
    if (!document.documentElement) {
      return;
    }
    if (!banner) {
      document.documentElement.style.removeProperty("--honua-cookie-banner-space");
      return;
    }
    const style = window.getComputedStyle(banner);
    const marginTop = parseFloat(style.marginTop) || 0;
    const marginBottom = parseFloat(style.marginBottom) || 0;
    const total = Math.ceil(banner.getBoundingClientRect().height + marginTop + marginBottom);
    document.documentElement.style.setProperty("--honua-cookie-banner-space", total + "px");
  }

  function readConsent() {
    try {
      return window.localStorage.getItem(consentKey);
    } catch {
      return null;
    }
  }

  function writeConsent(value) {
    try {
      window.localStorage.setItem(consentKey, value);
    } catch {
      // Ignore storage failures and keep the site usable.
    }
  }

  function clearConsent() {
    currentConsent = null;
    try {
      window.localStorage.removeItem(consentKey);
    } catch {
      // Ignore storage failures and keep the site usable.
    }
    clearAttribution();
    clearContactAttributionFields();
    setAnalyticsEnabled(false);
  }

  function readAttribution() {
    try {
      return JSON.parse(window.sessionStorage.getItem(attributionKey)) || {};
    } catch {
      return {};
    }
  }

  function writeAttribution(value) {
    try {
      window.sessionStorage.setItem(attributionKey, JSON.stringify(value));
    } catch {
      // Attribution is best-effort and must not interfere with navigation or forms.
    }
  }

  function clearAttribution() {
    try {
      window.sessionStorage.removeItem(attributionKey);
    } catch {
      // Ignore storage failures and keep the site usable.
    }
  }

  function currentPage() {
    return window.location.href;
  }

  function readUtmParams() {
    const values = {};
    let params;

    try {
      params = new URLSearchParams(window.location.search);
    } catch {
      return values;
    }

    utmFields.forEach(function (field) {
      const value = params.get("utm_" + field);
      if (value) {
        values["utm_" + field] = value;
      }
    });

    return values;
  }

  function initAttribution() {
    if (!hasAnalyticsConsent()) {
      return {};
    }

    const existing = readAttribution();
    const next = Object.assign({}, existing);

    if (!next.landing_page) {
      next.landing_page = currentPage();
    }

    if (!next.referrer) {
      next.referrer = document.referrer || "";
    }

    const utmParams = readUtmParams();
    utmFields.forEach(function (field) {
      const key = "utm_" + field;
      if (!next[key] && utmParams[key]) {
        next[key] = utmParams[key];
      }
    });

    writeAttribution(next);
    return next;
  }

  function gtag() {
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push(arguments);
  }

  function hasAnalyticsConsent() {
    return currentConsent === accepted;
  }

  function setAnalyticsEnabled(enabled) {
    window["ga-disable-" + analyticsId] = !enabled;
  }

  function loadAnalytics() {
    if (!hasAnalyticsConsent()) {
      return;
    }

    setAnalyticsEnabled(true);

    if (analyticsLoaded) {
      return;
    }

    analyticsLoaded = true;
    window.dataLayer = window.dataLayer || [];
    window.gtag = gtag;
    window.gtag("js", new Date());
    window.gtag("config", analyticsId, { anonymize_ip: true });

    const script = document.createElement("script");
    script.async = true;
    script.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(analyticsId);
    document.head.appendChild(script);
  }

  function sendAnalyticsEvent(eventName, params) {
    if (!hasAnalyticsConsent()) {
      return;
    }

    if (!analyticsLoaded) {
      loadAnalytics();
    }

    if (!analyticsLoaded || typeof window.gtag !== "function") {
      return;
    }

    try {
      window.gtag("event", eventName, params);
    } catch {
      // Analytics must never block navigation, form submission, or site controls.
    }
  }

  function ctaLabel(link) {
    if (link.dataset.analyticsLabel) {
      return link.dataset.analyticsLabel;
    }

    if (link.dataset.ctaLocation) {
      return link.dataset.ctaLocation;
    }

    const text = link.textContent.trim().toLowerCase().replace(/\s+/g, "_");
    return text || "site_cta";
  }

  function ctaDestination(link) {
    return link.dataset.analyticsDestination || link.dataset.ctaDestination || link.getAttribute("href") || link.href || "";
  }

  function rememberCta(link) {
    if (!hasAnalyticsConsent()) {
      return {};
    }

    const next = Object.assign({}, readAttribution(), {
      cta_label: ctaLabel(link),
      cta_page: currentPage(),
      cta_href: ctaDestination(link)
    });

    writeAttribution(next);
    return next;
  }

  function bindCtaTracking() {
    const selector = [
      "a[data-analytics-event]",
      'a[href="docs.html#quickstart"]',
      'a[href="#quickstart"]',
      'a[href="index.html#contact"]',
      'a[href="#contact"]'
    ].join(",");

    document.querySelectorAll(selector).forEach(function (link) {
      link.addEventListener("click", function () {
        const attribution = rememberCta(link);
        sendAnalyticsEvent(link.dataset.analyticsEvent || "cta_click", {
          event_category: "conversion",
          event_label: attribution.cta_label || ctaLabel(link),
          destination: attribution.cta_href || ctaDestination(link),
          page_location: attribution.cta_page || currentPage()
        });
      });
    });
  }

  function setField(form, name, value) {
    const field = form.elements[name];
    if (field) {
      field.value = value || "";
    }
  }

  function clearContactAttribution(form) {
    leadAttributionFields.forEach(function (fieldName) {
      setField(form, fieldName, "");
    });
  }

  function clearContactAttributionFields() {
    document.querySelectorAll("form[data-contact-form], form.contact-form").forEach(clearContactAttribution);
  }

  function populateContactAttributionFields() {
    document.querySelectorAll("form[data-contact-form], form.contact-form").forEach(populateContactAttribution);
  }

  function populateContactAttribution(form) {
    if (!hasAnalyticsConsent()) {
      clearContactAttribution(form);
      return {};
    }

    const attribution = initAttribution();
    const utmParams = readUtmParams();

    setField(form, "lead_landing_page", attribution.landing_page || currentPage());
    setField(form, "lead_current_page", currentPage());
    setField(form, "lead_referrer", attribution.referrer || document.referrer || "");
    utmFields.forEach(function (field) {
      const key = "utm_" + field;
      setField(form, "lead_" + key, attribution[key] || utmParams[key] || "");
    });
    setField(form, "lead_cta_label", attribution.cta_label || "");
    setField(form, "lead_cta_page", attribution.cta_page || "");
    setField(form, "lead_cta_href", attribution.cta_href || "");
    return attribution;
  }

  function bindContactForms() {
    document.querySelectorAll("form[data-contact-form], form.contact-form").forEach(function (form) {
      populateContactAttribution(form);
      form.addEventListener("submit", function () {
        populateContactAttribution(form);
        sendAnalyticsEvent(form.dataset.analyticsEvent || "lead_form_submit", {
          event_category: "conversion",
          event_label:
            form.dataset.analyticsLabel ||
            form.dataset.ctaLocation ||
            (form.elements.lead_cta_label ? form.elements.lead_cta_label.value || "contact_form" : "contact_form"),
          destination: form.dataset.analyticsDestination || form.dataset.ctaDestination || "formsubmit",
          page_location: currentPage(),
          transport_type: "beacon"
        });
      });
    });
  }

  function removeBanner() {
    if (bannerResizeObserver) {
      bannerResizeObserver.disconnect();
      bannerResizeObserver = null;
    }
    syncBannerSpace(null);
    const banner = document.getElementById(bannerId);
    if (banner) {
      banner.remove();
      requestAnimationFrame(function () { window.dispatchEvent(new Event("resize")); });
    }
    if (document.body) {
      document.body.classList.remove("cookie-banner-visible");
    }
  }

  function setConsent(value) {
    currentConsent = value;
    writeConsent(value);
    if (value === accepted) {
      initAttribution();
      populateContactAttributionFields();
      loadAnalytics();
    } else {
      clearAttribution();
      clearContactAttributionFields();
      setAnalyticsEnabled(false);
    }
    removeBanner();
  }

  function renderBanner() {
    const consent = currentConsent;
    if (consent === accepted || consent === declined || !document.body || document.getElementById(bannerId)) {
      return;
    }

    const banner = document.createElement("section");
    banner.id = bannerId;
    banner.className = "cookie-banner";
    banner.setAttribute("role", "region");
    banner.setAttribute("aria-labelledby", "cookie-banner-title");
    banner.innerHTML =
      '<div class="cookie-banner-copy">' +
      '<strong id="cookie-banner-title">Cookie choice</strong>' +
      "<p>Honua only loads analytics after consent. Declining keeps the site functional and skips analytics cookies. See <a href=\"/privacy.html#cookies\">cookie details</a>.</p>" +
      "</div>" +
      '<div class="cookie-banner-actions">' +
      '<button class="btn btn-primary" type="button" data-cookie-accept>Accept analytics</button>' +
      '<button class="btn btn-ghost" type="button" data-cookie-decline>Decline</button>' +
      "</div>";

    banner.querySelector("[data-cookie-accept]").addEventListener("click", function () {
      setConsent(accepted);
    });

    banner.querySelector("[data-cookie-decline]").addEventListener("click", function () {
      setConsent(declined);
    });

    const main = document.querySelector("body > main");
    if (main) main.before(banner);
    else document.body.prepend(banner);
    document.body.classList.add("cookie-banner-visible");
    syncBannerSpace(banner);
    if (typeof ResizeObserver === "function") {
      bannerResizeObserver = new ResizeObserver(function () {
        syncBannerSpace(banner);
      });
      bannerResizeObserver.observe(banner);
    }
    requestAnimationFrame(function () {
      syncBannerSpace(banner);
      window.dispatchEvent(new Event("resize"));
    });
  }

  function bindResetButtons() {
    document.querySelectorAll("[data-cookie-reset]").forEach(function (button) {
      button.addEventListener("click", function () {
        clearConsent();
        removeBanner();
        renderBanner();
        document.querySelector("[data-cookie-accept]")?.focus();
      });
    });
  }

  function init() {
    currentConsent = readConsent();
    if (currentConsent === accepted) {
      initAttribution();
      loadAnalytics();
    } else {
      clearAttribution();
      setAnalyticsEnabled(false);
    }

    renderBanner();
    bindResetButtons();
    bindCtaTracking();
    bindContactForms();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
