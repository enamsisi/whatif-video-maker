import ipaddress
import json
import os
import socket
import sys
import time
from pathlib import Path
from urllib.parse import urlparse

import requests
from faster_whisper import WhisperModel

MAX_AUDIO_BYTES = 100 * 1024 * 1024
AUDIO_PATH = Path("subtitle-output/voiceover-audio")
OUT_DIR = Path("subtitle-output")
OUT_DIR.mkdir(parents=True, exist_ok=True)


def validate_public_https_url(raw_url: str) -> str:
    parsed = urlparse(raw_url.strip())
    if parsed.scheme != "https" or not parsed.hostname:
        raise ValueError("URL VO harus menggunakan HTTPS.")
    host = parsed.hostname.lower()
    if host in {"localhost", "localhost.localdomain"}:
        raise ValueError("Alamat lokal tidak diizinkan.")
    try:
        ip = ipaddress.ip_address(host)
        if not ip.is_global:
            raise ValueError("Alamat IP nonpublik tidak diizinkan.")
    except ValueError as exc:
        if "does not appear to be an IPv4 or IPv6 address" not in str(exc):
            raise
        try:
            addresses = socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)
        except socket.gaierror as exc2:
            raise ValueError("Domain URL VO tidak dapat ditemukan.") from exc2
        for item in addresses:
            address = ipaddress.ip_address(item[4][0])
            if not address.is_global:
                raise ValueError("Domain URL mengarah ke alamat nonpublik.")
    return raw_url.strip()


def download_audio(url: str) -> Path:
    print("Mengunduh VO dari R2...")
    total = 0
    with requests.get(url, stream=True, timeout=(20, 90), allow_redirects=False) as response:
        if response.is_redirect:
            raise RuntimeError("URL VO mengalihkan ke alamat lain. Gunakan URL file R2 langsung.")
        response.raise_for_status()
        declared = response.headers.get("Content-Length")
        if declared and int(declared) > MAX_AUDIO_BYTES:
            raise RuntimeError("Ukuran VO melebihi batas 100 MB.")
        with AUDIO_PATH.open("wb") as target:
            for chunk in response.iter_content(chunk_size=1024 * 1024):
                if not chunk:
                    continue
                total += len(chunk)
                if total > MAX_AUDIO_BYTES:
                    raise RuntimeError("Ukuran VO melebihi batas 100 MB.")
                target.write(chunk)
    if total == 0:
        raise RuntimeError("File VO kosong.")
    print(f"VO berhasil diunduh: {total / 1024 / 1024:.2f} MB")
    return AUDIO_PATH


def stamp_srt(seconds: float) -> str:
    ms = max(0, round(seconds * 1000))
    hours, rem = divmod(ms, 3_600_000)
    minutes, rem = divmod(rem, 60_000)
    secs, millis = divmod(rem, 1000)
    return f"{hours:02}:{minutes:02}:{secs:02},{millis:03}"


def make_subtitle_phrases(words):
    phrases = []
    current = []

    def flush():
        nonlocal current
        if current:
            phrases.append(current)
            current = []

    for word in words:
        token = word["text"].strip()
        if not token:
            continue
        if current:
            previous = current[-1]
            pause = word["start"] - previous["end"]
            current_text = " ".join(item["text"].strip() for item in current)
            # Keep phrases natural: respect pauses and punctuation first.
            if pause >= 0.55 or len(current_text) >= 38:
                flush()
        current.append(word)
        token = token.rstrip()
        if token.endswith((".", "?", "!", ";", ":")):
            flush()
    flush()
    return phrases


def main():
    raw_url = os.environ.get("AUDIO_URL", "")
    job_id = os.environ.get("JOB_ID", "").strip()
    if not raw_url:
        raise ValueError("Input audio_url belum diisi.")
    audio_url = validate_public_https_url(raw_url)
    audio_path = download_audio(audio_url)

    print("Memuat Whisper small multilingual (CPU int8)...")
    model = WhisperModel("small", device="cpu", compute_type="int8", cpu_threads=2)

    print("Menganalisis suara Bahasa Indonesia dan timestamp kata...")
    segments, info = model.transcribe(
        str(audio_path),
        language="id",
        task="transcribe",
        beam_size=5,
        vad_filter=True,
        word_timestamps=True,
        condition_on_previous_text=True,
    )

    segment_data = []
    words = []
    full_text = []
    for segment in segments:
        text = (segment.text or "").strip()
        if text:
            full_text.append(text)
        segment_data.append({
            "start": round(float(segment.start), 3),
            "end": round(float(segment.end), 3),
            "text": text,
        })
        for word in (segment.words or []):
            word_text = (word.word or "").strip()
            if not word_text:
                continue
            words.append({
                "start": round(float(word.start), 3),
                "end": round(float(word.end), 3),
                "text": word_text,
                "probability": round(float(word.probability), 4) if word.probability is not None else None,
            })

    if not words:
        raise RuntimeError("Whisper tidak menghasilkan timestamp kata. Periksa file audio.")

    phrases = make_subtitle_phrases(words)
    srt_blocks = []
    for index, phrase in enumerate(phrases, start=1):
        phrase_text = " ".join(item["text"] for item in phrase).strip()
        start = phrase[0]["start"]
        end = max(item["end"] for item in phrase)
        if end <= start:
            end = start + 0.25
        srt_blocks.append(
            f"{index}\n{stamp_srt(start)} --> {stamp_srt(end)}\n{phrase_text}"
        )

    result = {
        "ok": True,
        "job_id": job_id,
        "engine": "faster-whisper",
        "model": "small",
        "language": info.language,
        "language_probability": round(float(info.language_probability), 4),
        "duration": round(float(info.duration), 3),
        "text": " ".join(full_text).strip(),
        "words": words,
        "segments": segment_data,
        "subtitle_phrases": [
            {
                "start": round(phrase[0]["start"], 3),
                "end": round(max(item["end"] for item in phrase), 3),
                "text": " ".join(item["text"] for item in phrase).strip(),
            }
            for phrase in phrases
        ],
    }

    (OUT_DIR / "transcription.json").write_text(
        json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    (OUT_DIR / "subtitles.srt").write_text(
        "\n\n".join(srt_blocks) + "\n", encoding="utf-8"
    )
    print(f"Selesai: {len(words)} kata bertimestamp, {len(phrases)} subtitle.")
    print(f"Bahasa: {info.language} ({info.language_probability:.2f})")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"TRANSCRIPTION_ERROR: {type(exc).__name__}: {exc}", file=sys.stderr)
        raise
