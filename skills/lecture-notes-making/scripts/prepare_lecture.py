"""Optional OCR bridge: prepare/reuse OCR, then extract text without auto-rendering pages.

Requires a sibling `pdf-image-reader` skill (`../pdf-image-reader/scripts/read_document.py`,
or a custom path via the `PDF_IMAGE_READER_DIR` environment variable).
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import sys
from types import ModuleType

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_OCR_URL = "http://127.0.0.1:1224"


class MissingReaderSkillError(RuntimeError):
    """Raised when the optional sibling pdf-image-reader skill is unavailable."""


def _find_reader_scripts() -> Path:
    env_dir = os.environ.get("PDF_IMAGE_READER_DIR")
    if env_dir:
        candidate = Path(env_dir).expanduser().resolve()
        return candidate / "scripts" if (candidate / "scripts").is_dir() else candidate
    return ROOT.parent / "pdf-image-reader" / "scripts"


def _load_optional_reader() -> ModuleType | None:
    scripts_dir = _find_reader_scripts()
    module_file = scripts_dir / "read_document.py"
    if not module_file.is_file():
        return None
    if str(scripts_dir) not in sys.path:
        sys.path.insert(0, str(scripts_dir))
    spec = importlib.util.spec_from_file_location("read_document", module_file)
    if spec is None or spec.loader is None:
        return None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


reader: ModuleType | None = _load_optional_reader()


def _require_reader() -> ModuleType:
    if reader is not None:
        return reader
    raise MissingReaderSkillError(
        "prepare_lecture.py is an optional OCR bridge that requires a sibling "
        "'pdf-image-reader' skill (expected ../pdf-image-reader/scripts/read_document.py). "
        "Install 'pdf-image-reader' alongside 'lecture-notes-making' (or set "
        "PDF_IMAGE_READER_DIR), or provide extracted text/Markdown directly and build "
        "with scripts/course_tools.py."
    )


def prepare_lecture(source, workspace, options=()):
    active_reader = _require_reader()
    source = active_reader.source_path(source)
    workspace = Path(workspace).resolve(strict=True)
    stem = source.name[:-12] if source.name.lower().endswith(".layered.pdf") else source.stem
    # Reuse a collected layered file's folder when called directly on that file.
    collected = next(
        (p for p in source.parents if p.parent == workspace and (p / "lecture-source.json").is_file()),
        None,
    )
    destination = collected or workspace / (stem + ".ocr")
    identity = destination / "lecture-source.json"
    original = str(source)
    if identity.exists():
        old = json.loads(identity.read_text(encoding="utf-8"))
        if collected:
            original = old["source"]
        elif old["source"] != original:
            suffix = hashlib.sha256(original.encode()).hexdigest()[:8]
            destination = workspace / (stem + "-" + suffix + ".ocr")
            identity = destination / "lecture-source.json"
    elif destination.exists():
        # An unowned folder is preserved; do not adopt another document's cache.
        suffix = hashlib.sha256(original.encode()).hexdigest()[:8]
        destination = workspace / (stem + "-" + suffix + ".ocr")
        identity = destination / "lecture-source.json"
    destination.mkdir(parents=True, exist_ok=True)
    if identity.exists():
        if json.loads(identity.read_text(encoding="utf-8"))["source"] != original:
            raise active_reader.ReaderError("Lecture folder belongs to another source")
    else:
        active_reader.save_json(identity, {"source": original})
    opts = active_reader.parser().parse_args(
        ["prepare", str(source), "--project", str(workspace), "--output-dir", str(destination), *options]
    )
    opts.password = ""
    prepared = active_reader.prepare(opts)
    extract_opts = active_reader.parser().parse_args(
        ["extract", prepared["reading_file"], "--project", str(workspace), "--output-dir", prepared["product_dir"]]
    )
    extract_opts.password = ""
    extracted = active_reader.extract(extract_opts)
    result = {
        "status": "text_ready",
        "source": original,
        "product_dir": prepared["product_dir"],
        "reading_file": prepared["reading_file"],
        "reused": prepared["reused"],
        "pages_count": prepared["pages_count"],
        "text_file": extracted["text_file"],
        "index_file": extracted["index_file"],
        "visual_status": "not_checked",
        "next": "Read indexed page text; render only specific pages requiring verification",
    }
    active_reader.save_json(destination / "lecture-reading.json", result)
    return result


def main(argv: list[str] | None = None) -> int:
    default_url = getattr(reader, "DEFAULT_URL", DEFAULT_OCR_URL)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input")
    parser.add_argument("--workspace", type=Path, default=Path.cwd())
    parser.add_argument("--base-url", default=default_url)
    parser.add_argument("--task-timeout", type=float, default=1800)
    args = parser.parse_args(argv)
    reader_error = getattr(reader, "ReaderError", None)
    handled_errors: tuple[type[BaseException], ...] = (
        (MissingReaderSkillError, reader_error, OSError, ValueError)
        if isinstance(reader_error, type) and issubclass(reader_error, BaseException)
        else (MissingReaderSkillError, OSError, ValueError)
    )
    try:
        result = prepare_lecture(
            args.input,
            args.workspace,
            ["--base-url", args.base_url, "--task-timeout", str(args.task_timeout)],
        )
        print(json.dumps(result, ensure_ascii=False))
        return 0
    except handled_errors as error:
        print(json.dumps({"status": "error", "reason": str(error)}, ensure_ascii=False))
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
