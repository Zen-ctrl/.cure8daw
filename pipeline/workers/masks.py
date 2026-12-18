"""Track A. Only fixed waveform / spectrum mask checkpoints enter this module."""

import logging
import os
from pathlib import Path

from .integrity import PINS, obtain

RATE = 44_100
SIX = ("vocals", "drums", "bass", "guitar", "piano", "other")
PRIMARY = "BS-Roformer-SW.ckpt"
KARAOKE = "mel_band_roformer_karaoke_aufr33_viperx_sdr_10.1956.ckpt"
DEREVERB = "dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt"


def _read(path):
    import numpy as np
    import soundfile as sf

    wave, rate = sf.read(str(path), dtype="float32", always_2d=True)
    if (
        rate != RATE
        or not len(wave)
        or wave.shape[1] != 2
        or not np.isfinite(wave).all()
    ):
        raise ValueError("Expected finite stereo frames at 44100 Hz")
    return wave


def _save(out, key, wave, expected_frames):
    import numpy as np
    import soundfile as sf

    if wave.shape != (expected_frames, 2) or not np.isfinite(wave).all():
        raise ValueError("Stem length or shape mismatch, refusing to publish")
    with (out / (key + ".wav")).open("xb") as sink:
        sf.write(sink, wave, RATE, format="WAV", subtype="FLOAT")


def _masks(wave, checkpoint, required, out):
    import numpy as np
    from audio_separator.separator import Separator

    cache = Path(
        os.environ.get(
            "AUDIO_SEPARATOR_MODEL_DIR", Path.home() / ".cache" / "cure8-masks"
        )
    )
    cache.mkdir(parents=True, exist_ok=True)

    class PinnedSeparator(Separator):
        def download_model_files(self, model_filename):
            # audio-separator 0.49.1 model loader contract. Bypass mutable
            # remote model catalogs, verifying both YAML and weights first.
            configs = {
                PRIMARY: "BS-Roformer-SW.yaml",
                KARAOKE: "mel_band_roformer_karaoke_aufr33_viperx_sdr_10.1956_config.yaml",
                DEREVERB: "dereverb_mel_band_roformer_anvuew.yaml",
            }
            yaml = obtain(cache, configs[model_filename])
            model = obtain(cache, model_filename)
            return model_filename, "MDXC", model_filename, str(model), str(yaml)

    model = PinnedSeparator(
        log_level=logging.WARNING,
        model_file_dir=str(cache),
        output_dir=str(out),
        sample_rate=RATE,
        normalization_threshold=1.0,
        amplification_threshold=0.0,
        mdxc_params={
            "segment_size": 256,
            "override_model_segment_size": False,
            "batch_size": 1,
            "overlap": None,
            "pitch_shift": 0,
            "process_all_stems": True,
        },
    )
    model.load_model(model_filename=checkpoint)
    # Use separate_numpy to avoid file-name heuristics and integer WAV conversion.
    # Leave headroom for mask overshoot and restore the same gain on all stems.
    gain = max(1.0, 2.0 * float(np.max(np.abs(wave))))
    raw = model.separate_numpy(wave / gain, sample_rate=RATE)
    stems = {key.casefold(): value for key, value in raw.items()}
    if len(raw) != len(stems) or set(stems) != set(required):
        raise ValueError("Unexpected model output labels, refusing to map stems")
    for data in stems.values():
        if data.shape != wave.shape or not np.isfinite(data).all():
            raise ValueError("Invalid mask data")
        data *= gain
    return stems


def separate(source: Path, out: Path) -> None:
    wave = _read(source)
    masks = _masks(wave, PRIMARY, SIX, out)
    for key in SIX:
        _save(out, key, masks[key], len(wave))


def vocals(source: Path, out: Path) -> None:
    wave = _read(source)
    split = _masks(wave, KARAOKE, ("vocals", "instrumental"), out)
    # For an isolated vocal input, the karaoke residual is the backing vocal.
    _save(out, "lead_vocal", split["vocals"], len(wave))
    _save(out, "backing_vocal", split["instrumental"], len(wave))
    dry = _masks(split["vocals"], DEREVERB, ("noreverb", "reverb"), out)
    _save(out, "lead_vocal_dry", dry["noreverb"], len(wave))


def demucs(source: Path, out: Path) -> None:
    import torch
    from demucs.api import Separator

    wave = _read(source)
    checkpoints = Path(torch.hub.get_dir()) / "checkpoints"
    for name in PINS:
        if name.endswith(".th"):
            obtain(checkpoints, name)
    model = Separator(model="htdemucs_ft", shifts=0, split=True, overlap=0.25, jobs=0)
    if model.samplerate != RATE:
        raise ValueError("Unexpected Demucs sample rate")
    with torch.inference_mode():
        _, masks = model.separate_tensor(torch.from_numpy(wave.T.copy()), sr=RATE)
    for key in ("drums", "bass"):
        _save(out, key, masks[key].detach().float().cpu().numpy().T, len(wave))
