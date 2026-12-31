# Command-X development progress

## Phase 07 - Decision recording, synchronized timers and instructor monitoring

31 December 2026. Built on Task 06 commit `0d3a85f`. See the [decision and timer reference](backend/DECISIONS.md) and [dashboard guide](FRONTEND_INTEGRATION.md).

### Completed work

- Connected the existing response buttons, rationale, confidence and confirmation to immutable personal history. The server derives the participant and team, timestamps each decision and stores the authorized fictional report copies available at that instant. Matching retries return the original record. Concurrent requests from the same history position cannot create two records.
- Added configurable server deadlines, pause and resume, restart recovery and automatic completion through the existing exercise lifecycle. Clients use clock samples, local countdowns and periodic corrections. Expiry closes submission and cancels pending reports.
- Extended instructor monitoring with live submission counts, pending names, team and participant filters, timestamps, confidence and rationale. The seven protected REST operations include a chronological review timeline. Nine typed Socket.IO events synchronize clocks and signal authorized refreshes without broadcasting rationale.
- Applied the additive `20261230020000_decisions_timer` migration on `command_x_db` at `127.0.0.1:35001`. All four migrations are current. Prisma found no schema drift. Existing data and global CSS were preserved.

### Verification and handoff

57 tests passed and 0 failed, including all 46 previous tests. Configuration and HTTP passed 7, database 4, authentication 6, management 6, multiplayer 6, simulation 14, decisions and timing 10, and Chrome 4. Backend and frontend production builds, both TypeScript and ESLint checks, and Prisma validation passed.

Chrome used one instructor and two independent trainees. It verified timer agreement within one second, independent submissions, live filtering, privacy, pause, resume, refresh, reconnect, expiry and read-only history. The browser test now switches exercises through the dashboard picker and avoids redundant navigation before logout. Desktop and mobile screenshots were reviewed locally. The global stylesheet matches the previous commit.

Ready for Task 08 to consume the timeline. Analytics and AI remain outside Task 07. Task 06 limitations continue to apply. Group sends use independent requests and can partially succeed, read flags are browser-local and the gateway runs in one API process. Decision snapshots retain delivered copies and history reads are unpaginated.

## Phase 06 - Instructor controls and live trainee information feeds

30 December 2026. Built on Task 05 commit `2c501e3`. See the [frontend integration guide](FRONTEND_INTEGRATION.md) for usage and the [simulation reference](backend/SIMULATION.md) for API and WebSocket payloads.

### Completed work

- Connected the Instructor presets to the existing simulation routes. Owners and administrators select an exercise, edit a rule, enable or disable it, restore delivery and compose fictional reports. Confirmation dialogs precede changes. The monitor shows connected participants, counts, delivery history and timestamped simulation activity.
- One or multiple recipients can be selected. Each copy uses its own retry UUID. Optional `releaseAt` is validated server-side and preserved during restoration. Existing issue and delivery fields are sufficient. No new migration, reseeding or reset was required.
- Training joins the selected exercise and loads authorized history. The Communication panel shows availability, newest deliveries, details, reliability, completeness, unread indicators and the latest lifecycle update. Read flags synchronize across tabs. Completed and cancelled assignments are read-only.
- Reused all seven feed events. The manager-only report refresh variant carries no report text. Trainees receive only their delivered projection. Room rejoin triggers synchronization, stale reads are ignored and report IDs prevent duplicates.
- Kept the original Situation Overview, grid, typography and global stylesheet. New styles are scoped. Decision recording and exercise timers remain outside this phase.

### Verification and handoff

All 46 tests passed, including the previous 43. Configuration and HTTP passed 7, database 4, authentication 6, management 6, multiplayer 6, simulation 14 and Chrome 3. Both production builds, TypeScript checks, lint checks and Prisma validation passed. The three migrations are current on `command_x_db` at `127.0.0.1:35001`. Schema comparison found no drift.

Chrome exercised one instructor and two separate trainee sessions, including a second tab, mobile width, scoped access, delayed and missing reports, conflicting and incomplete copies, a temporary blackout, restoration, scheduled delivery protection, reconnect, reload and completed history. Reviewed local screenshots and verified global CSS against the previous commit.

Ready for Task 07. Group sending uses separate recipient requests and can partially succeed. Read flags are local to the browser. The Task 05 single-process delivery gateway remains in use.

