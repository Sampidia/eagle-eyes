import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveViewerWebGLConfig } from './webglCompat.js';

function makeProbeCanvas(acceptFn) {
  let lost = 0;
  const calls = [];
  return {
    calls,
    get lostCount() {
      return lost;
    },
    getContext(type, options) {
      calls.push({ type, options });
      if (!acceptFn(type, options)) return null;
      return {
        getExtension(name) {
          if (name === 'WEBGL_lose_context') {
            return {
              loseContext() {
                lost += 1;
              },
            };
          }
          return null;
        },
      };
    },
  };
}

test('resolveViewerWebGLConfig prefers WebGL2 with MSAA 4 on desktop and releases probe context', () => {
  const canvas = makeProbeCanvas((type) => type === 'webgl2');
  const config = resolveViewerWebGLConfig({
    isCompactMobile: false,
    createCanvas: () => canvas,
  });

  assert.equal(config.msaaSamples, 4);
  assert.equal(config.contextOptions.requestWebgl1, false);
  assert.equal(config.contextOptions.webgl.preserveDrawingBuffer, true);
  assert.equal(canvas.calls.length, 1);
  assert.equal(canvas.lostCount, 1);
});

test('resolveViewerWebGLConfig falls back to relaxed WebGL2 when preserveDrawingBuffer is rejected', () => {
  const canvas = makeProbeCanvas(
    (type, opts) => type === 'webgl2' && opts.preserveDrawingBuffer === false,
  );
  const config = resolveViewerWebGLConfig({
    isCompactMobile: false,
    createCanvas: () => canvas,
  });

  assert.equal(config.msaaSamples, 1);
  assert.equal(config.contextOptions.requestWebgl1, false);
  assert.equal(config.contextOptions.webgl.preserveDrawingBuffer, false);
  assert.equal(config.contextOptions.webgl.antialias, false);
  assert.equal(canvas.calls.length, 2);
  assert.equal(canvas.lostCount, 1);
});

test('resolveViewerWebGLConfig falls back to WebGL1 when WebGL2 is blocked', () => {
  const canvas = makeProbeCanvas((type) => type === 'webgl');
  const config = resolveViewerWebGLConfig({
    isCompactMobile: false,
    createCanvas: () => canvas,
  });

  assert.equal(config.msaaSamples, 1);
  assert.equal(config.contextOptions.requestWebgl1, true);
  assert.equal(config.contextOptions.webgl.preserveDrawingBuffer, true);
  assert.equal(canvas.calls.length, 3);
  assert.equal(canvas.lostCount, 1);
});

test('resolveViewerWebGLConfig falls back to relaxed WebGL1 when strict WebGL1 fails', () => {
  const canvas = makeProbeCanvas(
    (type, opts) => type === 'webgl' && opts.preserveDrawingBuffer === false,
  );
  const config = resolveViewerWebGLConfig({
    isCompactMobile: false,
    createCanvas: () => canvas,
  });

  assert.equal(config.msaaSamples, 1);
  assert.equal(config.contextOptions.requestWebgl1, true);
  assert.equal(config.contextOptions.webgl.preserveDrawingBuffer, false);
  assert.equal(canvas.calls.length, 4);
  assert.equal(canvas.lostCount, 1);
});

test('resolveViewerWebGLConfig returns null when all WebGL contexts fail', () => {
  const canvas = makeProbeCanvas(() => false);
  const config = resolveViewerWebGLConfig({
    isCompactMobile: false,
    createCanvas: () => canvas,
  });

  assert.equal(config, null);
  assert.equal(canvas.calls.length, 4);
});

