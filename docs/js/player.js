/**
 * Huan Cinema Sync - Hybrid Facebook Video Player
 * Layer 1: Facebook JS SDK (auto getCurrentPosition + auto seek)
 * Layer 2: Smart Watch Timer + manual timestamp controls fallback (for Safari iOS / blocked 3rd-party cookies)
 */
window.HybridPlayer = (function () {
  const { getFbAppId, DEFAULTS } = window.CinemaConfig;

  let sdkLoaded = false;
  let sdkLoadPromise = null;
  let activeInstance = null;

  class PlayerController {
    constructor(callbacks) {
      this.cb = callbacks || {};
      this.hostEl = document.getElementById('fbPlayerHost');
      this.loadingEl = document.getElementById('playerLoading');

      this.episode = null;
      this.mode = 'connecting'; // 'sdk' | 'timer' | 'connecting'
      this.fbVideo = null;
      this.currentSec = 0;
      this.durationSec = 0;
      this.lastSyncedSec = 0;
      this.hasInitialSeeked = false;

      this.timerRunning = false;
      this.tickInterval = null;
      this.sdkTimeout = null;
      this.lastSyncAt = 0;

      this.handleVisibilityChange = this.handleVisibilityChange.bind(this);
      this.handlePageHide = this.handlePageHide.bind(this);
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
      window.addEventListener('pagehide', this.handlePageHide);

      activeInstance = this;
    }

    ensureFbSdk() {
      if (sdkLoaded && window.FB) {
        return Promise.resolve(true);
      }
      if (sdkLoadPromise) {
        return sdkLoadPromise;
      }

      sdkLoadPromise = new Promise((resolve) => {
        const appId = getFbAppId();
        let settled = false;
        const finish = (ok) => {
          if (settled) return;
          settled = true;
          sdkLoaded = ok;
          resolve(ok);
        };

        window.fbAsyncInit = function () {
          try {
            window.FB.init({
              appId: appId || undefined,
              xfbml: false,
              version: 'v21.0'
            });

            window.FB.Event.subscribe('xfbml.ready', function (msg) {
              if (msg && msg.type === 'video' && activeInstance) {
                activeInstance.attachSdkVideo(msg.instance);
              }
            });

            finish(true);
          } catch (e) {
            finish(false);
          }
        };

        const script = document.createElement('script');
        script.async = true;
        script.defer = true;
        script.crossOrigin = 'anonymous';
        script.src = 'https://connect.facebook.net/vi_VN/sdk.js';
        script.onerror = () => finish(false);
        document.body.appendChild(script);

        // Fallback timeout if network/adblocker blocks FB SDK
        setTimeout(() => finish(Boolean(window.FB)), 5000);
      });

      return sdkLoadPromise;
    }

    async loadEpisode(episode) {
      this.stopTimers();
      this.fbVideo = null;
      this.episode = episode;
      this.currentSec = Math.max(0, Math.floor(Number(episode.current_time_sec) || 0));
      this.durationSec = Math.max(0, Math.floor(Number(episode.duration_sec) || 0));
      this.lastSyncedSec = this.currentSec;
      this.hasInitialSeeked = false;
      this.timerRunning = false;

      this.setMode('connecting');
      this.emitTimeUpdate();
      this.showLoading(true);

      const videoUrl = episode.canonical_url || episode.raw_url;
      const ok = await this.ensureFbSdk();

      if (ok && window.FB) {
        this.renderFbXfbml(videoUrl);
        // If FB SDK doesn't attach video instance within 5.5s, switch controls to Smart Timer mode
        this.sdkTimeout = setTimeout(() => {
          if (this.mode === 'connecting') {
            this.showLoading(false);
            this.setMode('timer');
          }
        }, 5500);
      } else {
        this.renderIframeFallback(videoUrl);
        this.showLoading(false);
        this.setMode('timer');
      }
    }

    renderFbXfbml(videoUrl) {
      this.hostEl.innerHTML = '';
      const measuredWidth = Math.max(320, Math.floor(this.hostEl.clientWidth || 720));
      const div = document.createElement('div');
      div.className = 'fb-video';
      div.setAttribute('data-href', videoUrl);
      div.setAttribute('data-width', String(measuredWidth));
      div.setAttribute('data-show-text', 'false');
      div.setAttribute('data-allowfullscreen', 'true');
      div.setAttribute('data-autoplay', 'false');
      this.hostEl.appendChild(div);

      try {
        window.FB.XFBML.parse(this.hostEl, () => {
          this.showLoading(false);
        });
      } catch (e) {
        this.renderIframeFallback(videoUrl);
        this.showLoading(false);
        this.setMode('timer');
      }
    }

    renderIframeFallback(videoUrl) {
      const encoded = encodeURIComponent(videoUrl);
      const measuredWidth = Math.max(320, Math.floor(this.hostEl.clientWidth || 720));
      const src = `https://www.facebook.com/plugins/video.php?href=${encoded}&show_text=false&width=${measuredWidth}`;
      this.hostEl.innerHTML = `<iframe src="${src}" allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share" allowfullscreen="true" scrolling="no"></iframe>`;
    }

    switchToIframeFallback() {
      if (!this.episode) return;
      this.stopTimers();
      this.fbVideo = null;
      const videoUrl = this.episode.canonical_url || this.episode.raw_url;
      this.renderIframeFallback(videoUrl);
      this.showLoading(false);
      this.setMode('timer');
    }

    attachSdkVideo(videoInstance) {
      if (this.sdkTimeout) {
        clearTimeout(this.sdkTimeout);
        this.sdkTimeout = null;
      }

      this.fbVideo = videoInstance;
      this.showLoading(false);
      this.setMode('sdk');

      const tryInitialSeek = () => {
        if (!this.hasInitialSeeked && this.currentSec > 3 && this.fbVideo) {
          this.hasInitialSeeked = true;
          try {
            this.fbVideo.seek(this.currentSec);
            if (this.cb.onAutoSeeked) this.cb.onAutoSeeked(this.currentSec);
          } catch (e) {
            // Some reels/live replays disallow seek before metadata loads
          }
        }
      };

      try {
        const dur = this.fbVideo.getDuration();
        if (dur && dur > 0) {
          this.durationSec = Math.floor(dur);
          this.emitTimeUpdate();
        }
      } catch (e) {
        // Duration may not be ready until playback starts
      }

      this.fbVideo.subscribe('startedPlaying', () => {
        tryInitialSeek();
        this.startSdkPolling();
        if (this.cb.onPlayStateChange) this.cb.onPlayStateChange(true);
      });

      this.fbVideo.subscribe('paused', () => {
        this.readSdkPosition();
        this.stopTimers();
        this.triggerSync(true);
        if (this.cb.onPlayStateChange) this.cb.onPlayStateChange(false);
      });

      this.fbVideo.subscribe('finishedPlaying', () => {
        this.readSdkPosition();
        this.stopTimers();
        this.triggerSync(true, { isCompleted: true });
        if (this.cb.onPlayStateChange) this.cb.onPlayStateChange(false);
        if (this.cb.onFinished) this.cb.onFinished();
      });

      this.fbVideo.subscribe('error', () => {
        this.setMode('timer');
      });
    }

    readSdkPosition() {
      if (!this.fbVideo) return;
      try {
        const pos = this.fbVideo.getCurrentPosition();
        if (typeof pos === 'number' && !isNaN(pos) && pos >= 0) {
          this.currentSec = Math.floor(pos);
        }
        const dur = this.fbVideo.getDuration();
        if (typeof dur === 'number' && !isNaN(dur) && dur > 0) {
          this.durationSec = Math.floor(dur);
        }
        this.emitTimeUpdate();
      } catch (e) {
        // Ignore transient SDK read errors
      }
    }

    startSdkPolling() {
      this.stopTimers();
      this.tickInterval = setInterval(() => {
        this.readSdkPosition();
        this.maybeAutoSync();
      }, 1000);
    }

    toggleSmartTimer() {
      if (this.mode === 'sdk' && this.fbVideo) {
        try {
          this.fbVideo.play();
        } catch (e) {
          // Fallback to manual timer
        }
        return;
      }

      if (this.timerRunning) {
        this.stopTimers();
        this.triggerSync(true);
      } else {
        this.timerRunning = true;
        if (this.cb.onTimerStateChange) this.cb.onTimerStateChange(true);
        this.tickInterval = setInterval(() => {
          this.currentSec += 1;
          this.emitTimeUpdate();
          this.maybeAutoSync();
        }, 1000);
      }
    }

    stopTimers() {
      if (this.tickInterval) {
        clearInterval(this.tickInterval);
        this.tickInterval = null;
      }
      if (this.sdkTimeout) {
        clearTimeout(this.sdkTimeout);
        this.sdkTimeout = null;
      }
      this.timerRunning = false;
      if (this.cb.onTimerStateChange) this.cb.onTimerStateChange(false);
    }

    adjustTime(deltaSec) {
      this.setTime(Math.max(0, this.currentSec + deltaSec), true);
    }

    setTime(targetSec, shouldSync = true) {
      const cleanSec = Math.max(0, Math.floor(Number(targetSec) || 0));
      this.currentSec = cleanSec;
      if (this.mode === 'sdk' && this.fbVideo) {
        try {
          this.fbVideo.seek(cleanSec);
        } catch (e) {
          // Ignore seek errors
        }
      }
      this.emitTimeUpdate();
      if (shouldSync) {
        this.triggerSync(true);
      }
    }

    maybeAutoSync() {
      const now = Date.now();
      const delta = Math.abs(this.currentSec - this.lastSyncedSec);
      if (
        now - this.lastSyncAt >= DEFAULTS.SYNC_INTERVAL_MS &&
        delta >= DEFAULTS.MIN_SYNC_DELTA_SEC
      ) {
        this.triggerSync(false);
      }
    }

    pauseAndPush() {
      if (this.mode === 'sdk' && this.fbVideo) {
        this.readSdkPosition();
        try {
          this.fbVideo.pause();
        } catch (e) {
          // Ignore pause errors
        }
      }
      this.stopTimers();
      this.triggerSync(true);
    }

    triggerSync(force = false, extra = {}) {
      if (!this.episode || !this.cb.onSync) return;
      const delta = Math.abs(this.currentSec - this.lastSyncedSec);
      const minDelta = extra.minDelta !== undefined ? extra.minDelta : DEFAULTS.MIN_SYNC_DELTA_SEC;
      if (!force && delta < minDelta) return;

      this.lastSyncedSec = this.currentSec;
      this.lastSyncAt = Date.now();

      this.cb.onSync({
        episode_id: this.episode.episode_id,
        current_time_sec: this.currentSec,
        duration_sec: this.durationSec,
        is_completed: extra.isCompleted,
        force: Boolean(force),
        keepalive: Boolean(extra.keepalive),
        client_updated_at: new Date().toISOString()
      });
    }

    handleVisibilityChange() {
      if (document.visibilityState === 'hidden' && this.episode) {
        this.readSdkPosition();
        // Flush even small progress (>= 3s) when user switches from PC <-> Mobile
        this.triggerSync(false, { keepalive: true, minDelta: 3 });
      }
    }

    handlePageHide() {
      if (this.episode) {
        this.readSdkPosition();
        this.triggerSync(false, { keepalive: true, minDelta: 3 });
      }
    }

    setMode(mode) {
      this.mode = mode;
      if (this.cb.onModeChange) this.cb.onModeChange(mode);
    }

    showLoading(show) {
      if (!this.loadingEl) return;
      this.loadingEl.classList.toggle('hidden', !show);
    }

    emitTimeUpdate() {
      if (this.cb.onTimeUpdate) {
        this.cb.onTimeUpdate(this.currentSec, this.durationSec);
      }
    }

    destroy() {
      this.triggerSync(true, { keepalive: true });
      this.stopTimers();
      this.hostEl.innerHTML = '';
      this.episode = null;
      this.fbVideo = null;
    }
  }

  return {
    create: (callbacks) => new PlayerController(callbacks)
  };
})();
