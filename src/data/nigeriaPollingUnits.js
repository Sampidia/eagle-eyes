/**
 * Nigeria Election Monitoring — States catalog & verified starter Polling Units.
 *
 * All polling unit metadata is tracked with an explicit `asOf` date
 * ("2026-12-02"). Coordinates are distinct per polling unit / landmark;
 * street-level units without public INEC GPS coordinates are marked
 * `precision: 'corridor'` until verified via geocoding or volunteer pin.
 */

export const NIGERIA_STATES = Object.freeze([
  { code: '01', name: 'Abia', lat: 5.4527, lon: 7.5248 },
  { code: '02', name: 'Adamawa', lat: 9.3265, lon: 12.3984 },
  { code: '03', name: 'Akwa Ibom', lat: 4.9057, lon: 7.8537 },
  { code: '04', name: 'Anambra', lat: 6.2209, lon: 6.9370 },
  { code: '05', name: 'Bauchi', lat: 10.3158, lon: 9.8442 },
  { code: '06', name: 'Bayelsa', lat: 4.7719, lon: 6.0699 },
  { code: '07', name: 'Benue', lat: 7.3369, lon: 8.7404 },
  { code: '08', name: 'Borno', lat: 11.8333, lon: 13.1500 },
  { code: '09', name: 'Cross River', lat: 5.8702, lon: 8.5988 },
  { code: '10', name: 'Delta', lat: 5.5320, lon: 5.8987 },
  { code: '11', name: 'Ebonyi', lat: 6.2649, lon: 8.0137 },
  { code: '12', name: 'Edo', lat: 6.6342, lon: 5.9304 },
  { code: '13', name: 'Ekiti', lat: 7.7190, lon: 5.3110 },
  { code: '14', name: 'Enugu', lat: 6.4584, lon: 7.5464 },
  { code: '15', name: 'Gombe', lat: 10.2897, lon: 11.1673 },
  { code: '16', name: 'Imo', lat: 5.5720, lon: 7.0588 },
  { code: '17', name: 'Jigawa', lat: 12.2280, lon: 9.5616 },
  { code: '18', name: 'Kaduna', lat: 10.5105, lon: 7.4165 },
  { code: '19', name: 'Kano', lat: 12.0022, lon: 8.5920 },
  { code: '20', name: 'Katsina', lat: 12.9816, lon: 7.6223 },
  { code: '21', name: 'Kebbi', lat: 12.4539, lon: 4.1975 },
  { code: '22', name: 'Kogi', lat: 7.7337, lon: 6.6906 },
  { code: '23', name: 'Kwara', lat: 8.4799, lon: 4.5418 },
  { code: '24', name: 'Lagos', lat: 6.5244, lon: 3.3792 },
  { code: '25', name: 'Nasarawa', lat: 8.5475, lon: 8.5170 },
  { code: '26', name: 'Niger', lat: 9.9309, lon: 5.5983 },
  { code: '27', name: 'Ogun', lat: 7.1608, lon: 3.3489 },
  { code: '28', name: 'Ondo', lat: 6.74565, lon: 4.87748 },
  { code: '29', name: 'Osun', lat: 7.5629, lon: 4.5200 },
  { code: '30', name: 'Oyo', lat: 7.8500, lon: 3.9300 },
  { code: '31', name: 'Plateau', lat: 9.2182, lon: 9.5179 },
  { code: '32', name: 'Rivers', lat: 4.8156, lon: 7.0498 },
  { code: '33', name: 'Sokoto', lat: 13.0059, lon: 5.2476 },
  { code: '34', name: 'Taraba', lat: 7.9994, lon: 10.7740 },
  { code: '35', name: 'Yobe', lat: 12.2939, lon: 11.4390 },
  { code: '36', name: 'Zamfara', lat: 12.1222, lon: 6.2236 },
  { code: '37', name: 'FCT Abuja', lat: 9.0765, lon: 7.3986 },
]);

export const NIGERIA_ELECTION_CITIES = Object.freeze([
  { id: 'ng-lagos', name: 'Lagos', state: 'Lagos' },
  { id: 'ng-abuja', name: 'Abuja', state: 'FCT Abuja' },
  { id: 'ng-kano', name: 'Kano', state: 'Kano' },
  { id: 'ng-ph', name: 'Port Harcourt', state: 'Rivers' },
  { id: 'ng-ibadan', name: 'Ibadan', state: 'Oyo' },
  { id: 'ng-benin', name: 'Benin City', state: 'Edo' },
  { id: 'ng-enugu', name: 'Enugu', state: 'Enugu' },
  { id: 'ng-ondo', name: 'Ore / Ondo', state: 'Ondo' },
]);

/**
 * Verified starter polling units (Ore–Lagos Expressway / Odigbo LGA, Ondo State).
 * Expanded nationwide via `/api/election/polling-units?state=...`.
 */
