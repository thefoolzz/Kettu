import type { DeviceInfo } from '@shared/device-host'
import { canRecordDeviceVideo, canTakeDeviceScreenshot } from '@shared/device-pane-state'
import { useDevicesStore } from '@renderer/stores/devices'
import { canRecord } from './device-capture'
import { isRunning } from './device-marks'

/** What can be taken of the device's screen now, and since when a recording of it runs. */
export function useCapture(device: DeviceInfo): {
  screenshot: boolean
  record: boolean
  since: number | null
} {
  const stream = useDevicesStore((s) => s.streams[device.id])
  const recording = useDevicesStore((s) => s.recording)
  const running = isRunning(device)
  return {
    screenshot: canTakeDeviceScreenshot(running, stream),
    record: !recording && canRecordDeviceVideo(running, stream, canRecord()),
    since: recording?.deviceId === device.id ? recording.since : null,
  }
}
