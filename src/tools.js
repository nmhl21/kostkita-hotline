/**
 * Local tools the voice agent can call. These are the "does real work"
 * part of the hotline: every tool reads or mutates the KostKita data in
 * src/knowledge.js, never the LLM's imagination.
 *
 * Booking semantics mirror the KostKita website
 * (~/workspace/open-agentic-web/app.js, store.bookViewing):
 *   - a booking needs an available room, a visitor name and a date;
 *   - a full room cannot be booked — suggest the closest available
 *     alternative instead;
 *   - every confirmed booking gets a reference KK-0001, KK-0002, ...
 *     incrementing in call order.
 *
 * Bookings live in memory for the server process and are also appended
 * to bookings.jsonl (one JSON object per line) so the demo has a durable
 * record. This is demo data for the hackathon, not a production ledger.
 */
'use strict';

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOMS, LAUNDRY, money } from './knowledge.js';

const LOG_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bookings.jsonl');

// In-memory booking store (fresh on every server start, like a new day).
const bookings = [];
let counter = 0;

function logBooking(booking) {
  try {
    fs.appendFileSync(LOG_FILE, JSON.stringify(booking) + '\n');
  } catch (err) {
    console.warn('[tools] could not append to bookings.jsonl:', err.message);
  }
}

function findRoom(roomIdOrName) {
  const q = String(roomIdOrName || '').trim().toLowerCase();
  if (!q) return null;
  return ROOMS.find((r) => r.id === q)
    || ROOMS.find((r) => r.name.toLowerCase() === q)
    || ROOMS.find((r) => r.name.toLowerCase().includes(q))
    || null;
}

export function getRooms({ type, maxPrice, facility, onlyAvailable = true } = {}) {
  let list = [...ROOMS];
  if (onlyAvailable) list = list.filter((r) => r.available);
  if (type) {
    const t = String(type).toLowerCase();
    list = list.filter((r) => r.type.toLowerCase() === t);
  }
  if (maxPrice != null && Number.isFinite(Number(maxPrice))) {
    list = list.filter((r) => r.price <= Number(maxPrice));
  }
  if (facility) {
    const f = String(facility).toLowerCase();
    list = list.filter((r) => r.facilities.some((x) => x.toLowerCase().includes(f)));
  }
  if (list.length === 0) {
    return 'Tidak ada kamar yang cocok dengan kriteria itu. Kamar yang tersedia saat ini: '
      + ROOMS.filter((r) => r.available).map((r) => `${r.name} (${r.type}, ${money(r.price)}/bulan)`).join('; ') + '.';
  }
  return list.map((r) =>
    `${r.name} (${r.type}, ${r.size}, ${r.distance}): ${money(r.price)} per bulan. ` +
    `Fasilitas: ${r.facilities.join(', ')}. Status: ${r.available ? 'Tersedia' : 'Penuh'}.`
  ).join('\n');
}

export function bookViewing({ room, visitorName, date }) {
  const found = findRoom(room);
  if (!found) {
    return { ok: false, error: `Kamar "${room}" tidak ditemukan. Kamar yang ada: ${ROOMS.map((r) => r.name).join(', ')}.` };
  }
  if (!found.available) {
    const alt = ROOMS.find((r) => r.available && r.type === found.type)
      || ROOMS.find((r) => r.available);
    return {
      ok: false,
      error: `${found.name} sedang penuh dan tidak bisa dibooking.` +
        (alt ? ` Alternatif terdekat: ${alt.name} (${alt.type}, ${money(alt.price)} per bulan, ${alt.distance}).` : ''),
    };
  }
  if (!visitorName || !String(visitorName).trim()) {
    return { ok: false, error: 'Nama pengunjung masih kosong. Tanyakan nama penelepon sebelum booking.' };
  }
  if (!date || !String(date).trim()) {
    return { ok: false, error: 'Tanggal lihat kamar masih kosong. Tanyakan tanggalnya sebelum booking.' };
  }
  counter += 1;
  const ref = `KK-${String(counter).padStart(4, '0')}`;
  const booking = {
    ref,
    room_id: found.id,
    room: found.name,
    visitor_name: String(visitorName).trim(),
    date: String(date).trim(),
    status: 'confirmed',
    created_at: new Date().toISOString(),
  };
  bookings.push(booking);
  logBooking(booking);
  return {
    ok: true,
    ref,
    room: found.name,
    visitor_name: booking.visitor_name,
    date: booking.date,
    message: `Booking lihat ${found.name} pada ${booking.date} berhasil. Referensi: ${ref}. Tunjukkan referensi ini saat datang.`,
  };
}

