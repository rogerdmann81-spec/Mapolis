'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const prebeta6 = require('../assets/features-prebeta6.js');
const shared = require('../assets/shared.js');

function loadMapDataCountries() {
  const code = fs.readFileSync(path.join(__dirname, '..', 'map-data.js'), 'utf8');
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(code + '\nthis.__out = { EURO_COUNTRIES, AFRICA_COUNTRIES, ASIA_COUNTRIES, NA_COUNTRIES, SA_COUNTRIES, OC_COUNTRIES };', ctx);
  const all = [];
  for (const [group, mapObj] of Object.entries(ctx.__out)) {
    for (const [numId, info] of Object.entries(mapObj)) {
      all.push({ group, numId: Number(numId), ...info });
    }
  }
  return all;
}

test('genesis-cards.json covers all 200 unique countries/territories in map-data.js with flags', () => {
  const dataset = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'genesis-cards.json'), 'utf8'));
  const mapEntries = loadMapDataCountries();

  assert.ok(Array.isArray(dataset.cards), 'dataset.cards should be an array');
  assert.equal(dataset.cards.length, 200, 'Expected 200 unique country genesis cards');
  assert.equal(dataset.aliases.turkey_eu, 'turkey', 'Expected turkey_eu alias to resolve to turkey');

  const validOrigins = new Set(Object.keys(prebeta6.ORIGIN_META));
  const missing = [];
  for (const entry of mapEntries) {
    const card = prebeta6.resolveGenesisCard(dataset, entry.id);
    if (!card) missing.push(entry.id);
  }
  assert.deepEqual(missing, [], 'Missing genesis cards for map-data entries: ' + missing.join(', '));

  let priorityCount = 0;
  for (const card of dataset.cards) {
    assert.ok(card.id && card.id.length > 0, 'Missing id');
    assert.ok(Number.isInteger(card.numId), `numId must be integer for ${card.id}`);
    assert.ok(card.name && card.name.length > 0, `Missing name for ${card.id}`);
    assert.ok(card.flag && card.flag.length > 0, `Missing flag for ${card.id}`);
    assert.ok(validOrigins.has(card.originType), `Invalid originType ${card.originType} for ${card.id}`);
    assert.ok(card.story && card.story.length >= 60, `Story too short for ${card.id}`);
    assert.ok(card.turningPoint && card.turningPoint.length >= 4, `Missing turningPoint for ${card.id}`);
    assert.ok(card.modernYear && card.modernYear.length >= 3, `Missing modernYear for ${card.id}`);
    assert.ok(card.reviewStatus === 'draft' || card.reviewStatus === 'approved', `Invalid reviewStatus for ${card.id}`);
    if (card.sensitivity === 'priority_review') priorityCount++;
  }
  assert.ok(priorityCount >= 20, 'Expected at least 20 sensitive regions flagged for priority editorial review');
});

test('normalizeFriendQuery enforces exact handle or MAP-XXXX code and rejects wildcards', () => {
  assert.deepEqual(prebeta6.normalizeFriendQuery(''), { ok: false, query: '', kind: 'empty' });
  assert.deepEqual(prebeta6.normalizeFriendQuery('a'), { ok: false, query: 'a', kind: 'length_invalid' });
  assert.deepEqual(prebeta6.normalizeFriendQuery('geo%'), { ok: false, query: '', kind: 'wildcard_disallowed' });
  assert.deepEqual(prebeta6.normalizeFriendQuery('*atlas*'), { ok: false, query: '', kind: 'wildcard_disallowed' });

  const h = prebeta6.normalizeFriendQuery('  @GeoMaster  ');
  assert.deepEqual(h, { ok: true, query: 'GeoMaster', kind: 'handle' });

  const c1 = prebeta6.normalizeFriendQuery('map-7k2p');
  assert.deepEqual(c1, { ok: true, query: 'MAP-7K2P', kind: 'friend_code' });

  const c2 = prebeta6.normalizeFriendQuery('map7k2p');
  assert.deepEqual(c2, { ok: true, query: 'MAP-7K2P', kind: 'friend_code' });
});

test('room code normalization and display formatting', () => {
  assert.equal(prebeta6.normalizeRoomCodeInput('k7m-2p9'), 'K7M2P9');
  assert.equal(prebeta6.normalizeRoomCodeInput('  ab cd 12 99 '), 'ABCD12');
  assert.equal(prebeta6.formatRoomCodeDisplay('k7m2p9'), 'K7M-2P9');
});

test('resolveGenesisCard resolves direct keys, aliases, ISO IDs, mistake prefixes, and names', () => {
  const dataset = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'genesis-cards.json'), 'utf8'));

  assert.equal(prebeta6.resolveGenesisCard(dataset, 'nepal').name, 'Nepal');
  assert.equal(prebeta6.resolveGenesisCard(dataset, 'turkey_eu').id, 'turkey');
  assert.equal(prebeta6.resolveGenesisCard(dataset, 524).id, 'nepal');
  assert.equal(prebeta6.resolveGenesisCard(dataset, 'country_france').id, 'france');
  assert.equal(prebeta6.resolveGenesisCard(dataset, 'capital_tokyo').id, 'japan');
  assert.equal(prebeta6.resolveGenesisCard(dataset, 'flag_brazil').id, 'brazil');
  assert.equal(prebeta6.resolveGenesisCard(dataset, 'South Sudan').id, 'south_sudan');
});

test('filterGenesisCards filters accurately by continent, originType, and search', () => {
  const dataset = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'genesis-cards.json'), 'utf8'));
  const all = dataset.cards;

  const sa = prebeta6.filterGenesisCards(all, { continent: 'south-america' });
  assert.ok(sa.length >= 12 && sa.every(c => c.continent === 'south-america'));

  const nepalSearch = prebeta6.filterGenesisCards(all, { search: 'kathmandu' });
  assert.equal(nepalSearch.length, 1);
  assert.equal(nepalSearch[0].id, 'nepal');

  const unifEurope = prebeta6.filterGenesisCards(all, { continent: 'europe', originType: 'unification' });
  assert.ok(unifEurope.some(c => c.id === 'germany'));
  assert.ok(unifEurope.some(c => c.id === 'italy'));
});

test('friendStore exposes all required compliance-safe RPC methods', () => {
  const expectedMethods = [
    'getMyCode', 'rotateCode', 'setPrivacy', 'lookupPlayer', 'getPlayerCard',
    'requestFriend', 'respondFriend', 'listFriends',
    'createRoom', 'joinRoom', 'pollRoom', 'cancelRoom',
    'listIncomingChallenges', 'respondChallenge'
  ];
  assert.ok(shared.friendStore, 'friendStore must be exported from assets/shared.js');
  for (const m of expectedMethods) {
    assert.equal(typeof shared.friendStore[m], 'function', `friendStore.${m} must be a function`);
  }
});

test('Israel Genesis Card covers European settler Zionist project, the Nakba, West Bank settlements, settler violence, apartheid, indirect/regional deaths, ethnic cleansing, genocide, and Jerusalem Day Flag March', () => {
  const genesisData = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'genesis-cards.json'), 'utf8'));
  const israel = prebeta6.resolveGenesisCard(genesisData, 'israel');
  assert.ok(israel, 'Israel card must exist');
  const combined = `${israel.turningPoint} ${israel.story} ${israel.contestedNote}`.toLowerCase();
  assert.ok(combined.includes('zionist'), 'Israel card must mention Zionist project/settlers');
  assert.ok(combined.includes('european settler zionist project'), 'Israel card must describe the European settler Zionist project');
  assert.ok(combined.includes('between 400 and 500 palestinian towns and villages') && combined.includes('ethnically cleansed'), 'Israel card must note the 400-500 Palestinian towns and villages ethnically cleansed in the Nakba');
  assert.ok(combined.includes('nakba'), 'Israel card must mention the Nakba');
  assert.ok(combined.includes('west bank') && combined.includes('settlement'), 'Israel card must mention West Bank settlements');
  assert.ok(combined.includes('settler violence') && combined.includes('5,300'), 'Israel card must include settler violence estimates');
  assert.ok(combined.includes('apartheid'), 'Israel card must mention apartheid findings');
  assert.ok(combined.includes('indirect deaths'), 'Israel card must mention indirect deaths');
  assert.ok(combined.includes('outside israel'), 'Israel card must include deaths outside Israel borders');
  assert.ok(combined.includes('ethnic cleansing'), 'Israel card must mention continued ethnic cleansing');
  assert.ok(combined.includes('genocide'), 'Israel card must include the term genocide');
  assert.ok(!combined.includes('widely regarded as'), 'Israel card must not include "widely regarded as"');
  assert.ok(!combined.includes('officials dispute'), 'Israel card must not include "officials dispute"');
  assert.ok(!combined.includes('government rejects'), 'Israel card must not include "government rejects"');
  assert.ok(
    israel.culture.triviaItems.some(t => t.id === 'tri_israel_jerusalem_day' && t.kind === 'festival' && /flag march/i.test(t.fact) && !/while supporters/i.test(t.fact)),
    'Israel card culture section must include direct Jerusalem Day Flag March festival item'
  );
});

test('findAtlasCountryAtLonLat prioritizes smaller overlapping polygons, falls back to microstate centroids, and ignores ocean', () => {
  const feats = [
    { id: 710, name: 'South Africa' },
    { id: 426, name: 'Lesotho' },
    { id: 702, name: 'Singapore' }
  ];
  const cards = {
    710: { id: 'south_africa', name: 'South Africa' },
    426: { id: 'lesotho', name: 'Lesotho' },
    702: { id: 'singapore', name: 'Singapore' }
  };
  const contains = (feat, pt) => {
    if (pt[0] === 28.2 && pt[1] === -29.6) return feat.id === 710 || feat.id === 426;
    return false;
  };
  const centroid = (feat) => {
    if (feat.id === 710) return [24, -29];
    if (feat.id === 426) return [28.2, -29.6];
    if (feat.id === 702) return [103.82, 1.35];
    return [0, 0];
  };
  const area = (feat) => (feat.id === 710 ? 0.1 : feat.id === 426 ? 0.002 : 0.0001);

  const enclaveHit = prebeta6.findAtlasCountryAtLonLat([28.2, -29.6], feats, cards, contains, centroid, area, 2.5);
  assert.equal(enclaveHit.card.id, 'lesotho');

  const microHit = prebeta6.findAtlasCountryAtLonLat([104.2, 1.5], feats, cards, contains, centroid, area, 2.5);
  assert.equal(microHit.card.id, 'singapore');

  const oceanHit = prebeta6.findAtlasCountryAtLonLat([-150, -30], feats, cards, contains, centroid, area, 2.5);
  assert.equal(oceanHit, null);
});

test('flagEmojiToIso2 converts all 200 genesis card emoji flags to lowercase 2-letter ISO codes', () => {
  const genesisData = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'genesis-cards.json'), 'utf8'));
  for (const c of genesisData.cards) {
    const iso = prebeta6.flagEmojiToIso2(c.flag);
    assert.match(iso || '', /^[a-z]{2}$/, `Expected valid ISO-2 code for ${c.id} (${c.flag}), got ${iso}`);
  }
  assert.equal(prebeta6.flagEmojiToIso2('🇳🇵'), 'np');
  assert.equal(prebeta6.flagEmojiToIso2('🇽🇰'), 'xk');
  assert.equal(prebeta6.flagEmojiToIso2('🇵🇸'), 'ps');
});

