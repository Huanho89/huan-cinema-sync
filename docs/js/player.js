/**
 * Huan Cinema Sync - Hybrid Facebook Video Player (v1.3)
 * - Continuous FB JS SDK polling (resilient to transient error events)
 * - Auto-save immediately on Pause (both FB 'paused' event + smart stall-pause detector)
 * - Robust auto-seek on resume (with buffer retry so cross-device handoff lands on exact second)
 * - Protects saved timestamp from accidental 00:00 overwrites
 */
window.HybridPlayer = (function () {
  const { getFbAppId, getDeviceId, getDeviceName, DEFAULTS } = window.CinemaConfig;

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
      this.savedStartSec = 0;
      this.durationSec = 0;
      this.lastSyncedSec = 0;
      this.hasInitialSeeked = false;
      this.hasPlayedOnce = false;

      // Smart pause detection when FB SDK doesn't emit 'paused' reliably
      this.lastPolledPos = -1;
      this.wasAdvancing = false;
      this.stallTicks = 0;
      this.seekLockUntil = 0;

      this.timerRunning = false;
      this.tickInterval = null;
      this.sdkPollInterval = null;
      this.sdkTimeout = null;
      this.lastSyncAt = 0;

      this.handleVisibilityChange = this.handleVisibilityChange.bind(this);
      this.handlePageHide = this.handlePageHide.bind(this);
      this.handleWindowBlur = this.handleWindowBlur.bind(this);
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
      window.addEventListener('pagehide', this.handlePageHide);
      window.addEventListener('blur', this.handleWindowBlur);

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

        setTimeout(() => finish(Boolean(window.FB)), 5000);
      });

      return sdkLoadPromise;
    }

    async loadEpisode(episode, startOverrideSec = null) {
      this.stopAllIntervals();
      this.fbVideo = null;
      this.episode = episode;
      const initialSec =
        startOverrideSec !== null && startOverrideSec !== undefined
          ? Math.max(0, Math.floor(Number(startOverrideSec) || 0))
          : Math.max(0, Math.floor(Number(episode.current_time_sec) || 0));
      this.currentSec = initialSec;
      this.savedStartSec = initialSec;
      this.durationSec = Math.max(0, Math.floor(Number(episode.duration_sec) || 0));
      this.lastSyncedSec = this.currentSec;
      this.hasInitialSeeked = false;
      this.hasPlayedOnce = false;
      this.lastPolledPos = -1;
      this.wasAdvancing = false;
      this.stallTicks = 0;
      this.seekLockUntil = 0;
      this.timerRunning = false;

      this.setMode('connecting');
      this.emitTimeUpdate();
      this.showLoading(true);

      const videoUrl = episode.canonical_url || episode.raw_url;
      const ok = await this.ensureFbSdk();

      if (ok && window.FB) {
        this.renderFbXfbml(videoUrl);
        this.sdkTimeout = setTimeout(() => {
          if (this.mode === 'connecting') {
            this.showLoading(false);
            this.setMode('timer');
          }
        }, 9000);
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
          this.ensureIframeFullscreenAttrs();
          this.showLoading(false);
        });
      } catch (e) {
        this.renderIframeFallback(videoUrl);
        this.showLoading(false);
        this.setMode('timer');
      }
    }

    ensureIframeFullscreenAttrs() {
      const iframe = this.hostEl ? this.hostEl.querySelector('iframe') : null;
      if (!iframe) return;
      iframe.setAttribute('allowfullscreen', 'true');
      iframe.setAttribute('webkitallowfullscreen', 'true');
      iframe.setAttribute('mozallowfullscreen', 'true');
      iframe.setAttribute(
        'allow',
        'autoplay; fullscreen; clipboard-write; encrypted-media; picture-in-picture; web-share'
      );
    }

    renderIframeFallback(videoUrl) {
      const encoded = encodeURIComponent(videoUrl);
      const measuredWidth = Math.max(320, Math.floor(this.hostEl.clientWidth || 720));
      const src = `https://www.facebook.com/plugins/video.php?href=${encoded}&show_text=false&width=${measuredWidth}`;
      this.hostEl.innerHTML = `<iframe src="${src}" allow="autoplay; fullscreen; clipboard-write; encrypted-media; picture-in-picture; web-share" allowfullscreen="true" webkitallowfullscreen="true" mozallowfullscreen="true" scrolling="no"></iframe>`;
    }

    switchToIframeFallback() {
      if (!this.episode) return;
      this.stopAllIntervals();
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

      const performResumeSeek = () => {
        if (this.hasInitialSeeked || this.savedStartSec <= 3 || !this.fbVideo) return;
        this.hasInitialSeeked = true;
        const target = this.savedStartSec;
        try {
          this.fbVideo.seek(target);
          // Retry once after 700ms in case FB HLS player resets to 0 while buffering first chunk
          setTimeout(() => {
            if (!this.fbVideo) return;
            try {
              const cur = this.fbVideo.getCurrentPosition();
              if (typeof cur === 'number' && cur < target - 5) {
                this.fbVideo.seek(target);
              }
            } catch (e) {
              // Ignore retry errors
            }
          }, 700);
          if (this.cb.onAutoSeeked) this.cb.onAutoSeeked(target);
        } catch (e) {
          // Some videos disallow seek before metadata loads
        }
      };

      // Always start continuous SDK polling so scrubbing & playback are always tracked
      this.startSdkPolling();

      this.fbVideo.subscribe('startedPlaying', () => {
        this.hasPlayedOnce = true;
        this.setMode('sdk');
        performResumeSeek();
        if (this.cb.onPlayStateChange) this.cb.onPlayStateChange(true);
      });

      this.fbVideo.subscribe('paused', () => {
        this.readSdkPosition(true);
        if (this.currentSec > 0) {
          this.triggerSync(true, { reason: 'pause' });
        }
        if (this.cb.onPlayStateChange) this.cb.onPlayStateChange(false);
      });

      this.fbVideo.subscribe('finishedPlaying', () => {
        this.readSdkPosition(true);
        this.triggerSync(true, { isCompleted: true, reason: 'finished' });
        if (this.cb.onPlayStateChange) this.cb.onPlayStateChange(false);
        if (this.cb.onFinished) this.cb.onFinished();
      });

      // Do NOT kill SDK mode permanently on transient buffering errors
      this.fbVideo.subscribe('error', () => {
        // Keep polling alive; only switch to timer if SDK never reports a valid position
      });
    }

    readSdkPosition(isPauseEvent = false) {
      if (!this.fbVideo) return null;
      try {
        const dur = this.fbVideo.getDuration();
        if (typeof dur === 'number' && !isNaN(dur) && dur > 0) {
          this.durationSec = Math.floor(dur);
        }

        const pos = this.fbVideo.getCurrentPosition();
        if (typeof pos === 'number' && !isNaN(pos) && pos >= 0) {
          const floorPos = Math.floor(pos);

          // Ignore stale pre-seek positions while FB player is finishing a seek()
          if (Date.now() < this.seekLockUntil) {
            return this.currentSec;
          }

          // Never overwrite a saved progress (> 0) with 0 before user actually plays or seeks
          if (floorPos > 0) {
            this.hasPlayedOnce = true;
            if (this.mode !== 'sdk') {
              this.setMode('sdk');
            }
            this.currentSec = floorPos;

            // Detect user scrubbing forward/backward or pausing even if FB doesn't fire 'paused'
            if (this.lastPolledPos >= 0) {
              const jump = Math.abs(floorPos - this.lastPolledPos);
              if (jump >= 5) {
                // User scrubbed timeline! Save immediately
                this.wasAdvancing = true;
                this.stallTicks = 0;
                this.triggerSync(true, { reason: 'scrub' });
              } else if (floorPos > this.lastPolledPos) {
                this.wasAdvancing = true;
                this.stallTicks = 0;
              } else if (floorPos === this.lastPolledPos && this.wasAdvancing && !isPauseEvent) {
                this.stallTicks += 1;
                if (this.stallTicks === 2) {
                  // Video stopped advancing for 2s -> treat as paused and auto-save!
                  this.wasAdvancing = false;
                  this.triggerSync(true, { reason: 'pause' });
                }
              }
            }
            this.lastPolledPos = floorPos;
          }

          this.emitTimeUpdate();
          return floorPos;
        }
      } catch (e) {
        // Ignore transient SDK read errors
      }
      return null;
    }

    startSdkPolling() {
      if (this.sdkPollInterval) clearInterval(this.sdkPollInterval);
      this.readSdkPosition(false);
      this.sdkPollInterval = setInterval(() => {
        this.readSdkPosition(false);
        if (this.hasPlayedOnce && this.currentSec > 0) {
          this.maybeAutoSync();
        }
      }, 1000);
    }

    captureLivePosition() {
      const live = this.readSdkPosition(false);
      if (typeof live === 'number' && live > 0) {
        return live;
      }
      return this.currentSec;
    }

    toggleSmartTimer() {
      if (this.mode === 'sdk' && this.fbVideo) {
        try {
          this.fbVideo.play();
        } catch (e) {
          // Ignore play error
        }
        return;
      }

      if (this.timerRunning) {
        this.stopManualTimer();
        this.triggerSync(true, { reason: 'pause' });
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

    stopManualTimer() {
      if (this.tickInterval) {
        clearInterval(this.tickInterval);
        this.tickInterval = null;
      }
      this.timerRunning = false;
      if (this.cb.onTimerStateChange) this.cb.onTimerStateChange(false);
    }

    stopAllIntervals() {
      this.stopManualTimer();
      if (this.sdkPollInterval) {
        clearInterval(this.sdkPollInterval);
        this.sdkPollInterval = null;
      }
      if (this.sdkTimeout) {
        clearTimeout(this.sdkTimeout);
        this.sdkTimeout = null;
      }
    }

    adjustTime(deltaSec) {
      const liveBase = this.fbVideo ? this.captureLivePosition() : this.currentSec;
      let target = Math.max(0, liveBase + deltaSec);
      if (this.durationSec > 0) {
        target = Math.min(this.durationSec, target);
      }
      this.setTime(target, true, true);
    }

    setTime(targetSec, shouldSync = true, isManual = false) {
      let cleanSec = Math.max(0, Math.floor(Number(targetSec) || 0));
      if (this.durationSec > 0) {
        cleanSec = Math.min(this.durationSec, cleanSec);
      }
      this.currentSec = cleanSec;
      this.savedStartSec = cleanSec;
      this.hasInitialSeeked = true;
      this.lastPolledPos = cleanSec;
      this.seekLockUntil = Date.now() + 1800;

      if (this.fbVideo) {
        try {
          this.fbVideo.seek(cleanSec);
        } catch (e) {
          // Ignore seek errors
        }
      }
      this.emitTimeUpdate();
      if (shouldSync) {
        this.triggerSync(true, { allowZero: isManual && cleanSec === 0, reason: 'manual' });
      }
    }

    maybeAutoSync() {
      const now = Date.now();
      const delta = Math.abs(this.currentSec - this.lastSyncedSec);
      if (
        now - this.lastSyncAt >= DEFAULTS.SYNC_INTERVAL_MS &&
        delta >= DEFAULTS.MIN_SYNC_DELTA_SEC
      ) {
        this.triggerSync(false, { reason: 'interval' });
      }
    }

    pauseAndPush() {
      if (this.fbVideo) {
        this.readSdkPosition(true);
        try {
          this.fbVideo.pause();
        } catch (e) {
          // Ignore pause errors
        }
      }
      this.stopManualTimer();
      if (this.currentSec > 0) {
        this.triggerSync(true, { reason: 'handoff' });
      }
    }

    triggerSync(force = false, extra = {}) {
      if (!this.episode || !this.cb.onSync) return;
      // Guard: never accidentally overwrite saved progress with 00:00 unless explicitly allowed
      if (this.currentSec === 0 && !extra.allowZero) return;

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
        allow_zero: Boolean(extra.allowZero),
        force: Boolean(force),
        keepalive: Boolean(extra.keepalive),
        reason: extra.reason || 'auto',
        device_id: getDeviceId(),
        device_name: getDeviceName(),
        client_updated_at: new Date().toISOString()
      });
    }

    handleWindowBlur() {
      // On Mobile/Tablet in Smart Timer mode, tapping Play inside FB iframe blurs parent window
      if (!this.episode || this.mode !== 'timer' || this.timerRunning) return;
      setTimeout(() => {
        const active = document.activeElement;
        if (active && active.tagName === 'IFRAME' && this.hostEl && this.hostEl.contains(active)) {
          this.toggleSmartTimer();
          if (this.cb.onAutoTimerStarted) this.cb.onAutoTimerStarted();
        }
      }, 150);
    }

    handleVisibilityChange() {
      if (document.visibilityState === 'hidden' && this.episode) {
        this.readSdkPosition(true);
        this.triggerSync(false, { keepalive: true, minDelta: 2, reason: 'hide' });
      }
    }

    handlePageHide() {
      if (this.episode) {
        this.readSdkPosition(true);
        this.triggerSync(false, { keepalive: true, minDelta: 2, reason: 'pagehide' });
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
      this.readSdkPosition(true);
      this.triggerSync(false, { keepalive: true, minDelta: 2, reason: 'destroy' });
      this.stopAllIntervals();
      this.hostEl.innerHTML = '';
      this.episode = null;
      this.fbVideo = null;
    }
  }

  return {
    create: (callbacks) => new PlayerController(callbacks)
  };
})();
