import type { CompiledCourse } from '@schema/index';
import {
  clearBrowserStudyTables,
  replaceAllProgress,
  setQuestionTags,
  upsertQuestionTag,
  type AiMemoryRecord,
  type AiThreadRecord,
  type ConceptCollectionRecord,
  type ConceptProgressRecord,
  type ProgressSnapshot,
  type StoredFsrsCard,
  type UserSettingRecord,
} from '@/engine/db';
import { invalidateCourseQuestionTagsCache } from '@/hooks/use-question-tags';
import {
  STUDY_COLOR_LEGENDS_SETTING_KEY,
  STUDY_COLOR_LEGENDS_SETTING_KIND,
  type StudyColor,
  type StudyColorLegends,
} from '@/lib/annotation-colors';
import {
  CUSTOM_INLINE_CLOZES_SETTING_KEY,
  CUSTOM_INLINE_CLOZES_SETTING_KIND,
  type CustomInlineClozeRecord,
} from '@/lib/inline-clozes';
import type { TextHighlightRecord } from '@/lib/text-highlights';
import { createInitialFsrsCard, serializeCard } from '@/engine/fsrs';
import {
  computeSystemCardContentPatch,
  extractCanonicalSystemCardBaseline,
  replaySystemCardPatch,
} from '@/lib/minimal-text-patch';
import { State } from 'ts-fsrs';
import { buildAnalyticsDemoDataset } from './analytics-mock-data';

export const SHOWCASE_SEED_STORAGE_KEY = 'scholarkit:showcase-seed:version';
export const SHOWCASE_SEED_VERSION = 'v4.8.12-ai301-exam-workbench-1';

/**
 * Sorts compiled courses so the flagship `ml-transformer-demo` (AI301) opens first,
 * followed by `database-systems` (COMP3021) and non-course KBs such as `llm-serving-adr`.
 */
export function orderShowcaseCourses(courses: CompiledCourse[]): CompiledCourse[] {
  const rank = (id: string): number => {
    if (id === 'ml-transformer-demo') return 0;
    if (id === 'database-systems') return 1;
    if (id === 'llm-serving-adr') return 2;
    return 10;
  };
  return [...courses].sort((a, b) => rank(a.meta.id) - rank(b.meta.id));
}

/**
 * Builds a rich, deterministic ProgressSnapshot across all built-in courses so every
 * ScholarKit capability (Study Workbench, 5-color highlights/underlines/flags + custom legends,
 * Cloze Studio cards, Multi-Group Collections, Exam Diagnostics, Analytics Dashboard,
 * FSRS Vertical Feed, Knowledge Graph + VOSviewer Bubbles, and AI Tutor with [S#] citations
 * & inline Mermaid) renders realistic data immediately on first load.
 */
