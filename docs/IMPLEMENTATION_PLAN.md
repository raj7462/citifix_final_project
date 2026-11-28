# Implementation plan: lifecycle, ownership, escalation and dashboards

## What already exists (reused, not rebuilt)
- `Complaint` model with statuses, `escalationDeadline`, `higherAuthorityDeadline`, forwarding and email fields, `thread`.
- `escalationJob.js` (30 s scheduler plus `POST /api/jobs/run`) with atomic claims for forwarding and email.
- `DashboardPage.jsx` renders citizen, authority and volunteer/NGO/Brand dashboards; `ComplaintDetailModal.jsx`.
- Broadcast model/routes, service-area polygon, JWT auth with approval and suspension checks.

## Gaps found
| Area | Current behaviour |
| --- | --- |
| Timer 1 | Per category (12-96 h), not 72 h |
| Ownership | None. Any eligible account can submit a resolution |
| History | System events mixed into the thread |
| Urgent tag | Shown from the client clock before forwarding happened |
| Rejected tag | Also shown when an authority declined a complaint |
| Notifications | Derived in the browser, every complaint, no timed warnings |
| Statistics | Computed in the browser from at most 100 loaded complaints, city-wide for authorities |
| Broadcast | An authority could post to any locality |

## Stages
1. Data model (additive only): `owner`, `audit`, `resolutions`, `escalationReason`; `Notification` collection; broadcast sender fields.
2. One server-side lifecycle module: stage/tag derivation, atomic transitions used by both API and scheduler.
3. Ownership, thread, audit, notifications, locality permissions, statistics, sync endpoints.
4. Client: tags, categories, ownership, voting removal, statistics views, broadcast, refresh, privacy page, transitions.
5. Tests, build, screenshots.

## Rules chosen where the request left room
1. A claim is released when a complaint enters the Escalation Box (timer expiry or citizen rejection); anyone eligible may accept it again. Forwarding to higher authority keeps the current owner.
2. Volunteers, NGOs and Brands may accept complaints during the first 72 hours (as requested); posting to a thread without owning it still needs escalation.
3. Existing complaints keep their stored deadlines; only new complaints use 72 hours.
4. The 24-hour review still auto-closes (existing behaviour) and is labelled "closed automatically".
5. Authority area: demarcated polygon if set, otherwise primary locality.
6. "Urgent" in the Escalation Box means 10 hours or less remain on its 72-hour timer.
7. A resolution can be submitted only after accepting the complaint.
8. The "possibly related" bar in the registration window shows how many words of the new title appear in the existing title.
