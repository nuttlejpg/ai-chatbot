import { z } from 'zod';

import { parserIssueSchema } from './errors';

export const unaryOperators = ['+', '-', 'not'] as const;
export type UnaryOperator = (typeof unaryOperators)[number];

export const binaryOperators = [
  '+',
  '-',
  '*',
  '/',
  '^',
  'and',
  'or',
  'xor',
  'implies',
  'iff',
] as const;
export type BinaryOperator = (typeof binaryOperators)[number];

export const relationOperators = ['=', '<', '>', '<=', '>='] as const;
export type RelationOperator = (typeof relationOperators)[number];

export const logicalOperators = ['and', 'or', 'implies', 'iff'] as const;
export type LogicalOperator = (typeof logicalOperators)[number];

const numberLiteralSchema = z.object({
  kind: z.literal('NumberLiteral'),
  value: z.number(),
  raw: z.string(),
});

const identifierSchema = z.object({
  kind: z.literal('Identifier'),
  name: z.string(),
});

const stringLiteralSchema = z.object({
  kind: z.literal('StringLiteral'),
  value: z.string(),
});

const unaryExpressionSchema: z.ZodType<UnaryExpression> = z.lazy(() =>
  z.object({
    kind: z.literal('UnaryExpression'),
    operator: z.enum(unaryOperators),
    argument: expressionSchema,
  }),
);

const binaryExpressionSchema: z.ZodType<BinaryExpression> = z.lazy(() =>
  z.object({
    kind: z.literal('BinaryExpression'),
    operator: z.enum(binaryOperators),
    left: expressionSchema,
    right: expressionSchema,
  }),
);

const functionCallSchema: z.ZodType<FunctionCallExpression> = z.lazy(() =>
  z.object({
    kind: z.literal('FunctionCall'),
    name: z.string(),
    args: z.array(expressionSchema),
  }),
);

const groupingExpressionSchema: z.ZodType<GroupingExpression> = z.lazy(() =>
  z.object({
    kind: z.literal('Grouping'),
    expression: expressionSchema,
  }),
);

export const expressionSchema: z.ZodType<Expression> = z.lazy(() =>
  z.union([
    numberLiteralSchema,
    identifierSchema,
    stringLiteralSchema,
    unaryExpressionSchema,
    binaryExpressionSchema,
    functionCallSchema,
    groupingExpressionSchema,
  ]),
);

const equationStatementSchema: z.ZodType<EquationStatement> = z.lazy(() =>
  z.object({
    kind: z.literal('EquationStatement'),
    relation: z.literal('='),
    left: expressionSchema,
    right: expressionSchema,
  }),
);

const inequalityStatementSchema: z.ZodType<InequalityStatement> = z.lazy(() =>
  z.object({
    kind: z.literal('InequalityStatement'),
    relation: z.enum(['<', '>', '<=', '>=']),
    left: expressionSchema,
    right: expressionSchema,
  }),
);

const logicalStatementSchema: z.ZodType<LogicalStatement> = z.lazy(() =>
  z.object({
    kind: z.literal('LogicalStatement'),
    operator: z.enum(logicalOperators),
    operands: z.array(statementSchema).min(2),
  }),
);

const negationStatementSchema: z.ZodType<NegationStatement> = z.lazy(() =>
  z.object({
    kind: z.literal('NegationStatement'),
    statement: statementSchema,
  }),
);

const quantifiedStatementSchema: z.ZodType<QuantifiedStatement> = z.lazy(() =>
  z.object({
    kind: z.literal('QuantifiedStatement'),
    quantifier: z.enum(['forall', 'exists']),
    variable: z.string(),
    domain: z.string().optional(),
    statement: statementSchema,
  }),
);

const predicateStatementSchema: z.ZodType<PredicateStatement> = z.lazy(() =>
  z.object({
    kind: z.literal('PredicateStatement'),
    name: z.string(),
    args: z.array(expressionSchema),
  }),
);

const expressionStatementSchema: z.ZodType<ExpressionStatement> = z.lazy(() =>
  z.object({
    kind: z.literal('ExpressionStatement'),
    expression: expressionSchema,
  }),
);

export const statementSchema: z.ZodType<Statement> = z.lazy(() =>
  z.union([
    equationStatementSchema,
    inequalityStatementSchema,
    logicalStatementSchema,
    negationStatementSchema,
    quantifiedStatementSchema,
    predicateStatementSchema,
    expressionStatementSchema,
  ]),
);

const baseClauseSchema = z.object({
  statement: statementSchema,
  label: z.string().optional(),
  raw: z.string(),
});

export const assumptionSchema = baseClauseSchema.extend({
  kind: z.literal('Assumption'),
  scope: z.enum(['global', 'local']).optional(),
});

export const goalSchema = baseClauseSchema.extend({
  kind: z.literal('Goal'),
});

export const mathAstMetadataSchema = z.object({
  source: z.enum(['mathjs', 'llm', 'logic', 'mixed']).optional(),
  tokens: z.array(z.string()).optional(),
  normalizedSegments: z.array(z.string()).optional(),
  issues: z.array(parserIssueSchema).optional(),
});

export const mathAstSchema = z.object({
  kind: z.literal('MathAst'),
  statement: statementSchema.optional(),
  statements: z.array(statementSchema).default([]),
  assumptions: z.array(assumptionSchema).default([]),
  goals: z.array(goalSchema).default([]),
  metadata: mathAstMetadataSchema.optional(),
});

export type NumberLiteral = z.infer<typeof numberLiteralSchema>;
export type IdentifierExpression = z.infer<typeof identifierSchema>;
export type StringLiteral = z.infer<typeof stringLiteralSchema>;
export type UnaryExpression = z.infer<typeof unaryExpressionSchema>;
export type BinaryExpression = z.infer<typeof binaryExpressionSchema>;
export type FunctionCallExpression = z.infer<typeof functionCallSchema>;
export type GroupingExpression = z.infer<typeof groupingExpressionSchema>;
export type Expression = z.infer<typeof expressionSchema>;
export type EquationStatement = z.infer<typeof equationStatementSchema>;
export type InequalityStatement = z.infer<typeof inequalityStatementSchema>;
export type LogicalStatement = z.infer<typeof logicalStatementSchema>;
export type NegationStatement = z.infer<typeof negationStatementSchema>;
export type QuantifiedStatement = z.infer<typeof quantifiedStatementSchema>;
export type PredicateStatement = z.infer<typeof predicateStatementSchema>;
export type ExpressionStatement = z.infer<typeof expressionStatementSchema>;
export type Statement = z.infer<typeof statementSchema>;
export type Assumption = z.infer<typeof assumptionSchema>;
export type Goal = z.infer<typeof goalSchema>;
export type MathAst = z.infer<typeof mathAstSchema>;
