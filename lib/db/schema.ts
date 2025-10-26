import type { InferInsertModel, InferSelectModel } from 'drizzle-orm';
import {
  boolean,
  foreignKey,
  index,
  integer,
  json,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

export const user = pgTable('User', {
  id: uuid('id').primaryKey().notNull().defaultRandom(),
  email: varchar('email', { length: 64 }).notNull(),
  password: varchar('password', { length: 64 }),
});

export type User = InferSelectModel<typeof user>;

export const chat = pgTable('Chat', {
  id: uuid('id').primaryKey().notNull().defaultRandom(),
  createdAt: timestamp('createdAt').notNull(),
  title: text('title').notNull(),
  userId: uuid('userId')
    .notNull()
    .references(() => user.id),
  visibility: varchar('visibility', { enum: ['public', 'private'] })
    .notNull()
    .default('private'),
});

export type Chat = InferSelectModel<typeof chat>;

// DEPRECATED: The following schema is deprecated and will be removed in the future.
// Read the migration guide at https://chat-sdk.dev/docs/migration-guides/message-parts
export const messageDeprecated = pgTable('Message', {
  id: uuid('id').primaryKey().notNull().defaultRandom(),
  chatId: uuid('chatId')
    .notNull()
    .references(() => chat.id),
  role: varchar('role').notNull(),
  content: json('content').notNull(),
  createdAt: timestamp('createdAt').notNull(),
});

export type MessageDeprecated = InferSelectModel<typeof messageDeprecated>;

export const message = pgTable('Message_v2', {
  id: uuid('id').primaryKey().notNull().defaultRandom(),
  chatId: uuid('chatId')
    .notNull()
    .references(() => chat.id),
  role: varchar('role').notNull(),
  parts: json('parts').notNull(),
  attachments: json('attachments').notNull(),
  createdAt: timestamp('createdAt').notNull(),
});

export type DBMessage = InferSelectModel<typeof message>;

// DEPRECATED: The following schema is deprecated and will be removed in the future.
// Read the migration guide at https://chat-sdk.dev/docs/migration-guides/message-parts
export const voteDeprecated = pgTable(
  'Vote',
  {
    chatId: uuid('chatId')
      .notNull()
      .references(() => chat.id),
    messageId: uuid('messageId')
      .notNull()
      .references(() => messageDeprecated.id),
    isUpvoted: boolean('isUpvoted').notNull(),
  },
  (table) => {
    return {
      pk: primaryKey({ columns: [table.chatId, table.messageId] }),
    };
  },
);

export type VoteDeprecated = InferSelectModel<typeof voteDeprecated>;

export const vote = pgTable(
  'Vote_v2',
  {
    chatId: uuid('chatId')
      .notNull()
      .references(() => chat.id),
    messageId: uuid('messageId')
      .notNull()
      .references(() => message.id),
    isUpvoted: boolean('isUpvoted').notNull(),
  },
  (table) => {
    return {
      pk: primaryKey({ columns: [table.chatId, table.messageId] }),
    };
  },
);

export type Vote = InferSelectModel<typeof vote>;

export const document = pgTable(
  'Document',
  {
    id: uuid('id').notNull().defaultRandom(),
    createdAt: timestamp('createdAt').notNull(),
    title: text('title').notNull(),
    content: text('content'),
    kind: varchar('text', { enum: ['text', 'code', 'image', 'sheet'] })
      .notNull()
      .default('text'),
    userId: uuid('userId')
      .notNull()
      .references(() => user.id),
  },
  (table) => {
    return {
      pk: primaryKey({ columns: [table.id, table.createdAt] }),
    };
  },
);

export type Document = InferSelectModel<typeof document>;

export const suggestion = pgTable(
  'Suggestion',
  {
    id: uuid('id').notNull().defaultRandom(),
    documentId: uuid('documentId').notNull(),
    documentCreatedAt: timestamp('documentCreatedAt').notNull(),
    originalText: text('originalText').notNull(),
    suggestedText: text('suggestedText').notNull(),
    description: text('description'),
    isResolved: boolean('isResolved').notNull().default(false),
    userId: uuid('userId')
      .notNull()
      .references(() => user.id),
    createdAt: timestamp('createdAt').notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.id] }),
    documentRef: foreignKey({
      columns: [table.documentId, table.documentCreatedAt],
      foreignColumns: [document.id, document.createdAt],
    }),
  }),
);

