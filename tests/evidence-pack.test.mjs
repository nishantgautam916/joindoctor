import { describe, it, expect } from 'vitest';
import { parseRollout, buildPack } from '../scripts/evidence-pack.mjs';

describe('evidence rollout parser', () => {
  it('extracts a matching session prompt, final response, and per-turn token delta', () => {
    const fixture = [
      { type: 'session_meta', payload: { cwd: 'C:/repo', session_id: 's1', timestamp: '2026-01-01T00:00:00Z' } },
      { type: 'turn_context', payload: { model: 'gpt-6-luna', reasoning_effort: 'medium' } },
      { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ text: 'Stage 8 of 8: AUTOMATE' }] } },
      { type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { total_tokens: 17 } } } },
      { type: 'response_item', payload: { type: 'message', role: 'assistant', phase: 'final', content: [{ text: 'Done' }] } },
    ].map((x) => JSON.stringify(x)).join('\n');
    const result = parseRollout(fixture, 'C:/repo');
    expect(result.stage).toBe('8 · AUTOMATE');
    expect(result.tokens).toBe(17);
    expect(result.prompts).toHaveLength(1);
    expect(buildPack([result])).toContain('Done');
  });
});
