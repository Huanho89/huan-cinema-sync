/**
 * Huan Cinema Sync - Main Application Controller
 */
(function () {
  const {
    KEYS,
    getGasUrl,
    setGasUrl,
    getFbAppId,
    setFbAppId,
    getPin,
    setPin,
    formatTime,
    parseTimeToSec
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
    pendingHandoff: null,
    lastAutoPullAt: 0,
    hasRestoredHash: false,
    sleepEndAt: 0,
    sleepInterval: null,
    parsedImportGroups: []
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
        return String(a.title || '').localeCompare(String(b.title || ''), 'vi', { numeric: true });
      });
  }

  function getBookmarksForEpisode(episodeId) {
    return state.bookmarks
      .filter((bm) => bm.episode_id === episodeId)
      .sort((a, b) => (a.time_sec || 0) - (b.time_sec || 0));
  }

  function parseBulkLinksText(rawText, startEpNum = 1, isSingle = false) {
    const start = Math.max(1, parseInt(startEpNum, 10) || 1);
    let offset = 0;
    return String(rawText || '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const epNum = start + offset;
        offset += 1;
        if (line.includes('|')) {
          const idx = line.indexOf('|');
          const title = line.substring(0, idx).trim();
          const url = line.substring(idx + 1).trim();
          const smartNum = extractSmartEpisodeNumber(title, epNum);
          return url ? { episode_number: smartNum, title: title || `Tập ${epNum}`, raw_url: url } : null;
        }
        const defaultTitle = isSingle && start === 1 && offset === 1 ? 'Full' : `Tập ${epNum}`;
        return { episode_number: epNum, title: defaultTitle, raw_url: line };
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

    if (isDifferentEp && serverWatchedMs > localWatchedMs + 5000 || isHigherOrNewerTime) {
      state.pendingHandoff = {
        movieId: serverMovie.movie_id,
        episodeId: serverEp.episode_id,
        episodeTitle: serverEp.title || `Tập ${serverEp.episode_number}`,
        timeSec: serverSec
      };
      $('handoffMessage').textContent =
        `${state.pendingHandoff.episodeTitle} • Mốc ${formatTime(state.pendingHandoff.timeSec)}`;
      $('handoffBanner').classList.remove('hidden');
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

  function restoreFromUrlHash() {
    state.hasRestoredHash = true;
    const hash = window.location.hash || '';
    const match = hash.match(/^#watch\/([^/]+)(?:\/([^/]+))?$/);
    if (match && match[1]) {
      const mov = state.movies.find((m) => m.movie_id === match[1]);
      if (mov) {
        openMovie(match[1], match[2] || null);
      }
    }
  }

  // =========================================================================
  // RENDER LIBRARY VIEW
  // =========================================================================

  function renderLibrary() {
    renderContinueWatching();
    renderTagFilterBar();
    renderMovieGrid();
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
      .slice(0, 6);

    if (watchingMovies.length === 0) {
      section.classList.add('hidden');
      return;
    }

    section.classList.remove('hidden');
    $('continueCount').textContent = `${watchingMovies.length} phim đang xem`;

    rail.innerHTML = watchingMovies
      .map((movie) => {
        const eps = getEpisodesForMovie(movie.movie_id);
        const curEp = eps.find((e) => e.episode_id === movie.current_episode_id) || eps[0];
        const epLabel = curEp
          ? `${curEp.title || 'Tập ' + curEp.episode_number} • ${formatTime(curEp.current_time_sec)}`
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
        const curEp = eps.find((e) => e.episode_id === movie.current_episode_id) || eps[0];
        const timeMeta =
          curEp && curEp.current_time_sec > 0
            ? `${curEp.title || 'Tập ' + curEp.episode_number} (${formatTime(curEp.current_time_sec)})`
            : STATUS_LABELS[movie.status] || 'Chưa xem';

        const seriesProgressHtml =
          movie.type === 'series' && eps.length > 0
            ? `<span class="series-progress-mini">${doneCount}/${eps.length} tập</span>`
            : '';

        const posterStyle = movie.poster_url
          ? `background-image: linear-gradient(to top, rgba(11,12,14,0.85), transparent 55%), url('${escapeHtml(movie.poster_url)}')`
          : `background: ${hashGradient(movie.title)}`;

        return `
          <article class="movie-card" data-open-movie="${escapeHtml(movie.movie_id)}">
            <div class="movie-poster" style="${posterStyle}">
              ${!movie.poster_url ? `<div class="poster-monogram">${escapeHtml(getMonogram(movie.title))}</div>` : ''}
              <div class="poster-badges">
                <span class="badge">${escapeHtml(typeBadge)}</span>
                ${movie.is_favorite ? '<span class="badge badge-fav">★</span>' : ''}
              </div>
            </div>
            <div class="movie-body">
              <h3 class="movie-title">${escapeHtml(movie.title)}</h3>
              <div class="movie-meta">
                <span>${escapeHtml(timeMeta)}</span>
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

  function openMovie(movieId, specificEpisodeId = null) {
    const movie = state.movies.find((m) => m.movie_id === movieId);
    if (!movie) return;

    const eps = getEpisodesForMovie(movieId);
    const targetEp =
      (specificEpisodeId && eps.find((e) => e.episode_id === specificEpisodeId)) ||
      eps.find((e) => e.episode_id === movie.current_episode_id) ||
      eps[0] ||
      null;

    state.activeMovieId = movieId;
    state.activeEpisodeId = targetEp ? targetEp.episode_id : null;
    state.pendingHandoff = null;
    $('handoffBanner').classList.add('hidden');
    updateWatchHash();

    $('viewLibrary').classList.add('hidden');
    $('viewWatch').classList.remove('hidden');
    $('searchWrap').classList.add('hidden');
    $('watchLayout').classList.toggle('cinema-expanded', state.cinemaMode);

    $('watchMovieTitle').textContent = movie.title;
    if (movie.notes) {
      $('watchMovieNotes').textContent = '📝 ' + movie.notes;
      $('watchMovieNotes').classList.remove('hidden');
    } else {
      $('watchMovieNotes').classList.add('hidden');
    }

    window.scrollTo({ top: 0, behavior: 'instant' });
    loadActiveEpisode();
    renderWatchSidebar();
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
  }

  function closeWatchView() {
    clearSleepTimer(true);
    closeAllDropdowns();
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
    renderLibrary();
  }

  function initPlayerIfNeeded() {
    if (player) return;
    player = window.HybridPlayer.create({
      onModeChange: (mode) => {
        const badge = $('syncModeBadge');
        const text = $('syncModeText');
        const timerBtn = $('btnTimerToggle');
        badge.classList.toggle('sdk-active', mode === 'sdk');

        if (mode === 'sdk') {
          text.textContent = 'FB SDK Auto-Sync (Tự chốt khi Pause)';
          timerBtn.classList.add('hidden');
        } else if (mode === 'timer') {
          text.textContent = 'Smart Timer (FB Mobile chặn đọc giây)';
          timerBtn.classList.remove('hidden');
        } else {
          text.textContent = 'Đang kết nối SDK...';
          timerBtn.classList.remove('hidden');
        }
      },
      onAutoTimerStarted: () => {
        showToast('▶ Đã tự bật Đếm giờ theo video (tự lưu mỗi 15s)', 2600);
      },
      onTimerStateChange: (running) => {
        const btn = $('btnTimerToggle');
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

  function loadActiveEpisode() {
    initPlayerIfNeeded();
    const eps = getEpisodesForMovie(state.activeMovieId);
    const ep = eps.find((e) => e.episode_id === state.activeEpisodeId);

    if (!ep) {
      $('watchEpSubtitle').textContent = 'Chưa có tập phim — Hãy bấm "+ Thêm tập"';
      $('fbPlayerHost').innerHTML =
        '<div style="color:#a1a7b3;text-align:center;padding:24px;">Chưa có link video cho phim này.</div>';
      $('btnOpenFbExternal').href = '#';
      return;
    }

    const idx = eps.findIndex((e) => e.episode_id === ep.episode_id);
    $('watchEpSubtitle').textContent = `${ep.title || 'Tập ' + ep.episode_number} • Mốc đã lưu: ${formatTime(ep.current_time_sec)}`;
    $('manualTimeInput').value = formatTime(ep.current_time_sec);
    $('btnOpenFbExternal').href = ep.raw_url || ep.canonical_url || '#';

    $('btnPrevEp').disabled = idx <= 0;
    $('btnNextEp').disabled = idx < 0 || idx >= eps.length - 1;
    $('btnToggleEpDone').classList.toggle('active-done', Boolean(ep.is_completed));
    $('btnToggleEpDone').textContent = ep.is_completed ? '✓ Đã xem xong' : '✓ Đánh dấu xong';
    $('syncSaveState').textContent = 'Đã đồng bộ';
    updateWatchHash();

    if (ep.current_time_sec > 10) {
      $('resumeBannerText').textContent =
        `⏱ Lần trước bạn xem tới ${formatTime(ep.current_time_sec)} — Nếu video chưa tự tua, hãy kéo thanh tua tới mốc này rồi bấm ▶ Đếm giờ.`;
      $('resumeBanner').classList.remove('hidden');
    } else {
      $('resumeBanner').classList.add('hidden');
    }

    player.loadEpisode(ep);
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
      $('syncSaveState').textContent = `Đã lưu ${formatTime(payload.current_time_sec)} lúc ${new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}`;
      if (payload.reason === 'pause') {
        showToast(`⏸ Đã tự động chốt mốc ${formatTime(payload.current_time_sec)}`, 2200);
      }
    } catch (err) {
      setSyncDot('offline');
      $('syncSaveState').textContent = 'Lưu tạm local (lỗi mạng)';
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
              return `
                <div class="ep-item ${isActive ? 'active' : ''}" data-select-ep="${escapeHtml(ep.episode_id)}">
                  <div class="ep-item-left">
                    <div class="ep-item-title">${escapeHtml(ep.title || 'Tập ' + ep.episode_number)}</div>
                    <div class="ep-item-sub">${ep.current_time_sec > 0 ? 'Đã xem: ' + formatTime(ep.current_time_sec) : 'Chưa xem'}</div>
                  </div>
                  <div class="ep-item-actions">
                    ${ep.is_completed ? '<span class="ep-status-done" title="Đã xem xong">✓</span>' : ''}
                    <button type="button" class="btn-tiny-edit" data-edit-ep="${escapeHtml(ep.episode_id)}" title="Sửa số tập / tên / link">✎</button>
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
    const isSingle = $('fType').value === 'single';
    const links = isNew ? parseBulkLinksText($('fLinks').value, startEp, isSingle) : [];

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
    const links = parseBulkLinksText($('fBulkLinks').value, startEp, false);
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
          $('watchEpSubtitle').textContent = `${updated.title} • Mốc đã lưu: ${formatTime(updated.current_time_sec)}`;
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
        'Link Facebook': 'https://www.facebook.com/watch/?v=1234567890',
        'Loại': 'Phim bộ',
        'Thể loại': 'Tiên hiệp, Review',
        'Ảnh bìa': '',
        'Ghi chú': 'Mễ Lạc Review'
      },
      {
        'Tên phim': 'Vô Linh Chứng Đạo',
        'Tập': 'Tập 2',
        'Link Facebook': 'https://fb.watch/abcdef123/',
        'Loại': 'Phim bộ',
        'Thể loại': 'Tiên hiệp, Review',
        'Ảnh bìa': '',
        'Ghi chú': ''
      },
      {
        'Tên phim': 'Phim Lẻ Ví Dụ',
        'Tập': 'Full',
        'Link Facebook': 'https://www.facebook.com/reel/987654321',
        'Loại': 'Phim lẻ',
        'Thể loại': 'Hành động',
        'Ảnh bìa': '',
        'Ghi chú': 'Bản đẹp'
      }
    ];

    const ws = window.XLSX.utils.json_to_sheet(sampleRows);
    ws['!cols'] = [
      { wch: 26 },
      { wch: 12 },
      { wch: 46 },
      { wch: 12 },
      { wch: 22 },
      { wch: 30 },
      { wch: 24 }
    ];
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

        rawRows.forEach((row) => {
          const normRow = {};
          Object.keys(row).forEach((k) => {
            normRow[normalizeHeaderKey(k)] = row[k];
          });

          const title = findRowField(normRow, ['tenphim', 'title', 'phim', 'movie', 'name', 'ten']);
          const rawUrl = findRowField(normRow, ['linkfacebook', 'linkfb', 'link', 'url', 'video', 'videourl', 'fburl']);
          if (!title || !rawUrl) {
            skippedInvalid += 1;
            return;
          }

          const epRaw = findRowField(normRow, ['tap', 'sotap', 'episode', 'ep', 'tentap', 'phan']);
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
          if (epRaw) {
            if (/^\d+$/.test(epRaw)) {
              epNum = Number(epRaw);
              epTitle = `Tập ${epNum}`;
            } else {
              epNum = extractSmartEpisodeNumber(epRaw, fallbackNum);
              epTitle = epRaw;
            }
          } else {
            epNum = fallbackNum;
            epTitle = '';
          }

          grp.episodes.push({
            episode_number: epNum,
            title: epTitle,
            raw_url: rawUrl
          });

          previewFlat.push({
            movieTitle: title,
            epLabel: epTitle || `Tập ${epNum}`,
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
                <td title="${escapeHtml(r.rawUrl)}">${escapeHtml(r.rawUrl)}</td>
                <td>${escapeHtml(r.tags || '-')}</td>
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

    // Handoff & Resume banners
    $('btnApplyHandoff').addEventListener('click', () => {
      if (!state.pendingHandoff) return;
      const { episodeId, timeSec, episodeTitle } = state.pendingHandoff;
      $('handoffBanner').classList.add('hidden');
      state.pendingHandoff = null;

      if (episodeId !== state.activeEpisodeId) {
        state.activeEpisodeId = episodeId;
        loadActiveEpisode();
        renderWatchSidebar();
      } else if (player) {
        player.setTime(timeSec, false);
      }
      showToast(`Đã đồng bộ sang ${episodeTitle} • ${formatTime(timeSec)}`);
    });

    $('btnDismissHandoff').addEventListener('click', () => {
      $('handoffBanner').classList.add('hidden');
      state.pendingHandoff = null;
    });

    $('btnDismissResume').addEventListener('click', () => {
      $('resumeBanner').classList.add('hidden');
    });

    // Open movie cards (Continue Watching & Library Grid)
    document.addEventListener('click', (e) => {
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

    // Sleep Timer & More Actions dropdowns
    $('btnSleepTimer').addEventListener('click', (e) => {
      e.stopPropagation();
      const wasHidden = $('menuSleepTimer').classList.contains('hidden');
      closeAllDropdowns();
      if (wasHidden) $('menuSleepTimer').classList.remove('hidden');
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
      const wasHidden = $('menuMoreActions').classList.contains('hidden');
      closeAllDropdowns();
      if (wasHidden) $('menuMoreActions').classList.remove('hidden');
    });

    $('menuMoreActions').addEventListener('click', () => {
      closeAllDropdowns();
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
    $('btnTimerToggle').addEventListener('click', () => {
      if (player) player.toggleSmartTimer();
    });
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
    $('btnSyncNow').addEventListener('click', () => {
      if (player) {
        player.pauseAndPush();
        showToast(`✅ Đã đẩy mốc ${formatTime(player.currentSec)} lên mây — Sẵn sàng mở tiếp trên thiết bị kia!`, 3200);
      }
    });
    $('btnSwitchIframe').addEventListener('click', () => {
      if (player) {
        player.switchToIframeFallback();
        showToast('Đã chuyển sang trình phát Iframe dự phòng.');
      }
    });

    // Cross-platform Fullscreen (Native Fullscreen API + Landscape Lock + iOS Overlay Fallback)
    const enterStageFullscreen = async () => {
      const stage = $('playerStage');
      const exitBtn = $('btnExitFullscreen');
      stage.classList.add('is-fullscreen');
      exitBtn.classList.remove('hidden');
      document.body.style.overflow = 'hidden';

      const req =
        stage.requestFullscreen ||
        stage.webkitRequestFullscreen ||
        stage.msRequestFullscreen;
      if (req) {
        try {
          await req.call(stage);
          if (screen.orientation && screen.orientation.lock) {
            screen.orientation.lock('landscape').catch(() => {});
          }
        } catch (e) {
          // iOS Safari/PWA falls back gracefully to CSS fixed overlay (.is-fullscreen)
        }
      }
    };

    const exitStageFullscreen = () => {
      const stage = $('playerStage');
      const exitBtn = $('btnExitFullscreen');
      stage.classList.remove('is-fullscreen');
      exitBtn.classList.add('hidden');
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

    $('btnMobileFullscreen').addEventListener('click', () => {
      if ($('playerStage').classList.contains('is-fullscreen')) {
        exitStageFullscreen();
      } else {
        enterStageFullscreen();
      }
    });

    $('btnExitFullscreen').addEventListener('click', exitStageFullscreen);

    document.addEventListener('fullscreenchange', () => {
      if (!document.fullscreenElement && $('playerStage').classList.contains('is-fullscreen')) {
        exitStageFullscreen();
      }
    });

    // Episode Navigation & Actions
    $('btnPrevEp').addEventListener('click', () => {
      const eps = getEpisodesForMovie(state.activeMovieId);
      const idx = eps.findIndex((e) => e.episode_id === state.activeEpisodeId);
      if (idx > 0) {
        if (player) player.triggerSync(true);
        state.activeEpisodeId = eps[idx - 1].episode_id;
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

    // PC Keyboard Shortcuts in Watch View
    document.addEventListener('keydown', (e) => {
      if (!state.activeMovieId) return;
      const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      const anyModalOpen = Boolean(document.querySelector('.modal-backdrop:not(.hidden)'));
      if (anyModalOpen) return;

      if (e.code === 'Space') {
        e.preventDefault();
        $('btnTimerToggle').click();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        $('btnMinus30').click();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        $('btnPlus30').click();
      } else if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        $('btnSyncNow').click();
      } else if (e.key === 'b' || e.key === 'B') {
        e.preventDefault();
        $('btnAddBookmark').click();
      } else if (e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        $('btnCinemaMode').click();
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        $('btnMobileFullscreen').click();
      } else if (e.key === 'Escape' && $('playerStage').classList.contains('is-fullscreen')) {
        $('btnExitFullscreen').click();
      } else if (e.key === 'p' || e.key === 'P') {
        e.preventDefault();
        $('btnPrevEp').click();
      } else if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        $('btnNextEp').click();
      }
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
  });
})();
