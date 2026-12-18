"""Real FFmpeg, real WAV/MIDI I/O and service. The model adapters here are deterministic doubles."""

from __future__ import annotations

import asyncio
import hashlib
import io
import time
import uuid
from pathlib import Path

import mido
import numpy as np
import pytest
import soundfile as sf
from fastapi.testclient import TestClient
from pydantic import ValidationError

from pipeline.execution import PipelineError, Workers, environment, ffmpeg
from pipeline.orchestrator import Orchestrator, PipelineConfig
from pipeline.schema import PRIMARY, STEM_FILES, VOCAL, Job
from pipeline.server import create_app

KEY = "x" * 32
AUTH = {"Authorization": "Bearer " + KEY}
RESEARCH = {
    "midi_mode": True,
    "allow_noncommercial": True,
    "use_sam": True,
    "use_muscriptor": True,
    "clarify_instruments": [" Synth LEAD ", "brass", "acoustic   guitar"],
    "reranking_candidates": 3,
    "clarify_spans": [[0.1, 0.5]],
    "split_vocals": True,
}
needs_ffmpeg = pytest.mark.skipif(not ffmpeg(), reason="FFmpeg not installed")


def tone() -> bytes:
    data = io.BytesIO()
    samples = 0.3 * np.sin(2 * np.pi * 220 * np.arange(32000) / 32000)
    sf.write(data, samples, 32000, format="WAV", subtype="PCM_16")
    return data.getvalue()


class Models:
    def __init__(self, fault=""):
        self.fault = fault
        self.calls = []
        self.guide = None

    async def run(self, op, source, output, **opts):
        assert not any(output.iterdir())
        assert source.is_absolute()
        assert "stems" not in source.parts
        self.calls.append((op, source.name, opts))
        data, sr = sf.read(source, always_2d=True, dtype="float32")
        assert sr == 44100 and len(data) == 44100
        if op != "sam" and source.name != "guide.wav":
            assert data.shape == (sr, 2)
        if self.guide and source != self.guide:
            assert not self.guide.exists(), "A previous guide survived its transcription"
        if op == "primary":
            for name in PRIMARY:
                frames = data if name == "other" else np.zeros_like(data)
                if self.fault == "nonfinite" and name == "bass":
                    frames[0, 0] = np.nan
                if self.fault == "truncated" and name == "piano":
                    frames = frames[:-1]
                if self.fault == "missing" and name == "vocals":
                    continue
                sf.write(output / (name + ".wav"), frames, sr, subtype="FLOAT")
            sf.write(output / "rogue.wav", data, sr, subtype="FLOAT")
        elif op in ("demucs", "vocals"):
            for key in VOCAL if op == "vocals" else ("drums", "bass"):
                sf.write(
                    output / (key + ".wav"),
                    data if op == "demucs" else np.zeros_like(data),
                    sr,
                    subtype="FLOAT",
                )
        elif op == "sam":
            assert (
                output.parent.parent.name == "midi_guides" and output.parent.parent.parent.name == "tmp"
            )
            assert opts["predict_spans"]
            self.guide = output / "guide.wav"
            sf.write(self.guide, np.full(sr, 0.91), sr, subtype="FLOAT")
            sf.write(output / "residual.wav", data, sr, subtype="FLOAT")
            if self.fault == "wait":
                await asyncio.sleep(120)
            if self.fault == "sam":
                raise PipelineError("SAM worker failed")
        elif op in ("muscriptor", "basic_pitch"):
            if self.fault == "bad_midi":
                (output / "result.mid").write_bytes(source.read_bytes())
                return
            if self.fault == "transcribe":
                raise PipelineError("Transcription error")
            score = mido.MidiFile()
            t = score.add_track()
            t.append(mido.Message("note_on", note=42, velocity=60, time=120))
            t.append(mido.Message("pitchwheel", pitch=203, time=120))
            t.append(mido.Message("note_off", note=42, velocity=0, time=120))
            score.save(output / "result.mid")
        else:
            raise AssertionError(op)


def run(root: Path, models, **config):
    root.mkdir(exist_ok=True)
    (root / "source.bin").write_bytes(tone())
    return asyncio.run(Orchestrator(models).run(root, PipelineConfig(**config)))