export function cancelBooking({ ref }) {
  const b = bookings.find((x) => x.ref === String(ref || '').trim().toUpperCase());
  if (!b) return { ok: false, error: `Booking "${ref}" tidak ditemukan di hotline ini.` };
  if (b.status === 'cancelled') return { ok: false, error: `Booking "${ref}" sudah dibatalkan.` };
  b.status = 'cancelled';
  logBooking({ ...b, event: 'cancelled', cancelled_at: new Date().toISOString() });
  return { ok: true, ref: b.ref, message: `Booking ${b.ref} (${b.room}, ${b.date}) dibatalkan.` };
}

export function getLaundryPrices() {
  return LAUNDRY.prices.map((p) => `${p.service}: ${money(p.pricePerKg)} per kg`).join('; ')
    + `. ${LAUNDRY.pickup} ${LAUNDRY.hours}`;
}

export function listBookings() {
  return [...bookings];
}

/** OpenAI-style function schemas for Gemini (OpenAI-compatible endpoint). */
export const TOOL_SCHEMAS = [
  {
    type: 'function',
    function: {
      name: 'get_rooms',
      description: 'Cari kamar kost berdasarkan tipe (Putri/Putra/Campur), harga maksimum per bulan, atau fasilitas. Pakai ini untuk semua pertanyaan soal kamar, harga, dan ketersediaan.',
      parameters: {
        type: 'object',
        properties: {
          type: { type: 'string', description: 'Tipe kost: Putri, Putra, atau Campur. Kosongkan bila tidak disebut.' },
          maxPrice: { type: 'number', description: 'Harga maksimum per bulan dalam Rupiah, contoh 900000.' },
          facility: { type: 'string', description: 'Fasilitas yang dicari, contoh AC, WiFi, atau Kamar mandi dalam.' },
          onlyAvailable: { type: 'boolean', description: 'Bila true (default), hanya kamar yang tersedia.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'book_viewing',
      description: 'Booking jadwal lihat kamar. Hanya panggil setelah nama pengunjung, nama kamar, dan tanggal semuanya jelas dan sudah dikonfirmasi penelepon.',
      parameters: {
        type: 'object',
        properties: {
          room: { type: 'string', description: 'Nama atau id kamar, contoh Kost Melati.' },
          visitorName: { type: 'string', description: 'Nama penelepon yang akan datang melihat kamar.' },
          date: { type: 'string', description: 'Tanggal lihat kamar, contoh Sabtu 17 Januari atau 2027-01-17.' },
        },
        required: ['room', 'visitorName', 'date'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'cancel_booking',
      description: 'Batalkan booking lihat kamar berdasarkan nomor referensi KK-XXXX.',
      parameters: {
        type: 'object',
        properties: {
          ref: { type: 'string', description: 'Nomor referensi booking, contoh KK-0001.' },
        },
        required: ['ref'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_laundry_prices',
      description: 'Harga laundry partner KostKita per kg dan info antar-jemput serta jam buka.',
      parameters: { type: 'object', properties: {} },
    },
  },
];

export async function runTool(name, args) {
  const a = args && typeof args === 'object' ? args : {};
  switch (name) {
    case 'get_rooms': return getRooms(a);
    case 'book_viewing': return bookViewing(a);
    case 'cancel_booking': return cancelBooking(a);
    case 'get_laundry_prices': return getLaundryPrices();
    default: return `Tool "${name}" tidak dikenal.`;
  }
}
