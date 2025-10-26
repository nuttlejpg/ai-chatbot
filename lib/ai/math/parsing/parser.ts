import type { MathMode } from '@/lib/math/types';

import { MathParsingError, toParserIssue, type ParserIssue } from './errors';
import { parseLogicalStatement } from './logic';
import { translateWithLlm, type LlmAdapter } from './llm-translator';
import {
  type Assumption,
  type Goal,
  type MathAst,
  type Statement,
  assumptionSchema,
  goalSchema,
  mathAstSchema,
  statementSchema,
} from './schemas';
import { normalizeSegment } from './normalize';

export type SegmentRole = 'assumption' | 'goal' | 'statement';
export type ParseSource = 'mathjs' | 'llm' | 'logic';

export interface ParseOptions {
  mode?: MathMode;
  llm?: LlmAdapter;
  allowLlm?: boolean;
  signal?: AbortSignal;
}

export interface ParsedSegment {
  role: SegmentRole;
  raw: string;
  source: ParseSource;
  statement: Statement;
  normalized?: string;
  tokens?: string[];
}

export interface ParseSuccess {
  ok: true;
  ast: MathAst;
  segments: ParsedSegment[];
  issues: ParserIssue[];
}

export interface ParseFailure {
  ok: false;
  issues: ParserIssue[];
}

export type ParseResult = ParseSuccess | ParseFailure;

interface SegmentDescriptor {
  role: SegmentRole;
  raw: string;
  content: string;
}

interface SegmentParseOutcome {
  ok: boolean;
  source?: ParseSource;
  statement?: Statement;
  normalized?: string;
  tokens?: string[];
  issues: ParserIssue[];
}

export async function parseMathInput(
  input: string,
  options: ParseOptions = {},
): Promise<ParseResult> {
  const trimmed = input.trim();

  if (!trimmed) {
    return {
      ok: false,
      issues: [toParserIssue('tokenize', 'Input is empty.')],
    };
  }

  const segments = splitIntoSegments(trimmed);

  if (segments.length === 0) {
    return {
      ok: false,
      issues: [toParserIssue('tokenize', 'No parsable content detected.', input)],
    };
  }

  const successes: ParsedSegment[] = [];
  const issues: ParserIssue[] = [];
  const sources = new Set<ParseSource>();
  const normalizedSegments: string[] = [];
  const tokens: string[] = [];

  for (const segment of segments) {
    const result = await parseSegment(segment, options);

    issues.push(...result.issues);

    if (!result.ok || !result.statement || !result.source) {
      continue;
    }

    const statement = statementSchema.parse(result.statement);

    const parsedSegment: ParsedSegment = {
      role: segment.role,
      raw: segment.raw,
      source: result.source,
      statement,
      normalized: result.normalized,
      tokens: result.tokens,
    };

    successes.push(parsedSegment);
    sources.add(result.source);

    if (result.normalized) {
      normalizedSegments.push(result.normalized);
    }

    if (result.tokens) {
      tokens.push(...result.tokens);
    }
  }

  if (successes.length === 0) {
    return {
      ok: false,
      issues: issues.length
        ? issues
        : [toParserIssue('normalize', 'Unable to parse input.', input)],
    };
  }

  const astCandidate = buildAstFromSegments(successes);

  const metadataSource = sources.size === 1 ? [...sources][0] : 'mixed';

  const ast = mathAstSchema.parse({
    ...astCandidate,
    metadata: {
      source: metadataSource,
      normalizedSegments: normalizedSegments.length
        ? normalizedSegments
        : undefined,
      tokens: tokens.length ? tokens : undefined,
      issues: issues.length ? issues : undefined,
    },
  });

  return {
    ok: true,
    ast,
    segments: successes,
    issues,
  };
}

function splitIntoSegments(input: string): SegmentDescriptor[] {
  const rawSegments = input
    .split(/\n|;/)
    .map((segment) => segment.trim())
    .filter(Boolean);

  return rawSegments.map((raw) => {
    const lower = raw.toLowerCase();

    if (lower.startsWith('assume ')) {
      return {
        role: 'assumption' as const,
        raw,
        content: raw.replace(/^assume\s*/i, '').replace(/^[:,-]\s*/, ''),
      };
    }

    if (lower.startsWith('given ')) {
      return {
        role: 'assumption' as const,
        raw,
        content: raw.replace(/^given\s*/i, '').replace(/^[:,-]\s*/, ''),
      };
    }

    if (lower.startsWith('goal')) {
      return {
        role: 'goal' as const,
        raw,
        content: raw.replace(/^goal\s*/i, '').replace(/^[:,-]\s*/, ''),
      };
    }

    if (lower.startsWith('prove ') || lower.startsWith('show ')) {
      return {
        role: 'goal' as const,
        raw,
        content: raw.replace(/^(prove|show)\s*/i, '').replace(/^[:,-]\s*/, ''),
      };
    }

    return {
      role: 'statement' as const,
      raw,
      content: raw.replace(/^[:,-]\s*/, ''),
    };
  });
}

