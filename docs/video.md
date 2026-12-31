# Video editing

The agent calls `create_artifact_from_type` with type `video`. Supply a `video.json`
document with its media or use `video_template` to create the document from an editable
film or scene. The storyboard, timeline and chat preview share one document. The editor lives in
[`features/artifacts/video`](../src/renderer/src/features/artifacts/video). The standalone
[reader](../src/renderer/src/viewers/video/main.tsx) has no desktop bridge. It can show
embedded stills, text and motion, and indicates when the source media lives on another device.

## Keyframes and transitions

Select a visual clip and use the diamond in Transform to record its current pose. Move the
playhead and drag the preview or change position, scale, rotation or opacity. With keyframes
enabled these edits record the changed properties at the playhead. Choose an outgoing curve
at a keyframe and jump between points with the two arrows. Click a timeline diamond to seek,
drag it to retime the point between its neighbors, or enter the exact clip frame in Transform.
Escape cancels a drag. Releasing commits one undo step. Splitting preserves the original
motion, fades and interpolation endpoints, including points outside the visible interval.

For contiguous main clips, click the transition control at the cut or open Motion on the
incoming clip. Dissolve, wipe, slide and circle
reveal hold the outgoing final image under the incoming frames. Duration is capped at the
incoming shot's contiguous length. A split during a transition continues the entrance on
the next piece. Audio and the edit boundary keep their original timing.

## Working with a project

Ask for a video in chat. The active conversation opens a preview when the tool runs.
Choose Expand editor to edit, or reopen an existing video from its chat card or the library.
Drop files onto the editor to place them on
the timeline. In an existing project, use the Media panel to import without placing. To sketch
shots first, open From script and enter one line per shot, separating the visual description,
narration and optional title with a vertical bar. Review the shot count, duration and narration
length. Choose a local image for each shot or import several in order. The selection advances
to the next empty shot. A shot can stay empty until you add media or confirm a generation.
Adding the storyboard takes one undo step. Import subtitles separately as SRT.

Drag the divider above the timeline to resize it, or double-click to reset. Drag a main
shot to reorder it with its linked layers. With magnetic editing on, trimming a main edge
refits the linked cues and narration, and deleting the last piece of a shot also removes
its linked layers. Hold Alt for a free move or trim. The eye and speaker
controls affect both preview and export. The player's mute button affects preview only.

When the editor has focus, Space toggles playback. Left and Right step one frame, or one
second with Shift. Up and Down jump to adjacent cuts. Home and End seek to either end. With
Command on macOS or Control elsewhere, B splits a clip, D duplicates it, S saves, Z undoes
and Shift+Z redoes. Splitting a main clip keeps the pieces in one shot. Use the inspector
on a later piece to make it a separate shot.

The [format](../src/shared/video.ts) uses integer frames with an exclusive end. A clip's
`shot` groups it with a main clip. Unlinked layers stay at their absolute time when a shot
moves. An unlinked music bed spanning the entire cut follows its end up to the available
source duration. Set Follow video end in the Clip inspector to override that behavior.
A timed clip consumes `sourceDuration` source frames in `duration` timeline frames, with
native speed as the default. Adjust Clip speed in the inspector from 0.25 to 4. The host validates the document and checks locks against the saved version. Unlocking
and changing protected content require separate writes.

## Chat and generation

Select a clip to include its version, identifiers and frame range in a message. Use the
player's frame reference for a specific instant, or pin a clip while examining other shots.
The agent reads the latest project and calls `update_artifact` with its `id`, `base_version`
and a `video` edit. In `video.operations`, up to 50 ordered operations share one write
and one undo step. Use `set`, `keyframe`, `trim`, `split`, `delete`, `duplicate`, `moveShot`,
`replace`, `insert`, `scene`, `template` and `preset`. A single `clip` and `set` or an array of draft `shots` also works. The host
uses the [shared editing operations](../src/shared/video/operations.ts), checks the affected
tracks and writes a new version. A stale base requires reading the project again. The
editor follows the saved version and supports Undo. Chat carries a plain-language reply.
The [host reference](../src/agent-host/artifacts/types/video.ts) contains examples.

