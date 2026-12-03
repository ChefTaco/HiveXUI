# HiveXUI

HiveXUI is the single browser UI for the Hive:Magnus suite: one sign-in and one navigation
across every installed product. It is a static React application. Every operation goes to the
owning product's API with the signed-in user's own credentials. Products keep their independent
APIs and can still run without it.

It is one product in the [Hive:Magnus](https://github.com/ChefTaco/hive) suite. The
[Hive installer](https://github.com/ChefTaco/hive#readme) deploys tested combinations of the
suite's products.

This project was extracted from Hive with its migration history and client protocols intact.
`provenance.json` records the source revision and original file hashes.

## Modules

The sidebar has one section per installed product, plus Hive and System.

| Section | Runtime key | What it covers |
| --- | --- | --- |
| Hive | | Installation overview; Inbox, the HiveEvent feeds of every installed product (also the header bell); Incidents across Emberpath, Oathweave and HiveMem; the setup checklist for administrators (opened from the header nudge); and Agent 360 at `/agents`, one agent's view across Magnus, HiveMem, Studio, Cindertrace, Emberpath and HiveSkills (opened from agent links) |
| Oathweave | `oathweave` | Overview, account security (password change, your own sessions, passkeys, MFA, recovery, consent and step-up), users, roles, service accounts, clients, sessions, system users, security and audit |
| Oathweave: Actors | `oathweave`, `emberpath`, `hivemem` | Agent enrollment. Needs all three products, because each enrollment links all three |
| Emberpath | `emberpath` | Routers, providers, routing, testing, traces, API keys and audit log |
| HiveMem | `hivemem` | Memories, memory operations and workspaces |
| HiveSkills | `hiveskills` | Skills catalogue, immutable releases, assignments, agent targets, distribution receipts, deployment jobs and registry audit; Signatures: pinned publisher and revocation keys, each release's signature status, the signed revocation list and the transparency log head (registry administrators) |
| Embermend | `embermend` | Recommendations, with their findings, evidence and jobs; readiness, accepted risk, assessment profiles, auto-remediation policies, schedules, source scans and the audit export |
| Cindertrace | `cindertrace` | Security cases, entities, events, evidence, sources, policies, audit and approval controls, and the investigation lab when HiveXUI is a lab's UI (see Cindertrace sign-in below) |
| ChatterMost | `chattermost` | Channels, DMs, threads, files, search, message editing, reactions, realtime refresh and administration. Invite redemption is at `/signup` |
| Magnus | `magnus` | Fleet, operations, provisioning, Hermes Agent, Ardent and Codex pages at `/fleet`, and a web terminal on node detail where a fleet gateway is deployed |
| Studio | `ardentstudio` | Ardent Project Studio: Projects and Gallery open a fullscreen page at `/studio`. Needs at least one Ardent agent in Magnus |
| System | | API docs and settings |

Cindertrace's [investigation lab](https://github.com/ChefTaco/cindertrace/blob/main/docs/INVESTIGATION-LAB.md)
is a separate disposable installation that rejects Oathweave settings. HiveXUI serves it in local
mode (below) and adds the Lab tab only when the connected Cindertrace reports its lab enabled.

`src/modules/magnus/PORTING.md` lists what the Magnus module leaves out on purpose, such as its own
sign-in, federation across control nodes and the embedded Hermes dashboard. Every other page of the old
Magnus dashboard has an equivalent here.

The products' own web UIs are retired, with one exception: Magnus's standalone console for
installations without the suite. Cindertrace 0.8.0 removed its own console: its standalone installs
and the lab serve HiveXUI in local mode. Every product API stays usable on its own, by native
clients and scripts.
Synthetic browser renders do not establish backend authorization or workflow parity. See the
[releases](https://github.com/ChefTaco/HiveXUI/releases) for what has been published.

## Theme

The UI has a dark and a light theme. By default it follows the operating system's
`prefers-color-scheme`; the theme button in the top bar (System, Light, Dark) pins one, and the
choice is remembered in that browser. Dark is the Magnus look: near-black surfaces, neon cyan and
magenta, glowing status colors, a grid and scanlines. Light keeps the same voice (mono uppercase
headings, corner brackets, the grid) on cool paper-white surfaces:

| Role | Light | Dark |
| --- | --- | --- |
| Page, panel, raised surface | `#f3f5f9`, `#fbfcfe`, `#ffffff` | `#000000`, `#06060d`, `#0a0a14` |
| Text, secondary text | `#1d2032`, `#4f546e` | `#e0e0ec`, `#9496b6` |
| Accent (actions, links, focus, headings) | deep cyan `#006b7d` | neon cyan `#00e5ff` |
| Signal (active data, unread counts) | deep magenta `#b0005a` | magenta `#ff006e` |
| Success, warning, danger, info | `#08702f`, `#8a5300`, `#c4102e`, `#0060a8` | `#00ff41`, `#ffb300`, `#ff1744`, `#00b0ff` |

Light uses the dark theme's hues, deepened until each reads as text at WCAG AA on every surface and
on its own tint, with white labels on the solid colors. Glow becomes a faint tint, headings do not
glow, and there are no scanlines; the grid and the wash from the top stay, quieter. Both themes
follow `prefers-contrast: more` (secondary text at 7:1, stronger outlines, no glow or backdrop) and
forced colors (no backdrop or scanlines, system colors for state). `tokens.test.ts` checks the
contrast of every token pair in each theme and the accessibility suite runs every page in both.
[docs/THEME.md](docs/THEME.md) describes the tokens and components, and how a page adopts them.

## Build and run

Build with `npm ci --ignore-scripts && npm run build`; run the browser boundary
regressions with `npm test`. `Dockerfile` serves only compiled assets as UID 101.
The web container has no application backend, database client, signing keys or
infrastructure credentials. Configure HTTPS and API routing in a separate ingress.

### runtime.json

Mount a public `/usr/share/nginx/html/runtime.json` in the static container:

```json
{
  "schema": 1,
  "products": {
    "emberpath": "/api/emberpath",
    "oathweave": "/api/oathweave",
    "hivemem": "/api/hivemem",
    "hiveskills": "/api/hiveskills",
    "cindertrace": "/api/cindertrace",
    "chattermost": "/api/chattermost",
    "magnus": "/api/magnus",
    "ardentstudio": "/api/ardentstudio",
    "embermend": "/api/embermend"
  },
  "identity": {
    "issuer": "https://identity.example.com",
    "apiPrefix": "/api/oathweave",
    "clients": {
      "emberpath": "hivexui-emberpath",
      "oathweave": "hivexui-oathweave",
      "hivemem": "hivexui-hivemem",
      "hiveskills": "hivexui-hiveskills",
      "cindertrace": "hivexui-cindertrace",
      "chattermost": "hivexui-chattermost",
      "magnus": "hivexui-magnus",
      "ardentstudio": "hivexui-ardentstudio",
      "embermend": "hivexui-embermend"
    }
  }
}
```

Register every selected public client and its exact
`https://hivexui.example.com/auth/callback` redirect URI in Oathweave. Configure
resource permission ceilings and reviewed product-account links in each backend.
List only the products the installation has; every key is optional. The optional
`enrollmentInstallationId` is sent as `installationId` on Actors enrollment requests.
Runtime JSON contains public endpoint/client identifiers only. Never put bearer
credentials, infrastructure keys or passwords in it.

Suite runtime requires an Oathweave identity configuration and a public client for
each configured product. A missing runtime file or missing identity fails before
sign-in. HiveXUI signs in only through Oathweave (or, in local mode, Cindertrace's own
store): no product ever receives a person's password. A `mode: "legacy"` runtime, which used to
sign in with a password through Emberpath's native console API, now shows **Configure Oathweave
browser sign-in** instead of a sign-in form: add the `identity` block above (the installation's
`IAM_BROWSER_ISSUER`, its Oathweave API prefix and a public client per product) and reload. The
legacy `links.magnus` runtime key is accepted and ignored for one release.

### Re-authentication (step-up)

A product that needs a recent sign-in before a sensitive action answers `403 STEP_UP_REQUIRED`.
HiveXUI then re-authenticates as an OpenID Connect round trip in the page, so the pending action
never leaves memory:

1. For Emberpath, `POST /api/emberpath/auth/step-up/challenge` hands out a single-use nonce (other
   products get a random one).
2. HiveXUI asks Oathweave to authorize the product's public client with `prompt=login`, S256 PKCE,
   that nonce and a new state. Oathweave answers `LOGIN_REQUIRED` with a login ticket.
3. **Verify your identity** offers **Verify with a passkey** (a user-verified passkey alone, for
   passkey-only accounts) and the password with the authenticator code or a passkey. Either goes
   only to Oathweave's own step-up endpoint, which re-authenticates the same session and user
   (Oathweave 2.7.0). An Oathweave with `IAM_PASSWORDLESS_PASSKEYS=false` answers
   `PASSWORD_REQUIRED` to a passkey alone; the dialog then asks for the password next time.
4. The same authorization is repeated with the ticket, and the code exchanged with the verifier.
   HiveXUI checks the ID token: signature, issuer, client, nonce, the same person (`sub`), an
   `auth_time` no older than the start, and `at_hash`.
5. Emberpath gets the ID token at `POST /api/emberpath/auth/step-up` and checks it again on the
   server. Every product's access token is then renewed, so each carries the new `auth_time` (Magnus
   checks it itself).

A read that was refused is repeated once; a refused change is not replayed, and the page says to
submit it again. Cancelling **Verify your identity** ends Oathweave's ticket
(`POST /oauth/authorize/cancel`), leaves the action undone and shows a dismissible notice.

### Sign-out

**Sign out** ends the ChatterMost cookie session, then the Oathweave session
(`POST /browser/logout`), then asks Oathweave whether a session is left (`GET /browser/session`).
The sign-in form appears, and the console's other tabs sign out, only after Oathweave answers that
there is none. A sign-out that is refused, gets no answer within 10 seconds or leaves a session
keeps the console open with **Sign-out failed. You are still signed in on this browser.** and
**Try signing out again**. Local mode does the same against Cindertrace. Every request to Oathweave
has a deadline (30 seconds), so a hung identity service reads as an outage, not as a spinner.

### Cindertrace sign-in (local mode and recovery)

Cindertrace's API has its own sign-in (`/api/v1/auth/local/*`, an HttpOnly `cindertrace_session`
cookie, its local administrator). HiveXUI uses it in two cases, and then shows only Cindertrace's
pages; no other product is reachable, and requests to unconfigured products are refused in the
browser:

- **Local mode**, for a standalone Cindertrace or its investigation lab:
  `{"schema": 1, "mode": "local", "products": {"cindertrace": "/api/cindertrace"}}`. It must name
  only Cindertrace and no `identity`. The page's origin must be Cindertrace's
  `DASHBOARD_PUBLIC_ORIGIN`, and `/api/cindertrace/*` must reach the API's `/api/v1/*`.
- **Recovery** on a suite installation with Cindertrace: the sign-in page offers **Oathweave
  unavailable? Cindertrace recovery sign-in**. The choice lasts for the tab (session storage holds
  the choice, never a credential) until **Return to Oathweave sign-in**. Cindertrace needs
  `CINDERTRACE_BROWSER_AUTH_ENABLED=true` and its local administrator, which the suite controller
  configures.

### Installed products

There are sections only for installed products. The Hive Registry, one installation's install
catalog, is the source of which products those are when it is reachable. `runtime.json` stays the
bootstrap, with API prefixes and OAuth clients, so a section shows only for a product that it
configures and the Registry lists. The UI reads the Registry's public `/api/registry` routes
anonymously. If they fail, send something unreadable or list no configured product, it follows
`runtime.json` and warns on the overview. The Hive overview, Incidents, API Docs and Settings cover
and call only installed products. A bookmark to an absent product opens the overview.

The setup checklist is the exception: it says what is still unfinished on the installation, so
nothing before sign-in reads it. Once an administrator is signed in, the UI reads
`/api/registry/v1/installation` again with the `hivexui-registry` client's token, takes the
checklist from that answer and forgets it at sign-out. A Registry that still includes `setup` in
its anonymous answer is used as it is and sent no token; one that refuses the token (401, 403 or
404) is asked once per sign-in, and the Setup page then says there is no checklist.

### Proser

Proser, the writing studio, has its own web app and sign-in, so it has no section here. When the
Registry lists it, the overview shows a Proser card with its status and an **Open Proser** link. An
operator registers it as a public externally managed product, for example with
`./hive.sh registry add proser --file proser.json`:

```json
{
  "displayName": "Proser",
  "description": "Writing studio for novelists",
  "links": { "documentation": "https://github.com/HiveMagnus/proser/blob/HEAD/README.md" },
  "public": true,
  "connection": { "nativeApis": { "web": "https://proser.example.com" } }
}
```

`nativeApis.web` is the app the card links to. The UI never calls Proser's own origin (its CSP
allows only its own), so the card says the Registry lists Proser and nothing more, unless the
ingress also routes Proser under a same-origin `browserPrefix` such as `/api/proser`. Then the
card reads Proser's anonymous readiness check, `browserPrefix + /api/readiness`, without a token or
cookie, and names the components that are not ready. Book counts are not shown: Proser's book list
needs a Proser session, and the UI holds no Proser credential.

