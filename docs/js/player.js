/**
 * Huan Cinema Sync - Hybrid Video Player (v2.1)
 * Tier 1: Native HTML5 <video> via GAS Direct Stream Extractor (full x0.75-x2.5 speed, exact mobile sync & fullscreen)
 * Tier 2: Facebook JS SDK (auto getCurrentPosition + auto seek + auto-save on Pause)
 * Tier 3: Raw Iframe + Smart Watch Timer fallback (auto-starts on tap)
 */
window.HybridPlayer = (function () {
  const {
    getFbAppId,
    getDeviceId,
    getDeviceName,
    getPlaybackRate,
    setPlaybackRate: savePlaybackRate,
    DEFAULTS
  } = window.CinemaConfig;

  let sdkLoaded = false;
  let sdkLoadPromise = null;
  let activeInstance = null;

  class PlayerController {
    constructor(callbacks) {
      this.cb = callbacks || {};
      this.hostEl = document.getElementById('fbPlayerHost');
      this.loadingEl = document.getElementById('playerLoading');

      this.episode = null;
      this.mode = 'connecting'; // 'native' | 'sdk' | 'timer' | 'connecting'
      this.streamQuality = '';
      this.nativeVideo = null;
      this.fbVideo = null;
      this.audioCtx = null;
      this.gainNode = null;
      this.audioBoost = 1;
      this.docPipWindow = null;
      this.isStealthPopupActive = false;
      this.stealthHooks = null;
      this.loadToken = 0;

      this.currentSec = 0;
      this.savedStartSec = 0;
      this.durationSec = 0;
      this.lastSyncedSec = 0;
      this.playbackRate = getPlaybackRate();
      this.hasInitialSeeked = false;
      this.hasPlayedOnce = false;

      // Smart pause detection for FB SDK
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
              if (msg && msg.type === 'video' && activeInstance && activeInstance.mode !== 'native') {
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

    async fetchDirectStreamWithTimeout(videoUrl, timeoutMs = 4500) {
      if (!window.CinemaAPI || !window.CinemaConfig.getGasUrl()) {
        // Direct .mp4 link works even without GAS
        if (/\.mp4(\?|$)|\.webm(\?|$)/i.test(videoUrl)) {
          return { found: true, hdUrl: videoUrl, sdUrl: videoUrl, quality: 'Direct' };
        }
        return { found: false };
      }
      try {
        const timeoutPromise = new Promise((resolve) =>
          setTimeout(() => resolve({ found: false, timedOut: true }), timeoutMs)
        );
        const apiPromise = window.CinemaAPI.getDirectStream(videoUrl)
          .then((res) => (res && res.data ? res.data : { found: false }))
          .catch(() => ({ found: false }));
        return await Promise.race([apiPromise, timeoutPromise]);
      } catch (e) {
        return { found: false };
      }
    }

    async loadEpisode(episode, startOverrideSec = null) {
      this.stopAllIntervals();
      this.cleanupNativeVideo();
      this.fbVideo = null;
      this.episode = episode;
      this.loadToken += 1;
      const myToken = this.loadToken;

      const initialSec =
        startOverrideSec !== null && startOverrideSec !== undefined
          ? Math.max(0, Math.floor(Number(startOverrideSec) || 0))
          : Math.max(0, Math.floor(Number(episode.current_time_sec) || 0));
      this.currentSec = initialSec;
      this.savedStartSec = initialSec;
      this.durationSec = Math.max(0, Math.floor(Number(episode.duration_sec) || 0));
      this.lastSyncedSec = initialSec;
      this.streamQuality = '';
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

      // Tier 1: Try extracting direct MP4 stream for Native HTML5 <video> (true x1.5/x2 speed!)
      const stream = await this.fetchDirectStreamWithTimeout(videoUrl, 4500);
      if (myToken !== this.loadToken) return;

      if (stream && stream.found && (stream.hdUrl || stream.sdUrl)) {
        this.renderNativeHtml5(stream, videoUrl, myToken);
        return;
      }

      // Tier 2: Fallback to Facebook Embedded Player (SDK + Smart Timer)
      await this.loadFacebookEmbed(videoUrl, myToken);
    }

    async loadFacebookEmbed(videoUrl, myToken) {
      if (myToken !== this.loadToken) return;
      this.cleanupNativeVideo();
      this.fbVideo = null;
      this.streamQuality = '';
      this.setMode('connecting');

      const ok = await this.ensureFbSdk();
      if (myToken !== this.loadToken) return;

      if (ok && window.FB) {
        this.renderFbXfbml(videoUrl);
        this.sdkTimeout = setTimeout(() => {
          if (myToken === this.loadToken && this.mode === 'connecting') {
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

    renderNativeHtml5(stream, originalFbUrl, myToken) {
      this.hostEl.innerHTML = '';
      const sources = [];
      if (stream.hdUrl) sources.push({ url: stream.hdUrl, quality: stream.quality || 'HD' });
      if (stream.sdUrl && stream.sdUrl !== stream.hdUrl) {
        sources.push({ url: stream.sdUrl, quality: 'SD' });
      }
      let sourceIdx = 0;

      const video = document.createElement('video');
      video.className = 'native-video-player';
      video.controls = !this.isStealthPopupActive;
      video.playsInline = true;
      video.setAttribute('playsinline', 'true');
      video.setAttribute('webkit-playsinline', 'true');
      video.setAttribute('referrerpolicy', 'no-referrer');
      video.preload = 'metadata';

      this.nativeVideo = video;
      this.hostEl.appendChild(video);
      if (this.isStealthPopupActive && this.stealthHooks && this.stealthHooks.onVideoReplaced) {
        this.stealthHooks.onVideoReplaced(video);
      }

      const loadSource = (idx) => {
        if (myToken !== this.loadToken) return;
        const srcObj = sources[idx];
        this.streamQuality = srcObj.quality;
        video.src = srcObj.url;
        video.load();
      };

      video.addEventListener('loadedmetadata', () => {
        if (myToken !== this.loadToken) return;
        this.showLoading(false);
        if (video.duration && !isNaN(video.duration) && isFinite(video.duration)) {
          this.durationSec = Math.floor(video.duration);
        }
        video.playbackRate = this.playbackRate;
        this.setMode('native');

        if (!this.hasInitialSeeked && this.savedStartSec > 2) {
          this.hasInitialSeeked = true;
          try {
            video.currentTime = Math.min(this.savedStartSec, Math.max(0, (video.duration || this.savedStartSec) - 2));
            if (this.cb.onAutoSeeked) this.cb.onAutoSeeked(Math.floor(video.currentTime));
          } catch (e) {
            // Ignore seek errors
          }
        }
        if (this.isStealthPopupActive) {
          video.play().catch(() => {});
        }
        this.emitTimeUpdate();
      });

      video.addEventListener('play', () => {
        if (myToken !== this.loadToken) return;
        this.hasPlayedOnce = true;
        video.playbackRate = this.playbackRate;
        if (this.cb.onPlayStateChange) this.cb.onPlayStateChange(true);
      });

      video.addEventListener('timeupdate', () => {
        if (myToken !== this.loadToken) return;
        if (Date.now() < this.seekLockUntil) return;
        const pos = Math.floor(video.currentTime || 0);
        if (pos > 0 || this.hasPlayedOnce) {
          this.currentSec = pos;
          this.emitTimeUpdate();
          this.maybeAutoSync();
        }
      });

      video.addEventListener('pause', () => {
        if (myToken !== this.loadToken) return;
        const pos = Math.floor(video.currentTime || 0);
        if (pos > 0) {
          this.currentSec = pos;
          this.emitTimeUpdate();
          this.triggerSync(true, { reason: 'pause' });
        }
        if (this.cb.onPlayStateChange) this.cb.onPlayStateChange(false);
      });

      video.addEventListener('seeked', () => {
        if (myToken !== this.loadToken) return;
        const pos = Math.floor(video.currentTime || 0);
        this.currentSec = pos;
        this.emitTimeUpdate();
        if (pos > 0) {
          this.triggerSync(true, { reason: 'scrub' });
        }
      });

      video.addEventListener('ended', () => {
        if (myToken !== this.loadToken) return;
        this.currentSec = Math.floor(video.duration || this.currentSec);
        this.emitTimeUpdate();
        this.triggerSync(true, { isCompleted: true, reason: 'finished' });
        if (this.isStealthPopupActive && this.stealthHooks && this.stealthHooks.onAutoNext) {
          const advanced = this.stealthHooks.onAutoNext();
          if (advanced) return;
        }
        if (this.cb.onFinished) this.cb.onFinished();
      });

      video.addEventListener('error', () => {
        if (myToken !== this.loadToken) return;
        sourceIdx += 1;
        if (sourceIdx < sources.length) {
          loadSource(sourceIdx);
        } else {
          // Direct CDN URL rejected or expired -> seamlessly fallback to Facebook Embed!
          this.loadFacebookEmbed(originalFbUrl, myToken);
        }
      });

      loadSource(0);
    }

    cleanupNativeVideo() {
      if (this.audioCtx) {
        try {
          this.audioCtx.close();
        } catch (e) {
          // Ignore AudioContext close errors
        }
        this.audioCtx = null;
        this.gainNode = null;
      }
      this.audioBoost = 1;
      if (this.nativeVideo) {
        try {
          this.nativeVideo.pause();
          this.nativeVideo.removeAttribute('src');
          this.nativeVideo.load();
        } catch (e) {
          // Ignore cleanup errors
        }
        this.nativeVideo = null;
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
      this.loadToken += 1;
      this.stopAllIntervals();
      this.cleanupNativeVideo();
      this.fbVideo = null;
      this.streamQuality = '';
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
          // Ignore seek errors
        }
      };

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

      this.fbVideo.subscribe('error', () => {
        // Keep polling alive
      });
    }

    readSdkPosition(isPauseEvent = false) {
      if (this.mode === 'native' && this.nativeVideo) {
        const pos = Math.floor(this.nativeVideo.currentTime || 0);
        if (pos > 0) this.currentSec = pos;
        return this.currentSec;
      }
      if (!this.fbVideo) return null;
      try {
        const dur = this.fbVideo.getDuration();
        if (typeof dur === 'number' && !isNaN(dur) && dur > 0) {
          this.durationSec = Math.floor(dur);
        }

        const pos = this.fbVideo.getCurrentPosition();
        if (typeof pos === 'number' && !isNaN(pos) && pos >= 0) {
          const floorPos = Math.floor(pos);
          if (Date.now() < this.seekLockUntil) {
            return this.currentSec;
          }

          if (floorPos > 0) {
            this.hasPlayedOnce = true;
            if (this.mode !== 'sdk') {
              this.setMode('sdk');
            }
            this.currentSec = floorPos;

            if (this.lastPolledPos >= 0) {
              const jump = Math.abs(floorPos - this.lastPolledPos);
              if (jump >= 5) {
                this.wasAdvancing = true;
                this.stallTicks = 0;
                this.triggerSync(true, { reason: 'scrub' });
              } else if (floorPos > this.lastPolledPos) {
                this.wasAdvancing = true;
                this.stallTicks = 0;
              } else if (floorPos === this.lastPolledPos && this.wasAdvancing && !isPauseEvent) {
                this.stallTicks += 1;
                if (this.stallTicks === 2) {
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
      if (this.mode === 'native' && this.nativeVideo) {
        return Math.floor(this.nativeVideo.currentTime || this.currentSec);
      }
      const live = this.readSdkPosition(false);
      if (typeof live === 'number' && live > 0) {
        return live;
      }
      return this.currentSec;
    }

    setPlaybackRate(rate) {
      const clean = savePlaybackRate(rate);
      this.playbackRate = clean;
      if (this.mode === 'native' && this.nativeVideo) {
        this.nativeVideo.playbackRate = clean;
        return { appliedToVideo: true, rate: clean, mode: 'native' };
      }
      return { appliedToVideo: false, rate: clean, mode: this.mode };
    }

    startHoldSpeed(tempRate = 2.0) {
      if (this.mode === 'native' && this.nativeVideo) {
        this.nativeVideo.playbackRate = tempRate;
        return true;
      }
      return false;
    }

    endHoldSpeed() {
      if (this.mode === 'native' && this.nativeVideo) {
        this.nativeVideo.playbackRate = this.playbackRate || 1;
      }
    }

    getVolume() {
      if (this.mode === 'native' && this.nativeVideo) {
        return this.nativeVideo.muted ? 0 : this.nativeVideo.volume;
      }
      if (this.fbVideo) {
        try {
          if (this.fbVideo.isMuted && this.fbVideo.isMuted()) return 0;
          const v = this.fbVideo.getVolume ? this.fbVideo.getVolume() : 1;
          return typeof v === 'number' && !isNaN(v) ? v : 1;
        } catch (e) {
          return 1;
        }
      }
      return 1;
    }

    setVolume(level) {
      const clean = Math.min(1, Math.max(0, Number(level)));
      if (this.mode === 'native' && this.nativeVideo) {
        this.nativeVideo.muted = clean === 0;
        this.nativeVideo.volume = clean;
        return true;
      }
      if (this.fbVideo) {
        try {
          if (clean === 0 && this.fbVideo.mute) {
            this.fbVideo.mute();
          } else {
            if (this.fbVideo.unmute) this.fbVideo.unmute();
            if (this.fbVideo.setVolume) this.fbVideo.setVolume(clean);
          }
          return true;
        } catch (e) {
          return false;
        }
      }
      return false;
    }

    togglePlayPause() {
      if (this.mode === 'native' && this.nativeVideo) {
        if (this.nativeVideo.paused) {
          this.nativeVideo.play().catch(() => {});
        } else {
          this.nativeVideo.pause();
        }
      }
    }

    closeDocumentPiP() {
      if (this.docPipWindow && !this.docPipWindow.closed) {
        try {
          this.docPipWindow.close();
        } catch (e) {
          // Ignore close errors
        }
      }
      this.docPipWindow = null;
    }

    async requestPiP(options = {}) {
      const stageEl = document.getElementById('playerStage');
      const watchMainEl = document.getElementById('watchMain');
      const placeholderEl = document.getElementById('pipPlaceholder');
      const isStealth = Boolean(options.stealth);
      const titleText = isStealth ? 'BaoCao_Q4_2026.xlsx - Excel' : (options.title || 'Huan Cinema Sync');
      const excelFaviconHref =
        'data:image/svg+xml,' +
        encodeURIComponent(
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="5" fill="#107c41"/><text x="16" y="23" text-anchor="middle" fill="#fff" font-family="Arial,sans-serif" font-size="20" font-weight="bold">X</text></svg>'
        );

      // Close existing floating/popup window if already open
      if (this.docPipWindow && !this.docPipWindow.closed) {
        this.closeDocumentPiP();
        return { ok: true, active: false, message: 'Đã đưa video về lại tab chính.' };
      }

      // Close existing Video PiP if already open
      if (document.pictureInPictureElement) {
        try {
          await document.exitPictureInPicture();
          return { ok: true, active: false, message: 'Đã thoát Cửa sổ nổi (PiP).' };
        } catch (e) {
          // Continue
        }
      }

      // Tier 1: Native HTML5 Video PiP (when clicking normal PiP on HTML5 video)
      if (
        !isStealth &&
        this.mode === 'native' &&
        this.nativeVideo &&
        document.pictureInPictureEnabled &&
        this.nativeVideo.requestPictureInPicture
      ) {
        try {
          await this.nativeVideo.requestPictureInPicture();
          return { ok: true, active: true, message: '🖼 Đã bật Picture-in-Picture (luôn nổi trên cùng)!' };
        } catch (e) {
          // Fall through
        }
      }

      // Tier 2:
      // - Stealth Mode (isStealth = true): opens a NORMAL Chrome Mini Popup Window (NOT always-on-top! Covered naturally by Excel/Word/Zalo, with Excel green X favicon & .xlsx title!)
      // - Normal PiP Mode (isStealth = false): opens Always-On-Top Chrome Document PiP
      const canUseDocPip = !isStealth && ('documentPictureInPicture' in window);
      if ((isStealth || canUseDocPip) && stageEl && watchMainEl) {
        try {
          this.readSdkPosition(true);
          this.triggerSync(true);

          const STEALTH_PREFS_KEY = 'hcs_stealth_prefs_v1';
          const loadStealthPrefs = () => {
            try {
              const raw = localStorage.getItem(STEALTH_PREFS_KEY);
              if (raw) return JSON.parse(raw);
            } catch (e) {
              // Ignore storage errors
            }
            return null;
          };
          const saveStealthPrefs = (patch) => {
            if (!isStealth) return;
            try {
              const cur = loadStealthPrefs() || {};
              localStorage.setItem(STEALTH_PREFS_KEY, JSON.stringify(Object.assign(cur, patch)));
            } catch (e) {
              // Ignore storage errors
            }
          };

          const savedPrefs = isStealth ? loadStealthPrefs() : null;
          const availW = window.screen.availWidth || 1280;
          const availH = window.screen.availHeight || 720;
          const isNativeMode = this.mode === 'native' && Boolean(this.nativeVideo);
          const pipWidth = isStealth
            ? Math.min(Math.max(260, Number(savedPrefs && savedPrefs.winW) || 410), Math.max(320, availW - 40))
            : 520;
          const pipHeight = isStealth
            ? Math.min(Math.max(180, Number(savedPrefs && savedPrefs.winH) || 275), Math.max(240, availH - 60))
            : 340;
          const videoUrl = this.episode ? (this.episode.canonical_url || this.episode.raw_url) : '';

          if (!isNativeMode && this.fbVideo) {
            try {
              this.fbVideo.pause();
            } catch (e) {
              // Ignore pause errors
            }
          }

          let pipWin = null;
          if (isStealth) {
            // Normal Chrome mini popup (NOT pinned on top — behaves like any normal Windows app window!)
            const defaultLeft = Math.max(40, availW - pipWidth - 36);
            const defaultTop = Math.max(40, availH - pipHeight - 60);
            const savedX = savedPrefs && typeof savedPrefs.winX === 'number' ? savedPrefs.winX : defaultLeft;
            const savedY = savedPrefs && typeof savedPrefs.winY === 'number' ? savedPrefs.winY : defaultTop;
            const left = Math.min(Math.max(0, Math.round(savedX)), Math.max(0, availW - pipWidth));
            const top = Math.min(Math.max(0, Math.round(savedY)), Math.max(0, availH - pipHeight));
            if (!isNativeMode) {
              const basePath = window.location.pathname.endsWith('/')
                ? window.location.pathname
                : window.location.pathname.endsWith('.html')
                  ? window.location.pathname.replace(/[^/]+$/, '')
                  : window.location.pathname + '/';
              const pipUrl = new URL(basePath + 'pip.html', window.location.origin);
              pipUrl.searchParams.set('href', videoUrl);
              pipUrl.searchParams.set('t', String(Math.floor(this.currentSec || 0)));
              pipUrl.searchParams.set('appId', getFbAppId() || '');
              pipUrl.searchParams.set('epId', this.episode ? this.episode.episode_id : '');
              pipUrl.searchParams.set('title', titleText);
              pipUrl.searchParams.set('stealth', '1');
              pipUrl.searchParams.set('standalone', '1');

              pipWin = window.open(
                pipUrl.toString(),
                'hcs_stealth_mini',
                `popup=yes,width=${pipWidth},height=${pipHeight},left=${left},top=${top},resizable=yes`
              );
              if (!pipWin) {
                return { ok: false, active: false, message: 'Trình duyệt đang chặn cửa sổ popup — hãy bấm "Cho phép popup" ở góc phải thanh địa chỉ!' };
              }
              this.docPipWindow = pipWin;
              stageEl.classList.add('hidden');
              if (placeholderEl) placeholderEl.classList.remove('hidden');
              if (options.onToggle) options.onToggle(true, true);

              const onPopupMsg = (ev) => {
                if (ev.origin !== window.location.origin || !ev.data) return;
                if (ev.data.type === 'hcs_pip_close') {
                  this.closeDocumentPiP();
                } else if (ev.data.type === 'hcs_pip_sync' && ev.data.currentSec > 0) {
                  this.currentSec = Math.floor(ev.data.currentSec);
                  this.emitTimeUpdate();
                  this.triggerSync(Boolean(ev.data.force), { reason: ev.data.reason || 'pip' });
                } else if (ev.data.type === 'hcs_pip_step_ep' && options.onStepEpisode) {
                  const stepRes = options.onStepEpisode(Number(ev.data.delta) || 1, { popupManaged: true });
                  if (stepRes && stepRes.ok && stepRes.episode && this.docPipWindow && !this.docPipWindow.closed) {
                    const nextUrl = new URL(basePath + 'pip.html', window.location.origin);
                    nextUrl.searchParams.set('href', stepRes.episode.canonical_url || stepRes.episode.raw_url || '');
                    nextUrl.searchParams.set('t', String(Math.floor(stepRes.episode.current_time_sec || 0)));
                    nextUrl.searchParams.set('appId', getFbAppId() || '');
                    nextUrl.searchParams.set('epId', stepRes.episode.episode_id || '');
                    nextUrl.searchParams.set('title', titleText);
                    nextUrl.searchParams.set('stealth', '1');
                    nextUrl.searchParams.set('standalone', '1');
                    this.docPipWindow.location.href = nextUrl.toString();
                  }
                }
              };
              window.addEventListener('message', onPopupMsg);

              const closePoll = setInterval(() => {
                if (!this.docPipWindow || this.docPipWindow.closed) {
                  clearInterval(closePoll);
                  window.removeEventListener('message', onPopupMsg);
                  if (placeholderEl) placeholderEl.classList.add('hidden');
                  stageEl.classList.remove('hidden');
                  this.docPipWindow = null;
                  if (options.onToggle) options.onToggle(false, false);
                }
              }, 500);

              return {
                ok: true,
                active: true,
                message: '🥷 Đã mở Cửa sổ Mini Ẩn mình (bị app khác đè lên tự nhiên, tiêu đề & icon Excel)!'
              };
            }

            pipWin = window.open(
              '',
              'hcs_stealth_mini',
              `popup=yes,width=${pipWidth},height=${pipHeight},left=${left},top=${top},resizable=yes`
            );
            if (!pipWin) {
              return { ok: false, active: false, message: 'Trình duyệt đang chặn cửa sổ popup — hãy bấm "Cho phép popup" ở góc phải thanh địa chỉ!' };
            }
            pipWin.document.open();
            pipWin.document.write('<!DOCTYPE html><html lang="vi"><head><meta charset="UTF-8"><title></title></head><body></body></html>');
            pipWin.document.close();
          } else {
            pipWin = await window.documentPictureInPicture.requestWindow({
              width: pipWidth,
              height: pipHeight
            });
          }
          this.docPipWindow = pipWin;

          // Set authentic Excel green "X" favicon for the popup window & Windows Taskbar!
          const favLink = pipWin.document.createElement('link');
          favLink.rel = 'icon';
          favLink.type = 'image/svg+xml';
          favLink.href = excelFaviconHref;
          pipWin.document.head.appendChild(favLink);

          // For Facebook Embed mode: host our same-origin HTTPS page (./pip.html) inside Document PiP!
          // This gives Facebook JS SDK a genuine https://huanho89.github.io origin (avoiding Chrome's about:blank iframe block!)
          if (!isNativeMode) {
            const style = pipWin.document.createElement('style');
            style.textContent = 'html,body{margin:0;padding:0;width:100%;height:100%;background:#0b0c0e;overflow:hidden;}iframe{display:block;width:100%;height:100%;border:none;}';
            pipWin.document.head.appendChild(style);
            pipWin.document.title = titleText;

            const basePath = window.location.pathname.endsWith('/')
              ? window.location.pathname
              : window.location.pathname.endsWith('.html')
                ? window.location.pathname.replace(/[^/]+$/, '')
                : window.location.pathname + '/';
            const pipUrl = new URL(basePath + 'pip.html', window.location.origin);
            pipUrl.searchParams.set('href', videoUrl);
            pipUrl.searchParams.set('t', String(Math.floor(this.currentSec || 0)));
            pipUrl.searchParams.set('appId', getFbAppId() || '');
            pipUrl.searchParams.set('epId', this.episode ? this.episode.episode_id : '');
            pipUrl.searchParams.set('title', titleText);
            pipUrl.searchParams.set('stealth', isStealth ? '1' : '0');

            const hostFrame = pipWin.document.createElement('iframe');
            hostFrame.src = pipUrl.toString();
            hostFrame.setAttribute('allow', 'autoplay; fullscreen; clipboard-write; encrypted-media; picture-in-picture; web-share');
            hostFrame.setAttribute('allowfullscreen', 'true');
            pipWin.document.body.appendChild(hostFrame);

            stageEl.classList.add('hidden');
            if (placeholderEl) placeholderEl.classList.remove('hidden');
            if (options.onToggle) options.onToggle(true, isStealth);

            const onPipMsg = (ev) => {
              if (ev.origin !== window.location.origin || !ev.data) return;
              if (ev.data.type === 'hcs_pip_close') {
                this.closeDocumentPiP();
              } else if (ev.data.type === 'hcs_pip_sync' && ev.data.currentSec > 0) {
                this.currentSec = Math.floor(ev.data.currentSec);
                this.emitTimeUpdate();
                this.triggerSync(Boolean(ev.data.force), { reason: ev.data.reason || 'pip' });
              }
            };
            pipWin.addEventListener('message', onPipMsg);
            window.addEventListener('message', onPipMsg);

            pipWin.addEventListener('pagehide', () => {
              window.removeEventListener('message', onPipMsg);
              if (placeholderEl) placeholderEl.classList.add('hidden');
              stageEl.classList.remove('hidden');
              this.docPipWindow = null;
              if (options.onToggle) options.onToggle(false, false);
            });

            return {
              ok: true,
              active: true,
              message: isStealth
                ? '🥷 Đã bật PiP Ẩn mình (tự nhảy đúng mốc, bấm Esc ngụy trang & tắt tiếng ngay!)'
                : '🖼 Đã mở cửa sổ nổi Chrome (PiP) — Có sẵn nút 📊 Ẩn (Esc), 👻 Độ mờ, ❐ Cửa sổ rời!'
            };
          }

          // Native HTML5 <video> path: move #playerStage directly (zero reload!)
          const wasNativePlaying = this.nativeVideo && !this.nativeVideo.paused;
          const savedNativeTime = this.nativeVideo ? this.nativeVideo.currentTime : this.currentSec;
          const savedNativeRate = this.nativeVideo ? this.nativeVideo.playbackRate : this.playbackRate;

          const style = pipWin.document.createElement('style');
          style.textContent = `
            * { box-sizing: border-box; }
            html, body {
              margin: 0; padding: 0; width: 100%; height: 100%;
              background: #0b0c0e; color: #f4f1ea;
              font-family: 'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif;
              display: flex; flex-direction: column; overflow: hidden;
              user-select: none;
            }
            .pip-stage-wrap {
              position: relative; flex: 1; width: 100%; min-height: 0;
              background: #000; overflow: hidden;
            }
            .player-stage {
              position: relative; width: 100%; height: 100%;
              background: #000; overflow: hidden;
              transition: opacity 0.2s ease, filter 0.2s ease;
            }
            .fb-player-host {
              position: relative; width: 100%; height: 100%; display: block;
            }
            .brightness-overlay, .gesture-zone, .fs-toolbar, .player-overlay, .touch-lock-overlay,
            .speed-hold-badge, .gesture-hud, .seek-burst-badge, .scrub-hud {
              display: none !important;
            }
            video, .native-video-player {
              display: block !important; width: 100% !important; height: 100% !important;
              object-fit: contain; background: #000;
            }
            .hidden { display: none !important; }
            .pip-boss-mask {
              position: absolute; inset: 0; z-index: 40;
              background: #ffffff; color: #111827;
              display: flex; flex-direction: column; overflow: hidden; cursor: pointer;
            }
            ${window.BossDisguise ? window.BossDisguise.STYLE_CSS : ''}
            /* Authentic Excel Sheet Tabs & Status Bar */
            .pip-bar {
              height: 26px; padding: 0 5px;
              background: #f3f3f3; border-top: 1px solid #d1d5db;
              display: flex; align-items: center; justify-content: space-between; gap: 4px;
              color: #4b5563; font-size: 11px; flex-shrink: 0;
            }
            .pip-bar-group { display: flex; align-items: center; gap: 1px; height: 100%; min-width: 0; overflow: hidden; }
            .pip-nav-arrow {
              background: transparent; border: none; color: #6b7280;
              width: 18px; height: 100%; padding: 0; font-size: 9px;
              cursor: pointer; display: inline-grid; place-items: center; flex-shrink: 0;
            }
            .pip-nav-arrow:hover { background: #e5e7eb; color: #111827; }
            .pip-btn {
              background: transparent; color: #4b5563; border: none;
              border-top: 2px solid transparent;
              height: 100%; padding: 0 7px; font-size: 10.5px; font-weight: 500;
              cursor: pointer; white-space: nowrap; flex-shrink: 0;
            }
            .pip-btn:hover { background: #e5e7eb; color: #111827; }
            .pip-btn.active {
              background: #ffffff; color: #107c41; font-weight: 700;
              border-top: 2px solid #107c41;
              border-left: 1px solid #d1d5db; border-right: 1px solid #d1d5db;
            }
            .pip-btn.mode-cover {
              background: #ffffff; color: #0078d4; font-weight: 700;
              border-top: 2px solid #0078d4;
              border-left: 1px solid #d1d5db; border-right: 1px solid #d1d5db;
            }
            .pip-status-right {
              display: flex; align-items: center; gap: 5px; font-size: 10.5px; color: #4b5563; flex-shrink: 0;
            }
            .pip-status-msg {
              max-width: 104px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
              font-size: 10px; color: #4b5563;
            }
            .pip-zoom-btn {
              background: transparent; border: none; color: #374151;
              font-size: 10.5px; font-family: Consolas, monospace; cursor: pointer;
              padding: 2px 4px; border-radius: 3px;
            }
            .pip-zoom-btn:hover { background: #e5e7eb; }
            .pip-zoom-btn.active { color: #107c41; font-weight: 700; }
            /* Ultra-thin Excel-green hairline progress bar (Zero-Chrome Stealth) */
            .pip-progress-hit {
              position: absolute; left: 0; right: 0; bottom: 0; height: 8px; z-index: 25;
              display: flex; align-items: flex-end; cursor: pointer; background: transparent;
            }
            .pip-progress-track {
              width: 100%; height: 2px; background: rgba(255, 255, 255, 0.14);
              transition: height 0.12s ease;
            }
            .pip-progress-hit:hover .pip-progress-track { height: 4px; }
            .pip-progress-fill {
              width: 0%; height: 100%; background: #107c41; transition: width 0.2s linear;
            }
          `;
          pipWin.document.head.appendChild(style);
          pipWin.document.title = titleText;

          const wrap = pipWin.document.createElement('div');
          wrap.className = 'pip-stage-wrap';
          wrap.appendChild(stageEl);

          const progressHit = pipWin.document.createElement('div');
          progressHit.className = isStealth ? 'pip-progress-hit' : 'pip-progress-hit hidden';
          progressHit.title = 'Click để tua nhanh';
          progressHit.innerHTML = '<div class="pip-progress-track"><div class="pip-progress-fill"></div></div>';
          wrap.appendChild(progressHit);
          const progressFill = progressHit.querySelector('.pip-progress-fill');

          const bossMask = pipWin.document.createElement('div');
          bossMask.className = 'pip-boss-mask hidden';
          wrap.appendChild(bossMask);
          pipWin.document.body.appendChild(wrap);

          // Chrome auto-pauses HTML5 <video> when moving across documents -> resume AFTER attached to pipWin.document.body!
          if (this.nativeVideo) {
            if (isStealth) {
              this.nativeVideo.controls = false;
            }
            this.nativeVideo.playbackRate = savedNativeRate || 1;
            if (savedNativeTime > 0 && Math.abs((this.nativeVideo.currentTime || 0) - savedNativeTime) > 2) {
              try { this.nativeVideo.currentTime = savedNativeTime; } catch (e) {}
            }
            if (wasNativePlaying) {
              this.nativeVideo.play().catch(() => {});
            }
          }

          const bar = pipWin.document.createElement('div');
          bar.className = 'pip-bar';
          bar.innerHTML = `
            <div class="pip-bar-group">
              <button type="button" class="pip-nav-arrow" data-pip-act="prev-ep" title="Tập trước (Phím P)">◀</button>
              <button type="button" class="pip-nav-arrow" data-pip-act="next-ep" title="Tập tiếp theo (Phím N)">▶</button>
              <button type="button" class="pip-btn" data-pip-act="boss" title="Ngụy trang Excel/Word/Outlook/Notes ngay (Phím Esc)">Tổng hợp</button>
              <button type="button" class="pip-btn" data-pip-act="autofade" title="Tự mờ khi rê chuột ra ngoài">Chi tiết</button>
              <button type="button" class="pip-btn" data-pip-act="gray" title="Chế độ đen trắng (B&W)">Data_Q4</button>
              <button type="button" class="pip-btn" data-pip-act="autoblur" title="Tự ngụy trang khi chuyển app khác (Alt+Tab): Dừng+Che / Chỉ che (giữ tiếng) / Tắt">Log</button>
            </div>
            <div class="pip-status-right">
              <span class="pip-status-msg" data-pip-status>Ready</span>
              <button type="button" class="pip-zoom-btn" data-pip-act="opacity" title="Chỉnh độ mờ video (Click hoặc giữ Shift + cuộn chuột)">100%</button>
              <button type="button" class="pip-zoom-btn" data-pip-act="return" title="Đưa video về tab chính">⊞</button>
            </div>
          `;
          pipWin.document.body.appendChild(bar);

          const opacityLevels = [1, 0.72, 0.42, 0.22];
          const initOpacityIdx =
            isStealth && savedPrefs && Number.isInteger(savedPrefs.opacityIdx) && savedPrefs.opacityIdx >= 0 && savedPrefs.opacityIdx < opacityLevels.length
              ? savedPrefs.opacityIdx
              : (isStealth ? 1 : 0);
          const initCustomOpacity =
            isStealth && savedPrefs && typeof savedPrefs.customOpacity === 'number' && savedPrefs.customOpacity >= 0.15 && savedPrefs.customOpacity <= 1
              ? savedPrefs.customOpacity
              : null;
          const initAutoFade =
            isStealth && savedPrefs && typeof savedPrefs.autoFade === 'boolean'
              ? savedPrefs.autoFade
              : isStealth;
          const initGrayscale =
            isStealth && savedPrefs && typeof savedPrefs.grayscale === 'boolean'
              ? savedPrefs.grayscale
              : isStealth;
          const validBlurModes = ['pause', 'cover', 'off'];
          const initAutoBlur =
            isStealth && savedPrefs && validBlurModes.includes(savedPrefs.autoBlurMode)
              ? savedPrefs.autoBlurMode
              : (isStealth ? 'pause' : 'off');

          const stealthState = {
            opacityIdx: initOpacityIdx,
            customOpacity: initCustomOpacity,
            autoFade: initAutoFade,
            grayscale: initGrayscale,
            autoBlurMode: initAutoBlur,
            bossActive: false,
            mouseInside: true
          };
          const btnBoss = bar.querySelector('[data-pip-act="boss"]');
          const btnOpacity = bar.querySelector('[data-pip-act="opacity"]');
          const btnAutoFade = bar.querySelector('[data-pip-act="autofade"]');
          const btnGray = bar.querySelector('[data-pip-act="gray"]');
          const btnAutoBlur = bar.querySelector('[data-pip-act="autoblur"]');
          const statusMsgEl = bar.querySelector('[data-pip-status]');

          let statusResetTimer = null;
          const flashStatus = (msg, durationMs = 1500) => {
            if (!statusMsgEl) return;
            statusMsgEl.textContent = msg;
            clearTimeout(statusResetTimer);
            statusResetTimer = setTimeout(() => {
              if (statusMsgEl) statusMsgEl.textContent = 'Ready';
            }, durationMs);
          };

          const formatMiniTime = (sec) => {
            const s = Math.max(0, Math.floor(sec || 0));
            const h = Math.floor(s / 3600);
            const m = Math.floor((s % 3600) / 60);
            const r = s % 60;
            const pad = (n) => String(n).padStart(2, '0');
            return h > 0 ? `${h}:${pad(m)}:${pad(r)}` : `${pad(m)}:${pad(r)}`;
          };

          const persistStealthToggles = () => {
            saveStealthPrefs({
              opacityIdx: stealthState.opacityIdx,
              customOpacity: stealthState.customOpacity,
              autoFade: stealthState.autoFade,
              grayscale: stealthState.grayscale,
              autoBlurMode: stealthState.autoBlurMode
            });
          };

          const persistWindowBounds = () => {
            if (!isStealth || !pipWin || pipWin.closed) return;
            const w = Math.round(pipWin.innerWidth || 0);
            const h = Math.round(pipWin.innerHeight || 0);
            if (w >= 240 && h >= 160) {
              saveStealthPrefs({
                winW: w,
                winH: h,
                winX: Math.round(pipWin.screenX || 0),
                winY: Math.round(pipWin.screenY || 0)
              });
            }
          };

          const applyStealthVisuals = () => {
            const baseOpacity =
              typeof stealthState.customOpacity === 'number'
                ? stealthState.customOpacity
                : opacityLevels[stealthState.opacityIdx];
            const effOp = stealthState.autoFade && !stealthState.mouseInside ? Math.min(baseOpacity, 0.25) : baseOpacity;
            const effGray = stealthState.grayscale || (stealthState.autoFade && !stealthState.mouseInside);
            stageEl.style.opacity = String(effOp);
            stageEl.style.filter = effGray ? 'grayscale(100%) contrast(0.9)' : '';
            btnOpacity.textContent = `${Math.round(baseOpacity * 100)}%`;
            btnOpacity.classList.toggle('active', baseOpacity < 0.99);
            btnAutoFade.classList.toggle('active', stealthState.autoFade);
            btnGray.classList.toggle('active', stealthState.grayscale);
            btnBoss.classList.toggle('active', stealthState.bossActive);
            btnAutoBlur.classList.toggle('active', stealthState.autoBlurMode === 'pause');
            btnAutoBlur.classList.toggle('mode-cover', stealthState.autoBlurMode === 'cover');
            btnAutoBlur.title =
              stealthState.autoBlurMode === 'pause'
                ? 'Chuyển app (Alt+Tab): Đang bật Che + Tạm dừng — Bấm để đổi'
                : stealthState.autoBlurMode === 'cover'
                  ? 'Chuyển app (Alt+Tab): Đang bật Chỉ che hình (giữ tiếng tai nghe) — Bấm để đổi'
                  : 'Chuyển app (Alt+Tab): Đang tắt tự ngụy trang — Bấm để bật';
          };

          let isRestoring = false;
          const stealthReadyAt = Date.now() + 900;
          let suppressAutoBossUntil = 0;
          let boundVideoEl = null;

          const updateProgressHairline = () => {
            if (!isStealth || !this.nativeVideo || !progressFill) return;
            const dur = this.nativeVideo.duration || 0;
            const cur = this.nativeVideo.currentTime || 0;
            const pct = dur > 0 ? Math.min(100, Math.max(0, (cur / dur) * 100)) : 0;
            progressFill.style.width = `${pct.toFixed(2)}%`;
          };

          const setPipBossMode = (active, opts = {}) => {
            if (stealthState.bossActive === active) return;
            stealthState.bossActive = active;
            if (active) {
              if (window.BossDisguise) {
                const sheet = window.BossDisguise.generateRandom({ compact: true });
                bossMask.innerHTML = sheet.html;
                pipWin.document.title = sheet.title;
                if (sheet.favicon) favLink.href = sheet.favicon;
              } else {
                pipWin.document.title = 'Q4_KPI_Monitor.xlsx - Excel';
              }
              if (!opts.skipPause) {
                this.pauseAndPush();
              }
            } else {
              pipWin.document.title = titleText;
              favLink.href = excelFaviconHref;
              suppressAutoBossUntil = Date.now() + 450;
              if (opts.autoResume && this.nativeVideo && this.nativeVideo.paused && !this.nativeVideo.ended) {
                this.nativeVideo.play().catch(() => {});
              }
            }
            bossMask.classList.toggle('hidden', !stealthState.bossActive);
            applyStealthVisuals();
          };

          const togglePipBossMode = () => {
            setPipBossMode(!stealthState.bossActive, { autoResume: true });
          };

          const onStealthVideoPause = () => {
            if (!isStealth || isRestoring || stealthState.bossActive) return;
            if (Date.now() < stealthReadyAt || Date.now() < suppressAutoBossUntil) return;
            if (this.nativeVideo && this.nativeVideo.seeking) return;
            setPipBossMode(true, { skipPause: true });
          };

          const onStealthVideoClick = (ev) => {
            if (!isStealth || isRestoring || stealthState.bossActive) return;
            if (ev.target && ev.target.closest && ev.target.closest('.pip-progress-hit')) return;
            ev.preventDefault();
            if (this.nativeVideo) {
              if (this.nativeVideo.paused) {
                this.nativeVideo.play().catch(() => {});
              } else {
                this.nativeVideo.pause();
              }
            }
          };

          const bindStealthVideo = (vid) => {
            if (boundVideoEl && boundVideoEl !== vid) {
              boundVideoEl.removeEventListener('pause', onStealthVideoPause);
              boundVideoEl.removeEventListener('click', onStealthVideoClick);
              boundVideoEl.removeEventListener('timeupdate', updateProgressHairline);
            }
            boundVideoEl = vid || null;
            if (!isStealth || !boundVideoEl) return;
            boundVideoEl.controls = false;
            boundVideoEl.addEventListener('pause', onStealthVideoPause);
            boundVideoEl.addEventListener('click', onStealthVideoClick);
            boundVideoEl.addEventListener('timeupdate', updateProgressHairline);
            updateProgressHairline();
          };

          const triggerStepEpisode = (delta, isAutoNext = false) => {
            if (!options.onStepEpisode) return false;
            suppressAutoBossUntil = Date.now() + 2600;
            const stepRes = options.onStepEpisode(delta, { autoPlayInStealth: true, isAutoNext });
            if (stepRes && stepRes.ok) {
              if (stealthState.bossActive && !isAutoNext) {
                setPipBossMode(false, { autoResume: false });
              }
              flashStatus(stepRes.label ? `${stepRes.label}...` : 'Đang chuyển tập...', 2200);
              return true;
            }
            if (!isAutoNext) {
              flashStatus(delta > 0 ? 'Đã tập cuối' : 'Đang tập đầu', 1500);
            }
            return false;
          };

          this.isStealthPopupActive = isStealth;
          this.stealthHooks = isStealth
            ? {
                onVideoReplaced: (newVid) => {
                  suppressAutoBossUntil = Date.now() + 1400;
                  bindStealthVideo(newVid);
                },
                onAutoNext: () => triggerStepEpisode(1, true)
              }
            : null;

          if (isStealth && this.nativeVideo) {
            bindStealthVideo(this.nativeVideo);
          }

          // Click on 2px Excel-green progress hairline to seek cleanly
          progressHit.addEventListener('click', (ev) => {
            ev.stopPropagation();
            if (!this.nativeVideo || !this.nativeVideo.duration) return;
            const rect = progressHit.getBoundingClientRect();
            const ratio = Math.min(1, Math.max(0, (ev.clientX - rect.left) / Math.max(1, rect.width)));
            const targetSec = ratio * this.nativeVideo.duration;
            this.seekLockUntil = Date.now() + 1200;
            try {
              this.nativeVideo.currentTime = targetSec;
              this.currentSec = Math.floor(targetSec);
              this.emitTimeUpdate();
              updateProgressHairline();
              flashStatus(formatMiniTime(targetSec), 1200);
            } catch (e) {}
          });

          // Wheel on video: Volume ±6%, or Shift + Wheel: smooth Opacity adjustment!
          wrap.addEventListener(
            'wheel',
            (ev) => {
              if (!isStealth || stealthState.bossActive) return;
              ev.preventDefault();
              const stepDir = ev.deltaY < 0 ? 1 : -1;
              if (ev.shiftKey) {
                const curOp =
                  typeof stealthState.customOpacity === 'number'
                    ? stealthState.customOpacity
                    : opacityLevels[stealthState.opacityIdx];
                const nextOp = Math.min(1, Math.max(0.15, Math.round((curOp + stepDir * 0.08) * 100) / 100));
                stealthState.customOpacity = nextOp;
                applyStealthVisuals();
                persistStealthToggles();
                flashStatus(`Op ${Math.round(nextOp * 100)}%`, 1200);
              } else if (this.nativeVideo) {
                const nextVol = Math.min(1, Math.max(0, Math.round((this.nativeVideo.volume + stepDir * 0.06) * 100) / 100));
                this.nativeVideo.muted = false;
                this.nativeVideo.volume = nextVol;
                flashStatus(`Vol ${Math.round(nextVol * 100)}%`, 1200);
              }
            },
            { passive: false }
          );

          btnBoss.addEventListener('click', togglePipBossMode);
          bossMask.addEventListener('click', togglePipBossMode);
          bar.querySelector('[data-pip-act="prev-ep"]').addEventListener('click', () => triggerStepEpisode(-1, false));
          bar.querySelector('[data-pip-act="next-ep"]').addEventListener('click', () => triggerStepEpisode(1, false));
          btnOpacity.addEventListener('click', () => {
            stealthState.customOpacity = null;
            stealthState.opacityIdx = (stealthState.opacityIdx + 1) % opacityLevels.length;
            applyStealthVisuals();
            persistStealthToggles();
          });
          btnAutoFade.addEventListener('click', () => {
            stealthState.autoFade = !stealthState.autoFade;
            applyStealthVisuals();
            persistStealthToggles();
            flashStatus(stealthState.autoFade ? 'Tự mờ: Bật' : 'Tự mờ: Tắt', 1300);
          });
          btnGray.addEventListener('click', () => {
            stealthState.grayscale = !stealthState.grayscale;
            applyStealthVisuals();
            persistStealthToggles();
            flashStatus(stealthState.grayscale ? 'B&W: Bật' : 'B&W: Tắt', 1300);
          });
          btnAutoBlur.addEventListener('click', () => {
            const order = ['pause', 'cover', 'off'];
            const nextIdx = (order.indexOf(stealthState.autoBlurMode) + 1) % order.length;
            stealthState.autoBlurMode = order[nextIdx];
            applyStealthVisuals();
            persistStealthToggles();
            flashStatus(
              stealthState.autoBlurMode === 'pause'
                ? 'Blur: Che+Dừng'
                : stealthState.autoBlurMode === 'cover'
                  ? 'Blur: Giữ tiếng'
                  : 'Blur: Tắt',
              1700
            );
          });
          bar.querySelector('[data-pip-act="return"]').addEventListener('click', () => pipWin.close());
          pipWin.document.addEventListener('mouseenter', () => { stealthState.mouseInside = true; applyStealthVisuals(); });
          pipWin.document.addEventListener('mouseleave', () => { stealthState.mouseInside = false; applyStealthVisuals(); });

          // Auto-Boss on Blur (Alt+Tab / clicking Excel, Zalo, Teams...)
          if (isStealth) {
            pipWin.addEventListener('blur', () => {
              if (isRestoring || stealthState.bossActive) return;
              if (Date.now() < stealthReadyAt || Date.now() < suppressAutoBossUntil) return;
              if (stealthState.autoBlurMode === 'pause') {
                setPipBossMode(true, { skipPause: false });
              } else if (stealthState.autoBlurMode === 'cover') {
                setPipBossMode(true, { skipPause: true });
              }
            });
          }

          // Stealth Keyboard Shortcuts (zero browser HUD!)
          const speedSteps = [0.75, 1, 1.25, 1.5, 1.75, 2, 2.5];
          pipWin.document.addEventListener('keydown', (ev) => {
            if (ev.key === 'Escape' || ev.key === 'x' || ev.key === 'X') {
              ev.preventDefault();
              togglePipBossMode();
            } else if (ev.key === ' ' || ev.code === 'Space' || ev.key === 'k' || ev.key === 'K') {
              ev.preventDefault();
              if (stealthState.bossActive) {
                setPipBossMode(false, { autoResume: true });
              } else if (this.nativeVideo) {
                if (this.nativeVideo.paused) this.nativeVideo.play().catch(() => {});
                else this.nativeVideo.pause();
              }
            } else if (ev.key === 'ArrowLeft' && this.nativeVideo && !stealthState.bossActive) {
              ev.preventDefault();
              const t = Math.max(0, (this.nativeVideo.currentTime || 0) - 10);
              this.nativeVideo.currentTime = t;
              updateProgressHairline();
              flashStatus(`-10s ${formatMiniTime(t)}`, 1200);
            } else if (ev.key === 'ArrowRight' && this.nativeVideo && !stealthState.bossActive) {
              ev.preventDefault();
              const dur = this.nativeVideo.duration || 999999;
              const t = Math.min(dur, (this.nativeVideo.currentTime || 0) + 10);
              this.nativeVideo.currentTime = t;
              updateProgressHairline();
              flashStatus(`+10s ${formatMiniTime(t)}`, 1200);
            } else if (ev.key === 'ArrowUp' && this.nativeVideo) {
              ev.preventDefault();
              this.nativeVideo.muted = false;
              this.nativeVideo.volume = Math.min(1, Math.round((this.nativeVideo.volume + 0.1) * 100) / 100);
              flashStatus(`Vol ${Math.round(this.nativeVideo.volume * 100)}%`, 1200);
            } else if (ev.key === 'ArrowDown' && this.nativeVideo) {
              ev.preventDefault();
              this.nativeVideo.volume = Math.max(0, Math.round((this.nativeVideo.volume - 0.1) * 100) / 100);
              flashStatus(`Vol ${Math.round(this.nativeVideo.volume * 100)}%`, 1200);
            } else if ((ev.key === '[' || ev.key === ']') && this.nativeVideo) {
              ev.preventDefault();
              const curIdx = speedSteps.indexOf(this.playbackRate);
              const baseIdx = curIdx >= 0 ? curIdx : 1;
              const nextIdx = Math.min(speedSteps.length - 1, Math.max(0, baseIdx + (ev.key === ']' ? 1 : -1)));
              const nextRate = speedSteps[nextIdx];
              this.setPlaybackRate(nextRate);
              flashStatus(`Speed ${nextRate}x`, 1200);
            } else if ((ev.key === 'm' || ev.key === 'M') && this.nativeVideo) {
              ev.preventDefault();
              this.nativeVideo.muted = !this.nativeVideo.muted;
              flashStatus(this.nativeVideo.muted ? 'Muted' : `Vol ${Math.round(this.nativeVideo.volume * 100)}%`, 1200);
            } else if (ev.key === 'n' || ev.key === 'N') {
              ev.preventDefault();
              triggerStepEpisode(1, false);
            } else if (ev.key === 'p' || ev.key === 'P') {
              ev.preventDefault();
              triggerStepEpisode(-1, false);
            }
          });

          let resizeSaveTimer = null;
          if (isStealth) {
            pipWin.addEventListener('resize', () => {
              clearTimeout(resizeSaveTimer);
              resizeSaveTimer = setTimeout(persistWindowBounds, 250);
            });
          }
          applyStealthVisuals();

          if (placeholderEl) placeholderEl.classList.remove('hidden');
          if (options.onToggle) options.onToggle(true, isStealth);

          const restoreFromPip = () => {
            if (!this.docPipWindow || isRestoring) return;
            isRestoring = true;
            this.isStealthPopupActive = false;
            this.stealthHooks = null;
            clearTimeout(resizeSaveTimer);
            clearTimeout(statusResetTimer);
            persistWindowBounds();
            if (boundVideoEl) {
              boundVideoEl.removeEventListener('pause', onStealthVideoPause);
              boundVideoEl.removeEventListener('click', onStealthVideoClick);
              boundVideoEl.removeEventListener('timeupdate', updateProgressHairline);
              boundVideoEl.controls = true;
              boundVideoEl = null;
            }
            if (this.nativeVideo) {
              this.nativeVideo.controls = true;
            }
            const shouldResumeBack = this.nativeVideo && !this.nativeVideo.paused;
            stageEl.style.opacity = '';
            stageEl.style.filter = '';
            if (placeholderEl) {
              placeholderEl.classList.add('hidden');
              placeholderEl.after(stageEl);
            } else {
              watchMainEl.prepend(stageEl);
            }
            if (shouldResumeBack && this.nativeVideo) {
              this.nativeVideo.play().catch(() => {});
            }
            this.docPipWindow = null;
            if (options.onToggle) options.onToggle(false, false);
          };

          pipWin.addEventListener('pagehide', restoreFromPip);
          pipWin.addEventListener('beforeunload', restoreFromPip);

          return {
            ok: true,
            active: true,
            message: isStealth
              ? '🥷 Đã mở Cửa sổ Ẩn mình v2.8 (ẩn thanh video, tự ngụy trang Excel/Word/Outlook khi Pause hoặc Alt+Tab, chuyển tập ◀▶)!'
              : '🖼 Đã mở cửa sổ nổi Chrome (PiP)!'
          };
        } catch (e) {
          return {
            ok: false,
            active: false,
            message: 'Không thể mở cửa sổ nổi Chrome: ' + (e.message || 'Vui lòng thử lại.')
          };
        }
      }

      return {
        ok: false,
        active: false,
        message: 'Trình duyệt hiện tại chưa hỗ trợ Document Picture-in-Picture (hãy dùng Chrome/Edge PC mới nhất).'
      };
    }

    async setAudioBoost(multiplier) {
      const target = Math.min(2.0, Math.max(1.0, Number(multiplier) || 1.0));
      if (this.mode !== 'native' || !this.nativeVideo) {
        return { ok: false, boost: 1.0, message: 'Khuếch đại loa chỉ hỗ trợ ở chế độ ⚡ HTML5 Native.' };
      }

      if (target === 1.0) {
        this.audioBoost = 1.0;
        if (this.gainNode) this.gainNode.gain.value = 1.0;
        return { ok: true, boost: 1.0, message: '🔊 Âm lượng chuẩn 100%.' };
      }

      const video = this.nativeVideo;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) {
        return { ok: false, boost: 1.0, message: 'Trình duyệt không hỗ trợ Web Audio Boost.' };
      }

      // If Web Audio graph is already attached safely, just update gain
      if (this.audioCtx && this.gainNode) {
        if (this.audioCtx.state === 'suspended') {
          await this.audioCtx.resume().catch(() => {});
        }
        this.gainNode.gain.value = target;
        this.audioBoost = target;
        return { ok: true, boost: target, message: `🔊 Khuếch đại âm lượng: ${Math.round(target * 100)}%` };
      }

      // Probe CORS compatibility before attaching MediaElementSource (avoid silencing non-CORS FB CDN streams)
      const currentSrc = video.currentSrc || video.src;
      const wasPlaying = !video.paused;
      const savedTime = video.currentTime || this.currentSec;

      try {
        const probe = await fetch(currentSrc, { method: 'HEAD', mode: 'cors', referrerPolicy: 'no-referrer' });
        if (!probe.ok) throw new Error('CORS blocked');
      } catch (e) {
        return {
          ok: false,
          boost: 1.0,
          message: 'Nguồn video này không cho phép khuếch đại >100% do chính sách CORS của Facebook.'
        };
      }

      try {
        video.crossOrigin = 'anonymous';
        video.src = currentSrc;
        video.currentTime = savedTime;
        const ctx = new AudioCtx();
        const srcNode = ctx.createMediaElementSource(video);
        const gain = ctx.createGain();
        gain.gain.value = target;
        srcNode.connect(gain);
        gain.connect(ctx.destination);
        this.audioCtx = ctx;
        this.gainNode = gain;
        this.audioBoost = target;
        if (wasPlaying) video.play().catch(() => {});
        return { ok: true, boost: target, message: `🔊 Đã bật khuếch đại loa ${Math.round(target * 100)}%!` };
      } catch (e) {
        video.removeAttribute('crossorigin');
        video.src = currentSrc;
        video.currentTime = savedTime;
        if (wasPlaying) video.play().catch(() => {});
        return { ok: false, boost: 1.0, message: 'Không thể bật khuếch đại trên nguồn video này.' };
      }
    }

    toggleSmartTimer() {
      if (this.mode === 'native' && this.nativeVideo) {
        if (this.nativeVideo.paused) {
          this.nativeVideo.play().catch(() => {});
        } else {
          this.nativeVideo.pause();
        }
        return;
      }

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
          this.currentSec += this.playbackRate;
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
      const liveBase = this.captureLivePosition();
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

      if (this.mode === 'native' && this.nativeVideo) {
        try {
          this.nativeVideo.currentTime = cleanSec;
        } catch (e) {
          // Ignore seek errors
        }
      } else if (this.fbVideo) {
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
      const delta = Math.abs(Math.floor(this.currentSec) - this.lastSyncedSec);
      if (
        now - this.lastSyncAt >= DEFAULTS.SYNC_INTERVAL_MS &&
        delta >= DEFAULTS.MIN_SYNC_DELTA_SEC
      ) {
        this.triggerSync(false, { reason: 'interval' });
      }
    }

    pauseAndPush() {
      if (this.mode === 'native' && this.nativeVideo) {
        this.currentSec = Math.floor(this.nativeVideo.currentTime || this.currentSec);
        try {
          this.nativeVideo.pause();
        } catch (e) {
          // Ignore
        }
      } else if (this.fbVideo) {
        this.readSdkPosition(true);
        try {
          this.fbVideo.pause();
        } catch (e) {
          // Ignore
        }
      }
      this.stopManualTimer();
      if (this.currentSec > 0) {
        this.triggerSync(true, { reason: 'handoff' });
      }
    }

    triggerSync(force = false, extra = {}) {
      if (!this.episode || !this.cb.onSync) return;
      const secInt = Math.floor(this.currentSec);
      if (secInt === 0 && !extra.allowZero) return;

      const delta = Math.abs(secInt - this.lastSyncedSec);
      const minDelta = extra.minDelta !== undefined ? extra.minDelta : DEFAULTS.MIN_SYNC_DELTA_SEC;
      if (!force && delta < minDelta) return;

      this.lastSyncedSec = secInt;
      this.lastSyncAt = Date.now();

      this.cb.onSync({
        episode_id: this.episode.episode_id,
        current_time_sec: secInt,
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
      if (this.cb.onModeChange) this.cb.onModeChange(mode, this.streamQuality);
    }

    showLoading(show) {
      if (!this.loadingEl) return;
      this.loadingEl.classList.toggle('hidden', !show);
    }

    emitTimeUpdate() {
      if (this.cb.onTimeUpdate) {
        this.cb.onTimeUpdate(Math.floor(this.currentSec), this.durationSec);
      }
    }

    destroy() {
      this.closeDocumentPiP();
      this.loadToken += 1;
      this.readSdkPosition(true);
      this.triggerSync(false, { keepalive: true, minDelta: 2, reason: 'destroy' });
      this.stopAllIntervals();
      this.cleanupNativeVideo();
      this.hostEl.innerHTML = '';
      this.episode = null;
      this.fbVideo = null;
    }
  }

  return {
    create: (callbacks) => new PlayerController(callbacks)
  };
})();
