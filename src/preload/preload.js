'use strict';
/**
 * Not-Fort preload — the only bridge between the sandboxed UI and the OS.
 * Every call is a small, explicit, promise-based command.
 */
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);

const api = {
  app: {
    info: () => invoke('app:info'),
    openDataFolder: () => invoke('app:open-data-folder'),
    showInFolder: (p) => invoke('app:show-in-folder', p),
    revealAsset: (name) => invoke('app:reveal-asset', name),
    setTheme: (theme) => invoke('app:set-theme', theme),
    setSyncFolder: (p) => invoke('app:set-sync-folder', p),
    lanStart: () => invoke('lan:start'),
    lanStop: () => invoke('lan:stop'),
    lanStatus: () => invoke('lan:status'),
    onMenu: (cb) => {
      const listener = (_e, action) => cb(action);
      ipcRenderer.on('menu:' + action, () => cb(action));
      return () => ipcRenderer.removeListener('menu:' + action, listener);
    }
  },
  notes: {
    list: () => invoke('notes:list'),
    read: (id) => invoke('notes:read', id),
    write: (id, content) => invoke('notes:write', id, content),
    remove: (id) => invoke('notes:delete', id),
    trash: () => invoke('notes:trash'),
    restore: (id) => invoke('notes:restore', id),
    emptyTrash: () => invoke('notes:empty-trash'),
    backup: (id) => invoke('notes:backup-note', id),
    revisions: (id) => invoke('notes:revisions', id),
    readRevision: (id, file) => invoke('notes:revision-read', id, file)
  },
  workspace: {
    read: (name) => invoke('workspace:read', name),
    write: (name, data) => invoke('workspace:write', name, data)
  },
  assets: {
    save: (payload) => invoke('assets:save', payload),
    saveFromPath: (p) => invoke('assets:save-from-path', p),
    path: (name) => invoke('assets:path', name),
    read: (name) => invoke('assets:read', name),
    /** Native file-drop support: resolve the real path of a dropped File. */
    pathForFile: (file) => {
      try {
        if (webUtils && typeof webUtils.getPathForFile === 'function') return webUtils.getPathForFile(file);
      } catch {}
      return file && file.path ? file.path : '';
    }
  },
  dialogs: {
    openFile: (opts) => invoke('dialog:open-file', opts),
    saveFile: (opts) => invoke('dialog:save-file', opts),
    saveBinary: (opts) => invoke('dialog:save-binary', opts),
    readFile: (opts) => invoke('dialog:read-file', opts),
    syncPickFolder: () => invoke('sync:pick-folder'),
    syncRead: (opts) => invoke('sync:read', opts),
    syncWrite: (opts) => invoke('sync:write', opts)
  },
  shell: {
    openExternal: (url) => invoke('shell:open-external', url),
    openPath: (p) => invoke('shell:open-path', p)
  },
  clipboard: {
    writeText: (t) => invoke('clipboard:write-text', t),
    readText: () => invoke('clipboard:read-text'),
    writeImage: (dataUrl) => invoke('clipboard:write-image', dataUrl),
    writeHtml: (payload) => invoke('clipboard:write-html', payload)
  },
  notify: (title, body) => invoke('notify', { title, body }),
  print: (payload) => invoke('print:note', payload),
  onMenuAction: (cb) => {
    const listener = (_e, action) => cb(action);
    ipcRenderer.on('menu-action', listener);
    return () => ipcRenderer.removeListener('menu-action', listener);
  }
};

contextBridge.exposeInMainWorld('notfort', api);
