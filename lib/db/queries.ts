import 'server-only';

import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  inArray,
  lt,
  type SQL,
} from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';

import {
  chat,
  document,
  mathAgentDiagnostics,
  mathAgentMetrics,
  mathAgentSessions,
  mathAgentSteps,
  mathAgentTraceEvents,
  mathAgentTraces,
  message,
  stream,
  suggestion,
  user,
  vote,
  type Chat,
  type DBMessage,
  type MathAgentDiagnostic,
  type MathAgentDiagnosticStatus,
  type MathAgentMetric,
  type MathAgentSession,
  type MathAgentSessionMode,
  type MathAgentStep,
  type MathAgentStepVerificationStatus,
  type MathAgentTrace,
  type MathAgentTraceEvent,
  type NewMathAgentDiagnostic,
  type NewMathAgentMetric,
  type NewMathAgentSession,
  type NewMathAgentStep,
  type Suggestion,
  type User,
} from './schema';
import type { ArtifactKind } from '@/components/artifact';
import { generateUUID } from '../utils';
import { generateHashedPassword } from './utils';
import type { VisibilityType } from '@/components/visibility-selector';
import { ChatSDKError } from '../errors';

// Optionally, if not using email/pass login, you can
// use the Drizzle adapter for Auth.js / NextAuth
// https://authjs.dev/reference/adapter/drizzle

// biome-ignore lint: Forbidden non-null assertion.
const client = postgres(process.env.POSTGRES_URL!);
const db = drizzle(client);

type QueryClient = typeof db;
type TransactionClient = Parameters<
  Parameters<QueryClient['transaction']>[0]
>[0];
type Executor = QueryClient | TransactionClient;

type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

export type MathAgentTraceWithEvents = MathAgentTrace & {
  events: Array<MathAgentTraceEvent>;
};

const DEFAULT_STEP_VERIFICATION_STATUS: MathAgentStepVerificationStatus =
  'pending';

type CreateMathAgentSessionInput = {
  id?: string;
  mode: MathAgentSessionMode;
  goal?: string | null;
  label?: string | null;
  config?: JsonValue;
  constraints?: JsonValue;
  featureFlags?: JsonValue;
  customSeed?: JsonValue;
  modelMetadata?: JsonValue;
};

type MathAgentStepInput = {
  id?: string;
  stepIndex: number;
  input: JsonValue;
  output?: JsonValue;
  ruleUsed?: string | null;
  justification?: string | null;
  renderedLatex?: string | null;
  confidence?: number | string | null;
  heuristicMarker?: string | null;
  verificationStatus?: MathAgentStepVerificationStatus;
  verificationDetails?: JsonValue;
};

type AppendMathAgentStepsInput = {
  sessionId: string;
  steps: Array<MathAgentStepInput>;
};

type MathAgentDiagnosticMetricInput = {
  name: string;
  value: number | string | null;
  unit?: string | null;
  metadata?: JsonValue;
};

type RecordMathAgentDiagnosticsResultInput = {
  sessionId?: string | null;
  status: MathAgentDiagnosticStatus;
  summary?: string | null;
  details?: JsonValue;
  metadata?: JsonValue;
  scheduledFor?: Date | null;
  startedAt?: Date | null;
  completedAt?: Date | null;
  metrics?: Array<MathAgentDiagnosticMetricInput>;
};

export type RecordedMathAgentDiagnosticsResult = {
  diagnostic: MathAgentDiagnostic;
  metrics: Array<MathAgentMetric>;
};

export async function getUser(email: string): Promise<Array<User>> {
  try {
    return await db.select().from(user).where(eq(user.email, email));
  } catch (error) {
    throw new ChatSDKError(
      'bad_request:database',
      'Failed to get user by email',
    );
  }
}

export async function createUser(email: string, password: string) {
  const hashedPassword = generateHashedPassword(password);

  try {
    return await db.insert(user).values({ email, password: hashedPassword });
  } catch (error) {
    throw new ChatSDKError('bad_request:database', 'Failed to create user');
  }
}

