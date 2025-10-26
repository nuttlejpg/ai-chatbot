import { MathAst, mathAstSchema } from './schemas';

export type ParserRole = 'statement' | 'assumption' | 'goal' | 'unknown';

export const parserSystemPrompt = `You are a deterministic mathematical syntax parser. Your task is to convert natural-language or informal mathematical text into a structured JSON syntax tree. Always return valid JSON that conforms to the provided schema. Do not include explanations or commentary.`;

const schemaShape: MathAst = {
  kind: 'MathAst',
  statements: [],
  assumptions: [],
  goals: [],
};

export const parserJsonInstructions = `JSON schema (TypeScript style):
{
  "kind": "MathAst",
  "statement"?: Statement,
  "statements": Statement[],
  "assumptions": Assumption[],
  "goals": Goal[]
}

Statement can be one of:
- { "kind": "EquationStatement", "relation": "=", "left": Expression, "right": Expression }
- { "kind": "InequalityStatement", "relation": "<" | ">" | "<=" | ">=", "left": Expression, "right": Expression }
- { "kind": "LogicalStatement", "operator": "and" | "or" | "implies" | "iff", "operands": Statement[] }
- { "kind": "NegationStatement", "statement": Statement }
- { "kind": "QuantifiedStatement", "quantifier": "forall" | "exists", "variable": string, "domain"?: string, "statement": Statement }
- { "kind": "PredicateStatement", "name": string, "args": Expression[] }
- { "kind": "ExpressionStatement", "expression": Expression }

Expression nodes include:
- { "kind": "NumberLiteral", "value": number, "raw": string }
- { "kind": "Identifier", "name": string }
- { "kind": "StringLiteral", "value": string }
- { "kind": "UnaryExpression", "operator": "+" | "-" | "not", "argument": Expression }
- { "kind": "BinaryExpression", "operator": "+" | "-" | "*" | "/" | "^" | "and" | "or" | "xor" | "implies" | "iff", "left": Expression, "right": Expression }
- { "kind": "FunctionCall", "name": string, "args": Expression[] }
- { "kind": "Grouping", "expression": Expression }

Assumption:
{ "kind": "Assumption", "statement": Statement, "raw": string, "label"?: string, "scope"?: "local" | "global" }

Goal:
{ "kind": "Goal", "statement": Statement, "raw": string, "label"?: string }
`;

export const parserOutputReminder =
  'Return JSON only. Do not wrap the JSON in markdown fences. Do not add comments or explanations.';

export interface BuildParserPromptOptions {
  input: string;
  normalized?: string | null;
  role?: ParserRole;
}

export function buildParserPrompt({
  input,
  normalized,
  role = 'unknown',
}: BuildParserPromptOptions) {
  const roleLine = role === 'unknown' ? '' : `Segment role: ${role}.`;
  const normalizedSection = normalized ? `Normalized input: ${normalized}` : '';

  return [
    parserSystemPrompt,
    parserJsonInstructions,
    roleLine,
    normalizedSection,
    'Original input:',
    input,
    parserOutputReminder,
  ]
    .filter(Boolean)
    .join('\n\n');
}

// Utility to ensure prompt updates stay consistent with schema.
export function assertParserPromptSchemaIntegrity() {
  mathAstSchema.parse(schemaShape);
}
