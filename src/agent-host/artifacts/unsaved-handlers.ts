// The requests about changes of the user's that are not in a version yet: a canvas's operations,
// which the host holds, the user's diagram edits, and the edits open viewers hold.

import { writeContent } from './types/writes'
import type { Handlers } from '../rpc'
import { writeDiagram } from './diagram-writes'
import type { ArtifactStore } from './store'
import type { ArtifactTypes } from './types/registry'
import { saveFirst } from './viewer-edits'

export function unsavedHandlers(
  artifacts: ArtifactStore,
  types: ArtifactTypes,
): Pick<
  Handlers,
  | 'artifacts.canvas'
  | 'artifacts.canvasOps'
  | 'artifacts.canvasSave'
  | 'artifacts.canvasConvert'
  | 'artifacts.writeVideo'
  | 'artifacts.writeDiagram'
  | 'artifacts.edits'
  | 'artifacts.saveFirst'
> {
  return {
    'artifacts.canvas': ({ id }) => artifacts.canvases.state(id),
    'artifacts.canvasOps': ({ id, ops, client, clientSeq }) =>
      artifacts.canvases.apply(id, ops, client, clientSeq),
    'artifacts.canvasSave': ({ id }) => artifacts.canvases.save(id),
    'artifacts.canvasConvert': ({ id }) => artifacts.canvases.convert(id),
    'artifacts.writeVideo': async (params) => {
      if ((await artifacts.get(params.id)).type?.name !== 'video')
        throw new Error('Expected a video artifact')
      return writeContent(artifacts, types, params)
    },
    'artifacts.writeDiagram': (params) => writeDiagram(artifacts, types, params),
    'artifacts.edits': async ({ id, client, state, ask }, { portId }) => {
      if (state !== 'saved') await artifacts.reaches(id)
      artifacts.edits.report(id, portId, client, state, ask)
    },
    'artifacts.saveFirst': ({ id }) => saveFirst(artifacts, id),
  }
}
