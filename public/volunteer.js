const stateSelect = document.getElementById('state-select');
const lgaSelect = document.getElementById('lga-select');
const puSelect = document.getElementById('pu-select');
const puSearchInput = document.getElementById('pu-search');
const puCountEl = document.getElementById('pu-count');
const streamForm = document.getElementById('stream-form');
const socialForm = document.getElementById('social-form');
const statusBox = document.getElementById('status-box');

const STATES = [
  'ALL',
  'Abia', 'Adamawa', 'Akwa Ibom', 'Anambra', 'Bauchi', 'Bayelsa', 'Benue',
  'Borno', 'Cross River', 'Delta', 'Ebonyi', 'Edo', 'Ekiti', 'Enugu', 'Gombe',
  'Imo', 'Jigawa', 'Kaduna', 'Kano', 'Katsina', 'Kebbi', 'Kogi', 'Kwara',
  'Lagos', 'Nasarawa', 'Niger', 'Ogun', 'Ondo', 'Osun', 'Oyo', 'Plateau',
  'Rivers', 'Sokoto', 'Taraba', 'Yobe', 'Zamfara', 'FCT Abuja',
];

const FALLBACK_UNITS = [
  { puCode: '28/13/10/022', name: 'Lagos/Ore Expressway, Ore', lga: 'Odigbo', state: 'Ondo' },
  { puCode: '28/13/10/015', name: 'Sabo Market Area, Ore', lga: 'Odigbo', state: 'Ondo' },
  { puCode: '28/13/11/001', name: "St. Matthew's Pry Sch, Asejire", lga: 'Odigbo', state: 'Ondo' },
  { puCode: '28/13/11/010', name: 'Ajebamijoko Mile 13', lga: 'Odigbo', state: 'Ondo' },
  { puCode: '28/13/08/001', name: 'Isero Grammar School, Odigbo', lga: 'Odigbo', state: 'Ondo' },
];

let lgaRequestId = 0;
let puRequestId = 0;
let staticLgasCache = null;
const staticPuCache = new Map();
let currentUnits = [];

function slugifyState(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

async function getStaticLgas(stateName) {
  if (!staticLgasCache) {
    try {
      const res = await fetch('/data/inec-lgas.json');
      if (res.ok) {
        staticLgasCache = await res.json();
      }
    } catch {
      staticLgasCache = {};
    }
  }
  return Array.isArray(staticLgasCache?.[stateName]) ? staticLgasCache[stateName] : [];
}

async function getStaticPollingUnits(stateName, lgaName) {
  if (!stateName || stateName === 'ALL') return [];
  const slug = slugifyState(stateName);
  if (!staticPuCache.has(slug)) {
    try {
      const res = await fetch(`/data/pu/${slug}.json`);
      if (res.ok) {
        const rows = await res.json();
        staticPuCache.set(slug, Array.isArray(rows) ? rows : []);
      } else {
        staticPuCache.set(slug, []);
      }
    } catch {
      staticPuCache.set(slug, []);
    }
  }
  const rows = staticPuCache.get(slug) || [];
  const targetLga = lgaName && lgaName !== 'ALL' ? lgaName.toLowerCase() : '';
  const filtered = targetLga
    ? rows.filter((r) => String(r[3] || '').toLowerCase() === targetLga)
    : rows;
  return filtered.map(([puCode, name, ward, lga]) => ({
    puCode,
    name,
    ward,
    lga,
    state: stateName,
  }));
}

stateSelect.innerHTML = STATES
  .map((s) => `<option value="${s}">${s === 'ALL' ? 'All States' : s}</option>`)
  .join('');
stateSelect.value = 'Ondo';

function showStatus(msg, ok = true) {
  statusBox.textContent = msg;
  statusBox.className = `status ${ok ? 'ok' : 'err'}`;
}

function clearStatus() {
  statusBox.textContent = '';
  statusBox.className = 'status';
}

async function loadLgas() {
  const reqId = ++lgaRequestId;
  const st = stateSelect.value;

  if (!st || st === 'ALL') {
    lgaSelect.innerHTML = '<option value="ALL">All LGAs</option>';
    await loadPollingUnits();
    return;
  }

  lgaSelect.innerHTML = '<option value="ALL">Loading LGAs...</option>';
  let lgas = await getStaticLgas(st);
  if (reqId !== lgaRequestId) return;

  if (lgas.length === 0) {
    try {
      const res = await fetch(`/api/election/lgas?state=${encodeURIComponent(st)}`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.lgas)) lgas = data.lgas;
      }
    } catch {
      // Fall back to local starter LGAs
    }
  }

  if (reqId !== lgaRequestId) return;

  if (lgas.length === 0) {
    lgas = [...new Set(
      FALLBACK_UNITS.filter((u) => u.state.toLowerCase() === st.toLowerCase()).map((u) => u.lga),
    )];
  }

  lgaSelect.innerHTML =
    '<option value="ALL">All LGAs in State</option>' +
    lgas.map((l) => `<option value="${l}">${l}</option>`).join('');

  if (lgas.length > 0) {
    lgaSelect.value = lgas[0];
  }

  await loadPollingUnits();
}

