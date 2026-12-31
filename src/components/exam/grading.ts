import type { CompiledQuestion, CompiledQuestionPart } from '@schema/index';
import type { QuestionResponse } from '@/engine/db';
import { isObjectiveType, normalizeAnswerText } from '@/lib/utils';

function roundMarks(val: number): number {
  return Math.round(val * 100) / 100;
}

export function matchesAcceptedAnswer(
  rawInput: string,
  acceptedAnswers: string[],
  caseSensitive = false,
): boolean {
  if (!rawInput.trim()) return false;
  if (caseSensitive) {
    const got = rawInput.trim().replace(/\s+/g, ' ');
    return acceptedAnswers.some((a) => a.trim().replace(/\s+/g, ' ') === got);
  }
  const gotNorm = normalizeAnswerText(rawInput);
  return acceptedAnswers.some((a) => normalizeAnswerText(a) === gotNorm);
}

export function hasQuestionAnswer(
  q: CompiledQuestion,
  r?: QuestionResponse,
): boolean {
  if (!r) return false;
  if (r.submitted) return true;
  if (isObjectiveType(q.type)) {
    return Boolean(r.selectedKeys && r.selectedKeys.length > 0);
  }
  if (q.parts && q.parts.length > 0) {
    const hasPartDraft = Object.values(r.partDrafts ?? {}).some((v) => Boolean(v?.trim()));
    const hasPartFill = Object.values(r.partFillValues ?? {}).some((v) => Boolean(v?.trim()));
    const hasPartBlanks = Object.values(r.partBlankValues ?? {}).some((blankMap) =>
      Object.values(blankMap ?? {}).some((v) => Boolean(v?.trim())),
    );
    return hasPartDraft || hasPartFill || hasPartBlanks;
  }
  if (q.type === 'fill_blank') {
    if (q.blanks && q.blanks.length > 0) {
      return Object.values(r.blankValues ?? {}).some((v) => Boolean(v?.trim()));
    }
    return Boolean(r.fillText?.trim());
  }
  return Boolean(r.draftText?.trim());
}

function gradeFillBlankPart(
  part: CompiledQuestionPart,
  resp: QuestionResponse,
): { earned: number; results: Record<string, boolean> } {
  if (part.blanks && part.blanks.length > 0) {
    const values = resp.partBlankValues?.[part.id] ?? {};
    const results: Record<string, boolean> = {};
    let earned = 0;
    for (const blank of part.blanks) {
      const ok = matchesAcceptedAnswer(
        values[blank.id] ?? '',
        blank.acceptedAnswers,
        blank.caseSensitive,
      );
      results[blank.id] = ok;
      if (ok) earned += blank.marks;
    }
    return { earned: roundMarks(earned), results };
  }
  const raw = resp.partFillValues?.[part.id] ?? '';
  const ok = matchesAcceptedAnswer(raw, part.acceptedAnswers ?? [], false);
  return {
    earned: ok ? part.marks : 0,
    results: { single: ok },
  };
}

export function evaluateQuestion(
  q: CompiledQuestion,
  resp: QuestionResponse,
): QuestionResponse {
  if (isObjectiveType(q.type)) {
    const expected = [...(q.answer || [])].sort();
    const got = [...(resp.selectedKeys || [])].sort();
    const isCorrect =
      expected.length === got.length && expected.every((val, i) => val === got[i]);
    return {
      ...resp,
      submitted: true,
      isCorrect,
      earnedMarks: isCorrect ? q.marks : 0,
    };
  }

  // Multi-part big question (composite or structured short_answer/code_trace)
  if (q.parts && q.parts.length > 0) {
    const partEarnedMarks: Record<string, number> = { ...(resp.partEarnedMarks ?? {}) };
    const partBlankResults: Record<string, Record<string, boolean>> = {
      ...(resp.partBlankResults ?? {}),
    };
    let totalEarned = 0;

    for (const part of q.parts) {
      if (part.kind === 'fill_blank') {
        const graded = gradeFillBlankPart(part, resp);
        partBlankResults[part.id] = graded.results;
        partEarnedMarks[part.id] = graded.earned;
        totalEarned += graded.earned;
      } else {
        const checkedIds = resp.partCheckedRubricIds?.[part.id] ?? [];
        const rubricEarned = roundMarks(
          (part.rubric ?? [])
            .filter((item) => checkedIds.includes(item.id))
            .reduce((sum, item) => sum + item.marks, 0),
        );
        partEarnedMarks[part.id] = rubricEarned;
        totalEarned += rubricEarned;
      }
    }

    totalEarned = roundMarks(totalEarned);
    const allAutoFill = q.parts.every((p) => p.kind === 'fill_blank');
    const isCorrect = allAutoFill
      ? totalEarned >= q.marks - 0.001
      : totalEarned >= q.marks * 0.75;

    return {
      ...resp,
      submitted: true,
      partBlankResults,
      partEarnedMarks,
      earnedMarks: totalEarned,
      isCorrect,
    };
  }

  // Multi-blank or legacy single-blank fill_blank
  if (q.type === 'fill_blank') {
    if (q.blanks && q.blanks.length > 0) {
      const blankValues = resp.blankValues ?? {};
      const blankResults: Record<string, boolean> = {};
      let earned = 0;
      for (const blank of q.blanks) {
        const ok = matchesAcceptedAnswer(
          blankValues[blank.id] ?? '',
          blank.acceptedAnswers,
          blank.caseSensitive,
        );
        blankResults[blank.id] = ok;
        if (ok) earned += blank.marks;
      }
      earned = roundMarks(earned);
      return {
        ...resp,
        submitted: true,
        blankResults,
        earnedMarks: earned,
        isCorrect: earned >= q.marks - 0.001,
      };
    }

    const isCorrect = matchesAcceptedAnswer(resp.fillText || '', q.acceptedAnswers || [], false);
    return {
      ...resp,
      submitted: true,
      isCorrect,
      earnedMarks: isCorrect ? q.marks : 0,
    };
  }

  // Flat subjective question: preserve user's checked rubric marks if any
  const earned = roundMarks(resp.earnedMarks ?? 0);
  return {
    ...resp,
    submitted: true,
    earnedMarks: earned,
    isCorrect: earned >= q.marks * 0.75,
  };
}

export function updatePartRubricSelection(
  q: CompiledQuestion,
  resp: QuestionResponse,
  partId: string,
  rubricId: string,
): Partial<QuestionResponse> {
  const prevChecked = resp.partCheckedRubricIds?.[partId] ?? [];
  const nextPartIds = prevChecked.includes(rubricId)
    ? prevChecked.filter((id) => id !== rubricId)
    : [...prevChecked, rubricId];

  const nextAllChecked: Record<string, string[]> = {
    ...(resp.partCheckedRubricIds ?? {}),
    [partId]: nextPartIds,
  };

  const nextResp: QuestionResponse = {
    ...resp,
    partCheckedRubricIds: nextAllChecked,
  };
  const evaluated = evaluateQuestion(q, nextResp);
  return {
    partCheckedRubricIds: nextAllChecked,
    partBlankResults: evaluated.partBlankResults,
    partEarnedMarks: evaluated.partEarnedMarks,
    earnedMarks: evaluated.earnedMarks,
    isCorrect: evaluated.isCorrect,
    rubricSelfGraded: true,
    submitted: true,
  };
}
