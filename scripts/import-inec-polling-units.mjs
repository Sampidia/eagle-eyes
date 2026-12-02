#!/usr/bin/env node
/**
 * Import & geocode INEC Polling Units JSON/CSV into Cloudflare D1 SQL.
 *
 * Usage:
 *   node scripts/import-inec-polling-units.mjs --input polling-units.json --out workers/migrations/seed_polling_units.sql
 *   # Optional: --geocode --google-key $GOOGLE_MAPS_SERVER_API_KEY
 *   # Then load into D1:
 *   cd workers && npx wrangler d1 execute eagle-eyes-election --remote --file=migrations/seed_polling_units.sql
 */

import fs from 'node:fs';

const args = process.argv.slice(2);
const arg = (flag, fallback = null) => {
  const idx = args.indexOf(flag);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
};

const inputPath = arg('--input');
const outPath = arg('--out', 'workers/migrations/seed_polling_units.sql');
const doGeocode = args.includes('--geocode');
const googleKey = arg('--google-key', process.env.GOOGLE_MAPS_SERVER_API_KEY || '');

if (!inputPath) {
  console.error('Usage: node scripts/import-inec-polling-units.mjs --input <file.json> [--out <seed.sql>] [--geocode] [--google-key <KEY>]');
  process.exit(1);
}

const raw = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
const rows = Array.isArray(raw) ? raw : raw.pollingUnits || raw.data || [];

const sqlEscape = (val) => `'${String(val ?? '').replace(/'/g, "''")}'`;

async function geocodeAddress(query) {
  if (googleKey) {
    const u = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(query)}&key=${encodeURIComponent(googleKey)}`;
    const res = await fetch(u);
    const data = await res.json();
    const loc = data?.results?.[0]?.geometry?.location;
    if (loc) return { lat: loc.lat, lon: loc.lng, precision: 'google-geocode' };
  } else {
    const u = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`;
    const res = await fetch(u, { headers: { 'User-Agent': 'EagleEyesElectionImporter/1.0' } });
    const data = await res.json();
    if (data?.[0]) return { lat: Number(data[0].lat), lon: Number(data[0].lon), precision: 'osm-geocode' };
  }
  return null;
}

const statements = [];
for (const row of rows) {
  const puCode = row.puCode || row.pu_code || row.code || '';
  const name = row.name || row.pu_name || '';
  const state = row.state || row.state_name || '';
  const lga = row.lga || row.lga_name || '';
  const ward = row.ward || row.ward_name || '';
  const registeredVoters = Number(row.registeredVoters ?? row.registered_voters ?? 0);
  let lat = Number(row.lat ?? row.latitude);
  let lon = Number(row.lon ?? row.longitude);
  let precision = row.precision || 'inec';

  if ((!Number.isFinite(lat) || !Number.isFinite(lon)) && doGeocode) {
    const geo = await geocodeAddress(`${name}, ${ward}, ${lga}, ${state}, Nigeria`).catch(() => null);
    if (geo) {
      lat = geo.lat;
      lon = geo.lon;
      precision = geo.precision;
    }
  }
  if (!puCode || !name || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;

  statements.push(
    `INSERT OR REPLACE INTO polling_units (pu_code, name, location_desc, state, lga, ward, registered_voters, lat, lon, precision, as_of) VALUES (${sqlEscape(puCode)}, ${sqlEscape(name)}, ${sqlEscape(row.locationDesc || row.location || '')}, ${sqlEscape(state)}, ${sqlEscape(lga)}, ${sqlEscape(ward)}, ${registeredVoters}, ${lat}, ${lon}, ${sqlEscape(precision)}, '2026-12-02');`,
  );
}

fs.writeFileSync(outPath, `${statements.join('\n')}\n`, 'utf8');
console.log(`Wrote ${statements.length} polling unit INSERT statements to ${outPath}`);