export async function createGuestUser() {
  const email = `guest-${Date.now()}`;
  const password = generateHashedPassword(generateUUID());

  try {
    return await db.insert(user).values({ email, password }).returning({
      id: user.id,
      email: user.email,
    });
  } catch (error) {
    throw new ChatSDKError(
      'bad_request:database',
      'Failed to create guest user',
    );
  }
}

export async function saveChat({
  id,
  userId,
  title,
  visibility,
}: {
  id: string;
  userId: string;
  title: string;
  visibility: VisibilityType;
}) {
  try {
    return await db.insert(chat).values({
      id,
      createdAt: new Date(),
      userId,
      title,
      visibility,
    });
  } catch (error) {
    throw new ChatSDKError('bad_request:database', 'Failed to save chat');
  }
}

export async function deleteChatById({ id }: { id: string }) {
  try {
    await db.delete(vote).where(eq(vote.chatId, id));
    await db.delete(message).where(eq(message.chatId, id));
    await db.delete(stream).where(eq(stream.chatId, id));

    const [chatsDeleted] = await db
      .delete(chat)
      .where(eq(chat.id, id))
      .returning();
    return chatsDeleted;
  } catch (error) {
    throw new ChatSDKError(
      'bad_request:database',
      'Failed to delete chat by id',
    );
  }
}

export async function getChatsByUserId({
  id,
  limit,
  startingAfter,
  endingBefore,
}: {
  id: string;
  limit: number;
  startingAfter: string | null;
  endingBefore: string | null;
}) {
  try {
    const extendedLimit = limit + 1;

    const query = (whereCondition?: SQL<any>) =>
      db
        .select()
        .from(chat)
        .where(
          whereCondition
            ? and(whereCondition, eq(chat.userId, id))
            : eq(chat.userId, id),
        )
        .orderBy(desc(chat.createdAt))
        .limit(extendedLimit);

    let filteredChats: Array<Chat> = [];

    if (startingAfter) {
      const [selectedChat] = await db
        .select()
        .from(chat)
        .where(eq(chat.id, startingAfter))
        .limit(1);

      if (!selectedChat) {
        throw new ChatSDKError(
          'not_found:database',
          `Chat with id ${startingAfter} not found`,
        );
      }

      filteredChats = await query(gt(chat.createdAt, selectedChat.createdAt));
    } else if (endingBefore) {
      const [selectedChat] = await db
        .select()
        .from(chat)
        .where(eq(chat.id, endingBefore))
        .limit(1);

      if (!selectedChat) {
        throw new ChatSDKError(
          'not_found:database',
          `Chat with id ${endingBefore} not found`,
        );
      }

      filteredChats = await query(lt(chat.createdAt, selectedChat.createdAt));
    } else {
      filteredChats = await query();
    }

    const hasMore = filteredChats.length > limit;

    return {
      chats: hasMore ? filteredChats.slice(0, limit) : filteredChats,
      hasMore,
    };
  } catch (error) {
    throw new ChatSDKError(
      'bad_request:database',
      'Failed to get chats by user id',
    );
  }
}

export async function getChatById({ id }: { id: string }) {
  try {
    const [selectedChat] = await db.select().from(chat).where(eq(chat.id, id));
    return selectedChat;
  } catch (error) {
    throw new ChatSDKError('bad_request:database', 'Failed to get chat by id');
  }
}

export async function saveMessages({
  messages,
}: {
  messages: Array<DBMessage>;
}) {
  try {
    return await db.insert(message).values(messages);
  } catch (error) {
    throw new ChatSDKError('bad_request:database', 'Failed to save messages');
  }
}

export async function getMessagesByChatId({ id }: { id: string }) {
  try {
    return await db
      .select()
      .from(message)
      .where(eq(message.chatId, id))
      .orderBy(asc(message.createdAt));
  } catch (error) {
    throw new ChatSDKError(
      'bad_request:database',
      'Failed to get messages by chat id',
    );
  }
}