export function buildFullShowcaseSnapshot(
  courses: CompiledCourse[],
  nowMs = Date.now(),
): ProgressSnapshot {
  const ordered = orderShowcaseCourses(courses);
  const nowIso = new Date(nowMs).toISOString();
  const dayMs = 86_400_000;

  const mergedConceptProgress: ConceptProgressRecord[] = [];
  const mergedFsrsCards: StoredFsrsCard[] = [];
  const mergedExamAttempts: ProgressSnapshot['examAttempts'] = [];
  const mergedWrongItems: ProgressSnapshot['wrongItems'] = [];
  const mergedCollections: ConceptCollectionRecord[] = [];
  const mergedFsrsReviewLogs: NonNullable<ProgressSnapshot['fsrsReviewLogs']> = [];
  const mergedDailyStudyStats: NonNullable<ProgressSnapshot['dailyStudyStats']> = [];
  const mergedStudyReports: NonNullable<ProgressSnapshot['studyReports']> = [];

  for (const course of ordered) {
    if (course.meta.kbType === 'adr') {
      // Seed clean engineering review progress for the ADR knowledge base
      const adrStatusMap: Record<string, ConceptProgressRecord['status']> = {
        'adr-001-static-kv-slab': 'level_5',
        'adr-002-paged-fp8-pool': 'level_4',
        'adr-003-prefix-pinning': 'level_4',
      };
      for (const cid of Object.keys(course.concepts)) {
        mergedConceptProgress.push({
          key: `${course.meta.id}:${cid}`,
          courseId: course.meta.id,
          conceptId: cid,
          status: adrStatusMap[cid] ?? 'level_3',
          note:
            cid === 'adr-002-paged-fp8-pool'
              ? '线上 H100 节点已全量切至 16-token FP8 块池，并发提升 6.5×；注意监控每晚 32K 困惑度回归。'
              : cid === 'adr-003-prefix-pinning'
                ? 'CI 已接入 Byte-0 确定性门禁，严禁在 System Prompt 头部拼入时间戳。'
                : '',
          flagColor: cid === 'adr-002-paged-fp8-pool' ? 'green' : cid === 'adr-003-prefix-pinning' ? 'red' : null,
          flagged: cid === 'adr-002-paged-fp8-pool' || cid === 'adr-003-prefix-pinning',
          updatedAt: new Date(nowMs - 2 * dayMs).toISOString(),
        });
      }
      continue;
    }

    const demo = buildAnalyticsDemoDataset(course, 'sprint_full', nowMs);
    mergedConceptProgress.push(...demo.snapshot.conceptProgress);
    mergedFsrsCards.push(...demo.snapshot.fsrsCards);
    mergedExamAttempts.push(...demo.snapshot.examAttempts);
    mergedWrongItems.push(...demo.snapshot.wrongItems);
    mergedCollections.push(...(demo.snapshot.collections ?? []));
    mergedFsrsReviewLogs.push(...(demo.snapshot.fsrsReviewLogs ?? []));
    mergedDailyStudyStats.push(...(demo.snapshot.dailyStudyStats ?? []));
    mergedStudyReports.push(...(demo.snapshot.studyReports ?? []));
  }

  // Enrich flagship AI301 course with curated notes, wavy underlines, 5-color highlights,
  // custom Cloze Studio cards, multi-group collections, and demo AI Tutor threads.
  const ai301 = ordered.find((c) => c.meta.id === 'ml-transformer-demo');
  const textHighlights: TextHighlightRecord[] = [];
  const customInlineClozes: CustomInlineClozeRecord[] = [];
  const aiThreads: AiThreadRecord[] = [];
  const aiMemories: AiMemoryRecord[] = [];

  if (ai301) {
    const cid = ai301.meta.id;
    const curatedOverrides: Record<
      string,
      Partial<ConceptProgressRecord>
    > = {
      'attn-scaled-dot': {
        status: 'level_5',
        flagColor: 'blue',
        flagged: true,
        note: '考场高频推导：q·k 独立零均值单位方差 => Var = d_k，除以 sqrt(d_k) 才能把 softmax 留在梯度活跃区。',
        annotations: [
          {
            id: 'ann-ai301-scaled-1',
            scope: 'excerpt',
            kind: 'note',
            origin: 'user',
            quote: 'restores unit variance',
            anchorLang: 'en',
            underlineColor: 'blue',
            anchors: [
              {
                lang: 'en',
                quote: 'restores unit variance',
                prefixContext: 'dividing by ',
                suffixContext: ' (Var = 1)',
              },
            ],
            answerExcerpt: '核心不变量：只有先除以 sqrt(d_k) 把方差稳回 1，softmax 雅可比矩阵才不会趋近 0。',
            pinned: true,
            createdAt: new Date(nowMs - 4 * dayMs).toISOString(),
          },
        ],
      },
      'attn-multi-head': {
        status: 'level_4',
        flagColor: 'green',
        flagged: true,
        note: '参数守恒陷阱：拆成 h 个头后每头维度降为 d_model / h，投影总参数量恒为 4 d_model^2，不会乘 h！',
      },
      'attn-causal-mask': {
        status: 'level_3',
        flagColor: 'red',
        flagged: true,
        note: '双重高危坑：① 必须在 softmax 之前；② 必须填 -inf 不能填 0.0（exp(0)=1 会泄露 11.9% 未来权重）。',
        annotations: [
          {
            id: 'ann-ai301-causal-1',
            scope: 'excerpt',
            kind: 'mnemonic',
            origin: 'user',
            quote: 'strictly before softmax',
            anchorLang: 'en',
            underlineColor: 'red',
            anchors: [
              {
                lang: 'en',
                quote: 'before softmax',
                prefixContext: 'strictly ',
                suffixContext: ', so',
              },
            ],
            answerExcerpt: '口诀：「先减无穷后 Softmax，先填零值必泄密」。',
            pinned: true,
            createdAt: new Date(nowMs - 2 * dayMs).toISOString(),
          },
        ],
      },
      'attn-positional': {
        status: 'level_4',
        flagColor: 'purple',
        flagged: true,
        note: 'RoPE 正交相对性 R_m^T R_n = R_{n-m}，所以 Key 写入 KV-Cache 前只旋转一次即可永久复用。',
      },
      'attn-complexity': {
        status: 'level_4',
        flagColor: null,
        flagged: false,
      },
      'inf-prefill-decode': {
        status: 'level_3',
        flagColor: 'yellow',
        flagged: true,
        note: '屋顶线速记：Prefill = GEMM 算力受限定 TTFT；Decode = GEMV 显存带宽受限定 TPOT，增 B 摊薄权重读取。',
        annotations: [
          {
            id: 'ann-ai301-roofline-1',
            scope: 'excerpt',
            kind: 'note',
            origin: 'user',
            quote: 'amortizes shared model-weight HBM reads',
            anchorLang: 'en',
            underlineColor: 'yellow',
            anchors: [
              {
                lang: 'en',
                quote: 'amortizes shared model-weight HBM reads',
                prefixContext: 'during Decode ',
                suffixContext: ' across more concurrent',
              },
            ],
            answerExcerpt: '注意辨析：批处理摊薄的是共享模型权重读取，每条请求的独立 KV-Cache 仍随 B 线性增长。',
            pinned: true,
            createdAt: new Date(nowMs - 3 * dayMs).toISOString(),
          },
        ],
      },
      'inf-kv-cache': {
        status: 'level_2',
        flagColor: 'red',
        flagged: true,
        note: '必背 7 项乘积公式：2 · L · n_kv · d_h · S · B · b。极易漏掉首项系数 2 或把 n_q 代入 GQA！',
      },
      'inf-mha-mqa-gqa': {
        status: 'level_4',
        flagColor: 'blue',
        flagged: true,
        note: 'GQA 完整保留 n_q 个 Query 头，仅把 K/V 头数压至 n_kv，压缩倍数为 G = n_q / n_kv。',
      },
      'inf-flash-attention': {
        status: 'level_3',
        flagColor: 'yellow',
        flagged: true,
        note: '常考反直觉点：FlashAttention 数学严格精确、理论 FLOPs 仍是 O(N^2 d)，加速全靠 SRAM 分块减少 HBM I/O。',
      },
      'inf-paged-attention': {
        status: 'level_5',
        flagColor: 'green',
        flagged: true,
        note: '类比 OS 虚拟内存页表：16-token 固定逻辑块 -> 块表 -> 非连续物理块，支持写时复制（CoW）共享系统前缀。',
      },
      'srv-continuous-batching': {
        status: 'level_4',
        flagColor: 'blue',
        flagged: true,
        note: '迭代级调度消灭静态批尾部气泡；遇到长提示词插队必须配合 Chunked Prefill 守住 TPOT 尾延迟。',
      },
      'srv-speculative-decoding': {
        status: 'level_2',
        flagColor: 'red',
        flagged: true,
        note: '高优薄弱点：记牢修正拒绝采样无损恒等式 min(p,q) + max(0,p-q) = p，且大 Batch 算力受限区会失去收益！',
      },
      'srv-kv-quantization': {
        status: 'level_3',
        flagColor: 'purple',
        flagged: true,
        note: 'FP8 把 KV 字节宽度 b 从 2 降到 1 直接翻倍 B_max；Key 有通道离群值须 per-channel 缩放。',
      },
      'srv-prefix-caching': {
        status: 'level_5',
        flagColor: 'green',
        flagged: true,
        note: 'Byte-0 铁律：时间戳和 UUID 放开头会直接把前缀缓存命中率打到 0%。',
      },
      'srv-disaggregated-serving': {
        status: 'level_3',
        flagColor: null,
        flagged: false,
      },
      'srv-moe-expert-parallelism': {
        status: 'level_3',
        flagColor: 'yellow',
        flagged: true,
        note: '生产部署牢记 Attention DP + FFN EP 组合；All-to-All 属于全局同步栅栏，必须防热点专家拖尾。',
      },
      'trn-rmsnorm-preln': {
        status: 'level_5',
        flagColor: 'green',
        flagged: true,
        note: 'Pre-LN 留住残差梯度通道、RMSNorm 省去均值归约提速 10%–40%，是百层 Transformer 标配组合。',
      },
      'trn-swiglu-moe': {
        status: 'level_4',
        flagColor: 'blue',
        flagged: true,
        note: 'SwiGLU 三矩阵参数守恒宽度 = 8/3 d_model；MoE 算力看激活参数，但 HBM 容量仍看全量总参数！',
      },
      'trn-long-context-yarn': {
        status: 'level_3',
        flagColor: 'purple',
        flagged: true,
        note: 'YaRN 高频局部维不缩放 + 低频全局维平滑插值 + 温度稳熵，彻底克服线性位置插值模糊近邻词序的顽疾。',
        annotations: [
          {
            id: 'ann-ai301-yarn-1',
            scope: 'excerpt',
            kind: 'note',
            origin: 'user',
            quote: 'high-frequency local dimensions unscaled',
            anchorLang: 'en',
            underlineColor: 'purple',
            anchors: [
              {
                lang: 'en',
                quote: 'high-frequency local dimensions unscaled',
                prefixContext: 'leaving ',
                suffixContext: ', smoothly',
              },
            ],
            answerExcerpt: '必记对比：线性 PI 全频一刀切会糊掉相邻词序，YaRN 分频处理同时保住局部与 128K 长程。',
            pinned: true,
            createdAt: new Date(nowMs - 2 * dayMs).toISOString(),
          },
        ],
      },
      'trn-bf16-zero-memory': {
        status: 'level_2',
        flagColor: 'red',
        flagged: true,
        note: '高频计算易错点：BF16+FP32 AdamW 静态基线 16Ψ（优化器占 12Ψ）；ZeRO-1/2 通信量仍为 1.0× DDP，仅 ZeRO-3 升至 1.5×！',
      },
      'trn-rlhf-dpo-alignment': {
        status: 'level_4',
        flagColor: 'blue',
        flagged: true,
        note: 'DPO 虽省掉独立 Reward/Critic（4 模型 -> 2 模型），但仍必须保留冻结参考策略 π_ref 与 β KL 锚点。',
      },
      'attn-rnn-historical-context': {
        status: 'level_5',
        flagColor: null,
        flagged: false,
      },
      'inf-roofline-hardware-basics': {
        status: 'level_4',
        flagColor: null,
        flagged: false,
      },
      'trn-eval-benchmarks-history': {
        status: 'level_4',
        flagColor: null,
        flagged: false,
      },
    };

    // Merge curated AI301 overrides into conceptProgress cleanly
    for (const [conceptId, patch] of Object.entries(curatedOverrides)) {
      const key = `${cid}:${conceptId}`;
      const existingIdx = mergedConceptProgress.findIndex((p) => p.key === key);
      if (existingIdx >= 0) {
        mergedConceptProgress[existingIdx] = {
          ...mergedConceptProgress[existingIdx],
          ...patch,
          key,
          courseId: cid,
          conceptId,
          updatedAt: new Date(nowMs - dayMs).toISOString(),
        };
      } else {
        mergedConceptProgress.push({
          key,
          courseId: cid,
          conceptId,
          status: patch.status ?? 'level_3',
          note: patch.note ?? '',
          flagColor: patch.flagColor ?? null,
          flagged: Boolean(patch.flagColor),
          ...(patch.annotations ? { annotations: patch.annotations } : {}),
          updatedAt: new Date(nowMs - dayMs).toISOString(),
        });
      }
    }

    // 5-Color Text Highlights across Week 1–3 concepts
    textHighlights.push(
      {
        id: 'hl-ai301-1',
        courseId: cid,
        moduleId: 'mod-01-attention',
        conceptId: 'attn-scaled-dot',
        lang: 'en',
        text: 'push softmax into saturated regions',
        color: 'red',
        createdAt: new Date(nowMs - 5 * dayMs).toISOString(),
      },
      {
        id: 'hl-ai301-2',
        courseId: cid,
        moduleId: 'mod-01-attention',
        conceptId: 'attn-scaled-dot',
        lang: 'zh',
        text: '导致反向传播梯度趋近于零',
        color: 'red',
        createdAt: new Date(nowMs - 5 * dayMs).toISOString(),
      },
      {
        id: 'hl-ai301-3',
        courseId: cid,
        moduleId: 'mod-01-attention',
        conceptId: 'attn-multi-head',
        lang: 'en',
        text: 'Distinct heads specialize in different relational patterns',
        color: 'green',
        createdAt: new Date(nowMs - 4 * dayMs).toISOString(),
      },
      {
        id: 'hl-ai301-4',
        courseId: cid,
        moduleId: 'mod-01-attention',
        conceptId: 'attn-causal-mask',
        lang: 'zh',
        text: '合法历史权重和仍严格等于',
        color: 'yellow',
        createdAt: new Date(nowMs - 3 * dayMs).toISOString(),
      },
      {
        id: 'hl-ai301-5',
        courseId: cid,
        moduleId: 'mod-02-llm-inference',
        conceptId: 'inf-kv-cache',
        lang: 'en',
        text: 'persisting historical Key and Value tensors in GPU HBM',
        color: 'blue',
        createdAt: new Date(nowMs - 2 * dayMs).toISOString(),
      },
      {
        id: 'hl-ai301-6',
        courseId: cid,
        moduleId: 'mod-03-serving-frontier',
        conceptId: 'srv-speculative-decoding',
        lang: 'en',
        text: 'reading target HBM weights only once',
        color: 'purple',
        createdAt: new Date(nowMs - dayMs).toISOString(),
      },
      {
        id: 'hl-ai301-7',
        courseId: cid,
        moduleId: 'mod-04-training-alignment',
        conceptId: 'trn-bf16-zero-memory',
        lang: 'zh',
        text: '通信量仍与 DDP 持平',
        color: 'blue',
        createdAt: new Date(nowMs - dayMs).toISOString(),
      },
      {
        id: 'hl-ai301-8',
        courseId: cid,
        moduleId: 'mod-04-training-alignment',
        conceptId: 'trn-rlhf-dpo-alignment',
        lang: 'en',
        text: 'cancel the intractable partition function',
        color: 'green',
        createdAt: new Date(nowMs - dayMs).toISOString(),
      },
    );

    // v4.8.5 Showcase: Apply a real Myers minimal diff patch (`SystemCardContentPatch`) to one
    // system concept flashcard so visitors can immediately inspect non-destructive edits & Restore.
    const kvSystemCard = mergedFsrsCards.find(
      (fc) => fc.id === `${cid}:concept:inf-kv-cache`,
    );
    if (kvSystemCard) {
      const baseline = extractCanonicalSystemCardBaseline(kvSystemCard);
      const patchedBack = `${baseline.backSource}\n\n- **考场口算自检：** 先核对系数 2（K+V），再核对 GQA 使用 $n_{\\mathrm{kv}}$ 而非 $n_q$，最后把乘积化作 $2^k$ 直接除以 $2^{30}$ 得 GiB。`;
      const patch = computeSystemCardContentPatch(baseline, {
        title: baseline.title,
        frontSource: baseline.frontSource,
        backSource: patchedBack,
      });
      if (patch) {
        const replayed = replaySystemCardPatch(kvSystemCard, patch);
        kvSystemCard.contentPatch = patch;
        kvSystemCard.title = replayed.title;
        kvSystemCard.frontHtml = replayed.frontHtml;
        kvSystemCard.backHtml = replayed.backHtml;
        kvSystemCard.flagColor = 'red';
        kvSystemCard.starred = true;
        kvSystemCard.deckTags = ['考前必背', '已自修补丁'];
        kvSystemCard.updatedAt = nowIso;
      }
    }

    // Second custom personal cloze card (Week 4 ZeRO Stage 1-3 memory sizing) for richer waterfall mix
    const zeroCustomCardId = `${cid}:custom:cloze-zero-stages`;
    const zeroFsrsObj = {
      ...createInitialFsrsCard(new Date(nowMs)),
      due: new Date(nowMs + 2 * 3600_000),
      stability: 5.8,
      difficulty: 5.2,
      scheduled_days: 5,
      learning_steps: 0,
      reps: 3,
      lapses: 0,
      state: State.Review,
      last_review: new Date(nowMs - 4 * dayMs),
    };
    mergedFsrsCards.unshift({
      id: zeroCustomCardId,
      courseId: cid,
      cardType: 'cloze',
      refId: 'custom-cloze-zero-stages',
      conceptId: 'trn-bf16-zero-memory',
      moduleId: 'mod-04-training-alignment',
      moduleIds: ['mod-04-training-alignment'],
      title: 'ZeRO Stage 1–3 单卡显存与通信倍率 · 个人速记卡',
      sourceOrigin: 'custom_cloze',
      frontMarkdown:
        'BF16 + FP32 AdamW 混合精度训练静态显存基线为 {{@blue|16Ψ 字节::静态显存基线}}（其中优化器与主权重占 `12Ψ`）。在 $N_d$ 卡集群上，**ZeRO-2** 将单卡显存压至 {{@green|2Ψ + 14Ψ/N_d::ZeRO-2 显存公式}} 且通信量相对 DDP 保持 {{@yellow|1.0×（零额外通信）::ZeRO-2 通信倍率}}；仅 **ZeRO-3** 升至 `1.5×` 通信。',
      backMarkdown:
        '**7B @ 8×80GB 速算示例：** DDP = `112 GB`（OOM）→ ZeRO-1 = `38.5 GB` → **ZeRO-2 = `26.25 GB`（甜点区）** → ZeRO-3 = `14.0 GB`。\n\n**避坑：** ZeRO 不切分前向激活值，长序列仍须配合 FlashAttention / 激活重计算。',
      autoDeriveBackFromFront: false,
      frontHtml:
        '<p>BF16 + FP32 AdamW 混合精度训练静态显存基线为 <span class="sk-cloze sk-cloze-user" data-color="blue">[静态显存基线]</span>（其中优化器与主权重占 <code>12Ψ</code>）。在 N_d 卡集群上，<strong>ZeRO-2</strong> 将单卡显存压至 <span class="sk-cloze sk-cloze-user" data-color="green">[ZeRO-2 显存公式]</span> 且通信量相对 DDP 保持 <span class="sk-cloze sk-cloze-user" data-color="yellow">[ZeRO-2 通信倍率]</span>；仅 <strong>ZeRO-3</strong> 升至 <code>1.5×</code> 通信。</p>',
      backHtml:
        '<p><strong>7B @ 8×80GB 速算示例：</strong> DDP = 112 GB（OOM）→ ZeRO-1 = 38.5 GB → <strong>ZeRO-2 = 26.25 GB（甜点区）</strong> → ZeRO-3 = 14.0 GB。</p><p><strong>避坑：</strong> ZeRO 不切分前向激活值，长序列仍须配合 FlashAttention / 激活重计算。</p>',
      dueAt: nowMs + 2 * 3600_000,
      reps: 3,
      lapses: 0,
      flagColor: 'blue',
      starred: true,
      userMnemonic: '口诀：16 拆成 2+2+12，S1 切 12、S2 切 14 通信零涨，S3 全切涨 1.5 倍！',
      deckTags: ['公式推导', '第4周核心'],
      cardJson: serializeCard(zeroFsrsObj),
      updatedAt: new Date(nowMs - dayMs).toISOString(),
    });

    // v4.8 Custom Cloze Studio linked card + inline cloze with preserved highlight color fingerprint
    const customClozeCardId = `${cid}:custom:cloze-spec-lossless`;
    const customFsrsObj = {
      ...createInitialFsrsCard(new Date(nowMs)),
      due: new Date(nowMs - 3600_000),
      stability: 3.4,
      difficulty: 6.1,
      scheduled_days: 3,
      learning_steps: 1,
      reps: 2,
      lapses: 1,
      state: State.Review,
      last_review: new Date(nowMs - 3 * dayMs),
    };
    mergedFsrsCards.unshift({
      id: customClozeCardId,
      courseId: cid,
      cardType: 'cloze',
      refId: 'custom-cloze-spec-lossless',
      conceptId: 'srv-speculative-decoding',
      moduleId: 'mod-03-serving-frontier',
      moduleIds: ['mod-03-serving-frontier'],
      title: '投机解码无损拒绝采样 · 个人高亮转挖空卡',
      sourceOrigin: 'custom_cloze',
      frontMarkdown:
        '在投机解码中，目标模型在单次并行前向传播中仅读取一次权重，对每个草稿以概率 `min(1, p/q)` 接受；若发生拒绝，则从残差分布 {{@red|norm(max(0, p - q))::无损重采样分布}} 采样新 token，从而保证输出与目标分布 {{@purple|数学严格一致::精度保证}}。',
      backMarkdown:
        '**核心推导：** $\\min(p(x), q(x)) + \\max(0, p(x) - q(x)) \\equiv p(x)$。\n\n**注意边界：** 大并发进入算力受限区时，额外并行验证 FLOPs 会侵蚀加速比。',
      autoDeriveBackFromFront: false,
      frontHtml:
        '<p>在投机解码中，目标模型在单次并行前向传播中仅读取一次权重，对每个草稿以概率 <code>min(1, p/q)</code> 接受；若发生拒绝，则从残差分布 <span class="sk-cloze sk-cloze-user" data-color="red">[无损重采样分布]</span> 采样新 token，从而保证输出与目标分布 <span class="sk-cloze sk-cloze-user" data-color="purple">[精度保证]</span>。</p>',
      backHtml:
        '<p><strong>核心推导：</strong> min(p(x), q(x)) + max(0, p(x) - q(x)) = p(x)。</p><p><strong>注意边界：</strong> 大并发进入算力受限区时，额外并行验证 FLOPs 会侵蚀加速比。</p>',
      dueAt: nowMs - 3600_000,
      reps: 2,
      lapses: 1,
      flagColor: 'red',
      starred: true,
      userMnemonic: '口诀：接受取小 min(p,q)，拒绝补差 max(0,p-q)，两项相加正好还回 p！',
      deckTags: ['考前必背', '公式推导'],
      cardJson: serializeCard(customFsrsObj),
      updatedAt: new Date(nowMs - dayMs).toISOString(),
    });

    customInlineClozes.push({
      id: 'ucloze-ai301-hbm-once',
      courseId: cid,
      moduleId: 'mod-03-serving-frontier',
      conceptId: 'srv-speculative-decoding',
      lang: 'en',
      text: 'reading target HBM weights only once',
      hint: 'HBM 访存红利',
      preservedHighlightColor: 'purple',
      preservedHighlightId: 'hl-ai301-6',
      linkedCardId: customClozeCardId,
      createdAt: new Date(nowMs - dayMs).toISOString(),
    });

    // Multi-Group Custom Collections for AI301 (replace default-only with rich 3-group showcase)
    const filteredOtherCols = mergedCollections.filter((c) => c.courseId !== cid);
    mergedCollections.length = 0;
    mergedCollections.push(
      ...filteredOtherCols,
      {
        id: `${cid}:default`,
        courseId: cid,
        name: '重点收藏',
        accent: 'primary',
        conceptIds: [
          'attn-scaled-dot',
          'attn-causal-mask',
          'inf-prefill-decode',
          'inf-kv-cache',
          'srv-speculative-decoding',
        ],
        isDefault: true,
        createdAt: new Date(nowMs - 20 * dayMs).toISOString(),
        updatedAt: new Date(nowMs - dayMs).toISOString(),
      },
      {
        id: `${cid}:col-formulas`,
        courseId: cid,
        name: '考前必背 · 公式推导',
        accent: 'l4',
        conceptIds: [
          'attn-scaled-dot',
          'inf-kv-cache',
          'inf-mha-mqa-gqa',
          'srv-speculative-decoding',
        ],
        isDefault: false,
        createdAt: new Date(nowMs - 14 * dayMs).toISOString(),
        updatedAt: new Date(nowMs - 2 * dayMs).toISOString(),
      },
      {
        id: `${cid}:col-serving-traps`,
        courseId: cid,
        name: '推理系统高频坑',
        accent: 'warn',
        conceptIds: [
          'inf-prefill-decode',
          'inf-flash-attention',
          'inf-paged-attention',
          'srv-continuous-batching',
          'srv-kv-quantization',
          'srv-prefix-caching',
          'srv-moe-expert-parallelism',
        ],
        isDefault: false,
        createdAt: new Date(nowMs - 10 * dayMs).toISOString(),
        updatedAt: new Date(nowMs - dayMs).toISOString(),
      },
      {
        id: `${cid}:col-week4-training`,
        courseId: cid,
        name: '训练显存与后训练对齐',
        accent: 'ok',
        conceptIds: [
          'trn-rmsnorm-preln',
          'trn-swiglu-moe',
          'trn-long-context-yarn',
          'trn-bf16-zero-memory',
          'trn-rlhf-dpo-alignment',
        ],
        isDefault: false,
        createdAt: new Date(nowMs - 6 * dayMs).toISOString(),
        updatedAt: new Date(nowMs - dayMs).toISOString(),
      },
    );

    // Pre-seeded realistic AI Tutor demo threads (work out-of-the-box with zero API key!)
    aiThreads.push(
      {
        id: 'demo-thread-ai301-kv-synergy',
        courseId: cid,
        title: 'KV-Cache 显存核算与 GQA + FlashAttention 协同辨析',
        anchorConceptId: 'inf-kv-cache',
        pinnedConceptIds: ['inf-kv-cache', 'inf-mha-mqa-gqa', 'inf-flash-attention'],
        promptModeId: 'explain',
        pinned: true,
        messageCount: 4,
        createdAt: nowMs - 2 * 3_600_000,
        updatedAt: nowMs - 1800_000,
        messages: [
          {
            id: 'demo-msg-1',
            role: 'user',
            content:
              '为什么生产级大模型推理引擎总是把 GQA、FlashAttention 和 PagedAttention 同时打开？它们优化的瓶颈到底有什么区别？',
            anchorConceptId: 'inf-kv-cache',
            selectedQuote:
              'KV Bytes = 2 · L · n_kv · d_h · S · B · b',
            createdAt: nowMs - 2 * 3_600_000,
          },
          {
            id: 'demo-msg-2',
            role: 'assistant',
            providerLabel: 'DeepSeek (Demo Transcript)',
            modelName: 'deepseek-chat',
            content: [
              '这三项技术作用于完全正交的三个层级，彼此不是替代关系，而是**乘数级叠加**：',
              '',
              '1. **GQA（模型架构层）**：保留全部 $n_q$ 个 Query 头，将 K/V 头数压至 $n_{\\mathrm{kv}}$，直接把理论 KV-Cache 公式中的字节数压缩 $G = n_q / n_{\\mathrm{kv}}$ 倍 [S1] [S2]：',
              '$$\\text{KV Bytes} = 2 \\cdot L \\cdot n_{\\mathrm{kv}} \\cdot d_h \\cdot S \\cdot B \\cdot b$$',
              '2. **FlashAttention（算子内核层）**：利用片上高速 SRAM 分块与在线 Softmax，消除长序列 Prefill 期 $O(N^2)$ 中间得分矩阵反复读写 HBM 的内存墙，且输出**数学严格精确** [S3]。',
              '3. **PagedAttention（运行时显存管理层）**：借鉴 OS 虚拟内存分页，经由块表映射 16-token 非连续物理块，消灭 60%–80% 静态预留碎片并支持写时复制（CoW）前缀共享 [S4]。',
              '',
              '```mermaid',
              'graph LR',
              '  GQA["GQA 架构层 · 单Token KV缩小 G倍"] --> POOL["有效 HBM 并发上限 B_max 跃升"]',
              '  FA["FlashAttention 算子层 · 消除 O(N^2) HBM读写"] --> POOL',
              '  PA["PagedAttention 运行时 · 消灭 60%-80% 碎片"] --> POOL',
              '```',
              '',
              '> **考场防错锚点**：若题目把「降低理论 FLOPs 至 $O(Nd)$」归功于 FlashAttention，直接判错——它的理论算力仍是 $O(N^2 d)$，加速来自减少 HBM I/O [S3]。',
            ].join('\n'),
            citedConcepts: [
              {
                conceptId: 'inf-kv-cache',
                titleEn: 'KV-Cache Mechanism & Exact Memory Footprint',
                titleZh: 'KV-Cache 机制与精确显存公式',
                moduleId: 'mod-02-llm-inference',
              },
              {
                conceptId: 'inf-mha-mqa-gqa',
                titleEn: 'MHA vs. MQA vs. GQA (Grouped-Query Attention)',
                titleZh: '多头、多查询与分组查询注意力对比',
                moduleId: 'mod-02-llm-inference',
              },
              {
                conceptId: 'inf-flash-attention',
                titleEn: 'FlashAttention: IO-Aware Tiling & Online Softmax',
                titleZh: 'FlashAttention：IO 感知分块与在线 Softmax',
                moduleId: 'mod-02-llm-inference',
              },
              {
                conceptId: 'inf-paged-attention',
                titleEn: 'PagedAttention & Virtual-Memory KV Block Tables',
                titleZh: 'PagedAttention 与虚拟内存 KV 分页管理',
                moduleId: 'mod-02-llm-inference',
              },
            ],
            sourceCitations: [
              {
                num: 1,
                label: 'KV-Cache 机制与精确显存公式',
                kind: 'concept',
                moduleId: 'mod-02-llm-inference',
                blockId: 'inf-kv-cache',
                conceptId: 'inf-kv-cache',
                excerpt: 'KV Bytes = 2 · L · n_kv · d_h · S · B · b；在 GQA/MQA 模型中必须代入 n_kv 而非 n_q。',
              },
              {
                num: 2,
                label: '多头、多查询与分组查询注意力对比',
                kind: 'concept',
                moduleId: 'mod-02-llm-inference',
                blockId: 'inf-mha-mqa-gqa',
                conceptId: 'inf-mha-mqa-gqa',
                excerpt: '每 G = n_q / n_kv 个查询头共享 1 组 K/V 头，将显存与解码期带宽同步缩减 G 倍。',
              },
              {
                num: 3,
                label: 'FlashAttention：IO 感知分块与在线 Softmax',
                kind: 'concept',
                moduleId: 'mod-02-llm-inference',
                blockId: 'inf-flash-attention',
                conceptId: 'inf-flash-attention',
                excerpt: '输出数学完全等价（exact），理论 FLOPs 仍为 O(N^2 d)，额外 HBM 显存从 O(N^2) 降至 O(N)。',
              },
              {
                num: 4,
                label: 'PagedAttention 与虚拟内存 KV 分页管理',
                kind: 'concept',
                moduleId: 'mod-02-llm-inference',
                blockId: 'inf-paged-attention',
                conceptId: 'inf-paged-attention',
                excerpt: '通过块表将固定大小逻辑块映射至非连续物理块，支持写时复制前缀共享。',
              },
            ],
            telemetry: {
              ttftMs: 380,
              totalMs: 3420,
              promptTokens: 1840,
              completionTokens: 295,
              cachedInputTokens: 1510,
              tokensPerSec: 68.4,
              streamingTps: 68.4,
              usageSource: 'actual',
            },
            cacheDiagnosis: {
              reason: 'hit',
              prefixHash: 'a94f2c18',
            },
            createdAt: nowMs - 2 * 3_600_000 + 3500,
          },
          {
            id: 'demo-msg-3',
            role: 'user',
            content: '那如果在此基础上把 KV-Cache 从 FP16 量化到 FP8，7B GQA 模型的单请求显存会变多少？',
            anchorConceptId: 'srv-kv-quantization',
            createdAt: nowMs - 2100_000,
          },
          {
            id: 'demo-msg-4',
            role: 'assistant',
            providerLabel: 'DeepSeek (Demo Transcript)',
            modelName: 'deepseek-chat',
            content: [
              '只需要把公式里的精度字节宽度 $b$ 从 $2\\text{ B}$ 替换成 $1\\text{ B}$ [S1] [S2]：',
              '',
              '- 原 FP16 单请求（$L=32, n_{\\mathrm{kv}}=8, d_h=128, S=4096$）：$0.50\\text{ GiB}$',
              '- 切换 **FP8 KV-Cache** 后：$b = 1\\text{ B} \\implies \\mathbf{0.25\\text{ GiB/请求}}$，同样 $8\\text{ GiB}$ 显存预算下的最大并发 $B_{\\max}$ 直接**翻倍**。',
              '- **精度保护要点**：因为 Key 张量存在持久通道离群值，生产环境应采用 **per-channel K + per-token V** 缩放策略 [S2]。',
            ].join('\n'),
            citedConcepts: [
              {
                conceptId: 'inf-kv-cache',
                titleEn: 'KV-Cache Mechanism & Exact Memory Footprint',
                titleZh: 'KV-Cache 机制与精确显存公式',
                moduleId: 'mod-02-llm-inference',
              },
              {
                conceptId: 'srv-kv-quantization',
                titleEn: 'Weight & FP8/INT8 KV-Cache Quantization',
                titleZh: '权重量化与 FP8/INT8 KV-Cache 压缩',
                moduleId: 'mod-03-serving-frontier',
              },
            ],
            sourceCitations: [
              {
                num: 1,
                label: 'KV-Cache 机制与精确显存公式',
                kind: 'concept',
                moduleId: 'mod-02-llm-inference',
                blockId: 'inf-kv-cache',
                conceptId: 'inf-kv-cache',
                excerpt: 'KV Bytes = 2 · L · n_kv · d_h · S · B · b。',
              },
              {
                num: 2,
                label: '权重量化与 FP8/INT8 KV-Cache 压缩',
                kind: 'concept',
                moduleId: 'mod-03-serving-frontier',
                blockId: 'srv-kv-quantization',
                conceptId: 'srv-kv-quantization',
                excerpt: 'FP8 将精度字节宽度 b 降至 1 B，Key 需按通道缩放以抑制离群值。',
              },
            ],
            telemetry: {
              ttftMs: 290,
              totalMs: 1960,
              promptTokens: 2180,
              completionTokens: 162,
              cachedInputTokens: 1920,
              tokensPerSec: 82.6,
              streamingTps: 82.6,
              usageSource: 'actual',
            },
            cacheDiagnosis: {
              reason: 'hit',
              prefixHash: 'a94f2c18',
            },
            createdAt: nowMs - 2095_000,
          },
        ],
      },
      {
        id: 'demo-thread-ai301-speculative',
        courseId: cid,
        title: '投机解码无损拒绝采样与大 Batch 边界条件',
        anchorConceptId: 'srv-speculative-decoding',
        pinnedConceptIds: ['srv-speculative-decoding', 'inf-prefill-decode'],
        promptModeId: 'exam_trap',
        pinned: false,
        messageCount: 2,
        createdAt: nowMs - dayMs,
        updatedAt: nowMs - dayMs + 2400,
        messages: [
          {
            id: 'demo-msg-s1',
            role: 'user',
            content: '为什么大 Batch 下开启投机解码反而可能减速？',
            anchorConceptId: 'srv-speculative-decoding',
            createdAt: nowMs - dayMs,
          },
          {
            id: 'demo-msg-s2',
            role: 'assistant',
            providerLabel: 'DeepSeek (Demo Transcript)',
            modelName: 'deepseek-chat',
            content:
              '核心在于 GPU **屋顶线（Roofline）拐点** [S1]：低并发时 Decode 是显存带宽受限，验证 $\\gamma+1$ 个候选 token 白嫖了闲置的 Tensor Core 算力；一旦批大小 $B$ 跨过拐点进入算力受限区，额外验证 FLOPs 直接拉长单步墙钟时间，净收益大幅收窄甚至反减速 [S2]。',
            citedConcepts: [
              {
                conceptId: 'inf-prefill-decode',
                titleEn: 'Prefill vs. Decode Phases & Arithmetic Intensity',
                titleZh: '预填充与解码阶段及算术强度分化',
                moduleId: 'mod-02-llm-inference',
              },
              {
                conceptId: 'srv-speculative-decoding',
                titleEn: 'Speculative Decoding & Lossless Rejection Sampling',
                titleZh: '投机解码与无损拒绝采样',
                moduleId: 'mod-03-serving-frontier',
              },
            ],
            sourceCitations: [
              {
                num: 1,
                label: '预填充与解码阶段及算术强度分化',
                kind: 'concept',
                moduleId: 'mod-02-llm-inference',
                blockId: 'inf-prefill-decode',
                conceptId: 'inf-prefill-decode',
                excerpt: '当算术强度越过屋顶线拐点后，Decode 从显存带宽受限转为算力受限。',
              },
              {
                num: 2,
                label: '投机解码与无损拒绝采样',
                kind: 'concept',
                moduleId: 'mod-03-serving-frontier',
                blockId: 'srv-speculative-decoding',
                conceptId: 'srv-speculative-decoding',
                excerpt: '单次并行验证评估 γ+1 个候选位置，在带宽受限区仅付出约 1 次目标权重 HBM 读取。',
              },
            ],
            telemetry: {
              ttftMs: 310,
              totalMs: 1480,
              promptTokens: 1620,
              completionTokens: 118,
              cachedInputTokens: 1380,
              tokensPerSec: 79.5,
              streamingTps: 79.5,
              usageSource: 'actual',
            },
            cacheDiagnosis: {
              reason: 'hit',
              prefixHash: 'b31e09d4',
            },
            createdAt: nowMs - dayMs + 2200,
          },
        ],
      },
    );

    // Pre-seeded dual-track Personal Memories for AiMemoryDrawer
    aiMemories.push(
      {
        id: 'demo-mem-pref-1',
        courseId: '__global__',
        kind: 'preference',
        title: '偏好先给屋顶线直觉再给公式推导',
        content: '讲解系统优化时先一句话点明算力/带宽瓶颈，再给精确公式和考场反例。',
        conceptIds: [],
        tags: ['讲解风格'],
        origin: 'manual',
        preferenceSlot: 'explanation_style',
        pinned: true,
        enabled: true,
        useCount: 9,
        createdAt: nowMs - 10 * dayMs,
        updatedAt: nowMs - dayMs,
      },
      {
        id: 'demo-mem-misc-1',
        courseId: cid,
        kind: 'misconception',
        title: '计算 GQA KV-Cache 时易误代入 n_q',
        content: '连续两次模考在 KV-Cache 核算题把查询头数 n_q 代入公式，导致结果偏大 G 倍；需强制检查 n_kv 与首项系数 2。',
        conceptIds: ['inf-kv-cache', 'inf-mha-mqa-gqa'],
        tags: ['高频易错', '显存核算'],
        origin: 'auto_distilled',
        sourceQuote: '我又把 GQA 的 32 个 query head 直接乘进去了',
        pinned: true,
        enabled: true,
        useCount: 4,
        createdAt: nowMs - 5 * dayMs,
        updatedAt: nowMs - dayMs,
      },
      {
        id: 'demo-mem-mnem-1',
        courseId: cid,
        kind: 'mnemonic',
        title: '因果掩码防泄密口诀',
        content: '先减无穷后 Softmax，先填零值必泄密（exp(0)=1）。',
        conceptIds: ['attn-causal-mask'],
        tags: ['口诀'],
        origin: 'manual',
        pinned: false,
        enabled: true,
        useCount: 3,
        createdAt: nowMs - 6 * dayMs,
        updatedAt: nowMs - 2 * dayMs,
      },
    );
  }

  // v4.8 Unified 5-Color Custom Legends (neutral by default, customizable up to 10 graphemes)
  const colorLegends: StudyColorLegends = {
    version: 1,
    flag: {
      red: '考前必背坑',
      yellow: '二轮复核',
      green: '已彻底吃透',
      blue: '核心推导',
      purple: '前沿拓展',
    },
    highlight: {
      red: '易错陷阱',
      yellow: '关键定义',
      green: '核心结论',
      blue: '必背公式',
      purple: '架构洞察',
    },
    underline: {
      red: '高频失分点',
      yellow: '边界条件',
      green: '直觉类比',
      blue: '定量推导',
      purple: '口诀锚点',
    },
    updatedAt: nowIso,
  };

  const userSettings: UserSettingRecord[] = [
    {
      key: STUDY_COLOR_LEGENDS_SETTING_KEY,
      scope: 'global',
      kind: STUDY_COLOR_LEGENDS_SETTING_KIND,
      updatedAt: nowIso,
      valueJson: JSON.stringify(colorLegends),
    },
    {
      key: CUSTOM_INLINE_CLOZES_SETTING_KEY,
      scope: 'global',
      kind: CUSTOM_INLINE_CLOZES_SETTING_KIND,
      updatedAt: nowIso,
      valueJson: JSON.stringify(customInlineClozes),
    },
  ];

  return {
    schemaVersion: 1,
    exportedAt: nowIso,
    conceptProgress: mergedConceptProgress,
    fsrsCards: mergedFsrsCards,
    examAttempts: mergedExamAttempts,
    wrongItems: mergedWrongItems,
    examDrafts: [],
    readingPositions: [],
    textHighlights,
    personalCards: [],
    collections: mergedCollections,
    aiMemories,
    aiThreads,
    userSettings,
    fsrsReviewLogs: mergedFsrsReviewLogs,
    dailyStudyStats: mergedDailyStudyStats,
    studyReports: mergedStudyReports,
  };
}

