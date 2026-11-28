export const LOCALITIES = [
  'Rohini', 'Dwarka', 'Saket', 'Karol Bagh', 'Lajpat Nagar', 'Janakpuri',
  'Pitampura', 'Mayur Vihar', 'Connaught Place', 'Vasant Kunj', 'Laxmi Nagar', 'Shahdara',
];

export const CATEGORIES = [
  'Damaged roads and potholes',
  'Garbage dumping and poor sanitation',
  'Waterlogging and drainage problems',
  'Overflowing sewers and blocked drains',
  'Broken or uncovered manholes',
  'Illegal construction and encroachment',
];

export const AUTHORITIES = [
  'Municipal Corporation of Delhi (MCD)',
  'New Delhi Municipal Council (NDMC)',
  'Public Works Department (PWD)',
  'Delhi Jal Board',
  'Delhi Development Authority (DDA)',
  'Delhi Cantonment Board',
  'Electricity distribution company',
  'Delhi Traffic Police',
];

export const OPEN_STATUSES = ['reported', 'accepted', 'in_progress', 'reopened', 'rejected'];
export const REVIEW_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Timer 1: registration -> resolution submission. */
export const RESOLUTION_WINDOW_MS = 72 * 60 * 60 * 1000;
/** Hours-remaining marks at which authorities are warned about a running timer. */
export const WARNING_HOURS = [2, 4, 8, 10];

// Approximate centres (same values as the client); used to list localities inside a demarcated area.
export const LOCALITY_CENTERS = {
  Rohini: { lat: 28.7366, lng: 77.1130 },
  Dwarka: { lat: 28.5921, lng: 77.0460 },
  Saket: { lat: 28.5245, lng: 77.2066 },
  'Karol Bagh': { lat: 28.6519, lng: 77.1909 },
  'Lajpat Nagar': { lat: 28.5677, lng: 77.2432 },
  Janakpuri: { lat: 28.6219, lng: 77.0878 },
  Pitampura: { lat: 28.6990, lng: 77.1384 },
  'Mayur Vihar': { lat: 28.6080, lng: 77.2950 },
  'Connaught Place': { lat: 28.6315, lng: 77.2167 },
  'Vasant Kunj': { lat: 28.5293, lng: 77.1521 },
  'Laxmi Nagar': { lat: 28.6304, lng: 77.2773 },
  Shahdara: { lat: 28.6735, lng: 77.2893 },
};
