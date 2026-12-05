// Gets a REAL photo for every product and links it in the database.
//
// Photos are saved in  frontend/public/products/<SKU>.jpg  (stored locally -> your demo never depends on a website).
//
// WAY 1 - automatic from Pexels (free, real photos, works in Pakistan on most networks):
//   1. Open https://www.pexels.com/api/ , sign up (free) and copy your API key
//   2. Put it in backend/.env :   PEXELS_API_KEY=your_key_here
//   3. cd backend && npm run images
//
// WAY 2 - fully offline, no website needed:
//   Save your own photo of each product in frontend/public/products/ named after its SKU,
//   e.g. DC-B01.jpg  (.jpg .jpeg .png .webp all work), then run  npm run images  - it links them.
//   (Run  npm run images -- --list  to see which SKU is which product.)
require('dotenv').config();
require('dns').setDefaultResultOrder('ipv4first');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const mongoose = require('mongoose');
const Product = require('./models/Product');

const OUT = path.join(__dirname, '..', 'frontend', 'public', 'products');
const KEY = (process.env.PEXELS_API_KEY || '').trim();
const EXTS = ['.jpg', '.jpeg', '.png', '.webp'];

// sku -> [product name, Pexels search phrase]
const ITEMS = {
  'DC-B01': ['ESP32 Starter Kit', 'esp32 microcontroller board'],
  'DC-B02': ['Mini Game Console', 'handheld game console'],
  'DC-B03': ['Radio Pair', 'walkie talkie radio'],
  'DC-B04': ['LED Strip Kit', 'rgb led strip lights'],
  'DC-B05': ['Mini Robot Car', 'robot car toy'],
  'DC-S01': ['Air Monitor', 'air quality monitor'],
  'DC-S02': ['Mini Oscilloscope', 'oscilloscope'],
  'DC-S03': ['Room Sensor Pack', 'arduino sensor module'],
  'DC-S04': ['Plant Probe', 'soil moisture meter'],
  'DC-S05': ['Heat Camera', 'thermal imaging camera'],
  'DC-D01': ['Dot Clock', 'led digital clock'],
  'DC-D02': ['Fume Fan', 'soldering workstation'],
  'DC-D03': ['Helping Hands', 'soldering iron electronics'],
  'DC-D04': ['Mini Printer', 'thermal receipt printer'],
  'DC-D05': ['E-Ink Frame', 'e-ink display'],
  'DC-A01': ['Pocket Synth', 'synthesizer'],
  'DC-A02': ['Switch Tester', 'mechanical keyboard switches'],
  'DC-A03': ['USB Mic', 'usb microphone'],
  'DC-C01': ['Tool Roll', 'tool roll bag'],
  'DC-C02': ['Cable Case', 'cable organizer'],
};

if (process.argv.includes('--list')) {
  Object.entries(ITEMS).forEach(([sku, [name]]) => console.log(`${sku}.jpg  ->  ${name}`));
  process.exit(0);
}

// HTTPS GET with Node's fetch, then the system curl as a fallback (some networks only allow one of them)
const get = async (url, headers = {}) => {
  try {
    const res = await fetch(url, { headers });
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { http: res.status });
    return Buffer.from(await res.arrayBuffer());
  } catch (e) {
    if (e.http) throw e;
    const why = (e.cause && (e.cause.code || e.cause.message)) || e.message;
    try {
      const args = ['-sSfL', '--max-time', '60'];
      Object.entries(headers).forEach(([k, v]) => args.push('-H', `${k}: ${v}`));
      return execFileSync('curl', [...args, url], { maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      throw new Error(`cannot connect (${why})`);
    }
  }
};

const localFile = (sku) => EXTS.map((x) => sku + x).find((f) => fs.existsSync(path.join(OUT, f)));

const fromPexels = async (sku, query) => {
  const url = `https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&per_page=5&orientation=square`;
  const data = JSON.parse((await get(url, { Authorization: KEY })).toString('utf8'));
  const photo = (data.photos || [])[0];
  if (!photo) return null;
  fs.writeFileSync(path.join(OUT, `${sku}.jpg`), await get(photo.src.large));
  return { photographer: photo.photographer, page: photo.url };
};

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const credFile = path.join(OUT, 'credits.json');
  const credits = fs.existsSync(credFile) ? JSON.parse(fs.readFileSync(credFile, 'utf8')) : {};

  let db = false;
  try {
    await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 4000 });
    db = true;
  } catch {
    console.log('(database not reachable - start MongoDB and run this again to link the photos)');
  }

  let ok = 0;
  let net = 0;
  for (const [sku, [name, query]] of Object.entries(ITEMS)) {
    let file = localFile(sku);
    try {
      if (!file && KEY) {
        const c = await fromPexels(sku, query);
        if (c) {
          file = `${sku}.jpg`;
          credits[sku] = { source: 'Pexels', ...c };
          net++;
        }
        await new Promise((r) => setTimeout(r, 300));
      }
      if (!file) {
        console.log(`- ${sku}  ${name}: no photo yet`);
        continue;
      }
      if (db) await Product.updateOne({ sku }, { image: `/products/${file}` });
      console.log(`✓ ${sku}  ${name}  ->  ${file}`);
      ok++;
    } catch (e) {
      console.log(`✗ ${sku}  ${name}: ${e.message}`);
    }
  }

  fs.writeFileSync(credFile, JSON.stringify(credits, null, 2));
  console.log(`\n${ok}/${Object.keys(ITEMS).length} products now have a real photo (${net} downloaded this run).`);
  if (!KEY) console.log('No PEXELS_API_KEY in backend/.env, so only photos you saved by hand were linked (see the top of this file).');
  if (ok < Object.keys(ITEMS).length) console.log('Missing ones: add them by hand (name the file <SKU>.jpg) or in Admin > Products > Edit > Upload image.');
  if (db) await mongoose.disconnect();
})();
