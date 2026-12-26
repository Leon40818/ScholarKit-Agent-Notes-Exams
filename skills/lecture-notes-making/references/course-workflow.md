# 课程目录结构与 ScholarKit 构建维护约定

## 目录与职责

课程目录固定为 `<任务工作区>/outputs/`，直接包含以下 Schema v1.0 源稿与构建产物（不再增加 `courses/<course-id>/` 嵌套层）：

```text
<任务工作区>/
├── <课件名>.ocr/               # prepare_lecture.py 产出的 Umi OCR 双层 PDF 与分页文本
└── outputs/
    ├── course.yaml             # 课程元信息、参考来源与全局术语表
    ├── modules/
    │   ├── 01-<slug>.md        # 每周/每主题一份语义 Markdown（单源真值）
    │   └── 02-<slug>.md
    ├── exams/                  # 仅在用户明确要求出题时由 course-exam-making 写入
    │   └── <exam-id>.yaml
    ├── assets/                 # 课件核对裁剪图等静态资源
    ├── index.html              # 整门课零外链便携单文件离线 HTML（双击即用）
    ├── site/                   # 完整多文件 Studio 静态站点包
    ├── portable/               # 按需导出的单周离线单文件 HTML
    └── practice/               # 按需导出的单套模拟卷离线单文件 HTML
```

- **单源真值原则**：`modules/*.md` 中的 YAML Frontmatter、`::::concept` 卡片、`==cloze==` 挖空、`prereqs` 先修关系与 `exams/*.yaml` 中的题库即唯一真值。构建期由 ScholarKit 编译器（unified + Zod + KaTeX + Shiki + `beautiful-mermaid` + MiniSearch）统一预渲染与校验，无需再手工维护独立的 `course.json` 镜像。
- **用户进度持久化**：知识点掌握度、个人批注、FSRS 抽认卡队列、模考记录与错题本在浏览器端由 Dexie（IndexedDB）自动保存，并支持通过页面左下角「备份进度 / 导入」导出标准 JSON 或在 Chromium 下绑定本地磁盘文件同步；重新构建讲义不会清空浏览器内已有的复习进度。

## 命令速查

使用跨平台 `python3`（Windows 下若未映射 `python3` 可改用 `python`）运行 `<repo-root>/skills/lecture-notes-making/scripts/` 下的 CLI：

```bash
# 如将技能安装到外部目录，可先设置 ScholarKit 仓库路径（在 monorepo 内运行时可省略）
# export SCHOLARKIT_ROOT=/path/to/ScholarKit-Agent-Notes-Exams

# 1. 可选：课件 OCR 与分页文本提取（需要同级安装 pdf-image-reader 技能）
python3 -B -X utf8 <repo-root>/skills/lecture-notes-making/scripts/prepare_lecture.py \
  "./Week 1.pdf" --workspace .

# 2. 首次初始化课程目录与 course.yaml
python3 -B -X utf8 <repo-root>/skills/lecture-notes-making/scripts/course_tools.py init \
  --course-dir ./outputs --id comp3021 \
  --title-en "Database Systems" --title-zh "数据库系统" --code COMP3021

# 3. 编写完 modules/*.md 后，执行 Schema / 锚点 / 公式 / 题库引用全量校验
python3 -B -X utf8 <repo-root>/skills/lecture-notes-making/scripts/course_tools.py check \
  --course-dir ./outputs

# 4. 构建完整站点（outputs/site/）+ 整课离线单文件（outputs/index.html）
python3 -B -X utf8 <repo-root>/skills/lecture-notes-making/scripts/course_tools.py build \
  --course-dir ./outputs

# 5. 按需单独导出某一周离线便携单文件（outputs/portable/<module-id>.html）
python3 -B -X utf8 <repo-root>/skills/lecture-notes-making/scripts/course_tools.py portable \
  --course-dir ./outputs --target module:mod-01-transactions
```

- 引擎路径按以下优先级自动解析：`--engine-root <path>` > 环境变量 `SCHOLARKIT_ROOT` > 自动检测 monorepo 根目录 > 当前工作目录。
- `check` 自动验证 Zod Schema、重复 `concept.id`、题库 `conceptIds` 闭合、主观题 `rubric` 分值总和、`:::compare` 表格结构、本地插图存在性、KaTeX 公式与 Mermaid 语法；自动校验通过不替代人工学科核对与浏览器抽查。

## 增量更新原则

- **新增周次**：确定归属 → 完成 OCR 读文本与必要核图 → 编写新模块 `outputs/modules/<NN>-<slug>.md` → 更新 `outputs/course.yaml` 中的 `sources` 与新增 `glossary` → 运行 `check` 与 `build`。
- **同周补资料 / 修订**：保持既有 `::::concept` 的 `id` 稳定不变（避免打断既有练习回链与用户 FSRS/掌握度记录），仅增补正文、来源页码与必要辨析后重新 `check` + `build`。
- **只读与冲突边界**：不要手工修改构建产物 `outputs/index.html`、`outputs/site/` 或引擎仓库内的 `src/generated/`；所有修改回到 `outputs/course.yaml`、`outputs/modules/*.md` 与 `outputs/exams/*.yaml` 执行并重建。
