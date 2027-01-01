import { CheckIcon, CopyIcon, TriangleAlertIcon } from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';

import { useStreamedText } from '../ai/use-streamed-text';
import { Button } from '../button';

export type CodeBlockLanguage = 'ts' | 'tsx' | 'css' | 'json';

export type CodeBlockProps = {
  code: string;
  /** Names the block in its header. One the tokenizer knows is coloured; any other is plain. */
  language?: string;
  /** File name shown in the header bar, e.g. `churn.ts`. Omitted entirely when absent. */
  filename?: string;
  /** Reveals `code` line by line via `useStreamedText` instead of rendering it whole. */
  streaming?: boolean;
  /** Notified with the full `code` string after a successful copy-to-clipboard. */
  onCopy?: (code: string) => void;
  /** What else the block offers, before its copy button. */
  actions?: ReactNode;
};

type CodeTokenKind = 'comment' | 'string' | 'keyword' | 'number' | 'plain';

export type CodeToken = {
  text: string;
  kind: CodeTokenKind;
};

const LANGUAGE_LABEL: Record<CodeBlockLanguage, string> = {
  ts: 'TypeScript',
  tsx: 'TSX',
  css: 'CSS',
  json: 'JSON',
};

// Minimal regex tokenizer for the gallery's three languages — no dependency on the
// Shiki instance @pierre/diffs ships, since that only runs inside its own worker pool
// wired to diff review (see PierreWorkerPool.tsx) and isn't importable standalone here.
const TS_KEYWORDS = [
  'const',
  'let',
  'var',
  'function',
  'return',
  'if',
  'else',
  'for',
  'while',
  'do',
  'import',
  'export',
  'from',
  'default',
  'interface',
  'type',
  'extends',
  'implements',
  'class',
  'new',
  'async',
  'await',
  'try',
  'catch',
  'finally',
  'throw',
  'switch',
  'case',
  'break',
  'continue',
  'public',
  'private',
  'protected',
  'readonly',
  'static',
  'void',
  'null',
  'undefined',
  'true',
  'false',
  'this',
  'super',
  'typeof',
  'instanceof',
  'in',
  'of',
  'enum',
  'namespace',
  'declare',
  'as',
  'is',
  'keyof',
  'never',
  'unknown',
  'any',
  'string',
  'number',
  'boolean',
  'object',
  'symbol',
  'bigint',
];

const CSS_KEYWORDS = [
  'important',
  'inherit',
  'initial',
  'unset',
  'none',
  'auto',
  'flex',
  'grid',
  'block',
  'inline',
  'absolute',
  'relative',
  'fixed',
  'sticky',
  'solid',
  'dashed',
  'dotted',
  'center',
  'pointer',
  'hidden',
  'transparent',
  'currentColor',
];

type TokenRule = { kind: CodeTokenKind; pattern: string };

const TS_RULES: TokenRule[] = [
  { kind: 'comment', pattern: '//.*' },
  { kind: 'comment', pattern: '/\\*.*?\\*/' },
  { kind: 'string', pattern: '`(?:\\\\.|[^`\\\\])*`' },
  { kind: 'string', pattern: '"(?:\\\\.|[^"\\\\])*"' },
  { kind: 'string', pattern: "'(?:\\\\.|[^'\\\\])*'" },
  { kind: 'number', pattern: '\\b\\d+(?:\\.\\d+)?\\b' },
  { kind: 'keyword', pattern: `\\b(?:${TS_KEYWORDS.join('|')})\\b` },
];

const RULES: Record<CodeBlockLanguage, TokenRule[]> = {
  ts: TS_RULES,
  tsx: TS_RULES,
  css: [
    { kind: 'comment', pattern: '/\\*.*?\\*/' },
    { kind: 'string', pattern: '"(?:\\\\.|[^"\\\\])*"' },
    { kind: 'string', pattern: "'(?:\\\\.|[^'\\\\])*'" },
    { kind: 'keyword', pattern: '@[a-zA-Z-]+' },
    {
      kind: 'number',
      pattern: '-?\\b\\d+(?:\\.\\d+)?(?:px|rem|em|%|vh|vw|ms|s|fr|deg)?\\b',
    },
    { kind: 'keyword', pattern: `\\b(?:${CSS_KEYWORDS.join('|')})\\b` },
  ],
  json: [
    { kind: 'string', pattern: '"(?:\\\\.|[^"\\\\])*"' },
    { kind: 'number', pattern: '-?\\b\\d+(?:\\.\\d+)?\\b' },
    { kind: 'keyword', pattern: '\\b(?:true|false|null)\\b' },
  ],
};

