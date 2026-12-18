# syntax=docker/dockerfile:1
# Build context is the pipeline directory. No user audio, weights or tokens.
FROM python:3.11-slim-bookworm AS core
ARG TORCH_BACKEND=cpu
ENV PIP_DISABLE_PIP_VERSION_CHECK=1 PIP_NO_CACHE_DIR=1 PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 PYTHONNOUSERSITE=1 OMP_NUM_THREADS=4 OPENBLAS_NUM_THREADS=1 \
    AUDIO_SEPARATOR_MODEL_DIR=/cache/masks TORCH_HOME=/cache/torch HF_HOME=/cache/hf \
    NUMBA_CACHE_DIR=/cache/numba CURE8_PIPELINE_ROOT=/jobs CURE8_PIPELINE_PORT=38927 \
    CURE8_SEPARATOR_PYTHON=/opt/separator/bin/python CURE8_DEMUCS_PYTHON=/opt/demucs/bin/python \
    CURE8_BASIC_PITCH_PYTHON=/opt/pitch/bin/python
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential git ca-certificates ffmpeg libsndfile1 libsamplerate0 libgomp1 libgl1 libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /srv
COPY requirements.txt /opt/spec/server.txt
COPY workers/*.txt /opt/spec/
RUN python -m venv /opt/server && /opt/server/bin/pip install -r /opt/spec/server.txt
# A shared Torch installation provides one CUDA ABI. Each ML interpreter overlays
# its own dependency tree. The HTTP server and Basic Pitch do not see Torch.
RUN case "$TORCH_BACKEND" in cpu|cu128) ;; *) exit 2 ;; esac \
    && python -m pip install --index-url "https://download.pytorch.org/whl/$TORCH_BACKEND" \
       -r /opt/spec/base.txt
RUN python -m venv --system-site-packages /opt/separator \
    && if [ "$TORCH_BACKEND" = cpu ]; then ort=onnxruntime; else ort=onnxruntime-gpu; fi \
    && /opt/separator/bin/pip install -c /opt/spec/base.txt -r /opt/spec/separator.txt "$ort==1.23.2" \
    && /opt/separator/bin/python -c 'from audio_separator.separator import Separator'
# Use the official repository with separate_tensor. Its legacy TorchAudio cap
# predates the tensor-only path on 2.8, so explicitly supply the dependencies.
RUN python -m venv --system-site-packages /opt/demucs \
    && /opt/demucs/bin/pip install -c /opt/spec/base.txt -r /opt/spec/demucs.txt \
    && /opt/demucs/bin/pip install --no-deps \
       git+https://github.com/facebookresearch/demucs.git@e976d93ecc3865e5757426930257e200846a520a \
    && /opt/demucs/bin/python -c 'from demucs.api import Separator'
RUN python -m venv /opt/pitch && /opt/pitch/bin/pip install -r /opt/spec/basic-pitch.txt \
    && /opt/pitch/bin/pip install --no-deps basic-pitch==0.4.0 \
    && /opt/pitch/bin/python -c 'from basic_pitch.inference import predict'
RUN useradd -m -u 10001 studio && mkdir /jobs /cache \
    && chown studio:studio /jobs /cache
EXPOSE 38927
CMD ["/opt/server/bin/python", "-m", "pipeline.server", "--host", "0.0.0.0"]

# Optional, separate build target. Never pass credentials during build.
FROM core AS research
ARG TORCH_BACKEND
RUN test "$TORCH_BACKEND" = cu128
RUN python -m venv --system-site-packages /opt/muscriptor \
    && /opt/muscriptor/bin/pip install -c /opt/spec/base.txt muscriptor==0.4.0 \
    && /opt/muscriptor/bin/python -c 'from muscriptor.transcription_model import TranscriptionModel'
RUN python -m venv --system-site-packages /opt/sam \
    && /opt/sam/bin/pip install -c /opt/spec/base.txt -r /opt/spec/research.txt \
    && /opt/sam/bin/pip install --no-deps \
       git+https://github.com/facebookresearch/sam-audio.git@bb4c6999d2677c7402360e426afc01ddfad6dce0 \
    && /opt/sam/bin/python -c 'from sam_audio import SAMAudio, SAMAudioProcessor'
ENV CURE8_SAM_PYTHON=/opt/sam/bin/python CURE8_MUSCRIPTOR_PYTHON=/opt/muscriptor/bin/python
COPY . /srv/pipeline/
ENV HOME=/home/studio
USER studio

FROM core AS studio
COPY . /srv/pipeline/
ENV HOME=/home/studio
USER studio
