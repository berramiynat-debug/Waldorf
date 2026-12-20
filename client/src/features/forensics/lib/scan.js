export function scanImage(input, { signal, onProgress = () => {} } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const worker = new Worker(new URL('./detect.worker.js', import.meta.url), { type: 'module' });
    function finish(callback, payload) {
      signal?.removeEventListener('abort', abort);
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
      callback(payload);
    }
    function abort() {
      finish(reject, signal.reason);
    }
    signal?.addEventListener('abort', abort, { once: true });
    worker.onmessage = ({ data }) => {
      if (data.error) finish(reject, new Error(data.error));
      else if (data.result) finish(resolve, data.result);
      else onProgress(data.progress);
    };
    worker.onerror = event => finish(reject, new Error(event.message || 'Image worker failed.'));
    try {
      worker.postMessage(input, [input.rgba.buffer]);
    } catch (error) {
      finish(reject, error);
    }
  });
}
