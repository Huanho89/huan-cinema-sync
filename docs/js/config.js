/**
 * Huan Cinema Sync - Client Configuration, Device Identity & Time Utilities (v2.0)
 */
window.CinemaConfig = (function () {
  const KEYS = {
    GAS_URL: 'hcs_gas_url',
    FB_APP_ID: 'hcs_fb_app_id',
    PIN: 'hcs_pin',
    CACHE: 'hcs_library_cache_v1',
    CINEMA_MODE: 'hcs_cinema_mode',
    DEVICE_ID: 'hcs_device_id',
    DEVICE_NAME: 'hcs_device_name',
    SMART_REWIND: 'hcs_smart_rewind',
    OFFLINE_QUEUE: 'hcs_offline_sync_queue_v1',
    PLAYBACK_RATE: 'hcs_playback_rate'
  };

  const DEFAULTS = {
    GAS_URL: 'https://script.google.com/macros/s/AKfycbz92Ht5wV1XFjPATbnQtdB2ArqUss6aUnW7Jdd4vk82EJmq6Az0QBJYl5WEaN1reHac/exec',
    FB_APP_ID: '2248238362742414',
    SYNC_INTERVAL_MS: 15000,
    HEARTBEAT_INTERVAL_MS: 45000,
    MIN_SYNC_DELTA_SEC: 10,
    SMART_REWIND_SEC: 5
  };

  // Allow 1-click config on Mobile via URL param: ?api=https://script.google.com/.../exec
  function hydrateFromQueryString() {
    try {
      const params = new URLSearchParams(window.location.search);
      const apiParam = params.get('api');
      if (apiParam && /^https:\/\/script\.google\.com\/macros\/s\/.+\/exec/i.test(apiParam)) {
        localStorage.setItem(KEYS.GAS_URL, apiParam.trim());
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

  function detectDefaultDeviceName() {
    const ua = navigator.userAgent || '';
    const isTouch = navigator.maxTouchPoints > 1;
    const minDim = Math.min(window.screen.width || 0, window.screen.height || 0);

    if (/iPad/i.test(ua) || (/Macintosh/i.test(ua) && isTouch)) return '📲 iPad';
    if (/iPhone/i.test(ua)) return '📱 iPhone';
    if (/Android/i.test(ua)) {
      return minDim >= 600 || !/Mobile/i.test(ua) ? '📲 Tablet Android' : '📱 Điện thoại Android';
    }
    if (/Windows/i.test(ua)) return '💻 PC Windows';
    if (/Macintosh/i.test(ua)) return '💻 Mac';
    return '🖥 Thiết bị Web';
  }

  function getDeviceId() {
    let id = localStorage.getItem(KEYS.DEVICE_ID);
    if (!id) {
      id = 'dev_' + Math.random().toString(36).substring(2, 10) + Date.now().toString(36).slice(-4);
      localStorage.setItem(KEYS.DEVICE_ID, id);
    }
    return id;
  }

  function getDeviceName() {
    return (localStorage.getItem(KEYS.DEVICE_NAME) || detectDefaultDeviceName()).trim();
  }

  function setDeviceName(name) {
    const clean = String(name || '').trim();
    if (!clean) {
      localStorage.removeItem(KEYS.DEVICE_NAME);
    } else {
      localStorage.setItem(KEYS.DEVICE_NAME, clean);
    }
  }

  function getSmartRewind() {
    const raw = localStorage.getItem(KEYS.SMART_REWIND);
    return raw === null ? true : raw === '1';
  }

  function setSmartRewind(enabled) {
    localStorage.setItem(KEYS.SMART_REWIND, enabled ? '1' : '0');
  }

  function getPlaybackRate() {
    const val = Number(localStorage.getItem(KEYS.PLAYBACK_RATE));
    return !isNaN(val) && val >= 0.5 && val <= 3 ? val : 1;
  }

  function setPlaybackRate(rate) {
    const clean = Math.min(3, Math.max(0.5, Number(rate) || 1));
    localStorage.setItem(KEYS.PLAYBACK_RATE, String(clean));
    return clean;
  }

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
      return Number(raw) * 60;
    }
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

  function formatRelativeTime(isoString) {
    if (!isoString) return '';
    const diffMs = Date.now() - new Date(isoString).getTime();
    if (isNaN(diffMs) || diffMs < 0) return 'vừa xong';
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return 'vừa xong';
    if (mins < 60) return `${mins} phút trước`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours} giờ trước`;
    const days = Math.floor(hours / 24);
    if (days === 1) return 'hôm qua';
    return `${days} ngày trước`;
  }

  return {
    KEYS,
    DEFAULTS,
    getDeviceId,
    getDeviceName,
    setDeviceName,
    getSmartRewind,
    setSmartRewind,
    getPlaybackRate,
    setPlaybackRate,
    getGasUrl,
    setGasUrl,
    getFbAppId,
    setFbAppId,
    getPin,
    setPin,
    formatTime,
    parseTimeToSec,
    formatRelativeTime
  };
})();
