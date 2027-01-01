# Spec 02 · 旗舰演示课与全能力模拟数据扩容（全面点亮全部图表与统计方法）

## 1. 根因定位
1. **单题型样本量不足 6 题导致 IQR 四分位盒须图降级隐藏**：
   - `courses/ml-transformer-demo/exams/llm-systems-mock.yaml`（12 题分散在 11 种题型）与 `serving-systems-sprint.yaml`（8 题分散在 8 种题型）导致几乎每个 `assessmentType` 仅有 **1 题**；
   - `exam-diagnostics.ts:1058` 严守 C8 统计严谨性护栏（$N \ge 6$ 才计算 `[Q1, Q3]` 四分位区间与异常值基线），因此演示站考后下钻几乎清一色降级提示「该题型样本少于 6 题，暂不划定四分位区间」。
2. **课程单元/知识点/重要度梯度与历史快照偏薄**：
   - AI301 仅有 3 周 15 知识点，且 `D · 低重要度` 为 0 张，切换单题型筛选时花瓣图按单元汇总往往只剩 1 瓣；
   - 历史作答次数少、热力矩阵稀疏、错题回炉卡与系统卡补丁样例不足，无法让访问者一眼体验模板的全部核心能力。

## 2. 修复方案
- **W2-T1（AI301 演示课扩容至 4 周 · 24 个完整双语知识点）**：
  - 新增第 4 周模块 `courses/ml-transformer-demo/modules/04-training-alignment-and-long-context.md`（覆盖：Pre-LN vs Post-LN 与 RMSNorm、SwiGLU 与 MoE 稀疏路由、长上下文 RoPE 外推 YaRN/Ring Attention、混合精度 BF16/ZeRO 显存核算、DPO/RLHF 对齐、推理评测指标与历史演进背景等 6 个知识点）；
  - 在 Week 1–3 补充 3 个高价值衔接/背景拓展知识点（如 `attn-rnn-historical-context` 设为 `D` 级、`inf-roofline-hardware-basics` 设为 `C/D` 级、`srv-moe-expert-parallelism`），使旗舰课达到 **4 周 · 24 知识点**，覆盖 **S / A / B / C / D 全 5 档重要度**，完整包含 `:::compare`、`:::example`、`:::callout`、KaTeX 推导、Mermaid 架构图、双语默认挖空与全部 6 类语义关系（`prereqs` / `extends` / `contrasts` / `implements` / `relates` / `supersedes`），使知识图谱 DAG、语义气泡网与瀑布流长/中/短卡层次全面丰满。
- **W2-T2（模拟卷扩容至单卷 32 题 + 升级演示种子数据 `SHOWCASE_SEED_VERSION`）**：
  - 将旗舰综合卷 `llm-systems-mock.yaml` 从 12 题扩充至 **32 题**（覆盖单选、多选、填空、图文分析、代码排错、主观简答与复合多问大题，横跨全部 4 个教学周与 24 个知识点），并科学聚焦核心考察题型使多个主力题型单卷内均达到 **$N \ge 6$–$8$ 题**：
    - `calculation_trace`（计算推导与状态追踪）：**7 题**（解锁完整 IQR 盒须图 + 超时离群点！）
    - `boundary_discrimination`（边界辨析与易混对比）：**7 题**（解锁完整 IQR 盒须图！）
    - `misconception_critique`（误区评判与反例诊断）：**6 题**（解锁完整 IQR 盒须图！）
    - `clue_evidence`（线索定位与证据匹配）：**6 题**（解锁完整 IQR 盒须图！）
    - `solution_design` / `diagnosis_and_fix`（方案设计与根因修复主观题）：**6 题**（解锁主观大题诊断与四象限对比！）
  - 同步将 `serving-systems-sprint.yaml` 扩充至 **16 题**（含 8 客观 + 8 主观高杠杆大题，跨 Week 2–4）；
  - 升级 `src/demo/showcase-seed.ts` 与 `src/demo/analytics-mock-data.ts`：
    - 递增 `SHOWCASE_SEED_VERSION` 至 `'v4.8.5-ai301-full-showcase-2'`（自动迁移旧访客本地缓存）；
    - 预置 **5 场跨 21 天历史测验作答记录**（最新一场为 32 题全真综合大卷），确保一进入演示站即 100% 展示：IQR 盒须图、4 单元×24 知识点饱满花瓣图、速度×正确率四象限满载、难度×题型热力矩阵、跨场多点进步趋势线、30 天预测高峰/平稳负荷带、5 色标注/置顶批注、个人自定义挖空闪卡、1 张带 Myers 最短差异补丁的系统闪卡、错题回炉卡、多收藏夹分组与 AI 助教演示对话。
