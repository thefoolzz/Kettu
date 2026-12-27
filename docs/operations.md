# Operations on the test LAN

The local and test services share PostgreSQL 16, including staff accounts, sessions, model
configuration and the credit ledger. Payments and refunds are simulated. A configured live model
can still incur real charges. Desktop projects and media account cookies stay on the desktop.

## Start locally

Use the repository's [Node and pnpm setup](../CONTRIBUTING.md) to build. Only the operations
service runs on Bun 1.4.2, using its built-in PostgreSQL client. The test deployment supplies
PostgreSQL at `192.168.1.19:15439`. The database accepts `kettu_ops` connections to `kettu_operations`
from the `192.168.1.0/24` LAN and the container network using SCRAM password authentication.
To change the allowed subnet, update [pg_hba.conf](../tools/operations/pg_hba.conf) and reload PostgreSQL.

Keep a private copy of the application database password from the server's `secrets/operator` in
`~/.kettu-operations/pgpassword` (mode 0600), or set `KETTU_OPS_PASSWORD_FILE`. Start the service from the repository root.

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

The sidebar has six pages. Open **Approvals** from **Overview**, **Credit ledger** from
**Members**, **Products** from **Orders** and **Audit log** from **Platform settings**.
Use **Model routing** for the catalog and channel activity and **Model requests** for usage.

## Test deployment

The deployment directory is `/opt/kettu-operations-test`. Run `pnpm build:operations` locally. Copy the
contents of `out/operations/` to `app/` there, and copy `compose.yaml`, `test.env`, `pg_hba.conf` and
`init.sql` from [tools/operations](../tools/operations) into the deployment directory. The service runs
as UID 1000 with a read-only application mount and a private writable `data/` directory.

On first provision, create the parent directory with mode 0700. Install the official Linux x64
Bun 1.4.2 executable as `runtime/bun` with mode 0755. Create distinct random password files
`secrets/postgres` and `secrets/operator` inside a root-only directory. The container users must be
able to read the individual mounted files. The database initializes `kettu_operations` and grants
`kettu_ops` ownership of the `operations` schema. Mount the Panshi and DeepSeek API keys from
`secrets/panshi` and `secrets/deepseek` as read-only files for UID 1000. Preserve `postgres/` and
`secrets/` on updates.

