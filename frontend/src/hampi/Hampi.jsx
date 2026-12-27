import { useEffect, useRef, useState } from "react";
import tour from "../../../backend/data/hampi.json";
import { transcribe } from "../api.js";
import { STANDALONE, saveAll, isSaved, useVoice } from "./voice.js";
import "./hampi.css";

const photos = import.meta.glob("./photos/*.jpg", { eager: true, query: "?url", import: "default" });
const photo = (id) => photos[`./photos/${id}.jpg`];
const commons = (s) => `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(s.file)}`;

const { intro, feature, stops, sources } = tour; // feature = the Ramayana section, halfway through
const AREAS = [...new Set(stops.map((s) => s.area))];
const WORDS_PER_MINUTE = 145; // a calm speaking pace
const words = (text) => text.split(/\s+/).length;
const length = (text) => {
  const sec = Math.round((words(text) / WORDS_PER_MINUTE) * 6) * 10;
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
};
const pages = [intro, ...stops, feature];
// Each chapter is one audio clip, with an id like "vittala/myth".
const clipsOf = Object.fromEntries(pages.map((s) => [s.id, s.chapters.map((c) => ({ ...c, id: `${s.id}/${c.id}` }))]));
const allClips = pages.flatMap((s) => clipsOf[s.id]);
const textOf = (s) => s.chapters.map((c) => c.text).join(" ");
const TOTAL = Math.round(allClips.reduce((n, c) => n + words(c.text), 0) / WORDS_PER_MINUTE);

const directions = (s) =>
  `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}&travelmode=walking`;

// Straight-line metres between two points. Fine at this scale.
function metres(a, b) {
  const rad = Math.PI / 180;
  const x = (b.lng - a.lng) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  const y = (b.lat - a.lat) * rad;
  return Math.hypot(x, y) * 6371000;
}
const nice = (m) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);

function PlayButton({ item, queue, voice, small }) {
  const mine = voice.state.key === item.id;
  const status = mine ? voice.state.status : "idle";
  const icon = status === "loading" ? "···" : status === "playing" ? "❚❚" : "▶";
  return (
    <button className={small ? "intro-play" : "play"} onClick={() => voice.toggle(item, queue)}
      aria-label={status === "playing" ? "Pause" : `Play ${item.title}`}>
      {icon}
    </button>
  );
}

