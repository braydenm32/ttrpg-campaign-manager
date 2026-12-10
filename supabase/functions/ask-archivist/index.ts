// Players ask the Archivist about their world, answered by Claude on the GM's key, up to the GM's monthly
// cap. What it does and why it can't leak is described at the top of handler.ts, which does the work.
// Deploy both files together: npx supabase functions deploy ask-archivist
// (the gateway checks the player is signed in; handler.ts works out what they may see by asking as them).
import { createClient } from 'npm:@supabase/supabase-js@2'
import Anthropic from 'npm:@anthropic-ai/sdk@1'
import { handle } from './handler.ts'

Deno.serve((req) =>
  handle(req, {
    createClient,
    env: (name) => Deno.env.get(name),
    // One client per question, for the GM's key; it is never kept or logged. No retries: a retry could
    // run past Supabase's time limit, and handler.ts gives each round what time is left.
    anthropic: (apiKey) => new Anthropic({ apiKey, maxRetries: 0, timeout: 120_000 }) as never,
  }))
