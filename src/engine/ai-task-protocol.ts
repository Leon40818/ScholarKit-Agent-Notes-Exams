/**
 * ScholarKit v4.1 Streaming O(Delta) Incremental Protocol Isolator (P0-4).
 *
 * Isolates control protocols (`<<<SK_TASK:image_gen>>>{...}<<<END_SK_TASK>>>` and legacy
 * `<!--sk-image-gen:{...}-->`) directly inside the SSE token stream:
 * - Strictly aware of Markdown fenced code blocks (``` / ~~~) and inline backticks (`...`)
 *   so asking about or quoting protocol syntax inside code NEVER triggers a task or splits fences.
 * - Buffers trailing potential opener prefixes (up to 22 chars) so zero raw protocol characters
 *   leak to rendered prose during token-by-token streaming.
 * - Enforces a 4096-char escape hatch inside `IN_TASK` so an unclosed delimiter from a drifting
 *   model never swallows the rest of the answer.
 * - Repairs minor malformed JSON (smart quotes, trailing commas, unescaped newlines, missing `}`)
 *   and transitions unclosed/unrecoverable tasks on `finalize()` to `malformed` retryable cards.
 */

import { normalizeAspectRatio, type ImageGenDirective } from './ai-image';

export const SK_TASK_OPEN_PREFIX = '<<<SK_TASK:';
export const SK_TASK_CLOSE_TAG = '<<<END_SK_TASK>>>';
export const LEGACY_IMAGE_GEN_OPEN = '<!--sk-image-gen:';
export const LEGACY_IMAGE_GEN_CLOSE = '-->';

const MAX_TASK_BUFFER_CHARS = 4096;
const MAX_HOLD_PREFIX_LEN = 24;

export type IsolatedTaskKind = 'image_gen';

export type IsolatedTaskStatus = 'streaming_spec' | 'ready' | 'malformed';

export interface IsolatedProtocolTask {
  /** Deterministic task slot index within this assistant message (0-based). */
  slotIndex: number;
  kind: IsolatedTaskKind;
  status: IsolatedTaskStatus;
  rawPayload: string;
  directive?: ImageGenDirective;
  errorReason?: string;
}

export interface IsolatorDeltaResult {
  proseDelta: string;
  startedTasks: IsolatedProtocolTask[];
  completedTasks: IsolatedProtocolTask[];
  malformedTasks: IsolatedProtocolTask[];
}

const CLOSE_VARIANT_PATTERNS: readonly RegExp[] = [
  /<<<\s*END_SK_TASK\s*>>>/i,
  /<<<\s*SK_TASK_END\s*>>>/i,
  /<<<\s*\/\s*SK_TASK\s*>>>/i,
  /<<<\s*END_SK_TASK\s*>>/i,
];