@needs_ffmpeg
def test_firewall_and_prompt_routing(tmp_path):
    models = Models()
    manifest = run(tmp_path, models, **RESEARCH)
    assert not (tmp_path / "tmp").exists()
    assert not (tmp_path / "source.bin").exists()
    assert models.guide and not models.guide.exists()
    assert manifest.null_test.rms == 0 and manifest.null_test.dbfs is None
    assert {x.name for x in manifest.audio_stems} == STEM_FILES
    assert {x.name for x in (tmp_path / "stems").iterdir()} == STEM_FILES
    assert manifest.duration == 1 and -40 < manifest.lufs < 0
    assert [call[2]["prompt"] for call in models.calls if call[0] == "sam"] == [
        "synth lead",
        "brass",
        "acoustic guitar",
    ]
    for op, _, opts in models.calls:
        if op == "sam":
            assert opts["spans"] == [[0.1, 0.5]] and opts["reranking_candidates"] == 3
    assert [m.transcriber for m in manifest.midi_tracks if m.source == "sam_guide"] == [
        "basic_pitch",
        "muscriptor",
        "muscriptor",
    ]
    assert {m.name: m.transcriber for m in manifest.midi_tracks if m.source == "track_a"} == {
        "piano.mid": "muscriptor",
        "guitar.mid": "muscriptor",
        "drums.mid": "muscriptor",
        "bass.mid": "basic_pitch",
        "lead_vocal_dry.mid": "basic_pitch",
    }
    assert all(x >= 0 for x in manifest.timings.values())
    merged = mido.MidiFile(tmp_path / "midi" / "merged.mid")
    assert len(merged.tracks) == 9
    assert sum(msg.type == "pitchwheel" for msg in merged) == 8
    assert "guide.wav" not in manifest.model_dump_json()
    # Compare PCM, since libsndfile writes a per-file timestamp in the PEAK chunk.
    run(tmp_path / "control", Models(), split_vocals=True)
    for item in manifest.audio_stems:
        published = tmp_path / "stems" / item.name
        assert hashlib.sha256(published.read_bytes()).hexdigest() == item.sha256
        np.testing.assert_array_equal(
            sf.read(published)[0], sf.read(tmp_path / "control" / "stems" / item.name)[0]
        )


@needs_ffmpeg
def test_null_score_with_actual_blend(tmp_path):
    result = run(tmp_path, Models(), ensemble_mode=True, demucs_weight=0.25)
    data, _ = sf.read(tmp_path / "stems" / "other.wav")
    drums, _ = sf.read(tmp_path / "stems" / "drums.wav")
    np.testing.assert_allclose(drums, data * 0.25)
    assert result.null_test.rms == pytest.approx(0.5 * np.sqrt(np.mean(data**2)))
    assert not result.midi_tracks
    assert len(result.audio_stems) == 6


@needs_ffmpeg
def test_trigger_and_noncommercial_defaults(tmp_path):
    config = {"midi_mode": True, "use_sam": True, "allow_noncommercial": True}
    result = run(tmp_path / "high", Models(), **config, other_threshold_dbfs=-60)
    assert result.midi_tracks[0].instrument == "synth lead"
    result = run(tmp_path / "low", Models(), **config, other_threshold_dbfs=0)
    assert not any(m.source == "sam_guide" for m in result.midi_tracks)
    commercial = Models()
    result = run(tmp_path / "normal", commercial, midi_mode=True)
    assert all(op not in ["sam", "muscriptor"] for op, *_ in commercial.calls)
    assert [m.name for m in result.midi_tracks] == ["piano.mid", "guitar.mid", "bass.mid", "merged.mid"]


@pytest.mark.parametrize(
    "fault", ["sam", "transcribe", "bad_midi", "missing", "truncated", "nonfinite"]
)
@needs_ffmpeg
def test_failure_is_closed_and_erases_guides(tmp_path, fault):
    with pytest.raises(PipelineError):
        run(tmp_path, Models(fault), **RESEARCH)
    assert not (tmp_path / "tmp").exists()
    assert not (tmp_path / "midi").exists()
    assert (tmp_path / "stems").exists() == (fault in ["sam", "transcribe", "bad_midi"])


@pytest.mark.parametrize(
    "overrides",
    [
        {"allow_noncommercial": False},
        {"midi_mode": False},
        {"use_muscriptor": False},
        {"clarify_instruments": ["../vocals.wav"]},
        {"clarify_spans": [[2, 1]]},
        {"reranking_candidates": 9},
        {"model_path": "C:/bad"},
        {"bpm": float("nan")},
    ],
)
def test_config_guards(overrides):
    with pytest.raises(ValidationError):
        PipelineConfig(**(RESEARCH | overrides))


def test_only_gated_workers_receive_hf_token(monkeypatch, tmp_path):
    monkeypatch.setenv("HF_TOKEN", "test-only")
    monkeypatch.setenv("CURE8_PIPELINE_TOKEN", KEY)
    assert "CURE8_PIPELINE_TOKEN" not in environment(tmp_path, True)
    assert "HF_TOKEN" not in environment(tmp_path)
    assert environment(tmp_path, True)["HF_TOKEN"] == "test-only"
    monkeypatch.delenv("CURE8_SAM_PYTHON", raising=False)
    with pytest.raises(PipelineError, match="CURE8_SAM_PYTHON"):
        asyncio.run(Workers().run("sam", tmp_path / "test.wav", tmp_path))


def poll(client, url, predicate):
    for _ in range(500):
        job = client.get(url).json()
        if predicate(job):
            return job
        time.sleep(0.01)
    raise AssertionError("job timed out")


