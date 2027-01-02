import { EXPORT_FORMATS } from '@shared/artifact-types'
import { artifactFileType } from '@shared/artifact-files'
import { avType } from '@shared/media-signatures'
import {
  embeddedVideoKind,
  emptyVideo,
  parseVideo,
  TRACKS,
  VIDEO_INKS,
  VIDEO_MOTIONS,
  type VideoProject,
} from '@shared/video'
import { SCENE_PALETTES } from '@shared/video/scenes'
import type { ContentDraft, TypePackage } from './registry'

function check({ entry, paths, changed }: ContentDraft): string[] {
  try {
    const video = parseVideo(entry ?? '')
    const problems = video.assets.flatMap((asset) =>
      asset.path && !paths.has(asset.path) ? ['Missing media ' + asset.path] : [],
    )
    for (const [path, bytes] of changed) {
      const kind = embeddedVideoKind(path)
      if (kind !== 'audio' && kind !== 'video') continue
      const media = avType(Buffer.from(bytes.subarray(0, 65536)), path)
      if (media?.kind !== kind || media.mimeType !== artifactFileType(path))
        problems.push('Media signature does not match ' + path)
    }
    return problems
  } catch (error) {
    return [(error as Error).message]
  }
}
export const videoType = {
  name: 'video',
  title: 'Video',
  summary: 'A video storyboard and frame-based timeline, edited and rendered locally.',
  formats: { 1: { check } },
  capabilities: [],
  exports: EXPORT_FORMATS.video,
  guidance:
    'Read the format reference. Create an editable timeline with create_artifact_from_type, type video. Include video.json and its media in files or choose video_template via list_video_templates and get_video_template. Read the latest video.json before editing. Use inspect_video_frames on desktop for visual checks. Save related edits together with update_artifact video.operations. Reply in plain language. Never put edit data in chat, run code, invent library keys or request paid media.',
  references: {
    format: {
      title: 'Video format',
      text: [
        'Search the current film and scene catalog with list_video_templates. Use the returned id and version. Call get_video_template with id, locale and project fps (24, 25, 30, 50, 60, 90 or 120) for slot defaults, source and reviewFrames. These frames refer to the default cut. Check saved timings after edits. To create, send type video, title and video_template {id,version,locale,fps,slots}. Supply ordered slot overrides, e.g. {"id":"orbit","version":1,"slots":[{"title":"Launch","subtitle":"New this week"}]}. Include media as video_template.assets with matching source files. Replace all sample claims and data.',
        'Film templates accept totalSeconds (0-600, exclusive of zero), optional music id marked templateMusic in the catalog, soundCuts:true for separate transition cues and captions:true for subtitles from each supplied narration. Set seconds only on shots with a fixed length. The rest share the remaining duration. Each instance has its own music. Use music:null to remove that bed. These options are for insert and customize. Narration is script text. Use existing audio assets for recorded voice.',
        'In video.operations insert {op:"template",template:{id:"line",slots:[{title:"Sales",rows:[{label:"May",value:3}]}]},after:"shot1"}. Omit after to append. Use mode:"fit" for film styling while retaining timings, captions and media. Use mode:"overlay" and clip for a scene over a main clip. Use mode:"replace" on a scene. For a style use {op:"preset",preset:"amber",clip:"title1"}, omitting clip for all applicable clips.',
        'A template reference in chat names the current artifact, operation and target. focusedSlot is the zero-based slot the user is viewing. Read that video.json and get_video_template. Fill every new scene with content for the request, respecting user overrides. Set prompt and narration in a main slot for editable script text. For an existing template, use {op:"template",mode:"customize",clip:"clipId",template:{id:"launch",slots:[{title:"Arrival"},{},{narration:"Compare both views."}]}}. This patches the selected instance in place. Omitted fields and empty slots keep their current values.',
        'For individual or split scenes use {op:"scene",clip:"sceneClipId",set:{title:"Arrival"}}. A template over footage has two layers. When present, sceneClip identifies the graphics overlay for op scene, and mainClip identifies the footage for script and duration changes. Pass nonempty reviewFrames returned by update_artifact to inspect_video_frames with the saved version. Use templateClips for other shots. For audio-only edits skip frame inspection and check the saved settings in audioClips. Read video.json for automation points or omitted clips.',
        'This video.json shows a still for five seconds with a three-second voice recording and a separate subtitle.',
        JSON.stringify({
          ...emptyVideo(),
          assets: [
            { id: 'lake', name: 'Lake', kind: 'image', path: 'images/lake.jpg' },
            { id: 'vo', name: 'Narration', kind: 'audio', path: 'media/voice.wav', frames: 90 },
          ],
          clips: [
            {
              id: 'visual',
              shot: 's1',
              track: 'main',
              start: 0,
              duration: 150,
              asset: 'lake',
              narration: 'We reached the lake at dawn.',
              motion: 'push',
            },
            { id: 'voice', shot: 's1', track: 'voice', start: 0, duration: 90, asset: 'vo' },
            {
              id: 'line',
              shot: 's1',
              track: 'subtitle',
              start: 0,
              duration: 90,
              text: 'We reached the lake at dawn.',
            },
          ],
        } satisfies VideoProject),
        'In files, give {"path":"video.json","content":"<the JSON string above>"}, {"path":"images/lake.jpg","source":"lake.jpg"} and {"path":"media/voice.wav","source":"voice.wav"}. Use real working-directory files as source. Each asset path matches a file path, and each media clip references its asset id. No library lookup or registration is needed.',
        'Lengths, trim and start are integer frames. End is exclusive. Unique short ASCII ids with hyphen or underscore. Main clips require a shot id. Overlays, narration and text can link to that shot. Use one main clip per shot initially. Ratios 16:9, 9:16, 1:1 or 3:4. No code, HTML, absolute paths or URLs.',
        'Tracks: ' +
          TRACKS.join(', ') +
          '. Motions: ' +
          VIDEO_MOTIONS.join(', ') +
          '. Optional properties: strength, scale, opacity, volume (percent), x and y (percent from center), rotation (degrees), fadeIn and fadeOut (frames), align (left, center, right), size, stroke, muted and flipX for visual media.',
        'Use images/ for PNG, JPEG or GIF and media/ for audio (WAV, MP3, M4A, OGG) or video (MP4, WebM). Use ASCII filenames. Limit 20 MiB per source, 64 MiB total. For audio and video set frames to the playable frame count at project fps. The source interval is [trim, trim + (sourceDuration or duration)). It must fit within frames. For audio and video, sourceDuration / duration is playback speed (0.25-4). Omit sourceDuration for native speed.',
        'Find available tracks with list_video_templates kind music or sfx. Use the returned operation with its id and version, e.g. {"op":"sound","sound":"glass-relay","version":1,"volume":46,"newId":"bed"} to score the cut, or supply clip to replace a matching layer. Add {"op":"soundCuts"} for separate transition sounds. Use op set on music for loop, duck (0-100 absolute speech ceiling, 100 disables), recovery (1-600 frames), bpm (30-300), beatOffset and beats (boolean). Set pre-fader gain in integer dB (-24 to 12). Set volumePoints on sound clips as ordered [{frame,volume}] local frames, volume 0-100. Use {"op":"alignBeats","clip":"bed"} to align main cuts to the music grid.',
        'A main clip displays an image or video asset or one of the built-in scenes. A voice clip with audio provides narration. A prompt or narration string alone is a draft for later generation in the editor. Tell the user which media is still missing.',
        'Text uses ink and accent (' +
          VIDEO_INKS.join(', ') +
          '), face sans, serif or mono, size in pixels at 1080p, background boolean. Timing and style fields use integers. Subtitle y defaults to 36.',
        'Query list_video_templates kind effect, filter, animation or text. Apply the returned operation to the actual clip. A template slot can also provide visual with enter, cycle, exit, grade or effects. For an effect use {op:"effect",clip:"id",set:{kind:"flare",from:4,duration:40,strength:60,points:[{frame:12,strength:30}]}}. Up to 12 ordered effects per layer. Points use effect-relative frames. Supply index to replace or index with remove:true instead of set to delete. Set effects to the complete reordered array to reorder. For color use op filter with preset or set grade with integer fields -100..100, sharpness, grain and vignette 0..100.',
        'Use {op:"animate",clip:"id",set:{enter:{kind:"pop",frames:12},cycle:{kind:"float"},exit:{kind:"fade"}}}. Each phase accepts frames and strength 0..100. To generate or align subtitles from narration use {op:"captions",clip:"mainId",preset:"singAlong",align:true}. Omit clip for the whole project. Supply translation, highlight (comma-separated), accent, reveal (none/type/words/karaoke/punch/count) on title or subtitle clips. Use op preset to restyle existing titles or subtitles.',
        'For visual animation set keyframes to an array of up to 128 strictly increasing local frames, e.g. [{"frame":0,"scale":100,"ease":"smooth"},{"frame":45,"scale":125,"x":-8}]. Use integer x/y (-150..150%), scale (1..500%), rotation (-360..360), opacity (0..100). Outgoing ease is linear, smooth, easeIn, easeOut, hold or a cubic Bezier array [x1,y1,x2,y2] in 0..1. Setting keyframes replaces the full array. An empty array clears it. For a single change prefer the keyframe operation. Cuts can retain offscreen points and internal timing offsets. Query list_video_templates kind transition for IDs and parameters. Use {"op":"transition","clip":"incoming","set":{"transition":"whip","transitionFrames":12,"transitionEase":"easeOut","transitionDirection":"left","transitionIntensity":65}} on adjacent main clips. Omit clip for all shot boundaries. Use none to remove. Frames 1..600. For incremental changes use op set. The previous final frame is held underneath, with no audio or duration change.',
        'For animated graphics use a scene instead of asset on main or overlay. Supply the entire scene each time. A scene replaces the current visual. The following are complete scene values:',
        JSON.stringify({
          kind: 'bars',
          title: 'Reach',
          palette: 'ocean',
          rows: [
            { label: 'May', value: 35 },
            { label: 'June', value: 72 },
          ],
        }),
        JSON.stringify({
          kind: 'counter',
          title: 'Complete',
          palette: 'iris',
          value: 86,
          unit: '%',
          enterFrames: 36,
        }),
        JSON.stringify({
          kind: 'kinetic',
          title: 'The journey',
          palette: 'ember',
          subtitle: 'Chapter one',
        }),
        'Palettes: ' +
          SCENE_PALETTES.join(', ') +
          '. Title up to 80 characters, subtitle 120, unit 12, 1-8 rows with labels up to 24. Values up to one billion in magnitude, bars and lines nonnegative. Text scenes use subtitle. See get_video_template for each scene kind. Optional enterFrames 1-600. On a scene, clip.trim is the animation offset in frames. Splitting preserves animation timing. Use real values from the user. Never send code or add scenes unrelated to the request.',
        'In a chat reference, frame is a quoted project frame. Otherwise playhead is the project frame at send time, and may lie outside a pinned clip. Keep clip as the editing target. For a request like "from here", check the frame against the saved range and subtract the clip start for clip-relative fields.',
        'For a visual question or a frame reference on desktop use inspect_video_frames with id, version and frames, e.g. [0,29,30]. It returns 1-4 ordered, composited images, active layers and transitions with the held frame index. Inspect relevant frames on both sides of cuts and check the saved result. Prefer the referenced version for inspection and the latest version for editing.',
        'Use update_artifact with the actual id and base_version. Send related changes in one atomic video.operations list of 1-50 steps. Reference earlier inserts and cuts by id. All frames and shot indexes start at zero. Example:',
        JSON.stringify({
          id: 'art_...',
          base_version: 1,
          video: {
            operations: [
              { op: 'set', clip: 'visual', set: { duration: 120, motion: 'push', strength: 12 } },
              { op: 'set', clip: 'line', set: { text: 'At dawn', ink: 'gold', size: 54 } },
              { op: 'set', clip: 'voice', set: { volume: 85, fadeOut: 5 } },
              {
                op: 'insert',
                clip: {
                  id: 'label',
                  track: 'title',
                  shot: 's1',
                  start: 30,
                  duration: 45,
                  text: 'Lake',
                  motion: 'rise',
                },
              },
            ],
          },
        }),
        'Only change supported fields. Set text on a title or subtitle. Edit prompt or narration on main for the script. To change the spoken words a new recording is needed. Set duration on main to ripple: linked layers keep their relative timing, audio keeps its source range, later shots move together. A full-length unlinked music bed follows the cut unless followEnd is false. A main start change moves linked layers on a single-piece shot.',
        'A keyframe uses a zero-based frame relative to its clip. Set merges only the supplied transform properties at that point. A new point needs at least one transform. To move an existing point use moveTo within the clip and between its neighbors. To delete one use remove. Use only one of set, moveTo or remove. For example, to animate a zoom:',
        JSON.stringify([
          { op: 'keyframe', clip: 'visual', frame: 0, set: { scale: 100, ease: 'smooth' } },
          { op: 'keyframe', clip: 'visual', frame: 45, set: { scale: 128 } },
          { op: 'keyframe', clip: 'visual', frame: 45, moveTo: 60 },
        ]),
        'Other operations (examples are independent):',
        JSON.stringify([
          { op: 'trim', clip: 'visual', edge: 'right', frame: 120, ripple: true },
          { op: 'split', clip: 'visual', frame: 90, newId: 'second' },
          { op: 'duplicate', clip: 'line', newId: 'line2' },
          { op: 'delete', clip: 'line' },
          { op: 'moveShot', shot: 's1', index: 0 },
          { op: 'replace', clip: 'visual', asset: 'lake' },
          {
            op: 'insert',
            clip: {
              id: 'next',
              shot: 's2',
              track: 'main',
              asset: 'lake',
              start: 150,
              duration: 90,
            },
          },
        ]),
        'Trim sets the left or exclusive right edge in project frames. It leaves a gap unless ripple is true on main. Main delete closes the cut and removes linked layers when deleting the last piece, unless ripple is false. Split uses a project frame and keeps the same shot. Duplicate a single-piece main to append it with its linked clips. Main insert requires a new shot at a cut. Replace and insert take only existing project asset ids, never paths, keys or URLs.',
        'One change can use video={"clip":"visual","set":{"motion":"push","strength":20}}. Append only draft shots with video={"shots":[{"prompt":"Lake","narration":"We arrived.","seconds":5,"title":"The lake"}]}. Each successful call saves one version. Review changedClips, duration in frames and issues, then use the returned version for the next edit. On conflict read the latest head. Summarize the result in plain language without code or edit data.',
      ].join('\n'),
    },
  },
} satisfies TypePackage
