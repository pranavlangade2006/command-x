# Command-X backend

Independent NestJS 12 service with TypeScript, Prisma 7 and MySQL 8. The API binds to `127.0.0.1:5001`. The existing frontend runs at `http://localhost:3000`. Use the frontend at exactly `http://localhost:3000` for local sign-in. Next.js proxies `/api/v1` to the loopback API. Open `/login` or `/register` after starting both processes.

## Windows PowerShell quick start

Use Node.js 24 LTS, npm 11 and MySQL Server 8.0.16 or later in the 8.0 series. Run these commands from the Git repository root. The isolated option needs `mysqld.exe` on PATH. It uses the installed server binary and its own data directory.

```powershell
Set-Location .\backend
node --version
npm.cmd --version
Get-Command mysqld
npm.cmd ci
npm.cmd run build
npm.cmd run db:local
npm.cmd run db:migrate
npm.cmd run db:status
# For a fresh install only, provision the development accounts before the seed.
# npm.cmd run accounts:provision -- --generate
npm.cmd run db:seed
npm.cmd run dev
```

For the already initialized checkout, run `npm.cmd run db:local` then `npm.cmd run dev` in `backend`. Use `npm.cmd start` for the compiled service without watch mode. Stop the API with Ctrl+C. Run `npm.cmd run db:stop` to shut down the isolated MySQL process while keeping its data. Wait for shutdown to finish before restarting it.

In another PowerShell window at the repository root, run the frontend if needed.

```powershell
npm.cmd ci
npm.cmd run dev -- --port 3000
```

## Database setup

Use the dedicated loopback instance on port 35001. Do not point development scripts at shared or production data.

### Isolated development instance

`db:local` reserves loopback port 35001 and initializes a new data directory in `.local/mysql`. First use requires that `.local`, `.env` and `.env.migration` do not exist. Initialization creates `command_x_db` and generates separate local credentials. Subsequent starts reuse the same data. No Windows service is installed. The default MySQL service on 3306 is left alone.

The helper assigns a random administrative password via a first-start initialization file before accepting clients. It verifies the instance data path before shutdown. Keep `.local`, `.env` and `.env.migration` private. They contain database files and credentials and are ignored by Git. Restrict access to your user profile. If initialization is interrupted, inspect the private log at `.local/mysql.log` locally before proceeding. Never publish the log or discard an existing data directory.

### Existing authorized local development server on port 35001

Skip `db:local` and `db:stop`. Use a newly provisioned empty schema or this project's previously migrated development schema. Ask the database administrator to create `command_x_db` with utf8mb4 and assign two distinct local accounts with strong, independently generated passwords. Scope grants to that exact schema and the connecting host.

| Account | Grants |
| --- | --- |
| Application and development seed | SELECT, INSERT, UPDATE, DELETE |
| Migration only | SELECT, INSERT, UPDATE, CREATE, ALTER, INDEX, REFERENCES |

Neither account needs global privileges, DROP or GRANT OPTION. For MySQL installations with wildcard database grants, escape underscores in grant names. Use a private editor to configure credentials. Avoid command history and console output.

```powershell
if (!(Test-Path .env)) { New-Item -ItemType File .env }
if (!(Test-Path .env.migration)) { New-Item -ItemType File .env.migration }
```

- Set `DATABASE_URL` in `.env` and `MIGRATION_DATABASE_URL` in `.env.migration` with the corresponding account. The URL format is `mysql://<user>:<password>@127.0.0.1:35001/command_x_db`. Percent-encode the username and password separately. No URL query parameters are used.
- Set `MYSQL_PUBLIC_KEY` to the trusted server's public key file path for MySQL caching SHA-2 authentication. The isolated setup supplies this automatically. Use loopback for this local setup.
- Confirm the target is authorized, then set `NODE_ENV=development` and `ALLOW_DEV_DB_WRITES=true` in `.env`. Check for inherited environment overrides. Only the guarded migration command loads `.env.migration`.
- Run the build, migration, status and seed commands above. The migration wrapper checks the database name, both accounts, host, port and migration history before calling Prisma deploy. A nonempty schema without the completed initial migration is refused. Investigate any partial migration with the administrator. Never reset the database.

The transactional seed uses fixed IDs and empty updates to preserve existing edits. It includes fictional invited accounts without passwords or sessions, team memberships, five fictional scenarios and scheduled and completed exercises. A conflicting unique value causes the transaction to fail. The seed and migration commands require compiled files. Rebuild after changing the schema or seed.

## API checks

