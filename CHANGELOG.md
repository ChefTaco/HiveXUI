# Changelog

## Unreleased

## [0.22.1] - 2026-12-04

- Follow cursor pages for Studio task history. Embermend can load older occurrences on demand and keeps verification incomplete until every occurrence is read.

- Page through large Magnus fleets when choosing command targets. The setup checklist checks later pages for a running agent.

## [0.22.0] - 2026-12-03

### Added

- Review captured Hermes skills in the UI. A skill a Hermes agent writes or changes on one host is
  used there at once, and Magnus holds it back from every other host until an administrator
  approves it. **Magnus > Hermes Agent > Captured skills** lists each skill that waits, with the
  host and profile that captured it, its revision, when, and its files with their kind (plain file
  or program). **Read the files** shows `SKILL.md` and every other file as text, never as markup,
  and writes out hidden or direction-changing characters as their codes. **Approve for other
  hosts** works only after the files were read and asks for confirmation; **Reject** keeps the
  skill off every other host and deletes nothing on the host that captured it. The Fleet overview
  and the Hermes overview tell an administrator how many captured skills wait. Only Magnus
  administrators see the page, its sidebar entry and the count; Magnus enforces the role.
  Needs a Magnus with the capture review routes (`GET /hermes-registry/held-captures` and the
  rejection are new) and a suite ingress that allows the four review routes; until then the page
  says that this Magnus does not offer the review, and the overviews show nothing.

### Security

- Sign-out shows the sign-in form only after the identity service confirms the session is over.
  When Oathweave (or Cindertrace, in local mode) refuses the sign-out, does not answer within 10
  seconds, or still reports a session afterwards, the console stays open and shows **Sign-out
  failed. You are still signed in on this browser.** with the reason and **Try signing out again**.
  Before, the sign-in form appeared anyway and a reload opened the console again. The console's
  other tabs now follow only a sign-out that succeeded.
- The sign-in portal (`/auth/authorize`) refuses a request that names the console itself as the
  application: a callback on the console's own origin, or any Oathweave client the console signs
  in with. It shows **This sign-in link names the console itself as the application, so it was
  refused and nothing was authorized.** and asks Oathweave for nothing. Before, such a link put an
  authorization code for one of the console's clients into the address. Other applications' sign-in
  through the portal is unchanged.
- The image's access log records each request's path without its query, and "-" in place of the
  referrer, so an authorization code or state in an address is never written to the log. Log
  columns are otherwise those of nginx's default format.
- The setup checklist no longer depends on the Hive Registry's anonymous answer. Once an
  administrator is signed in, the header nudge and the Setup page read it with the signed-in
  Registry client (`hivexui-registry`) from a Registry that keeps the checklist for signed-in
  readers, and forget it at sign-out. A Registry that still includes the checklist in its
  anonymous answer works as before, with no extra request. Nothing before sign-in reads the
  checklist.
- The image sends a stricter Content-Security-Policy (`object-src 'none'; frame-src 'none';
  worker-src 'self'`: no plugin content, no frames, only its own PDF worker), adds
  `Cross-Origin-Opener-Policy: same-origin` and a `Permissions-Policy` that leaves only clipboard
  writes and passkeys on, and no longer names the nginx version in the `Server` header or on error
  pages. The release workflow now checks these headers on live answers from the candidate image
  before it publishes (`scripts/check-served-headers.sh`).
- The console holds itself to one account. When another account signs in to Oathweave in the
  same browser (in another tab), the next session check or product token names that account: the
  console keeps none of it, drops what it held and reloads, then says **The console reloaded for
  <username>**. Before, the page kept showing the first account while new tokens were issued for
  the second.
- API and identity answers are no longer stored in the browser's HTTP cache: every request the UI
  sends asks for `no-store` unless the caller chooses another cache mode for that request.
- **Sign-in limits are relaxed for testing** shows only after sign-in. The sign-in form, the
  sign-in portal and the **identity service is unreachable** screen no longer ask Oathweave for
  the mode or show it, so a visitor who has not signed in is not told that sign-in attempts are
  unlimited.
- A request to Oathweave that gets no answer fails after 30 seconds instead of waiting forever. At
  start-up that shows **The identity service is unreachable** with **Retry**, as any other outage
  does.
- The Cockpit link on node details opens only a valid IP address (IPv6 with or without brackets) or DNS name, and its text names the host it opens, as in "Open Cockpit (node-1.example.com)". Any other node address shows "Not available".

### Changed

- The vendored Magnus browser contract moves from Magnus 4.1.0 to Magnus `main` at `6e4801b` (five
  commits after the 4.4.1 tag), which publishes the four captured-skill review routes. The review
  page reads their shapes from the contract instead of its own copy, so a revision read that lacks
  a field Magnus publishes is refused as a contract error. The contract also gains the Lucent
  operator action shapes and the variation and evaluation fields of the Ardent preview action;
  nothing in the UI reads those from it yet.
- `@hivemagnus/hive-common` moves from 0.11.1 to 0.12.1, as in every product of this round. The
  UI bundles only its browser modules (errors, contracts, execution references, retry, SSE and
  artifact renditions), which are the same in both versions; the Oathweave verifier that 0.12.1
  bounds runs in the products' servers, not in the UI. No behaviour change.

## [0.21.1] - 2026-12-02

- Unenroll nodes from Danger Operations on the fleet list or node details. Magnus administrators confirm the hostname before removing a node.

## [0.21.0] - 2026-12-02

- Review a canary target and its portable definition before applying a project experiment. Inspect time, token and defect totals, blind human grades, reviewer findings and source dispositions in Studio.


- Open execution history from a reviewed passage, return to its exact revision, and inspect tool-result fitting evidence for supported Ardent requests.

## [0.20.1] - 2026-12-02

### Security

- Security: OpenSSL 3.5.10 (CVE-2026-107494). The image requires Alpine `libssl3` and `libcrypto3`
  3.5.10-r0 or later, which fix a denial of service through unbounded QUIC frame queueing, and the
  release workflow checks both packages before publishing. No behaviour changes.

## [0.20.0] - 2026-12-01

### Fixed

