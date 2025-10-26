import { create, all, type MathNode, type OperatorNode } from 'mathjs';

import { toParserIssue, type ParserIssue } from './errors';
import {
  type Expression,
  type Statement,
  binaryOperators,
  expressionSchema,
  relationOperators,
  statementSchema,
} from './schemas';

const math = create(all, {});

const relationSet = new Set(relationOperators);
const openingBrackets = new Set(['(', '[', '{']);
const closingBrackets = new Set([')', ']', '}']);
const operatorTokens = new Set(['+', '-', '*', '/', '^', ',', ';', ':']);

const TOKEN_REGEX =
  /forall|exists|and|or|not|iff|->|=>|<=|>=|!=|==|=|[,;:(){}\[\]^*/+-]|\\|\d*\.\d+|\d+|[A-Za-z_][A-Za-z0-9_]*|\S/g;

export interface TokenizationResult {
  raw: string;
  tokens: string[];
  normalized: string;
}

export interface NormalizationResult {
  tokens: string[];
  normalized: string;
  source: 'mathjs';
  expression?: Expression;
  statement?: Statement;
}

export type NormalizationOutcome =
  | { ok: true; result: NormalizationResult }
  | { ok: false; issue: ParserIssue };

export function preprocessInput(input: string): string {
  if (!input) return '';

  let output = input
    .replace(/\u2212/g, '-')
    .replace(/\u2013|\u2014/g, '-')
    .replace(/\u00d7/g, '*')
    .replace(/\u22c5/g, '*')
    .replace(/\u2062/g, '')
    .replace(/\u00b7/g, '*');

  output = output
    .replace(/\\left\s*/g, '')
    .replace(/\\right\s*/g, '')
    .replace(/\\cdot/g, '*')
    .replace(/\\times/g, '*')
    .replace(/\\angle/g, 'angle')
    .replace(/\\sin/g, 'sin')
    .replace(/\\cos/g, 'cos')
    .replace(/\\tan/g, 'tan');

  output = output.replace(/\\sqrt\s*\{([^{}]+)\}/g, 'sqrt($1)');

  let previous: string;
  do {
    previous = output;
    output = output.replace(/\\frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, '($1)/($2)');
  } while (previous !== output);

  output = output
    .replace(/\^\s*\{([^{}]+)\}/g, '^($1)')
    .replace(/_\s*\{([^{}]+)\}/g, '_($1)');

  output = output.replace(/\\([A-Za-z]+)/g, '$1');

  output = output
    .replace(/[\u00a0\s]+/g, ' ')
    .replace(/\s*,/g, ',')
    .replace(/,\s+/g, ', ')
    .trim();

  return output;
}

export function tokenizeInput(input: string): TokenizationResult {
  const raw = preprocessInput(input);
  const tokens = extractTokens(raw);
  const withMultiplication = injectImplicitMultiplication(tokens);
  const normalized = tokensToText(withMultiplication);

  return {
    raw,
    tokens: withMultiplication,
    normalized,
  };
}

function extractTokens(input: string): string[] {
  const tokens: string[] = [];
  const regex = new RegExp(TOKEN_REGEX);
  let match: RegExpExecArray | null;

  while ((match = regex.exec(input)) !== null) {
    const token = match[0];

    if (token === '\\') {
      continue;
    }

    tokens.push(token);
  }

  return tokens;
}

function isNumberToken(token: string) {
  return /^\d*(?:\.\d+)?$/.test(token) && token.length > 0;
}

function isIdentifierToken(token: string) {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(token);
}

function injectImplicitMultiplication(tokens: string[]) {
  if (tokens.length === 0) return tokens;

  const result: string[] = [];

  for (let i = 0; i < tokens.length; i += 1) {
    const current = tokens[i];
    result.push(current);

    const next = tokens[i + 1];
    if (!next) continue;

    if (operatorTokens.has(current) || operatorTokens.has(next)) continue;

    if (relationSet.has(current) || relationSet.has(next)) continue;

    if (current === ',' || next === ',') continue;

    const currentIsClosing = closingBrackets.has(current);
    const nextIsOpening = openingBrackets.has(next);

    if (nextIsOpening) {
      if (isNumberToken(current) || currentIsClosing) {
        result.push('*');
      }
      continue;
    }

    const nextIsIdentifier = isIdentifierToken(next);
    const nextIsNumber = isNumberToken(next);

    if (!nextIsIdentifier && !nextIsNumber) {
      continue;
    }

    if (currentIsClosing) {
      result.push('*');
      continue;
    }

    const currentIsIdentifier = isIdentifierToken(current);
    const currentIsNumber = isNumberToken(current);

    if (currentIsNumber && nextIsIdentifier) {
      result.push('*');
      continue;
    }

    if (currentIsIdentifier && (nextIsIdentifier || nextIsNumber)) {
      result.push('*');
    }
  }

  return result;
}

export function tokensToText(tokens: string[]): string {
  if (tokens.length === 0) return '';

  let text = tokens.join(' ');
  text = text.replace(/\s+([,;:(){}\[\]])/g, '$1');
  text = text.replace(/([(){}\[\]])\s+/g, '$1');
  text = text.replace(/\s+/g, ' ');
  return text.trim();
}

