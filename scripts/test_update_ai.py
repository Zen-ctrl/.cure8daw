"""Offline checks for the updater. No GitHub token, network access or installer needed."""
import importlib.util
import io
import json
from pathlib import Path
import tarfile
import unittest
from unittest.mock import patch
import zipfile


module = importlib.util.spec_from_file_location("update_ai", Path(__file__).with_name("update_ai.py"))
ai = importlib.util.module_from_spec(module)
module.loader.exec_module(ai)


class PinChecks(unittest.TestCase):
    def setUp(self):
        self.pins = json.loads(ai.PINS.read_bytes())
        self.native = json.loads(ai.NATIVE.read_bytes())
        self.small = self.pins["models"]["small"]

    def test_actual_manifest(self):
        ai.validate(self.pins, self.native)
        self.assertEqual(len(self.pins["models"]["large"]["files"]), 2)
        self.assertNotIn("main/", self.small["files"][0]["url"])
        self.pins["engines"]["darwin_x64"]["tag"] = "b13333"
        with self.assertRaises(ValueError):
            ai.validate(self.pins, self.native)

    def test_official_lineage_license_size_and_lfs(self):
        file = self.small["files"][0]
        card = {"base_model": ai.MODELS["small"][1], "license": "apache-2.0"}
        sibling = dict(rfilename=file["name"], size=file["bytes"],
                       lfs=dict(size=file["bytes"], sha256=file["sha256"]))
        data = dict(id=self.small["repo"], cardData=card, sha=self.small["revision"], siblings=[sibling])
        self.assertEqual(ai.model_pin("small", data), self.small)
        for change in (dict(id="untrusted/model"), dict(sha="main"), dict(gated=True),
                       dict(cardData=dict(card, license="other")), dict(cardData=dict(card, base_model="other")),
                       dict(siblings=[]), dict(siblings=[sibling, sibling]),
                       dict(siblings=[dict(sibling, size=9)]), dict(siblings=[dict(sibling, lfs={**sibling["lfs"], "sha256":"z"*64})])):
            with self.assertRaises(ValueError):
                ai.model_pin("small", dict(data, **change))

    def test_complete_stream_is_hashed(self):
        good = b"GGUF\x03\0\0\0abc"
        item = dict(url="https://huggingface.co/synthetic", bytes=len(good), sha256=ai.digest(good))
        with patch.object(ai, "stream", return_value=io.BytesIO(good)):
            ai.verify_model(item)
        for bad in [good[:-1], good + b"x", good[:-1] + b"x", b"html"]:
            with patch.object(ai, "stream", return_value=io.BytesIO(bad)), self.assertRaises(ValueError):
                ai.verify_model(item)

    def test_new_family_is_only_an_official_review_candidate(self):
        item = dict(id="Qwen/Qwen4-0.8B-GGUF", cardData={"license": "apache-2.0"}, sha="a"*40)
        candidates = [item, item, dict(item, id="Qwen/Qwen5-35B-A3B"), dict(item, gated=True),
                      dict(item, id="other/Qwen4-0.8B"), dict(item, id="Qwen/Qwen6-0.8B"),
                      dict(item, id="Qwen/Qwen5-75B"), dict(item, id="Qwen/Qwen4-0.8B-VL"),
                      dict(item, id="Qwen/Qwen5-0.8B", cardData={"license": "other"})]
        self.assertEqual([row["review"] for row in ai.watch_models(candidates)], ["small", "optional"])

    def test_select_supported_cpu_train_and_reject_bad_release(self):
        def release(tag):
            return dict(tag_name=tag, published_at="2026-12-18", prerelease=True,
                        assets=[dict(name=ai.archive_name(tag, p), browser_download_url=ai.BIN + tag + "/" +
                                     ai.archive_name(tag, p), size=20_000_000, state="uploaded",
                                     digest="sha256:" + "1"*64) for p in ai.ARCHIVES])
        valid = release("b13434")
        rows = [release("v1.3.0"), release("b15000"), dict(release("b13438"), draft=True),
                dict(release("b13439"), assets=[]), valid]
        self.assertIs(ai.newest(rows, "b13433"), valid)
        self.assertIsNone(ai.newest(rows, "b13434"))
        self.assertEqual(ai.archive_pin(valid, "linux_x64")["sha256"], "1"*64)
        valid["assets"][0]["digest"] = None
        with self.assertRaises(ValueError):
            ai.archive_pin(valid, "win32_x64")

    def test_windows_archive_never_imports_extra_tools_or_changed_notice(self):
        output = io.BytesIO()
        with zipfile.ZipFile(output, "w") as archive:
            archive.writestr("llama-server.exe", b"test")
            archive.writestr("LICENSE-LLVM-OpenMP", b"notice")
            archive.writestr("other.exe", b"skip")
        z = output.getvalue()
        spec = dict(bytes=len(z), sha256=ai.digest(z))
        files = {"llama-server.exe": [], "LICENSE-LLVM-OpenMP": [6, ai.digest(b"notice")]}
        checked = ai.engine_members(z, spec, "win32_x64", files)
        self.assertEqual(set(checked), set(files))
        self.assertEqual(checked["llama-server.exe"], [4, ai.digest(b"test")])
        with self.assertRaises(ValueError):
            ai.engine_members(z, dict(spec, sha256="a"*64), "win32_x64", files)
        files["LICENSE-LLVM-OpenMP"] = []
        with self.assertRaises(ValueError):
            ai.engine_members(z, spec, "win32_x64", files)

    def test_archive_path_abi_and_link_checks(self):
        for path, kind in [("llama-b13433/llama-server", tarfile.SYMTYPE),
                           ("../llama-server", tarfile.REGTYPE), ("llama-b13433/different", tarfile.REGTYPE)]:
            output = io.BytesIO()
            with tarfile.open(fileobj=output, mode="w:gz") as archive:
                info = tarfile.TarInfo(path)
                info.type = kind
                archive.addfile(info)
            data = output.getvalue()
            spec = dict(bytes=len(data), sha256=ai.digest(data), tag="b13433")
            with self.assertRaises(ValueError):
                ai.engine_members(data, spec, "linux_x64", {"llama-server": []})

    def test_private_sources_and_http_redirects_rejected(self):
        for url in ["file:///tmp/asset", "http://huggingface.co/foo", "https://untrustedhf.co/data",
                    "https://github.com.evil.example/", "https://user@github.com", "https://127.0.0.1/"]:
            self.assertFalse(ai.trusted(url))
        self.assertTrue(ai.trusted("https://release-assets.githubusercontent.com/path"))


if __name__ == "__main__":
    unittest.main()
