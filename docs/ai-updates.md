# Reviewing local AI updates

**Review AI updates** runs on Tuesdays at 06:23 UTC. To run it sooner, use **Actions → Review AI updates → Run workflow** on the default branch. A successful run with changes publishes a candidate on `maintenance/ai-pins`. Find the live branch comparison and the exact verified diff in the run summary. A maintainer decides whether to open a pull request. The check leaves installed copies, custom models and projects alone.

## Enable the workflow

1. Put the workflow on the default branch and allow GitHub Actions and the pinned checkout action. Keep automated PR creation and approval disabled. No Hugging Face token is required.
2. The verification job has read access. It sends three checked JSON documents to an isolated publishing job with `contents: write`. The publisher uses GitHub's temporary token only in its single REST API step. It never checks out the review branch or executes downloaded assets. The workflow cannot approve PRs and has no step to open one, merge into the default branch or publish a release.
3. Reserve `maintenance/ai-pins` for generated proposals and keep required human reviews on the default branch. Make manual edits on a separate branch. If policy blocks candidate branch updates, run the commands below in a clean checkout and submit a change manually.

## Reviewing a run

Use the **Exact verified diff** link to inspect the three files as they were checked. The **Review the candidate branch** link follows later updates. Check that the head still matches the reviewed commit before opening or merging a PR. A new run can refresh an open PR that uses the same branch.

The publisher reuses identical proposals. When the default branch advances, it rebuilds the candidate from the latest validated default tree while preserving prior branch history. A superseded proposal can return to an empty diff. Updates use [fast-forward reference checks](https://docs.github.com/en/rest/git/refs#update-a-reference) and never delete the branch. A moving default, unexpected commits or a conflicting write can stop publication. Inspect any human edits and preserve them separately before retrying. If a run fails, its predecessor's comparison may still exist. Always use a successful run's summary.

## Reproduce a check

Use Python 3.9+ and Node.js 22.12+ from the repository root. The first three commands are offline. The last two contact upstream services. Use `python3` in place of `python` where needed.

```sh
python -I -B scripts/update_ai.py
python -I -B scripts/test_update_ai.py -v
node --test tests/model-pins.test.js
python -I -B scripts/update_ai.py --discover
python -I -B scripts/update_ai.py --write
```

`--discover` reports proposed changes. `--write` runs the same checks and refreshes only `src/ai-assets.json`, `src/native-files.json` and `docs/qwen-watch.json`. Changed weights are streamed through SHA-256. A change to both large shards can use about 28 GB of network transfer. The updater never executes a download.

## What qualifies

- Full bundles [Qwen3 0.6B Q8_0](https://huggingface.co/Qwen/Qwen3-0.6B-GGUF) at 600–700 MB. Lite can download it on request. The optional [Unsloth Qwen4 35B A3B quantization](https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF) has two UD-Q2_K_XL shards at 15–17 GB and 11–12 GB. A change must match the approved repository, base model, public access, Apache-2.0 card and license text digest, file names, sizes and LFS digests. Each changed file must have a GGUF v3 header and hash to the published digest. Card edits alone do not change a shipping pin.
- [Qwen's catalog](https://huggingface.co/Qwen) is also scanned for newer public Apache-2.0 families using the 100 most recently modified results for each of two searches, Qwen and GGUF. The watch file lists eligible text model names through Qwen 5.x, above 3.0 for models up to 1B parameters and above 4.0 for models over 1B through 35B. It is a shortlist for human review only. It can include unquantized models. Switching model families requires separate changes to the policy, UI labels, installer, licensing and tests.
- [llama.cpp builds](https://github.com/ggml-org/llama.cpp/releases) use the highest eligible published CPU build among the latest 20 releases, including the upstream prerelease build train. The accepted range is b13433 through b14999, with no downgrades. Windows x64, Linux x64 and macOS arm64 must all have exact CPU archive names, sizes of 8–64 MB and verified GitHub SHA-256 digests. Only the previously approved regular files are rehashed in memory. The source commit for Intel Mac follows the same tag. Changed required filenames, the MIT notice or the Windows OpenMP notice need manual review.

## Before merging

Review the upstream source, changelog, licenses, exact hashes and the diff of all three files. A matching digest checks the download against its publisher's metadata. It cannot establish publisher trust or prove binary compatibility. If a check fails, keep the current pins and investigate before revising any limits.

Run the trusted desktop test suite and verify Full and Lite on each target platform before shipping. Check first launch, model install, cancellation and removal, local tool calls, playback under load and a round trip through a disposable project. Compare memory, response time and edit quality with the previous build. Check the PR's actual CI status and run missing release checks explicitly. Revert a bad pin change and rebuild to roll back.

## Other dependencies

[Dependabot](https://docs.github.com/en/code-security/dependabot/working-with-dependabot/dependabot-options-reference) checks the root npm project, GitHub Actions and the main Python pipeline requirements weekly. Review action commit pins and lockfile changes. Major npm and Python version bumps and version updates to NumPy require coordinated manual review. Keep the interpreter-specific sidecar and custom worker requirement lists in sync with their checksum files and platform tests when changing them separately.
