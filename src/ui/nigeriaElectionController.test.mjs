import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NIGERIA_STATES,
  STARTER_POLLING_UNITS,
  extractYouTubeVideoId,
  pollingUnitToCamera,
} from '../data/nigeriaPollingUnits.js';
import { runFirstRunChoice, FIRST_RUN_MISSIONS } from '../firstRunExperience.js';

test('Nigeria Election Monitoring is the first option in FIRST_RUN_MISSIONS', () => {
  const keys = Object.keys(FIRST_RUN_MISSIONS);
  assert.equal(keys[0], 'nigeria-election');
  assert.equal(FIRST_RUN_MISSIONS['nigeria-election'].mapStack, 'photoreal');
});

test('runFirstRunChoice("nigeria-election") invokes enterNigeriaElectionMode', async () => {
  let entered = null;
  const outcome = await runFirstRunChoice('nigeria-election', {
    setContextMode: async () => ({ ok: false }),
    setLayerEnabled: async () => false,
    flyToGlobe: async () => {},
    enterNigeriaElectionMode: async (mission) => {
      entered = mission;
      return { ok: true };
    },
  });
  assert.equal(outcome.ok, true);
  assert.equal(entered?.mapStack, 'photoreal');
});

test('NIGERIA_STATES contains all 37 entries (36 states + FCT Abuja)', () => {
  assert.equal(NIGERIA_STATES.length, 37);
  assert.ok(NIGERIA_STATES.some((s) => s.name === 'Ondo'));
  assert.ok(NIGERIA_STATES.some((s) => s.name === 'FCT Abuja'));
});

test('extractYouTubeVideoId parses watch, live, and youtu.be URLs', () => {
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/watch?v=abc123XYZ'), 'abc123XYZ');
  assert.equal(extractYouTubeVideoId('https://youtu.be/xyz987'), 'xyz987');
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/live/liveStream1'), 'liveStream1');
  assert.equal(extractYouTubeVideoId('https://www.tiktok.com/@user/live'), null);
});

test('pollingUnitToCamera maps Ore starter PU with registered voters and sources', () => {
  const pu = {
    ...STARTER_POLLING_UNITS[0],
    liveSources: [{ sourceNumber: 1, url: 'https://youtu.be/live1', platform: 'youtube' }],
    archive24hSources: [{ sourceNumber: 1, url: 'https://example.com/24h.mp4', platform: 'video' }],
  };
  const cam = pollingUnitToCamera(pu);
  assert.equal(cam.id, 'PU-28/13/10/022');
  assert.equal(cam.registeredVoters, 750);
  assert.equal(cam.asOf, '2026-12-02');
  assert.equal(cam.archives.has24h, true);
});

test('setNigeriaElectionMode(true) collapses social-panel by default', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('./applicationShell.js', import.meta.url), 'utf8');
  const match = source.match(/async setNigeriaElectionMode\(enabled\)\s*\{[\s\S]*?\n  \}/);
  assert.ok(match, 'setNigeriaElectionMode method exists');
  assert.match(
    match[0],
    /setPanelCollapsed\?\.\(\s*'social-panel'\s*,\s*true\s*,/,
    'social-panel should be collapsed by default in Nigeria election monitoring mode',
  );
  assert.match(
    match[0],
    /setPanelCollapsed\?\.\(\s*'cctv-panel'\s*,\s*false\s*,/,
    'cctv-panel should remain expanded by default in Nigeria election monitoring mode',
  );
});

test('NigeriaElectionController syncs 24h archive video to CCTV map projection', async () => {
  const { NigeriaElectionController } = await import('./nigeriaElectionController.js');
  const syncCalls = [];
  const listeners = new Map();
  const elements = {
    'cctv-youtube-frame': { hidden: true, src: '', removeAttribute() { this.src = ''; } },
    'cctv-frame': { hidden: false },
    'cctv-video': { hidden: true },
    'cctv-archive-video': {
      hidden: true,
      src: '',
      readyState: 3,
      play: async () => {},
      pause() {},
      addEventListener(evt, fn) { listeners.set(evt, fn); },
      removeEventListener(evt) { listeners.delete(evt); },
    },
    'cctv-source-badge': { textContent: '' },
  };
  const ctrl = new NigeriaElectionController({
    documentRef: {
      getElementById: (id) => elements[id] || null,
    },
    cctvLayer: {
      syncArchiveVideo(cameraId, mode, video, url) {
        syncCalls.push({ cameraId, mode, video, url });
      },
    },
  });
  ctrl._mode = '24h';
  ctrl._selectedPuCode = '28/13/10/022';
  ctrl._pollingUnits = [
    {
      ...STARTER_POLLING_UNITS[0],
      archive24hSources: [{ sourceNumber: 1, url: 'https://example.com/24h.mp4', platform: 'video' }],
    },
  ];
  ctrl._applySelectedSource(0);
  const archiveSync = syncCalls.find((c) => c.mode === '24h');
  assert.equal(archiveSync?.cameraId, 'PU-28/13/10/022');
  assert.equal(archiveSync?.url, 'https://example.com/24h.mp4');
});


