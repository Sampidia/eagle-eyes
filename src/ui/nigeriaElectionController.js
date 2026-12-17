import {
  NIGERIA_STATES,
  STARTER_POLLING_UNITS,
  extractYouTubeVideoId,
  pollingUnitToCamera,
} from '../data/nigeriaPollingUnits.js';

/**
 * Controls the Nigeria Election Monitoring experience:
 * - State filter dropdown (All / state-by-state)
 * - Polling Unit CCTV info card (registered voters, PU code, ward, LGA)
 * - Live & 24H Sources dropdown (Source 1, Source 2, ...) + YouTube Live embed
 * - Social Panel dropdown & social post feed synced to the active polling unit
 */
export class NigeriaElectionController {
  constructor({
    documentRef = globalThis.document,
    fetchImpl = (...args) => globalThis.fetch(...args),
    cctvLayer = null,
    flyToLocation = null,
  } = {}) {
    this._doc = documentRef;
    this._fetch = fetchImpl;
    this._cctvLayer = cctvLayer;
    this._flyToLocation = flyToLocation;
    this._active = false;
    this._stateFilter = 'ALL';
    this._lgaFilter = 'ALL';
    this._puSearchQuery = '';
    this._mode = 'live';
    this._allUnits = [...STARTER_POLLING_UNITS];
    this._pollingUnits = [...STARTER_POLLING_UNITS];
    this._selectedPuCode = STARTER_POLLING_UNITS[0]?.puCode || '';
    this._bound = false;
    this._staticLgasCache = null;
    this._staticPuCache = new Map();
  }

  _el(id) {
    return this._doc?.getElementById?.(id) || null;
  }

  _bindEvents() {
    if (this._bound) return;
    this._bound = true;

    const stateSelect = this._el('cctv-state-select');
    stateSelect?.addEventListener('change', async () => {
      await this.selectStateAndFirstPollingUnit(stateSelect.value || 'ALL');
    });

    const lgaSelect = this._el('cctv-lga-select');
    lgaSelect?.addEventListener('change', async () => {
      this._lgaFilter = lgaSelect.value || 'ALL';
      this._puSearchQuery = '';
      const searchInput = this._el('cctv-pu-search');
      if (searchInput) searchInput.value = '';
      await this.loadPollingUnits(this._stateFilter, this._lgaFilter);
      const firstPu = this._pollingUnits[0];
      if (firstPu) {
        this._cctvLayer?.setEnabled?.(true);
        await this.selectPollingUnit(firstPu.puCode, { syncCamera: true });
        this.focusActivePollingUnit();
      }
    });

    const puSearchInput = this._el('cctv-pu-search');
    puSearchInput?.addEventListener('input', () => {
      this._puSearchQuery = puSearchInput.value || '';
      void this._applySearchFilter();
    });

    const sourceSelect = this._el('cctv-source-select');
    sourceSelect?.addEventListener('change', () => {
      this._applySelectedSource(Number(sourceSelect.value) || 0);
    });

    const liveBtn = this._el('cctv-mode-live');
    const archive24Btn = this._el('cctv-mode-24h');
    liveBtn?.addEventListener('click', () => {
      this._mode = 'live';
      this._renderSourceDropdown();
    });
    archive24Btn?.addEventListener('click', () => {
      this._mode = '24h';
      this._renderSourceDropdown();
    });

    const socialPuSelect = this._el('social-pu-select');
    socialPuSelect?.addEventListener('change', () => {
      const puCode = socialPuSelect.value;
      if (puCode) {
        this.selectPollingUnit(puCode, { syncCamera: true });
      }
    });

    const cctvSelect = this._el('cctv-camera-select');
    cctvSelect?.addEventListener('change', () => {
      const val = cctvSelect.value || '';
      if (val.startsWith('PU-')) {
        this.selectPollingUnit(val.slice(3), { syncCamera: false });
      }
    });

    if (this._cctvLayer?.subscribe && !this._unsubCctv) {
      this._unsubCctv = this._cctvLayer.subscribe((state) => {
        if (!this._active) return;
        const activeId = state?.activeCameraId || '';
        if (activeId.startsWith('PU-')) {
          const puCode = activeId.slice(3);
          if (puCode !== this._selectedPuCode || state?.enabled !== this._lastCctvEnabled) {
            this._lastCctvEnabled = state?.enabled;
            void this.selectPollingUnit(puCode, { syncCamera: false });
          }
        }
      });
    }
  }

