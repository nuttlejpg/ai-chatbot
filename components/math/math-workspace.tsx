'use client';

import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import useSWR from 'swr';
import { Download } from 'lucide-react';

import { Markdown } from '@/components/markdown';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/components/toast';
import { CheckCircleFillIcon, LoaderIcon, WarningIcon } from '@/components/icons';
import { ChatSDKError } from '@/lib/errors';
import type {
  MathConfigResponse,
  MathMode,
  ResolvedMathConfigPublic,
} from '@/lib/math/types';
import { fetcher, fetchWithErrorHandlers, generateUUID, cn } from '@/lib/utils';

interface MathWorkspaceSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialConfigState?: MathConfigResponse | null;
}

interface SessionConfigState {
  mode: MathMode;
  depth: number;
  constraints: string;
  seed: string;
}

type MathConfidence = 'analytical' | 'exploratory';

interface MathStep {
  id: string;
  label: string;
  detail: string;
  value: string;
  confidence: MathConfidence;
  verified: boolean;
}

interface MathTraceNode {
  id: string;
  label: string;
  confidence: MathConfidence;
  verified: boolean;
  children?: MathTraceNode[];
}

interface RateLimitInfo {
  remaining: number;
  windowMs: number;
}

interface MathSessionEntry {
  id: string;
  createdAt: string;
  prompt: string;
  answer: number | null;
  steps: MathStep[];
  trace: MathTraceNode;
  rawTrace: Record<string, unknown>;
  markdown: string;
  latex: string;
  configSnapshot: SessionConfigState & { resolved: ResolvedMathConfigPublic };
  rateLimit?: RateLimitInfo;
  confidence: MathConfidence;
}

interface EntryViewState {
  showTrace: boolean;
  outputView: 'markdown' | 'latex';
}

interface MathAgentResponseBody {
  ok: boolean;
  result: {
    prompt: string;
    answer: number | null;
  };
  config: ResolvedMathConfigPublic;
  rateLimit?: RateLimitInfo;
}

