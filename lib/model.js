// The call to Claude, with one silent retry when the call fails or the answer does not pass the checks.

import Anthropic from '@anthropic-ai/sdk';
import { SYSTEM } from './prompt.js';
import { InvalidOutput } from './validate.js';

const ATTEMPTS = 2;
const TIMEOUT_MS = 100_000;

export class ModelFailed extends Error {}

async function call(prompt, schema, maxTokens) {
  const client = new Anthropic({ maxRetries: 0 }); // reads ANTHROPIC_API_KEY
  const message = await client.messages
    .stream(
      {
        model: process.env.ANTHROPIC_MODEL || 'claude-haiku-5-5',
        max_tokens: maxTokens,
        system: SYSTEM,
        messages: [{ role: 'user', content: prompt }],
        // No thinking and low effort: the user is waiting, and the code checks the answer anyway.
        thinking: { type: 'disabled' },
        output_config: { effort: 'low', format: { type: 'json_schema', schema } },
      },
      { signal: AbortSignal.timeout(TIMEOUT_MS) },
    )
    .finalMessage();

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
export async function askModel({ prompt, schema, maxTokens, check }) {
  let problem;
  let feedback = '';
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      return check(await call(prompt + feedback, schema, maxTokens));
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