function renderPollingUnitOptions() {
  const needle = (puSearchInput?.value || '').trim().toLowerCase();
  const filtered = needle
    ? currentUnits.filter((u) =>
        [u.puCode, u.name, u.ward, u.lga].some((v) =>
          String(v || '').toLowerCase().includes(needle),
        ),
      )
    : currentUnits;

  if (puCountEl) {
    puCountEl.textContent = needle
      ? `${filtered.length} / ${currentUnits.length} matching`
      : `${currentUnits.length} units`;
  }

  if (filtered.length === 0) {
    puSelect.innerHTML = `<option value="">${
      currentUnits.length === 0
        ? 'No polling units available for this selection'
        : 'No polling units match your search'
    }</option>`;
    return;
  }

  puSelect.innerHTML = filtered
    .map((u) => `<option value="${u.puCode}">${u.puCode} · ${u.name} (${u.ward ? `${u.ward}, ` : ''}${u.lga}, ${u.state})</option>`)
    .join('');
}

async function loadPollingUnits() {
  const reqId = ++puRequestId;
  const st = stateSelect.value;
  const lga = lgaSelect?.value || 'ALL';
  if (puSearchInput) puSearchInput.value = '';
  const params = new URLSearchParams();
  if (st && st !== 'ALL') params.set('state', st);
  if (lga && lga !== 'ALL') params.set('lga', lga);
  const q = params.toString() ? `?${params.toString()}` : '';

  puSelect.innerHTML = '<option value="">Loading polling units...</option>';
  if (puCountEl) puCountEl.textContent = '';

  let units = await getStaticPollingUnits(st, lga);
  if (reqId !== puRequestId) return;

  if (units.length === 0) {
    try {
      const res = await fetch(`/api/election/polling-units${q}`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.pollingUnits)) units = data.pollingUnits;
      }
    } catch {
      // Fall back to local starter units if offline
    }
  }

  if (reqId !== puRequestId) return;

  if (units.length === 0) {
    units = FALLBACK_UNITS.filter((u) => {
      const stateMatch = !st || st === 'ALL' || u.state.toLowerCase() === st.toLowerCase();
      const lgaMatch = !lga || lga === 'ALL' || u.lga.toLowerCase() === lga.toLowerCase();
      return stateMatch && lgaMatch;
    });
  }

  currentUnits = units;
  renderPollingUnitOptions();
}

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const tab = btn.dataset.tab;
    streamForm.classList.toggle('hidden', tab !== 'stream');
    socialForm.classList.toggle('hidden', tab !== 'social');
    clearStatus();
  });
});

stateSelect.addEventListener('change', loadLgas);
lgaSelect?.addEventListener('change', loadPollingUnits);
puSearchInput?.addEventListener('input', renderPollingUnitOptions);

function setSubmitting(form, isSubmitting, idleText) {
  const btn = form.querySelector('button[type="submit"]');
  if (!btn) return;
  btn.disabled = isSubmitting;
  btn.textContent = isSubmitting ? 'SUBMITTING...' : idleText;
}

streamForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!puSelect.value) {
    showStatus('Please select a valid polling unit first.', false);
    return;
  }
  setSubmitting(streamForm, true, 'SUBMIT STREAM SOURCE');
  try {
    const res = await fetch('/api/election/sources', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        puCode: puSelect.value,
        mode: document.getElementById('stream-mode').value,
        url: document.getElementById('stream-url').value,
        submittedBy: document.getElementById('stream-author').value || 'volunteer',
      }),
    });
    const text = await res.text();
    let data = {};
    try { data = JSON.parse(text); } catch {}
    if (res.ok && data.ok) {
      showStatus(`Saved as ${data.label} (${data.mode.toUpperCase()}) for PU ${data.puCode}.`);
      streamForm.reset();
    } else {
      showStatus(data?.error || `Submission failed (HTTP ${res.status}).`, false);
    }
  } catch {
    showStatus('Network error submitting stream source.', false);
  } finally {
    setSubmitting(streamForm, false, 'SUBMIT STREAM SOURCE');
  }
});

socialForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!puSelect.value) {
    showStatus('Please select a valid polling unit first.', false);
    return;
  }
  setSubmitting(socialForm, true, 'SUBMIT SOCIAL REPORT');
  try {
    const res = await fetch('/api/election/social', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        puCode: puSelect.value,
        platform: document.getElementById('social-platform').value,
        url: document.getElementById('social-url').value,
        author: document.getElementById('social-author').value || 'Volunteer',
        content: document.getElementById('social-content').value,
      }),
    });
    const text = await res.text();
    let data = {};
    try { data = JSON.parse(text); } catch {}
    if (res.ok && data.ok) {
      showStatus(`Social report saved for PU ${data.puCode}.`);
      socialForm.reset();
    } else {
      showStatus(data?.error || `Submission failed (HTTP ${res.status}).`, false);
    }
  } catch {
    showStatus('Network error submitting social post.', false);
  } finally {
    setSubmitting(socialForm, false, 'SUBMIT SOCIAL REPORT');
  }
});

/* --- Hero Image Slider --- */
function initSlider() {
  const slider = document.getElementById('hero-slider');
  if (!slider) return;

  const slides = Array.from(slider.querySelectorAll('.slide'));
  const dots = Array.from(slider.querySelectorAll('.slider-dot'));
  const prevBtn = document.getElementById('slider-prev');
  const nextBtn = document.getElementById('slider-next');
  const counterEl = document.getElementById('slider-counter');
  const captionTitle = document.getElementById('slider-caption-title');
  const captionDesc = document.getElementById('slider-caption-desc');

  const captions = [
    {
      title: 'Citizen-Powered Verification',
      desc: 'Verified polling unit feeds and ground observations streamed directly to the Eagle Eyes command globe.',
    },
    {
      title: 'Transparent Field Coverage',
      desc: 'Every local government area and ward mapped with live video archives and timestamped citizen reports.',
    },
    {
      title: 'Real-Time Situational Awareness',
      desc: 'Connect on-the-ground mobile streams, CCTV feeds, and social intelligence in under 30 seconds.',
    },
    {
      title: 'Independent Civic Oversight',
      desc: 'Empowering observers across all 36 states and FCT Abuja with open, verifiable election telemetry.',
    },
  ];

  let current = 0;
  let timer = null;
  const INTERVAL_MS = 5000;

  function goTo(index) {
    current = (index + slides.length) % slides.length;
    slides.forEach((s, i) => s.classList.toggle('active', i === current));
    dots.forEach((d, i) => {
      d.classList.toggle('active', i === current);
      d.setAttribute('aria-selected', i === current ? 'true' : 'false');
    });
    if (counterEl) {
      counterEl.textContent = `${String(current + 1).padStart(2, '0')} / ${String(slides.length).padStart(2, '0')}`;
    }
    if (captionTitle && captions[current]) {
      captionTitle.textContent = captions[current].title;
    }
    if (captionDesc && captions[current]) {
      captionDesc.textContent = captions[current].desc;
    }
  }

  function startAuto() {
    stopAuto();
    timer = window.setInterval(() => goTo(current + 1), INTERVAL_MS);
  }

  function stopAuto() {
    if (timer !== null) {
      window.clearInterval(timer);
      timer = null;
    }
  }

  prevBtn?.addEventListener('click', () => {
    goTo(current - 1);
    startAuto();
  });

  nextBtn?.addEventListener('click', () => {
    goTo(current + 1);
    startAuto();
  });

  dots.forEach((dot, idx) => {
    dot.addEventListener('click', () => {
      goTo(idx);
      startAuto();
    });
  });

  slider.addEventListener('mouseenter', stopAuto);
  slider.addEventListener('mouseleave', startAuto);

  goTo(0);
  startAuto();
}

initSlider();
loadLgas();