For example, the following operations animate a title and then retime its second point.
The `frame` and `moveTo` values in `keyframe` count from the clip start. A `set` merges fields
at one point, `remove: true` deletes it and `set.keyframes` replaces the full array. Trim,
split and inspection use project frames.

```json
[
  { "op": "keyframe", "clip": "title", "frame": 0, "set": { "y": 8, "ease": "easeOut" } },
  { "op": "keyframe", "clip": "title", "frame": 24, "set": { "y": 0 } },
  { "op": "keyframe", "clip": "title", "frame": 24, "moveTo": 18 }
]
```

On desktop, `inspect_video_frames` takes the video id, saved version and one to four
distinct frame numbers. It returns the rendered images in the requested order along with
the active clips, shots, timing and any transition with its held source frame. The timeline's warning menu jumps to possible
visual gaps, missing shots and overlapping narration or subtitles.

## Video templates

In the editor, open **Templates** beside **Media**. Hover over a film or scene to play
its sample. Select a template to preview it at the project's aspect ratio and frame rate.
Choose a shot to adjust its text, timing, media or script. Drag the edited template to a
cut on the main track or use the actions under the preview. **Edit with AI** focuses the
composer with the current shot and draft changes attached. Send the request in chat.
Each application is one undo step. Select the resulting clips to change the copy, data,
background, palette and entrance length in the inspector.

- **Films** offers six sequences. Append a sequence or choose **Style current shots**
  to apply its title, subtitle, motion, transition and palette settings to an existing
  cut. Styling keeps the current media, text, audio and shot timing. It skips internal
  cuts in a split shot and leaves keyframed camera moves in place.
- **Scenes** offers twelve animations, including titles, charts, a counter and a lower
  third. Insert a shot, overlay a scene on a selected main clip or replace an existing
  scene. Overlay and replacement inherit the target's timing.
- **Styles** offers 22 text, motion, transition and palette presets for one clip or
  all compatible clips.
- **Mine** saves the current layout on this device for this account. The saved data
  includes clips, text, effects, timing, aspect ratio, frame rate and typed media slots.
  Source files, paths and library keys stay with their original project. Restoring replaces
  the current cut. It matches media of the same type in import order, preferring assets
  already on the timeline. The target needs enough media of sufficient duration, unlocked
  tracks and shots, and a matching frame rate if it has timed assets.

### How the catalog works

The [catalog](../src/shared/video/template-catalog.ts) gives each film or scene a stable
ID, version, purpose, tags, aspect ratio, poster time and ordered slots. Each slot names
its role, scene kind, duration and localized sample. For example, Product launch uses
Orbit Launch (6 seconds), stacked type (3), comparison (4) and an end card (3). Its
16-second timeline has four ordinary shots. Each clip records its origin in
`template` with `id`, `version` and a zero-based `slot`. New insertions also have an
`instance` shared by their clips so two copies can be edited independently.

The [template input](../src/shared/video/template-input.ts) accepts bounded JSON overrides.
The [editor and agent](../src/shared/video/templates.ts) expand them into the same video
project. A slot with a picture or video puts that asset on the main track and links the
scene as an overlay. The trusted [Remotion components](../src/renderer/src/features/artifacts/video/scene-artwork.tsx)
render [validated scene data](../src/shared/video/scenes.ts) in the editor, reader, frame
inspection and export. Project data cannot supply executable components.

### How OpenMotion defines a template

