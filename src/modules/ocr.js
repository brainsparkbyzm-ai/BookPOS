import { createWorker } from 'tesseract.js';

let workerPromise = null;
let progressCallback = () => {};

export async function extractSupplierBillText(file, onProgress = () => {}) {
  if (!(file instanceof Blob) || !String(file.type || '').startsWith('image/')) {
    throw new Error('Please select a valid bill image.');
  }
  if (file.size > 8 * 1024 * 1024) {
    throw new Error('Bill image must be 8 MB or smaller.');
  }

  progressCallback = typeof onProgress === 'function' ? onProgress : () => {};

  try {
    if (!workerPromise) {
      workerPromise = createWorker('eng', 1, {
        logger: message => {
          const status = String(message?.status || 'Reading bill');
          const percent = Number(message?.progress);
          progressCallback(
            Number.isFinite(percent)
              ? `${status}: ${Math.round(percent * 100)}%`
              : status
          );
        }
      });
    }

    const worker = await workerPromise;
    const result = await worker.recognize(file);
    const text = String(result?.data?.text || '').trim();

    if (!text) throw new Error('No readable text found. Try a clearer, well-lit bill photo.');

    return {
      text,
      confidence: Number(result?.data?.confidence || 0)
    };
  } catch (error) {
    const failedWorker = workerPromise;
    workerPromise = null;
    try {
      if (failedWorker) await (await failedWorker).terminate();
    } catch {}
    throw new Error(`Bill OCR failed: ${error?.message || String(error)}`);
  }
}