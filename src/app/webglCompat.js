/**
 * WebGL context probe and fallback configuration for Cesium Viewer startup.
 *
 * CesiumJS attempts a single `canvas.getContext('webgl2', webglOptions)` call
 * whenever `WebGL2RenderingContext` is defined and throws immediately if it
 * returns `null`, without falling back to WebGL1 or relaxed context options.
 * On browsers with stricter GPU blocklists (notably Firefox), probing a
 * progressive fallback chain avoids stalling on the loading screen.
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

/**
 * Probe WebGL capabilities on a throwaway canvas and return the best working
 * `{ msaaSamples, contextOptions }` for `new Cesium.Viewer(...)`, or `null` if
 * every WebGL context creation attempt is rejected by the browser.
 *
 * @param {object} [options]
 * @param {boolean} [options.isCompactMobile=false]
 * @param {() => HTMLCanvasElement|null} [options.createCanvas]
 * @returns {{ msaaSamples: number, contextOptions: object } | null}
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

  let canvas = null;
  try {
    canvas = createCanvas();
  } catch {
    return fallbackConfig;
  }
  if (!canvas || typeof canvas.getContext !== 'function') {
    return fallbackConfig;
  }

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
  ];

  for (const candidate of candidates) {
    let gl = null;
    try {
      gl = canvas.getContext(candidate.contextType, candidate.webgl);
    } catch {
      gl = null;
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

  return null;
}

export const WEBGL_UNAVAILABLE_GUIDANCE =
  'WebGL initialization failed in this browser. Enable Hardware Acceleration / WebGL in browser settings (e.g. Firefox about:config -> webgl.disabled = false) or check about:support -> Graphics.';