### Installed software

`/?page=software`, for administrators, puts the signed release's pins beside what the hosts
report: each host's activation receipt against the release and manifest digest, and each
component's pinned version and image digest against the image its host last reported running
(`hive.sh` records host observations in the Registry). A digest that differs is flagged whatever
the version says. For Magnus it reads `GET /api/magnus/system/installation` (Magnus administrators):
the running version against the pin, whether it is a native npm install, and every dependency npm
resolved differently from the `npm-shrinkwrap.json` the Magnus package shipped. Host agents are
counted against the pinned version; they report no installed integrity yet.

The inventory is the Registry's only signed-in read. The UI enables it when the Registry's own
public product entry announces `inventory.v1` (Hive Registry 1.4.0), with the fixed Oathweave client
`hivexui-registry` and prefix `/api/registry`, so `runtime.json` does not name it (an older UI would
refuse the key after a rollback). An upgraded installation adds the client with
`./hive.sh console-clients add`.

## Credentials

Access tokens live only in memory; replacement credentials use the server-owned SSO cookie. Chat
exchanges a resource credential for a short native cookie and uses that cookie for attachments and
WebSockets. Nothing puts credentials in URLs or browser storage. Bearer-authorized API requests omit
browser cookies. Shared ingress must also strip Oathweave's SSO and refresh cookies from other
products and reject those products' attempts to set identity cookies; this also covers native
WebSocket and attachment requests that necessarily include cookies.