const isKnown = (language: string | undefined): language is CodeBlockLanguage =>
  language !== undefined && Object.hasOwn(RULES, language);

const COMPILED_RULES = new Map<CodeBlockLanguage, RegExp>();

// Builds (and caches) a single alternation regex for a language's rules, one named
// capture group per rule so a match can be traced back to its token kind.
function compiledRule(language: CodeBlockLanguage): RegExp {
  const cached = COMPILED_RULES.get(language);
  if (cached) return cached;
  const rules = RULES[language];
  const source = rules
    .map((rule, index) => `(?<g${String(index)}>${rule.pattern})`)
    .join('|');
  const regex = new RegExp(source, 'g');
  COMPILED_RULES.set(language, regex);
  return regex;
}

/** Splits one line of source into comment/string/keyword/number/plain runs for a
 * language the gallery covers (ts, tsx, css, json). Pure and line-scoped — a `/* *\/`
 * block comment spanning multiple lines is only recognized within a single line. */
export function tokenizeLine(
  line: string,
  language: CodeBlockLanguage
): CodeToken[] {
  if (line === '') return [];

  const rules = RULES[language];
  const regex = compiledRule(language);
  regex.lastIndex = 0;

  const tokens: CodeToken[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(line)) !== null) {
    if (match.index > cursor) {
      tokens.push({ text: line.slice(cursor, match.index), kind: 'plain' });
    }
    const groupIndex = Object.entries(match.groups ?? {}).findIndex(
      ([, value]) => value !== undefined
    );
    const kind =
      groupIndex === -1 ? 'plain' : (rules[groupIndex]?.kind ?? 'plain');
    tokens.push({ text: match[0], kind });
    cursor = match.index + match[0].length;
  }
  if (cursor < line.length) {
    tokens.push({ text: line.slice(cursor), kind: 'plain' });
  }
  return tokens;
}

/** Reduces a `useStreamedText` reveal to whole completed lines only — a line that's
 * still mid-type stays hidden rather than flickering partial text, so the block reads
 * as lines arriving one at a time. Once `shown` catches up to `code`, every line
 * (including a trailing one with no newline) is returned. */
export function revealedLines(code: string, shown: string): string[] {
  if (shown.length >= code.length) return code.split('\n');
  // The last split segment is always either a still-typing partial line or the
  // not-yet-started next line (when `shown` ends exactly on a newline) — either way
  // it isn't a completed line yet, so drop it.
  const lines = shown.split('\n');
  lines.pop();
  return lines;
}

const TOKEN_CLASS: Record<CodeTokenKind, string> = {
  comment: 'text-muted-foreground',
  string: 'text-green',
  keyword: 'text-primary',
  number: 'text-[var(--violet)]',
  plain: '',
};

// How long "Copied" (or "Couldn't copy") stays swapped in before the button reverts to "Copy".
const COPIED_RESET_MS = 1500;

// Past these the code is shown uncoloured: on a line full of unclosed quotes or comments
// the tokenizer's time grows with the square of its length.
const MAX_COLOURED_LINE = 2_000;
const MAX_COLOURED_CODE = 50_000;

// Characters that draw nothing or reorder what is drawn, so the code would read as
// something else than what a copy pastes: controls (but tab and newline), direction
// marks, zero-width spaces and Unicode tags. Not the zero-width joiners, which emoji
// and several scripts need.
const HIDDEN =
  // eslint-disable-next-line no-control-regex
  /((?:[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\ufeff]|[\u{e0000}-\u{e007f}])+)/u;

/** `text` with its hidden characters written out (`U+202E`). */
function withHiddenShown(text: string): ReactNode {
  const parts = text.split(HIDDEN);
  if (parts.length === 1) return text;
  return parts.map((part, index) =>
    index % 2 === 0 ? (
      part
    ) : (
      <span
        key={index}
        title="Hidden characters, copied with the code"
        className="bg-state-waiting-surface text-state-waiting rounded-[3px] px-0.5"
      >
        {Array.from(part, (c) => `U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`).join(' ')}
      </span>
    )
  );
}