## Phase 05 - Fictional communication simulation

30 December 2026. Built on Task 04 commit `9416eba`. The [simulation guide](backend/SIMULATION.md) documents the nine protected REST operations, seven typed Socket.IO events, examples and timing rules. Swagger lists the operations under fictional simulations.

- Added a per-exercise delivery rule with source filters, an optional time window, enable and disable actions, and explicit restoration. Normal, delayed, missing, contradictory, unavailable and incomplete information affect only fictional application reports.
- Exercise owners with current team authority and administrators manage the feed. A trainee can read feed status and their own delivered copies. Report notifications are restricted to the authorized recipient watching the exercise. The ordinary lifecycle history excludes simulation records.
- Applied only `20261230010000_simulation` on `command_x_db` at `127.0.0.1:35001`. Added Simulation and extended InformationReport and CommunicationEvent. ExerciseEvent keeps decisions and outcomes. All three migrations are current and Prisma found no drift. No reset or reseed was performed.
- Exercise row locks serialize delivery with lifecycle actions. Pausing freezes remaining delay. Completion, cancellation and withdrawal cancel pending work. The worker recovers pending rows after restart. Unique request and communication keys prevent duplicate copies.

### Verification

All 43 tests passed with no failures. Both production builds, both TypeScript checks, both ESLint checks, Prisma validation, migration status and the schema comparison passed.

| Suite | Passed |
| --- | ---: |
| Configuration and HTTP | 7 |
| Database and Swagger | 4 |
| Authentication | 6 |
| Management | 6 |
| Multiplayer | 6 |
| Chrome | 2 |
| Simulation | 12 |

The simulation suite exercised two concurrent exercises with authenticated clients, including a revoked session. It checked source filtering, timing boundaries, report privacy, retries, concurrent sweeps, restoration, lifecycle transitions and recovery in a fresh Nest application. The deterministic clock was scoped to test exercises.

### Task 06 handoff

No frontend controls were added. Frontend pages, components and global CSS are unchanged. Use the [shared event types](shared/realtime.d.ts) and fetch authorized history on reconnect. Delivery means durable availability in the application. The existing single-process gateway does not replay missed notifications. No development blocker is known.

## Phase 04 - Real-time multiplayer

30 December 2026. Tasks 01–04 are included together on `main`. The [backend guide](backend/README.md) covers startup, the live lobby, event payloads and configuration. The [shared contract](shared/realtime.d.ts) defines the event names and acknowledgement types.

### Completed work

- The Socket.IO gateway authenticates the existing access cookie, checks the frontend origin and database session, limits connections and messages, and rechecks access on room commands and updates. Revocation and expiry disconnect the affected sessions.
- Instructors monitor a selected exercise. Trainees enter its live room by expanding the assignment under **Team → Teams and exercises**. Closing the entry preserves enrollment. The Team page shows distinct connected trainees. The sidebar reports connection state.
- REST transactions publish team, roster and lifecycle changes after commit. A client discards duplicate or older versions, rejoins watched rooms after a disconnect and reloads current data. The history endpoint provides the ordered event record.
- Existing MySQL exercise versions, event sequences, session and membership records support this phase. Presence is temporary. No new migration, database reset or seed run was needed. The two migrations from Tasks 01 and 03 are included.

### Verification

| Check | Result |
| --- | --- |
| Backend build, TypeScript, ESLint and Prisma validation | Passed |
| MySQL migration status and schema comparison | Both migrations current, no drift |
| Next.js production build, TypeScript and frontend ESLint | Passed |
| Configuration and HTTP, database, authentication, management | 7, 4, 6 and 6 tests passed |
| Multiplayer | 6 passed with live sockets and MySQL. Covers origin and session checks, room isolation, multiple tabs, recovery, roster updates, racing starts, lifecycle ordering, cancellation, revocation and throttling |
| Chrome | 2 passed. Separate instructor and trainee sessions verify live presence, a network cut and reconnect, and status through completion without reloading. The offline check allows for the server heartbeat interval and timeout. |
| Frontend review | Inspected Dashboard, Team and Instructor screenshots. Global CSS, Training and AAR are unchanged. New dialogs use scoped styles. |

### Handoff

