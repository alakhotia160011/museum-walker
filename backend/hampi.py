"""The Hampi walk: a fixed, researched outdoor tour with a Cartesia guide voice.

Unlike the Met tour, the stories are NOT written by Claude on the fly. They live in
data/hampi.json (the frontend imports the same file), so what is spoken always matches
what is on screen. Claude is only used to answer the visitor's questions."""
from __future__ import annotations

import json
import os

from flask import Blueprint, jsonify, request, send_file

import narrator
import tts
from config import CLAUDE_MODEL, DATA_DIR, HAS_CLAUDE

bp = Blueprint("hampi", __name__, url_prefix="/api/hampi")

TOUR = json.loads((DATA_DIR / "hampi.json").read_text(encoding="utf-8"))
STOPS = {s["id"]: s for s in [TOUR["intro"], TOUR["feature"], *TOUR["stops"]]}

MAX_QUESTION_CHARS = 500
ESHA = "72656902-fb4b-4c31-af52-c3b68e2cae26"  # Cartesia "Esha - Calm Guide"


def guide_voice() -> str:
    """One steady guide for the whole walk: Cartesia's Esha, unless HAMPI_VOICE_ID is set."""
    return os.getenv("HAMPI_VOICE_ID", "").strip() or ESHA


@bp.get("/audio/<stop_id>/<chapter_id>")
def audio(stop_id: str, chapter_id: str):
    """One spoken chapter of one stop. A plain GET, so the phone can start playing at once
    and Vercel's CDN can keep it (Cartesia is only paid for once per chapter). The client
    adds ?v=<text hash>, so an edited story gets a fresh recording."""
    stop = STOPS.get(stop_id) or {}
    chapter = next((c for c in stop.get("chapters", []) if c["id"] == chapter_id), None)
    if not chapter:
        return jsonify({"error": "unknown chapter"}), 404
    path = tts.synth(f"{chapter['title']}. {chapter['text']}", "Hampi", guide_voice(), "en")
    if not path:
        resp = jsonify({"error": "voice unavailable"})
        resp.status_code = 503
        resp.headers["Cache-Control"] = "no-store"  # never cache a failure
        return resp
    resp = send_file(path, mimetype="audio/mpeg", conditional=True)
    resp.headers["Cache-Control"] = "public, max-age=86400, s-maxage=31536000"
    return resp


_SYSTEM = (
    "You are a friendly local guide at Hampi in Karnataka, India, talking to a visitor who is "
    "standing at one of the sites. Use short, simple words. Answer out loud in 40 to 90 words, "
    "with no headings, lists or markdown. Always be clear about what is recorded history, what "
    "experts are unsure of, and what is legend. Use the notes you are given first. You may add "
    "well known facts about Vijayanagara, but never invent names, dates, quotes or inscriptions. "
    "If you don't know, say so. For opening times, tickets and prices, tell them to check at the "
    "gate. Gently steer unrelated questions back to Hampi."
)


def _story(stop: dict) -> str:
    return "\n\n".join(f"{c['title']}\n{c['text']}" for c in stop["chapters"])


@bp.post("/ask")
def ask():
    body = request.get_json(silent=True) or {}
    stop = STOPS.get(body.get("stopId") or "")
    question = str(body.get("question") or "").strip()[:MAX_QUESTION_CHARS]
    if not stop or not question:
        return jsonify({"error": "missing stop or question"}), 400
    if not HAS_CLAUDE:
        return jsonify({"error": "answers unavailable"}), 503

    names = ", ".join(s["title"] for s in TOUR["stops"])
    notes = (
        f"The visitor is at: {stop['title']}\n"
        f"Date: {stop.get('date', '')}\nBuilt by: {stop.get('builder', '')}\n"
        f"What they can hear and read here:\n{_story(stop)}\n"
        f"Things to look for: {' '.join(stop.get('look', []))}\n"
        f"Way to the next stop: {stop.get('next', '')}\n\n"
        f"Background on the city:\n{_story(TOUR['intro'])}\n"
        f"All stops in order: {names}"
    )
    messages = []
    for turn in (body.get("history") or [])[-6:]:
        role, content = turn.get("role"), str(turn.get("content") or "").strip()[:1500]
        # The API needs turns to alternate, starting with the visitor.
        if content and role == ("assistant" if len(messages) % 2 else "user"):
            messages.append({"role": role, "content": content})
    if len(messages) % 2:
        messages.pop()
    messages.append({"role": "user", "content": question})

    try:
        resp = narrator._get_client().messages.create(
            model=CLAUDE_MODEL,
            max_tokens=400,
            system=f"{_SYSTEM}\n\nNotes:\n{notes}",
            messages=messages,
        )
        text = narrator._plain("".join(b.text for b in resp.content if getattr(b, "type", "") == "text"))
        if not text:
            raise ValueError("empty response")
    except Exception as e:
        print(f"[hampi] Q&A failed: {e}")
        return jsonify({"error": "answers unavailable"}), 503
    return jsonify({"answer": text, "voiceId": guide_voice()})
