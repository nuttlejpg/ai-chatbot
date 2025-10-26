import Link from 'next/link';
import { redirect } from 'next/navigation';

import { auth } from '@/app/(auth)/auth';
import { LlmConfigForm } from '@/components/llm-config-form';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { getMathConfigState } from '@/lib/math/service';

export default async function LlmSettingsPage() {
  const session = await auth();

  if (!session?.user) {
    redirect('/login');
  }

  if (session.user.type === 'guest') {
    return (
      <div className="flex flex-1 flex-col overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl p-6">
          <Card>
            <CardHeader>
              <CardTitle>LLM settings locked</CardTitle>
              <CardDescription>
                Guest accounts cannot manage custom LLM settings.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <p className="text-sm text-muted-foreground">
                Sign in to a full account to configure custom endpoints, API keys,
                and inference parameters for the math agent.
              </p>
              <Link
                href="/login"
                className="text-sm font-medium text-primary hover:underline"
              >
                Go to sign in
              </Link>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  const state = getMathConfigState(session.user.id);

  return (
    <div className="flex flex-1 flex-col overflow-y-auto">
      <div className="mx-auto w-full max-w-3xl p-6">
        <Card>
          <CardHeader>
            <CardTitle>LLM Settings</CardTitle>
            <CardDescription>
              Manage overrides for the math agent&apos;s base URL, model, API key,
              and sampling parameters.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <LlmConfigForm initialState={state} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
