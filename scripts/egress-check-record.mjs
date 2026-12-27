#!/usr/bin/env node
// User data egress check — composes the public record.
//
// Reads the working directory the workflow fills in (.egress/): scan.json and scan.md from
// scripts/security-scan-egress.mjs, parts.json and each part's review and result,
// and rules.diff, the change to the review's own rules (the accepted patterns,
// the prompt and the allow-list), which are outside the scan. Decides the overall verdict
// and writes:
//   comment.md   the record posted as a comment on the commit (permanent and public)
//   verdict.txt  CLEAR, ATTENTION or INCOMPLETE — the workflow's exit status follows it
//
// Usage:
//   node scripts/egress-check-record.mjs --dir .egress --model NAME --run-url URL
//        [--repo-url URL] [--range a..b] [--max-credits N]

import fs from 'node:fs';
import path from 'node:path';
import {readReviews} from './egress-review.mjs';

function arg(name, dflt = '') {
    const i = process.argv.indexOf(name);
    return i === -1 || i + 1 >= process.argv.length ? dflt : process.argv[i + 1];
}

const dir = path.resolve(arg('--dir', '.egress'));
const model = arg('--model', 'unknown model');
const runUrl = arg('--run-url');
const repoUrl = arg('--repo-url');
const maxCredits = arg('--max-credits');

const readIf = f => (fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), 'utf8') : null);
const scanRaw = readIf('scan.json');
const scan = scanRaw ? JSON.parse(scanRaw) : null;
const scanMd = readIf('scan.md') || '';
let reviewMd = (readIf('review.md') || '').trim();
const reviewExit = (readIf('review.exit') || '').trim();
let reviewErr = (readIf('review.stderr') || '').trim();
const rulesDiff = (readIf('rules.diff') || '').trim();
const range = arg('--range', scan?.range || '');

