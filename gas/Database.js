/**
 * Huan Cinema Sync - Google Sheets Database Layer
 * Manages Movies, Episodes, and Bookmarks sheets with LockService protection.
 */

var SHEET_SCHEMAS = {
  Movies: [
    'movie_id',
    'title',
    'type',
    'poster_url',
    'tags',
    'status',
    'is_favorite',
    'current_episode_id',
    'last_watched_at',
    'created_at',
    'notes'
  ],
  Episodes: [
    'episode_id',
    'movie_id',
    'episode_number',
    'title',
    'raw_url',
    'canonical_url',
    'current_time_sec',
    'duration_sec',
    'is_completed',
    'last_watched_at',
    'last_device_id',
    'last_device_name',
    'recap_note',
    'part'
  ],
  Bookmarks: [
    'bookmark_id',
    'episode_id',
    'time_sec',
    'note',
    'created_at'
  ]
};

/**
 * Gets or initializes the backing Google Spreadsheet.
 * Order of lookup:
 * 1. ScriptProperty 'SPREADSHEET_ID'
 * 2. Active bound spreadsheet (if container-bound)
 * 3. Creates a new spreadsheet "Huan Cinema Sync DB" and stores its ID
 */
function getDatabaseSpreadsheet() {
  var props = PropertiesService.getScriptProperties();
  var sheetId = props.getProperty('SPREADSHEET_ID');
  var ss = null;

  if (sheetId) {
    try {
      ss = SpreadsheetApp.openById(sheetId);
    } catch (e) {
      ss = null;
    }
  }

  if (!ss) {
    try {
      ss = SpreadsheetApp.getActiveSpreadsheet();
    } catch (e) {
      ss = null;
    }
  }

  if (!ss) {
    ss = SpreadsheetApp.create('Huan Cinema Sync DB');
    props.setProperty('SPREADSHEET_ID', ss.getId());
  } else if (!sheetId) {
    props.setProperty('SPREADSHEET_ID', ss.getId());
  }

  return ss;
}

/**
 * Ensures all required sheets and header rows exist.
 */
function initDatabase() {
  var ss = getDatabaseSpreadsheet();
  var sheetNames = Object.keys(SHEET_SCHEMAS);

  sheetNames.forEach(function(name) {
    var sheet = ss.getSheetByName(name);
    var headers = SHEET_SCHEMAS[name];
    if (!sheet) {
      sheet = ss.insertSheet(name);
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.setFrozenRows(1);
    } else if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.setFrozenRows(1);
    } else {
      // Auto-migrate schema: append any newly introduced columns without losing existing rows
      var currentLastCol = sheet.getLastColumn();
      var existingHeaders = currentLastCol > 0
        ? sheet.getRange(1, 1, 1, currentLastCol).getValues()[0].map(function(h) { return String(h || '').trim(); })
        : [];
      for (var hIdx = 0; hIdx < headers.length; hIdx++) {
        if (existingHeaders.indexOf(headers[hIdx]) === -1) {
          var nextCol = existingHeaders.length + 1;
          sheet.getRange(1, nextCol).setValue(headers[hIdx]);
          existingHeaders.push(headers[hIdx]);
        }
      }
    }
  });

  // Remove default empty "Sheet1" if other sheets exist
  var defaultSheet = ss.getSheetByName('Sheet1');
  if (defaultSheet && ss.getSheets().length > 1 && defaultSheet.getLastRow() === 0) {
    try {
      ss.deleteSheet(defaultSheet);
    } catch (e) {
      // Ignore if unable to delete
    }
  }

  return {
    spreadsheetId: ss.getId(),
    spreadsheetUrl: ss.getUrl(),
    sheets: sheetNames
  };
}

/**
 * Runs a write operation inside a ScriptLock to prevent race conditions.
 * Keep all slow network calls (UrlFetchApp) OUTSIDE this lock so writes finish in < 1s.
 */
function withWriteLock(callback) {
  var lock = LockService.getScriptLock();
  var acquired = lock.tryLock(30000);
  if (!acquired) {
    throw new Error('Hệ thống đang bận đồng bộ từ thiết bị khác. Vui lòng thử lại sau vài giây.');
  }
  try {
    return callback();
  } finally {
    try {
      lock.releaseLock();
    } catch (e) {
      // Ignore release errors
    }
  }
}

/**
 * Pre-resolves Facebook URLs outside of ScriptLock so slow HTTP redirects never block Sheets writes.
 */
