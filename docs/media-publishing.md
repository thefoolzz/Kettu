# Media accounts and publishing

Start in the article viewer to choose accounts yourself, or ask an agent to prepare a batch in a
desktop conversation. Both routes use the same local accounts and record results in the article's
**Publishing history**. Only the user can sign in or approve a batch.

## Connect an account

1. Open **Settings › Media accounts** and choose a platform. Sign in through the platform window.
   You can also add an account from the article's **Publish to media** dialog.
2. Use **Add account** for another identity on the same platform. Signing in to an existing account
   refreshes its connection and keeps its history under the same local ID.
3. If a sign-in expires, choose **Sign in again** and use the original identity. A different identity
   leaves the original connection unchanged. Use **Open dashboard** to check the account.
4. To disconnect, save unfinished work and choose **Remove from this computer**. Confirming closes
   the account window and clears its local sign-in. Prior deliveries remain in the article history.

## Review a batch

- **From an article**, open **Publish to media**, select one or more accounts and choose an action
  for each platform. Adding another Xiaohongshu account resets that platform to **Fill editor**.
  Select **Publish publicly** again only if all the selected Xiaohongshu accounts should post.
- **From a conversation**, check the action, title, image count and cover for each account. Choose
  **Preview version** to read the article. The confirmation button counts public posts separately.
  If a destination is wrong, decline the batch and ask for a corrected one in a new turn.
- **After confirming**, check each account in **Publishing history**. Open a waiting editor to finish
  the post or choose a WeChat cover. For an uncertain submission, use **Check on platform** before
  attempting another delivery. A locked account in the picker opens its history.

For example, a batch with a WeChat draft, two public Xiaohongshu posts and one Douyin editor shows
**Confirm 4 · 2 public**. Once all four operations finish, the Douyin post still needs your review
in the platform editor. Check Xiaohongshu for the status of each submitted post.

## Conversation approval

```mermaid
sequenceDiagram
    participant Agent
    participant Host as Agent host
    participant Main as Main process
    participant User as Original desktop window
    participant Publisher as Local publisher

    Agent->>Host: Request actions for an article version and accounts
    Host->>Host: Check project, tool access and local turn
    Host->>Main: Forward the selection with the session and window
    Main->>Publisher: Check accounts and read local content
    Publisher-->>Main: Preview per account
    Main-->>User: Show one confirmation card
    alt Declined, cancelled or expired
        Main-->>Host: End the request without delivery
    else Confirmed in the original window
        User->>Main: Confirm this request
        Main->>Publisher: Recheck bindings and article version
        Publisher->>Publisher: Record valid jobs before dispatch
        Publisher-->>Main: Accepted or blocked
        Main-->>Host: Return the decision
    end
    Host-->>Agent: Report the decision
    Agent->>Host: Check results for an accepted request
    Host->>Main: Read delivery history
    Main-->>Host: Return per-account outcomes
    Host-->>Agent: Report outcomes without private identifiers
```

## Responsibilities

| Component                                                                      | Responsibility                                                                                                                                                                                                        |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Agent host](../src/agent-host/media-publishing/tools.ts)                      | Expose the built-in MCP tools under Artifacts. Derive the project, session and window from the caller and the active local turn. Check that the article belongs to this project and the requested version is current. |
| [Main process](../src/main/media-publishing/proposals.ts)                      | Validate the request again, prepare the preview, own the pending decision and return a limited result. The agent control channel has no approval method.                                                              |
| [Conversation](../src/renderer/src/features/media-publishing/request-card.tsx) | Show the version, destinations, actions, titles, picture counts and covers. The originating window can preview the article, decline or confirm the whole batch.                                                       |
| [Publishing service](../src/main/media-publishing/service.ts)                  | Recheck account bindings and article files, record jobs before dispatch, then run the platform adapters. Manual publishing uses the same delivery store and duplicate checks.                                         |

The tools require an ordinary user session prompted from a local desktop window. Paired devices,
external MCP clients, plugins, delegated sessions and background tasks cannot use that window's
authority. The [plugin rules](../src/shared/plugin-tools.ts) keep all six tools closed even for a
plugin with the artifacts permission.

Switching focus to a platform editor leaves the original turn's window in charge. Treat account names
and article text as data. The agent receives local account IDs, names, platforms and last known
connection states. Platform identities, browser profiles, cookies and draft identifiers stay private.

## Tool sequence

1. Call `get_media_capabilities` and `list_media_accounts`. Use the first supported action by default.
   Ask the user to choose when multiple accounts match. A disconnected account needs a user sign-in.
2. Call `prepare_media_publish` with the current article ID, version and one target per account.
   The check reads local content without uploading anything. Show any issues before proceeding.
3. Call `request_media_publish` with the same selection. It repeats the checks even if the caller
   skipped preparation. Preview opens the requested version on the first selected platform. Use
   the article viewer to switch platforms. Only a desktop confirmation can start delivery.
4. Use `get_media_publish_status` with `articleId` and `requestId` to report each destination.
   Use `list_media_publish_history` with `articleId` for earlier batches and follow `nextOffset`
   until it is null. History contains delivery attempts. Pending and declined cards are transient.

| Platform                 | Default       | Additional action                                        |
| ------------------------ | ------------- | -------------------------------------------------------- |
| WeChat Official Accounts | `save_draft`  | None                                                     |
| Xiaohongshu              | `fill_editor` | `publish` only on explicit user request and confirmation |
| Douyin                   | `fill_editor` | None                                                     |

## Decisions and retries

Only one card can be pending per session. A call that returns `pending` can be repeated with the
same selection during the turn to wait on the existing card. Stop on decline, cancellation or expiry.
A card expires after ten minutes. Ending the turn or closing its original window cancels a pending
card. If the article changes or an account reconnects, the latest decision remains available as
`changed` for the rest of the turn or until the next decision. Check the current article and
accounts before requesting a fresh review.

An `accepted` decision means the jobs were recorded. Check each delivery even if the batch is
`finished`. Report `draft_saved` as a saved draft, `editor_ready` as needing user action and
`submitted` as a submission awaiting platform confirmation. For `unknown`, ask the user to verify
the platform before taking further action. Never replay the whole batch after a partial failure.

## Adding a platform

Define the supported actions and their safe default in the [shared contract](../src/shared/media-publishing.ts).
Keep target validation in the [request parser](../src/shared/media-requests.ts). Project the article
into the platform format in the [source reader](../src/main/media-publishing/source.ts) and implement
the [platform adapter](../src/main/media-publishing/platforms). Keep credentials and platform-specific
receipts inside the local publisher. Reuse the same six tools and the desktop decision flow.