export async function voteMessage({
  chatId,
  messageId,
  type,
}: {
  chatId: string;
  messageId: string;
  type: 'up' | 'down';
}) {
  try {
    const [existingVote] = await db
      .select()
      .from(vote)
      .where(and(eq(vote.messageId, messageId)));

    if (existingVote) {
      return await db
        .update(vote)
        .set({ isUpvoted: type === 'up' })
        .where(and(eq(vote.messageId, messageId), eq(vote.chatId, chatId)));
    }
    return await db.insert(vote).values({
      chatId,
      messageId,
      isUpvoted: type === 'up',
    });
  } catch (error) {
    throw new ChatSDKError('bad_request:database', 'Failed to vote message');
  }
}

export async function getVotesByChatId({ id }: { id: string }) {
  try {
    return await db.select().from(vote).where(eq(vote.chatId, id));
  } catch (error) {
    throw new ChatSDKError(
      'bad_request:database',
      'Failed to get votes by chat id',
    );
  }
}

export async function saveDocument({
  id,
  title,
  kind,
  content,
  userId,
}: {
  id: string;
  title: string;
  kind: ArtifactKind;
  content: string;
  userId: string;
}) {
  try {
    return await db
      .insert(document)
      .values({
        id,
        title,
        kind,
        content,
        userId,
        createdAt: new Date(),
      })
      .returning();
  } catch (error) {
    throw new ChatSDKError('bad_request:database', 'Failed to save document');
  }
}

export async function getDocumentsById({ id }: { id: string }) {
  try {
    const documents = await db
      .select()
      .from(document)
      .where(eq(document.id, id))
      .orderBy(asc(document.createdAt));

    return documents;
  } catch (error) {
    throw new ChatSDKError(
      'bad_request:database',
      'Failed to get documents by id',
    );
  }
}

export async function getDocumentById({ id }: { id: string }) {
  try {
    const [selectedDocument] = await db
      .select()
      .from(document)
      .where(eq(document.id, id))
      .orderBy(desc(document.createdAt));

    return selectedDocument;
  } catch (error) {
    throw new ChatSDKError(
      'bad_request:database',
      'Failed to get document by id',
    );
  }
}

export async function deleteDocumentsByIdAfterTimestamp({
  id,
  timestamp,
}: {
  id: string;
  timestamp: Date;
}) {
  try {
    await db
      .delete(suggestion)
      .where(
        and(
          eq(suggestion.documentId, id),
          gt(suggestion.documentCreatedAt, timestamp),
        ),
      );

    return await db
      .delete(document)
      .where(and(eq(document.id, id), gt(document.createdAt, timestamp)))
      .returning();
  } catch (error) {
    throw new ChatSDKError(
      'bad_request:database',
      'Failed to delete documents by id after timestamp',
    );
  }
}

export async function saveSuggestions({
  suggestions,
}: {
  suggestions: Array<Suggestion>;
}) {
  try {
    return await db.insert(suggestion).values(suggestions);
  } catch (error) {
    throw new ChatSDKError(
      'bad_request:database',
      'Failed to save suggestions',
    );
  }
}

export async function getSuggestionsByDocumentId({
  documentId,
}: {
  documentId: string;
}) {
  try {
    return await db
      .select()
      .from(suggestion)
      .where(and(eq(suggestion.documentId, documentId)));
  } catch (error) {
    throw new ChatSDKError(
      'bad_request:database',
      'Failed to get suggestions by document id',
    );
  }
}

export async function getMessageById({ id }: { id: string }) {
  try {
    return await db.select().from(message).where(eq(message.id, id));
  } catch (error) {
    throw new ChatSDKError(
      'bad_request:database',
      'Failed to get message by id',
    );
  }
}

export async function deleteMessagesByChatIdAfterTimestamp({
  chatId,
  timestamp,
}: {
  chatId: string;
  timestamp: Date;
}) {
  try {
    const messagesToDelete = await db
      .select({ id: message.id })
      .from(message)
      .where(
        and(eq(message.chatId, chatId), gte(message.createdAt, timestamp)),
      );

    const messageIds = messagesToDelete.map((message) => message.id);

    if (messageIds.length > 0) {
      await db
        .delete(vote)
        .where(
          and(eq(vote.chatId, chatId), inArray(vote.messageId, messageIds)),
        );

      return await db
        .delete(message)
        .where(
          and(eq(message.chatId, chatId), inArray(message.id, messageIds)),
        );
    }
  } catch (error) {
    throw new ChatSDKError(
      'bad_request:database',
      'Failed to delete messages by chat id after timestamp',
    );
  }
}

