"""Track B only. Keep all SAM candidates in RAM and emit a single scratch guide."""

import math
from pathlib import Path

from . import request

MODEL = "facebook/sam-audio-base"
RATE = 44_100


def intervals(samples, core_secs=16, context_secs=2):
    """Clock in source samples. Context is discarded so blocks never add latency."""
    block = core_secs * RATE
    for start in range(0, samples, block):
        stop = min(samples, start + block)
        yield (
            start,
            stop,
            max(start - context_secs * RATE, 0),
            min(stop + context_secs * RATE, samples),
        )


def anchors(spans, left, right):
    begin, end = left / RATE, right / RATE
    ranges = [
        ("+", max(a, begin) - begin, min(b, end) - begin)
        for a, b in spans
        if a < end and b > begin
    ]
    return [ranges] if ranges else None


def guide(source: Path, out: Path, prompt: str, spans=(), reranking_candidates=1):
    out = out.resolve(strict=True)
    if not any(
        d.name == "midi_guides" and d.parent.name == "tmp" for d in (out, *out.parents)
    ):
        raise ValueError("SAM output must stay under tmp/midi_guides")
    prompt = " ".join(prompt.lower().split())
    if not prompt or len(prompt) > 128 or not any(c.isalpha() for c in prompt):
        raise ValueError("Expected a short instrument description")
    if type(reranking_candidates) is not int or not 1 <= reranking_candidates <= 8:
        raise ValueError("Choose one to eight candidates")
    for a, b in spans:
        if not (math.isfinite(a) and math.isfinite(b) and 0 <= a < b):
            raise ValueError("Invalid positive time span")

    import soundfile as sf
    import torch
    from sam_audio import SAMAudio, SAMAudioProcessor
    from torchaudio.functional import resample

    if not torch.cuda.is_available():
        raise RuntimeError("The SAM worker requires a CUDA GPU")
    # Explicit Judge ranking prevents a no-op when a checkpoint lacks a default
    # ranker. Suppress the unused visual and CLAP models for text-only jobs.
    judge = {"kind": "judge"} if reranking_candidates > 1 else None
    model = SAMAudio.from_pretrained(MODEL, visual_ranker=None, text_ranker=judge)
    if reranking_candidates > 1:
        from sam_audio.model.config import JudgeRankerConfig
        from sam_audio.ranking.judge import JudgeRanker

        if not isinstance(model.text_ranker, JudgeRanker):
            model.text_ranker = JudgeRanker(JudgeRankerConfig())
    processor = SAMAudioProcessor.from_pretrained(MODEL)
    model.eval().to("cuda")
    rate = processor.audio_sampling_rate
    target = out / "guide.wav"
    created = False
    try:
        with sf.SoundFile(source) as audio, torch.inference_mode():
            if audio.samplerate != RATE or audio.channels != 2 or not len(audio):
                raise ValueError("Expected a normalized stereo Track A input")
            sink = target.open("xb")
            created = True
            with (
                sink,
                sf.SoundFile(
                    sink,
                    mode="w",
                    samplerate=RATE,
                    channels=1,
                    format="WAV",
                    subtype="FLOAT",
                ) as guide_file,
            ):
                for start, stop, left, right in intervals(len(audio)):
                    audio.seek(left)
                    frames = audio.read(right - left, dtype="float32", always_2d=True)
                    wav = torch.from_numpy(frames.T).mean(dim=0, keepdim=True)
                    x = resample(wav, RATE, rate)
                    batch = processor(
                        audios=[x],
                        descriptions=[prompt],
                        anchors=anchors(spans, left, right),
                    ).to("cuda")
                    result = model.separate(
                        batch,
                        predict_spans=True,
                        reranking_candidates=reranking_candidates,
                    )
                    # SAM returns a list of 1-D waveforms after ranking. Never
                    # serialize residuals, noise, or candidate alternatives.
                    y = resample(
                        result.target[0].detach().float().cpu().flatten(), rate, RATE
                    )
                    y = y[start - left : stop - left]
                    if len(y) != stop - start or not torch.isfinite(y).all():
                        raise ValueError("SAM produced an invalid time interval")
                    guide_file.write(y.numpy())
                    del result, batch
    except BaseException:
        if created:
            target.unlink(missing_ok=True)
        raise


if __name__ == "__main__":
    source, out, job = request("sam")
    guide(
        source,
        out,
        job["prompt"],
        job.get("spans") or (),
        job.get("reranking_candidates", 1),
    )
