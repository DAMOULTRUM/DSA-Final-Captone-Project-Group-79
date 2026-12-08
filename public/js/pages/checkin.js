import { checkIn, getCurrentUser } from '../api.js';
import { clearSession } from '../session.js';

const status = document.getElementById('checkin-status');
const errorMessage = document.getElementById('checkin-error');
const panel = document.getElementById('checkin-panel');
const form = document.getElementById('checkin-form');
const codeInput = document.getElementById('ticket-code');
const eventInput = document.getElementById('event-id');
const result = document.getElementById('checkin-result');
const scanButton = document.getElementById('scan-ticket');
const scannerVideo = document.getElementById('scanner-video');
const scannerStatus = document.getElementById('scanner-status');
let cameraStream;
let scanTimer;
let detectionInProgress = false;

function stopScanner() {
  if (scanTimer) {
    clearInterval(scanTimer);
    scanTimer = undefined;
  }
  cameraStream?.getTracks().forEach((track) => track.stop());
  cameraStream = undefined;
  scannerVideo.srcObject = null;
  scannerVideo.hidden = true;
  scanButton.textContent = 'Scan with camera';
}

function showError(message) {
  errorMessage.textContent = message;
  errorMessage.hidden = false;
  result.textContent = '';
}

async function initialize() {
  try {
    const { user } = await getCurrentUser();
    if (user.role !== 'staff') {
      throw new Error('Only staff accounts can check in tickets.');
    }
    status.hidden = true;
    panel.hidden = false;
  } catch (error) {
    status.hidden = true;
    if (error.code === 'UNAUTHENTICATED') {
      clearSession();
      window.location.assign('login.html');
      return;
    }
    showError(error.message || 'Staff check-in could not be loaded.');
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  errorMessage.hidden = true;
  result.textContent = '';
  const submitButton = document.getElementById('submit-checkin');
  submitButton.disabled = true;
  try {
    const response = await checkIn({
      eventId: eventInput.value.trim(),
      code: codeInput.value.trim(),
    });
    result.textContent = `Checked in ${response.checkIn.reference} at ${new Date(response.checkIn.checkedInAt).toLocaleString()}.`;
    result.className = 'checkout-status checkout-status--success';
    codeInput.value = '';
  } catch (error) {
    if (error.code === 'DUPLICATE_SCAN' && error.response?.error?.firstUsedAt) {
      showError(`Duplicate scan. This ticket was first used at ${new Date(error.response.error.firstUsedAt).toLocaleString()}.`);
    } else {
      showError(error.message || 'This ticket could not be checked in.');
    }
  } finally {
    submitButton.disabled = false;
  }
});

scanButton.addEventListener('click', async () => {
  if (cameraStream) {
    stopScanner();
    scannerStatus.textContent = 'Camera scan stopped.';
    return;
  }
  if (
    typeof BarcodeDetector !== 'function' ||
    !navigator.mediaDevices?.getUserMedia
  ) {
    scannerStatus.textContent = 'Camera scanning is not supported here. Paste the ticket code instead.';
    return;
  }

  try {
    const detector = new BarcodeDetector({ formats: ['qr_code'] });
    cameraStream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: 'environment' },
    });
    scannerVideo.srcObject = cameraStream;
    scannerVideo.hidden = false;
    await scannerVideo.play();
    scanButton.textContent = 'Stop camera';
    scannerStatus.textContent = 'Point the camera at a ticket QR code.';
    scanTimer = setInterval(async () => {
      if (detectionInProgress || !cameraStream) {
        return;
      }
      detectionInProgress = true;
      try {
        const codes = await detector.detect(scannerVideo);
        if (codes.length > 0) {
          codeInput.value = codes[0].rawValue;
          stopScanner();
          scannerStatus.textContent = 'Code scanned. Checking ticket…';
          form.requestSubmit();
        }
      } catch (error) {
        stopScanner();
        showError(error.message || 'The QR code could not be read.');
      } finally {
        detectionInProgress = false;
      }
    }, 400);
  } catch (error) {
    stopScanner();
    showError(error.message || 'Camera access could not be started.');
  }
});

window.addEventListener('pagehide', stopScanner);
void initialize();
