/**
 * Huan Cinema Sync - Google Apps Script API Client & Cache-First Layer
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

  return {
    loadCache,
    saveCache,
    ping: (gasUrl) => request('ping', {}, { gasUrl }),
    verifyPin: (pin) => request('verifyPin', {}, { pin }),
    setPin: (newPin) => request('setPin', { newPin }),
    bootstrap: () => request('bootstrap'),
    saveMovie: (moviePayload) => request('saveMovie', moviePayload),
    deleteMovie: (movieId) => request('deleteMovie', { movie_id: movieId }),
    addEpisodes: (movieId, links) => request('addEpisodes', { movie_id: movieId, links }),
    updateEpisode: (epPayload) => request('updateEpisode', epPayload),
    deleteEpisode: (episodeId) => request('deleteEpisode', { episode_id: episodeId }),
    syncProgress: (progressPayload, keepalive = false) =>
      request('syncProgress', progressPayload, { keepalive }),
    addBookmark: (bmPayload) => request('addBookmark', bmPayload),
    deleteBookmark: (bookmarkId) => request('deleteBookmark', { bookmark_id: bookmarkId }),
    importBatch: (batchPayload) => request('importBatch', batchPayload)
  };
})();