function repairAndParseDirectiveJson(rawPayload: string): {
  ok: true;
  directive: ImageGenDirective;
} | {
  ok: false;
  error: string;
} {
  let candidate = rawPayload.trim();
  if (!candidate) {
    return { ok: false, error: 'Empty image generation spec payload' };
  }

  // Extract outer JSON object if extra whitespace/chatter surrounds it
  const firstBrace = candidate.indexOf('{');
  if (firstBrace > 0) {
    candidate = candidate.slice(firstBrace);
  }
  const lastBrace = candidate.lastIndexOf('}');
  if (lastBrace > 0 && lastBrace < candidate.length - 1) {
    candidate = candidate.slice(0, lastBrace + 1);
  }

  const attempts: string[] = [candidate];

  // Repair pass 1: smart quotes, unquoted known keys, trailing commas, raw newlines, missing closing brace
  let repaired = candidate
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/([{,]\s*)(prompt|aspectRatio|aspect_ratio|caption)\s*:/g, '$1"$2":')
    .replace(/,\s*([}\]])/g, '$1')
    .replace(/\r?\n/g, ' ');
  if (repaired.startsWith('{') && !repaired.endsWith('}')) {
    // Check if an unclosed string needs closing before adding `}`
    const quoteCount = (repaired.match(/(?<!\\)"/g) ?? []).length;
    if (quoteCount % 2 === 1) {
      repaired += '"';
    }
    repaired += '}';
  }
  attempts.push(repaired);

  for (const text of attempts) {
    try {
      const parsed = JSON.parse(text) as Record<string, unknown>;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
      const prompt =
        typeof parsed.prompt === 'string' ? parsed.prompt.trim().slice(0, 1200) : '';
      if (!prompt) {
        return { ok: false, error: 'Missing non-empty prompt field' };
      }
      const aspectRatio = normalizeAspectRatio(
        parsed.aspectRatio ?? parsed.aspect_ratio,
        '16:9',
      );
      const caption =
        typeof parsed.caption === 'string' && parsed.caption.trim()
          ? parsed.caption.trim().slice(0, 180)
          : undefined;
      return {
        ok: true,
        directive: { prompt, aspectRatio, caption },
      };
    } catch {
      // try next repair attempt
    }
  }

  // Regex fallback extraction when JSON structure is badly damaged but prompt is recognizable
  const promptMatch = candidate.match(/"prompt"\s*:\s*"((?:\\.|[^"\\])+)"/);
  if (promptMatch?.[1]) {
    const prompt = promptMatch[1].replace(/\\"/g, '"').replace(/\\n/g, ' ').trim().slice(0, 1200);
    if (prompt) {
      const ratioMatch = candidate.match(/"aspectRatio"\s*:\s*"([^"]+)"/i);
      const captionMatch = candidate.match(/"caption"\s*:\s*"((?:\\.|[^"\\])+)"/i);
      return {
        ok: true,
        directive: {
          prompt,
          aspectRatio: normalizeAspectRatio(ratioMatch?.[1], '16:9'),
          caption: captionMatch?.[1]
            ? captionMatch[1].replace(/\\"/g, '"').trim().slice(0, 180)
            : undefined,
        },
      };
    }
  }

  return { ok: false, error: 'Malformed image generation JSON spec' };
}

/**
 * Checks whether `tail` ends with a partial prefix of a known protocol opener.
 * Returns the length of the longest matching prefix to hold back, or 0.
 */
function findHeldOpenerPrefixLength(text: string): number {
  if (!text) return 0;
  const maxCheck = Math.min(text.length, MAX_HOLD_PREFIX_LEN);
  const tail = text.slice(text.length - maxCheck);

  const candidates = [
    '<<<SK_TASK:image_gen>>>',
    '<!--sk-image-gen:',
  ];

  let longest = 0;
  for (let len = 1; len <= tail.length; len++) {
    const suffix = tail.slice(tail.length - len);
    const lower = suffix.toLowerCase();
    for (const opener of candidates) {
      const lowerOpener = opener.toLowerCase();
      if (lower.length < lowerOpener.length && lowerOpener.startsWith(lower)) {
        if (len > longest) longest = len;
      }
    }
    // Also hold back `<!--` followed by spaces before `sk-image-gen:`
    if (/^<!--\s+(?:s(?:k(?:-?(?:i(?:m(?:a(?:g(?:e(?:-?(?:g(?:e(?:n)?)?)?)?)?)?)?)?)?)?)?)?$/i.test(suffix)) {
      if (len > longest) longest = len;
    }
    // Also hold back `<<<` followed by optional whitespace before `SK_TASK`
    if (/^<<<\s*(?:s(?:k(?:_(?:t(?:a(?:s(?:k(?::(?:i(?:m(?:a(?:g(?:e(?:_(?:g(?:e(?:n)?)?)?)?)?)?)?)?)?)?)?)?)?)?)?)?)?$/i.test(suffix)) {
      if (len > longest) longest = len;
    }
  }
  return longest;
}

/**
 * Serializes a canonical `<!--sk-image-gen:{...}-->` marker for clean rendering in `AiMarkdown`
 * without altering existing rendering anchors, while staying strictly validated.
 */
export function formatCanonicalImageDirectiveMarker(directive: ImageGenDirective): string {
  return `<!--sk-image-gen:${JSON.stringify({
    prompt: directive.prompt,
    aspectRatio: directive.aspectRatio,
    ...(directive.caption ? { caption: directive.caption } : {}),
  })}-->`;
}

export interface MalformedImageGenPayload {
  rawPayload: string;
  errorReason: string;
  slotIndex?: number;
}

/**
 * Serializes a retryable malformed task marker so unclosed or damaged image specs
 * survive stream finalization and render as an editable retry card (P0-4).
 */
