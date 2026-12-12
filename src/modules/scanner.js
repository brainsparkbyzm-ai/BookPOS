import { BrowserMultiFormatReader } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';

const FORMAT_NAMES = [
  'EAN_13', 'EAN_8', 'UPC_A', 'UPC_E', 'CODE_128', 'CODE_39', 'CODE_93',
  'CODABAR', 'ITF', 'QR_CODE', 'DATA_MATRIX', 'PDF_417', 'AZTEC'
];
const NATIVE_FORMAT_NAMES = [
  'ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'code_93',
  'codabar', 'itf', 'qr_code', 'data_matrix', 'pdf417', 'aztec'
];

function report(callback, value) {
  try { callback?.(value); } catch {}
}

function normalDecodeMiss(error) {
  const text = `${error?.name || ''} ${error?.message || error || ''}`;
  return /NotFoundException|ChecksumException|FormatException|No MultiFormat Readers were able to detect the code/i.test(text);
}

function stopTracks(stream) {
  try { stream?.getTracks?.().forEach(track => track.stop()); } catch {}
}

function mobileDevice() {
  return Boolean(navigator.userAgentData?.mobile) || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
}

async function requestCamera(deviceId = '', lowResolution = false) {
  const constraints = [];
  const base = deviceId ? { deviceId: { exact: deviceId } } : {};
  const mobileFacing = !deviceId && mobileDevice() ? { facingMode: { ideal: 'environment' } } : {};
  const first = lowResolution ? { width: { ideal: 640 }, height: { ideal: 480 } } : { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30, max: 30 } };
  const second = lowResolution ? { width: { ideal: 1280 }, height: { ideal: 720 } } : { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } };
  constraints.push({ audio: false, video: { ...base, ...mobileFacing, ...first } });
  constraints.push({ audio: false, video: { ...base, ...mobileFacing, ...second } });
  if (deviceId) constraints.push({ audio: false, video: { deviceId: { exact: deviceId } } });
  constraints.push({ audio: false, video: Object.keys(mobileFacing).length ? { ...mobileFacing } : true });
  let lastError;
  for (const constraint of constraints) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia(constraint);
      if (stream?.getVideoTracks?.().length) return stream;
      stopTracks(stream);
      throw new Error('The selected device did not provide a video track.');
    } catch (error) {
      lastError = error;
      if (error?.name === 'NotAllowedError' || error?.name === 'SecurityError') break;
    }
  }
  throw lastError || new Error('No camera stream could be opened.');
}

async function listCameras() {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter(device => device.kind === 'videoinput').map((device, index) => ({
      deviceId: device.deviceId,
      label: device.label || `Camera ${index + 1}`
    }));
  } catch { return []; }
}

function buildHints() {
  const hints = new Map();
  const formats = FORMAT_NAMES.map(name => BarcodeFormat[name]).filter(value => value !== undefined);
  if (formats.length && DecodeHintType.POSSIBLE_FORMATS) hints.set(DecodeHintType.POSSIBLE_FORMATS, formats);
  if (DecodeHintType.TRY_HARDER) hints.set(DecodeHintType.TRY_HARDER, true);
  if (DecodeHintType.ALSO_INVERTED) hints.set(DecodeHintType.ALSO_INVERTED, true);
  return hints;
}

function errorMessage(error) {
  const name = error?.name || '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Camera permission is blocked. In Chrome, click the site controls icon beside the address bar → Site settings → Camera → Allow, then reload BookPOS.';
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return 'No camera was found. Connect or enable a webcam, then retry.';
  if (name === 'NotReadableError' || name === 'TrackStartError') return 'The camera is busy. Close Windows Camera, Teams, Zoom or other tabs using the camera, then retry.';
  if (name === 'OverconstrainedError') return 'This camera cannot use the selected mode. Try another camera from the Camera list.';
  if (/video frames/i.test(error?.message || '')) return error.message;
  return `Camera could not start: ${error?.message || String(error)}.`;
}

function looksLikeSolidGreen(video, canvas, context) {
  if (!video.videoWidth || !video.videoHeight) return false;
  try {
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let green = 0;
    let redTotal = 0;
    let greenTotal = 0;
    let blueTotal = 0;
    const count = pixels.length / 4;
    for (let i = 0; i < pixels.length; i += 4) {
      const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
      redTotal += r; greenTotal += g; blueTotal += b;
      if (g > 65 && g > r * 1.65 && g > b * 1.45) green++;
    }
    const greenRatio = green / count;
    const avgR = redTotal / count, avgG = greenTotal / count, avgB = blueTotal / count;
    return greenRatio > 0.94 && avgG > 75 && avgG > avgR * 1.6 && avgG > avgB * 1.4;
  } catch { return false; }
}