- A profile change that activates on restart can be restarted where it was made. On the Magnus
  Ardent profile page, saving the profile YAML, provider or channel settings, peers or a skill
  switch on a running profile now offers **Restart profile** beside "Restart this profile to
  activate…", instead of sending the operator to Installations. It is the Installations page's
  Restart: the same Magnus action (`service-restart`), the same confirmation ("Work it is doing now
  is interrupted.") and the node's acknowledgement, and it refreshes the profile's Running badge.
  Agent Studio's model settings and skill switches offer it too. For a stopped profile a save says
  the change applies when the profile starts, and a skill switched back to what the running profile
  loaded no longer asks for a restart.

- The Cognitive Lab follows a running study or calibration. Its evidence refreshes every ten
  seconds while the run is queued or running, says how many model calls have answered so far, and
  when the run ends the results, beliefs, review queue and timeline refresh by themselves. After a
  page reload the Lab opens the run still in progress instead of the last completed study, so it
  no longer looks as if nothing is happening until the page is reloaded again.

### Changed

- New Agent offers the llama.cpp model another running profile on the node already uses ("Use the
  same model"), so a second agent on a fresh installation does not start from the Emberpath alias
  choice that needs a provider, an alias and a client key first.
- New Agent explains the Lucent option on the Model step: Lucent is an optional self-observation
  extension that starts Off and records nothing until a mode is chosen in Studio's Cognitive Lab,
  whose studies and calibrations run extra model calls as ordinary tasks; agent-written strategies
  wait for operator review until a screen model is set (`plugins_config.lucent.screen`); and a
  reasoning model on llama.cpp is much faster there with `providers.llamacpp.thinking: false`
  (Ardent 3.8.2 or later). The Review step's Cognition row and the deploy success screen repeat
  that Lucent starts Off.
- The Cognitive Lab's safety review queue says how to configure a screen model when a strategy's
  screen verdict is `unavailable` (no independent screen model): set `plugins_config.lucent.screen`
  (`base_url`, `model`, optional `api_key_env`) in the profile YAML, preferably a different model
  from the agent's. It is shown once for the queue, not per strategy.

## [0.19.0] - 2026-11-30

### Added

- The Cognitive Lab is a Studio area beside Team, Room and Agents (`/studio/lab`,
  `/studio/p/:projectId/lab`), with an agent picker. Agent Studio's Cognitive Lab tab shows the same
  Lab and links to the area. For one agent it shows:
  - a header with the self-model revision, belief and validated counts, the latest Brier score with
    its resolved and assigned forecasts, the mode and the pending reviews;
  - Brier score and forecast coverage across the agent's studies, as charts and a table;
  - the belief list with status, confidence, evidence for and against, tests and lineage;
  - the safety review queue, with the screen verdict, reasons, screen model and deterministic check
    failures, and Approve or Reject with a note (approval only allows experiments);
  - mode change and policy rollback (both confirmed first), the study and calibration buttons, and
    belief challenges (the scored packet when Lucent can score it, otherwise an unscored task that
    is linked to the belief);
  - a developmental timeline.

  The operator parts need ArdentStudio 0.11.0 (the Cognitive Lab routes) and a Magnus that relays
  Lucent (node agent Studio level 7). Without them the Lab says which upgrade it needs and shows what
  the development records hold.

### Changed

- The vendored Ardent Project Studio browser contract is refreshed from ArdentStudio `85683f9` (the
  0.11.0 contract) with the Cognitive Lab routes and the `evidence-selection/2` and
  `evidence-selection/calibrate` studies.

## [0.18.0] - 2026-11-30

- Agent Studio adds the Cognitive Lab for Lucent profiles. Operators can run studies, challenge an effective-date hypothesis, inspect and export the evidence, and import matched comparison reports into a project. Fleet’s New Agent wizard and Studio’s definition gallery both offer Lucent when the selected node reports a reviewed package.

### Changed

- The vendored Magnus browser contract is re-synced from Magnus 4.0.0 (`a5cc750`). It adds the
  `GET /hermes/summary`, `GET /heartbeat/stream/stats` and `POST /discovery/scan` schemas and route
  entries, which HiveXUI does not call yet, and caps the `POST /topology/scan` probe timeout at
  15000 ms. The fleet map's scan sends no probe timeout, as before, and now takes its body type from
  the contract. HiveXUI uses none of the settings or console routes Magnus 4 removed (external IAM
  mode, the console's embedded Emberpath admin proxy), so it works with Magnus 3.0.0 through 4.0.0
  as before.

## [0.17.0] - 2026-11-29

### Upgrade notes

- The image serves a new static file, `/theme-boot.js`, loaded by `index.html` before the app. An
  ingress or proxy that allows only listed paths must allow it; the CSP is unchanged
  (`script-src 'self'`). One that forwards every non-API path to the image, such as Cindertrace's
  standalone gateway, needs no change.
- The light theme is now the default for viewers whose operating system prefers a light color
  scheme. The theme button in the top bar (System, Light, Dark) pins either theme in that browser.
  No configuration or product change.
- Chat unread and mention badges need ChatterMost 0.12.0 (per-member read counts). Against an
  earlier ChatterMost the channel list shows no badges and works as before.
- The HiveSkills **Signatures** screen needs HiveSkills 1.12.0 (capability
  `skills.transparency-log.v1`). Against an older registry it says the registry does not report
  signatures yet; nothing else changes.
- New features need newer product releases. Against an older release each one stays hidden or shows
  that release's refusal, and nothing else changes:
  - Embermend **Auto-remediation policies**, profile publishing and assignment, **Schedules** and
    **Source scans** use routes every Embermend release serves. **Audit records** needs Embermend
    0.3.0 and the `audit:read` permission. The **Schedules** list needs Embermend 0.7.0
    (`GET /schedules`). Against 0.6.1 or earlier, the panel says Embermend does not list
    schedules yet and shows only those configured since the page opened.
  - The raw HiveSkills release upload needs HiveSkills 1.10.0. HiveXUI reads the registry's version
    (`GET /admin/updates`) and keeps the JSON upload, capped at 48 MiB, for an older registry.
- No migrations and no `runtime.json` change. Downgrading to 0.16.0 is safe: it drops the light
  theme and ignores the stored theme choice.

### Added

- Chat: unread and mention badges in the channel list. Each channel and direct message shows
  how many messages are unread, or an `@` badge with the mentions (every direct message counts as
  one, as in Mattermost). The counts are part of the channel button's accessible name, for example
  "Incidents (3 unread messages, 1 mention)". The open channel is current (`aria-current="page"`).
  Badges come from the server's per-member counts and follow the chat WebSocket live: a new post
  elsewhere adds to them, a `channel_viewed` event (from any of your sessions) clears them, and
  after a reconnect they are read again. HiveXUI shows them only when ChatterMost's client config
  sends `ChannelReadState: "mentions-v1"`; a failed config request is asked again with backoff.
- A light theme. It follows `prefers-color-scheme` unless the viewer picks Light or Dark in the new
  theme menu in the top bar (also in the Cindertrace recovery shell); the choice is kept in this
  browser and follows other open tabs. It uses the dark theme's cyan and magenta deepened for paper-
  white surfaces, quieter glow and backdrop and no scanlines, and has its own `prefers-contrast:
  more` override. The dark theme is unchanged. Choices are listed in the README's "Theme" section.
- Token contrast tests run for both themes, with and without more contrast, and the accessibility
  suite (`npm run e2e:a11y`) runs every page in the dark and the light theme, with a spec for the
  theme menu, the stored choice and the theme being set before the app loads.
- HiveSkills **Signatures** screen (`/?page=skills-signatures`, in the HiveSkills sidebar section): the publisher keys the registry pins and whether each is revoked, the revocation authority keys, every release's signature status (verified, unsigned, unknown key, invalid signature, key revoked, revoked; filtered to the ones needing attention by default), the current signed revocation list with its revoked keys and releases and an expiry warning, and the transparency log head with copyable head hash, `--known-head` value and log public key for `scripts/verify-transparency-log.mjs`. Like the registry's `GET /admin/signatures`, it is for registry administrators only; other accounts see that administrator access is required and the overview is never requested. The response is checked against the vendored HiveSkills 1.12.0 `SignatureOverview` contract, which refuses unknown fields.
- `Menu` items take `checked` (a single-choice menu of radio items), and `Menu` takes `iconOnly`.
- Embermend: the rest of its operator API. Each control appears only for the access Embermend
  grants it (`GET /access`), every request is checked against the vendored contract before it is
  sent, and nothing changes without a confirmation that says what it does.
  - **Auto-remediation policies** lists the policies (`GET /policies`). With the operator `policy`
    permission, define one at revision 1 in your scope, or revise one at its next revision, keeping
    its scope and, for an unchanged day, its window (`POST /policies`). Embermend matches a plan only
    against the action versions, environments and (for repository, merge, prepare, build and
    publish actions) branches a policy lists, so the form requires at least one of each, and the
    confirmation names them, says what the policy allows, and says that a revision revokes what the
    earlier one authorized. Reading the policies again keeps a draft in progress.
  - **Assessment profiles**: with the operator `policy` permission, publish a profile version as
    JSON, checked against the contract as you type (`POST /profiles`; a published version never
    changes), and assign a profile to targets, optionally replacing an earlier assignment
    (`POST /profile-assignments`).
  - **Schedules**: anyone with `read` sees the schedules in their scope (`GET /schedules`, 50 a
    page with **Show more schedules**). Each entry shows its work, interval, next run and whether it
    is enabled, and **Show work** and **Show state** filter the list. With the operator `policy` and
    `assess` permissions you can configure a recurring profile assessment, an Ubuntu or container
    image vulnerability check, or a source scan, every 5 minutes to 30 days from a chosen first run
    (`POST /schedules`). You can also **Disable** or **Enable** a listed schedule. The list is read
    again after every change. Configuring an existing schedule ID again replaces it.
  - **Source scans** (the `assess` permission): scan a repository revision through its source
    binding on a worker target, within the binding's paths and model policy (a remote model or
    running repository code only where the binding allows it), then follow the job until it settles
    and cancel it while it runs (`POST /scans`, `GET /jobs/{id}`, `POST /jobs/{id}/cancel`).
  - **Audit records** (the `audit:read` permission): saves your installation's HiveAuditRecord v1
    export (`GET /audit/export`, 200 records a page, up to 20,000) as JSON Lines; every page is
    checked against the contract.
  - **Read retained outcome** (observing an unknown job's original work) is also offered to an
    operator holding the narrower `jobs:recover` permission of a later Embermend, not only `recover`.
    Starting a recovery plan still needs `recover`.
  - Embermend's refusal codes for these (for example `POLICY_REVISION_CONFLICT`,
    `PROFILE_VERSION_UNAVAILABLE`, `SCAN_PATHS_OUTSIDE_APPLICATION_SCOPE`) are shown in words.
- Skills: releases upload as the raw archive (`application/gzip`, the release fields in the query
  string) instead of base64 JSON, up to HiveSkills' 50 MiB limit (was 48 MiB). The upload shows its
  progress and can be cancelled; a file that is not gzip, or larger than the limit, is refused before
  anything is sent, a 413 says the registry's limit, and the stored digest is still compared with the
  local one. **Publisher key ID** and **Publisher signature** send a release's publisher signature,
  which a registry that accepts only signed releases requires. The release fields travel in the
  query string, so fields longer than 8 KiB once encoded (long release notes) go as the JSON upload,
  for an archive of up to 48 MiB; with a larger archive the form asks to shorten the notes. A 431
  from the registry says so too.
- A Proser card on the Hive overview, shown only when the Hive Registry lists `proser` (an operator
  registers it as a public externally managed product). It links out to the web app named by the
  Registry connection's `nativeApis.web` and shows status: when the connection has a same-origin
  `browserPrefix`, Proser's anonymous `GET /api/readiness`, read without a token or cookie and
  validated by the new vendored `contracts/proser-readiness.ts` (checked by
  `npm run check:contracts`); without one, that the Registry lists it. No book data: Proser's book
  list needs a Proser session. No `runtime.json` change.

### Changed

- Contracts: Hive Registry browser contract 5 (Hive `41f7fbc`, was 4). A console path, browser prefix or capability path must stay on the console origin, so one that starts with `//` or `/\` (which a browser reads as another host) is refused. A connection with such a console path or browser prefix reads as unavailable, and the product stays listed without a route; the Proser card already refused such a prefix. A capability with such a path is dropped and the product stays listed, as for any other unusable capability path. The contract also adds the optional `audit.v1` capability. HiveXUI reads it per capability like `events.v1` and `inventory.v1`, so an unusable `audit.v1` no longer costs a product its other capabilities. No `runtime.json` change.
- Contracts: the Embermend browser contract of Embermend 0.7.0 (`f1fc4e0`, was 0.1.0). It
  adds the `audit:read` permission, the HiveEvent feed, the HiveAuditRecord export, the
  `jobs:recover` permission and the `GET /schedules` page (`schedulePageSchema`,
  `scheduleFilterSchema`). HiveXUI reads the
  permissions `GET /access` answers as names, so a newer Embermend that grants a permission this
  contract does not list yet no longer hides your access.
- Contracts: the HiveSkills browser contract of HiveSkills 1.12.0 (`9d47073`, was main after 1.9.1),
  with its OpenAPI document. It adds the signed revocation list, transparency log and
  `SignatureOverview` schemas; the Signatures screen now validates with them instead of a temporary
  copy in HiveXUI.
- Contracts: the ChatterMost browser conversation and administration contracts of ChatterMost
  0.12.0 (`d2058ac`, were main `001db0d` and `d6b6a03`). Their content is unchanged; only the
  pinned revision moves to the release.
- The HiveAuditRecord JSON Lines export moved to `src/lib/audit-export.ts`, shared by HiveSkills and
  Embermend; the HiveSkills export is unchanged.

- Chat: opening a channel, or returning to the tab, marks it read on the server
  (`POST /channels/members/{user_id}/view`), and so does a message that arrives in the open
  channel (once per second at most; leaving the channel sends a pending mark at once). A refused
  mark is sent once more, and if that fails too the counts are read again from the server. Other
  clients, such as the mobile apps, now clear what was read in HiveXUI. Your own webhook's posts
  stay unread for you, as on the server.
- Chat: vendor ChatterMost's browser conversation contract with
  `GET /users/me/teams/{team_id}/channels/members` and `GET /config/client`.
- The accessibility tests now mock the chat session exchange, so the chat pages they scan render
  their channels and messages instead of a sign-in error.

### Fixed

- The pre-push hook also skips commits the push target already has when the remote branch
  exists, so a branch rebased onto, or merged with, a main that holds an already-published
  flagged commit can be pushed. New commits in the push are still checked. Repository tooling
  only; nothing to do when upgrading.
- The private-data check (`scripts/check-private-data.sh`) fails closed. A commit-message input
  large enough to fill a pipe, such as a new branch's whole history at pre-push, passed even when
  it named a private term: `grep -q` exited early and the resulting SIGPIPE read as "no match". An
  unreadable denylist, message file or staged file, or an invalid pattern, now stops the check
  (exit 2) instead of passing.
- The pre-push hook checks outgoing commits only: a new branch is compared with the push target's
  remote-tracking branches, so a commit that removes an already-published term can be pushed
  without bypassing the hooks.
- The private-data check also checks commit-message lines that start with `#` (git keeps them with
  `-m`), lists files NUL-separated so non-ASCII names are checked, validates each `.private-terms`
  line as a pattern of its own, strips carriage returns from it, exits 2 when it is a directory or
  a dangling link, and reports an unreadable file without its name. The pre-push hook counts only
  the push target's tracking branches as published; a push to a URL rather than a configured
  remote checks the whole history.
- `scripts/privacy-fail-closed.test.sh` (run in CI) covers 50 MB messages, 3000-commit pushes and
  a removal-only push with a test-only term. Repository tooling only; nothing to do when upgrading.
- The real-stack end-to-end specs sign in with the exact "Sign in" button, which the "Sign in with
  a passkey" button had made ambiguous, so every UI scenario failed at sign-in in the nightly run.
  The nightly run sets two-minute access tokens (`STUDIO_E2E_ACCESS_TTL=120`), so the token renewal
  spec waits minutes instead of fifteen; the harness pins the dark theme for its screenshots.

### Security

- The Proser card treats a `browserPrefix` that starts with `//` or `/\` as no route, so it never
  fetches a protocol-relative URL on another origin. The Registry contract's path rule still
  accepts a leading `//`; the page's CSP already blocked such a request.

## [0.16.0] - 2026-11-28

### Upgrade notes

- No product needs upgrading for this release: the Magnus, ArdentStudio and Oathweave versions
  0.15.0 requires stay the minimum. Live streams change how they reconnect, renew and stop (see
  Changed); the servers they read are unchanged.
- No migrations and no `runtime.json` change. Downgrading to 0.15.0 is safe.

### Changed

- Require `@hivemagnus/hive-common` ^0.10.0 (was ^0.6.0). HiveXUI's imports (`/artifact`, `/contracts`,
  `/errors`, `/execution`, `/retry`) are unchanged between those versions, all of them isomorphic, and
  the production bundle pulls in no Node built-in; no behaviour change.