Recovery codes and MFA setup material stay in memory and disappear when dismissed or on navigation.

## Contracts

Contracts are browser-safe files owned by this checkout. They do not import a sibling backend. Their
provenance records the original public source revision. `npm run check:contracts` checks the
reviewed artifacts; each producer separately checks source/export drift. A released contract
publication and drift pipeline remains part of migration work.

Identity administration, account security and enrollment use a reviewed immutable Oathweave browser
export. Skills uses the equivalent owning-product export. These standalone Zod modules are pinned by
version and checksum, preserve native request refinements, and import only Zod.

Memory and workspace administration use the reviewed immutable HiveMem OpenAPI artifact in
`contracts/`, pinned by source revision and checksum with license and notice attribution. The check
covers provenance and generated browser validators, including URL and array limits.

The Hive Registry uses Hive's own browser contract export (`services/hive-registry/src/browser-contract.ts`),
vendored unchanged as `contracts/hive-registry/browser.ts` and pinned by source revision, version and
checksum. Its administrator inventory contract (`services/hive-registry/src/inventory-contract.ts`)
is vendored the same way as `contracts/hive-registry/inventory.ts`.

Proser's anonymous readiness answer is `contracts/proser-readiness.ts`, written from Proser's public
readiness view (`ProserFactory/src/api/readinessView.ts`) and pinned by source revision and
checksums in `contracts/proser-readiness.provenance.json`. It imports only Zod.

