/**
 * Huan Cinema Sync - Main Application Controller
 */
(function () {
  const {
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
  } = window.CinemaConfig;
  const API = window.CinemaAPI;

  const state = {
    movies: [],
    episodes: [],
    bookmarks: [],
    filterStatus: 'all',
    filterTag: '',
    searchQuery: '',
    sortBy: 'recent',
    activeMovieId: null,
    activeEpisodeId: null,
    activeSideTab: 'episodes',
    cinemaMode: localStorage.getItem(KEYS.CINEMA_MODE) === '1',
    lightsOff: false,
    pendingHandoff: null,
    lastSessionWatch: null,
    lastHandoffUrl: '',
    lastAutoPullAt: 0,
    heartbeatInterval: null,
    hasRestoredHash: false,
    sleepEndAt: 0,
    sleepInterval: null,
    parsedImportGroups: [],
    brightnessPct: 100,
    volumePct: 100,
    foldZoomLevel: 0, // 0: Fit, 1: Soft Zoom, 2: Fill
    touchLocked: false,
    audioBoost: 1.0,
    fsAutoHideTimer: null
  };

  // Warm, zero-purple cinematic poster palettes
  const POSTER_GRADIENTS = [
    'linear-gradient(135deg, #2a1815, #121318)',
    'linear-gradient(135deg, #2b2114, #121417)',
    'linear-gradient(135deg, #132524, #0f1316)',
    'linear-gradient(135deg, #241a18, #14171d)',
    'linear-gradient(135deg, #1c2419, #101315)',
    'linear-gradient(135deg, #2d1619, #111317)'
  ];

  const STATUS_LABELS = {
    watching: 'Đang xem',
    plan_to_watch: 'Xem sau',
    completed: 'Đã xong',
    paused: 'Tạm dừng'
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);
  let player = null;
  let toastTimer = null;

  function showToast(msg, duration = 2600) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), duration);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function hashGradient(seed) {
    let h = 0;
    const s = String(seed || 'cinema');
    for (let i = 0; i < s.length; i++) {
      h = (h * 31 + s.charCodeAt(i)) >>> 0;
    }
    return POSTER_GRADIENTS[h % POSTER_GRADIENTS.length];
  }

  function getMonogram(title) {
    const words = String(title || 'HC').trim().split(/\s+/).filter(Boolean);
    if (words.length >= 2) {
      return (words[0][0] + words[1][0]).toUpperCase();
    }
    return String(title || 'HC').substring(0, 2).toUpperCase();
  }

  function setSyncDot(status) {
    const dot = $('syncDot');
    dot.classList.remove('syncing', 'offline');
    if (status === 'syncing') dot.classList.add('syncing');
    if (status === 'offline') dot.classList.add('offline');
  }

  function normalizePartLabel(raw) {
    const t = String(raw || '').trim();
    if (!t) return '';
    if (/^\d+(?:\.\d+)?$/.test(t)) return `P${t}`;
    const m = t.match(/^(?:p|phần|phan|part)\s*(\d+(?:\.\d+)?)$/i);
    if (m && m[1]) return `P${m[1]}`;
    return t;
  }

  function extractSmartPartNumber(partStr, titleStr) {
    const p = String(partStr || '').trim();
    if (p) {
      const m = p.match(/(?:^|[^0-9])(\d+(?:\.\d+)?)/);
      if (m && m[1]) return Number(m[1]);
    }
    const t = String(titleStr || '').trim();
    const tm = t.match(/(?:\b(?:p|phần|phan|part)\s*(\d+(?:\.\d+)?))/i);
    if (tm && tm[1]) return Number(tm[1]);
    return 0;
  }

  function formatEpisodeDisplayTitle(ep) {
    if (!ep) return '';
    const base = ep.title || `Tập ${ep.episode_number}`;
    const part = normalizePartLabel(ep.part);
    if (part && !base.toLowerCase().includes(part.toLowerCase())) {
      return `${base} • ${part}`;
    }
    return base;
  }

  function extractSmartEpisodeNumber(title, fallbackNum) {
    const t = String(title || '').trim();
    // Match explicit episode labels first: "Tập 2", "Tap 12", "Ep 3", "Episode 4", "#5"
    const explicit = t.match(/(?:tập|tap|ep|episode|#)\s*(\d+(?:\.\d+)?)/i);
    if (explicit && explicit[1]) {
      return Number(explicit[1]);
    }
    // Fallback to standalone leading/trailing number if title is purely numeric or starts with number
    const leading = t.match(/^(\d+(?:\.\d+)?)\b/);
    if (leading && leading[1]) {
      return Number(leading[1]);
    }
    const n = Number(fallbackNum);
    return isNaN(n) ? 0 : n;
  }

  function getEpisodesForMovie(movieId) {
    return state.episodes
      .filter((ep) => ep.movie_id === movieId)
      .sort((a, b) => {
        const numA = extractSmartEpisodeNumber(a.title, a.episode_number);
        const numB = extractSmartEpisodeNumber(b.title, b.episode_number);
        if (numA !== numB) return numA - numB;
        const epNumDiff = (Number(a.episode_number) || 0) - (Number(b.episode_number) || 0);
        if (epNumDiff !== 0) return epNumDiff;
        const partA = extractSmartPartNumber(a.part, a.title);
        const partB = extractSmartPartNumber(b.part, b.title);
        if (partA !== partB) return partA - partB;
        const partStrDiff = String(a.part || '').localeCompare(String(b.part || ''), 'vi', { numeric: true });
        if (partStrDiff !== 0) return partStrDiff;
        return String(a.title || '').localeCompare(String(b.title || ''), 'vi', { numeric: true });
      });
  }

  // Always resolves the exact last-watched episode independently for each movie
  function getLastWatchedEpisodeForMovie(movie) {
    if (!movie) return null;
    const eps = getEpisodesForMovie(movie.movie_id);
    if (eps.length === 0) return null;

    if (movie.current_episode_id) {
      const explicit = eps.find((e) => e.episode_id === movie.current_episode_id);
      if (explicit) return explicit;
    }

    const withHistory = eps
      .filter((e) => e.last_watched_at || (e.current_time_sec || 0) > 0)
      .sort((a, b) => new Date(b.last_watched_at || 0) - new Date(a.last_watched_at || 0));
    if (withHistory.length > 0) return withHistory[0];

    return eps[0];
  }

  function rememberSelectedEpisode(movieId, episodeId) {
    const mov = state.movies.find((m) => m.movie_id === movieId);
    if (!mov || !episodeId) return;
    const now = new Date().toISOString();
    mov.current_episode_id = episodeId;
    mov.last_watched_at = now;
    if (mov.status === 'plan_to_watch' || mov.status === 'paused') {
      mov.status = 'watching';
    }
    API.saveCache(state);
    if (getGasUrl()) {
      API.saveMovie({
        movie_id: mov.movie_id,
        current_episode_id: episodeId,
        last_watched_at: now,
        status: mov.status
      }).catch(() => {});
    }
  }

  function getBookmarksForEpisode(episodeId) {
    return state.bookmarks
      .filter((bm) => bm.episode_id === episodeId)
      .sort((a, b) => (a.time_sec || 0) - (b.time_sec || 0));
  }

  function parseBulkLinksText(rawText, startEpNum = 1, isSingle = false, startPartRaw = '') {
    const start = Math.max(1, parseInt(startEpNum, 10) || 1);
    const startPart = normalizePartLabel(startPartRaw);
    const startPartNumMatch = startPart.match(/^P(\d+)$/i);
    const startPartNum = startPartNumMatch ? parseInt(startPartNumMatch[1], 10) : 0;

    let offset = 0;
    return String(rawText || '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const lineIdx = offset;
        offset += 1;

        if (line.includes('|')) {
          const segments = line.split('|').map((s) => s.trim());
          if (segments.length >= 3) {
            const title = segments[0];
            const part = normalizePartLabel(segments[1]);
            const url = segments.slice(2).join('|').trim();
            const fallbackEp = start + lineIdx;
            const smartNum = extractSmartEpisodeNumber(title, fallbackEp);
            return url
              ? { episode_number: smartNum, title: title || `Tập ${smartNum}`, part, raw_url: url }
              : null;
          }
          const title = segments[0];
          const url = segments[1] || '';
          const fallbackEp = startPart ? start : start + lineIdx;
          const smartNum = extractSmartEpisodeNumber(title, fallbackEp);
          const inferredPart = startPart
            ? (startPartNum > 0 ? `P${startPartNum + lineIdx}` : startPart)
            : '';
          return url
            ? { episode_number: smartNum, title: title || `Tập ${smartNum}`, part: inferredPart, raw_url: url }
            : null;
        }

        if (startPart) {
          const partLabel = startPartNum > 0 ? `P${startPartNum + lineIdx}` : startPart;
          const baseTitle = isSingle && start === 1 ? 'Full' : `Tập ${start}`;
          return { episode_number: start, title: baseTitle, part: partLabel, raw_url: line };
        }

        const epNum = start + lineIdx;
        const defaultTitle = isSingle && start === 1 && lineIdx === 0 ? 'Full' : `Tập ${epNum}`;
        return { episode_number: epNum, title: defaultTitle, part: '', raw_url: line };
      })
      .filter(Boolean);
  }

  // =========================================================================
  // DATA SYNC & BOOTSTRAP
  // =========================================================================

  function hydrateFromCache() {
    const cached = API.loadCache();
    if (cached) {
      state.movies = cached.movies || [];
      state.episodes = cached.episodes || [];
      state.bookmarks = cached.bookmarks || [];
      renderLibrary();
    }
  }

  function checkCrossDeviceHandoff(prevActiveEp, newMovies, newEpisodes) {
    if (!state.activeMovieId) return;
    const serverMovie = newMovies.find((m) => m.movie_id === state.activeMovieId);
    if (!serverMovie) return;

    const serverTargetEpId = serverMovie.current_episode_id || state.activeEpisodeId;
    const serverEp = newEpisodes.find((e) => e.episode_id === serverTargetEpId);
    if (!serverEp || !serverEp.last_watched_at) return;

    const localWatchedMs = prevActiveEp && prevActiveEp.last_watched_at
      ? new Date(prevActiveEp.last_watched_at).getTime()
      : 0;
    const serverWatchedMs = new Date(serverEp.last_watched_at).getTime();
    const localSec = player ? player.currentSec : (prevActiveEp ? prevActiveEp.current_time_sec : 0);

    const isDifferentEp = serverEp.episode_id !== state.activeEpisodeId;
    const serverSec = serverEp.current_time_sec || 0;
    const isHigherOrNewerTime =
      (serverSec > localSec + 8) ||
      (serverWatchedMs > localWatchedMs + 8000 && Math.abs(serverSec - localSec) >= 10 && serverSec > 0);

    if ((isDifferentEp && serverWatchedMs > localWatchedMs + 5000) || isHigherOrNewerTime) {
      showHandoffAlert(serverMovie.movie_id, serverEp);
    }
  }

  function showHandoffAlert(movieId, serverEp) {
    if (!serverEp) return;
    const epTitle = formatEpisodeDisplayTitle(serverEp);
    const devPrefix = serverEp.last_device_name ? `${serverEp.last_device_name} • ` : '';
    const relTime = serverEp.last_watched_at ? ` (${formatRelativeTime(serverEp.last_watched_at)})` : '';
    state.pendingHandoff = {
      movieId,
      episodeId: serverEp.episode_id,
      episodeTitle: epTitle,
      timeSec: serverEp.current_time_sec || 0,
      fromOtherDevice: Boolean(serverEp.last_device_id && serverEp.last_device_id !== getDeviceId())
    };
    $('handoffMessage').textContent = `${devPrefix}${epTitle} • Mốc ${formatTime(state.pendingHandoff.timeSec)}${relTime}`;
    $('handoffBanner').classList.remove('hidden');
  }

  async function flushOfflineQueueIfAny(silent = true) {
    if (API.getOfflineQueueCount() === 0 || !navigator.onLine) return;
    try {
      const res = await API.flushOfflineQueue();
      if (res.flushed > 0 && !silent) {
        showToast(`☁ Đã tự đồng bộ bù ${res.flushed} mốc đã lưu khi mất mạng!`);
      }
    } catch (e) {
      // Retry next time
    }
  }

  async function syncFromServer(showFeedback = false) {
    const gasUrl = getGasUrl();
    $('setupBanner').classList.toggle('hidden', Boolean(gasUrl));
    if (!gasUrl) {
      setSyncDot('offline');
      renderLibrary();
      return;
    }

    await flushOfflineQueueIfAny(true);

    const prevActiveEp = state.activeEpisodeId
      ? { ...state.episodes.find((e) => e.episode_id === state.activeEpisodeId) }
      : null;

    setSyncDot('syncing');
    state.lastAutoPullAt = Date.now();
    try {
      const res = await API.bootstrap();
      const data = res.data || {};
      const newMovies = data.movies || [];
      const newEpisodes = data.episodes || [];
      const newBookmarks = data.bookmarks || [];

      checkCrossDeviceHandoff(prevActiveEp, newMovies, newEpisodes);

      state.movies = newMovies;
      state.episodes = newEpisodes;
      state.bookmarks = newBookmarks;
      API.saveCache(state);
      setSyncDot('online');
      $('pinGate').classList.add('hidden');

      renderLibrary();
      if (state.activeMovieId) {
        renderWatchSidebar();
        renderRecapStrip();
      } else if (!state.hasRestoredHash) {
        restoreFromUrlHash();
      }
      if (showFeedback) {
        showToast('Đã đồng bộ dữ liệu mới nhất từ Google Sheets.');
      }
    } catch (err) {
      setSyncDot('offline');
      renderLibrary();
      if (err.code === 'PIN_INVALID') {
        openPinGate();
        return;
      }
      if (showFeedback) {
        showToast('Không thể đồng bộ: ' + err.message, 3500);
      }
    }
  }

  // [M] Lightweight 45-second Background Heartbeat (zero-lag cross-device updates)
  async function runBackgroundHeartbeat() {
    if (document.visibilityState === 'hidden' || !navigator.onLine || !getGasUrl()) return;
    if (!$('pinGate').classList.contains('hidden')) return;
    try {
      const res = await API.heartbeat(state.activeMovieId || '');
      const hb = res.data || {};

      // [N] Update globally latest movie/episode for Hero Spotlight if changed on another device
      if (hb.latestMovie) {
        const mIdx = state.movies.findIndex((m) => m.movie_id === hb.latestMovie.movie_id);
        if (mIdx >= 0) {
          const prevLast = state.movies[mIdx].last_watched_at || '';
          state.movies[mIdx] = hb.latestMovie;
          if (hb.latestEpisode) {
            const eIdx = state.episodes.findIndex((e) => e.episode_id === hb.latestEpisode.episode_id);
            if (eIdx >= 0) state.episodes[eIdx] = hb.latestEpisode;
          }
          if (!state.activeMovieId && hb.latestMovie.last_watched_at !== prevLast) {
            API.saveCache(state);
            renderHeroSpotlight();
            renderContinueWatching();
          }
        }
      }

      // Check if another device moved ahead on the movie currently open on this screen
      if (state.activeMovieId && hb.activeEpisode) {
        const serverEp = hb.activeEpisode;
        const localSec = player ? player.currentSec : 0;
        const fromOther = serverEp.last_device_id && serverEp.last_device_id !== getDeviceId();
        const isDiffEp = serverEp.episode_id !== state.activeEpisodeId;
        const isAhead = (serverEp.current_time_sec || 0) > localSec + 12;

        if (fromOther && (isDiffEp || isAhead)) {
          const eIdx = state.episodes.findIndex((e) => e.episode_id === serverEp.episode_id);
          if (eIdx >= 0) state.episodes[eIdx] = serverEp;
          if (hb.activeMovie) {
            const mIdx = state.movies.findIndex((m) => m.movie_id === hb.activeMovie.movie_id);
            if (mIdx >= 0) state.movies[mIdx] = hb.activeMovie;
          }
          API.saveCache(state);
          renderWatchSidebar();
          showHandoffAlert(state.activeMovieId, serverEp);
        }
      }
    } catch (e) {
      // Silently ignore transient heartbeat errors
    }
  }

  function startBackgroundHeartbeat() {
    if (state.heartbeatInterval) clearInterval(state.heartbeatInterval);
    state.heartbeatInterval = setInterval(runBackgroundHeartbeat, DEFAULTS.HEARTBEAT_INTERVAL_MS);
  }

  function restoreFromUrlHash() {
    state.hasRestoredHash = true;
    const hash = window.location.hash || '';
    // Support #watch/<movieId>/<epId>?t=<sec>&from=<device> (QR Handoff link [J])
    const match = hash.match(/^#watch\/([^/?]+)(?:\/([^/?]+))?(?:\?(.*))?$/);
    if (match && match[1]) {
      const mov = state.movies.find((m) => m.movie_id === match[1]);
      if (mov) {
        let overrideSec = null;
        let fromHandoff = false;
        if (match[3]) {
          const qp = new URLSearchParams(match[3]);
          const tVal = Number(qp.get('t'));
          if (!isNaN(tVal) && tVal > 0) {
            overrideSec = Math.floor(tVal);
            fromHandoff = true;
          }
        }
        openMovie(match[1], match[2] || null, { overrideSec, fromOtherDevice: fromHandoff });
      }
    }
  }

  // =========================================================================
  // RENDER LIBRARY VIEW
  // =========================================================================

  function renderLibrary() {
    renderHeroSpotlight();
    renderContinueWatching();
    renderTagFilterBar();
    renderMovieGrid();
    renderMiniResumeBar();
  }

  // [A] & [N] Netflix-style Hero Spotlight for the globally latest watched movie
  function renderHeroSpotlight() {
    const heroEl = $('heroSpotlight');
    if (!heroEl) return;

    const candidates = state.movies
      .filter((m) => m.last_watched_at || m.status === 'watching')
      .sort((a, b) => new Date(b.last_watched_at || b.created_at || 0) - new Date(a.last_watched_at || a.created_at || 0));

    const movie = candidates[0];
    if (!movie) {
      heroEl.classList.add('hidden');
      return;
    }

    const curEp = getLastWatchedEpisodeForMovie(movie);
    if (!curEp) {
      heroEl.classList.add('hidden');
      return;
    }

    const curSec = curEp.current_time_sec || 0;
    const durSec = curEp.duration_sec || 0;
    const pct = durSec > 0 ? Math.min(100, Math.round((curSec / durSec) * 100)) : curSec > 0 ? 35 : 4;
    const devLabel = curEp.last_device_name
      ? `Vừa xem trên ${curEp.last_device_name}${curEp.last_watched_at ? ' • ' + formatRelativeTime(curEp.last_watched_at) : ''}`
      : 'Đang xem gần nhất';
    const epTitle = formatEpisodeDisplayTitle(curEp);
    const timeStr = durSec > 0
      ? `${epTitle} • ${formatTime(curSec)} / ${formatTime(durSec)} (${pct}%)`
      : `${epTitle} • Mốc ${formatTime(curSec)}`;

    const bgStyle = movie.poster_url
      ? `background-image: url('${escapeHtml(movie.poster_url)}')`
      : `background: ${hashGradient(movie.title)}`;

    heroEl.classList.remove('hidden');
    heroEl.innerHTML = `
      <div class="hero-bg" style="${bgStyle}"></div>
      <div class="hero-scrim"></div>
      <div class="hero-content">
        <div class="hero-left">
          <div class="hero-kicker">🔄 ${escapeHtml(devLabel)}</div>
          <h2 class="hero-title">${escapeHtml(movie.title)}</h2>
          <div class="hero-meta-line">${escapeHtml(timeStr)}</div>
          ${curEp.recap_note ? `<div class="hero-recap">💬 ${escapeHtml(curEp.recap_note)}</div>` : ''}
          <div class="hero-progress-wrap">
            <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
          </div>
        </div>
        <div class="hero-actions">
          <button type="button" class="btn-hero-play" data-open-movie="${escapeHtml(movie.movie_id)}">
            ▶ Xem tiếp ngay
          </button>
        </div>
      </div>
    `;
  }

  // [H] Mini Floating Resume Pill
  function renderMiniResumeBar() {
    const bar = $('miniResumeBar');
    if (!bar) return;
    if (state.activeMovieId || !state.lastSessionWatch) {
      bar.classList.add('hidden');
      return;
    }
    const { movieId, episodeId } = state.lastSessionWatch;
    const mov = state.movies.find((m) => m.movie_id === movieId);
    const ep = state.episodes.find((e) => e.episode_id === episodeId);
    if (!mov || !ep) {
      bar.classList.add('hidden');
      return;
    }
    $('miniResumeTitle').textContent = mov.title;
    $('miniResumeSub').textContent = `${formatEpisodeDisplayTitle(ep)} • ${formatTime(ep.current_time_sec)}`;
    bar.classList.remove('hidden');
  }

  function renderTagFilterBar() {
    const bar = $('tagFilterBar');
    const tagSet = new Set();
    state.movies.forEach((m) => {
      String(m.tags || '')
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .forEach((t) => tagSet.add(t));
    });

    const tags = Array.from(tagSet).sort((a, b) => a.localeCompare(b, 'vi'));
    if (tags.length === 0) {
      bar.classList.add('hidden');
      state.filterTag = '';
      return;
    }

    bar.classList.remove('hidden');
    bar.innerHTML = [
      `<button type="button" class="tag-chip ${!state.filterTag ? 'active' : ''}" data-filter-tag="">Tất cả thể loại</button>`,
      ...tags.map(
        (t) =>
          `<button type="button" class="tag-chip ${state.filterTag === t ? 'active' : ''}" data-filter-tag="${escapeHtml(t)}">#${escapeHtml(t)}</button>`
      )
    ].join('');
  }

  function renderContinueWatching() {
    const section = $('continueSection');
    const rail = $('continueRail');

    const watchingMovies = state.movies
      .filter((m) => m.status === 'watching' || (m.last_watched_at && m.status !== 'completed'))
      .sort((a, b) => new Date(b.last_watched_at || 0) - new Date(a.last_watched_at || 0))
      .slice(0, 18);

    if (watchingMovies.length === 0) {
      section.classList.add('hidden');
      return;
    }

    section.classList.remove('hidden');
    $('continueCount').textContent = `${watchingMovies.length} phim đang xem`;

    rail.innerHTML = watchingMovies
      .map((movie) => {
        const curEp = getLastWatchedEpisodeForMovie(movie);
        const epLabel = curEp
          ? `${formatEpisodeDisplayTitle(curEp)} • ${formatTime(curEp.current_time_sec)}` +
            (curEp.last_device_name ? ` • ${curEp.last_device_name}` : '')
          : 'Chưa có tập';
        const pct =
          curEp && curEp.duration_sec > 0
            ? Math.min(100, Math.round((curEp.current_time_sec / curEp.duration_sec) * 100))
            : curEp && curEp.current_time_sec > 0
              ? 35
              : 5;

        const thumbStyle = movie.poster_url
          ? `background-image: url('${escapeHtml(movie.poster_url)}')`
          : `background: ${hashGradient(movie.title)}`;

        return `
          <article class="continue-card" data-open-movie="${escapeHtml(movie.movie_id)}">
            <div class="continue-thumb" style="${thumbStyle}">
              <span class="continue-play-badge">▶</span>
            </div>
            <div class="continue-info">
              <h3>${escapeHtml(movie.title)}</h3>
              <div class="continue-ep">${escapeHtml(epLabel)}</div>
              <div class="progress-track">
                <div class="progress-fill" style="width:${pct}%"></div>
              </div>
            </div>
          </article>
        `;
      })
      .join('');
  }

  function renderMovieGrid() {
    const grid = $('movieGrid');
    const emptyEl = $('emptyLibrary');
    const q = state.searchQuery.toLowerCase().trim();

    let list = state.movies.filter((m) => {
      if (state.filterStatus === 'favorite' && !m.is_favorite) return false;
      if (
        state.filterStatus !== 'all' &&
        state.filterStatus !== 'favorite' &&
        m.status !== state.filterStatus
      ) {
        return false;
      }
      if (state.filterTag) {
        const movieTags = String(m.tags || '')
          .split(',')
          .map((t) => t.trim().toLowerCase());
        if (!movieTags.includes(state.filterTag.toLowerCase())) return false;
      }
      if (q) {
        const hay = `${m.title} ${m.tags} ${m.notes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (state.sortBy === 'title') {
        return String(a.title).localeCompare(String(b.title), 'vi');
      }
      if (state.sortBy === 'newest') {
        return new Date(b.created_at || 0) - new Date(a.created_at || 0);
      }
      const timeA = new Date(a.last_watched_at || a.created_at || 0).getTime();
      const timeB = new Date(b.last_watched_at || b.created_at || 0).getTime();
      return timeB - timeA;
    });

    if (list.length === 0) {
      grid.innerHTML = '';
      emptyEl.classList.remove('hidden');
      return;
    }

    emptyEl.classList.add('hidden');
    grid.innerHTML = list
      .map((movie) => {
        const eps = getEpisodesForMovie(movie.movie_id);
        const doneCount = eps.filter((e) => e.is_completed).length;
        const typeBadge = movie.type === 'series' ? `Phim bộ • ${eps.length} tập` : 'Phim lẻ';
        const curEp = getLastWatchedEpisodeForMovie(movie);
        const hasSavedMilestone = Boolean(curEp && (curEp.current_time_sec > 0 || curEp.last_watched_at));
        const timeMeta = hasSavedMilestone
          ? `${formatEpisodeDisplayTitle(curEp)} • ${formatTime(curEp.current_time_sec)}${curEp.duration_sec > 0 ? ' / ' + formatTime(curEp.duration_sec) : ''}`
          : STATUS_LABELS[movie.status] || 'Chưa xem';

        const seriesProgressHtml =
          movie.type === 'series' && eps.length > 0
            ? `<span class="series-progress-mini">${doneCount}/${eps.length} tập</span>`
            : '';

        const posterStyle = movie.poster_url
          ? `background-image: linear-gradient(to top, rgba(11,12,14,0.85), transparent 55%), url('${escapeHtml(movie.poster_url)}')`
          : `background: ${hashGradient(movie.title)}`;

        const cardPct =
          curEp && curEp.duration_sec > 0
            ? Math.min(100, Math.round((curEp.current_time_sec / curEp.duration_sec) * 100))
            : curEp && curEp.current_time_sec > 0
              ? 30
              : 0;

        return `
          <article class="movie-card" data-open-movie="${escapeHtml(movie.movie_id)}">
            <div class="movie-poster" style="${posterStyle}">
              ${!movie.poster_url ? `<div class="poster-monogram">${escapeHtml(getMonogram(movie.title))}</div>` : ''}
              <button type="button" class="card-fav-btn ${movie.is_favorite ? 'is-fav' : ''}" data-toggle-fav="${escapeHtml(movie.movie_id)}" title="Yêu thích">★</button>
              <div class="poster-badges">
                <span class="badge">${escapeHtml(typeBadge)}</span>
              </div>
              ${cardPct > 0 ? `<div class="card-progress-bar"><span style="width:${cardPct}%"></span></div>` : ''}
            </div>
            <div class="movie-body">
              <h3 class="movie-title">${escapeHtml(movie.title)}</h3>
              <div class="movie-meta">
                <span class="${hasSavedMilestone ? 'card-milestone' : ''}">${escapeHtml(timeMeta)}</span>
                ${seriesProgressHtml}
              </div>
              ${movie.tags ? `<div class="movie-tags">${escapeHtml(movie.tags)}</div>` : ''}
            </div>
          </article>
        `;
      })
      .join('');
  }

  // =========================================================================
  // WATCH VIEW & HYBRID PLAYER INTEGRATION
  // =========================================================================

  function openMovie(movieId, specificEpisodeId = null, options = {}) {
    const movie = state.movies.find((m) => m.movie_id === movieId);
    if (!movie) return;

    // Flush current movie's progress before switching directly to another movie
    if (player && state.activeMovieId && state.activeMovieId !== movieId) {
      player.readSdkPosition(true);
      player.triggerSync(true, { keepalive: true });
    }

    const eps = getEpisodesForMovie(movieId);
    const targetEp =
      (specificEpisodeId && eps.find((e) => e.episode_id === specificEpisodeId)) ||
      getLastWatchedEpisodeForMovie(movie) ||
      eps[0] ||
      null;

    state.activeMovieId = movieId;
    state.activeEpisodeId = targetEp ? targetEp.episode_id : null;
    state.pendingHandoff = null;
    $('handoffBanner').classList.add('hidden');
    $('miniResumeBar').classList.add('hidden');
    updateWatchHash();

    $('viewLibrary').classList.add('hidden');
    $('viewWatch').classList.remove('hidden');
    $('searchWrap').classList.add('hidden');
    document.body.classList.add('in-watch-view');
    $('watchLayout').classList.toggle('cinema-expanded', state.cinemaMode);
    setLightsOff(false);
    state.audioBoost = 1.0;
    if ($('boostValLabel')) $('boostValLabel').textContent = '100%';

    $('watchMovieTitle').textContent = movie.title;
    if (movie.notes) {
      $('watchMovieNotes').textContent = '📝 ' + movie.notes;
      $('watchMovieNotes').classList.remove('hidden');
    } else {
      $('watchMovieNotes').classList.add('hidden');
    }

    window.scrollTo({ top: 0, behavior: 'instant' });
    loadActiveEpisode(options);
    renderWatchSidebar();
  }

  function setLightsOff(on) {
    state.lightsOff = Boolean(on);
    document.body.classList.toggle('lights-off', state.lightsOff);
    $('lightsOffOverlay').classList.toggle('hidden', !state.lightsOff);
    const btn = $('btnLightsOff');
    if (btn) btn.textContent = state.lightsOff ? '☀ Bật đèn' : '💡 Tắt đèn';
  }

  function renderRecapStrip() {
    const ep = state.episodes.find((e) => e.episode_id === state.activeEpisodeId);
    const el = $('recapDisplayText');
    if (!el) return;
    if (ep && ep.recap_note) {
      el.textContent = `💬 Nhắc mạch: ${ep.recap_note}`;
      el.classList.add('has-note');
    } else {
      el.textContent = '💬 Thêm ghi chú ngắn để nhớ mạch truyện lần sau xem tiếp...';
      el.classList.remove('has-note');
    }
  }

  async function saveRecapNoteForActiveEpisode(noteText) {
    const ep = state.episodes.find((e) => e.episode_id === state.activeEpisodeId);
    if (!ep) return;
    const clean = String(noteText || '').trim();
    ep.recap_note = clean;
    renderRecapStrip();
    API.saveCache(state);
    try {
      await API.updateEpisode({ episode_id: ep.episode_id, recap_note: clean });
      showToast(clean ? '💬 Đã lưu ghi chú mạch truyện!' : 'Đã xóa ghi chú mạch truyện.');
    } catch (err) {
      showToast('Lưu tạm ghi chú local (lỗi mạng).');
    }
  }

  function openHandoffQrModal() {
    if (!state.activeMovieId || !state.activeEpisodeId || !player) return;
    const mov = state.movies.find((m) => m.movie_id === state.activeMovieId);
    const ep = state.episodes.find((e) => e.episode_id === state.activeEpisodeId);
    if (!mov || !ep) return;

    player.pauseAndPush();
    const sec = player.currentSec || ep.current_time_sec || 0;
    const epTitle = formatEpisodeDisplayTitle(ep);
    const baseUrl = window.location.origin + window.location.pathname;
    const handoffUrl = `${baseUrl}#watch/${encodeURIComponent(mov.movie_id)}/${encodeURIComponent(ep.episode_id)}?t=${sec}`;
    state.lastHandoffUrl = handoffUrl;

    $('handoffQrSubtitle').textContent = `${mov.title} • ${epTitle} • ${formatTime(sec)}`;
    $('handoffQrImg').src = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&margin=8&data=${encodeURIComponent(handoffUrl)}`;
    $('handoffRecapInput').value = ep.recap_note || '';
    $('modalHandoffQr').classList.remove('hidden');
  }

  function updateWatchHash() {
    if (state.activeMovieId) {
      const epPart = state.activeEpisodeId ? `/${state.activeEpisodeId}` : '';
      window.history.replaceState(null, '', `#watch/${state.activeMovieId}${epPart}`);
    } else if (window.location.hash) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  }

  function clearSleepTimer(silent = false) {
    if (state.sleepInterval) {
      clearInterval(state.sleepInterval);
      state.sleepInterval = null;
    }
    state.sleepEndAt = 0;
    const btn = $('btnSleepTimer');
    if (btn) {
      btn.classList.remove('sleep-active');
      btn.textContent = '🌙 Hẹn giờ';
    }
    const cancelBtn = $('btnCancelSleep');
    if (cancelBtn) cancelBtn.classList.add('hidden');
    if (!silent) showToast('Đã tắt hẹn giờ đi ngủ.');
  }

  function startSleepTimer(minutes) {
    clearSleepTimer(true);
    if (!minutes || minutes <= 0) return;

    state.sleepEndAt = Date.now() + minutes * 60 * 1000;
    const btn = $('btnSleepTimer');
    const cancelBtn = $('btnCancelSleep');
    btn.classList.add('sleep-active');
    cancelBtn.classList.remove('hidden');

    const updateCountdown = () => {
      const remainingSec = Math.max(0, Math.ceil((state.sleepEndAt - Date.now()) / 1000));
      if (remainingSec <= 0) {
        clearSleepTimer(true);
        if (player) {
          player.pauseAndPush();
          showToast(
            `🌙 Hết giờ hẹn ngủ — Đã tạm dừng và tự chốt mốc ${formatTime(player.currentSec)}!`,
            4500
          );
        }
        return;
      }
      btn.textContent = `🌙 ${formatTime(remainingSec)}`;
    };

    updateCountdown();
    state.sleepInterval = setInterval(updateCountdown, 1000);
    showToast(`🌙 Đã bật hẹn giờ đi ngủ: ${minutes} phút`);
  }

  function closeAllDropdowns() {
    $('menuSleepTimer').classList.add('hidden');
    $('menuMoreActions').classList.add('hidden');
    $('menuSpeed').classList.add('hidden');
    if ($('sheetBackdrop')) $('sheetBackdrop').classList.add('hidden');
  }

  function openDropdownMenu(menuId) {
    const el = $(menuId);
    if (!el) return;
    const wasHidden = el.classList.contains('hidden');
    closeAllDropdowns();
    if (wasHidden) {
      el.classList.remove('hidden');
      if (window.innerWidth <= 768 && $('sheetBackdrop')) {
        $('sheetBackdrop').classList.remove('hidden');
      }
    }
  }

  function updateSpeedButtonUI(rate) {
    const btn = $('btnSpeedMenu');
    if (!btn) return;
    const clean = Number(rate) || 1;
    btn.textContent = `⚡ ${clean}x`;
    btn.classList.toggle('speed-boosted', clean !== 1);
  }

  function applyPlaybackSpeed(rate) {
    const clean = setPlaybackRate(rate);
    updateSpeedButtonUI(clean);
    if (!player) return;
    const res = player.setPlaybackRate(clean);
    if (res.appliedToVideo) {
      showToast(`⚡ Tốc độ phát: ${clean}x (HTML5 Native)`);
    } else if (res.mode === 'timer') {
      showToast(`⚡ Smart Timer đặt ${clean}x (video FB đang ở chế độ Iframe)`, 3000);
    } else {
      showToast(`Đã lưu mức ${clean}x — Link này FB chặn luồng gốc nên chạy qua FB Embed (không chỉnh tốc độ iframe được).`, 3800);
    }
  }

  function closeWatchView() {
    clearSleepTimer(true);
    closeAllDropdowns();
    setLightsOff(false);
    if (state.activeMovieId && state.activeEpisodeId) {
      state.lastSessionWatch = {
        movieId: state.activeMovieId,
        episodeId: state.activeEpisodeId
      };
    }
    if (player) {
      player.destroy();
    }
    state.activeMovieId = null;
    state.activeEpisodeId = null;
    state.pendingHandoff = null;
    $('handoffBanner').classList.add('hidden');
    $('resumeBanner').classList.add('hidden');
    updateWatchHash();
    $('viewWatch').classList.add('hidden');
    $('viewLibrary').classList.remove('hidden');
    $('searchWrap').classList.remove('hidden');
    document.body.classList.remove('in-watch-view');
    renderLibrary();
  }

  function initPlayerIfNeeded() {
    if (player) return;
    player = window.HybridPlayer.create({
      onModeChange: (mode, quality) => {
        const badge = $('syncModeBadge');
        const text = $('syncModeText');
        const timerBtn = $('btnTimerToggle');
        const centerGesture = $('gestureCenter');
        badge.classList.toggle('sdk-active', mode === 'native' || mode === 'sdk');
        if (centerGesture) {
          centerGesture.classList.toggle('hidden', mode !== 'native');
        }
        updateSpeedButtonUI(getPlaybackRate());

        if (mode === 'native') {
          text.textContent = `⚡ HTML5 Native${quality ? ' (' + quality + ')' : ''} • Hỗ trợ x2`;
          if (timerBtn) timerBtn.classList.add('hidden');
        } else if (mode === 'sdk') {
          text.textContent = 'FB SDK Auto-Sync (Tự chốt khi Pause)';
          if (timerBtn) timerBtn.classList.add('hidden');
        } else if (mode === 'timer') {
          text.textContent = 'Smart Timer (FB Mobile chặn đọc giây)';
          if (timerBtn) timerBtn.classList.remove('hidden');
        } else {
          text.textContent = 'Đang tìm luồng phát tối ưu...';
          if (timerBtn) timerBtn.classList.remove('hidden');
        }
      },
      onAutoTimerStarted: () => {
        showToast('▶ Tự động đếm giờ theo video (tự lưu mỗi 15s)', 2600);
      },
      onTimerStateChange: (running) => {
        const btn = $('btnTimerToggle');
        if (!btn) return;
        btn.classList.toggle('running', running);
        btn.textContent = running ? '⏸ Dừng đếm' : '▶ Đếm giờ';
      },
      onTimeUpdate: (sec, dur) => {
        $('timeReadout').textContent =
          dur > 0 ? `${formatTime(sec)} / ${formatTime(dur)}` : formatTime(sec);
        const manualInput = $('manualTimeInput');
        if (manualInput && document.activeElement !== manualInput) {
          manualInput.value = formatTime(sec);
        }
      },
      onAutoSeeked: (sec) => {
        $('resumeBanner').classList.add('hidden');
        showToast(`Đã tự động tua tới mốc ${formatTime(sec)}`);
      },
      onSync: (progressPayload) => {
        handleSyncProgress(progressPayload);
      },
      onFinished: () => {
        showToast('Đã xem xong tập này! Bạn có thể chuyển sang tập tiếp theo.');
      }
    });
  }

  function loadActiveEpisode(options = {}) {
    initPlayerIfNeeded();
    const eps = getEpisodesForMovie(state.activeMovieId);
    const ep = eps.find((e) => e.episode_id === state.activeEpisodeId);

    if (!ep) {
      $('watchEpSubtitle').textContent = 'Chưa có tập phim — Hãy bấm "+ Thêm tập"';
      $('fbPlayerHost').innerHTML =
        '<div style="color:#a1a7b3;text-align:center;padding:24px;">Chưa có link video cho phim này.</div>';
      $('btnOpenFbExternal').href = '#';
      renderRecapStrip();
      return;
    }

    // [K] Smart Rewind -5s when resuming from another device or Handoff link
    const rawSavedSec =
      options.overrideSec !== undefined && options.overrideSec !== null
        ? Math.max(options.overrideSec, ep.current_time_sec || 0)
        : (ep.current_time_sec || 0);
    const isFromOtherDevice =
      Boolean(options.fromOtherDevice) ||
      Boolean(ep.last_device_id && ep.last_device_id !== getDeviceId());

    let startSec = rawSavedSec;
    let didRewind = false;
    if (isFromOtherDevice && getSmartRewind() && rawSavedSec > 12) {
      startSec = Math.max(0, rawSavedSec - DEFAULTS.SMART_REWIND_SEC);
      didRewind = true;
    }

    const idx = eps.findIndex((e) => e.episode_id === ep.episode_id);
    const devSuffix = ep.last_device_name ? ` • ${ep.last_device_name}` : '';
    $('watchEpSubtitle').textContent = `${formatEpisodeDisplayTitle(ep)} • Mốc: ${formatTime(startSec)}${devSuffix}`;
    $('manualTimeInput').value = formatTime(startSec);
    $('btnOpenFbExternal').href = ep.raw_url || ep.canonical_url || '#';

    $('btnPrevEp').disabled = idx <= 0;
    $('btnNextEp').disabled = idx < 0 || idx >= eps.length - 1;
    $('btnToggleEpDone').classList.toggle('active-done', Boolean(ep.is_completed));
    $('btnToggleEpDone').textContent = ep.is_completed ? '✓ Đã xem xong' : '✓ Đánh dấu xong';
    $('syncSaveState').textContent = 'Đã đồng bộ';
    updateWatchHash();
    renderRecapStrip();

    if (startSec > 10) {
      const rewindNote = didRewind ? ' (đã lùi 5s bắt nhịp thoại)' : '';
      $('resumeBannerText').textContent =
        `⏱ Tiếp tục từ ${formatTime(startSec)}${rewindNote} — Nếu video chưa tự tua, kéo thanh tua tới mốc này để xem tiếp.`;
      $('resumeBanner').classList.remove('hidden');
    } else {
      $('resumeBanner').classList.add('hidden');
    }

    player.loadEpisode(ep, startSec);
  }

  async function handleSyncProgress(payload) {
    const ep = state.episodes.find((e) => e.episode_id === payload.episode_id);
    if (ep) {
      ep.current_time_sec = payload.current_time_sec;
      if (payload.duration_sec > 0) ep.duration_sec = payload.duration_sec;
      if (payload.is_completed !== undefined) ep.is_completed = payload.is_completed;
      ep.last_watched_at = payload.client_updated_at;
    }

    const movie = state.movies.find((m) => m.movie_id === state.activeMovieId);
    if (movie && ep) {
      movie.current_episode_id = ep.episode_id;
      movie.last_watched_at = payload.client_updated_at;
      if (movie.status === 'plan_to_watch' || movie.status === 'paused') {
        movie.status = 'watching';
      }
    }

    API.saveCache(state);
    renderWatchSidebar();

    if (!getGasUrl()) {
      $('syncSaveState').textContent = 'Lưu cục bộ (chưa kết nối GAS)';
      return;
    }

    $('syncSaveState').textContent = 'Đang đồng bộ...';
    setSyncDot('syncing');
    try {
      const res = await API.syncProgress(payload, payload.keepalive);
      if (res.data && res.data.episode) {
        const idx = state.episodes.findIndex((e) => e.episode_id === res.data.episode.episode_id);
        if (idx >= 0) state.episodes[idx] = res.data.episode;
      }
      if (res.data && res.data.movie) {
        const mIdx = state.movies.findIndex((m) => m.movie_id === res.data.movie.movie_id);
        if (mIdx >= 0) state.movies[mIdx] = res.data.movie;
      }
      API.saveCache(state);
      setSyncDot('online');

      // [L] Smart Session Guard: if another device already moved further ahead, show Handoff instead of overwriting!
      if (res.data && res.data.conflictResolved === 'other_device_ahead' && res.data.episode) {
        $('syncSaveState').textContent = `Máy khác đang ở ${formatTime(res.data.episode.current_time_sec)}`;
        showHandoffAlert(state.activeMovieId, res.data.episode);
        return;
      }

      $('syncSaveState').textContent = `Đã lưu ${formatTime(payload.current_time_sec)} lúc ${new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}`;
      if (payload.reason === 'pause') {
        showToast(`⏸ Đã tự động chốt mốc ${formatTime(payload.current_time_sec)}`, 2200);
      }
    } catch (err) {
      // [G] Offline Sync Queue: save locally and auto-flush when connection returns
      API.enqueueOfflineSync(payload);
      setSyncDot('offline');
      $('syncSaveState').textContent = `Chờ có mạng (${API.getOfflineQueueCount()} mốc)`;
    }
  }

  function renderWatchSidebar() {
    if (!state.activeMovieId) return;
    const eps = getEpisodesForMovie(state.activeMovieId);
    const bms = state.activeEpisodeId ? getBookmarksForEpisode(state.activeEpisodeId) : [];

    $('epTabCount').textContent = `(${eps.length})`;
    $('bmTabCount').textContent = `(${bms.length})`;

    $('episodeList').innerHTML =
      eps.length === 0
        ? '<p class="form-hint" style="text-align:center;padding:16px;">Chưa có tập nào.</p>'
        : eps
            .map((ep) => {
              const isActive = ep.episode_id === state.activeEpisodeId;
              const partBadge = ep.part
                ? `<span class="ep-part-badge">${escapeHtml(normalizePartLabel(ep.part))}</span>`
                : '';
              return `
                <div class="ep-item ${isActive ? 'active' : ''}" data-select-ep="${escapeHtml(ep.episode_id)}">
                  <div class="ep-item-left">
                    <div class="ep-item-title">${escapeHtml(ep.title || 'Tập ' + ep.episode_number)}${partBadge}</div>
                    <div class="ep-item-sub">${ep.current_time_sec > 0 ? 'Đã xem: ' + formatTime(ep.current_time_sec) : 'Chưa xem'}</div>
                  </div>
                  <div class="ep-item-actions">
                    ${ep.is_completed ? '<span class="ep-status-done" title="Đã xem xong">✓</span>' : ''}
                    <button type="button" class="btn-tiny-edit" data-edit-ep="${escapeHtml(ep.episode_id)}" title="Sửa số tập / phần / tên / link">✎</button>
                    <button type="button" class="btn-tiny-del" data-del-ep="${escapeHtml(ep.episode_id)}" title="Xóa tập này">✕</button>
                  </div>
                </div>
              `;
            })
            .join('');

    $('bookmarkList').innerHTML =
      bms.length === 0
        ? '<p class="form-hint" style="text-align:center;padding:16px;">Chưa có mốc hay nào cho tập này. Bấm "🔖 Lưu đoạn hay" khi đang xem!</p>'
        : bms
            .map(
              (bm) => `
              <div class="bm-item" data-jump-bm="${bm.time_sec}">
                <span class="bm-time">${formatTime(bm.time_sec)}</span>
                <span class="bm-note">${escapeHtml(bm.note)}</span>
                <button type="button" class="btn-tiny-del" data-del-bm="${escapeHtml(bm.bookmark_id)}" title="Xóa mốc">✕</button>
              </div>
            `
            )
            .join('');
  }

  // =========================================================================
  // MODALS: MOVIE, BULK EPISODES, SETTINGS, PIN GATE
  // =========================================================================

  function openMovieModal(movieId = null) {
    const isEdit = Boolean(movieId);
    const movie = isEdit ? state.movies.find((m) => m.movie_id === movieId) : null;

    $('modalMovieTitle').textContent = isEdit ? 'Chỉnh sửa thông tin phim' : 'Thêm phim mới';
    $('fMovieId').value = movie ? movie.movie_id : '';
    $('fTitle').value = movie ? movie.title : '';
    $('fType').value = movie ? movie.type : 'single';
    $('fStatus').value = movie ? movie.status : 'watching';
    $('fTags').value = movie ? movie.tags : '';
    $('fPoster').value = movie ? movie.poster_url : '';
    $('fNotes').value = movie ? movie.notes : '';
    $('fFavorite').checked = movie ? Boolean(movie.is_favorite) : false;
    $('fLinks').value = '';
    $('fStartEp').value = '1';
    if ($('fStartPart')) $('fStartPart').value = '';

    $('fLinksGroup').classList.toggle('hidden', isEdit);
    $('btnDeleteMovie').classList.toggle('hidden', !isEdit);
    updateLinksFieldLabel();
    $('modalMovie').classList.remove('hidden');
    $('fTitle').focus();
  }

  function updateLinksFieldLabel() {
    const isSeries = $('fType').value === 'series';
    $('fLinksLabel').textContent = isSeries
      ? 'Danh sách link các tập (mỗi dòng 1 link Facebook)'
      : 'Link phim Facebook *';
  }

  async function handleSaveMovie(e) {
    e.preventDefault();
    const movieId = $('fMovieId').value.trim();
    const isNew = !movieId;
    const startEp = parseInt($('fStartEp').value, 10) || 1;
    const startPart = $('fStartPart') ? $('fStartPart').value.trim() : '';
    const isSingle = $('fType').value === 'single';
    const links = isNew ? parseBulkLinksText($('fLinks').value, startEp, isSingle, startPart) : [];

    if (isNew && links.length === 0) {
      showToast('Vui lòng dán ít nhất 1 link Facebook.');
      return;
    }

    const btn = $('btnSaveMovie');
    btn.disabled = true;
    btn.textContent = 'Đang lưu...';

    const payload = {
      movie_id: movieId || undefined,
      title: $('fTitle').value.trim(),
      type: $('fType').value,
      status: $('fStatus').value,
      tags: $('fTags').value.trim(),
      poster_url: $('fPoster').value.trim(),
      notes: $('fNotes').value.trim(),
      is_favorite: $('fFavorite').checked,
      initial_links: isNew ? links : undefined
    };

    try {
      const res = await API.saveMovie(payload);
      const savedMovie = res.data.movie;
      const addedEps = res.data.episodes || [];

      const mIdx = state.movies.findIndex((m) => m.movie_id === savedMovie.movie_id);
      if (mIdx >= 0) {
        state.movies[mIdx] = savedMovie;
      } else {
        state.movies.unshift(savedMovie);
      }

      if (addedEps.length > 0) {
        state.episodes.push(...addedEps);
      }

      API.saveCache(state);
      $('modalMovie').classList.add('hidden');
      showToast(isNew ? 'Đã thêm phim thành công!' : 'Đã cập nhật thông tin phim.');

      if (state.activeMovieId === savedMovie.movie_id) {
        $('watchMovieTitle').textContent = savedMovie.title;
        renderWatchSidebar();
      } else {
        renderLibrary();
      }
    } catch (err) {
      showToast('Lỗi khi lưu phim: ' + err.message, 3500);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Lưu phim';
    }
  }

  async function handleDeleteMovie() {
    const movieId = $('fMovieId').value.trim();
    if (!movieId) return;
    if (!confirm('Bạn có chắc muốn xóa phim này cùng toàn bộ tập phim và mốc thời gian?')) return;

    try {
      await API.deleteMovie(movieId);
      state.movies = state.movies.filter((m) => m.movie_id !== movieId);
      const removedEpIds = new Set(
        state.episodes.filter((e) => e.movie_id === movieId).map((e) => e.episode_id)
      );
      state.episodes = state.episodes.filter((e) => e.movie_id !== movieId);
      state.bookmarks = state.bookmarks.filter((b) => !removedEpIds.has(b.episode_id));
      API.saveCache(state);

      $('modalMovie').classList.add('hidden');
      showToast('Đã xóa phim.');
      if (state.activeMovieId === movieId) {
        closeWatchView();
      } else {
        renderLibrary();
      }
    } catch (err) {
      showToast('Lỗi khi xóa phim: ' + err.message, 3500);
    }
  }

  async function handleBulkAddEpisodes(e) {
    e.preventDefault();
    if (!state.activeMovieId) return;
    const startEp = parseInt($('fBulkStartEp').value, 10) || 1;
    const startPart = $('fBulkStartPart') ? $('fBulkStartPart').value.trim() : '';
    const links = parseBulkLinksText($('fBulkLinks').value, startEp, false, startPart);
    if (links.length === 0) {
      showToast('Vui lòng dán ít nhất 1 link tập phim.');
      return;
    }

    const btn = $('btnSaveEpisodes');
    btn.disabled = true;
    btn.textContent = 'Đang thêm...';

    try {
      const res = await API.addEpisodes(state.activeMovieId, links);
      const added = res.data.episodes || [];
      state.episodes.push(...added);
      API.saveCache(state);

      $('fBulkLinks').value = '';
      if ($('fBulkStartPart')) $('fBulkStartPart').value = '';
      $('modalEpisodes').classList.add('hidden');
      showToast(`Đã thêm ${added.length} tập phim!`);

      if (!state.activeEpisodeId && added.length > 0) {
        state.activeEpisodeId = added[0].episode_id;
        loadActiveEpisode();
      }
      renderWatchSidebar();
    } catch (err) {
      showToast('Lỗi thêm tập: ' + err.message, 3500);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Thêm tập';
    }
  }

  function openEditEpisodeModal(epId) {
    const ep = state.episodes.find((e) => e.episode_id === epId);
    if (!ep) return;
    $('eEpId').value = ep.episode_id;
    $('eEpNumber').value = ep.episode_number || 1;
    if ($('eEpPart')) $('eEpPart').value = ep.part || '';
    $('eEpTitle').value = ep.title || `Tập ${ep.episode_number || 1}`;
    $('eEpUrl').value = ep.raw_url || ep.canonical_url || '';
    $('eEpDone').checked = Boolean(ep.is_completed);
    $('modalEditEpisode').classList.remove('hidden');
    $('eEpNumber').focus();
  }

  async function handleSaveEditEpisode(e) {
    e.preventDefault();
    const epId = $('eEpId').value.trim();
    if (!epId) return;
    const prevEp = state.episodes.find((ep) => ep.episode_id === epId);
    const prevUrl = prevEp ? prevEp.raw_url : '';

    const btn = $('btnSaveEditEpisode');
    btn.disabled = true;
    btn.textContent = 'Đang lưu...';

    const payload = {
      episode_id: epId,
      episode_number: parseInt($('eEpNumber').value, 10) || 1,
      part: $('eEpPart') ? normalizePartLabel($('eEpPart').value) : '',
      title: $('eEpTitle').value.trim(),
      raw_url: $('eEpUrl').value.trim(),
      is_completed: $('eEpDone').checked
    };

    try {
      const res = await API.updateEpisode(payload);
      const updated = res.data && res.data.episode ? res.data.episode : null;
      if (updated) {
        const idx = state.episodes.findIndex((ep) => ep.episode_id === epId);
        if (idx >= 0) state.episodes[idx] = updated;
        API.saveCache(state);
      }
      $('modalEditEpisode').classList.add('hidden');
      showToast('Đã cập nhật thông tin tập phim.');
      renderWatchSidebar();
      if (state.activeEpisodeId === epId) {
        if (updated && updated.raw_url !== prevUrl) {
          loadActiveEpisode();
        } else if (updated) {
          $('watchEpSubtitle').textContent = `${formatEpisodeDisplayTitle(updated)} • Mốc đã lưu: ${formatTime(updated.current_time_sec)}`;
          $('btnToggleEpDone').classList.toggle('active-done', Boolean(updated.is_completed));
          $('btnToggleEpDone').textContent = updated.is_completed ? '✓ Đã xem xong' : '✓ Đánh dấu xong';
        }
      }
    } catch (err) {
      showToast('Lỗi cập nhật tập: ' + err.message, 3500);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Lưu thay đổi';
    }
  }

  // =========================================================================
  // EXCEL / CSV BATCH IMPORT (v1.6)
  // =========================================================================

  function normalizeHeaderKey(str) {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/gi, 'd')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
  }

  function findRowField(normRow, candidates) {
    for (let i = 0; i < candidates.length; i++) {
      const val = normRow[candidates[i]];
      if (val !== undefined && val !== null && String(val).trim() !== '') {
        return String(val).trim();
      }
    }
    return '';
  }

  function openImportExcelModal() {
    state.parsedImportGroups = [];
    $('excelFileInput').value = '';
    $('dropzoneTitle').textContent = 'Bấm chọn file Excel hoặc kéo thả vào đây';
    $('importPreviewSection').classList.add('hidden');
    $('importPreviewBody').innerHTML = '';
    $('importError').textContent = '';
    $('btnConfirmImport').disabled = true;
    $('btnConfirmImport').textContent = 'Nhập vào thư viện';
    $('modalImportExcel').classList.remove('hidden');
  }

  function downloadExcelTemplate() {
    if (typeof window.XLSX === 'undefined') {
      showToast('Đang tải thư viện Excel, vui lòng thử lại sau 2 giây.');
      return;
    }
    const sampleRows = [
      {
        'Tên phim': 'Vô Linh Chứng Đạo',
        'Tập': 'Tập 1',
        'Phần': '',
        'Link Facebook': 'https://www.facebook.com/watch/?v=1234567890'
      },
      {
        'Tên phim': 'Vô Linh Chứng Đạo',
        'Tập': 'Tập 2',
        'Phần': 'P1',
        'Link Facebook': 'https://fb.watch/abcdef123/'
      },
      {
        'Tên phim': 'Vô Linh Chứng Đạo',
        'Tập': 'Tập 2',
        'Phần': 'P2',
        'Link Facebook': 'https://fb.watch/abcdef456/'
      },
      {
        'Tên phim': 'Phim Lẻ Ví Dụ',
        'Tập': 'Full',
        'Phần': '',
        'Link Facebook': 'https://www.facebook.com/reel/987654321'
      }
    ];

    const ws = window.XLSX.utils.json_to_sheet(sampleRows);
    ws['!cols'] = [{ wch: 28 }, { wch: 12 }, { wch: 10 }, { wch: 52 }];
    const wb = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(wb, ws, 'DanhSachPhim');
    window.XLSX.writeFile(wb, 'HuanCinema_MauNhapPhim.xlsx');
    showToast('Đã tải file mẫu HuanCinema_MauNhapPhim.xlsx');
  }

  function handleExcelFileSelected(file) {
    if (!file) return;
    $('importError').textContent = '';

    if (typeof window.XLSX === 'undefined') {
      $('importError').textContent = 'Không tải được thư viện đọc Excel (SheetJS). Hãy kiểm tra mạng và tải lại trang.';
      return;
    }

    $('dropzoneTitle').textContent = `Đã chọn: ${file.name}`;
    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const data = new Uint8Array(evt.target.result);
        const wb = window.XLSX.read(data, { type: 'array' });
        const firstSheet = wb.Sheets[wb.SheetNames[0]];
        const rawRows = window.XLSX.utils.sheet_to_json(firstSheet, { defval: '' });

        if (!rawRows || rawRows.length === 0) {
          throw new Error('File Excel trống hoặc không có dòng dữ liệu nào.');
        }

        const groupMap = new Map();
        const previewFlat = [];
        let skippedInvalid = 0;
        let lastTitle = '';

        rawRows.forEach((row) => {
          const normRow = {};
          Object.keys(row).forEach((k) => {
            normRow[normalizeHeaderKey(k)] = row[k];
          });

          const rawTitle = findRowField(normRow, ['tenphim', 'title', 'phim', 'movie', 'name', 'ten']);
          const rawUrl = findRowField(normRow, ['linkfacebook', 'linkfb', 'link', 'url', 'video', 'videourl', 'fburl']);
          // Allow leaving "Tên phim" blank on subsequent rows to inherit the movie title above
          const title = rawTitle || (rawUrl ? lastTitle : '');
          if (!title || !rawUrl) {
            skippedInvalid += 1;
            return;
          }
          lastTitle = title;

          const epRaw = findRowField(normRow, ['tap', 'sotap', 'episode', 'ep', 'tentap']);
          const partRaw = findRowField(normRow, ['phan', 'part', 'p', 'sophan']);
          const typeRaw = findRowField(normRow, ['loai', 'loaiphim', 'type']);
          const tags = findRowField(normRow, ['theloai', 'tags', 'tag', 'category', 'danhmuc']);
          const poster = findRowField(normRow, ['anhbia', 'poster', 'posterurl', 'thumbnail', 'anh', 'image']);
          const notes = findRowField(normRow, ['ghichu', 'notes', 'note', 'mota', 'nguon']);

          const normKey = title.toLowerCase().replace(/\s+/g, ' ');
          if (!groupMap.has(normKey)) {
            let inferredType = '';
            if (/bo|series/i.test(normalizeHeaderKey(typeRaw))) inferredType = 'series';
            else if (/le|single/i.test(normalizeHeaderKey(typeRaw))) inferredType = 'single';

            groupMap.set(normKey, {
              title,
              type: inferredType,
              tags,
              poster_url: poster,
              notes,
              episodes: []
            });
          }

          const grp = groupMap.get(normKey);
          if (!grp.tags && tags) grp.tags = tags;
          if (!grp.poster_url && poster) grp.poster_url = poster;
          if (!grp.notes && notes) grp.notes = notes;

          const fallbackNum = grp.episodes.length + 1;
          let epNum = 0;
          let epTitle = '';
          const epPart = normalizePartLabel(partRaw);
          if (epRaw) {
            if (/^\d+$/.test(epRaw)) {
              epNum = Number(epRaw);
              epTitle = `Tập ${epNum}`;
            } else {
              epNum = extractSmartEpisodeNumber(epRaw, fallbackNum);
              epTitle = epRaw;
            }
          } else if (epPart) {
            epNum = 1;
            epTitle = 'Full';
          } else {
            epNum = fallbackNum;
            epTitle = '';
          }

          grp.episodes.push({
            episode_number: epNum,
            title: epTitle,
            part: epPart,
            raw_url: rawUrl
          });

          previewFlat.push({
            movieTitle: title,
            epLabel: epTitle || `Tập ${epNum}`,
            partLabel: epPart,
            rawUrl,
            tags
          });
        });

        const groups = Array.from(groupMap.values());
        if (groups.length === 0) {
          throw new Error('Không tìm thấy dòng hợp lệ nào. Cần có ít nhất cột "Tên phim" và cột "Link Facebook".');
        }

        state.parsedImportGroups = groups;
        const totalEps = previewFlat.length;
        $('importSummary').textContent =
          `✅ Đọc được ${groups.length} bộ phim • ${totalEps} tập hợp lệ` +
          (skippedInvalid > 0 ? ` (bỏ qua ${skippedInvalid} dòng thiếu tên hoặc link)` : '');

        const displayRows = previewFlat.slice(0, 30);
        $('importPreviewBody').innerHTML =
          displayRows
            .map(
              (r) => `
              <tr>
                <td>${escapeHtml(r.movieTitle)}</td>
                <td>${escapeHtml(r.epLabel)}</td>
                <td>${escapeHtml(r.partLabel || '—')}</td>
                <td title="${escapeHtml(r.rawUrl)}">${escapeHtml(r.rawUrl)}</td>
              </tr>
            `
            )
            .join('') +
          (previewFlat.length > 30
            ? `<tr><td colspan="4" style="text-align:center;color:var(--text-muted);">... và ${previewFlat.length - 30} tập nữa ...</td></tr>`
            : '');

        $('importPreviewSection').classList.remove('hidden');
        $('btnConfirmImport').disabled = false;
        $('btnConfirmImport').textContent = `Nhập ${groups.length} phim (${totalEps} tập)`;
      } catch (err) {
        state.parsedImportGroups = [];
        $('importPreviewSection').classList.add('hidden');
        $('btnConfirmImport').disabled = true;
        $('importError').textContent = '❌ ' + (err.message || 'Không đọc được file Excel.');
      }
    };
    reader.readAsArrayBuffer(file);
  }

  async function handleConfirmExcelImport() {
    if (!state.parsedImportGroups || state.parsedImportGroups.length === 0) return;

    const btn = $('btnConfirmImport');
    btn.disabled = true;
    btn.textContent = 'Đang nhập lên Google Sheets...';
    $('importError').textContent = '';

    try {
      const res = await API.importBatch({
        movies: state.parsedImportGroups,
        resolve_redirects: $('optResolveRedirects').checked,
        fetch_posters: $('optFetchPosters').checked
      });

      const data = res.data || {};
      if (data.bootstrap) {
        state.movies = data.bootstrap.movies || [];
        state.episodes = data.bootstrap.episodes || [];
        state.bookmarks = data.bootstrap.bookmarks || [];
        API.saveCache(state);
      }

      const s = data.summary || {};
      $('modalImportExcel').classList.add('hidden');
      renderLibrary();
      if (state.activeMovieId) {
        renderWatchSidebar();
      }
      showToast(
        `🎉 Nhập xong: +${s.createdMovies || 0} phim mới, gộp ${s.mergedMovies || 0} phim, +${s.addedEpisodes || 0} tập` +
          (s.skippedDuplicates ? ` (bỏ qua ${s.skippedDuplicates} trùng)` : ''),
        4500
      );
    } catch (err) {
      $('importError').textContent = '❌ Lỗi khi nhập: ' + err.message;
      btn.disabled = false;
      btn.textContent = 'Thử nhập lại';
    }
  }

  function openSettingsModal() {
    $('sGasUrl').value = getGasUrl();
    $('sFbAppId').value = getFbAppId();
    $('sDeviceName').value = getDeviceName();
    $('sSmartRewind').checked = getSmartRewind();
    $('sPin').value = getPin();
    $('sNewPin').value = '';
    $('settingsStatus').textContent = '';
    $('settingsStatus').className = 'settings-status';
    $('modalSettings').classList.remove('hidden');
  }

  async function handleTestGas() {
    const url = $('sGasUrl').value.trim();
    const statusEl = $('settingsStatus');
    if (!url) {
      statusEl.className = 'settings-status err';
      statusEl.textContent = 'Vui lòng nhập GAS Web App URL trước.';
      return;
    }
    statusEl.className = 'settings-status';
    statusEl.textContent = 'Đang kiểm tra kết nối...';
    try {
      const res = await API.ping(url);
      statusEl.className = 'settings-status ok';
      statusEl.innerHTML = `✅ Kết nối thành công! ${
        res.spreadsheetUrl
          ? `<a href="${escapeHtml(res.spreadsheetUrl)}" target="_blank" rel="noopener" style="text-decoration:underline;color:#f59e0b;">Mở Google Sheet DB ↗</a>`
          : ''
      }`;
    } catch (err) {
      statusEl.className = 'settings-status err';
      statusEl.textContent = '❌ Không kết nối được: ' + err.message;
    }
  }

  async function handleUpdateServerPin() {
    const url = $('sGasUrl').value.trim();
    const currentPin = $('sPin').value.trim();
    const newPin = $('sNewPin').value.trim();
    const statusEl = $('settingsStatus');

    if (!url) {
      statusEl.className = 'settings-status err';
      statusEl.textContent = 'Cần lưu GAS Web App URL trước khi đặt PIN.';
      return;
    }
    setGasUrl(url);
    setPin(currentPin);

    statusEl.className = 'settings-status';
    statusEl.textContent = 'Đang cập nhật mã PIN trên Server...';
    try {
      const res = await API.setPin(newPin);
      setPin(newPin);
      $('sPin').value = newPin;
      $('sNewPin').value = '';
      statusEl.className = 'settings-status ok';
      statusEl.textContent = '✅ ' + (res.message || 'Đã cập nhật PIN.');
    } catch (err) {
      statusEl.className = 'settings-status err';
      statusEl.textContent = '❌ ' + err.message;
    }
  }

  function handleSaveSettings(e) {
    e.preventDefault();
    setGasUrl($('sGasUrl').value.trim());
    setFbAppId($('sFbAppId').value.trim());
    setDeviceName($('sDeviceName').value.trim());
    setSmartRewind($('sSmartRewind').checked);
    setPin($('sPin').value.trim());
    $('modalSettings').classList.add('hidden');
    showToast('Đã lưu cài đặt. Đang đồng bộ...');
    syncFromServer(true);
  }

  function openPinGate() {
    $('pinGateError').textContent = '';
    $('pinGateInput').value = '';
    $('pinGate').classList.remove('hidden');
    $('pinGateInput').focus();
  }

  async function handlePinSubmit(e) {
    e.preventDefault();
    const pin = $('pinGateInput').value.trim();
    $('pinGateError').textContent = 'Đang kiểm tra...';
    try {
      await API.verifyPin(pin);
      setPin(pin);
      $('pinGate').classList.add('hidden');
      syncFromServer(true);
    } catch (err) {
      $('pinGateError').textContent = 'Mã PIN không đúng. Vui lòng thử lại.';
    }
  }

  // =========================================================================
  // EVENT BINDINGS
  // =========================================================================

  function bindEvents() {
    // Topbar
    $('btnGoHome').addEventListener('click', () => {
      if (state.activeMovieId) closeWatchView();
    });
    $('btnSync').addEventListener('click', () => syncFromServer(true));
    $('btnImportExcel').addEventListener('click', openImportExcelModal);
    $('btnDownloadTemplate').addEventListener('click', downloadExcelTemplate);
    $('excelFileInput').addEventListener('change', (e) => {
      if (e.target.files && e.target.files[0]) {
        handleExcelFileSelected(e.target.files[0]);
      }
    });
    const dropzone = $('excelDropzone');
    dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('drag-over');
    });
    dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag-over'));
    dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('drag-over');
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) {
        handleExcelFileSelected(e.dataTransfer.files[0]);
      }
    });
    $('btnConfirmImport').addEventListener('click', handleConfirmExcelImport);
    $('btnAddMovie').addEventListener('click', () => openMovieModal(null));
    $('btnEmptyAdd').addEventListener('click', () => openMovieModal(null));
    $('btnSettings').addEventListener('click', openSettingsModal);
    $('btnOpenSetupFromBanner').addEventListener('click', openSettingsModal);

    // Search & Filters
    $('searchInput').addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      renderMovieGrid();
    });

    $('statusPills').addEventListener('click', (e) => {
      const btn = e.target.closest('.pill');
      if (!btn) return;
      document.querySelectorAll('#statusPills .pill').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      state.filterStatus = btn.dataset.status;
      renderMovieGrid();
    });

    $('sortSelect').addEventListener('change', (e) => {
      state.sortBy = e.target.value;
      renderMovieGrid();
    });

    $('tagFilterBar').addEventListener('click', (e) => {
      const chip = e.target.closest('[data-filter-tag]');
      if (!chip) return;
      state.filterTag = chip.dataset.filterTag;
      renderTagFilterBar();
      renderMovieGrid();
    });

    // [F] Random Movie Picker ("Xem gì hôm nay?")
    $('btnRandomMovie').addEventListener('click', () => {
      const pool = state.movies.filter((m) => {
        if (state.filterStatus === 'favorite') return Boolean(m.is_favorite);
        if (state.filterStatus !== 'all') return m.status === state.filterStatus;
        return m.status !== 'completed';
      });
      const list = pool.length > 0 ? pool : state.movies;
      if (list.length === 0) {
        showToast('Thư viện chưa có phim nào để chọn ngẫu nhiên.');
        return;
      }
      const picked = list[Math.floor(Math.random() * list.length)];
      showToast(`🎲 Hôm nay xem: ${picked.title}!`);
      openMovie(picked.movie_id);
    });

    // Handoff & Resume banners
    $('btnApplyHandoff').addEventListener('click', () => {
      if (!state.pendingHandoff) return;
      const { episodeId, timeSec, episodeTitle, fromOtherDevice } = state.pendingHandoff;
      $('handoffBanner').classList.add('hidden');
      state.pendingHandoff = null;

      let targetSec = timeSec;
      if (fromOtherDevice && getSmartRewind() && targetSec > 12) {
        targetSec = Math.max(0, targetSec - DEFAULTS.SMART_REWIND_SEC);
      }

      if (episodeId !== state.activeEpisodeId) {
        state.activeEpisodeId = episodeId;
        loadActiveEpisode({ overrideSec: targetSec, fromOtherDevice: false });
        renderWatchSidebar();
      } else if (player) {
        player.setTime(targetSec, false);
      }
      showToast(`Đã đồng bộ sang ${episodeTitle} • ${formatTime(targetSec)}`);
    });

    $('btnDismissHandoff').addEventListener('click', () => {
      $('handoffBanner').classList.add('hidden');
      state.pendingHandoff = null;
    });

    $('btnDismissResume').addEventListener('click', () => {
      $('resumeBanner').classList.add('hidden');
    });

    // Open movie cards, 1-tap Favorite toggle [E], and modal closes
    document.addEventListener('click', async (e) => {
      const favBtn = e.target.closest('[data-toggle-fav]');
      if (favBtn) {
        e.stopPropagation();
        const mid = favBtn.dataset.toggleFav;
        const mov = state.movies.find((m) => m.movie_id === mid);
        if (!mov) return;
        mov.is_favorite = !mov.is_favorite;
        favBtn.classList.toggle('is-fav', mov.is_favorite);
        API.saveCache(state);
        try {
          await API.saveMovie({ movie_id: mov.movie_id, is_favorite: mov.is_favorite });
          showToast(mov.is_favorite ? `★ Đã thêm "${mov.title}" vào Yêu thích` : `Đã bỏ Yêu thích "${mov.title}"`);
        } catch (err) {
          showToast('Lỗi cập nhật Yêu thích.');
        }
        return;
      }

      const card = e.target.closest('[data-open-movie]');
      if (card) {
        openMovie(card.dataset.openMovie);
        return;
      }

      const closeBtn = e.target.closest('[data-close-modal]');
      if (closeBtn) {
        $(closeBtn.dataset.closeModal).classList.add('hidden');
        return;
      }

      if (!e.target.closest('.dropdown-wrap')) {
        closeAllDropdowns();
      }
    });

    // [C] Mobile Bottom Navigation Bar
    $('mobileBottomNav').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-bnav]');
      if (!btn) return;
      const nav = btn.dataset.bnav;

      if (nav === 'add') {
        openMovieModal(null);
        return;
      }
      if (nav === 'excel') {
        openImportExcelModal();
        return;
      }
      if (nav === 'settings') {
        openSettingsModal();
        return;
      }

      document.querySelectorAll('#mobileBottomNav .bnav-item').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');

      if (state.activeMovieId) {
        closeWatchView();
      }
      if (nav === 'watching') {
        state.filterStatus = 'watching';
        document.querySelectorAll('#statusPills .pill').forEach((p) => {
          p.classList.toggle('active', p.dataset.status === 'watching');
        });
        renderMovieGrid();
      } else if (nav === 'home') {
        state.filterStatus = 'all';
        document.querySelectorAll('#statusPills .pill').forEach((p) => {
          p.classList.toggle('active', p.dataset.status === 'all');
        });
        renderMovieGrid();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });

    // [H] Mini Resume Pill actions
    $('btnMiniResumePlay').addEventListener('click', () => {
      if (state.lastSessionWatch) {
        openMovie(state.lastSessionWatch.movieId, state.lastSessionWatch.episodeId);
      }
    });
    $('btnMiniResumeClose').addEventListener('click', () => {
      state.lastSessionWatch = null;
      $('miniResumeBar').classList.add('hidden');
    });

    // [B] Lights Off toggle & overlay dismiss
    $('btnLightsOff').addEventListener('click', () => setLightsOff(!state.lightsOff));
    $('lightsOffOverlay').addEventListener('click', () => setLightsOff(false));

    // [D] Quick Recap Note edit
    $('btnEditRecap').addEventListener('click', () => {
      const ep = state.episodes.find((e) => e.episode_id === state.activeEpisodeId);
      if (!ep) return;
      const next = prompt('Ghi chú ngắn mạch truyện (hiển thị trên mọi thiết bị):', ep.recap_note || '');
      if (next !== null) {
        saveRecapNoteForActiveEpisode(next);
      }
    });

    // [J] Handoff QR modal actions
    $('btnSaveHandoffRecap').addEventListener('click', () => {
      saveRecapNoteForActiveEpisode($('handoffRecapInput').value);
    });
    $('btnCopyHandoffLink').addEventListener('click', async () => {
      if (!state.lastHandoffUrl) return;
      try {
        await navigator.clipboard.writeText(state.lastHandoffUrl);
        showToast('📋 Đã copy link Handoff! Dán vào Zalo/Messenger để mở ngay trên máy kia.');
      } catch (err) {
        prompt('Copy link Handoff:', state.lastHandoffUrl);
      }
    });

    // Speed Selector, Sleep Timer & More Actions (Desktop Dropdown / Mobile Bottom Sheet [v2.3])
    $('sheetBackdrop').addEventListener('click', closeAllDropdowns);

    $('btnSpeedMenu').addEventListener('click', (e) => {
      e.stopPropagation();
      openDropdownMenu('menuSpeed');
    });

    $('menuSpeed').addEventListener('click', (e) => {
      const item = e.target.closest('[data-speed]');
      if (!item) return;
      closeAllDropdowns();
      applyPlaybackSpeed(Number(item.dataset.speed));
    });

    $('btnSleepTimer').addEventListener('click', (e) => {
      e.stopPropagation();
      openDropdownMenu('menuSleepTimer');
    });

    $('menuSleepTimer').addEventListener('click', (e) => {
      const item = e.target.closest('[data-sleep-min]');
      if (!item) return;
      const mins = Number(item.dataset.sleepMin);
      closeAllDropdowns();
      if (mins <= 0) {
        clearSleepTimer(false);
      } else {
        startSleepTimer(mins);
      }
    });

    $('btnMoreActions').addEventListener('click', (e) => {
      e.stopPropagation();
      openDropdownMenu('menuMoreActions');
    });

    $('menuMoreActions').addEventListener('click', (e) => {
      if (!e.target.closest('#btnCycleBoost')) {
        closeAllDropdowns();
      }
    });

    // [v2.5-v2.8] Dual & Stealth Mini Window + Seamless Episode Stepping + Main Tab Boss Key (X)
    const stepActiveEpisode = (delta, opts = {}) => {
      if (!state.activeMovieId) return { ok: false };
      const eps = getEpisodesForMovie(state.activeMovieId);
      const idx = eps.findIndex((e) => e.episode_id === state.activeEpisodeId);
      const targetIdx = idx + delta;
      if (idx < 0 || targetIdx < 0 || targetIdx >= eps.length) {
        return { ok: false };
      }
      const nextEp = eps[targetIdx];
      if (player) player.triggerSync(true);
      state.activeEpisodeId = nextEp.episode_id;
      rememberSelectedEpisode(state.activeMovieId, state.activeEpisodeId);
      if (opts.popupManaged) {
        const devSuffix = nextEp.last_device_name ? ` • ${nextEp.last_device_name}` : '';
        $('watchEpSubtitle').textContent = `${formatEpisodeDisplayTitle(nextEp)} • Mốc: ${formatTime(nextEp.current_time_sec || 0)}${devSuffix}`;
        $('btnPrevEp').disabled = targetIdx <= 0;
        $('btnNextEp').disabled = targetIdx >= eps.length - 1;
        updateWatchHash();
        renderRecapStrip();
        renderWatchSidebar();
      } else {
        loadActiveEpisode();
        renderWatchSidebar();
      }
      return {
        ok: true,
        episode: nextEp,
        label: formatEpisodeDisplayTitle(nextEp)
      };
    };

    const triggerPiP = async (stealthMode = false) => {
      if (!player) return;
      const mov = state.movies.find((m) => m.movie_id === state.activeMovieId);
      const ep = state.episodes.find((e) => e.episode_id === state.activeEpisodeId);
      const titleText = mov
        ? `${mov.title}${ep ? ' • ' + formatEpisodeDisplayTitle(ep) : ''}`
        : 'Huan Cinema Sync';
      const res = await player.requestPiP({
        title: titleText,
        stealth: Boolean(stealthMode),
        onStepEpisode: (delta, opts) => stepActiveEpisode(delta, opts),
        onToggle: (isActive, wasStealth) => {
          const topBtn = $('btnTopPiP');
          const stealthBtn = $('btnStealthPiP');
          if (topBtn) {
            topBtn.classList.toggle('pip-active', isActive && !wasStealth);
            topBtn.textContent = isActive && !wasStealth ? '↩ Thoát PiP' : '🖼 PiP nổi';
          }
          if (stealthBtn) {
            stealthBtn.classList.toggle('pip-active', isActive && wasStealth);
            stealthBtn.textContent = isActive && wasStealth ? '↩ Đóng cửa sổ' : '🥷 Cửa sổ Ẩn mình';
          }
          document.title = isActive && wasStealth ? 'BaoCao_Q4_2026.xlsx - Excel' : 'Huan Cinema Sync';
        }
      });
      showToast(res.message, 3200);
    };

    const toggleMainBossKey = () => {
      const overlay = $('bossOverlay');
      const willShow = overlay.classList.contains('hidden');
      if (willShow && window.BossDisguise) {
        if (!document.getElementById('bossDisguiseStyle')) {
          const st = document.createElement('style');
          st.id = 'bossDisguiseStyle';
          st.textContent = window.BossDisguise.STYLE_CSS;
          document.head.appendChild(st);
        }
        const sheet = window.BossDisguise.generateRandom({ compact: false });
        $('bossDynamicMount').innerHTML = sheet.html;
        document.title = sheet.title;
        if (player) player.pauseAndPush();
      } else {
        document.title = 'Huan Cinema Sync';
      }
      overlay.classList.toggle('hidden', !willShow);
    };

    $('btnPiP').addEventListener('click', () => triggerPiP(false));
    $('btnTopPiP').addEventListener('click', () => triggerPiP(false));
    $('btnStealthPiP').addEventListener('click', () => triggerPiP(true));
    $('btnBossReturn').addEventListener('click', toggleMainBossKey);
    $('btnRestoreFromPip').addEventListener('click', () => {
      if (player) player.closeDocumentPiP();
    });

    $('btnCycleBoost').addEventListener('click', async (e) => {
      e.stopPropagation();
      if (!player) return;
      const levels = [1.0, 1.25, 1.5, 2.0];
      const nextIdx = (levels.indexOf(state.audioBoost) + 1) % levels.length;
      const nextLevel = levels[nextIdx];
      const res = await player.setAudioBoost(nextLevel);
      state.audioBoost = res.boost;
      $('boostValLabel').textContent = `${Math.round(res.boost * 100)}%`;
      showToast(res.message, 2800);
    });

    // Watch View Topbar
    $('btnBackLibrary').addEventListener('click', closeWatchView);
    $('btnEditCurrentMovie').addEventListener('click', () => {
      if (state.activeMovieId) openMovieModal(state.activeMovieId);
    });
    $('btnCinemaMode').addEventListener('click', () => {
      state.cinemaMode = !state.cinemaMode;
      localStorage.setItem(KEYS.CINEMA_MODE, state.cinemaMode ? '1' : '0');
      $('watchLayout').classList.toggle('cinema-expanded', state.cinemaMode);
    });

    // Hybrid Player Controls
    if ($('btnTimerToggle')) {
      $('btnTimerToggle').addEventListener('click', () => {
        if (player) player.toggleSmartTimer();
      });
    }
    $('btnMinus60').addEventListener('click', () => {
      if (player) player.adjustTime(-60);
    });
    $('btnMinus30').addEventListener('click', () => {
      if (player) player.adjustTime(-30);
    });
    $('btnPlus30').addEventListener('click', () => {
      if (player) player.adjustTime(30);
    });
    $('btnPlus60').addEventListener('click', () => {
      if (player) player.adjustTime(60);
    });
    $('btnPlus300').addEventListener('click', () => {
      if (player) player.adjustTime(300);
    });
    $('manualTimeInput').addEventListener('focus', (e) => {
      e.target.select();
    });
    $('manualTimeInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        $('btnApplyManualTime').click();
      }
    });
    $('btnApplyManualTime').addEventListener('click', () => {
      const inputVal = $('manualTimeInput').value.trim();
      const liveSec = player ? player.captureLivePosition() : 0;
      const parsedSec = parseTimeToSec(inputVal);

      if (parsedSec === null) {
        showToast('Định dạng không hợp lệ. Nhập kiểu 45:20 hoặc 1:10:09');
        return;
      }

      // If input still shows 00:00 while live player is ahead, capture live position instead of resetting to 0
      const targetSec = parsedSec === 0 && liveSec > 0 ? liveSec : parsedSec;
      if (player) {
        player.setTime(targetSec, true, targetSec === 0);
        showToast(`✅ Đã chốt mốc ${formatTime(targetSec)}`);
      }
    });
    if ($('btnSyncNow')) {
      $('btnSyncNow').addEventListener('click', () => {
        openHandoffQrModal();
      });
    }
    $('btnSwitchIframe').addEventListener('click', () => {
      if (player) {
        player.switchToIframeFallback();
        showToast('Đã chuyển sang trình phát Iframe dự phòng.');
      }
    });

    // Cross-platform & Galaxy Z Fold Fullscreen (Native API + Landscape Lock + Zoom + Touch Lock + iOS Overlay)
    const FOLD_ZOOM_LABELS = ['⤢ Vừa khung', '⤢ Phóng vừa', '⤢ Lấp đầy'];

    const applyFoldZoom = (level) => {
      const stage = $('playerStage');
      const btn = $('btnFoldZoom');
      state.foldZoomLevel = level % 3;
      stage.classList.remove('fold-zoom-soft', 'fold-zoom-fill');
      if (state.foldZoomLevel === 1) stage.classList.add('fold-zoom-soft');
      if (state.foldZoomLevel === 2) stage.classList.add('fold-zoom-fill');
      if (btn) {
        btn.textContent = FOLD_ZOOM_LABELS[state.foldZoomLevel];
        btn.classList.toggle('zoom-active', state.foldZoomLevel > 0);
      }
    };

    const setTouchLock = (locked) => {
      state.touchLocked = Boolean(locked);
      $('touchLockOverlay').classList.toggle('hidden', !state.touchLocked);
      $('fsToolbar').classList.toggle('hidden', state.touchLocked || !$('playerStage').classList.contains('is-fullscreen'));
      if (state.touchLocked) {
        showToast('🔒 Đã khóa chạm màn hình (bấm "🔓 Mở khóa chạm" ở góc phải trên để mở)', 2400);
      }
    };

    // [v2.3] Netflix-style Auto-Hide Fullscreen Toolbar (fades out after 3s idle)
    const showFsToolbarTemporarily = () => {
      const stage = $('playerStage');
      const bar = $('fsToolbar');
      if (!stage.classList.contains('is-fullscreen') || state.touchLocked) return;
      bar.classList.remove('fs-hidden');
      clearTimeout(state.fsAutoHideTimer);
      state.fsAutoHideTimer = setTimeout(() => {
        if (stage.classList.contains('is-fullscreen') && !state.touchLocked) {
          bar.classList.add('fs-hidden');
        }
      }, 3000);
    };

    const enterStageFullscreen = async () => {
      const stage = $('playerStage');
      stage.classList.add('is-fullscreen');
      $('fsToolbar').classList.remove('hidden', 'fs-hidden');
      document.body.style.overflow = 'hidden';
      showFsToolbarTemporarily();

      const req =
        stage.requestFullscreen ||
        stage.webkitRequestFullscreen ||
        stage.msRequestFullscreen;
      if (req) {
        try {
          await req.call(stage);
          // Lock landscape only on narrow phone screens; let unfolded Galaxy Fold rotate freely!
          const isUnfoldedFold = Math.min(window.screen.width, window.screen.height) >= 600;
          if (!isUnfoldedFold && screen.orientation && screen.orientation.lock) {
            screen.orientation.lock('landscape').catch(() => {});
          }
        } catch (e) {
          // iOS Safari/PWA falls back gracefully to CSS fixed overlay (.is-fullscreen)
        }
      }
    };

    const exitStageFullscreen = () => {
      const stage = $('playerStage');
      clearTimeout(state.fsAutoHideTimer);
      stage.classList.remove('is-fullscreen');
      $('fsToolbar').classList.add('hidden');
      $('fsToolbar').classList.remove('fs-hidden');
      setTouchLock(false);
      applyFoldZoom(0);
      document.body.style.overflow = '';

      if (document.fullscreenElement || document.webkitFullscreenElement) {
        const exitFn = document.exitFullscreen || document.webkitExitFullscreen;
        if (exitFn) exitFn.call(document).catch(() => {});
      }
      if (screen.orientation && screen.orientation.unlock) {
        try {
          screen.orientation.unlock();
        } catch (e) {
          // Ignore unlock errors
        }
      }
    };

    // Reveal auto-hidden fullscreen toolbar on touch/mouse activity
    $('playerStage').addEventListener('pointerdown', showFsToolbarTemporarily, { passive: true });
    $('playerStage').addEventListener('mousemove', showFsToolbarTemporarily, { passive: true });

    // [v2.3] Pinch-to-Zoom (2 fingers on Galaxy Fold Fullscreen: pinch out = Fill, pinch in = Fit)
    let pinchStartDist = 0;
    let pinchHandled = false;
    $('playerStage').addEventListener(
      'touchstart',
      (e) => {
        if (e.touches.length === 2 && $('playerStage').classList.contains('is-fullscreen') && !state.touchLocked) {
          const dx = e.touches[0].clientX - e.touches[1].clientX;
          const dy = e.touches[0].clientY - e.touches[1].clientY;
          pinchStartDist = Math.hypot(dx, dy);
          pinchHandled = false;
        }
      },
      { passive: true }
    );
    $('playerStage').addEventListener(
      'touchmove',
      (e) => {
        if (
          e.touches.length === 2 &&
          pinchStartDist > 20 &&
          !pinchHandled &&
          $('playerStage').classList.contains('is-fullscreen') &&
          !state.touchLocked
        ) {
          const dx = e.touches[0].clientX - e.touches[1].clientX;
          const dy = e.touches[0].clientY - e.touches[1].clientY;
          const ratio = Math.hypot(dx, dy) / pinchStartDist;
          if (ratio > 1.18 && state.foldZoomLevel !== 2) {
            pinchHandled = true;
            applyFoldZoom(2);
            if (navigator.vibrate) try { navigator.vibrate(16); } catch (err) {}
            showToast('⤢ Đã phóng lấp đầy màn hình Fold', 1600);
          } else if (ratio < 0.85 && state.foldZoomLevel !== 0) {
            pinchHandled = true;
            applyFoldZoom(0);
            if (navigator.vibrate) try { navigator.vibrate(16); } catch (err) {}
            showToast('⤢ Đã thu về Vừa khung gốc', 1600);
          }
        }
      },
      { passive: true }
    );
    $('playerStage').addEventListener(
      'touchend',
      () => {
        pinchStartDist = 0;
        pinchHandled = false;
      },
      { passive: true }
    );

    $('btnMobileFullscreen').addEventListener('click', () => {
      if ($('playerStage').classList.contains('is-fullscreen')) {
        exitStageFullscreen();
      } else {
        enterStageFullscreen();
      }
    });

    $('btnFoldZoom').addEventListener('click', () => {
      applyFoldZoom(state.foldZoomLevel + 1);
      showToast(`Khung hình Fold: ${FOLD_ZOOM_LABELS[state.foldZoomLevel].replace('⤢ ', '')}`, 1500);
    });

    $('btnTouchLock').addEventListener('click', () => setTouchLock(true));
    $('btnUnlockTouch').addEventListener('click', (e) => {
      e.stopPropagation();
      setTouchLock(false);
    });
    let lockRevealTimer = null;
    $('touchLockOverlay').addEventListener('click', () => {
      const overlay = $('touchLockOverlay');
      overlay.classList.add('reveal-btn');
      clearTimeout(lockRevealTimer);
      lockRevealTimer = setTimeout(() => overlay.classList.remove('reveal-btn'), 2200);
    });

    $('btnExitFullscreen').addEventListener('click', exitStageFullscreen);

    document.addEventListener('fullscreenchange', () => {
      if (!document.fullscreenElement && $('playerStage').classList.contains('is-fullscreen')) {
        exitStageFullscreen();
      }
    });

    // [v2.2] Touch Gestures: Left Swipe (OLED Brightness), Right Swipe (Volume), Center Hold (2.0x) & Double-Tap (±10s)
    initTouchGestures();

    // Episode Navigation & Actions
    $('btnPrevEp').addEventListener('click', () => {
      const eps = getEpisodesForMovie(state.activeMovieId);
      const idx = eps.findIndex((e) => e.episode_id === state.activeEpisodeId);
      if (idx > 0) {
        if (player) player.triggerSync(true);
        state.activeEpisodeId = eps[idx - 1].episode_id;
        rememberSelectedEpisode(state.activeMovieId, state.activeEpisodeId);
        loadActiveEpisode();
        renderWatchSidebar();
      }
    });

    $('btnNextEp').addEventListener('click', () => {
      const eps = getEpisodesForMovie(state.activeMovieId);
      const idx = eps.findIndex((e) => e.episode_id === state.activeEpisodeId);
      if (idx >= 0 && idx < eps.length - 1) {
        if (player) player.triggerSync(true);
        state.activeEpisodeId = eps[idx + 1].episode_id;
        rememberSelectedEpisode(state.activeMovieId, state.activeEpisodeId);
        loadActiveEpisode();
        renderWatchSidebar();
      }
    });

    $('btnToggleEpDone').addEventListener('click', async () => {
      const ep = state.episodes.find((e) => e.episode_id === state.activeEpisodeId);
      if (!ep) return;
      const nextDone = !ep.is_completed;
      ep.is_completed = nextDone;
      $('btnToggleEpDone').classList.toggle('active-done', nextDone);
      $('btnToggleEpDone').textContent = nextDone ? '✓ Đã xem xong' : '✓ Đánh dấu xong';
      renderWatchSidebar();

      try {
        await API.updateEpisode({ episode_id: ep.episode_id, is_completed: nextDone });
        API.saveCache(state);
        showToast(nextDone ? 'Đã đánh dấu xem xong tập này.' : 'Đã bỏ đánh dấu xong.');

        // If all episodes of the movie are completed, offer to mark the movie completed
        if (nextDone) {
          const allEps = getEpisodesForMovie(state.activeMovieId);
          const movie = state.movies.find((m) => m.movie_id === state.activeMovieId);
          if (movie && movie.status !== 'completed' && allEps.length > 0 && allEps.every((e) => e.is_completed)) {
            if (confirm(`Bạn đã xem xong toàn bộ ${allEps.length} tập của "${movie.title}". Đánh dấu hoàn thành bộ phim này?`)) {
              movie.status = 'completed';
              await API.saveMovie({ movie_id: movie.movie_id, status: 'completed' });
              API.saveCache(state);
              showToast('🎉 Đã chuyển phim sang mục Đã xong!');
            }
          }
        }
      } catch (err) {
        showToast('Lỗi cập nhật trạng thái tập: ' + err.message);
      }
    });

    $('btnAddBookmark').addEventListener('click', async () => {
      if (!state.activeEpisodeId || !player) return;
      const currentSec = player.currentSec;
      const note = prompt(
        `Lưu mốc ${formatTime(currentSec)} — Nhập ghi chú ngắn:`,
        'Đoạn hay'
      );
      if (note === null) return;
      try {
        const res = await API.addBookmark({
          episode_id: state.activeEpisodeId,
          time_sec: currentSec,
          note: note.trim() || 'Đoạn hay'
        });
        if (res.data && res.data.bookmark) {
          state.bookmarks.push(res.data.bookmark);
          API.saveCache(state);
          renderWatchSidebar();
          showToast(`Đã lưu mốc ${formatTime(currentSec)}`);
        }
      } catch (err) {
        showToast('Lỗi lưu bookmark: ' + err.message);
      }
    });

    // Sidebar Tabs & Lists
    document.querySelectorAll('.side-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.side-tab').forEach((t) => t.classList.remove('active'));
        tab.classList.add('active');
        state.activeSideTab = tab.dataset.tab;
        $('panelEpisodes').classList.toggle('hidden', state.activeSideTab !== 'episodes');
        $('panelBookmarks').classList.toggle('hidden', state.activeSideTab !== 'bookmarks');
      });
    });

    $('btnBulkAddEpisodes').addEventListener('click', () => {
      const eps = getEpisodesForMovie(state.activeMovieId);
      const maxNum = eps.reduce((max, e) => Math.max(max, e.episode_number || 0), 0);
      $('fBulkStartEp').value = String(maxNum + 1);
      if ($('fBulkStartPart')) $('fBulkStartPart').value = '';
      $('fBulkLinks').value = '';
      $('modalEpisodes').classList.remove('hidden');
      $('fBulkLinks').focus();
    });

    $('episodeList').addEventListener('click', async (e) => {
      const editBtn = e.target.closest('[data-edit-ep]');
      if (editBtn) {
        e.stopPropagation();
        openEditEpisodeModal(editBtn.dataset.editEp);
        return;
      }

      const delBtn = e.target.closest('[data-del-ep]');
      if (delBtn) {
        e.stopPropagation();
        const epId = delBtn.dataset.delEp;
        if (!confirm('Xóa tập phim này?')) return;
        try {
          await API.deleteEpisode(epId);
          state.episodes = state.episodes.filter((ep) => ep.episode_id !== epId);
          state.bookmarks = state.bookmarks.filter((bm) => bm.episode_id !== epId);
          API.saveCache(state);
          if (state.activeEpisodeId === epId) {
            const remaining = getEpisodesForMovie(state.activeMovieId);
            state.activeEpisodeId = remaining[0] ? remaining[0].episode_id : null;
            loadActiveEpisode();
          }
          renderWatchSidebar();
          showToast('Đã xóa tập phim.');
        } catch (err) {
          showToast('Lỗi xóa tập: ' + err.message);
        }
        return;
      }

      const item = e.target.closest('[data-select-ep]');
      if (item && item.dataset.selectEp !== state.activeEpisodeId) {
        if (player) player.triggerSync(true);
        state.activeEpisodeId = item.dataset.selectEp;
        rememberSelectedEpisode(state.activeMovieId, state.activeEpisodeId);
        loadActiveEpisode();
        renderWatchSidebar();
      }
    });

    $('bookmarkList').addEventListener('click', async (e) => {
      const delBtn = e.target.closest('[data-del-bm]');
      if (delBtn) {
        e.stopPropagation();
        const bmId = delBtn.dataset.delBm;
        try {
          await API.deleteBookmark(bmId);
          state.bookmarks = state.bookmarks.filter((b) => b.bookmark_id !== bmId);
          API.saveCache(state);
          renderWatchSidebar();
          showToast('Đã xóa mốc.');
        } catch (err) {
          showToast('Lỗi xóa mốc: ' + err.message);
        }
        return;
      }

      const bmItem = e.target.closest('[data-jump-bm]');
      if (bmItem && player) {
        const sec = Number(bmItem.dataset.jumpBm) || 0;
        player.setTime(sec, false);
        showToast(`Đã nhảy tới mốc ${formatTime(sec)}`);
      }
    });

    // Auto-sync episode number & title in Edit Episode modal
    $('eEpNumber').addEventListener('input', () => {
      const num = parseInt($('eEpNumber').value, 10);
      const curTitle = $('eEpTitle').value.trim();
      if (!isNaN(num) && (/^tập\s*\d+$/i.test(curTitle) || !curTitle)) {
        $('eEpTitle').value = `Tập ${num}`;
      }
    });
    $('eEpTitle').addEventListener('input', () => {
      const detected = extractSmartEpisodeNumber($('eEpTitle').value, NaN);
      if (!isNaN(detected) && detected > 0) {
        $('eEpNumber').value = String(Math.floor(detected));
      }
    });

    // Forms
    $('fType').addEventListener('change', updateLinksFieldLabel);
    $('formMovie').addEventListener('submit', handleSaveMovie);
    $('btnDeleteMovie').addEventListener('click', handleDeleteMovie);
    $('formEpisodes').addEventListener('submit', handleBulkAddEpisodes);
    $('formEditEpisode').addEventListener('submit', handleSaveEditEpisode);
    $('formSettings').addEventListener('submit', handleSaveSettings);
    $('btnTestGas').addEventListener('click', handleTestGas);
    $('btnUpdateServerPin').addEventListener('click', handleUpdateServerPin);
    $('formPinGate').addEventListener('submit', handlePinSubmit);
    $('btnPinOpenSettings').addEventListener('click', () => {
      $('pinGate').classList.add('hidden');
      openSettingsModal();
    });

    // Live Cross-Device Handoff: auto-pull latest progress when returning to tab/app
    const triggerAutoPull = () => {
      if (document.visibilityState === 'hidden') return;
      if (Date.now() - state.lastAutoPullAt < 10000) return;
      syncFromServer(false);
    };
    document.addEventListener('visibilitychange', triggerAutoPull);
    window.addEventListener('focus', triggerAutoPull);
    // [G] Auto-flush Offline Sync Queue when internet returns
    window.addEventListener('online', () => {
      flushOfflineQueueIfAny(false);
      syncFromServer(false);
    });

    // PC Keyboard Shortcuts in Watch View (+ Global Boss Key X)
    document.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

      // Global Boss Key [X]: instant work spreadsheet disguise anywhere in the app
      if (e.key === 'x' || e.key === 'X') {
        e.preventDefault();
        toggleMainBossKey();
        return;
      }

      if (!state.activeMovieId) return;
      const anyModalOpen = Boolean(document.querySelector('.modal-backdrop:not(.hidden)'));
      if (anyModalOpen) return;

      if (e.code === 'Space') {
        e.preventDefault();
        if (player) player.toggleSmartTimer();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        $('btnMinus30').click();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        $('btnPlus30').click();
      } else if (e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        setLightsOff(!state.lightsOff);
      } else if (e.key === 'i' || e.key === 'I') {
        e.preventDefault();
        $('btnTopPiP').click();
      } else if (e.key === '[') {
        e.preventDefault();
        const steps = [0.75, 1, 1.25, 1.5, 1.75, 2, 2.5];
        const idx = steps.indexOf(getPlaybackRate());
        const next = steps[Math.max(0, (idx === -1 ? 1 : idx) - 1)];
        applyPlaybackSpeed(next);
      } else if (e.key === ']') {
        e.preventDefault();
        const steps = [0.75, 1, 1.25, 1.5, 1.75, 2, 2.5];
        const idx = steps.indexOf(getPlaybackRate());
        const next = steps[Math.min(steps.length - 1, (idx === -1 ? 1 : idx) + 1)];
        applyPlaybackSpeed(next);
      } else if (e.key === 'b' || e.key === 'B') {
        e.preventDefault();
        $('btnAddBookmark').click();
      } else if (e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        $('btnCinemaMode').click();
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        $('btnMobileFullscreen').click();
      } else if (e.key === 'Escape') {
        if (state.lightsOff) setLightsOff(false);
        if ($('playerStage').classList.contains('is-fullscreen')) $('btnExitFullscreen').click();
      } else if (e.key === 'p' || e.key === 'P') {
        e.preventDefault();
        $('btnPrevEp').click();
      } else if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        $('btnNextEp').click();
      }
    });
  }

  // [v2.2] Touch Gesture Controller for Mobile & Galaxy Z Fold
  function initTouchGestures() {
    let hudTimer = null;
    let burstTimer = null;

    const showGestureHud = (icon, pct) => {
      const hud = $('gestureHud');
      $('gestureHudIcon').textContent = icon;
      $('gestureHudFill').style.width = `${pct}%`;
      $('gestureHudValue').textContent = `${pct}%`;
      hud.classList.remove('hidden');
      clearTimeout(hudTimer);
      hudTimer = setTimeout(() => hud.classList.add('hidden'), 750);
    };

    const showSeekBurst = (side, text) => {
      const badge = $('seekBurstBadge');
      badge.textContent = text;
      badge.classList.remove('hidden', 'left', 'right');
      badge.classList.add(side);
      clearTimeout(burstTimer);
      burstTimer = setTimeout(() => badge.classList.add('hidden'), 650);
    };

    const bindVerticalSwipe = (zoneEl, onDelta) => {
      let startY = null;
      let startVal = 100;

      const onStart = (y) => {
        if (state.touchLocked) return;
        startY = y;
        startVal = onDelta('init', 0);
      };
      const onMove = (y, evt) => {
        if (startY === null || state.touchLocked) return;
        const dy = startY - y; // swipe up = positive
        if (Math.abs(dy) > 6 && evt.cancelable) evt.preventDefault();
        const height = Math.max(160, zoneEl.clientHeight || 240);
        const deltaPct = Math.round((dy / height) * 100);
        onDelta('move', startVal + deltaPct);
      };
      const onEnd = () => {
        startY = null;
      };

      zoneEl.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        zoneEl.setPointerCapture(e.pointerId);
        onStart(e.clientY);
      });
      zoneEl.addEventListener('pointermove', (e) => onMove(e.clientY, e));
      zoneEl.addEventListener('pointerup', onEnd);
      zoneEl.addEventListener('pointercancel', onEnd);
    };

    // Left Edge: OLED Brightness Dimmer (25% - 100%)
    bindVerticalSwipe($('gestureLeft'), (phase, val) => {
      if (phase === 'init') return state.brightnessPct;
      const clamped = Math.min(100, Math.max(25, val));
      state.brightnessPct = clamped;
      $('brightnessOverlay').style.opacity = String(((100 - clamped) / 100).toFixed(2));
      showGestureHud(clamped <= 45 ? '🌙' : '☀', clamped);
      return clamped;
    });

    // Right Edge: Volume Swipe (0% - 100%)
    bindVerticalSwipe($('gestureRight'), (phase, val) => {
      if (phase === 'init') {
        const currentVol = player ? Math.round(player.getVolume() * 100) : state.volumePct;
        state.volumePct = currentVol;
        return currentVol;
      }
      const clamped = Math.min(100, Math.max(0, val));
      state.volumePct = clamped;
      if (player) player.setVolume(clamped / 100);
      showGestureHud(clamped === 0 ? '🔇' : clamped < 50 ? '🔉' : '🔊', clamped);
      return clamped;
    });

    // Center Zone (HTML5 Native mode): Horizontal Swipe Scrub [v2.3], Hold 2.0x, Double-Tap ±10s, Single-Tap Play/Pause
    const centerEl = $('gestureCenter');
    let holdTimer = null;
    let isHolding2x = false;
    let lastTapAt = 0;
    let singleTapTimer = null;
    let startX = null;
    let startY = null;
    let isScrubbing = false;
    let scrubBaseSec = 0;
    let scrubTargetSec = 0;

    const releaseHold2x = () => {
      clearTimeout(holdTimer);
      holdTimer = null;
      if (isHolding2x) {
        isHolding2x = false;
        if (player) player.endHoldSpeed();
        $('speedHoldBadge').classList.add('hidden');
      }
    };

    const finishScrub = (commit) => {
      if (!isScrubbing) return;
      isScrubbing = false;
      $('scrubHud').classList.add('hidden');
      if (commit && player && Math.abs(scrubTargetSec - scrubBaseSec) >= 2) {
        player.setTime(scrubTargetSec, true, false);
      }
    };

    centerEl.addEventListener('pointerdown', (e) => {
      if (state.touchLocked || (e.button !== 0 && e.pointerType === 'mouse')) return;
      try {
        centerEl.setPointerCapture(e.pointerId);
      } catch (err) {
        // Ignore capture errors
      }
      clearTimeout(holdTimer);
      isHolding2x = false;
      isScrubbing = false;
      startX = e.clientX;
      startY = e.clientY;
      scrubBaseSec = player ? player.captureLivePosition() : 0;
      scrubTargetSec = scrubBaseSec;

      holdTimer = setTimeout(() => {
        if (isScrubbing) return;
        if (player && player.startHoldSpeed(2.0)) {
          isHolding2x = true;
          clearTimeout(singleTapTimer);
          $('speedHoldBadge').classList.remove('hidden');
          if (navigator.vibrate) {
            try {
              navigator.vibrate(18);
            } catch (err) {
              // Ignore vibrate unsupported
            }
          }
        }
      }, 330);
    });

    centerEl.addEventListener('pointermove', (e) => {
      if (startX === null || state.touchLocked || isHolding2x) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;

      if (!isScrubbing && Math.abs(dx) > 18 && Math.abs(dx) > Math.abs(dy) * 1.3) {
        clearTimeout(holdTimer);
        holdTimer = null;
        clearTimeout(singleTapTimer);
        isScrubbing = true;
      }

      if (isScrubbing) {
        if (e.cancelable) e.preventDefault();
        const width = Math.max(200, centerEl.clientWidth || 320);
        // Full horizontal drag across center zone = ±180 seconds (3 minutes)
        const deltaSec = Math.round((dx / width) * 180);
        const maxDur = player && player.durationSec > 0 ? player.durationSec : scrubBaseSec + 7200;
        scrubTargetSec = Math.min(maxDur, Math.max(0, scrubBaseSec + deltaSec));
        const actualDelta = scrubTargetSec - scrubBaseSec;
        const sign = actualDelta >= 0 ? '+' : '-';
        $('scrubHudTime').textContent = formatTime(scrubTargetSec);
        $('scrubHudDelta').textContent = `${sign}${formatTime(Math.abs(actualDelta))}`;
        $('scrubHud').classList.remove('hidden');
      }
    });

    centerEl.addEventListener('pointerup', (e) => {
      startX = null;
      startY = null;
      if (isScrubbing) {
        finishScrub(true);
        return;
      }
      if (isHolding2x) {
        releaseHold2x();
        return;
      }
      clearTimeout(holdTimer);
      holdTimer = null;
      if (state.touchLocked) return;

      const now = Date.now();
      const rect = centerEl.getBoundingClientRect();
      const isLeftHalf = e.clientX - rect.left < rect.width / 2;

      if (now - lastTapAt < 280) {
        clearTimeout(singleTapTimer);
        lastTapAt = 0;
        if (player) {
          const delta = isLeftHalf ? -10 : 10;
          player.adjustTime(delta);
          showSeekBurst(isLeftHalf ? 'left' : 'right', isLeftHalf ? '⏪ -10s' : '+10s ⏩');
        }
      } else {
        lastTapAt = now;
        singleTapTimer = setTimeout(() => {
          if (player) player.togglePlayPause();
        }, 260);
      }
    });

    centerEl.addEventListener('pointercancel', () => {
      startX = null;
      startY = null;
      releaseHold2x();
      finishScrub(false);
    });
  }

  // Register Service Worker for PWA
  function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        // Ignore SW errors on local file:// preview
      });
    }
  }

  // Boot app
  document.addEventListener('DOMContentLoaded', () => {
    bindEvents();
    registerServiceWorker();
    hydrateFromCache();
    syncFromServer(false);
    startBackgroundHeartbeat();
  });
})();
