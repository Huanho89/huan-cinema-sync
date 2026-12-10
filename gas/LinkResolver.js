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
