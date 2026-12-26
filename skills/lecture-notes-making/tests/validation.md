# ScholarKit 讲义制作技能验证说明

- 自动化单元测试：`python -B -X utf8 tests/test_course_tools.py`（验证 `init` → `check` → `build` 双模输出 `outputs/site/` + 零外链 `outputs/index.html` → 单章 `portable` 导出，及 Cloze 无源码泄漏）。
- OCR 入口测试：`python -B -X utf8 tests/test_prepare_lecture.py`（保留同级 `pdf-image-reader` 集成校验）。
- 人工/浏览器核验按 `references/acceptance.md` 执行，不以自动结构检查替代学科内容准确性审核。