Models, routing policies and revisions, inference tests and previews, client-key management and
quota usage, telemetry and traces, audit, settings, API docs and Codex authorization use Emberpath's
reviewed browser-safe request and response contract export. The check verifies its exact source
checksum, public provenance, product version and immutable source revision. Request types and runtime
validation come from that vendored artifact, including the distinct model read-to-write conversion.
The original Apache license and notice are retained in `notices/`.

## Module notes

### Memory

Memory browsing sends the native `offset` query parameter. Every dashboard response is validated
before browser aggregation. Memory writes, queue administration and workspace ownership are checked
independently; the owning API enforces them when UI controls are bypassed. Archived workspace
IDs remain reserved, and restoration preserves existing ownership, membership and stored memories.

Open **Memories → Open memory operations** for session creation, metadata editing, current memory
history, source-cited context/chat and session archival; workspace webhook creation, editing,
archival, signing-secret rotation, test emission and paginated delivery history; graph neighborhoods,
entities, relations and source evidence; unresolved conflict review; consolidation
scheduling/history; and queue inspection, run, retry and pre-execution cancellation. The workspace
selector limits each operation. Product scopes govern reads and mutations independently; HiveMem also
checks current ownership and workspace permissions when UI controls are bypassed.

The module consumes HiveMem's owned OpenAPI snapshot and generated browser schemas. It calls product
APIs directly using the resource token held in memory. Webhook signing secrets are submitted only to
HiveMem and cleared from the form on success; existing secrets are never returned. Tests emit to all
enabled endpoints owned by the caller in the selected workspace. Delivery acceptance means queued,
with actual HTTPS outcomes visible in history. Consolidation uses an explicit durable operation ID
and retains that ID for retry after a failed response. Check the original queue record before
creating replacement work after a browser reload.