```powershell
Invoke-RestMethod http://127.0.0.1:5001/api/v1/health
Invoke-RestMethod http://127.0.0.1:5001/api/v1/health/database
```

| GET path | Expected result |
| --- | --- |
| `/api/v1/health` | 200 when the API is running, independent of the database |
| `/api/v1/health/database` | 200 after a MySQL query or 503 without exposing connection details |
| `/api/v1/docs` and `/api/v1/docs-json` | Swagger UI and OpenAPI document in development only |

Configuration defaults are in `src/config/environment.cts`. CORS allows the configured frontend origin. The global guard limits each client to 100 requests per controller endpoint per minute by default using process-local storage. Logs contain the request ID, method, route template, status and duration. Use the response's `X-Request-Id` to correlate failures. The global validation pipe transforms DTOs and rejects unknown properties. Prisma connects on demand and disconnects when Nest shuts down.

## Authentication and accounts

Authentication uses the original User and UserSession tables in `command_x_db` on `127.0.0.1:35001`. Keep the local MySQL service, API and frontend on the documented ports. The database helper creates a private JWT secret on first initialization. For a preexisting Task 01 environment without a key, run this once in `backend` to append a random key without printing it.

```powershell
node -e "const f=require('node:fs'); if(!require('dotenv').parse(f.readFileSync('.env')).JWT_SECRET) f.appendFileSync('.env','\nJWT_SECRET='+require('node:crypto').randomBytes(48).toString('base64url')+'\n')"
```

Keep this key private, independent per environment, and stable across restarts. Rotation invalidates existing signed tokens. The API derives distinct signing keys for access and refresh tokens. Defaults are 600 seconds for access and 604800 seconds for the absolute session lifetime. Production sets the Secure cookie flag and requires HTTPS. Both cookies use HttpOnly and SameSite Strict. The refresh cookie is restricted to `/api/v1/auth`. Never store tokens in JavaScript or paste real cookies into examples.

### Development provisioning

One account for each of ADMIN, INSTRUCTOR and TRAINEE has been created on this checkout. Open the ignored `backend/.env.accounts` locally in a private editor for credentials. Do not share it or include it in screenshots. Use Settings on the sidebar to log out. The original seed accounts remain invited and have no passwords.

For a fresh authorized development database on port 35001, build first and use **one** of the following options from `backend`.

- Run `npm.cmd run accounts:provision -- --generate` once. It exclusively creates an ignored `.env.accounts` with separate random passwords, then provisions all three roles. It refuses an existing file.
- Supply `DEV_ADMIN_EMAIL`, `DEV_ADMIN_PASSWORD`, `DEV_INSTRUCTOR_EMAIL`, `DEV_INSTRUCTOR_PASSWORD`, `DEV_TRAINEE_EMAIL` and `DEV_TRAINEE_PASSWORD` through a private environment or `.env.accounts`. Use three new email addresses and distinct passwords of 12 to 128 characters. Run `npm.cmd run accounts:provision`.

Provisioning requires explicit development writes, a local target, and uses one create-only transaction. Duplicate addresses abort it. Existing users cannot be upgraded through this command. Test accounts are provisioned separately with random identities and retired after use.

### API contract

All paths below are relative to `/api/v1`. Use JSON bodies. For all writes, including public authentication, send the configured `Origin` and `X-Command-X: 1`. Browser requests must include cookies. CSRF checks reject missing or mismatched origins and missing custom headers. Use the frontend origin when testing write operations. The API's own Swagger origin differs from the allowed frontend origin by default.

| Method and path | Access and inputs |
| --- | --- |
| POST /auth/register | Public, displayName, email and password. Creates an active TRAINEE only. Duplicate registration returns 409 |
| POST /auth/login | Public, email and password. Returns safe profile fields and sets both cookies |
| POST /auth/refresh | Valid refresh cookie. Rotates both tokens without extending the original deadline |
| GET /auth/me | Current authenticated user |
| POST /auth/logout | Access cookie. Revokes this session and clears both cookies |
| POST /auth/logout-all | Access cookie. Revokes every session of the current user |
| GET /users/profile | Current authenticated user |
| PATCH /users/profile | Current user, displayName only |
| PATCH /users/change-password | currentPassword and newPassword. Revokes all sessions |
| GET /users | ADMIN only. Optional page, limit (1 to 100), search, role and status. Returns items, total, page and limit |
| GET /users/{id} | ADMIN only, UUID |
| PATCH /users/{id}/status | ADMIN only, another user's status, ACTIVE or DISABLED |
| PATCH /users/{id}/role | ADMIN only, another user's role, ADMIN, INSTRUCTOR or TRAINEE |

