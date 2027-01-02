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

Open **Transitions** to preview 32 transitions. Drag one to a cut, or select the incoming
main clip and use **Motion**. Adjust duration, easing and, where supported, direction and
intensity. The transition holds the outgoing image underneath the incoming shot. Its
duration is capped at the contiguous length of that shot. A split during a transition
continues the entrance on the next piece. Audio and the cut keep their original timing.

**Motion** also sets entrance, exit and loop animations. **Effects** stacks up to 12 effects
per layer from 25 choices. Set a range and add intensity points at the playhead. With points
enabled the slider edits the interpolated value at the current frame. **Filters** opens the
color controls with one of ten presets. Adjust the eleven controls, hold to compare with the
original, save a preset locally or apply the grade to unlocked shots.

## Working with a project

Ask for a video in chat. The active conversation opens the preview in a tab. Choose
**Expand editor** to start editing. From the library, **Edit in tab** opens the video beside
its conversation or a new chat in the same project. Switching tabs preserves the playhead,
selection, timeline zoom and scroll position. **Discuss this frame** brings the chat draft
into view. On narrow windows, click the reference in the draft to return to the video.

Drop files onto the editor to place them on the timeline. In an existing project, use the
Media panel to import without placing. To sketch
shots first, open From script and enter one line per shot, separating the visual description,
narration and optional title with a vertical bar. Review the shot count, duration and narration
length. Choose a local image for each shot or import several in order. The selection advances
to the next empty shot. A shot can stay empty until you add media or confirm a generation.
Adding the storyboard takes one undo step. Import subtitles separately as SRT.

Drag the divider above the timeline to resize it, or double-click for automatic height.
Choose **Fit** to fit the whole duration and reset the timeline height. Drag across
empty space to select multiple clips. Press Command+G or Ctrl+G to group or ungroup them.
Press M to toggle a marker at the playhead. Drag a main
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

## Audio and captions

Open **Audio** to audition library tracks and imported audio. The bundled collection has
30 music loops and 60 sound effects. Drag audio to
the timeline or use **Match sounds to cuts** to place separate cues. Select music to set
volume points, show beats, snap cuts to beats or lower the mix under speech. The speech
level caps the music during audible voice clips. Recovery controls how quickly it rises again.

Use **Text** to create captions from narration, align them to voice clips, style them together
and export SRT. Each cue can have a second language, highlighted words and a timed reveal.
When speech access is configured, **DeepSeek captions** sends up to 120 seconds of the
selected recording for paid transcription. Cue lengths are estimated from the transcript.

## Chat and generation

Select a clip to include its version, identifiers, frame range and playhead at send time.
Pin the clip to keep it as the target while examining other shots. **Discuss this frame**
quotes a fixed project frame. A template preview identifies the focused slot in its draft.
The agent reads the latest project and calls `update_artifact` with its `id`, `base_version`
and a `video` edit. In `video.operations`, up to 50 ordered operations share one write
and one undo step. Use `set`, `keyframe`, `trim`, `split`, `delete`, `duplicate`, `moveShot`,
`replace`, `insert`, `scene`, `template`, `preset`, `transition`, `effect`, `animate`, `filter`,
`captions`, `sound`, `soundCuts` and `alignBeats`. A single `clip` and `set` or an array of
draft `shots` also works. The host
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
Switching video tabs or returning from chat restores the draft and selected shot for the
same project version. **Back to project** dismisses the preview.
Each application is one undo step. Select the resulting clips to change the copy, data,
background, palette and entrance length in the inspector.

- **Films** includes 144 bundled sequences in ten categories. Filter by aspect ratio and
  motion style to find UI motion, 3D shapes, kinetic type, photo collages, photography
  and motion graphics. Set the total length and lock individual shot lengths. Flexible
  shots share the remaining time within their source limits. Choose
  music, transition sounds and captions. Append a sequence or choose **Style current shots**
  to apply its title, subtitle, motion, transition and palette settings to an existing
  cut. Styling keeps the current media, text, audio and shot timing. It skips internal
  cuts in a split shot and leaves keyframed camera moves in place.