  async activate() {
    this._active = true;
    this._bindEvents();
    this._populateStateDropdown();
    await this._loadLgasForState(this._stateFilter);
    this._cctvLayer?.setParams?.({ autoHop: false });
    await this.loadPollingUnits(this._stateFilter, this._lgaFilter);
    this.focusActivePollingUnit();
  }

  focusActivePollingUnit() {
    const pu =
      this._pollingUnits.find((u) => u.puCode === this._selectedPuCode) ||
      this._pollingUnits[0];
    if (!pu) return;
    const camId = `PU-${pu.puCode}`;
    this._cctvLayer?.selectCamera?.(camId);
    if (this._cctvLayer?.focusCamera) {
      this._cctvLayer.focusCamera(camId, 1.4);
    } else if (this._flyToLocation) {
      this._flyToLocation({ lat: pu.lat, lon: pu.lon, heightM: 900 });
    }
  }

  async selectStateAndFirstPollingUnit(stateName) {
    this._stateFilter = stateName || 'ALL';
    this._lgaFilter = 'ALL';
    this._puSearchQuery = '';
    const stateSelect = this._el('cctv-state-select');
    if (stateSelect) stateSelect.value = this._stateFilter;
    const searchInput = this._el('cctv-pu-search');
    if (searchInput) searchInput.value = '';
    await this._loadLgasForState(this._stateFilter);
    const lgaSelect = this._el('cctv-lga-select');
    const firstRealLga =
      this._stateFilter !== 'ALL' && lgaSelect?.options?.[1]?.value
        ? lgaSelect.options[1].value
        : 'ALL';
    this._lgaFilter = firstRealLga;
    if (lgaSelect) lgaSelect.value = firstRealLga;
    await this.loadPollingUnits(this._stateFilter, this._lgaFilter);
    const first = this._pollingUnits[0];
    if (first) {
      this._cctvLayer?.setEnabled?.(true);
      await this.selectPollingUnit(first.puCode, { syncCamera: true });
      this.focusActivePollingUnit();
    } else {
      const stateMeta = NIGERIA_STATES.find((s) => s.name === this._stateFilter);
      if (stateMeta && this._flyToLocation) {
        this._flyToLocation({ lat: stateMeta.lat, lon: stateMeta.lon, heightM: 12000 });
      }
    }
  }

