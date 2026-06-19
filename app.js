const playButton = document.querySelector("#play-button");
const sourceSelect = document.querySelector("#source-select");
const thresholdSlider = document.querySelector("#threshold-slider");
const notifyToggle = document.querySelector("#notify-toggle");
const soundToggle = document.querySelector("#sound-toggle");
const currentBpmEl = document.querySelector("#current-bpm");
const baselineBpmEl = document.querySelector("#baseline-bpm");
const deltaEl = document.querySelector("#bpm-delta");
const thresholdValueEl = document.querySelector("#threshold-value");
const statusPill = document.querySelector("#status-pill");
const canvas = document.querySelector("#level-canvas");
const canvasContext = canvas.getContext("2d");

const steps = {
  play: document.querySelector("#step-play"),
  listen: document.querySelector("#step-listen"),
  analyze: document.querySelector("#step-analyze"),
  compare: document.querySelector("#step-compare"),
  alert: document.querySelector("#step-alert"),
  notify: document.querySelector("#step-notify"),
  sound: document.querySelector("#step-sound")
};

let audioContext;
let analyser;
let source;
let stream;
let rafId;
let lastAlertAt = 0;
let baselineBpm = null;
let currentBpm = null;
let lastPeakAt = 0;
let adaptiveFloor = 0;
let energyHistory = [];
let peakTimes = [];
let waveform = [];

thresholdSlider.addEventListener("input", () => {
  thresholdValueEl.textContent = thresholdSlider.value;
});

playButton.addEventListener("click", async () => {
  if (stream) {
    stopListening();
    return;
  }

  try {
    await startListening();
  } catch (error) {
    setStatus("Capture blocked", "alerting");
    console.error(error);
  }
});

async function startListening() {
  setActiveStep("play");
  playButton.disabled = true;
  setStatus("Starting", "");

  if (notifyToggle.checked && "Notification" in window && Notification.permission === "default") {
    await Notification.requestPermission();
  }

  stream = sourceSelect.value === "display"
    ? await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
    : await navigator.mediaDevices.getUserMedia({ audio: true });

  audioContext = new AudioContext();
  analyser = audioContext.createAnalyser();
  analyser.fftSize = 2048;
  analyser.smoothingTimeConstant = 0.72;
  source = audioContext.createMediaStreamSource(stream);
  source.connect(analyser);

  resetAnalysis();
  playButton.disabled = false;
  playButton.textContent = "Stop listening";
  setStatus("Listening", "listening");
  setActiveStep("listen");
  analyzeLoop();
}

function stopListening() {
  cancelAnimationFrame(rafId);
  stream.getTracks().forEach((track) => track.stop());
  stream = null;
  source?.disconnect();
  audioContext?.close();
  playButton.textContent = "Press play";
  setStatus("Idle", "");
  setActiveStep("play");
}

function resetAnalysis() {
  baselineBpm = null;
  currentBpm = null;
  lastPeakAt = 0;
  adaptiveFloor = 0;
  energyHistory = [];
  peakTimes = [];
  waveform = [];
  currentBpmEl.textContent = "--";
  baselineBpmEl.textContent = "--";
  deltaEl.textContent = "--";
}

function analyzeLoop() {
  const samples = new Uint8Array(analyser.fftSize);
  analyser.getByteTimeDomainData(samples);

  const now = performance.now();
  const energy = rootMeanSquare(samples);
  adaptiveFloor = adaptiveFloor ? adaptiveFloor * 0.94 + energy * 0.06 : energy;
  energyHistory.push(energy);
  if (energyHistory.length > 90) energyHistory.shift();

  const averageEnergy = energyHistory.reduce((sum, value) => sum + value, 0) / energyHistory.length;
  const threshold = Math.max(averageEnergy * 1.18, adaptiveFloor * 1.12, 0.035);
  const isPeak = energy > threshold && now - lastPeakAt > 260;

  if (isPeak) {
    peakTimes.push(now);
    lastPeakAt = now;
    setActiveStep("analyze");
  }

  peakTimes = peakTimes.filter((time) => now - time < 12000);
  currentBpm = estimateBpm(peakTimes);

  if (currentBpm) {
    if (!baselineBpm && peakTimes.length >= 5) {
      baselineBpm = currentBpm;
      baselineBpmEl.textContent = Math.round(baselineBpm);
    }

    currentBpmEl.textContent = Math.round(currentBpm);
    setActiveStep("compare");
    compareBpm(now);
  }

  waveform.push(energy);
  if (waveform.length > 120) waveform.shift();
  drawLevel(waveform, isPeak);
  rafId = requestAnimationFrame(analyzeLoop);
}

