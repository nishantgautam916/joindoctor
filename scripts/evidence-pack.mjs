/* global process, Buffer */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, URL } from 'node:url';

const home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(repo, 'evidence', 'CODEX_EVIDENCE_PACK.md');

export function redactPack(text, directory = os.homedir()) {
  const folder = path.win32.basename(directory);
  const token = folder.split('-')[0];
  if (!token) throw new Error('Cannot identify user folder');
  const variants = (value) => [value, encodeURIComponent(value), encodeURI(value)];
  const homes = [directory, directory.replaceAll('\\', '/'), directory.replaceAll('\\', '\\\\')];
  let result = text;
  for (const value of homes.flatMap(variants)) {
    result = result.replace(new RegExp('(?:file:/{2,3})?' + RegExp.escape(value), 'gi'), '~');
  }
  // Match the entire segment, including spaces, when a following separator bounds it.
  result = result.replace(/(?:file:\/{2,3})?[a-z]:[\\/]+Users[\\/]+[^\\/\r\n"'<>\x60)]+(?=[\\/])/gi, '~');
  // A truncated path at the end of a log line may have no following separator.
  result = result.replace(/(?:file:\/{2,3})?[a-z]:[\\/]+Users[\\/]+[^\\/\r\n"'<>\x60 )]+/gi, '~');
  for (const value of variants(folder)) {
    result = result.replace(new RegExp(RegExp.escape(value), 'gi'), '~');
  }
  // Privacy scans can quote the account prefix and display name separately.
  const displayName = folder.slice(token.length + 1);
  if (displayName.includes(' ')) {
    for (const value of variants(displayName)) {
      result = result.replace(new RegExp(RegExp.escape(value), 'gi'), '~');
    }
  }
  result = result.replace(new RegExp('(?<=[|\x22\x27])' + RegExp.escape(token) + '(?=[|)\\x22\\x27-])', 'gi'), '~');
  // A command can quote a search pattern that stops at the first space in the folder.
  const prefix = folder.split(' ')[0];
  if (prefix.startsWith(token + '-') && prefix !== folder) {
    result = result.replace(new RegExp(RegExp.escape(prefix), 'gi'), '~');
  }
  if (result.toLowerCase().includes(token.toLowerCase()) || result.toLowerCase().includes(folder.toLowerCase())) {
    throw new Error('Unsafe user folder identifier in evidence pack');
  }
  return result;
}

function commandLines(name, input) {
  if (name.endsWith('exec_command')) {
    let args = input;
    if (typeof input === 'string') {
      try { args = JSON.parse(input); } catch { return []; }
    }
    const command = args?.cmd ?? args?.command;
    return typeof command === 'string' ? [command] : [];
  }
  // Only retain literal shell commands from the JavaScript tool wrapper.
  const calls = /tools\.exec_command\s*\(\s*\{\s*['"]?cmd['"]?\s*:\s*(['"\x60])((?:\\[\s\S]|(?!\1)[^\\])*)\1/g;
  return [...String(input).matchAll(calls)].map((match) => match[2]).filter((line) => !line.includes('$' + '{'));
}

function exitStatus(value) {
  if (typeof value === 'object') {
    return Number.isInteger(value?.exit_code) ? String(value.exit_code) : 'unknown';
  }
  const header = String(value ?? '').split(/(?:^|\r?\n)(?:Output:|Final output:)/i, 1)[0];
  const status = header.match(/^(?:Process exited with code |exit_code[=: ]+)(-?\d+)\s*$/i);
  return status?.[1] ?? 'unknown';
}

function commandStatuses(output) {
  const text = Array.isArray(output) && output.every(block => typeof block?.text === 'string')
    ? output.map(block => block.text).join('\n') : output;
  const body = typeof text === 'string'
    ? text.replace(/^Script (?:completed|succeeded)\b[^\n]*\r?\n(?:Wall time [^\n]*\r?\n)?(?:Output:\r?\n)?/, '').trim()
    : text;

  // The wrapper can print one JSON result, an array, or separate results on successive lines.
  let results;
  try {
    const parsed = typeof body === 'string' ? JSON.parse(body) : body;
    results = Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    results = [];
    for (const line of body.split(/\r?\n/)) {
      if (!line.trimStart().startsWith('{')) continue;
      try {
        const result = JSON.parse(line);
        if ('exit_code' in result || 'session_id' in result || 'output' in result) results.push(result);
      } catch { continue; }
    }
    if (!results.length) results.push(body);
  }
  return results.map(result => exitStatus(result?.status === 'fulfilled' ? result.value : result));
}

const tokenFields = ['total_tokens', 'input_tokens', 'cached_input_tokens', 'output_tokens', 'reasoning_output_tokens'];
const tokenLabels = 'Tokens | Input | Cached input | Output | Reasoning';

function sumUsage(entries) {
  return Object.fromEntries(tokenFields.map(field => {
    let total = 0;
    for (const entry of entries) {
      if (!Number.isSafeInteger(entry?.[field]) || entry[field] < 0) return [field, null];
      total += entry[field];
      if (!Number.isSafeInteger(total)) throw new Error('Unsafe token total');
    }
    return [field, entries.length ? total : null];
  }));
}

function stageFrom(body) {
  const stage = body.match(/^#?\s*Stage\s+(\d+)\s+of\s+8\s*:\s*([A-Z]+)/im);
  if (stage) return stage[1] + ' · ' + stage[2];
  if (/^# Stage 8 follow-up:/im.test(body)) return '8 · follow-up';
  if (/^# Stage 7 completion:/im.test(body)) return '7 · Live verification';
  const version = body.match(/^# Version (1\.[12]), step (1|2b?|3|4):/im);
  if (version) {
    const labels = { 1: 'Plan', 2: 'Build', '2b': 'Amendments', 3: 'Test', 4: 'Review' };
    return 'v' + version[1] + ' · ' + labels[version[2]];
  }
  const combined = body.match(/^# Versions 1\.1 and 1\.2: (combined REVIEW|DOCUMENT|SHIP)/im);
  if (combined) return 'v1.1–1.2 · ' + combined[1];
  if (/^# Evidence pack: answer the submission form/im.test(body)) return 'Evidence pack';
  return '';
}

function safe(value) {
  return String(value ?? '').replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, '[email]')
    .replace(/\b(token|key|cookie|authorization|password|secret|api[_-]?key)(\s*[:=]\s*)\S+/gi, '$1$2[redacted]')
    .replace(/\r\n?/g, '\n');
}

function addMessage(messages, role, phase, body, timestamp) {
  if (role === 'user' && /^(?:The following is the Codex agent history\b|>>> TRANSCRIPT(?: DELTA)? START|<environment_context>|<turn_aborted>)/.test(body.trimStart())) return;
  const kind = role === 'user' ? 'Prompt' : ['final', 'final_answer'].includes(phase) ? 'Final' : 'Intermediate';
  messages.push({ kind, body: safe(body), timestamp });
}

function toolCapabilities(name, input, capabilities) {
  const has = tool => name === tool || new RegExp('\\btools\\.' + tool + '\\s*\\(').test(input);
  if (name === 'apply_patch') capabilities.add('apply-patch edits');
  if (name === 'web_search') capabilities.add('web search');
  if (has('write_stdin')) capabilities.add('process polling');
  if (has('mcp__node_repl__js')) capabilities.add('Node REPL');
  if (has('clock__curr_time')) capabilities.add('clock');
  if (name === 'send_message_to_user_async') capabilities.add('user update');
}

export function parseRollout(text, repoPath = repo) {
  const records = [];
  let malformed = 0;
  let ended = '';
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue;
    try {
      const record = JSON.parse(line);
      ended = record.timestamp || ended;
      const p = record.payload;
      if (['function_call_output', 'custom_tool_call_output'].includes(p?.type)) {
        record.payload = { type: p.type, call_id: p.call_id, statuses: commandStatuses(p.output) };
      } else if (p?.item?.type === 'CommandExecution') {
        // Only the shell argument and structured status belong in the pack.
        record.payload = { item: { type: p.item.type, command: p.item.command?.at(-1),
          status: p.item.status, exit_code: p.item.exit_code } };
      } else if (record.type === 'event_msg' && !['token_count', 'task_complete', 'task_started',
        'turn_complete', 'turn_started', 'turn_aborted', 'error', 'usage_limit'].includes(p?.type)
        && !['AgentMessage', 'FileChange', 'Extension'].includes(p?.item?.type)) continue;
      records.push(record);
    } catch { malformed++; }
  }
  const meta = records.find(r => r.type === 'session_meta')?.payload || {};
  if (!meta.cwd || path.resolve(meta.cwd).toLowerCase() !== path.resolve(repoPath).toLowerCase()) return null;
  const review = meta.thread_source === 'guardian_review' || meta.source?.subagent?.other === 'guardian';
  const capabilities = new Set();
  if (meta.source === 'exec') capabilities.add('non-interactive exec');
  if (review) capabilities.add('auto-review');
  const messages = [];
  const commands = [];
  const fallbackCommands = [];
  const callCommands = new Map();
  const usage = [];
  let webCalls = 0;
  let patchCalls = 0;
  const snapshots = [];
  const responses = new Set();
  const efforts = new Set();
  const starts = new Map();
  let turnCount = 0;
  let contexts = 0;
  let activeMs = 0;
  let timedTurns = 0;
  let outcome = 'in progress';
  let model = meta.model || '';
  let stage = '';
  let interrupted = false;
  let approvals = 0;
  let denials = 0;
  const completedMessages = records.some(r => r.payload?.item?.type === 'AgentMessage');
  for (const r of records) {
    const p = r.payload || {};
    if (r.type === 'turn_context') {
      contexts++;
      model = p.model || model;
      if (p.effort || p.reasoning_effort) efforts.add(p.effort || p.reasoning_effort);
    }
    if (r.type === 'event_msg' && ['task_started', 'turn_started'].includes(p.type)) {
      turnCount++;
      starts.set(p.turn_id, Date.parse(r.timestamp));
      outcome = 'in progress';
    }
    if (r.type === 'event_msg' && ['task_complete', 'turn_complete', 'turn_aborted'].includes(p.type)) {
      const duration = p.duration_ms ?? (Date.parse(r.timestamp) - starts.get(p.turn_id));
      if (Number.isFinite(duration) && duration >= 0) {
        activeMs += duration;
        timedTurns++;
      }
      starts.delete(p.turn_id);
      outcome = p.type === 'turn_aborted' ? 'failed' : 'completed';
      if (p.type === 'task_complete' && p.last_agent_message === null) outcome = 'failed';
    }
    if (p.type === 'usage_limit' || (p.type === 'error' && /usage.limit/i.test(p.message || ''))) {
      interrupted = true;
      outcome = 'interrupted by usage limit';
    } else if (p.type === 'error') outcome = 'failed';
    if (p.type === 'message' && p.role === 'user') {
      const body = (p.content || []).map(c => c.text || '').join('\n');
      if (/^# AGENTS\.md instructions\b/.test(body)) capabilities.add('AGENTS.md');
      else if (!review) {
        addMessage(messages, 'user', null, body, r.timestamp);
        stage ||= stageFrom(body);
        if (/^Your (?:previous |earlier )?turns? (?:was|were) cut off.*usage limit/i.test(body)) interrupted = true;
      }
    }
    // Completed message events include replies that may be absent from response_item.
    const reply = completedMessages ? p.item?.type === 'AgentMessage' && p.item
      : p.type === 'message' && p.role === 'assistant' && p;
    if (reply) {
      const body = (reply.content || []).map(c => c.text || '').join('\n');
      addMessage(messages, 'assistant', reply.phase, body, r.timestamp);
      if (review) {
        try {
          const decision = JSON.parse(body).outcome;
          if (decision === 'allow') approvals++;
          if (decision === 'deny') denials++;
        } catch { /* Plain-text review messages are not structured decisions. */ }
      }
    }
    if (r.type === 'token_usage_record' && p.usage && (!p.response_id || !responses.has(p.response_id))) {
      if (p.response_id) responses.add(p.response_id);
      usage.push(p.usage);
      model ||= p.model;
    }
    if (p.type === 'token_count') {
      const snapshot = p.info?.total_token_usage || p.total_token_usage;
      if (snapshot) snapshots.push(snapshot);
    }
    if (p.item?.type === 'Extension' && p.item.kind === 'web.search') capabilities.add('web search');
    if (p.item?.type === 'FileChange' && p.item.status === 'completed') capabilities.add('apply-patch edits');
    if (p.item?.type === 'CommandExecution' && typeof p.item.command === 'string') {
      const command = safe(p.item.command);
      const status = Number.isInteger(p.item.exit_code) ? String(p.item.exit_code) : p.item.status || 'unknown';
      commands.push({ command, status });
      if (/^\s*(?:Get-Content|cat|type)\b[^\n;]*SKILL\.md/i.test(command)) capabilities.add('skills');
      if (/\bgit\s+commit\b/.test(command)) capabilities.add('git commits');
    }
    if (r.type === 'response_item' && ['function_call', 'custom_tool_call'].includes(p.type)) {
      const name = p.name || '';
      const input = p.input ?? p.arguments ?? p.args;
      if (name === 'exec' && typeof input === 'string') {
        if (/\btools\.web__run\s*\(/.test(input)) webCalls++;
        if (/\btools\.apply_patch\s*\(/.test(input)) patchCalls++;
      }
      toolCapabilities(name, typeof input === 'string' ? input : '', capabilities);
      if (name === 'exec' || name.endsWith('exec_command')) {
        callCommands.set(p.call_id, commandLines(name, input));
      }
    }
    if (r.type === 'response_item' && ['function_call_output', 'custom_tool_call_output'].includes(p.type)) {
      const lines = callCommands.get(p.call_id) || [];
      const statuses = p.statuses.length === lines.length ? p.statuses : [];
      lines.forEach((command, i) => fallbackCommands.push({ command: safe(command), status: statuses[i] ?? 'unknown' }));
      callCommands.delete(p.call_id);
    }
  }
  const prompts = messages.filter(m => m.kind === 'Prompt').map(m => m.body);
  const finals = messages.filter(m => m.kind === 'Final').map(m => m.body);
  if (!review && turnCount > 1) capabilities.add('resume');
  if (stage === 'v1.1 · Review' && !finals.length && outcome === 'failed' &&
      /Sessions 12 and 17 each had a usage-limit interruption/.test(fs.readFileSync(path.join(repo, 'evidence/README.md'), 'utf8'))) {
    // The evidence index records the usage-limit interruption and postponed review.
    outcome = 'interrupted by usage limit';
    interrupted = true;
  }
  if (interrupted && outcome === 'completed') outcome = 'completed after usage limit';
  if (outcome === 'failed' && review) outcome = 'failed (interrupted)';
  // A guardian can carry a cumulative snapshot from an earlier review without spending tokens here.
  const breakdown = sumUsage(usage.length || (review && meta.parent_thread_id) ? usage : snapshots.slice(-1));
  return {
    stage: stage || 'unmatched', id: meta.id || meta.session_id || path.basename(repoPath),
    parent: meta.parent_thread_id, review, started: meta.timestamp || records[0]?.timestamp || '',
    ended: ended || meta.timestamp || '', activeMs: timedTurns ? activeMs : null,
    timedTurns, turns: review ? turnCount || contexts : Math.max(turnCount, contexts, prompts.length), model: safe(model),
    effort: safe([...efforts].join(', ') || meta.effort || meta.reasoning_effort),
    messages, prompts, finals, commands: commands.length ? commands : fallbackCommands,
    capabilities: [...capabilities], approvals, denials, outcome, breakdown, tokens: breakdown.total_tokens, malformed,
    webCalls, patchCalls
  };
}

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : e.isFile() && e.name.startsWith('rollout-') ? [p] : [];
  });
}

function quoteBody(body) {
  const runs = body.match(/`+/g) || [];
  const fence = '`'.repeat(Math.max(3, ...runs.map(run => run.length + 1)));
  return [fence, body, fence, ''];
}

function duration(ms) {
  if (!Number.isFinite(ms)) return '—';
  const hours = Math.floor(ms / 3600000);
  const minutes = Math.floor(ms / 60000) % 60;
  const seconds = (ms % 60000 / 1000).toFixed(3);
  return (hours ? hours + 'h ' : '') + minutes + 'm ' + seconds + 's';
}

function tokenCells(usage) {
  return tokenFields.map(field => usage?.[field]?.toLocaleString('en-US') ?? '—').join(' | ');
}

function groupBy(sessions, field) {
  const groups = new Map();
  for (const session of sessions) {
    const key = session[field] || 'unknown';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(session);
  }
  return groups;
}

function totalRow(key, items) {
  const usage = sumUsage(items.filter(s => s.breakdown?.total_tokens != null).map(s => s.breakdown));
  const ms = items.reduce((sum, s) => sum + (s.activeMs ?? 0), 0);
  const turns = items.reduce((sum, s) => sum + s.turns, 0);
  return '| ' + key + ' | ' + items.length + ' | ' + turns + ' | ' + duration(ms) + ' | ' + tokenCells(usage) + ' |';
}

function overview(sessions) {
  const readme = fs.readFileSync(path.join(repo, 'README.md'), 'utf8');
  const project = readme.match(/^# (.+)$/m)?.[1];
  const live = readme.match(/\[Open JoinDoctor\]\((https:\/\/[^)]+)\)/)?.[1];
  const site = new URL(live);
  const github = 'https://github.com/' + site.hostname.split('.')[0] + site.pathname.replace(/\/$/, '');
  const first = sessions[0]?.started.slice(0, 10);
  const last = sessions.map(s => s.ended).sort().at(-1)?.slice(0, 10);
  const reviews = sessions.filter(s => s.review);
  const missing = sessions.filter(s => s.breakdown?.total_tokens == null).length;
  const untimed = sessions.reduce((n, s) => n + s.turns - (s.timedTurns ?? 0), 0);
  const prompts = sessions.reduce((n, s) => n + s.prompts.length, 0);
  const finals = sessions.reduce((n, s) => n + s.finals.length, 0);
  const intermediate = sessions.reduce((n, s) => n + (s.messages?.filter(m => m.kind === 'Intermediate').length || 0), 0);
  const lines = ['# Codex evidence pack', '',
    '**' + project + '** · [Repository](' + github + ') · [Live site](' + live + ')',
    '', '**' + first + ' to ' + last + ' (UTC)** · **' + sessions.length + (sessions.length === 1 ? ' session** (' : ' sessions** (') +
    (sessions.length - reviews.length) + (sessions.length - reviews.length === 1 ? ' project chat and ' : ' project chats and ') + reviews.length + (reviews.length === 1 ? ' automatic review record).' : ' automatic review records).'),
    '', prompts + (prompts === 1 ? ' author prompt' : ' author prompts') + ' · ' + intermediate + (intermediate === 1 ? ' intermediate message' : ' intermediate messages') + ' · ' + finals + (finals === 1 ? ' final reply' : ' final replies') + ' (including review decisions).',
    '', '| # | Lifecycle stage | Start (UTC) | Active | Model | Effort | Turns | ' + tokenLabels + ' | Capabilities | Outcome |',
    '|---:|---|---|---:|---|---|---:|---:|---:|---:|---:|---:|---|---|'];
  for (const [i, s] of sessions.entries()) {
    const stage = s.stage + (s.review ? ' · auto-review' : '');
    const start = s.started.replace('T', ' ').replace(/\.\d+Z$/, '').replace(/Z$/, '');
    lines.push('| ' + [i + 1, stage, start, duration(s.activeMs), s.model || 'unknown', s.effort || 'unknown',
      s.turns, tokenCells(s.breakdown), s.capabilities.join(', ') || '—', s.outcome || 'unknown'].join(' | ') + ' |');
  }
  for (const [field, title] of [['model', 'Model'], ['stage', 'Lifecycle stage']]) {
    lines.push('', '**Totals by ' + title.toLowerCase() + '**', '',
      '| ' + title + ' | Sessions | Turns | Active turn time | ' + tokenLabels + ' |',
      '|---|---:|---:|---:|---:|---:|---:|---:|---:|');
    for (const [label, items] of groupBy(sessions, field)) lines.push(totalRow(label, items));
    lines.push(totalRow('All', sessions));
  }
  lines.push('', 'Tokens sum individual model responses. Cached input is part of input and reasoning is part of output. ' +
    'The total adds input and output once. A dash means the record lacks that value. Totals include only recorded usage. ' +
    (missing ? missing + (missing === 1 ? ' session lacks' : ' sessions lack') + ' individual token records. ' : '') +
    (sessions.some(s => s.breakdown?.total_tokens != null && tokenFields.some(f => s.breakdown[f] == null))
      ? 'Some records expose only a total, so the corresponding breakdown is unavailable.' : ''),
    '', 'Active time adds completed and aborted turn durations, including overlapping reviews. The ' + untimed + ' turns without a recorded duration add no time. ' +
    'A session can finish after an earlier interruption. The [evidence index](README.md) records the postponed v1.1 review.',
    '', '**Capabilities and sources**', '', '| Capability | Count | Evidence |', '|---|---:|---|');
  const sources = {
    'non-interactive exec': 'Rollout source marked exec',
    resume: 'Rollouts with multiple turns in the same project chat',
    'web search': 'Rollout web search events',
    'apply-patch edits': 'Completed rollout file changes',
    'auto-review': 'Rollout guardian review records',
    skills: 'Rollout skill instruction reads',
    'AGENTS.md': 'Rollout repository instructions',
    'process polling': 'Rollout write_stdin calls',
    'git commits': 'Rollout git commit commands',
    'Node REPL': 'Rollout Node REPL calls',
    clock: 'Rollout clock calls',
    'user update': 'Rollout asynchronous messages'
  };
  for (const [capability, source] of Object.entries(sources)) {
    const count = sessions.filter(s => s.capabilities.includes(capability)).length;
    if (count) lines.push('| ' + capability + ' | ' + count + (count === 1 ? ' session' : ' sessions') + ' | ' + source + ' |');
  }
  if (reviews.length) {
    const allowed = reviews.reduce((n, s) => n + s.approvals, 0);
    const denied = reviews.reduce((n, s) => n + s.denials, 0);
    lines.push('| Auto-review decisions | ' + allowed + ' allowed, ' + denied + ' denied | Rollout review replies |');
  }
  const webCalls = sessions.reduce((n, s) => n + (s.webCalls || 0), 0);
  const patchCalls = sessions.reduce((n, s) => n + (s.patchCalls || 0), 0);
  if (webCalls) lines.push('| Web tool requests | ' + webCalls + ' calls | Rollout web__run calls, including page reads |');
  if (patchCalls) lines.push('| Patch requests | ' + patchCalls + ' calls | Rollout apply_patch calls, including retries |');
  const automation = fs.readFileSync(path.join(repo, 'docs/08-automation.md'), 'utf8');
  const prReviews = automation.match(/Codex reviewed (?:\[)?PR #\d+|the connector reported \u201cCodex Review:/g) || [];
  const prs = new Set(automation.match(/PR #\d+/g));
  if (prReviews.length) {
    lines.push('| GitHub PR review | ' + prReviews.length + ' reviews on ' + prs.size +
      ' PRs | [Automation record](../docs/08-automation.md#pull-request-review) |');
  }
  if (automation.includes('The author created **JoinDoctor weekly maintenance check**')) {
    lines.push('| Scheduled task | 1 weekly task created | [Schedule](../docs/08-automation.md#weekly-codex-scheduled-task) |');
  }
  const workflows = ['ci', 'deploy'].filter(name => fs.existsSync(path.join(repo, '.github/workflows', name + '.yml')));
  if (workflows.length) {
    const links = workflows.map(name => '[' + name + '](../.github/workflows/' + name + '.yml)');
    lines.push('| GitHub Actions | ' + workflows.length + ' workflows | ' + links.join(' and ') + ' |');
  }
  lines.push(
    '', '**How this pack was produced**', '',
    'Generated ' + new Date().toISOString() + ' by `npm run evidence` from local Codex rollouts for this repository. ' +
    'An AI assistant helped draft the prompts for the author, who executed them in Codex. ' +
    'Home paths, user folder identifiers, email addresses and credential values are masked for privacy. ' +
    'The transcript includes author prompts and assistant messages in recorded order. It omits command output bodies, internal reasoning, ' +
    'synthetic review transcripts and this session?s closing summary, which follows generation. Review comments live on GitHub in ' +
    '[PR #1](' + github + '/pull/1) and [PR #2](' + github + '/pull/2).', '');
  return lines;
}

export function buildPack(sessions, commits = '') {
  sessions = sessions.map(s => ({ ...s, review: s.review ?? s.model === 'codex-auto-review' }))
    .sort((a, b) => a.started.localeCompare(b.started));
  const parents = sessions.filter(s => !s.review && s.stage !== 'unmatched');
  for (const s of sessions) {
    if (!s.review) continue;
    const parent = s.parent ? parents.find(p => p.id === s.parent)
      : parents.findLast(p => p.started <= s.started && p.ended >= s.started);
    s.stage = parent?.stage || 'approval review';
  }
  const lines = overview(sessions);
  for (const [i, s] of sessions.entries()) {
    const label = s.review && s.stage !== 'approval review' ? ' · approval review' : '';
    lines.push('## ' + s.stage + label + ' · ' + s.id, '',
      '- Session ' + (i + 1) + ' · ' + (s.outcome || 'unknown'),
      '- Start: ' + s.started, '- End: ' + s.ended,
      '- Model / effort: ' + (s.model || 'unknown') + ' / ' + (s.effort || 'unknown'),
      '- Turns / timed turns / active time: ' + s.turns + ' / ' + (s.timedTurns ?? 'unknown') + ' / ' + duration(s.activeMs),
      '- Capabilities: ' + (s.capabilities.join(', ') || '—'), '- Uninterpreted rollout records: ' + s.malformed, '',
      '**Transcript**', '');
    const messages = s.messages ?? [
      ...s.prompts.map(body => ({ kind: 'Prompt', body })),
      ...s.finals.map(body => ({ kind: 'Final', body }))
    ];
    for (const m of messages) {
      lines.push('**' + m.kind + '** · ' + (m.timestamp || 'time unavailable'), '', ...quoteBody(m.body));
    }
    if (!messages.length) lines.push('No recorded messages.', '');
    lines.push('**Commands**', '');
    for (const c of s.commands) {
      const command = c.command.replace(/(joindoctor-stage\d+-)[a-f0-9]{7}\b/gi, '$1[redacted]');
      const status = /^-?\d+$/.test(c.status) ? 'exit ' + c.status : c.status;
      lines.push('**' + status + '**', '', ...quoteBody(command));
    }
    if (!s.commands.length) lines.push('No recorded shell commands.', '');
  }
  lines.push('## Summary', '', '**Commits by stage**', '');
  const grouped = new Map();
  for (const line of String(commits || '').split(/\r?\n/).filter(Boolean)) {
    const stage = line.match(/stage\((\d+)\)/i)?.[1] || 'other';
    if (!grouped.has(stage)) grouped.set(stage, []);
    grouped.get(stage).push(safe(line));
  }
  for (const [stage, items] of [...grouped].sort(([a], [b]) => Number(a) - Number(b))) {
    lines.push('**' + (stage === 'other' ? 'Other' : 'Stage ' + stage) + '**', '', ...items.map(x => '- ' + x), '');
  }
  const pack = redactPack(lines.join('\n').replace(/[ \t]+(?=\n)/g, ''));
  if (Buffer.byteLength(pack) >= 10_000_000) throw new Error('Evidence pack exceeds the submission size limit');
  return pack;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const sessions = walk(path.join(home, 'sessions')).map(f => parseRollout(fs.readFileSync(f, 'utf8'))).filter(Boolean);
  const { execFileSync } = await import('node:child_process');
  let commits;
  try { commits = execFileSync('git', ['log', '--format=%h %s'], { cwd: repo, encoding: 'utf8' }).split(/\r?\n/).filter(Boolean).join('\n'); } catch { commits = 'Commit history was unavailable.'; }
  const pack = buildPack(sessions, commits);
  fs.writeFileSync(out, pack);
  process.stdout.write(`Wrote ${path.relative(repo, out)} (${Buffer.byteLength(pack)} bytes, ${sessions.length} sessions)\n`);
}