- **Scenes** includes twelve bundled animations, including titles, charts, a counter and a lower
  third. Insert a shot, overlay a scene on a selected main clip or replace an existing
  scene. Overlay and replacement inherit the target's timing.
- **Styles** offers 33 text, motion, transition and palette presets for one clip or
  all compatible clips.
- **Mine** saves the current layout on this device for this account. The saved data
  includes clips, text, effects, timing, aspect ratio, frame rate and typed media slots.
  Source files, paths and library keys stay with their original project. Restoring replaces
  the current cut. It matches media of the same type in import order, preferring assets
  already on the timeline. The target needs enough media of sufficient duration, unlocked
  tracks and shots, and a matching frame rate if it has timed assets.

### How the catalog works

With cloud services enabled, the desktop editor and its agent tools read the same
[published collection](operations.md#video-library) from `GET /api/video-assets`. Use the
refresh button beside search to fetch changes immediately. The service filters member assets
by current access. The desktop caches the catalog and verified downloads under
`video-catalog/` by service and account. Offline access uses the last successful catalog
and cached media until membership expires. An empty published collection stays empty.
When cloud services are off, the local editor uses the bundled collection.

Published templates reference a built-in layout and set editable defaults. For example,
this preset sets the first scene's title, animation and glow.

```json
{
  "id": "launch",
  "version": 1,
  "slots": [
    {
      "title": "Studio launch",
      "visual": {
        "enter": { "kind": "rise", "frames": 18 },
        "effects": [{ "kind": "glow", "strength": 35 }]
      }
    }
  ]
}
```

Film slots accept a `layout` and a `photo` ID from the [scene catalog](../src/shared/video/scenes.ts).
Collage slots can use up to two additional still IDs in `extraPhotos`.
For example, `{"id":"travel","slots":[{"layout":"split","photo":"ridge"}]}` opens with a
mountain photograph beside the title. The [example photos](../src/renderer/src/features/artifacts/video/LICENSES.txt)
ship with the editor, viewer and renderer. Supplying a slot asset replaces the sample photos.

The project saves the resolved scenes, effects, grading and transition fields in `video.json`.
When the publication differs from the layout, `template.resource` records its ID and version.
Adding uploaded music or a cue copies the verified audio into the project's managed media.
This keeps the saved timeline playable and exportable after a revision or withdrawal.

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

Search the current catalog with `list_video_templates`, for example
`{"query":"OpenMotion"}`. The result includes both `orbit` and the `launch` film that uses
it. Call `get_video_template` with `{"id":"orbit","locale":"en","fps":30}` to read the
ordered slots, defaults, editable fields, timing, provenance and review frames. Choose
24, 25, 30, 50, 60, 90 or 120 fps. Replace sample copy and numbers with the user's content.

Use the published ID and version in `video_template`. For tracks, search with
`{"kind":"music"}` or `{"kind":"sfx"}` and use the returned `sound` operation in
`update_artifact`. Tracks marked `templateMusic` can also be selected in a film's `music` field.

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
`reviewFrames` to `inspect_video_frames` for the actual cut. For audio-only changes, check
`audioClips` in the update result and skip inspection when `reviewFrames` is empty.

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

Under **Canvas and playback**, choose a preview frame rate, zoom and pan the canvas or choose
a preview quality. Preview rates are whole multiples of the project rate, up to 120 fps.
For example, a 30 fps project can preview at 60, 90 or 120 fps. This device remembers the
choice per project. Animation and the timeline cursor use the faster clock, while edits,
timecodes and export defaults follow the project rate. Video footage retains its source cadence.
Automatic
mode prepares a proxy for videos over 20 MiB on visible picture tracks. The two manual sizes
limit the long edge to 960 or 480 pixels. Clearing proxies selects original media for this
project. Export and frame inspection always use the originals.

Export the entire timeline, the selection or a custom range as H.264 MP4 or transparent VP9
WebM. The first and last frames in the range picker are inclusive at the project frame rate.
Choose 720p, 1080p, 1440p or 2160p, 24, 25, 30, 50, 60, 90 or 120 fps and an optional bitrate. PNG saves
a single frame with optional transparency. Opaque artwork retains its background.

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
