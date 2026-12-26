# ScholarKit 模拟考试技能验证说明

- 自动化单元测试：`python -B -X utf8 tests/test_exam_tools.py`（验证 Exam YAML Schema 校验、Rubric 分值不一致拦截与独立单卷离线 HTML `outputs/practice/<exam-id>.html` 打包）。
- 自动检查只证明 Schema、分值与知识点引用闭合，不能替代遮住答案独立试解与教学区分度复核。