function preResolveLinksList(linksArray) {
  if (!Array.isArray(linksArray) || linksArray.length === 0) return [];
  return linksArray.map(function(item) {
    var rawUrl = typeof item === 'string' ? item.trim() : String((item && item.raw_url) || '').trim();
    if (!rawUrl) return null;
    var resolved = resolveFacebookVideoUrl(rawUrl);
    if (typeof item === 'object' && item !== null) {
      return {
        raw_url: rawUrl,
        canonical_url: resolved.canonicalUrl || rawUrl,
        title: item.title,
        episode_number: item.episode_number,
        part: item.part
      };
    }
    return {
      raw_url: rawUrl,
      canonical_url: resolved.canonicalUrl || rawUrl
    };
  }).filter(Boolean);
}

function getSheetOrInit(name) {
  var ss = getDatabaseSpreadsheet();
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    initDatabase();
    sheet = ss.getSheetByName(name);
  }
  return sheet;
}

function generateId(prefix) {
  return (prefix || 'id') + '_' + Utilities.getUuid().replace(/-/g, '').substring(0, 12);
}

function nowIso() {
  return new Date().toISOString();
}

function parseBoolean(val) {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') return val.toLowerCase() === 'true';
  return Boolean(val);
}

function parseNumber(val, fallback) {
  var n = Number(val);
  return isNaN(n) ? (fallback || 0) : n;
}

function readTable(sheetName) {
  var sheet = getSheetOrInit(sheetName);
  var lastRow = sheet.getLastRow();
  var headers = SHEET_SCHEMAS[sheetName];
  if (lastRow <= 1) return [];

  var values = sheet.getRange(2, 1, lastRow - 1, headers.length).getValues();
  var rows = [];

  for (var i = 0; i < values.length; i++) {
    var row = values[i];
    if (!row[0]) continue; // Skip empty primary key rows
    var obj = {};
    for (var j = 0; j < headers.length; j++) {
      var key = headers[j];
      var cell = row[j];
      if (cell instanceof Date) {
        obj[key] = cell.toISOString();
      } else if (key === 'is_favorite' || key === 'is_completed') {
        obj[key] = parseBoolean(cell);
      } else if (key === 'episode_number' || key === 'current_time_sec' || key === 'duration_sec' || key === 'time_sec') {
        obj[key] = parseNumber(cell, 0);
      } else {
        obj[key] = cell === null || cell === undefined ? '' : String(cell);
      }
    }
    rows.push(obj);
  }

  return rows;
}

function objectToRow(sheetName, obj) {
  var headers = SHEET_SCHEMAS[sheetName];
  return headers.map(function(key) {
    var val = obj[key];
    return val === undefined || val === null ? '' : val;
  });
}

function findRowIndexById(sheet, id) {
  var lastRow = sheet.getLastRow();
  if (lastRow <= 1) return -1;
  var ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) {
      return i + 2; // 1-based sheet row index
    }
  }
  return -1;
}

/**
 * Returns full dataset for client bootstrap.
 */
function dbGetBootstrap() {
  initDatabase();
  var movies = readTable('Movies');
  var episodes = readTable('Episodes');
  var bookmarks = readTable('Bookmarks');

  return {
    movies: movies,
    episodes: episodes,
    bookmarks: bookmarks,
    serverTime: nowIso()
  };
}

/**
 * Creates or updates a movie. If creating a 'single' movie with raw_url,
 * also creates Episode 1 automatically.
 */
