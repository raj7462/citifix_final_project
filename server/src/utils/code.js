export const complaintCode = (c) => {
  const loc = String(c.locality || 'CF').replace(/[^a-zA-Z0-9]/g, '').slice(0, 3).toUpperCase();
  const d = new Date(c.createdAt || Date.now());
  const ym = `${String(d.getFullYear()).slice(-2)}${String(d.getMonth() + 1).padStart(2, '0')}`;
  return `CMP-${loc}-${ym}-${String(c._id || '0000').slice(-4).toUpperCase()}`;
};
