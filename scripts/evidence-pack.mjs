/* global process, Buffer */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(repo, 'evidence', 'CODEX_EVIDENCE_PACK.md');

export function parseRollout(text, repoPath = repo) {
  const lines = text.split(/\r?\n/);
  const records = [];
  let metaText = '';
  let malformed = 0;
  for (const line of lines) {
    if (!line) continue;
    if (line.includes('"type":"session_meta"')) metaText = line;
    try { records.push(JSON.parse(line)); } catch { malformed++; }
  }
  const metaRecord = records.find((r) => r.type === 'session_meta');
  const meta = metaRecord?.payload || {};
  const rawMeta = metaText || '';
  const get = (key) => rawMeta.match(new RegExp('"' + key + '":"((?:\\\\.|[^"\\\\])*)"'))?.[1]?.replaceAll('\\\\', '\\');
  const cwd = meta.cwd || get('cwd') || '';
  if (path.resolve(cwd).toLowerCase() !== path.resolve(repoPath).toLowerCase()) return null;
  const homeVariants = [os.homedir(), os.homedir().replaceAll('\\', '\\\\'), os.homedir().replaceAll('\\', '/')];
  const safe = (s) => {
    let value = String(s ?? '');
    for (const homePath of homeVariants) value = value.replace(new RegExp(homePath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '~');
    return value.replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, '[email]').replace(/(?:token|key|cookie|authorization)(\s*[:=]\s*)\S+/gi, '$1[redacted]').replace(/\r\n?/g, '\n');
  };
  const stageFrom = (s) => (s.match(/Stage\s+(\d+)\s+of\s+8\s*:\s*([A-Z]+)/i) || s.match(/stage\s+(\d+)\s*[-·]\s*([A-Z][\w-]*)/i));
  const prompts = [];
  const finals = [];
  const commands = [];
  let turnCount = 0;
  let stage = '';
  let model = meta.model || '';
  let effort = '';
  let started = meta.timestamp || records[0]?.timestamp || '';
  let ended = records.at(-1)?.timestamp || started;
  let tokenTotal = 0;
  let previousTokens = 0;
  const callCommands = new Map();
  const callStatuses = new Map();
  const capabilities = new Set();
  for (const r of records) {
    ended = r.timestamp || ended;
    const p = r.payload || {};
    if (r.type === 'turn_context') { model = p.model || model; effort = p.reasoning_effort || effort; turnCount++; }
    if (p.type === 'message') {
      const body = (p.content || []).map((c) => c.text || '').join('\n');
      if (p.role === 'user') { prompts.push(safe(body)); const m = stageFrom(body); if (m) stage = `${m[1]} · ${m[2]}`; }
      if (p.role === 'assistant' && (p.phase === 'final' || p.phase === 'final_answer')) finals.push(safe(body));
      if (p.role === 'user') {
        const setting = body.match(/Stage\s+\d+\s+of\s+8[^\n]*?model:\s*([^,\s)]+)[,;]\s*effort:\s*([^,\s)]+)/i);
        if (setting) { model = setting[1]; effort = setting[2]; }
      }
    }
    if (p.type === 'token_count') {
      const usage = p.info?.total_token_usage || p.total_token_usage || {};
      const current = Number(usage.total_tokens || 0);
      tokenTotal += Math.max(0, current - previousTokens); previousTokens = current;
    }
    if (r.type === 'response_item' && ['function_call', 'custom_tool_call'].includes(p.type)) {
      const name = p.name || '';
      if (/^exec$|exec_command/.test(name)) { capabilities.add('non-interactive exec'); const input = p.input || p.arguments || p.args || {}; callCommands.set(p.call_id, typeof input === 'string' ? input : (input.cmd || input.command || JSON.stringify(input))); }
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
      const result = Array.isArray(p.output) ? p.output.map((x) => x.text || '').join(' ') : String(p.output || '');
      const status = result.match(/exit_code\D+(\d+)/i) || result.match(/exit_code[=: ]+(\d+)/i);
      callStatuses.set(p.call_id, status ? status[1] : /Script completed|Script succeeded|exit 0/i.test(result) ? '0' : /failed|error|exit 1/i.test(result) ? '1' : 'unknown');
      if (callCommands.has(p.call_id)) commands.push({ command: safe(callCommands.get(p.call_id)), status: callStatuses.get(p.call_id) });
    }
    if (p.type === 'task_complete' || p.type === 'turn_complete') capabilities.add('completed turn');
    if (/task_abort|turn_aborted|process_stopped|usage_limit/i.test(p.type || '')) capabilities.add(`interrupted: ${safe(p.type)}`);
  }
  if (/auto_review/.test(rawMeta)) capabilities.add('automatic approval review');
  if (meta.permission_profile?.file_system) capabilities.add('sandboxed command execution');
  if (commands.some((c) => /git\s+commit/.test(c.command))) capabilities.add('git commits');
  return { stage: stage || 'unmatched', id: meta.session_id || get('session_id') || path.basename(repoPath), started, ended, model: safe(model), effort: safe(effort), prompts, finals, commands, capabilities: [...capabilities], turns: turnCount || prompts.length, tokens: tokenTotal, malformed };
}

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : e.isFile() && e.name.startsWith('rollout-') ? [p] : [];
  });
}