Deep links use `?page=memories&memoryTab=sessions&workspace=default` (also `webhooks`, `graph`,
`conflicts`, `consolidation`, `queue`); optional `session` and `webhook` IDs reopen permitted
records. Disabled operations explain the missing product permission. These workflows do not certify a
production migration or enable cutover.

### Chat

Chat invites are redeemed at `/signup`, the one page that needs no sign-in. It creates a
native ChatterMost account for Mattermost-compatible apps through the product's public signup route.
Using chat in the UI also needs an Oathweave account with `chattermost:session` and a reviewed
entry in `OATHWEAVE_CHAT_IDENTITIES_JSON`; redeeming an invite creates neither, and nothing matches
accounts by name or email.

Chat administration is available to the effective ChatterMost system administrator through **Open
administration**. Task sections cover native users, invitations, password/session recovery, reviewed
test cleanup, privacy, custom emoji, supervision decisions and history, agent policy
registrations/simulation, Hermes health and bot credentials. Administrative APIs enforce
authorization independently. The policy simulator displays the product's preview; it does not certify
an agent's actual authority.

Deep links add `chatAdmin=users`, `system`, `supervision`, `agents` or `hermes` to `?page=chat`. Bot
credential changes require the released caller-bound receipt capability. Create only refuses existing
usernames; identity edits preserve tokens. A non-secret, administrator-bound operation ID is saved in
session storage before a mutation. Interrupted requests are reconciled through a read-only receipt
and are never automatically repeated. A missing receipt holds further credential changes for review.
Revealed bot tokens and invitation codes stay in memory and clear on section changes, page hiding,
timeout or explicit clearing. If a token response is lost, acknowledge the committed receipt before
explicitly rotating a replacement and updating the owning agent's protected configuration.

### Magnus

With `magnus` in `products`, the fleet pages are the module at `/fleet`, signed in through Oathweave
like every other product. See `src/modules/magnus/PORTING.md`.

