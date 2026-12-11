import { STARTER_POLLING_UNITS } from '../../../src/data/nigeriaPollingUnits.js';

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...extraHeaders },
  });
}

async function withEdgeCache(request, ttlSeconds, producer) {
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = cache ? new Request(request.url, { method: 'GET' }) : null;
  if (cache && cacheKey) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }
  const response = await producer();
  if (cache && cacheKey && response.ok) {
    const toCache = response.clone();
    toCache.headers.set('Cache-Control', `public, max-age=${ttlSeconds}`);
    await cache.put(cacheKey, toCache).catch(() => {});
  }
  return response;
}

// Ephemeral fallback store when D1 (env.DB) is not yet bound
const memSources = new Map();
const memSocial = new Map();

const CANONICAL_STATES = new Map([
  ['abia', 'Abia'], ['adamawa', 'Adamawa'], ['akwa ibom', 'Akwa Ibom'], ['anambra', 'Anambra'],
  ['bauchi', 'Bauchi'], ['bayelsa', 'Bayelsa'], ['benue', 'Benue'], ['borno', 'Borno'],
  ['cross river', 'Cross River'], ['delta', 'Delta'], ['ebonyi', 'Ebonyi'], ['edo', 'Edo'],
  ['ekiti', 'Ekiti'], ['enugu', 'Enugu'], ['fct abuja', 'FCT Abuja'], ['abuja', 'FCT Abuja'],
  ['fct', 'FCT Abuja'], ['gombe', 'Gombe'], ['imo', 'Imo'], ['jigawa', 'Jigawa'],
  ['kaduna', 'Kaduna'], ['kano', 'Kano'], ['katsina', 'Katsina'], ['kebbi', 'Kebbi'],
  ['kogi', 'Kogi'], ['kwara', 'Kwara'], ['lagos', 'Lagos'], ['nasarawa', 'Nasarawa'],
  ['niger', 'Niger'], ['ogun', 'Ogun'], ['ondo', 'Ondo'], ['osun', 'Osun'],
  ['oyo', 'Oyo'], ['plateau', 'Plateau'], ['rivers', 'Rivers'], ['sokoto', 'Sokoto'],
  ['taraba', 'Taraba'], ['yobe', 'Yobe'], ['zamfara', 'Zamfara'],
]);

function normalizeState(raw) {
  const s = String(raw || '').trim();
  if (!s || s.toUpperCase() === 'ALL') return '';
  return CANONICAL_STATES.get(s.toLowerCase()) || s;
}

function detectPlatform(rawUrl) {
  const u = String(rawUrl || '').toLowerCase();
  if (u.includes('youtube.com') || u.includes('youtu.be')) return 'youtube';
  if (u.includes('tiktok.com')) return 'tiktok';
  if (u.includes('instagram.com')) return 'instagram';
  if (u.includes('x.com') || u.includes('twitter.com')) return 'x';
  if (u.includes('facebook.com') || u.includes('fb.watch')) return 'facebook';
  if (u.includes('.m3u8')) return 'hls';
  return 'video';
}

