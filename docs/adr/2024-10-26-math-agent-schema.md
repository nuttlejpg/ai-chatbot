# ADR: Math Agent Database Schema

- **Status:** Accepted
- **Date:** 2024-10-26

## Context

The math agent coordinates multi-step reasoning, verification, and scheduled self-tests. The existing database schema supported chat, documents, and voting, but lacked dedicated structures for storing agent sessions, intermediate steps, trace telemetry, and diagnostic runs. Persisting this information is necessary to replay solutions, audit tool usage, and benchmark the agent.

## Decision

We introduced a dedicated schema for the math agent using Drizzle ORM models and generated migrations. The design goals were:

- Preserve structured metadata for each math agent session, including runtime configuration and feature flags.
- Store step-level reasoning artifacts with verification status, confidence estimates, and LaTeX renderings.
- Capture execution traces and granular trace events (prompt, response, tool, verification payloads).
- Maintain keyed working memory scoped to a session.
- Record diagnostics runs and metrics emitted by scheduled self-tests.
- Provide enumerations for session modes, verification statuses, trace event kinds, and diagnostic outcomes.
- Propagate cascading deletes so that removing a session removes all dependent records.
- Expose ergonomic query helpers that integrate with existing transaction patterns.

## Schema Overview

### Enumerations

| Enum | Values | Purpose |
| --- | --- | --- |
| `math_agent_session_mode` | `autonomous`, `interactive`, `evaluation`, `custom` | Signals how the agent should operate for a session. |
| `math_agent_step_verification_status` | `pending`, `verified`, `rejected`, `skipped` | Tracks verification results for each reasoning step. |
| `math_agent_trace_event_type` | `prompt`, `response`, `tool_call`, `tool_result`, `verification` | Categorises trace events. |
| `math_agent_diagnostic_status` | `pending`, `running`, `success`, `warning`, `error` | Communicates diagnostic lifecycle states. |

### Tables

#### `math_agent_sessions`
- `id` (uuid, PK)
- `created_at`, `updated_at`
- `mode` (`math_agent_session_mode`)
- `goal` (text)
- `label` (varchar 128)
- `config`, `constraints`, `feature_flags`, `custom_seed`, `model_metadata` (jsonb)

Captures high-level intent and configuration for a reasoning run.

#### `math_agent_steps`
- FK `session_id` → `math_agent_sessions` (cascade delete)
- `step_index` (int) with index on `(session_id, step_index)`
- `input_payload`, `output_payload` (jsonb)
- `rule_used`, `justification`, `rendered_latex` (text)
- `confidence` (numeric(6,3))
- `heuristic_marker` (varchar 64)
- `verification_status`, `verification_details`
- Timestamps

Stores ordered reasoning steps with structured payloads and verification metadata.

#### `math_agent_traces`
- FK `session_id` → `math_agent_sessions` (cascade delete)
- `label`, `kind`, `metadata`
- `created_at`, `started_at`, `completed_at`

Represents an execution trace (e.g., tool chain or deliberation thread).

#### `math_agent_trace_events`
- FK `trace_id` → `math_agent_traces` (cascade delete)
- FK `step_id` → `math_agent_steps` (set null)
- `event_type`, `role`, `payload`, `metadata`
- `created_at`
- Index `(trace_id, created_at)`

Captures granular prompts, responses, tool I/O, and verification payloads per trace.

#### `math_agent_memory`
- Composite PK `(session_id, key)`
- FK `session_id` → `math_agent_sessions` (cascade delete)
- `value` (jsonb), timestamps

Provides keyed workspace memory scoped to a session.

#### `math_agent_diagnostics`
- FK `session_id` → `math_agent_sessions` (cascade delete)
- `status`, `summary`, `details`
- `scheduled_for`, `started_at`, `completed_at`
- `metadata`
- Timestamps

Records diagnostic/self-test runs.

#### `math_agent_metrics`
- FK `diagnostic_id` → `math_agent_diagnostics` (cascade delete)
- `name`, `value`, `unit`, `metadata`
- `created_at`
- Index `(diagnostic_id, name)`

Stores metric outputs per diagnostic execution.

## Query Helpers

New helper functions in `lib/db/queries.ts` support the schema:

- `createMathAgentSession` – inserts a session with configuration metadata.
- `appendMathAgentSteps` – appends ordered steps inside a transaction and bumps the session `updated_at`.
- `getMathAgentTracesWithEvents` – fetches traces plus ordered events for replay and debugging.
- `recordMathAgentDiagnosticsResult` – persists diagnostics and associated metrics atomically, updating the session timestamp.

Each helper accepts an optional executor so they can run inside existing Drizzle transactions.

## Consequences

- Future features can rely on persisted traces, diagnostics, and memory without bespoke storage layers.
- Cascading deletes keep the data hierarchy consistent when sessions are pruned.
- Enumerations provide type-safe mode and status handling in both TypeScript and SQL.
- The schema is forward-compatible: additional metadata fields can be added via jsonb columns without migrations.

## Follow-up

- Build read APIs and admin tooling around the new query helpers.
- Extend diagnostics ingestion to surface aggregated metrics in dashboards.
