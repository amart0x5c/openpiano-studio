import { contextBridge, ipcRenderer } from 'electron'
import type { Studio } from '../shared/studio'

const studio: Studio = {
  journal: () => ipcRenderer.invoke('library:journal'),
  exercise: (item, remove) => ipcRenderer.invoke('library:exercise', item, remove),
  record: (id, seconds, bar) => ipcRenderer.invoke('library:record', id, seconds, bar),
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
