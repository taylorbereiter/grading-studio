import { run } from './recognition.js';
// Dictation: the browser's own speech recognition, where it has one. No dead buttons: where there is none, hasSpeech() is false
// and the mic is not drawn at all. Nothing is sent anywhere by the app; the browser does the listening.
export const speechCtor = () => (typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition)) || null;
export const hasSpeech = () => !!speechCtor();
// Starts listening. onText(final, interim) is called as words arrive; onEnd when it stops (by itself, by stop(), or on an error).
export function listen(options) {
  const { lang } = options;
  const C = speechCtor(); if (!C) return null;
  const r = new C(); r.lang = lang || document.documentElement.lang || 'en'; r.interimResults = true; r.continuous = true;
  return run(C, r, options);
}