The local development foundation is ready for Task 05. Live tests retain development history and retire generated identities. The current gateway uses one API process for presence, notifications and rate limits. The instructor event injection preview remains local. Earlier phase entries describe the state at each prior handoff.

## Phase 03 - Team, scenario and exercise management

30 December 2026. Added 30 endpoints to the 15 existing operations. The [backend guide](backend/README.md) describes the request fields, guard rules, response visibility, lifecycle and Windows commands. Swagger covers the same groups.

### Completed work

- **Teams (10 endpoints)** support ownership, delegated instructors, soft archive, directories, filtered pagination, adding active trainees, removal, leaving and single-use invitation codes. Codes expire after one day by default. They are stored as digests and checked against the issuer's current authority. Membership records survive departure.
- **Scenarios (7 endpoints)** support draft authoring, publication, filtering, duplication and archive. Instructors can reuse published scenarios but cannot alter another creator's entries. Editing returns a scenario to draft. Exercises retain frozen scenario content and capacity.
- **Exercises (13 endpoints)** support draft or scheduled creation, multiple teams, explicit rosters, versioned configuration, team-restricted joining, withdrawal, lifecycle commands, participant lists and ordered event history. Starts are manual. Completion and cancellation are terminal. Duplicate code joins are idempotent. An optional request UUID protects creation retries.
- **Authorization and integrity** reuse authentication, roles, CSRF guards, Prisma and audit helpers. Multi-team management requires authority over every team. Trainees receive assigned non-draft exercises without joining codes, other participants' details or actor payloads. Transactions lock teams in stable order and serialize exercise changes. Participant locks guard simultaneous starts across teams.
- **Frontend** keeps the existing page structure and CSS. Team rows open member management. Instructor controls open scoped dialogs for the library, rosters, schedule and lifecycle. Online represents unexpired sessions. Monitoring shows capacity used. The original local event preview remains available. The dashboard and global stylesheet were not changed by Phase 03.

### Database and samples

Applied only `20261230000000_management` to `command_x_db` at `127.0.0.1:35001`. Added TeamInvitation and ExerciseTeam, ownership and membership metadata, scenario fields, snapshot and code storage, version and event sequence columns, timestamps, constraints and indexes. DRAFT was appended to the existing enum. Prisma presents the original ACTIVE storage value as RUNNING. The migration populated the new snapshot field for the original completed exercise. No existing record was deleted and no reset was performed.

The seed was executed twice and produced stable counts of three sample teams, five fictional scenarios, two scheduled exercises and one completed exercise. An in-memory comparison confirmed that both runs preserved every user record. Live tests additionally retain disabled test identities, archived test data, terminal exercise records and audit logs. No new environment variables are needed.

### Checks

| Command or check | Result |
| --- | --- |
| Backend `npm.cmd run validate`, `build`, `typecheck`, `lint` | Passed |
| `npm.cmd run db:migrate`, `db:status` and Prisma schema diff | Both migrations current, no drift detected |
| Root production build and TypeScript no-emit check, backend `npm.cmd run lint:frontend` | Passed |
| `npm.cmd test`, `test:db`, `test:auth` | 7, 4 and 6 passed, including Swagger operation counts and security checks |
| `npm.cmd run test:management` | 6 passed. Covers CRUD, isolation, invitation expiry, removed issuer authority, duplicate joins, capacity races, immutable snapshots, stale versions, concurrent starts, lifecycle transitions, terminal records and cancellation |
| `npm.cmd run test:browser` | 2 passed. Original authentication regression plus separate instructor and trainee Chrome sessions exercising team invitation, publication, scheduling, joining, start, pause, resume, completion and archive |
| Git | Original history preserved, no commit or push. Global CSS unchanged |

### Handoff

No known development blocker. Start the API and frontend separately with `npm.cmd run dev` and use `http://localhost:3000`. The API transaction writes an ExerciseEvent with the exercise version before commit. This provides ordered records for Task 04. No multiplayer transport, event broadcast or WebSocket code has been added. Changes from another browser require a refresh.

## Phase 02 - Authentication, authorization and user management

Completed on 29 December 2026. See the [backend guide](backend/README.md) for PowerShell setup and all 13 new API contracts. No Task 03 implementation, reset, commit or push was performed.

### Implementation

