// Text-to-Speech — ใช้ Web Speech API ของเบราว์เซอร์ (ฟรี)

let thaiVoice: SpeechSynthesisVoice | null = null;
let activeFinishCallback: (() => void) | null = null;

// Load Thai voice only (do not fall back to English voice on school PCs without Thai pack)
const loadVoice = () => {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  const voices = window.speechSynthesis.getVoices();
  thaiVoice = voices.find((v) => v.lang.toLowerCase().startsWith('th')) || null;
};

if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  loadVoice();
  window.speechSynthesis.onvoiceschanged = loadVoice;
}

export const isTTSSupported = (): boolean => {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
};

const flushActiveFinish = () => {
  const cb = activeFinishCallback;
  activeFinishCallback = null;
  if (cb) cb();
};

export const speak = (
  text: string,
  options: { rate?: number; pitch?: number; volume?: number; onEnd?: () => void } = {}
): boolean => {
  if (!isTTSSupported()) return false;
  stop();

  // Refresh voices in case the browser loaded them asynchronously
  if (!thaiVoice) loadVoice();

  const utter = new SpeechSynthesisUtterance(text);
  if (thaiVoice) utter.voice = thaiVoice;
  utter.lang = thaiVoice?.lang || 'th-TH';
  utter.rate = options.rate ?? 1.0;
  utter.pitch = options.pitch ?? 1.0;
  utter.volume = options.volume ?? 1.0;

  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    if (activeFinishCallback === finish) activeFinishCallback = null;
    options.onEnd?.();
  };

  activeFinishCallback = finish;
  utter.onend = finish;
  utter.onerror = finish;

  try {
    window.speechSynthesis.speak(utter);
    return true;
  } catch {
    finish();
    return false;
  }
};

export const stop = () => {
  if (isTTSSupported()) {
    window.speechSynthesis.cancel();
  }
  flushActiveFinish();
};

export const pause = () => {
  if (isTTSSupported()) window.speechSynthesis.pause();
};

export const resume = () => {
  if (isTTSSupported()) window.speechSynthesis.resume();
};

export const isSpeaking = (): boolean => {
  return isTTSSupported() && window.speechSynthesis.speaking;
};

export const isPaused = (): boolean => {
  return isTTSSupported() && window.speechSynthesis.paused;
};
