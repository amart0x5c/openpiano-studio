import { contextBridge, ipcRenderer } from 'electron'
import type { Studio } from '../shared/studio'

const studio: Studio = {
  info: () => ipcRenderer.invoke('studio:info'),
  list: () => ipcRenderer.invoke('library:list'),
  load: (id) => ipcRenderer.invoke('library:load', id),
  save: (piece) => ipcRenderer.invoke('library:save', piece),
  recognize: (image) => ipcRenderer.invoke('recognize', image),
  cancel: () => ipcRenderer.invoke('recognize:cancel'),
  openFolder: (which) => ipcRenderer.invoke('open-folder', which),
  chooseWorkspace: () => ipcRenderer.invoke('choose-workspace'),
}
contextBridge.exposeInMainWorld('studio', studio)