export async function updateChatVisiblityById({
  chatId,
  visibility,
}: {
  chatId: string;
  visibility: 'private' | 'public';
}) {
  try {
    return await db.update(chat).set({ visibility }).where(eq(chat.id, chatId));
  } catch (error) {
    throw new ChatSDKError(
      'bad_request:database',
      'Failed to update chat visibility by id',
    );
  }
}

export async function getMessageCountByUserId({
  id,
  differenceInHours,
}: { id: string; differenceInHours: number }) {
  try {
    const twentyFourHoursAgo = new Date(
      Date.now() - differenceInHours * 60 * 60 * 1000,
    );

    const [stats] = await db
      .select({ count: count(message.id) })
      .from(message)
      .innerJoin(chat, eq(message.chatId, chat.id))
      .where(
        and(
          eq(chat.userId, id),
          gte(message.createdAt, twentyFourHoursAgo),
          eq(message.role, 'user'),
        ),
      )
      .execute();

    return stats?.count ?? 0;
  } catch (error) {
    throw new ChatSDKError(
      'bad_request:database',
      'Failed to get message count by user id',
    );
  }
}

export async function createStreamId({
  streamId,
  chatId,
}: {
  streamId: string;
  chatId: string;
}) {
  try {
    await db
      .insert(stream)
      .values({ id: streamId, chatId, createdAt: new Date() });
  } catch (error) {
    throw new ChatSDKError(
      'bad_request:database',
      'Failed to create stream id',
    );
  }
}

export async function getStreamIdsByChatId({ chatId }: { chatId: string }) {
  try {
    const streamIds = await db
      .select({ id: stream.id })
      .from(stream)
      .where(eq(stream.chatId, chatId))
      .orderBy(asc(stream.createdAt))
      .execute();

    return streamIds.map(({ id }) => id);
  } catch (error) {
    throw new ChatSDKError(
      'bad_request:database',
      'Failed to get stream ids by chat id',
    );
  }
}

export async function createMathAgentSession(
  input: CreateMathAgentSessionInput,
  executor?: Executor,
): Promise<MathAgentSession> {
  const client = executor ?? db;
  const now = new Date();

  const values: NewMathAgentSession = {
    mode: input.mode,
    goal: input.goal ?? null,
    label: input.label ?? null,
    config: input.config ?? null,
    constraints: input.constraints ?? null,
    featureFlags: input.featureFlags ?? null,
    customSeed: input.customSeed ?? null,
    modelMetadata: input.modelMetadata ?? null,
    createdAt: now,
    updatedAt: now,
  };

  if (input.id) {
    values.id = input.id;
  }

  try {
    const [sessionRecord] = await client
      .insert(mathAgentSessions)
      .values(values)
      .returning();

    if (!sessionRecord) {
      throw new Error('math_agent_sessions insert returned no rows');
    }

    return sessionRecord;
  } catch (error) {
    throw new ChatSDKError(
      'bad_request:database',
      'Failed to create math agent session',
    );
  }
}

export async function appendMathAgentSteps(
  input: AppendMathAgentStepsInput,
  executor?: Executor,
): Promise<Array<MathAgentStep>> {
  if (input.steps.length === 0) {
    return [];
  }

  const run = async (client: Executor) => {
    const now = new Date();

    const stepValues: Array<NewMathAgentStep> = input.steps.map((step) => {
      const value: NewMathAgentStep = {
        sessionId: input.sessionId,
        stepIndex: step.stepIndex,
        inputPayload: step.input,
        outputPayload: step.output ?? null,
        ruleUsed: step.ruleUsed ?? null,
        justification: step.justification ?? null,
        renderedLatex: step.renderedLatex ?? null,
        confidence:
          step.confidence === null || step.confidence === undefined
            ? null
            : typeof step.confidence === 'number'
              ? step.confidence.toString()
              : step.confidence,
        heuristicMarker: step.heuristicMarker ?? null,
        verificationStatus:
          step.verificationStatus ?? DEFAULT_STEP_VERIFICATION_STATUS,
        verificationDetails: step.verificationDetails ?? null,
        createdAt: now,
        updatedAt: now,
      };

      if (step.id) {
        value.id = step.id;
      }

      return value;
    });

    const insertedSteps = await client
      .insert(mathAgentSteps)
      .values(stepValues)
      .returning();

    await client
      .update(mathAgentSessions)
      .set({ updatedAt: now })
      .where(eq(mathAgentSessions.id, input.sessionId));

    return insertedSteps;
  };

  try {
    if (executor) {
      return await run(executor);
    }

    return await db.transaction(async (tx) => run(tx));
  } catch (error) {
    throw new ChatSDKError(
      'bad_request:database',
      'Failed to append math agent steps',
    );
  }
}

