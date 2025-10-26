import { toParserIssue, type ParserIssue } from './errors';
import { type Expression, type Statement, statementSchema } from './schemas';
import {
  findTopLevelRelation,
  parseExpressionFromTokens,
  tokenizeInput,
  tokensToText,
} from './normalize';

export interface LogicParseResult {
  ok: boolean;
  statement?: Statement;
  normalized?: string;
  tokens?: string[];
  issue?: ParserIssue;
}

export function parseLogicalStatement(input: string): LogicParseResult {
  const trimmed = input.trim();

  if (!trimmed) {
    return {
      ok: false,
      issue: toParserIssue('logic', 'Empty logical segment.', input),
    };
  }

  const tokenization = tokenizeInput(trimmed);
  const { tokens } = tokenization;

  if (tokens.length === 0) {
    return {
      ok: false,
      issue: toParserIssue('logic', 'Unable to extract logical tokens.', input),
    };
  }

  const statement = parseLogicalTokens(tokens);

  if (!statement) {
    return {
      ok: false,
      issue: toParserIssue('logic', 'Input did not match logical grammar.', input),
    };
  }

  return {
    ok: true,
    statement,
    tokens,
    normalized: tokensToText(tokens),
  };
}

function parseLogicalTokens(tokens: string[]): Statement | null {
  const stripped = stripWrappingParens(tokens);
  if (stripped.length === 0) return null;

  const loweredFirst = stripped[0].toLowerCase();

  if (loweredFirst === 'forall' || loweredFirst === 'exists') {
    return parseQuantified(stripped);
  }

  const implication = splitByOperators(stripped, ['->', '=>', 'implies']);
  if (implication) {
    const operands = implication.parts.map((part) => parseLogicalTokens(part) ?? parseAsRelation(part));
    if (operands.every(Boolean)) {
      const validatedOperands = operands as Statement[];
      return statementSchema.parse({
        kind: 'LogicalStatement',
        operator: 'implies',
        operands: validatedOperands,
      });
    }
  }

  const iff = splitByOperators(stripped, ['iff']);
  if (iff) {
    const operands = iff.parts.map((part) => parseLogicalTokens(part) ?? parseAsRelation(part));
    if (operands.every(Boolean)) {
      return statementSchema.parse({
        kind: 'LogicalStatement',
        operator: 'iff',
        operands: operands as Statement[],
      });
    }
  }

  const andSplit = splitByOperators(stripped, ['and']);
  if (andSplit) {
    const operands = andSplit.parts.map((part) => parseLogicalTokens(part) ?? parseAsRelation(part));
    if (operands.every(Boolean)) {
      return statementSchema.parse({
        kind: 'LogicalStatement',
        operator: 'and',
        operands: operands as Statement[],
      });
    }
  }

  const orSplit = splitByOperators(stripped, ['or']);
  if (orSplit) {
    const operands = orSplit.parts.map((part) => parseLogicalTokens(part) ?? parseAsRelation(part));
    if (operands.every(Boolean)) {
      return statementSchema.parse({
        kind: 'LogicalStatement',
        operator: 'or',
        operands: operands as Statement[],
      });
    }
  }

  if (loweredFirst === 'not') {
    const remainder = stripped.slice(1);
    const operand = parseLogicalTokens(remainder) ?? parseAsRelation(remainder);
    if (operand) {
      return statementSchema.parse({
        kind: 'NegationStatement',
        statement: operand,
      });
    }
  }

  const relation = findTopLevelRelation(stripped);
  if (relation) {
    const relationStatement = parseAsRelation(stripped);
    if (relationStatement) {
      return relationStatement;
    }
  }

  return parsePredicate(stripped);
}

function parseQuantified(tokens: string[]): Statement | null {
  if (tokens.length < 3) {
    return null;
  }

  const quantifier = tokens[0].toLowerCase();
  const variable = tokens[1];
  let domain: string | undefined;
  let bodyStart = 2;

  const next = tokens[2]?.toLowerCase();

  if (next === 'in') {
    domain = tokens[3];
    bodyStart = 4;
  } else if (tokens[2] === ':' || tokens[2] === ',') {
    bodyStart = 3;
  }

  const bodyTokens = tokens.slice(bodyStart);

  if (bodyTokens.length === 0) {
    return null;
  }

  const bodyStatement = parseLogicalTokens(bodyTokens) ?? parseAsRelation(bodyTokens);

  if (!bodyStatement) {
    return null;
  }

  return statementSchema.parse({
    kind: 'QuantifiedStatement',
    quantifier: quantifier === 'forall' ? 'forall' : 'exists',
    variable,
    domain,
    statement: bodyStatement,
  });
}

