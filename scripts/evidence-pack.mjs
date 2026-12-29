/* global process, Buffer */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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

export function parseRollout(text, repoPath = repo) {
  const lines = text.split(/\r?\n/);
  const records = [];
  let metaText = '';
  let malformed = 0;
  for (const line of lines) {
    if (!line) continue;
    if (line.includes('"type":"session_meta"')) metaText = line;
    try {
      const record = JSON.parse(line);
      const payload = record.payload;
      if (['function_call_output', 'custom_tool_call_output'].includes(payload?.type)) {
        record.payload = { type: payload.type, call_id: payload.call_id, statuses: commandStatuses(payload.output) };
      } else if (record.type === 'event_msg' && payload?.type !== 'token_count') {
        record.payload = { type: payload?.type, duration_ms: payload?.duration_ms };
      }
      records.push(record);
    } catch { malformed++; }
  }
  const metaRecord = records.find((r) => r.type === 'session_meta');
  const meta = metaRecord?.payload || {};
  const rawMeta = metaText || '';
  const get = (key) => rawMeta.match(new RegExp('"' + key + '":"((?:\\\\.|[^"\\\\])*)"'))?.[1]?.replaceAll('\\\\', '\\');
  const cwd = meta.cwd || get('cwd') || '';
  if (path.resolve(cwd).toLowerCase() !== path.resolve(repoPath).toLowerCase()) return null;
  const safe = (s) => String(s ?? '').replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, '[email]')
    .replace(/(?:token|key|cookie|authorization)(\s*[:=]\s*)\S+/gi, '$1[redacted]').replace(/\r\n?/g, '\n');
  const stageFrom = (s) => (s.match(/Stage\s+(\d+)\s+of\s+8\s*:\s*([A-Z]+)/i) ||
    s.match(/^#?\s*Stage\s+(\d+)\s+(follow-up):/im) || s.match(/stage\s+(\d+)\s*[-·]\s*([A-Z][\w-]*)/i));
  const prompts = [];
  const finals = [];
  const commands = [];
  let turnCount = 0;
  let stage = '';
  let model = meta.model || '';
  const efforts = new Set();
  let fallbackEffort = meta.effort || meta.reasoning_effort || '';
  let activeMs = 0;
  let timedTurns = 0;
  let turnStart;
  let started = meta.timestamp || records[0]?.timestamp || '';
  let ended = records.at(-1)?.timestamp || started;
  let tokenTotal = 0;
  let previousTokens = 0;
  const callCommands = new Map();
  const capabilities = new Set();
  for (const r of records) {
    ended = r.timestamp || ended;
    const p = r.payload || {};
    if (r.type === 'turn_context') {
      model = p.model || model;
      const effort = p.effort || p.reasoning_effort;
      if (effort) efforts.add(effort);
      turnCount++;
    }
    if (r.type === 'event_msg' && ['task_started', 'turn_started'].includes(p.type)) {
      turnStart = Date.parse(r.timestamp);
    }
    if (r.type === 'event_msg' && ['task_complete', 'turn_complete', 'turn_aborted'].includes(p.type)) {
      const duration = p.duration_ms ?? (Date.parse(r.timestamp) - turnStart);
      if (Number.isFinite(duration) && duration >= 0) {
        activeMs += duration;
        timedTurns++;
      }
      turnStart = undefined;
    }
    if (p.type === 'message') {
      const body = (p.content || []).map((c) => c.text || '').join('\n');
      // Approval requests embed entire tool transcripts as synthetic user messages.
      if (p.role === 'user' && /^(?:The following is the Codex agent history\b|>>> TRANSCRIPT(?: DELTA)? START)/.test(body.trimStart())) continue;
      if (p.role === 'user') { prompts.push(safe(body)); const m = stageFrom(body); if (m) stage = `${m[1]} · ${m[2]}`; }
      if (p.role === 'assistant' && (p.phase === 'final' || p.phase === 'final_answer')) finals.push(safe(body));
      if (p.role === 'user') {
        const setting = body.match(/Stage\s+\d+\s+of\s+8[^\n]*?model:\s*([^,\s)]+)[,;]\s*effort:\s*([^,\s)]+)/i);
        if (setting) { model = setting[1]; fallbackEffort ||= setting[2]; }
      }
    }
    if (p.type === 'token_count') {
      const usage = p.info?.total_token_usage || p.total_token_usage || {};
      const current = Number(usage.total_tokens || 0);
      tokenTotal += Math.max(0, current - previousTokens); previousTokens = current;
    }
    if (r.type === 'response_item' && ['function_call', 'custom_tool_call'].includes(p.type)) {
      const name = p.name || '';
      if (/^exec$|exec_command$/.test(name)) {
        capabilities.add('non-interactive exec');
        callCommands.set(p.call_id, commandLines(name, p.input ?? p.arguments ?? p.args));
      }
      if (/apply_patch/.test(name)) capabilities.add('apply-patch edits');
      if (/web|search/i.test(name)) capabilities.add('live web search');
      if (/write_stdin/.test(name)) capabilities.add('session resume');
      const inputText = typeof p.input === 'string' ? p.input : JSON.stringify(p.input || p.arguments || p.args || {});
      if (/apply_patch/.test(inputText)) capabilities.add('apply-patch edits');
      if (/web__run|search_query/.test(inputText)) capabilities.add('live web search');
      if (/write_stdin/.test(inputText)) capabilities.add('session resume');
      if (/git\s+commit/.test(inputText)) capabilities.add('git commits');
    }
    if (r.type === 'response_item' && ['function_call_output', 'custom_tool_call_output'].includes(p.type)) {
      const lines = callCommands.get(p.call_id) || [];
      // An incomplete batch cannot establish which command produced a given result.
      const statuses = p.statuses.length === lines.length ? p.statuses : [];
      lines.forEach((command, i) => commands.push({ command: safe(command), status: statuses[i] ?? 'unknown' }));
      callCommands.delete(p.call_id);
    }
    if (p.type === 'task_complete' || p.type === 'turn_complete') capabilities.add('completed turn');
    if (/task_abort|turn_aborted|process_stopped|usage_limit/i.test(p.type || '')) capabilities.add(`interrupted: ${safe(p.type)}`);
  }
  if (/auto_review/.test(rawMeta)) capabilities.add('automatic approval review');
  if (meta.permission_profile?.file_system) capabilities.add('sandboxed command execution');
  if (commands.some((c) => /git\s+commit/.test(c.command))) capabilities.add('git commits');
  return { stage: stage || 'unmatched', id: meta.session_id || get('session_id') || path.basename(repoPath), started, ended, activeMs: timedTurns ? activeMs : null, model: safe(model), effort: safe([...efforts].join(', ') || fallbackEffort), prompts, finals, commands, capabilities: [...capabilities], turns: turnCount || prompts.length, tokens: tokenTotal, malformed };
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

