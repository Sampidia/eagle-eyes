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
  assert.equal(FIRST_RUN_MISSIONS['nigeria-election'].mapStack, 'bing-labels');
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
  assert.equal(entered?.mapStack, 'bing-labels');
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