function dbSaveMovie(payload) {
  var isNew = !payload.movie_id;
  // Pre-resolve links & auto-poster OUTSIDE ScriptLock to prevent lock timeouts
  var preResolvedLinks = (isNew && payload.initial_links && payload.initial_links.length > 0)
    ? preResolveLinksList(payload.initial_links)
    : [];
  var preFetchedPoster = '';
  if (isNew && !String(payload.poster_url || '').trim() && preResolvedLinks.length > 0) {
    preFetchedPoster = fetchFacebookOgImage(preResolvedLinks[0].canonical_url || preResolvedLinks[0].raw_url);
  }

  return withWriteLock(function() {
    var sheet = getSheetOrInit('Movies');
    var movieId = isNew ? generateId('mov') : String(payload.movie_id);
    var now = nowIso();
    var rowIndex = isNew ? -1 : findRowIndexById(sheet, movieId);

    var existing = null;
    if (rowIndex > 0) {
      var existingRow = sheet.getRange(rowIndex, 1, 1, SHEET_SCHEMAS.Movies.length).getValues()[0];
      existing = {};
      SHEET_SCHEMAS.Movies.forEach(function(k, idx) {
        existing[k] = existingRow[idx] instanceof Date ? existingRow[idx].toISOString() : existingRow[idx];
      });
    }

    var movie = {
      movie_id: movieId,
      title: String(payload.title || (existing ? existing.title : 'Phim chưa đặt tên')).trim(),
      type: payload.type === 'series' ? 'series' : (payload.type === 'single' ? 'single' : (existing ? existing.type : 'single')),
      poster_url: payload.poster_url !== undefined ? String(payload.poster_url).trim() : (existing ? String(existing.poster_url || '') : ''),
      tags: payload.tags !== undefined ? String(payload.tags).trim() : (existing ? String(existing.tags || '') : ''),
      status: payload.status || (existing ? existing.status : 'plan_to_watch'),
      is_favorite: payload.is_favorite !== undefined ? parseBoolean(payload.is_favorite) : (existing ? parseBoolean(existing.is_favorite) : false),
      current_episode_id: payload.current_episode_id !== undefined ? String(payload.current_episode_id) : (existing ? String(existing.current_episode_id || '') : ''),
      last_watched_at: payload.last_watched_at !== undefined ? String(payload.last_watched_at) : (existing ? String(existing.last_watched_at || '') : ''),
      created_at: existing && existing.created_at ? String(existing.created_at) : now,
      notes: payload.notes !== undefined ? String(payload.notes).trim() : (existing ? String(existing.notes || '') : '')
    };

    if (isNew && !movie.poster_url && preFetchedPoster) {
      movie.poster_url = preFetchedPoster;
    }

    var rowData = objectToRow('Movies', movie);
    if (rowIndex > 0) {
      sheet.getRange(rowIndex, 1, 1, rowData.length).setValues([rowData]);
    } else {
      sheet.appendRow(rowData);
    }

    var createdEpisodes = [];
    // If initial links were passed on creation (single link or bulk lines)
    if (isNew && preResolvedLinks.length > 0) {
      createdEpisodes = appendEpisodesInternal(movieId, preResolvedLinks, movie.type === 'single');
      if (createdEpisodes.length > 0) {
        movie.current_episode_id = createdEpisodes[0].episode_id;
        var newRowIndex = findRowIndexById(sheet, movieId);
        if (newRowIndex > 0) {
          sheet.getRange(newRowIndex, 1, 1, SHEET_SCHEMAS.Movies.length).setValues([objectToRow('Movies', movie)]);
        }
      }
    }

    return {
      movie: movie,
      episodes: createdEpisodes
    };
  });
}

function appendEpisodesInternal(movieId, linksArray, isSingleMovie) {
  var epSheet = getSheetOrInit('Episodes');
  var existingEps = readTable('Episodes').filter(function(ep) {
    return ep.movie_id === movieId;
  });

  var maxEpNum = 0;
  existingEps.forEach(function(ep) {
    if (ep.episode_number > maxEpNum) maxEpNum = ep.episode_number;
  });

  var added = [];
  var rowsToAppend = [];

  for (var i = 0; i < linksArray.length; i++) {
    var item = linksArray[i];
    var rawUrl = typeof item === 'string' ? item.trim() : String(item.raw_url || '').trim();
    if (!rawUrl) continue;

    maxEpNum += 1;
    var canonicalUrl = (typeof item === 'object' && item.canonical_url)
      ? String(item.canonical_url).trim()
      : canonicalizeFacebookUrl(rawUrl);
    var defaultTitle = isSingleMovie ? 'Full' : ('Tập ' + maxEpNum);
    var epTitle = (typeof item === 'object' && item.title) ? String(item.title).trim() : defaultTitle;
    var epPart = (typeof item === 'object' && item.part !== undefined && item.part !== null) ? String(item.part).trim() : '';

    var epObj = {
      episode_id: generateId('ep'),
      movie_id: movieId,
      episode_number: (typeof item === 'object' && item.episode_number) ? parseNumber(item.episode_number, maxEpNum) : maxEpNum,
      title: epTitle,
      raw_url: rawUrl,
      canonical_url: canonicalUrl || rawUrl,
      current_time_sec: 0,
      duration_sec: 0,
      is_completed: false,
      last_watched_at: '',
      last_device_id: '',
      last_device_name: '',
      recap_note: '',
      part: epPart
    };

    added.push(epObj);
    rowsToAppend.push(objectToRow('Episodes', epObj));
  }

  if (rowsToAppend.length > 0) {
    var startRow = epSheet.getLastRow() + 1;
    epSheet.getRange(startRow, 1, rowsToAppend.length, SHEET_SCHEMAS.Episodes.length).setValues(rowsToAppend);
  }

  return added;
}

