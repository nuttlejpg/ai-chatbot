import { auth } from '@/app/(auth)/auth';
import { ChatSDKError } from '@/lib/errors';
import type { MathConfigInput } from '@/lib/math/types';
import { getMathConfigState, updateMathConfig } from '@/lib/math/service';
import { ZodError } from 'zod';
import { updateMathConfigSchema } from './schema';

export async function GET() {
  const session = await auth();

  if (!session?.user) {
    return new ChatSDKError('unauthorized:config').toResponse();
  }

  const state = getMathConfigState(session.user.id);

  return Response.json(state, { status: 200 });
}

export async function POST(request: Request) {
  const session = await auth();

  if (!session?.user) {
    return new ChatSDKError('unauthorized:config').toResponse();
  }

  let payload: MathConfigInput;

  try {
    const json = await request.json();
    payload = updateMathConfigSchema.parse(json);
  } catch (error) {
    if (error instanceof ZodError) {
      const message = error.issues.map((issue) => issue.message).join(', ');
      return new ChatSDKError('bad_request:config', message).toResponse();
    }

    return new ChatSDKError('bad_request:config').toResponse();
  }

  try {
    const state = updateMathConfig(session.user.id, payload);
    return Response.json(state, { status: 200 });
  } catch (error) {
    const cause = error instanceof Error ? error.message : undefined;
    return new ChatSDKError('bad_request:config', cause).toResponse();
  }
}