export function isShowcaseDemoEnabled(): boolean {
  if (typeof window !== 'undefined') {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('demo') === '0') return false;
      if (params.get('demo') === '1' || params.get('reset-demo') === '1') return true;
    } catch {
      // ignore
    }
  }
  return import.meta.env.VITE_DEMO_SEED === '1';
}

export async function ensureShowcaseDemoSeeded(
  courses: CompiledCourse[],
  options?: { forceReset?: boolean },
): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (!options?.forceReset && !isShowcaseDemoEnabled()) return false;

  let force = Boolean(options?.forceReset);
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('reset-demo') === '1') force = true;
  } catch {
    // ignore
  }

  try {
    const seededVersion = localStorage.getItem(SHOWCASE_SEED_STORAGE_KEY);
    if (!force && seededVersion === SHOWCASE_SEED_VERSION) {
      return false;
    }
  } catch {
    // ignore storage access issues
  }

  if (force) {
    try {
      await clearBrowserStudyTables();
    } catch {
      // ignore
    }
  }

  const snapshot = buildFullShowcaseSnapshot(courses);
  await replaceAllProgress({
    ...snapshot,
    includedSections: [
      'mastery_notes',
      'flags_collections',
      'fsrs',
      'wrong_exams',
      'ai_threads',
      'ai_memories',
      'prompt_presets',
      'analytics_logs',
    ],
  });

  // Pre-seed v4.8.12 5-color custom question tags across showcase exams & wrong items
  // so visitors can immediately experience tag badges, 5-color filtering & fuzzy combobox search.
  try {
    await seedShowcaseQuestionTags(courses, snapshot);
    invalidateCourseQuestionTagsCache();
  } catch {
    // Non-fatal in restricted storage environments
  }

  // Enable AI thread persistence in demo mode so pre-seeded showcase threads are immediately visible
  try {
    window.sessionStorage.setItem('scholarkit:ai-session-persist-threads:v1', 'true');
    localStorage.setItem(SHOWCASE_SEED_STORAGE_KEY, SHOWCASE_SEED_VERSION);
  } catch {
    // ignore
  }

  return true;
}