export async function handleElection(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;

  // 0. GET /api/election/thumb/:videoId — same-origin YouTube thumbnail proxy (prevents WebGL tainted canvas)
  if (path.startsWith('/api/election/thumb/') && request.method === 'GET') {
    const videoId = decodeURIComponent(path.slice('/api/election/thumb/'.length)).replace(/[^a-zA-Z0-9_-]/g, '');
    if (!videoId) return jsonResponse({ error: 'Invalid video ID' }, 400);
    let upstream = await fetch(`https://i.ytimg.com/vi/${videoId}/hqdefault_live.jpg`, {
      cf: { cacheTtl: 5 },
    }).catch(() => null);
    let isLiveThumb = Boolean(upstream?.ok);
    if (!isLiveThumb) {
      upstream = await fetch(`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`);
    }
    if (!upstream?.ok) return new Response('Thumbnail unavailable', { status: 502 });
    return new Response(upstream.body, {
      status: 200,
      headers: {
        'Content-Type': upstream.headers.get('Content-Type') || 'image/jpeg',
        'Cache-Control': isLiveThumb ? 'no-store' : 'public, max-age=300',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Expose-Headers': 'X-Thumb-Mode',
        'X-Thumb-Mode': isLiveThumb ? 'live' : 'static',
      },
    });
  }

  // 1c. GET /api/election/search?q=...
  if (path === '/api/election/search' && request.method === 'GET') {
    const q = url.searchParams.get('q')?.trim() || '';
    if (q.length < 2) return jsonResponse({ pollingUnits: [] });
    let units = [];
    if (env.DB) {
      const isPuCodePrefix = /^\d{2}(\/\d{0,3})*$/.test(q);
      const stmt = isPuCodePrefix
        ? env.DB.prepare(
            'SELECT * FROM polling_units WHERE pu_code LIKE ? ORDER BY pu_code LIMIT 25',
          ).bind(`${q}%`)
        : env.DB.prepare(
            `SELECT * FROM polling_units
             WHERE pu_code LIKE ? OR lower(name) LIKE lower(?) OR lower(ward) LIKE lower(?) OR lower(lga) LIKE lower(?) OR lower(state) LIKE lower(?)
             ORDER BY pu_code LIMIT 25`,
          ).bind(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
      const { results } = await stmt.all();
      units = (results || []).map((u) => ({
        puCode: u.pu_code,
        name: u.name,
        locationDesc: u.location_desc,
        state: u.state,
        lga: u.lga,
        ward: u.ward,
        lat: u.lat,
        lon: u.lon,
        precision: u.precision,
        asOf: u.as_of,
      }));
    }
    if (units.length === 0) {
      const needle = q.toLowerCase();
      units = STARTER_POLLING_UNITS.filter((u) =>
        [u.puCode, u.name, u.ward, u.lga, u.state].some((v) =>
          String(v || '').toLowerCase().includes(needle),
        ),
      ).slice(0, 25);
    }
    return jsonResponse({ pollingUnits: units }, 200, { 'Cache-Control': 'public, max-age=120' });
  }

  // 1a. GET /api/election/lgas?state=...
  if (path === '/api/election/lgas' && request.method === 'GET') {
    const rawState = url.searchParams.get('state')?.trim() || '';
    const state = normalizeState(rawState);
    let lgas = [];
    if (env.DB && state) {
      try {
        const { results } = await env.DB.prepare(
          'SELECT DISTINCT lga FROM polling_units WHERE state = ? ORDER BY lga ASC'
        ).bind(state).all();
        lgas = (results || []).map((r) => r.lga).filter(Boolean);
      } catch {
        lgas = [];
      }
    }
    if (lgas.length === 0) {
      lgas = [...new Set(
        STARTER_POLLING_UNITS
          .filter((u) => !state || u.state.toLowerCase() === state.toLowerCase())
          .map((u) => u.lga),
      )].sort();
    }
    return jsonResponse({ lgas }, 200, { 'Cache-Control': 'public, max-age=3600' });
  }

  // 1b. GET /api/election/polling-units?state=...&lga=...
  if (path === '/api/election/polling-units' && request.method === 'GET') {
    return withEdgeCache(request, 300, async () => {
      const rawState = url.searchParams.get('state')?.trim() || '';
      const state = normalizeState(rawState);
      const lga = url.searchParams.get('lga')?.trim() || '';
      const hasLga = Boolean(lga && lga.toUpperCase() !== 'ALL');
      let baseUnits = [];
      const byPu = new Map();

      if (env.DB) {
        try {
          let stmt;
          if (state && hasLga) {
            stmt = env.DB.prepare(
              'SELECT * FROM polling_units WHERE state = ? AND lga IN (?, ?) ORDER BY pu_code',
            ).bind(state, lga, lga.toUpperCase());
          } else if (state) {
            stmt = env.DB.prepare(
              'SELECT * FROM polling_units WHERE state = ? ORDER BY pu_code LIMIT 500',
            ).bind(state);
          } else {
            stmt = env.DB.prepare('SELECT * FROM polling_units ORDER BY pu_code LIMIT 200');
          }
          const { results: units } = await stmt.all();
          if (units && units.length > 0) {
            baseUnits = units.map((u) => ({
              puCode: u.pu_code,
              name: u.name,
              locationDesc: u.location_desc,
              state: u.state,
              lga: u.lga,
              ward: u.ward,
              registeredVoters: u.registered_voters,
              lat: u.lat,
              lon: u.lon,
              precision: u.precision,
              asOf: u.as_of,
            }));
          }

          let allSources = [];
          if (baseUnits.length > 0) {
            const codes = baseUnits.map((u) => u.puCode);
            for (let i = 0; i < codes.length; i += 80) {
              const chunk = codes.slice(i, i + 80);
              const placeholders = chunk.map(() => '?').join(', ');
              const res = await env.DB.prepare(
                `SELECT pu_code, mode, source_number, url, platform, submitted_by, created_at FROM pu_sources WHERE pu_code IN (${placeholders}) ORDER BY source_number ASC`,
              ).bind(...chunk).all();
              if (res.results?.length) allSources.push(...res.results);
            }
          }
          for (const s of allSources) {
            if (!byPu.has(s.pu_code)) byPu.set(s.pu_code, { live: [], h24: [] });
            const bucket = byPu.get(s.pu_code);
            const item = {
              sourceNumber: s.source_number,
              url: s.url,
              platform: s.platform,
              submittedBy: s.submitted_by,
              createdAt: s.created_at,
            };
            if (s.mode === '24h') bucket.h24.push(item);
            else bucket.live.push(item);
          }
        } catch {
          // Fall back to starter units if D1 is unavailable or quota-limited
        }
      }

      if (baseUnits.length === 0) {
        baseUnits = STARTER_POLLING_UNITS.filter((u) => {
          const stateMatch = !state || u.state.toLowerCase() === state.toLowerCase();
          const lgaMatch = !hasLga || u.lga.toLowerCase() === lga.toLowerCase();
          return stateMatch && lgaMatch;
        });
      }

      return jsonResponse({
        pollingUnits: baseUnits.map((u) => {
          const dbSources = byPu.get(u.puCode);
          const mem = memSources.get(u.puCode) || { live: [], h24: [] };
          return {
            ...u,
            liveSources: dbSources ? dbSources.live : [...(u.liveSources || []), ...mem.live],
            archive24hSources: dbSources ? dbSources.h24 : [...(u.archive24hSources || []), ...mem.h24],
          };
        }),
      }, 200, { 'Cache-Control': 'public, max-age=300' });
    });
  }

  // 2a. GET /api/election/sources?puCode=... — fetch live & 24h sources for a polling unit
  if (path === '/api/election/sources' && request.method === 'GET') {
    const puCode = url.searchParams.get('puCode')?.trim() || '';
    if (!puCode) return jsonResponse({ error: 'puCode is required' }, 400);

    return withEdgeCache(request, 60, async () => {
      const liveSources = [];
      const archive24hSources = [];

      if (env.DB) {
        try {
          const { results } = await env.DB.prepare(
            'SELECT mode, source_number, url, platform, submitted_by, created_at FROM pu_sources WHERE pu_code = ? ORDER BY source_number ASC LIMIT 20',
          )
            .bind(puCode)
            .all();
          for (const s of results || []) {
            const item = {
              sourceNumber: s.source_number,
              url: s.url,
              platform: s.platform,
              submittedBy: s.submitted_by,
              createdAt: s.created_at,
            };
            if (s.mode === '24h') archive24hSources.push(item);
            else liveSources.push(item);
          }
        } catch {
          // Graceful fallback if D1 quota is exceeded
        }
      }

      const mem = memSources.get(puCode);
      if (mem) {
        liveSources.push(...mem.live);
        archive24hSources.push(...mem.h24);
      }

      return jsonResponse(
        { ok: true, puCode, liveSources, archive24hSources },
        200,
        { 'Cache-Control': 'public, max-age=60' },
      );
    });
  }

  // 2. POST /api/election/sources — volunteer submits live or 24h link (auto-assigns Source 1, 2, ...)
  if (path === '/api/election/sources' && request.method === 'POST') {
    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: 'Invalid JSON body' }, 400);
    }
    const puCode = String(body?.puCode || '').trim();
    const mode = body?.mode === '24h' ? '24h' : 'live';
    const rawUrl = String(body?.url || '').trim();
    const submittedBy = String(body?.submittedBy || 'volunteer').trim();
    if (!puCode || !rawUrl) {
      return jsonResponse({ error: 'puCode and url are required' }, 400);
    }
    const platform = body?.platform || detectPlatform(rawUrl);

    if (env.DB) {
      const row = await env.DB.prepare(
        'SELECT COALESCE(MAX(source_number), 0) AS maxNum FROM pu_sources WHERE pu_code = ? AND mode = ?'
      ).bind(puCode, mode).first();
      const sourceNumber = Number(row?.maxNum || 0) + 1;
      await env.DB.prepare(
        'INSERT INTO pu_sources (pu_code, mode, source_number, url, platform, submitted_by) VALUES (?, ?, ?, ?, ?, ?)'
      ).bind(puCode, mode, sourceNumber, rawUrl, platform, submittedBy).run();
      return jsonResponse({ ok: true, puCode, mode, sourceNumber, label: `Source ${sourceNumber}`, platform }, 201);
    }

    if (!memSources.has(puCode)) memSources.set(puCode, { live: [], h24: [] });
    const bucket = memSources.get(puCode);
    const arr = mode === '24h' ? bucket.h24 : bucket.live;
    const sourceNumber = arr.length + 1;
    arr.push({ sourceNumber, url: rawUrl, platform, submittedBy, createdAt: new Date().toISOString() });
    return jsonResponse({ ok: true, puCode, mode, sourceNumber, label: `Source ${sourceNumber}`, platform }, 201);
  }

  // 3. GET /api/election/social?puCode=...
  if (path === '/api/election/social' && request.method === 'GET') {
    const puCode = url.searchParams.get('puCode')?.trim() || '';
    if (!puCode) return jsonResponse({ posts: [] });

    if (env.DB) {
      try {
        const { results } = await env.DB.prepare(
          'SELECT id, pu_code, platform, url, author, content, created_at FROM social_posts WHERE pu_code = ? ORDER BY created_at DESC LIMIT 50'
        ).bind(puCode).all();
        return jsonResponse({
          posts: (results || []).map((r) => ({
            id: r.id,
            puCode: r.pu_code,
            platform: r.platform,
            url: r.url,
            author: r.author,
            content: r.content,
            createdAt: r.created_at,
          })),
        });
      } catch (err) {
        if (String(err?.message || '').includes('no such table')) {
          return jsonResponse({ posts: [] });
        }
        return jsonResponse({ error: err?.message || 'Database error loading social posts' }, 500);
      }
    }

    return jsonResponse({ posts: memSocial.get(puCode) || [] });
  }

  // 4. POST /api/election/social — volunteer submits social post for a polling unit
  if (path === '/api/election/social' && request.method === 'POST') {
    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: 'Invalid JSON body' }, 400);
    }
    const puCode = String(body?.puCode || '').trim();
    const platform = String(body?.platform || 'Citizen Report').trim();
    const postUrl = String(body?.url || '').trim();
    const author = String(body?.author || 'Volunteer').trim();
    const content = String(body?.content || '').trim();
    if (!puCode || !content) {
      return jsonResponse({ error: 'puCode and content are required' }, 400);
    }

    if (env.DB) {
      try {
        await env.DB.prepare(
          'INSERT INTO social_posts (pu_code, platform, url, author, content) VALUES (?, ?, ?, ?, ?)'
        ).bind(puCode, platform, postUrl, author, content).run();
        return jsonResponse({ ok: true, puCode, platform }, 201);
      } catch (err) {
        if (String(err?.message || '').includes('no such table')) {
          await env.DB.prepare(
            `CREATE TABLE IF NOT EXISTS social_posts (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              pu_code TEXT NOT NULL,
              platform TEXT NOT NULL,
              url TEXT DEFAULT '',
              author TEXT DEFAULT 'Volunteer',
              content TEXT NOT NULL,
              created_at TEXT DEFAULT (datetime('now'))
            )`
          ).run();
          await env.DB.prepare(
            'INSERT INTO social_posts (pu_code, platform, url, author, content) VALUES (?, ?, ?, ?, ?)'
          ).bind(puCode, platform, postUrl, author, content).run();
          return jsonResponse({ ok: true, puCode, platform }, 201);
        }
        return jsonResponse({ error: err?.message || 'Database error saving social post' }, 500);
      }
    }

    if (!memSocial.has(puCode)) memSocial.set(puCode, []);
    memSocial.get(puCode).unshift({
      id: Date.now(),
      puCode,
      platform,
      url: postUrl,
      author,
      content,
      createdAt: new Date().toISOString(),
    });
    return jsonResponse({ ok: true, puCode, platform }, 201);
  }

  return jsonResponse({ error: 'Not found' }, 404);
}

