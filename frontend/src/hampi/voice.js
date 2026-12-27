// Everything about sound on the Hampi walk. A "clip" is one chapter: { id, title, text }.
// Order of voices: Cartesia from the server, then our recorded MP3s, then the phone's own voice.
import { useEffect, useRef, useState } from "react";
import { fetchAudioUrl } from "../api.js";

// The standalone build is one page with no server. It ships with recorded MP3s beside it.
export const STANDALONE = import.meta.env.VITE_STANDALONE === "1";

// A short hash of the text, so an edited story never plays an old recording.
function hash(text) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}
const recorded = (clip) => `${STANDALONE ? "audio" : "/hampi-audio"}/${clip.id.replace("/", "-")}.mp3?v=${hash(clip.text)}`;
const sources = (clip) =>
  STANDALONE ? [recorded(clip)] : [`/api/hampi/audio/${clip.id}?v=${hash(clip.text)}`, recorded(clip)];

const saved = new Map(); // clip id -> blob URL, kept while the page is open

export const isSaved = (id) => saved.has(id);

// Download every story now. Returns how many are saved.
export async function saveAll(items, onProgress) {
  for (const item of items) {
    if (saved.has(item.id)) continue;
    for (const url of sources(item)) {
      try {
        const r = await fetch(url);
        if (!r.ok || !/audio/.test(r.headers.get("content-type") || "")) continue;
        saved.set(item.id, URL.createObjectURL(await r.blob()));
        break;
      } catch (e) { /* no signal: leave it out, the count shows it */ }
    }
    onProgress(items.filter((x) => saved.has(x.id)).length);
  }
  return items.filter((x) => saved.has(x.id)).length;
}

// One player for the whole app. status: idle | loading | playing | paused
export function useVoice() {
  const audioRef = useRef(null);
  const run = useRef(0); // goes up on every new play/stop, so old callbacks are ignored
  const [state, setState] = useState({ key: null, status: "idle", progress: 0, device: false });
  const patch = (p) => setState((s) => ({ ...s, ...p }));

  if (!audioRef.current && typeof Audio !== "undefined") audioRef.current = new Audio();

  function stop() {
    run.current++;
    const a = audioRef.current;
    a.pause();
    a.onplaying = a.onended = a.onerror = a.ontimeupdate = null;
    window.speechSynthesis?.cancel();
    setState({ key: null, status: "idle", progress: 0, device: false });
  }

  // The phone's own voice. Read one sentence at a time: long texts get cut off in Chrome.
  function speakOnDevice(key, text, id) {
    const synth = window.speechSynthesis;
    if (!synth || !window.SpeechSynthesisUtterance) { setState({ key, status: "error", progress: 0, device: true }); return; }
    const parts = text.match(/[^.!?]+[.!?]+["']?|\S[^.!?]*$/g) || [text];
    const list = synth.getVoices();
    const voice = list.find((v) => /en[-_]IN/i.test(v.lang)) || list.find((v) => /^en/i.test(v.lang));
    let i = 0;
    const next = () => {
      if (run.current !== id) return;
      if (i >= parts.length) { patch({ status: "idle", progress: 1 }); return; }
      const u = new SpeechSynthesisUtterance(parts[i].trim());
      if (voice) u.voice = voice;
      u.lang = voice?.lang || "en-IN";
      u.rate = 0.95;
      u.onend = () => { i++; if (run.current === id) patch({ progress: i / parts.length }); next(); };
      u.onerror = () => { if (run.current === id) patch({ status: "error" }); };
      synth.speak(u);
    };
    setState({ key, status: "playing", progress: 0, device: true });
    next();
    // Some in-app browsers accept speak() and then stay silent. Say so instead of pretending.
    setTimeout(() => {
      if (run.current === id && !synth.speaking && i === 0) patch({ status: "error" });
    }, 3000);
  }

  // Try each address in turn. onDone runs when the clip has finished.
  function playUrl(key, [url, ...others], text, id, onDone) {
    const a = audioRef.current;
    a.onplaying = () => run.current === id && patch({ status: "playing" });
    a.ontimeupdate = () => run.current === id && a.duration > 0 && isFinite(a.duration) &&
      patch({ progress: a.currentTime / a.duration });
    const failed = () => {
      if (run.current !== id) return;
      if (others.length) playUrl(key, others, text, id, onDone);
      else speakOnDevice(key, text, id);
    };
    a.onended = () => {
      if (run.current !== id) return;
      patch({ status: "idle", progress: 1 });
      onDone?.();
    };
    a.onerror = failed;
    a.src = url;
    // play() must run inside the tap itself or iPhones block it, so nothing is awaited first.
    a.play().catch((e) => {
      if (run.current === id && e.name === "NotAllowedError") patch({ status: "paused" });
    });
  }

  // Play one chapter, then carry on with the ones after it.
  function playStory(item, queue = []) {
    stop();
    const id = ++run.current;
    setState({ key: item.id, status: "loading", progress: 0, device: false });
    const [next, ...rest] = queue;
    playUrl(item.id, saved.has(item.id) ? [saved.get(item.id)] : sources(item), item.text, id,
      next && (() => playStory(next, rest)));
  }

  // Read out an answer to a question.
  async function playAnswer(key, text, voiceId) {
    stop();
    const id = ++run.current;
    setState({ key, status: "loading", progress: 0, device: false });
    const url = await fetchAudioUrl(text, "Hampi", voiceId, "English").catch(() => null);
    if (run.current !== id) return;
    if (url) playUrl(key, [url], text, id);
    else speakOnDevice(key, text, id);
  }

  function pause() {
    if (state.device) window.speechSynthesis.pause();
    else audioRef.current.pause();
    patch({ status: "paused" });
  }
  function resume() {
    if (state.device) { window.speechSynthesis.resume(); patch({ status: "playing" }); }
    else audioRef.current.play().catch(() => {});
  }
  // The one button: start, pause or carry on.
  function toggle(item, queue) {
    if (state.key === item.id && (state.status === "playing" || state.status === "loading")) pause();
    else if (state.key === item.id && state.status === "paused") resume();
    else playStory(item, queue);
  }

  useEffect(() => stop, []); // eslint-disable-line react-hooks/exhaustive-deps

  return { state, stop, toggle, playAnswer };
}