export function formatMalformedImageDirectiveMarker(
  rawPayload: string,
  errorReason: string,
  slotIndex?: number,
): string {
  return `<!--sk-image-gen-malformed:${JSON.stringify({
    rawPayload: rawPayload.slice(0, 800),
    errorReason: errorReason.slice(0, 200),
    ...(typeof slotIndex === 'number' ? { slotIndex } : {}),
  })}-->`;
}

export function parseMalformedImageDirectiveMarker(line: string): MalformedImageGenPayload | null {
  const m = line.match(/<!--\s*sk-image-gen-malformed\s*:([\s\S]*?)-->/i);
  if (!m?.[1]) return null;
  try {
    const parsed = JSON.parse(m[1]) as Record<string, unknown>;
    const rawPayload = typeof parsed.rawPayload === 'string' ? parsed.rawPayload : '';
    const errorReason =
      typeof parsed.errorReason === 'string' && parsed.errorReason.trim()
        ? parsed.errorReason.trim()
        : 'Malformed image generation spec';
    const slotIndex =
      typeof parsed.slotIndex === 'number' && Number.isInteger(parsed.slotIndex)
        ? parsed.slotIndex
        : undefined;
    return { rawPayload, errorReason, slotIndex };
  } catch {
    return { rawPayload: m[1].trim().slice(0, 800), errorReason: 'Malformed image generation spec' };
  }
}

/**
 * Returns how many trailing characters of `text` should be held back so Markdown
 * fence delimiters (` ``` ` / `~~~`), inline backtick runs (`` `` ``), and closing-fence
 * trailing whitespace are NEVER split across SSE chunk boundaries.
 */
