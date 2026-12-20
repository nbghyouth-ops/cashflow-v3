// src/assets/storage/opfs-worker.js
// Dedicated Worker same-origin untuk akses OPFS yang aman lintas browser (E-13).

self.onmessage = async (event) => {
  const { reqId, action, pathParts, bytes } = event.data || {};
  try {
    const root = await navigator.storage.getDirectory();
    if (action === 'write') {
      let dir = root;
      for (let i = 0; i < pathParts.length - 1; i++) {
        dir = await dir.getDirectoryHandle(pathParts[i], { create: true });
      }
      const fileHandle = await dir.getFileHandle(pathParts[pathParts.length - 1], { create: true });
      if (typeof fileHandle.createSyncAccessHandle === 'function') {
        const access = await fileHandle.createSyncAccessHandle();
        try {
          access.truncate(0);
          access.write(bytes, { at: 0 });
          access.flush();
        } finally {
          access.close();
        }
      } else {
        const writable = await fileHandle.createWritable();
        await writable.write(bytes);
        await writable.close();
      }
      self.postMessage({ reqId, ok: true });
    } else if (action === 'read') {
      let dir = root;
      for (let i = 0; i < pathParts.length - 1; i++) {
        dir = await dir.getDirectoryHandle(pathParts[i], { create: false });
      }
      const fileHandle = await dir.getFileHandle(pathParts[pathParts.length - 1], { create: false });
      const file = await fileHandle.getFile();
      const buf = new Uint8Array(await file.arrayBuffer());
      self.postMessage({ reqId, ok: true, bytes: buf }, [buf.buffer]);
    } else if (action === 'delete') {
      let dir = root;
      for (let i = 0; i < pathParts.length - 1; i++) {
        dir = await dir.getDirectoryHandle(pathParts[i], { create: false });
      }
      await dir.removeEntry(pathParts[pathParts.length - 1]);
      self.postMessage({ reqId, ok: true });
    } else {
      self.postMessage({ reqId, ok: false, error: 'Unknown OPFS action' });
    }
  } catch (err) {
    self.postMessage({ reqId, ok: false, error: err?.message || String(err) });
  }
};
