import { detectDefects } from './detect.js';

self.onmessage = ({ data }) => {
  try {
    const result = detectDefects(data, progress => self.postMessage({ progress }));
    self.postMessage({ result }, [result.mask.buffer, result.heat.buffer]);
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
