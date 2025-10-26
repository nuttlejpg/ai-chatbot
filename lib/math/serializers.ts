import type { MathSessionMetadata, MathStep, MathTrace } from './sessions';

export function serializeMathSession(session: MathSessionMetadata) {
  return {
    id: session.id,
    createdAt: session.createdAt.toISOString(),
    updatedAt: session.updatedAt.toISOString(),
    mode: session.mode,
    status: session.status,
    initialInput: session.initialInput,
    config: {
      baseUrl: session.config.baseUrl,
      model: session.config.model,
      mode: session.config.mode,
      temperature: session.config.temperature,
      hasKey: session.config.hasKey,
      keySource: session.config.keySource,
      sources: {
        baseUrl: session.config.sources.baseUrl,
        model: session.config.sources.model,
        mode: session.config.sources.mode,
        temperature: session.config.sources.temperature,
      },
    },
  };
}

export function serializeMathStep(step: MathStep) {
  return {
    id: step.id,
    sessionId: step.sessionId,
    role: step.role,
    input: step.input,
    createdAt: step.createdAt.toISOString(),
    updatedAt: step.updatedAt.toISOString(),
    result: {
      value: step.result.value,
      explanation: step.result.explanation,
      valid: step.result.valid,
    },
    traceId: step.traceId,
    sourceStepId: step.sourceStepId ?? null,
  };
}

export function serializeMathTrace(trace: MathTrace) {
  return {
    id: trace.id,
    sessionId: trace.sessionId,
    stepId: trace.stepId,
    createdAt: trace.createdAt.toISOString(),
    events: trace.events.map((event) => ({
      id: event.id,
      type: event.type,
      message: event.message,
      timestamp: event.timestamp.toISOString(),
    })),
  };
}
