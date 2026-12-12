/**
 * Huan Cinema Sync - Facebook Smart Link Resolver
 * Normalizes fb.watch, /share/v/, /share/r/, /reel/, /watch/?v=, and mobile URLs
 * into canonical https://www.facebook.com/... URLs suitable for FB Embedded Video Player.
 */

function resolveFacebookVideoUrl(rawUrl) {
  var cleaned = String(rawUrl || '').trim();
  if (!cleaned) {
    return { rawUrl: '', canonicalUrl: '', resolved: false };
  }

  // Add https:// if user pasted without protocol
  if (!/^https?:\/\//i.test(cleaned)) {
    cleaned = 'https://' + cleaned;
  }

  var finalUrl = cleaned;
  var didResolveRedirect = false;

  // Follow redirects for short / share links (fb.watch, facebook.com/share/v/, share/r/)
  var needsRedirect = /fb\.watch|facebook\.com\/share\/|m\.facebook\.com\/story\.php|l\.facebook\.com/i.test(cleaned);
  if (needsRedirect) {
    finalUrl = followRedirectsSafely(cleaned, 5);
    didResolveRedirect = finalUrl !== cleaned;
  }

  var canonical = canonicalizeFacebookUrl(finalUrl);
  return {
    rawUrl: rawUrl,
    canonicalUrl: canonical,
    resolved: didResolveRedirect
  };
}

/**
 * Follows HTTP 3xx redirects without downloading heavy HTML bodies.
 */
function followRedirectsSafely(startUrl, maxHops) {
  var currentUrl = startUrl;
  var hops = maxHops || 5;

  for (var i = 0; i < hops; i++) {
    try {
      var response = UrlFetchApp.fetch(currentUrl, {
        followRedirects: false,
        muteHttpExceptions: true,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.8'
        }
      });

      var code = response.getResponseCode();
      if (code >= 300 && code < 400) {
        var headers = response.getAllHeaders();
        var location = headers.Location || headers.location;
        if (!location) break;

        if (Array.isArray(location)) {
          location = location[0];
        }

        // Stop if Facebook redirects to login wall
        if (/facebook\.com\/login/i.test(location)) {
          // Sometimes login URL contains ?next=<encoded_video_url>
          var nextMatch = location.match(/[?&]next=([^&]+)/i);
          if (nextMatch && nextMatch[1]) {
            var decodedNext = decodeURIComponent(nextMatch[1]);
            if (/facebook\.com\/.+(videos|watch|reel)/i.test(decodedNext)) {
              currentUrl = decodedNext;
              continue;
            }
          }
          break;
        }

        if (/^\/[^/]/.test(location)) {
          currentUrl = 'https://www.facebook.com' + location;
        } else {
          currentUrl = location;
        }
      } else {
        break;
      }
    } catch (e) {
      break;
    }
  }

  return currentUrl;
}

/**
 * Strips tracking parameters and converts mobile/web variants to canonical www.facebook.com URLs.
 */
function canonicalizeFacebookUrl(url) {
  var u = String(url || '').trim();
  if (!u) return '';

  // Normalize mobile subdomains to www.facebook.com
  u = u.replace(/^https?:\/\/(m|mbasic|web|touch)\.facebook\.com/i, 'https://www.facebook.com');

  // Extract ?v=VIDEO_ID for watch links
  var watchMatch = u.match(/facebook\.com\/watch\/?\?.*?\bv=(\d+)/i);
  if (watchMatch && watchMatch[1]) {
    return 'https://www.facebook.com/watch/?v=' + watchMatch[1];
  }

  // Extract /reel/VIDEO_ID
  var reelMatch = u.match(/facebook\.com\/reel\/(\d+)/i);
  if (reelMatch && reelMatch[1]) {
    return 'https://www.facebook.com/reel/' + reelMatch[1];
  }

  // Extract /{user}/videos/{id} or /videos/{id}
  var videoPathMatch = u.match(/facebook\.com\/([^?#]+?\/videos\/(?:\d+\/)?\d+)/i);
  if (videoPathMatch && videoPathMatch[1]) {
    return 'https://www.facebook.com/' + videoPathMatch[1].replace(/\/+$/, '');
  }

  // Strip common tracking query params while preserving core path
  u = u.replace(/[?&](mibextid|rdid|share_url|sfnsn|fs|s|ref|extid|__cft__\[0\]|__tn__)=[^&]*/gi, '');
  u = u.replace(/\?&/, '?').replace(/[?&]$/, '');

  return u;
}

/**
 * Best-effort Open Graph thumbnail (og:image) extractor for public Facebook video URLs.
 * Always fails silently (returns '') if Facebook blocks or requires login.
 */
function fetchFacebookOgImage(url) {
  var target = String(url || '').trim();
  if (!target) return '';

  try {
    var response = UrlFetchApp.fetch(target, {
      followRedirects: true,
      muteHttpExceptions: true,
      headers: {
        'User-Agent': 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
        'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.8'
      }
    });

    if (response.getResponseCode() >= 400) return '';
    var html = response.getContentText() || '';
    if (!html) return '';

    var match =
      html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);

    if (match && match[1]) {
      var imgUrl = match[1].replace(/&amp;/g, '&').trim();
      if (/^https?:\/\//i.test(imgUrl) && !/facebook\.com\/images\/fb_icon/i.test(imgUrl)) {
        return imgUrl;
      }
    }
  } catch (e) {
    // Ignore network or parsing failures
  }

  return '';
}

/**
 * Unescapes JSON / HTML encoded Facebook CDN video URLs.
 */
function unescapeFbMediaUrl(raw) {
  if (!raw) return '';
  var s = String(raw);
  try {
    // Parse JSON unicode escapes like \u0025, \u0026, \/
    s = JSON.parse('"' + s.replace(/"/g, '\\"') + '"');
  } catch (e) {
    s = s
      .replace(/\\u0025/gi, '%')
      .replace(/\\u0026/gi, '&')
      .replace(/\\u003C/gi, '<')
      .replace(/\\u003E/gi, '>')
      .replace(/\\\//g, '/');
  }
  s = s.replace(/&amp;/g, '&').trim();
  return /^https?:\/\//i.test(s) ? s : '';
}

function extractStreamsFromHtml(html) {
  if (!html) return { hdUrl: '', sdUrl: '' };

  var hdPatterns = [
    /"browser_native_hd_url"\s*:\s*"(https?:\\?\/\\?\/[^"]+)"/i,
    /"playable_url_quality_hd"\s*:\s*"(https?:\\?\/\\?\/[^"]+)"/i,
    /"hd_src_no_ratelimit"\s*:\s*"(https?:\\?\/\\?\/[^"]+)"/i,
    /"hd_src"\s*:\s*"(https?:\\?\/\\?\/[^"]+)"/i
  ];
  var sdPatterns = [
    /"browser_native_sd_url"\s*:\s*"(https?:\\?\/\\?\/[^"]+)"/i,
    /"playable_url"\s*:\s*"(https?:\\?\/\\?\/[^"]+)"/i,
    /"sd_src_no_ratelimit"\s*:\s*"(https?:\\?\/\\?\/[^"]+)"/i,
    /"sd_src"\s*:\s*"(https?:\\?\/\\?\/[^"]+)"/i,
    /<meta[^>]+property=["']og:video(?::url)?["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:video(?::url)?["']/i
  ];

  var hdUrl = '';
  for (var i = 0; i < hdPatterns.length; i++) {
    var mHd = html.match(hdPatterns[i]);
    if (mHd && mHd[1]) {
      var candidateHd = unescapeFbMediaUrl(mHd[1]);
      if (candidateHd && /fbcdn\.net|\.mp4/i.test(candidateHd)) {
        hdUrl = candidateHd;
        break;
      }
    }
  }

  var sdUrl = '';
  for (var j = 0; j < sdPatterns.length; j++) {
    var mSd = html.match(sdPatterns[j]);
    if (mSd && mSd[1]) {
      var candidateSd = unescapeFbMediaUrl(mSd[1]);
      if (candidateSd && /fbcdn\.net|\.mp4/i.test(candidateSd)) {
        sdUrl = candidateSd;
        break;
      }
    }
  }

  return { hdUrl: hdUrl, sdUrl: sdUrl };
}

