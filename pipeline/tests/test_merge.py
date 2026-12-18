import mido
import pytest

from pipeline.merge import align


def test_merge_preserves_seconds_remaps_channels_and_strips_payloads(tmp_path):
    src = tmp_path / "raw.mid"
    out = tmp_path / "out"
    out.mkdir()
    f = mido.MidiFile(type=1, ticks_per_beat=480)
    t = f.add_track()
    t.append(mido.MetaMessage("set_tempo", tempo=500000))
    t.append(mido.MetaMessage("set_tempo", tempo=1000000, time=480))
    t = f.add_track()
    t.extend(
        [
            mido.MetaMessage("lyrics", text="PRIVATE"),
            mido.Message("sysex", data=(1, 2, 3)),
            mido.Message("note_on", time=480, note=57, velocity=71),
            mido.Message("pitchwheel", time=240, pitch=-1122),
            mido.Message("note_off", time=240, note=57),
            mido.Message("note_on", time=48, note=64),
        ]
    )
    f.save(src)
    warnings = align(
        [
            ("bass", "Bass", src),
            ("drums", "Drums", src),
            ("guide_01", "synth lead", src),
        ],
        out,
        100,
        2,
    )
    assert not warnings
    result = mido.MidiFile(out / "merged.mid")
    assert len(result.tracks) == 4
    assert "PRIVATE" not in (out / "merged.mid").read_bytes().decode("latin1")
    assert result.length == pytest.approx(2, abs=0.001)
    times = []
    channels = set()
    clock = 0
    for m in result:
        assert m.type not in ("lyrics", "sysex")
        clock += m.time
        if m.type == "pitchwheel":
            assert m.pitch == -1122
            channels.add(m.channel)
            assert clock == pytest.approx(1, abs=0.001)
        if m.type == "note_on" and m.note == 57:
            times.append(clock)
        if m.type == "note_off":
            assert clock == pytest.approx(1.5 if m.note == 57 else 2, abs=0.001)
    assert times == pytest.approx([0.5, 0.5, 0.5], abs=0.001)
    assert channels == {0, 1, 9}
    for name in ("bass", "drums", "guide_01"):
        assert len(mido.MidiFile(out / (name + ".mid")).tracks) == 2


def test_empty_transcription_and_rejection(tmp_path):
    src = tmp_path / "raw.mid"
    src.write_bytes(b"RIFF" + b"\\x00" * 50)
    with pytest.raises(ValueError):
        align([("bass", "bass", src)], tmp_path, 120, 1)
    src.unlink()
    f = mido.MidiFile()
    f.add_track()
    f.save(src)
    with pytest.raises(ValueError):
        align([("../escape", "bass", src)], tmp_path, 120, 1)
    assert align([("bass", "bass", src)], tmp_path, 120, 1)
    assert mido.MidiFile(tmp_path / "merged.mid").length == pytest.approx(1)
