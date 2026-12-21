import type { Status } from '../shared/ai'
import { contextBridge, ipcRenderer } from 'electron'
import type { Studio } from '../shared/studio'

const studio: Studio = {
  update: (action) => ipcRenderer.invoke('update', action),
  ready: () => ipcRenderer.send('studio:ready'),
  onUpdate: (listener) => {
    const fn = (_: unknown, state: import('../shared/update').UpdateStatus) => listener(state)
    ipcRenderer.on('update:status', fn)
    return () => {
      ipcRenderer.off('update:status', fn)
    }
  },
  provider: (action, route, key, remember) =>
    ipcRenderer.invoke('ai:provider', action, route, key, remember),
  aiPreference: (key, enabled) => ipcRenderer.invoke('ai:preference', key, enabled),
  aiStatus: () => ipcRenderer.invoke('ai:status'),
  onStatus: (update) => {
    const handler = (_: unknown, value: Status) => update(value)
    ipcRenderer.on('ai:status', handler)
    return () => {
      ipcRenderer.removeListener('ai:status', handler)
    }
  },
  manage: (action, id) => ipcRenderer.invoke('ai:manage', action, id),
  ask: (request) => ipcRenderer.invoke('ai:ask', request),
  stop: (id) => ipcRenderer.invoke('ai:stop', id),
  reviewLog: (id, data) => ipcRenderer.invoke('library:review', id, data),
  journal: () => ipcRenderer.invoke('library:journal'),
  favorite: (id, enabled) => ipcRenderer.invoke('library:favorite', id, enabled),
  exercise: (item, remove) => ipcRenderer.invoke('library:exercise', item, remove),
  record: (id, seconds, bar) => ipcRenderer.invoke('library:record', id, seconds, bar),
  info: () => ipcRenderer.invoke('studio:info'),
  list: () => ipcRenderer.invoke('library:list'),
  renamePiece: (id, title) => ipcRenderer.invoke('library:rename', id, title),
  removePiece: (id) => ipcRenderer.invoke('library:remove', id),
  load: (id) => ipcRenderer.invoke('library:load', id),
  save: (piece, scanFingering) => ipcRenderer.invoke('library:save', piece, scanFingering),
  printedFingering: (id, action) => ipcRenderer.invoke('library:printed', id, action),
  fingering: (keys) => ipcRenderer.invoke('fingering', keys),
  recognize: (image) => ipcRenderer.invoke('recognize', image),
  cancel: () => ipcRenderer.invoke('recognize:cancel'),
  openProjectLink: (link) => ipcRenderer.invoke('project-link', link),
  openFolder: (which) => ipcRenderer.invoke('open-folder', which),
  chooseWorkspace: () => ipcRenderer.invoke('choose-workspace'),
}
contextBridge.exposeInMainWorld('studio', studio)
