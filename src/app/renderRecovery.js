/**
 * WebGL context-loss & Cesium renderError recovery for mobile / backgrounded tabs.
 * Replaces Cesium's raw blocking error modal with a themed recovery prompt and
 * guards render-loop resumption when the GL context is lost or zero-sized.
 */

const OVERLAY_ID = 'gev-render-recovery-overlay';

/**
 * Returns true only when the viewer's canvas has non-zero layout dimensions and
 * its WebGL context is not lost.
 * @param {object} viewer
 * @param {Document} [documentRef]
 * @returns {boolean}
 */
export function canResumeViewerRender(viewer, documentRef = globalThis.document) {
  if (!viewer || viewer.isDestroyed?.()) return false;
  if (documentRef?.hidden) return false;
  const canvas = viewer.canvas || viewer.scene?.canvas;
  if (!canvas) return true;
  if (
    typeof canvas.clientWidth === 'number' &&
    typeof canvas.clientHeight === 'number' &&
    (canvas.clientWidth <= 0 || canvas.clientHeight <= 0)
  ) {
    return false;
  }
  const gl =
    viewer.scene?.context?._gl ||
    (typeof canvas.getContext === 'function'
      ? canvas.getContext('webgl2') || canvas.getContext('webgl')
      : null);
  if (gl && typeof gl.isContextLost === 'function' && gl.isContextLost()) {
    return false;
  }
  return true;
}

function createRecoveryOverlay(documentRef, windowRef, onDismiss) {
  const existing = documentRef.getElementById?.(OVERLAY_ID);
  if (existing) return existing;

  const overlay = documentRef.createElement('div');
  overlay.id = OVERLAY_ID;
  overlay.setAttribute('role', 'alertdialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'gev-render-recovery-title');
  Object.assign(overlay.style, {
    position: 'fixed',
    inset: '0',
    zIndex: '4000',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '20px',
    background: 'rgba(2, 7, 13, 0.78)',
    backdropFilter: 'blur(10px)',
    WebkitBackdropFilter: 'blur(10px)',
  });

  const card = documentRef.createElement('div');
  Object.assign(card.style, {
    width: 'min(380px, 100%)',
    background: 'rgba(10, 20, 32, 0.94)',
    border: '1px solid rgba(0, 212, 255, 0.42)',
    borderRadius: '14px',
    padding: '20px',
    boxShadow: '0 20px 50px rgba(0, 0, 0, 0.65), 0 0 24px rgba(0, 212, 255, 0.14)',
    color: '#e6f5ff',
    fontFamily: 'var(--font-sans, system-ui, -apple-system, sans-serif)',
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
  });

  const title = documentRef.createElement('h2');
  title.id = 'gev-render-recovery-title';
  title.textContent = '3D MAP PAUSED';
  Object.assign(title.style, {
    margin: '0',
    fontSize: '14px',
    fontWeight: '700',
    letterSpacing: '1.6px',
    color: '#6be8ff',
  });

  const body = documentRef.createElement('p');
  body.textContent =
    'Your browser reset 3D graphics while the tab was in the background. Reload to restore the live map at your current location.';
  Object.assign(body.style, {
    margin: '0',
    fontSize: '13px',
    lineHeight: '1.5',
    color: 'rgba(220, 240, 255, 0.88)',
  });

  const actions = documentRef.createElement('div');
  Object.assign(actions.style, {
    display: 'flex',
    gap: '10px',
    marginTop: '4px',
  });

  const reloadBtn = documentRef.createElement('button');
  reloadBtn.type = 'button';
  reloadBtn.textContent = 'Reload Map';
  Object.assign(reloadBtn.style, {
    flex: '1',
    padding: '10px 14px',
    borderRadius: '8px',
    border: '1px solid rgba(0, 212, 255, 0.65)',
    background: 'linear-gradient(135deg, rgba(0, 180, 220, 0.35), rgba(0, 110, 160, 0.45))',
    color: '#f0fbff',
    fontSize: '13px',
    fontWeight: '700',
    letterSpacing: '0.6px',
    cursor: 'pointer',
  });
  reloadBtn.addEventListener('click', () => {
    windowRef?.location?.reload?.();
  });

  const dismissBtn = documentRef.createElement('button');
  dismissBtn.type = 'button';
  dismissBtn.textContent = 'Dismiss';
  Object.assign(dismissBtn.style, {
    padding: '10px 14px',
    borderRadius: '8px',
    border: '1px solid rgba(255, 255, 255, 0.2)',
    background: 'rgba(255, 255, 255, 0.06)',
    color: 'rgba(220, 240, 255, 0.85)',
    fontSize: '13px',
    cursor: 'pointer',
  });
  dismissBtn.addEventListener('click', () => {
    onDismiss?.();
  });

  actions.appendChild(reloadBtn);
  actions.appendChild(dismissBtn);
  card.appendChild(title);
  card.appendChild(body);
  card.appendChild(actions);
  overlay.appendChild(card);
  documentRef.body?.appendChild?.(overlay);
  return overlay;
}

/**
 * Installs WebGL context-loss, context-restore, and Cesium renderError handlers.
 * @returns {() => void} Disposer function.
 */
export function installRenderRecovery(
  viewer,
  {
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    governorRequestRender = () => {},
  } = {},
) {
  if (!viewer) return () => {};
  const canvas = viewer.canvas || viewer.scene?.canvas || null;
  let activeOverlay = null;

  const hideRecovery = () => {
    if (activeOverlay?.parentNode) {
      activeOverlay.parentNode.removeChild(activeOverlay);
    }
    activeOverlay = null;
  };

  const showRecovery = () => {
    if (!documentRef?.body) return;
    if (!activeOverlay) {
      activeOverlay = createRecoveryOverlay(documentRef, windowRef, hideRecovery);
    }
  };

  const onContextLost = (event) => {
    event?.preventDefault?.();
    viewer.useDefaultRenderLoop = false;
    showRecovery();
  };

  const onContextRestored = () => {
    hideRecovery();
    try {
      viewer.resize?.();
    } catch {
      // Ignore resize failures during restoration
    }
    if (!documentRef?.hidden) {
      viewer.useDefaultRenderLoop = true;
      governorRequestRender('webgl-restored');
    }
  };

  const removeRenderError =
    viewer.scene?.renderError?.addEventListener?.(() => {
      viewer.useDefaultRenderLoop = false;
      showRecovery();
    }) || null;

  canvas?.addEventListener?.('webglcontextlost', onContextLost, false);
  canvas?.addEventListener?.('webglcontextrestored', onContextRestored, false);

  return () => {
    hideRecovery();
    removeRenderError?.();
    canvas?.removeEventListener?.('webglcontextlost', onContextLost, false);
    canvas?.removeEventListener?.('webglcontextrestored', onContextRestored, false);
  };
}