Passwords use Argon2id. Login is limited to 10 attempts per minute per observed client IP. Registration and password changes are limited to 5 each. The local Next.js proxy shares a loopback address. A multi-instance deployment needs shared throttling storage and a trusted proxy configuration.

Authentication and role guards default to protected access. `@Public()` opts out of access authentication. `@Roles(...)` checks current database roles. `@Current()` supplies the authorized user and session. Signed refresh tokens have unique IDs. MySQL stores only the current token digest on UserSession. A replay of a previously valid token revokes that session. Related changes and AuditLog entries commit together. Password, role and status changes revoke existing sessions. The client coordinates refresh across tabs with Web Locks when available.

## Teams, scenarios and exercises

Tasks 03–05 use the existing `command_x_db` on `127.0.0.1:35001`. No new environment variables are required. For an older checkout, build and apply pending migrations with the original local accounts. Existing seeded databases can skip the seed command.

```powershell
Set-Location .\backend
npm.cmd run build
npm.cmd run db:local
npm.cmd run db:migrate
npm.cmd run db:status
npm.cmd run db:seed
```

On a new database, provision the development accounts before the first seed to assign sample teams to the provisioned instructor. The seed checks local provisioning audit records and otherwise uses the original fictional identities. It retains the original completed exercise, adds two scheduled examples and brings the sample library to three teams and five scenarios. Existing users are never updated. The setup commands, seed and live tests target only the authorized development database.

### Using the pages

- On **Team**, open **Manage teams** or select a team row to edit details, assign an instructor, add a registered trainee by email, remove a member, or issue an invitation. Trainees use **Teams and exercises** to enter codes, view assigned exercises or leave. Online counts distinct connected trainees across visible teams. Multiple tabs count once.
- On **Instructor**, open **Scenarios** and choose **New scenario**. Enter fictional content, one objective and information source per line, then save and publish. Editing a published scenario returns it to draft. Published scenarios are reusable by other instructors through duplication.
- Open **Exercises** to select a published scenario, teams, trainees, duration and an optional local schedule. An empty schedule creates a draft. Set a future schedule to enable manual start. Instructors can start early. The countdown starts on manual start and automatically completes the exercise at expiry.
- Open a monitoring row to view participants, history and lifecycle controls. The percentage measures assigned or joined participants against snapshot capacity. Roster and lifecycle changes appear automatically. Select an exercise to configure the feed and send fictional reports through the [live dashboards](../FRONTEND_INTEGRATION.md).

### API reference

All paths are under `/api/v1`. Use the authentication and CSRF headers described above. Interactive descriptions are at `/api/v1/docs`. Collection queries use `page`, `limit` (up to 100), `search` and `status`. The default team and scenario lists exclude archives. Team detail includes the active member directory. Directory entries omit emails, credentials and sessions.

| Group | Methods and relative paths |
| --- | --- |
| Teams | POST and GET /teams, GET and PATCH and DELETE /teams/{id} |
| Membership | POST /teams/{id}/members, DELETE /teams/{id}/members/{userId}, POST /teams/{id}/invitations, POST /teams/join, POST /teams/{id}/leave |
| Scenarios | POST and GET /scenarios, GET and PATCH and DELETE /scenarios/{id}, POST /scenarios/{id}/duplicate, POST /scenarios/{id}/publish |
| Exercises | POST and GET /exercises, GET and PATCH /exercises/{id}, POST /exercises/join, POST /exercises/{id}/leave |
| Lifecycle | POST /exercises/{id}/start, /pause, /resume, /complete or /cancel |
| Exercise records | GET /exercises/{id}/participants and /exercises/{id}/history |

**Authorization.** Administrators can manage all records. An instructor manages owned teams and teams explicitly assigned to them. Only an owner or administrator can reassign an instructor. Managing a multi-team exercise requires authority over every team. Instructors edit only their scenarios and can read published scenarios. Trainees see their current teams and non-draft assignments. They receive the exercise snapshot, their own participant record and history without actor payloads or joining codes. Requests outside scope return 403 or 404.

**Teams.** Create with `name`, optional `status` (ACTIVE or STANDBY) and optional `instructorId`. To enroll an active trainee supply exactly one of `userId` or `email`. Invitations accept `expiresInMinutes` from 1 to 10080, default 1440. Share the returned code privately. Only a digest is stored. The code works once, while the issuer is still authorized. Both join endpoints accept a JSON body containing `code`. Membership withdrawal stores a timestamp. Leave or unassign open exercise slots before leaving a team. Hidden draft reservations are released automatically. Archive requires all linked exercises to be completed or cancelled.

