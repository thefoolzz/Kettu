import { createContext } from 'react'

/** Only views in the local Devices pane can offer a file picker or start an AVD on click. */
export const DeviceViewContext = createContext<((avd: string) => void) | null>(null)
