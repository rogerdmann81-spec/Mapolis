// assets/shared.js
// Mapolis shared data layer — loaded by both play/index.html and admin/index.html

// ─── Supabase constants ────────────────────────────────────────────────────

function _sanitizeSupabaseUrl(url) {
  if (!url || typeof url !== 'string') return 'https://tbibeuwpollcrlvowcpg.supabase.co';
  return url.trim().replace(/\/rest\/v1\/?$/, '').replace(/\/+$/, '');
}

const SUPABASE_URL = _sanitizeSupabaseUrl((typeof window !== 'undefined' && window.ENV && window.ENV.SUPABASE_URL) || 'https://tbibeuwpollcrlvowcpg.supabase.co');
const SUPABASE_KEY = (typeof window !== 'undefined' && window.ENV && window.ENV.SUPABASE_ANON_KEY) || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRiaWJldXdwb2xsY3Jsdm93Y3BnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzYxODg5MTUsImV4cCI6MjA5MTc2NDkxNX0.2fIzL1Fn0aKLwCfOjOMXXQV-3WtvbwY4YoanJJ-Vys8';

if (typeof window !== 'undefined') {
  window.SUPABASE_URL = SUPABASE_URL;
  window.SUPABASE_KEY = SUPABASE_KEY;
}

const SYNC_QUEUE_KEY = 'nsg_syncQueue';
const LEADERBOARD_CACHE_KEY = 'nsg_leaderboard_cache';
const LEADERBOARD_TS_KEY = 'nsg_leaderboard_ts';

// ─── Avatar Sanitization (Stored XSS Prevention) ───────────────────────────

function sanitizeAvatarSvgUrl(val) {
  if (typeof val !== 'string') return null;
  const s = val.trim();
  if (!/^data:image\/svg\+xml;charset=utf-8,[A-Za-z0-9\-_.!~*'()%]+$/.test(s)) {
    return null;
  }
  try {
    const decoded = decodeURIComponent(s.slice('data:image/svg+xml;charset=utf-8,'.length));
    if (!/^\s*<svg[\s>]/i.test(decoded)) return null;
    if (/<script\b|javascript:|on[a-z]+\s*=|<foreignObject\b/i.test(decoded)) return null;
  } catch (e) {
    return null;
  }
  return s;
}

function escapeAvatarHtml(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ─── Supabase helpers ──────────────────────────────────────────────────────

function isSupabaseConfigured() {
  return SUPABASE_URL !== 'https://your-project.supabase.co'
    && SUPABASE_KEY !== 'your-anon-key-here';
}

function isBrowserOnline() {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

function supabaseHeaders() {
  return {
    'Content-Type': 'application/json',
    'apikey': SUPABASE_KEY,
    'Authorization': 'Bearer ' + SUPABASE_KEY,
    'Prefer': 'resolution=merge-duplicates'
  };
}

let _supabaseClient = null;
function getSupabase() {
  if (!_supabaseClient && typeof window !== 'undefined' && window.supabase) {
    _supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  }
  return _supabaseClient;
}

// ─── Auth session storage ──────────────────────────────────────────────────

const AUTH_SESSION_KEY = 'mapolis_auth_session';
let _memorySession = null;

function _getSession() {
  try {
    const raw = localStorage.getItem(AUTH_SESSION_KEY);
    return raw ? JSON.parse(raw) : _memorySession;
  } catch (e) { return _memorySession; }
}

function _saveSession(session) {
  _memorySession = session;
  try { localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(session)); }
  catch (e) { console.warn('[auth] Failed to save session to localStorage, using memory:', e); }
}

function _clearSession() {
  _memorySession = null;
  try { localStorage.removeItem(AUTH_SESSION_KEY); } catch (e) {}
}

// Headers using the live access token when available, falls back to anon key.
function authedHeaders() {
  const session = _getSession();
  const bearer = (session && session.access_token) ? session.access_token : SUPABASE_KEY;
  return {
    'Content-Type': 'application/json',
    'apikey': SUPABASE_KEY,
    'Authorization': 'Bearer ' + bearer
  };
}

// ─── Auth functions (Step 5.1 + 5.2.1) ─────────────────────────────────────

// Sign in anonymously (students). Returns auth.uid() string or throws.
// Reuses the stored session if its access token is still valid; otherwise
// attempts a refresh using the stored refresh_token; otherwise mints a new
// anonymous session.
async function signInAnonymous() {
  if (!isSupabaseConfigured()) throw new Error('Supabase not configured');

  const existing = _getSession();
  if (existing && existing.user && existing.user.id) {
    const nowSec = Math.floor(Date.now() / 1000);
    const buffer = 60; // refresh if within 60s of expiry
    if (existing.expires_at && existing.expires_at > nowSec + buffer) {
      return existing.user.id; // token still valid
    }
    if (existing.refresh_token) {
      try {
        const rr = await fetch(SUPABASE_URL + '/auth/v1/token?grant_type=refresh_token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_KEY },
          body: JSON.stringify({ refresh_token: existing.refresh_token })
        });
        if (rr.ok) {
          const refreshed = await rr.json();
          _saveSession(refreshed);
          return refreshed.user.id;
        }
        console.warn('[signInAnonymous] refresh rejected (' + rr.status + '), creating new anonymous session');
      } catch (e) {
        console.warn('[signInAnonymous] refresh threw, creating new anonymous session:', e);
      }
    }
    _clearSession(); // stale session unusable — fall through to fresh signup
  }

  const resp = await fetch(SUPABASE_URL + '/auth/v1/signup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_KEY },
    body: JSON.stringify({})
  });

  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error('[signInAnonymous] ' + (err.message || resp.status));
  }

  const session = await resp.json();
  _saveSession(session);
  return session.user.id;
}

// Ensures an active session exists (valid token or anonymous session).
// Returns the access_token or null.
async function ensureAuthSession() {
  if (!isSupabaseConfigured()) return null;
  const sess = _getSession();
  const nowSec = Math.floor(Date.now() / 1000);
  if (sess && sess.access_token && sess.expires_at && sess.expires_at > nowSec + 30) {
    return sess.access_token;
  }
  try {
    await signInAnonymous();
    const fresh = _getSession();
    return (fresh && fresh.access_token) || null;
  } catch (e) {
    console.warn('[ensureAuthSession] error establishing session:', e);
    return null;
  }
}

// Sign in with email + password (educators and admins). Returns auth.uid() or throws.
async function signInWithEmail(email, password) {
  if (!isSupabaseConfigured()) throw new Error('Supabase not configured');

  const resp = await fetch(SUPABASE_URL + '/auth/v1/token?grant_type=password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_KEY },
    body: JSON.stringify({ email, password })
  });

  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error('[signInWithEmail] ' + (err.message || resp.status));
  }

  const session = await resp.json();
  _saveSession(session);
  return session.user.id;
}

// Sign out. Clears local session regardless of network result.
async function signOut() {
  const session = _getSession();
  if (session && session.access_token && isSupabaseConfigured()) {
    try {
      await fetch(SUPABASE_URL + '/auth/v1/logout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': SUPABASE_KEY,
          'Authorization': 'Bearer ' + session.access_token
        }
      });
    } catch (e) {
      console.warn('[signOut] Network error, session cleared locally:', e);
    }
  }
  _clearSession();
}

async function completeRecoverySession(accessToken, refreshToken) {
  if (!isSupabaseConfigured()) throw new Error('Supabase not configured');
  if (!accessToken) throw new Error('Missing recovery token');
  const resp = await fetch(SUPABASE_URL + '/auth/v1/user', {
    method: 'GET',
    headers: {
      'apikey': SUPABASE_KEY,
      'Authorization': 'Bearer ' + accessToken
    }
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error(err.message || err.msg || ('Recovery session invalid (' + resp.status + ')'));
  }
  const user = await resp.json();
  const session = {
    access_token: accessToken,
    refresh_token: refreshToken || null,
    user: user
  };
  _saveSession(session);
  return session;
}

async function updateAuthPassword(newPassword) {
  if (!isSupabaseConfigured()) throw new Error('Supabase not configured');
  const session = _getSession();
  if (!session || !session.access_token) throw new Error('No active session');
  const resp = await fetch(SUPABASE_URL + '/auth/v1/user', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'apikey': SUPABASE_KEY,
      'Authorization': 'Bearer ' + session.access_token
    },
    body: JSON.stringify({ password: newPassword })
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error(err.message || err.msg || ('Could not update password (' + resp.status + ')'));
  }
  const updatedUser = await resp.json().catch(() => null);
  if (updatedUser && updatedUser.id) {
    session.user = updatedUser;
    _saveSession(session);
  }
  return { ok: true, user: updatedUser || session.user };
}

