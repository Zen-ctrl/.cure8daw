"""Offline worker tests. The SAM transport test needs torch and torchaudio, no GPU."""

import hashlib
import io
import json
import sys
import tempfile
import unittest
from importlib.util import find_spec
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

import numpy as np
import soundfile as sf

from . import integrity, masks, request, sam, transcribe


class WorkerTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.source = self.root / "other.wav"
        self.out = self.root / "tmp" / "midi_guides" / "guide_01" / "sam"
        self.out.mkdir(parents=True)

    def test_subprocess_request_fails_closed(self):
        self.source.touch()

        def payload(**changes):
            job = {
                "op": "primary",
                "input": str(self.source),
                "output": str(self.out),
                **changes,
            }
            stdin = SimpleNamespace(buffer=io.BytesIO(json.dumps(job).encode("utf-8")))
            with patch.object(sys, "stdin", stdin):
                return request("primary", "vocals")

        self.assertEqual(payload()[0], self.source.resolve())
        for invalid in (
            {"op": "sam"},
            {"input": "other.wav"},
            {"output": "output"},
            {"body": "x" * 65537},
        ):
            with self.assertRaises(ValueError):
                payload(**invalid)
        (self.out / "old.wav").touch()
        with self.assertRaises(ValueError):
            payload()

    def test_public_pins_cover_expected_artifacts(self):
        self.assertEqual(len(integrity.PINS), 11)
        self.assertEqual(
            {n for n in integrity.PINS if n.endswith(".ckpt")},
            {masks.PRIMARY, masks.KARAOKE, masks.DEREVERB},
        )
        self.assertEqual(
            {n[:8] for n in integrity.PINS if n.endswith(".th")},
            {"f7e0c4bc", "d12395a8", "92cfc3b6", "04573f0d"},
        )
        self.assertIn("nmp.onnx", integrity.PINS)
        for name, digest in integrity.PINS.items():
            self.assertEqual(Path(name).name, name)
            self.assertRegex(digest, "^[0-9a-f]{64}$")

    def test_integrity_rejects_unknown_tampered_or_partial_models(self):
        name = "test.ckpt"
        good = b"test data"
        path = self.root / name
        with (
            patch.dict(integrity.PINS, {name: hashlib.sha256(good).hexdigest()}),
            patch(
                "urllib.request.urlopen",
                side_effect=[io.BytesIO(b"bad"), io.BytesIO(good)],
            ) as fetch,
        ):
            with self.assertRaises(ValueError):
                integrity.obtain(self.root, "../test.ckpt")
            with self.assertRaisesRegex(ValueError, "SHA-256 mismatch"):
                integrity.obtain(self.root, name)
            self.assertFalse(path.exists())
            self.assertEqual(integrity.obtain(self.root, name).read_bytes(), good)
            self.assertEqual(integrity.obtain(self.root, name), path)
            path.write_bytes(b"wrong bytes")
            with self.assertRaisesRegex(ValueError, "SHA-256 mismatch"):
                integrity.obtain(self.root, name)
            self.assertEqual(fetch.call_count, 2)

    def test_mask_output_must_match_labels_and_frame_count(self):
        wave = np.ones((11025, 2), dtype=np.float32)
        sf.write(self.source, wave, masks.RATE, subtype="FLOAT")
        raw = {key: wave.copy() * 0.125 for key in masks.SIX}

        class Model:
            def __init__(self, **kwargs):
                pass

            def load_model(self, model_filename):
                self.download_model_files(model_filename)

            def separate_numpy(self, audio, sample_rate):
                return raw

        fake = {"audio_separator.separator": SimpleNamespace(Separator=Model)}
        with (
            patch.dict(sys.modules, fake),
            patch.dict("os.environ", AUDIO_SEPARATOR_MODEL_DIR=str(self.root)),
            patch.object(
                masks, "obtain", side_effect=lambda cache, name: cache / name
            ) as obtain,
        ):
            raw["guide"] = wave
            with self.assertRaisesRegex(ValueError, "output labels"):
                masks.separate(self.source, self.out)
            del raw["guide"]
            raw["guitar"] = wave[:-1]
            with self.assertRaisesRegex(ValueError, "mask data"):
                masks.separate(self.source, self.out)
            self.assertEqual(list(self.out.iterdir()), [])
            raw["guitar"] = wave.copy() * 0.125
            masks.separate(self.source, self.out)
            self.assertEqual(obtain.call_args.args[-1], masks.PRIMARY)
            self.assertEqual({p.stem for p in self.out.glob("*.wav")}, set(masks.SIX))
            data, rate = sf.read(self.out / "guitar.wav")
            self.assertEqual(rate, masks.RATE)
            np.testing.assert_allclose(data, wave * 0.25)

    def test_sam_checks_scope_prompt_and_ranges_before_loading(self):
        with self.assertRaisesRegex(ValueError, "midi_guides"):
            sam.guide(self.source, self.root, "synth lead")
        with self.assertRaises(ValueError):
            sam.guide(self.source, self.out, "    ")
        with self.assertRaises(ValueError):
            sam.guide(self.source, self.out, "horn", [(1.0, float("inf"))])
        with self.assertRaises(ValueError):
            sam.guide(self.source, self.out, "horn", reranking_candidates=9)

    def test_context_trimming_and_time_prompts(self):
        r = sam.RATE
        length = 33 * r + 1
        windows = list(sam.intervals(length))
        self.assertEqual(len(windows), 3)
        self.assertEqual(sum(stop - start for start, stop, *_ in windows), length)
        self.assertEqual(windows[1], (16 * r, 32 * r, 14 * r, length))
        spans = [[1, 2], [13, 15], [17, 22]]
        self.assertEqual(
            sam.anchors(spans, 14 * r, 18 * r), [[("+", 0, 1), ("+", 3, 4)]]
        )
        self.assertIsNone(sam.anchors(spans, 25 * r, 26 * r))

    def test_muscriptor_preserves_time_and_only_emits_midi(self):
        model = Mock()
        model.load_model.return_value.transcribe_and_postprocess.return_value = (
            b"MThd",
            None,
        )
        fake = {
            "muscriptor.transcription_model": SimpleNamespace(TranscriptionModel=model)
        }
        target = self.root / "result.mid"
        with patch.dict(sys.modules, fake):
            transcribe.muscriptor(self.source, target)
            model.load_model.assert_called_once_with(weights_path="medium")
            model.load_model.return_value.transcribe_and_postprocess.assert_called_once_with(
                audio=self.source, detect_tempo=False
            )
            self.assertEqual(target.read_bytes(), b"MThd")
            with self.assertRaises(ValueError):
                transcribe.muscriptor(self.source, target, "bad-model")

    @unittest.skipUnless(
        find_spec("torch") and find_spec("torchaudio"), "requires torch + torchaudio"
    )
    def test_sam_handles_ranked_target_and_cleans_failed_generation(self):
        import torch
        import torchaudio.functional  # noqa: F401

        frames = sam.RATE * 16 + 71
        sf.write(
            self.source,
            np.zeros((frames, 2), dtype="float32"),
            sam.RATE,
            subtype="FLOAT",
        )

        class Judge:
            def __init__(self, config):
                pass

        processor = Mock(audio_sampling_rate=48_000)
        processor.side_effect = lambda **kw: SimpleNamespace(
            to=lambda device: kw["audios"][0]
        )
        model = Mock(text_ranker=None)
        model.separate.side_effect = lambda batch, **kw: SimpleNamespace(
            target=[batch[0]], residual=[torch.ones_like(batch[0])]
        )
        lib = Mock()
        lib.SAMAudio.from_pretrained.return_value = model
        lib.SAMAudioProcessor.from_pretrained.return_value = processor
        modules = {
            "sam_audio": lib,
            "sam_audio.ranking.judge": SimpleNamespace(JudgeRanker=Judge),
            "sam_audio.model.config": SimpleNamespace(JudgeRankerConfig=object),
        }
        with (
            patch.dict(sys.modules, modules),
            patch.object(torch.cuda, "is_available", return_value=True),
        ):
            sam.guide(self.source, self.out, "  SYNTH  Lead ", [[0.25, 1.25]], 2)
            self.assertEqual(model.separate.call_count, 2)
            self.assertIsInstance(model.text_ranker, Judge)
            self.assertEqual(
                model.separate.call_args.kwargs,
                {"predict_spans": True, "reranking_candidates": 2},
            )
            self.assertEqual(
                processor.call_args_list[0].kwargs["anchors"], [[("+", 0.25, 1.25)]]
            )
            self.assertIsNone(processor.call_args_list[1].kwargs["anchors"])
            self.assertEqual(processor.call_args.kwargs["descriptions"], ["synth lead"])
            target = self.out / "guide.wav"
            self.assertEqual(list(self.out.iterdir()), [target])
            data, rate = sf.read(target)
            self.assertEqual(rate, sam.RATE)
            self.assertEqual(data.shape, (frames,))
            self.assertEqual(data.max(), 0.0)
            with self.assertRaises(FileExistsError):
                sam.guide(self.source, self.out, "lead")
            self.assertTrue(target.exists())
            broken = self.out / "broken"
            broken.mkdir()
            model.separate.side_effect = lambda batch, **kw: SimpleNamespace(
                target=[batch[0] + float("nan")]
            )
            with self.assertRaisesRegex(ValueError, "invalid time"):
                sam.guide(self.source, broken, "lead")
            self.assertEqual(list(broken.iterdir()), [])
