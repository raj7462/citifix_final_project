/** An authority's permitted area: its demarcated polygon, otherwise its primary locality. */
import { LOCALITY_CENTERS } from '../constants.js';

export const insidePolygon = (point, polygon) => {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if (a.lat > point.lat !== b.lat > point.lat &&
        point.lng < ((b.lng - a.lng) * (point.lat - a.lat)) / (b.lat - a.lat) + a.lng) {
      inside = !inside;
    }
  }
  return inside;
};

const norm = (s) => String(s || '').trim().toLowerCase();
const polygonOf = (user) => (user.serviceArea?.length >= 3 ? user.serviceArea : null);

/** Locality names an authority may broadcast to (and that match complaints without coordinates). */
export const permittedLocalities = (user) => {
  const names = [String(user.primaryLocality || '').trim()].filter(Boolean);
  const polygon = polygonOf(user);
  if (polygon) {
    for (const [name, centre] of Object.entries(LOCALITY_CENTERS)) {
      if (insidePolygon(centre, polygon) && !names.some((n) => norm(n) === norm(name))) names.push(name);
    }
  }
  return names;
};

/** Returns the stored spelling of a permitted locality, or '' when it is outside the area. */
export const matchPermittedLocality = (user, value) =>
  permittedLocalities(user).find((n) => norm(n) === norm(value)) || '';

export const inArea = (user, complaint) => {
  const polygon = polygonOf(user);
  const { lat, lng } = complaint.coordinates || {};
  if (polygon && Number.isFinite(lat) && Number.isFinite(lng)) return insidePolygon({ lat, lng }, polygon);
  return Boolean(matchPermittedLocality(user, complaint.locality));
};