export async function scanWithCamera(video, onCode, onError, options = {}) {
  if (!window.isSecureContext) {
    report(onError, 'Camera access requires HTTPS or localhost. On this PC, use http://localhost:5173. On a phone, use HTTPS.');
    return () => {};
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    report(onError, 'This browser does not provide camera access. Use current Chrome or Edge on HTTPS/localhost.');
    return () => {};
  }
  if (!video) {
    report(onError, 'The camera preview is missing. Close this scanner and open it again.');
    return () => {};
  }

  let stream = null;
  let reader = null;
  let controls = null;
  let nativeDetector = null;
  let nativeTimer = null;
  let nativeBusy = false;
  let progressTimer = null;
  let diagnosticsTimer = null;
  let active = true;
  let stopped = false;
  let controlsStopped = false;
  let readerReset = false;
  let scanArmed = true;
  let lastBarcodeSeenAt = 0;
  let greenFrameCount = 0;
  let greenWarningSent = false;
  let canvas = null;
  let canvasContext = null;

  const stop = () => {
    if (!stopped) {
      stopped = true;
      active = false;
      if (nativeTimer !== null) clearTimeout(nativeTimer);
      if (progressTimer !== null) clearTimeout(progressTimer);
      if (diagnosticsTimer !== null) clearInterval(diagnosticsTimer);
    }
    if (controls && !controlsStopped) {
      controlsStopped = true;
      try { controls.stop?.(); } catch {}
    }
    if (reader && !readerReset) {
      readerReset = true;
      try { reader.reset?.(); } catch {}
    }
    stopTracks(stream || video.srcObject);
    try { video.pause(); } catch {}
    try { video.srcObject = null; } catch {}
  };

  const maybeRearm = () => {
    if (options.continuous === true && !scanArmed && Date.now() - lastBarcodeSeenAt >= 900) scanArmed = true;
  };

  const deliver = raw => {
    if (!active) return;
    const value = String(raw ?? '').trim();
    if (!value) return;
    if (options.continuous === true) {
      const now = Date.now();
      if (!scanArmed) return;
      scanArmed = false;
      lastBarcodeSeenAt = now;
    } else {
      stop();
    }
    try { onCode?.(value); } catch (error) { report(onError, error?.message || String(error)); }
  };

  try {
    report(options.onProgress, 'Requesting camera access…');
    // Request the browser stream first; labels and IDs become available after permission.
    stream = await requestCamera(options.deviceId || '', options.lowResolution === true);
    if (!active) { stopTracks(stream); return stop; }

    video.autoplay = true;
    video.muted = true;
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    video.setAttribute('muted', '');
    video.srcObject = stream;
    await video.play();

    const ready = await new Promise((resolve, reject) => {
      let settled = false;
      const finish = error => {
        if (settled) return;
        settled = true;
        clearInterval(check);
        clearTimeout(timeout);
        video.removeEventListener('loadedmetadata', checkReady);
        video.removeEventListener('canplay', checkReady);
        if (error) reject(error); else resolve(true);
      };
      const checkReady = () => {
        if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) finish();
      };
      const check = setInterval(checkReady, 100);
      const timeout = setTimeout(() => finish(new Error('Camera opened but no video frames arrived. Close other camera apps or choose another camera.')), 9000);
      video.addEventListener('loadedmetadata', checkReady);
      video.addEventListener('canplay', checkReady);
      checkReady();
    });
    if (!ready || !active) return stop;

    const track = stream.getVideoTracks()[0];
    let capabilities = {}, settings = {};
    try { capabilities = track?.getCapabilities?.() || {}; } catch {}
    try { settings = track?.getSettings?.() || {}; } catch {}
    try {
      const advanced = [];
      if (Array.isArray(capabilities.focusMode) && capabilities.focusMode.includes('continuous')) advanced.push({ focusMode: 'continuous' });
      if (Array.isArray(capabilities.exposureMode) && capabilities.exposureMode.includes('continuous')) advanced.push({ exposureMode: 'continuous' });
      if (Array.isArray(capabilities.whiteBalanceMode) && capabilities.whiteBalanceMode.includes('continuous')) advanced.push({ whiteBalanceMode: 'continuous' });
      if (Array.isArray(capabilities.whiteBalanceMode) && capabilities.whiteBalanceMode.includes('continuous')) advanced.push({ whiteBalanceMode: 'continuous' });
      if (advanced.length) await track.applyConstraints({ advanced });
    } catch {}

    const cameras = await listCameras();
    if (!active) return stop;

    reader = new BrowserMultiFormatReader(buildHints(), {
      delayBetweenScanAttempts: 80,
      delayBetweenScanSuccess: 100,
      tryPlayVideoTimeout: 10000
    });

    const Detector = window.BarcodeDetector;
    if (typeof Detector === 'function') {
      try {
        let supported = NATIVE_FORMAT_NAMES;
        if (typeof Detector.getSupportedFormats === 'function') {
          const available = await Detector.getSupportedFormats();
          supported = NATIVE_FORMAT_NAMES.filter(format => available.includes(format));
        }
        if (supported.length) nativeDetector = new Detector({ formats: supported });
      } catch { nativeDetector = null; }
    }

    controls = await reader.decodeFromVideoElement(video, (result, error) => {
      if (!active) return;
      if (result) {
        deliver(result.getText?.() ?? result.text);
      } else {
        maybeRearm();
        // A normal frame with no barcode is not a recovery error. Keep the UI calm.
        if (error && !normalDecodeMiss(error)) {
          report(options.onProgress, `Scanner warning: ${error.message || error.name || String(error)}. Camera remains active.`);
        }
      }
    });
    if (!active) { stop(); return stop; }

    const zoom = capabilities.zoom;
    const minZoom = Number(zoom?.min ?? 1);
    const maxZoom = Number(zoom?.max ?? 1);
    const currentZoom = Number(settings.zoom ?? minZoom);
    const setZoom = async value => {
      const next = Math.min(maxZoom, Math.max(minZoom, Number(value)));
      if (!Number.isFinite(next) || !track?.applyConstraints) return;
      await track.applyConstraints({ advanced: [{ zoom: next }] });
    };
    let selectedZoom = currentZoom;
    if (Number.isFinite(maxZoom) && maxZoom > minZoom && currentZoom < Math.min(maxZoom, 3)) {
      selectedZoom = Math.min(maxZoom, 3);
      try { await setZoom(selectedZoom); } catch { selectedZoom = currentZoom; }
    }
    let torchOn = false;
    const toggleTorch = async () => {
      if (!capabilities.torch) return false;
      const next = !torchOn;
      await track.applyConstraints({ advanced: [{ torch: next }] });
      torchOn = next;
      return torchOn;
    };

    if (typeof document !== 'undefined') {
      canvas = document.createElement('canvas');
      canvas.width = 18;
      canvas.height = 12;
      canvasContext = canvas.getContext('2d', { willReadFrequently: true });
    }
    diagnosticsTimer = setInterval(() => {
      if (!active || !canvasContext) return;
      if (looksLikeSolidGreen(video, canvas, canvasContext)) greenFrameCount++;
      else greenFrameCount = Math.max(0, greenFrameCount - 1);
      if (greenFrameCount >= 4 && !greenWarningSent) {
        greenWarningSent = true;
        report(options.onProgress, 'The camera is sending a solid green image, not a barcode. Use the Camera selector to try another webcam. If every camera is green, close other camera apps and update/disable webcam hardware acceleration or its Windows driver.');
      }
    }, 900);

    const nativeLoop = async () => {
      if (!active || !nativeDetector) return;
      if (!nativeBusy && video.readyState >= 2) {
        nativeBusy = true;
        try {
          const results = await nativeDetector.detect(video);
          if (results?.length) deliver(results[0].rawValue);
          else maybeRearm();
        } catch { nativeDetector = null; }
        finally { nativeBusy = false; }
      }
      if (active && nativeDetector) nativeTimer = setTimeout(nativeLoop, 90);
    };
    if (nativeDetector) nativeLoop();

    const selectedDeviceId = settings.deviceId || track?.getSettings?.().deviceId || '';
    report(options.onReady, {
      canZoom: Number.isFinite(maxZoom) && maxZoom > minZoom,
      minZoom, maxZoom, currentZoom: selectedZoom,
      canTorch: Boolean(capabilities.torch),
      hasNativeDetector: Boolean(nativeDetector),
      resolution: `${video.videoWidth}×${video.videoHeight}`,
      cameraLabel: track?.label || 'Default camera',
      selectedDeviceId,
      cameras,
      lowResolution: options.lowResolution === true,
      setZoom,
      toggleTorch
    });
    report(options.onProgress, `Camera live · ${video.videoWidth}×${video.videoHeight}. Place the entire barcode inside the guide.`);
    progressTimer = setTimeout(() => {
      if (active && Date.now() - lastBarcodeSeenAt > 6500) {
        report(options.onProgress, 'Camera is live, but no barcode has been read yet. Move the barcode closer, keep the complete label in view, avoid glare and hold steady.');
      }
    }, 7000);
  } catch (error) {
    stop();
    report(onError, errorMessage(error));
  }
  return stop;
}
