"""OCR-first routing and workspace layout tests (runs cross-platform with no OCR service or sibling skill required)."""
from __future__ import annotations

import argparse
import io
import json
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS_DIR = ROOT / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))
import prepare_lecture as pipeline  # noqa: E402


class _FakeReaderError(Exception):
    pass


def _make_fake_reader() -> SimpleNamespace:
    def _build_parser() -> argparse.ArgumentParser:
        parser = argparse.ArgumentParser()
        sub = parser.add_subparsers(dest="cmd", required=True)
        p_prep = sub.add_parser("prepare")
        p_prep.add_argument("input")
        p_prep.add_argument("--project", required=True)
        p_prep.add_argument("--output-dir", required=True)
        p_prep.add_argument("--base-url", default="http://127.0.0.1:1224")
        p_prep.add_argument("--task-timeout", default="1800")

        p_ext = sub.add_parser("extract")
        p_ext.add_argument("input")
        p_ext.add_argument("--project", required=True)
        p_ext.add_argument("--output-dir", required=True)
        return parser

    def _source_path(raw: str | Path) -> Path:
        return Path(raw).expanduser().resolve(strict=True)

    def _save_json(target: Path, payload: dict) -> None:
        target.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")

    return SimpleNamespace(
        DEFAULT_URL="http://127.0.0.1:1224",
        ReaderError=_FakeReaderError,
        source_path=_source_path,
        save_json=_save_json,
        parser=_build_parser,
        prepare=lambda _args: {},
        extract=lambda _args: {},
        render=lambda _args: {},
    )


class LecturePreparationTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmpdir = tempfile.TemporaryDirectory(prefix="sk-prepare-test-")
        self.workspace = Path(self._tmpdir.name).resolve()
        self.source = self.workspace / "input" / "Week 1.pdf"
        self.source.parent.mkdir()
        self.source.write_bytes(b"fake PDF; reader mocked")

    def tearDown(self) -> None:
        self._tmpdir.cleanup()

    def run_mocked(self, source: Path | None = None) -> dict:
        events: list[str] = []
        fake_reader = _make_fake_reader()

        def prepare(args):
            events.append("prepare")
            self.assertEqual(Path(args.output_dir).parent, self.workspace)
            return {
                "reading_file": str(Path(args.output_dir) / "Week 1.layered.pdf"),
                "product_dir": args.output_dir,
                "reused": True,
                "pages_count": 2,
            }

        def extract(args):
            events.append("extract")
            self.assertEqual(Path(args.input).parent, Path(args.output_dir))
            return {
                "text_file": str(Path(args.output_dir) / "pages.md"),
                "index_file": str(Path(args.output_dir) / "index.json"),
            }

        fake_reader.prepare = prepare
        fake_reader.extract = extract
        fake_reader.render = lambda _args: (_ for _ in ()).throw(AssertionError("Unexpected visual read"))

        with patch.object(pipeline, "reader", fake_reader):
            result = pipeline.prepare_lecture(source or self.source, self.workspace)
        self.assertEqual(events, ["prepare", "extract"])
        return result

    def test_ocr_then_text_in_one_root_folder_and_repeat(self) -> None:
        first = self.run_mocked()
        self.assertEqual(Path(first["product_dir"]), self.workspace / "Week 1.ocr")
        self.assertEqual(first["visual_status"], "not_checked")
        self.assertEqual(self.run_mocked()["product_dir"], first["product_dir"])

    def test_preparation_failure_never_extracts_or_renders(self) -> None:
        fake_reader = _make_fake_reader()
        extracted_calls: list[object] = []
        rendered_calls: list[object] = []

        def fail_prepare(_args):
            raise _FakeReaderError("OCR failed")

        fake_reader.prepare = fail_prepare
        fake_reader.extract = lambda args: extracted_calls.append(args)
        fake_reader.render = lambda args: rendered_calls.append(args)

        with patch.object(pipeline, "reader", fake_reader):
            with self.assertRaises(_FakeReaderError):
                pipeline.prepare_lecture(self.source, self.workspace)
        self.assertEqual(extracted_calls, [])
        self.assertEqual(rendered_calls, [])

    def test_same_named_different_sources_are_isolated(self) -> None:
        first = self.run_mocked()
        other = self.workspace / "other" / self.source.name
        other.parent.mkdir()
        other.write_bytes(b"another PDF")
        second = self.run_mocked(other)
        self.assertNotEqual(first["product_dir"], second["product_dir"])
        self.assertEqual(self.run_mocked(other)["product_dir"], second["product_dir"])

    def test_missing_sibling_reader_gives_helpful_error(self) -> None:
        with patch.object(pipeline, "reader", None):
            with self.assertRaises(pipeline.MissingReaderSkillError) as ctx:
                pipeline.prepare_lecture(self.source, self.workspace)
            self.assertIn("pdf-image-reader", str(ctx.exception))
            self.assertIn("optional OCR bridge", str(ctx.exception))

            buf = io.StringIO()
            with patch("sys.stdout", buf):
                code = pipeline.main([str(self.source), "--workspace", str(self.workspace)])
            self.assertEqual(code, 2)
            payload = json.loads(buf.getvalue())
            self.assertEqual(payload["status"], "error")
            self.assertIn("pdf-image-reader", payload["reason"])


if __name__ == "__main__":
    unittest.main()
