"""Public service contract. No file paths, model URLs or commands are accepted from clients."""

from __future__ import annotations

import re
from typing import Annotated, Literal, Self

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    field_validator,
    model_validator,
)

PRIMARY = ("vocals", "drums", "bass", "guitar", "piano", "other")
VOCAL = ("lead_vocal", "backing_vocal", "lead_vocal_dry")
MASKS = PRIMARY + VOCAL
STEM_FILES = frozenset(f"{key}.wav" for key in MASKS)
MAX_SECONDS = 1800
MAX_UPLOAD = 512 * 1024**2
Instrument = Annotated[str, StringConstraints(min_length=1, max_length=80)]
Second = Annotated[float, Field(ge=0, le=MAX_SECONDS)]


class PipelineConfig(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False, strict=True)
    ensemble_mode: bool = False
    demucs_weight: float = Field(default=0.5, gt=0, lt=1)
    split_vocals: bool = False
    midi_mode: bool = False
    bpm: float = Field(default=120, ge=20, le=999)

    # Both research adapters require separate, affirmative opt-ins.
    allow_noncommercial: bool = False
    use_muscriptor: bool = False
    use_sam: bool = False
    sam_target: Literal["other", "vocals", "drums", "bass", "guitar", "piano"] = "other"
    clarify_instruments: list[Instrument] = Field(default_factory=list, max_length=8)
    monophonic_instruments: list[Instrument] = Field(default_factory=list, max_length=8)
    clarify_spans: list[Annotated[list[Second], Field(min_length=2, max_length=2)]] = Field(
        default_factory=list, max_length=32
    )
    reranking_candidates: int = Field(default=1, ge=1, le=8)
    other_threshold_dbfs: float = Field(default=-28, ge=-120, le=12)

    @field_validator("clarify_instruments", "monophonic_instruments")
    @classmethod
    def clean_phrases(cls, values: list[str]) -> list[str]:
        cleaned = [" ".join(v.lower().split()) for v in values]
        for text in cleaned:
            if not any(c.isalpha() for c in text) or not re.fullmatch(r"[\w' \-]+", text):
                raise ValueError("Use simple instrument phrases such as 'synth lead'.")
        return list(dict.fromkeys(cleaned))

    @model_validator(mode="after")
    def validate_options(self) -> Self:
        if (self.use_sam or self.use_muscriptor) and not (self.allow_noncommercial and self.midi_mode):
            raise ValueError("SAM Audio and MuScriptor require MIDI and noncommercial opt-in.")
        if not self.use_sam and (
            self.clarify_instruments or self.clarify_spans or self.reranking_candidates > 1
        ):
            raise ValueError("Enable SAM explicitly before requesting MIDI clarification.")
        if any(a >= b for a, b in self.clarify_spans):
            raise ValueError("Each time span must have positive duration.")
        if not set(self.monophonic_instruments).issubset(self.clarify_instruments):
            raise ValueError("Monophonic overrides must refer to requested guide instruments.")
        if (
            self.use_sam
            and not self.use_muscriptor
            and any(not self.is_mono(prompt) for prompt in self.clarify_instruments)
        ):
            raise ValueError("Enable MuScriptor for polyphonic guide instruments.")
        return self

    def is_mono(self, prompt: str) -> bool:
        return prompt in self.monophonic_instruments or bool(
            re.search(r"\b(lead|solo|bass|saxophone|sax|flute|trumpet|melody|vocal|voice)\b", prompt)
        )


class Artifact(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)
    name: str
    url: str
    bytes: int = Field(gt=0)
    sha256: str = Field(pattern=r"^[0-9a-f]{64}$")


class AudioStem(Artifact):
    source: Literal["track_a"] = "track_a"
    model: Literal["BS-RoFormer-SW", "BS-RoFormer-SW + htdemucs_ft", "vocal masks"]

    @field_validator("name")
    @classmethod
    def audio_only(cls, name: str) -> str:
        if name not in STEM_FILES:
            raise ValueError("Only allowlisted mask outputs can be published.")
        return name

    @model_validator(mode="after")
    def expected_model(self) -> Self:
        stem = self.name.removesuffix(".wav")
        if (stem in VOCAL) != (self.model == "vocal masks"):
            raise ValueError("Vocal refinements require a vocal mask model.")
        if self.model.endswith("htdemucs_ft") and stem not in ("bass", "drums"):
            raise ValueError("Only bass and drum masks can be ensembled.")
        return self


class MidiTrack(Artifact):
    source: Literal["track_a", "sam_guide", "merged"]
    instrument: str
    transcriber: Literal["basic_pitch", "muscriptor", "merge"]

    @model_validator(mode="after")
    def midi_only(self) -> Self:
        stem = self.name.removesuffix(".mid")
        if not self.name.endswith(".mid") or not (
            (self.source == "track_a" and stem in MASKS)
            or (self.source == "sam_guide" and re.fullmatch(r"guide_0[1-8]", stem))
            or (self.source == "merged" and stem == "merged")
        ):
            raise ValueError("Invalid MIDI provenance.")
        return self


class NullScore(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    rms: float = Field(ge=0)
    dbfs: float | None
    mean_square: float = Field(ge=0)
    other_dbfs: float | None


class Manifest(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    audio_stems: tuple[AudioStem, ...] = Field(frozen=True)

    @field_validator("audio_stems")
    @classmethod
    def complete_bank(cls, value):
        expected = {k + ".wav" for k in PRIMARY}
        supplied = {item.name for item in value}
        if len(value) != len(supplied) or supplied not in (expected, STEM_FILES):
            raise ValueError(
                "The mask bank must contain exactly the primary six stems and optional vocal layers."
            )
        return value

    null_test: NullScore
    duration: float
    lufs: float | None
    bpm: float
    midi_tracks: list[MidiTrack] = Field(default_factory=list)
    timings: dict[str, float] = Field(default_factory=dict)
    warnings: list[str] = Field(default_factory=list)


class Job(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(pattern=r"^[0-9a-f]{32}$")
    status: Literal["queued", "running", "completed", "failed", "cancelled"] = "queued"
    stage: str = "queued"
    error: str | None = None
    manifest: Manifest | None = None
