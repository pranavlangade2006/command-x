# Command-X live dashboards

Start the API and frontend using the [backend setup](backend/README.md). Use the same hostname in each browser session. Sign in to the instructor and trainee accounts in separate browser profiles. Use fictional exercise data only.

## Instructor

1. Select an exercise under **Scenario Configuration**. The page prefers an active exercise. Select a monitoring row to open the existing exercise manager for scheduling, enrollment and lifecycle actions.
2. Use a preset or **Configure** to choose the delivery rule, affected fictional sources, optional start and end times, and enabled state. **Signal Dropout** sets a missing-report probability. **Information Blackout** requires an end time. The summary shows the saved configuration and current feed state.
3. During RUNNING, choose **New report**. Enter a title and description, choose a source and reliability, and select one or more participants or **All participants**. A matching conflicting-report rule requires a second account. Leave the release time blank for immediate processing under the current rule. The browser converts local times to ISO timestamps with a UTC offset.
4. Confirm the action. Each recipient gets a separate report and request UUID. A partially successful group send leaves the remaining recipients selected. Retry an unchanged submission in the same dialog to reuse request IDs. Totals count individual copies. Review the original, rendered copy, dates and outcome under **Injected Events**. The event log and report history show newest records first.
5. **Disable** affects future submissions. **Restore normal delivery** disables the rule and clears simulated holds on pending copies. Explicit future times remain in effect. Missing reports stay in the review log. To resume simulation, use **Enable** or select **Enabled** in configuration.

Only administrators and the exercise owner with current team authority can operate the feed. Other instructors with team access retain existing exercise management permissions. The participant list uses distinct users watching the exercise room. Disconnecting or closing a tab does not change enrollment.

Set **Duration (seconds)** before starting an exercise. The default comes from the scenario. Pause and resume in the exercise manager. The countdown appears in both dashboards. Select an exercise to review its decision history. Owners and administrators can narrow the list by team and participant. The summary shows the number of submissions and names participants who have yet to submit. Each entry includes its timestamp, elapsed time, rationale and confidence.

## Training

Training automatically selects a running or paused assignment when possible. Use the exercise picker to switch assignments or review completed exercises. The original synthetic situation map stays in place. The Communication panel shows feed availability, the fraction of delivered reports with complete content, and the latest exercise update. Expand a report to read its delivered text. Newest deliveries appear first.

The trainee projection excludes original hidden text, scheduled or missing copies, other participants and rule settings. The browser stores only read flags scoped by user, exercise and report IDs. Tabs on the same origin share those flags. If browser storage is unavailable, flags last only in the current view. Completed and cancelled exercises are read-only.

While the countdown is running, select a response, enter a rationale and set confidence. Confirm **Submit Decision** to add a permanent record. Check **Your decision history** after an interrupted submission. Reloading or reconnecting retrieves your confirmed decisions and the server clock. See the [decision and timer contract](backend/DECISIONS.md) for retry semantics and the timeline.

## After-action review

Use **AAR Reports** to select a completed exercise. The exercise owner and administrators can select an individual, a team or the whole exercise. Trainees see only personal reviews. The preview shows participation, active duration, response time, decision counts and confidence. **Generate AAR** saves the authorized snapshot or retrieves the same version when its content is unchanged. Open previous versions from the paged history. **Export PDF** downloads the version displayed on screen.

The timeline and communication sections show submitted text and the delivered fictional copies within scope. The reflection panel cites decision labels for its source excerpts and terms. See the [metric and offline analysis reference](backend/REVIEWS.md) for calculations, limits and PDF setup.

## Synchronization

- The signed-in session owns one Socket.IO client per tab. The dashboard joins the selected exercise and releases its subscription on navigation or selection changes. The existing session refresh and reconnect handlers remain responsible for credentials.
- The [shared event contract](shared/realtime.d.ts) and [simulation API](backend/SIMULATION.md) describe the payloads. Room acknowledgement triggers an authorized snapshot. Event bursts coalesce into scoped refreshes, and obsolete responses are ignored. There is no recurring browser feed poll.
- The trainee inserts delivered copies by report ID. A notice without a corresponding copy triggers a one-time history read. Rejoining after an interruption reloads authorized history. Managers receive a separate report-log refresh hint without report content.
- Scoped styles live in `components/feed.module.css`. The pages reuse existing cards, dialogs, buttons, form styles and grid classes.

## Local checks

Build the root and backend packages. In `backend`, run `npm.cmd run test:simulation` and then `npm.cmd run test:browser` with Chrome installed and the documented ports available. The browser suite uses separate instructor and trainee contexts. Optional `CX_VISUAL_CHECK=1` saves local screenshots under ignored `backend/.local`. Do not publish these files.