function rootMeanSquare(samples) {
  let sum = 0;
  for (const sample of samples) {
    const normalized = (sample - 128) / 128;
    sum += normalized * normalized;
  }
  return Math.sqrt(sum / samples.length);
}

function estimateBpm(times) {
  if (times.length < 4) return null;

  const intervals = [];
  for (let index = 1; index < times.length; index += 1) {
    const interval = times[index] - times[index - 1];
    if (interval >= 260 && interval <= 2000) intervals.push(interval);
  }

  if (intervals.length < 3) return null;
  intervals.sort((a, b) => a - b);
  const median = intervals[Math.floor(intervals.length / 2)];
  let bpm = 60000 / median;

  while (bpm < 70) bpm *= 2;
  while (bpm > 180) bpm /= 2;
  return bpm;
}

function compareBpm(now) {
  if (!baselineBpm || !currentBpm) return;

  const delta = Math.abs(currentBpm - baselineBpm);
  deltaEl.textContent = `${Math.round(delta)} BPM`;

  if (delta >= Number(thresholdSlider.value) && now - lastAlertAt > 1000) {
    lastAlertAt = now;
    baselineBpm = currentBpm;
    baselineBpmEl.textContent = Math.round(baselineBpm);
    triggerAlert(Math.round(currentBpm), Math.round(delta));
  }
}

function triggerAlert(bpm, delta) {
  setStatus("Changed", "alerting");
  setActiveStep("alert");

  if (notifyToggle.checked && "Notification" in window && Notification.permission === "granted") {
    setActiveStep("notify");
    new Notification("Song change detected", {
      body: `Tempo moved by ${delta} BPM. Current estimate: ${bpm} BPM.`
    });
  }

  if (soundToggle.checked) {
    setActiveStep("sound");
    playAlertTone();
  }

  window.setTimeout(() => {
    if (stream) {
      setStatus("Listening", "listening");
      setActiveStep("listen");
    }
  }, 900);
}

function playAlertTone() {
  const context = audioContext || new AudioContext();
  const oscillator = context.createOscillator();
  const gain = context.createGain();

  oscillator.type = "sine";
  oscillator.frequency.setValueAtTime(880, context.currentTime);
  oscillator.frequency.exponentialRampToValueAtTime(1320, context.currentTime + 0.18);
  gain.gain.setValueAtTime(0.0001, context.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.24, context.currentTime + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.42);

  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start();
  oscillator.stop(context.currentTime + 0.44);
}

function drawLevel(values, isPeak) {
  const { width, height } = canvas;
  canvasContext.clearRect(0, 0, width, height);
  canvasContext.fillStyle = "#172033";
  canvasContext.fillRect(0, 0, width, height);

  canvasContext.strokeStyle = isPeak ? "#ffb703" : "#a7ebbd";
  canvasContext.lineWidth = 4;
  canvasContext.beginPath();

  values.forEach((value, index) => {
    const x = (index / Math.max(values.length - 1, 1)) * width;
    const y = height - Math.min(value * 900, height - 14) - 7;
    if (index === 0) canvasContext.moveTo(x, y);
    else canvasContext.lineTo(x, y);
  });

  canvasContext.stroke();
}

function setStatus(text, className) {
  statusPill.textContent = text;
  statusPill.className = `status-pill ${className}`.trim();
}

function setActiveStep(stepName) {
  Object.values(steps).forEach((step) => step.classList.remove("active"));
  steps[stepName]?.classList.add("active");
}