// ─── The review's own rules ───────────────────────────────────────────────────────────
// A change to them changes what later pushes are judged by, and the scan and the review
// do not see it. So it is on the record of the push that makes it: each file, with the
// lines added and removed, and the diff itself below.
const rulesChanged = [];
let inHunk = false;
for (const line of rulesDiff.split('\n')) {
    const file = line.match(/^diff --git a\/(\S+) b\//);
    if (file) {
        rulesChanged.push({file: file[1], added: 0, removed: 0});
        inHunk = false;
    } else if (line.startsWith('@@')) {
        inHunk = rulesChanged.length > 0;
    } else if (inHunk && line.startsWith('+')) {
        rulesChanged.at(-1).added++;
    } else if (inHunk && line.startsWith('-')) {
        rulesChanged.at(-1).removed++;
    }
}

// ─── The review's own verdict ─────────────────────────────────────────────────────────
function parseReview(reviewMd, reviewExit) {
    let review;
    // A verdict counts only from a run that finished, which means an exit file that reads
    // 0. A run that ended early (the credit cap, a crash, a job timeout that cancelled the
    // step before it wrote the exit file) may still have printed a verdict line first.
    const exitCode = /^\d+$/.test(reviewExit) ? Number(reviewExit) : null;
    // The verdict is not always on the first line, whatever the prompt asks for: the model
    // sometimes prints a sentence that announces its plan ahead of it. So the line counts
    // from anywhere in the output — but only where it stands alone, and never from inside
    // a fenced block, because a review that quotes this prompt's own example lines back
    // must not be read as a verdict. A blockquote, a heading and a line that continues
    // past the word are all rejected for the same reason. Where the output states both,
    // the more serious wins, so that a stray line can never turn an ATTENTION into a CLEAR.
    const verdictLine = /^ {0,3}(?:\*\*|__)?Verdict:[ \t]*(CLEAR|ATTENTION)(?:\*\*|__)?[ \t]*\.?[ \t]*$/i;
    // A fence closes only on the same character, at least as long as the one that opened
    // the block, and with nothing else on its line — the CommonMark rule. A plain toggle
    // would let a three-backtick example nested inside a four-backtick block close the
    // outer block and re-expose the very lines it quotes.
    const fenceAt = line => line.match(/^ {0,3}((?:`{3,})|(?:~{3,}))(.*)$/);
    const stated = [], findings = [], rest = [], accepted = [];
    const fields = ['data', 'destination', 'trigger', 'limit', 'location', 'fix'];
    let fence = null;
    for (const line of reviewMd.split('\n')) {
        const at = fenceAt(line);
        if (fence) {
            if (at && at[1][0] === fence[0] && at[1].length >= fence.length && !at[2].trim()) fence = null;
            continue;
        }
        // An unterminated fence stays open to the end of the output. That drops every later
        // line, which is the safe direction: a missing verdict is INCOMPLETE, never CLEAR.
        if (at) { fence = at[1]; continue; }
        const hit = line.match(verdictLine);
        if (hit) { stated.push(hit[1].toUpperCase()); continue; }
        const pattern = line.match(/^Accepted pattern:\s*([\w-]+)$/);
        if (pattern) { accepted.push(pattern[1]); continue; }
        if (line.startsWith('Finding:')) {
            try {
                const f = JSON.parse(line.slice(8));
                if (Number.isInteger(f.rule) && f.rule >= 1 && f.rule <= 5 &&
                    fields.every(k => typeof f[k] === 'string' && f[k].trim() && !/[\r\n]/.test(f[k])) &&
                    Object.keys(f).length === fields.length + 1) {
                    findings.push(f);
                    continue;
                }
            } catch { /* Keep the original warning when the model misses the format. */ }
        }
        if (line.trim()) rest.push(line);
    }
    const warning = stated.includes('ATTENTION') || findings.length || rest.some(s => s.startsWith('Finding:'));
    const verdict = !stated.length ? null : warning ? 'ATTENTION' : 'CLEAR';
    // A reviewer can exit successfully and supply a verdict even while explicitly
    // reporting that it never examined the assignment. Keep its original output.
    const noInput = rest.some(line =>
        /^(?:The review could not be completed:\s*)?none of the required inputs or assigned diff was examined\b/i.test(line.trim()) ||
        /^No (?:review )?inputs (?:were )?examined\.?$/i.test(line.trim()));
    if (exitCode === null) {
        review = {status: 'incomplete', verdict: null,
            note: `the review did not record an exit status${reviewMd ? '; its output is partial' : ' and produced no output'}`};
    } else if (exitCode !== 0) {
        review = {status: 'incomplete', verdict: null,
            note: `the review ended with exit code ${exitCode}${reviewMd ? ' after partial output' : ' and no output'}`};
    } else if (noInput) review = {status: 'incomplete', verdict: null, note: 'no review inputs were examined'};
    else if (verdict) review = {status: 'done', verdict, note: ''};
    else if (reviewMd) review = {status: 'incomplete', verdict: null, note: 'the review printed no verdict line'};
    else review = {status: 'incomplete', verdict: null, note: 'the review exited 0 but produced no output'};
    return {...review, findings, rest, accepted};
}

// Only identical policy decisions share a group. Keep all evidence and proposed
// fixes. An unstructured warning still counts and stays visible verbatim.
function combine(parts) {
    const groups = new Map(), accepted = new Set(), other = [], failures = [], errors = [];
    let attention = false;
    parts.forEach(({md, exit, stderr}, i) => {
        const r = parseReview(md, exit);
        const label = 'Part ' + (i + 1);
        if (r.status !== 'done') {
            failures.push(label + ' — ' + r.note);
            if (stderr) errors.push(label + ' — ' + stderr);
            if (md) other.push(label + ' (partial)\n' + md);
        } else {
            r.accepted.forEach(id => accepted.add(id));
            if (r.verdict === 'ATTENTION') attention = true;
        }
        // Keep structured findings even if the same response also reports a coverage gap.
        for (const f of r.findings) {
            const {rule, data, destination, trigger, limit, location, fix} = f;
            const key = JSON.stringify([rule, data, destination, trigger, limit]);
            if (!groups.has(key)) groups.set(key, {rule, data, destination, trigger, limit, evidence: []});
            groups.get(key).evidence.push({part: i + 1, location, fix});
        }
        if (r.status !== 'done') return;
        if (r.verdict === 'ATTENTION' && !r.findings.length) {
            other.push(label + ' — check original warning\n' + md);
        } else if (r.rest.length) other.push(label + ' — ' + r.rest.join('\n'));
        else if (r.verdict === 'CLEAR') other.push(label + ' — Verdict: CLEAR');
    });
    const decisions = [...groups.values()];
    const verdict = failures.length ? 'INCOMPLETE' : attention ? 'ATTENTION' : 'CLEAR';
    const output = ['Verdict: ' + verdict, (parts.length - failures.length) + '/' + parts.length + ' review parts complete'];
    if (failures.length && attention) output.push('ATTENTION in completed parts. Resolve these findings even if a retry succeeds.');
    for (const [i, d] of decisions.entries()) {
        const unique = key => [...new Set(d.evidence.map(e => e[key]))].join(', ');
        output.push('', '**Decision ' + (i + 1) + '** · Rule ' + d.rule + ' · ' + d.data + ' → ' + d.destination,
            '- Trigger — ' + d.trigger, '- Limit — ' + d.limit, '- Evidence — ' + unique('location'), '- Suggested fix — ' + unique('fix'));
    }
    if (accepted.size) output.push('', ...[...accepted].sort().map(id => 'Accepted pattern: ' + id));
    if (other.length) output.push('', ...other);
    fs.writeFileSync(path.join(dir, 'decisions.json'), JSON.stringify({verdict, decisions, accepted: [...accepted], other, failures}, null, 2));
    reviewMd = output.join('\n');
    reviewErr = errors.join('\n');
    fs.writeFileSync(path.join(dir, 'review.md'), reviewMd + '\n');
    return {status: failures.length ? 'incomplete' : 'done', verdict, note: failures.join('. '),
        completed: parts.length - failures.length, count: parts.length, decisions: decisions.length};
}

let review;
const skipped = {status: 'skipped', verdict: 'CLEAR', note: 'no code changed in this push, so no review was needed'};
if (!scan) {
    review = {status: 'missing', verdict: null, note: 'the scan did not run'};
} else if (process.argv.includes('--require-parts') || fs.existsSync(path.join(dir, 'parts.json'))) {
    try {
        const parts = readReviews(dir, range, model);
        review = parts.length ? combine(parts) : skipped;
    } catch (e) {
        review = {status: 'incomplete', verdict: null, note: 'could not verify review coverage — ' + e.message};
        reviewMd = '';
    }
} else {
    // Historical single-review records still use review.md and review.exit.
    review = scan.filesInScope.length ? parseReview(reviewMd, reviewExit) : skipped;
}

// ─── Overall ──────────────────────────────────────────────────────────────────────────
let overall;
if (!scan || review.status === 'incomplete' || review.status === 'missing') overall = 'INCOMPLETE';
else if (scan.verdict === 'ATTENTION' || review.verdict === 'ATTENTION') overall = 'ATTENTION';
else overall = 'CLEAR';

// ─── comment.md ───────────────────────────────────────────────────────────────────────
const shortSha = s => s.replace(/[0-9a-f]{40}/g, m => m.slice(0, 7));
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const cap = (text, limit) => (text.length > limit
    ? text.slice(0, limit) + `\n\n… truncated (${text.length - limit} more characters; the full text is in the workflow run's artifact for 90 days)`
    : text);

const facts = [`**Verdict: ${overall}**`];
if (range) facts.push(`range \`${shortSha(range)}\``);
if (scan) {
    facts.push(plural(scan.filesInScope.length, 'file') + ' in scope');
    facts.push(`scan: ${plural(scan.sinks.length, 'sink')} on added lines, ` +
        `${scan.unknownHosts.length + scan.unknownEndpoints.length + (scan.newServerFiles?.length ?? 0)} unlisted, ${scan.overBudget.length} over contract`);
}
facts.push(review.status === 'done' ? `review: ${model}` : `review: ${review.status}`);
if (review.count) facts.push(review.completed + '/' + review.count + ' parts complete');
if (review.decisions) facts.push(plural(review.decisions, 'grouped decision'));
if (runUrl) facts.push(`[workflow run](${runUrl})`);

const lines = [];
lines.push('### User data egress check');
lines.push(facts.join(' · '));
lines.push('');
if (scan?.reasons?.length) {
    lines.push('Scan: ' + scan.reasons.join('; ') + '.');
    lines.push('');
}
if (review.status !== 'done') {
    lines.push(`Review: ${review.note}.`);
    lines.push('');
}
if (rulesChanged.length) {
    lines.push('**Review rules changed in this push:** ' +
        rulesChanged.map(({file, added, removed}) => `\`${file}\` (+${added} −${removed})`).join(', ') +
        '. Later pushes are judged by these rules. They are outside the scan and the review, so the change is shown below.');
    lines.push('');
}

lines.push('<details><summary>Review</summary>');
lines.push('');
if (review.status === 'done') lines.push(cap(reviewMd, 20000));
else {
    lines.push(`_${review.note}._`);
    if (review.status === 'incomplete' && reviewMd) lines.push('', 'Partial output, not a verdict:', '', cap(reviewMd, 20000));
    if (reviewErr) lines.push('', '```', cap(reviewErr, 2000), '```');
}
lines.push('');
lines.push('</details>');
lines.push('');
lines.push('<details><summary>Automated scan</summary>');
lines.push('');
lines.push(scanMd ? cap(scanMd, 30000) : '_no scan output_');
lines.push('');
lines.push('</details>');
lines.push('');
if (rulesChanged.length) {
    // A fence longer than any run of backticks in the diff, so that the diff cannot close it.
    const longestRun = Math.max(0, ...(rulesDiff.match(/`+/g) || []).map(run => run.length));
    const fence = '`'.repeat(Math.max(3, longestRun + 1));
    lines.push('<details><summary>Review rules diff</summary>');
    lines.push('');
    lines.push(fence + 'diff');
    lines.push(cap(rulesDiff, 20000));
    lines.push(fence);
    lines.push('');
    lines.push('</details>');
    lines.push('');
}

const docLink = repoUrl ? `${repoUrl}/blob/main/docs/UserDataEgressCheck.md` : 'docs/UserDataEgressCheck.md';
lines.push(`<sub>User Data Egress Check${maxCredits ? `, review capped at ${maxCredits} AI credits` : ''}. ` +
    `What it checks and how to read the result: ${docLink}</sub>`);

fs.mkdirSync(dir, {recursive: true});
fs.writeFileSync(path.join(dir, 'comment.md'), lines.join('\n') + '\n');
fs.writeFileSync(path.join(dir, 'verdict.txt'), overall + '\n');
console.log(`egress record: ${overall} (scan ${scan?.verdict ?? 'missing'}, review ${review.status}${review.verdict ? ' ' + review.verdict : ''})`);
