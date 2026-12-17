import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canResumeViewerRender,
  installRenderRecovery,
} from './renderRecovery.js';

function fakeDom() {
  const nodesById = new Map();
  const bodyChildren = [];
  const makeNode = (tag) => {
    const listeners = new Map();
    const node = {
      tagName: tag.toUpperCase(),
      id: '',
      style: {},
      children: [],
      parentNode: null,
      setAttribute() {},
      appendChild(child) {
        child.parentNode = node;
        node.children.push(child);
        if (child.id) nodesById.set(child.id, child);
        return child;
      },
      removeChild(child) {
        const idx = node.children.indexOf(child);
        if (idx >= 0) node.children.splice(idx, 1);
        child.parentNode = null;
        if (child.id) nodesById.delete(child.id);
        return child;
      },
      addEventListener(type, fn) {
        listeners.set(type, fn);
      },
      click() {
        listeners.get('click')?.();
      },
    };
    return node;
  };
  const body = makeNode('body');
  body.appendChild = (child) => {
    child.parentNode = body;
    bodyChildren.push(child);
    if (child.id) nodesById.set(child.id, child);
    return child;
  };
  body.removeChild = (child) => {
    const idx = bodyChildren.indexOf(child);
    if (idx >= 0) bodyChildren.splice(idx, 1);
    child.parentNode = null;
    if (child.id) nodesById.delete(child.id);
    return child;
  };
  return {
    hidden: false,
    body,
    bodyChildren,
    createElement: makeNode,
    getElementById: (id) => nodesById.get(id) || null,
  };
}

test('canResumeViewerRender blocks when hidden, zero-sized, or GL context is lost', () => {
  assert.equal(
    canResumeViewerRender(
      { canvas: { clientWidth: 400, clientHeight: 800 }, scene: { context: { _gl: { isContextLost: () => false } } } },
      { hidden: false },
    ),
    true,
  );
  assert.equal(
    canResumeViewerRender(
      { canvas: { clientWidth: 0, clientHeight: 800 } },
      { hidden: false },
    ),
    false,
  );
  assert.equal(
    canResumeViewerRender(
      { canvas: { clientWidth: 400, clientHeight: 800 }, scene: { context: { _gl: { isContextLost: () => true } } } },
      { hidden: false },
    ),
    false,
  );
  assert.equal(
    canResumeViewerRender(
      { canvas: { clientWidth: 400, clientHeight: 800 } },
      { hidden: true },
    ),
    false,
  );
});

test('installRenderRecovery shows recovery popup on renderError and reloads on click', () => {
  const doc = fakeDom();
  let reloaded = false;
  let renderErrorCb = null;
  const canvasListeners = new Map();
  const viewer = {
    useDefaultRenderLoop: true,
    canvas: {
      addEventListener(type, fn) { canvasListeners.set(type, fn); },
      removeEventListener(type) { canvasListeners.delete(type); },
    },
    scene: {
      renderError: {
        addEventListener(fn) {
          renderErrorCb = fn;
          return () => { renderErrorCb = null; };
        },
      },
    },
  };
  const dispose = installRenderRecovery(viewer, {
    documentRef: doc,
    windowRef: { location: { reload() { reloaded = true; } } },
  });

  renderErrorCb(viewer.scene, new RangeError('Invalid array length'));
  assert.equal(viewer.useDefaultRenderLoop, false);
  const overlay = doc.getElementById('gev-render-recovery-overlay');
  assert.ok(overlay, 'recovery overlay mounted');

  const buttons = overlay.children[0].children[2].children;
  buttons[0].click();
  assert.equal(reloaded, true);

  buttons[1].click();
  assert.equal(doc.getElementById('gev-render-recovery-overlay'), null);
  dispose();
});

test('installRenderRecovery pauses on webglcontextlost and auto-resumes on webglcontextrestored', () => {
  const doc = fakeDom();
  const canvasListeners = new Map();
  let resized = false;
  let renderReason = null;
  const viewer = {
    useDefaultRenderLoop: true,
    resize() { resized = true; },
    canvas: {
      addEventListener(type, fn) { canvasListeners.set(type, fn); },
      removeEventListener(type) { canvasListeners.delete(type); },
    },
    scene: {},
  };
  const dispose = installRenderRecovery(viewer, {
    documentRef: doc,
    governorRequestRender: (reason) => { renderReason = reason; },
  });

  let prevented = false;
  canvasListeners.get('webglcontextlost')({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(viewer.useDefaultRenderLoop, false);
  assert.ok(doc.getElementById('gev-render-recovery-overlay'));

  canvasListeners.get('webglcontextrestored')();
  assert.equal(resized, true);
  assert.equal(viewer.useDefaultRenderLoop, true);
  assert.equal(renderReason, 'webgl-restored');
  assert.equal(doc.getElementById('gev-render-recovery-overlay'), null);
  dispose();
});