/**
 * Best-effort direct MP4 stream extractor for public Facebook video URLs.
 * Tries: (0) Direct .mp4 pass-through, (1) Facebook Embed Plugin HTML, (2) Desktop Watch HTML, (3) Mobile HTML.
 * Results are cached for 25 minutes in ScriptCache to avoid redundant fetches.
 */
function extractFacebookDirectStream(rawUrl) {
  var cleaned = String(rawUrl || '').trim();
  if (!cleaned) {
    return { found: false, hdUrl: '', sdUrl: '', source: 'empty' };
  }

  // Direct video URL pass-through (.mp4 / .webm / fbcdn direct link)
  if (/\.mp4(\?|$)|\.webm(\?|$)|video[\w-]*\.fbcdn\.net/i.test(cleaned)) {
    return { found: true, hdUrl: cleaned, sdUrl: cleaned, quality: 'Direct', source: 'direct' };
  }

  var resolved = resolveFacebookVideoUrl(cleaned);
  var canonical = resolved.canonicalUrl || cleaned;

  // Check 25-minute ScriptCache first
  var cache = CacheService.getScriptCache();
  var cacheKey = 'fb_stream_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, canonical));
  try {
    var cachedStr = cache.get(cacheKey);
    if (cachedStr) {
      return JSON.parse(cachedStr);
    }
  } catch (e) {
    // Ignore cache read error
  }

  var attempts = [
    {
      name: 'embed',
      url: 'https://www.facebook.com/plugins/video.php?href=' + encodeURIComponent(canonical) + '&show_text=false',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7',
        'Sec-Fetch-Dest': 'iframe',
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Site': 'cross-site'
      }
    },
    {
      name: 'desktop',
      url: canonical,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7',
        'Sec-Fetch-Dest': 'document',
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Site': 'none',
        'Upgrade-Insecure-Requests': '1'
      }
    },
    {
      name: 'mobile',
      url: canonical.replace('https://www.facebook.com', 'https://m.facebook.com'),
      headers: {
        'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.8'
      }
    }
  ];

  var result = { found: false, hdUrl: '', sdUrl: '', quality: '', source: 'none', canonicalUrl: canonical };

  for (var i = 0; i < attempts.length; i++) {
    try {
      var resp = UrlFetchApp.fetch(attempts[i].url, {
        followRedirects: true,
        muteHttpExceptions: true,
        headers: attempts[i].headers
      });
      if (resp.getResponseCode() >= 400) continue;
      var html = resp.getContentText() || '';
      var extracted = extractStreamsFromHtml(html);
      if (extracted.hdUrl || extracted.sdUrl) {
        result = {
          found: true,
          hdUrl: extracted.hdUrl || '',
          sdUrl: extracted.sdUrl || '',
          quality: extracted.hdUrl ? 'HD' : 'SD',
          source: attempts[i].name,
          canonicalUrl: canonical
        };
        break;
      }
    } catch (e) {
      // Try next strategy
    }
  }

  try {
    // Cache hits for 25 mins, misses for 5 mins so retries stay fresh
    cache.put(cacheKey, JSON.stringify(result), result.found ? 1500 : 300);
  } catch (e) {
    // Ignore cache write error
  }

  return result;
}
