"""Audio-to-MIDI workers. No waveform output, playback or synthesizer dependencies."""

from pathlib import Path

from .integrity import verified


def basic_pitch(source: Path, destination: Path) -> None:
    """Use the bundled ICASSP ONNX graph, regardless of other installed backends."""
    from basic_pitch import FilenameSuffix, build_icassp_2022_model_path
    from basic_pitch.inference import predict

    _, midi, _ = predict(
        str(source),
        model_or_model_path=verified(build_icassp_2022_model_path(FilenameSuffix.onnx)),
        # The ONNX transcriber still emits bends on single notes. Basic Pitch's
        # multi-bend mode creates one MIDI channel per pitch, causing channel
        # reuse and stray bends in long lead melodies.
        multiple_pitch_bends=False,
    )
    for instrument in midi.instruments:
        instrument.program = 0  # parent maps bass, vocal and guitar by source
    midi.write(str(destination))


def muscriptor(source: Path, destination: Path, size: str = "medium") -> None:
    """Preserve seconds and silence. The parent aligns all stems to one tempo."""
    from muscriptor.transcription_model import TranscriptionModel

    if size not in {"small", "medium", "large"}:
        raise ValueError("Invalid MuScriptor variant")
    model = TranscriptionModel.load_model(weights_path=size)
    midi, _ = model.transcribe_and_postprocess(audio=source, detect_tempo=False)
    destination.write_bytes(midi)
