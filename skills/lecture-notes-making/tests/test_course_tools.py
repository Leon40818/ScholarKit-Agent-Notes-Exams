"""End-to-end and engine-discovery tests for ScholarKit lecture-notes-making course_tools.py."""
from __future__ import annotations

import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

SKILL_ROOT = Path(__file__).resolve().parents[1]
SCRIPTS_DIR = SKILL_ROOT / "scripts"
COURSE_TOOLS = SCRIPTS_DIR / "course_tools.py"
WEEK_TEMPLATE = SKILL_ROOT / "templates" / "week.md"
REPO_ROOT = SKILL_ROOT.parents[1]

if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))
import course_tools  # noqa: E402


class TestScholarKitCourseTools(unittest.TestCase):
    def test_resolve_engine_root_precedence_and_error(self) -> None:
        # 1. Auto-discovers monorepo root when no override or env var is set
        clean_env = {k: v for k, v in os.environ.items() if k != "SCHOLARKIT_ROOT"}
        with patch.dict(os.environ, clean_env, clear=True):
            self.assertEqual(course_tools.resolve_engine_root(), REPO_ROOT.resolve())

        # 2. Explicit --engine-root override takes precedence
        self.assertEqual(course_tools.resolve_engine_root(str(REPO_ROOT)), REPO_ROOT.resolve())

        # 3. SCHOLARKIT_ROOT env var is honored
        with patch.dict(os.environ, {"SCHOLARKIT_ROOT": str(REPO_ROOT)}, clear=False):
            self.assertEqual(course_tools.resolve_engine_root(), REPO_ROOT.resolve())

        # 4. Invalid override raises a helpful FileNotFoundError
        with tempfile.TemporaryDirectory(prefix="sk-invalid-root-") as empty_dir:
            with self.assertRaises(FileNotFoundError) as ctx:
                course_tools.resolve_engine_root(empty_dir)
            self.assertIn("SCHOLARKIT_ROOT", str(ctx.exception))

    def test_init_check_build_and_portable_module(self) -> None:
        clean_env = {k: v for k, v in os.environ.items() if k != "SCHOLARKIT_ROOT"}
        with tempfile.TemporaryDirectory(prefix="sk-lecture-test-") as tmp:
            outputs = Path(tmp) / "outputs"

            # 1. init (zero --engine-root flag: verifies portable monorepo auto-discovery)
            p_init = subprocess.run(
                [
                    sys.executable,
                    "-B",
                    "-X",
                    "utf8",
                    str(COURSE_TOOLS),
                    "init",
                    "--course-dir",
                    str(outputs),
                    "--id",
                    "sample-course",
                    "--title-en",
                    "Sample Course",
                    "--title-zh",
                    "示例课程",
                    "--code",
                    "CS101",
                ],
                capture_output=True,
                text=True,
                encoding="utf-8",
                env=clean_env,
                check=False,
            )
            self.assertEqual(p_init.returncode, 0, p_init.stderr or p_init.stdout)
            self.assertTrue((outputs / "course.yaml").is_file())

            # Copy template module
            mod_path = outputs / "modules" / "01-topic.md"
            mod_path.write_text(WEEK_TEMPLATE.read_text(encoding="utf-8"), encoding="utf-8")

            # 2. check
            p_check = subprocess.run(
                [
                    sys.executable,
                    "-B",
                    "-X",
                    "utf8",
                    str(COURSE_TOOLS),
                    "check",
                    "--course-dir",
                    str(outputs),
                ],
                capture_output=True,
                text=True,
                encoding="utf-8",
                env=clean_env,
                check=False,
            )
            self.assertEqual(p_check.returncode, 0, p_check.stderr or p_check.stdout)
            check_data = json.loads(p_check.stdout)
            self.assertEqual(check_data["status"], "ok")
            self.assertEqual(check_data["modules"], 1)
            self.assertEqual(check_data["concepts"], 1)

            # 3. build (Studio + Portable full course)
            p_build = subprocess.run(
                [
                    sys.executable,
                    "-B",
                    "-X",
                    "utf8",
                    str(COURSE_TOOLS),
                    "build",
                    "--course-dir",
                    str(outputs),
                ],
                capture_output=True,
                text=True,
                encoding="utf-8",
                env=clean_env,
                check=False,
            )
            self.assertEqual(p_build.returncode, 0, p_build.stderr or p_build.stdout)
            build_data = json.loads(p_build.stdout)
            self.assertEqual(build_data["status"], "ok")
            self.assertTrue((outputs / "index.html").is_file())
            self.assertTrue((outputs / "site" / "index.html").is_file())

            portable_html = (outputs / "index.html").read_text(encoding="utf-8")
            self.assertNotIn("fonts.googleapis.com", portable_html)
            self.assertNotIn("::提示词", portable_html)
            self.assertIn('"type":"bilingual"', portable_html)
            self.assertIn('"splitRows":', portable_html)

            # 4. portable single-module slice
            p_slice = subprocess.run(
                [
                    sys.executable,
                    "-B",
                    "-X",
                    "utf8",
                    str(COURSE_TOOLS),
                    "portable",
                    "--course-dir",
                    str(outputs),
                    "--target",
                    "module:mod-01-topic",
                ],
                capture_output=True,
                text=True,
                encoding="utf-8",
                env=clean_env,
                check=False,
            )
            self.assertEqual(p_slice.returncode, 0, p_slice.stderr or p_slice.stdout)
            self.assertTrue((outputs / "portable" / "mod-01-topic.html").is_file())

    def test_audit_layer1_hard_gates_and_layer2_radar(self) -> None:
        with tempfile.TemporaryDirectory(prefix="sk-lecture-audit-") as tmp:
            outputs = Path(tmp) / "outputs"
            subprocess.run(
                [
                    sys.executable,
                    "-B",
                    "-X",
                    "utf8",
                    str(COURSE_TOOLS),
                    "init",
                    "--course-dir",
                    str(outputs),
                    "--id",
                    "audit-course",
                    "--title-en",
                    "Audit Course",
                    "--title-zh",
                    "审计测试课",
                ],
                capture_output=True,
                text=True,
                encoding="utf-8",
                check=True,
            )

            # 1. Clean template passes audit with exit 0 and 0 hard errors
            mod_path = outputs / "modules" / "01-topic.md"
            mod_path.write_text(WEEK_TEMPLATE.read_text(encoding="utf-8"), encoding="utf-8")
            p_ok = subprocess.run(
                [
                    sys.executable,
                    "-B",
                    "-X",
                    "utf8",
                    str(COURSE_TOOLS),
                    "audit",
                    "--course-dir",
                    str(outputs),
                    "--scope",
                    "notes",
                ],
                capture_output=True,
                text=True,
                encoding="utf-8",
                check=False,
            )
            self.assertEqual(p_ok.returncode, 0, p_ok.stderr or p_ok.stdout)
            ok_report = json.loads(p_ok.stdout)
            self.assertEqual(ok_report["summary"]["hardErrorCount"], 0)

            # 2. Layer 1 hard error: KaTeX syntax error + unknown directive -> exit 2
            bad_md = WEEK_TEMPLATE.read_text(encoding="utf-8") + "\n\n:::concpet{id=\"typo\"}\nBroken $\\frac{1}{$\n:::\n"
            mod_path.write_text(bad_md, encoding="utf-8")
            p_fail = subprocess.run(
                [
                    sys.executable,
                    "-B",
                    "-X",
                    "utf8",
                    str(COURSE_TOOLS),
                    "audit",
                    "--course-dir",
                    str(outputs),
                    "--scope",
                    "notes",
                ],
                capture_output=True,
                text=True,
                encoding="utf-8",
                check=False,
            )
            self.assertEqual(p_fail.returncode, 2, p_fail.stderr or p_fail.stdout)
            fail_report = json.loads(p_fail.stdout)
            codes = {f["code"] for f in fail_report["notes"]["hardErrors"]}
            self.assertIn("UNKNOWN_DIRECTIVE", codes)


if __name__ == "__main__":
    unittest.main()
