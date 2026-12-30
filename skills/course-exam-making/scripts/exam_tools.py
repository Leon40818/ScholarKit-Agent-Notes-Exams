"""ScholarKit course exam validator and standalone/course builder.

Validates Exam YAML files against the course's compiled ScholarKit concepts
and builds both a standalone zero-CDN offline exam HTML
(outputs/practice/<exam-id>.html) and refreshed full-course outputs.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
LECTURE_SCRIPTS = ROOT.parent / "lecture-notes-making" / "scripts"
if not (LECTURE_SCRIPTS / "course_tools.py").is_file():
    raise SystemExit("Missing sibling lecture-notes-making/scripts/course_tools.py")
sys.path.insert(0, str(LECTURE_SCRIPTS))
import course_tools  # noqa: E402


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--engine-root",
        default=None,
        help="Path to the ScholarKit engine repo (default: $SCHOLARKIT_ROOT, auto-detected repo root, or cwd)",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    p_check = sub.add_parser("check", help="Validate course and exam YAML schema, rubrics, and concept refs")
    p_check.add_argument("--course-dir", required=True, help="Course outputs directory containing course.yaml")
    p_check.add_argument("--exam-id", default=None, help="Optional exam id under outputs/exams/<id>.yaml")

    p_audit = sub.add_parser(
        "audit",
        help="Run 3-layer exam quality & anti-gaming audit (Layer 1 hard gates = exit 2; Layer 2 radar = exit 0 JSON)",
    )
    p_audit.add_argument("--course-dir", required=True, help="Course outputs directory containing course.yaml")
    p_audit.add_argument("--exam-id", default=None, help="Optional exam id under outputs/exams/<id>.yaml")
    p_audit.add_argument(
        "--require-v42-meta",
        action="store_true",
        help="Require difficultyScore (1-10) and assessmentType on every question",
    )

    p_build = sub.add_parser("build", help="Build standalone portable exam HTML and refresh full course outputs")
    p_build.add_argument("--course-dir", required=True, help="Course outputs directory")
    p_build.add_argument("--exam-id", required=True, help="Exam id to package into outputs/practice/<id>.html")
    p_build.add_argument("--out", default=None, help="Optional override path for standalone exam HTML")
    p_build.add_argument(
        "--exam-only",
        action="store_true",
        help="Build only the standalone portable exam HTML without rebuilding full course index.html and site/",
    )

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    try:
        engine_root = course_tools.resolve_engine_root(args.engine_root)
    except FileNotFoundError as exc:
        print(json.dumps({"status": "error", "reason": str(exc)}, ensure_ascii=False), file=sys.stderr)
        return 2

    course_dir = str(Path(args.course_dir).expanduser().resolve())

    if args.command == "check":
        cli_args = ["check", "--course-dir", course_dir]
        if args.exam_id:
            cli_args.extend(["--exam-id", args.exam_id])
        return course_tools.run_workspace_cli(engine_root, cli_args)

    if args.command == "audit":
        cli_args = ["audit", "--course-dir", course_dir, "--scope", "exams"]
        if args.exam_id:
            cli_args.extend(["--exam-id", args.exam_id])
        if args.require_v42_meta:
            cli_args.append("--require-v42-meta")
        return course_tools.run_workspace_cli(engine_root, cli_args)

    if args.command == "build":
        # 1. Build standalone zero-CDN portable exam HTML -> outputs/practice/<exam-id>.html
        exam_cli = [
            "build",
            "--course-dir",
            course_dir,
            "--target",
            f"exam:{args.exam_id}",
            "--skip-studio",
        ]
        if args.out:
            exam_cli.extend(["--out-portable", str(Path(args.out).expanduser().resolve())])
        code = course_tools.run_workspace_cli(engine_root, exam_cli)
        if code != 0 or args.exam_only:
            return code

        # 2. Refresh full course Studio site/ and portable index.html so the new exam is integrated
        return course_tools.run_workspace_cli(engine_root, ["build", "--course-dir", course_dir])

    return 2


if __name__ == "__main__":
    raise SystemExit(main())
