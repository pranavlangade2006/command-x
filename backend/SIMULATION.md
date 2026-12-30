# Fictional information feeds

Each exercise has at most one delivery rule. A report is plain text addressed to one assigned or joined trainee. Source names are fictional labels. The engine only changes what appears in the application's exercise feed. It never resolves a label, fetches a URL or contacts a device or external service.

## REST reference

Use the existing access cookie and the write headers in the [backend guide](README.md). Swagger exposes these routes under **fictional simulations**. The base path is `/api/v1/simulations/{exerciseId}` with a UUID from the exercise API.

| Method | Suffix | Result |
| --- | --- | --- |
| POST | base | Create one configuration. A second create returns 409. |
| PATCH | base | Merge supplied fields and validate the resulting rule. Use null to clear a window boundary. |
| GET | base | Read exercise ID and current feed status. Managers also see the configuration or null. |
| POST | `/enable` | Enable the rule within its time window. |
| POST | `/disable` | Use normal delivery for future reports. Existing decisions keep their due times. |
| POST | `/restore` | During RUNNING, disable the rule and remove simulated holds. Explicit future release times remain in force. Missing and cancelled reports remain historical. |
| POST | `/reports` | Issue a fictional report during RUNNING. The response includes the original and delivery decision. |
| GET | `/reports` | Return an array of reports visible to this caller. Managers can compare the original with the delivered message. |
| GET | `/history` | Return the simulation event timeline for managers. |

Managers are administrators or the exercise's own instructor with current authority over every team. Team delegation alone does not grant simulation management. Trainees with a non-withdrawn assignment can read non-draft feed state and their own delivered copies. All writes and event history require management access. The two lists accept `page` and `limit` (defaults 1 and 20, maximum 100 per page) and return newest records first.

The service returns 400 for invalid input, 401 for missing authentication, 403 for role or CSRF failures, 404 for inaccessible records and 409 for lifecycle or retry conflicts. Terminal exercises remain read-only.

## Example

POST this rule to the exercise's base path. Dates are optional ISO timestamps with a UTC designator or explicit offset. The start is inclusive and the end exclusive. An omitted start or end leaves that side open.

```json
{
  "type": "DELAYED",
  "sources": ["Fictional museum bulletin"],
  "enabled": true,
  "delayMs": 15000
}
```

Then POST to `/reports` during the exercise. Replace the example recipient with the assigned trainee's UUID. Generate a new request UUID for each intended report and retain it for retries. The same exercise and request ID return the existing row for an identical retry during RUNNING. A different payload with that ID returns 409.

```json
{
  "requestId": "0acc68e7-caba-4f36-85ac-13e385e7149e",
  "recipientId": "09f23e46-6424-4389-ba49-2a09d3c7006b",
  "source": "Fictional museum bulletin",
  "title": "West gallery",
  "content": "The fictional west gallery opens at noon.",
  "reliability": "MEDIUM"
}
```

Supply 1–32 unique source labels of 1–80 characters. Matching is exact and case-sensitive. The rule defaults to disabled. A report title takes 1–180 characters, content and optional alternative each take 1–4000. Reliability is LOW, MEDIUM (default) or HIGH.

Optionally send `releaseAt` with a future ISO timestamp and explicit offset. The server stores it as `issuedAt`, defaulting to creation time when omitted. The initial due time is the later of that timestamp and the simulated delivery time calculated at submission. A retry must preserve the requested time. Each recipient uses a separate request ID. The trainee projection includes a boolean `incomplete` and the rendered copy only. The trainee list sorts by delivery time, while managers see creation order.

| Type | Decision for a matching source |
| --- | --- |
| NORMAL | Deliver immediately. Also applies outside the window, without a rule, when disabled or for other sources. |
| DELAYED | Queue for `delayMs` milliseconds of active time, from 1 to 86400000. |
| MISSING | Sample once against `missingProbability`, a number from 0 to 1, default 0. A miss has no delivered copy. |
| CONTRADICTORY | Require a distinct instructor-written `alternative`. Deliver the two accounts together, labelled as conflicting. |
| UNAVAILABLE | Hold until the required `endsAt` time or an explicit restore. |
| INCOMPLETE | Deliver the first half of the body, rounded down by Unicode code point, followed by a missing-information marker. |

## Timing and recovery

Configuration is allowed before start and during a pause. Only RUNNING exercises accept new reports or dispatch pending ones. Pause records a durable timestamp. Resume shifts delayed due times by the pause length. Absolute window boundaries still follow wall time. Reports that become available during a pause wait for resume. Edits only affect new decisions. Completion, cancellation and participant withdrawal cancel outstanding deliveries in the same transaction as the lifecycle change.

The engine checks due reports and window transitions every second, processing up to 25 reports per selected exercise per sweep. It rechecks lifecycle and eligibility under the exercise lock. A conditional status update and a unique communication reference prevent duplicate copies. An interrupted transaction rolls back. A fresh API process finds pending rows in MySQL without an in-memory timer per report.

`InformationReport` keeps the original text, source, recipient, creation and issue times, simulation type, current scheduled time, delivery status and actual delivery time. `CommunicationEvent` stores the rendered copy. `ExerciseEvent` stores configuration snapshots, the initial delivery decision and due time, delivery and cancellation records. Simulation rows have no lifecycle sequence and are excluded from the ordinary exercise history. Existing legacy reports remain intact.

## Socket.IO and Task 06

Use the authenticated Task 04 connection and `exercise:join`. The [typed contract](../shared/realtime.d.ts) supplies these server events. Each carries an event ID, timestamp and exercise ID. No new client socket commands are required.

| Events | Audience and payload |
| --- | --- |
| `simulation:updated`, `simulation:started`, `simulation:ended` | Authorized watchers see a configuration change or effective activation change, including pause and resume. Only feed status is included. |
| `feed:status`, `feed:restored` | Authorized watchers see WAITING, NORMAL, SIMULATED, UNAVAILABLE, PAUSED or STOPPED. Restoration signals a return to normal delivery. |
| `report:available`, `report:delivered` | Only the watching recipient receives the report ID and then the rendered report. Both messages refer to the same committed delivery. |

For the exercise owner and administrators, `simulation:updated` also carries a second payload variant containing `exerciseId`, `eventId`, `timestamp` and `refresh: "reports"`. This requests a fresh authorized report log after queueing, loss, cancellation or delivery. Trainees never receive this variant. No report content is included in the refresh notification.

Treat socket notifications as live hints. Use report ID to merge copies across tabs. Read feed state and authorized report history on initial join and reconnect, including after an API restart. Delivery time means the copy became available in MySQL. It does not certify that the user saw it. Socket notifications use the existing single-process gateway and are not replayed. Render all report fields as text.

## Verification

After installing both packages, building and migrating, run `npm.cmd run test:simulation` in `backend` with the project development database on port 35001. The suite uses real HTTP, MySQL and authenticated sockets, a scoped test clock, a fixed sample for probability boundaries and a fresh Nest application for restart recovery. Run the suite separately from other API processes that could sweep the same database. The test fixtures retire generated identities and preserve history.
