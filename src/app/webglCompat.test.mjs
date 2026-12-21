import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveViewerWebGLConfig } from './webglCompat.js';

function makeCanvasFactory(acceptFn, { errorMessage = '' } = {}) {
  let lost = 0;
  const canvases = [];
  const calls = [];
  const createCanvas = () => {
    const listeners = new Map();
    const canvas = {
      addEventListener(type, fn) {
        listeners.set(type, fn);
      },
      removeEventListener(type) {
        listeners.delete(type);
      },
      getContext(type, options) {
        calls.push({ type, options, canvasIndex: canvases.length - 1 });
        if (!acceptFn(type, options)) {
          if (errorMessage) {
            listeners.get('webglcontextcreationerror')?.({
              statusMessage: errorMessage,
            });
          }
          return null;
        }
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
    canvases.push(canvas);
    return canvas;
  };
  return {
    createCanvas,
    canvases,
    calls,
    get lostCount() {
      return lost;
    },
  };
}

test('resolveViewerWebGLConfig prefers WebGL2 with MSAA 4 on desktop and releases probe context', () => {
  const factory = makeCanvasFactory((type) => type === 'webgl2');
  const config = resolveViewerWebGLConfig({
    isCompactMobile: false,
    createCanvas: factory.createCanvas,
  });

  assert.equal(config.msaaSamples, 4);
  assert.equal(config.contextOptions.requestWebgl1, false);
  assert.equal(config.contextOptions.webgl.preserveDrawingBuffer, true);
  assert.equal(factory.calls.length, 1);
  assert.equal(factory.canvases.length, 1);
  assert.equal(factory.lostCount, 1);
});

test('resolveViewerWebGLConfig falls back to default-attribute WebGL2 on a fresh canvas', () => {
  const factory = makeCanvasFactory(
    (type, opts) => type === 'webgl2' && opts === undefined,
  );
  const config = resolveViewerWebGLConfig({
    isCompactMobile: false,
    createCanvas: factory.createCanvas,
  });

  assert.equal(config.msaaSamples, 1);
  assert.equal(config.contextOptions.requestWebgl1, false);
  assert.deepEqual(config.contextOptions.webgl, {});
  assert.equal(factory.calls.length, 3);
  assert.equal(factory.canvases.length, 3);
  assert.equal(factory.lostCount, 1);
});

test('resolveViewerWebGLConfig falls back to WebGL1 on a fresh canvas when WebGL2 is blocked', () => {
  const factory = makeCanvasFactory((type) => type === 'webgl');
  const config = resolveViewerWebGLConfig({
    isCompactMobile: false,
    createCanvas: factory.createCanvas,
  });

  assert.equal(config.msaaSamples, 1);
  assert.equal(config.contextOptions.requestWebgl1, true);
  assert.equal(config.contextOptions.webgl.preserveDrawingBuffer, true);
  assert.equal(factory.calls.length, 4);
  assert.equal(factory.canvases.length, 4);
  assert.equal(factory.lostCount, 1);
});

test('resolveViewerWebGLConfig falls back to default-attribute WebGL1 when strict WebGL1 fails', () => {
  const factory = makeCanvasFactory(
    (type, opts) => type === 'webgl' && opts === undefined,
  );
  const config = resolveViewerWebGLConfig({
    isCompactMobile: false,
    createCanvas: factory.createCanvas,
  });

  assert.equal(config.msaaSamples, 1);
  assert.equal(config.contextOptions.requestWebgl1, true);
  assert.deepEqual(config.contextOptions.webgl, {});
  assert.equal(factory.calls.length, 6);
  assert.equal(factory.canvases.length, 6);
  assert.equal(factory.lostCount, 1);
});

test('resolveViewerWebGLConfig reports unsupported and errorReason when all WebGL contexts fail', () => {
  const factory = makeCanvasFactory(() => false, {
    errorMessage: 'WebGL creation failed: blocked by driver',
  });
  const config = resolveViewerWebGLConfig({
    isCompactMobile: false,
    createCanvas: factory.createCanvas,
  });

  assert.equal(config.unsupported, true);
  assert.equal(config.errorReason, 'WebGL creation failed: blocked by driver');
  assert.equal(factory.calls.length, 6);
  assert.equal(factory.canvases.length, 6);
});
