/**
 * Huan Cinema Sync - Google Apps Script API Client, Cache-First & Offline Sync Queue (v2.0)
 * Sends POST with text/plain;charset=utf-8 to bypass CORS preflight on GAS.
 */
window.CinemaAPI = (function () {
  const { KEYS, getGasUrl, getPin } = window.CinemaConfig;

  function loadCache() {
    try {
      const raw = localStorage.getItem(KEYS.CACHE);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (e) {
      return null;
    }
  }

  function saveCache(data) {
    try {
      localStorage.setItem(KEYS.CACHE, JSON.stringify({
        movies: data.movies || [],
        episodes: data.episodes || [],
        bookmarks: data.bookmarks || [],
        cachedAt: new Date().toISOString()
      }));
    } catch (e) {
      // Ignore storage quota errors
    }
  }

  // Offline Sync Queue: stores latest unsynced progress per episode_id
  function loadOfflineQueue() {
    try {
      const raw = localStorage.getItem(KEYS.OFFLINE_QUEUE);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (e) {
      return {};
    }
  }

  function saveOfflineQueue(queueObj) {
    try {
      localStorage.setItem(KEYS.OFFLINE_QUEUE, JSON.stringify(queueObj || {}));
    } catch (e) {
      // Ignore storage errors
    }
  }

  function enqueueOfflineSync(progressPayload) {
    if (!progressPayload || !progressPayload.episode_id) return;
    const queue = loadOfflineQueue();
    queue[progressPayload.episode_id] = {
      ...progressPayload,
      queued_at: new Date().toISOString()
    };
    saveOfflineQueue(queue);
  }

  function getOfflineQueueCount() {
    return Object.keys(loadOfflineQueue()).length;
  }

  async function request(action, payload = {}, options = {}) {
    const gasUrl = options.gasUrl || getGasUrl();
    if (!gasUrl) {
      const err = new Error('Chưa cấu hình Google Apps Script Web App URL.');
      err.code = 'NO_API_URL';
      throw err;
    }

    const pin = options.pin !== undefined ? options.pin : getPin();
    const fetchOpts = {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8'
      },
      body: JSON.stringify({
        action,
        pin,
        payload
      }),
      redirect: 'follow'
    };

    if (options.keepalive) {
      fetchOpts.keepalive = true;
    }

    const response = await fetch(gasUrl, fetchOpts);
    if (!response.ok) {
      throw new Error(`Lỗi HTTP ${response.status} từ Google Apps Script.`);
    }

    const json = await response.json();
    if (!json.ok) {
      const apiErr = new Error(json.message || 'Yêu cầu thất bại.');
      apiErr.code = json.error || 'API_ERROR';
      throw apiErr;
    }
    return json;
  }

  async function flushOfflineQueue() {
    const queue = loadOfflineQueue();
    const epIds = Object.keys(queue);
    if (epIds.length === 0 || !getGasUrl()) return { flushed: 0, remaining: epIds.length };

    let flushed = 0;
    for (let i = 0; i < epIds.length; i++) {
      const epId = epIds[i];
      const item = queue[epId];
      try {
        await request('syncProgress', item);
        delete queue[epId];
        flushed += 1;
      } catch (e) {
        // Stop flushing if still offline
        break;
      }
    }
    saveOfflineQueue(queue);
    return { flushed, remaining: Object.keys(queue).length };
  }

  return {
    loadCache,
    saveCache,
    enqueueOfflineSync,
    getOfflineQueueCount,
    flushOfflineQueue,
    ping: (gasUrl) => request('ping', {}, { gasUrl }),
    verifyPin: (pin) => request('verifyPin', {}, { pin }),
    setPin: (newPin) => request('setPin', { newPin }),
    bootstrap: () => request('bootstrap'),
    heartbeat: (activeMovieId) => request('heartbeat', { active_movie_id: activeMovieId || '' }),
    saveMovie: (moviePayload) => request('saveMovie', moviePayload),
    deleteMovie: (movieId) => request('deleteMovie', { movie_id: movieId }),
    addEpisodes: (movieId, links) => request('addEpisodes', { movie_id: movieId, links }),
    updateEpisode: (epPayload) => request('updateEpisode', epPayload),
    deleteEpisode: (episodeId) => request('deleteEpisode', { episode_id: episodeId }),
    syncProgress: (progressPayload, keepalive = false) =>
      request('syncProgress', progressPayload, { keepalive }),
    addBookmark: (bmPayload) => request('addBookmark', bmPayload),
    deleteBookmark: (bookmarkId) => request('deleteBookmark', { bookmark_id: bookmarkId }),
    importBatch: (batchPayload) => request('importBatch', batchPayload),
    getDirectStream: (url) => request('getDirectStream', { url })
  };
})();
