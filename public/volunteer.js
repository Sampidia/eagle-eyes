const stateSelect = document.getElementById('state-select');
const lgaSelect = document.getElementById('lga-select');
const puSelect = document.getElementById('pu-select');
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

stateSelect.innerHTML = STATES
  .map((s) => `<option value="${s}">${s === 'ALL' ? 'All States' : s}</option>`)
  .join('');
stateSelect.value = 'Ondo';

function showStatus(msg, ok = true) {
  statusBox.textContent = msg;
  statusBox.className = `status ${ok ? 'ok' : 'err'}`;
}

async function loadLgas() {
  const st = stateSelect.value;
  if (!st || st === 'ALL') {
    lgaSelect.innerHTML = '<option value="ALL">All LGAs</option>';
    await loadLgas();
    return;
  }
  let lgas = [];
  try {
    const res = await fetch(`/api/election/lgas?state=${encodeURIComponent(st)}`);
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data?.lgas)) lgas = data.lgas;
    }
  } catch {
    // Fall back to local starter LGAs
  }
  if (lgas.length === 0) {
    lgas = [...new Set(
      FALLBACK_UNITS.filter((u) => u.state.toLowerCase() === st.toLowerCase()).map((u) => u.lga),
    )];
  }
  lgaSelect.innerHTML =
    '<option value="ALL">All LGAs in State</option>' +
    lgas.map((l) => `<option value="${l}">${l}</option>`).join('');
  if (lgas.length > 0) lgaSelect.value = lgas[0];
  await loadLgas();
}

async function loadPollingUnits() {
  const st = stateSelect.value;
  const lga = lgaSelect?.value || 'ALL';
  const params = new URLSearchParams();
  if (st && st !== 'ALL') params.set('state', st);
  if (lga && lga !== 'ALL') params.set('lga', lga);
  const q = params.toString() ? `?${params.toString()}` : '';
  let units = [];
  try {
    const res = await fetch(`/api/election/polling-units${q}`);
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data?.pollingUnits)) units = data.pollingUnits;
    }
  } catch {
    // Fall back to local starter units if offline
  }
  if (units.length === 0) {
    units = st && st !== 'ALL'
      ? FALLBACK_UNITS.filter((u) => u.state.toLowerCase() === st.toLowerCase())
      : FALLBACK_UNITS;
  }
  puSelect.innerHTML = units
    .map((u) => `<option value="${u.puCode}">${u.puCode} · ${u.name} (${u.ward ? `${u.ward}, ` : ''}${u.lga}, ${u.state})</option>`)
    .join('');
}

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const tab = btn.dataset.tab;
    streamForm.classList.toggle('hidden', tab !== 'stream');
    socialForm.classList.toggle('hidden', tab !== 'social');
  });
});

stateSelect.addEventListener('change', loadLgas);
lgaSelect?.addEventListener('change', loadPollingUnits);

streamForm.addEventListener('submit', async (e) => {
  e.preventDefault();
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
  }
});

socialForm.addEventListener('submit', async (e) => {
  e.preventDefault();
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
  }
});

loadLgas();

