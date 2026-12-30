"""ScholarKit course note initializer, validator, and dual-mode builder.

Wraps the ScholarKit workspace compiler CLI (resolved via --engine-root,
SCHOLARKIT_ROOT, auto-detected monorepo root, or current working directory)
so any university course workspace can check and build interactive Studio sites
and zero-CDN portable single-file HTML handbooks without duplicating node_modules.
"""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

CLI_REL_PATH = Path("packages") / "compiler" / "workspace-cli.ts"


def _is_engine_root(candidate: Path) -> bool:
    return (candidate / CLI_REL_PATH).is_file()


def resolve_engine_root(override: str | None = None) -> Path:
    if override:
        root = Path(override).expanduser().resolve()
        if _is_engine_root(root):
            return root
        raise FileNotFoundError(
            f"ScholarKit engine not found at --engine-root {root} "
            f"(missing {root / CLI_REL_PATH}). Pass a valid --engine-root or set SCHOLARKIT_ROOT."
        )

    env_root = os.environ.get("SCHOLARKIT_ROOT")
    if env_root:
        root = Path(env_root).expanduser().resolve()
        if _is_engine_root(root):
            return root
        raise FileNotFoundError(
            f"ScholarKit engine not found at SCHOLARKIT_ROOT={root} "
            f"(missing {root / CLI_REL_PATH}). Update SCHOLARKIT_ROOT or pass --engine-root."
        )

    script_path = Path(__file__).resolve()
    if len(script_path.parents) > 3:
        monorepo_root = script_path.parents[3]
        if _is_engine_root(monorepo_root):
            return monorepo_root

    cwd_root = Path.cwd().resolve()
    if _is_engine_root(cwd_root):
        return cwd_root

    raise FileNotFoundError(
        "ScholarKit engine not found (missing packages/compiler/workspace-cli.ts). "
        "Pass --engine-root <path>, set the SCHOLARKIT_ROOT environment variable, "
        "or run from inside a ScholarKit repository."
    )


def resolve_tsx_command(engine_root: Path) -> list[str]:
    win_tsx = engine_root / "node_modules" / ".bin" / "tsx.cmd"
    posix_tsx = engine_root / "node_modules" / ".bin" / "tsx"
    if os.name == "nt" and win_tsx.is_file():
        return [str(win_tsx)]
    if posix_tsx.is_file():
        return [str(posix_tsx)]
    pnpm = shutil.which("pnpm") or shutil.which("pnpm.cmd")
    if pnpm:
        return [pnpm, "exec", "tsx"]
    raise FileNotFoundError(
        f"Missing tsx runner in {engine_root / 'node_modules'}. Run 'pnpm install' inside {engine_root}."
    )


