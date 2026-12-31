# Extending the artifact viewer

Start by deciding where the new data lives. A frame, a note or a picture belongs to an existing
canvas. A work with its own versioned file format and reader can be a new artifact type.

## Adding something to a canvas

The UI calls a canvas in `canvas.json` a **page** and a placed HTML file a **frame**. Keep those
identities stable when moving or renaming either. [The document model](../src/shared/canvas-doc.ts)
defines the file, its limits and the operations the host can apply. Check the operation against
locked frames, undo, saving, reopening and a concurrent agent write.

An image board is a canvas with managed HTML and PNG pairs. [The board classifier](../src/shared/picture-board.ts)
also decides which files can safely be omitted on export. A mixed board may have HTML referring
to any of its images, even after a frame was removed from the layout. Check the exported files
as well as the visible frames.

## Adding a typed artifact

1. Add the content entry, viewer names by format, export formats and supported modes to
   [ARTIFACT_DEFINITIONS](../src/shared/artifact-types.ts). Begin with `modes: ['view']` and
   `exports: []` for a reader. Keep older viewers available when extending the format. The
   highest format number is current.
2. Add a host package under [types](../src/agent-host/artifacts/types/registry.ts) with validation,
   guidance and the capabilities it needs. Register it in `packages` and choose how changes
   overlap held pieces in [writes.ts](../src/agent-host/artifacts/types/writes.ts). Keep the host
   formats aligned with the viewers. Add a migration for each step to a newer format.
3. Put each viewer in `src/renderer/src/viewers/<viewer-name>/main.tsx` and import its stylesheet.
   [The viewer build](../vite.viewers.config.mts) discovers these entries. Use
   [mount](../src/renderer/src/viewers/common/mount.tsx) and the supplied config. A viewer can
   run without the app bridge. Keep app stores, desktop APIs and host imports out of its bundle.
4. Register the icon, panel width, contents title and optional outline in
   [KIND_UI](../src/renderer/src/features/artifacts/kinds.ts). Supply the English and Chinese
   artifact and marketplace labels. A read-only type can use the generic framed surface.
   Provide a dedicated editor when the type needs editing, comment anchors or custom navigation.

The library, search, switcher, attachments and session links use the shared kinds. The original
three types in [known-types.ts](../src/agent-host/artifacts/known-types.ts) describe older clients
that advertise no types. Preserve that compatibility list.

[Video editing](video.md) describes the desktop media library, direct edits from chat and
the separate build for local rendering.

## Working on the shared viewer

[ArtifactViewer](../src/renderer/src/features/artifacts/artifact-viewer.tsx) assembles the main
view and the session panel. Keep their behavior together. A read-only type that uses the framed
reader needs no branch in this component.

The modules under [viewer](../src/renderer/src/features/artifacts/viewer/) own these decisions.

- `source.ts` resolves the selected version, connection, available modes and sheet data. The
  shell can know the kind while the reader is still loading. `latest` excludes history and
  deleted items. `atHead` also excludes a temporary preview from a comment.
- `surface.tsx` connects a dedicated reader or editor. `failure.tsx` handles missing and
  unreadable versions. `notice.tsx` chooses which status to show above readable content.
- `navigation.ts` handles comparisons, requests to jump to a change and saved positions.
  `contents.tsx` supplies the outline and the toolbar's location menu. Save the position only
  after the requested destination has been reached.
- `editing.ts` restores drafts and passes a selection to the adjacent composer. `interaction.tsx`
  handles mode changes, shortcuts and closing one layer at a time.
- `discussion.ts` connects threads and inline comments. `agents.tsx` identifies the target
  session for questions and repairs and shows where an agent is writing.
- `actions.ts` connects presentation and page downloads. `toolbar.tsx` supplies the same
  action targets to the visible buttons and the overflow menu.

## Enabling actions

| Action                 | Where to make the decision                                                                                                                                                                                                                                                                                                                                     |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| View, comment and edit | [viewer-modes.ts](../src/renderer/src/features/artifacts/viewer-modes.ts) applies version, board and connection state to the supported modes. Keep host write checks in place.                                                                                                                                                                                 |
| Export                 | [use-export-actions.ts](../src/renderer/src/features/artifacts/actions/use-export-actions.ts) combines the declared formats with host, plugin and Office support. Provide the actual converter before advertising a format.                                                                                                                                    |
| Share                  | [artifact-host.ts](../src/renderer/src/features/artifacts/artifact-host.ts) resolves the host and existing links. New private works need a supported [reading copy](private-works.md) and matching service support. Saving privately leaves the public link on its previous version.                                                                           |
| Present                | [use-presentation.tsx](../src/renderer/src/features/artifacts/presentation/use-presentation.tsx) maps content to sheets and restores the last position. New targets need a [contract](../src/shared/artifact-presentation.ts), [main-process validation](../src/main/artifacts/presentation-plan.ts), a check against the opened version and a player address. |

Cards and sidebar rows use the head. Viewer actions take the displayed version and selected
file or sheet through [target.ts](../src/renderer/src/features/artifacts/actions/target.ts).
Use `savedVersion` or `takeVersion` before taking the latest content out of the editor.

## Checking the result

- Build the viewers and verify the new entry in `out/viewers/parts.json`. Open a saved example
  through the library. Check the content and its assets in the actual frame.
- Compare the card, sidebar menu, toolbar, overflow menu and shortcuts. Try a narrow panel,
  an older version, a deleted item and an empty item. Check both themes and languages.
- For presentation, click inside the content, navigate, open and close the grid, exit, then
  reopen. Verify the content of the last sheet and check that typing in a field stays local.
- For sharing, verify private save, sharing, updating, revoking and deletion with a fake service.
  Check that switching accounts clears the previous account's link state.