From the deployment directory, run `docker compose up -d --wait`. After updating application files,
run `docker compose up -d --force-recreate --no-deps app`. Verify [health](http://192.168.1.19:4391/health)
and `docker compose ps`. The health check reads PostgreSQL. This HTTP deployment is for the private test LAN.

## Run a desktop against the platform

Build the macOS arm64 test app with `pnpm package:claude`. The build needs Go for the protocol
bridge. On first use Kettu installs the pinned Claude Agent SDK from npm after checking its digest.
Use `pnpm desktop:test` for the LAN platform or start the local
operations service and use `pnpm desktop:local`. Each launcher uses a separate profile under
`~/.kettu-operations/desktop-{test,local}` and sets the account, relay and push destinations together.
On the first run the launcher enables account sign-in and leaves remote access off. Select **Sign in**
from the account menu and sign in or register in the browser. Use **My account** to check credits and
end desktop sessions. The browser requires its own sign-in. The [member page](http://192.168.1.19:4391/zh-CN/account/)
and the [operator console](http://192.168.1.19:4391/admin) use separate identities.

- The Electron main process uses the existing [AccountApi](../src/shared/account-api.ts). The
  [desktop adapter](../src/operations/desktop-account.ts) accepts `kettu-desktop` with a loopback
  callback and S256 PKCE. A code is single use and lasts two minutes. A member session lasts 12 hours.
  Access tokens last up to 15 minutes. A refresh rotates both tokens, with a 120-second retry window.
  Revoking the member session also ends its model grants. The desktop shows whole available credits.
  The member page shows the exact thousandths in PostgreSQL. Storage usage is zero on this deployment.
- The account adapter uses the same Access, Ledger and PostgreSQL transactions as the member API.
  Catalog, orders and billing are available through that API. The operator console owns staff
  permissions, publishing, approvals and financial reports. The test platform implements desktop
  sign-in. Hosted Web OAuth, device-code sign-in, push and cloud storage need separate support.
- The packaged desktop offers Claude Code and Codex. Before sign-in, `GET /api/models` returns
  published chat IDs, display names and context limits. Sign in to Kettu to use an authorized
  [platform model](../src/main/account/platform-models.ts) with Claude Code. The protocol bridge
  converts Messages requests to Responses for Astra, including WebSearch. Codex runs the user's
  CLI with its own account. The platform catalog refreshes every minute.
- Main exchanges the account token for a renewable [gateway credential](#model-gateway). Harnesses
  connect to an authenticated loopback listener. Speech tools have a separate capability. Main
  includes the current model version and can renew a refused grant once before dispatch. Signing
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
named `kettu_ops_unit`. Set `KETTU_OPS_TEST_PASSWORD_FILE` to its private postgres password file and run
`bun test --tsconfig-override=tsconfig.node.json src/operations` from the repository root. Each test
creates and drops a separate database. The desktop Vitest run skips these Bun-specific suites.

## Check a transaction

To populate a fresh database, use a test client with JSON requests to the local service.
Send `POST /api/member/login` with `kind` set to `signUp`, a test email and a password of at least
10 characters. Use the returned member token as a Bearer token for subsequent member API calls.
Read the current product versions from `GET /api/member/me`. Send `POST /api/member/action` with
`kind` set to `order`, `sku` set to `monthly`, the product `version` and a unique `key`. Find the
new order in `profile.orders`. Send a second action with `kind` set to `pay` and the order's `id`.
Repeat with `pack` while the membership is active to test a top-up.

1. In **Products**, check the trial prices. The defaults are CNY 39 for 3,000 monthly credits
   and CNY 9.90 for a 500-credit pack. A pending order expires in 30 minutes.
2. In **Members**, find the test email or member ID. Check **Membership periods** and **Credit
   batches**. A renewal queues a new period. Monthly credits expire at the period boundary.
   Top-up spending starts off. When enabled, top-ups remain usable on standard models after
   membership ends.
3. In **Orders**, search by order ID or payment reference. Open the credited order and follow
   **Credit ledger** to the issuance. You can also search the ledger by batch ID or entry ID.
   The service stores credits in thousandths, payments in CNY cents and costs in millionths of CNY.
4. After a test client uses the [model gateway](#model-gateway), look up its request or task ID
   in **Model requests**. Open the request to compare **Reserved** with **Charged**. Follow
   **Credit ledger** to check the hold, charge and release of any unused credits.
5. For an unused pack with no holds, choose **Refund** on its order and enter a reason. In the
   reviewer tab, open **Approvals** and approve the request. Verify the refund in the order and
   ledger. **Reverse charge** on a settled model request restores the credits for that call.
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
prepaid periods by 1–90 days without issuing extra points. A renewal or rollover invalidates the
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
3. Use **Add channel** here or in **Upstream channels** to register another simulated supplier.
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

| Model type | Measurement                                        | Example user price       | Example input                                               |
| ---------- | -------------------------------------------------- | ------------------------ | ----------------------------------------------------------- |
| Chat       | Input and output tokens, with separate cache rates | 2 in and 9 out per 1,000 | 1,000 regular input and 250 output tokens cost 4.25 credits |
| Image      | Images                                             | 30 per image             | 2 images cost 60 credits                                    |
| Voice      | Text to speech, by trimmed Unicode code point      | 0.015 per character      | 100 characters cost 1.5 credits                             |
| Voice      | Transcription, by whole second of audio            | 0.08 per second          | 30 seconds cost 2.4 credits                                 |
| Video      | Whole seconds of generated video                   | 80 per second            | 5 seconds cost 400 credits                                  |

Chat procurement uses CNY per million tokens. Media procurement uses CNY per displayed unit.
Select **Edit pricing** on an existing model to change its rates. Set the daily cost cap in CNY.
**Cost estimate** displays charges and costs before submission. The 4.25 credits above are worth CNY 0.05525 at
CNY 39 for 3,000 credits. At CNY 9 and 70 per million tokens the supplier cost is CNY 0.0265.
The minimum shown for each unit rounds up to a supported price that covers that supplier rate
on the selected plan. This excludes overhead, cache rates and promotional credits.
The [model gateway](#model-gateway) creates metered test requests after a model is published.

The service checks both UTC cost caps and the channel concurrency limit before dispatch. It
checks the next route only when a candidate is paused, at capacity or outside budget. The final
decision runs in the same transaction as the credit hold. Requests already sent are never
replayed on another provider. An operator cannot see creator prompts in model routing.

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

The pilot also supports `POST /v1/media/jobs` with a JSON body like the following. Use the current
model version from the list. Quantity must be an integer within the model's limit. Omit the prompt
for transcription. For narration, match quantity to the trimmed script length in code points.

```json
{ "model": "cover", "version": 1, "quantity": 2, "prompt": "Morning over the hills" }
```

The catalog editor creates simulated models. Image and both voice capabilities return a metering
receipt immediately. Video returns HTTP 202 and settles after about eight seconds, even if the
service restarts. The owning member can check a job with `GET /v1/media/jobs/{id}` or release its
hold before the deadline with `POST /v1/media/jobs/{id}/cancel` and an empty JSON object.
Simulated jobs return usage and charges without media files, upstream IDs or provider pricing.

The [managed routes](../src/operations/managed.ts) are provisioned once and keep approved changes
across restarts. The service binds credentials and endpoints. The editor can change prices,
limits and availability. Astra uses 300,000 tokens of context and the [Panshi standard price](https://panshiapi.com/pricing/)
converted at CNY 7.2 per USD and CNY 39 per 3,000 credits. Its purchase costs use Panshi's
published low-end estimate. The upstream streams Responses. JSON callers receive the final event's
response, with the same single settlement.

DeepSeek pricing follows the [speech price list](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/#speech-pricing).
The session tool `synthesize_speech` sends text to `POST /v1/tools/tts` and saves a new WAV file.
Han characters count twice toward 10,000 characters. The `transcribe_audio` tool sends up to 8 MiB
of WAV or Ogg Opus audio to `POST /v1/tools/asr`. The gateway reserves 120 seconds and settles
against the returned duration rounded up to a second.

The original built-in chat models also start simulated.
Mapping a simulated built-in to catalog channels disconnects it from future environment changes.
For an unmapped built-in, configure the matching three variables
only for the service process. Use a complete HTTPS endpoint with no embedded credentials or query.
Never put keys in source, client configuration, logs or a shared shell history.

| Protocol                | Endpoint                  | Credential                | Upstream model              |
| ----------------------- | ------------------------- | ------------------------- | --------------------------- |
| Claude Messages         | `KETTU_OPS_CLAUDE_URL`    | `KETTU_OPS_CLAUDE_KEY`    | `KETTU_OPS_CLAUDE_MODEL`    |
| OpenAI Chat Completions | `KETTU_OPS_OPENAI_URL`    | `KETTU_OPS_OPENAI_KEY`    | `KETTU_OPS_OPENAI_MODEL`    |
| OpenAI Responses        | `KETTU_OPS_RESPONSES_URL` | `KETTU_OPS_RESPONSES_KEY` | `KETTU_OPS_RESPONSES_MODEL` |

The test server publishes route versions and the approved user list to PostgreSQL. The local service
uses `KETTU_OPS_GATEWAY_ORIGIN` to forward model and speech requests to the test service. Only the
test service needs upstream keys.

Set `KETTU_OPS_LIVE_USERS` to a comma-separated list of approved member IDs on the service.
Other users cannot use a live channel. First review the rate, output cap and UTC budget against the
actual provider contract. The budget uses configured cost estimates. Set an independent cap at the
provider. Only explicitly submitted content goes to that provider. Model failures never trigger an
automatic retry or a switch to another provider.

## Backup and restore

Run `pnpm backup:operations`. The command prints the private JSON snapshot location and reconciliation
counts. The snapshot contains password hashes and account data. It excludes sessions and live usage grants.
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