function parseAsRelation(tokens: string[] | string): Statement | null {
  const textTokens = Array.isArray(tokens) ? tokens : tokenizeInput(tokens).tokens;

  const relation = findTopLevelRelation(textTokens);
  if (!relation) {
    const expression = parseExpressionSafe(textTokens);
    if (!expression) return null;
    return statementSchema.parse({
      kind: 'ExpressionStatement',
      expression,
    });
  }

  const leftTokens = textTokens.slice(0, relation.index);
  const rightTokens = textTokens.slice(relation.index + 1);

  if (leftTokens.length === 0 || rightTokens.length === 0) {
    return null;
  }

  const left = parseExpressionSafe(leftTokens);
  const right = parseExpressionSafe(rightTokens);

  if (!left || !right) {
    return null;
  }

  const statement = relation.relation === '='
    ? {
        kind: 'EquationStatement' as const,
        relation: '=',
        left,
        right,
      }
    : {
        kind: 'InequalityStatement' as const,
        relation: relation.relation,
        left,
        right,
      };

  return statementSchema.parse(statement);
}

function parsePredicate(tokens: string[]): Statement | null {
  if (tokens.length === 1) {
    const [token] = tokens;
    const expression = parseExpressionSafe([token]);
    if (!expression) return null;
    return statementSchema.parse({
      kind: 'ExpressionStatement',
      expression,
    });
  }

  if (tokens.length >= 3 && tokens[1] === '(' && tokens[tokens.length - 1] === ')') {
    const name = tokens[0];
    const argTokens = tokens.slice(2, -1);
    const args = splitArguments(argTokens).map(parseExpressionSafe);

    if (args.some((arg) => !arg)) {
      return null;
    }

    return statementSchema.parse({
      kind: 'PredicateStatement',
      name,
      args: args as Expression[],
    });
  }

  return null;
}

function parseExpressionSafe(tokens: string[]): Expression | null {
  try {
    return parseExpressionFromTokens(tokens);
  } catch (error) {
    return null;
  }
}

function stripWrappingParens(tokens: string[]) {
  let start = 0;
  let end = tokens.length;

  while (start < end && tokens[start] === '(' && tokens[end - 1] === ')') {
    const slice = tokens.slice(start, end);
    let depth = 0;
    let wraps = true;

    for (let index = 0; index < slice.length; index += 1) {
      const token = slice[index];

      if (token === '(') depth += 1;
      else if (token === ')') depth -= 1;

      if (depth === 0 && index < slice.length - 1) {
        wraps = false;
        break;
      }
    }

    if (!wraps) {
      break;
    }

    start += 1;
    end -= 1;
  }

  return tokens.slice(start, end);
}

function splitByOperators(tokens: string[], operators: ReadonlyArray<string>) {
  const parts: string[][] = [];
  let depth = 0;
  let start = 0;
  let matchOperator: string | null = null;

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];

    if (token === '(') {
      depth += 1;
      continue;
    }

    if (token === ')') {
      depth = Math.max(0, depth - 1);
      continue;
    }

    if (depth > 0) continue;

    if (operators.includes(token)) {
      if (!matchOperator) {
        matchOperator = token;
      }

      parts.push(tokens.slice(start, index));
      start = index + 1;
    }
  }

  if (!matchOperator) {
    return null;
  }

  parts.push(tokens.slice(start));

  if (parts.some((segment) => segment.length === 0)) {
    return null;
  }

  return {
    operator: matchOperator,
    parts,
  };
}

function splitArguments(tokens: string[]): string[][] {
  const args: string[][] = [];
  let depth = 0;
  let current: string[] = [];

  for (const token of tokens) {
    if (token === ',' && depth === 0) {
      args.push(current);
      current = [];
      continue;
    }

    if (token === '(') depth += 1;
    else if (token === ')') depth = Math.max(0, depth - 1);

    current.push(token);
  }

  if (current.length > 0) {
    args.push(current);
  }

  return args.filter((segment) => segment.length > 0);
}
