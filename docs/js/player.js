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
      video.controls = true;
      video.playsInline = true;
      video.setAttribute('playsinline', 'true');
      video.setAttribute('webkit-playsinline', 'true');
      video.setAttribute('referrerpolicy', 'no-referrer');
      video.preload = 'metadata';

      this.nativeVideo = video;
      this.hostEl.appendChild(video);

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
      const titleText = isStealth ? 'Q4_Notes_Workspace' : (options.title || 'Huan Cinema Sync');

      // Close existing Document PiP if already open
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

      // Tier 1: Native HTML5 Video PiP (only when NOT requesting Stealth Document PiP)
      if (
        !isStealth &&
        this.mode === 'native' &&
        this.nativeVideo &&
        document.pictureInPictureEnabled &&
        this.nativeVideo.requestPictureInPicture
      ) {
        try {
          await this.nativeVideo.requestPictureInPicture();
          return { ok: true, active: true, message: '🖼 Đã bật Picture-in-Picture!' };
        } catch (e) {
          // Fall through to Document PiP
        }
      }

      // Tier 2: Chrome / Edge Document Picture-in-Picture API (Full Stealth Controls + works on 100% of FB & HTML5 videos!)
      if ('documentPictureInPicture' in window && stageEl && watchMainEl) {
        try {
          this.readSdkPosition(true);
          this.triggerSync(true);

          const isNativeMode = this.mode === 'native' && Boolean(this.nativeVideo);
          const pipWidth = isStealth ? 380 : 520;
          const pipHeight = isStealth ? 255 : 340;
          const videoUrl = this.episode ? (this.episode.canonical_url || this.episode.raw_url) : '';

          // Pause main tab FB player before launching PiP so audio doesn't double
          if (!isNativeMode && this.fbVideo) {
            try {
              this.fbVideo.pause();
            } catch (e) {
              // Ignore pause errors
            }
          }

          const pipWin = await window.documentPictureInPicture.requestWindow({
            width: pipWidth,
            height: pipHeight
          });
          this.docPipWindow = pipWin;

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
            .gesture-zone, .fs-toolbar, .player-overlay, .touch-lock-overlay,
            .speed-hold-badge, .gesture-hud, .seek-burst-badge, .scrub-hud {
              display: none !important;
            }
            video, .native-video-player {
              display: block !important; width: 100% !important; height: 100% !important;
              object-fit: contain; background: #000;
            }
            .hidden { display: none !important; }
            .brightness-overlay { position: absolute; inset: 0; background: #000; pointer-events: none; z-index: 6; }
            .pip-boss-mask {
              position: absolute; inset: 0; z-index: 40;
              background: #f8fafc; color: #1e293b;
              padding: 10px 12px; display: flex; flex-direction: column; gap: 6px;
              font-size: 11px; overflow: hidden; cursor: pointer;
            }
            .pip-boss-title { font-weight: 700; font-size: 12px; color: #0f172a; border-bottom: 1px solid #cbd5e1; padding-bottom: 5px; display: flex; justify-content: space-between; }
            .pip-boss-tbl { width: 100%; border-collapse: collapse; font-size: 10.5px; }
            .pip-boss-tbl th, .pip-boss-tbl td { border: 1px solid #e2e8f0; padding: 4px 6px; text-align: left; }
            .pip-boss-tbl th { background: #f1f5f9; color: #334155; }
            .pip-boss-hint { margin-top: auto; font-size: 10px; color: #94a3b8; text-align: right; }
            .pip-bar {
              height: 30px; padding: 0 6px; background: #14161a; border-top: 1px solid rgba(255,255,255,0.08);
              display: flex; align-items: center; justify-content: space-between; gap: 4px;
              opacity: 0.55; transition: opacity 0.2s ease;
            }
            body:hover .pip-bar { opacity: 1; }
            .pip-bar-group { display: flex; align-items: center; gap: 4px; }
            .pip-btn {
              background: #1c1f26; color: #cbd5e1; border: 1px solid rgba(255,255,255,0.12);
              border-radius: 5px; padding: 2px 7px; font-size: 11px; font-weight: 600; cursor: pointer; white-space: nowrap;
            }
            .pip-btn:hover { border-color: #f59e0b; color: #fff; }
            .pip-btn.active { background: rgba(245, 158, 11, 0.18); border-color: #f59e0b; color: #f59e0b; }
            .pip-btn-boss { background: rgba(229, 57, 53, 0.2); border-color: rgba(229, 57, 53, 0.45); color: #fca5a5; }
          `;
          pipWin.document.head.appendChild(style);
          pipWin.document.title = titleText;

          const wrap = pipWin.document.createElement('div');
          wrap.className = 'pip-stage-wrap';
          wrap.appendChild(stageEl);

          const bossMask = pipWin.document.createElement('div');
          bossMask.className = 'pip-boss-mask hidden';
          bossMask.innerHTML = `
            <div class="pip-boss-title"><span>📊 Q4_KPI_Monitor.xlsx</span><span>Sync OK</span></div>
            <table class="pip-boss-tbl">
              <thead><tr><th>Task</th><th>Status</th><th>KPI</th></tr></thead>
              <tbody>
                <tr><td>Weekly Ops Sync</td><td>Active</td><td>94.2%</td></tr>
                <tr><td>Channel Audit</td><td>Review</td><td>87.5%</td></tr>
                <tr><td>Q4 Allocation</td><td>On Track</td><td>91.0%</td></tr>
                <tr><td>Data Pipeline</td><td>Verified</td><td>99.1%</td></tr>
              </tbody>
            </table>
            <div class="pip-boss-hint">Esc / click để quay lại</div>
          `;
          wrap.appendChild(bossMask);
          pipWin.document.body.appendChild(wrap);

          // Chrome auto-pauses HTML5 <video> when moving across documents -> resume AFTER attached to pipWin.document.body!
          if (this.nativeVideo) {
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
              <button type="button" class="pip-btn pip-btn-boss" data-pip-act="boss">📊 Ẩn (Esc)</button>
              <button type="button" class="pip-btn" data-pip-act="opacity">👻 100%</button>
              <button type="button" class="pip-btn" data-pip-act="autofade">👁 Tự mờ</button>
              <button type="button" class="pip-btn" data-pip-act="gray">◐ B&amp;W</button>
            </div>
            <button type="button" class="pip-btn" data-pip-act="return">↩</button>
          `;
          pipWin.document.body.appendChild(bar);

          const opacityLevels = [1, 0.72, 0.42, 0.22];
          const stealthState = { opacityIdx: isStealth ? 1 : 0, autoFade: isStealth, grayscale: isStealth, bossActive: false, mouseInside: true };
          const btnBoss = bar.querySelector('[data-pip-act="boss"]');
          const btnOpacity = bar.querySelector('[data-pip-act="opacity"]');
          const btnAutoFade = bar.querySelector('[data-pip-act="autofade"]');
          const btnGray = bar.querySelector('[data-pip-act="gray"]');

          const applyStealthVisuals = () => {
            const baseOpacity = opacityLevels[stealthState.opacityIdx];
            const effOp = stealthState.autoFade && !stealthState.mouseInside ? Math.min(baseOpacity, 0.25) : baseOpacity;
            const effGray = stealthState.grayscale || (stealthState.autoFade && !stealthState.mouseInside);
            stageEl.style.opacity = String(effOp);
            stageEl.style.filter = effGray ? 'grayscale(100%) contrast(0.9)' : '';
            btnOpacity.textContent = `👻 ${Math.round(baseOpacity * 100)}%`;
            btnOpacity.classList.toggle('active', stealthState.opacityIdx > 0);
            btnAutoFade.classList.toggle('active', stealthState.autoFade);
            btnGray.classList.toggle('active', stealthState.grayscale);
            btnBoss.classList.toggle('active', stealthState.bossActive);
          };

          const togglePipBossMode = () => {
            stealthState.bossActive = !stealthState.bossActive;
            bossMask.classList.toggle('hidden', !stealthState.bossActive);
            if (stealthState.bossActive) {
              pipWin.document.title = 'Q4_KPI_Monitor.xlsx';
              this.pauseAndPush();
            } else {
              pipWin.document.title = titleText;
            }
            applyStealthVisuals();
          };

          btnBoss.addEventListener('click', togglePipBossMode);
          bossMask.addEventListener('click', togglePipBossMode);
          btnOpacity.addEventListener('click', () => { stealthState.opacityIdx = (stealthState.opacityIdx + 1) % opacityLevels.length; applyStealthVisuals(); });
          btnAutoFade.addEventListener('click', () => { stealthState.autoFade = !stealthState.autoFade; applyStealthVisuals(); });
          btnGray.addEventListener('click', () => { stealthState.grayscale = !stealthState.grayscale; applyStealthVisuals(); });
          bar.querySelector('[data-pip-act="return"]').addEventListener('click', () => pipWin.close());
          pipWin.document.addEventListener('mouseenter', () => { stealthState.mouseInside = true; applyStealthVisuals(); });
          pipWin.document.addEventListener('mouseleave', () => { stealthState.mouseInside = false; applyStealthVisuals(); });
          pipWin.document.addEventListener('keydown', (ev) => {
            if (ev.key === 'Escape' || ev.key === 'x' || ev.key === 'X') { ev.preventDefault(); togglePipBossMode(); }
          });
          applyStealthVisuals();

          if (placeholderEl) placeholderEl.classList.remove('hidden');
          if (options.onToggle) options.onToggle(true, isStealth);

          pipWin.addEventListener('pagehide', () => {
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
          });

          return {
            ok: true,
            active: true,
            message: isStealth
              ? '🥷 Đã bật PiP Ẩn mình (rê chuột ra tự mờ, bấm Esc ngụy trang & tắt tiếng ngay!)'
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
