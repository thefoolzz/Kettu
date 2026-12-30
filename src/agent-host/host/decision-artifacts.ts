import { CANVAS_FILE, parseCanvasDoc } from '@shared/canvas-doc'
import { ArtifactError, type ArtifactStore } from '../artifacts/store'

export async function resolveDecisionArtifactFrame(
  artifacts: ArtifactStore,
  projectPath: string,
  artifactId: string,
  frame: string,
): Promise<{ version: number; width?: number; height?: number } | { error: string }> {
  try {
    const found = await artifacts.read(artifactId, projectPath ? { project: projectPath } : {})
    const canvasFile = found.files.find((file) => file.path === CANVAS_FILE)
    if (!canvasFile) {
      return {
        error: `Artifact "${artifactId}" is not a canvas artifact (missing ${CANVAS_FILE}).`,
      }
    }
    const raw = (await artifacts.bytes(found, canvasFile)).toString('utf8')
    const doc = parseCanvasDoc(raw)
    const page = doc.pages.find((item) => item.id === frame)
    if (!page) {
      const available = doc.pages.map((item) => item.id).join(', ')
      return {
        error: available
          ? `Artifact "${artifactId}" has no frame "${frame}". Available frames: ${available}.`
          : `Artifact "${artifactId}" has no frames in its canvas.`,
      }
    }
    return {
      version: found.version.version,
      width: page.width,
      height: page.height,
    }
  } catch (error) {
    if (error instanceof ArtifactError) return { error: error.english }
    return { error: (error as Error).message || `Could not read artifact "${artifactId}".` }
  }
}

export async function resolveInboxArtifactInfo(
  artifacts: ArtifactStore,
  projectPath: string,
  artifactId: string,
): Promise<{ title: string; version?: number } | null> {
  try {
    const found = await artifacts.read(artifactId, projectPath ? { project: projectPath } : {})
    return {
      title: found.artifact.title,
      version: found.version.version,
    }
  } catch {
    return null
  }
}