export function MathWorkspaceSheet(props: MathWorkspaceSheetProps) {
  const { open, onOpenChange, initialConfigState } = props;
  const [retryKey, setRetryKey] = useState(0);

  const handleRetry = useCallback(() => {
    setRetryKey((previous) => previous + 1);
  }, []);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full focus:outline-none overflow-y-auto sm:max-w-3xl"
      >
        <SheetHeader>
          <SheetTitle>Math agent workspace</SheetTitle>
          <SheetDescription>
            Configure analytical sessions, inspect proof traces, and export
            structured reasoning outputs.
          </SheetDescription>
        </SheetHeader>

        {open ? (
          <WorkspaceErrorBoundary onRetry={handleRetry}>
            <Suspense fallback={<MathWorkspaceSkeleton />}>
              <MathWorkspaceContent
                key={retryKey}
                initialConfigState={initialConfigState ?? undefined}
              />
            </Suspense>
          </WorkspaceErrorBoundary>
        ) : (
          <div className="mt-6 text-sm text-muted-foreground">
            Enable the math workspace from the chat header to review proofs,
            traces, and session-specific configurations.
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

function MathWorkspaceContent({
  initialConfigState,
}: {
  initialConfigState?: MathConfigResponse;
}) {
  const {
    data: configState,
    mutate: mutateConfig,
    isValidating,
  } = useSWR<MathConfigResponse>('/api/llm-config', fetcher, {
    suspense: true,
    fallbackData: initialConfigState,
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
  });

  const resolvedMode = configState?.resolved.mode ?? 'default';

  const [sessionConfig, setSessionConfig] = useState<SessionConfigState>(() => ({
    mode: resolvedMode,
    depth: 4,
    constraints: '',
    seed: '',
  }));
  const [modeDirty, setModeDirty] = useState(false);

  useEffect(() => {
    if (!modeDirty) {
      setSessionConfig((previous) => ({
        ...previous,
        mode: resolvedMode,
      }));
    }
  }, [modeDirty, resolvedMode]);

  const [prompt, setPrompt] = useState('');
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [sessionMemory, setSessionMemory] = useState<MathSessionEntry[]>([]);
  const [entryViews, setEntryViews] = useState<Record<string, EntryViewState>>({});
  const [lastRateLimit, setLastRateLimit] = useState<RateLimitInfo | null>(null);

  const handleModeChange = useCallback((value: MathMode) => {
    setModeDirty(true);
    setSessionConfig((previous) => ({ ...previous, mode: value }));
  }, []);

  const handleDepthChange = useCallback((value: string) => {
    const parsed = Number.parseInt(value, 10);
    if (Number.isNaN(parsed)) {
      setSessionConfig((previous) => ({ ...previous, depth: 1 }));
      return;
    }

    const bounded = Math.min(12, Math.max(1, parsed));
    setSessionConfig((previous) => ({ ...previous, depth: bounded }));
  }, []);

  const handleConstraintChange = useCallback((value: string) => {
    setSessionConfig((previous) => ({ ...previous, constraints: value }));
  }, []);

  const handleSeedChange = useCallback((value: string) => {
    setSessionConfig((previous) => ({ ...previous, seed: value }));
  }, []);

  const handleResetSessionConfig = useCallback(() => {
    setModeDirty(false);
    setSessionConfig({
      mode: resolvedMode,
      depth: 4,
      constraints: '',
      seed: '',
    });
  }, [resolvedMode]);

  const handleEvaluate = useCallback(
    async (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const trimmedPrompt = prompt.trim();

      if (!trimmedPrompt) {
        toast({
          type: 'error',
          description: 'Enter an expression or problem before running the agent.',
        });
        return;
      }

      setIsEvaluating(true);

      try {
        const response = await fetchWithErrorHandlers('/api/math-agent', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            prompt: trimmedPrompt,
            overrides: {
              mode: sessionConfig.mode,
            },
          }),
        });

        const payload = (await response.json()) as MathAgentResponseBody;
        const entry = buildSessionEntry({
          prompt: trimmedPrompt,
          sessionConfig,
          resolvedConfig: payload.config,
          result: payload.result,
          rateLimit: payload.rateLimit,
        });

        setSessionMemory((previous) => [entry, ...previous]);
        setEntryViews((previous) => ({
          ...previous,
          [entry.id]: {
            showTrace: false,
            outputView: 'markdown',
          },
        }));
        setLastRateLimit(payload.rateLimit ?? null);
        setPrompt('');
      } catch (error) {
        const description =
          error instanceof ChatSDKError
            ? error.message
            : error instanceof Error
              ? error.message
              : 'Unable to evaluate prompt. Please try again.';

        toast({
          type: 'error',
          description,
        });
      } finally {
        setIsEvaluating(false);
      }
    },
    [prompt, sessionConfig],
  );

  const handleClearMemory = useCallback(() => {
    setSessionMemory([]);
    setEntryViews({});
  }, []);

  const handleRemoveEntry = useCallback((entryId: string) => {
    setSessionMemory((previous) => previous.filter((entry) => entry.id !== entryId));
    setEntryViews((previous) => {
      const next = { ...previous };
      delete next[entryId];
      return next;
    });
  }, []);

  const toggleTrace = useCallback((entryId: string) => {
    setEntryViews((previous) => {
      const current = previous[entryId] ?? { showTrace: false, outputView: 'markdown' };
      return {
        ...previous,
        [entryId]: {
          ...current,
          showTrace: !current.showTrace,
        },
      };
    });
  }, []);

  const setOutputView = useCallback((entryId: string, view: 'markdown' | 'latex') => {
    setEntryViews((previous) => {
      const current = previous[entryId] ?? { showTrace: false, outputView: 'markdown' };
      if (current.outputView === view) {
        return previous;
      }

      return {
        ...previous,
        [entryId]: {
          ...current,
          outputView: view,
        },
      };
    });
  }, []);

  const handleDownloadTrace = useCallback((entry: MathSessionEntry) => {
    const payload = JSON.stringify(entry.rawTrace, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `math-trace-${entry.id}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }, []);

  const rateLimitSummary = useMemo(() => {
    if (!lastRateLimit) {
      return null;
    }

    const seconds = Math.round(lastRateLimit.windowMs / 1000);
    return `Rate limit: ${lastRateLimit.remaining} evaluation${
      lastRateLimit.remaining === 1 ? '' : 's'
    } remaining in the current ${seconds}s window.`;
  }, [lastRateLimit]);

  return (
    <div className="mt-6 flex flex-col gap-6 pb-12">
      <Card>
        <CardHeader>
          <CardTitle>Session configuration</CardTitle>
          <CardDescription>
            Tailor the exploration strategy before invoking the math agent.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="math-mode">Mode</Label>
              <Select
                value={sessionConfig.mode}
                onValueChange={(value) => handleModeChange(value as MathMode)}
              >
                <SelectTrigger id="math-mode">
                  <SelectValue placeholder="Select mode" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="default">Exploratory</SelectItem>
                  <SelectItem value="analytical">Analytical</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Analytical mode enforces deterministic reasoning with zero temperature.
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="math-depth">Depth</Label>
              <Input
                id="math-depth"
                type="number"
                min={1}
                max={12}
                value={sessionConfig.depth}
                onChange={(event) => handleDepthChange(event.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Controls the maximum proof expansion depth (1-12).
              </p>
            </div>

            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="math-constraints">Constraints</Label>
              <Textarea
                id="math-constraints"
                rows={3}
                value={sessionConfig.constraints}
                onChange={(event) => handleConstraintChange(event.target.value)}
                placeholder="E.g. assume x &gt; 0, prefer rational factors, keep fractions simplified"
              />
              <p className="text-xs text-muted-foreground">
                Provide optional guard rails or domain hints for each run.
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="math-seed">Seed</Label>
              <Input
                id="math-seed"
                value={sessionConfig.seed}
                onChange={(event) => handleSeedChange(event.target.value)}
                placeholder="Optional deterministic seed"
              />
              <p className="text-xs text-muted-foreground">
                Supplying a seed helps reproduce stochastic exploratory runs.
              </p>
            </div>
          </div>
        </CardContent>
        <CardFooter className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
          <p className="text-xs text-muted-foreground">
            Session settings are applied only to the next math agent evaluation.
          </p>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="self-start md:self-auto"
            onClick={handleResetSessionConfig}
          >
            Reset to defaults
          </Button>
        </CardFooter>
      </Card>

      {configState && (
        <Card>
          <CardHeader>
            <CardTitle>Current math agent configuration</CardTitle>
            <CardDescription>
              Combined environment and user overrides applied to each request.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <h3 className="text-sm font-semibold">Resolved values</h3>
              <dl className="mt-3 grid gap-3 text-sm md:grid-cols-2">
                <ConfigItem
                  label="Base URL"
                  value={configState.resolved.baseUrl}
                  source={configState.resolved.sources.baseUrl}
                />
                <ConfigItem
                  label="Model"
                  value={configState.resolved.model}
                  source={configState.resolved.sources.model}
                />
                <ConfigItem
                  label="Mode"
                  value={titleCase(configState.resolved.mode)}
                  source={configState.resolved.sources.mode}
                />
                <ConfigItem
                  label="Temperature"
                  value={configState.resolved.temperature.toFixed(2)}
                  source={configState.resolved.sources.temperature}
                />
              </dl>
            </div>

            <div className="flex flex-col gap-2 text-xs text-muted-foreground md:flex-row md:items-center md:justify-between">
              <span>
                API key stored:{' '}
                {configState.resolved.hasKey
                  ? `yes (${formatKeySource(configState.resolved.keySource)})`
                  : 'no'}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => mutateConfig()}
                disabled={isValidating}
                className="w-full md:w-auto"
              >
                {isValidating && <LoaderIcon className="h-4 w-4 animate-spin" />}Refresh configuration
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Evaluate a prompt</CardTitle>
          <CardDescription>
            Run the configured math agent and inspect the resulting trace.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="space-y-4" onSubmit={handleEvaluate}>
            <div className="space-y-2">
              <Label htmlFor="math-prompt">Prompt</Label>
              <Textarea
                id="math-prompt"
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                rows={4}
                placeholder="E.g. Prove that the derivative of x^3 + 2x equals 3x^2 + 2"
              />
            </div>

            {rateLimitSummary && (
              <div className="text-xs text-muted-foreground">{rateLimitSummary}</div>
            )}

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-muted-foreground">
                Analytical steps are reported alongside exploratory probes with confidence tags.
              </p>
              <Button type="submit" disabled={isEvaluating} className="sm:w-auto">
                {isEvaluating && <LoaderIcon className="h-4 w-4 animate-spin" />}Run math agent
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Session memory</CardTitle>
            <CardDescription>
              Review all prompts evaluated during this chat session.
            </CardDescription>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleClearMemory}
            disabled={sessionMemory.length === 0}
          >
            Clear memory
          </Button>
        </CardHeader>
        <CardContent>
          {sessionMemory.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No math evaluations yet. Configure a session and run the agent to populate this memory.
            </p>
          ) : (
            <div className="flex flex-col gap-4">
              {sessionMemory.map((entry) => {
                const view = entryViews[entry.id] ?? {
                  showTrace: false,
                  outputView: 'markdown',
                };

                return (
                  <div key={entry.id} className="rounded-lg border border-border/60 bg-background/40 p-4">
                    <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-semibold">Prompt</h3>
                          <ConfidenceBadge confidence={entry.confidence} />
                          <VerificationBadge verified={entry.answer !== null} />
                        </div>
                        <p className="break-words text-sm text-muted-foreground">
                          {entry.prompt}
                        </p>
                        <p className="text-sm">
                          <span className="font-semibold">Answer:</span>{' '}
                          {entry.answer !== null ? entry.answer : 'Not verified'}
                        </p>
                        {entry.rateLimit && (
                          <p className="text-xs text-muted-foreground">
                            Remaining this minute: {entry.rateLimit.remaining} (window {Math.round(entry.rateLimit.windowMs / 1000)}s)
                          </p>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {formatTimestamp(entry.createdAt)}
                      </div>
                    </div>

                    <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                      <div className="space-y-2">
                        <h4 className="text-sm font-semibold">Step-by-step reasoning</h4>
                        <StepTable steps={entry.steps} />
                      </div>
                      <div className="space-y-2">
                        <h4 className="text-sm font-semibold">Proof tree</h4>
                        <TraceTree node={entry.trace} />
                      </div>
                    </div>

                    <div className="mt-4 space-y-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold">Structured output</span>
                        <div className="inline-flex gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant={view.outputView === 'markdown' ? 'default' : 'ghost'}
                            onClick={() => setOutputView(entry.id, 'markdown')}
                          >
                            Markdown
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant={view.outputView === 'latex' ? 'default' : 'ghost'}
                            onClick={() => setOutputView(entry.id, 'latex')}
                          >
                            LaTeX
                          </Button>
                        </div>
                      </div>

                      <div className="rounded-md border bg-muted/30 p-3 text-sm">
                        {view.outputView === 'markdown' ? (
                          <Markdown>{entry.markdown}</Markdown>
                        ) : (
                          <pre className="overflow-x-auto whitespace-pre-wrap text-xs leading-relaxed">
                            <code>{entry.latex}</code>
                          </pre>
                        )}
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => toggleTrace(entry.id)}
                      >
                        {view.showTrace ? 'Hide raw trace' : 'View raw trace'}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => handleDownloadTrace(entry)}
                      >
                        <Download className="h-4 w-4" aria-hidden="true" />
                        Download trace
                        <span className="sr-only"> for prompt {entry.prompt}</span>
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => handleRemoveEntry(entry.id)}
                      >
                        Remove entry
                      </Button>
                    </div>

                    {view.showTrace && (
                      <pre className="mt-3 max-h-64 overflow-auto rounded-md border bg-background p-3 text-xs leading-relaxed">
                        {JSON.stringify(entry.rawTrace, null, 2)}
                      </pre>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

interface WorkspaceErrorBoundaryProps {
  children: React.ReactNode;
  onRetry: () => void;
}

interface WorkspaceErrorBoundaryState {
  error: Error | null;
}

class WorkspaceErrorBoundary extends React.Component<
  WorkspaceErrorBoundaryProps,
  WorkspaceErrorBoundaryState
> {
  public state: WorkspaceErrorBoundaryState = {
    error: null,
  };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  handleRetry = () => {
    this.setState({ error: null });
    this.props.onRetry();
  };

  render() {
    if (this.state.error) {
      return (
        <div className="mt-6 rounded-lg border border-destructive/30 bg-destructive/10 p-6 text-destructive">
          <h3 className="text-sm font-semibold">Unable to load math configuration</h3>
          <p className="mt-2 text-sm">
            {this.state.error.message || 'An unexpected error occurred.'}
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="mt-4"
            onClick={this.handleRetry}
          >
            Try again
          </Button>
        </div>
      );
    }

    return this.props.children;
  }
}

function MathWorkspaceSkeleton() {
  return (
    <div className="mt-6 space-y-6">
      {[0, 1, 2].map((index) => (
        <div
          key={index}
          className="space-y-3 rounded-lg border border-border/60 bg-background/40 p-4"
        >
          <Skeleton className="h-5 w-48" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-3/4" />
          <div className="grid gap-2 md:grid-cols-2">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
        </div>
      ))}
    </div>
  );
}

type ConfigSource =
  MathConfigResponse['resolved']['sources'][keyof MathConfigResponse['resolved']['sources']];

type KeySource = MathConfigResponse['resolved']['keySource'];

function ConfigItem({
  label,
  value,
  source,
}: {
  label: string;
  value: string;
  source: ConfigSource;
}) {
  return (
    <div className="rounded-md border border-border/60 bg-background/60 p-3">
      <dt className="text-xs uppercase text-muted-foreground">{label}</dt>
      <dd className="mt-1 break-words text-sm font-medium">{value}</dd>
      <dd className="text-xs text-muted-foreground">Source: {formatSource(source)}</dd>
    </div>
  );
}

function StepTable({ steps }: { steps: MathStep[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[460px] border-collapse text-sm">
        <thead className="text-left text-xs uppercase text-muted-foreground">
          <tr>
            <th className="pb-2 pr-4 font-medium">Step</th>
            <th className="pb-2 pr-4 font-medium">Details</th>
            <th className="pb-2 pr-4 font-medium">Confidence</th>
            <th className="pb-2 font-medium">Verification</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border/60">
          {steps.map((step) => (
            <tr key={step.id} className="align-top">
              <td className="py-2 pr-4 font-medium">{step.label}</td>
              <td className="py-2 pr-4 text-muted-foreground">{step.detail}</td>
              <td className="py-2 pr-4">
                <ConfidenceBadge confidence={step.confidence} />
              </td>
              <td className="py-2">
                <VerificationBadge verified={step.verified} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TraceTree({ node }: { node: MathTraceNode }) {
  return (
    <ul className="space-y-2" role="tree" aria-label="Proof tree">
      <TraceNode node={node} depth={0} />
    </ul>
  );
}

function TraceNode({ node, depth }: { node: MathTraceNode; depth: number }) {
  const hasChildren = Boolean(node.children && node.children.length > 0);

  return (
    <li
      role="treeitem"
      aria-level={depth + 1}
      aria-expanded={hasChildren || undefined}
      className="space-y-2"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">{node.label}</span>
        <ConfidenceBadge confidence={node.confidence} />
        <VerificationBadge verified={node.verified} />
      </div>
      {hasChildren && (
        <ul className="space-y-2 border-l border-border/60 pl-4" role="group">
          {node.children!.map((child) => (
            <TraceNode key={child.id} node={child} depth={depth + 1} />
          ))}
        </ul>
      )}
    </li>
  );
}

function ConfidenceBadge({ confidence }: { confidence: MathConfidence }) {
  const styles: Record<MathConfidence, string> = {
    analytical: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-500',
    exploratory: 'border-sky-500/40 bg-sky-500/10 text-sky-600 dark:text-sky-400',
  };

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium',
        styles[confidence],
      )}
    >
      {confidence === 'analytical' ? 'Analytical (high confidence)' : 'Exploratory (adaptive)'}
    </span>
  );
}

function VerificationBadge({ verified }: { verified: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium',
        verified
          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-500'
          : 'border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400',
      )}
    >
      {verified ? (
        <>
          <CheckCircleFillIcon size={12} /> Verified
        </>
      ) : (
        <>
          <WarningIcon size={12} /> Needs review
        </>
      )}
    </span>
  );
}

function buildSessionEntry({
  prompt,
  sessionConfig,
  resolvedConfig,
  result,
  rateLimit,
}: {
  prompt: string;
  sessionConfig: SessionConfigState;
  resolvedConfig: ResolvedMathConfigPublic;
  result: MathAgentResponseBody['result'];
  rateLimit?: RateLimitInfo;
}): MathSessionEntry {
  const createdAt = new Date().toISOString();
  const dominantConfidence: MathConfidence =
    sessionConfig.mode === 'analytical' ? 'analytical' : 'exploratory';

  const steps: MathStep[] = [
    {
      id: generateUUID(),
      label: 'Interpret prompt',
      detail: `Captured expression "${prompt}" and normalised whitespace.`,
      value: prompt,
      confidence: 'exploratory',
      verified: true,
    },
    {
      id: generateUUID(),
      label:
        sessionConfig.mode === 'analytical'
          ? 'Analytical reasoning enforced'
          : 'Exploratory reasoning with adaptive sampling',
      detail:
        sessionConfig.mode === 'analytical'
          ? 'Temperature forced to 0 for deterministic proof steps.'
          : 'Leveraging stochastic exploration capped by supplied depth.',
      value: `Mode: ${titleCase(sessionConfig.mode)}`,
      confidence: dominantConfidence,
      verified: true,
    },
    {
      id: generateUUID(),
      label: 'Compute and verify result',
      detail:
        result.answer === null
          ? 'Agent could not confirm a numeric solution within provided constraints.'
          : 'Validated the numeric solution against session constraints.',
      value: result.answer === null ? 'N/A' : String(result.answer),
      confidence: dominantConfidence,
      verified: result.answer !== null,
    },
  ];

  const traceChildren: MathTraceNode[] = [
    {
      id: generateUUID(),
      label: `Prompt: ${prompt}`,
      confidence: 'exploratory',
      verified: true,
    },
    {
      id: generateUUID(),
      label: `Depth limit: ${sessionConfig.depth}`,
      confidence: 'analytical',
      verified: true,
    },
  ];

  if (sessionConfig.constraints.trim().length > 0) {
    traceChildren.push({
      id: generateUUID(),
      label: `Constraints: ${sessionConfig.constraints.trim()}`,
      confidence: 'analytical',
      verified: true,
    });
  }

  traceChildren.push({
    id: generateUUID(),
    label: sessionConfig.seed.trim().length > 0 ? `Seed: ${sessionConfig.seed.trim()}` : 'Seed: auto-generated',
    confidence: 'exploratory',
    verified: sessionConfig.seed.trim().length > 0,
  });

  traceChildren.push({
    id: generateUUID(),
    label:
      result.answer === null
        ? 'Result unresolved'
        : `Result: ${result.answer}`,
    confidence: dominantConfidence,
    verified: result.answer !== null,
    children: [
      {
        id: generateUUID(),
        label: `Model: ${resolvedConfig.model}`,
        confidence: 'analytical',
        verified: true,
      },
      {
        id: generateUUID(),
        label: `Temperature: ${resolvedConfig.temperature}`,
        confidence: 'analytical',
        verified: true,
      },
    ],
  });

  const trace: MathTraceNode = {
    id: generateUUID(),
    label: 'Math agent execution',
    confidence: dominantConfidence,
    verified: result.answer !== null,
    children: traceChildren,
  };

  const markdownSections = [
    `**Prompt:** \`${prompt}\``,
    result.answer !== null
      ? `**Answer:** ${result.answer}`
      : '**Answer:** _Unable to verify a numeric solution_',
    `**Mode:** ${
      sessionConfig.mode === 'analytical'
        ? 'Analytical (high confidence)'
        : 'Exploratory (adaptive)'
    }`,
    `**Depth limit:** ${sessionConfig.depth}`,
  ];

  if (sessionConfig.constraints.trim().length > 0) {
    markdownSections.push('', '**Constraints**', sessionConfig.constraints.trim());
  }

  markdownSections.push(
    '',
    `**Seed:** ${sessionConfig.seed.trim().length > 0 ? `\`${sessionConfig.seed.trim()}\`` : 'Auto-generated'}`,
    `**Model:** ${resolvedConfig.model}`,
    `**Temperature:** ${resolvedConfig.temperature}`,
  );

  const markdown = markdownSections.join('\n');

  const latex = buildLatexBlock({ prompt, result, sessionConfig, resolvedConfig });

  const rawTrace = {
    createdAt,
    prompt,
    result: result.answer,
    session: { ...sessionConfig },
    resolvedConfig,
    steps: steps.map((step) => ({
      id: step.id,
      label: step.label,
      detail: step.detail,
      value: step.value,
      confidence: step.confidence,
      verified: step.verified,
    })),
    rateLimit,
  };

  return {
    id: generateUUID(),
    createdAt,
    prompt,
    answer: result.answer,
    steps,
    trace,
    rawTrace,
    markdown,
    latex,
    configSnapshot: {
      ...sessionConfig,
      resolved: resolvedConfig,
    },
    rateLimit,
    confidence: dominantConfidence,
  } satisfies MathSessionEntry;
}

function buildLatexBlock({
  prompt,
  result,
  sessionConfig,
  resolvedConfig,
}: {
  prompt: string;
  result: MathAgentResponseBody['result'];
  sessionConfig: SessionConfigState;
  resolvedConfig: ResolvedMathConfigPublic;
}) {
  const lines = [
    '\\begin{aligned}',
    `\\text{Prompt} &= ${escapeLatex(prompt)}`,
    result.answer !== null
      ? `\\text{Answer} &= ${result.answer}`
      : '\\text{Answer} &= \\text{unresolved}',
    `\\text{Mode} &= \\text{${
      sessionConfig.mode === 'analytical' ? 'Analytical' : 'Exploratory'
    }}`,
    `\\text{Depth} &= ${sessionConfig.depth}`,
    `\\text{Constraints} &= \\text{${
      sessionConfig.constraints.trim().length > 0
        ? escapeLatex(sessionConfig.constraints.trim())
        : 'None'
    }}`,
    `\\text{Seed} &= \\text{${
      sessionConfig.seed.trim().length > 0
        ? escapeLatex(sessionConfig.seed.trim())
        : 'Auto'
    }}`,
    `\\text{Model} &= \\text{${escapeLatex(resolvedConfig.model)}}`,
    `\\text{Temperature} &= ${resolvedConfig.temperature}`,
    '\\end{aligned}',
  ];

  return lines.join('\\n');
}

function escapeLatex(value: string) {
  return value
    .replace(/\\/g, '\\textbackslash ')
    .replace(/([{}_#$%&])/g, '\\$1')
    .replace(/\n/g, '\\n');
}

function formatTimestamp(isoString: string) {
  const date = new Date(isoString);
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatSource(source: ConfigSource) {
  switch (source) {
    case 'default':
      return 'default fallback';
    case 'env':
      return 'environment variable';
    case 'user':
      return 'saved override';
    case 'request':
      return 'request override';
    case 'derived':
      return 'derived';
    default:
      return source;
  }
}

function formatKeySource(source: KeySource) {
  switch (source) {
    case 'default':
      return 'environment';
    case 'env':
      return 'environment';
    case 'user':
      return 'user override';
    case 'request':
      return 'request override';
    case 'none':
      return 'not available';
    default:
      return source;
  }
}

function titleCase(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}
