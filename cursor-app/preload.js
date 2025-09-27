const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  saveFile: (filename, content) => ipcRenderer.invoke('save-file', filename, content),
  readFile: (filename) => ipcRenderer.invoke('read-file', filename),
  openFile: (filename) => ipcRenderer.invoke('open-file', filename),
  runFile: (filename) => ipcRenderer.invoke('run-file', filename),
  listFiles: () => ipcRenderer.invoke('list-files'),
  deleteFile: (filename) => ipcRenderer.invoke('delete-file', filename),
  renameFile: (oldFilename, newFilename) => ipcRenderer.invoke('rename-file', oldFilename, newFilename),
  createFolder: (folderPath) => ipcRenderer.invoke('create-folder', folderPath),
  
  // Terminal functions
  sendToTerminal: (data) => ipcRenderer.send('terminal:write', data),
  sendTerminalInput: (data) => ipcRenderer.send('terminal:input', data),
  onTerminalOutput: (callback) => ipcRenderer.on('terminal:output', callback),
  onTerminalData: (callback) => ipcRenderer.on('terminal:output', callback),
  onTerminalClear: (callback) => ipcRenderer.on('terminal:clear', callback),
  clearTerminal: () => ipcRenderer.send('terminal:clear'),
  resizeTerminal: (cols, rows) => ipcRenderer.send('terminal:resize', cols, rows),
  reinitializeTerminal: () => ipcRenderer.invoke('terminal:reinitialize'),
  
  // AI Assistant functions
  askAI: (payload) => ipcRenderer.invoke('ask-ai', payload)
});
