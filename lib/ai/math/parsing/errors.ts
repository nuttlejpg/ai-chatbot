import { z } from 'zod';

export const parserIssueSchema = z.object({
  stage: z.enum(['tokenize', 'normalize', 'llm', 'logic', 'validate']),
  message: z.string(),
  fragment: z.string().optional(),
  details: z.unknown().optional(),
});

export type ParserIssue = z.infer<typeof parserIssueSchema>;

export class MathParsingError extends Error {
  public readonly issues: ParserIssue[];

  constructor(message: string, issues: ParserIssue[]) {
    super(message);
    this.name = 'MathParsingError';
    this.issues = issues;
  }
}

export function toParserIssue(
  stage: ParserIssue['stage'],
  message: string,
  fragment?: string,
  details?: unknown,
): ParserIssue {
  return {
    stage,
    message,
    fragment,
    details,
  };
}