function findHeldMarkdownBoundaryLength(
  text: string,
  activeFenceChar: '`' | '~' | null,
): number {
  if (!text) return 0;

  // Hold trailing run of backticks or tildes (up to 12 chars) so multi-char runs are measured whole
  let run = 0;
  const lastCh = text[text.length - 1];
  if (lastCh === '`' || lastCh === '~') {
    while (run < text.length && run < 12 && text[text.length - 1 - run] === lastCh) {
      run++;
    }
    return run;
  }

  // Inside a fenced block, if the trailing line starts with >=3 fence chars followed only by
  // spaces/tabs (no newline yet), hold the whole candidate closing line until `\n` or non-ws arrives.
  if (activeFenceChar !== null) {
    const lastNl = text.lastIndexOf('\n');
    const tailLine = text.slice(lastNl + 1);
    const closeCandidateRe =
      activeFenceChar === '`' ? /^ {0,3}`{3,}[ \t\r]*$/ : /^ {0,3}~{3,}[ \t\r]*$/;
    if (tailLine.length > 0 && tailLine.length <= 64 && closeCandidateRe.test(tailLine)) {
      return tailLine.length;
    }
  }

  return 0;
}

export class IncrementalProtocolIsolator {
  private state: 'PROSE' | 'IN_TASK' = 'PROSE';
  private proseHold = '';
  private cleanProse = '';

  // Markdown fence & inline backtick tracking (for PROSE mode)
  private atLineStart = true;
  private linePrefixBuf = '';
  private consecutiveNewlines = 0;
  private activeFenceChar: '`' | '~' | null = null;
  private activeFenceLen = 0;
  private inlineBacktickLen = 0;

  // Active task parsing state
  private activeTaskStyle: 'sk_task' | 'legacy_comment' = 'sk_task';
  private activeTaskSlot = 0;
  private activeTaskPayload = '';
  private nextSlotIndex = 0;
  private readonly tasks: IsolatedProtocolTask[] = [];

  private isInProtectedCode(): boolean {
    return this.activeFenceChar !== null || this.inlineBacktickLen > 0;
  }

  /**
   * Advances Markdown code fence & inline backtick state over a chunk whose fence/backtick
   * delimiter runs are guaranteed complete (never split across chunks).
   */
  private advanceMarkdownCodeState(text: string): void {
    let i = 0;
    while (i < text.length) {
      const ch = text[i];

      if (ch === '\n') {
        this.atLineStart = true;
        this.linePrefixBuf = '';
        this.consecutiveNewlines += 1;
        // CommonMark: inline code spans never span across blank-line paragraph breaks.
        if (this.activeFenceChar === null && this.consecutiveNewlines >= 2) {
          this.inlineBacktickLen = 0;
        }
        i++;
        continue;
      }

      if (ch !== '\r') {
        if (this.atLineStart && (ch === ' ' || ch === '\t')) {
          // Whitespace on a blank line still counts toward paragraph separation
        } else {
          this.consecutiveNewlines = 0;
        }
      }

      if (this.atLineStart) {
        if (ch === ' ' && this.linePrefixBuf.length < 3) {
          this.linePrefixBuf += ch;
          i++;
          continue;
        }
        if ((ch === '`' || ch === '~') && this.inlineBacktickLen === 0) {
          let run = 0;
          while (i + run < text.length && text[i + run] === ch) run++;
          if (run >= 3) {
            if (this.activeFenceChar === null) {
              // CommonMark: backtick fence info string cannot contain backticks (else it's inline code)
              let hasBacktickInInfo = false;
              if (ch === '`') {
                let scan = i + run;
                while (scan < text.length && text[scan] !== '\n') {
                  if (text[scan] === '`') {
                    hasBacktickInInfo = true;
                    break;
                  }
                  scan++;
                }
              }
              if (!hasBacktickInInfo) {
                this.activeFenceChar = ch;
                this.activeFenceLen = run;
                this.atLineStart = false;
                i += run;
                continue;
              }
            } else if (this.activeFenceChar === ch && run >= this.activeFenceLen) {
              // Closing fence ONLY if rest of line up to newline is purely whitespace
              let restIdx = i + run;
              let onlyWs = true;
              while (restIdx < text.length && text[restIdx] !== '\n') {
                if (text[restIdx] !== ' ' && text[restIdx] !== '\t' && text[restIdx] !== '\r') {
                  onlyWs = false;
                  break;
                }
                restIdx++;
              }
              if (onlyWs) {
                this.activeFenceChar = null;
                this.activeFenceLen = 0;
                this.atLineStart = false;
                i += run;
                continue;
              }
            }
          }
        }
        this.atLineStart = false;
      }

      // Inline backticks (only tracked outside fenced blocks)
      if (this.activeFenceChar === null && ch === '`') {
        let run = 0;
        while (i + run < text.length && text[i + run] === '`') run++;
        if (this.inlineBacktickLen === 0) {
          this.inlineBacktickLen = run;
        } else if (run === this.inlineBacktickLen) {
          this.inlineBacktickLen = 0;
        }
        i += run;
        continue;
      }

      i++;
    }
  }

  private findFirstOpenerInProse(buf: string): {
    index: number;
    length: number;
    style: 'sk_task' | 'legacy_comment';
  } | null {
    const skRe = /<<<\s*SK_TASK\s*:\s*image_gen\s*>>>/gi;
    const legacyRe = /<!--\s*sk-image-gen\s*:/gi;

    let best: { index: number; length: number; style: 'sk_task' | 'legacy_comment' } | null = null;

    const skMatch = skRe.exec(buf);
    if (skMatch) {
      best = { index: skMatch.index, length: skMatch[0].length, style: 'sk_task' };
    }

    const legacyMatch = legacyRe.exec(buf);
    if (legacyMatch && (!best || legacyMatch.index < best.index)) {
      best = {
        index: legacyMatch.index,
        length: legacyMatch[0].length,
        style: 'legacy_comment',
      };
    }

    return best;
  }

  private findActiveTaskCloser(buf: string): { index: number; length: number } | null {
    if (this.activeTaskStyle === 'legacy_comment') {
      const idx = buf.indexOf(LEGACY_IMAGE_GEN_CLOSE);
      return idx >= 0 ? { index: idx, length: LEGACY_IMAGE_GEN_CLOSE.length } : null;
    }
    for (const pat of CLOSE_VARIANT_PATTERNS) {
      const match = pat.exec(buf);
      if (match) {
        return { index: match.index, length: match[0].length };
      }
    }
    return null;
  }

  /**
   * Processes an incremental SSE chunk in O(delta) amortized time.
   */
  push(delta: string): IsolatorDeltaResult {
    const result: IsolatorDeltaResult = {
      proseDelta: '',
      startedTasks: [],
      completedTasks: [],
      malformedTasks: [],
    };
    if (!delta) return result;

    let input = delta;

    while (input.length > 0) {
      if (this.state === 'PROSE') {
        const combined = this.proseHold + input;
        this.proseHold = '';
        input = '';

        // Scan forward while respecting Markdown code fences & inline backticks
        let cursor = 0;
        let enteredTask = false;

        while (cursor < combined.length) {
          const rest = combined.slice(cursor);
          const opener = this.findFirstOpenerInProse(rest);
          if (!opener) {
            // No full opener found; first hold back any trailing Markdown fence/backtick boundary
            // so multi-char delimiters (```, ````, ~~~, ``) are NEVER split across SSE chunks.
            const remaining = rest;
            const mdHoldLen = findHeldMarkdownBoundaryLength(remaining, this.activeFenceChar);
            if (mdHoldLen > 0) {
              const safeChunk = remaining.slice(0, remaining.length - mdHoldLen);
              if (safeChunk.length > 0) {
                this.advanceMarkdownCodeState(safeChunk);
                result.proseDelta += safeChunk;
                this.cleanProse += safeChunk;
              }
              this.proseHold = remaining.slice(remaining.length - mdHoldLen);
              cursor = combined.length;
              break;
            }

            // Hold back only a potential partial opener prefix when outside protected code
            const tentativeHoldLen = findHeldOpenerPrefixLength(remaining);
            const emitLen = remaining.length - tentativeHoldLen;
            if (emitLen > 0) {
              const safeChunk = remaining.slice(0, emitLen);
              this.advanceMarkdownCodeState(safeChunk);
              result.proseDelta += safeChunk;
              this.cleanProse += safeChunk;
            }
            if (tentativeHoldLen > 0) {
              const held = remaining.slice(emitLen);
              if (this.isInProtectedCode()) {
                // Inside code fence or inline code: flush immediately without holding
                this.advanceMarkdownCodeState(held);
                result.proseDelta += held;
                this.cleanProse += held;
              } else {
                this.proseHold = held;
              }
            }
            cursor = combined.length;
            break;
          }

          // Advance markdown state across prose BEFORE the opener candidate
          const beforeOpener = rest.slice(0, opener.index);
          if (beforeOpener.length > 0) {
            this.advanceMarkdownCodeState(beforeOpener);
            result.proseDelta += beforeOpener;
            this.cleanProse += beforeOpener;
          }

          if (this.isInProtectedCode()) {
            // Opener appears inside a fenced code block or inline backticks -> emit literally!
            const literalOpener = rest.slice(opener.index, opener.index + opener.length);
            this.advanceMarkdownCodeState(literalOpener);
            result.proseDelta += literalOpener;
            this.cleanProse += literalOpener;
            cursor += opener.index + opener.length;
            continue;
          }

          // Valid opener in unprotected prose -> transition to IN_TASK
          this.state = 'IN_TASK';
          this.activeTaskStyle = opener.style;
          this.activeTaskSlot = this.nextSlotIndex++;
          this.activeTaskPayload = '';
          const startedTask: IsolatedProtocolTask = {
            slotIndex: this.activeTaskSlot,
            kind: 'image_gen',
            status: 'streaming_spec',
            rawPayload: '',
          };
          this.tasks.push(startedTask);
          result.startedTasks.push({ ...startedTask });

          // Remaining bytes after opener feed directly into IN_TASK loop
          input = rest.slice(opener.index + opener.length);
          enteredTask = true;
          break;
        }

        if (!enteredTask) break;
      } else {
        // state === 'IN_TASK'
        this.activeTaskPayload += input;
        input = '';

        const closer = this.findActiveTaskCloser(this.activeTaskPayload);
        if (closer) {
          const rawBody = this.activeTaskPayload.slice(0, closer.index);
          const trailingAfterClose = this.activeTaskPayload.slice(closer.index + closer.length);
          const parsed = repairAndParseDirectiveJson(rawBody);
          const taskRecord = this.tasks[this.activeTaskSlot];
          if (parsed.ok) {
            taskRecord.status = 'ready';
            taskRecord.rawPayload = rawBody;
            taskRecord.directive = parsed.directive;
            result.completedTasks.push({ ...taskRecord });
          } else {
            taskRecord.status = 'malformed';
            taskRecord.rawPayload = rawBody;
            taskRecord.errorReason = parsed.error;
            result.malformedTasks.push({ ...taskRecord });
          }
          this.state = 'PROSE';
          this.activeTaskPayload = '';
          input = trailingAfterClose;
          continue;
        }

        // Escape hatch: unclosed task exceeds MAX_TASK_BUFFER_CHARS -> abort task, recover stream
        if (this.activeTaskPayload.length > MAX_TASK_BUFFER_CHARS) {
          const overflow = this.activeTaskPayload;
          const taskRecord = this.tasks[this.activeTaskSlot];
          taskRecord.status = 'malformed';
          taskRecord.rawPayload = overflow.slice(0, 1200);
          taskRecord.errorReason = 'Unclosed image_gen task exceeded 4096-char escape hatch';
          result.malformedTasks.push({ ...taskRecord });
          this.state = 'PROSE';
          this.activeTaskPayload = '';
          // Try to salvage any clear prose after the first double-newline beyond JSON start
          const dblNl = overflow.indexOf('\n\n');
          if (dblNl > 0 && dblNl < overflow.length - 2) {
            input = overflow.slice(dblNl + 2);
            continue;
          }
        }
      }
    }

    return result;
  }

  /**
   * Flushes any held opener prefix and finalizes any unclosed task as `malformed`
   * (or recovers valid JSON if the closing tag was merely truncated at EOF).
   */
  finalize(): IsolatorDeltaResult {
    const result: IsolatorDeltaResult = {
      proseDelta: '',
      startedTasks: [],
      completedTasks: [],
      malformedTasks: [],
    };

    if (this.state === 'PROSE' && this.proseHold) {
      this.advanceMarkdownCodeState(this.proseHold);
      result.proseDelta += this.proseHold;
      this.cleanProse += this.proseHold;
      this.proseHold = '';
    }

    if (this.state === 'IN_TASK') {
      const taskRecord = this.tasks[this.activeTaskSlot];
      const rawBody = this.activeTaskPayload;
      // If EOF truncated only the closing delimiter but JSON is cleanly parseable, recover gracefully
      const recovered = repairAndParseDirectiveJson(rawBody);
      if (recovered.ok && rawBody.trim().endsWith('}')) {
        taskRecord.status = 'ready';
        taskRecord.rawPayload = rawBody;
        taskRecord.directive = recovered.directive;
        result.completedTasks.push({ ...taskRecord });
      } else {
        taskRecord.status = 'malformed';
        taskRecord.rawPayload = rawBody.slice(0, 1200);
        taskRecord.errorReason = recovered.ok
          ? 'Unclosed image_gen task at end of stream'
          : recovered.error;
        result.malformedTasks.push({ ...taskRecord });
      }
      this.state = 'PROSE';
      this.activeTaskPayload = '';
    }

    return result;
  }

  getCleanProse(): string {
    return this.cleanProse;
  }

  getTasks(): readonly IsolatedProtocolTask[] {
    return this.tasks;
  }

  /**
   * Builds canonical persisted markdown combining clean prose + canonical `<!--sk-image-gen:...-->`
   * markers for ready tasks and retryable malformed markers so reloading preserves every card.
   */
  buildPersistedMarkdown(): string {
    const parts: string[] = [];
    const prose = this.cleanProse.trimEnd();
    if (prose) parts.push(prose);
    for (const task of this.tasks) {
      if (task.status === 'ready' && task.directive) {
        parts.push(formatCanonicalImageDirectiveMarker(task.directive));
      } else if (task.status === 'malformed') {
        parts.push(
          formatMalformedImageDirectiveMarker(
            task.rawPayload,
            task.errorReason || 'Malformed image generation spec',
            task.slotIndex,
          ),
        );
      }
    }
    return parts.join('\n\n');
  }
}

export type StripProtocolMode = 'history' | 'copy' | 'preview';

/**
 * Strips ScholarKit task/media protocol blocks outside Markdown code fences & inline backticks
 * so multi-turn conversation history, clipboard copy, and thread previews are never polluted.
 */
export function stripTaskProtocols(content: string, mode: StripProtocolMode = 'history'): string {
  if (!content) return '';

  const lines = content.split('\n');
  const outLines: string[] = [];
  let activeFenceChar: '`' | '~' | null = null;
  let activeFenceLen = 0;

  // Walk fenced code blocks cleanly; only strip outside fences
  let proseChunk: string[] = [];

  const flushProseChunk = () => {
    if (proseChunk.length === 0) return;
    const raw = proseChunk.join('\n');
    proseChunk = [];
    outLines.push(stripInlineProtectedProse(raw, mode));
  };

  for (const line of lines) {
    const fenceMatch = line.match(/^ {0,3}(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      const ch = marker[0] as '`' | '~';
      if (activeFenceChar === null) {
        flushProseChunk();
        activeFenceChar = ch;
        activeFenceLen = marker.length;
        outLines.push(line);
        continue;
      } else if (
        activeFenceChar === ch &&
        marker.length >= activeFenceLen &&
        line.slice(fenceMatch[0].length).trim() === ''
      ) {
        activeFenceChar = null;
        activeFenceLen = 0;
        outLines.push(line);
        continue;
      }
    }
    if (activeFenceChar !== null) {
      outLines.push(line);
    } else {
      proseChunk.push(line);
    }
  }
  flushProseChunk();

  return outLines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function formatStrippedReplacement(rawJson: string, mode: StripProtocolMode): string {
  if (mode === 'preview') return '';
  const parsed = repairAndParseDirectiveJson(rawJson);
  const label = parsed.ok ? parsed.directive.caption || parsed.directive.prompt.slice(0, 80) : '';
  if (mode === 'history') {
    return label ? `[Generated illustration: ${label}]` : '[Generated illustration]';
  }
  // mode === 'copy'
  return label ? `> [Illustration: ${label}]` : '';
}

function stripInlineProtectedProse(raw: string, mode: StripProtocolMode): string {
  // Split around inline backtick spans so protocol mentions inside `...` are preserved verbatim
  const segments = raw.split(/(`+[^`]*?`+)/g);
  return segments
    .map((seg, idx) => {
      if (idx % 2 === 1) return seg; // inline code span
      let s = seg;
      s = s.replace(
        /<<<\s*SK_TASK\s*:\s*image_gen\s*>>>([\s\S]*?)(?:<<<\s*(?:END_SK_TASK|SK_TASK_END|\/SK_TASK)\s*>>>?|$)/gi,
        (_m, body: string) => formatStrippedReplacement(body, mode),
      );
      s = s.replace(/<!--\s*sk-image-gen-malformed\s*:([\s\S]*?)-->/gi, () =>
        mode === 'history' ? '[Malformed illustration spec omitted]' : '',
      );
      s = s.replace(/<!--\s*sk-image-gen\s*:([\s\S]*?)-->/gi, (_m, body: string) =>
        formatStrippedReplacement(body, mode),
      );
      s = s.replace(/<<<\s*SK_MEDIA\s*:([^>]+)>>>/gi, () =>
        mode === 'history' ? '[Referenced web media gallery]' : '',
      );
      return s;
    })
    .join('');
}

/**
 * Extracts validated `M1..M12` / `V1..V6` media IDs from `<<<SK_MEDIA:M1,V1>>>`
 * and `![caption](sk-media:M1)` references in an assistant response.
 */
export function extractReferencedSkMediaIds(markdown: string): string[] {
  if (!markdown) return [];
  const ids: string[] = [];
  const seen = new Set<string>();
  const addId = (raw: string) => {
    const clean = raw.trim().toUpperCase();
    if (!/^(?:M(?:[1-9]|1[0-2])|V[1-6])$/.test(clean)) return;
    if (seen.has(clean)) return;
    seen.add(clean);
    ids.push(clean);
  };

  // Strip fenced blocks first so examples inside code fences don't pull media cards
  const unfenced = markdown.replace(/(^|\n) {0,3}(`{3,}|~{3,})[\s\S]*?\n {0,3}\2[ \t]*(?=\n|$)/g, '$1');

  const blockRe = /<<<\s*SK_MEDIA\s*:\s*([^>]+?)\s*>>>/gi;
  let m: RegExpExecArray | null;
  while ((m = blockRe.exec(unfenced)) !== null) {
    for (const token of m[1].split(/[,，\s]+/)) {
      addId(token);
    }
  }

  const inlineRe = /!\[[^\]]*\]\(\s*sk-media:([A-Za-z0-9_-]+)\s*\)/gi;
  while ((m = inlineRe.exec(unfenced)) !== null) {
    addId(m[1]);
  }

  return ids;
}
