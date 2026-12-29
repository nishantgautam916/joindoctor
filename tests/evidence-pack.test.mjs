import { describe, it, expect } from 'vitest';
import { parseRollout, buildPack, redactPack } from '../scripts/evidence-pack.mjs';

describe('evidence rollout parser', () => {
  it.each([
    ['{"exit_code":1,"output":"failed"}', '1'],
    ['{"output":"finished"}', 'unknown'],
    ['Output:\nProcess exited with code 0', 'unknown'],
    ['{"exit_code":1,"output":"Process exited with code 0"}', '1'],
  ])('uses the nested shell status for %s', (output, status) => {
    const records = [
      { type: 'session_meta', payload: { cwd: 'C:/repo' } },
      { type: 'response_item', payload: { type: 'custom_tool_call', name: 'exec', call_id: 'a',
        input: 'text(await tools.exec_command({cmd:"npm test"}))' } },
      { type: 'response_item', payload: { type: 'custom_tool_call_output', call_id: 'a',
        output: 'Script completed\nOutput:\n' + output } },
    ];
    const session = parseRollout(records.map(record => JSON.stringify(record)).join('\n'), 'C:/repo');
    expect(session.commands).toEqual([{ command: 'npm test', status }]);
  });

  it.each([
    ['{"exit_code":0,"output":"exit_code: 1"}\n{"exit_code":2}', ['0', '2']],
    ['{"exit_code":0}', ['unknown', 'unknown']],
  ])('requires a matching result for each command in a batch', (results, expected) => {
    const records = [
      { type: 'session_meta', payload: { cwd: 'C:/repo' } },
      { type: 'response_item', payload: { type: 'function_call', name: 'exec', call_id: 'batch',
        arguments: 'tools.exec_command({cmd:"npm run lint"}); tools.exec_command({cmd:"npm test"})' } },
      { type: 'response_item', payload: { type: 'function_call_output', call_id: 'batch',
        output: [{ type: 'text', text: 'Script completed\nWall time 2 seconds\nOutput:\n' + results }] } },
    ];
    const session = parseRollout(records.map(record => JSON.stringify(record)).join('\n'), 'C:/repo');
    expect(session.commands.map(command => command.status)).toEqual(expected);
  });

  it('uses recorded effort and sums active turns across a long pause', () => {
    const records = [
      { type: 'session_meta', payload: { cwd: 'C:/repo', timestamp: '2026-01-01T00:00:00Z' } },
      { type: 'turn_context', payload: { model: 'codex', effort: 'medium' } },
      { type: 'response_item', payload: { type: 'message', role: 'user', content: [
        { text: '# Stage 8 follow-up: evidence' }
      ] } },
      { type: 'event_msg', timestamp: '2026-01-01T00:02:00Z', payload: { type: 'task_complete', duration_ms: 120000 } },
      { type: 'event_msg', timestamp: '2026-01-01T10:00:00Z', payload: { type: 'task_started' } },
      { type: 'turn_context', payload: { model: 'codex', effort: 'low' } },
      { type: 'event_msg', timestamp: '2026-01-01T10:03:00Z', payload: { type: 'turn_aborted' } },
    ];
    const session = parseRollout(records.map(record => JSON.stringify(record)).join('\n'), 'C:/repo');
    const pack = buildPack([session]);
    expect(pack).toContain('| Active turn time |');
    expect(pack).toContain('| 8 \u00b7 follow-up | codex | medium, low | 1 | 2 | 0 | 5 min |');
  });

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

describe('evidence outline', () => {
  it('recognizes follow-up stages and masks temporary checkout suffixes in commands', () => {
    const records = [
      { type: 'session_meta', payload: { cwd: 'C:/repo', session_id: 's1' } },
      { type: 'response_item', payload: { type: 'message', role: 'user', content: [
        { text: '# Stage 8 follow-up: evidence' }
      ] } }
    ];
    const session = parseRollout(records.map(record => JSON.stringify(record)).join('\n'), 'C:/repo');
    expect(session.stage).toBe('8 · follow-up');
    session.commands.push({ command: 'git clone . joindoctor-stage7-abc1234', status: '0' });
    expect(buildPack([session])).toContain('joindoctor-stage7-[redacted]');
  });

  const parent = {
    stage: '8 · Evidence', id: 'parent', model: 'codex', started: '2026-12-28T10:00:00Z',
    ended: '2026-12-28T10:10:00Z', prompts: ['# Prompt\n```\n## Nested\n```'],
    finals: ['## Response'], commands: [], capabilities: [], turns: 1, tokens: 0, malformed: 0
  };

  it('counts approval reviews with the active stage even when sessions arrive out of order', () => {
    const review = {
      ...parent, id: 'review', model: 'codex-auto-review', stage: 'unmatched',
      started: '2026-12-28T10:05:00Z', prompts: [], finals: []
    };
    const pack = buildPack([review, parent]);
    expect(pack).toContain('## 8 · Evidence · approval review · review');
    expect(pack).toContain('| 8 · Evidence | codex | unknown | 2 |');
    expect(pack).not.toContain('unmatched');
    expect(review.stage).toBe('unmatched');
  });

  it('keeps quoted headings and nested fences out of the outline', () => {
    const pack = buildPack([parent], 'abc1234 stage(8): evidence');
    expect(pack).toContain('````\n' + parent.prompts[0] + '\n````');
    expect(pack).toContain('```\n## Response\n```');
    const outline = pack.replace(/^(`{3,})\n[\s\S]*?^\1$/gm, '');
    expect(outline.match(/^#+ .+$/gm)).toEqual([
      '# Codex evidence pack', '## 8 · Evidence · parent', '## Summary'
    ]);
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

  it('redacts a folder prefix in a quoted search pattern', () => {
    const pattern = String.raw`[\\/]Users[\\/]Demo42-Ada[\\/]`;
    expect(redactPack(pattern, directory)).toBe(String.raw`[\\/]Users[\\/]~[\\/]`);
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
    expect(session.commands).toEqual([{ command: 'npm test', status: '2' }, { command: 'git status', status: 'unknown' }]);
    expect(buildPack([session])).not.toMatch(/private|node_modules|Codex agent history/);
  });
});
