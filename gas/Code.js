/**
 * Huan Cinema Sync - Google Apps Script REST/JSON API
 * Deployed as Web App: Execute as USER_DEPLOYING, Access: ANYONE.
 * Frontend sends POST requests with Content-Type: text/plain;charset=utf-8
 * to avoid CORS preflight (OPTIONS) requests.
 */

function jsonResponse(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function getConfiguredPin() {
  var pin = PropertiesService.getScriptProperties().getProperty('APP_PIN');
  return pin ? String(pin).trim() : '';
}

function isPinValid(providedPin) {
  var configured = getConfiguredPin();
  if (!configured) return true; // Open until user sets a PIN
  return String(providedPin || '').trim() === configured;
}

/**
 * Handles GET requests (health check & quick ping).
 */
function doGet(e) {
  try {
    var action = (e && e.parameter && e.parameter.action) ? String(e.parameter.action) : 'ping';

    if (action === 'ping') {
      var dbInfo = initDatabase();
      return jsonResponse({
        ok: true,
        app: 'Huan Cinema Sync API',
        version: '1.0.0',
        pinRequired: Boolean(getConfiguredPin()),
        spreadsheetUrl: dbInfo.spreadsheetUrl,
        serverTime: nowIso()
      });
    }

    if (action === 'bootstrap') {
      var pin = e && e.parameter ? e.parameter.pin : '';
      if (!isPinValid(pin)) {
        return jsonResponse({ ok: false, error: 'PIN_INVALID', message: 'Mã PIN không đúng.' });
      }
      var data = dbGetBootstrap();
      data.pinRequired = Boolean(getConfiguredPin());
      return jsonResponse({ ok: true, data: data });
    }

    return jsonResponse({ ok: false, error: 'UNKNOWN_ACTION', message: 'Action GET không hợp lệ.' });
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: 'SERVER_ERROR',
      message: err && err.message ? err.message : String(err)
    });
  }
}

/**
 * Handles POST requests from Frontend PWA.
 * Expects JSON body sent with Content-Type: text/plain;charset=utf-8.
 */
function doPost(e) {
  try {
    var rawBody = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var body = JSON.parse(rawBody);
    var action = String(body.action || '').trim();
    var pin = body.pin !== undefined ? String(body.pin) : '';
    var payload = body.payload || {};

    // Public actions that do not require an already-verified PIN
    if (action === 'ping') {
      var info = initDatabase();
      return jsonResponse({
        ok: true,
        app: 'Huan Cinema Sync API',
        pinRequired: Boolean(getConfiguredPin()),
        spreadsheetUrl: info.spreadsheetUrl,
        serverTime: nowIso()
      });
    }

    if (action === 'verifyPin') {
      var valid = isPinValid(pin);
      return jsonResponse({
        ok: valid,
        pinRequired: Boolean(getConfiguredPin()),
        message: valid ? 'Xác thực thành công.' : 'Mã PIN không đúng.'
      });
    }

    // All other actions require valid PIN (if configured)
    if (!isPinValid(pin)) {
      return jsonResponse({
        ok: false,
        error: 'PIN_INVALID',
        message: 'Mã PIN không đúng hoặc đã thay đổi.'
      });
    }

    switch (action) {
      case 'bootstrap': {
        var boot = dbGetBootstrap();
        boot.pinRequired = Boolean(getConfiguredPin());
        return jsonResponse({ ok: true, data: boot });
      }

      case 'setPin': {
        var newPin = String(payload.newPin || '').trim();
        var props = PropertiesService.getScriptProperties();
        if (!newPin) {
          props.deleteProperty('APP_PIN');
          return jsonResponse({ ok: true, pinRequired: false, message: 'Đã tắt khóa mã PIN.' });
        }
        if (newPin.length < 4 || newPin.length > 12) {
          return jsonResponse({ ok: false, error: 'INVALID_PIN_LENGTH', message: 'Mã PIN nên từ 4 đến 12 ký tự.' });
        }
        props.setProperty('APP_PIN', newPin);
        return jsonResponse({ ok: true, pinRequired: true, message: 'Đã cập nhật mã PIN thành công.' });
      }

      case 'saveMovie': {
        var saved = dbSaveMovie(payload);
        return jsonResponse({ ok: true, data: saved });
      }

      case 'deleteMovie': {
        var delMov = dbDeleteMovie(payload.movie_id);
        return jsonResponse({ ok: true, data: delMov });
      }

      case 'addEpisodes': {
        var addedEps = dbAddEpisodes(payload.movie_id, payload.links || []);
        return jsonResponse({ ok: true, data: addedEps });
      }

      case 'updateEpisode': {
        var updEp = dbUpdateEpisode(payload);
        return jsonResponse({ ok: true, data: updEp });
      }

      case 'deleteEpisode': {
        var delEp = dbDeleteEpisode(payload.episode_id);
        return jsonResponse({ ok: true, data: delEp });
      }

      case 'syncProgress': {
        var synced = dbSyncProgress(payload);
        return jsonResponse({ ok: true, data: synced });
      }

      case 'addBookmark': {
        var bm = dbAddBookmark(payload);
        return jsonResponse({ ok: true, data: bm });
      }

      case 'deleteBookmark': {
        var delBm = dbDeleteBookmark(payload.bookmark_id);
        return jsonResponse({ ok: true, data: delBm });
      }

      case 'resolveLink': {
        var resolved = resolveFacebookVideoUrl(payload.url || '');
        return jsonResponse({ ok: true, data: resolved });
      }

      case 'getDirectStream': {
        var streamInfo = extractFacebookDirectStream(payload.url || '');
        return jsonResponse({ ok: true, data: streamInfo });
      }

      case 'importBatch': {
        var imported = dbImportBatch(payload);
        return jsonResponse({ ok: true, data: imported });
      }

      case 'heartbeat': {
        var hb = dbGetHeartbeat(payload);
        return jsonResponse({ ok: true, data: hb });
      }

      default:
        return jsonResponse({ ok: false, error: 'UNKNOWN_ACTION', message: 'Action không hợp lệ: ' + action });
    }
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: 'SERVER_ERROR',
      message: err && err.message ? err.message : String(err)
    });
  }
}
