(function () {
  const puPreset = document.getElementById('pu-preset');
  const feedMode = document.getElementById('feed-mode');
  const feedUrl = document.getElementById('feed-url');
  const btnStart = document.getElementById('btn-start');
  const btnFocus = document.getElementById('btn-focus');
  const btnStop = document.getElementById('btn-stop');
  const btnCopyLog = document.getElementById('btn-copy-log');
  const btnClearLog = document.getElementById('btn-clear-log');

  const sliders = {
    range: document.getElementById('sl-range'),
    mount: document.getElementById('sl-mount'),
    pitch: document.getElementById('sl-pitch'),
    fov: document.getElementById('sl-fov'),
    heading: document.getElementById('sl-heading'),
    ground: document.getElementById('sl-ground'),
  };
  const vals = {
    range: document.getElementById('val-range'),
    mount: document.getElementById('val-mount'),
    pitch: document.getElementById('val-pitch'),
    fov: document.getElementById('val-fov'),
    heading: document.getElementById('val-heading'),
    ground: document.getElementById('val-ground'),
  };

  const canvasEl = document.getElementById('canvas-preview');
  const ctx = canvasEl.getContext('2d', { alpha: true });
  const videoEl = document.getElementById('video-source');
  const ytPreview = document.getElementById('yt-preview');
  const geomStats = document.getElementById('geom-stats');
  const feedStats = document.getElementById('feed-stats');
  const sigStats = document.getElementById('sig-stats');
  const cesiumStats = document.getElementById('cesium-stats');
  const logEl = document.getElementById('log');

  const checks = {
    geom: document.getElementById('chk-geom'),
    ground: document.getElementById('chk-ground'),
    feed: document.getElementById('chk-feed'),
    cors: document.getElementById('chk-cors'),
    sig: document.getElementById('chk-sig'),
    cesium: document.getElementById('chk-cesium'),
  };

  function setBadge(key, status, text) {
    const el = checks[key];
    if (!el) return;
    el.className = `badge ${status}`;
    el.textContent = text;
  }

  function log(msg, cls = '') {
    const ts = new Date().toISOString().slice(11, 23);
    const line = document.createElement('div');
    if (cls) line.className = cls;
    line.textContent = `[${ts}] ${msg}`;
    logEl.appendChild(line);
    logEl.scrollTop = logEl.scrollHeight;
  }

  const EARTH_RADIUS_M = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const toDeg = (r) => (r * 180) / Math.PI;

  function projectPoint(lat, lon, headingDeg, distM) {
    const b = toRad(headingDeg);
    const la = toRad(lat);
    const lo = toRad(lon);
    const ad = distM / EARTH_RADIUS_M;
    const la2 = Math.asin(
      Math.sin(la) * Math.cos(ad) + Math.cos(la) * Math.sin(ad) * Math.cos(b),
    );
    const lo2 =
      lo +
      Math.atan2(
        Math.sin(b) * Math.sin(ad) * Math.cos(la),
        Math.cos(ad) - Math.sin(la) * Math.sin(la2),
      );
    return { lat: toDeg(la2), lon: toDeg(lo2) };
  }

  function computeFrustum(pose) {
    const R = Math.max(1, pose.rangeM);
    const pitch = toRad(pose.pitchDeg);
    const hFov = toRad(pose.fovDeg);
    const halfW = R * Math.tan(hFov / 2);
    const vFov = 2 * Math.atan(Math.tan(hFov / 2) / (16 / 9));
    const halfH = R * Math.tan(vFov / 2);
    const horiz = R * Math.cos(pitch);
    const vert = R * Math.sin(pitch);
    const upVert = Math.cos(pitch) * halfH;
    const upHoriz = -Math.sin(pitch) * halfH;

    const mountAlt = pose.groundAltM + pose.mountHeightM;
    const capLL = projectPoint(pose.lat, pose.lon, pose.headingDeg, horiz);
    const rawCapAlt = mountAlt + vert;
    const minCornerAlt = rawCapAlt - Math.abs(upVert);
    const minRequired = pose.groundAltM + 2;
    const liftM = Math.max(0, minRequired - minCornerAlt);
    const capAlt = rawCapAlt + liftM;

    const capL = projectPoint(capLL.lat, capLL.lon, pose.headingDeg - 90, halfW);
    const capR = projectPoint(capLL.lat, capLL.lon, pose.headingDeg + 90, halfW);
    const corner = (base, sign) => {
      const ll = projectPoint(base.lat, base.lon, pose.headingDeg, sign * upHoriz);
      return { lat: ll.lat, lon: ll.lon, alt: capAlt + sign * upVert };
    };

    return {
      halfW,
      halfH,
      liftM,
      mount: { lat: pose.lat, lon: pose.lon, alt: mountAlt },
      capCenter: { lat: capLL.lat, lon: capLL.lon, alt: capAlt },
      corners: {
        tl: corner(capL, 1),
        tr: corner(capR, 1),
        br: corner(capR, -1),
        bl: corner(capL, -1),
      },
    };
  }

  function currentPose() {
    const [lat, lon] = puPreset.value.split(',').map(Number);
    return {
      lat,
      lon,
      rangeM: Number(sliders.range.value),
      mountHeightM: Number(sliders.mount.value),
      pitchDeg: Number(sliders.pitch.value),
      fovDeg: Number(sliders.fov.value),
      headingDeg: Number(sliders.heading.value),
      groundAltM: Number(sliders.ground.value),
    };
  }

  // Double-buffered canvas for Cesium ImageMaterialProperty
  const buffers = [0, 1].map(() => {
    const b = document.createElement('canvas');
    b.width = canvasEl.width;
    b.height = canvasEl.height;
    return b;
  });
  let bufferIdx = 0;

  function swapToCesium() {
    bufferIdx = (bufferIdx + 1) % 2;
    const buf = buffers[bufferIdx];
    const bctx = buf.getContext('2d');
    bctx.clearRect(0, 0, buf.width, buf.height);
    bctx.drawImage(canvasEl, 0, 0);
    if (planeMaterial) planeMaterial.image = buf;
  }

  function frameSignature() {
    const sigCanvas = document.createElement('canvas');
    sigCanvas.width = 64;
    sigCanvas.height = 36;
    const sctx = sigCanvas.getContext('2d');
    sctx.drawImage(canvasEl, 0, 0, 64, 36);
    const data = sctx.getImageData(0, 0, 64, 36).data;
    let hash = 0x811c9dc5;
    for (let i = 0; i < data.length; i += 4) {
      hash = Math.imul(hash ^ data[i], 0x01000193);
      hash = Math.imul(hash ^ data[i + 1], 0x01000193);
      hash = Math.imul(hash ^ data[i + 2], 0x01000193);
    }
    return hash >>> 0;
  }

  let viewer = null;
  let planeMaterial = null;
  let planeEntity = null;
  let groundEntity = null;
  const rayEntities = [];

  function planeOrientation(Cesium, pose, capPos) {
    const h = toRad(pose.headingDeg);
    const p = toRad(pose.pitchDeg);
    const enu = Cesium.Transforms.eastNorthUpToFixedFrame(capPos);
    const rot = Cesium.Matrix4.getMatrix3(enu, new Cesium.Matrix3());
    const dir = Cesium.Matrix3.multiplyByVector(
      rot,
      new Cesium.Cartesian3(Math.sin(h) * Math.cos(p), Math.cos(h) * Math.cos(p), Math.sin(p)),
      new Cesium.Cartesian3(),
    );
    const up = Cesium.Matrix3.multiplyByVector(
      rot,
      new Cesium.Cartesian3(-Math.sin(p) * Math.sin(h), -Math.sin(p) * Math.cos(h), Math.cos(p)),
      new Cesium.Cartesian3(),
    );
    const right = Cesium.Cartesian3.cross(dir, up, new Cesium.Cartesian3());
    const normal = Cesium.Cartesian3.negate(dir, new Cesium.Cartesian3());
    const m = new Cesium.Matrix3(
      right.x, up.x, normal.x,
      right.y, up.y, normal.y,
      right.z, up.z, normal.z,
    );
    return Cesium.Quaternion.fromRotationMatrix(m);
  }

  function initCesium() {
    if (typeof window.Cesium === 'undefined') {
      setBadge('cesium', 'err', 'NO CESIUM');
      log('Cesium failed to load', 'err');
      return;
    }
    const Cesium = window.Cesium;
    viewer = new Cesium.Viewer('cesium-box', {
      animation: false,
      timeline: false,
      baseLayerPicker: false,
      geocoder: false,
      homeButton: false,
      sceneModePicker: false,
      navigationHelpButton: false,
      fullscreenButton: false,
      infoBox: false,
      selectionIndicator: false,
      imageryProvider: false,
      baseLayer: false,
      skyBox: false,
      skyAtmosphere: false,
      requestRenderMode: false,
    });
    viewer.scene.backgroundColor = Cesium.Color.fromCssColorString('#05090e');
    if (viewer.scene.globe) viewer.scene.globe.show = false;

    planeMaterial = new Cesium.ImageMaterialProperty({
      image: buffers[0],
      transparent: true,
      color: Cesium.Color.WHITE.withAlpha(0.95),
    });

    planeEntity = viewer.entities.add({
      id: 'ng-debug-plane',
      plane: {
        plane: new Cesium.Plane(Cesium.Cartesian3.UNIT_Z, 0.0),
        dimensions: new Cesium.Cartesian2(80, 45),
        material: planeMaterial,
        outline: true,
        outlineColor: Cesium.Color.CYAN,
      },
    });

    groundEntity = viewer.entities.add({
      id: 'ng-debug-ground',
      polygon: {
        hierarchy: [],
        height: 0,
        material: Cesium.Color.fromCssColorString('#142636').withAlpha(0.55),
        outline: true,
        outlineColor: Cesium.Color.fromCssColorString('#2b5876'),
      },
    });

    for (let i = 0; i < 5; i++) {
      rayEntities.push(
        viewer.entities.add({
          id: `ng-debug-ray-${i}`,
          polyline: {
            positions: [],
            width: i === 4 ? 2 : 1.5,
            material: Cesium.Color.CYAN.withAlpha(i === 4 ? 0.9 : 0.55),
          },
        }),
      );
    }

    setBadge('cesium', 'ok', 'READY');
    updateGeometry(true);
  }

  function updateGeometry(focus = false) {
    const pose = currentPose();
    for (const k of Object.keys(sliders)) {
      vals[k].textContent = sliders[k].value;
    }
    const g = computeFrustum(pose);
    setBadge('geom', 'ok', `${(g.halfW * 2).toFixed(0)}x${(g.halfH * 2).toFixed(0)}m`);
    const bottomAlt = g.capCenter.alt - g.halfH * Math.cos(toRad(pose.pitchDeg));
    const clearance = bottomAlt - pose.groundAltM;
    setBadge(
      'ground',
      clearance >= 1.9 ? 'ok' : 'err',
      `+${clearance.toFixed(1)}m (lift ${g.liftM.toFixed(1)}m)`,
    );
    geomStats.textContent =
      `mount=${g.mount.alt.toFixed(1)}m | cap=${g.capCenter.alt.toFixed(1)}m | ` +
      `size=${(g.halfW * 2).toFixed(1)}m x ${(g.halfH * 2).toFixed(1)}m | clearance=${clearance.toFixed(1)}m`;

    if (!viewer || typeof window.Cesium === 'undefined') return;
    const Cesium = window.Cesium;
    const toC3 = (p) => Cesium.Cartesian3.fromDegrees(p.lon, p.lat, p.alt);
    const mountC3 = toC3(g.mount);
    const capC3 = toC3(g.capCenter);
    const tl = toC3(g.corners.tl);
    const tr = toC3(g.corners.tr);
    const br = toC3(g.corners.br);
    const bl = toC3(g.corners.bl);

    planeEntity.position = capC3;
    planeEntity.orientation = planeOrientation(Cesium, pose, capC3);
    planeEntity.plane.dimensions = new Cesium.Cartesian2(g.halfW * 2, g.halfH * 2);

    rayEntities[0].polyline.positions = [mountC3, tl];
    rayEntities[1].polyline.positions = [mountC3, tr];
    rayEntities[2].polyline.positions = [mountC3, br];
    rayEntities[3].polyline.positions = [mountC3, bl];
    rayEntities[4].polyline.positions = [tl, tr, br, bl, tl];

    // Reference ground patch around the PU
    const gN = projectPoint(pose.lat, pose.lon, 0, 260);
    const gS = projectPoint(pose.lat, pose.lon, 180, 120);
    const gE = projectPoint(pose.lat, pose.lon, 90, 200);
    const gW = projectPoint(pose.lat, pose.lon, 270, 200);
    groundEntity.polygon.hierarchy = Cesium.Cartesian3.fromDegreesArray([
      gW.lon, gN.lat,
      gE.lon, gN.lat,
      gE.lon, gS.lat,
      gW.lon, gS.lat,
    ]);
    groundEntity.polygon.height = pose.groundAltM;

    if (focus) {
      const midpoint = Cesium.Cartesian3.midpoint(mountC3, capC3, new Cesium.Cartesian3());
      const range = Math.max(360, pose.rangeM * 2.2);
      viewer.camera.flyToBoundingSphere(
        new Cesium.BoundingSphere(midpoint, Math.max(70, pose.rangeM * 0.75)),
        {
          offset: new Cesium.HeadingPitchRange(
            toRad(pose.headingDeg),
            toRad(-15),
            range,
          ),
          duration: 0.4,
        },
      );
      cesiumStats.textContent = `cam range=${range.toFixed(0)}m pitch=-15°`;
    }
  }

  let thumbTimer = 0;
  let videoRaf = 0;
  let lastSig = null;
  let sigChanges = 0;
  let pollCount = 0;

  function extractYtId(raw) {
    const s = String(raw || '').trim();
    if (/^[a-zA-Z0-9_-]{11}$/.test(s)) return s;
    try {
      const u = new URL(s);
      if (u.hostname.includes('youtu.be')) return u.pathname.split('/').filter(Boolean)[0] || null;
      return u.searchParams.get('v') || u.pathname.split('/').filter(Boolean)[1] || null;
    } catch {
      return null;
    }
  }

  function stopFeed() {
    clearInterval(thumbTimer);
    thumbTimer = 0;
    cancelAnimationFrame(videoRaf);
    videoRaf = 0;
    videoEl.pause();
    videoEl.removeAttribute('src');
    videoEl.style.display = 'none';
    ytPreview.removeAttribute('src');
    ytPreview.style.display = 'none';
    setBadge('feed', 'warn', 'STOPPED');
  }

  function startFeed() {
    stopFeed();
    lastSig = null;
    sigChanges = 0;
    pollCount = 0;
    const mode = feedMode.value;
    const raw = feedUrl.value.trim();

    if (mode === 'youtube') {
      const ytId = extractYtId(raw);
      if (!ytId) {
        setBadge('feed', 'err', 'BAD YT ID');
        log(`Invalid YouTube URL/ID: ${raw}`, 'err');
        return;
      }
      ytPreview.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(ytId)}?autoplay=1&mute=1&rel=0`;
      ytPreview.style.display = 'block';
      const pollThumb = async () => {
        pollCount += 1;
        const url = `/api/election/thumb/${encodeURIComponent(ytId)}?projTs=${Date.now()}`;
        try {
          const res = await fetch(url, { cache: 'no-store' });
          if (!res.ok) {
            setBadge('feed', 'err', `HTTP ${res.status}`);
            log(`Thumbnail fetch failed (${res.status}): ${url}`, 'err');
            return;
          }
          const thumbMode = res.headers.get('X-Thumb-Mode') || 'static';
          const blob = await res.blob();
          const objUrl = URL.createObjectURL(blob);
          const img = new Image();
          img.onload = () => {
            URL.revokeObjectURL(objUrl);
            setBadge(
              'feed',
              thumbMode === 'live' ? 'ok' : 'warn',
              `${img.naturalWidth}x${img.naturalHeight} (${thumbMode.toUpperCase()})`,
            );
            ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
            ctx.drawImage(img, 0, 0, canvasEl.width, canvasEl.height);
            try {
              const sig = frameSignature();
              setBadge('cors', 'ok', 'CLEAN');
              if (lastSig !== null && sig !== lastSig) sigChanges += 1;
              if (lastSig === null) sigChanges = 1;
              lastSig = sig;
              const isStaticVod = thumbMode !== 'live' && pollCount > 1 && sigChanges <= 1;
              setBadge(
                'sig',
                sigChanges > 1 ? 'ok' : 'warn',
                isStaticVod
                  ? `STATIC VOD THUMB (${pollCount} polls)`
                  : `${sigChanges} changes / ${pollCount} polls`,
              );
              sigStats.textContent =
                `mode=${thumbMode} | sig=0x${sig.toString(16)} | changes=${sigChanges} | polls=${pollCount}` +
                (isStaticVod
                  ? ' — YouTube VOD/Shorts only serve a static poster frame; use Direct Video/MP4 for live frames.'
                  : '');
              if (pollCount === 1 && thumbMode !== 'live') {
                log(
                  `YouTube ${ytId} returned static poster (${thumbMode}); Shorts/VOD frames cannot be captured from cross-origin iframe.`,
                  'warn',
                );
              }
            } catch (e) {
              setBadge('cors', 'err', 'TAINTED');
              log(`Canvas tainted: ${e.message}`, 'err');
            }
            swapToCesium();
          };
          img.onerror = () => {
            URL.revokeObjectURL(objUrl);
            setBadge('feed', 'err', 'DECODE ERR');
            log(`Thumbnail decode failed: ${url}`, 'err');
          };
          img.src = objUrl;
        } catch (e) {
          setBadge('feed', 'err', 'NET ERR');
          log(`Thumbnail fetch error: ${e.message}`, 'err');
        }
      };
      pollThumb();
      thumbTimer = setInterval(pollThumb, 5000);
      feedStats.textContent = `YouTube thumb polling every 5s (${ytId})`;
      log(`Started YouTube live thumb polling for ${ytId}`, 'ok');
    } else {
      videoEl.style.display = 'block';
      videoEl.src = raw;
      videoEl.play().catch((e) => log(`Video play rejected: ${e.message}`, 'warn'));
      const tick = () => {
        if (videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
          setBadge('feed', 'ok', `${videoEl.videoWidth}x${videoEl.videoHeight}`);
          ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
          ctx.drawImage(videoEl, 0, 0, canvasEl.width, canvasEl.height);
          try {
            const sig = frameSignature();
            setBadge('cors', 'ok', 'CLEAN');
            if (lastSig !== null && sig !== lastSig) sigChanges += 1;
            lastSig = sig;
            pollCount += 1;
            setBadge('sig', sigChanges > 1 ? 'ok' : 'warn', `${sigChanges} frames`);
            sigStats.textContent = `sig=0x${sig.toString(16)} | changes=${sigChanges}`;
          } catch (e) {
            setBadge('cors', 'err', 'TAINTED');
          }
          swapToCesium();
        }
        videoRaf = requestAnimationFrame(tick);
      };
      videoRaf = requestAnimationFrame(tick);
      feedStats.textContent = `Direct video (${raw})`;
      log(`Started direct video projection test: ${raw}`, 'ok');
    }
  }

  for (const s of Object.values(sliders)) {
    s.addEventListener('input', () => updateGeometry(false));
  }
  puPreset.addEventListener('change', () => updateGeometry(true));
  btnStart.addEventListener('click', startFeed);
  btnFocus.addEventListener('click', () => updateGeometry(true));
  btnStop.addEventListener('click', stopFeed);
  btnCopyLog.addEventListener('click', () => navigator.clipboard?.writeText(logEl.innerText));
  btnClearLog.addEventListener('click', () => (logEl.innerHTML = ''));

  initCesium();
})();