function Home({ voice, onOpen, saving, savedCount, onSave }) {
  const [here, setHere] = useState(null);
  const [geoMsg, setGeoMsg] = useState("");

  function locate() {
    if (!navigator.geolocation) { setGeoMsg("This phone can't share its location."); return; }
    setGeoMsg("Finding you…");
    navigator.geolocation.getCurrentPosition(
      (p) => { setHere({ lat: p.coords.latitude, lng: p.coords.longitude }); setGeoMsg(""); },
      () => setGeoMsg("I couldn't get your location. Check that location is allowed for this site."),
      { enableHighAccuracy: true, timeout: 15000 }
    );
  }

  const nearest = here && stops.reduce((a, b) => (metres(here, a) <= metres(here, b) ? a : b));
  const all = allClips.length;

  return (
    <div className="page stagger">
      <header className="masthead">
        <p className="eyebrow">Hampi, Karnataka</p>
        <h1 className="wordmark">City of Victory</h1>
        <hr className="rule" />
        <p className="colophon">
          {stops.length} stops, each with its history, its myth and what the carved writing says. About {TOTAL} minutes in all. Do them in order, or just open the place you are at.
        </p>
      </header>

      <button className="h-near" onClick={() => onOpen(intro)}>
        <span className="eyebrow">Start here</span>
        <span className="serif">How the city began, the monkey kingdom, and how to read the stones →</span>
      </button>

      {!STANDALONE && (
        <div className="h-tools">
          <button className="chip" onClick={locate}>What's near me</button>
          <button className="chip" onClick={onSave} disabled={saving || savedCount === all}>
            {savedCount === all ? "All audio saved" : saving ? `Saving ${savedCount} of ${all}…` : "Save audio for bad signal"}
          </button>
        </div>
      )}
      {geoMsg && <p className="field-note" role="status">{geoMsg}</p>}
      {STANDALONE && saving && <p className="field-note" role="status">Getting the audio ready, {savedCount} of {all} parts. You can start now.</p>}
      {!saving && savedCount > 0 && (
        <p className="field-note" role="status">
          {savedCount === all ? "Keep this page open and it will play with no signal." : `${savedCount} of ${all} parts saved. ${STANDALONE ? "The rest will load when you play them." : "Tap again to get the rest."}`}
        </p>
      )}
      {nearest && (
        <button className="h-near" onClick={() => onOpen(nearest)}>
          <span className="eyebrow">Closest to you</span>
          <span className="serif">{nearest.title}, {nice(metres(here, nearest))} away →</span>
        </button>
      )}

      {AREAS.map((area, n) => (
        <section className="section" key={area}>
          {n === 1 && ( // the midway section, between the temples and the palaces
            <button className="h-near h-feature" onClick={() => onOpen(feature)}>
              <span className="eyebrow">Halfway stop</span>
              <span className="serif">{feature.title}</span>
              <span>Rama, Hanuman and the monkey kingdom, in {feature.chapters.length} short stories, {length(textOf(feature))} min →</span>
            </button>
          )}
          <div className="section-head"><h2 className="label">{area}</h2></div>
          <ul className="itinerary h-list">
            {stops.filter((s) => s.area === area).map((s) => (
              <li key={s.id}>
                <button className="stop-row h-row" onClick={() => onOpen(s)}>
                  <span className="thumb"><img src={photo(s.id)} alt="" /></span>
                  <span className="info">
                    <span className="title">{stops.indexOf(s) + 1}. {s.title}</span>
                    <span className="where">{s.date}</span>
                    <span className="where">{length(textOf(s))} min{here ? ` · ${nice(metres(here, s))} away` : ""}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}

      <footer className="h-foot">
        <p>Sources: {sources.map((s, i) => (
          <span key={s.url}>{i > 0 && ", "}<a href={s.url} target="_blank" rel="noreferrer">{s.title}</a></span>
        ))}.</p>
        <p>Photos from Wikimedia Commons, cropped. Each photographer is named on the stop page.</p>
        {!STANDALONE && <p><a href="/">Go to the Met Museum walk</a></p>}
      </footer>
    </div>
  );
}

const Story = ({ text }) => text.split("\n\n").map((p, i) => <p key={i}>{p}</p>);

const CAN_RECORD = typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && "MediaRecorder" in window;

function Ask({ stop, voice }) {
  const [thread, setThread] = useState([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(""); // "" | listening | transcribing | thinking
  const [error, setError] = useState("");
  const rec = useRef(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; release(); };
  }, []);

  function release() {
    const r = rec.current;
    rec.current = null;
    if (!r) return;
    if (r.mr.state !== "inactive") r.mr.stop();
    r.stream.getTracks().forEach((t) => t.stop());
  }

  async function ask(text) {
    const question = text.trim();
    if (!question) return;
    setError(""); setBusy("thinking"); setDraft("");
    try {
      const r = await fetch("/api/hampi/ask", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ stopId: stop.id, question, history: thread.map(({ role, content }) => ({ role, content })) }),
      });
      if (!r.ok) throw new Error();
      const { answer, voiceId } = await r.json();
      if (!alive.current) return;
      setThread((t) => [...t, { role: "user", content: question }, { role: "assistant", content: answer, voiceId }]);
      voice.playAnswer(`answer-${thread.length + 1}`, answer, voiceId);
    } catch (e) {
      if (!alive.current) return;
      setDraft(question); // keep what they typed
      setError("I couldn't get an answer. Check your signal and try again.");
    }
    setBusy("");
  }

  async function listen() {
    if (busy === "listening") { release(); return; } // tap again = send
    setError("");
    voice.stop();
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch (e) { setError("The microphone is blocked. You can type your question."); return; }
    if (!alive.current) { stream.getTracks().forEach((t) => t.stop()); return; }
    const chunks = [];
    const mr = new MediaRecorder(stream);
    rec.current = { mr, stream };
    mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    mr.onstop = async () => {
      if (!alive.current) return;
      setBusy("transcribing");
      const text = await transcribe(new Blob(chunks, { type: mr.mimeType || "audio/webm" }), "English").catch(() => "");
      if (!alive.current) return;
      if (text) ask(text);
      else { setBusy(""); setError("I didn't catch that. Try again or type it."); }
    };
    mr.start();
    setBusy("listening");
  }

  const label = { listening: "Listening. Tap to send", transcribing: "Writing it down…", thinking: "Thinking…" }[busy] || "Ask out loud";

  return (
    <section className="ask">
      <h2 className="eyebrow">Ask the guide</h2>
      {thread.length > 0 && (
        <div className="ask-thread" aria-live="polite">
          {thread.map((m, i) => m.role === "user"
            ? <p key={i} className="ask-q">{m.content}</p>
            : (
              <div key={i} className="ask-a">
                <p>{m.content}</p>
                <button className="ask-play" onClick={() => voice.playAnswer(`answer-${i}`, m.content, m.voiceId)}>▶ Hear again</button>
              </div>
            ))}
        </div>
      )}
      {CAN_RECORD && (
        <button className={`mic ${busy === "listening" ? "live" : ""}`} onClick={listen} disabled={busy === "transcribing" || busy === "thinking"}>
          <span className="mic-dot" />{label}
        </button>
      )}
      {error && <p className="mic-error" role="alert">{error}</p>}
      <form className="ask-form" onSubmit={(e) => { e.preventDefault(); ask(draft); }}>
        <input className="ask-input" value={draft} maxLength={500} onChange={(e) => setDraft(e.target.value)}
          placeholder="Or type a question" aria-label="Your question" disabled={!!busy} />
        <button className="ask-send" disabled={!!busy || !draft.trim()}>Ask</button>
      </form>
    </section>
  );
}

function StopPage({ stop, voice, onOpen, onBack }) {
  const i = stops.indexOf(stop);
  const prev = stops[i - 1], next = stop === feature ? stops.find((s) => s.id === "hazara-rama") : stops[i + 1];
  const clips = clipsOf[stop.id];
  const now = clips.findIndex((c) => c.id === voice.state.key); // the chapter being played, or -1
  const current = clips[Math.max(0, now)];
  const note = now >= 0 && voice.state.status === "error" ? "The voice didn't work here. You can read the story below."
    : now >= 0 ? `${current.title}${voice.state.device ? ". Using your phone's own voice" : ""}`
    : `Play all ${clips.length} parts, ${length(textOf(stop))} min${clips.every((c) => isSaved(c.id)) ? " · saved on this phone" : ""}`;

  return (
    <div className="page h-stop">
      <div className="stop-head">
        <button className="linkback" onClick={onBack}>← All stops</button>
        {i >= 0 && <span className="where">{i + 1} of {stops.length}</span>}
      </div>
      {stop.file && (
        <figure className="h-photo">
          <img src={photo(stop.id)} alt={stop.title} />
          <figcaption>Photo by <a href={commons(stop)} target="_blank" rel="noreferrer">{stop.credit}</a></figcaption>
        </figure>
      )}
      <header className="wall">
        <h1 className="serif">{stop.title}</h1>
        {stop.date && <p className="meta">{stop.date}<br />{stop.builder}</p>}
      </header>

      <div className="h-player">
        <PlayButton item={current} queue={clips.slice(Math.max(0, now) + 1)} voice={voice} />
        <div className="h-track">
          <div className="scrubber"><div className="fill" style={{ width: `${now >= 0 ? voice.state.progress * 100 : 0}%` }} /></div>
          <span>{note}</span>
        </div>
      </div>

      {clips.map((c, n) => (
        <section className={`essay h-chapter${c.id === voice.state.key ? " on" : ""}`} key={c.id}>
          <div className="h-chapter-head">
            <PlayButton item={c} queue={clips.slice(n + 1)} voice={voice} small />
            <h2 className="serif">{c.title}</h2>
            <span className="where">{length(c.text)}</span>
          </div>
          <Story text={c.text} />
        </section>
      ))}

      {stop.look && (
        <section className="h-box h-legend">
          <h2 className="eyebrow">Look for</h2>
          <ul>{stop.look.map((l) => <li key={l}>{l}</li>)}</ul>
        </section>
      )}

      {stop.places && (
        <section className="h-box">
          <h2 className="eyebrow">Find these places</h2>
          <div className="h-tools">
            {stop.places.map((p) => (
              <a key={p} className="chip" target="_blank" rel="noreferrer"
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${p} Hampi Karnataka`)}`}>{p}</a>
            ))}
          </div>
        </section>
      )}

      {!STANDALONE && <Ask key={stop.id} stop={stop} voice={voice} />}

      <section className="onward">
        <h2 className="eyebrow">{next ? "Where next" : "The end"}</h2>
        <p>{stop.next || "Begin at the Virupaksha Temple, or open the place you are at."}</p>
        <div className="h-tools">
          {stop.lat && <a className="chip" href={directions(stop)} target="_blank" rel="noreferrer">Map to this stop</a>}
          {next && <a className="chip" href={directions(next)} target="_blank" rel="noreferrer">Map to the next stop</a>}
        </div>
      </section>
      <nav className="stopnav">
        {prev && <button onClick={() => onOpen(prev)}><span className="dir">← Before</span><span className="t">{prev.title}</span></button>}
        {next && <button className="next" onClick={() => onOpen(next)}><span className="dir">Next →</span><span className="t">{next.title}</span></button>}
      </nav>
    </div>
  );
}

const fromHash = () => pages.find((s) => `#${s.id}` === window.location.hash) || null;

export default function Hampi() {
  const voice = useVoice();
  const [stop, setStop] = useState(fromHash);
  const [saving, setSaving] = useState(false);
  const [savedCount, setSavedCount] = useState(0);

  useEffect(() => {
    document.title = "Hampi audio walk";
    const onHash = () => { voice.stop(); setStop(fromHash()); window.scrollTo(0, 0); };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The standalone page fetches its recordings straight away, so they play without signal later.
  useEffect(() => { if (STANDALONE) save(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Each stop has its own #link, so the phone's back button works.
  const open = (s) => { window.location.hash = s ? s.id : "all"; };

  async function save() {
    setSaving(true);
    setSavedCount(await saveAll(allClips, setSavedCount));
    setSaving(false);
  }

  return (
    <div className="app hampi">
      {stop
        ? <StopPage key={stop.id} stop={stop} voice={voice} onOpen={open} onBack={() => open(null)} />
        : <Home voice={voice} onOpen={open} saving={saving} savedCount={savedCount} onSave={save} />}
    </div>
  );
}