export function normalizeSegment(input: string): NormalizationOutcome {
  try {
    const { tokens, normalized } = tokenizeInput(input);

    if (tokens.length === 0) {
      return {
        ok: false,
        issue: toParserIssue('tokenize', 'No tokens extracted from input.', input),
      };
    }

    const relation = findTopLevelRelation(tokens);

    if (relation) {
      const leftTokens = tokens.slice(0, relation.index);
      const rightTokens = tokens.slice(relation.index + 1);

      if (leftTokens.length === 0 || rightTokens.length === 0) {
        return {
          ok: false,
          issue: toParserIssue(
            'normalize',
            'Relation operator must separate two expressions.',
            input,
          ),
        };
      }

      const left = expressionSchema.parse(parseExpressionFromTokens(leftTokens));
      const right = expressionSchema.parse(parseExpressionFromTokens(rightTokens));

      const relationToken = relation.relation;
      const statement: Statement = relationToken === '='
        ? {
            kind: 'EquationStatement',
            relation: '=',
            left,
            right,
          }
        : {
            kind: 'InequalityStatement',
            relation: relationToken,
            left,
            right,
          };

      const validated = statementSchema.parse(statement);

      return {
        ok: true,
        result: {
          tokens,
          normalized,
          source: 'mathjs',
          statement: validated,
        },
      };
    }

    const expression = expressionSchema.parse(parseExpressionFromTokens(tokens));

    return {
      ok: true,
      result: {
        tokens,
        normalized,
        source: 'mathjs',
        expression,
      },
    };
  } catch (error) {
    return {
      ok: false,
      issue: toParserIssue(
        'normalize',
        error instanceof Error ? error.message : 'Failed to normalize input.',
        input,
        error instanceof Error ? { name: error.name } : undefined,
      ),
    };
  }
}

export function parseExpressionFromTokens(tokens: string[]): Expression {
  const expressionText = tokensToText(tokens);
  const node = math.parse(expressionText);
  const expression = mathNodeToExpression(node);
  return expressionSchema.parse(expression);
}

export function findTopLevelRelation(tokens: string[]) {
  let depth = 0;

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];

    if (openingBrackets.has(token)) {
      depth += 1;
      continue;
    }

    if (closingBrackets.has(token)) {
      depth = Math.max(0, depth - 1);
      continue;
    }

    if (depth > 0) continue;

    if (relationSet.has(token as (typeof relationOperators)[number])) {
      return {
        index,
        relation: token as (typeof relationOperators)[number],
      };
    }
  }

  return null;
}

function mathNodeToExpression(node: MathNode): Expression {
  if ((node as any).isParenthesisNode) {
    const inner = mathNodeToExpression((node as any).content as MathNode);
    return {
      kind: 'Grouping',
      expression: inner,
    };
  }

  if ((node as any).isConstantNode) {
    const constantNode = node as any;
    const rawValue: string = constantNode.value;
    const valueType: string | undefined = constantNode.valueType;

    if (valueType === 'number') {
      return {
        kind: 'NumberLiteral',
        value: Number.parseFloat(rawValue),
        raw: rawValue,
      };
    }

    if (valueType === 'string') {
      return {
        kind: 'StringLiteral',
        value: rawValue,
      };
    }

    if (valueType === 'boolean') {
      return {
        kind: 'Identifier',
        name: rawValue,
      };
    }

    if (Number.isFinite(Number(rawValue))) {
      return {
        kind: 'NumberLiteral',
        value: Number.parseFloat(rawValue),
        raw: rawValue,
      };
    }

    return {
      kind: 'Identifier',
      name: rawValue,
    };
  }

  if ((node as any).isSymbolNode) {
    const symbolNode = node as any;
    return {
      kind: 'Identifier',
      name: symbolNode.name as string,
    };
  }

  if ((node as any).isFunctionNode) {
    const functionNode = node as any;
    const args = (functionNode.args as MathNode[]).map((arg) =>
      mathNodeToExpression(arg),
    );

    const name = functionNode.fn ? functionNode.fn.name : functionNode.name;

    return {
      kind: 'FunctionCall',
      name: String(name),
      args,
    };
  }

  if ((node as any).isOperatorNode) {
    const operatorNode = node as OperatorNode;

    const args = operatorNode.args.map((arg) => mathNodeToExpression(arg));

    if (args.length === 1) {
      const operator = mapUnaryOperator(operatorNode);
      return {
        kind: 'UnaryExpression',
        operator,
        argument: args[0],
      };
    }

    if (args.length >= 2) {
      const operator = mapBinaryOperator(operatorNode.op);
      return args.slice(1).reduce<Expression>((left, right) => {
        return {
          kind: 'BinaryExpression',
          operator,
          left,
          right,
        };
      }, args[0]);
    }
  }

  throw new Error(`Unsupported mathjs node type: ${node.type}`);
}

function mapUnaryOperator(node: OperatorNode) {
  if (node.fn === 'unaryMinus') return '-';
  if (node.fn === 'unaryPlus') return '+';
  if (node.op === '-') return '-';
  if (node.op === '+') return '+';
  if (node.op === 'not') return 'not';
  return '-';
}

function mapBinaryOperator(op: string) {
  if ((binaryOperators as ReadonlyArray<string>).includes(op)) {
    return op as (typeof binaryOperators)[number];
  }

  switch (op) {
    case '^':
      return '^';
    case '*':
      return '*';
    case '/':
      return '/';
    case '+':
      return '+';
    case '-':
      return '-';
    default:
      throw new Error(`Unsupported operator: ${op}`);
  }
}

export function ensureStatement(node: NormalizationResult): Statement {
  if (node.statement) {
    return node.statement;
  }

  if (!node.expression) {
    throw new Error('Normalization result lacks both statement and expression.');
  }

  return statementSchema.parse({
    kind: 'ExpressionStatement',
    expression: node.expression,
  });
}