/**
 * Adds one or multiple episodes (Bulk Add) to an existing movie.
 */
function dbAddEpisodes(movieId, linksArray) {
  if (!movieId) throw new Error('Thiếu movie_id');
  if (!Array.isArray(linksArray) || linksArray.length === 0) {
    throw new Error('Danh sách link tập phim trống');
  }
  // Pre-resolve redirects OUTSIDE ScriptLock so bulk adding never times out
  var preResolved = preResolveLinksList(linksArray);
  if (preResolved.length === 0) {
    throw new Error('Danh sách link tập phim trống');
  }

  return withWriteLock(function() {
    var added = appendEpisodesInternal(String(movieId), preResolved, false);

    // If movie has no current_episode_id yet, point to the first newly added episode
    if (added.length > 0) {
      var movSheet = getSheetOrInit('Movies');
      var movRow = findRowIndexById(movSheet, movieId);
      if (movRow > 0) {
        var curEpCol = SHEET_SCHEMAS.Movies.indexOf('current_episode_id') + 1;
        var currentVal = movSheet.getRange(movRow, curEpCol).getValue();
        if (!currentVal) {
          movSheet.getRange(movRow, curEpCol).setValue(added[0].episode_id);
        }
      }
    }

    return { episodes: added };
  });
}

/**
 * Updates episode metadata (title, episode_number, raw_url, is_completed).
 */
function dbUpdateEpisode(payload) {
  var preResolvedCanonical = null;
  if (payload.raw_url !== undefined && String(payload.raw_url).trim()) {
    preResolvedCanonical = resolveFacebookVideoUrl(String(payload.raw_url).trim()).canonicalUrl;
  }

  return withWriteLock(function() {
    var epSheet = getSheetOrInit('Episodes');
    var epId = String(payload.episode_id || '');
    var rowIndex = findRowIndexById(epSheet, epId);
    if (rowIndex < 0) throw new Error('Không tìm thấy tập phim: ' + epId);

    var existingRow = epSheet.getRange(rowIndex, 1, 1, SHEET_SCHEMAS.Episodes.length).getValues()[0];
    var ep = {};
    SHEET_SCHEMAS.Episodes.forEach(function(k, idx) {
      ep[k] = existingRow[idx] instanceof Date ? existingRow[idx].toISOString() : existingRow[idx];
    });

    if (payload.title !== undefined) ep.title = String(payload.title).trim();
    if (payload.episode_number !== undefined) ep.episode_number = parseNumber(payload.episode_number, ep.episode_number);
    if (payload.part !== undefined) ep.part = String(payload.part || '').trim();
    if (payload.is_completed !== undefined) ep.is_completed = parseBoolean(payload.is_completed);
    if (payload.recap_note !== undefined) ep.recap_note = String(payload.recap_note).trim();
    if (payload.raw_url !== undefined && String(payload.raw_url).trim() !== String(ep.raw_url)) {
      ep.raw_url = String(payload.raw_url).trim();
      ep.canonical_url = preResolvedCanonical || canonicalizeFacebookUrl(ep.raw_url);
    }

    epSheet.getRange(rowIndex, 1, 1, SHEET_SCHEMAS.Episodes.length).setValues([objectToRow('Episodes', ep)]);
    return { episode: ep };
  });
}

/**
 * Syncs watch progress for an episode and updates parent movie's last_watched_at & current_episode_id.
 */