**Scenarios.** Supply `title`, `description`, `domain`, `difficulty` (EASY, MEDIUM or HARD), `durationMinutes` (1 to 1440), `capacity` (1 to 500), `environment`, `learningObjectives` and `informationSources`. The last two are arrays of strings. The service generates the code and creator. Filter the collection by domain and difficulty. A new exercise stores its own immutable scenario JSON including capacity. Archiving or editing the source does not alter it.

**Exercises.** Create with `scenarioId`, `teamId`, optional `additionalTeamIds`, `participantIds`, `durationSeconds` (1–86400), `scheduledAt` (ISO timestamp with offset), and optional client-generated UUID `requestId` for retries of the same creation. The scenario and teams are fixed at creation. PATCH requires the current `version` plus a duration, new schedule or the complete replacement list of participant IDs. Only drafts and scheduled exercises can be configured. All assigned and joined participants count towards capacity. An active member of an assigned team may join by code while scheduled or running. Repeated joins do not consume additional slots. Withdrawals keep the record.

| Action | Allowed source | Result |
| --- | --- | --- |
| Set schedule | DRAFT, SCHEDULED | SCHEDULED |
| Start | SCHEDULED | RUNNING |
| Pause | RUNNING | PAUSED |
| Resume | PAUSED | RUNNING |
| Complete | RUNNING, PAUSED | COMPLETED |
| Cancel | Any nonterminal state | CANCELLED |

Transition bodies can include `version` to reject stale requests. Clients should reload after a 409 conflict. Ordered team locks, exercise row locks and participant checks prevent oversubscription and simultaneous running or paused assignments. MySQL retains the original ACTIVE enum value, mapped to RUNNING by Prisma. Terminal records are read-only. Every exercise mutation writes its versioned ExerciseEvent and AuditLog in the same transaction. Later consumers can use the per-exercise sequence for ordered delivery. Existing event rows retain their original timestamps and can have a null sequence.

Run `npm.cmd run test:management` for live API tests. The Chrome suite exercises one instructor and two trainees in independent contexts. The tests use unique development records and preserve history. Archived test teams and scenarios, completed or cancelled exercises, disabled test users and audit records remain in the database.

## Real-time multiplayer

Install both lockfiles with `npm.cmd ci` in the root and backend directories. The live tests use the root Socket.IO client. The browser connects to the page hostname on port 5001 over the Socket.IO WebSocket transport at `/socket.io/`. For a custom proxy, set `NEXT_PUBLIC_SOCKET_URL` at frontend build time and forward WebSocket upgrades. Keep the host compatible with the access cookie and set `FRONTEND_ORIGIN` to the exact web origin.

Open an exercise on Instructor. In a separate browser session as an assigned trainee, open **Team → Teams and exercises** and expand that exercise to enter the lobby. Collapsing the entry or closing the dialog leaves the live room while keeping the assignment. **Leave exercise** withdraws the participant through REST.

The gateway checks the access cookie and origin, revalidates sessions and derives team access from MySQL. Only REST operations change rosters or exercise state. Live messages follow successful commits. See [the shared contract](../shared/realtime.d.ts) for payloads and acknowledgements.

| Direction | Events | Behavior |
| --- | --- | --- |
| Client to API | `exercise:join`, `exercise:leave`, `exercise:state` | Send only `{ exerciseId }` with a UUID. The acknowledgement reports success or an error code. Join and state return a snapshot. |
| API to client | `connection:ready`, `connection:error`, `session:expired` | Initial sync, command errors and session renewal. Failed handshakes use Socket.IO's `connect_error`. |
| API to client | `presence:updated`, `team:updated`, `workspace:refresh` | Distinct connected users, team changes and list refresh. Trainees receive only counts for exercise presence. |
| API to client | `exercise:state`, `exercise:started`, `exercise:paused`, `exercise:resumed`, `exercise:completed`, `exercise:cancelled` | Versioned snapshots of the current exercise including status, times and participant count. |
| API to client | `participant:joined`, `participant:left`, `participant:status` | Versioned updates after joining, withdrawal and configuration changes. |
| API to client | `simulation:updated`, `simulation:started`, `simulation:ended`, `feed:status`, `feed:restored` | Authorized exercise watchers receive feed status without private rule details. Managers also receive `simulation:updated` with `refresh: "reports"` when their report log changes. |
| API to client | `report:available`, `report:delivered` | Only the watching recipient receives a notice and the delivered copy after commit. |
| API to client | `timer:sync`, `timer:paused`, `timer:resumed`, `timer:expired` | Server clock samples on room and lifecycle changes. |
| API to client | `decision:confirmed`, `decision:rejected`, `decision:updated` | Submitter confirmation or conflict. Updates reach the submitter and authorized managers. |
| API to client | `decision:submitted`, `monitoring:updated` | Manager refresh notices contain identifiers and timestamps only. |