async function sendPasswordResetEmail(email, redirectTo) {
  if (!isSupabaseConfigured()) throw new Error('Supabase not configured');
  const qs = redirectTo ? ('?redirect_to=' + encodeURIComponent(redirectTo)) : '';
  const resp = await fetch(SUPABASE_URL + '/auth/v1/recover' + qs, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'apikey': SUPABASE_KEY
    },
    body: JSON.stringify({ email })
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error(err.message || err.msg || ('Could not send reset email (' + resp.status + ')'));
  }
  return { ok: true };
}

// Generates an RFC 4122 v4 UUID. Prefers crypto.randomUUID() (all modern
// browsers, secure context). Falls back to Math.random-based shim only if
// crypto.randomUUID is unavailable.
function mapolisUUID() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    var r = Math.random() * 16 | 0;
    return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
  });
}

// Step 5.2.1 — persist a newly created profile to Supabase via the
// create_profile RPC. SECURITY DEFINER function reads auth_uid from
// auth.uid(), so we don't pass it. Returns the new player_id on success,
// throws on failure (e.g. handle_taken, network error, not_authenticated).
async function createProfile(opts) {
  if (!isSupabaseConfigured()) throw new Error('Supabase not configured');
  if (!opts || !opts.playerId || !opts.handle) {
    throw new Error('[createProfile] missing required fields');
  }
  await ensureAuthSession();

  const resp = await fetch(SUPABASE_URL + '/rest/v1/rpc/create_profile', {
    method: 'POST',
    headers: authedHeaders(),
    body: JSON.stringify({
      p_player_id: opts.playerId,
      p_handle: opts.handle,
      p_birth_year: opts.birthYear || null,
      p_country: opts.country || null,
      p_parent_email: opts.parentEmail || null,
      p_password_hash: opts.passwordHash || null,
      p_consent_age: opts.consentAge || null
    })
  });

  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error('[createProfile] ' + (err.message || err.code || resp.status));
  }

  return await resp.json(); // returns the player_id UUID
}

// Returns { id, authUid, isAdmin } for the current session, or null if not signed in.
async function getCurrentUser() {
  const session = _getSession();
  if (!session || !session.user || !session.user.id) return null;

  const authUid = session.user.id;
  const jwtAdmin = Boolean(
    session.user.app_metadata && session.user.app_metadata.role === 'admin'
  );
  if (!isSupabaseConfigured()) return { id: null, authUid, isAdmin: jwtAdmin };

  try {
    const url = SUPABASE_URL
      + '/rest/v1/profiles?auth_uid=eq.' + encodeURIComponent(authUid)
      + '&select=player_id,is_admin&limit=1';

    const resp = await fetch(url, { headers: authedHeaders() });
    if (!resp.ok) return { id: null, authUid, isAdmin: jwtAdmin };

    const rows = await resp.json();
    if (!rows.length) return { id: null, authUid, isAdmin: jwtAdmin };

    return {
      id: rows[0].player_id,
      authUid,
      isAdmin: jwtAdmin || rows[0].is_admin === true
    };
  } catch (e) {
    console.warn('[getCurrentUser] Lookup failed:', e);
    return { id: null, authUid, isAdmin: jwtAdmin };
  }
}

// ─── syncStore ─────────────────────────────────────────────────────────────