export function buildPack(sessions, commits = '') {
  const lines = ['# Codex evidence pack', '', `Generated ${new Date().toISOString()}.`, '', 'Rollout records that could not be parsed are counted per session. Command output bodies are omitted. Unknown command statuses mean the rollout did not expose a matching completion record in an interpretable form. Active turn time sums recorded completed and aborted turns across sessions, including approval reviews.', ''];
  sessions = sessions.map(s => ({ ...s })).sort((a, b) => a.started.localeCompare(b.started));
  const parents = sessions.filter(s => s.model !== 'codex-auto-review' && s.stage !== 'unmatched');
  for (const s of sessions) {
    if (s.model !== 'codex-auto-review') continue;
    const parent = parents.findLast(p => p.started <= s.started && p.ended >= s.started);
    s.stage = parent?.stage || 'approval review';
  }
  for (const s of sessions) {
    lines.push(`## ${s.stage}${s.model === 'codex-auto-review' && s.stage !== 'approval review' ? ' · approval review' : ''} · ${s.id}`, '', `- Start: ${s.started}`, `- End: ${s.ended}`, `- Model / effort: ${s.model || 'unknown'} / ${s.effort || 'unknown'}`, `- Turns / tokens: ${s.turns} / ${s.tokens}`, `- Capabilities: ${s.capabilities.join(', ') || 'not interpreted'}`, `- Uninterpreted rollout records: ${s.malformed}`, '', '**User prompts**', '');
    s.prompts.forEach(p => lines.push(...quoteBody(p)));
    lines.push('**Final assistant responses**', '');
    s.finals.forEach(p => lines.push(...quoteBody(p)));
    lines.push('**Commands**', '');
    for (const c of s.commands) {
      // Temporary checkout names can contain obsolete commit identifiers.
      const command = c.command.replace(/(joindoctor-stage\d+-)[a-f0-9]{7}\b/gi, '$1[redacted]');
      lines.push('- ' + command + ' — exit ' + c.status);
    }
    lines.push('');
  }
  lines.push('## Summary', '', '| Stage | Model | Effort | Sessions | Turns | Tokens | Active turn time | Commits |', '|---|---|---:|---:|---:|---:|---:|---|');
  const grouped = new Map();
  for (const line of String(commits || '').split(/\r?\n/).filter(Boolean)) {
    const stage = line.match(/stage\((\d+)\)/i)?.[1] || 'other';
    if (!grouped.has(stage)) grouped.set(stage, []);
    grouped.get(stage).push(line);
  }
  const byStage = new Map();
  for (const s of sessions) {
    const key = s.stage;
    if (!byStage.has(key)) byStage.set(key, []);
    byStage.get(key).push(s);
  }
  for (const [stage, items] of byStage) {
    const totalTurns = items.reduce((n, x) => n + x.turns, 0);
    const totalTokens = items.reduce((n, x) => n + x.tokens, 0);
    const timed = items.filter(item => Number.isFinite(item.activeMs));
    const activeMs = timed.reduce((sum, item) => sum + item.activeMs, 0);
    const span = timed.length ? Math.round(activeMs / 60000) + ' min' : 'unknown';
    const efforts = new Set(items.filter(item => item.model !== 'codex-auto-review')
      .flatMap(item => (item.effort || '').split(', ')).filter(Boolean));
    const stageNo = stage.match(/^\d+/)?.[0] || 'other';
    lines.push(`| ${stage} | ${items[0].model || 'unknown'} | ${[...efforts].join(', ') || items[0].effort || 'unknown'} | ${items.length} | ${totalTurns} | ${totalTokens} | ${span} | ${(grouped.get(stageNo) || []).length} |`);
  }
  lines.push('', '**Commits by stage**', '');
  for (const [stage, items] of [...grouped].sort(([a], [b]) => Number(a) - Number(b))) lines.push(`**${stage === 'other' ? 'Other' : `Stage ${stage}`}**`, '', ...items.map((x) => `- ${x}`), '');
  let pack = lines.join('\n');
  if (Buffer.byteLength(pack) > 8 * 1024 * 1024) {
    pack = pack.replace(/\*\*Commands\*\*[\s\S]*?(?=\n## |$)/g, '**Commands**\n\nCommand lists truncated to keep the pack below 8 MB.\n\n');
  }
  return redactPack(pack.replace(/[ \t]+(?=\n)/g, ''));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const sessions = walk(path.join(home, 'sessions')).map((f) => { try { return parseRollout(fs.readFileSync(f, 'utf8')); } catch { return null; } }).filter(Boolean);
  const { execFileSync } = await import('node:child_process');
  let commits;
  try { commits = execFileSync('git', ['log', '--format=%h %s'], { cwd: repo, encoding: 'utf8' }).split(/\r?\n/).filter(Boolean).join('\n'); } catch { commits = 'Commit history was unavailable.'; }
  const pack = buildPack(sessions, commits);
  fs.writeFileSync(out, pack);
  process.stdout.write(`Wrote ${path.relative(repo, out)} (${Buffer.byteLength(pack)} bytes, ${sessions.length} sessions)\n`);
}
