"""End-to-end tests for ScholarKit course-exam-making exam_tools.py."""
from __future__ import annotations

import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

EXAM_SKILL_ROOT = Path(__file__).resolve().parents[1]
LECTURE_SKILL_ROOT = EXAM_SKILL_ROOT.parent / "lecture-notes-making"
COURSE_TOOLS = LECTURE_SKILL_ROOT / "scripts" / "course_tools.py"
EXAM_TOOLS = EXAM_SKILL_ROOT / "scripts" / "exam_tools.py"
WEEK_TEMPLATE = LECTURE_SKILL_ROOT / "templates" / "week.md"
EXAM_TEMPLATE = EXAM_SKILL_ROOT / "templates" / "exam.yaml"


class TestScholarKitExamTools(unittest.TestCase):
    def test_check_build_and_reject_invalid_rubric(self) -> None:
        clean_env = {k: v for k, v in os.environ.items() if k != "SCHOLARKIT_ROOT"}
        with tempfile.TemporaryDirectory(prefix="sk-exam-test-") as tmp:
            outputs = Path(tmp) / "outputs"

            # Prepare course using course_tools init + week template (zero --engine-root flag)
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
                    "my-course-slug",
                    "--title-en",
                    "Sample Course",
                    "--title-zh",
                    "示例课程",
                ],
                capture_output=True,
                text=True,
                encoding="utf-8",
                env=clean_env,
                check=False,
            )
            self.assertEqual(p_init.returncode, 0, p_init.stderr or p_init.stdout)
            (outputs / "modules" / "01-topic.md").write_text(
                WEEK_TEMPLATE.read_text(encoding="utf-8"),
                encoding="utf-8",
            )

            # Write valid exam YAML
            exam_path = outputs / "exams" / "sample-exam-01.yaml"
            exam_path.write_text(EXAM_TEMPLATE.read_text(encoding="utf-8"), encoding="utf-8")

            # 1. check passes
            p_check = subprocess.run(
                [
                    sys.executable,
                    "-B",
                    "-X",
                    "utf8",
                    str(EXAM_TOOLS),
                    "check",
                    "--course-dir",
                    str(outputs),
                    "--exam-id",
                    "sample-exam-01",
                ],
                capture_output=True,
                text=True,
                encoding="utf-8",
                env=clean_env,
                check=False,
            )
            self.assertEqual(p_check.returncode, 0, p_check.stderr or p_check.stdout)
            check_data = json.loads(p_check.stdout)
            self.assertEqual(check_data["checked_exam"]["id"], "sample-exam-01")
            self.assertEqual(check_data["checked_exam"]["total_marks"], 11)

            # 2. build standalone exam HTML (--exam-only)
            p_build = subprocess.run(
                [
                    sys.executable,
                    "-B",
                    "-X",
                    "utf8",
                    str(EXAM_TOOLS),
                    "build",
                    "--course-dir",
                    str(outputs),
                    "--exam-id",
                    "sample-exam-01",
                    "--exam-only",
                ],
                capture_output=True,
                text=True,
                encoding="utf-8",
                env=clean_env,
                check=False,
            )
            self.assertEqual(p_build.returncode, 0, p_build.stderr or p_build.stdout)
            exam_html = outputs / "practice" / "sample-exam-01.html"
            self.assertTrue(exam_html.is_file())
            self.assertNotIn("fonts.googleapis.com", exam_html.read_text(encoding="utf-8"))

            # 2b. Graphic-text multi-blank fill_blank with local SVG asset inlining (layout: above)
            assets_dir = outputs / "assets"
            assets_dir.mkdir(parents=True, exist_ok=True)
            (assets_dir / "diagram.svg").write_text(
                '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60">'
                '<rect width="120" height="60" fill="#eef"/></svg>',
                encoding="utf-8",
            )
            graphic_exam = outputs / "exams" / "graphic-exam.yaml"
            graphic_exam.write_text(
                """id: graphic-exam
courseId: my-course-slug
title: "Graphic Multi-Blank Exam"
timeLimitMinutes: 15
questions:
  - id: q-img-01
    type: fill_blank
    marks: 2
    cognitiveLevel: application
    conceptIds: ["stable-topic-id"]
    media:
      - id: fig-svg
        type: image
        src: "assets/diagram.svg"
        alt: "Sample SVG diagram"
        caption: "Figure 1"
        layout: above
    stem: "Complete blanks (1) and (2) using Figure 1 above."
    blanks:
      - id: b1
        label: "Blank (1)"
        marks: 1
        acceptedAnswers: ["Redo"]
      - id: b2
        label: "Blank (2)"
        marks: 1
        acceptedAnswers: ["Undo"]
    explanationZh: "核对图示中的两个关键阶段。"
""",
                encoding="utf-8",
            )
            p_gbuild = subprocess.run(
                [
                    sys.executable,
                    "-B",
                    "-X",
                    "utf8",
                    str(EXAM_TOOLS),
                    "build",
                    "--course-dir",
                    str(outputs),
                    "--exam-id",
                    "graphic-exam",
                    "--exam-only",
                ],
                capture_output=True,
                text=True,
                encoding="utf-8",
                env=clean_env,
                check=False,
            )
            self.assertEqual(p_gbuild.returncode, 0, p_gbuild.stderr or p_gbuild.stdout)
            graphic_html = (outputs / "practice" / "graphic-exam.html").read_text(encoding="utf-8")
            self.assertIn("data:image/svg+xml;base64,", graphic_html)
            self.assertNotIn("fonts.googleapis.com", graphic_html)

            # 3. Verify broken rubric sum is rejected
            bad_yaml = EXAM_TEMPLATE.read_text(encoding="utf-8").replace("marks: 4", "marks: 5", 1)
            exam_path.write_text(bad_yaml, encoding="utf-8")
            p_bad = subprocess.run(
                [
                    sys.executable,
                    "-B",
                    "-X",
                    "utf8",
                    str(EXAM_TOOLS),
                    "check",
                    "--course-dir",
                    str(outputs),
                    "--exam-id",
                    "sample-exam-01",
                ],
                capture_output=True,
                text=True,
                encoding="utf-8",
                env=clean_env,
                check=False,
            )
            self.assertNotEqual(p_bad.returncode, 0)

            # 4. Verify broken blanks sum is rejected
            bad_blanks = graphic_exam.read_text(encoding="utf-8").replace("marks: 2", "marks: 3", 1)
            graphic_exam.write_text(bad_blanks, encoding="utf-8")
            p_bad_blanks = subprocess.run(
                [
                    sys.executable,
                    "-B",
                    "-X",
                    "utf8",
                    str(EXAM_TOOLS),
                    "check",
                    "--course-dir",
                    str(outputs),
                    "--exam-id",
                    "graphic-exam",
                ],
                capture_output=True,
                text=True,
                encoding="utf-8",
                env=clean_env,
                check=False,
            )
            self.assertNotEqual(p_bad_blanks.returncode, 0)


if __name__ == "__main__":
    unittest.main()