export function buildPack(sessions, commits = '') {
  const lines = ['# Codex evidence pack', '', `Generated ${new Date().toISOString()}.`, '', 'Rollout records that could not be parsed are counted per session. Command output bodies are omitted. Unknown command statuses mean the rollout did not expose a matching completion record in an interpretable form.', ''];
  for (const s of sessions.sort((a, b) => a.started.localeCompare(b.started))) {
    lines.push(`## ${s.stage} · ${s.id}`, '', `- Start: ${s.started}`, `- End: ${s.ended}`, `- Model / effort: ${s.model || 'unknown'} / ${s.effort || 'unknown'}`, `- Turns / tokens: ${s.turns} / ${s.tokens}`, `- Capabilities: ${s.capabilities.join(', ') || 'not interpreted'}`, `- Uninterpreted rollout records: ${s.malformed}`, '', '### User prompts', '');
    s.prompts.forEach((p, i) => lines.push(`${i + 1}. ${p}`, ''));
    lines.push('### Final assistant responses', '');
    s.finals.forEach((p, i) => lines.push(`${i + 1}. ${p}`, ''));
    lines.push('### Commands', '');
    s.commands.forEach((c) => lines.push('- ' + c.command + ' — exit ' + c.status));
    lines.push('');
  }
  lines.push('## Summary', '', '| Stage | Model | Effort | Sessions | Turns | Tokens | Duration | Commits |', '|---|---|---:|---:|---:|---:|---:|---|');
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
    const starts = items.map((x) => Date.parse(x.started)).filter(Number.isFinite);
    const ends = items.map((x) => Date.parse(x.ended)).filter(Number.isFinite);
    const span = starts.length && ends.length ? `${Math.round((Math.max(...ends) - Math.min(...starts)) / 60000)} min` : 'unknown';
    const stageNo = stage.match(/^\d+/)?.[0] || 'other';
    lines.push(`| ${stage} | ${items[0].model || 'unknown'} | ${items[0].effort || 'unknown'} | ${items.length} | ${totalTurns} | ${totalTokens} | ${span} | ${(grouped.get(stageNo) || []).length} |`);
  }
  lines.push('', '## Commits by stage', '');
  for (const [stage, items] of [...grouped].sort(([a], [b]) => Number(a) - Number(b))) lines.push(`### ${stage === 'other' ? 'Other' : `Stage ${stage}`}`, '', ...items.map((x) => `- ${x}`), '');
  return lines.join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const sessions = walk(path.join(home, 'sessions')).map((f) => { try { return parseRollout(fs.readFileSync(f, 'utf8')); } catch { return null; } }).filter(Boolean);
  const { execFileSync } = await import('node:child_process');
  let commits;
  try { commits = execFileSync('git', ['log', '--format=%h %s'], { cwd: repo, encoding: 'utf8' }).split(/\r?\n/).filter(Boolean).join('\n'); } catch { commits = 'Commit history was unavailable.'; }
  let pack = buildPack(sessions, commits);
  if (Buffer.byteLength(pack) > 8 * 1024 * 1024) { pack = pack.replace(/### Commands[\s\S]*?(?=\n## |$)/g, '### Commands\n\nCommand lists truncated to keep the pack below 8 MB.\n\n'); }
  pack = pack.replace(/[ \t]+(?=\n)/g, '');
  fs.writeFileSync(out, pack);
  process.stdout.write(`Wrote ${path.relative(repo, out)} (${Buffer.byteLength(pack)} bytes, ${sessions.length} sessions)\n`);
}