test('genesis cards have clean plain-text formatting and broad numeric casualty/displacement coverage', () => {
  const genesisData = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'genesis-cards.json'), 'utf8'));
  let numericImpactCount = 0;
  for (const c of genesisData.cards) {
    const combined = `${c.story} ${c.contestedNote || ''}`;
    assert.ok(!/[*`_]/.test(combined), `Unexpected raw markdown character in ${c.id}`);
    if (/\b\d{1,3},\d{3}\b|\b\d+\s*(?:to\s*\d+\s*)?(?:million|thousand|%)/i.test(combined)) {
      numericImpactCount++;
    }
  }
  assert.ok(numericImpactCount >= 160, `Expected at least 160 cards with numeric impact stats, got ${numericImpactCount}`);

  const mustContain = [
    ['drc', /1\.5 to 10 million/i],
    ['namibia', /herero and nama.*genocide/i],
    ['rwanda', /500,000 to 800,000/i],
    ['armenia', /armenian genocide/i],
    ['ukraine', /holodomor/i],
    ['india', /12 to 18 million/i],
    ['cambodia', /cambodian genocide/i],
    ['bosnia', /srebrenica genocide/i],
    ['guatemala', /genocide against the maya/i],
    ['palestine', /700,000 palestinians/i],
    ['sudan', /darfur/i],
    ['usa', /trail of tears/i],
    ['australia', /frontier wars/i],
    ['canada', /residential school/i],
    ['myanmar', /rohingya/i],
    ['east_timor', /102,800/i]
  ];
  for (const [id, regex] of mustContain) {
    const card = prebeta6.resolveGenesisCard(genesisData, id);
    assert.ok(card, `Card ${id} must exist`);
    assert.match(`${card.story} ${card.contestedNote || ''}`, regex, `Card ${id} missing expected historical content ${regex}`);
  }
});

test('all 200 flags are self-hosted locally in assets/flags/*.svg with zero external flagcdn references', () => {
  const genesisData = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'genesis-cards.json'), 'utf8'));
  const flagsDir = path.join(__dirname, '..', 'assets', 'flags');
  for (const c of genesisData.cards) {
    const iso = prebeta6.flagEmojiToIso2(c.flag);
    const svgPath = path.join(flagsDir, `${iso}.svg`);
    assert.ok(fs.existsSync(svgPath), `Missing self-hosted SVG flag for ${c.id}: ${svgPath}`);
    const content = fs.readFileSync(svgPath, 'utf8');
    assert.ok(content.includes('<svg'), `Invalid SVG content in ${svgPath}`);
  }

  for (const rel of ['play/index.html', 'assets/features-prebeta6.js', 'sw.js']) {
    const src = fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
    assert.ok(!/flagcdn\.com/i.test(src), `Unexpected external flagcdn.com reference in ${rel}`);
  }
});

test('under-14 external link and Notes to Dev Team gating blocks guests and ages under 14', () => {
  const compliance = require('../assets/compliance-helpers.js');
  const yr = 2026;

  // Logged-out / guest / missing birthYear
  assert.equal(compliance.canAccessExternalLinks(null, yr), false);
  assert.equal(compliance.canAccessDevNotes(null, yr), false);
  assert.equal(compliance.canAccessExternalLinks({ handle: 'NoYear' }, yr), false);
  assert.equal(compliance.canAccessDevNotes({ handle: 'NoYear', birthYear: null }, yr), false);

  // Under 14 (ages 8, 12, 13)
  for (const by of [2018, 2014, 2013]) {
    assert.equal(compliance.canAccessExternalLinks({ birthYear: by }, yr), false, `Expected external links blocked for birthYear ${by}`);
    assert.equal(compliance.canAccessDevNotes({ birthYear: by }, yr), false, `Expected dev notes blocked for birthYear ${by}`);
  }

  // 14+ allowed (ages 14, 17, 30)
  for (const by of [2012, 2009, 1996]) {
    assert.equal(compliance.canAccessExternalLinks({ birthYear: by }, yr), true, `Expected external links allowed for birthYear ${by}`);
    assert.equal(compliance.canAccessDevNotes({ birthYear: by }, yr), true, `Expected dev notes allowed for birthYear ${by}`);
  }
});

test('under-13 COPPA cloud sync defaults to local-only and requires verified Email Plus consent', () => {
  const compliance = require('../assets/compliance-helpers.js');
  const yr = 2026;

  // Under-13 without parent email -> local_only
  const kidLocal = { birthYear: 2016, parentEmail: null, localOnly: true, parentConsentStatus: 'local_only' };
  assert.equal(compliance.getCloudSyncStatus(kidLocal, yr), 'local_only');
  assert.equal(compliance.isCloudSyncAllowed(kidLocal, yr), false);

  // Under-13 with pending parent consent -> pending_consent (still blocked from cloud sync)
  const kidPending = { birthYear: 2016, parentEmail: 'parent@example.com', localOnly: true, parentConsentStatus: 'pending' };
  assert.equal(compliance.getCloudSyncStatus(kidPending, yr), 'pending_consent');
  assert.equal(compliance.isCloudSyncAllowed(kidPending, yr), false);

  // Under-13 after parent clicks Email Plus approval -> allowed
  const kidVerified = { birthYear: 2016, parentEmail: 'parent@example.com', localOnly: false, parentConsentStatus: 'verified' };
  assert.equal(compliance.getCloudSyncStatus(kidVerified, yr), 'allowed');
  assert.equal(compliance.isCloudSyncAllowed(kidVerified, yr), true);

  // Age 13+ -> allowed by default
  const teen = { birthYear: 2013, parentEmail: null, localOnly: false };
  assert.equal(compliance.getCloudSyncStatus(teen, yr), 'allowed');
  assert.equal(compliance.isCloudSyncAllowed(teen, yr), true);
});

test('Email Plus 72-hour HMAC consent token verifies valid tokens and rejects tampered or expired tokens', async () => {
  const consentFn = require('../netlify/functions/parent-consent.js');
  const secret = 'test-signing-secret-32-chars-minimum';
  const nowMs = Date.UTC(2026, 10, 24, 12, 0, 0);
  const pid = '11111111-2222-4333-8444-555555555555';

  const token = consentFn.buildConsentToken(secret, {
    playerId: pid,
    handle: 'AtlasKid',
    email: 'Parent@Example.com',
    birthYear: 2016,
    country: 'United States'
  }, nowMs);

  // Valid right away and at 71h59m
  const ok1 = consentFn.verifyConsentToken(token, secret, nowMs + 1000);
  assert.equal(ok1.valid, true);
  assert.equal(ok1.payload.playerId, pid);
  assert.equal(ok1.payload.email, 'parent@example.com');
  assert.equal(ok1.payload.handle, 'AtlasKid');

  const ok2 = consentFn.verifyConsentToken(token, secret, nowMs + (71 * 3600 + 3500) * 1000);
  assert.equal(ok2.valid, true);

  // Expired after 72h + 1s
  const expired = consentFn.verifyConsentToken(token, secret, nowMs + (72 * 3600 + 2) * 1000);
  assert.equal(expired.valid, false);
  assert.equal(expired.reason, 'expired');

  // Tampered signature rejected
  const tampered = token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A');
  const badSig = consentFn.verifyConsentToken(tampered, secret, nowMs + 1000);
  assert.equal(badSig.valid, false);
  assert.equal(badSig.reason, 'invalid');

  // Wrong secret rejected
  const wrongKey = consentFn.verifyConsentToken(token, 'different-secret', nowMs + 1000);
  assert.equal(wrongKey.valid, false);

  // Handler rejects missing confirmed checkbox
  const prevSecret = process.env.CONSENT_SIGNING_SECRET;
  const prevSvc = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.CONSENT_SIGNING_SECRET = secret;
  process.env.SUPABASE_SERVICE_ROLE_KEY = secret;
  try {
    const resNoCheck = await consentFn.handleConfirmParentConsent({ token, confirmed: false });
    assert.equal(resNoCheck.status, 400);
    assert.equal(resNoCheck.data.ok, false);
  } finally {
    if (prevSecret === undefined) delete process.env.CONSENT_SIGNING_SECRET; else process.env.CONSENT_SIGNING_SECRET = prevSecret;
    if (prevSvc === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = prevSvc;
  }
});

test('Parent consent safe origin allowlist, inspect, confirm with initialProfile, and activate handlers work end-to-end', async () => {
  const consentFn = require('../netlify/functions/parent-consent.js');
  const secret = 'test-signing-secret-32-chars-minimum';
  const pid = '22222222-3333-4444-8555-666666666666';
  const childAuthUid = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

  // Safe origin allowlist checks
  assert.equal(consentFn.resolveSafePlayOrigin('https://6b1324377c26fe194ec5dbed--mapolis-play.netlify.app'), 'https://6b1324377c26fe194ec5dbed--mapolis-play.netlify.app');
  assert.equal(consentFn.resolveSafePlayOrigin('https://mapolis-play.netlify.app'), 'https://play.mapolis.app');
  assert.equal(consentFn.resolveSafePlayOrigin('https://play.mapolis.app/play/'), 'https://play.mapolis.app');
  assert.equal(consentFn.resolveSafePlayOrigin('http://localhost:3000'), 'http://localhost:3000');
  assert.equal(consentFn.resolveSafePlayOrigin('https://evil.example.com'), 'https://play.mapolis.app');
  assert.equal(consentFn.resolveSafePlayOrigin('javascript:alert(1)'), 'https://play.mapolis.app');

  const prevSecret = process.env.CONSENT_SIGNING_SECRET;
  const prevSvc = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const prevResend = process.env.RESEND_API_KEY;
  const prevFetch = globalThis.fetch;

  process.env.CONSENT_SIGNING_SECRET = secret;
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-test-key';
  delete process.env.RESEND_API_KEY;

  let storedRow = null;
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    const method = (opts.method || 'GET').toUpperCase();
    if (u.endsWith('/auth/v1/user')) {
      const auth = (opts.headers && opts.headers.Authorization) || '';
      if (auth === 'Bearer valid-child-jwt-token-0123456789') {
        return new Response(JSON.stringify({ id: childAuthUid }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: 'invalid jwt' }), { status: 401 });
    }
    if (u.includes('/rest/v1/profiles') && method === 'GET') {
      return new Response(JSON.stringify(storedRow ? [storedRow] : []), { status: 200 });
    }
    if (u.includes('/rest/v1/profiles') && method === 'POST') {
      storedRow = JSON.parse(opts.body);
      return new Response('', { status: 201 });
    }
    if (u.includes('/rest/v1/profiles') && method === 'PATCH') {
      const patch = JSON.parse(opts.body);
      storedRow = Object.assign({}, storedRow || {}, patch);
      return new Response(null, { status: 204 });
    }
    return new Response('{}', { status: 404 });
  };

  try {
    const freshToken = consentFn.buildConsentToken(secret, {
      playerId: pid,
      handle: 'ConsentKid',
      email: 'Parent@Example.com',
      birthYear: 2016,
      country: 'Canada'
    });
    const expiredToken = consentFn.buildConsentToken(secret, {
      playerId: pid,
      handle: 'ExpiredKid',
      email: 'Parent@Example.com',
      birthYear: 2016,
      country: 'Canada'
    }, Date.now() - (72 * 3600 + 60) * 1000);

    // Inspect invalid/missing, expired, and valid pending tokens
    const missingRes = await consentFn.handleInspectParentConsent({ token: '' });
    assert.equal(missingRes.status, 200);
    assert.equal(missingRes.data.valid, false);
    assert.equal(missingRes.data.reason, 'invalid');

    const expRes = await consentFn.handleInspectParentConsent({ token: expiredToken });
    assert.equal(expRes.status, 200);
    assert.equal(expRes.data.valid, false);
    assert.equal(expRes.data.reason, 'expired');
    assert.equal(expRes.data.handle, 'ExpiredKid');

    const validRes = await consentFn.handleInspectParentConsent({ token: freshToken });
    assert.equal(validRes.status, 200);
    assert.equal(validRes.data.ok, true);
    assert.equal(validRes.data.valid, true);
    assert.equal(validRes.data.alreadyApproved, false);
    assert.equal(validRes.data.handle, 'ConsentKid');
    assert.ok(validRes.data.remainingHours >= 71 && validRes.data.remainingHours <= 72);

    // Remote parent confirmation (no child accessToken yet -> leaves auth_uid null)
    const confirmRemote = await consentFn.handleConfirmParentConsent({
      token: freshToken,
      confirmed: true,
      origin: 'https://6b1324377c26fe194ec5dbed--mapolis-play.netlify.app'
    });
    assert.equal(confirmRemote.status, 200);
    assert.equal(confirmRemote.data.approved, true);
    assert.equal(storedRow.player_id, pid);
    assert.equal(storedRow.auth_uid, undefined);
    assert.equal(storedRow.stats.parentConsentStatus, 'verified');

    // Re-inspecting shows alreadyApproved: true
    const alreadyRes = await consentFn.handleInspectParentConsent({ token: freshToken });
    assert.equal(alreadyRes.status, 200);
    assert.equal(alreadyRes.data.valid, true);
    assert.equal(alreadyRes.data.alreadyApproved, true);

    // Child device later calls activate -> binds verified childAuthUid + initial profile fields
    const activateRes = await consentFn.handleActivateApprovedProfile({
      playerId: pid,
      email: 'parent@example.com',
      accessToken: 'valid-child-jwt-token-0123456789',
      initialProfile: {
        passwordHash: 'pbkdf2$100000$' + 'a'.repeat(64),
        avatarFace: '🦊',
        badges: ['first_game'],
        accessories: ['crown'],
        cr: 42,
        stats: { soloGames: 2 }
      }
    });
    assert.equal(activateRes.status, 200);
    assert.equal(activateRes.data.approved, true);
    assert.equal(activateRes.data.activated, true);
    assert.equal(storedRow.auth_uid, childAuthUid);
    assert.equal(storedRow.avatar_face, '🦊');
    assert.equal(storedRow.cr, 42);
    assert.equal(storedRow.stats.parentConsentStatus, 'verified');
    assert.equal(storedRow.stats.soloGames, 2);

    // Confirming an expired token returns 403 reason: 'expired'
    const expConfirm = await consentFn.handleConfirmParentConsent({ token: expiredToken, confirmed: true });
    assert.equal(expConfirm.status, 403);
    assert.equal(expConfirm.data.reason, 'expired');
  } finally {
    globalThis.fetch = prevFetch;
    if (prevSecret === undefined) delete process.env.CONSENT_SIGNING_SECRET; else process.env.CONSENT_SIGNING_SECRET = prevSecret;
    if (prevSvc === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = prevSvc;
    if (prevResend !== undefined) process.env.RESEND_API_KEY = prevResend;
  }
});

test('s-compliance, RETENTION_POLICY, and parent email notices include explicit written data retention timeframes and accurate gating copy', () => {
  const compliance = require('../assets/compliance-helpers.js');
  const playHtml = fs.readFileSync(path.join(__dirname, '..', 'play', 'index.html'), 'utf8');
  const welcomeSrc = fs.readFileSync(path.join(__dirname, '..', 'netlify', 'functions', 'send-welcome-notice.js'), 'utf8');
  const consentSrc = fs.readFileSync(path.join(__dirname, '..', 'netlify', 'functions', 'parent-consent.js'), 'utf8');
  const retentionText = compliance.RETENTION_POLICY.summaryBullets.join('\n');

  // Written retention timeframes present in policy helper, s-compliance, and welcome notice
  for (const [name, src] of [['compliance-helpers.js', retentionText], ['play/index.html', playHtml], ['send-welcome-notice.js', welcomeSrc]]) {
    assert.match(src, /72\s*hours/i, `${name} must mention 72-hour unconfirmed consent expiry`);
    assert.match(src, /24\s*months/i, `${name} must mention 24-month inactive under-13 retention limit`);
    assert.match(src, /30\s*days/i, `${name} must mention 30-day backup purge window`);
  }
  assert.match(consentSrc, /buildRetentionHtmlList\(\)/, 'parent-consent.js must embed RETENTION_POLICY HTML list');
  assert.match(consentSrc, /buildRetentionPlainList\(\)/, 'parent-consent.js must embed RETENTION_POLICY plain-text list');

  // No stale false claim about already having a cognitive parental gate live on external links
  assert.ok(!/Parental gate is a real cognitive task, not a speed bump/i.test(playHtml), 's-compliance must not claim a cognitive parental gate is currently active');
  // Solidarity charity cards must NOT hardcode static href links in initial HTML (set dynamically for 14+ only)
  assert.ok(!/<a\s+href="https:\/\/www\.pcrf\.net\/"/i.test(playHtml), 's-solidarity PCRF card must not hardcode static href');
  assert.ok(!/<a\s+href="https:\/\/www\.culturalsurvival\.org\/"/i.test(playHtml), 's-solidarity Cultural Survival card must not hardcode static href');
  assert.ok(!/<a\s+href="https:\/\/linktr\.ee\/moco_irc"/i.test(playHtml), 's-solidarity MoCo IRC card must not hardcode static href');
});

function loadFullMapData() {
  const code = fs.readFileSync(path.join(__dirname, '..', 'map-data.js'), 'utf8');
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(
    code +
      `\nthis.__all = {
        COUNTRY_DATA, CONTINENT_COUNTRIES, OC_TUVALU_FEATURE,
        EURO_COUNTRIES, AFRICA_COUNTRIES, ASIA_COUNTRIES, NA_COUNTRIES, SA_COUNTRIES, OC_COUNTRIES,
        EURO_ISLANDS, AFRICA_ISLANDS, ASIA_ISLANDS, NA_ISLANDS, SA_ISLANDS, OC_ISLANDS,
        EURO_WATER_BODIES, AFRICA_WATER_BODIES, ASIA_WATER_BODIES, NA_WATER_BODIES, SA_WATER_BODIES, OC_WATER_BODIES,
        EURO_RIVERS, AFRICA_RIVERS, ASIA_RIVERS, NA_RIVERS, SA_RIVERS, OC_RIVERS,
        EURO_CITIES, AFRICA_CITIES, ASIA_CITIES, NA_CITIES, SA_CITIES, OC_CITIES,
        EURO_HERITAGE_SITES, AFRICA_HERITAGE_SITES, ASIA_HERITAGE_SITES, NA_HERITAGE_SITES, SA_HERITAGE_SITES, OC_HERITAGE_SITES,
        EURO_LANGUAGE_QUESTIONS, ASIA_LANGUAGE_QUESTIONS,
        EURO_TRIVIA_QUESTIONS, AFRICA_TRIVIA_QUESTIONS, ASIA_TRIVIA_QUESTIONS, NA_TRIVIA_QUESTIONS, SA_TRIVIA_QUESTIONS, OC_TRIVIA_QUESTIONS,
        MOUNTAIN_PEAKS
      };`,
    ctx
  );
  return ctx.__all;
}

test('Section 1: security, compliance text, PBKDF2 password hashing, recovery doc, and sw.js precaching', async () => {
  const playHtml = fs.readFileSync(path.join(__dirname, '..', 'play', 'index.html'), 'utf8');
  const swSrc = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const recoveryDoc = fs.readFileSync(path.join(__dirname, '..', 'docs', 'SUPABASE_RECOVERY_REPORT.md'), 'utf8');

  // s-compliance text accuracy
  assert.ok(!/195-word filter/i.test(playHtml), 's-compliance must not have stale 195-word filter text');
  assert.match(playHtml, /500\+ real-name detector/i, 's-compliance must describe updated real-name detector');
  assert.match(playHtml, /Utah App Store Act[\s\S]{0,250}May 2027/i, 's-compliance must reflect Utah HB 498 May 2027 effective date');
  assert.ok(!/Utah App Store Act[\s\S]{0,250}May 2026/i.test(playHtml), 's-compliance must not show outdated Utah May 2026 date');
  assert.ok(!/no handle-rename flow exists/i.test(playHtml), 'stale handle-rename comment must be removed');

  // Extract & execute hashPassword and hashPasswordLegacySha256 via Web Crypto
  const hashBlockMatch = playHtml.match(/const PBKDF2_ITERATIONS =[\s\S]*?async function hashPassword\(password\) \{[\s\S]*?return 'pbkdf2\$' \+ PBKDF2_ITERATIONS \+ '\$' \+ hex;\n\}/);
  assert.ok(hashBlockMatch, 'PBKDF2 hashPassword and hashPasswordLegacySha256 block must exist in play/index.html');
  const hashCtx = { crypto: globalThis.crypto, TextEncoder, Uint8Array };
  vm.createContext(hashCtx);
  vm.runInContext(hashBlockMatch[0] + '\nthis.__fns = { hashPassword, hashPasswordLegacySha256 };', hashCtx);
  const pbkdf2Hash = await hashCtx.__fns.hashPassword('TestPass!2026');
  const legacyHash = await hashCtx.__fns.hashPasswordLegacySha256('TestPass!2026');
  assert.match(pbkdf2Hash, /^pbkdf2\$100000\$[0-9a-f]{64}$/, 'hashPassword must produce pbkdf2$100000$<64hex>');
  assert.match(legacyHash, /^[0-9a-f]{64}$/, 'hashPasswordLegacySha256 must produce 64-char SHA-256 hex');
  assert.equal(await hashCtx.__fns.hashPassword('TestPass!2026'), pbkdf2Hash, 'PBKDF2 hash must be deterministic');
  assert.notEqual(pbkdf2Hash, legacyHash);
  assert.match(playHtml, /hashPasswordLegacySha256\(pw\)/, 'login/restore flow must keep legacy SHA-256 fallback');

  // Recovery doc accuracy
  assert.match(recoveryDoc, /restore_profile_by_email.*dropped/is, 'SUPABASE_RECOVERY_REPORT.md must document dropped restore_profile_by_email');
  assert.match(recoveryDoc, /\/api\/request-recovery/, 'SUPABASE_RECOVERY_REPORT.md must document tokenized recovery endpoint');

  // sw.js version & asset lists
  assert.match(swSrc, /CACHE_NAME\s*=\s*'mapolis-cache-v41'/, 'sw.js must be bumped to mapolis-cache-v41');
  assert.doesNotThrow(() => new Function(swSrc), 'sw.js must parse with valid JS syntax');
  const badgeFiles = fs.readdirSync(path.join(__dirname, '..', 'assets', 'badges')).filter(f => f.endsWith('.webp'));
  const flagFiles = fs.readdirSync(path.join(__dirname, '..', 'assets', 'flags')).filter(f => f.endsWith('.svg'));
  assert.equal(badgeFiles.length, 121, 'Expected 121 badge webp assets');
  assert.equal(flagFiles.length, 200, 'Expected 200 flag svg assets');
  for (const b of badgeFiles) {
    assert.ok(swSrc.includes(`'/assets/badges/${b}'`), `sw.js missing badge precache entry: ${b}`);
  }
  for (const f of flagFiles) {
    assert.ok(swSrc.includes(`'/assets/flags/${f}'`), `sw.js missing flag warm-cache entry: ${f}`);
  }
});

test('Section 2: Oceania antimeridian projection, Puerto Rico ID, divided/multi-island extraction, Taiwan Strait, Cotopaxi, altTargetIds, Tuvalu', () => {
  const md = loadFullMapData();
  const playHtml = fs.readFileSync(path.join(__dirname, '..', 'play', 'index.html'), 'utf8');
  const featSrc = fs.readFileSync(path.join(__dirname, '..', 'assets', 'features-prebeta6.js'), 'utf8');

  const allIslands = Object.fromEntries(
    [...md.EURO_ISLANDS, ...md.AFRICA_ISLANDS, ...md.ASIA_ISLANDS, ...md.NA_ISLANDS, ...md.SA_ISLANDS, ...md.OC_ISLANDS].map(i => [i.id, i])
  );

  // Puerto Rico ISO 630
  assert.equal(allIslands.puerto_rico.countryId, '630');
  assert.equal(allIslands.puerto_rico.allRings, true);

  // Oceania antimeridian projection math (rotate [-165, 0], center [0, -18], scale 360 on 800x500)
  assert.match(playHtml, /oceania:\s*\{[^}]*rotate:\s*\[-165,\s*0\][^}]*scale:\s*360/, 'VIEW_CONFIGS.oceania must rotate across antimeridian');
  assert.match(playHtml, /if\s*\(cfg\.rotate\)\s*proj\.rotate\(cfg\.rotate\)/, 'createProjection must apply cfg.rotate');

  // Verify exact Mercator math for Oceania points on 800x500 viewport
  const deg2rad = d => (d * Math.PI) / 180;
  const mercY = latDeg => Math.log(Math.tan(Math.PI / 4 + deg2rad(latDeg) / 2));
  const projectOceania = ([lon, lat]) => {
    let dLon = lon - 165;
    if (dLon > 180) dLon -= 360;
    if (dLon < -180) dLon += 360;
    const x = 400 + 360 * deg2rad(dLon);
    const y = 250 - 360 * (mercY(lat) - mercY(-18));
    return [x, y];
  };
  const oceaniaChecks = {
    perth: [115.86, -31.95],
    palau: [134.58, 7.51],
    tuvalu: [179.19, -8.52],
    fiji: [178.06, -17.71],
    tonga: [-175.20, -21.14],
    samoa: [-171.76, -13.83],
    french_polynesia: [-149.41, -17.68],
    nz_south: [168.35, -46.41]
  };
  for (const [name, coord] of Object.entries(oceaniaChecks)) {
    const [x, y] = projectOceania(coord);
    assert.ok(x >= 20 && x <= 780 && y >= 20 && y <= 480, `Oceania target ${name} projected off-screen at [${x.toFixed(1)}, ${y.toFixed(1)}]`);
  }

  // Extract and execute extractIslandFeatures on real countries-50m.json
  const extractFnMatch = playHtml.match(/function extractIslandRing\([\s\S]*?\nfunction extractIslandFeatures\(isl, geoFeatures\) \{[\s\S]*?\n\}/);
  assert.ok(extractFnMatch, 'extractIslandFeatures must exist in play/index.html');
  const topojson = require('../lib/topojson.min.js');
  const worldTopo = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'countries-50m.json'), 'utf8'));
  const worldFeats = topojson.feature(worldTopo, worldTopo.objects.countries).features;
  // Mirror runtime _idFixups from play/index.html (Northern Cyprus → 196)
  for (const f of worldFeats) {
    if (f.id === undefined && f.properties && f.properties.name === 'N. Cyprus') f.id = '196';
  }
  worldFeats.push(md.OC_TUVALU_FEATURE);

  const ringArea = ring => {
    let a = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    }
    return Math.abs(a) / 2;
  };
  const islCtx = {
    d3: {
      geoArea: f => {
        const ring = f.geometry.coordinates[0];
        return ringArea(ring);
      }
    }
  };
  vm.createContext(islCtx);
  vm.runInContext(extractFnMatch[0] + '\nthis.__extract = extractIslandFeatures;', islCtx);

  // Divided islands must yield >= 2 polygons (covering all sovereign halves)
  for (const id of ['borneo', 'hispaniola', 'tierra_del_fuego', 'timor', 'png_island', 'cyprus']) {
    const res = islCtx.__extract(allIslands[id], worldFeats);
    assert.ok(res.length >= 2, `Divided island ${id} expected >= 2 polygons, got ${res.length}`);
  }
  assert.equal(allIslands.png_island.name, 'New Guinea', 'png_island must be named New Guinea');
  // Multi-island archipelagos must yield >= 2 polygons
  for (const id of ['hawaii', 'galapagos', 'svalbard', 'falklands', 'fiji_islands', 'solomons_is', 'vanuatu_is', 'cape_verde_is', 'comoros_is', 'maldives_is', 'samoa', 'puerto_rico']) {
    const res = islCtx.__extract(allIslands[id], worldFeats);
    assert.ok(res.length >= 2, `Island group ${id} expected >= 2 polygons, got ${res.length}`);
  }

  // _classifyWater classifies Taiwan Strait as straits (not gulfs)
  const cwMatch = playHtml.match(/function _classifyWater\(w\) \{[\s\S]*?\n\}/);
  assert.ok(cwMatch, '_classifyWater must exist in play/index.html');
  const cwCtx = {};
  vm.createContext(cwCtx);
  vm.runInContext(cwMatch[0] + '\nthis.__cw = _classifyWater;', cwCtx);
  assert.equal(cwCtx.__cw({ name: 'Taiwan Strait', id: 'taiwan_strait' }), 'straits');
  assert.equal(cwCtx.__cw({ name: 'Persian Gulf', id: 'persian_gulf' }), 'gulfs');
  assert.equal(cwCtx.__cw({ name: 'Bay of Bengal', id: 'bay_of_bengal' }), 'gulfs');
  assert.equal(cwCtx.__cw({ name: 'Strait of Magellan', id: 'magellan_strait' }), 'straits');
  const validWaterCats = new Set(['oceans', 'seas', 'gulfs', 'straits', 'lakes']);
  for (const w of [
    ...md.EURO_WATER_BODIES, ...md.AFRICA_WATER_BODIES, ...md.ASIA_WATER_BODIES,
    ...md.NA_WATER_BODIES, ...md.SA_WATER_BODIES, ...md.OC_WATER_BODIES
  ]) {
    assert.ok(validWaterCats.has(cwCtx.__cw(w)), `Unexpected water category for ${w.id} (${w.name}): ${cwCtx.__cw(w)}`);
  }

  // Cotopaxi coordinates & elevation fixed (array format [lon, lat, elevFt])
  const cotopaxis = md.MOUNTAIN_PEAKS.andes_north.filter(p => Array.isArray(p) ? (Math.abs(p[0] - (-78.436)) < 0.01) : p.name === 'Cotopaxi');
  assert.equal(cotopaxis.length, 1, 'Expected exactly 1 Cotopaxi peak');
  assert.equal(cotopaxis[0][1], -0.677);
  assert.equal(cotopaxis[0][2], 19347);
  assert.ok(!md.MOUNTAIN_PEAKS.andes_north.some(p => p[2] === 22834 && Math.abs(p[0] - (-78.436)) < 0.1), 'Corrupted Cotopaxi 22834 entry must be removed');

  // altTargetId / altTargetIds wired into buildPool and handleGameClick
  assert.match(playHtml, /altTargetId:\s*q\.altTargetId \|\| null/);
  assert.match(playHtml, /altTargetIds:\s*Array\.isArray\(q\.altTargetIds\) \? q\.altTargetIds\.slice\(\) : null/);
  assert.match(playHtml, /detectByGeo\(lon, lat, q\.type, q\.altTargetIds\[ai\], detectCd\)/);

  // Tuvalu synthetic feature + globe label
  assert.equal(md.OC_TUVALU_FEATURE.id, '798');
  assert.equal(md.OC_TUVALU_FEATURE.geometry.type, 'MultiPolygon');
  assert.ok(md.OC_TUVALU_FEATURE.geometry.coordinates.length >= 3);
  assert.match(playHtml, /ALL_FEATURES\.push\(OC_TUVALU_FEATURE\)/);
  const genesisCards = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'genesis-cards.json'), 'utf8')).cards;
  assert.equal(genesisCards.length, 200);
  const tuvaluCard = genesisCards.find(c => c.id === 'tuvalu');
  assert.ok(tuvaluCard && tuvaluCard.numId === 798);
});

test('Section 3: COUNTRY_DATA sync (200), Equatorial Guinea capital, UNESCO replacements, deduplication, water typos, trivia fixes', () => {
  const md = loadFullMapData();
  const playHtml = fs.readFileSync(path.join(__dirname, '..', 'play', 'index.html'), 'utf8');

  // COUNTRY_DATA has all 200 unique entries
  assert.equal(Object.keys(md.COUNTRY_DATA).length, 200, 'COUNTRY_DATA must contain all 200 countries/territories');
  assert.equal(md.COUNTRY_DATA[226].capital, 'Ciudad de la Paz');
  assert.equal(md.AFRICA_COUNTRIES[226].capital, 'Ciudad de la Paz');
  assert.equal(md.SA_COUNTRIES[254].isTerritory, true);
  assert.equal(md.OC_COUNTRIES[540].isTerritory, true);
  assert.equal(md.AFRICA_COUNTRIES[732].isTerritory, true);

  // Non-UNESCO sites removed, Neuschwanstein kept
  const allHeritage = Object.fromEntries(
    [...md.EURO_HERITAGE_SITES, ...md.AFRICA_HERITAGE_SITES, ...md.ASIA_HERITAGE_SITES, ...md.NA_HERITAGE_SITES, ...md.SA_HERITAGE_SITES, ...md.OC_HERITAGE_SITES].map(h => [h.id, h])
  );
  for (const removed of ['meiji_shrine', 'fushimi_inari', 'niagara', 'panama_canal', 'torres_del_paine', 'salt_flats', 'amazon_rainforest', 'ciudad_perdida', 'twelve_apostles']) {
    assert.equal(allHeritage[removed], undefined, `Non-UNESCO site ${removed} should have been replaced`);
  }
  for (const added of ['nikko_shrines', 'itsukushima_shrine', 'rideau_canal', 'panama_viejo', 'valparaiso_historic', 'potosi_bolivia', 'central_amazon', 'san_agustin_park', 'tasmanian_wilderness', 'neuschwanstein']) {
    assert.ok(allHeritage[added], `Expected UNESCO site ${added} to exist`);
  }

  // Deduplicated heritage sites
  for (const dup of ['parthenon', 'gaudi', 'okavango_delta', 'halong_bay', 'cahokia_mounds', 'cartagena', 'tierra_del_fuego', 'milford_sound', 'fiordland']) {
    assert.equal(allHeritage[dup], undefined, `Duplicate/misnamed heritage site ${dup} should be removed`);
  }

  // Deduplicated cities
  const allCities = Object.fromEntries(
    [...md.EURO_CITIES, ...md.AFRICA_CITIES, ...md.ASIA_CITIES, ...md.NA_CITIES, ...md.SA_CITIES, ...md.OC_CITIES].map(c => [c.id, c])
  );
  for (const dupCity of ['luanda_city', 'khartoum_city', 'tehran_city', 'hanoi_city', 'suva_city']) {
    assert.equal(allCities[dupCity], undefined, `Duplicate city ${dupCity} should be removed`);
  }

  // Water typos & removals & Murray/Darling split
  const allWaterArr = [
    ...md.EURO_WATER_BODIES, ...md.AFRICA_WATER_BODIES, ...md.ASIA_WATER_BODIES,
    ...md.NA_WATER_BODIES, ...md.SA_WATER_BODIES, ...md.OC_WATER_BODIES
  ];
  const allWater = Object.fromEntries(allWaterArr.map(w => [w.id, w]));
  assert.equal(allWater.golfo_de_california, undefined, 'Duplicate golfo_de_california should be removed');
  assert.equal(allWater.great_barrier, undefined, 'Non-water great_barrier should be removed from OC_WATER_BODIES');
  const waterNames = new Set(allWaterArr.map(w => w.name));
  for (const fixedName of ['Padunskoye More', 'Gulf of Khambhat', 'Olenyok Gulf', 'Prince Albert Sound', 'Northwest Passage', 'Étang Saumâtre', 'Strait of Magellan', 'Bahía Inútil']) {
    assert.ok(waterNames.has(fixedName), `Expected corrected water body name: ${fixedName}`);
  }
  const ocRivers = Object.fromEntries(md.OC_RIVERS.map(r => [r.id, r]));
  assert.equal(ocRivers.murray_darling.name, 'Murray River');
  assert.equal(ocRivers.darling.name, 'Darling River');

  // Trivia & Language fixes & deduplications
  const allTrivia = [
    ...md.EURO_LANGUAGE_QUESTIONS, ...md.ASIA_LANGUAGE_QUESTIONS,
    ...md.EURO_TRIVIA_QUESTIONS, ...md.AFRICA_TRIVIA_QUESTIONS, ...md.ASIA_TRIVIA_QUESTIONS,
    ...md.NA_TRIVIA_QUESTIONS, ...md.SA_TRIVIA_QUESTIONS, ...md.OC_TRIVIA_QUESTIONS
  ];
  const triviaById = Object.fromEntries(allTrivia.map(t => [t.id, t]));
  assert.equal(triviaById.tri_monsoon.targetId, 'india');
  assert.match(triviaById.lang_bahasa.label, /Bahasa Indonesia/);
  assert.ok(!/largest.*oil.*exporter|most oil/i.test(triviaById.tri_oil.clue || ''), 'tri_oil should not make false superlative claim');
  assert.ok(!/busiest cruise/i.test(triviaById.tri_caribbean_cruise.clue || ''), 'tri_caribbean_cruise should not make false superlative claim');
  for (const id of ['lang_basque', 'lang_romanian', 'tri_aurora', 'tri_gorillas', 'tri_dead_sea', 'tri_dmz', 'tri_inuit', 'tri_tango']) {
    assert.ok(triviaById[id].altTargetId || (Array.isArray(triviaById[id].altTargetIds) && triviaById[id].altTargetIds.length > 0), `Expected alternate target(s) on ${id}`);
  }
  for (const removedTrivia of ['tri_coffee_origin', 'tri_silk_road_china', 'tri_salar', 'tri_angel_falls', 'tri_coral_sea', 'tri_rugby_nz']) {
    assert.equal(triviaById[removedTrivia], undefined, `Duplicate trivia ${removedTrivia} should be removed`);
  }

  // Turkey myth fixed
  assert.ok(!/Ben Franklin\\'s choice/.test(playHtml), 'Turkey animal description must not state Franklin national bird myth');
  assert.match(playHtml, /Native North American bird admired by Ben Franklin/);
});

test('Section 4: Genesis Card 2024-2026 updates, 10 historical precision fixes, and multi-capital headers', () => {
  const dataset = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'genesis-cards.json'), 'utf8'));
  const byId = Object.fromEntries(dataset.cards.map(c => [c.id, c]));

  // 2024-2026 geopolitical updates
  assert.equal(byId.eq_guinea.capital, 'Ciudad de la Paz');
  assert.match(byId.eq_guinea.story, /Ciudad de la Paz/i);
  assert.match(byId.syria.story, /December 8, 2024/i);
  assert.match(byId.syria.story, /1920/);
  assert.match(byId.syria.story, /1939/);
  const mauritiusText = `${byId.mauritius.story} ${byId.mauritius.contestedNote || ''}`;
  assert.match(mauritiusText, /May 2025/i);
  assert.match(mauritiusText, /unratified|stalled/i);

  // 10 historical precision fixes
  assert.match(byId.bahamas.story, /1648/);
  assert.match(byId.bahamas.story, /1718/);
  assert.match(byId.canada.story, /1883/);
  assert.match(byId.belarus.story, /9,200/);
  assert.match(byId.belarus.story, /628/);
  assert.match(byId.spain.story, /1713/);
  assert.match(byId.spain.story, /1801/);
  assert.match(byId.france.story, /1947/);
  assert.match(byId.iran.story, /1932/);
  assert.match(byId.iran.story, /1975/);
  assert.match(byId.ghana.story, /Sudan/i);
  assert.match(byId.dominica.story, /1903/);
  assert.match(byId.colombia.story, /1830/);
  assert.match(byId.drc.story, /1\.5 to 10 million/i);
  assert.match(byId.belgium.story, /1\.5 to 10 million/i);

  // Multi-capital & de facto headers
  assert.match(byId.nauru.capital, /Yaren.*de facto/i);
  assert.match(byId.south_africa.capital, /Pretoria.*Cape Town.*Bloemfontein/i);
  assert.match(byId.switzerland.capital, /Bern.*de facto/i);
  assert.match(byId.bolivia.capital, /Sucre.*La Paz/i);
  assert.match(byId.eswatini.capital, /Mbabane.*Lobamba/i);
  assert.match(byId.w_sahara.capital, /El Aaiún|Laayoune/i);
  assert.match(byId.palestine.capital, /Jerusalem|Ramallah/i);
  assert.match(byId.palestine.story, /1988/);
  assert.match(byId.palestine.story, /2012/);
});

function loadFullGameGlobals() {
  const mapCode = fs.readFileSync(path.join(__dirname, '..', 'map-data.js'), 'utf8');
  const playHtml = fs.readFileSync(path.join(__dirname, '..', 'play', 'index.html'), 'utf8');
  const animalMatch = playHtml.match(/const ANIMAL_PRESERVE = \[[\s\S]*?\n\];/);
  assert.ok(animalMatch, 'ANIMAL_PRESERVE array must exist in play/index.html');
  assert.match(playHtml, /window\.ANIMAL_PRESERVE\s*=\s*ANIMAL_PRESERVE;/, 'play/index.html must expose window.ANIMAL_PRESERVE');

  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(
    mapCode +
      '\n' +
      animalMatch[0] +
      '\nthis.__g = { EUROPE_DATA, AFRICA_DATA, ASIA_DATA, NA_DATA, SA_DATA, OC_DATA, ANIMAL_PRESERVE, COUNTRY_DATA };',
    ctx
  );
  return ctx.__g;
}

test('Section 5: World Atlas 3-section Country Dossier two-way cross-check parity across all 200 countries', () => {
  const dataset = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'genesis-cards.json'), 'utf8'));
  const g = loadFullGameGlobals();
  const assetIndex = prebeta6.buildGameAssetIndex(g);
  assert.ok(assetIndex.loadedCount > 900, `Expected >900 indexed game assets, got ${assetIndex.loadedCount}`);

  // 1. Validate zero duplicate trivia/language IDs and 100% valid targets in map-data.js
  const continentDatas = [g.EUROPE_DATA, g.AFRICA_DATA, g.ASIA_DATA, g.NA_DATA, g.SA_DATA, g.OC_DATA];
  const allCountryIds = new Set(Object.values(g.COUNTRY_DATA).map(c => c.id));
  for (const cd of continentDatas) {
    for (const c of Object.values(cd.countries || {})) allCountryIds.add(c.id);
  }
  const seenTriviaIds = new Set();
  const seenLangIds = new Set();
  for (const cd of continentDatas) {
    const localCountryIds = new Set(Object.values(cd.countries || {}).map(c => c.id));
    for (const t of (cd.triviaQuestions || [])) {
      assert.ok(!seenTriviaIds.has(t.id), `Duplicate trivia question ID: ${t.id}`);
      seenTriviaIds.add(t.id);
      assert.ok(localCountryIds.has(t.targetId), `Invalid targetId ${t.targetId} on trivia ${t.id} in ${cd.id}`);
      if (t.altTargetId) {
        assert.ok(allCountryIds.has(t.altTargetId), `Invalid altTargetId ${t.altTargetId} on trivia ${t.id}`);
      }
      if (Array.isArray(t.altTargetIds)) {
        for (const alt of t.altTargetIds) {
          assert.ok(allCountryIds.has(alt), `Invalid altTargetIds entry ${alt} on trivia ${t.id}`);
        }
      }
    }
    for (const l of (cd.languageQuestions || [])) {
      assert.ok(!seenLangIds.has(l.id), `Duplicate language question ID: ${l.id}`);
      seenLangIds.add(l.id);
    }
  }
  assert.ok(seenTriviaIds.size >= 260, `Expected >=260 synced trivia questions, got ${seenTriviaIds.size}`);

  // 2. Strict two-way parity across ALL 200 cards
  const validKinds = new Set(['festival', 'tradition', 'landmark', 'culture']);
  let withLand = 0, withWater = 0, withAnimal = 0, withHeritage = 0, withCities = 0;

  for (const card of dataset.cards) {
    assert.ok(card.environment && typeof card.environment === 'object', `Missing environment on ${card.id}`);
    assert.ok(card.culture && typeof card.culture === 'object', `Missing culture on ${card.id}`);
    assert.ok(card.environment.biomeLabel && card.environment.biomeLabel.length >= 6, `Missing biomeLabel on ${card.id}`);
    assert.ok(card.environment.summary && card.environment.summary.length >= 40, `Missing environment summary on ${card.id}`);
    assert.ok(!/[*`_]/.test(card.environment.biomeLabel + ' ' + card.environment.summary), `Raw markdown in environment of ${card.id}`);

    for (const ref of (card.environment.landFeatureIds || [])) {
      assert.ok(assetIndex[ref.type] && assetIndex[ref.type][ref.id], `Dangling land feature ${ref.type}:${ref.id} on ${card.id}`);
    }
    for (const ref of (card.environment.waterFeatureIds || [])) {
      assert.ok(assetIndex[ref.type] && assetIndex[ref.type][ref.id], `Dangling water feature ${ref.type}:${ref.id} on ${card.id}`);
    }
    for (const aid of (card.environment.animalIds || [])) {
      assert.ok(assetIndex.animal[aid], `Dangling animalId ${aid} on ${card.id}`);
    }
    for (const hid of (card.culture.heritageIds || [])) {
      assert.ok(assetIndex.heritage[hid], `Dangling heritageId ${hid} on ${card.id}`);
    }
    for (const cid of (card.culture.cityIds || [])) {
      assert.ok(assetIndex.city[cid], `Dangling cityId ${cid} on ${card.id}`);
    }
    for (const lid of (card.culture.languageIds || [])) {
      assert.ok(assetIndex.language[lid], `Dangling languageId ${lid} on ${card.id}`);
    }
    assert.ok(
      (card.culture.triviaItems && card.culture.triviaItems.length > 0) ||
      (card.culture.languageIds && card.culture.languageIds.length > 0),
      `Expected at least 1 synced cultural highlight for ${card.id}`
    );
    for (const ti of (card.culture.triviaItems || [])) {
      assert.ok(assetIndex.trivia[ti.id], `Dangling triviaItem ${ti.id} on ${card.id}`);
      assert.ok(validKinds.has(ti.kind), `Invalid trivia kind ${ti.kind} on ${card.id}:${ti.id}`);
      assert.ok(ti.fact && ti.fact.length >= 16, `Trivia fact too short on ${card.id}:${ti.id}`);
      assert.ok(!/[*`_]/.test(ti.fact), `Raw markdown in trivia fact on ${card.id}:${ti.id}`);
      assert.ok(!/\?$/.test(ti.fact.trim()), `Unconverted question mark in trivia fact on ${card.id}:${ti.id}: ${ti.fact}`);
    }

    if ((card.environment.landFeatureIds || []).length > 0) withLand++;
    if ((card.environment.waterFeatureIds || []).length > 0) withWater++;
    if ((card.environment.animalIds || []).length > 0) withAnimal++;
    if ((card.culture.heritageIds || []).length > 0) withHeritage++;
    if ((card.culture.cityIds || []).length > 0) withCities++;
  }

  assert.ok(withLand >= 130, `Expected >=130 countries with land features, got ${withLand}`);
  assert.ok(withWater >= 115, `Expected >=115 countries with water features, got ${withWater}`);
  assert.ok(withAnimal >= 30, `Expected >=30 countries with Preserve wildlife, got ${withAnimal}`);
  assert.ok(withHeritage >= 50, `Expected >=50 countries with UNESCO sites, got ${withHeritage}`);
  assert.ok(withCities >= 90, `Expected >=90 countries with notable cities, got ${withCities}`);

  // 3. Audit guardrails: ZERO questions anywhere in rendered languages or trivia, zero broken transforms, key factual fixes
  const questionStartRe = /^(which|where|what|who|whose|in which|find the|locate the)\b/i;
  for (const card of dataset.cards) {
    const res = prebeta6.resolveCardAssets(card, assetIndex);
    // Environment summary must be a complete sentence (not starting with bare third-person verb like "Spans..." or "Transitions...")
    assert.ok(
      !/^(Spans|Transitions|Encompasses|Combines|Connects|Divides|Progresses|Stretches|Bridges|Splits|Ranges|Features|Centers|Climbs|Steps|Packs|Unites|Rises|Dramatically)\b/.test(res.summary),
      `Subjectless fragment in environment summary of ${card.id}: ${res.summary}`
    );
    assert.ok(!/\?/.test(res.summary), `Question mark in environment summary of ${card.id}`);
    // Every resolved language must be declarative (never a quiz question)
    for (const lang of res.languages) {
      assert.ok(!/\?/.test(lang.name + ' ' + lang.clue), `Question mark leaked in language display of ${card.id}: ${lang.name}`);
      assert.ok(!questionStartRe.test(lang.name), `Quiz question leaked in language display of ${card.id}: ${lang.name}`);
    }
    // Every trivia fact must be declarative and well-formed
    for (const ti of res.triviaItems) {
      assert.ok(!/\?/.test(ti.fact), `Question mark leaked in trivia fact of ${card.id}:${ti.id}`);
      assert.ok(!questionStartRe.test(ti.fact), `Quiz question leaked in trivia fact of ${card.id}:${ti.id}`);
      assert.ok(!/\b(founded was|invented was)\b/i.test(ti.fact), `Inverted grammar in ${card.id}:${ti.id}: ${ti.fact}`);
    }
  }

  // Spot-check specific factual & language fixes from the audit
  const byId = Object.fromEntries(dataset.cards.map(c => [c.id, c]));
  const swissRes = prebeta6.resolveCardAssets(byId.switzerland, assetIndex);
  assert.equal(swissRes.languages.length, 1);
  assert.equal(swissRes.languages[0].name, 'German, French, Italian, and Romansh');
  assert.equal(swissRes.languages[0].clue, 'four official languages');
  assert.ok(swissRes.rivers.some(r => r.id === 'rhine'), 'Switzerland must include Rhine River');
  assert.ok(!swissRes.rivers.some(r => r.id === 'danube'), 'Switzerland must not include Danube River');

  const fijiRes = prebeta6.resolveCardAssets(byId.fiji, assetIndex);
  assert.equal(fijiRes.rivers.length, 0, 'Fiji must have zero antimeridian-bleed continental rivers');
  assert.equal(fijiRes.landByGroup.mountain.length, 0, 'Fiji must not include Andes mountains');

  const russiaRes = prebeta6.resolveCardAssets(byId.russia, assetIndex);
  assert.ok(!russiaRes.rivers.some(r => r.id === 'yukon' || r.id === 'mackenzie'), 'Russia must not include North American rivers');
  assert.ok(!russiaRes.landByGroup.peninsula.some(p => p.id === 'crimean'), 'Russia must not list Crimean Peninsula');
  const ukraineRes = prebeta6.resolveCardAssets(byId.ukraine, assetIndex);
  assert.ok(ukraineRes.landByGroup.peninsula.some(p => p.id === 'crimean'), 'Ukraine must list Crimean Peninsula');

  assert.ok(!byId.oman.culture.triviaItems.some(t => /Burj Khalifa/i.test(t.fact)), 'Oman must not claim Burj Khalifa');
  assert.ok(!byId.sri_lanka.culture.triviaItems.some(t => /originated in Sri Lanka/i.test(t.fact)), 'Sri Lanka must not claim Diwali originated there');
  assert.ok(!byId.nepal.culture.triviaItems.some(t => /originated in Nepal/i.test(t.fact)), 'Nepal must not claim Diwali originated there');
  assert.ok(!byId.zambia.culture.triviaItems.some(t => /Lake of Stars/i.test(t.fact)), 'Zambia must not claim Lake of Stars festival');
  assert.ok(!byId.drc.culture.triviaItems.some(t => /Brazzaville/i.test(t.fact)), 'DR Congo must not claim Brazzaville FESPAM');
  assert.match(byId.south_korea.culture.triviaItems.find(t => t.id === 'tri_dmz').fact, /North Korea and South Korea/);
  assert.match(byId.sweden.culture.triviaItems.find(t => t.id === 'tri_ikea').fact, /IKEA was founded/);
  assert.match(byId.denmark.culture.triviaItems.find(t => t.id === 'tri_lego').fact, /LEGO building bricks were invented/);

  const brazilRes = prebeta6.resolveCardAssets(byId.brazil, assetIndex);
  assert.ok(brazilRes.rivers.some(r => /amazon/i.test(r.name)), 'Brazil must include Amazon River');
  assert.ok(!brazilRes.rivers.some(r => /orinoco/i.test(r.name)), 'Brazil must not include Orinoco River');
  assert.ok(brazilRes.animals.length >= 3, 'Brazil must include Animal Preserve wildlife');
  assert.ok(brazilRes.triviaItems.some(t => /carnival/i.test(t.fact)), 'Brazil must include Carnival highlight');

  const tuvaluRes = prebeta6.resolveCardAssets(byId.tuvalu, assetIndex);
  assert.equal(tuvaluRes.hasLand, false);
  assert.equal(tuvaluRes.hasWater, false);
  assert.equal(tuvaluRes.animals.length, 0);
  assert.ok(tuvaluRes.triviaItems.some(t => /fatele/i.test(t.fact)), 'Tuvalu must include Fatele cultural highlight');

  assert.ok(prebeta6.filterGenesisCards(dataset.cards, { search: 'Oktoberfest' }, assetIndex).some(c => c.id === 'germany'));
  assert.ok(prebeta6.filterGenesisCards(dataset.cards, { search: 'Atacama' }, assetIndex).some(c => c.id === 'chile'));
  assert.ok(prebeta6.filterGenesisCards(dataset.cards, { search: 'Alps' }, assetIndex).some(c => c.id === 'switzerland'));
  assert.ok(prebeta6.filterGenesisCards(dataset.cards, { search: 'Angkor' }, assetIndex).some(c => c.id === 'cambodia'));
  assert.ok(prebeta6.filterGenesisCards(dataset.cards, { search: 'Romansh' }, assetIndex).some(c => c.id === 'switzerland'));
});

test('Section 6: Age-gated social popups, single-use tokenized buttons, and removal of clunky room/friend codes from UI', () => {
  const compliance = require('../assets/compliance-helpers.js');
  const yr = 2026;

  // 1. canReceiveSocialPopups age & COPPA gating
  assert.equal(compliance.canReceiveSocialPopups(null, yr), false, 'Guest must never receive social popups');
  assert.equal(compliance.canReceiveSocialPopups({ handle: 'NoId', birthYear: 2000 }, yr), false, 'Profile without id must not receive social popups');
  assert.equal(
    compliance.canReceiveSocialPopups({ id: 'u-kid-local', birthYear: 2016, localOnly: true, parentConsentStatus: 'local_only' }, yr),
    false,
    'Under-13 local-only profile must never receive social popups'
  );
  assert.equal(
    compliance.canReceiveSocialPopups({ id: 'u-kid-pending', birthYear: 2016, parentEmail: 'p@example.com', localOnly: true, parentConsentStatus: 'pending' }, yr),
    false,
    'Under-13 pending parent consent must never receive social popups'
  );
  assert.equal(
    compliance.canReceiveSocialPopups({ id: 'u-kid-verified', birthYear: 2016, parentEmail: 'p@example.com', localOnly: false, parentConsentStatus: 'verified' }, yr),
    true,
    'Under-13 with verified Email Plus parental consent may receive social popups'
  );
  assert.equal(
    compliance.canReceiveSocialPopups({ id: 'u-teen', birthYear: 2013, localOnly: false }, yr),
    true,
    '13+ active profile may receive social popups'
  );
  assert.equal(
    compliance.canReceiveSocialPopups({ id: 'u-teen-paused', birthYear: 2013, localOnly: false, allowFriendRequests: false }, yr),
    false,
    'Profile with paused friend requests must not receive social popups'
  );

  // 2. Single-use action token registry (profile-bound, sender-bound, expiry, replay rejection)
  const reg = prebeta6.createActionTokenRegistry(60_000);
  const t0 = 1_700_000_000_000;
  const tok = reg.issue('profile-A', 'sender-X', 'friend_request', t0);
  assert.match(tok, /^act_/);

  // Mismatched profile / sender / kind rejected without consuming
  assert.deepEqual(reg.consume(tok, 'profile-B', 'sender-X', 'friend_request', t0 + 1000), { ok: false, reason: 'mismatch' });
  assert.deepEqual(reg.consume(tok, 'profile-A', 'sender-Y', 'friend_request', t0 + 1000), { ok: false, reason: 'mismatch' });
  assert.deepEqual(reg.consume(tok, 'profile-A', 'sender-X', 'challenge', t0 + 1000), { ok: false, reason: 'mismatch' });

  // Valid consume succeeds once, replay immediately fails
  assert.deepEqual(reg.consume(tok, 'profile-A', 'sender-X', 'friend_request', t0 + 5000), { ok: true });
  assert.deepEqual(reg.consume(tok, 'profile-A', 'sender-X', 'friend_request', t0 + 5001), { ok: false, reason: 'invalid_token' });

  // Expired token fails
  const tokExp = reg.issue('profile-A', 'sender-Z', 'friend_request', t0);
  assert.deepEqual(reg.consume(tokExp, 'profile-A', 'sender-Z', 'friend_request', t0 + 60_001), { ok: false, reason: 'expired' });

  // 3. UI regression guard: clunky Room Code & Friend Code controls removed from Friends & Challenge UI
  const featSrc = fs.readFileSync(path.join(__dirname, '..', 'assets', 'features-prebeta6.js'), 'utf8');
  assert.ok(!featSrc.includes('Create Private Room'), 'UI must not include Create Private Room button');
  assert.ok(!featSrc.includes('Instant Private Room'), 'UI must not include Instant Private Room card');
  assert.ok(!featSrc.includes('Backup Room Code'), 'Challenge wait modal must not display Backup Room Code');
  assert.ok(!featSrc.includes('Your Friend Code'), 'Friends UI must not display Your Friend Code card');
  assert.ok(!featSrc.includes('fr-join-input'), 'Friends UI must not include Room Code join input');
  assert.ok(!featSrc.includes('fr-create-room'), 'Friends UI must not include Create Private Room button ID');
  assert.ok(featSrc.includes('showIncomingFriendRequestBanner'), 'Live incoming friend request popup must be implemented');
  assert.ok(featSrc.includes('data-action-token'), 'Popup action buttons must carry single-use action tokens');

  // 4. reconcileFriendsSnapshot immediately flips Pending -> Friends when accepted (or -> none if declined)
  const prevState = {
    allowRequests: true,
    friends: [],
    incoming: [],
    outgoing: [{ player_id: 'p-b', handle: 'Cartographer99' }],
    blocked: [],
    lookupResult: {
      found: true,
      relation_status: 'pending_sent',
      player: { player_id: 'p-b', handle: 'Cartographer99' }
    }
  };
  const afterAccept = prebeta6.reconcileFriendsSnapshot(prevState, {
    allow_friend_requests: true,
    friends: [{ player_id: 'p-b', handle: 'Cartographer99', rating: 1410 }],
    incoming: [],
    outgoing: [],
    blocked: []
  });
  assert.equal(afterAccept.nextLookupRelation, 'friends', 'Accepted friend must flip lookupResult from pending_sent to friends');
  assert.equal(afterAccept.changed, true);
  assert.equal(afterAccept.newlyAccepted.length, 1);
  assert.equal(afterAccept.newlyAccepted[0].handle, 'Cartographer99');

  const afterDecline = prebeta6.reconcileFriendsSnapshot(prevState, {
    allow_friend_requests: true,
    friends: [],
    incoming: [],
    outgoing: [],
    blocked: []
  });
  assert.equal(afterDecline.nextLookupRelation, 'none', 'Declined request must reset lookupResult from pending_sent back to none');
  assert.equal(afterDecline.changed, true);
  assert.equal(afterDecline.newlyAccepted.length, 0);
});

test('Section 7: Solo timed mode uses a single non-repeating shuffled deck, ends on timer or completion, and shows Card X / Y HUD count', () => {
  const playHtml = fs.readFileSync(path.join(__dirname, '..', 'play', 'index.html'), 'utf8');
  const deckBlockMatch = playHtml.match(/function shuffleCards\(list\) \{[\s\S]*?function updateWeight\(deck\) \{[\s\S]*?\n\}/);
  assert.ok(deckBlockMatch, 'shuffleCards / initDeck / drawCard / updateWeight block must exist in play/index.html');

  const ctx = { Math };
  vm.createContext(ctx);
  vm.runInContext(deckBlockMatch[0] + '\nthis.__fns = { shuffleCards, initDeck, drawCard, updateWeight };', ctx);
  const { initDeck, drawCard, updateWeight } = ctx.__fns;

  const samplePool = Array.from({ length: 12 }, (_, i) => ({ id: 'card_' + i, label: 'Q' + i }));

  // Solo timed mode draws each card once without repeating, then returns null
  let timedDeck = initDeck(samplePool, 'timed');
  assert.equal(timedDeck.mode, 'timed');
  assert.equal(timedDeck.remaining.length, 12);
  const seenTimed = [];
  for (let i = 0; i < 12; i++) {
    const step = drawCard(timedDeck);
    assert.ok(step.card, `Expected card on draw ${i + 1}`);
    seenTimed.push(step.card.id);
    timedDeck = updateWeight(step.deck, step.card.id, i % 2 === 0);
  }
  assert.equal(new Set(seenTimed).size, 12, 'Solo timed deck must never repeat any card');
  assert.equal(timedDeck.remaining.length, 0, 'Solo timed deck must have 0 remaining after drawing all cards');
  assert.equal(drawCard(timedDeck).card, null, 'Drawing after shuffled deck completes must return null');

  // Solo all mode also drains cleanly with zero repeats
  let allDeck = initDeck(samplePool, 'all');
  const seenAll = [];
  for (let i = 0; i < 12; i++) {
    const step = drawCard(allDeck);
    assert.ok(step.card);
    seenAll.push(step.card.id);
    allDeck = step.deck;
  }
  assert.equal(new Set(seenAll).size, 12, 'All Cards deck must draw every card once');
  assert.equal(drawCard(allDeck).card, null);

  // H2H mode preserves prebuilt order
  let h2hDeck = initDeck(samplePool, 'h2h');
  assert.equal(drawCard(h2hDeck).card.id, 'card_0');

  // Verify HUD card counter, timer expiry, and deck completion wiring in play/index.html
  assert.match(playHtml, /if\s*\(\(_game\.deck\.mode === 'all' \|\| _game\.deck\.mode === 'timed'\)\s*&&\s*\(!_game\.deck\.remaining \|\| _game\.deck\.remaining\.length === 0\)\)\s*\{\s*endGame\('deck_complete'\);/, 'advanceToNextCard must end timed round when shuffled deck finishes');
  assert.match(playHtml, /if\s*\(_game\.timeRemaining <= 0\)\s*\{\s*_game\.timeRemaining = 0;\s*updateGameUI\(\);\s*endGame\('time_up'\);/, 'gameTick must end timed round on timer expiry');
  assert.match(playHtml, /'Card '\s*\+\s*cardNum\s*\+\s*' \/ '\s*\+\s*totalCards/, 'updateGameUI must display Card X / Y in solo HUD');
  assert.match(playHtml, /gr\.mode === 'timed' && gr\.endReason === 'time_up'[\s\S]{0,80}Time's Up!/, 'renderResults must label timer expiration clearly');
  assert.match(playHtml, /Deck Complete!/, 'renderResults must label full timed deck completion clearly');
});

test('Section 8: Quick Round option, temporary avatar, zero persistence/PII, Credits counter, Admin breakdown, gameStatsStore', async () => {
  const playHtml = fs.readFileSync(path.join(__dirname, '..', 'play', 'index.html'), 'utf8');
  const adminHtml = fs.readFileSync(path.join(__dirname, '..', 'play', 'admin', 'index.html'), 'utf8');
  const featSrc = fs.readFileSync(path.join(__dirname, '..', 'assets', 'features-prebeta6.js'), 'utf8');
  const schemaSql = fs.readFileSync(path.join(__dirname, '..', 'docs', 'supabase_schema.sql'), 'utf8');
  const shared = require('../assets/shared.js');

  // 1. UI hooks on s-profiles & s-credits
  assert.match(playHtml, /id="btn-quick-round"/, 's-profiles must render Quick Round button');
  assert.match(playHtml, /id="credits-total-games"/, 's-credits must include global total games counter element');

  // 2. Quick Round zero-persistence & non-career stat guards
  assert.match(playHtml, /function saveProfiles\(\)\s*\{\s*if\s*\(activeProfile\s*&&\s*activeProfile\.isQuickRound\)\s*return;/, 'saveProfiles must early-return for Quick Round');
  assert.match(playHtml, /function startQuickRound\(/, 'startQuickRound must exist');
  assert.match(playHtml, /function generateTempQuickAvatar\(/, 'generateTempQuickAvatar must exist');
  assert.match(playHtml, /if\s*\(window\.activeProfile\s*&&\s*!window\.activeProfile\.isQuickRound\s*&&\s*q\s*&&\s*q\.id\)/, 'mastered tracking must skip Quick Round');
  assert.match(playHtml, /if\s*\(profile\s*&&\s*!isH2H\s*&&\s*!isQuickRound\)/, 'renderResults must skip profile stats/badges/submitRound for Quick Round');
  assert.match(playHtml, /incrementGameCount\('quick_round'\)/, 'renderResults must increment global quick_round count');
  assert.match(playHtml, /incrementGameCount\('solo'\)/, 'renderResults must increment global solo count');
  assert.match(playHtml, /incrementGameCount\('h2h'\)/, 'finishH2HMatch must increment global h2h count');
  assert.match(playHtml, /id="btn-results-profiles"/, 'Quick Round results must offer Sign In / Switch Profile button');
  assert.match(playHtml, /function estimateGrade\(profile\)\s*\{\s*if\s*\(profile\s*&&\s*profile\.isQuickRound\)\s*return\s*8;/, 'Quick Round temp profile must default to level 8 (+3 levels over fallback 5)');
  assert.match(featSrc, /profile\.isQuickRound/, 'features-prebeta6 must block social/friends UI for Quick Round');

  // 3. Admin global count & schema checks
  assert.match(adminHtml, /_adminGlobalGameStats/, 'admin panel must track global game stats');
  assert.match(adminHtml, /window\.gameStatsStore\.fetchGlobalStats/, 'admin cloud sync must fetch global game stats');
  assert.match(adminHtml, /Quick Rounds/, 'admin Play Mode Breakdown must display Quick Rounds');
  assert.match(schemaSql, /CREATE TABLE IF NOT EXISTS (?:public\.)?global_game_stats/, 'schema must define global_game_stats');
  assert.match(schemaSql, /increment_global_game_count/, 'schema must define increment_global_game_count RPC');
  assert.match(schemaSql, /get_global_game_stats/, 'schema must define get_global_game_stats RPC');

  // 4. gameStatsStore runtime unit checks (anon-only headers, mode validation, offline queue)
  assert.ok(shared.gameStatsStore, 'shared.js must export gameStatsStore');
  const invalidRes = await shared.gameStatsStore.incrementGameCount('invalid_mode');
  assert.equal(invalidRes.ok, false);
  assert.equal(invalidRes.error, 'invalid_game_mode');

  // Offline queueing without localStorage profile writes
  const lsStore = {};
  const origLs = global.localStorage;
  const origFetch = global.fetch;
  const origNav = global.navigator;
  try {
    global.localStorage = {
      getItem: (k) => (k in lsStore ? lsStore[k] : null),
      setItem: (k, v) => { lsStore[k] = String(v); },
      removeItem: (k) => { delete lsStore[k]; }
    };
    Object.defineProperty(global, 'navigator', { value: { onLine: false }, configurable: true });
    const qRes = await shared.gameStatsStore.incrementGameCount('quick_round');
    assert.equal(qRes.queued, true);
    assert.deepEqual(JSON.parse(lsStore.mapolis_pending_game_counts), { quick_round: 1, solo: 0, h2h: 0 });
    assert.equal(lsStore.nsg_profiles, undefined, 'Quick Round must never touch nsg_profiles');

    // Online flush sends anon-only request (no auth_uid or player_id) and clears queue
    Object.defineProperty(global, 'navigator', { value: { onLine: true }, configurable: true });
    const calls = [];
    global.fetch = async (url, opts) => {
      calls.push({ url, opts });
      return {
        ok: true,
        json: async () => ({ total_games: 115, quick_round_games: 1, solo_games: 42, h2h_games: 72 })
      };
    };
    const flushRes = await shared.gameStatsStore.flushPendingCounts();
    assert.equal(flushRes.flushed, 1);
    assert.equal(lsStore.mapolis_pending_game_counts, undefined);
    assert.equal(calls.length, 1);
    assert.match(calls[0].url, /\/rest\/v1\/rpc\/increment_global_game_count$/);
    assert.equal(calls[0].opts.body, JSON.stringify({ p_mode: 'quick_round' }));
    assert.equal(calls[0].opts.headers.apikey, calls[0].opts.headers.Authorization.replace('Bearer ', ''));
  } finally {
    global.localStorage = origLs;
    global.fetch = origFetch;
    if (origNav !== undefined) {
      Object.defineProperty(global, 'navigator', { value: origNav, configurable: true });
    }
  }
});

test('Section 9: Local profile card sign-in gate, preloaded readOnly handle, offline/local verification, all-age passwords, and auth RPCs', async () => {
  const playHtml = fs.readFileSync(path.join(__dirname, '..', 'play', 'index.html'), 'utf8');
  const schemaSql = fs.readFileSync(path.join(__dirname, '..', 'docs', 'supabase_schema.sql'), 'utf8');

  // 1. selectProfile gates local cards behind openRestoreProfileModal and never directly routes to s-setup
  const selMatch = playHtml.match(/async function selectProfile\(index\) \{[\s\S]*?\n\}/);
  assert.ok(selMatch, 'selectProfile function must exist in play/index.html');
  assert.ok(!/go\(['"]s-setup['"]\)/.test(selMatch[0]), 'selectProfile must never navigate directly to s-setup without authenticating');
  assert.match(selMatch[0], /openRestoreProfileModal\(\{[\s\S]*handle:\s*target\.handle[\s\S]*localProfile:\s*target[\s\S]*mode:\s*modalMode/, 'selectProfile must open Sign In modal with preloaded handle and localProfile');
  assert.match(selMatch[0], /getOwnedAuthFlags\(target\.id\)/, 'selectProfile must query getOwnedAuthFlags when local passwordHash is missing');

  // 2. openRestoreProfileModal preloads handle readOnly for local cards, includes set_pw fallback, and verifies locally when offline/localOnly
  const modalMatch = playHtml.match(/function openRestoreProfileModal\(opts\) \{[\s\S]*?\n\}/);
  assert.ok(modalMatch, 'openRestoreProfileModal(opts) must exist in play/index.html');
  assert.match(modalMatch[0], /handleInput\.value\s*=\s*preloadedHandle/, 'openRestoreProfileModal must preload #restore-handle-input');
  assert.match(modalMatch[0], /handleInput\.readOnly\s*=\s*true/, 'openRestoreProfileModal must lock username readOnly when opened from a local card');
  assert.match(modalMatch[0], /id="restore-panel-set-pw"/, 'openRestoreProfileModal must include set-initial-password fallback panel');
  assert.match(modalMatch[0], /setInitialPassword\(localProfile\.id,\s*hash\)/, 'set-initial-password panel must call syncStore.setInitialPassword for cloud profiles');
  assert.match(modalMatch[0], /mustVerifyLocally\s*=\s*!cloudConfigured\s*\|\|\s*!onlineNow\s*\|\|\s*\(localProfile && !isCloudAllowedForProfile\(localProfile\)\)/, 'Sign In modal must verify locally when offline or COPPA localOnly');
  assert.match(modalMatch[0], /mergeProfiles\(allProfiles\[existingIdx\],\s*match\)/, 'completeSignIn must merge remote/local state via mergeProfiles');

  // 3. All ages (18+, 13-17, <13) require password creation while keeping under-13 localOnly by default
  const runCreateMatch = playHtml.match(/async function runCreate\(goToAvatar\) \{[\s\S]*?\n    \}/);
  assert.ok(runCreateMatch, 'runCreate must exist in play/index.html');
  assert.ok(playHtml.indexOf('Profile Password') !== -1, 'Under-13 profile form must include Profile Password');
  assert.match(runCreateMatch[0], /const rawPw = pwEl \? pwEl\.value : '';[\s\S]*rawPw\.length < 8[\s\S]*newProfile\.passwordHash\s*=\s*passwordHash;\s*\n\s*newProfile\.hasPassword\s*=\s*true;/, 'runCreate must validate and hash password across all ages');
  assert.match(runCreateMatch[0], /if\s*\(isUnder13\)\s*\{\s*newProfile\.localOnly\s*=\s*true;/, 'Under-13 profiles must remain localOnly by default');

  // 4. Returning to #s-profiles clears activeProfile and ACTIVE_KEY
  assert.match(playHtml, /if\s*\(id === 's-profiles'\)\s*\{\s*activeProfile = null;\s*window\.activeProfile = null;\s*try\s*\{\s*localStorage\.removeItem\(ACTIVE_KEY\);/, "go('s-profiles') must clear active session");

  // 5. schema SQL + shared.js RPC wrappers
  assert.match(schemaSql, /CREATE OR REPLACE FUNCTION public\.get_owned_profile_auth_flags\(p_player_id uuid\)[\s\S]*SECURITY DEFINER[\s\S]*GRANT EXECUTE ON FUNCTION public\.get_owned_profile_auth_flags\(uuid\) TO authenticated/, 'schema must define SECURITY DEFINER get_owned_profile_auth_flags');
  assert.match(schemaSql, /CREATE OR REPLACE FUNCTION public\.set_initial_password\(p_player_id uuid, p_password_hash text\)[\s\S]*AND password_hash IS NULL[\s\S]*GRANT EXECUTE ON FUNCTION public\.set_initial_password\(uuid, text\) TO authenticated/, 'schema must define SECURITY DEFINER set_initial_password with NULL guard');

  assert.equal(typeof shared.syncStore.getOwnedAuthFlags, 'function');
  assert.equal(typeof shared.syncStore.setInitialPassword, 'function');

  // Input validation & offline fail-closed checks on syncStore.setInitialPassword / getOwnedAuthFlags
  const badHashRes = await shared.syncStore.setInitialPassword('11111111-2222-4333-8444-555555555555', 'short');
  assert.equal(badHashRes.ok, false);
  const origNav = global.navigator;
  const origFetch = global.fetch;
  try {
    Object.defineProperty(global, 'navigator', { value: { onLine: false }, configurable: true });
    assert.equal(await shared.syncStore.getOwnedAuthFlags('11111111-2222-4333-8444-555555555555'), null);
    const offlineSet = await shared.syncStore.setInitialPassword('11111111-2222-4333-8444-555555555555', 'pbkdf2$100000$' + 'a'.repeat(64));
    assert.equal(offlineSet.ok, false);
    assert.equal(offlineSet.offline, true);
  } finally {
    global.fetch = origFetch;
    if (origNav !== undefined) {
      Object.defineProperty(global, 'navigator', { value: origNav, configurable: true });
    }
  }
});

test('Section 10: Country Cards modal and entry buttons use "Country Cards" branding instead of "World Atlas"', () => {
  const playHtml = fs.readFileSync(path.join(__dirname, '..', 'play', 'index.html'), 'utf8');
  const featSrc = fs.readFileSync(path.join(__dirname, '..', 'assets', 'features-prebeta6.js'), 'utf8');

  assert.match(playHtml, /id="gp-atlas"[^>]*>📖 Country Cards</, 'Setup picker button must read Country Cards');
  assert.match(playHtml, /id="btn-profile-atlas"[^>]*>📖 Country Cards</, 'Profile screen button must read Country Cards');
  assert.ok(!/World Atlas/.test(playHtml), 'play/index.html must not contain World Atlas UI copy');

  assert.match(featSrc, />Country Cards<\/h2>/, 'Country Cards modal heading must read Country Cards');
  assert.match(featSrc, /aria-label="Country Cards view mode"/, 'View mode tablist aria-label must read Country Cards');
  assert.match(featSrc, /Loading Country Cards…/, 'Loading message must read Country Cards');
  assert.match(featSrc, /Could not load Country Cards right now\./, 'Error message must read Country Cards');
  assert.match(featSrc, /Solo play and Country Cards work offline\./, 'Offline banner must refer to Country Cards');
  assert.match(featSrc, /Tap to open Country Card/, 'Globe hover readout must say Country Card');
  assert.ok(!/Learn why borders matter/i.test(featSrc), 'Country card modal must not include Learn why borders matter footer link');
  assert.ok(!/gc-lines-link/.test(featSrc), 'Country card modal must not include gc-lines-link');

  // Country Cards globe matches MapolisGlobe palette without graticule grid
  const drawGlobeMatch = featSrc.match(/function drawGlobe\(\) \{[\s\S]*?\n    \}/);
  assert.ok(drawGlobeMatch, 'drawGlobe must exist in features-prebeta6.js');
  assert.ok(!/geoGraticule10|pathGen\(graticule\)/.test(featSrc), 'Country Cards globe must not render graticule grid lines');
  assert.match(drawGlobeMatch[0], /ctx\.fillStyle\s*=\s*'#1a3a70'/, 'Country Cards globe ocean must use #1a3a70');
  assert.match(drawGlobeMatch[0], /ctx\.fillStyle\s*=\s*'rgba\(100,190,80,0\.78\)'/, 'Country Cards globe land fill must match MapolisGlobe');
  assert.match(drawGlobeMatch[0], /ctx\.strokeStyle\s*=\s*'rgba\(142,218,118,0\.95\)'/, 'Country Cards globe border stroke must match MapolisGlobe');
  assert.match(drawGlobeMatch[0], /ctx\.strokeStyle\s*=\s*'rgba\(142,218,118,0\.4\)'/, 'Country Cards globe rim stroke must match MapolisGlobe');
  assert.ok(!/decimateRing/.test(featSrc), 'Country Cards globe must not decimate individual country rings (causes border gaps)');
  assert.match(featSrc, /topojson\.merge\(topoRaw,\s*topoRaw\.objects\.countries\.geometries\)/, 'Country Cards globe must render contiguous merged landmass');
  assert.match(featSrc, /topojson\.mesh\(topoRaw,\s*topoRaw\.objects\.countries\)/, 'Country Cards globe must stroke unified TopoJSON border mesh');

  // Top entries counter removed and search updates #atlas-content without destroying #atlas-search
  assert.ok(!/\/\s*'\s*\+\s*allCards\.length\s*\+\s*' entries/.test(featSrc), 'Country Cards header must not display X / 200 entries counter');
  assert.match(featSrc, /id="atlas-content"/, 'Country Cards must isolate results in #atlas-content so #atlas-search stays mounted');
  assert.match(featSrc, /function renderAtlasListContent\(contentEl, data\)/, 'Country Cards must update #atlas-content via renderAtlasListContent');

  // Search supports diacritic folding, aliases, and accurate relevance ranking
  const dataset = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'genesis-cards.json'), 'utf8'));
  const prebeta6 = require('../assets/features-prebeta6.js');
  assert.equal(prebeta6.filterGenesisCards(dataset.cards, { search: 'brasilia' })[0].id, 'brazil');
  assert.equal(prebeta6.filterGenesisCards(dataset.cards, { search: 'cote' })[0].id, 'ivory_coast');
  assert.equal(prebeta6.filterGenesisCards(dataset.cards, { search: 'sao tome' })[0].id, 'sao_tome');
  assert.equal(prebeta6.filterGenesisCards(dataset.cards, { search: 'america' })[0].id, 'usa');
  const usaIds = prebeta6.filterGenesisCards(dataset.cards, { search: 'usa' }).map(c => c.id);
  assert.equal(usaIds[0], 'usa');
  assert.ok(!usaIds.includes('israel') && !usaIds.includes('zambia'), 'usa search must not falsely match Jerusalem or Lusaka');
  assert.equal(prebeta6.filterGenesisCards(dataset.cards, { search: 'holland' })[0].id, 'netherlands');
  assert.equal(prebeta6.filterGenesisCards(dataset.cards, { search: 'england' })[0].id, 'uk');
});

test('Section 11: SEO indexing, sitemap, robots.txt, updated Beta Welcome copy, and repo cleanliness', () => {
  const playHtml = fs.readFileSync(path.join(__dirname, '..', 'play', 'index.html'), 'utf8');
  const adminHtml = fs.readFileSync(path.join(__dirname, '..', 'play', 'admin', 'index.html'), 'utf8');
  const robotsTxt = fs.readFileSync(path.join(__dirname, '..', 'robots.txt'), 'utf8');
  const sitemapXml = fs.readFileSync(path.join(__dirname, '..', 'sitemap.xml'), 'utf8');

  // Public indexing enabled for /play/, blocked for admin & functions
  assert.match(playHtml, /<meta name="robots" content="index,follow">/, 'play/index.html must allow search engine indexing');
  assert.ok(!/<meta name="robots" content="noindex,nofollow">/.test(playHtml), 'play/index.html must not contain noindex,nofollow');
  assert.match(playHtml, /<link rel="canonical" href="https:\/\/play\.mapolis\.app\/play\/">/, 'Canonical URL must be present');
  assert.match(playHtml, /<title>Mapolis – Free Interactive World Geography Quiz Game<\/title>/, 'SEO title should be present and within optimal length');
  assert.match(playHtml, /<meta name="description" content="[^"]{110,160}">/, 'Meta description should be 110-160 characters');
  assert.match(playHtml, /<meta property="og:title"/, 'OpenGraph og:title tag must be present');
  assert.match(playHtml, /<meta property="og:image" content="https:\/\/play\.mapolis\.app\/pwa-512x512\.png">/, 'OpenGraph image must use self-hosted asset');
  assert.match(playHtml, /<meta name="twitter:card" content="summary_large_image">/, 'Twitter summary card meta must be present');
  assert.match(playHtml, /<script type="application\/ld\+json">[\s\S]*"EducationalApplication"[\s\S]*"WebApplication"|<script type="application\/ld\+json">[\s\S]*"WebApplication"[\s\S]*"EducationalApplication"/, 'JSON-LD schema must declare WebApplication and EducationalApplication');
  assert.match(playHtml, /<noscript>[\s\S]*Country Cards[\s\S]*Quick Round/, 'Crawler-readable noscript summary should describe core game modes');

  assert.match(adminHtml, /<meta name="robots" content="noindex,nofollow">/, 'Admin portal must remain noindex,nofollow');
  assert.match(robotsTxt, /Sitemap:\s*https:\/\/play\.mapolis\.app\/sitemap\.xml/);
  assert.match(robotsTxt, /Disallow:\s*\/play\/admin/);
  assert.match(sitemapXml, /<loc>https:\/\/play\.mapolis\.app\/play\/<\/loc>/);

  // Welcome modal accuracy checks
  const welcomeMatch = playHtml.match(/function showBetaWelcome\(\) \{[\s\S]*?\n\}/);
  assert.ok(welcomeMatch, 'showBetaWelcome must exist');
  assert.ok(!/trusted friends and family/i.test(welcomeMatch[0]), 'Welcome note must not claim invite-only friends/family');
  assert.ok(!/On any page, when you click your avatar/i.test(welcomeMatch[0]), 'Welcome note must not claim avatar links from every page');
  assert.ok(!/full access/i.test(welcomeMatch[0]), 'Welcome note must not claim all avatar packs are unlocked');
  assert.match(welcomeMatch[0], /Thank you for playing Mapolis!/, 'Welcome note must include updated greeting');
  assert.match(welcomeMatch[0], /informative country cards/i, 'Welcome note must mention informative country cards');
  assert.match(welcomeMatch[0], /dev notes button/i, 'Welcome note must reference the dev notes button on the profile page');

  // Leftover dev copy / debug / scratch artifact checks
  assert.ok(!/Data coming in Phase 5/i.test(playHtml), 'Stale Phase 5 placeholder text must be removed');
  assert.ok(!/nova_scotia rawRings/.test(playHtml), 'Dead Nova Scotia debug logging must be removed');
  const publicDir = path.join(__dirname, '..', 'public');
  if (fs.existsSync(publicDir)) {
    const publicEntries = fs.readdirSync(publicDir).filter(e => e !== 'assets');
    assert.deepEqual(publicEntries, [], 'Unused public/ directory with scratch paste artifact must be removed');
  }
});

test('Section 12: Exhaustive Solo, Back-button, and 728-iteration H2H deck simulations have zero leaks or duplicates', () => {
  const acorn = require('acorn');
  const walk = require('acorn-walk');
  const playHtml = fs.readFileSync(path.join(__dirname, '..', 'play', 'index.html'), 'utf8');
  const mapDataSrc = fs.readFileSync(path.join(__dirname, '..', 'map-data.js'), 'utf8');

  const scripts = [...playHtml.matchAll(/<script(?![^>]*(?:src=|application\/ld\+json))[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]);
  const mainScript = scripts.sort((a, b) => b.length - a.length)[0];
  const ast = acorn.parse(mainScript, { ecmaVersion: 'latest' });
  const fns = {};
  walk.simple(ast, {
    FunctionDeclaration(node) {
      if (node.id && node.id.name) fns[node.id.name] = mainScript.slice(node.start, node.end);
    }
  });

  const needed = [
    '_classifyWater', 'getContinentData', 'getCombinedContinentData',
    'buildPool', 'getCardCount', 'shuffleCards', 'initDeck', 'drawCard',
    'createH2HPRNG', 'seededShuffleH2H', 'makeSoloConfigForH2HPlayer', 'buildH2HDeck'
  ];
  const ctx = { window: {}, activeProfile: { id: 'p_nepal', country: 'Nepal', stats: {} }, WORLD_DATA: null };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(
    mapDataSrc +
    '\nthis.COUNTRY_DATA = COUNTRY_DATA; this.OCEAN_BODIES = typeof OCEAN_BODIES !== "undefined" ? OCEAN_BODIES : []; this.window = this;\n' +
    '["EURO","AFRICA","ASIA","NA","SA","OC"].forEach(p => {' +
    '["_COUNTRIES","_MOUNTAINS","_PENINSULAS","_ISLANDS","_ARCHIPELAGOS","_RIVERS","_WATER_BODIES","_CITIES","_HERITAGE_SITES","_LANGUAGE_QUESTIONS","_TRIVIA_QUESTIONS"].forEach(s => {' +
    'try { this[p+s] = eval(p+s); } catch(e) {} }); });\n' +
    'var _dualWaterIds = ["caspian_sea"];\n' +
    'var _CONTINENT_PREFIXES = { "europe":"EURO", "africa":"AFRICA", "asia":"ASIA", "north-america":"NA", "south-america":"SA", "oceania":"OC" };\n' +
    'var _ALL_CONTINENT_KEYS = ["europe","africa","asia","north-america","south-america","oceania"];\n' +
    needed.map(n => { if (!fns[n]) throw new Error('Missing fn: ' + n); return fns[n]; }).join('\n'),
    ctx
  );

  const continents = ['globe', 'europe', 'africa', 'asia', 'north-america', 'south-america', 'oceania'];
  const catsDefault = { countries: true, capitals: true, flags: true, landforms: false, water: false, cities: false, culture: false };
  const catsAll = { countries: true, capitals: true, flags: true, landforms: true, water: true, cities: true, culture: true };

  // 1. Solo pool & count parity + zero duplicate IDs across all 7 continents x 13 tiers
  for (const cont of continents) {
    for (let tier = 1; tier <= 13; tier++) {
      for (const cats of [catsDefault, catsAll]) {
        const cfg = { continent: cont, categories: cats, tierCeiling: tier };
        const cd = ctx.getCombinedContinentData(cont);
        const pool = ctx.buildPool(cfg, cd);
        const expectedCount = ctx.getCardCount(cont, cats, tier);
        assert.equal(pool.length, expectedCount, `getCardCount mismatch for ${cont} tier ${tier}`);
        const ids = pool.map(c => c.id);
        assert.equal(new Set(ids).size, ids.length, `Duplicate card IDs found in ${cont} tier ${tier}`);
      }
    }
  }

  // 2. Non-repeating deck + goBackCard sequence preservation
  const europePool = ctx.buildPool({ continent: 'europe', categories: catsDefault, tierCeiling: 6 }, ctx.getCombinedContinentData('europe'));
  let simDeck = ctx.initDeck(europePool, 'timed');
  assert.equal(simDeck.remaining.length, europePool.length);
  const drawnIds = [];
  let drawRes;
  while (true) {
    drawRes = ctx.drawCard(simDeck);
    simDeck = drawRes.deck;
    if (!drawRes.card) break;
    drawnIds.push(drawRes.card.id);
  }
  assert.equal(drawnIds.length, europePool.length, 'Timed solo deck must deal every card once without repeating');
  assert.equal(new Set(drawnIds).size, europePool.length, 'Timed solo deck must contain zero duplicate draws');

  // Verify unshift back-button semantics keep next card next (not pushed to end)
  const firstTwo = europePool.slice(0, 2);
  let testDeck = { mode: 'all', remaining: firstTwo.slice() };
  const d1 = ctx.drawCard(testDeck);
  const d2 = ctx.drawCard(d1.deck);
  d2.deck.remaining.unshift(d2.card);
  const dRetry = ctx.drawCard(d2.deck);
  assert.equal(dRetry.card.id, d2.card.id, 'Returning from a card must keep it at the front of remaining');

  // 3. Exhaustive 728-iteration H2H deck test (including low tiers, null opponent continent, and mismatched pairs)
  const countryListAll = new Set(continents.slice(1));
  for (const c1 of continents) {
    for (const c2 of [null, ...continents]) {
      for (let tier = 1; tier <= 13; tier++) {
        const s1 = { continent: c1, features: { capitals: true, rivers: true } };
        const s2 = { continent: c2, features: { flags: true, islands: true } };

        ctx.activeProfile = { id: 'p_nepal', country: 'Nepal', stats: {} };
        const deckA = ctx.buildH2HDeck(s1, s2, tier, 'match_seed_' + tier);
        ctx.activeProfile = { id: 'p_peru', country: 'Peru', stats: {} };
        const deckB = ctx.buildH2HDeck(s1, s2, tier, 'match_seed_' + tier);

        assert.equal(deckA.length, 10, `H2H deck must always have 10 cards (${c1} vs ${c2} tier ${tier})`);
        assert.equal(new Set(deckA.map(c => c.id)).size, 10, `H2H deck must have 10 unique cards (${c1} vs ${c2} tier ${tier})`);
        assert.deepEqual(deckA.map(c => c.id), deckB.map(c => c.id), 'H2H deck must ignore player home country for cross-client determinism');

        const ec1 = c1 || c2 || 'globe';
        const ec2 = c2 || c1 || 'globe';
        const allowed = (ec1 === 'globe' || ec2 === 'globe')
          ? new Set(continents)
          : new Set([ec1, ec2]);
        for (const card of deckA) {
          assert.ok(allowed.has(card.continent), `Unmatching continent card "${card.id}" (${card.continent}) leaked into H2H (${c1} vs ${c2} tier ${tier})`);
        }

        // Swapped argument symmetry check when both explicitly picked
        if (c2 !== null) {
          const deckSwap = ctx.buildH2HDeck(s2, s1, tier, 'match_seed_' + tier);
          assert.deepEqual(deckA.map(c => c.id), deckSwap.map(c => c.id), `H2H deck must be symmetric under (sel1, sel2) swap (${c1} vs ${c2} tier ${tier})`);
        }
      }
    }
  }

  // 4. Verify mismatched two-continent low-tier H2H pulls from BOTH chosen continents cleanly
  const euroAfricaLow = ctx.buildH2HDeck({ continent: 'europe', features: {} }, { continent: 'africa', features: {} }, 2, 'ea_low_1');
  const euroCount = euroAfricaLow.filter(c => c.continent === 'europe').length;
  const africaCount = euroAfricaLow.filter(c => c.continent === 'africa').length;
  assert.equal(euroCount + africaCount, 10);
  assert.ok(euroCount >= 3 && africaCount >= 3, `Expected balanced Europe+Africa deck, got europe=${euroCount}, africa=${africaCount}`);

  // 5. Verify rematch clears _h2h.sharedDeck and bot rematch rotates matchId
  const startSetupMatch = playHtml.match(/function startH2HSetupScreen\(\) \{[\s\S]*?_h2hSetup = \{/);
  assert.ok(startSetupMatch, 'startH2HSetupScreen must exist');
  assert.match(startSetupMatch[0], /_h2h\.sharedDeck\s*=\s*null;/, 'startH2HSetupScreen must reset _h2h.sharedDeck');
  const botRematchMatches = [...playHtml.matchAll(/_h2h\.matchId\s*=\s*'bot_'[\s\S]{0,200}?startH2HSetupScreen\(\);/g)];
  assert.ok(botRematchMatches.length >= 2, 'Both bot rematch handlers must generate a fresh bot matchId before launching setup');
});

test('betav1: avatar Star locks (11 styles + packs) and solo flawless full-deck tier advancement', () => {
  const playHtml = fs.readFileSync(path.join(__dirname, '..', 'play', 'index.html'), 'utf8');
  const avatarAssetsSrc = fs.readFileSync(path.join(__dirname, '..', 'avatar-assets.js'), 'utf8');

  const extractFn = (name) => {
    const startIdx = playHtml.indexOf(`function ${name}(`);
    assert.ok(startIdx >= 0, `Missing function ${name}`);
    let depth = 0, started = false, endIdx = startIdx;
    for (let i = startIdx; i < playHtml.length; i++) {
      if (playHtml[i] === '{') { depth++; started = true; }
      else if (playHtml[i] === '}') {
        depth--;
        if (started && depth === 0) { endIdx = i + 1; break; }
      }
    }
    return playHtml.slice(startIdx, endIdx);
  };

  const lockBlockStart = playHtml.indexOf('// ── Avatar lock & purchase model ──');
  const lockBlockEnd = playHtml.indexOf('var cF="avataaars"', lockBlockStart);
  assert.ok(lockBlockStart > 0 && lockBlockEnd > lockBlockStart, 'Avatar lock block must exist');
  const lockBlock = playHtml.slice(lockBlockStart, lockBlockEnd);

  const tierLabelsMatch = playHtml.match(/const TIER_LABELS = \[[\s\S]*?\];/);
  assert.ok(tierLabelsMatch, 'TIER_LABELS must exist');

  const vm = require('vm');
  const ctx = {
    window: {},
    console,
    Date,
    Math,
    Object,
    Array,
    recordStarPurchase: (profile, cost) => {
      if ((profile.stats.cr || 0) < cost) return false;
      profile.stats.cr -= cost;
      return true;
    }
  };
  vm.createContext(ctx);
  vm.runInContext(avatarAssetsSrc, ctx);
  vm.runInContext(lockBlock, ctx);
  vm.runInContext(tierLabelsMatch[0], ctx);
  vm.runInContext(extractFn('getBaseGrade'), ctx);
  vm.runInContext(extractFn('estimateGrade'), ctx);
  vm.runInContext(extractFn('applySoloTierProgression'), ctx);

  // 1. Avatar locking checks
  const allTypes = Object.keys(ctx.FS);
  assert.equal(allTypes.length, 14, 'Expected 14 avatar types');
  const freeTypes = allTypes.filter(k => !ctx.isAvatarTypeLocked(k));
  const lockedTypes = allTypes.filter(k => ctx.isAvatarTypeLocked(k));
  assert.deepEqual(freeTypes, ['avataaars', 'miniavs', 'personas'], 'First 3 starter avatar types must remain free');
  assert.equal(lockedTypes.length, 11, 'Remaining 11 avatar types must be locked for Star unlocks');

  const prof = { id: 'p_av', stats: { cr: 1000 }, unlockedAvatar: { types: {}, packs: {} } };
  for (const fk of lockedTypes) {
    assert.equal(ctx.isAvatarTypeUnlocked(prof, fk), false, `${fk} must start locked`);
    assert.ok(ctx.getAvatarTypeCost(fk) >= 150, `${fk} type cost must be >= 150 Stars`);
    assert.ok(ctx.getAvatarPackCost(fk) >= 50, `${fk} pack cost must be >= 50 Stars`);
    const cats = ctx.FS[fk].cats().filter(c => c.p !== '_skin' && c.i.length > 0);
    for (const c of cats) {
      const preview = ctx.getAvatarPreviewItems(fk, c.k);
      assert.ok(preview.length >= 1 && preview.length <= 3, `${fk}.${c.k} must expose 1-3 starter preview items`);
      const defVal = ctx.FS[fk].def && ctx.FS[fk].def.s && ctx.FS[fk].def.s[c.p];
      if (defVal && c.i.includes(defVal)) {
        assert.ok(preview.includes(defVal), `${fk}.${c.k} starter preview must include default item ${defVal}`);
      }
      if (c.i.length > 3) {
        const lockedItem = c.i.find(item => !preview.includes(item));
        assert.ok(lockedItem, `${fk}.${c.k} must have locked items behind its pack`);
        assert.equal(ctx.isAvatarItemUnlocked(prof, fk, c.k, lockedItem), false);
      }
    }
  }

  // Purchasing a locked type & category pack deducts Stars and unlocks items
  const poorProf = { id: 'p_poor', stats: { cr: 50 }, unlockedAvatar: { types: {}, packs: {} } };
  assert.equal(ctx.purchaseAvatarType(poorProf, 'bottts').ok, false, 'Insufficient Stars must be rejected');

  const buyType = ctx.purchaseAvatarType(prof, 'bottts');
  assert.equal(buyType.ok, true, 'Purchasing bottts with enough Stars must succeed');
  assert.equal(prof.stats.cr, 400, 'bottts costs 600 Stars');
  assert.equal(ctx.isAvatarTypeUnlocked(prof, 'bottts'), true);

  const buyPack = ctx.purchaseAvatarPack(prof, 'bottts', 'eyes');
  assert.equal(buyPack.ok, true, 'Purchasing bottts eyes pack must succeed');
  assert.equal(prof.stats.cr, 250, 'bottts eyes pack costs 150 Stars');
  for (const eyeItem of ctx.FS.bottts.cats().find(c => c.k === 'eyes').i) {
    assert.equal(ctx.isAvatarItemUnlocked(prof, 'bottts', 'eyes', eyeItem), true);
  }

  // 2. Solo flawless full-deck tier promotion checks
  const curYear = new Date().getFullYear();
  const makeProfile = (baseTier, adjust = 0) => ({
    birthYear: curYear - (baseTier + 5),
    stats: { gradeAdjust: adjust }
  });

  // Case A: Tier 5 player clears Tier 5 Globe full deck flawlessly -> promoted to Tier 6
  const pA = makeProfile(5, 0);
  const rA = ctx.applySoloTierProgression(pA, {
    mode: 'all', continent: 'globe', endReason: 'deck_complete', tierCeiling: 5,
    totalCards: 12, correct: 12, wrong: 0, mistakes: {}
  });
  assert.equal(rA.tierPromoted, true);
  assert.equal(rA.prevTier, 5);
  assert.equal(rA.newTier, 6);
  assert.equal(ctx.estimateGrade(pA), 6);

  // Case B: Tier 5 player clears Tier 7 (Hard) Globe full deck flawlessly -> promoted to Tier 8
  const pB = makeProfile(5, 0);
  const rB = ctx.applySoloTierProgression(pB, {
    mode: 'timed', continent: 'globe', endReason: 'deck_complete', tierCeiling: 7,
    totalCards: 18, correct: 18, wrong: 0, mistakes: {}
  });
  assert.equal(rB.tierPromoted, true);
  assert.equal(rB.newTier, 8);
  assert.equal(ctx.estimateGrade(pB), 8);

  // Case C: Tier 8 player clears Tier 5 (lower tier) Globe full deck flawlessly -> profile NOT changed
  const pC = makeProfile(8, 0);
  const rC = ctx.applySoloTierProgression(pC, {
    mode: 'all', continent: 'globe', endReason: 'deck_complete', tierCeiling: 5,
    totalCards: 15, correct: 15, wrong: 0, mistakes: {}
  });
  assert.equal(rC.tierPromoted, false);
  assert.equal(pC.stats.gradeAdjust, 0, 'Must not modify gradeAdjust when player is already above played tier');
  assert.equal(ctx.estimateGrade(pC), 8);

  // Case D: Tier 8 player clears Easy (Tier 7) Globe full deck flawlessly -> already above Tier 7, profile NOT changed
  const pD = makeProfile(8, 0);
  const rD = ctx.applySoloTierProgression(pD, {
    mode: 'all', continent: 'globe', endReason: 'deck_complete', tierCeiling: 7,
    totalCards: 20, correct: 20, wrong: 0, mistakes: {}
  });
  assert.equal(rD.tierPromoted, false);
  assert.equal(pD.stats.gradeAdjust, 0, 'Easy deck (Tier 7) must not promote a Tier 8 player');
  assert.equal(ctx.estimateGrade(pD), 8);

  // Case E: Tier 5 player clears Tier 5 Globe full deck with 1 mistake -> no instant tier jump
  const pE = makeProfile(5, 0);
  const rE = ctx.applySoloTierProgression(pE, {
    mode: 'all', continent: 'globe', endReason: 'deck_complete', tierCeiling: 5,
    totalCards: 12, correct: 11, wrong: 1, mistakes: { country_fr: 1 }
  });
  assert.equal(rE.tierPromoted, false);
  assert.equal(Math.floor(ctx.estimateGrade(pE)), 5);

  // Case F: Tier 5 player gets 100% on partial timed Globe round (time_up) -> no instant tier jump
  const pF = makeProfile(5, 0);
  const rF = ctx.applySoloTierProgression(pF, {
    mode: 'timed', continent: 'globe', endReason: 'time_up', tierCeiling: 5,
    totalCards: 20, correct: 8, wrong: 0, mistakes: {}
  });
  assert.equal(rF.tierPromoted, false);
  assert.equal(ctx.estimateGrade(pF), 5);

  // Case G: Tier 13 player (Luminary) clears Tier 13 Globe flawlessly -> stays capped at 13
  const pG = makeProfile(8, 5);
  assert.equal(ctx.estimateGrade(pG), 13);
  const rG = ctx.applySoloTierProgression(pG, {
    mode: 'all', continent: 'globe', endReason: 'deck_complete', tierCeiling: 13,
    totalCards: 10, correct: 10, wrong: 0, mistakes: {}
  });
  assert.equal(rG.tierPromoted, false);
  assert.equal(ctx.estimateGrade(pG), 13);

  // Case H: Tier 8 player clears Tier 8 Globe flawlessly -> advances into earned upper tiers (Tier 9 Geographer)
  const pH = makeProfile(8, 0);
  const rH = ctx.applySoloTierProgression(pH, {
    mode: 'all', continent: 'globe', endReason: 'deck_complete', tierCeiling: 8,
    totalCards: 14, correct: 14, wrong: 0, mistakes: {}
  });
  assert.equal(rH.tierPromoted, true);
  assert.equal(rH.newTier, 9);
  assert.equal(rH.newTitle, 'Geographer');
  assert.equal(ctx.estimateGrade(pH), 9);

  // Case I: Tier 5 player clears a SINGLE CONTINENT flawlessly -> uses gradual +0.3 increment, NOT instant tier jump
  const pI = makeProfile(5, 0);
  const rI = ctx.applySoloTierProgression(pI, {
    mode: 'all', continent: 'europe', endReason: 'deck_complete', tierCeiling: 5,
    totalCards: 12, correct: 12, wrong: 0, mistakes: {}
  });
  assert.equal(rI.tierPromoted, false, 'Single continent flawless clear must not trigger instant tier jump');
  assert.ok(Math.abs(pI.stats.gradeAdjust - 0.3) < 1e-9, 'Single continent flawless clear (10+ cards) must still add +0.3 increment');
  assert.equal(Math.floor(ctx.estimateGrade(pI)), 5);

  // Case J: Tier 8 player clears a SINGLE CONTINENT at a lower tier (Tier 5) flawlessly -> profile unchanged
  const pJ = makeProfile(8, 0);
  const rJ = ctx.applySoloTierProgression(pJ, {
    mode: 'all', continent: 'oceania', endReason: 'deck_complete', tierCeiling: 5,
    totalCards: 12, correct: 12, wrong: 0, mistakes: {}
  });
  assert.equal(rJ.tierPromoted, false);
  assert.equal(pJ.stats.gradeAdjust, 0, 'Lower-tier single continent must not bump higher-tier profile');
});

test('Section 14: HTTP security headers, hardened admin auth/CSP/fonts, and leaderboard_profiles isolation', () => {
  const acorn = require('acorn');
  const netlifyToml = fs.readFileSync(path.join(__dirname, '..', 'netlify.toml'), 'utf8');
  const adminHtml = fs.readFileSync(path.join(__dirname, '..', 'play', 'admin', 'index.html'), 'utf8');
  const playHtml = fs.readFileSync(path.join(__dirname, '..', 'play', 'index.html'), 'utf8');
  const sharedJs = fs.readFileSync(path.join(__dirname, '..', 'assets', 'shared.js'), 'utf8');

  // Netlify security headers
  assert.match(netlifyToml, /X-Frame-Options\s*=\s*"DENY"/, 'netlify.toml must set X-Frame-Options: DENY');
  assert.match(netlifyToml, /X-Content-Type-Options\s*=\s*"nosniff"/, 'netlify.toml must set X-Content-Type-Options: nosniff');
  assert.match(netlifyToml, /Referrer-Policy\s*=\s*"strict-origin-when-cross-origin"/, 'netlify.toml must set Referrer-Policy');
  assert.match(netlifyToml, /Permissions-Policy\s*=/, 'netlify.toml must set Permissions-Policy');
  assert.match(netlifyToml, /Strict-Transport-Security\s*=/, 'netlify.toml must set HSTS');
  assert.match(netlifyToml, /Content-Security-Policy\s*=.*frame-ancestors 'none'/, 'netlify.toml CSP must enforce frame-ancestors none');
  assert.match(netlifyToml, /for\s*=\s*"\/admin"[\s\S]*Cache-Control\s*=\s*"no-store"/, '/admin must set Cache-Control: no-store');
  assert.match(netlifyToml, /for\s*=\s*"\/admin"[\s\S]*X-Robots-Tag\s*=\s*"noindex, nofollow"/, '/admin must set X-Robots-Tag: noindex, nofollow');

  // Admin portal hardening
  assert.match(adminHtml, /<link rel="stylesheet" href="\/fonts\.css">/, 'Admin portal must use self-hosted /fonts.css');
  assert.ok(!/fonts\.googleapis\.com/i.test(adminHtml), 'Admin portal must not load external Google Fonts');
  assert.match(adminHtml, /<meta http-equiv="Content-Security-Policy"/, 'Admin portal must include CSP meta tag');
  assert.ok(!/ADMIN_PW|nsg_admin_pw|Enter Master Password/i.test(adminHtml), 'Admin portal must not contain hardcoded master password');
  assert.ok(!/<!--[\s\S]*?-->/.test(adminHtml), 'Admin portal must not contain HTML comments');

  // Every inline script in admin portal must parse cleanly and have zero comments
  const re = /<script(?![^>]*src=)[^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  let scriptCount = 0;
  let commentCount = 0;
  while ((m = re.exec(adminHtml)) !== null) {
    scriptCount++;
    acorn.parse(m[1], { ecmaVersion: 'latest', onComment: () => { commentCount++; } });
  }
  assert.ok(scriptCount >= 1, 'Admin portal must contain inline scripts');
  assert.equal(commentCount, 0, 'Admin portal inline scripts must have zero dev comments');

  // Shared layer & H2H stats must use leaderboard_profiles and never fall back to anon admin reads
  assert.ok(!/rest\/v1\/profiles'\s*\+\s*qs/.test(sharedJs), 'fetchLeaderboard must not fall back to direct profiles table');
  assert.match(sharedJs, /session\.user\.app_metadata\s*&&\s*session\.user\.app_metadata\.role\s*===\s*'admin'/, 'getCurrentUser must recognize server-set app_metadata admin role');
  assert.match(sharedJs, /async function completeRecoverySession/, 'shared.js must expose completeRecoverySession for admin password setup');
  assert.match(sharedJs, /async function updateAuthPassword/, 'shared.js must expose updateAuthPassword for admin password setup');
  assert.match(adminHtml, /admin-setpw-modal/, 'Admin portal must support Supabase recovery password setup');
  assert.match(playHtml, /\/rest\/v1\/leaderboard_profiles\?select=player_id/, 'H2H queue stats must query leaderboard_profiles instead of profiles');
});











