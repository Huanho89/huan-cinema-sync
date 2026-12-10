/**
 * Huan Cinema Sync - Client Configuration & Time Utilities
 */
window.CinemaConfig = (function () {
  const KEYS = {
    GAS_URL: 'hcs_gas_url',
    FB_APP_ID: 'hcs_fb_app_id',
    PIN: 'hcs_pin',
    CACHE: 'hcs_library_cache_v1',
    CINEMA_MODE: 'hcs_cinema_mode'
  };

  const DEFAULTS = {
    GAS_URL: 'https://script.google.com/macros/s/AKfycbz92Ht5wV1XFjPATbnQtdB2ArqUss6aUnW7Jdd4vk82EJmq6Az0QBJYl5WEaN1reHac/exec',
    FB_APP_ID: '2248238362742414',
    SYNC_INTERVAL_MS: 15000,
    MIN_SYNC_DELTA_SEC: 10
  };

  // Allow 1-click config on Mobile via URL param: ?api=https://script.google.com/.../exec
  function hydrateFromQueryString() {
    try {
      const params = new URLSearchParams(window.location.search);
      const apiParam = params.get('api');
      if (apiParam && /^https:\/\/script\.google\.com\/macros\/s\/.+\/exec/i.test(apiParam)) {
        localStorage.setItem(KEYS.GAS_URL, apiParam.trim());
        // Clean URL without reloading
        params.delete('api');
        const cleanQuery = params.toString();
        const cleanUrl = window.location.pathname + (cleanQuery ? '?' + cleanQuery : '') + window.location.hash;
        window.history.replaceState({}, '', cleanUrl);
      }
    } catch (e) {
      // Ignore URL parsing errors
    }
  }

  hydrateFromQueryString();

  function getGasUrl() {
    return (localStorage.getItem(KEYS.GAS_URL) || DEFAULTS.GAS_URL || '').trim();
  }

  function setGasUrl(url) {
    localStorage.setItem(KEYS.GAS_URL, String(url || '').trim());
  }

  function getFbAppId() {
    return (localStorage.getItem(KEYS.FB_APP_ID) || DEFAULTS.FB_APP_ID).trim();
  }

  function setFbAppId(id) {
    localStorage.setItem(KEYS.FB_APP_ID, String(id || DEFAULTS.FB_APP_ID).trim());
  }

  function getPin() {
    return (localStorage.getItem(KEYS.PIN) || '').trim();
  }

  function setPin(pin) {
    if (!pin) {
      localStorage.removeItem(KEYS.PIN);
    } else {
      localStorage.setItem(KEYS.PIN, String(pin).trim());
    }
  }

  function formatTime(totalSeconds) {
    const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
  }

  function parseTimeToSec(input) {
    const raw = String(input || '').trim();
    if (!raw) return null;
    if (/^\d+$/.test(raw)) {
      return Number(raw) * 60; // Plain number treated as minutes for quick mobile input
    }
    // Support :, ., -, or spaces as separators (fast on mobile numeric keyboard: e.g. 1.29.41)
    const parts = raw.split(/[:.\-\s]+/).filter(Boolean).map((p) => Number(p));
    if (parts.some((n) => isNaN(n) || n < 0)) return null;
    if (parts.length === 2) {
      return parts[0] * 60 + parts[1];
    }
    if (parts.length === 3) {
      return parts[0] * 3600 + parts[1] * 60 + parts[2];
    }
    return null;
  }

  return {
    KEYS,
    DEFAULTS,
    getGasUrl,
    setGasUrl,
    getFbAppId,
    setFbAppId,
    getPin,
    setPin,
    formatTime,
    parseTimeToSec
  };
})();