@needs_ffmpeg
def test_authenticated_http_and_persistent_downloads(tmp_path):
    app = create_app(root=tmp_path, token=KEY, orchestrator=Orchestrator(Models()))
    with TestClient(app) as client:
        assert client.get("/health").status_code == 401
        client.headers.update(AUTH)
        assert client.get("/health").json()["ffmpeg"]
        files = {"file": ("../../voice.wav", tone(), "audio/wav")}
        assert client.post("/jobs", files=files, data={"config": '{"use_sam":true}'}).status_code == 422
        assert client.post("/jobs", files={"file": ("empty", b"")}).status_code == 400
        response = client.post("/jobs", files=files, data={"config": '{"midi_mode":true}'})
        assert response.status_code == 202
        key = response.json()["id"]
        url = "/jobs/" + key
        job = poll(client, url, lambda j: j["status"] in ("completed", "failed"))
        assert job["status"] == "completed", job
        manifest = job["manifest"]
        for item in manifest["audio_stems"] + manifest["midi_tracks"]:
            blob = client.get(item["url"])
            assert len(blob.content) == item["bytes"]
            assert hashlib.sha256(blob.content).hexdigest() == item["sha256"]
            assert blob.content.startswith(b"RIFF" if item["name"].endswith(".wav") else b"MThd")
        for name in ["rogue.wav", "guide.wav", "source.bin", "status.json", "sam.wav"]:
            assert client.get(url + "/files/" + name).status_code == 404
        (tmp_path / key / "stems" / "bass.wav").write_bytes(b"Untrusted replacement")
        assert client.get(url + "/files/bass.wav").status_code == 409
    with TestClient(create_app(root=tmp_path, token=KEY), headers=AUTH) as client:
        assert client.get(url).json() == job
        assert client.get(url + "/files/merged.mid").status_code == 200


@needs_ffmpeg
def test_cancel_queue_and_live_guide(tmp_path):
    models = Models("wait")
    app = create_app(root=tmp_path, token=KEY, orchestrator=Orchestrator(models))
    with TestClient(app, headers=AUTH) as client:

        def submit():
            response = client.post(
                "/jobs",
                files={"file": ("music.wav", tone())},
                data={"config": PipelineConfig(**RESEARCH).model_dump_json()},
            )
            assert response.status_code == 202
            return "/jobs/" + response.json()["id"]

        url = submit()
        state = poll(client, url, lambda j: models.guide and models.guide.exists())
        assert state["status"] == "running" and state["manifest"]["audio_stems"]
        assert client.get(url + "/files/guide.wav").status_code == 404
        queued = submit()
        assert client.delete(queued).json()["status"] == "cancelled"
        assert client.delete(url).json()["status"] == "cancelled"
        assert client.get(url + "/files/other.wav").status_code == 200
        assert not models.guide.exists()
        assert not list(tmp_path.rglob("tmp")) and not list(tmp_path.rglob("source.bin"))


def test_restart_sweeps_interrupted_jobs(tmp_path):
    key = uuid.uuid4().hex
    folder = tmp_path / key
    scratch = folder / "tmp" / "midi_guides"
    scratch.mkdir(parents=True)
    (folder / ".cure8-job").touch()
    (folder / "source.bin").write_bytes(b"private")
    (folder / "status.json").write_text(Job(id=key, status="running").model_dump_json())
    (scratch / "guide.wav").write_bytes(b"must be purged")
    with TestClient(create_app(root=tmp_path, token=KEY), headers=AUTH) as client:
        assert client.get("/jobs/" + key).json()["status"] == "failed"
        assert not scratch.exists() and not (folder / "source.bin").exists()


def test_external_path_guard(tmp_path):
    scratch = tmp_path / "tmp"
    scratch.mkdir()
    owned = scratch / "user-private.wav"
    owned.write_bytes(b"unrelated")
    with pytest.raises(PipelineError, match="new job directory"):
        run(tmp_path, Models())
    assert owned.read_bytes() == b"unrelated"


@needs_ffmpeg
def test_http_transcription_failure_preserves_only_the_mask_bank(tmp_path):
    app = create_app(root=tmp_path, token=KEY, orchestrator=Orchestrator(Models("bad_midi")))
    with TestClient(app, headers=AUTH) as client:
        accepted = client.post(
            "/jobs",
            files={"file": ("hint.wav", tone())},
            data={"config": PipelineConfig(**RESEARCH).model_dump_json()},
        )
        url = "/jobs/" + accepted.json()["id"]
        job = poll(client, url, lambda j: j["status"] == "failed")
        assert job["stage"] == "transcription"
        assert not job["manifest"]["midi_tracks"]
        assert len(job["manifest"]["audio_stems"]) == 9
        assert client.get(url + "/files/vocals.wav").status_code == 200
        assert client.get(url + "/files/guide_01.mid").status_code == 404
        assert not list(tmp_path.rglob("guide.wav"))


def test_real_subprocess_timeout(tmp_path):
    import sys

    from pipeline.execution import process

    with pytest.raises(PipelineError, match="time limit"):
        asyncio.run(
            process(
                [sys.executable, "-c", "import time; time.sleep(15)"],
                "test-worker",
                tmp_path,
                timeout=1,
            )
        )