function dbSyncProgress(payload) {
  return withWriteLock(function() {
    var epSheet = getSheetOrInit('Episodes');
    var epId = String(payload.episode_id || '');
    var rowIndex = findRowIndexById(epSheet, epId);
    if (rowIndex < 0) throw new Error('Không tìm thấy tập phim để lưu tiến độ');

    var existingRow = epSheet.getRange(rowIndex, 1, 1, SHEET_SCHEMAS.Episodes.length).getValues()[0];
    var ep = {};
    SHEET_SCHEMAS.Episodes.forEach(function(k, idx) {
      ep[k] = existingRow[idx] instanceof Date ? existingRow[idx].toISOString() : existingRow[idx];
    });

    var now = nowIso();
    var clientTime = payload.client_updated_at ? new Date(payload.client_updated_at).getTime() : Date.now();
    var serverTime = ep.last_watched_at ? new Date(ep.last_watched_at).getTime() : 0;

    var incomingSec = Math.max(0, Math.floor(parseNumber(payload.current_time_sec, ep.current_time_sec)));
    var savedSec = Math.max(0, Math.floor(parseNumber(ep.current_time_sec, 0)));
    var incomingDeviceId = String(payload.device_id || '').trim();
    var incomingDeviceName = String(payload.device_name || '').trim();
    var savedDeviceId = String(ep.last_device_id || '').trim();
    var isManualEdit = payload.reason === 'manual';

    // Guard 1: Never accidentally reset a saved timestamp back to 00:00 unless explicitly requested
    if (incomingSec === 0 && savedSec > 0 && !payload.allow_zero) {
      return {
        episode: ep,
        conflictResolved: 'kept_saved_nonzero'
      };
    }

    // Guard 2 (Smart Session Guard): If a forgotten old tab on another device tries to overwrite
    // a higher progress from the latest active device (and it's not a manual edit), block it and return newer state!
    if (
      !isManualEdit &&
      savedDeviceId &&
      incomingDeviceId &&
      incomingDeviceId !== savedDeviceId &&
      savedSec > incomingSec + 5
    ) {
      return {
        episode: ep,
        conflictResolved: 'other_device_ahead',
        serverTime: now
      };
    }

    // Guard 3: Prioritize the highest / latest valid progress across devices unless manually forced
    if (!payload.force && !isManualEdit && serverTime > 0 && clientTime > 0 && serverTime > clientTime + 5000 && savedSec >= incomingSec) {
      return {
        episode: ep,
        conflictResolved: 'server_newer_higher',
        serverTime: now
      };
    }

    ep.current_time_sec = incomingSec;
    if (payload.duration_sec !== undefined && parseNumber(payload.duration_sec, 0) > 0) {
      ep.duration_sec = Math.floor(parseNumber(payload.duration_sec, 0));
    }
    if (payload.is_completed !== undefined) {
      ep.is_completed = parseBoolean(payload.is_completed);
    } else if (ep.duration_sec > 60 && ep.current_time_sec >= ep.duration_sec - 20) {
      ep.is_completed = true;
    }
    ep.last_watched_at = now;
    if (incomingDeviceId) ep.last_device_id = incomingDeviceId;
    if (incomingDeviceName) ep.last_device_name = incomingDeviceName;
    if (payload.recap_note !== undefined) ep.recap_note = String(payload.recap_note).trim();

    epSheet.getRange(rowIndex, 1, 1, SHEET_SCHEMAS.Episodes.length).setValues([objectToRow('Episodes', ep)]);

    // Update parent movie's current_episode_id, status, and last_watched_at
    var movSheet = getSheetOrInit('Movies');
    var movRow = findRowIndexById(movSheet, ep.movie_id);
    var updatedMovie = null;
    if (movRow > 0) {
      var movValues = movSheet.getRange(movRow, 1, 1, SHEET_SCHEMAS.Movies.length).getValues()[0];
      var mov = {};
      SHEET_SCHEMAS.Movies.forEach(function(k, idx) {
        mov[k] = movValues[idx] instanceof Date ? movValues[idx].toISOString() : movValues[idx];
      });
      mov.current_episode_id = ep.episode_id;
      mov.last_watched_at = now;
      if (mov.status === 'plan_to_watch' || mov.status === 'paused') {
        mov.status = 'watching';
      }
      movSheet.getRange(movRow, 1, 1, SHEET_SCHEMAS.Movies.length).setValues([objectToRow('Movies', mov)]);
      updatedMovie = mov;
    }

    return {
      episode: ep,
      movie: updatedMovie,
      serverTime: now
    };
  });
}

/**
 * Deletes a movie along with its episodes and bookmarks.
 */
