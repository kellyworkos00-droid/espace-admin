/**
 * Matatu stages (20 Dec 2026): the console's checks before a stage is saved.
 * Pure, so it is tested. The database checks the same bounds (matatu_stages).
 */

export type StageInput = { name: string; lat: number; lng: number };

/** Kenya, a little generous. The table's check constraint uses the same box. */
export const KENYA_BOX = { minLat: -5.5, maxLat: 5.5, minLng: 33.5, maxLng: 42.5 } as const;

const num = (value: string) => {
  const n = Number(value.trim().replace(',', '.'));
  return value.trim() && Number.isFinite(n) ? n : null;
};

/** "-1.2195, 36.8869", or a Google Maps link with @lat,lng / q=lat,lng / !3d..!4d.. in it. */
export function parseCoordinates(text: string): { lat: number; lng: number } | null {
  const raw = text.trim();
  if (!raw) return null;
  const patterns = [/@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/, /[?&](?:q|query|ll)=(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/, /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/, /^(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)$/];
  for (const re of patterns) {
    const m = raw.match(re);
    if (m) return { lat: Number(m[1]), lng: Number(m[2]) };
  }
  return null;
}

export function inKenya(lat: number, lng: number) {
  return lat >= KENYA_BOX.minLat && lat <= KENYA_BOX.maxLat && lng >= KENYA_BOX.minLng && lng <= KENYA_BOX.maxLng;
}

/** Name plus either lat/lng fields or one pasted point/link. */
export function readStage(form: { name: string; lat: string; lng: string; point: string }): { ok: true; value: StageInput } | { ok: false; error: string } {
  const name = form.name.trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 80) return { ok: false, error: 'Give the stage a name (2 to 80 letters).' };
  const pasted = parseCoordinates(form.point);
  const lat = pasted?.lat ?? num(form.lat);
  const lng = pasted?.lng ?? num(form.lng);
  if (lat == null || lng == null) return { ok: false, error: 'Add the stage position: latitude and longitude, or paste a Google Maps link.' };
  if (!inKenya(lat, lng)) return { ok: false, error: 'That point is not in Kenya. Check latitude (about -1.2 for Nairobi) and longitude (about 36.8).' };
  return { ok: true, value: { name, lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 } };
}

export const googleMapsLink = (lat: number, lng: number) => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