const syncStore = {

  async fetchAllProfiles() {
    if (!isSupabaseConfigured() || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      return (typeof allProfiles !== 'undefined') ? allProfiles : [];
    }
    const session = _getSession();
    if (!session || !session.access_token || !session.user || session.user.is_anonymous !== false) {
      return [];
    }
    try {
      const url = SUPABASE_URL + '/rest/v1/profiles?select=*&order=created_at.desc';
      const resp = await fetch(url, {
        method: 'GET',
        headers: authedHeaders()
      });
      if (!resp.ok) throw new Error('fetchAllProfiles status ' + resp.status);
      const rows = await resp.json();
      return rows.map(r => this._mapRowToProfile(r, r.auth_uid));
    } catch (e) {
      console.warn('[syncStore.fetchAllProfiles] Error:', e);
      return (typeof allProfiles !== 'undefined') ? allProfiles : [];
    }
  },


  save(key, data) {
    try {
      localStorage.setItem('nsg_' + key, JSON.stringify(data));
    } catch (e) {
      console.warn('[syncStore] localStorage write failed:', e);
    }
  },

  load(key) {
    try {
      const raw = localStorage.getItem('nsg_' + key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      console.warn('[syncStore] localStorage read failed:', e);
      return null;
    }
  },

  _mapRowToProfile(row, authUid) {
    return {
      id: row.player_id,
      handle: row.handle || '',
      birthYear: row.birth_year || null,
      country: row.country || '',
      stats: row.stats || { cr: 0, totalAnswered: 0, totalCorrect: 0 },
      badges: row.badges || [],
      accessories: row.accessories || [],
      avatar: { face: row.avatar_face || '🧑', selections: row.avatar_selections || null, svg: sanitizeAvatarSvgUrl(row.avatar_svg) },
      unlockedAvatar: row.unlocked_avatar || null,
      linkCode: row.link_code || null,
      passwordHash: row.password_hash || null,
      parentEmail: row.parent_email || null,
      parentConsentStatus: (row.stats && row.stats.parentConsentStatus) || null,
      parentConsentVerifiedAt: (row.stats && row.stats.parentConsentVerifiedAt) || null,
      localOnly: false,
      _syncedFromCloud: true,
      auth_uid: authUid,
      frozen: row.frozen === true,
      isAdmin: row.is_admin === true,
      createdAt: row.created_at || new Date().toISOString(),
      updatedAt: row.updated_at || row.created_at || new Date().toISOString()
    };
  },

  async fetchPublicProfile(playerId) {
    if (!isBrowserOnline() || !isSupabaseConfigured() || !playerId) return null;
    try {
      const pubResp = await fetch(SUPABASE_URL + '/rest/v1/rpc/get_public_profile', {
        method: 'POST',
        headers: authedHeaders(),
        body: JSON.stringify({ p_player_id: playerId })
      });
      if (pubResp.ok) {
        const pubRow = await pubResp.json();
        if (pubRow && pubRow.player_id) {
          return this._mapRowToProfile(pubRow, null);
        }
      }
    } catch (e) {
      console.warn('[syncStore] fetchPublicProfile error:', e);
    }
    return null;
  },

  async fetchProfiles(authUid, localProfileIds = []) {
    if (!isBrowserOnline() || !isSupabaseConfigured()) return null;
    try {
      await ensureAuthSession();
      const session = _getSession();
      const effectiveAuthUid = (session && session.user && session.user.id) || authUid || null;
      const ownedCols = 'player_id,auth_uid,handle,country,birth_year,stats,cr,badges,accessories,avatar_face,avatar_svg,avatar_selections,unlocked_avatar,parent_email,frozen,is_admin,created_at,updated_at';
      const validIds = Array.isArray(localProfileIds) ? localProfileIds.filter(Boolean) : [];
      if (!effectiveAuthUid && validIds.length === 0) return null;

      const results = [];
      const seenIds = new Set();

      // 1. Fetch profiles owned by the current authenticated session (safe to include owner's parent_email)
      if (effectiveAuthUid) {
        const url = SUPABASE_URL + '/rest/v1/profiles?auth_uid=eq.' + encodeURIComponent(effectiveAuthUid) + '&select=' + ownedCols;
        const resp = await fetch(url, { headers: authedHeaders() });
        if (resp.ok) {
          const rows = await resp.json();
          if (Array.isArray(rows)) {
            for (const r of rows) {
              if (r && r.player_id && !seenIds.has(r.player_id)) {
                seenIds.add(r.player_id);
                results.push(this._mapRowToProfile(r, effectiveAuthUid));
              }
            }
          }
        } else {
          console.warn('[syncStore] fetchProfiles failed:', resp.status);
        }
      }

      // 2. For any local cached IDs belonging to a different device/auth_uid, fetch public non-PII fields only
      const missingIds = validIds.filter(id => !seenIds.has(id));
      if (missingIds.length > 0) {
        const publicProfiles = await Promise.all(missingIds.map(id => this.fetchPublicProfile(id)));
        for (const prof of publicProfiles) {
          if (prof && prof.id && !seenIds.has(prof.id)) {
            seenIds.add(prof.id);
            results.push(prof);
          }
        }
      }

      return results;
    } catch (e) {
      console.warn('[syncStore] fetchProfiles error:', e);
    }
    return null;
  },

  async fetchProfileById(playerId) {
    if (!isBrowserOnline() || !isSupabaseConfigured() || !playerId) return null;
    try {
      await ensureAuthSession();
      const session = _getSession();
      const sessionAuthUid = (session && session.user && session.user.id) || null;

      // Only query direct profiles columns (including owner's parent_email) when scoped to the signed-in owner
      if (sessionAuthUid) {
        const ownedCols = 'player_id,auth_uid,handle,country,birth_year,stats,cr,badges,accessories,avatar_face,avatar_svg,avatar_selections,unlocked_avatar,parent_email,frozen,is_admin,created_at,updated_at';
        const url = SUPABASE_URL + '/rest/v1/profiles?player_id=eq.' + encodeURIComponent(playerId) + '&auth_uid=eq.' + encodeURIComponent(sessionAuthUid) + '&select=' + ownedCols;
        const resp = await fetch(url, { headers: authedHeaders() });
        if (resp.ok) {
          const rows = await resp.json();
          if (rows && rows.length > 0) {
            return this._mapRowToProfile(rows[0], sessionAuthUid);
          }
        } else {
          console.warn('[syncStore] fetchProfileById owner lookup failed:', resp.status);
        }
      }

      // Fallback to safe public RPC when querying non-owned profiles (zero PII exposed)
      return await this.fetchPublicProfile(playerId);
    } catch (e) {
      console.warn('[syncStore] fetchProfileById error:', e);
    }
    return null;
  },

  async getOwnedAuthFlags(playerId) {
    if (!isBrowserOnline() || !isSupabaseConfigured() || !playerId) return null;
    try {
      await ensureAuthSession();
      const resp = await fetch(SUPABASE_URL + '/rest/v1/rpc/get_owned_profile_auth_flags', {
        method: 'POST',
        headers: authedHeaders(),
        body: JSON.stringify({ p_player_id: playerId })
      });
      if (!resp.ok) return null;
      const data = await resp.json().catch(() => null);
      if (!data || typeof data !== 'object') return null;
      return {
        owned: data.owned === true,
        has_password: data.has_password !== false,
        has_email: data.has_email === true
      };
    } catch (e) {
      console.warn('[syncStore] getOwnedAuthFlags error:', e);
      return null;
    }
  },

  async setInitialPassword(playerId, passwordHash) {
    if (!playerId || typeof passwordHash !== 'string' || passwordHash.trim().length < 16) {
      return { ok: false, error: 'Invalid password hash' };
    }
    if (!isBrowserOnline() || !isSupabaseConfigured()) {
      return { ok: false, offline: true, error: 'Offline or unconfigured' };
    }
    try {
      await ensureAuthSession();
      const resp = await fetch(SUPABASE_URL + '/rest/v1/rpc/set_initial_password', {
        method: 'POST',
        headers: authedHeaders(),
        body: JSON.stringify({
          p_player_id: playerId,
          p_password_hash: passwordHash
        })
      });
      if (!resp.ok) {
        const errText = await resp.text().catch(() => '');
        let msg = 'Could not save password';
        try {
          const parsed = JSON.parse(errText);
          msg = (parsed && (parsed.message || parsed.error || parsed.hint)) || msg;
        } catch (_) {
          if (errText) msg = errText;
        }
        return { ok: false, status: resp.status, error: msg };
      }
      const data = await resp.json().catch(() => ({ ok: true }));
      return { ok: true, data };
    } catch (e) {
      console.warn('[syncStore] setInitialPassword error:', e);
      return { ok: false, error: e && e.message ? e.message : 'Network error' };
    }
  },

  syncProfile(profile) {
    if (!profile || !profile.id) return;
    if (typeof window !== 'undefined' && window.MapolisCompliance && !window.MapolisCompliance.isCloudSyncAllowed(profile)) {
      return;
    }
    const entry = this._buildProfileRow(profile);
    this._enqueue({ table: 'profiles', payload: entry });
    this.processQueue();
  },

  syncClassroom(classroom) {
    this._enqueue({ table: 'classrooms', payload: classroom });
    this.processQueue();
  },

  syncClassroomMember(member) {
    this._enqueue({ table: 'classroom_members', payload: member });
    this.processQueue();
  },

  async deleteProfile(playerId) {
    if (!playerId) return false;
    if (isSupabaseConfigured() && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
      try {
        await ensureAuthSession();
        const resp = await fetch(SUPABASE_URL + '/rest/v1/rpc/delete_profile', {
          method: 'POST',
          headers: authedHeaders(),
          body: JSON.stringify({ p_player_id: playerId })
        });
        if (!resp.ok) {
          console.warn('[syncStore.deleteProfile] RPC returned status:', resp.status);
        } else {
          return true;
        }
      } catch (e) {
        console.warn('[syncStore.deleteProfile] Error calling delete_profile RPC:', e);
      }
    }
    return false;
  },

  async cleanupTestProfiles() {
    if (isSupabaseConfigured() && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
      try {
        await ensureAuthSession();
        const resp = await fetch(SUPABASE_URL + '/rest/v1/rpc/admin_cleanup_test_profiles', {
          method: 'POST',
          headers: authedHeaders()
        });
        if (resp.ok) {
          return await resp.json();
        }
      } catch (e) {
        console.warn('[syncStore.cleanupTestProfiles] Error:', e);
      }
    }
    return null;
  },

  async fetchLeaderboard() {
    if (isBrowserOnline() && isSupabaseConfigured()) {
      try {
        const qs = '?select=player_id,handle,country,stats,cr,birth_year,avatar_face,avatar_svg&order=cr.desc.nullslast&limit=100';
        const resp = await fetch(SUPABASE_URL + '/rest/v1/leaderboard_profiles' + qs, { headers: authedHeaders() });
        if (resp.ok) {
          const rows = await resp.json();
          const ts = Date.now();
          const payload = { data: rows, cached: false, timestamp: ts };
          localStorage.setItem(LEADERBOARD_CACHE_KEY, JSON.stringify(rows));
          localStorage.setItem(LEADERBOARD_TS_KEY, ts.toString());
          return payload;
        }
      } catch (e) {
        console.warn('[syncStore] Leaderboard fetch failed, using cache:', e);
      }
    }
    try {
      const cached = localStorage.getItem(LEADERBOARD_CACHE_KEY);
      const ts = localStorage.getItem(LEADERBOARD_TS_KEY);
      const rows = cached ? JSON.parse(cached) : [];
      return { data: rows, cached: true, timestamp: ts ? parseInt(ts, 10) : null };
    } catch (e) {
      return { data: [], cached: true, timestamp: null };
    }
  },

  async processQueue() {
    if (!isBrowserOnline() || !isSupabaseConfigured()) return;
    const queue = syncStore._getQueue();
    if (!queue.length) return;

    const remaining = [];
    for (const item of queue) {
      try {
        const url = SUPABASE_URL + '/rest/v1/' + item.table + (item.table === 'profiles' ? '?on_conflict=player_id' : '');
        const hdrs = authedHeaders();
        if (item.table === 'profiles') {
          hdrs['Prefer'] = 'resolution=merge-duplicates';
        }
        const resp = await fetch(url, {
          method: 'POST',
          headers: hdrs,
          body: JSON.stringify(item.payload)
        });
        if (!resp.ok) {
          console.warn('[syncStore] Sync failed for', item.table, resp.status);
          remaining.push(item);
        }
      } catch (e) {
        remaining.push(item);
      }
    }
    syncStore._saveQueue(remaining);
  },

  _buildProfileRow(p) {
    const row = {
      player_id: p.id,
      auth_uid: p.auth_uid || (typeof _getSession === 'function' && _getSession() && _getSession().user ? _getSession().user.id : null),
      handle: p.handle || null,
      country: p.country || null,
      birth_year: p.birthYear || null,
      stats: Object.assign({}, p.stats || {},
        p.parentConsentStatus ? { parentConsentStatus: p.parentConsentStatus } : {},
        p.parentConsentVerifiedAt ? { parentConsentVerifiedAt: p.parentConsentVerifiedAt } : {}
      ),
      cr: (p.stats && typeof p.stats.cr === 'number') ? p.stats.cr : 0,
      badges: p.badges || [],
      accessories: p.accessories || [],
      avatar_face: p.avatar && p.avatar.face ? p.avatar.face : null,
      avatar_svg: (p.avatar && p.avatar.svg) ? sanitizeAvatarSvgUrl(p.avatar.svg) : null,
      avatar_selections: p.avatar && p.avatar.selections ? p.avatar.selections : null,
      unlocked_avatar: p.unlockedAvatar || null,
      updated_at: new Date().toISOString()
    };
    if (p.linkCode) row.link_code = p.linkCode;
    if (p.passwordHash) row.password_hash = p.passwordHash;
    if (p.parentEmail) row.parent_email = p.parentEmail;
    return row;
  },

  _getQueue() {
    try {
      const raw = localStorage.getItem(SYNC_QUEUE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (e) { return []; }
  },
  _saveQueue(q) {
    try {
      localStorage.setItem(SYNC_QUEUE_KEY, JSON.stringify(q));
    } catch (e) { console.warn('[syncStore] Queue save failed:', e); }
  },
  _enqueue(item) {
    const queue = syncStore._getQueue();
    // Dedup: if updating the same profile, replace it.
    if (item.table === 'profiles') {
      const existing = queue.findIndex(q => q.table === 'profiles' && q.payload.player_id === item.payload.player_id);
      if (existing >= 0) {
        queue[existing] = item;
        syncStore._saveQueue(queue);
        return;
      }
    }
    queue.push(item);
    syncStore._saveQueue(queue);
  }
};


// ─── Profile Merge Engine ──────────────────────────────────────────────────
// Implements session-tracked delta merging for progress/stars and latest-timestamp
// precedence for cosmetics, preventing lost achievements across devices.
function mergeProfiles(local, remote) {
  if (!local && !remote) return null;
  if (!local) return remote;
  if (!remote) return local;

  const result = { ...remote, ...local };

  // 1. Resolve cosmetics by updatedAt timestamp (newest equipped look wins)
  const localTs = local.updatedAt ? new Date(local.updatedAt).getTime() : 0;
  const remoteTs = remote.updatedAt ? new Date(remote.updatedAt).getTime() : 0;
  if (remoteTs > localTs) {
    result.avatar = remote.avatar || local.avatar;
    result.handle = remote.handle || local.handle;
    result.country = remote.country || local.country;
    result.birthYear = remote.birthYear || local.birthYear;
    result.parentEmail = remote.parentEmail || local.parentEmail || null;
  } else {
    result.avatar = local.avatar || remote.avatar;
    result.handle = local.handle || remote.handle;
    result.country = local.country || remote.country;
    result.birthYear = local.birthYear || remote.birthYear;
    result.parentEmail = local.parentEmail || remote.parentEmail || null;
  }
  result.passwordHash = local.passwordHash || remote.passwordHash || null;
  result.updatedAt = new Date(Math.max(localTs, remoteTs, Date.now())).toISOString();

  // 2. Badges: Strict Set Union (an earned badge is NEVER lost)
  const badgeSet = new Set([...(local.badges || []), ...(remote.badges || [])]);
  result.badges = Array.from(badgeSet);

  // 3. Accessories: Strict Set Union
  const accSet = new Set([...(local.accessories || []), ...(remote.accessories || [])]);
  result.accessories = Array.from(accSet);

  // 4. Store Unlocks (unlockedAvatar types & packs): Object Union
  const lTypes = (local.unlockedAvatar && local.unlockedAvatar.types) || {};
  const rTypes = (remote.unlockedAvatar && remote.unlockedAvatar.types) || {};
  const lPacks = (local.unlockedAvatar && local.unlockedAvatar.packs) || {};
  const rPacks = (remote.unlockedAvatar && remote.unlockedAvatar.packs) || {};
  result.unlockedAvatar = {
    types: { ...rTypes, ...lTypes },
    packs: { ...rPacks, ...lPacks }
  };

  // 5. Stats Reconciliation
  const lStats = local.stats || {};
  const rStats = remote.stats || {};
  const mergedStats = { ...rStats, ...lStats };

  // A. Mastered cards/territories: Union
  mergedStats.mastered = { ...(rStats.mastered || {}), ...(lStats.mastered || {}) };

  // B. Day History (Heatmap): Deduplicated date set union, sorted
  const daySet = new Set([...(lStats.dayHistory || []), ...(rStats.dayHistory || [])]);
  mergedStats.dayHistory = Array.from(daySet).sort();

  // C. High water marks for single-best records
  mergedStats.bestStreak = Math.max(lStats.bestStreak || 0, rStats.bestStreak || 0);

  // D. H2H stats merge
  const lH2H = lStats.h2h || {};
  const rH2H = rStats.h2h || {};
  mergedStats.h2h = {
    ...rH2H,
    ...lH2H,
    rating: (remoteTs > localTs ? (rH2H.rating ?? lH2H.rating) : (lH2H.rating ?? rH2H.rating)) ?? 1200,
    matches: Math.max(lH2H.matches || 0, rH2H.matches || 0),
    wins: Math.max(lH2H.wins || 0, rH2H.wins || 0),
    losses: Math.max(lH2H.losses || 0, rH2H.losses || 0),
    ties: Math.max(lH2H.ties || 0, rH2H.ties || 0),
    bestStreak: Math.max(lH2H.bestStreak || 0, rH2H.bestStreak || 0),
    currentStreak: remoteTs > localTs ? (rH2H.currentStreak || 0) : (lH2H.currentStreak || 0)
  };

  // E. Session-tracked Stars (cr) & Play Counts
  const lSessions = lStats.processedSessions || {};
  const rSessions = rStats.processedSessions || {};
  const mergedSessions = { ...rSessions, ...lSessions };

  // Calculate base stars from the profile with more baseline or higher timestamp
  let baseCR = remoteTs > localTs ? (rStats.cr || 0) : (lStats.cr || 0);
  let baseAnswered = remoteTs > localTs ? (rStats.totalAnswered || 0) : (lStats.totalAnswered || 0);
  let baseCorrect = remoteTs > localTs ? (rStats.totalCorrect || 0) : (lStats.totalCorrect || 0);
  let baseGames = remoteTs > localTs ? (rStats.gamesPlayed || 0) : (lStats.gamesPlayed || 0);

  // Add any unapplied sessions from the other side
  if (remoteTs > localTs) {
    // Remote is baseline, apply local sessions that remote didn't have
    for (const [sessId, sess] of Object.entries(lSessions)) {
      if (!rSessions[sessId]) {
        baseCR += (sess.crGain || 0);
        baseAnswered += (sess.answered || 0);
        baseCorrect += (sess.correct || 0);
        baseGames += (sess.gamesPlayed || 0);
      }
    }
  } else {
    // Local is baseline, apply remote sessions that local didn't have
    for (const [sessId, sess] of Object.entries(rSessions)) {
      if (!lSessions[sessId]) {
        baseCR += (sess.crGain || 0);
        baseAnswered += (sess.answered || 0);
        baseCorrect += (sess.correct || 0);
        baseGames += (sess.gamesPlayed || 0);
      }
    }
  }

  // Safety floor: Stars can never drop below the high-water mark of either profile
  mergedStats.cr = Math.max(0, baseCR);
  mergedStats.totalAnswered = Math.max(baseAnswered, lStats.totalAnswered || 0, rStats.totalAnswered || 0);
  mergedStats.totalCorrect = Math.max(baseCorrect, lStats.totalCorrect || 0, rStats.totalCorrect || 0);
  mergedStats.gamesPlayed = Math.max(baseGames, lStats.gamesPlayed || 0, rStats.gamesPlayed || 0);

  // Prune processed sessions to last 100 to prevent unbounded storage
  const sessionEntries = Object.entries(mergedSessions);
  if (sessionEntries.length > 100) {
    sessionEntries.sort((a, b) => (a[1].ts || '').localeCompare(b[1].ts || ''));
    const pruned = {};
    for (const [k, v] of sessionEntries.slice(-100)) {
      pruned[k] = v;
    }
    mergedStats.processedSessions = pruned;
  } else {
    mergedStats.processedSessions = mergedSessions;
  }

  result.stats = mergedStats;
  return result;
}

// ─── Solo Game Round Submission & Ledger Cache ──────────────────────────────
const PENDING_ROUNDS_KEY = 'mapolis_pending_rounds';

function getPendingRounds() {
  try {
    const raw = localStorage.getItem(PENDING_ROUNDS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
}

function cachePendingRound(roundData) {
  if (!roundData || !roundData.session || !roundData.session.id) return;
  const pending = getPendingRounds();
  if (!pending.some(r => r.session && r.session.id === roundData.session.id)) {
    pending.push(roundData);
    try {
      localStorage.setItem(PENDING_ROUNDS_KEY, JSON.stringify(pending));
    } catch (e) {
      console.warn('[cachePendingRound] localStorage write failed:', e);
    }
  }
}

function clearPendingRound(sessionId) {
  if (!sessionId) return;
  const pending = getPendingRounds().filter(r => r.session && r.session.id !== sessionId);
  try {
    localStorage.setItem(PENDING_ROUNDS_KEY, JSON.stringify(pending));
  } catch (e) {
    console.warn('[clearPendingRound] localStorage write failed:', e);
  }
}

async function submitRound(roundData) {
  if (!roundData || !roundData.session) return { success: false, error: 'No round data' };

  if (typeof window !== 'undefined' && window.location && window.location.search && window.location.search.indexOf('debug=1') !== -1) {
    console.log('[submitRound] Submitting round payload:', roundData);
  }

  if (!isBrowserOnline() || !isSupabaseConfigured()) {
    cachePendingRound(roundData);
    return { success: false, offline: true };
  }

  try {
    await ensureAuthSession();
    const url = SUPABASE_URL + '/rest/v1/rpc/submit_round';
    const resp = await fetch(url, {
      method: 'POST',
      headers: authedHeaders(),
      body: JSON.stringify({ payload: roundData })
    });

    if (!resp.ok) {
      const err = await resp.json().catch(() => ({}));
      console.warn('[submitRound] RPC failed with status ' + resp.status + ':', err);
      cachePendingRound(roundData);
      return { success: false, error: err };
    }

    const data = await resp.json().catch(() => null);
    clearPendingRound(roundData.session.id);
    // Flush any older queued rounds since connectivity is confirmed
    flushPendingRounds().catch(() => {});
    return { success: true, sessionId: data };
  } catch (err) {
    console.warn('[submitRound] Network error during submission, caching:', err);
    cachePendingRound(roundData);
    return { success: false, error: err };
  }
}

async function flushPendingRounds() {
  const pending = getPendingRounds();
  if (!pending.length || !isBrowserOnline() || !isSupabaseConfigured()) return;

  await ensureAuthSession();
  for (const round of pending) {
    try {
      const url = SUPABASE_URL + '/rest/v1/rpc/submit_round';
      const resp = await fetch(url, {
        method: 'POST',
        headers: authedHeaders(),
        body: JSON.stringify({ payload: round })
      });
      if (resp.ok) {
        clearPendingRound(round.session.id);
      } else {
        console.warn('[flushPendingRounds] Round retry returned ' + resp.status + ', halting flush');
        break;
      }
    } catch (e) {
      console.warn('[flushPendingRounds] Round retry failed network check, halting flush');
      break;
    }
  }
}


// ─── Player Notes (Supabase Integration) ──────────────────────────────────
var NOTES_KEY = (typeof window !== 'undefined' && window.NOTES_KEY) || 'nsg_notes';

function getLocalNotes() {
  try {
    const storage = (typeof window !== 'undefined' && window.localStorage) ? window.localStorage : ((typeof localStorage !== 'undefined') ? localStorage : null);
    const raw = storage ? storage.getItem(NOTES_KEY) : null;
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
}

function saveLocalNotes(notes) {
  try {
    const storage = (typeof window !== 'undefined' && window.localStorage) ? window.localStorage : ((typeof localStorage !== 'undefined') ? localStorage : null);
    if (storage) {
      storage.setItem(NOTES_KEY, JSON.stringify(notes));
    }
  } catch (e) {}
}

function _parseThread(rawMsg, rawCreatedAt, handle, rawAdminResp, rawAdminRespAt) {
  var messages = [];
  var isClosed = false;

  if (typeof rawMsg === 'string' && rawMsg.trim().startsWith('{')) {
    try {
      var parsed = JSON.parse(rawMsg);
      if (Array.isArray(parsed.messages)) {
        messages = parsed.messages;
        isClosed = !!parsed.isClosed;
      }
    } catch (_) {}
  } else if (typeof rawMsg === 'string' && rawMsg.trim().startsWith('[')) {
    try {
      var arr = JSON.parse(rawMsg);
      if (Array.isArray(arr)) {
        messages = arr;
      }
    } catch (_) {}
  }

  // Fallback to legacy single message + admin_response
  if (!messages.length) {
    if (rawMsg) {
      messages.push({
        sender: 'player',
        handle: handle || 'Player',
        text: rawMsg,
        at: rawCreatedAt || new Date().toISOString()
      });
    }
    if (rawAdminResp) {
      messages.push({
        sender: 'admin',
        handle: 'Dev Team',
        text: rawAdminResp,
        at: rawAdminRespAt || new Date().toISOString()
      });
    }
  }

  return { messages: messages, isClosed: isClosed };
}

function _mapRowToNote(r) {
  if (!r) return null;
  var threadInfo = _parseThread(r.message, r.created_at, r.handle, r.admin_response, r.admin_response_at);
  var lastMsg = threadInfo.messages[threadInfo.messages.length - 1];
  return {
    id: r.id,
    profileId: r.profile_id,
    handle: r.handle,
    message: r.message,
    thread: threadInfo.messages,
    isClosed: threadInfo.isClosed,
    timestamp: r.created_at,
    response: r.admin_response || (lastMsg && lastMsg.sender === 'admin' ? lastMsg.text : null),
    responseAt: r.admin_response_at || (lastMsg && lastMsg.sender === 'admin' ? lastMsg.at : null),
    read: !!r.is_read_by_admin,
    replyRead: !!r.is_read_by_player
  };
}

async function _playerNotesHeaders() {
  await ensureAuthSession();
  return authedHeaders();
}

function _adminNotesHeaders() {
  const session = _getSession();
  if (session && session.access_token && session.user && session.user.is_anonymous === false) {
    return authedHeaders();
  }
  return {
    'Content-Type': 'application/json',
    'apikey': SUPABASE_KEY
  };
}

const notesStore = {
  async fetchNotes(profileId) {
    if (!isSupabaseConfigured() || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      return [];
    }
    try {
      let url = SUPABASE_URL + '/rest/v1/player_notes?select=*&order=created_at.desc';
      const hdrs = profileId ? await _playerNotesHeaders() : _adminNotesHeaders();
      if (profileId) {
        url += '&profile_id=eq.' + encodeURIComponent(profileId);
      }
      const resp = await fetch(url, {
        method: 'GET',
        headers: hdrs
      });
      if (!resp.ok) {
        const errText = await resp.text();
        throw new Error('fetchNotes returned ' + resp.status + ': ' + errText);
      }
      const rows = await resp.json();
      return rows.map(_mapRowToNote);
    } catch (e) {
      console.error('[notesStore.fetchNotes] Error querying Supabase player_notes:', e);
      return [];
    }
  },

  async saveNote(note) {
    if (!note) return null;
    return this.sendNote(note.profileId || note.profile_id, note.handle, note.message);
  },

  async sendNote(profileId, handle, message) {
    const tempId = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : ('00000000-0000-4000-8000-' + Math.random().toString(16).slice(2, 14).padEnd(12, '0'));
    const nowIso = new Date().toISOString();
    const threadData = {
      isClosed: false,
      messages: [
        { sender: 'player', handle: handle, text: message, at: nowIso }
      ]
    };
    const threadJson = JSON.stringify(threadData);

    const newNote = {
      id: tempId,
      profileId: profileId,
      handle: handle,
      message: threadJson,
      thread: threadData.messages,
      isClosed: false,
      timestamp: nowIso,
      response: null,
      responseAt: null,
      read: false,
      replyRead: false
    };

    if (isSupabaseConfigured() && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
      const hdrs = await _playerNotesHeaders();
      const url = SUPABASE_URL + '/rest/v1/player_notes';
      const resp = await fetch(url, {
        method: 'POST',
        headers: hdrs,
        body: JSON.stringify({
          id: tempId,
          profile_id: profileId,
          handle: handle,
          message: threadJson,
          created_at: nowIso,
          is_read_by_admin: false,
          is_read_by_player: false
        })
      });
      if (!resp.ok) {
        const errText = await resp.text();
        console.error('[notesStore.sendNote] Cloud write failed ' + resp.status, errText);
        throw new Error('Supabase save failed: ' + resp.status + ' ' + errText);
      }
    }
    return newNote;
  },

  async appendPlayerReply(noteId, handle, replyText) {
    const nowIso = new Date().toISOString();
    if (isSupabaseConfigured() && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
      try {
        const hdrs = await _playerNotesHeaders();
        const getUrl = SUPABASE_URL + '/rest/v1/player_notes?id=eq.' + encodeURIComponent(noteId);
        const getResp = await fetch(getUrl, { headers: hdrs });
        if (!getResp.ok) throw new Error('Fetch note failed ' + getResp.status);
        const rows = await getResp.json();
        if (!rows || !rows.length) throw new Error('Note not found');
        const row = rows[0];

        const threadInfo = _parseThread(row.message, row.created_at, row.handle, row.admin_response, row.admin_response_at);
        if (threadInfo.isClosed) {
          throw new Error('This conversation has been closed by admin.');
        }

        threadInfo.messages.push({
          sender: 'player',
          handle: handle || row.handle,
          text: replyText,
          at: nowIso
        });

        const threadJson = JSON.stringify({
          isClosed: false,
          messages: threadInfo.messages
        });

        const patchUrl = SUPABASE_URL + '/rest/v1/player_notes?id=eq.' + encodeURIComponent(noteId);
        const patchResp = await fetch(patchUrl, {
          method: 'PATCH',
          headers: hdrs,
          body: JSON.stringify({
            message: threadJson,
            is_read_by_admin: false,
            is_read_by_player: true
          })
        });
        if (!patchResp.ok) console.warn('[notesStore.appendPlayerReply] Cloud update status:', patchResp.status);
        return threadInfo.messages;
      } catch (e) {
        console.error('[notesStore.appendPlayerReply] Error:', e);
        throw e;
      }
    }
  },

  async markRepliesRead(profileId) {
    if (isSupabaseConfigured() && (typeof navigator === 'undefined' || navigator.onLine !== false) && profileId) {
      try {
        const hdrs = await _playerNotesHeaders();
        const url = SUPABASE_URL + '/rest/v1/player_notes?profile_id=eq.' + encodeURIComponent(profileId) + '&is_read_by_player=eq.false';
        await fetch(url, {
          method: 'PATCH',
          headers: hdrs,
          body: JSON.stringify({ is_read_by_player: true })
        });
      } catch (_) {}
    }
  },

  async markAdminRead() {
    if (isSupabaseConfigured() && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
      try {
        const url = SUPABASE_URL + '/rest/v1/player_notes?is_read_by_admin=eq.false';
        await fetch(url, {
          method: 'PATCH',
          headers: _adminNotesHeaders(),
          body: JSON.stringify({ is_read_by_admin: true })
        });
      } catch (_) {}
    }
  },

  async replyToNote(noteId, responseText) {
    const nowIso = new Date().toISOString();
    if (isSupabaseConfigured() && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
      try {
        const hdrs = _adminNotesHeaders();
        const getUrl = SUPABASE_URL + '/rest/v1/player_notes?id=eq.' + encodeURIComponent(noteId);
        const getResp = await fetch(getUrl, { headers: hdrs });
        let threadJson = null;
        if (getResp.ok) {
          const rows = await getResp.json();
          if (rows && rows.length) {
            const row = rows[0];
            const threadInfo = _parseThread(row.message, row.created_at, row.handle, row.admin_response, row.admin_response_at);
            threadInfo.messages.push({
              sender: 'admin',
              handle: 'Dev Team',
              text: responseText,
              at: nowIso
            });
            threadJson = JSON.stringify({
              isClosed: threadInfo.isClosed,
              messages: threadInfo.messages
            });
          }
        }

        const url = SUPABASE_URL + '/rest/v1/player_notes?id=eq.' + encodeURIComponent(noteId);
        const patchBody = {
          admin_response: responseText,
          admin_response_at: nowIso,
          is_read_by_player: false
        };
        if (threadJson) {
          patchBody.message = threadJson;
        }

        const resp = await fetch(url, {
          method: 'PATCH',
          headers: hdrs,
          body: JSON.stringify(patchBody)
        });
        if (!resp.ok) console.warn('[notesStore.replyToNote] Cloud update status: ' + resp.status);
      } catch (e) {
        console.warn('[notesStore.replyToNote] Error writing reply to cloud:', e);
      }
    }
  },

  async toggleCloseConversation(noteId, shouldClose) {
    if (isSupabaseConfigured() && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
      try {
        const hdrs = _adminNotesHeaders();
        const getUrl = SUPABASE_URL + '/rest/v1/player_notes?id=eq.' + encodeURIComponent(noteId);
        const getResp = await fetch(getUrl, { headers: hdrs });
        if (!getResp.ok) return;
        const rows = await getResp.json();
        if (!rows || !rows.length) return;
        const row = rows[0];

        const threadInfo = _parseThread(row.message, row.created_at, row.handle, row.admin_response, row.admin_response_at);
        threadInfo.isClosed = !!shouldClose;

        const threadJson = JSON.stringify({
          isClosed: threadInfo.isClosed,
          messages: threadInfo.messages
        });

        const patchUrl = SUPABASE_URL + '/rest/v1/player_notes?id=eq.' + encodeURIComponent(noteId);
        await fetch(patchUrl, {
          method: 'PATCH',
          headers: hdrs,
          body: JSON.stringify({
            message: threadJson
          })
        });
        return threadInfo.isClosed;
      } catch (e) {
        console.error('[notesStore.toggleCloseConversation] Error:', e);
      }
    }
  },

  async deleteNote(noteId) {
    if (isSupabaseConfigured() && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
      try {
        const url = SUPABASE_URL + '/rest/v1/player_notes?id=eq.' + encodeURIComponent(noteId);
        await fetch(url, {
          method: 'DELETE',
          headers: _adminNotesHeaders()
        });
      } catch (e) {
        console.warn('[notesStore.deleteNote] Error deleting from cloud:', e);
      }
    }
  }
};

// ─── Head-to-Head Multiplayer Store ──────────────────────────────────────────
const h2hStore = {
  async joinQueue(playerId, tier, cardSequence, profileData = null) {
    if (!isSupabaseConfigured() || !playerId) return { status: 'waiting' };
    await ensureAuthSession();
    try {
      const resp = await fetch(SUPABASE_URL + '/rest/v1/rpc/h2h_join_queue', {
        method: 'POST',
        headers: authedHeaders(),
        body: JSON.stringify({
          p_player_id: playerId,
          p_tier: tier || 6,
          p_card_sequence: cardSequence || null,
          p_profile_data: profileData || null
        })
      });
      if (!resp.ok) {
        const err = await resp.text().catch(() => '');
        console.warn('[h2hStore.joinQueue] error:', resp.status, err);
        return { status: 'waiting' };
      }
      return await resp.json();
    } catch (e) {
      console.warn('[h2hStore.joinQueue] network exception:', e);
      return { status: 'waiting' };
    }
  },

  async pollQueue(playerId) {
    if (!isSupabaseConfigured() || !playerId) return { status: 'waiting' };
    await ensureAuthSession();
    try {
      const resp = await fetch(SUPABASE_URL + '/rest/v1/rpc/h2h_poll_queue', {
        method: 'POST',
        headers: authedHeaders(),
        body: JSON.stringify({
          p_player_id: playerId
        })
      });
      if (!resp.ok) return { status: 'waiting' };
      return await resp.json();
    } catch (e) {
      return { status: 'waiting' };
    }
  },

  async leaveQueue(playerId) {
    if (!isSupabaseConfigured() || !playerId) return;
    await ensureAuthSession();
    try {
      await fetch(SUPABASE_URL + '/rest/v1/rpc/h2h_leave_queue', {
        method: 'POST',
        headers: authedHeaders(),
        body: JSON.stringify({ p_player_id: playerId })
      });
    } catch (e) {}
  },

  async syncSetup(matchId, playerId, continent, features, isReady, cardSequence = null) {
    if (!isSupabaseConfigured() || !matchId || !playerId) return null;
    await ensureAuthSession();
    try {
      const payload = {
        p_match_id: matchId,
        p_player_id: playerId,
        p_continent: continent || 'globe',
        p_features: features || {},
        p_ready: !!isReady
      };
      if (cardSequence && Array.isArray(cardSequence) && cardSequence.length > 0) {
        payload.p_card_sequence = cardSequence;
      }
      const resp = await fetch(SUPABASE_URL + '/rest/v1/rpc/h2h_sync_setup', {
        method: 'POST',
        headers: authedHeaders(),
        body: JSON.stringify(payload)
      });
      if (!resp.ok) return null;
      return await resp.json();
    } catch (e) {
      return null;
    }
  },

  async syncGameplay(matchId, playerId, score, cardId = null, correct = null, isFinished = false) {
    if (!isSupabaseConfigured() || !matchId || !playerId) return null;
    await ensureAuthSession();
    try {
      const payload = {
        p_match_id: matchId,
        p_player_id: playerId,
        p_score: score
      };
      if (cardId !== null && correct !== null) {
        payload.p_card_id = String(cardId);
        payload.p_correct = !!correct;
      }
      if (isFinished) {
        payload.p_finished = true;
      }
      const resp = await fetch(SUPABASE_URL + '/rest/v1/rpc/h2h_sync_gameplay', {
        method: 'POST',
        headers: authedHeaders(),
        body: JSON.stringify(payload)
      });
      if (!resp.ok) return null;
      return await resp.json();
    } catch (e) {
      return null;
    }
  },

  async finalizeMatch(matchId, playerId, finalScore) {
    if (!isSupabaseConfigured() || !matchId || !playerId) return null;
    await ensureAuthSession();
    try {
      const resp = await fetch(SUPABASE_URL + '/rest/v1/rpc/h2h_finalize_match', {
        method: 'POST',
        headers: authedHeaders(),
        body: JSON.stringify({
          p_match_id: matchId,
          p_player_id: playerId,
          p_final_score: finalScore
        })
      });
      if (!resp.ok) return null;
      return await resp.json();
    } catch (e) {
      console.warn('[h2hStore.finalizeMatch] error:', e);
      return null;
    }
  },

  async forfeitMatch(matchId, playerId) {
    if (!isSupabaseConfigured() || !matchId || !playerId) return null;
    await ensureAuthSession();
    try {
      const resp = await fetch(SUPABASE_URL + '/rest/v1/rpc/h2h_forfeit_match', {
        method: 'POST',
        headers: authedHeaders(),
        body: JSON.stringify({
          p_match_id: matchId,
          p_player_id: playerId
        })
      });
      if (!resp.ok) return null;
      return await resp.json();
    } catch (e) {
      return null;
    }
  },

  async syncRematch(matchId, playerId, action = 'stay') {
    if (!isSupabaseConfigured() || !matchId || !playerId) return null;
    await ensureAuthSession();
    try {
      const resp = await fetch(SUPABASE_URL + '/rest/v1/rpc/h2h_rematch_sync', {
        method: 'POST',
        headers: authedHeaders(),
        body: JSON.stringify({
          p_match_id: matchId,
          p_player_id: playerId,
          p_action: action
        })
      });
      if (!resp.ok) return null;
      return await resp.json();
    } catch (e) {
      return null;
    }
  },

  async leaveResults(matchId, playerId) {
    if (!isSupabaseConfigured() || !matchId || !playerId) return null;
    await ensureAuthSession();
    try {
      await fetch(SUPABASE_URL + '/rest/v1/rpc/h2h_rematch_sync', {
        method: 'POST',
        headers: authedHeaders(),
        body: JSON.stringify({
          p_match_id: matchId,
          p_player_id: playerId,
          p_action: 'leave'
        })
      });
    } catch (e) {}
  }
};

// ─── Friends, Exact Handle Search & Private H2H Rooms Store ─────────────────
async function _callMapolisRpc(rpcName, payload) {
  if (!isSupabaseConfigured()) {
    return { ok: false, offline: true, error: 'offline' };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ok: false, offline: true, error: 'offline' };
  }
  try {
    await ensureAuthSession();
    const resp = await fetch(SUPABASE_URL + '/rest/v1/rpc/' + rpcName, {
      method: 'POST',
      headers: authedHeaders(),
      body: JSON.stringify(payload || {})
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      console.warn('[friendStore.' + rpcName + '] HTTP', resp.status, errText);
      return { ok: false, status: 'error', error: 'rpc_error', httpStatus: resp.status };
    }
    return await resp.json();
  } catch (e) {
    console.warn('[friendStore.' + rpcName + '] network exception:', e);
    return { ok: false, offline: true, error: 'network_error' };
  }
}

const friendStore = {
  async getMyCode(playerId) {
    if (!playerId) return { ok: false, error: 'no_player' };
    return _callMapolisRpc('friend_get_my_code', { p_player_id: playerId });
  },

  async rotateCode(playerId) {
    if (!playerId) return { ok: false, error: 'no_player' };
    return _callMapolisRpc('friend_rotate_code', { p_player_id: playerId });
  },

  async setPrivacy(playerId, allow) {
    if (!playerId) return { ok: false, error: 'no_player' };
    return _callMapolisRpc('friend_set_privacy', { p_player_id: playerId, p_allow: !!allow });
  },

  async lookupPlayer(playerId, query) {
    if (!playerId) return { found: false, reason: 'no_player' };
    return _callMapolisRpc('friend_lookup_player', { p_player_id: playerId, p_query: String(query || '').trim() });
  },

  async getPlayerCard(playerId, targetId) {
    if (!playerId || !targetId) return { found: false, reason: 'invalid_args' };
    return _callMapolisRpc('friend_get_player_card', { p_player_id: playerId, p_target_id: targetId });
  },

  async requestFriend(playerId, targetId) {
    if (!playerId || !targetId) return { ok: false, error: 'invalid_args' };
    return _callMapolisRpc('friend_request', { p_player_id: playerId, p_target_id: targetId });
  },

  async respondFriend(playerId, otherId, action) {
    if (!playerId || !otherId) return { ok: false, error: 'invalid_args' };
    return _callMapolisRpc('friend_respond', { p_player_id: playerId, p_other_id: otherId, p_action: action });
  },

  async listFriends(playerId) {
    if (!playerId) return { friends: [], incoming: [], outgoing: [], blocked: [] };
    return _callMapolisRpc('friend_list', { p_player_id: playerId });
  },

  async createRoom(playerId, isRanked, tier, cardSequence, targetPlayerId = null) {
    if (!playerId) return { ok: false, error: 'no_player' };
    return _callMapolisRpc('h2h_create_room', {
      p_player_id: playerId,
      p_is_ranked: !!isRanked,
      p_tier: tier || 6,
      p_card_sequence: cardSequence || null,
      p_target_player_id: targetPlayerId || null
    });
  },

  async joinRoom(playerId, roomCode, tier, cardSequence = null) {
    if (!playerId) return { status: 'error', error: 'no_player' };
    return _callMapolisRpc('h2h_join_room', {
      p_player_id: playerId,
      p_room_code: String(roomCode || '').trim(),
      p_tier: tier || 6,
      p_card_sequence: cardSequence || null
    });
  },

  async pollRoom(playerId, roomId) {
    if (!playerId || !roomId) return { status: 'expired' };
    return _callMapolisRpc('h2h_poll_room', { p_player_id: playerId, p_room_id: roomId });
  },

  async cancelRoom(playerId, roomId) {
    if (!playerId || !roomId) return { ok: false };
    return _callMapolisRpc('h2h_cancel_room', { p_player_id: playerId, p_room_id: roomId });
  },

  async listIncomingChallenges(playerId) {
    if (!playerId) return { challenges: [] };
    return _callMapolisRpc('h2h_list_incoming_challenges', { p_player_id: playerId });
  },

  async respondChallenge(playerId, roomId, action, tier, cardSequence = null) {
    if (!playerId || !roomId) return { status: 'error', error: 'invalid_args' };
    return _callMapolisRpc('h2h_respond_challenge', {
      p_player_id: playerId,
      p_room_id: roomId,
      p_action: action,
      p_tier: tier || 6,
      p_card_sequence: cardSequence || null
    });
  }
};

// ─── Global Anonymous Game Counter Store (Zero PII) ─────────────────────────
// Tracks aggregate completed games across quick_round, solo, and h2h modes.
// Uses anon key only (no user session / player ID) so Quick Round sends zero PII.
const PENDING_GAME_COUNTS_KEY = 'mapolis_pending_game_counts';
const VALID_GAME_COUNT_MODES = { quick_round: true, solo: true, h2h: true };
let _cachedGlobalGameStats = null;

function _readPendingGameCounts() {
  try {
    const raw = localStorage.getItem(PENDING_GAME_COUNTS_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== 'object') return { quick_round: 0, solo: 0, h2h: 0 };
    return {
      quick_round: Math.max(0, Math.floor(Number(parsed.quick_round) || 0)),
      solo: Math.max(0, Math.floor(Number(parsed.solo) || 0)),
      h2h: Math.max(0, Math.floor(Number(parsed.h2h) || 0))
    };
  } catch (e) {
    return { quick_round: 0, solo: 0, h2h: 0 };
  }
}

function _writePendingGameCounts(counts) {
  try {
    const c = counts || { quick_round: 0, solo: 0, h2h: 0 };
    if ((c.quick_round + c.solo + c.h2h) <= 0) {
      localStorage.removeItem(PENDING_GAME_COUNTS_KEY);
    } else {
      localStorage.setItem(PENDING_GAME_COUNTS_KEY, JSON.stringify({
        quick_round: Math.max(0, Math.floor(c.quick_round || 0)),
        solo: Math.max(0, Math.floor(c.solo || 0)),
        h2h: Math.max(0, Math.floor(c.h2h || 0))
      }));
    }
  } catch (e) {}
}

function _normalizeGlobalGameStats(data) {
  if (!data || typeof data !== 'object') return null;
  const quick = Math.max(0, Number(data.quick_round_games) || 0);
  const solo = Math.max(0, Number(data.solo_games) || 0);
  const h2h = Math.max(0, Number(data.h2h_games) || 0);
  const total = Math.max(quick + solo + h2h, Number(data.total_games) || 0);
  return {
    total_games: total,
    quick_round_games: quick,
    solo_games: solo,
    h2h_games: h2h,
    updated_at: data.updated_at || null
  };
}

function _publicAnonHeaders() {
  return {
    'Content-Type': 'application/json',
    'apikey': SUPABASE_KEY,
    'Authorization': 'Bearer ' + SUPABASE_KEY
  };
}

const gameStatsStore = {
  getCachedStats() {
    return _cachedGlobalGameStats;
  },

  async fetchGlobalStats(forceRefresh = false) {
    if (!forceRefresh && _cachedGlobalGameStats) {
      return { ok: true, ..._cachedGlobalGameStats };
    }
    if (!isSupabaseConfigured() || !isBrowserOnline()) {
      return _cachedGlobalGameStats
        ? { ok: true, cached: true, ..._cachedGlobalGameStats }
        : { ok: false, offline: true, total_games: 0, quick_round_games: 0, solo_games: 0, h2h_games: 0 };
    }
    try {
      const resp = await fetch(SUPABASE_URL + '/rest/v1/rpc/get_global_game_stats', {
        method: 'POST',
        headers: _publicAnonHeaders(),
        body: '{}'
      });
      if (!resp.ok) {
        return _cachedGlobalGameStats
          ? { ok: true, cached: true, ..._cachedGlobalGameStats }
          : { ok: false, error: 'rpc_error', httpStatus: resp.status };
      }
      const raw = await resp.json().catch(() => null);
      const norm = _normalizeGlobalGameStats(raw);
      if (!norm) {
        return { ok: false, error: 'invalid_response' };
      }
      _cachedGlobalGameStats = norm;
      return { ok: true, ...norm };
    } catch (e) {
      return _cachedGlobalGameStats
        ? { ok: true, cached: true, ..._cachedGlobalGameStats }
        : { ok: false, offline: true, error: 'network_error' };
    }
  },

  async flushPendingCounts() {
    if (!isSupabaseConfigured() || !isBrowserOnline()) return { flushed: 0 };
    const pending = _readPendingGameCounts();
    let flushed = 0;
    for (const mode of ['quick_round', 'solo', 'h2h']) {
      while ((pending[mode] || 0) > 0) {
        try {
          const resp = await fetch(SUPABASE_URL + '/rest/v1/rpc/increment_global_game_count', {
            method: 'POST',
            headers: _publicAnonHeaders(),
            body: JSON.stringify({ p_mode: mode })
          });
          if (!resp.ok) return { flushed, stopped: true };
          const raw = await resp.json().catch(() => null);
          const norm = _normalizeGlobalGameStats(raw);
          if (norm) _cachedGlobalGameStats = norm;
          pending[mode] -= 1;
          flushed += 1;
          _writePendingGameCounts(pending);
        } catch (e) {
          return { flushed, stopped: true };
        }
      }
    }
    return { flushed };
  },

  async incrementGameCount(mode) {
    if (!VALID_GAME_COUNT_MODES[mode]) {
      return { ok: false, error: 'invalid_game_mode' };
    }
    if (!isSupabaseConfigured() || !isBrowserOnline()) {
      const pending = _readPendingGameCounts();
      pending[mode] = (pending[mode] || 0) + 1;
      _writePendingGameCounts(pending);
      return { ok: false, offline: true, queued: true };
    }
    try {
      const resp = await fetch(SUPABASE_URL + '/rest/v1/rpc/increment_global_game_count', {
        method: 'POST',
        headers: _publicAnonHeaders(),
        body: JSON.stringify({ p_mode: mode })
      });
      if (!resp.ok) {
        const pending = _readPendingGameCounts();
        pending[mode] = (pending[mode] || 0) + 1;
        _writePendingGameCounts(pending);
        return { ok: false, error: 'rpc_error', httpStatus: resp.status, queued: true };
      }
      const raw = await resp.json().catch(() => null);
      const norm = _normalizeGlobalGameStats(raw);
      if (norm) _cachedGlobalGameStats = norm;
      this.flushPendingCounts().catch(() => {});
      return { ok: true, ...(norm || {}) };
    } catch (e) {
      const pending = _readPendingGameCounts();
      pending[mode] = (pending[mode] || 0) + 1;
      _writePendingGameCounts(pending);
      return { ok: false, offline: true, queued: true };
    }
  }
};

if (typeof window !== 'undefined') {
  window.syncStore = syncStore;
  window.mapolisUUID = mapolisUUID;
  window.mergeProfiles = mergeProfiles;
  window.submitRound = submitRound;
  window.flushPendingRounds = flushPendingRounds;
  window.getPendingRounds = getPendingRounds;
  window.ensureAuthSession = ensureAuthSession;
  window.isSupabaseConfigured = isSupabaseConfigured;
  window.authedHeaders = authedHeaders;
  window.signInAnonymous = signInAnonymous;
  window.signInWithEmail = signInWithEmail;
  window.signOut = signOut;
  window.getCurrentUser = getCurrentUser;
  window.completeRecoverySession = completeRecoverySession;
  window.updateAuthPassword = updateAuthPassword;
  window.sendPasswordResetEmail = sendPasswordResetEmail;
  window.notesStore = notesStore;
  window.h2hStore = h2hStore;
  window.friendStore = friendStore;
  window.gameStatsStore = gameStatsStore;
  window.sanitizeAvatarSvgUrl = sanitizeAvatarSvgUrl;
  window.escapeAvatarHtml = escapeAvatarHtml;
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { syncStore, mapolisUUID, mergeProfiles, submitRound, flushPendingRounds, getPendingRounds, ensureAuthSession, completeRecoverySession, updateAuthPassword, sendPasswordResetEmail, notesStore, h2hStore, friendStore, gameStatsStore, authedHeaders, isSupabaseConfigured, SUPABASE_URL, sanitizeAvatarSvgUrl, escapeAvatarHtml };
}

