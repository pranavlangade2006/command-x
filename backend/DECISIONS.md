# Decisions and exercise timing

## Setup and access

Build the backend and deploy the additive migration `20261230020000_decisions_timer` with the [guarded setup commands](README.md). It extends Exercise and Decision in `command_x_db` on loopback port 35001. No reset or reseed is needed. Existing records keep their original values. Legacy decisions can have null metadata. The service does not invent missing historical confidence scores or report copies.

The development Swagger UI is at `/api/v1/docs`. All routes below use the access cookie and the prefix `/api/v1/decisions/{exerciseId}`. POST requires the configured frontend origin and `X-Command-X: 1`. The manager routes require an administrator or the exercise instructor with current authority over every participating team.

| Method and suffix | Access | Result |
| --- | --- | --- |
| POST at prefix | Assigned or joined trainee | Confirmed decision or idempotent replay |
| GET /mine | Assigned participant, including finished assignments | Own chronological decisions and report copies |
| GET at prefix | Manager | Chronological decisions, with optional UUID filters `participantId` and `teamId` |
| GET /teams/{teamId} | Manager | Decisions for one participating team |
| GET /monitoring | Manager | Teams, roster, submitted count, pending IDs and decisions without report copies |
| GET /timeline | Manager | Lifecycle, communication changes, delivered copies and linked decisions in time order |
| GET /timer | Anyone with exercise access | Server time, active elapsed time, remaining time, duration and lifecycle |

A first submission might look like this.

```json
{
  "requestId": "cfcc1a77-c192-4c72-a7fb-f7caa201cd5b",
  "expectedCount": 0,
  "action": "Request Information",
  "rationale": "The fictional exhibit notices list different opening dates.",
  "confidence": 65
}
```

Choose one of Continue Mission, Request Information, Hold Position or Change Plan. Provide 1–4000 characters after trimming and an integer confidence of 0–100. The server derives identity, team, exercise clock and report references. When several linked teams match, the primary team takes precedence, then the lowest linked team UUID.

Each distinct submission is permanent. Use the current length of personal history for `expectedCount` (defaults to zero). A matching UUID and unchanged request return the original record without publishing another event, including after completion if the participant still has access. A changed retry, a repeat of the most recent response with identical rationale and confidence, a stale count or a closed submission window returns 409. Reload personal history before continuing. A later distinct response receives a new UUID and ordinal. Invalid bodies return 400. Missing authentication, wrong role and inaccessible exercises return 401, 403 and 404 respectively.

## Timing and recovery

Exercise creation and pre-start PATCH accept integer `durationSeconds` from 1 to 86400. The default comes from the scenario snapshot. PATCH requires the current version. Scheduling does not start a countdown. Manual start sets a server deadline. Pause stores the remaining milliseconds and clears the deadline. Resume creates a new deadline from the frozen value. Early completion and cancellation freeze the clock.

A running clock uses the nonnegative difference between deadline and server time. The API rejects new decisions at zero even before the completion worker runs. An indexed sweep checks up to 100 overdue rows per second and rechecks each under ordered team and exercise locks. Automatic completion uses the deadline for the end time, finishes active participants, cancels pending reports and records a single completion with an expiry flag and system audit entry. Restarting the backend preserves paused time and counts downtime against running deadlines.

The browser displays a local countdown using a monotonic clock, half the sample round trip and the authoritative remaining time. It refreshes on room join, reconnect, lifecycle changes, return to a visible tab and every 30 seconds while running. The server sends no per-second tick. The browser cannot complete an exercise by changing its clock.

## Socket.IO

Join the authenticated exercise room using the [existing gateway](README.md#real-time-multiplayer). The [shared types](../shared/realtime.d.ts) define all payloads. Membership and session checks precede delivery.

| Event | Audience and purpose |
| --- | --- |
| `timer:sync` | Exercise watchers on join, state request, start or other state changes |
| `timer:paused`, `timer:resumed`, `timer:expired` | Watchers receive the frozen, restarted or expired clock |
| `decision:confirmed` | Submitting participant after commit |
| `decision:rejected` | Submitting participant on a conflict. Validation and access errors return directly over HTTP |
| `decision:submitted`, `monitoring:updated` | Authorized manager watchers refresh monitoring |
| `decision:updated` | Submitter and authorized manager watchers refresh their scoped histories |

Clock payloads include `exerciseId`, `version`, `status`, `serverNow` (Unix milliseconds), `durationSeconds`, `elapsedMs`, `remainingMs` and nullable ISO `deadlineAt`. Decision notices contain only `exerciseId`, `eventId`, `timestamp` and, on success, `decisionId`. Rationale, confidence and reports are retrieved through authorized HTTP reads. When reconnecting, rejoin and read the latest authorized state.

## Historical review

Decision writes use the same exercise lock as delivery and lifecycle changes. Unique participant request and ordinal keys prevent duplicate rows. The decision, audit and event commit together. Each decision stores the rendered report copies and IDs already delivered to that recipient. Scheduled, missing and other recipients' reports are excluded. An incomplete report stays incomplete in that snapshot. Delivery establishes availability. Read flags remain local to the browser.

The timeline orders events by occurrence, creation, sequence and ID. The `RUNNING` event marks start. `SIM_*` events retain the delivery rule and report history. `SIM_DELIVERED` includes the rendered report. `DECISION` includes the immutable decision with rationale, confidence, elapsed milliseconds and snapshots. The general exercise history excludes these private events. No scoring, recommendations or analytics are computed.

The existing single-process gateway remains in use. Group report sends can partially succeed and read flags remain browser-local. Personal, exercise and team decision lists accept one-based `page` and `limit` up to 100 per page. Supplying either returns `items`, `total`, `page` and `limit`. The training client reads these pages. Requests without pagination parameters retain the original array shape. The complete timeline remains available separately for [historical reviews](REVIEWS.md).

Run `npm.cmd run test:decisions` after building the API. Run `npm.cmd run test:browser` after building both packages. Tests use temporary identities, preserve audit history and require the local development database.