def run_workspace_cli(engine_root: Path, cli_args: list[str]) -> int:
    runner = resolve_tsx_command(engine_root)
    cli_script = engine_root / CLI_REL_PATH
    cmd = [*runner, str(cli_script), *cli_args]
    proc = subprocess.run(cmd, cwd=str(engine_root), check=False)
    return proc.returncode


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--engine-root",
        default=None,
        help="Path to the ScholarKit engine repo (default: $SCHOLARKIT_ROOT, auto-detected repo root, or cwd)",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    p_init = sub.add_parser("init", help="Initialize an outputs/ ScholarKit course directory")
    p_init.add_argument("--course-dir", required=True, help="Target course directory (e.g. ./outputs)")
    p_init.add_argument("--id", required=True, help="Lowercase course slug (e.g. database-systems)")
    p_init.add_argument("--title-en", required=True, help="English course title")
    p_init.add_argument("--title-zh", required=True, help="Chinese course title")
    p_init.add_argument("--code", default=None, help="Optional course code (e.g. COMP3021)")
    p_init.add_argument("--semester", default=None, help="Optional semester label (e.g. 2026 Fall)")

    p_check = sub.add_parser("check", help="Validate course.yaml, modules/*.md, and exams/*.yaml")
    p_check.add_argument("--course-dir", required=True, help="Course outputs directory")

    p_audit = sub.add_parser(
        "audit",
        help="Run 3-layer pedagogical & structural audit (Layer 1 hard gates = exit 2; Layer 2 radar = exit 0 JSON)",
    )
    p_audit.add_argument("--course-dir", required=True, help="Course outputs directory")
    p_audit.add_argument(
        "--scope",
        choices=("all", "notes", "exams"),
        default="notes",
        help="Audit scope (default: notes)",
    )
    p_audit.add_argument("--exam-id", default=None, help="Optional exam id filter when auditing exams")
    p_audit.add_argument(
        "--require-v42-meta",
        action="store_true",
        help="Require difficultyScore (1-10) and assessmentType on all audited exam questions",
    )

    p_build = sub.add_parser("build", help="Compile course into Studio site/ and portable index.html")
    p_build.add_argument("--course-dir", required=True, help="Course outputs directory")
    p_build.add_argument("--target", default=None, help="Optional portable slice: module:<id> or exam:<id>")
    p_build.add_argument("--out-studio", default=None, help="Override Studio output directory")
    p_build.add_argument("--out-portable", default=None, help="Override portable single-file HTML path")
    p_build.add_argument("--skip-studio", action="store_true", help="Skip multi-file Studio build")
    p_build.add_argument("--skip-portable", action="store_true", help="Skip portable single-file HTML build")

    p_port = sub.add_parser("portable", help="Build a standalone zero-CDN portable HTML slice")
    p_port.add_argument("--course-dir", required=True, help="Course outputs directory")
    p_port.add_argument("--target", default=None, help="Target slice: module:<id>, exam:<id>, or omit for full course")
    p_port.add_argument("--out", default=None, help="Optional output HTML path")

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    try:
        engine_root = resolve_engine_root(args.engine_root)
    except FileNotFoundError as exc:
        print(json.dumps({"status": "error", "reason": str(exc)}, ensure_ascii=False), file=sys.stderr)
        return 2

    course_dir = str(Path(args.course_dir).expanduser().resolve())

    if args.command == "init":
        cli_args = [
            "init",
            "--course-dir",
            course_dir,
            "--id",
            args.id,
            "--title-en",
            args.title_en,
            "--title-zh",
            args.title_zh,
        ]
        if args.code:
            cli_args.extend(["--code", args.code])
        if args.semester:
            cli_args.extend(["--semester", args.semester])
        return run_workspace_cli(engine_root, cli_args)

    if args.command == "check":
        return run_workspace_cli(engine_root, ["check", "--course-dir", course_dir])

    if args.command == "audit":
        cli_args = ["audit", "--course-dir", course_dir, "--scope", args.scope]
        if args.exam_id:
            cli_args.extend(["--exam-id", args.exam_id])
        if args.require_v42_meta:
            cli_args.append("--require-v42-meta")
        return run_workspace_cli(engine_root, cli_args)

    if args.command == "build":
        cli_args = ["build", "--course-dir", course_dir]
        if args.target:
            cli_args.extend(["--target", args.target])
        if args.out_studio:
            cli_args.extend(["--out-studio", str(Path(args.out_studio).expanduser().resolve())])
        if args.out_portable:
            cli_args.extend(["--out-portable", str(Path(args.out_portable).expanduser().resolve())])
        if args.skip_studio:
            cli_args.append("--skip-studio")
        if args.skip_portable:
            cli_args.append("--skip-portable")
        return run_workspace_cli(engine_root, cli_args)

    if args.command == "portable":
        cli_args = ["build", "--course-dir", course_dir, "--skip-studio"]
        if args.target:
            cli_args.extend(["--target", args.target])
        if args.out:
            cli_args.extend(["--out-portable", str(Path(args.out).expanduser().resolve())])
        return run_workspace_cli(engine_root, cli_args)

    return 2


if __name__ == "__main__":
    raise SystemExit(main())