export type Suggestion = InferSelectModel<typeof suggestion>;

export const stream = pgTable(
  'Stream',
  {
    id: uuid('id').notNull().defaultRandom(),
    chatId: uuid('chatId').notNull(),
    createdAt: timestamp('createdAt').notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.id] }),
    chatRef: foreignKey({
      columns: [table.chatId],
      foreignColumns: [chat.id],
    }),
  }),
);

export type Stream = InferSelectModel<typeof stream>;

export const mathAgentSessionModeEnum = pgEnum('math_agent_session_mode', [
  'autonomous',
  'interactive',
  'evaluation',
  'custom',
]);

export const mathAgentStepVerificationStatusEnum = pgEnum(
  'math_agent_step_verification_status',
  ['pending', 'verified', 'rejected', 'skipped'],
);

export const mathAgentTraceEventTypeEnum = pgEnum(
  'math_agent_trace_event_type',
  ['prompt', 'response', 'tool_call', 'tool_result', 'verification'],
);

export const mathAgentDiagnosticStatusEnum = pgEnum(
  'math_agent_diagnostic_status',
  ['pending', 'running', 'success', 'warning', 'error'],
);

export const mathAgentSessions = pgTable('math_agent_sessions', {
  id: uuid('id').primaryKey().notNull().defaultRandom(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  mode: mathAgentSessionModeEnum('mode').notNull(),
  goal: text('goal'),
  label: varchar('label', { length: 128 }),
  config: jsonb('config'),
  constraints: jsonb('constraints'),
  featureFlags: jsonb('feature_flags'),
  customSeed: jsonb('custom_seed'),
  modelMetadata: jsonb('model_metadata'),
});

export type MathAgentSession = InferSelectModel<typeof mathAgentSessions>;
export type NewMathAgentSession = InferInsertModel<typeof mathAgentSessions>;

export const mathAgentSteps = pgTable(
  'math_agent_steps',
  {
    id: uuid('id').primaryKey().notNull().defaultRandom(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => mathAgentSessions.id, { onDelete: 'cascade' }),
    stepIndex: integer('step_index').notNull(),
    inputPayload: jsonb('input_payload').notNull(),
    outputPayload: jsonb('output_payload'),
    ruleUsed: text('rule_used'),
    justification: text('justification'),
    renderedLatex: text('rendered_latex'),
    confidence: numeric('confidence', { precision: 6, scale: 3 }),
    heuristicMarker: varchar('heuristic_marker', { length: 64 }),
    verificationStatus: mathAgentStepVerificationStatusEnum(
      'verification_status',
    )
      .default('pending')
      .notNull(),
    verificationDetails: jsonb('verification_details'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => ({
    sessionIndexIdx: index('math_agent_steps_session_index_idx').on(
      table.sessionId,
      table.stepIndex,
    ),
  }),
);

export type MathAgentStep = InferSelectModel<typeof mathAgentSteps>;
export type NewMathAgentStep = InferInsertModel<typeof mathAgentSteps>;

export const mathAgentTraces = pgTable('math_agent_traces', {
  id: uuid('id').primaryKey().notNull().defaultRandom(),
  sessionId: uuid('session_id')
    .notNull()
    .references(() => mathAgentSessions.id, { onDelete: 'cascade' }),
  label: varchar('label', { length: 128 }),
  kind: varchar('kind', { length: 64 }),
  metadata: jsonb('metadata'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  startedAt: timestamp('started_at'),
  completedAt: timestamp('completed_at'),
});

export type MathAgentTrace = InferSelectModel<typeof mathAgentTraces>;
export type NewMathAgentTrace = InferInsertModel<typeof mathAgentTraces>;

export const mathAgentTraceEvents = pgTable(
  'math_agent_trace_events',
  {
    id: uuid('id').primaryKey().notNull().defaultRandom(),
    traceId: uuid('trace_id')
      .notNull()
      .references(() => mathAgentTraces.id, { onDelete: 'cascade' }),
    stepId: uuid('step_id').references(() => mathAgentSteps.id, {
      onDelete: 'set null',
    }),
    eventType: mathAgentTraceEventTypeEnum('event_type').notNull(),
    role: varchar('role', { length: 32 }),
    payload: jsonb('payload').notNull(),
    metadata: jsonb('metadata'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => ({
    traceCreatedAtIdx: index(
      'math_agent_trace_events_trace_created_at_idx',
    ).on(table.traceId, table.createdAt),
  }),
);

export type MathAgentTraceEvent = InferSelectModel<typeof mathAgentTraceEvents>;
export type NewMathAgentTraceEvent = InferInsertModel<
  typeof mathAgentTraceEvents
>;

export const mathAgentMemory = pgTable(
  'math_agent_memory',
  {
    sessionId: uuid('session_id')
      .notNull()
      .references(() => mathAgentSessions.id, { onDelete: 'cascade' }),
    key: varchar('key', { length: 128 }).notNull(),
    value: jsonb('value').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.sessionId, table.key] }),
  }),
);

export type MathAgentMemory = InferSelectModel<typeof mathAgentMemory>;
export type NewMathAgentMemory = InferInsertModel<typeof mathAgentMemory>;

export const mathAgentDiagnostics = pgTable('math_agent_diagnostics', {
  id: uuid('id').primaryKey().notNull().defaultRandom(),
  sessionId: uuid('session_id').references(() => mathAgentSessions.id, {
    onDelete: 'cascade',
  }),
  status: mathAgentDiagnosticStatusEnum('status').default('pending').notNull(),
  summary: text('summary'),
  details: jsonb('details'),
  scheduledFor: timestamp('scheduled_for'),
  startedAt: timestamp('started_at'),
  completedAt: timestamp('completed_at'),
  metadata: jsonb('metadata'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export type MathAgentDiagnostic = InferSelectModel<typeof mathAgentDiagnostics>;
export type NewMathAgentDiagnostic = InferInsertModel<
  typeof mathAgentDiagnostics
>;

export const mathAgentMetrics = pgTable(
  'math_agent_metrics',
  {
    id: uuid('id').primaryKey().notNull().defaultRandom(),
    diagnosticId: uuid('diagnostic_id')
      .notNull()
      .references(() => mathAgentDiagnostics.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 128 }).notNull(),
    value: numeric('value', { precision: 18, scale: 6 }),
    unit: varchar('unit', { length: 32 }),
    metadata: jsonb('metadata'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => ({
    diagnosticNameIdx: index('math_agent_metrics_diagnostic_name_idx').on(
      table.diagnosticId,
      table.name,
    ),
  }),
);

export type MathAgentMetric = InferSelectModel<typeof mathAgentMetrics>;
export type NewMathAgentMetric = InferInsertModel<typeof mathAgentMetrics>;

export type MathAgentSessionMode =
  (typeof mathAgentSessionModeEnum.enumValues)[number];
export type MathAgentStepVerificationStatus =
  (typeof mathAgentStepVerificationStatusEnum.enumValues)[number];
export type MathAgentTraceEventType =
  (typeof mathAgentTraceEventTypeEnum.enumValues)[number];
export type MathAgentDiagnosticStatus =
  (typeof mathAgentDiagnosticStatusEnum.enumValues)[number];
