/**
 * WebGL context probe and fallback configuration for Cesium Viewer startup.
 *
 * CesiumJS attempts a single `canvas.getContext('webgl2', webglOptions)` call
 * whenever `WebGL2RenderingContext` is defined and throws immediately if it
 * returns `null`, without falling back to WebGL1 or relaxed context options.
 * On browsers with stricter GPU blocklists (notably Firefox), probing a
 * progressive fallback chain on a fresh canvas per attempt avoids stalling
 * when a stricter configuration is rejected.
 */

function defaultCreateCanvas() {
  return globalThis.document?.createElement?.('canvas') ?? null;
}

function releaseProbeContext(gl) {
  try {
    gl?.getExtension?.('WEBGL_lose_context')?.loseContext?.();
  } catch {
    // Ignore release errors; unreferenced context will be garbage-collected.
  }
}

export const WEBGL_UNAVAILABLE_GUIDANCE =
  'WebGL initialization failed in this browser. Enable Hardware Acceleration / WebGL in browser settings (e.g. Firefox about:config -> webgl.disabled = false, or webgl.force-enabled = true) or check about:support -> Graphics.';

/**
 * Probe WebGL capabilities on fresh throwaway canvases and return the best
 * working `{ msaaSamples, contextOptions }` for `new Cesium.Viewer(...)`, or
 * `{ errorReason }` if every WebGL context creation attempt is rejected.
 *
 * @param {object} [options]
 * @param {boolean} [options.isCompactMobile=false]
 * @param {() => HTMLCanvasElement|null} [options.createCanvas]
 * @returns {{ msaaSamples: number, contextOptions: object } | { unsupported: true, errorReason: string }}
 */
export function resolveViewerWebGLConfig({
  isCompactMobile = false,
  createCanvas = defaultCreateCanvas,
} = {}) {
  const preferredMsaa = isCompactMobile ? 1 : 4;
  const fallbackConfig = {
    msaaSamples: preferredMsaa,
    contextOptions: { webgl: { preserveDrawingBuffer: true } },
  };

  const candidates = [
    {
      contextType: 'webgl2',
      msaaSamples: preferredMsaa,
      requestWebgl1: false,
      webgl: {
        alpha: false,
        stencil: true,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: true,
      },
    },
    {
      contextType: 'webgl2',
      msaaSamples: 1,
      requestWebgl1: false,
      webgl: {
        alpha: false,
        stencil: true,
        powerPreference: 'default',
        antialias: false,
        preserveDrawingBuffer: false,
      },
    },
    {
      contextType: 'webgl2',
      msaaSamples: 1,
      requestWebgl1: false,
      webgl: {},
    },
    {
      contextType: 'webgl',
      msaaSamples: 1,
      requestWebgl1: true,
      webgl: {
        alpha: false,
        stencil: true,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: true,
      },
    },
    {
      contextType: 'webgl',
      msaaSamples: 1,
      requestWebgl1: true,
      webgl: {
        alpha: false,
        stencil: true,
        powerPreference: 'default',
        antialias: false,
        preserveDrawingBuffer: false,
      },
    },
    {
      contextType: 'webgl',
      msaaSamples: 1,
      requestWebgl1: true,
      webgl: {},
    },
  ];

  let anyValidCanvas = false;
  let lastErrorReason = '';

  for (const candidate of candidates) {
    let canvas = null;
    try {
      canvas = createCanvas();
    } catch {
      return fallbackConfig;
    }
    if (!canvas || typeof canvas.getContext !== 'function') {
      return fallbackConfig;
    }
    anyValidCanvas = true;

    const onCreationError = (event) => {
      if (event?.statusMessage) {
        lastErrorReason = String(event.statusMessage).trim();
      }
    };
    canvas.addEventListener?.('webglcontextcreationerror', onCreationError, false);

    let gl = null;
    try {
      gl =
        Object.keys(candidate.webgl).length > 0
          ? canvas.getContext(candidate.contextType, candidate.webgl)
          : canvas.getContext(candidate.contextType);
    } catch {
      gl = null;
    } finally {
      canvas.removeEventListener?.(
        'webglcontextcreationerror',
        onCreationError,
        false,
      );
    }

    if (gl) {
      releaseProbeContext(gl);
      return {
        msaaSamples: candidate.msaaSamples,
        contextOptions: {
          requestWebgl1: candidate.requestWebgl1,
          webgl: { ...candidate.webgl },
        },
      };
    }
  }

  if (!anyValidCanvas) {
    return fallbackConfig;
  }

  return {
    unsupported: true,
    errorReason: lastErrorReason,
  };
}
