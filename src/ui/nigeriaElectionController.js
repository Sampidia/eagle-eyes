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
    this._mode = 'live';
    this._pollingUnits = [...STARTER_POLLING_UNITS];
    this._selectedPuCode = STARTER_POLLING_UNITS[0]?.puCode || '';
    this._bound = false;
  }

  _el(id) {
    return this._doc?.getElementById?.(id) || null;
  }

  _bindEvents() {
    if (this._bound) return;
    this._bound = true;

    const stateSelect = this._el('cctv-state-select');
    stateSelect?.addEventListener('change', async () => {
      this._stateFilter = stateSelect.value || 'ALL';
      await this.loadPollingUnits(this._stateFilter);
      const stateMeta = NIGERIA_STATES.find((s) => s.name === this._stateFilter);
      if (stateMeta && this._flyToLocation) {
        this._flyToLocation({ lat: stateMeta.lat, lon: stateMeta.lon, heightM: 35000 });
      }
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
    this._cctvLayer?.setParams?.({ autoHop: false });
    await this.loadPollingUnits(this._stateFilter);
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
    const stateSelect = this._el('cctv-state-select');
    if (stateSelect) stateSelect.value = this._stateFilter;
    await this.loadPollingUnits(this._stateFilter);
    const first = this._pollingUnits[0];
    if (first) {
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
    let matches = [];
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
    if (matches.length === 0) {
      const needle = q.toLowerCase();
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

  async loadPollingUnits(state = 'ALL') {
    let units = [];
    try {
      const query = state && state !== 'ALL' ? `?state=${encodeURIComponent(state)}` : '';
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

    if (units.length === 0) {
      units =
        state && state !== 'ALL'
          ? STARTER_POLLING_UNITS.filter((u) => u.state.toLowerCase() === state.toLowerCase())
          : [...STARTER_POLLING_UNITS];
    }

    this._pollingUnits = units;
    this._syncPollingUnitDropdowns();
    await this._pushCamerasToCctvLayer();

    const firstCode = units[0]?.puCode || '';
    if (firstCode && !units.some((u) => u.puCode === this._selectedPuCode)) {
      this._selectedPuCode = firstCode;
    }
    if (this._selectedPuCode) {
      await this.selectPollingUnit(this._selectedPuCode, { syncCamera: false });
    }
  }

  _syncPollingUnitDropdowns() {
    const socialSelect = this._el('social-pu-select');
    if (socialSelect) {
      socialSelect.innerHTML = '';
      for (const pu of this._pollingUnits) {
        const opt = this._doc.createElement('option');
        opt.value = pu.puCode;
        opt.textContent = `${pu.puCode} · ${pu.name} (${pu.lga})`;
        socialSelect.appendChild(opt);
      }
      if (this._selectedPuCode) socialSelect.value = this._selectedPuCode;
    }
  }

  async _pushCamerasToCctvLayer() {
    if (!this._cctvLayer?.setCustomCatalog) return;
    const cameras = this._pollingUnits.map(pollingUnitToCamera);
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
      this._cctvLayer.selectCamera(`PU-${puCode}`);
    }

    this._renderPuInfo(pu);
    this._renderSourceDropdown(pu);
    await this.loadSocialPosts(puCode);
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

  _applySelectedSource(index) {
    const pu = this._pollingUnits.find((u) => u.puCode === this._selectedPuCode);
    if (!pu) return;
    const list = this._mode === '24h' ? pu.archive24hSources || [] : pu.liveSources || [];
    const src = list[index];
    if (!src?.url) {
      this._hideYouTubeEmbed();
      return;
    }
    const ytId = extractYouTubeVideoId(src.url);
    const ytFrame = this._el('cctv-youtube-frame');
    const img = this._el('cctv-frame');
    const canvas = this._el('cctv-video');
    const archiveVid = this._el('cctv-archive-video');

    if (ytId && ytFrame) {
      if (img) img.hidden = true;
      if (canvas) canvas.hidden = true;
      if (archiveVid) archiveVid.hidden = true;
      const targetSrc = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(ytId)}?autoplay=1&rel=0`;
      if (ytFrame.src !== targetSrc) ytFrame.src = targetSrc;
      ytFrame.hidden = false;
      this._setSourceBadge(`SOURCE · YOUTUBE ${this._mode.toUpperCase()} (Source ${src.sourceNumber || index + 1})`);
      return;
    }
    this._hideYouTubeEmbed();
    if (this._mode === '24h' && archiveVid) {
      archiveVid.src = src.url;
      archiveVid.hidden = false;
      if (img) img.hidden = true;
      this._setSourceBadge(`SOURCE · 24H ARCHIVE (Source ${src.sourceNumber || index + 1})`);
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

