/**
 * KostKita knowledge base — room list + laundry price list.
 *
 * COPIED (not invented) from the KostKita Open Agentic Web entry, the
 * source of truth for this hotline:
 *   - rooms:  ~/workspace/open-agentic-web/app.js  (ROOMS, 6 rooms)
 *   - laundry prices: ~/workspace/open-agentic-web/peer-laundry/laundry.network.json
 *     ("PRICE LIST (IDR per kg, the only source of truth)")
 *
 * The voice agent must answer ONLY from this data. If a caller asks about
 * a room, price, facility or laundry item that is not listed here, the
 * agent says so instead of guessing. Keep this file in sync with the
 * KostKita site whenever the site data changes.
 */
'use strict';

export const ROOMS = [
  { id: 'melati', name: 'Kost Melati', type: 'Putri', price: 850000, size: '3x4 m', facilities: ['WiFi', 'Kamar mandi dalam', 'Dapur bersama', 'CCTV'], available: true, distance: '5 mnt ke UNHAS' },
  { id: 'flamboyan', name: 'Kost Flamboyan', type: 'Putra', price: 650000, size: '3x3 m', facilities: ['WiFi', 'Parkir motor'], available: true, distance: '10 mnt ke UNM' },
  { id: 'anggrek', name: 'Kost Anggrek', type: 'Campur', price: 1200000, size: '4x4 m', facilities: ['AC', 'WiFi', 'Kamar mandi dalam', 'Laundry'], available: true, distance: '3 mnt ke UIN' },
  { id: 'kenanga', name: 'Kost Kenanga', type: 'Putri', price: 750000, size: '3x3.5 m', facilities: ['WiFi', 'CCTV'], available: false, distance: '8 mnt ke UNHAS' },
  { id: 'cempaka', name: 'Kost Cempaka', type: 'Putra', price: 550000, size: '3x3 m', facilities: ['Parkir luas'], available: true, distance: '15 mnt ke Politeknik' },
  { id: 'dahlia', name: 'Kost Dahlia', type: 'Campur', price: 950000, size: '3.5x4 m', facilities: ['AC', 'WiFi', 'Dapur bersama'], available: true, distance: '7 mnt ke UNM' },
];

export const LAUNDRY = {
  brand: 'KostKita Laundry Partner',
  // IDR per kg — the only source of truth (see header comment).
  prices: [
    { service: 'Cuci kering', pricePerKg: 7000 },
    { service: 'Cuci + setrika', pricePerKg: 10000 },
    { service: 'Express 6 jam', pricePerKg: 15000 },
    { service: 'Setrika saja', pricePerKg: 5000 },
  ],
  pickup: 'Antar-jemput gratis dalam radius 2 km, Rp 5000 di luar itu.',
  hours: 'Buka 07:00-21:00 WITA setiap hari.',
};

export function money(n) {
  return `Rp ${n.toLocaleString('id-ID')}`;
}

/** One compact, voice-friendly rendering of the whole knowledge base. */
export function knowledgeText() {
  const rooms = ROOMS.map((r) =>
    `- ${r.name} (${r.type}, ${r.size}, ${r.distance}): ${money(r.price)} per bulan. ` +
    `Fasilitas: ${r.facilities.join(', ')}. Status: ${r.available ? 'Tersedia' : 'Penuh'}.`
  ).join('\n');
  const laundry = LAUNDRY.prices.map((p) => `- ${p.service}: ${money(p.pricePerKg)} per kg`).join('\n');
  return [
    'DAFTAR KOST (harga per bulan, IDR):',
    rooms,
    '',
    'LAUNDRY PARTNER (harga per kg, IDR):',
    laundry,
    `- ${LAUNDRY.pickup}`,
    `- ${LAUNDRY.hours}`,
  ].join('\n');
}
