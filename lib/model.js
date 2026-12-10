// The call to Claude, with one silent retry when the call fails or the answer does not pass the checks.

import Anthropic from '@anthropic-ai/sdk';
import { SYSTEM } from './prompt.js';
import { InvalidOutput } from './validate.js';

const ATTEMPTS = 2;
const TIMEOUT_MS = 100_000;

export class ModelFailed extends Error {}

// With `strongSystem` the call goes to the stronger model: the safety review, and replacing what it rejected.
async function call(prompt, schema, maxTokens, strongSystem, think) {
  const client = new Anthropic({ maxRetries: 0 }); // reads ANTHROPIC_API_KEY
  const request = {
    max_tokens: maxTokens,
    messages: [{ role: 'user', content: prompt }],
    output_config: { effort: 'low', format: { type: 'json_schema', schema } },
  };
  const options = { signal: AbortSignal.timeout(TIMEOUT_MS) };
  // Low effort, and thinking only where asked for: the user is waiting, and the answer is checked anyway.
  const stream = strongSystem
    ? client.beta.messages.stream(
        {
          ...request,
          model: process.env.ANTHROPIC_REVIEW_MODEL || 'claude-sonnet-5-5',
          system: strongSystem,
          thinking: { type: think ? 'adaptive' : 'between_tools' },
          // If the model declines a request, the API retries it on another one.
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
        },
        options,
      )
    : client.messages.stream(
        { ...request, model: process.env.ANTHROPIC_MODEL || 'claude-haiku-5-5', system: SYSTEM, thinking: { type: 'disabled' } },
        options,
      );
  const message = await stream.finalMessage();
  if (strongSystem) console.log(`stronger model tokens: ${message.usage?.input_tokens} in, ${message.usage?.output_tokens} out`);

  if (message.stop_reason === 'refusal') throw new ModelFailed('refusal');
  if (message.stop_reason === 'max_tokens') throw new InvalidOutput(['the answer was cut off; write shorter texts']);
  const text = message.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  try {
    return JSON.parse(text);
  } catch {
    throw new InvalidOutput(['the answer was not valid JSON']);
  }
}

// `check` turns the parsed answer into the result, or throws InvalidOutput.
export async function askModel({ prompt, schema, maxTokens, check, strongSystem, think }) {
  let problem;
  let feedback = '';
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      return check(await call(prompt + feedback, schema, maxTokens, strongSystem, think));
    } catch (error) {
      problem = error;
      // Only the kind of failure is logged, never the provider's message.
      if (error instanceof InvalidOutput) {
        console.warn(`attempt ${attempt}: invalid output:`, error.problems.join('; '));
        feedback = `\n\nYour previous answer was rejected. Fix these problems:\n- ${error.problems.join('\n- ')}`;
      } else {
        console.warn(`attempt ${attempt}: model call failed:`, error?.status ?? error?.name);
      }
    }
  }
  throw problem instanceof InvalidOutput ? problem : new ModelFailed();
}
