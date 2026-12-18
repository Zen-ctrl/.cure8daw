"""Sanitize Standard MIDI files onto one wall-clock timeline, with no audio inputs."""

from __future__ import annotations

import io
import math
import re
from collections import Counter
from pathlib import Path

import mido

PPQ = 960
# An expressive bend applies to an entire channel. Keep each transcriber's
# channels separate, even if two input files both start on channel zero.
MELODIC = tuple(i for i in range(16) if i != 9)
GM = {"bass": 33, "guitar": 25, "lead_vocal_dry": 53}
MAX_BYTES = 32 * 1024 * 1024
MAX_EVENTS = 1_500_000


def _read(path: Path, tempo: int, stop: int) -> list[tuple[int, mido.Message]]:
    if (
        path.is_symlink()
        or not path.is_file()
        or not 14 <= path.stat().st_size <= MAX_BYTES
    ):
        raise ValueError("Missing or oversized transcription.")
    data = path.read_bytes()
    if data[:4] != b"MThd":
        raise ValueError("Expected Standard MIDI from a transcriber.")
    try:
        song = mido.MidiFile(file=io.BytesIO(data))
    except (OSError, EOFError, ValueError, IndexError, KeyError, TypeError) as exc:
        raise ValueError("Invalid MIDI transcription.") from exc
    if song.type not in (0, 1) or song.ticks_per_beat <= 0 or len(song.tracks) > 256:
        raise ValueError("Static or simultaneous PPQ sequences are required.")
    if sum(len(t) for t in song.tracks) > MAX_EVENTS:
        raise ValueError("Transcription exceeds the event limit.")
    events = []
    elapsed = 0.0
    # Mido merges type 1 tempo changes across every part and iterates in seconds.
    # Accumulate first, round once per absolute timestamp to avoid drift.
    for msg in song:
        elapsed += msg.time
        tick = round(mido.second2tick(elapsed, PPQ, tempo))
        if tick > stop:
            break
        if msg.is_meta:
            continue
        if (
            msg.type
            in (
                "note_on",
                "note_off",
                "pitchwheel",
                "program_change",
                "aftertouch",
                "polytouch",
            )
            or msg.type == "control_change"
            and msg.control in (1, 7, 10, 11, 64, 66, 67)
        ):
            events.append((tick, msg))
    return events


class _Channels:
    def __init__(self):
        self.melodic = 0
        self.kits = 0

    def assign(self, drum):
        if drum:
            port, ch = self.kits, 9
            self.kits += 1
        else:
            port, i = divmod(self.melodic, len(MELODIC))
            self.melodic += 1
            ch = MELODIC[i]
        if port > 127:
            raise ValueError("Too many MIDI ports.")
        return port, ch


def _parts(name, label, events, allocator, stop):
    parts = []
    # A percussion track can be emitted by a transcriber as ordinary channel zero.
    kit = name == "drums" or label.lower() in ("drums", "percussion", "drum kit")
    keys = {
        m.channel for t, m in events if m.type == "note_on" and m.velocity and t < stop
    }
    for old in sorted(keys):
        port, ch = allocator.assign(kit or old == 9)
        out = mido.MidiTrack()
        title = " ".join(label.encode("ascii", "replace").decode().split())[:80] or name
        out.append(mido.MetaMessage("track_name", name=title))
        out.append(mido.MetaMessage("midi_port", port=port))
        if name in GM and ch != 9:
            out.append(mido.Message("program_change", channel=ch, program=GM[name]))
        held = Counter()
        pedals = set()
        previous = 0
        for tick, msg in events:
            if msg.channel != old:
                continue
            if msg.type == "note_on" and msg.velocity:
                if tick >= stop:
                    continue
                held[msg.note] += 1
            elif msg.type in ("note_on", "note_off"):
                if not held[msg.note]:
                    continue
                held[msg.note] -= 1
            elif msg.type == "control_change" and msg.control in (64, 66):
                if msg.value >= 64:
                    pedals.add(msg.control)
                else:
                    pedals.discard(msg.control)
            elif msg.type == "program_change" and (
                ch == 9 or (name in GM and msg.program == 0)
            ):
                continue
            out.append(msg.copy(channel=ch, time=tick - previous))
            previous = tick
        for pitch in held.elements():
            out.append(
                mido.Message(
                    "note_off", channel=ch, note=pitch, velocity=0, time=stop - previous
                )
            )
            previous = stop
        for control in sorted(pedals):
            out.append(
                mido.Message(
                    "control_change",
                    channel=ch,
                    control=control,
                    value=0,
                    time=stop - previous,
                )
            )
            previous = stop
        out.append(mido.MetaMessage("end_of_track", time=stop - previous))
        parts.append(out)
    return parts


def _write(path, parts, tempo, stop):
    result = mido.MidiFile(type=1, ticks_per_beat=PPQ)
    result.tracks.append(
        mido.MidiTrack(
            [
                mido.MetaMessage("set_tempo", tempo=tempo),
                mido.MetaMessage("end_of_track", time=stop),
            ]
        )
    )
    result.tracks.extend(parts)
    with path.open("xb") as f:
        result.save(file=f)


def align(
    tracks: list[tuple[str, str, Path]], destination: Path, bpm: float, duration: float
) -> list[str]:
    """Make separate and merged type 1 MIDI files preserving leading silence."""
    if not (20 <= bpm <= 999 and math.isfinite(duration) and 0 < duration <= 1800):
        raise ValueError("Invalid output tempo or duration.")
    tempo = mido.bpm2tempo(bpm)
    stop = max(1, round(mido.second2tick(duration, PPQ, tempo)))
    allocator = _Channels()
    parts = []
    warnings = []
    total = 0
    for name, label, src in tracks:
        if not re.fullmatch(
            r"(?:bass|guitar|piano|other|drums|vocals|lead_vocal(?:_dry)?|backing_vocal|guide_0[1-8])",
            name,
        ):
            raise ValueError("Invalid MIDI stem identifier.")
        events = _read(src, tempo, stop)
        total += len(events)
        if total > MAX_EVENTS:
            raise ValueError("Excessive MIDI event count.")
        direct = _parts(name, label, events, _Channels(), stop)
        if not direct:
            warnings.append(f"No notes detected for {label}.")
        _write(destination / (name + ".mid"), direct, tempo, stop)
        parts.extend(_parts(name, label, events, allocator, stop))
    if allocator.melodic > 15 or allocator.kits > 1:
        warnings.append(
            "The combined MIDI uses multiple ports to keep independent instruments and bends separate."
        )
    _write(destination / "merged.mid", parts, tempo, stop)
    return warnings
