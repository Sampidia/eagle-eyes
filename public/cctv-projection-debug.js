(function () {
  const camInput = document.getElementById('cam-id');
  const mirrorModeSelect = document.getElementById('mirror-mode');
  const btn24h = document.getElementById('btn-test-24h');
  const btn48h = document.getElementById('btn-test-48h');
  const btnStop = document.getElementById('btn-stop');
  const btnCopy = document.getElementById('btn-copy-log');
  const btnClear = document.getElementById('btn-clear-log');

  const panelVideo = document.getElementById('panel-video');
  const mirrorVideo = document.getElementById('mirror-video');
  const canvasEl = document.getElementById('canvas-preview');
  const ctx = canvasEl.getContext('2d', { alpha: true });

  const panelStats = document.getElementById('panel-stats');
  const mirrorStats = document.getElementById('mirror-stats');
  const canvasStats = document.getElementById('canvas-stats');
  const cesiumStats = document.getElementById('cesium-stats');
  const logEl = document.getElementById('log');
  const envInfo = document.getElementById('env-info');

  const checks = {
    sources: document.getElementById('chk-sources'),
    panel: document.getElementById('chk-panel'),
    proxy: document.getElementById('chk-proxy'),
    mirror: document.getElementById('chk-mirror'),
    canvas: document.getElementById('chk-canvas'),
    cesium: document.getElementById('chk-cesium'),
  };

  envInfo.textContent = `origin=${window.location.origin}`;

  const MEDIA_ERRORS = {
    1: 'MEDIA_ERR_ABORTED',
    2: 'MEDIA_ERR_NETWORK',
    3: 'MEDIA_ERR_DECODE',
    4: 'MEDIA_ERR_SRC_NOT_SUPPORTED',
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

  // Double-buffer state matching src/layers/cctv/frames.js
  const buffers = [0, 1].map(() => {
    const b = document.createElement('canvas');
    b.width = canvasEl.width;
    b.height = canvasEl.height;
    return b;
  });
  let bufferIndex = 0;
  let canvasStamp = 0;
  let lastSwappedStamp = -1;
  let lastSwapAt = 0;
  let rafId = 0;
  let drawnFrames = 0;
  let swapCount = 0;
  let cesiumViewer = null;
  let planeMaterial = null;
  let cesiumReady = false;

  function initCesium() {
    if (typeof window.Cesium === 'undefined') {
      setBadge('cesium', 'err', 'NO CESIUM');
      cesiumStats.textContent = 'Cesium global not found (/cesium/Cesium.js failed to load)';
      log('Cesium global undefined!', 'err');
      return;
    }
    try {
      const Cesium = window.Cesium;
      cesiumViewer = new Cesium.Viewer('cesium-box', {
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
      cesiumViewer.scene.backgroundColor = Cesium.Color.fromCssColorString('#05090e');
      if (cesiumViewer.scene.globe) {
        cesiumViewer.scene.globe.show = false;
      }

      planeMaterial = new Cesium.ImageMaterialProperty({
        image: buffers[0],
        transparent: true,
      });

      const pos = Cesium.Cartesian3.fromDegrees(-97.735, 30.268, 200);
      cesiumViewer.entities.add({
        id: 'debug-cctv-plane',
        position: pos,
        orientation: Cesium.Transforms.headingPitchRollQuaternion(
          pos,
          new Cesium.HeadingPitchRoll(0, 0, 0),
        ),
        plane: {
          plane: new Cesium.Plane(Cesium.Cartesian3.UNIT_Z, 0.0),
          dimensions: new Cesium.Cartesian2(160, 90),
          material: planeMaterial,
          outline: true,
          outlineColor: Cesium.Color.CYAN,
        },
      });

      cesiumViewer.camera.setView({
        destination: Cesium.Cartesian3.fromDegrees(-97.735, 30.268, 380),
        orientation: {
          heading: 0,
          pitch: Cesium.Math.toRadians(-90),
          roll: 0,
        },
      });

      cesiumViewer.scene.renderError.addEventListener((_, err) => {
        setBadge('cesium', 'err', 'RENDER ERR');
        cesiumStats.textContent = `Cesium renderError: ${err?.message || err}`;
        log(`Cesium renderError: ${err?.message || err}`, 'err');
      });

      cesiumReady = true;
      setBadge('cesium', 'ok', 'READY');
      cesiumStats.textContent = 'Cesium Plane ready (waiting for video frames)';
      log('Cesium 3D Plane initialized', 'ok');
    } catch (err) {
      setBadge('cesium', 'err', 'INIT ERR');
      cesiumStats.textContent = `Cesium init failed: ${err?.message || err}`;
      log(`Cesium init error: ${err?.message || err}`, 'err');
    }
  }

  function paintPlaceholder(label) {
    ctx.fillStyle = '#081520';
    ctx.fillRect(0, 0, canvasEl.width, canvasEl.height);
    ctx.strokeStyle = 'rgba(0, 220, 255, 0.4)';
    ctx.strokeRect(8, 8, canvasEl.width - 16, canvasEl.height - 16);
    ctx.fillStyle = '#6ceaff';
    ctx.font = '16px monospace';
    ctx.fillText(label, 20, 40);
    canvasStamp++;
  }

  function swapToCesium() {
    if (!cesiumReady || !planeMaterial) return;
    if (canvasStamp === lastSwappedStamp) return;
    const now = Date.now();
    if (now - lastSwapAt < 40) return;

    bufferIndex = (bufferIndex + 1) % 2;
    const buf = buffers[bufferIndex];
    const bctx = buf.getContext('2d');
    if (!bctx) return;
    bctx.clearRect(0, 0, buf.width, buf.height);
    bctx.drawImage(canvasEl, 0, 0);
    lastSwapAt = now;
    lastSwappedStamp = canvasStamp;
    planeMaterial.image = buf;
    swapCount++;
    cesiumStats.textContent = `Swapped buffer #${bufferIndex} (${swapCount} swaps, stamp=${canvasStamp})`;
    if (swapCount === 1) {
      setBadge('cesium', 'ok', 'SWAPPING');
    }
  }

  function startDrawLoop() {
    if (rafId) cancelAnimationFrame(rafId);
    const tick = () => {
      if (
        mirrorVideo.readyState >= 2 &&
        mirrorVideo.videoWidth > 0 &&
        mirrorVideo.videoHeight > 0
      ) {
        try {
          ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
          ctx.drawImage(mirrorVideo, 0, 0, canvasEl.width, canvasEl.height);
          const px = ctx.getImageData(
            Math.floor(canvasEl.width / 2),
            Math.floor(canvasEl.height / 2),
            1,
            1,
          ).data;
          canvasStamp++;
          drawnFrames++;
          const nonBlack = px[0] > 4 || px[1] > 4 || px[2] > 4;
          canvasStats.textContent =
            `frames=${drawnFrames} | centerRGB=(${px[0]},${px[1]},${px[2]},${px[3]}) | ` +
            `t=${(mirrorVideo.currentTime || 0).toFixed(2)}s`;
          if (drawnFrames === 1) {
            setBadge('canvas', nonBlack ? 'ok' : 'warn', nonBlack ? 'DRAWING' : 'BLACK PX');
            log(
              `Canvas first drawImage + getImageData succeeded! centerRGB=(${px[0]},${px[1]},${px[2]})`,
              nonBlack ? 'ok' : 'warn',
            );
          } else if (nonBlack && checks.canvas.textContent !== 'DRAWING') {
            setBadge('canvas', 'ok', 'DRAWING');
          }
          swapToCesium();
        } catch (err) {
          setBadge('canvas', 'err', err.name || 'TAINTED');
          canvasStats.textContent = `Canvas error: ${err.name}: ${err.message}`;
          log(`Canvas drawImage/getImageData THREW: ${err.name}: ${err.message}`, 'err');
          rafId = 0;
          return;
        }
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
  }

  function attachVideoLogging(video, label, statsEl, badgeKey) {
    const update = () => {
      statsEl.textContent =
        `readyState=${video.readyState} networkState=${video.networkState} ` +
        `size=${video.videoWidth}x${video.videoHeight} ` +
        `t=${(video.currentTime || 0).toFixed(2)}s ` +
        `paused=${video.paused} crossOrigin=${video.getAttribute('crossorigin') ?? 'none'}`;
    };
    for (const evt of ['loadstart', 'loadedmetadata', 'loadeddata', 'canplay', 'playing', 'waiting', 'stalled', 'pause']) {
      video.addEventListener(evt, () => {
        update();
        if (evt === 'loadeddata' || evt === 'playing') {
          log(`[${label}] ${evt} (${video.videoWidth}x${video.videoHeight})`, 'ok');
          if (evt === 'playing') setBadge(badgeKey, 'ok', 'PLAYING');
        } else if (evt === 'stalled' || evt === 'waiting') {
          log(`[${label}] ${evt}`, 'warn');
        } else {
          log(`[${label}] ${evt}`);
        }
      });
    }
    video.addEventListener('error', () => {
      update();
      const code = video.error?.code;
      const msg = video.error?.message || MEDIA_ERRORS[code] || 'Unknown media error';
      setBadge(badgeKey, 'err', `ERR ${code || '?'}`);
      log(`[${label}] ERROR code=${code} (${MEDIA_ERRORS[code] || '?'}) msg="${msg}"`, 'err');
    });
    video.addEventListener('timeupdate', update);
  }

  attachVideoLogging(panelVideo, 'PANEL', panelStats, 'panel');
  attachVideoLogging(mirrorVideo, 'MIRROR', mirrorStats, 'mirror');

  async function probeProxy(proxyUrl) {
    setBadge('proxy', 'warn', 'PROBING');
    log(`Probing proxy URL with Range: bytes=0-1 -> ${proxyUrl}`);
    try {
      const res = await fetch(proxyUrl, {
        method: 'GET',
        headers: { Range: 'bytes=0-1' },
      });
      const acao = res.headers.get('access-control-allow-origin');
      const ct = res.headers.get('content-type');
      const cr = res.headers.get('content-range');
      const cl = res.headers.get('content-length');
      const ar = res.headers.get('accept-ranges');
      log(
        `Proxy HTTP ${res.status} | ACAO=${acao} | type=${ct} | range=${cr} | len=${cl} | accept-ranges=${ar}`,
        res.ok ? 'ok' : 'err',
      );
      if (!res.ok) {
        setBadge('proxy', 'err', `HTTP ${res.status}`);
      } else if (acao && acao !== '*' && acao !== window.location.origin) {
        setBadge('proxy', 'err', 'CORS MISMATCH');
        log(`CORS MISMATCH: ACAO="${acao}" != "${window.location.origin}"`, 'err');
      } else {
        setBadge('proxy', 'ok', `HTTP ${res.status}`);
      }
    } catch (err) {
      setBadge('proxy', 'err', 'FETCH ERR');
      log(`Proxy probe failed: ${err.message}`, 'err');
    }
  }

  function stopAll() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    for (const v of [panelVideo, mirrorVideo]) {
      try {
        v.pause();
        v.removeAttribute('src');
        v.load();
      } catch {}
    }
    drawnFrames = 0;
    swapCount = 0;
    paintPlaceholder('STOPPED / IDLE');
    swapToCesium();
    for (const k of ['panel', 'proxy', 'mirror', 'canvas']) {
      setBadge(k, '', 'WAIT');
    }
    panelStats.textContent = 'Idle';
    mirrorStats.textContent = 'Idle';
    canvasStats.textContent = 'Idle';
  }

  async function runTest(range) {
    stopAll();
    const cameraId = (camInput.value || 'austin:6').trim();
    const rangeKey = range === '48h' ? '48h' : '24h';
    setBadge('sources', 'warn', 'LOADING');
    log(`=== Starting ${rangeKey.toUpperCase()} test for camera "${cameraId}" ===`);

    let archiveUrl = '';
    try {
      const res = await fetch('/api/cctv/sources', { cache: 'no-store' });
      const data = await res.json();
      const list = data.sources || data.cameras || [];
      const cam = list.find((c) => c.id === cameraId);
      archiveUrl = rangeKey === '48h' ? cam?.archives?.url48h : cam?.archives?.url24h;
      if (!cam || !archiveUrl) {
        setBadge('sources', 'err', 'NO URL');
        log(`Camera "${cameraId}" has no ${rangeKey} archive URL in /api/cctv/sources`, 'err');
        return;
      }
      setBadge('sources', 'ok', 'OK');
      log(`Found ${rangeKey} URL: ${archiveUrl}`, 'ok');
    } catch (err) {
      setBadge('sources', 'err', 'ERR');
      log(`/api/cctv/sources failed: ${err.message}`, 'err');
      return;
    }

    // 1. Right panel video (exact match to cctvBindings.js)
    panelVideo.removeAttribute('crossorigin');
    panelVideo.src = archiveUrl;
    panelVideo.play().catch((err) => {
      if (err.name !== 'AbortError') log(`[PANEL] play() rejected: ${err.message}`, 'warn');
    });

    // 2. Projection mirror video
    const proxyPath = `/api/cctv/archive/${encodeURIComponent(cameraId)}?range=${rangeKey}&proxy=1`;
    const workerProxyUrl = `https://gods-eye-view-api.karopidia.workers.dev${proxyPath}`;
    const mode = mirrorModeSelect.value;
    const probeTarget = mode === 'worker-direct-cors' ? workerProxyUrl : proxyPath;
    await probeProxy(probeTarget);

    if (mode === 'worker-direct-cors') {
      mirrorVideo.crossOrigin = 'anonymous';
      mirrorVideo.src = workerProxyUrl;
      log(`[MIRROR] mode=worker-direct-cors (crossOrigin=anonymous) -> ${workerProxyUrl}`);
    } else if (mode === 'proxy-same-origin') {
      mirrorVideo.removeAttribute('crossorigin');
      mirrorVideo.src = proxyPath;
      log(`[MIRROR] mode=proxy-same-origin (no crossOrigin) -> ${proxyPath}`);
    } else if (mode === 'proxy-cors') {
      mirrorVideo.crossOrigin = 'anonymous';
      mirrorVideo.src = proxyPath;
      log(`[MIRROR] mode=proxy-cors (crossOrigin=anonymous) -> ${proxyPath}`);
    } else {
      mirrorVideo.crossOrigin = 'anonymous';
      mirrorVideo.src = archiveUrl;
      log(`[MIRROR] mode=direct-cors (crossOrigin=anonymous) -> ${archiveUrl}`);
    }

    paintPlaceholder(`BUFFERING ${rangeKey.toUpperCase()}...`);
    swapToCesium();
    startDrawLoop();

    mirrorVideo.play().catch((err) => {
      if (err.name !== 'AbortError') log(`[MIRROR] play() rejected: ${err.message}`, 'warn');
    });
  }

  btn24h.addEventListener('click', () => runTest('24h'));
  btn48h.addEventListener('click', () => runTest('48h'));
  btnStop.addEventListener('click', stopAll);
  btnClear.addEventListener('click', () => {
    logEl.textContent = '';
  });
  btnCopy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(logEl.innerText);
      log('Copied diagnostic log to clipboard', 'ok');
    } catch {
      log('Clipboard copy failed — select and copy manually', 'warn');
    }
  });

  initCesium();
  paintPlaceholder('READY — CLICK TEST 24H OR 48H');
  swapToCesium();
})();