function colouredLine(line: string, language: CodeBlockLanguage): ReactNode {
  return tokenizeLine(line, language).map((token, index) => (
    <span key={index} className={TOKEN_CLASS[token.kind]}>
      {withHiddenShown(token.text)}
    </span>
  ));
}

/** Framed source snippet: mono filename + language label header with a copy button,
 * and a `font-mono` body whose long lines wrap. The wrapping is CSS alone; what is copied
 * is `code`, and characters in it that would not show are written out. `streaming` reveals `code` one completed line at a time (via
 * `useStreamedText`), each line fading in on arrival — skipped entirely under reduced
 * motion. Matches the showcase's "Code Block" primitive. */
export function CodeBlock({
  code,
  language,
  filename,
  streaming = false,
  onCopy,
  actions,
}: CodeBlockProps) {
  // A bare carriage return pastes as a new line, so it shows as one.
  const source = useMemo(() => code.replace(/\r\n?/g, '\n'), [code]);
  const shown = useStreamedText(source, { enabled: streaming });
  const hidden = useMemo(() => HIDDEN.test(source), [source]);
  const lines = useMemo(() => {
    const colour = isKnown(language) && source.length <= MAX_COLOURED_CODE;
    return (streaming ? revealedLines(source, shown) : source.split('\n')).map((line) =>
      colour && line.length <= MAX_COLOURED_LINE ? colouredLine(line, language) : withHiddenShown(line)
    );
  }, [source, shown, streaming, language]);

  const [result, setResult] = useState<'copied' | 'failed' | null>(null);
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    return () => {
      if (resetTimer.current) clearTimeout(resetTimer.current);
    };
  }, []);

  async function handleCopy() {
    let ok = true;
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      ok = false;
    }
    if (ok) onCopy?.(code);
    setResult(ok ? 'copied' : 'failed');
    if (resetTimer.current) clearTimeout(resetTimer.current);
    resetTimer.current = setTimeout(() => {
      setResult(null);
    }, COPIED_RESET_MS);
  }

  const lineClassName = streaming
    ? 'opacity-100 transition-opacity duration-300 ease-out-expo starting:opacity-0 motion-reduce:transition-none'
    : undefined;

  const says = result === 'copied' ? 'Copied' : result === 'failed' ? "Couldn't copy" : null;

  return (
    <div className="bg-surface-inset rounded-card shadow-hairline w-full overflow-hidden">
      <div className="border-border flex flex-wrap items-center justify-end gap-x-1 gap-y-1 border-b px-3 py-2">
        <span className="mr-auto flex min-w-0 items-baseline gap-2">
          {filename !== undefined && (
            <span className="text-foreground truncate font-mono text-[12px] font-medium">
              {filename}
            </span>
          )}
          <span className="text-muted-foreground min-w-0 truncate text-[11.5px]">
            {isKnown(language) ? LANGUAGE_LABEL[language] : language}
          </span>
          {hidden && (
            <span className="text-state-waiting min-w-0 truncate text-[11.5px]">Hidden characters</span>
          )}
        </span>
        {actions}
        <Button
          variant="ghost"
          size="xs"
          aria-label={says ?? 'Copy code'}
          onClick={() => void handleCopy()}
        >
          {result === 'copied' ? (
            <CheckIcon aria-hidden className="text-green" />
          ) : result === 'failed' ? (
            <TriangleAlertIcon aria-hidden className="text-red" />
          ) : (
            <CopyIcon aria-hidden />
          )}
          {says ?? 'Copy'}
        </Button>
        <span role="status" className="sr-only">
          {says}
        </span>
      </div>
      <pre className="px-3 py-2.5">
        <code className="text-foreground block font-mono text-[12px] leading-[1.55] [overflow-wrap:anywhere] whitespace-pre-wrap">
          {lines.map((line, index) => (
            <span key={index} className={lineClassName}>
              {line}
              {index < lines.length - 1 && '\n'}
            </span>
          ))}
        </code>
      </pre>
    </div>
  );
}