function dbDeleteMovie(movieId) {
  return withWriteLock(function() {
    var movSheet = getSheetOrInit('Movies');
    var movRow = findRowIndexById(movSheet, movieId);
    if (movRow > 0) {
      movSheet.deleteRow(movRow);
    }

    var epSheet = getSheetOrInit('Episodes');
    var episodes = readTable('Episodes');
    var deletedEpIds = {};

    // Delete episodes from bottom to top to preserve row indices
    for (var i = episodes.length - 1; i >= 0; i--) {
      if (episodes[i].movie_id === String(movieId)) {
        deletedEpIds[episodes[i].episode_id] = true;
        var epRow = findRowIndexById(epSheet, episodes[i].episode_id);
        if (epRow > 0) epSheet.deleteRow(epRow);
      }
    }

    // Delete related bookmarks
    var bmSheet = getSheetOrInit('Bookmarks');
    var bookmarks = readTable('Bookmarks');
    for (var j = bookmarks.length - 1; j >= 0; j--) {
      if (deletedEpIds[bookmarks[j].episode_id]) {
        var bmRow = findRowIndexById(bmSheet, bookmarks[j].bookmark_id);
        if (bmRow > 0) bmSheet.deleteRow(bmRow);
      }
    }

    return { deletedMovieId: movieId };
  });
}

/**
 * Deletes a single episode and its bookmarks.
 */
function dbDeleteEpisode(episodeId) {
  return withWriteLock(function() {
    var epSheet = getSheetOrInit('Episodes');
    var epRow = findRowIndexById(epSheet, episodeId);
    if (epRow > 0) {
      epSheet.deleteRow(epRow);
    }

    var bmSheet = getSheetOrInit('Bookmarks');
    var bookmarks = readTable('Bookmarks');
    for (var j = bookmarks.length - 1; j >= 0; j--) {
      if (bookmarks[j].episode_id === String(episodeId)) {
        var bmRow = findRowIndexById(bmSheet, bookmarks[j].bookmark_id);
        if (bmRow > 0) bmSheet.deleteRow(bmRow);
      }
    }

    return { deletedEpisodeId: episodeId };
  });
}

/**
 * Adds a timestamp bookmark for an episode.
 */
function dbAddBookmark(payload) {
  return withWriteLock(function() {
    var bmSheet = getSheetOrInit('Bookmarks');
    var bm = {
      bookmark_id: generateId('bm'),
      episode_id: String(payload.episode_id || ''),
      time_sec: Math.max(0, Math.floor(parseNumber(payload.time_sec, 0))),
      note: String(payload.note || 'Đoạn hay').trim(),
      created_at: nowIso()
    };
    if (!bm.episode_id) throw new Error('Thiếu episode_id');
    bmSheet.appendRow(objectToRow('Bookmarks', bm));
    return { bookmark: bm };
  });
}

/**
 * Batch imports movies and episodes from Excel/CSV payload.
 * - Matches existing movies by normalized title (case-insensitive) to merge new episodes cleanly.
 * - Skips duplicate episode URLs already present in the movie.
 * - Uses bulk setValues() for fast writes inside LockService.
 */
