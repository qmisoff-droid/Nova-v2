const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("nova", {
  request: (action, arg) => ipcRenderer.invoke("request", action, arg),
  listen(callback) {
    for (const channel of ["sample", "state", "event", "progress", "busy"])
      ipcRenderer.on(channel, (_event, payload) => callback(channel, payload));
  },
});