- Reused User, UserSession and AuditLog in `command_x_db` on `127.0.0.1:35001`. No schema change or migration was required. Other MySQL instances were untouched.
- Added registration, login, refresh, logout, logout-all and current-user endpoints. Public registration assigns TRAINEE. Privileged provisioning requires the development command or an authenticated administrator changing another account.
- Added profile reads and edits, password changes, paginated search, detail, status and role endpoints. Only administrators can manage other users. Self-directed permission changes are forbidden.
- Added Argon2id, short-lived access JWTs, rotating refresh tokens and distinct signing keys derived from an environment secret. A transaction locks the user while rotating the current digest. Replay revokes the session and commits an audit entry before responding. Password, role and status changes revoke outstanding sessions.
- Enforced authentication by default, current-role checks, strict origin and custom-header CSRF checks, HttpOnly cookies, rate limits, no-store responses and generic errors. User responses select explicit profile fields.
- Added login and registration pages and a same-origin API proxy. Middleware checks the API before rendering protected pages. The Instructor page and link require ADMIN or INSTRUCTOR. Dashboard, Training, Team and AAR require a signed-in user. Settings opens a logout dialog. The client restores sessions after access expiry.
- The dashboard uses authenticated initials, name and role. Training content, layout and global CSS are preserved. The SHA-256 hash of `app/globals.css` matches the Phase 01 inventory. New styles are scoped to the authentication forms and settings dialog.
- Created and verified one account per role with `npm.cmd run accounts:provision -- --generate`. Credentials are private in ignored `backend/.env.accounts`. The signing secret is in ignored `backend/.env`. Automated test identities are disabled after use and their password hashes cleared. Audit history remains.

### Verification

| Check | Result |
| --- | --- |
| Backend build, typecheck, lint and Prisma validation | Passed |
| Frontend production build, no-emit TypeScript and backend `npm.cmd run lint:frontend` | Passed. Original CSS compatibility warning remains unchanged |
| `npm.cmd test` | 7 passed. Configuration, HTTP and unavailable database regression tests |
| `npm.cmd run test:db` | 4 passed. Live database, original fixtures, grants and Swagger cookie schemes and paths |
| `npm.cmd run test:auth` | 6 passed. Registration, duplicates, password storage, login, CSRF, authorization, profile edits, search, expiration, replay, concurrent rotation, logout, password and role changes, deactivation and throttling |
| `npm.cmd run test:browser` | 1 passed. Headless Chrome tested protected redirects, registration, restoration, trainee restrictions, instructor login, invalid credentials, logout and mobile login width |
| `git diff --check` | Passed |

Use `npm.cmd run dev` in the root and in `backend` separately. Open `http://localhost:3000` to match the configured origin. The browser test closed its temporary servers. Production would require HTTPS, deployment secrets and rate limiting appropriate to the proxy topology. No Task 03 blocker is known. The original roadmap below predates the Task 02 instructions. The next prompt determines the scope of Task 03.

## Phase 01 · Backend and database foundation

Completed on 29 December 2026. Started on clean branch `main` at `e70672e`. The independent [backend](backend/README.md) and this record are the only additions. No commit or push was made.

### Architecture and scope

- The Next.js frontend stays at the repository root on port 3000. All 17 tracked files matched the initial SHA-256 inventory after the build. The frontend continues to use its existing sample data.
- A separate npm package pins NestJS 12.7.4, Prisma 7.10.1 and TypeScript 5.9.3. TypeScript CommonJS sources use `.cts` to avoid the frontend's recursive `**/*.ts` compiler input. The package has its own lockfile, compiler configuration and lint rules.
- The API listens on loopback port 5001 under `/api/v1`. It has validated configuration, a global DTO validation pipe, sanitized failures, JSON request logs, CORS, Helmet, in-memory rate limiting and shutdown hooks. Swagger is enabled in development.
- Configuration, common HTTP behavior, database access and health checks are implemented. Auth, users, teams, scenarios, exercises, communications, decisions, analytics and reports are registered as empty domain modules for future work.
- The existing MySQL80 service rejected the default connection with MySQL error 1045. No service credentials were supplied. The installed MySQL 8.0.46 binaries run a separate loopback development instance at `127.0.0.1:35001`. Its `command_x_db` schema uses separate application and migration accounts. Credentials and database files are excluded from Git.
- The guarded migration wrapper accepts an empty schema or the recognized migration history. The seed uses one transaction, fixed IDs and empty updates. It creates fictional users and exercise data without a usable login. No reset or destructive migration was run.