async function seedShowcaseQuestionTags(
  courses: CompiledCourse[],
  snapshot: ProgressSnapshot,
): Promise<void> {
  const ordered = orderShowcaseCourses(courses);
  const tagSpecsByCourse: Record<string, Array<{ label: string; color: StudyColor }>> = {
    'ml-transformer-demo': [
      { label: '公式易漏项', color: 'red' },
      { label: '边界条件', color: 'yellow' },
      { label: '高频必考', color: 'green' },
      { label: '显存与带宽', color: 'blue' },
      { label: '易混概念', color: 'purple' },
      { label: '计算陷阱', color: 'red' },
    ],
    'database-systems': [
      { label: '锁与隔离级', color: 'red' },
      { label: '索引边界', color: 'yellow' },
      { label: '核心考点', color: 'green' },
      { label: '执行计划', color: 'blue' },
      { label: '恢复日志', color: 'purple' },
    ],
  };

  for (const course of ordered) {
    const specs = tagSpecsByCourse[course.meta.id];
    if (!specs || specs.length === 0) continue;

    const created: Array<{ id: string }> = [];
    for (const spec of specs) {
      const rec = await upsertQuestionTag(course.meta.id, spec.label, spec.color);
      created.push(rec);
    }
    if (created.length === 0) continue;

    // Collect prioritized question targets: active wrong items first, then flagship exam questions
    const seen = new Set<string>();
    const targets: Array<{ examId: string; questionId: string }> = [];
    for (const w of snapshot.wrongItems) {
      if (w.courseId !== course.meta.id) continue;
      const k = `${w.examId}:${w.questionId}`;
      if (!seen.has(k)) {
        seen.add(k);
        targets.push({ examId: w.examId, questionId: w.questionId });
      }
    }
    for (const exam of course.exams) {
      for (const q of exam.questions.slice(0, 6)) {
        const k = `${exam.id}:${q.id}`;
        if (!seen.has(k)) {
          seen.add(k);
          targets.push({ examId: exam.id, questionId: q.id });
        }
      }
    }

    // Assign graded tag combinations so usage counts descend cleanly across all 5 colors
    const patterns: number[][] = [
      [0, 2],
      [0, 1, 3],
      [0, 4],
      [1, 2],
      [0, 5],
      [2, 3],
      [1, 4],
      [0, 3],
      [2],
      [5, 1],
    ];
    for (let i = 0; i < Math.min(targets.length, patterns.length); i++) {
      const target = targets[i];
      const tagIds = patterns[i]
        .filter((idx) => idx < created.length)
        .map((idx) => created[idx].id);
      if (tagIds.length > 0) {
        await setQuestionTags(course.meta.id, target.examId, target.questionId, tagIds);
      }
    }
  }
}
