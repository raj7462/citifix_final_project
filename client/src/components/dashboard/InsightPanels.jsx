import React from 'react';

export function TopResolvers({ resolvers, userId }) {
  return (
    <section className="box pad">
      <h3 style={{ marginBottom: '12px' }}>Top resolvers this month</h3>
      {resolvers.length === 0 ? (
        <p className="hint">No verified community resolutions yet.</p>
      ) : (
        resolvers.map((r, i) => (
          <div className="catrow" key={r._id}>
            <span>
              #{i + 1} {r.name} {r._id === userId && <span className="badge b-ok">You</span>}
            </span>
            <span className="hint">{r.rating ? `★ ${r.rating.toFixed(1)} (${r.ratings})` : 'No ratings yet'}</span>
            <strong title={`${r.resolved} all time`}>{r.thisMonth}</strong>
          </div>
        ))
      )}
    </section>
  );
}

export function RatingBreakdown({ complaints }) {
  const stars = complaints.map((c) => c.rating?.stars).filter(Boolean);
  const average = stars.length ? stars.reduce((a, b) => a + b, 0) / stars.length : 0;
  return (
    <section className="box pad">
      <h2>Rating breakdown</h2>
      <p className="hint" style={{ marginBottom: '12px' }}>
        {stars.length ? `Average ★ ${average.toFixed(1)} from ${stars.length} rating(s)` : 'No ratings yet'}
      </p>
      {[5, 4, 3, 2, 1].map((n) => {
        const count = stars.filter((s) => s === n).length;
        return (
          <div className="catrow" key={n}>
            <span>{n} ★</span>
            <span className="bar">
              <i style={{ width: `${stars.length ? (count / stars.length) * 100 : 0}%` }} />
            </span>
            <strong>{count}</strong>
          </div>
        );
      })}
    </section>
  );
}

export function PasswordForm({ onChange, onToast }) {
  const submit = async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const { current, next } = Object.fromEntries(new FormData(form));
    try {
      const res = await onChange(current, next);
      form.reset();
      onToast(res.message);
    } catch (err) {
      onToast(err.response?.data?.message || 'Could not change the password.');
    }
  };
  return (
    <form onSubmit={submit} className="pw-form">
      <strong>Change password</strong>
      <input name="current" type="password" autoComplete="current-password" placeholder="Current password" aria-label="Current password" required />
      <input name="next" type="password" autoComplete="new-password" placeholder="New password (8+ with a number)" aria-label="New password" minLength={8} required />
      <button type="submit" className="btn small">Change password</button>
    </form>
  );
}

export function PhoneForm({ phone, onSave }) {
  return (
    <form
      className="pw-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(new FormData(e.currentTarget).get('phone').trim());
      }}
    >
      <strong>Update phone number</strong>
      <input name="phone" type="tel" autoComplete="tel" defaultValue={phone} aria-label="Phone number" required />
      <button type="submit" className="btn small">Save phone</button>
    </form>
  );
}