async function parseSegment(
  segment: SegmentDescriptor,
  options: ParseOptions,
): Promise<SegmentParseOutcome> {
  const issues: ParserIssue[] = [];
  const { content } = segment;

  const normalization = normalizeSegment(content);

  if (normalization.ok) {
    const { result } = normalization;
    const statement = result.statement ?? {
      kind: 'ExpressionStatement' as const,
      expression: result.expression!,
    };

    return {
      ok: true,
      source: 'mathjs',
      statement,
      normalized: result.normalized,
      tokens: result.tokens,
      issues,
    };
  }

  issues.push(normalization.issue);

  const likelyLogic = isLikelyLogical(content);

  if (likelyLogic) {
    const logical = parseLogicalStatement(content);
    if (logical.issue) {
      issues.push(logical.issue);
    }

    if (logical.ok && logical.statement) {
      return {
        ok: true,
        source: 'logic',
        statement: logical.statement,
        normalized: logical.normalized,
        tokens: logical.tokens,
        issues,
      };
    }
  }

  if (options.llm && options.allowLlm !== false) {
    try {
      const llmResult = await translateWithLlm({
        input: content,
        llm: options.llm,
        mode: options.mode,
        normalized: null,
        role: mapRoleToParserRole(segment.role),
        signal: options.signal,
      });

      const statement = extractStatementFromAst(
        llmResult.ast,
        segment.role,
      );

      if (statement) {
        return {
          ok: true,
          source: 'llm',
          statement,
          normalized: llmResult.ast.metadata?.normalizedSegments?.[0],
          tokens: llmResult.ast.metadata?.tokens,
          issues,
        };
      }
    } catch (error) {
      if (error instanceof MathParsingError) {
        issues.push(...error.issues);
      } else {
        issues.push(
          toParserIssue(
            'llm',
            error instanceof Error ? error.message : 'LLM translation failed.',
            content,
          ),
        );
      }
    }
  }

  if (!likelyLogic) {
    const logical = parseLogicalStatement(content);
    if (logical.issue) {
      issues.push(logical.issue);
    }

    if (logical.ok && logical.statement) {
      return {
        ok: true,
        source: 'logic',
        statement: logical.statement,
        normalized: logical.normalized,
        tokens: logical.tokens,
        issues,
      };
    }
  }

  return {
    ok: false,
    issues,
  };
}

function buildAstFromSegments(segments: ParsedSegment[]): MathAst {
  const statements: Statement[] = [];
  const assumptions: Assumption[] = [];
  const goals: Goal[] = [];

  for (const segment of segments) {
    if (segment.role === 'assumption') {
      const assumption = assumptionSchema.parse({
        kind: 'Assumption' as const,
        statement: segment.statement,
        raw: segment.raw,
        scope: 'global',
      });
      assumptions.push(assumption);
      continue;
    }

    if (segment.role === 'goal') {
      const goal = goalSchema.parse({
        kind: 'Goal' as const,
        statement: segment.statement,
        raw: segment.raw,
      });
      goals.push(goal);
      continue;
    }

    statements.push(segment.statement);
  }

  const ast: MathAst = {
    kind: 'MathAst',
    statements,
    assumptions,
    goals,
  };

  if (statements.length > 0) {
    (ast as { statement: Statement }).statement = statements[0];
  }

  return ast;
}

function isLikelyLogical(content: string): boolean {
  const lower = content.toLowerCase();
  return (
    lower.includes('forall') ||
    lower.includes('exists') ||
    lower.includes(' iff ') ||
    lower.includes('->') ||
    lower.includes('=>') ||
    lower.includes(' implies ') ||
    /\b(and|or|not)\b/.test(lower)
  );
}

function extractStatementFromAst(
  ast: MathAst,
  role: SegmentRole,
): Statement | null {
  if (role === 'assumption') {
    const assumption = ast.assumptions?.[0];
    if (assumption) return assumption.statement;
  }

  if (role === 'goal') {
    const goal = ast.goals?.[0];
    if (goal) return goal.statement;
  }

  if (ast.statement) {
    return ast.statement;
  }

  if (ast.statements.length > 0) {
    return ast.statements[0];
  }

  if (ast.assumptions.length > 0) {
    return ast.assumptions[0].statement;
  }

  if (ast.goals.length > 0) {
    return ast.goals[0].statement;
  }

  return null;
}

function mapRoleToParserRole(role: SegmentRole) {
  switch (role) {
    case 'assumption':
      return 'assumption' as const;
    case 'goal':
      return 'goal' as const;
    default:
      return 'statement' as const;
  }
}
