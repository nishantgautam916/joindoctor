import { describe, it, expect } from 'vitest';
import { parseRollout, buildPack, redactPack } from '../scripts/evidence-pack.mjs';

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

describe('evidence privacy', () => {
  const directory = 'C:\\Users\\Demo42-Ada Example';
  it.each([
    directory,
    directory.replaceAll('\\', '/'),
    directory.replaceAll('\\', '\\\\'),
    'file:///C:/Users/Demo42-Ada%20Example',
    encodeURIComponent(directory),
    'C:\\Users\\Demo42-...',
    'c:/users/DEMO42-\u2026',
    'C:\\\\Users\\\\Demo42-A',
    'file:///C:/Users/Dem',
    'C:/Users/Demo42-Ada Ex...',
    'C:\\Users\\Demo42-Ada%20Ex...',
    'Demo42-Ada Example',
    'Demo42-Ada%20Example',
  ])('redacts %s in the finished text', (value) => {
    expect(redactPack('link: ' + value + '/work', directory)).toBe('link: ~/work');
  });

  it('rejects a remaining token regardless of case', () => {
    expect(() => redactPack('metadata: dEMO42', directory)).toThrow('Unsafe user folder');
  });

  it('keeps command lines and statuses only, including when approval prompts contain output', () => {
    const trace = 'Error: private body\n    at read (file:///node_modules/xlsx/xlsx.mjs:1:2)';
    const records = [
      { type: 'session_meta', payload: { cwd: 'C:/repo', session_id: 's1' } },
      { type: 'response_item', payload: { type: 'message', role: 'user', content: [
        { text: 'The following is the Codex agent history added since your last approval assessment.\n' + trace },
      ] } },
      { type: 'response_item', payload: { type: 'function_call', name: 'exec_command', call_id: 'a',
        arguments: JSON.stringify({ cmd: 'npm test', workdir: 'private directory' }) } },
      { type: 'response_item', payload: { type: 'function_call_output', call_id: 'a',
        output: 'Process exited with code 2\nOutput:\n' + trace } },
      { type: 'response_item', payload: { type: 'custom_tool_call', name: 'exec', call_id: 'b',
        input: 'text(await tools.exec_command({cmd:"git status"})); text("private wrapper")' } },
      { type: 'response_item', payload: { type: 'custom_tool_call_output', call_id: 'b',
        output: 'Script completed\nOutput:\n' + trace } },
    ];
    const session = parseRollout(records.map((record) => JSON.stringify(record)).join('\n'), 'C:/repo');
    expect(session.commands).toEqual([{ command: 'npm test', status: '2' }, { command: 'git status', status: '0' }]);
    expect(buildPack([session])).not.toMatch(/private|node_modules|Codex agent history/);
  });
});
