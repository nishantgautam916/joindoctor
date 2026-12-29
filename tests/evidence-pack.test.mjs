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
    expect(pack).toContain('| 8 · follow-up | 1 | 2 | 5m 0.000s |');
    expect(pack).toContain('| codex | medium, low | 2 |');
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
    expect(pack).toContain('| 8 · Evidence | 2 |');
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

describe('submission overview', () => {
  const parse = (records, meta = {}) => parseRollout([
    { type: 'session_meta', payload: { cwd: 'C:/repo', id: 'project', source: 'exec',
      timestamp: '2026-12-29T01:00:00Z', ...meta } },
    ...records
  ].map(r => JSON.stringify(r)).join('\n'), 'C:/repo');

  it('adds individual usage once and leaves inherited review snapshots out of the total', () => {
    const usage = { input_tokens: 100, cached_input_tokens: 80, output_tokens: 20,
      reasoning_output_tokens: 5, total_tokens: 120 };
    const record = { type: 'token_usage_record', payload: { response_id: 'a', usage } };
    const snapshot = { type: 'event_msg', payload: { type: 'token_count',
      info: { total_token_usage: { total_tokens: 999 } } } };
    const project = parse([
      { type: 'turn_context', payload: { model: 'codex', effort: 'medium' } },
      { type: 'response_item', payload: { type: 'message', role: 'user',
        content: [{ text: '# Version 1.2, step 2b: BUILD amendments' }] } },
      record, record, { ...record, payload: { ...record.payload, response_id: 'b' } }, snapshot
    ]);
    const review = parse([snapshot], { id: 'review', parent_thread_id: 'project',
      thread_source: 'guardian_review', model: 'codex-auto-review', timestamp: '2026-12-29T01:10:00Z' });
    expect(project.tokens).toBe(240);
    expect(review.tokens).toBeNull();
    const pack = buildPack([review, project]);
    expect(pack).toContain('| v1.2 \u00b7 Amendments | 2 | 1 | 0m 0.000s | 240 | 200 | 160 | 40 | 10 |');
    expect(pack).toContain('1 session lacks individual token records');
    expect(pack).not.toContain('999');
    expect(pack).toContain('v1.2 \u00b7 Amendments \u00b7 approval review \u00b7 review');
  });

  it('keeps the total alone when the components are absent', () => {
    const session = parse([{ type: 'event_msg', payload: { type: 'token_count',
      info: { total_token_usage: { total_tokens: 17 } } } }]);
    const pack = buildPack([session]);
    expect(pack).toContain('| 17 | \u2014 | \u2014 | \u2014 | \u2014 |');
    expect(pack).toContain('breakdown is unavailable');
  });

  it('prints timestamped replies once in order and excludes output bodies and private context', () => {
    const reply = { type: 'response_item', payload: { type: 'message', role: 'assistant',
      phase: 'commentary', content: [{ text: 'Progress at C:\\Users\\Demo42-Ada Example\\work' }] } };
    const event = (phase, content, timestamp) => ({ type: 'event_msg', timestamp,
      payload: { type: 'item_completed', item: { type: 'AgentMessage', phase, content } } });
    const session = parse([
      { type: 'response_item', payload: { type: 'message', role: 'user',
        content: [{ text: '# AGENTS.md instructions for private config' }] } },
      { type: 'response_item', payload: { type: 'message', role: 'user',
        content: [{ text: '# Stage 8 follow-up: testing' }] } },
      reply, event('commentary', reply.payload.content, '2026-12-29T01:00:01Z'),
      { type: 'event_msg', payload: { type: 'item_completed', item: { type: 'CommandExecution',
        command: ['shell', '-Command', 'npm test'], exit_code: 1, aggregated_output: 'private output' } } },
      event('final_answer', [{ text: 'Done for test@example.org token=abc123' }], '2026-12-29T01:00:02Z'),
      { type: 'event_msg', payload: { type: 'task_complete', duration_ms: 2000 } }
    ]);
    const pack = buildPack([session]);
    expect(pack.match(/Progress at/g)).toHaveLength(1);
    expect(pack.indexOf('**Intermediate** \u00b7 2026-12-29T01:00:01Z')).toBeLessThan(pack.indexOf('**Final** \u00b7 2026-12-29T01:00:02Z'));
    expect(pack).toContain('Done for [email] token=[redacted]');
    expect(pack).toContain('**exit 1**');
    expect(pack).toContain('AGENTS.md');
    expect(pack).not.toMatch(/private output|private config|Demo42|example\.org|abc123/);
  });

  it('reports interruptions and resumed completion using recorded turn events', () => {
    const start = { type: 'event_msg', payload: { type: 'task_started' } };
    const limit = { type: 'event_msg', payload: { type: 'usage_limit' } };
    const finish = { type: 'event_msg', payload: { type: 'task_complete', duration_ms: 1000 } };
    expect(parse([start, limit]).outcome).toBe('interrupted by usage limit');
    const resumed = parse([start, limit, start, finish]);
    expect(resumed.outcome).toBe('completed after usage limit');
    expect(resumed.capabilities).toContain('resume');
    expect(parse([start, { type: 'event_msg', payload: { type: 'turn_aborted' } }]).outcome).toBe('failed');
    expect(parse([start]).outcome).toBe('in progress');
  });

  it('hides separate account and name patterns in commands while retaining the final privacy check', () => {
    const directory = 'C:\\Users\\Demo42-Ada Example';
    expect(redactPack('Select-String -Pattern "Demo42|Ada Example"', directory)).toBe('Select-String -Pattern "~|~"');
    expect(() => redactPack('unexpected Demo42', directory)).toThrow('Unsafe user folder');
  });
});