- Require `@hivemagnus/hive-common` ^0.11.1. Live streams (Magnus events, log tail and agent
  operations, Studio project feeds and project-list counts) now follow their connection with
  HiveCommon's `/sse` `followSse()`, and the Studio agent preview reads its reply with
  `parseSseStream()`; HiveXUI's own SSE parser is gone. Connections still go through the signed-in
  fetch with the same `Cache-Control` and per-connection `x-trace-id` headers, still send no
  `Last-Event-ID` (a Studio feed resumes from its `?after=` cursor as before), and keep the same
  states and stop messages. What differs:
  - **401:** the stream renews the session once (as before, through the session check that signs
    out a session that is really gone) and reconnects at once; a 401 on the renewed connection
    stops it with "Sign in again to receive live updates". It used to allow three 401s in a row,
    with a backoff wait between them. A later 401, after a connection opened, is renewed again.
  - **Backoff** resets after a connection that delivered an event, instead of one that stayed open
    30 seconds; such a connection that then closes reconnects without a backoff wait (while
    connecting the stream shows Connecting), but never sooner than one second after the previous
    connection started, so a server that answers and closes at once cannot cause a tight loop. A
    connection that closes without an event still counts as a failure. The waits are unchanged:
    1-2 s after the first failure, doubling to 60 s.
  - A page handler that throws on one event no longer ends the connection: the event is skipped
    with a console warning and the stream goes on. (It used to drop the connection and reconnect
    after a backoff wait; with `followSse()` alone it would end the stream.) A throwing state
    callback is caught the same way.
  - A 4xx other than 401, 403, 404, 408 and 429 (for example 400 or 410) now stops the stream with
    "This stream is not available"; it used to be retried forever.
  - `Retry-After` is honoured on 408 and 5xx as well as 429, at most the stream's longest wait
    (60 s); a longer one used to be honoured in full on a 429.
  - An event larger than 4 MiB (in a live stream or an agent preview) stops the stream with "The stream sent an event too large to read";
    the old parser dropped it and went on. In an agent preview such an event drops the connection
    and the preview reconnects with the same idempotency key, failing as "connection lost" after
    its reconnects.
  - An event with only an `id:` or `event:` line (no `data:`) now reaches a stream's handler with
    empty data, and an event's `id` is only the one it carries; no server HiveXUI reads sends such
    events and no handler reads `id`. The agent preview still reads only events with data.

## [0.15.0] - 2026-11-27

### Upgrade notes

- **Emberpath-alias agents need Magnus 3.5.0 or later.** New Agent with an Emberpath alias, **Resume
  with key** and **Set Emberpath key** send `emberpath_client_key`; Magnus 3.4.1 and earlier refuse
  a New Agent request that carries it (400 `VALIDATION_ERROR`) and have no Set Emberpath key route
  (404). A llama.cpp server agent is unaffected.
- **Create agent from definition needs ArdentStudio 0.8.0 or later and Magnus 3.5.0 or later** for
  an Emberpath-alias definition. ArdentStudio 0.7.0 refuses `emberpath_client_key` on
  `deploy-check` and `deploy` (400 `VALIDATION_ERROR`, shown as such), and without the key Magnus
  reports `SECRET_UNBOUND`. A codex definition is unaffected. Upgrade order: Magnus, then
  ArdentStudio, then HiveXUI.
- **Oathweave 2.7.0 or later** stays required for sign-in and re-authentication, as in 0.14.0.
- No migrations and no `runtime.json` change. Downgrading to 0.14.0 is safe.

### Added

- **New Agent asks for the Emberpath client key an Emberpath alias needs.** With an Emberpath alias,
  the Model step has a required **Emberpath client key** password field (not filled or remembered
  by the browser) with help on issuing one in Emberpath → API Keys and an **Issue a key in
  Emberpath** link that opens Emberpath's Issue key drawer, named for the agent, in a new tab. The
  key is sent as `emberpath_client_key` and dropped from the page as soon as the request leaves.
  Magnus's refusals show beside the field they are about: `EMBERPATH_KEY_REQUIRED`,
  `EMBERPATH_KEY_INVALID` and `EMBERPATH_KEY_FORBIDDEN` on the key, `EMBERPATH_ALIAS_UNAVAILABLE` on
  the alias, `EMBERPATH_NOT_EXPLICIT` as a server setting to fix. When **Resume** answers
  `EMBERPATH_KEY_REQUIRED` (the server no longer holds the key), the wizard asks for it again and
  **Resume with key** sends it.