function dbImportBatch(payload) {
  var groups = Array.isArray(payload.movies) ? payload.movies : [];
  if (groups.length === 0) {
    throw new Error('Không có dữ liệu phim hợp lệ để nhập.');
  }

  var shouldResolveRedirects = payload.resolve_redirects !== false;
  var shouldFetchPosters = Boolean(payload.fetch_posters);
  var MAX_POSTER_FETCHES = 12; // Guard against GAS execution timeout
  var posterFetchCount = 0;

  // Pre-resolve URLs and posters OUTSIDE ScriptLock so batch imports never starve other requests
  var preparedGroups = groups.map(function(g) {
    var epList = Array.isArray(g.episodes) ? g.episodes : [];
    var preparedEps = [];
    for (var j = 0; j < epList.length; j++) {
      var epItem = epList[j];
      var rawUrl = String((epItem && epItem.raw_url) || '').trim();
      if (!rawUrl) continue;
      if (!/^https?:\/\//i.test(rawUrl)) rawUrl = 'https://' + rawUrl;
      var canonicalUrl = shouldResolveRedirects
        ? resolveFacebookVideoUrl(rawUrl).canonicalUrl
        : canonicalizeFacebookUrl(rawUrl);
      preparedEps.push({
        raw_url: rawUrl,
        canonical_url: canonicalUrl || rawUrl,
        episode_number: epItem.episode_number,
        title: epItem.title,
        part: epItem.part
      });
    }
    var prePoster = String(g.poster_url || '').trim();
    if (!prePoster && shouldFetchPosters && posterFetchCount < MAX_POSTER_FETCHES && preparedEps.length > 0) {
      prePoster = fetchFacebookOgImage(preparedEps[0].canonical_url || preparedEps[0].raw_url);
      posterFetchCount += 1;
    }
    return {
      title: g.title,
      type: g.type,
      tags: g.tags,
      status: g.status,
      is_favorite: g.is_favorite,
      notes: g.notes,
      poster_url: prePoster,
      episodes: preparedEps
    };
  });

  return withWriteLock(function() {
    var movSheet = getSheetOrInit('Movies');
    var epSheet = getSheetOrInit('Episodes');

    var existingMovies = readTable('Movies');
    var existingEpisodes = readTable('Episodes');

    // Index existing movies by normalized title
    var movieByKey = {};
    existingMovies.forEach(function(m) {
      var key = String(m.title || '').trim().toLowerCase().replace(/\s+/g, ' ');
      if (key) movieByKey[key] = m;
    });

    // Index existing episode URLs and max episode number per movie_id
    var epUrlSetByMovie = {};
    var maxEpNumByMovie = {};
    existingEpisodes.forEach(function(ep) {
      var mid = ep.movie_id;
      if (!epUrlSetByMovie[mid]) epUrlSetByMovie[mid] = {};
      if (ep.raw_url) epUrlSetByMovie[mid][String(ep.raw_url).trim()] = true;
      if (ep.canonical_url) epUrlSetByMovie[mid][String(ep.canonical_url).trim()] = true;
      var num = parseNumber(ep.episode_number, 0);
      if (!maxEpNumByMovie[mid] || num > maxEpNumByMovie[mid]) {
        maxEpNumByMovie[mid] = num;
      }
    });

    var now = nowIso();
    var newMovieRows = [];
    var newEpisodeRows = [];
    var createdMoviesCount = 0;
    var mergedMoviesCount = 0;
    var addedEpisodesCount = 0;
    var skippedDuplicatesCount = 0;

    for (var i = 0; i < preparedGroups.length; i++) {
      var g = preparedGroups[i];
      var title = String(g.title || '').trim();
      var epList = Array.isArray(g.episodes) ? g.episodes : [];
      if (!title || epList.length === 0) continue;

      var normKey = title.toLowerCase().replace(/\s+/g, ' ');
      var existingMov = movieByKey[normKey];
      var isNewMovie = !existingMov;
      var movieId = isNewMovie ? generateId('mov') : existingMov.movie_id;

      if (!epUrlSetByMovie[movieId]) epUrlSetByMovie[movieId] = {};
      if (!maxEpNumByMovie[movieId]) maxEpNumByMovie[movieId] = 0;

      var movieAddedEps = [];
      for (var j = 0; j < epList.length; j++) {
        var epItem = epList[j];
        var rawUrl = epItem.raw_url;
        var canonicalUrl = epItem.canonical_url;

        if (epUrlSetByMovie[movieId][rawUrl] || (canonicalUrl && epUrlSetByMovie[movieId][canonicalUrl])) {
          skippedDuplicatesCount += 1;
          continue;
        }

        epUrlSetByMovie[movieId][rawUrl] = true;
        if (canonicalUrl) epUrlSetByMovie[movieId][canonicalUrl] = true;

        var parsedNum = parseNumber(epItem.episode_number, 0);
        if (parsedNum <= 0) {
          maxEpNumByMovie[movieId] += 1;
          parsedNum = maxEpNumByMovie[movieId];
        } else if (parsedNum > maxEpNumByMovie[movieId]) {
          maxEpNumByMovie[movieId] = parsedNum;
        }

        var isSingleDefault = isNewMovie && g.type === 'single' && epList.length === 1;
        var epTitle = String(epItem.title || '').trim() || (isSingleDefault ? 'Full' : ('Tập ' + parsedNum));
        var epPart = epItem.part !== undefined && epItem.part !== null ? String(epItem.part).trim() : '';

        var epObj = {
          episode_id: generateId('ep'),
          movie_id: movieId,
          episode_number: parsedNum,
          title: epTitle,
          raw_url: rawUrl,
          canonical_url: canonicalUrl || rawUrl,
          current_time_sec: 0,
          duration_sec: 0,
          is_completed: false,
          last_watched_at: '',
          last_device_id: '',
          last_device_name: '',
          recap_note: '',
          part: epPart
        };

        movieAddedEps.push(epObj);
        newEpisodeRows.push(objectToRow('Episodes', epObj));
        addedEpisodesCount += 1;
      }

      if (isNewMovie && movieAddedEps.length > 0) {
        var posterUrl = String(g.poster_url || '').trim();

        var looksLikeSeries =
          movieAddedEps.length > 1 ||
          /tập|tap|ep|phần|phan/i.test(String(movieAddedEps[0].title || ''));
        var inferredType = g.type === 'series' || g.type === 'single'
          ? g.type
          : (looksLikeSeries ? 'series' : 'single');

        var movObj = {
          movie_id: movieId,
          title: title,
          type: inferredType,
          poster_url: posterUrl,
          tags: String(g.tags || '').trim(),
          status: g.status || 'plan_to_watch',
          is_favorite: parseBoolean(g.is_favorite),
          current_episode_id: movieAddedEps[0].episode_id,
          last_watched_at: '',
          created_at: now,
          notes: String(g.notes || '').trim()
        };

        movieByKey[normKey] = movObj;
        newMovieRows.push(objectToRow('Movies', movObj));
        createdMoviesCount += 1;
      } else if (!isNewMovie && movieAddedEps.length > 0) {
        mergedMoviesCount += 1;
        // Upgrade existing 'single' movie to 'series' if it now has multiple episodes
        if (existingMov.type !== 'series') {
          var movRowIdx = findRowIndexById(movSheet, movieId);
          if (movRowIdx > 0) {
            var typeCol = SHEET_SCHEMAS.Movies.indexOf('type') + 1;
            movSheet.getRange(movRowIdx, typeCol).setValue('series');
          }
        }
      }
    }

    if (newMovieRows.length > 0) {
      var movStart = movSheet.getLastRow() + 1;
      movSheet.getRange(movStart, 1, newMovieRows.length, SHEET_SCHEMAS.Movies.length).setValues(newMovieRows);
    }

    if (newEpisodeRows.length > 0) {
      var epStart = epSheet.getLastRow() + 1;
      epSheet.getRange(epStart, 1, newEpisodeRows.length, SHEET_SCHEMAS.Episodes.length).setValues(newEpisodeRows);
    }

    return {
      summary: {
        createdMovies: createdMoviesCount,
        mergedMovies: mergedMoviesCount,
        addedEpisodes: addedEpisodesCount,
        skippedDuplicates: skippedDuplicatesCount
      },
      bootstrap: dbGetBootstrap()
    };
  });
}

/**
 * Lightweight heartbeat payload for zero-lag cross-device sync (45s polling).
 * Returns the globally most recently watched movie/episode plus the currently viewed movie's latest episode.
 */
function dbGetHeartbeat(payload) {
  initDatabase();
  var movies = readTable('Movies');
  var episodes = readTable('Episodes');

  var latestMovie = null;
  var latestMovieTime = 0;
  for (var i = 0; i < movies.length; i++) {
    var m = movies[i];
    if (!m.last_watched_at) continue;
    var t = new Date(m.last_watched_at).getTime();
    if (t > latestMovieTime) {
      latestMovieTime = t;
      latestMovie = m;
    }
  }

  var latestEpisode = null;
  if (latestMovie) {
    for (var j = 0; j < episodes.length; j++) {
      if (episodes[j].episode_id === latestMovie.current_episode_id) {
        latestEpisode = episodes[j];
        break;
      }
    }
  }

  var activeMovie = null;
  var activeEpisode = null;
  var activeMovieId = payload && payload.active_movie_id ? String(payload.active_movie_id) : '';
  if (activeMovieId) {
    for (var k = 0; k < movies.length; k++) {
      if (movies[k].movie_id === activeMovieId) {
        activeMovie = movies[k];
        break;
      }
    }
    if (activeMovie && activeMovie.current_episode_id) {
      for (var n = 0; n < episodes.length; n++) {
        if (episodes[n].episode_id === activeMovie.current_episode_id) {
          activeEpisode = episodes[n];
          break;
        }
      }
    }
  }

  return {
    latestMovie: latestMovie,
    latestEpisode: latestEpisode,
    activeMovie: activeMovie,
    activeEpisode: activeEpisode,
    serverTime: nowIso()
  };
}

/**
 * Deletes a bookmark.
 */
function dbDeleteBookmark(bookmarkId) {
  return withWriteLock(function() {
    var bmSheet = getSheetOrInit('Bookmarks');
    var bmRow = findRowIndexById(bmSheet, bookmarkId);
    if (bmRow > 0) {
      bmSheet.deleteRow(bmRow);
    }
    return { deletedBookmarkId: bookmarkId };
  });
}