OpenMotion distinguishes two [workflows](https://github.com/nexu-io/openmotion/blob/main/shared/catalog.ts).
Its [built-in projects](https://github.com/nexu-io/openmotion/blob/main/template-library.ts)
use `registry-item.json` to map source paths to project destinations. Built-ins and
Prism entries with an HTML project use `template`. Guidance entries use `recreate`.
The [repository catalog](https://github.com/nexu-io/openmotion/blob/main/docs/template-repository.md)
uses the following files.

| File                        | Purpose                                                                               |
| --------------------------- | ------------------------------------------------------------------------------------- |
| `catalog.json`              | Stable IDs, order, locales and categories                                             |
| `<id>/template.json`        | Metadata, localized differences, source references and project files in `entry.files` |
| `<id>/TEMPLATE.md`          | Usage, status and attribution                                                         |
| `<id>/source/motion.md`     | Editable inputs, layout, motion phases and review criteria                            |
| `<id>/source/manifest.json` | File paths, sizes and hashes                                                          |
| `<id>/source/preview.html`  | Reference playback                                                                    |

[Orbit Launch](https://github.com/nexu-io/openmotion/tree/c30a2ea9ba20d68a51e652214432ce3a93d0621d/library/templates/catalog/motion-orbit-launch)
has an empty `entry.files`. Kettu implements its six-second guide as a native Remotion
scene. The source workflow is `recreate` and the local workflow is `editable`. The rings,
signal, two headline lines and supporting line use the shared timing definition. The
text settles at 2.6 seconds. The default review frames at 30 fps are 0, 45 and 105.
The line chart adapts a separate [RenderComp example](https://github.com/RenderComp/free-remotion-templates).
The [notices](../src/renderer/src/features/artifacts/video/LICENSES.txt) cover Orbit Launch
under Apache-2.0 and the chart under MIT.

### Using templates from chat

Search the built-in catalog with `list_video_templates`, for example
`{"query":"OpenMotion"}`. The result includes both `orbit` and the `launch` film that uses
it. Call `get_video_template` with `{"id":"orbit","locale":"en","fps":30}` to read the
ordered slots, defaults, editable fields, timing, provenance and review frames. Choose
24, 25, 30 or 60 fps. Replace sample copy and numbers with the user's content.

Example input to `create_artifact_from_type` for a single scene

```json
{
  "type": "video",
  "title": "Studio launch",
  "video_template": {
    "id": "orbit",
    "version": 1,
    "locale": "en",
    "fps": 30,
    "slots": [{ "title": "Studio launch", "subtitle": "Meet the team" }]
  }
}
```

For embedded media, declare `video_template.assets` and supply matching files in the
same call. When editing, use existing asset IDs. Pass operations like these to
`update_artifact` in `video.operations` with the current artifact ID and base version.

```json
[
  { "op": "template", "mode": "fit", "template": { "id": "launch", "version": 1 } },
  { "op": "preset", "preset": "ember" }
]
```

Omit `slots` for `fit`. For insertion, supply `after` with a shot ID or `frame` at a shot
boundary. Omitting both appends the template. For `overlay` and `replace`, provide a clip ID
and one scene without a duration or media override. To edit an existing group, use
`mode: "customize"`, the ID of a clip in the group and only the changed fields in
`template.slots`. Use `{}` for each skipped slot. To change a single title, send
`{"op":"scene","clip":"graphicsId","set":{"title":"New title"}}`. On footage use the
linked `sceneClip` for graphics and `mainClip` for script and timing. The catalog gives
default review frames. After editing, pass the saved version and the returned
`reviewFrames` to `inspect_video_frames` for the actual cut.

## Media generation

Image and narration requests are separate from chat. Each request requires confirmation.
The agent host reads the text from the saved shot and resolves the selected provider there.
Compatible connections need an API base and either an image endpoint returning
`data[0].b64_json` or a speech endpoint returning WAV. A configured chat provider may lack
these endpoints. In that case check the provider's usage before making another request.
Completed candidates remain in the local library. Closing the editor drops queued requests.

## Local media and rendering

[VideoLibrary](../src/shared/video-library.ts) stores managed originals by content under
`video-media` in the desktop data folder, separated by account. Each artifact gets a grant
for the originals it uses. Relinking checks the original digest and restores the copy shared
by those projects. Keep this directory when backing up a project. The artifact JSON alone
does not include managed originals.

Both the player and the export worker use the same [composition](../src/renderer/src/features/artifacts/video/composition.tsx).
The worker reads the saved version requested at export time. It serves the selected originals
over temporary loopback URLs and renders to a temporary file beside the destination. It needs
an installed Chrome or Chromium browser in a location listed in [worker.ts](../src/main/video/worker.ts).
On Windows it also looks for Edge. A separate worker prepares posters, waveforms and proxies.

`pnpm dev` and `pnpm build:only` bundle the composition into `out/video`. If changing the
composition while the dev server is running, run `node tools/build/video.mjs` before comparing
preview and export. Keep the Remotion packages on the same version. In an unpacked application
check that both the composition and the platform compositor are outside the ASAR archive.
Confirm the applicable Remotion distribution terms before shipping a build.