- **Set Emberpath key** on an Ardent profile's page (Magnus ADMIN, llama.cpp backend) sets or rotates
  the key of an existing agent through Magnus's new `POST
  /ardent/installations/:nodeId/profiles/:name/model-credential`, then follows the operation
  (check, deliver the key, restart, wait for the agent), with Resume and the same error messages.
- Emberpath's **API Keys** page opens **Issue key** from a link with `?issue=<name>`.
- **Create agent from definition** in Studio. An agent template's page in the Gallery has a **Create
  agent** action. Its drawer installs that version as an agent definition through ArdentStudio:
  choose the node and profile ID, and bind the Emberpath alias when the definition names none.
  Magnus's preflight runs first (`deploy-check`), then the install (`deploy`), and the operation is
  followed until the agent is running. When the definition's model is an Emberpath alias, the drawer
  asks for the required **Emberpath client key**, using the field New Agent uses. The key is sent as
  `emberpath_client_key` with the check and the deploy, then dropped from the page. Magnus's
  refusals show beside the field they concern: `SECRET_UNBOUND` ("Emberpath key missing", or
  Emberpath refusing the key), `EMBERPATH_KEY_*` and `PREFLIGHT_FAILED` problems on the key, and
  `MISSING_BINDING` "model: …" and `EMBERPATH_ALIAS_UNAVAILABLE` on the alias. Other preflight
  problems are listed.

### Changed

- The vendored Magnus browser contract is re-synced from Magnus 3.5.0 (`5539f83`): the Emberpath
  client key on New Agent and resume, Set Emberpath key, and the `model-credential` operation kind.
- The vendored ArdentStudio browser contract is re-synced from ArdentStudio 0.8.0 (`02bf759`): the
  optional, write-only `emberpath_client_key` on `deploy-check`, `deploy` and `POST /agents`.

### Fixed

- Toasts no longer cover a drawer's or dialog's actions. After a step-up, the toast **Identity
  verified. Review and submit the operation again.** sat over **Generate key** in **Issue key**
  (and over the primary action of any drawer) until dismissed. With a drawer or dialog open, the
  outcome of a step-up (verified or cancelled) is now shown in it, beside its actions, in a polite
  live region with **Dismiss notice**, and focus returns to the action that asked once it is usable
  again; no toast repeats it. Other toasts move beside an open drawer, or above its actions where
  the drawer fills the screen. The empty toast stack no longer takes clicks meant for the page
  beneath it.

## [0.14.0] - 2026-11-27

### Upgrade notes

- **HiveXUI no longer signs in with a password through Emberpath.** A `mode: "legacy"` runtime (no
  Oathweave `identity`) now shows **Configure Oathweave browser sign-in** instead of a sign-in
  form. Suite installations already configure Oathweave and are unaffected; Cindertrace's local
  mode and its recovery sign-in are unchanged. The console's own upgrade panel with its password
  confirmation is gone; upgrades run on the installation controller as the panel describes.
- **Needs Oathweave 2.7.0 or later** for re-authentication (`prompt=login`, login tickets and the
  passkey-alone step-up) and the passkey sign-in. Emberpath's credential and policy changes use
  Emberpath 2.10.0's `POST /api/auth/step-up`. Against an older Emberpath its step-up challenge
  answers 404: renewing the Emberpath token still carries the new `auth_time`, which that Emberpath
  checks, so set no configuration. Emberpath 2.10.0 turns its Oathweave password relay off by
  default (`EMBERPATH_PASSWORD_RELAY=false`); this release never uses it. The vendored Oathweave
  browser contract is Oathweave 2.7.0 (`5758e94`).
- **Passkey sign-in** is offered when the browser supports WebAuthn and hidden after Oathweave
  answers 404 (`IAM_PASSWORDLESS_PASSKEYS=false`); nothing to configure.
- No migrations and no `runtime.json` change for suite installations. Downgrading to 0.13.0 is safe.

### Added

- **Sign in with a passkey** on the sign-in form and in the sign-in portal, for a normal and a
  forced (`prompt=login`, `max_age`) sign-in: Oathweave's passwordless sign-in with a discoverable
  passkey and user verification required. Passkey-only accounts can sign in without a password.
- **Verify with a passkey** in **Verify your identity**: a passkey alone re-authenticates the same
  session (Oathweave's step-up with a user-verified passkey), so passkey-only accounts can complete
  a re-authentication. The password and second-factor button is now **Password and passkey**.

### Changed

- A cancelled or timed-out passkey prompt says so instead of showing the browser's error.
- Step-up is an OpenID Connect round trip in the page (`prompt=login`, PKCE, the product's
  nonce, Oathweave's login ticket), the ID token is checked in the browser and, for Emberpath, on
  the server; every product's access token is then renewed. The password goes only to Oathweave.
  A cancelled verification shows a dismissible notice and the refusal `REAUTH_CANCELLED`.
- The sign-in portal honours `prompt` and `max_age`, repeats a forced sign-in with Oathweave's
  login ticket, returns **Cancel**, declined consent and `prompt=none` errors to the application's
  exact callback, and offers **Cancel and return to the application** on its sign-in form.

### Removed

- The Emberpath password sign-in (`/api/auth/login`), its multi-factor retry and its password
  re-authentication (`/api/auth/reauthenticate`), and the legacy upgrade panel that used them.

## [0.13.0] - 2026-11-26

### Upgrade notes

- Requests now time out. A request without its own deadline fails after 30 s for a read or 120 s for a write, and names its request ID. Streams, downloads, uploads and the Magnus and Studio clients keep their own deadlines. A product that regularly takes longer than that to answer now shows an error instead of a spinner.
- Session expiry is decided by Oathweave. A 401 from any product makes the console ask Oathweave whether the browser session still exists. If it does not, every tab returns to sign-in at the same address. An identity outage or a 5xx keeps the person signed in. Signing out in one tab also signs out the console's other tabs.
- Sign-out always ends the ChatterMost cookie session when ChatterMost is configured, from every tab.
- Pages no longer wait on Emberpath. The Emberpath store loads only on the pages that show it, so the sidebar counts for Emberpath pages appear once one of those pages has loaded.
- Error toasts stay until they are dismissed.
- The image's nginx serves `/version.json` with `Cache-Control: no-store`. An open tab reads it to offer **Reload** after an upgrade. A proxy in front of the image should not cache it either.
- New features need newer product releases. Against an older release each one stays hidden or shows that release's refusal, and nothing else changes:
  - Your own password and sessions (**Account security**) need Oathweave 2.5.0.
  - Emberpath multi-factor sign-in on the native console API needs Emberpath 2.7.0.
  - Cindertrace local sign-in with an authenticator code needs Cindertrace 0.10.0.
  - Studio project file delete, **Reindex project** and `file.deleted` need ArdentStudio 0.6.0.
  - Studio project **Members** and **Purge** need ArdentStudio 0.7.0.
  - The Skills **Registry release** panel needs HiveSkills 1.10.0.
  - Embermend **Accepted risk** (and accepting risk) and **Assessment profiles** need Embermend 0.5.0.
  - Emberpath **Adaptive** routing needs an Emberpath that has the adaptive routing routes.
- There are no migrations and no configuration changes. `runtime.json` is unchanged, and downgrading the image to 0.12.1 is safe.

### Changes

- End-to-end: `@hivemagnus/ardent-client` 3.4.0 (a devDependency, was 3.2.1) in the ARDENT-06 acceptance spec. Its follow is unchanged from 3.2.1. When the follow misses a journaled event, the spec now names the events it did not deliver and the last ones it did. Against Ardent 3.4 the follow misses the final event: Ardent's task stream reads the task's state after writing the events it read, so a task that settles meanwhile gets `task.done` before its last `state` event. That is an Ardent defect, and the spec keeps failing on it. Test tooling only; nothing to do when upgrading.
- End-to-end: the transfer recovery scenario (`lineage-recovery.api.spec.ts` 3) no longer skips. The fixture model answers a Lead Researcher asked for a "large survey map" with a deterministic SVG map of about 160 KB, and the scenario asks for it, waits for the revision and checks the ranged read, the joined digest and the 416. With `STUDIO_E2E_REQUIRED=1`, a scenario declared with `test.fixme` (interrupted execution, which needs a fault-injection hook) is now listed as not implemented and no longer fails the run. Any `test.skip` still fails it. Test tooling only; nothing to do when upgrading.
- The repository privacy checks (`scripts/check-private-data.sh` and `scripts/scan-secrets.sh`) now report a finding as `path:line: rule` and never print the matching text or the line around it, so a failing check cannot copy a private term or a credential into a public CI log. A path that itself contains a private term is shown as `(path redacted)`. Exit codes are unchanged, and `scripts/privacy-output.test.sh` (run in CI) plants fake values and checks they stay out of the output. Repository tooling only; nothing to do when upgrading.
- Dependabot now opens one grouped weekly pull request (group `hivemagnus`) for `@hivemagnus/*` package updates, so suite package bumps arrive together. Repository configuration only; nothing to do when upgrading.
- A tab left open across an upgrade says "HiveXUI X.Y.Z is available" with **Reload** (and **Later**) before anything fails. Each build writes `/version.json` (its version and the hashed entry script its `index.html` loads, derived from the bundle so builds stay reproducible); a visible tab reads it every five minutes and when it becomes visible again (at most once a minute), uncached and without credentials. The image's nginx serves `/version.json` with `Cache-Control: no-store`. A development server has no built entry and never asks.
- Session expiry is handled in one place. When Oathweave no longer knows the browser session (`/browser/session` or a new product authorization answers 401), every page and the fullscreen Studio return to sign-in at the same address, with "Your session ended", and the same page opens after signing in again. A 401 from any product asks Oathweave once whether the session still exists (one check for a burst of answers) and signs out only if Oathweave refuses it; an outage or a 5xx keeps the person signed in. The shared store and the Magnus and Studio clients use the same check, so an identity outage no longer signs them out.
- Account security: **Password** changes your own password with the current one (`POST /auth/password`). Oathweave applies its password policy, breach and reuse checks and ends your other sessions; the form never keeps the passwords after sending. **Your sessions** lists your own signed-in sessions (browser, address, start and end, "This session") and ends any other one after a confirmation (`GET /auth/sessions`, `DELETE /auth/sessions/{id}`, the Oathweave release after 2.4.0). Against an older Oathweave the panel says it cannot list them and points to IAM Sessions.
- An expired Oathweave password at sign-in opens password recovery on the sign-in form, saying why, instead of telling the person to ask an administrator. Oathweave has no signed-out password change, so a recovery code sent to the account's email sets the new password.
- IAM: the users list and the audit events say how much of the directory they show ("1–100 of 240 users", "1–50 of 1200 events") and page through it with **Previous** and **Next**, and the users list filters by username, email or display name on Oathweave (`search`). They were silently cut at 100 users and 50 events before. The overview's user count is Oathweave's total.
- Sign-out in one tab signs out the console's other tabs (a `BroadcastChannel` that carries only the fact, never a token or user detail). They forget their tokens and show the sign-in form, saying that the person signed out in another tab.
- Emberpath 2.7.0 multi-factor accounts on the native console API: the native sign-in and the upgrade's password confirmation read Emberpath's `401 MFA_REQUIRED`, ask for the authenticator or recovery code, and send the same request again with `mfaCode`. Against an older Emberpath nothing changes.
- Fix: sign-out always ends the ChatterMost cookie session when ChatterMost is configured. Before, it did so only from a tab that had itself opened chat since loading, so signing out from a reloaded tab, or from one that never opened chat, left the origin-wide chat cookie valid for up to 15 minutes. A tab that follows a sign-out in another tab, or whose Oathweave session ended, now sends the same best-effort logout.
- Pages no longer wait on Emberpath. The shared Emberpath store (providers, routing, keys, traces, audit, incidents and the other System pages) loads only when one of the pages that show it is opened, and only those pages show its spinner and its "N console sections failed to refresh" warning. Chat, Magnus, Cindertrace, IAM and every other page render at once. Upgrade note: the sidebar counts for Emberpath pages appear once one of those pages has loaded.
- The shared store refreshes every minute while one of its pages is on screen, pauses while the tab is hidden, and refreshes on return to a tab hidden for longer. "Synced … ago" and the panel ages keep counting instead of showing the age at the last render.
- Requests have a deadline. A request without its own signal fails after 30 s (reads) or 120 s (writes) without an answer, with "The product did not answer within 30 seconds" and its request ID, instead of a spinner forever. Streams, downloads, uploads and the Magnus and Studio clients, which set their own deadlines, are unchanged, and a body that has started to arrive is never cut off.
- Skills: a **Registry release** panel for administrators shows the HiveSkills version running and, when its update check is on, the newer release it found with its summary, new required settings, migration impact and notes (`GET /admin/updates`). **Export audit records** saves the registry's HiveAuditRecord v1 export (`GET /v1/audit/export`, 200 records a page, up to 20,000) as a JSON Lines file. Each page is checked against the contract.
- Contracts: the HiveSkills browser contract of HiveSkills main after 1.9.1 (`eb82b09`). It adds release advisories and publisher signatures, pinned releases, fleet-bound targets, the HiveEvent feed, the HiveAuditRecord export and the raw-archive upload query. HiveXUI still uploads releases as JSON, which every HiveSkills accepts; the raw `application/gzip` upload is not released yet.
- Fix: the incident aggregator's notes (one source's failure summary unavailable) no longer count as failed console sections; Incidents still lists them.
- Embermend: a **Readiness** panel says whether assessment and managed dispatch can run in your scope, how many targets are eligible and, in words, why not (`GET /readiness`). **Accepted risk** lists the recorded exceptions: findings, owner, expiry, compensating controls and rationale (`GET /exceptions`). With the `exception` permission you can accept risk for chosen findings until a date, after a confirmation that names them (`POST /exceptions`). **Assessment profiles** lists which profile each set of targets is assessed against (`GET /profile-assignments`). Each recommendation can **Download campaign report** (`GET /campaigns/{id}/report`, checked against the contract) as JSON. Every panel loads on its own and shows Embermend's refusal when it has one.
- Chat: the live connection reconnects with exponential backoff and jitter (about 1 s doubling to a minute, reset after a healthy connection) instead of every 3 s forever, and renews the chat session before each attempt. A chat session that cannot be renewed stops reconnecting and says to sign in again.
- Cindertrace sign-in (local mode and the recovery sign-in) with an authenticator code. Cindertrace main after #43 can require TOTP for a local account. When it answers 401 `totpRequired`, the form asks for the 6-digit code and sends the same sign-in again with it as `totp`. A wrong or reused code says so, and a sign-in limit (429) says when to try again. Contracts: the Cindertrace browser contract at Cindertrace main (`5a08e82`), which adds `totp` to the local sign-in request.
- The chat reconnect and the Magnus and Studio event streams use `@hivemagnus/hive-common/retry`'s backoff instead of their own copies.
- Accessibility checks (`npm run e2e:a11y`) now also cover:
  - The sign-in screen.
  - Studio: Projects, the Conversation Room, Review, Team Assignment and Agent Studio, against Studio fixtures.
  - Embermend.
  - Memories and memory operations.
  - A chat conversation.
  - Account security and Actors.
  - Emberpath traces, API keys and testing.
  - Eight pages again at 390 px, which must not scroll sideways and whose navigation drawer is scanned open.
- Accessibility: Studio's project switcher, **Files**, **Tasks** and **Decisions** buttons and the team canvas's role nodes give their visible words first in their accessible names (WCAG 2.5.3, label in name). Before, an `aria-label` worded differently replaced what is on screen, so speech control could not reach them by what they say.
- Studio: per-project **Members** for the project's owners. A Studio administrator is an owner of every project. A project is open to everyone linked to Studio, or only to listed Oathweave people and Oathweave roles, each as viewer, editor or owner. People are found with `GET /people`, and the list is saved with its revision (`GET|PUT /projects/{id}/members`). Refusals are worded:
  - A change made meanwhile (409 `VERSION_CONFLICT`) reloads the current list.
  - `MEMBERS_NOT_ALLOWED`, `OWNER_REQUIRED` and `SELF_LOCKOUT` each say what to fix.
  - `project.members.updated` re-reads the project.
- Studio: **Purge** on an archived project for its owners, typed-name confirmed (`POST /projects/{id}/purge` with `confirm_name`). Only Studio administrators (`ardentstudio:agents:admin`) may purge; anyone else gets Studio's 403, worded. Refusals for a project that is not archived, running tasks (listed), a file an agent portrait uses (agents named) and a name mismatch are also worded. A `project.purged` event closes the project in every open tab and returns them to the project list with a notice.
- Studio: a refusal for too low a project role (403 `PROJECT_ROLE_REQUIRED`) reads "You need editor access to this project for that; you have viewer access". A project Studio answers 404 for says it may not exist or that you are not a member.
- Contracts: the Ardent Project Studio browser contract at `f565d78` (ArdentStudio main after 0.6.1: project membership, `GET /people`, purge, `access` on project summaries, the `project.members.updated` and `project.purged` events). The membership and purge controls need that ArdentStudio release. Against an older Studio, summaries carry no `access`, so neither control shows.
- Accessibility: a **Skip to content** link is the first keyboard stop on the console, the Cindertrace-only console and Studio (WCAG 2.4.1). Every page names itself in the tab and history title, such as "Inbox · HiveXUI", "Conversation Room · Studio · HiveXUI" or "Sign in · HiveXUI" (WCAG 2.4.2).
- Accessibility: error toasts stay until dismissed and are announced as alerts; clicking their text no longer dismisses them, so a request ID can be selected and copied (WCAG 2.2.1). Other toasts still leave on their own, but their clock stops while hovered or focused. At most five toasts show at once.
- Accessibility: the Emberpath audit, traces and API Docs tables open a row's detail from a button in its first cell, as Magnus's audit does, so the drawers are reachable by keyboard.
- Smaller bundles. The fleet area chart is plain SVG instead of Recharts, and `recharts` is no longer a dependency. Its 360 kB chunk is gone, and the chart keeps its grid, axes, glowing lines and hover readout, with the latest values as its accessible name. Studio's project areas (Team, Room, Review, Agent Studio) each load when first opened, so the Studio module chunk goes from about 540 kB to about 130 kB and no chunk passes Vite's 500 kB warning. CI checks a size budget after the build (`npm run check:bundle`): at most 230 kB gzip for the first load (about 213 kB now) and 500 kB per chunk, with the pdf.js worker exempt.
- CI: third-party GitHub Actions in `ci.yml` and `release-image.yml` are pinned to commit SHAs, with the version in a comment, as `gitleaks.yml` already was.
- End-to-end: `STUDIO_E2E_REQUIRED=1` turns the real-stack harness into a gate. Missing Docker fails it, and so does any skipped spec (a reporter lists them). A stack that fails to start is torn down before the error. The Ardent client spec's "fixture model wrote no PNG" skip is now an assertion. A nightly and on-demand **Real-stack end-to-end** workflow builds the stack from every product's default branch and runs the harness that way, saving screenshots and container logs.
- End-to-end: console smoke specs against the real stack (`e2e/studio/console.ui.spec.ts`). They cover IAM users (the seeded administrator), Memories, the Skills catalogue and sign-out then sign-in again at the same page. A token past its lifetime is renewed on an in-page refresh without a new sign-in. Page errors and contract failures fail them. `STUDIO_E2E_ACCESS_TTL` sets the stack's Oathweave access token lifetime for a faster renewal check.
- End-to-end: the stack runs on a host whose user is not uid 1000, such as a GitHub runner. The model and bootstrap containers run as the host user (`STUDIO_E2E_UID`/`STUDIO_E2E_GID`, set by `stack.mjs`). With `STUDIO_E2E_SHARED_FILES=1`, set by the nightly workflow, the run directory and its throwaway keys and settings are readable by the product containers' own users. Oathweave's suite bootstrap and HiveMem's initial identity, which those products accept only as an owner-only file of their own user, are handed to the user each image runs as. The workflow's first run failed in bootstrap with `EACCES` on the owner-only state file. Its next run brought the stack up and found three spec problems, now fixed. The Studio **Tasks** and **Decisions** buttons are named by their visible words, such as "Decisions 0", and the specs no longer expect the old "Decisions, 0" label. The Ardent client spec insisted on Ardent 3.2.x, but the stack packs Ardent 3.4 from main; it now accepts 3.2 or later. The console spec's `Users` heading also matched the page's other `Users` headings.
- Accessibility: the mobile navigation drawer keeps Tab and Shift+Tab inside it while it is open, in the console and the Cindertrace-only console, which also gains Escape to close it.
- Accessibility: with `prefers-contrast: more` secondary text and control outlines are brighter (7:1 and 4.5:1) and glow, wash, grid and scanlines are dropped. Under forced colors (Windows High Contrast) the backdrop and scanlines are hidden and the current page, tabs, toggles, badges and status dots keep a visible system-color outline or fill.
- A bookmark or link to a page this installation does not have still opens the overview, now with a notice such as "Embermend isn't installed here" or "That page doesn't exist here".
- Errors name their request ID. Failures shown on product pages and in error toasts (Embermend, Skills, Chat, Account, Workspaces, Memories, Emberpath providers, keys, settings, testing and actors, IAM, Cindertrace, product access) and every "could not be loaded" panel now end with "(request …)", as the inbox already did. A request that timed out names the ID it sent.
- Fix: the API Docs runbooks cite real `./hive.sh` commands (`backup`, `rollback`, `doctor`, `tls-refresh`, `admin-access setup`) instead of `npm run` scripts that no product has (`rotate:secrets`, `deploy -- --rollback`, `audit:deployments`, `deploy:router`, `reset:admin`). The secret-rotation runbook, which had no supported command, became "Backup before a change".
- Studio: **Delete** on a project file, after a confirmation that says the file leaves the project and its knowledge. A file an agent portrait or a team role still uses is refused (`409 FILE_IN_USE`) with the agents and roles named. **Reindex project** in the Files drawer queues every reference file and link for HiveMem again (`POST /projects/{id}/reindex`) and says how many were queued. The project stream's `file.deleted` removes the file from every open page at once. Both actions need the next ArdentStudio release after 0.5.1; an older Studio answers them 404 and the page shows that refusal.
- Contracts: the Ardent Project Studio browser contract at `ccbbf80` (ArdentStudio main after 0.5.1: `DELETE /files/{fileId}`, `POST /projects/{projectId}/reindex`, the `file.deleted` event and the stream's `Last-Event-ID` resume). The readiness check's errors are now codes, which HiveXUI never displayed.
- Emberpath providers: **Discover models** in an existing provider's drawer asks the provider for its live model list and saves it to Emberpath at once (`POST /api/providers/{id}/discover`; operator overrides stay). The drawer then shows the stored models, and says how many were found, added, updated, unchanged and no longer listed. A provider kind without discovery shows Emberpath's refusal.
- Emberpath routing: an **Adaptive** tab turns adaptive routing on or off and sets its weight, window, minimum samples and latency target (`GET|PUT /api/routing/adaptive`, checked against Emberpath's `adaptiveRoutingSchema` before sending). It lists each measured provider's samples, success rate, latency, tokens and score adjustment. Writing needs `router:routing:write`. An Emberpath without the route shows that it has no adaptive routing.

## [0.12.1] - 2026-11-26

- Fix: one failing page no longer blanks the console. Every shell page and the fullscreen Studio sit behind an error boundary that keeps the shell working and offers **Try again** and **Reload console**. A tab left open across an upgrade, whose old hashed chunks are gone, reloads once to fetch the new build (`vite:preloadError` and failed lazy imports); if the fresh page fails the same way it shows "A new HiveXUI version is available" with a reload button instead of reloading again. The search palette and inbox bell fail quietly.
- Fix: an identity service outage at startup shows "The identity service is unreachable" with **Retry** (and the Cindertrace recovery sign-in where it is offered) instead of a sign-in form that could only fail. A signed-out session still shows the form.
- Fix: sign-out also ends the ChatterMost cookie session (`POST /api/v4/users/logout`, best effort, bounded to 3 s) before the Oathweave sign-out.
- Fix: Embermend asks for confirmation, repeating the objective, revision, target count and service impact, before **Approve**, **Reject**, **Start authorized work** and **Pause/Resume dispatch**.
- Fix: IAM and Embermend load their sections independently. One refusal or outage, such as on audit statistics or findings, names the section that failed and leaves the others on screen. A 401 while loading IAM returns to sign-in.
- Fix: a declined product consent prompt can be reviewed again without a full reload: opening a page from the sidebar or search, the Embermend, Skills and Studio refresh or retry controls, and a new **Retry** on Cindertrace pages that failed to load.
- Fix: the sign-in form no longer prefills `admin`, and an empty username or password cannot be submitted.
- End-to-end: the ARDENT-06 acceptance through Magnus (`e2e/studio/ardent-client.api.spec.ts`). `@hivemagnus/ardent-client` 3.2.1 (a devDependency) with `viaMagnus` against the stack's Magnus and an Ardent 3.2.0 agent: submit, follow while a test proxy drops the task stream twice (every journaled event once and in order), lineage with the caller's execution context, recovery reads, a 3 MiB artifact download reset a third of the way in that resumes with `Range` and `If-Range` and matches its SHA-256, and the documented error for a route outside Magnus's allowlist. Two defects it found are pinned to their current refusals: `viaMagnus` cannot use the console's `/api/magnus` base, and a follow that starts without a cursor is refused through the console ingress (an empty `Last-Event-ID`). `stackFetch` in `e2e/studio/support/stack.ts` is a `fetch` that trusts the stack's authority only.

## [0.12.0] - 2026-11-24

- Studio room: state chips for interrupted tasks. **Recovering** (Ardent continues the run under the same task), **Needs decision (effect unknown)** (held; counted among the blockers) and **Unknown outcome** (cannot be resumed), with paused, cancelled and failed unchanged.
- Studio room: a recovery panel on held tasks that shows the reason and only the decisions the backend lists, each confirmed with what it does to the interrupted call, sent once with an idempotency key (`POST /tasks/{id}/recovery`). It is hidden for a Studio without recovery and explains when the agent cannot take decisions.
- Studio room: the lineage drawer (`?lineage=`), from the originating request through hand-offs, reassignments and workflow steps to each Ardent attempt's model attempts (linked to their Emberpath traces), tool calls and artifacts. Old tasks show "No execution history recorded". It reads again on `task.recovery` and task events and after a stream reset.
- Studio room: a **Workflows** drawer for branch-and-join workflow runs: steps, needs, waiting and blocked reasons, and the node actions Studio offers (retry, skip, cancel run), live from `workflow.*` events.
- Deliverable Review: preview renditions shown inline with "Preview · original … PNG"; **Download original** streams with progress, resumes with `Range` up to five times after a dropped connection and saves only after the SHA-256 matches; the Receiving strip shows import progress, resumes and why an import failed; a Provenance panel (manifest 1.1) links to the execution history.
- Agent 360: an **Executions** tab with the profile's recent Ardent tasks through Magnus (state, recovery, root and parent), linked to the Magnus task view. Traffic gains an execution column and a **Linked to executions** view (Emberpath 2.6.0).
- Fix: the Agent 360 Traffic outcome badge reads Emberpath's `SUCCEEDED`, `FAILED`, `DENIED` and `STREAM_FAILED` (every trace showed as failed before).
- Fix: the Magnus Ardent profile page lists artifacts the agent registered (`artifact_registered`), not only research briefs, and downloads through artifact transfer v2 (`/content`, Magnus 3.3.0) with the real type and file name when the profile offers it, checking the digest before saving.
- Magnus Ardent overview: the agent dependency report (`GET /ardent/dependencies`): HiveMem, HiveSkills and Emberpath as usable, missing, unsupported or awaiting configuration, with where each was found, and **Check again**.
- The project stream reads Studio 0.5.0's `task.recovery` and `artifact.import.progress` events (in its contract).
- Contracts: the Magnus browser contract at `4894bfb` (the contracts of Magnus 3.3.0: agent dependency report, studio level 4), the Ardent Project Studio browser contract of Studio 0.5.0 (`633b572`: workflow runs, task recovery and lineage, renditions, resumable imports, template definitions) and the Emberpath model administration contract of Emberpath 2.6.0 (`7cd32f8`: trace execution fields and attempts), with Emberpath 2.6.0's NOTICE in `notices/`. The Studio and Emberpath files have the same bytes as the `4e232cb` and `689b513` exports used during development. The fields Studio 0.5.0 added to tasks, revisions and imports are read as optional, so the room and Review keep working against an older Studio. Ardent's task list, recovery and lineage, which no browser contract describes, are read leniently. `@hivemagnus/hive-common` ^0.6.0 (`/artifact` `selectRendition`, `/execution`).
- End-to-end: scenario stubs for build-plan verification 1-4 and 10 (`e2e/studio/lineage-recovery.api.spec.ts`), skipped on a stack whose agents run Ardent before 3.2.0.

## [0.11.0] - 2026-11-20

- Installed software (`/?page=software`, linked from the Installation overview for administrators): the signed release's version and manifest digest beside each host's activation receipt, and every component's pinned version and image digest beside the image digest, state and health its host last reported (recorded by `hive.sh` in the Hive Registry). A digest that differs from the pin is flagged whatever the version label says. For Magnus, the page reads Magnus's installation report: its running version against the pin, whether it is a native npm install, and every dependency npm resolved differently from the lock the signed build used, such as `effect` 3.20.0 where the signed lock has 3.22.1. Host agents are counted against the pinned version.
- The Hive Registry is a signed-in product (`hive-registry`, prefix `/api/registry`, Oathweave client `hivexui-registry`) for the inventory read only; its public reads stay anonymous. The UI enables it when the Registry's public product entry announces `inventory.v1` (Hive Registry 1.4.0), so `runtime.json` does not change. Without it the page says to upgrade and run `./hive.sh console-clients add`. Against a Magnus without the report (404) the Magnus panel says so and the rest of the page still shows.
- Contracts: Hive Registry browser contract 4 (`inventory.v1` capability, Registry 1.4.0) and its new inventory contract; the Magnus browser contract of Magnus 3.2.0, which adds the installation report (`GET /system/installation`).

## [0.10.3] - 2026-11-20

- Chat: vendor ChatterMost 0.7.1's browser conversation contract. Requests the product now refuses, such as reaction names with path, query or markup characters and over-long profile, channel and post fields, are stopped in the browser with the contract error. Reaction removal builds its path in one tested helper that encodes every segment.

## [0.10.2] - 2026-11-18

- Fleet: Submit test sends a UUID as the Ardent task ID. The task can run and use the profile's HiveMem tools.
- Security: require nginx 1.30.7 or later in the console image and remove unused dynamic modules tied to the older base package.

## [0.10.1] - 2026-11-18

- Security: require `@hivemagnus/hive-common` 0.5.1. Its error reader cleaned a product's error code with a regex that was quadratic on a code of many underscores between two other characters (`a___…a`), so one hostile or broken error answer could stall the tab for seconds. The code is now cleaned in linear time; a regression test reads such a code of 100,000 underscores. A malformed request ID in an error body is now dropped in favour of the response header or the ID HiveXUI sent (hive-common 0.5.0).

## [0.10.0] - 2026-11-17

- Cindertrace sign-in without Oathweave. A `mode: "local"` runtime (Cindertrace only, no identity) signs in with Cindertrace's own API sign-in and shows only Cindertrace's pages, including the investigation lab. On a suite installation with Cindertrace, the sign-in page offers a Cindertrace recovery sign-in for when Oathweave is unavailable; the choice lasts for the tab. Requests to products the runtime does not configure are refused in the browser.
- Cindertrace: label the four suite audit exports Cindertrace collects (HiveMem, HiveSkills, Ardent Studio, Embermend) and attribute them to their products on the Sources page.
- Cindertrace: one vendored browser contract. The lab pages read `contracts/cindertrace` instead of an older copy under `src/modules/security/contracts`, and the contract is refreshed to Cindertrace's current export, which adds the HiveAuditRecord schema.

## [0.9.2] - 2026-11-15

- Magnus: keep the software card's description readable in narrow columns by placing **Check versions** below the heading.
- Magnus: **Check versions** and **Read update cache** use the node's bounded read-only software diagnostic (Magnus 3.1.0, `GET /api/v1/nodes/:nodeId/software`) instead of dispatching shell commands. Pending updates show their cached source and repository refresh time. Reading either status is available to node viewers.
- Magnus: against a Magnus server without the route (404) or a node agent older than 3.1.0 (Magnus answers `409 SOFTWARE_STATUS_UNAVAILABLE`), the card says the software status is unavailable and to update Magnus and the node agent, and sends nothing else. A node that cannot be read for the moment (`503`) shows Magnus's own message instead. A mixed fleet therefore shows older agents as unavailable rather than failing.
- Update the vendored Magnus browser contract to Magnus 3.1.0 (`49f720d`), including the typed software metadata response and read-only route. The file has the same bytes as the `390fdb2` export used during development.
- End-to-end: a node software spec reads the software status through the console ingress, checks it against the contract, presses **Check versions** on node detail, and confirms that neither read dispatched a command.
- Magnus: refresh the Ardent profile list when New Agent finishes successfully. The completed wizard stays open with its **Open profile** button, and the new profile appears below it without navigating away or showing a stale empty-list warning.
- Studio: let the visible brand text label the home link, so speech control can identify the link by what it says on screen.
- Recommendations: give the labeled recommendation list and remediation progress valid semantic roles for assistive technology.

## [0.9.1] - 2026-11-15

- Magnus: Upgrade agents offers **Allow major upgrade** (`allowMajor`, Magnus 3.0.1) to ADMIN against a Magnus that reports 3.0.1 or later. Turning it on asks first, and the confirmation explains the stepping stone (2.10.x → 2.10.3 → 3.x, with `magnus-server agents upgrade --to 2.10.3` for the first step) and the major-upgrade authorization the server signs with its server key for each node, version change and tarball, valid for one hour, which the agent verifies against a server key it pins (so the node needs a bound node key). The drawer then reads eligibility with `allowMajor=true`, sends `allowMajor` with Check and with the run, says in the run confirmation how many selected agents cross a major, and marks a rollout that allowed it ("major upgrades allowed"). The option resets each time the drawer opens; turning it off needs no confirmation.
- Magnus: the agents an allowMajor read holds back are listed by code with Magnus's cause and remedy: `MAJOR_NEEDS_STEPPING_STONE` (older than 2.10.3) and `MAJOR_NEEDS_NODE_KEY` (no active node key). `SELF_UPGRADE_MAJOR_UNAUTHORIZED` and `SERVER_KEY_UNAVAILABLE` show their cause and remedy wherever upgrade codes are shown, and a retry picks up a node refused with them; `MAJOR_VERSION` and `SELF_UPGRADE_REFUSED` carry Magnus 3.0.1's new remedies. Against a Magnus before 3.0.1 the drawer keeps its manual major-version notice and offers no option; a non-ADMIN reads that an ADMIN can include those agents.
- Magnus: the upgrade problem codes now come from the vendored browser contract, which carries Magnus's table, instead of a separate copy, so they follow each contract import.
- Update the vendored Magnus browser contract to Magnus 3.0.2 (`c9eb1ac`): `allowMajor` on the upgrade run, the eligibility query and the start request, the four new upgrade codes, and the new remedies for `MAJOR_VERSION` and `SELF_UPGRADE_REFUSED`.
- End-to-end stack: needs Magnus 3.0.0 or later and writes no shared node key (`NODE_MANAGER_SECRET`, `RESULT_SIGNING_SECRET`, `COMMAND_RECONCILIATION_SECRET`) for the server or the agent. The bootstrap registers the node and the stack binds its key with the one-time enrollment token (`magnus-agent enroll --token-file -`, the token on standard input only). Magnus starts with `NODE_AUTH_MODE` unset, so its start-up guard runs on every start, and the bootstrap checks that the node-credentials summary reports the default enforce mode with no blocker.
- End-to-end stack: the node container gives the `ardent` account `~/.local/share`. Since Magnus 2.10.0 the agent stages an Ardent package beside `~/.local/share/ardent` without creating parent directories, so the package install failed on a fresh node.

## [0.9.0] - 2026-11-14

- Magnus: read Magnus 3.0.0's fleet summary (per-node credentials, phase 3: enforce by default). The Node credentials panel says whether the mode is set in the server's environment or the default (`modeExplicit`), and the mode badge reads "(set)" or "(default)". An explicit `compat` or `warn` that Magnus marks deprecated (`modeDeprecated`) shows a warning at the top of the panel with Magnus's own `deprecationNotice`. The readiness line says that enforce is reached by removing `NODE_AUTH_MODE` (enforce is the default), and to keep it set while a blocker remains.
- Magnus: show the server key rotation from the summary (`serverKeyRotation`): the active and staged key fingerprints, how many keyed agents pin each, the replaced key with the end of its grace period, the retired keys, and the next step (wait for the pins, promote, retire). Rotating the server key is not a browser route, so the panel shows the API and `magnus-server node-auth server-key` steps as text, with no buttons.
- Magnus: name the new enforce blocker `AGENTS_NEED_UPGRADE` in plain words: upgrade these agents (2.10.0 or 2.10.1) to 2.10.2 or later.
- Magnus: in enforce mode, Reset on node detail stays disabled and says why: Magnus 3.0.0 refuses it (also in its default enforce mode), Revoke still works, and moving a node back to the shared secret needs an explicit `NODE_AUTH_MODE=compat` on the server first.
- Magnus: against a Magnus before 3.0.0, which sends none of these fields, the panel and node detail read as before.
- Magnus: node detail holds Reset back until it knows the server's node-auth mode. While the fleet summary is being read, Reset is disabled with "Checking node-auth mode…"; if the summary cannot be read, Reset stays disabled, says that Magnus refuses it in enforce mode, and the reset step is shown as CLI and API text. Revoke is unchanged.
- Update the vendored Magnus browser contract to Magnus 3.0.0 (`2474701`): the 3.0.0 summary fields, the server key rotation read model and the `AGENTS_NEED_UPGRADE` blocker. The contract has the same bytes as the Magnus main `dbef84d` export used during development.

## [0.8.0] - 2026-11-14

- Magnus: administrators can list, revoke and reset a node's keys on node detail (Magnus `c158e8c` and later, which publishes these as browser routes). The Node credential card lists every key with its fingerprint, status, origin, creation and last use. Revoke and Reset open the shared confirmation, which says in plain words what follows before anything is sent (revoke: the agent is refused until the node is enrolled again or reset; reset: the node is accepted with the shared secret again and binds a new key by itself while the automatic upgrade window is open), and takes an optional reason (up to 500 characters, counted) for Magnus's audit log. Each confirmation sends one request with its own idempotency key. Magnus's answer stays on the card, and the node, its keys and the summary are read again. Reset is not offered in enforce mode, and Magnus's refusal codes (`NODE_CREDENTIAL_NOT_FOUND`, `NODE_AUTH_ENFORCED`, `DUPLICATE_REQUEST`, `VALIDATION_ERROR`, `FORBIDDEN`) are shown as operator messages. Rotating a key and issuing an enrollment token stay CLI and API steps. Operators and viewers see no key buttons, and the key list is not requested for them.
- Magnus: rejecting a pending key binding takes the same optional reason, sent to Magnus with the rejection.
- Magnus: against a Magnus that answers the key list with 404 (an older release, or an ingress without the routes), node detail shows the CLI and API steps as before, without an error.
- The shared confirmation dialog can hold a field, such as a reason, inside its focus loop; focus still starts on Cancel.
- Update the vendored Magnus browser contract to Magnus `c158e8c` (node key list, revoke and reset as ADMIN browser routes, with their reasons and consequence fields).
- Magnus: show per-node credentials (Magnus 2.10). The Nodes list has a Node key column (own key, shared secret, key revoked, or awaiting approval), and node detail has a Node credential card with the key fingerprint (administrators only), how the key was bound, when it was bound and last used, whether the agent signs its evidence, and how often the shared credentials were still used for the node, per channel.
- Magnus: a Node credentials panel on the Nodes page (administrators and operators) shows the fleet's progress towards `NODE_AUTH_MODE=enforce`: the mode, the server key fingerprint, the automatic upgrade window, counts, recent use of the shared credentials, and each blocker with what to do about it. The Magnus fleet overview raises waiting bindings, revoked keys and an unreadable server key, as it does Tailscale renewals.
- Magnus: administrators can approve or reject a key binding Magnus refused for its address, behind the shared confirmation that shows the key fingerprint, the host name the agent claims, the address it called from and the recorded address. The summary and the list are read again afterwards.
- Magnus: node detail has a "Check a downgrade" tool (administrators and operators) that asks Magnus whether an older agent version keeps the node key, and shows the steps for `reset-credentials` and `enroll-instead`. Rotating, revoking, resetting and re-enrolling a key are not browser routes in Magnus yet, so node detail shows their CLI and API steps as text.
- Magnus: all of this stays hidden against a Magnus without per-node credentials (no `nodeCredential` on a node, or a 404 from the summary route), without an error.
- Update the vendored Magnus browser contract to Magnus `782d14a` (per-node credential read models, the node credential routes and the HiveEvent feed schema).
- Providers: keep stored credentials with the server they were entered for. When the base URL of a provider is changed to another server (a different scheme, host or port), the form says so in plain words and asks for the auth secret and any hidden default header values again before it saves; a path change on the same server asks for nothing. Emberpath enforces the same rule from its next release, and its refusal codes (`provider_origin_change_requires_secret` and related) are shown as operator messages. The check also runs against older Emberpath releases, which did not enforce it.
- Providers: handle default headers Emberpath no longer shows. Values that may be credentials arrive as `[redacted]`; leaving one in place keeps the stored value, and the form refuses to send `[redacted]` for a header that has no stored value, so a stand-in is never saved as if it were real. The Auth Secret hint says whether a secret is stored.
- Settings: after a configuration import, name the default headers whose values the file did not contain and that have to be entered again.
- Read the stable `code` Emberpath sends beside a text error message; it was reported as the status default.
- Update the vendored Emberpath model administration contract (hidden-credential read fields, write refusal codes, import result, base URLs without user info, the `v1.decisions` route kind, trace paging). Providers that list `v1.decisions` among their routes, as `OPENAI` providers do since Emberpath 2.4.0, can be read again.
- Report a success answer HiveXUI cannot read as one operator message ("Emberpath answered in a format this version of HiveXUI cannot read.") with its request ID, instead of the schema library's issue list or a JSON parser error. This covers the Emberpath, Oathweave, HiveSkills, HiveMem dashboard, Embermend and incident-summary clients, which now raise the shared `HiveContractError`; after a change it says the change was sent and to refresh.
- Report a gateway error page at sign-in by its status ("Oathweave could not be reached (HTTP 502). Try again in a moment.") instead of "Unexpected token '<'".
- Link the Codex device authorization page on Providers, and release notes on the legacy update panel, only when the address the product sent is http or https; anything else is not rendered as a link.
- Stop the inbox from showing "Couldn't reach" for every product for up to a minute after returning from a fullscreen product (Studio) that was opened while feeds were still being read; it now asks again at once.
- Announce a failed sign-in to screen readers (`role="alert"`).
- Keep a copy button quiet when the browser has no clipboard or refuses the write, instead of raising an unhandled error.
- Show "Sign in again to continue this conversation" in chat only when the session check is refused, not when one check fails to get through.
- Pin the vendored contracts to released product tags: the Magnus browser contract to Magnus 2.10.0 (`32417a3`) and the Emberpath model administration contract to Emberpath 2.5.0 (`b9c7568`), both with the same bytes as before; the Oathweave browser contract and OpenAPI reference to Oathweave 2.3.0 (`d2ac3c0`), whose browser schemas are unchanged and whose OpenAPI document adds the browser OpenID discovery route and schema, the `authLimitsRelaxed` flag and a description of the code exchange rules.

## [0.7.0] - 2026-11-12

- Search records from the command palette (Ctrl+K) beside screens: Magnus nodes and Hermes agent profiles, Ardent Project Studio projects, HiveMem memories, Cindertrace cases, Emberpath traces by exact trace or request ID, HiveSkills skills, and Oathweave users and clients. Each source is asked only when its product is installed and configured and the person's role can read it, using the released browser contracts HiveXUI already vendors; a refusal (401 or 403) hides it silently. Lists without a server-side search (Cindertrace cases, Hermes profiles, the HiveSkills catalog, Oathweave clients, recent Emberpath traces) are read and filtered in the browser, so the query is not sent to them.
- Wait 200 ms after typing and need at least two characters. Each source has 1.5 seconds; results join as each answers, grouped by product, with "searching…" beside a product still answering and a quiet "Couldn't search" line for one that failed. Each source shows at most five records, with "See all" where the product's page takes the query (Studio projects, HiveMem memories). Every result opens an address from the route table; agents open Agent 360. Arrow keys move across groups, and the result count is announced to screen readers.
- Add the Studio project page (`/studio/p/<projectId>`) to the route table, so `linkTo('ardentstudio', 'project', { projectId })` addresses it.
- Let a background read skip the verification prompt: `quietApiFetch` returns a refusal that needs step-up as the 403 it is. Palette search uses it.
- Add the Setup page (`/?page=setup`): the first-run checklist the Hive Registry records on the installation (`setup` on `GET /v1/installation`) after an install or upgrade. Each item shows its title, status (pending, done or skipped), its `./hive.sh` command with a Copy button, and its docs anchor as text, since the runtime configures no public docs address. Items with an ID or check HiveXUI does not know show the same way, without a check. HiveXUI never writes the checklist.
- Check three items HiveXUI can read for itself, through `quietApiFetch` so no verification prompt opens: `magnus.agent` (an online Magnus node reports a running agent; the Registry gives no host to match, so any node counts and the page says so), `oathweave.console-client` (every Oathweave client in runtime.json exists and is active) and `iam.first-admin` (an active `SUPER_ADMIN`, `SUITE_ADMIN` or `admin` account other than Oathweave's oldest, the initial operator). A pending item a check finds in place shows "Looks done" with the command that records it: `./hive.sh post-upgrade`, or the item's own `./hive.sh setup done` command. A refusal or failure says it could not check.
- Show administrators a Setup nudge in the header with the number of pending steps; it is hidden when nothing is pending or the Registry records no checklist. The page and the nudge are for administrators only (a `*` grant, or the `admin`, `SUPER_ADMIN` or `SUITE_ADMIN` role).
- Vendor the Hive Registry browser contract version 3 from Hive (`services/hive-registry/src/browser-contract.ts` at bceea1a), which adds the setup checklist. A checklist, or one of its items, that HiveXUI cannot read is dropped without failing the installation read.

## [0.6.0] - 2026-11-12

- Add the suite inbox: one list of notable events from every installed product that announces a HiveEvent v1 feed (`events.v1`) in the Hive Registry, read through each product's browser prefix with the shared transport. Events are validated with `@hivemagnus/hive-common/contracts`, deduplicated by ID and shown newest first; an invalid event is dropped without losing the rest of its page. It replaces the Magnus-only notification bell: the header bell shows the unread count and the newest events in a drawer, and the Inbox page (`/?page=inbox`) filters by product, severity and read state.
- Keep a last-seen position per person and product in local storage; "Mark all read" advances it. Magnus events also follow Magnus's own read flags, matched by the notification ID in `sourceRef`, and "Mark all read" marks them read in Magnus. With storage blocked, marks last until the page reloads.
- Poll every 60 seconds while the tab is visible. Each product has 5 seconds; one that fails or times out shows a "Couldn't reach" row and never holds up the others.
- Link an event only to a page the route table knows and this installation shows; any other path is shown as text.
- Open the Embermend recommendation named by `?plan=<id>` or `?campaign=<id>`, the addresses Embermend's events link to.
- Read the optional `capabilities` object on Hive Registry products and connections from the vendored Registry browser contract. A product whose `events.v1` path is unusable keeps its place in the catalog and serves no feed.
- Vendor the Hive Registry browser contract version 2 from Hive's own export (`services/hive-registry/src/browser-contract.ts`), replacing the hand-written local pin. It adds product capabilities; the check now verifies its source path, revision and checksum like the Magnus and Cindertrace contracts.
- Require `@hivemagnus/hive-common` 0.4.0.

## [0.5.0] - 2026-11-12

- Add Agent 360 at `/agents/<magnusNodeId>~<profile>`: one page for one agent, with a tab per product. Overview shows the agent's identity from Magnus (`GET /api/v1/agents/:agentRef/identity`) with its node and profile; Memories, Projects, Cases, Traffic and Skills list what HiveMem, Ardent Project Studio, Cindertrace, Emberpath and HiveSkills hold for it. Each tab says when its product is not installed, when the agent has no HiveMem actor to match by, when the product release cannot filter by agent, and when the product refuses this account; a release that ignores the filter is detected and its unfiltered answer is never shown as this agent's. Every tab is filled with Magnus 2.7.0, HiveMem 1.5.0, Ardent Project Studio 0.3.0, Cindertrace 0.4.0, Emberpath 2.2.0 and HiveSkills 1.5.0 or later.
- Link to Agent 360 from the Magnus Ardent profile and Hermes profiles pages, from Agent Studio and the room's agent card, and from Cindertrace case entities of type `agent` that carry an `agent-ref` alias. `linkTo('agents', 'agent', { agentRef })` builds the address.
- Let the Memories page keep one agent's memories with `?agent=<actorId>` and an Agent field, using HiveMem's `agent_id` filter.
- Refresh the vendored contracts: the Magnus 2.7.0 browser contract with agent identity, HiveMem 1.5.0 (`agent_id` in memory search), and Ardent Project Studio 0.3.0 (`agentRef` on the project list).

## [0.4.0] - 2026-11-12

- Read every product's error answers, including the suite error envelope, through `@hivemagnus/hive-common/errors`, so failures show a consistent message and keep the product's code, details and request ID.
- Send an `x-request-id` with every API request and keep the answer's request ID on the error, so a failure can be quoted and traced.
- Accept ingress product names (`/api/oathweave/...`) as API paths beside the older logical aliases, which remain for legacy recovery runtimes without product prefixes.
- Present every product section through the shared UI kit, now including data tables, tabs, pagination, filter bars and menus, with framed tables, page headers and consistent empty and loading states.
- Confirm destructive actions, including IAM, actor, memory and chat deletions, in the shared confirmation dialog instead of the browser prompt.
- Give each audit and incident page a product-qualified name in the sidebar, breadcrumb, command palette and page header.
- Derive the sidebar, command palette, breadcrumb, page titles and deep links from one typed route table. Every existing address opens the same screen.
- Render the Cindertrace pages as client components listed in the sidebar. A refresh after an action keeps the page and its message on screen.
- Serve suite and legacy runtimes from one installation overview, and split the IAM page into one view per section without changing its behaviour.
- Check pages for serious and critical WCAG 2.1 A/AA violations with axe against a mocked runtime, and fix the accessible names and keyboard access it found.
- Give the Magnus fleet timeline and data retention their own pages again (`/fleet/fleet-timeline`, `/fleet/retention`) with sidebar entries, sharing their panels with Fleet readiness. The timeline links an event only to a page the operator's role and the Hermes setting allow, and retention lists the tables nothing purges.
- Bring the agent upgrade drawer up to date with the old dashboard: how many agents are ready, a notice for agents on another major version, an explanation when none can be upgraded, and the previous rollout folded away. Unavailable agents keep readable reasons instead of being dimmed.

## [0.3.0] - 2026-11-12

- Add concise Embermend recommendations, scoped decisions, pause controls, evidence links and durable outcomes through the existing suite identity.

- Accept the product-owned deployment resource binding contract, preserving global deployment identity independently of host-local Magnus resource names.

- Show retained versus settled execution ownership, provide scoped operator observation of original jobs, and require recovery authority before starting recovery plans. Observation reads the original operation and never repeats dispatch.

- Show independent source and runtime remediation outcomes, preserve unknown exposure and mitigation, and require every applicable recorded dimension before claiming verified security.

## [0.2.8] - 2026-11-11

- Build on patched Node.js 24.22.3 for upstream TLS and HTTP/2 security fixes.

## 0.2.7 - 2026-11-11

- Observe dispatched command statuses and selected output until their terminal result, retrying reads without redispatching work and stopping when the view closes.
- Use the registered uptime diagnostic and its 60-second budget in the quick action; explain custom-budget outcome review before dispatch.
- Explain that Ardent profiles must be stopped before a package update and started after verification.

## 0.2.6 - 2026-11-10

- Require Alpine libxslt 1.1.43-r4 or newer, including fixes for CVE-2026-9947 and CVE-2026-87636.
- Execute and scan each native image before publication, including unfixed HIGH/CRITICAL findings, retain raw reports and verify the published runtime matches the scanned candidate.

## 0.2.5 - 2026-11-10

- Command results refresh the displayed status from the same server response, including pending, failed and timed-out commands.
- Fresh Studio readiness explains how to install or start its first Ardent agent while preserving dependency failures and access denials.

## 0.2.4 - 2026-11-09

- Command dispatch offers a finite timeout and binds it to the approval dialog.
- Cron Jobs supports creating, pausing and resuming finite managed UTC schedules on enrolled
  nodes, with explicit expiry, execution budgets and increasing revisions. Expired authority is
  shown clearly, and viewers receive status without write controls.

## 0.2.3 - 2026-11-09

- API-key privacy controls use the reviewed Emberpath 2.0.3 contract, which accepts metadata-only
  traces. Metadata examples use supported fields and explain where custom labels belong.

## 0.2.2 - 2026-11-09

- A signed-in user without an Emberpath identity can use other products without a misleading
  console-wide Unauthorized warning. Router reads remain disabled; session expiry and service
  failures remain visible.

## 0.2.1 - 2026-11-09

- The installation overview probes Ardent Project Studio at the versioned readiness route from
  its public contract, fixing a false failure after a full-stack installation.

## 0.2.0 - 2026-11-08

### Added

- Ardent Project Studio, a fullscreen page at `/studio` for the `ardentstudio` product (runtime
  product, `/api/ardentstudio` transport prefix, readiness row and a Studio sidebar section shown
  only when it is installed). It renders outside the console shell with its own top bar, project
  switcher, Files and links drawer, connection state, per-area help and a Close Studio button that
  returns to the page it was opened from. Every page waits behind a Magnus check for at least one
  Ardent agent; a Magnus ADMIN can open New Agent from that check. The ArdentStudio browser
  contract is vendored with provenance and a check (`contracts:ardentstudio:import`).
- Studio projects: a home with real project summaries, search, Active, Archived and Needs review
  filters, open question and review badges, active tasks and the last activity line, followed live
  from the project event streams. `/studio/new` creates a project from a brief, deliverables, file
  and link references with their HiveMem indexing state and retry, and a starting team from a
  template, another project or blank. "Propose a team from the brief" asks the coordinator or a
  chosen agent and shows the proposal as a diff that is applied only on Accept.
- Team Assignment: a canvas, Workflow and Table view over one draft team, with role cards, four
  relationship styles, auto-layout, a full keyboard model, a role inspector, agent binding and
  New Agent in a drawer, validation, Publish, reassign, and a work-aware role delete with Undo. The
  template Gallery lists team and agent templates with versions, Use, Customize, Duplicate as
  variant and Archive, and offers a newer pinned version as a per-change diff.
- The Conversation Room: an isometric room drawn in SVG beside the transcript, fed by the agent
  activity the ArdentStudio service derives with a live speaking overlay. Replies stream as
  Markdown and are replaced by the stored message. The composer has recipients, mentions, threads
  and attachments; clarification and decision cards, discussions, Tasks and Decisions drawers,
  layout editing, keyboard navigation, a screen reader roster and throttled announcements.
- Agent Studio at `/studio/agents/:agentRef` and per project: identity and presentation, SOUL.md
  and IDENTITY.md with history, skills and provider settings, project knowledge and private
  memory, a per-person draft with a streaming preview and Apply with per-part results (including
  `activation_required` and Magnus refusals), development records with comments, the HiveMem
  credential Magnus renews, and installs of HiveSkills catalog skills. Ardent profile pages link to
  it with Open in Studio.
- Deliverable Review: deliverables with review status, revisions checked against their SHA-256,
  previews for Markdown, text, images, PDF and DOCX, compare views, anchored comments, revision
  requests to the producer role, Accept, Request changes, Reject, Mark final and export packages.
- Magnus: a New Agent wizard for Ardent profiles (node, profile, SOUL.md and IDENTITY.md, model,
  skills, required HiveMem, review and a deploy checklist that follows the operation with resume
  on failure), Enable HiveMem for existing profiles, the HiveMem credential state and renewal times
  on profile pages, a HiveSkills catalog picker on the profile Skills tab, and the Ardent command
  owners holding a node with reconciliation of an action whose outcome is unknown (ADMIN only).
- `docs/STUDIO.md` and end-to-end acceptance scenarios (`npm run e2e`) against a stack built from
  source.

### Fixed

- Skill lists and Agent Studio drafts take a skill's enabled state from the saved configuration and
  say when it applies after a restart; Ardent reads refused with 429 wait out `Retry-After`.
- New Agent accepts nodes whose agent reports a later Studio bridge level.
- The Magnus console no longer sets a timeout for the removed Ardent profile import action.

## 0.1.1 - 2026-11-05

### Security

- Serve from `nginxinc/nginx-unprivileged:1.30.6-alpine` (nginx 1.30.6 stable on Alpine 3.24),
  pinned by digest, in place of `1.29-alpine`. The 1.29 line has no newer image. The image build
  applies current Alpine fixes and removes curl and libcurl, which nothing in it uses. 0.1.0
  scanned at 1 critical and 49 high findings with fixes available, from curl, libcurl, OpenSSL,
  c-ares, brotli and others in the base. A Trivy 0.70.0 scan of this image finds no high or
  critical findings, fixed or unfixed.
- Send the Content-Security-Policy, `X-Content-Type-Options` and `Referrer-Policy` headers on every
  response. The console page, its assets and `runtime.json` went without them, because a location
  that set its own `Cache-Control` dropped the server's headers. Only `/health`, `/api/` and error
  pages had them.

## 0.1.0 - 2026-11-05

First release of the HiveXUI console image.

- Use the Hive Registry as the source of what is installed: a section shows only for a product that
  `runtime.json` configures and the Registry lists. An unreachable, malformed or empty Registry falls
  back to `runtime.json` with a warning on the overview, and the portal and sign-in never wait on it.
- Show the installation ID on the Hive overview, and each installed product's documentation,
  repository, license and native API URLs there and on API Docs. Add a required `Registry` row to the
  readiness checks. The browser contract is pinned locally until Hive exports one.

- Give the whole console the Magnus look, as its one theme: near-black surfaces, neon cyan and
  magenta, saturated status colors that glow, a grid backdrop, and display headings and labels in
  mono. The light theme, its toggle and the operating system preference are gone for now; tokens
  stay semantic so a light theme can return without touching components.
- Bring stat tiles back to the old console's shape with tone-colored figures and gradient or
  trend footers, and give the Hive, Emberpath Routers and Cindertrace overviews a radar and gauges
  from real data.
- Group the sidebar by product, with Magnus next to Hive as one product with sections. Only the
  current product is open until someone opens another, and the choice is remembered. Add the hover
  sheen and the indicator that springs to the active page.
- Replace the top bar's title stack with a terminal breadcrumb and blinking cursor, and show the
  shell's Refresh only on pages that have none of their own.
- Add a `Ctrl` or `Cmd` + `K` palette over every visible screen, a Magnus notification bell with an
  unread count, and a toast slide with a progress line and a dismiss button.
- Say what the Magnus live strip is really doing. It read Connecting until the stream opened, which
  restarted its wait on every navigation, and also after the stream had given up, while it scrolled
  recent activity from the API. It now reads Recent, Connecting, Live, Reconnecting or Not live, and
  moving between pages no longer delays it.

- Add the Magnus module at `/fleet`: Mission Control, overview and nodes on the shared
  theme, with sidebar navigation, deep links and browser history. One API per installation:
  the control node switcher, federation and embedded Hermes dashboard are gone, and sign-in
  is Oathweave. Pin the Magnus browser contract under `contracts/magnus`, read event
  streams with `fetch` so they carry a fresh token and stop on logout, and hide actions the
  session role cannot use. `links.magnus` is accepted and ignored for one release, and the
  external Magnus link is removed.

- Show a permanent warning strip while Oathweave reports relaxed sign-in limits.

- Redeem chat invites at `/signup` without signing in. The page calls ChatterMost's public
  signup route anonymously and creates a native chat account with its own password; the
  invite code leaves the address bar on load. Admins now get a link with the code in its
  fragment. It does not create an Oathweave account or a link: console chat still needs both.

- Show chat conversations oldest first. They were newest first with the composer below them.

- Add to the chat composer an emoji picker with search and recents, a typed `/` command
  palette in conversations with a bot, and Enter to send (Shift+Enter for a new line). Add a
  bot-responding indicator, a webhook marker with message details, a first-weeks welcome
  strip, jump to latest, and reading position that holds while earlier messages load.

- Show the Cindertrace Lab tab and overview link only when `GET /lab` reports it enabled.

- Name every Cindertrace source by product; source IDs are unchanged. Sources shows a feed
  only if it has reported anything, a live collector may send it, or its product is
  installed, and names the rest. An unreported alias no longer masks one with an error.

- Give the console one visual theme. A single token file defines color, type, radii and
  spacing for light and dark, Tailwind maps onto it, and security, chat and all other pages
  share one set of buttons, badges, panels, empty states, tables, fields and page headers.
  Text is at least 12px and color pairs meet WCAG AA. See `docs/THEME.md`.

- Keep the page from scrolling sideways on phones: multi-column layouts collapse below
  640px and wide tables scroll inside their own container.

- Show only installed products. Group navigation by owning product, drop sections and
  overview rows for absent products, send bookmarks to them to the overview, and stop
  background reads of their APIs. Incidents, API Docs and Settings now work without
  Emberpath. Access errors for installed products are unchanged, and legacy recovery
  mode stays unfiltered. Accept `magnus` as a runtime product for a later module.

- Refresh safe GET/HEAD reads once after shared step-up verification with newly acquired resource credentials. Keep mutations and approvals manual, and reject verification completion after logout.

- Add the central Oathweave authorization portal for registered external public clients, reusing sign-in/MFA/consent and enforcing PKCE, bound response/redirect validation, duplicate-request suppression and logout-safe one-use navigation without frontend token exchange.

- Keep the mobile navigation backdrop below its menu so product links remain
  visible and pointer-accessible. Place it in the same stacking context as the
  sidebar and retain the higher backdrop for modal drawers.

- Give mobile navigation an explicit themed surface, a comfortable target and a
  visible keyboard focus indicator in both themes.

- Give investigation and evidence controls explicit theme backgrounds so enabled
  security actions retain readable contrast in dark mode. Adapt warning text to
  each theme and make scrolling event and collector records reachable by keyboard.

- Compute suite incident summaries from independently authorized product APIs,
  project safe event details and surface unavailable sources; retain investigations
  in their owning products and update installation-health guidance for the suite.

- Consume immutable HiveMem-owned CRUD, search, queue/worker and session contracts;
  retain generated URL/array limits and report malformed summary sections. Use
  native offset pagination so browsing subsequent memory pages advances correctly.

- Validate every Models, Routing, Keys, Traces, Audit and Settings API payload
  with the immutable Emberpath browser contract, including selection previews,
  revision recovery, quota history and Codex authorization. Render documented
  endpoint paths from the native route field.

- Validate complete native version-1 configuration archives and legacy bare
  imports with the owned Emberpath contract, retaining known source metadata.
- Keep populated navigation count badges readable in both color themes.

- Validate provider and alias writes with Emberpath's checksum-pinned, versioned
  browser contract and derive request types from its schemas. Retain source
  attribution, handle legacy null capabilities, and name configuration exports
  for Emberpath.

- Convert provider model read records into validated edit requests, preserving
  capabilities and model settings while excluding persistence metadata and native
  nulls. Report invalid capability JSON before editing and retain saved credentials.

- Keep chat member checkboxes at their native control width so group selection labels remain readable in the console rail.

- Append, drop, paste and remove pending chat files with atomic ten-file limits; protect drafts during sending and reuse each completed upload on manual retries. Keep mobile channel navigation readable.

- Review and revoke explicit identity sessions instead of grouping clients by
  shared network/browser metadata. Preserve independent sign-ins behind NAT.

- Present complete health, upgrade and recovery CLI workflows for suite operators,
  including isolated rehearsal and explicit write reconciliation before restore.

- Port chat channel creation/discovery, membership and policy controls, group
  messages, pinned messages, profiles/avatars, attachment previews, reactions,
  slash-command discovery and paginated history. Preserve conversation deep links
  and reject stale responses after navigation between channels or threads.
- Add product-owned chat administration for users, invitations, privacy, emoji,
  supervision, agents and bots. Reconcile uncertain bot operations by their exact
  receipts; tokens remain one-time values cleared on section or visibility changes.

- Add exact HiveSkills publication review, expiring one-use approval and original Magnus job receipt reconciliation with explicit unconfigured states.

## Unreleased ecosystem extraction

- Move technical identity enrollment, explicit resume, native credential rotation, containment and one-time receipt recovery to owned Oathweave APIs. Use product-specific sign-in permissions and validate the released enrollment contract; retained standalone console paths remain available for recovery.

- Match HiveMem native queue administration: general agent wildcards do not grant
  administrator actions without an explicit administrator scope or role.

- Port sessions, workspace webhook administration and delivery history, graph evidence,
  conflict review, consolidation history and queue controls through owned HiveMem APIs.
  Separate product read/write permissions and retain consolidation request IDs after
  uncertain network outcomes. Destructive and dispatch actions require explicit review.

- Add workspace creation, policy/membership editing, archive/restore, resolved policy
  and consolidation scheduling through owned HiveMem contracts. Use resource scopes
  for memory writes and queue administration, and skip unrelated unauthorized reads.
- Refresh active memory searches after creation, editing and deletion, retaining
  the selected workspace and page where possible.
- Clear a deleted memory after HiveMem returns its native empty 204 response.

Add lazy Skills catalogue/administration, immutable archive releases, channels,
assignment enrollment, receipts and audit from the owned Skills API contract.
Memory workflows use native product routes; installation summaries read each
configured product API and retain valid suite sign-in when a product denies access.

Static TypeScript console extraction with branded themes, resource-scoped in-memory authentication, and candidate security/chat modules. Workflow parity and production migration remain pending.

Public runtime configuration rejects embedded credentials and unsafe identity URLs. Suite lifecycle controls present the Hive controller workflow while managed job integration remains pending.

- Add account authentication controls, passkey sign-in, explicit consent, step-up and recovery forms using owned Oathweave browser contracts.

- Consume immutable product-owned Oathweave and HiveSkills browser validators for identity administration, authentication, enrollment and complete registry operations. Preserve request refinements and native response compatibility; reject malformed requests before dispatch and malformed response envelopes before use.