  async searchAndFocusPollingUnit(query) {
    const q = String(query || '').trim();
    if (!q) return null;
    const needle = q.toLowerCase();
    let matches = (this._allUnits || []).filter((u) =>
      [u.puCode, u.name, u.ward, u.lga, u.state].some((v) =>
        String(v || '').toLowerCase().includes(needle),
      ),
    );
    if (matches.length === 0) {
      try {
        const res = await this._fetch(
          `/api/election/search?q=${encodeURIComponent(q)}`,
          { cache: 'no-store' },
        );
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data?.pollingUnits)) matches = data.pollingUnits;
        }
      } catch {
        // Fallback to local polling units search
      }
    }
    if (matches.length === 0) {
      matches = STARTER_POLLING_UNITS.filter((u) =>
        [u.puCode, u.name, u.ward, u.lga, u.state].some((v) =>
          String(v || '').toLowerCase().includes(needle),
        ),
      );
    }
    const target = matches[0];
    if (!target) return null;

    if (target.state && target.state !== this._stateFilter) {
      this._stateFilter = target.state;
      const stateSelect = this._el('cctv-state-select');
      if (stateSelect) stateSelect.value = this._stateFilter;
      await this.loadPollingUnits(this._stateFilter);
    }
    if (!this._pollingUnits.some((u) => u.puCode === target.puCode)) {
      this._pollingUnits = [target, ...this._pollingUnits];
      this._syncPollingUnitDropdowns();
      await this._pushCamerasToCctvLayer();
    }
    await this.selectPollingUnit(target.puCode, { syncCamera: true });
    this.focusActivePollingUnit();
    return {
      label: `${target.name} (${target.lga}, ${target.state})`,
      lat: target.lat,
      lon: target.lon,
    };
  }

  _slugifyState(name) {
    return String(name || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  async _getStaticLgas(stateName) {
    if (!stateName || stateName === 'ALL') return [];
    if (!this._staticLgasCache) {
      try {
        const res = await this._fetch('/data/inec-lgas.json');
        if (res.ok) {
          this._staticLgasCache = await res.json();
        }
      } catch {
        this._staticLgasCache = {};
      }
    }
    return Array.isArray(this._staticLgasCache?.[stateName])
      ? this._staticLgasCache[stateName]
      : [];
  }

  async _loadLgasForState(stateName) {
    const lgaSelect = this._el('cctv-lga-select');
    if (!lgaSelect) return;
    if (!stateName || stateName === 'ALL') {
      lgaSelect.innerHTML = '<option value="ALL">All LGAs</option>';
      lgaSelect.value = 'ALL';
      return;
    }
    let lgas = await this._getStaticLgas(stateName);
    if (lgas.length === 0) {
      try {
        const res = await this._fetch(`/api/election/lgas?state=${encodeURIComponent(stateName)}`);
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data?.lgas)) lgas = data.lgas;
        }
      } catch {
        // Ignore network errors
      }
    }
    lgaSelect.innerHTML = '<option value="ALL">All LGAs</option>';
    for (const lga of lgas) {
      const opt = this._doc.createElement('option');
      opt.value = lga;
      opt.textContent = lga;
      lgaSelect.appendChild(opt);
    }
    lgaSelect.value = this._lgaFilter;
  }

  async _getStaticPollingUnits(stateName, lgaName) {
    if (!stateName || stateName === 'ALL') return [];
    const slug = this._slugifyState(stateName);
    if (!this._staticPuCache.has(slug)) {
      try {
        const res = await this._fetch(`/data/pu/${slug}.json`);
        if (res.ok) {
          const rows = await res.json();
          this._staticPuCache.set(slug, Array.isArray(rows) ? rows : []);
        } else {
          this._staticPuCache.set(slug, []);
        }
      } catch {
        this._staticPuCache.set(slug, []);
      }
    }
    const rows = this._staticPuCache.get(slug) || [];
    const targetLga = lgaName && lgaName !== 'ALL' ? lgaName.toLowerCase() : '';
    const filtered = targetLga
      ? rows.filter((r) => String(r[3] || '').toLowerCase() === targetLga)
      : rows;
    return filtered.map(([puCode, name, ward, lga, lat, lon]) => ({
      puCode,
      name,
      locationDesc: `${ward ? `${ward} Ward, ` : ''}${lga} LGA, ${stateName}`,
      state: stateName,
      lga,
      ward,
      registeredVoters: 0,
      lat: Number(lat) || 0,
      lon: Number(lon) || 0,
      precision: 'original',
      asOf: '2026-12-02',
      liveSources: [],
      archive24hSources: [],
    }));
  }

  _populateStateDropdown() {
    const select = this._el('cctv-state-select');
    if (!select) return;
    select.innerHTML = '<option value="ALL">All States (37)</option>';
    for (const st of NIGERIA_STATES) {
      const opt = this._doc.createElement('option');
      opt.value = st.name;
      opt.textContent = st.name;
      select.appendChild(opt);
    }
    select.value = this._stateFilter;
  }

  async loadPollingUnits(state = 'ALL', lga = this._lgaFilter) {
    let units = await this._getStaticPollingUnits(state, lga);

    if (units.length === 0) {
      try {
        const params = new URLSearchParams();
        if (state && state !== 'ALL') params.set('state', state);
        if (lga && lga !== 'ALL') params.set('lga', lga);
        const query = params.toString() ? `?${params.toString()}` : '';
        const res = await this._fetch(`/api/election/polling-units${query}`, { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data?.pollingUnits) && data.pollingUnits.length > 0) {
            units = data.pollingUnits;
          }
        }
      } catch {
        // Fall back to verified starter polling units when offline / unconfigured
      }
    }

    if (units.length === 0) {
      units = STARTER_POLLING_UNITS.filter((u) => {
        const stateMatch = !state || state === 'ALL' || u.state.toLowerCase() === state.toLowerCase();
        const lgaMatch = !lga || lga === 'ALL' || u.lga.toLowerCase() === lga.toLowerCase();
        return stateMatch && lgaMatch;
      });
    }

    this._allUnits = units;
    await this._applySearchFilter();
  }

  async _applySearchFilter() {
    const needle = String(this._puSearchQuery || '').trim().toLowerCase();
    const filtered = needle
      ? this._allUnits.filter((u) =>
          [u.puCode, u.name, u.ward, u.lga, u.state].some((v) =>
            String(v || '').toLowerCase().includes(needle),
          ),
        )
      : this._allUnits;

    this._pollingUnits = filtered;
    this._syncPollingUnitDropdowns();
    await this._pushCamerasToCctvLayer();

    const firstCode = filtered[0]?.puCode || '';
    if (firstCode && !filtered.some((u) => u.puCode === this._selectedPuCode)) {
      this._selectedPuCode = firstCode;
    }
    if (this._selectedPuCode && filtered.some((u) => u.puCode === this._selectedPuCode)) {
      await this.selectPollingUnit(this._selectedPuCode, { syncCamera: false });
    }
  }

  _syncPollingUnitDropdowns() {
    const socialSelect = this._el('social-pu-select');
    if (socialSelect) {
      socialSelect.innerHTML = '';
      for (const pu of this._pollingUnits.slice(0, 1500)) {
        const opt = this._doc.createElement('option');
        opt.value = pu.puCode;
        const area = [pu.ward, pu.lga, pu.state].filter(Boolean).join(', ');
        opt.textContent = area
          ? `${pu.puCode} · ${pu.name} (${area})`
          : `${pu.puCode} · ${pu.name}`;
        socialSelect.appendChild(opt);
      }
      if (this._selectedPuCode) socialSelect.value = this._selectedPuCode;
    }
  }

  async _pushCamerasToCctvLayer() {
    if (!this._cctvLayer?.setCustomCatalog) return;
    const cameras = this._pollingUnits.slice(0, 1500).map(pollingUnitToCamera);
    await this._cctvLayer.setCustomCatalog(cameras);
  }

  async selectPollingUnit(puCode, { syncCamera = true } = {}) {
    this._selectedPuCode = puCode;
    const pu = this._pollingUnits.find((u) => u.puCode === puCode) || null;
    if (!pu) return;

    const socialSelect = this._el('social-pu-select');
    if (socialSelect && socialSelect.value !== puCode) {
      socialSelect.value = puCode;
    }

    if (syncCamera && this._cctvLayer?.selectCamera) {
      this._cctvLayer.setEnabled?.(true);
      this._cctvLayer.selectCamera(`PU-${puCode}`);
    }

    this._renderPuInfo(pu);
    const hydrated = await this._hydratePollingUnitSources(pu);
    if (hydrated) {
      await this._pushCamerasToCctvLayer();
      if (syncCamera && this._cctvLayer?.selectCamera) {
        this._cctvLayer.selectCamera(`PU-${puCode}`);
      }
    }
    this._renderSourceDropdown(pu);
    await this.loadSocialPosts(puCode);
  }

  async _hydratePollingUnitSources(pu) {
    if (!pu) return false;
    if (pu._sourcesLoaded) return false;
    if (pu._sourcesPromise) return pu._sourcesPromise;

    pu._sourcesPromise = (async () => {
      try {
        const res = await this._fetch(
          `/api/election/sources?puCode=${encodeURIComponent(pu.puCode)}`,
          { cache: 'no-store' },
        );
        if (res.ok) {
          const data = await res.json();
          let changed = false;
          if (Array.isArray(data?.liveSources) && data.liveSources.length > 0) {
            pu.liveSources = data.liveSources;
            changed = true;
          }
          if (Array.isArray(data?.archive24hSources) && data.archive24hSources.length > 0) {
            pu.archive24hSources = data.archive24hSources;
            changed = true;
          }
          pu._sourcesLoaded = true;
          return changed;
        }

        // Fallback to /api/election/polling-units when /api/election/sources is not yet deployed
        const params = new URLSearchParams();
        if (pu.state) params.set('state', pu.state);
        if (pu.lga) params.set('lga', pu.lga);
        const fallbackRes = await this._fetch(
          `/api/election/polling-units?${params.toString()}`,
          { cache: 'no-store' },
        );
        if (!fallbackRes.ok) return false;
        const fallbackData = await fallbackRes.json();
        const match = (fallbackData?.pollingUnits || []).find(
          (u) => u.puCode === pu.puCode,
        );
        if (!match) return false;
        let changed = false;
        if (Array.isArray(match.liveSources) && match.liveSources.length > 0) {
          pu.liveSources = match.liveSources;
          changed = true;
        }
        if (Array.isArray(match.archive24hSources) && match.archive24hSources.length > 0) {
          pu.archive24hSources = match.archive24hSources;
          changed = true;
        }
        pu._sourcesLoaded = true;
        return changed;
      } catch {
        return false;
      } finally {
        pu._sourcesPromise = null;
      }
    })();

    return pu._sourcesPromise;
  }

  _renderPuInfo(pu) {
    const box = this._el('cctv-pu-info');
    if (!box) return;
    box.hidden = false;
    box.innerHTML = [
      `<div><strong>PU:</strong> ${this._escape(pu.puCode)} · ${this._escape(pu.name)}</div>`,
      `<div><strong>Area:</strong> ${this._escape(pu.ward)} Ward, ${this._escape(pu.lga)} LGA, ${this._escape(pu.state)}</div>`,
    ].join('');
  }

  _renderSourceDropdown(pu = this._pollingUnits.find((u) => u.puCode === this._selectedPuCode)) {
    const select = this._el('cctv-source-select');
    if (!select || !pu) return;
    const list = this._mode === '24h' ? pu.archive24hSources || [] : pu.liveSources || [];
    select.innerHTML = '';
    if (list.length === 0) {
      const opt = this._doc.createElement('option');
      opt.value = '0';
      opt.textContent = `No ${this._mode.toUpperCase()} sources yet`;
      select.appendChild(opt);
      select.disabled = true;
      this._hideYouTubeEmbed();
      this._setSourceBadge('SOURCE · STANDBY');
      return;
    }
    select.disabled = false;
    list.forEach((src, idx) => {
      const opt = this._doc.createElement('option');
      opt.value = String(idx);
      const platform = src.platform ? ` (${src.platform})` : '';
      opt.textContent = `Source ${src.sourceNumber || idx + 1}${platform}`;
      select.appendChild(opt);
    });
    this._applySelectedSource(0);
  }

  _clearArchiveProjectionSync() {
    if (typeof this._archiveSyncCleanup === 'function') {
      this._archiveSyncCleanup();
      this._archiveSyncCleanup = null;
    }
    if (this._selectedPuCode) {
      this._cctvLayer?.syncArchiveVideo?.(
        `PU-${this._selectedPuCode}`,
        'live',
        null,
        null,
      );
    }
  }

  _bindArchiveProjectionSync(puCode, mode, archiveVid, url) {
    this._clearArchiveProjectionSync();
    if (!archiveVid || !url || !this._cctvLayer?.syncArchiveVideo) return;
    const cameraId = `PU-${puCode}`;
    const syncNow = () => {
      if (this._selectedPuCode !== puCode) return;
      this._cctvLayer?.syncArchiveVideo?.(cameraId, mode, archiveVid, url);
    };
    archiveVid.addEventListener('loadeddata', syncNow);
    archiveVid.addEventListener('canplay', syncNow);
    this._archiveSyncCleanup = () => {
      archiveVid.removeEventListener('loadeddata', syncNow);
      archiveVid.removeEventListener('canplay', syncNow);
    };
    if (archiveVid.readyState >= 2) syncNow();
  }

  _applySelectedSource(index) {
    const pu = this._pollingUnits.find((u) => u.puCode === this._selectedPuCode);
    if (!pu) return;
    const list = this._mode === '24h' ? pu.archive24hSources || [] : pu.liveSources || [];
    const src = list[index];
    if (!src?.url) {
      this._clearArchiveProjectionSync();
      this._hideYouTubeEmbed();
      return;
    }
    const ytId = extractYouTubeVideoId(src.url);
    const ytFrame = this._el('cctv-youtube-frame');
    const img = this._el('cctv-frame');
    const canvas = this._el('cctv-video');
    const archiveVid = this._el('cctv-archive-video');

    if (ytId && ytFrame) {
      this._clearArchiveProjectionSync();
      if (img) img.hidden = true;
      if (canvas) canvas.hidden = true;
      if (archiveVid) {
        archiveVid.pause?.();
        archiveVid.hidden = true;
      }
      const targetSrc = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(ytId)}?autoplay=1&mute=1&rel=0`;
      if (ytFrame.src !== targetSrc) ytFrame.src = targetSrc;
      ytFrame.hidden = false;
      this._setSourceBadge(`SOURCE · YOUTUBE ${this._mode.toUpperCase()} (Source ${src.sourceNumber || index + 1})`);
      return;
    }
    this._hideYouTubeEmbed();
    if (archiveVid) {
      archiveVid.muted = true;
      archiveVid.playsInline = true;
      archiveVid.src = src.url;
      archiveVid.hidden = false;
      archiveVid.play?.().catch?.(() => {});
      if (img) img.hidden = true;
      if (canvas) canvas.hidden = true;
      const syncMode = this._mode === '24h' ? '24h' : 'live-video';
      this._bindArchiveProjectionSync(pu.puCode, syncMode, archiveVid, src.url);
      this._setSourceBadge(
        this._mode === '24h'
          ? `SOURCE · 24H ARCHIVE (Source ${src.sourceNumber || index + 1})`
          : `SOURCE · LIVE VIDEO (Source ${src.sourceNumber || index + 1})`,
      );
    }
  }

  _setSourceBadge(text) {
    const badge = this._el('cctv-source-badge');
    if (badge) badge.textContent = text;
  }

  _hideYouTubeEmbed() {
    const ytFrame = this._el('cctv-youtube-frame');
    if (ytFrame) {
      ytFrame.hidden = true;
      ytFrame.removeAttribute('src');
    }
  }

  async loadSocialPosts(puCode) {
    const listEl = this._el('social-feed-list');
    const countEl = this._el('social-panel-count');
    if (!listEl) return;

    let posts = [];
    try {
      const res = await this._fetch(
        `/api/election/social?puCode=${encodeURIComponent(puCode)}`,
        { cache: 'no-store' },
      );
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.posts)) posts = data.posts;
      }
    } catch {
      posts = [];
    }

    if (countEl) countEl.textContent = String(posts.length);
    if (posts.length === 0) {
      listEl.innerHTML = `<div class="social-empty">No social reports yet for ${this._escape(puCode)}.</div>`;
      return;
    }

    listEl.innerHTML = posts
      .map(
        (p) => `
        <article class="social-post-card">
          <div class="social-post-meta">
            <span>${this._escape(p.platform || 'REPORT')} · ${this._escape(p.author || 'Volunteer')}</span>
            <span>${this._escape((p.createdAt || '').slice(0, 16).replace('T', ' '))}</span>
          </div>
          <div>${this._escape(p.content || '')}</div>
          ${p.url ? `<a class="social-post-link" href="${this._escape(p.url)}" target="_blank" rel="noopener">View original post</a>` : ''}
        </article>
      `,
      )
      .join('');
  }

  _escape(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}