On reconnect the client rejoins open rooms and reloads permitted data. Snapshots replace missed intermediate states. Use the history API for the durable sequence. Presence, notifications and rate limits run in one API process. Multiple replicas would need shared coordination.

Defaults are `WS_PING_MS=15000`, `WS_TIMEOUT_MS=10000`, `WS_SESSION_CHECK_MS=5000`, `WS_EVENTS_PER_MINUTE=120` per user and `WS_CONNECTIONS_PER_MINUTE=90` per IP. Maximum incoming message size is 4096 bytes. No additional environment values or migration are required.

## Fictional communication simulation

See [simulation setup, REST and Socket.IO contracts](SIMULATION.md) for the nine protected operations under `/api/v1/simulations/{exerciseId}`. Apply `20261230010000_simulation` with the guarded migration command before starting the API. It adds a per-exercise rule and optional fields on existing reports and communications. No database reset or reseeding is required.

The `src/communications` module makes delivery decisions and recovers pending reports from MySQL. The instructor and administrator API keeps original records for review. Trainees can retrieve only their own delivered copies. Task 06 uses the existing issue and schedule timestamps for optional `releaseAt` values. No further migration is needed. See the [frontend workflow](../FRONTEND_INTEGRATION.md) for selection, read indicators and reconnect behavior.

## Decisions, timing and monitoring

Apply `20261230020000_decisions_timer` using `npm.cmd run db:migrate` on the existing local database. The migration adds optional fields, indexes and constraints. Existing data stays in place. The exercise service owns deadline recovery and completion. The decisions module records immutable submissions with the available delivered reports, maintains personal history and provides an owner/admin timeline. See the [seven protected endpoints, socket payloads and recovery rules](DECISIONS.md).

## After-action reviews

Apply `20261231010000_report_revisions` with the guarded migration command. The migration adds a version table with references to existing report parents and authors. No reset or reseed is required. From `backend`, install the local renderer and the verification tools before running the review and browser suites.

```powershell
python -m venv .local\aar-python
.\.local\aar-python\Scripts\python.exe -m pip install -r requirements-aar-test.txt
```

Open **AAR Reports**, choose a completed exercise and select **Generate AAR**. Managers may select a team or individual. Trainees have personal access only. Use **Open** to review a previous snapshot and **Export PDF** to download the displayed version. The API checks the current exercise permissions before each read and export.

The eight operations under `/api/v1/reviews` cover statistics, participation, group summaries, text analysis, generation, history, retrieval and PDF export. The [review reference](REVIEWS.md) describes the metrics, extractive NLP algorithm, scope rules, versioning, font requirements and PDF tests. Everything runs locally.

## Checks from backend

```powershell
npm.cmd run validate
npm.cmd run build
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run lint:frontend
npm.cmd test
npm.cmd run db:status
npm.cmd run test:db
npm.cmd run test:auth
npm.cmd run test:management
npm.cmd run test:live
npm.cmd run test:simulation
npm.cmd run test:decisions
npm.cmd run test:reviews
```

The default suite uses a temporary loopback listener and an unavailable database port. The live suite requires the migrated, seeded development database. It reads grants, constraints, fixture relations, Swagger and database health. Run `npm.cmd run build` separately at the repository root for Next.js. With Chrome installed and ports 3000 and 5001 free, run `npm.cmd run test:browser` from `backend`. It starts and closes its own API, production frontend and headless Chrome. Both authentication suites persist disabled test users, revoked sessions and security audit history on port 35001. They never reset tables.

## Source layout

`src/config` validates startup settings. `src/common` handles request logs and errors. `src/database` owns the Prisma service and seed. `src/health` provides the two probes. `src/auth` owns credentials, cookies, session rotation, guards and decorators. `src/users` provides self-service and administrative operations. `src/teams`, `src/scenarios` and `src/exercises` implement the management APIs. `src/realtime` handles socket authentication, room access and presence. Other domain modules are extension points for future work. TypeScript `.cts` files compile to CommonJS `.cjs` so the frontend's recursive TypeScript file patterns remain unchanged. Migration SQL lives in `prisma/migrations`. MySQL check constraints are maintained there.