The module reads Magnus per-node credentials, from Magnus 3.0.0 through Magnus 4. Its vendored browser contract is Magnus `main` at `6e4801b` (five commits after the 4.4.1 tag, not yet in a tagged Magnus release) and includes reviewed Lucent provisioning, the Emberpath client key routes and the captured-skill review routes.
Nodes has a Node key column and, for
administrators and operators, a Node credentials panel: the `NODE_AUTH_MODE` in force and whether it
was set or is the default (`enforce` since Magnus 3.0.0), a warning for an explicit, deprecated
`compat` or `warn`, the server key and its rotation, and each blocker of enforce with what to do.
Node detail has a Node credential card where administrators list and revoke a node's keys, and
administrators can approve or reject a key binding Magnus refused for its address. Reset stays disabled in enforce mode,
because Magnus refuses it there. Against a Magnus without per-node credentials all of this stays
hidden.

Node detail's Software revisions card reads Magnus 3.1.0's read-only software status
(`GET /api/v1/nodes/:nodeId/software`) when you press **Check versions** or **Read update cache**:
installed versions and the pending updates in the node's existing APT cache, with its refresh time.
It runs no command on the node. Against a Magnus server without the route (404) or a node agent
older than 3.1.0 (`SOFTWARE_STATUS_UNAVAILABLE`), the card says the status is unavailable and to
update Magnus and the agent; it never falls back to a shell command.

### Ardent Project Studio

With `ardentstudio` in `products`, the Studio entries open `/studio/*` as a fullscreen page outside
the UI shell, with its own top bar. You write a project brief, design a team and bind each role
to a Magnus-managed Ardent agent, talk to the team in a Conversation Room where replies stream live,
tune each agent in Agent Studio and review what it delivers. **Close Studio** (✕) returns to the
UI page it was opened from, kept in `history.state`, or to the suite home; Escape does not close
it. Each area has a **?** guide in the top bar.

Studio needs the ArdentStudio service at `/api/ardentstudio`, Magnus with at least one reachable
Ardent agent, HiveMem for project knowledge and Oathweave for sign-in. Creating an agent and applying
changes to one also need a Magnus ADMIN. [docs/STUDIO.md](docs/STUDIO.md) covers the routes, each
area's workflows, the room's agent states, the keyboard map, accessibility and known limits.

#### End-to-end tests

`npm run e2e` runs the Studio acceptance scenarios (`e2e/studio/*.spec.ts`: an adventure and a
research project, through the Studio API and in the browser, an agent's fleet lifecycle, the
node software card, the Ardent client SDK through Magnus, and console smoke checks of IAM users,
Memories, the Skills catalogue, sign-out and sign-in again and token renewal) against
a real stack built from the product checkouts next to this one: Oathweave, HiveMem, HiveSkills,
Magnus (server, PostgreSQL, Redis and one node agent in a systemd container that manages Ardent
gateways), ArdentStudio and the UI behind Hive's ingress configuration
(`../Hive/deployment/Caddyfile`). The lifecycle spec deploys an agent with New Agent in the Magnus
module, which Magnus enrolls in HiveMem as its own Oathweave service identity (the stack gives Magnus
no HiveMem token), installs the synthetic HiveSkills skill the bootstrap publishes from Agent Studio,
applies a model change from Agent Studio's draft, and watches Magnus renew the agent's HiveMem
credential: the stack issues one-hour credentials (`STUDIO_E2E_HIVEMEM_HOURS`), and the spec makes
one due and restarts Magnus, whose renewal job runs at start. The only fixture is the model:
`e2e/stack/model/server.mjs`, a deterministic OpenAI-compatible streaming server with scripted
replies and mission tool calls. Every secret and certificate is generated per run.

```bash
npm run e2e:stack -- up      # build the images (once), start, enroll the node, deploy two agents
npm run e2e -- --trace off   # the specs; they start the stack themselves when none is running
npm run e2e:stack -- down    # remove the stack's containers, volumes and run directory
```

