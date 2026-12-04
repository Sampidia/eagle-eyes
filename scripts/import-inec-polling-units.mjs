#!/usr/bin/env node
/**
 * Migrate polling_units_completed.csv (RFC-4180) or JSON into chunked Cloudflare D1 SQL files.
 *
 * Usage:
 *   node scripts/import-inec-polling-units.mjs --input polling_units_completed.csv --out-dir workers/migrations/seed_chunks
 *   # Then apply schema & seed chunks to D1:
 *   cd workers && NODE_OPTIONS="--dns-result-order=ipv4first" npx wrangler d1 migrations apply eagle-eyes-election --remote
 *   cd workers && bash scripts/seed-d1.sh
 */

import fs from 'node:fs';
import path from 'node:path';

const STATE_ID_TO_NAME = {
  1: 'Abia', 2: 'Adamawa', 3: 'Akwa Ibom', 4: 'Anambra', 5: 'Bauchi',
  6: 'Bayelsa', 7: 'Benue', 8: 'Borno', 9: 'Cross River', 10: 'Delta',
  11: 'Ebonyi', 12: 'Edo', 13: 'Ekiti', 14: 'Enugu', 15: 'FCT Abuja',
  16: 'Gombe', 17: 'Imo', 18: 'Jigawa', 19: 'Kaduna', 20: 'Kano',
  21: 'Katsina', 22: 'Kebbi', 23: 'Kogi', 24: 'Kwara', 25: 'Lagos',
  26: 'Nasarawa', 27: 'Niger', 28: 'Ogun', 29: 'Ondo', 30: 'Osun',
  31: 'Oyo', 32: 'Plateau', 33: 'Rivers', 34: 'Sokoto', 35: 'Taraba',
  36: 'Yobe', 37: 'Zamfara',
};

const args = process.argv.slice(2);
const arg = (flag, fallback = null) => {
  const idx = args.indexOf(flag);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
};

const inputPath = arg('--input', 'polling_units_completed.csv');
const outDir = arg('--out-dir', 'workers/migrations/seed_chunks');
const rowsPerFile = Number(arg('--chunk-size', '2000'));
const rowsPerInsert = 250;

if (!fs.existsSync(inputPath)) {
  console.error(`Input file not found: ${inputPath}`);
  process.exit(1);
}

/** RFC-4180 CSV parser supporting quoted commas and embedded newlines. */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function splitPrefix(raw) {
  const s = String(raw || '').trim();
  const m = s.match(/^(\d+)\s*-\s*(.+)$/);
  if (m) return { num: m[1].padStart(2, '0'), name: m[2].trim() };
  return { num: '00', name: s };
}

const sqlEscape = (val) => `'${String(val ?? '').replace(/'/g, "''")}'`;

const rawText = fs.readFileSync(inputPath, 'utf8');
const parsed = parseCsv(rawText);
const header = parsed[0].map((h) => h.trim());
const idx = Object.fromEntries(header.map((h, i) => [h, i]));

const records = [];
for (let i = 1; i < parsed.length; i++) {
  const r = parsed[i];
  const stateId = Number(r[idx.state_id]);
  const stateName = STATE_ID_TO_NAME[stateId];
  const lat = Number(r[idx.lat]);
  const lng = Number(r[idx.lng]);
  if (!stateName || !Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
    continue;
  }

  const lgaInfo = splitPrefix(r[idx.lga]);
  const wardInfo = splitPrefix(r[idx.ward]);
  const puNum = String(r[idx.pu_code] || '').trim().padStart(3, '0');
  const puId = Number(r[idx.pu_id]) || 0;
  const lgaId = Number(r[idx.lga_id]) || 0;
  const wardId = Number(r[idx.ward_id]) || 0;
  const puCode = `${String(stateId).padStart(2, '0')}/${lgaInfo.num}/${wardInfo.num}/${puNum}`;
  const name = String(r[idx.pu_name] || '').replace(/\s+/g, ' ').trim();
  const precision = String(r[idx.coord_source] || 'original').trim();

  if (!name) continue;
  records.push({
    puCode,
    name,
    locationDesc: String(r[idx.location_header] || '').trim(),
    state: stateName,
    lga: lgaInfo.name,
    ward: wardInfo.name,
    lat,
    lon: lng,
    precision,
    puId,
    lgaId,
    wardId,
  });
}

fs.mkdirSync(outDir, { recursive: true });
for (const existing of fs.readdirSync(outDir)) {
  if (existing.endsWith('.sql')) fs.unlinkSync(path.join(outDir, existing));
}

let chunkNum = 1;
for (let i = 0; i < records.length; i += rowsPerFile) {
  const fileSlice = records.slice(i, i + rowsPerFile);
  const stmts = [];
  for (let j = 0; j < fileSlice.length; j += rowsPerInsert) {
    const batch = fileSlice.slice(j, j + rowsPerInsert);
    const values = batch
      .map(
        (u) =>
          `(${sqlEscape(u.puCode)}, ${sqlEscape(u.name)}, ${sqlEscape(u.locationDesc)}, ${sqlEscape(u.state)}, ${sqlEscape(u.lga)}, ${sqlEscape(u.ward)}, 0, ${u.lat}, ${u.lon}, ${sqlEscape(u.precision)}, '2026-12-02', ${u.puId}, ${u.lgaId}, ${u.wardId})`,
      )
      .join(',\n');
    stmts.push(
      `INSERT OR REPLACE INTO polling_units (pu_code, name, location_desc, state, lga, ward, registered_voters, lat, lon, precision, as_of, pu_id, lga_id, ward_id) VALUES\n${values};`,
    );
  }
  const fileName = `chunk_${String(chunkNum).padStart(3, '0')}.sql`;
  fs.writeFileSync(path.join(outDir, fileName), `${stmts.join('\n')}\n`, 'utf8');
  chunkNum++;
}

console.log(`Parsed ${records.length} polling units into ${chunkNum - 1} SQL chunk files in ${outDir}`);