export const STARTER_POLLING_UNITS = [
  {
    puCode: '28/13/10/022',
    name: 'Lagos/Ore Expressway, Ore',
    locationDesc: 'Along Lagos/Ore Expressway (Ore Flyover Interchange)',
    state: 'Ondo',
    lga: 'Odigbo',
    ward: 'Ore I',
    registeredVoters: 750,
    lat: 6.74565,
    lon: 4.87748,
    precision: 'landmark',
    asOf: '2026-12-02',
    liveSources: [],
    archive24hSources: [],
  },
  {
    puCode: '28/13/10/015',
    name: 'Sabo Market Area, Ore',
    locationDesc: 'Sabo Old Benin Rd / Central Market Hub, Ore',
    state: 'Ondo',
    lga: 'Odigbo',
    ward: 'Ore I',
    registeredVoters: 750,
    lat: 6.75190,
    lon: 4.87800,
    precision: 'landmark',
    asOf: '2026-12-02',
    liveSources: [],
    archive24hSources: [],
  },
  {
    puCode: '28/13/11/001',
    name: "St. Matthew's Pry Sch, Asejire",
    locationDesc: 'Asejire Village, Ore II',
    state: 'Ondo',
    lga: 'Odigbo',
    ward: 'Ore II',
    registeredVoters: 742,
    lat: 6.76920,
    lon: 4.97940,
    precision: 'settlement',
    asOf: '2026-12-02',
    liveSources: [],
    archive24hSources: [],
  },
  {
    puCode: '28/13/11/010',
    name: 'Ajebamijoko Mile 13',
    locationDesc: 'Centre of Ajebamijoko Village, Ore II',
    state: 'Ondo',
    lga: 'Odigbo',
    ward: 'Ore II',
    registeredVoters: 756,
    lat: 7.11940,
    lon: 4.97110,
    precision: 'settlement',
    asOf: '2026-12-02',
    liveSources: [],
    archive24hSources: [],
  },
  {
    puCode: '28/13/08/001',
    name: 'Isero Grammar School, Odigbo',
    locationDesc: 'Odigbo LGA HQ Corridor',
    state: 'Ondo',
    lga: 'Odigbo',
    ward: 'Odigbo',
    registeredVoters: 764,
    lat: 6.79466,
    lon: 4.86762,
    precision: 'settlement',
    asOf: '2026-12-02',
    liveSources: [],
    archive24hSources: [],
  },
];

/**
 * Extract a YouTube video ID from watch, live, shorts, or youtu.be URLs.
 * @param {string} rawUrl
 * @returns {string|null}
 */
export function extractYouTubeVideoId(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    const url = new URL(rawUrl.trim());
    const host = url.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtu.be') {
      const id = url.pathname.split('/').filter(Boolean)[0];
      return id || null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com') {
      const v = url.searchParams.get('v');
      if (v) return v;
      const parts = url.pathname.split('/').filter(Boolean);
      if (['live', 'embed', 'shorts'].includes(parts[0]) && parts[1]) {
        return parts[1];
      }
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Convert a polling unit record into a CCTV catalog camera object.
 * @param {object} pu
 * @returns {object}
 */
export function pollingUnitToCamera(pu) {
  const liveSources = Array.isArray(pu.liveSources) ? pu.liveSources : [];
  const archive24hSources = Array.isArray(pu.archive24hSources)
    ? pu.archive24hSources
    : [];
  const primaryLive = liveSources[0] || null;
  const primary24h = archive24hSources[0] || null;
  const ytId = extractYouTubeVideoId(primaryLive?.url || '');
  return {
    id: `PU-${pu.puCode}`,
    puCode: pu.puCode,
    name: pu.name,
    city: `${pu.lga}, ${pu.state}`,
    state: pu.state,
    lga: pu.lga,
    ward: pu.ward,
    locationDesc: pu.locationDesc || '',
    registeredVoters: Number(pu.registeredVoters) || 0,
    asOf: pu.asOf || '2026-12-02',
    precision: pu.precision || 'corridor',
    provider: 'INEC / Citizen Monitor',
    sourceKind: 'polling-unit',
    lat: Number(pu.lat),
    lon: Number(pu.lon),
    headingDeg: 0,
    fovDeg: 56,
    rangeM: 180,
    mountHeightM: 16,
    pitchDeg: -17,
    feedType: primaryLive?.feedType || 'image',
    streamUrl: primaryLive?.url || '',
    frameUrlOverride: ytId ? `/api/election/thumb/${encodeURIComponent(ytId)}` : null,
    liveSources,
    archive24hSources,
    archives: {
      has24h: archive24hSources.length > 0,
      has48h: false,
      url24h: primary24h?.url || null,
    },
  };
}

