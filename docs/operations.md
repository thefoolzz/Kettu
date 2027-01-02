# Operations on the test LAN

Local and test each run a model gateway. They share the desktop source, PostgreSQL 16, accounts,
credit ledger, relay and [private works service](private-works.md#enable-the-desktop).
Payments and refunds are simulated. A configured live model
can still incur real charges. Desktop projects and media account cookies stay on the desktop.

## Start locally

Use the repository's [Node and pnpm setup](../CONTRIBUTING.md) to build. Only the operations
service runs on Bun 1.4.2, using its built-in PostgreSQL client. The test deployment supplies
PostgreSQL at `192.168.1.19:15439`. The database accepts `kettu_ops` connections to `kettu_operations`
from the `192.168.1.0/24` LAN and the container network using SCRAM password authentication.
To change the allowed subnet, update [pg_hba.conf](../tools/operations/pg_hba.conf) and reload PostgreSQL.

Keep a private copy of the application database password from the server's `secrets/operator` in
`~/.kettu-operations/pgpassword` (mode 0600), or set `KETTU_OPS_PASSWORD_FILE`. Put the test
writer's public CA certificate in `~/.kettu-operations/writer.crt`. The service resolves a
relative `KETTU_WORKS_CA_FILE` under `KETTU_OPS_DATA` (default `~/.kettu-operations`).
For live models, both services need the same [provider encryption key](#connect-a-live-supplier).
Run `pnpm desktop:local` to start both the local service and desktop. To run the service
independently from the repository root, use the following command.

```sh
pnpm dev:operations
```

This builds into `out/operations` and uses [local.env](../tools/operations/local.env). To restart a built
version, run `pnpm start:operations`. The local server listens on [127.0.0.1:4392](http://127.0.0.1:4392/admin).
The [test console](http://192.168.1.19:4391/admin) and database are available directly on the LAN.

- On first startup the service seeds one system administrator, `admin`, in PostgreSQL. The instance
  that creates it writes a random temporary password to `admin-initial-password` in its private data
  directory. On the test server this is `/opt/kettu-operations-test/data/admin-initial-password`.
  Use it once to set a personal password. Restarts preserve the owner and password across both instances.
- Sign in with that username and password at either address. In **Platform settings**, use **Add operator**
  to create a finance reviewer with a temporary password. Sign in as the reviewer in another tab
  and set a personal password. Staff sessions last eight hours. Refreshing the page requires signing in again.
- A fresh database includes products, models and simulated channels. Member, order and ledger
  records appear as a client uses the API.

Open **Approvals** from **Overview**, **Wallet ledger** from
**Members**, **Products** from **Orders** and **Audit log** from **Platform settings**.
Use **Model routing** for the catalog and channel activity and **Model requests** for usage.

## Video library

Administrators and model operators manage the [video library](video.md#how-the-catalog-works)
from **Video library** in the sidebar. By default services sharing an operations database
share the entire library. PostgreSQL stores publication state and counters in `video_assets`,
versioned presets, rights and file references in `video_asset_versions`, and one copy of each
cover, preview or audio file in `video_asset_blobs`, keyed by SHA-256. An upload commits with
the revision that references it.

When upgrading from local file storage, start the service with the original
`KETTU_OPS_DATA/video-assets/` directory first. Startup verifies and imports missing files
for every revision, including drafts, while preserving file IDs. For missing bundled audio
it checks the build's `out/operations/video-audio/`. If verification fails, restore the
affected files and restart. After all services have upgraded and the library is verified,
the old directory can be retired.

For external storage, set `KETTU_VIDEO_DIR` to a shared directory or configure
`KETTU_VIDEO_BUCKET`, `KETTU_VIDEO_ENDPOINT` (HTTPS), `KETTU_VIDEO_REGION`,
`KETTU_VIDEO_ACCESS_FILE` and `KETTU_VIDEO_SECRET_FILE` for an S3-compatible bucket.
Both options use the `video-assets/` prefix. Use the same store across services and the
corresponding backup and restore commands.

1. Choose **Import bundled assets** to publish the initial collection of 331 entries.
   A deployment can also run `docker compose exec -T app /runtime/bun service.mjs import-video-assets`
   after the service initializes the schema. The audit log records the command under `system`.
   A later import adds missing IDs and preserves edits and withdrawals.
   `GET /api/video-assets` returns the published revisions available to the caller. A library
   with only drafts returns an empty list.
2. Add or edit a preset, upload a cover or preview, or upload a track with its rights information.
   Choose the category, tags, collection, order and membership requirement. Save a draft and
   inspect its preview. The previous published version stays available during editing.
3. Publish the chosen version, unpublish it, or use **Version history** to republish an earlier
   version. Refresh the video library in the editor to see the change. The counters record
   applications, additions to favorites and audio or preview downloads across versions.

## Test deployment

The deployment directory is `/opt/kettu-operations-test`. Run `pnpm build:operations` locally. Copy the
contents of `out/operations/` to `app/` there, and copy `compose.yaml`, `test.env`, `pg_hba.conf` and
`init.sql` from [tools/operations](../tools/operations) into the deployment directory. The service runs
as UID 1000 with a read-only application mount and a private writable `data/` directory.

On first provision, create the parent directory with mode 0700. Install the official Linux x64
Bun 1.4.2 executable as `runtime/bun` with mode 0755. Create distinct random password files
`secrets/postgres` and `secrets/operator` inside a root-only directory. The container users must be
able to read the individual mounted files. The database initializes `kettu_operations` and grants
`kettu_ops` ownership of the `operations` schema. For live models, provision the shared
[provider encryption key](#connect-a-live-supplier) in `data/provider-key` for UID 1000.
Preserve `data/`, `postgres/` and `secrets/` on updates.

Install directories under `app/` with mode 0755 and application files with mode 0644. A private
build umask can otherwise leave the login page readable and its scripts inaccessible to UID 1000.
From the deployment directory, run `docker compose up -d --wait`. After updating application files,
run `docker compose up -d --force-recreate --no-deps app`. Verify [health](http://192.168.1.19:4391/health)
and `docker compose ps`. Open the sign-in page and check that the referenced JavaScript and CSS
load. The health check reads PostgreSQL. This HTTP deployment is for the private test LAN.

### Test storage

The account service, writer and reader mount the same `app/` directory read-only. The account
service initializes the database and reads published routes from the catalog. The `writer` command accepts member
work requests and cleans up expired uploads. The `reader` command serves individual links with
the restricted database role and read-only volume described in [private works](private-works.md).

- Put the writer's public CA in `data/writer.crt` readable by UID 1000. Set
  `KETTU_WORKS_UPSTREAM=https://192.168.1.19:4395` and `KETTU_WORKS_CA_FILE=writer.crt` in the
  deployment's Compose `.env`. Allow the Operations container network to GET only
  `/api/v1/works/capabilities` at the HTTPS writer with the signed-in member's token.
- In the storage subdirectory beside `app/`, install [compose.works-test.yaml](../tools/operations/compose.works-test.yaml)
  as `compose.lan.yaml`. Keep the private `data/` directory there and configure the reader origin,
  member IDs, sharing mode and upload pause in `pilot.env` for both processes. The test gateway
  forwards HTTPS work requests on port 4395 to loopback port 14395 and reader subdomains on
  port 4394 to loopback port 14394. Preserve the original Host and Origin on both routes.
- After each account service update, run
  `docker compose -f compose.lan.yaml up -d --force-recreate --wait writer reader` in that
  subdirectory. Check `/health` for `"works":"proxy"` on 4391 and 4392 and `"works":"writer"` on 4395. Verify an authorized member's private space and a code-protected link. Roll back the
  service bundle and Compose files together.

## Run a desktop against the platform

Development and packaged desktops offer the same two choices: built-in models and external Codex.
The account service controls the built-in list. A signed-out desktop shows a preview; it never
substitutes providers from a local Claude installation. Codex uses its own CLI and account.

Both launchers run `pnpm dev` from the current checkout. Run `pnpm build:bridge` with Go
when setting up the protocol bridge for the first time.

| Command              | Account service                        | Private works                                               |
| -------------------- | -------------------------------------- | ----------------------------------------------------------- |
| `pnpm desktop:local` | Local Operations at `127.0.0.1:4392`   | The local service forwards to the test writer over HTTPS.   |
| `pnpm desktop:test`  | Test Operations at `192.168.1.19:4391` | The desktop connects to the same HTTPS writer on port 4395. |

The local launcher checks for `"gateway":"direct"`, `"modelSource":"database"` and `"works":"proxy"` on `/health` before
reusing a running service. If the port is free it builds and starts Operations, then closes
that process on desktop exit.
Restart a separately managed service with `pnpm dev:operations` after backend edits.
Quit any older app using the same profile before launching. Each launcher uses a separate profile under
`~/.kettu-operations/desktop-{test,local}` and sets the account, relay and push destinations together.
On the first run the launcher enables account sign-in and leaves remote access off. Select **Sign in**
from the account menu and sign in or register in the browser. Use **My account** to check the model balance and
end desktop sessions. The browser requires its own sign-in. The [member page](http://192.168.1.19:4391/zh-CN/account/)
and the [operator console](http://192.168.1.19:4391/admin) use separate identities.

- The Electron main process uses the existing [AccountApi](../src/shared/account-api.ts). The
  [desktop adapter](../src/operations/desktop-account.ts) accepts `kettu-desktop` with a loopback
  callback and S256 PKCE. A code is single use and lasts two minutes. A member session lasts 12 hours.
  Access tokens last up to 15 minutes. A refresh rotates both tokens, with a 120-second retry window.
  Revoking the member session also expires its gateway credentials. The desktop shows the CNY balance to six decimal places.
  The member page lists pending holds separately. Storage usage is zero until [private works](private-works.md) is enabled.
- The account adapter uses the same Access, Ledger and PostgreSQL transactions as the member API.
  Catalog, orders and billing are available through that API. The operator console owns staff
  permissions, publishing, approvals and financial reports. The test platform implements desktop
  sign-in. Hosted Web OAuth, device-code sign-in and push need separate support.
  The optional [private works service](private-works.md) adds storage and a separate reader.
- The packaged desktop offers Claude Code and Codex. Before sign-in, `GET /api/models` returns
  published chat IDs, display names and context limits. Sign in to Kettu to use a published
  [platform model](../src/main/account/platform-models.ts) with Claude Code. The protocol bridge
  converts Messages requests to Responses for Astra, including WebSearch. Codex runs the user's
  CLI with its own account. The platform catalog refreshes every minute.
- Main exchanges the account token for a renewable [gateway credential](#model-gateway). Harnesses
  connect to an authenticated loopback listener. Speech tools have a separate capability. Main
  includes the current model version and can renew an expired credential once before dispatch. Signing
  out closes the listener and removes the account models.

## Maintain the relay

The [upstream relay](https://github.com/KettuAI/relay) runs as a separate Go service. From the Kettu
root, `pnpm build:relay` uses the adjacent `../kettu-relay` Git checkout. On first use it clones the
repository at v0.1.10 (`95b796523afe5ce1fbd9c5c73e9744fef05158f9`). Set `KETTU_RELAY_SOURCE` to use another
checkout or your fork. Update the checkout explicitly to change the upstream revision. Install the
Go toolchain specified in its `go.mod` on PATH, in `~/.cache/kettu/go1.27.5/bin` or set `KETTU_RELAY_GO`
to the executable. Node runs the build and deployment scripts. The test host needs Docker Compose,
curl and flock. The deployment uses SSH port 701 for file transfer and container administration.

1. Edit `../kettu-relay`. The build snapshots tracked files including local edits plus new Go files.
   Stage any other new build inputs in the relay checkout. The build tests that snapshot, compiles
   a Linux amd64 executable and packages the source, revision, notices and checksums in `out/relay/`.
2. Run `pnpm deploy:relay` to build and activate a release under `/opt/kettu-relay-test`. Inspect
   `current/src/` and `current/REVISION` for the running source and version. The service checks
   [its version](https://192.168.1.19:4393/v1) using the certificate in `data/tls/ip-cert.pem`.
   A failed startup or health check restores the preceding release when present.
3. Run `pnpm rollback:relay` to switch between the last two releases. Both use the same private
   `data/` directory for the access key, TLS identity and relay state. Keep this directory backed up.

To connect, copy the private link from the server to a user-only file with `scp -p -P 701
root@192.168.1.19:/opt/kettu-relay-test/relay-link.txt ~/.kettu-operations/relay-test.txt`. Paste it in
**Settings > Remote access > Your own relay**. The link includes a key and the certificate pin.
The desktop, daemon and iPhone can use this LAN address directly. The browser can use the desktop's
direct Web client. Serving the Web client through the relay requires a trusted HTTPS domain. See the
[upstream deployment guide](https://github.com/KettuAI/relay/blob/v0.1.10/docs/deploy.md#on-an-ip-address-alone).
This instance uses access keys. Account-based relay admission requires a separate configuration with
[relay token verification](https://github.com/KettuAI/relay/blob/v0.1.10/PROTOCOL.md#self-hosted-account-service-contract).

## Database tests

Use a disposable PostgreSQL 16 server on the test runner's loopback, port 5432, with an empty database
named `kettu_ops_unit`. Override the port with `KETTU_OPS_TEST_PORT` when needed. Set `KETTU_OPS_TEST_PASSWORD_FILE` to its private postgres password file and run
`bun test --tsconfig-override=tsconfig.node.json src/operations` from the repository root. Each test
creates and drops a separate database. The desktop Vitest run skips these Bun-specific suites.

## Check a transaction

To populate a fresh database, use a test client with JSON requests to the local service.
Send `POST /api/member/login` with `kind` set to `signUp`, a test email and a password of 8 to 256
characters. Use the returned member token as a Bearer token for subsequent member API calls.
Read the current product versions from `GET /api/member/me`. Send `POST /api/member/action` with
`kind` set to `order`, `sku` set to `monthly`, the product `version` and a unique `key`. Find the
new order in `profile.orders`. Send a second action with `kind` set to `pay` and the order's `id`.
Repeat with `pack` while the membership is active to test a top-up.

1. In **Products**, check the trial prices. The defaults are CNY 39 for a monthly allowance of CNY 39
   and CNY 9.90 for a top-up allowance of CNY 6.50. A pending order expires in 30 minutes.
2. In **Members**, find the test email or member ID. Check **Membership periods** and **Wallet
   batches**. A renewal queues a new period. Monthly balances expire at the period boundary.
   Top-up spending starts off. When enabled, top-ups remain usable on standard models after
   membership ends.
3. In **Orders**, search by order ID or payment reference. Open the credited order and follow
   **Wallet ledger** to the issuance. You can also search the ledger by batch ID or entry ID.
   Wallet balances, debits, holds and supplier costs use integer microyuan. Payments use cents.
4. After a test client uses the [model gateway](#model-gateway), look up its request or task ID
   in **Model requests**. Open the request to compare **Reserved** with **Charged**. Follow
   **Wallet ledger** to check the hold, charge and release of any unused funds.
5. For an unused pack with no holds, choose **Refund** on its order and enter a reason. In the
   reviewer tab, open **Approvals** and approve the request. Verify the refund in the order and
   ledger. **Reverse charge** on a settled model request restores the amount of that call.
   Restoring an expired batch issues a 30-day compensation credit.
6. In **Orders**, inspect **Reconciliation** and choose **Export daily totals**. Finance and the
   owner can export up to 31 UTC days including today. The reason and range are audited. The
   report groups requests by start date and reflects their current status, so corrections can
   change prior days.
   Test receipts and refunds are separate from estimated model cost. No account identifiers,
   generated text or prompts appear in the report.

## Operator workflows

| Role             | Allowed work                                                                                                                                    |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Support          | Look up masked accounts, end member sessions, retry paid orders and request compensation, extensions, refunds or reversals                      |
| Model operations | Restrict or restore new usage, pause checkout, models or channels, add channels, post notices and propose model, product, rate and hold changes |
| Finance          | Review changes, retry delivery, reconcile amounts and export daily totals                                                                       |
| Auditor          | Inspect records without modifying accounts or exporting the finance report                                                                      |
| Administrator    | Manage staff and perform the above actions, subject to independent approval                                                                     |

Changing a staff role, disabling an account or resetting its password ends existing sessions in both environments.
Use **My account** in **Platform settings** to change your own password.
An applicant cannot review their own proposal. A membership extension shifts the active expiry and
prepaid periods by 1–90 days without increasing the allowance. A renewal or rollover invalidates the
preview. Model and product changes create new versions. Restoring a previous rate also creates a
new version. Existing requests and orders retain their snapshots.

If a payment succeeded without delivery, retry the original paid order. Maintenance checks every
minute and on startup. Do not place a replacement order. When usage is ambiguous, the reservation
stays on hold. Inspect the request and seek review before releasing a hold early. An abandoned
reservation becomes uncertain after 15 minutes. Remaining uncertain holds are released after 24
hours without a user charge. Review provider records separately before resuming a paused channel.

## Publish a model

Use two tabs, one for the owner or a model operator and another for an independent reviewer.
Choose **Add model** from **Model routing → Models** to start with a blank ID and name.
Choose the model type and protocol. Chat accepts OpenAI Chat Completions, Anthropic Messages
and OpenAI Responses. Voice supports speech synthesis and transcription as agent tools.

1. Under **Basics**, enter the upstream model ID and display name. When the ID matches the
   [public model limits](../src/shared/model-facts.json), the form fills in the context window.
   A manual override takes precedence. Existing IDs and protocols stay fixed. Use **Duplicate**
   for a second offering with a different ID and price.
2. Under **Supplier cost**, check the upstream IDs and unit costs. Use **Move up** to make the
   preferred route first. Channels must support the exact protocol. The same upstream ID may
   mean different things on different channels. A model can use up to 16 distinct channels.
3. Use **Add channel** here or in **Upstream channels** to register another channel.
   Enter a unique channel ID, name, supplier, supported protocols, daily cost cap and concurrency
   limit. Multiple channels may share a supplier. Adding one saves it immediately but does not
   publish a model. Its supplier and capabilities are fixed. Register another channel for changes
   to these fields. Changes to its name, capacity, budget and reactivation need approval.
4. Under **Pricing**, set the user's price, request limit and model budget. Expand **Cost estimate**
   to see the cost and charge for a given quantity. The estimate uses the current capacity and
   remaining budget without submitting a job.
5. Enter a reason and choose **Submit for review**. **View this request** opens the approval.
   **Review in a new tab** opens it for a second sign-in. The link carries only the approval ID.
   A signed-in reviewer can also look up the approval ID or model ID in **Approvals**. Inspect
   the configuration and any differences, then approve. Refresh **Model routing** and select the
   published model to inspect its public price and route. Hidden models stay off the public list.
6. After the test client calls the model, find the request ID in **Model requests** to see the
   route, skipped channels and cost. **Upstream channels** shows affected models before a pause.
   Pausing a channel or model stops new dispatches immediately. Previously accepted jobs retain
   their reserved rate and route.
   Use **Rate history** to review an earlier compatible version before republishing it.

Use **Save for later** to pause a model draft at any step. Escape also keeps edits in the current
tab. Resume it from **Model routing** before reloading or signing out. A draft never persists to
disk. If someone published a new version while you were away, continue as a copy to avoid
overwriting the change. Use **Pending only** to see outstanding approvals. The catalog also
links directly to pending changes. If you enter an ID already in use or under review,
select the suggested alternative to keep your other settings.

If a model proposal is rejected, open it to read **Reviewer feedback**. **Revise and resubmit**
keeps the proposed settings and displays the feedback while you edit. Enter a new reason. The
original decision stays on file. If another version was published, use **Duplicate** instead.
Channel proposals can also be revised. Pausing a model or channel takes effect immediately
and invalidates any pending change to it. A reviewer must reject the obsolete request. A
reopened channel proposal then uses the latest settings so the channel stays paused.

In **Model routing**, expand **View model activity**. **Models to check** lists enabled models whose estimated request would fail or skip the primary
channel. Select a model to see the reason and change its mapping. Estimates use
the displayed snapshot and include reservations still open from earlier UTC days. Follow a channel
to see other models using it. **View requests** on a model covers all its channels. On a channel,
it shows only calls assigned to that channel. Use **Back** to return to the source record.

| Model type | Measurement                                   | Example base price in CNY     | Example at 1x                                          |
| ---------- | --------------------------------------------- | ----------------------------- | ------------------------------------------------------ |
| Chat       | Tokens with separate cache prices             | 26 in and 117 out per million | 1,000 regular input and 250 output tokens cost 0.05525 |
| Image      | Images                                        | 0.39 per image                | 2 images cost 0.78                                     |
| Voice      | Text to speech, by trimmed Unicode code point | 0.000195 per character        | 100 characters cost 0.0195                             |
| Voice      | Transcription, by whole second of audio       | 0.00104 per second            | 30 seconds cost 0.0312                                 |
| Video      | Whole seconds of generated video              | 1.04 per second               | 5 seconds cost 5.20                                    |

In **Model routing**, choose the model and **Edit pricing**. Set the **Price multiplier**
between 0.000001 and 100 with up to six decimal places. Existing prices default to 1.
The multiplier applies once to the entire user charge including cache reads and writes.
Both the hold and settlement use the rate version recorded at reservation. Each is rounded
up to the next microyuan when necessary. New requests use the new rate after approval.
The multiplier leaves procurement, channel capacity, cost caps and prior charges unchanged.

**Cost estimate** displays the wallet debit, the selected plan's share of revenue and the
supplier cost. At CNY 9 and 70 per million tokens the example chat costs the platform CNY 0.0265.
The minimum price for the selected plan excludes overhead, cache rates and promotions.
The [model gateway](#model-gateway) creates metered test requests after a model is published.

The service checks both UTC cost caps and the channel concurrency limit before dispatch. It
checks the next route only when a candidate is paused, at capacity or outside budget. The final
decision runs in the same transaction as the credit hold. Requests already sent are never
replayed on another provider. An operator cannot see creator prompts in model routing.

## Connect a live supplier

Use one random 32-byte binary key file for services sharing the catalog. Place it in each
service's private data directory as `provider-key` or set `KETTU_OPS_PROVIDER_KEY_FILE` to its
path. For a fresh installation, generate it once with `openssl rand 32` under a private umask
and transfer it over an authenticated channel. Keep a separate backup outside the database.
Never overwrite the file when updating the service. Losing it makes saved credentials unreadable.
The database and its snapshots hold the base address and an authenticated ciphertext bound to
that channel and address. Both gateways use the key at startup. If the key or connection is missing,
`GET /v1/models` reports `ready: false` and `unavailable_reason: "provider"` for otherwise eligible
live models. Check the signed-in model list after restarting the local service.

1. As an owner, open **Model routing > Upstream channels > Add channel** on the loopback
   console. Enable **Connect a live provider**. This deployment accepts new keys and key
   replacements only on the local listener. The LAN site uses plain HTTP.
2. Choose only protocols supported by the provider. Enter a public HTTPS base URL including
   its version path, for example `https://api.example.com/v1`, and the provider API key. The
   service appends `/chat/completions`, `/responses`, `/messages`, `/images/generations`, `/tools/tts`
   or `/tools/asr` according to the protocol.
   Use **Replace API key** on the same channel to rotate a key. Changing the destination
   requires a new channel and a reviewed model mapping.
3. Owners and model operators can choose **Fetch models** to check `GET /models` with the
   selected protocol's authentication. This reads up to 2,000 unique IDs from a bounded
   response without submitting a generation. The provider may list models for other protocols.
   Confirm the protocol before using an ID. A provider without discovery can be mapped manually.
4. Choose **Add model** next to an ID or select the channel in **Supplier cost**. Verify
   the suggested prices and limits. Approval publishes the live mapping to the member catalog.
   A model keeps its mode across edits.
   All routes on a model must use the same mode.
5. Responses suppliers must support streaming. The gateway assembles a JSON response for
   non-streaming callers. The image preset accepts one inline image per request with the
   standard generation options. Check **Model requests** for the selected channel and its cost.

## Model gateway

From the [test client](#check-a-transaction), send `POST /api/member/gateway` with an empty JSON
object and the member session's Bearer token. Use the returned gateway key as a Bearer token or
`x-api-key` for the following calls. Keep it in memory. The key expires after 30 minutes or when
its parent session ends.

Use `GET /v1/models` for public IDs, versions, protocols and readiness. Submit `messages` models
(including `standard`) to `POST /v1/messages`, `chat` models (including `writer`) to
`POST /v1/chat/completions` and `responses` models (including `coder`) to `POST /v1/responses`.
All three support JSON and SSE. Include the catalog `version` to reject a price change before billing.
Responses takes the complete `input` each time with `store` disabled.
Use a unique `Idempotency-Key` per request and a shared `X-Task-Id` for a multi-call job. A duplicate
key is rejected. Without a key, each request is treated as new.

Signed-in members can see available models even with a zero balance. The gateway checks the
spendable balance when reserving a request for chat, images or speech. If funds fall short,
it returns HTTP 402 before dispatch. Chat clients receive an `error.code` of `balance` and the
message `Insufficient balance`. The desktop uses this message for its localized balance notice.
Member generation runs in the account service's own gateway and returns the same error code
`balance`.

The pilot also supports `POST /v1/media/jobs` with a JSON body like the following. Use the current
model version from the list. Quantity must be an integer within the model's limit. Omit the prompt
for transcription. For narration, match quantity to the trimmed script length in code points.

```json
{ "model": "cover", "version": 1, "quantity": 2, "prompt": "Morning over the hills" }
```

For simulated models, image and both voice capabilities return a metering
receipt immediately. Video returns HTTP 202 and settles after about eight seconds, even if the
service restarts. The owning member can check a job with `GET /v1/media/jobs/{id}` or release its
hold before the deadline with `POST /v1/media/jobs/{id}/cancel` and an empty JSON object.
Simulated jobs return usage and charges without media files, upstream IDs or provider pricing.

The [catalog](../src/operations/catalog.ts) stores each approved version with its routes,
prices, limits and capabilities. The gateway resolves the selected channel through its
[encrypted connection](../src/operations/provider-connections.ts). Astra has a 300,000-token context window. Per million tokens, its base prices
are CNY 57.60 for regular input, 288 for output, 2.88 for cache reads and 72 for writes.
At 0.08x the effective prices are CNY 4.608, 23.04, 0.2304 and 5.76 respectively.
The configured purchase prices are estimates. The upstream streams Responses. JSON callers receive the final event's
response, with the same single settlement.

For live Responses, the gateway estimates the input from the actual request including tool
definitions, conversation history and image parts. It reduces the output token limit to fit the available
balance, reserving within the same transaction. The provider budget retains its separate byte bound.
The hold is temporary. The terminal event follows settlement using the upstream's reported usage.
For example, 23,584 uncached input tokens and 12 output tokens cost CNY 1.361895 at 1x
or CNY 0.108952 at 0.08x. A greeting with 36 input and 22 output tokens costs CNY 0.000673
at 0.08x. Actual token counts vary.
The desktop and member page use wallet value in CNY. Each microyuan is CNY 0.000001.
Top-up purchase prices can differ from their model allowance. Neither a new
subscription price nor supplier costs can reprice past usage.
For a standalone greeting the desktop sends Astra only the greeting and a brief reply instruction,
with no tools and at most 128 output tokens. Attachments, tool results and task instructions retain
the normal context. The next task still has the session history. For platform models the desktop
disables Claude Code's nonessential requests, including automatic session naming. With the
default small-model setting, Kettu also skips automatic titles on these routes so they never
silently fall back to a second billable response.

The desktop uses the member's receipts in integer microyuan, including for amounts below one cent.
The profile returns `wallet.availableMicroCny` and `wallet.heldMicroCny`. The local listener records request IDs
by session and start time. It sends only those IDs to `POST /v1/receipts`, which filters by account.
The turn total counts settled charges in `chargedMicroCny`. Each entry shows the hold in `reservedMicroCny` and the released amount separately.
The desktop accepts a total only when every recorded ID appears exactly once and no other
IDs appear. After a brief disconnect, a temporary gateway error or a valid but incomplete
set of receipts, it checks the same IDs once more after 500 ms. This lookup never resends
a model or tool request. If the set is still incomplete, the total stays unconfirmed.
The same applies when a call loses its response before the request ID arrives or the
listener has already discarded part of the turn's history.

If the gateway returns HTTP 502 after reserving funds, use its `X-Request-Id` to check the
receipt before retrying. A `released` receipt returns the hold to the wallet. An `uncertain`
receipt keeps funds on hold pending confirmation. The desktop refreshes the wallet in either case.
Requests rejected before reservation have no new receipt.

### Image models

The built-in `generate_image` tool lists ready live image models from `GET /v1/models`.
Their `image_capabilities` describe the allowed combinations. Choose a public `model` ID, or omit
it to use `gpt-image-2.6-flare` when available. The desktop selects a sole alternative when Flare
is absent and requires an explicit choice when multiple alternatives are available. Images stay
out of the chat model list. Text-to-image requests send only the prompt, model and image settings.
Editing also sends the selected image bytes and optional mask.

For generation, `POST /v1/tools/image` returns image bytes and
`POST /v1/images/generations` returns a JSON object with `created` and `data[0].b64_json`.
Send `X-Model-Version` from the catalog and a unique `Idempotency-Key` for each intended generation or edit.
Repeating a key across the image endpoints returns a conflict without a second charge. Successful responses include
`X-Request-Id` and `X-Charged-Micro-Cny`. The tool saves a new file in the working folder and
returns the operation (`generate` or `edit`), path, dimensions, byte count, media type, model and receipt.

```json
{
  "model": "gpt-image-2.6-flare",
  "prompt": "Morning mist over a quiet lake",
  "size": "1536x1024",
  "quality": "high",
  "background": "opaque",
  "output_format": "png",
  "n": 1
}
```

Each request produces one output image. Use PNG or WebP for a transparent background.
JPEG and WebP accept `output_compression` from 0 through 100 when the model supports it.
The legacy boolean `transparent_background` still works. Conflicting values and unsupported
options fail before reservation. The initial Flare rate is CNY 0.04 per image with a
CNY 1.30 budget estimate. Check both in **Model routing** against the provider agreement.
When Astra calls the tool, the turn total includes the image charge and the separate text
requests that select the tool and describe its result. Each model uses its own multiplier.

#### Edit an existing image

When `image_capabilities.edits` is true, the same tool accepts 1-based image numbers from the
current user message. Put the source first, followed by optional references. A single number
also works. In this example the second attachment is the mask and the third is a style reference.

```json
{
  "model": "gpt-image-2.6-flare",
  "prompt": "Make the ball cobalt blue and keep the original lighting.",
  "image": [1, 3],
  "mask": 2,
  "output_format": "png"
}
```

The desktop resolves these numbers and posts to `/v1/tools/image/edit` with `X-Image-Model`
matching the body and its dedicated image grant. This route returns image bytes. A gateway
client can instead send `POST /v1/images/edits` as multipart form data with `image` or repeated
`image[]` files, an optional `mask` file and the scalar options above. The response uses
`data[0].b64_json`. Both routes also accept JSON with an `images` array and optional `mask`,
each reference an object containing only `image_url` with an inline base64 image data URI.
Remote URLs, paths and file IDs are rejected.

Send up to 16 PNG, JPEG or WebP images, with a total of at most 16 MiB including the mask.
The mask must be a PNG under 4 MiB with an alpha channel and the first image's dimensions.
Transparent pixels identify the area to edit. For multiple selections on one picture, the board
combines them into a single mask. When areas have separate instructions, their individual
guides help the chat model describe each change. Pass only the combined mask to the image model.

The image provider can change pixels outside the mask. For a matched board edit, Kettu
previews the selected areas over the original version.
If the proportions differ, it offers to add the full result as a separate image.

#### Configure an image provider

[Connect a live supplier](#connect-a-live-supplier) with the image protocol and publish a model
with the vendor's upstream ID. The [image adapter](../src/operations/image.ts) accepts inline
image data. An approved route can specify `imageCapabilities`. The first value of each list is
the default and every channel for the same model must support the same options. Enable `edits`
only for vendors that accept multipart requests at `/images/edits`.

#### Speech and transcription

The desktop uses `deepseek-tts` for speech and `deepseek-asr` for transcription. A single
channel can support both protocols. Publish each model with its own rate and request limit.
DeepSeek pricing follows the [speech price list](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/#speech-pricing).
The session tool `synthesize_speech` sends text to `POST /v1/tools/tts` and saves a new WAV file.
Han characters count twice toward 10,000 characters. The `transcribe_audio` tool sends up to 8 MiB
of WAV or Ogg Opus audio to `POST /v1/tools/asr`. The gateway reserves 120 seconds and settles
against the returned duration rounded up to a second.

On a fresh database, `standard`, `coder` and `writer` simulate chat for gateway tests.
When a gateway starts with an enabled live chat connection, it pauses the initial versions
of these demos. Later operator changes take precedence. Both local and test gateways read the
same published versions from PostgreSQL. Each calls the selected supplier from its own host.
Provider requests honor `HTTPS_PROXY`, `ALL_PROXY` and `NO_PROXY`, then the host's manual system
proxy settings on macOS and Windows. Proxy selection uses the supplier hostname. Both direct
and proxied connections target a validated public address and use the supplier name for TLS.
Chat streams time out after three minutes without an event or ten minutes in total.

Before publishing a route, review the rate, output cap and UTC budget against the
actual provider contract. The budget uses configured cost estimates. Set an independent cap at the
provider. Only explicitly submitted content goes to that provider. Model failures never trigger an
automatic retry or a switch to another provider.

## Upgrading a legacy test ledger

Stop every service connected to the same database and take a backup before switching versions.
For an existing ledger with 13-microyuan units, run the new build once with
`bun --env-file=tools/operations/local.env out/operations/service.mjs migrate-wallet`.
The command checks reconciliation, converts balances, entries, holds, product allowances,
user rates and review amounts in one transaction, and records the unit in the database.
Existing charges retain their CNY value. Procurement, routing budgets and payment cents
stay unchanged. Repeating the command does not multiply a balance twice.
Check the report before restarting both services with the new build. Refresh open admin
and member pages. The daily report now exports net model debits in `net_charged_cny`.
Older snapshots are converted during restore into an empty schema.

## Backup and restore

For a database with private works, follow the [writer backup and restore steps](private-works.md#backup-and-restore).
For the default deployment, run `pnpm backup:operations`. The command prints the private JSON snapshot location and reconciliation
counts. The snapshot contains password hashes and account data. It excludes sessions.
Keep the snapshot's `video-assets/` directory beside `operations.json`. Restore verifies each
file and writes it to the target database or its configured video store.
Check the differences and pending deliveries before continuing.

To rehearse recovery, configure the PostgreSQL variables and password file for a separate, empty schema
and run `bun out/operations/service.mjs restore /path/to/operations.json`. Restore rejects a populated
schema and rolls back on reconciliation differences. Start the service against the restored schema
and verify the original orders, balances and pending deliveries.

## Before any public rollout

The asynchronous `MerchantChannel` interface in [checkout.ts](../src/operations/checkout.ts)
describes merchant checkout, event verification, status and refunds. No merchant is configured.
A real deployment still needs a verified callback and refund lifecycle, independent staff identities
with MFA, production hosting, secret management, monitoring, recovery drills and pricing approval.
Keep the test checkout and initial credentials private to the test environment.
