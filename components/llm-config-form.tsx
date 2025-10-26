'use client';

import { useEffect, useMemo, useState } from 'react';

import { LoaderIcon } from '@/components/icons';
import { toast } from '@/components/toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import type {
  MathConfigResponse,
  MathMode,
  ResolvedMathConfigPublic,
} from '@/lib/math/types';

function isValidUrl(value: string) {
  try {
    new URL(value);
    return true;
  } catch (error) {
    return false;
  }
}

function toOptionalString(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

function toOptionalNumber(value: string): number | null {
  const trimmed = value.trim();

  if (trimmed.length === 0) return null;

  const parsed = Number(trimmed);
  if (Number.isNaN(parsed) || !Number.isFinite(parsed)) return null;

  return parsed;
}

function deriveMode(value: MathMode | null): ModeOption {
  return value ?? 'inherit';
}

function formatTemperatureInput(value: number | null | undefined): string {
  if (value === null || value === undefined) return '';
  return Number.isInteger(value) ? value.toString() : value.toString();
}

function buildValidationErrors(baseUrl: string, temperature: string) {
  let baseUrlError: string | null = null;
  let temperatureError: string | null = null;

  const trimmedUrl = baseUrl.trim();
  if (trimmedUrl.length > 0 && !isValidUrl(trimmedUrl)) {
    baseUrlError = 'Enter a valid URL.';
  }

  const trimmedTemperature = temperature.trim();
  if (trimmedTemperature.length > 0) {
    const parsed = Number(trimmedTemperature);

    if (Number.isNaN(parsed) || !Number.isFinite(parsed)) {
      temperatureError = 'Temperature must be a number between 0 and 2.';
    } else if (parsed < 0 || parsed > 2) {
      temperatureError = 'Temperature must be between 0 and 2.';
    }
  }

  return { baseUrl: baseUrlError, temperature: temperatureError };
}

type ModeOption = MathMode | 'inherit';
type KeyUsage = 'stored' | 'custom' | 'cleared' | 'none';

function toPreviewState(state: MathConfigResponse) {
  return {
    baseUrl: state.user.baseUrl ?? '',
    model: state.user.model ?? '',
    temperature: formatTemperatureInput(state.user.temperature),
    mode: deriveMode(state.user.mode),
    keyPreview: state.user.keyPreview,
    keyUsage: state.user.hasKey ? ('stored' as KeyUsage) : ('none' as KeyUsage),
    resolved: state.resolved,
  };
}

type ValidationErrors = {
  baseUrl: string | null;
  temperature: string | null;
};

export function LlmConfigForm({
  initialState,
}: {
  initialState: MathConfigResponse;
}) {
  const preview = useMemo(() => toPreviewState(initialState), [initialState]);

  const [baseUrl, setBaseUrl] = useState(preview.baseUrl);
  const [model, setModel] = useState(preview.model);
  const [mode, setMode] = useState<ModeOption>(preview.mode);
  const [temperature, setTemperature] = useState(preview.temperature);
  const [keyUsage, setKeyUsage] = useState<KeyUsage>(preview.keyUsage);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [keyPreview, setKeyPreview] = useState<string | null>(preview.keyPreview);

  const [resolvedConfig, setResolvedConfig] = useState<ResolvedMathConfigPublic>(
    preview.resolved,
  );
  const [testResolvedConfig, setTestResolvedConfig] =
    useState<ResolvedMathConfigPublic | null>(null);

  const [validationErrors, setValidationErrors] = useState<ValidationErrors>({
    baseUrl: null,
    temperature: null,
  });

  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);

  const [referenceState, setReferenceState] = useState(() => ({
    baseUrl: preview.baseUrl,
    model: preview.model,
    temperature: preview.temperature,
    mode: preview.mode,
    keyUsage: preview.keyUsage,
    keyPreview: preview.keyPreview,
  }));

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setValidationErrors(buildValidationErrors(baseUrl, temperature));
    }, 250);

    return () => {
      window.clearTimeout(timer);
    };
  }, [baseUrl, temperature]);

  useEffect(() => {
    setTestResolvedConfig(null);
  }, [baseUrl, model, mode, temperature, keyUsage, apiKeyInput]);

  const hasValidationErrors = Boolean(
    validationErrors.baseUrl || validationErrors.temperature,
  );

  const keyDirty =
    keyUsage !== referenceState.keyUsage ||
    keyUsage === 'custom' ||
    keyUsage === 'cleared';

  const isDirty =
    keyDirty ||
    baseUrl !== referenceState.baseUrl ||
    model !== referenceState.model ||
    temperature !== referenceState.temperature ||
    mode !== referenceState.mode;

  const resetToReference = () => {
    setBaseUrl(referenceState.baseUrl);
    setModel(referenceState.model);
    setMode(referenceState.mode);
    setTemperature(referenceState.temperature);
    setKeyUsage(referenceState.keyUsage);
    setApiKeyInput('');
    setKeyPreview(referenceState.keyPreview ?? null);
    setTestResolvedConfig(null);
  };

  const handleClearKey = () => {
    if (referenceState.keyUsage !== 'stored') return;

    setApiKeyInput('');
    setKeyUsage('cleared');
    setKeyPreview(null);
  };

  const buildPayload = () => {
    const payload: Record<string, unknown> = {
      baseUrl: toOptionalString(baseUrl),
      model: toOptionalString(model),
      temperature: toOptionalNumber(temperature),
    };

    payload.mode = mode === 'inherit' ? null : mode;

    if (keyUsage === 'custom') {
      payload.apiKey = apiKeyInput.trim();
    } else if (keyUsage === 'cleared') {
      payload.apiKey = '';
    }

    return payload;
  };

  const handleSave = async () => {
    const errors = buildValidationErrors(baseUrl, temperature);
    setValidationErrors(errors);

    if (errors.baseUrl || errors.temperature) {
      toast({
        type: 'error',
        description: 'Fix validation errors before saving.',
      });
      return;
    }

    setIsSaving(true);

    const payload = buildPayload();

    try {
      const response = await fetch('/api/llm-config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        let message = 'Failed to save LLM settings. Please try again.';

        try {
          const error = await response.json();
          message = error?.message ?? message;
        } catch (error) {}

        toast({
          type: 'error',
          description: message,
        });
        return;
      }

      const data = (await response.json()) as MathConfigResponse;

      setResolvedConfig(data.resolved);
      setReferenceState({
        baseUrl: data.user.baseUrl ?? '',
        model: data.user.model ?? '',
        temperature: formatTemperatureInput(data.user.temperature),
        mode: deriveMode(data.user.mode),
        keyUsage: data.user.hasKey ? 'stored' : 'none',
        keyPreview: data.user.keyPreview ?? null,
      });
      setBaseUrl(data.user.baseUrl ?? '');
      setModel(data.user.model ?? '');
      setMode(deriveMode(data.user.mode));
      setTemperature(formatTemperatureInput(data.user.temperature));
      setKeyUsage(data.user.hasKey ? 'stored' : 'none');
      setKeyPreview(data.user.keyPreview ?? null);
      setApiKeyInput('');
      setTestResolvedConfig(null);

      toast({
        type: 'success',
        description: 'LLM settings saved.',
      });
    } catch (error) {
      toast({
        type: 'error',
        description: 'Failed to save LLM settings. Please try again.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleTest = async () => {
    const errors = buildValidationErrors(baseUrl, temperature);
    setValidationErrors(errors);

    if (errors.baseUrl || errors.temperature) {
      toast({
        type: 'error',
        description: 'Fix validation errors before testing.',
      });
      return;
    }

    setIsTesting(true);

    const payload = buildPayload();

    try {
      const response = await fetch('/api/llm-config/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        let message = 'Failed to test connection. Please try again.';

        try {
          const error = await response.json();
          message = error?.message ?? message;
        } catch (error) {}

        toast({
          type: 'error',
          description: message,
        });
        return;
      }

      const data = (await response.json()) as {
        resolved: ResolvedMathConfigPublic;
      };

      setTestResolvedConfig(data.resolved);
      toast({
        type: 'success',
        description: 'Connection test succeeded.',
      });
    } catch (error) {
      toast({
        type: 'error',
        description: 'Failed to test connection. Please try again.',
      });
    } finally {
      setIsTesting(false);
    }
  };

  return (
    <form
      className="flex flex-col gap-8"
      onSubmit={(event) => {
        event.preventDefault();
        void handleSave();
      }}
    >
      <div className="grid gap-6">
        <div className="grid gap-2">
          <Label htmlFor="baseUrl">Base URL</Label>
          <Input
            id="baseUrl"
            name="baseUrl"
            placeholder={
              referenceState.baseUrl || resolvedConfig.baseUrl || 'https://api.example.com'
            }
            value={baseUrl}
            onChange={(event) => setBaseUrl(event.target.value)}
            autoComplete="off"
          />
          <p className="text-xs text-muted-foreground">
            Leave blank to inherit the environment-provided endpoint.
          </p>
          {validationErrors.baseUrl && (
            <p className="text-xs text-red-600 dark:text-red-400">
              {validationErrors.baseUrl}
            </p>
          )}
        </div>

        <div className="grid gap-2">
          <Label htmlFor="model">Model</Label>
          <Input
            id="model"
            name="model"
            placeholder="e.g. grok-math-1.1"
            value={model}
            onChange={(event) => setModel(event.target.value)}
            autoComplete="off"
          />
          <p className="text-xs text-muted-foreground">
            Specify a custom model identifier or leave blank to use the default.
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          <div className="grid gap-2">
            <Label htmlFor="mode">Mode</Label>
            <Select
              value={mode}
              onValueChange={(value) => {
                setMode(value as ModeOption);
              }}
            >
              <SelectTrigger id="mode">
                <SelectValue placeholder="Inherit from environment" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="inherit">Inherit from environment</SelectItem>
                <SelectItem value="default">Default</SelectItem>
                <SelectItem value="analytical">Analytical</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Analytical mode forces deterministic responses with temperature 0.
            </p>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="temperature">Temperature</Label>
            <Input
              id="temperature"
              name="temperature"
              type="number"
              inputMode="decimal"
              step="0.1"
              min={0}
              max={2}
              placeholder="Inherit"
              value={temperature}
              onChange={(event) => setTemperature(event.target.value)}
              autoComplete="off"
            />
            <p className="text-xs text-muted-foreground">
              Set between 0 and 2. Leave blank to inherit the default.
            </p>
            {validationErrors.temperature && (
              <p className="text-xs text-red-600 dark:text-red-400">
                {validationErrors.temperature}
              </p>
            )}
          </div>
        </div>

        <div className="grid gap-2">
          <Label htmlFor="apiKey">API Key</Label>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-3">
            <Input
              id="apiKey"
              name="apiKey"
              type="password"
              className="sm:flex-1"
              placeholder={
                keyUsage === 'stored' && keyPreview
                  ? keyPreview
                  : 'Enter API key'
              }
              value={apiKeyInput}
              onChange={(event) => {
                const next = event.target.value;
                setApiKeyInput(next);

                if (next.length > 0) {
                  setKeyUsage('custom');
                  setKeyPreview(null);
                } else if (referenceState.keyUsage === 'stored') {
                  setKeyUsage('cleared');
                  setKeyPreview(null);
                } else {
                  setKeyUsage('none');
                  setKeyPreview(null);
                }
              }}
              autoComplete="off"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleClearKey}
              disabled={referenceState.keyUsage !== 'stored'}
            >
              Clear stored key
            </Button>
          </div>
          {keyUsage === 'stored' && keyPreview && (
            <p className="text-xs text-muted-foreground">
              Stored key preview: {keyPreview}
            </p>
          )}
          {keyUsage === 'custom' && (
            <p className="text-xs text-muted-foreground">
              The new key will replace the stored secret when you save.
            </p>
          )}
          {keyUsage === 'cleared' && (
            <p className="text-xs text-muted-foreground">
              The stored secret will be removed when you save.
            </p>
          )}
          {keyUsage === 'none' && referenceState.keyUsage !== 'stored' && (
            <p className="text-xs text-muted-foreground">
              No API key is currently stored.
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap justify-end gap-3">
        <Button
          type="button"
          variant="outline"
          onClick={resetToReference}
          disabled={!isDirty || isSaving || isTesting}
        >
          Reset
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => void handleTest()}
          disabled={isSaving || isTesting || hasValidationErrors}
        >
          {isTesting && (
            <span className="mr-2 inline-flex animate-spin"><LoaderIcon /></span>
          )}
          Test Connection
        </Button>
        <Button
          type="submit"
          disabled={isSaving || hasValidationErrors || !isDirty}
        >
          {isSaving && (
            <span className="mr-2 inline-flex animate-spin"><LoaderIcon /></span>
          )}
          Save
        </Button>
      </div>

      <div className="grid gap-6">
        <ConfigPreview
          title="Resolved configuration"
          hint="These values are currently in effect for the math agent."
          config={resolvedConfig}
        />

        {testResolvedConfig && (
          <>
            <Separator />
            <ConfigPreview
              title="Last test result"
              hint="Preview only — not saved."
              config={testResolvedConfig}
            />
          </>
        )}
      </div>
    </form>
  );
}

function ConfigPreview({
  title,
  hint,
  config,
}: {
  title: string;
  hint?: string;
  config: ResolvedMathConfigPublic;
}) {
  const items: Array<{ label: string; value: string }> = [
    { label: 'Base URL', value: config.baseUrl },
    { label: 'Model', value: config.model },
    { label: 'Mode', value: config.mode },
    { label: 'Temperature', value: config.temperature.toString() },
    { label: 'Has key', value: config.hasKey ? 'Yes' : 'No' },
    { label: 'Key source', value: config.keySource },
  ];

  return (
    <div className="rounded-lg border bg-muted/20 p-4">
      <div className="flex flex-col gap-1">
        <p className="text-sm font-semibold text-foreground">{title}</p>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>

      <dl className="mt-4 grid gap-2 text-sm">
        {items.map((item) => (
          <div
            key={item.label}
            className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between"
          >
            <dt className="text-muted-foreground">{item.label}</dt>
            <dd className="font-medium text-foreground sm:text-right break-all">
              {item.value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