### Database models

All models have primary keys and creation and update timestamps. Prisma supplies UUIDs for independent entities. Membership and participation use composite primary keys. The [schema](backend/prisma/schema.prisma) and [initial migration](backend/prisma/migrations/20261229000000_init/migration.sql) define indexes, unique constraints, references and checks.

| Models | Purpose and constraints |
| --- | --- |
| User, UserSession | Unique email and session token hash, session expiry check, roles ADMIN, INSTRUCTOR and TRAINEE |
| Team, TeamMember | Unique team name and one membership per user per team |
| Scenario | Unique code, author, difficulty, publication state and positive duration |
| Exercise, ExerciseParticipant | Scenario, team, instructor, time ordering and unique participant roster for each exercise |
| CommunicationEvent, InformationReport | Timeline of messages and reliability-rated information. A named sender must participate in that exercise |
| Decision, ExerciseEvent | Participant decisions and timestamped exercise events |
| PerformanceMetric | One value per participant, exercise and metric name with explicit unit |
| AfterActionReport | One report per exercise with author and draft or final state |
| AuditLog | Indexed entity and actor history with an optional actor |

### Verification

Windows PowerShell, Node.js 24.19.0 and npm 11.17.0. Commands below run inside `backend` unless indicated.

| Check | Result |
| --- | --- |
| `npm.cmd run validate` | Prisma schema valid |
| `npm.cmd run build`, `npm.cmd run typecheck`, `npm.cmd run lint` | Client generation, TypeScript compilation, no-emit check and ESLint passed |
| `npm.cmd run db:local`, `npm.cmd run db:stop`, `npm.cmd run db:local` | Verified isolated initialization, clean shutdown, restart and persistent data |
| `npm.cmd run db:migrate`, `npm.cmd run db:status` | Applied `20261229000000_init` to the new schema. Current on inspection. Second deployment had no pending migrations |
| `npx.cmd prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` | No differences detected |
| `npm.cmd run db:seed` | Three successful runs, including after restart. Verified one seeded participant, decision, metric, communication and report in the sample exercise |
| `npm.cmd test` | 7 passed, 0 failed. Configuration and write guards, liveness, unavailable database response, documentation gating, CORS, Helmet, request ID and throttling |
| `npm.cmd run test:db` | 4 passed, 0 failed. Real MySQL readiness, Swagger routes, runtime grants, checks and related fixtures |
| Temporary API listener on 5001 | GET `/api/v1/health`, `/api/v1/health/database` and `/api/v1/docs` each returned 200 after the database restart. Listener closed after inspection |
| Root `npm.cmd run build` | Passed, 9 static pages. First build reported existing Autoprefixer warning about `end` at `app/globals.css:1434`. CSS unchanged |
| Git and per-file hashes | No tracked differences. Next.js regenerated its type stub during build and the original bytes were restored |

The original test run exposed malformed-origin validation and a sandbox restriction on loopback connections. The validation was corrected, and tests were rerun with loopback access. The local MySQL helper pins the server public key after the first client handshake required it.

### Pending dependencies and handoff

No blocker for Phase 02 using the isolated database. Access to the existing service on port 3306 would require separately authorized development credentials. That service and any existing schema on it remain unverified. The isolated process is running at handoff. After a reboot, run `npm.cmd run db:local` from `backend`. Use `npm.cmd run dev` to launch the API. See the [PowerShell setup guide](backend/README.md) for private configuration, verification and shutdown.

### Original proposed remaining phases at the end of Phase 01

The later prompts have not been supplied. This suggested sequence follows the domain modules. No later phase has been implemented.

| Phase | Proposed scope |
| --- | --- |
| 02 | Authentication, sessions and role-based access |
| 03 | User profiles and administration |
| 04 | Teams and membership |
| 05 | Scenario authoring and catalog |
| 06 | Exercise lifecycle and participation |
| 07 | Communications and information reports |
| 08 | Decision recording and exercise timeline |
| 09 | Performance metrics and analytics |
| 10 | After-action reporting and end-to-end verification |
