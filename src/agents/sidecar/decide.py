"""Line-delimited, process-local DAW review. No desktop or network control."""

from __future__ import annotations

import asyncio
from contextlib import redirect_stdout
import json
import os
from pathlib import Path
import sys
from time import perf_counter

sys.path.insert(0, str(Path(__file__).resolve().parent))
from freefall.decide.base import addressed_to_agent, risk
from freefall.decide.local import LocalDecider

os.environ.update(HF_HUB_OFFLINE='1', TRANSFORMERS_OFFLINE='1', USE_TF='0',
                  HF_HUB_DISABLE_TELEMETRY='1', TOKENIZERS_PARALLELISM='false')

QUESTIONS = {'review': {
    'type': 'choice',
    'instructions': 'Does this music edit require human review?',
    'criteria': {
        'A': 'Clear routine request to play music, create notes or adjust an instrument',
        'B': 'Ambiguous or destructive edit like deleting, replacing or overwriting existing data',
    },
}}
LOCAL = LocalDecider()
model = None


def classify(model_dir: str, text: str) -> dict:
    global model
    if model is None:
        import torch
        import laya
        torch.set_num_threads(min(4, max(1, (os.cpu_count() or 2) // 3)))
        model = laya.load(model_dir, device='cpu')
    answer = model.predict({'document': text}, QUESTIONS)['answers']['review']
    # Older SDKs report choice probabilities. Respect any explicit review or
    # abstention flags as well. Never infer an authorization from a score.
    return {
        'choice': answer.get('choice'),
        'routine': answer['probabilities']['A'],
        'abstain': bool(answer.get('abstain') or answer.get('route', 'auto') != 'auto'
                        or len(answer.get('prediction_set') or []) > 1),
    }


async def decide(req: dict, model_dir: str) -> dict:
    started = perf_counter()
    prompt = str(req.get('intent', ''))[:1200]
    steps = [str(label)[:200] for label in req.get('steps', [])[:64]]
    text = '\n'.join([prompt, *steps]).strip()
    if not text or req['mode'] not in ('freefall', 'laya'):
        raise ValueError('Invalid request')
    addressed, hazard = await LOCAL.decide([addressed_to_agent(), risk()], text=text)
    if req.get('voice'):
        addressed, = await LOCAL.decide([addressed_to_agent()], text=prompt)
    response = {'addressed': addressed.probability, 'risk': hazard.score}
    if req['mode'] == 'laya':
        response.update(classify(model_dir, text))
    response['elapsed'] = round((perf_counter() - started) * 1000)
    return response


async def main() -> None:
    for line in sys.stdin:
        ident = None
        try:
            req = json.loads(line)
            ident = req['id']
            with redirect_stdout(sys.stderr):
                result = await decide(req, sys.argv[1])
            reply = json.dumps({'id': ident, **result}, allow_nan=False)
        except Exception as exc:
            reply = json.dumps({'id': ident, 'error': type(exc).__name__})
        print(reply, flush=True)


if __name__ == '__main__':
    asyncio.run(main())