Docker with Compose is required; without it the specs are skipped, so `npm run e2e` stays green
where Docker is unavailable. `STUDIO_E2E_REQUIRED=1` makes it a gate instead: missing Docker, a stack
that does not start (whose containers are then removed) and any skipped spec fail the run. A scenario
declared with `test.fixme` (not written yet) is listed as not implemented and does not fail it. The
`Real-stack end-to-end` workflow (`.github/workflows/e2e-stack.yml`) runs it that way nightly and on
demand, building the stack from every product's default branch. The token renewal check waits out
one access token lifetime (15 minutes by default); `STUDIO_E2E_ACCESS_TTL=120` when starting a stack
sets Oathweave's lifetime to two minutes for a faster local run. The stack uses the compose project `studio-e2e`, publishes only the
UI on a free loopback port and keeps its state in `output/studio-e2e/`; screenshots go to
`output/studio-e2e-shots/` (or `STUDIO_E2E_SHOTS`). `STUDIO_E2E_PRODUCTS_ROOT` points at another
directory of checkouts, `STUDIO_E2E_MAGNUS_DIR` at another Magnus checkout,
`STUDIO_E2E_ARDENT_TGZ` at an Ardent package to stage on the node instead of one packed from
`../Ardent`, `STUDIO_E2E_REBUILD=1` rebuilds the images and `STUDIO_E2E_TAG` names their tag (default
`local`), so stacks built from different checkouts keep their own images. `STUDIO_E2E_KEEP=1` keeps a
stack the specs started. The bootstrap activates the node's Ardent-only scope over the evidence Magnus's
ADMIN API reports (`GET /resource-leases/enrollment/:nodeId/ardent-scope/evidence`). The stack needs
Magnus 3.0.0 or later and writes no shared node key (`NODE_MANAGER_SECRET`, `RESULT_SIGNING_SECRET`,
`COMMAND_RECONCILIATION_SECRET`) into the Magnus server's or the node agent's environment. The
bootstrap registers the node, and the stack binds the node's key with the one-time enrollment token
(`magnus-agent enroll --token-file -` in the node container, the token on standard input only).
Magnus starts with `NODE_AUTH_MODE` unset, so its start-up guard runs on every start, including the
restart in the lifecycle spec; the bootstrap checks that the node-credentials summary reports the
default enforce mode with no blocker. Magnus signs the decision that reconciles an Ardent action whose
outcome is unknown (from the Ardent installations page) with its server key. The node container runs systemd and
needs `CAP_SYS_ADMIN` in a private cgroup namespace; it never touches the host's cgroups.

### Sign-in portal

The central `/auth/authorize` portal accepts standard Code with S256 PKCE requests for explicitly
registered Oathweave public clients. It reuses sign-in, MFA and consent, validates state/nonce and the
configured issuer, and returns only the backend-issued code to the exact registered HTTPS callback.
The requesting application's backend retains its verifier and performs token exchange. It honours
OpenID Connect `prompt` (`login`, `select_account`, `consent`, `none`) and `max_age` (Oathweave
2.7.0): for `prompt=login`, `select_account` or `max_age` it asks Oathweave first, shows the sign-in
form when Oathweave answers `LOGIN_REQUIRED`, and repeats the request with Oathweave's login ticket.
**Cancel** returns `access_denied` to the application through Oathweave
(`/oauth/authorize/cancel`), and a declined consent and `prompt=none` errors go back the same way.
Those OAuth errors are sent only to the exact callback the request named, with its state and the
configured issuer. Unknown or repeated parameters and unsafe callbacks remain local errors; the
portal does not redirect errors to unvalidated targets. Authorization requests and one-use continuations live only in
memory and are invalidated on logout or session invalidation. Existing suite sign-in and UI deep
links retain their original behavior.

The portal serves other applications only. It refuses, without asking Oathweave, a request whose
callback is on the console's own origin or whose client is one the console signs in with (the
`identity.clients` of `runtime.json` and `hivexui-registry`): the console receives its own codes in
memory, never in an address. Register a separate Oathweave client for each application that signs
in through the portal. The image's access log records request paths without the query or the
referrer, so a code in a callback address is not logged.

**Sign in with a passkey** on the console sign-in form and the portal (normal and forced sign-in)
uses Oathweave's passwordless sign-in: a discoverable passkey with user verification required, no
password. It is offered when the browser supports WebAuthn, never on Cindertrace's local sign-in,
and disappears with a notice when Oathweave answers 404 (passwordless sign-in turned off).
