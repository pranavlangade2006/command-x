# After-action reviews

## Setup

The API uses the existing development MySQL instance at `127.0.0.1:35001/command_x_db`. From the backend directory use Node 24, Python 3.12 and the existing local accounts. Follow the [development setup](README.md) first. These PowerShell commands install the PDF worker and test readers under the ignored local directory.

```powershell
npm.cmd run build
npm.cmd run db:migrate
python -m venv .local\aar-python
.\.local\aar-python\Scripts\python.exe -m pip install -r requirements-aar-test.txt
npm.cmd run test:reviews
```

For just the renderer use `requirements-aar.txt`. On Linux and macOS the worker looks for `.local/aar-python/bin/python`. It falls back to the system Python interpreter if no project environment is present. Keep the scripts directory with the compiled backend. Build the frontend from the repository root. Start the existing API and frontend to open **AAR Reports**. No AI account, paid API, external model or network connection is used to analyze or render participant text.

## Scope and routes

Paths start at `/api/v1/reviews`. As with other API operations, use the access cookie. POST also requires the frontend origin and `X-Command-X: 1`. The development Swagger UI documents the request shapes at `/api/v1/docs`.

| Method and path | Purpose |
| --- | --- |
| GET /participation | Trainee's completed exercise history, enrollment timestamps and decision counts |
| GET /{exerciseId}/statistics | Current descriptive figures and roster in scope |
| GET /{exerciseId}/groups/{teamId} | Authorized team participation and descriptive statistics |
| GET /{exerciseId}/reflections | Local summary, source links, keywords and questions |
| POST /{exerciseId}/reports | Generate or reuse an immutable version. Returns revision metadata |
| GET /{exerciseId}/reports | List authorized revision metadata, newest first |
| GET /{exerciseId}/reports/{revisionId} | Retrieve the exact stored snapshot |
| GET /{exerciseId}/reports/{revisionId}/pdf | Authorized PDF attachment of that version |

Only completed exercises can generate reviews. Trainees see their own data for assignments they can still access. An administrator or the exercise owner with authority over every participating team may view the whole exercise, a participating team or a single participant. The server rechecks exercise access and revision scope independently of the dashboard. A trainee cannot open an exercise or team revision by ID. Withdrawn participants lose trainee access. A manager can still review earlier submitted work.

Use an empty object for the default generation scope. Managers can instead supply one UUID field, `teamId` or `participantId`. Statistics, reflection and history use the same optional query parameters. Unfiltered manager history includes all scopes for that exercise. For trainees the server always enforces personal scope. History lists accept `page` and `limit` (1-based, default 20 records, maximum 100). Responses include `items`, `total`, `page` and `limit`. Personal, team and exercise decision lists also accept these parameters. The dashboard pages the saved timelines locally in groups of ten, preserving the full snapshot for export.

## Metric definitions

- The denominator is the number of assigned participants in the selected scope, including people who submitted before withdrawal. A participant with decisions is counted once for participation. The percentage is respondents divided by participants times 100, rounded to one decimal. An empty roster has no percentage.
- Team membership uses the recorded decision team first. For non-submitters use membership at completion, with primary-team precedence then team ID order. Missing historical membership can prevent team attribution. Exercise totals remain independent of group attribution.
- Active duration equals configured duration minus frozen remaining milliseconds. For older rows use the start-to-end interval minus paired pause intervals, including an open pause through completion. Missing or inconsistent times produce an unavailable duration. An absent legacy pause record cannot be reconstructed.
- Each submitted decision contributes once. Response time is the decision's stored active elapsed milliseconds since exercise start. This measures elapsed exercise time rather than latency from a particular report. The mean is rounded to milliseconds. The median averages the two central values for even sample sizes. Both exclude missing observations. The timed sample size is shown. First response is the earliest submission's recorded elapsed time.
- Confidence counts use inclusive bands 0–24, 25–49, 50–74 and 75–100. Null confidence has its own unrecorded category. There are no inferred accuracy, effectiveness or quality scores.
- Delivery counts group report copies by their persisted delivery status. One message sent to three recipients produces three copies. Count each in-scope `SIM_*` event once, including configuration, feed, issuance, cancellation and delivery records. A batch cancellation is one event. Pauses and other exercise lifecycle entries appear separately. Team history excludes unscoped cancellation batches. Personal views include only public feed transitions and the trainee's delivered copies. The timeline renders the delivered communication text, preserving incomplete content and excluding hidden original text.
- Timestamps in the API are ISO UTC. The browser uses local display time. Printed times use UTC. Delivery records establish availability and do not prove a report was read.

## Reflection method

The module performs deterministic statistical extraction on authorized written rationales. It uses no generative model. English sentence segmentation uses Node's `Intl.Segmenter`. Tokenization lowercases Unicode letter sequences of at least three characters and removes a small English stop list. Keywords are the eight most frequent remaining terms. Source decision IDs accompany every term and excerpt.

Sentence scores sum corpus frequencies of distinct retained words and divide by the square root of the sentence token count. Up to three highest-scoring distinct sentences are returned in source order. Explicit English uncertainty cues select up to eight quotations. Terms from sentences with missing-information cues must occur in at least two different decisions to appear among the five recurring gap terms. Counts describe word occurrences. The prompts are fixed neutral questions selected by the presence of evidence. If extraction fails, the first 300 Unicode code points of up to three submissions are returned as labeled fallback excerpts. Empty text yields no summary.

The algorithm can miss paraphrases, misread negation and overrepresent repeated words. Gap terms indicate associations with the selected sentences. Interpret them alongside their source text. Cues are English-focused and have no semantic or factual verification. Decision labels such as D1 refer to the corresponding chronological entry within this version.

## Storage and export

The additive migration `20261231010000_report_revisions` retains the existing one-to-one AfterActionReport as a parent. ReportRevision holds the audience, generating account, timestamp, FINAL status, JSON snapshot and version. Generation is synchronous. A transaction locks the exercise, matches a fingerprint of the scoped content and reuses identical revisions. Changed content, such as a changed display label, creates the next version for that scope. Unique constraints prevent duplicate content and version numbers. A failed generation rolls back. Earlier revisions remain unchanged. Existing parent summaries and legacy metrics stay intact.

PerformanceMetric stores the first recorded per-participant decision count and available first response in milliseconds under `aar.v1.decisions` and `aar.v1.firstResponse`. Repeated generations skip existing keys. AuditLog records new revisions and exports without participant text.

Nest passes a single authorized snapshot to a local ReportLab worker on standard input. It receives the PDF in memory, checks authorization again and returns a no-store attachment. No generated file is written by the server. Page templates repeat branding, generation time and page number. Tables repeat column headings, free text wraps across pages and the chart bars use measured counts. The renderer embeds Arial on Windows or macOS or DejaVu Sans on Linux. Glyph coverage and complex-script shaping depend on installed fonts. A missing renderer or font, more than three concurrent renders per API process, a render exceeding 45 seconds or output above 32 MiB can cause a 503. Large exercises require memory for full snapshots.

## Verification

Run `npm.cmd test` for calculation, fallback and baseline tests. Run `npm.cmd run test:reviews` for the migrated MySQL API and PDF tests, then `npm.cmd run test:browser` with both production builds and local Chrome. The tests use fictional fixtures, compare report values with Prisma records, download via independent browser sessions, parse with pypdf and render with PDFium. Setting `CX_VISUAL_CHECK=1` saves local fixture previews in the ignored backend `.local` directory. Keep PDFs, previews and database contents out of Git.