export async function getMathAgentTracesWithEvents(
  sessionId: string,
  executor?: Executor,
): Promise<Array<MathAgentTraceWithEvents>> {
  const client = executor ?? db;

  try {
    const traces = await client
      .select()
      .from(mathAgentTraces)
      .where(eq(mathAgentTraces.sessionId, sessionId))
      .orderBy(asc(mathAgentTraces.createdAt));

    if (traces.length === 0) {
      return [];
    }

    const traceIds = traces.map((trace) => trace.id);

    const events =
      traceIds.length === 0
        ? []
        : await client
            .select()
            .from(mathAgentTraceEvents)
            .where(inArray(mathAgentTraceEvents.traceId, traceIds))
            .orderBy(asc(mathAgentTraceEvents.createdAt));

    const eventsByTrace = new Map<string, Array<MathAgentTraceEvent>>();

    for (const event of events) {
      const existingEvents = eventsByTrace.get(event.traceId);
      if (existingEvents) {
        existingEvents.push(event);
      } else {
        eventsByTrace.set(event.traceId, [event]);
      }
    }

    return traces.map((trace) => ({
      ...trace,
      events: eventsByTrace.get(trace.id) ?? [],
    }));
  } catch (error) {
    throw new ChatSDKError(
      'bad_request:database',
      'Failed to fetch math agent traces',
    );
  }
}

export async function recordMathAgentDiagnosticsResult(
  input: RecordMathAgentDiagnosticsResultInput,
  executor?: Executor,
): Promise<RecordedMathAgentDiagnosticsResult> {
  const run = async (client: Executor) => {
    const now = new Date();

    const diagnosticValues: NewMathAgentDiagnostic = {
      sessionId: input.sessionId ?? null,
      status: input.status,
      summary: input.summary ?? null,
      details: input.details ?? null,
      metadata: input.metadata ?? null,
      scheduledFor: input.scheduledFor ?? null,
      startedAt: input.startedAt ?? null,
      completedAt: input.completedAt ?? null,
      createdAt: now,
      updatedAt: now,
    };

    const [diagnostic] = await client
      .insert(mathAgentDiagnostics)
      .values(diagnosticValues)
      .returning();

    if (!diagnostic) {
      throw new Error('math_agent_diagnostics insert returned no rows');
    }

    let metrics: Array<MathAgentMetric> = [];

    if (input.metrics && input.metrics.length > 0) {
      const metricValues: Array<NewMathAgentMetric> = input.metrics.map(
        (metric) => ({
          diagnosticId: diagnostic.id,
          name: metric.name,
          value:
            metric.value === null || metric.value === undefined
              ? null
              : typeof metric.value === 'number'
                ? metric.value.toString()
                : metric.value,
          unit: metric.unit ?? null,
          metadata: metric.metadata ?? null,
          createdAt: now,
        }),
      );

      metrics = await client
        .insert(mathAgentMetrics)
        .values(metricValues)
        .returning();
    }

    if (diagnostic.sessionId) {
      await client
        .update(mathAgentSessions)
        .set({ updatedAt: now })
        .where(eq(mathAgentSessions.id, diagnostic.sessionId));
    }

    return { diagnostic, metrics };
  };

  try {
    if (executor) {
      return await run(executor);
    }

    return await db.transaction(async (tx) => run(tx));
  } catch (error) {
    throw new ChatSDKError(
      'bad_request:database',
      'Failed to record math agent diagnostics',
    );
  }
}
