// Exercise the same scanner, part runner and public record as a push, offline.
// The two trees live in a disposable repository. A Node process stands in for the reviewer.
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const root = path.resolve(__dirname, '..');
let cwd, base, head;
const read = name => fs.readFileSync(path.join(cwd, '.egress', name), 'utf8');
const write = (name, text) => fs.writeFileSync(path.join(cwd, name), text);
function run(command, args) {
    const env = {...process.env};
    for (const name of ['GIT_INDEX_FILE', 'GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR']) delete env[name];
    return execFileSync(command, args, {cwd, env, encoding: 'utf8', stdio: 'pipe'}).trim();
}
const node = (...args) => run(process.execPath, args);
const git = (...args) => run('git', args);
const moduleRun = code => node('--input-type=module', '-e',
    'import {splitDiff, runReviews, creditShare} from "./scripts/egress-review.mjs";\n' + code);

beforeAll(() => {
    cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'review-parts-'));
    fs.mkdirSync(path.join(cwd, 'scripts'));
    for (const f of ['security-scan-egress.mjs', 'egress-review.mjs', 'egress-check-record.mjs',
        'egress-allowlist.json', 'egress-review-prompt.md', 'egress-accepted-patterns.md']) {
        fs.copyFileSync(path.join(root, 'scripts', f), path.join(cwd, 'scripts', f));
    }
    git('init', '-q');
    base = git('write-tree');
    fs.mkdirSync(path.join(cwd, 'src'));
    for (const name of ['one', 'two']) write('src/' + name + '.js', '// ' + 'é'.repeat(110000) + '\n');
    git('add', '--', 'src');
    head = git('write-tree');
});
afterAll(() => fs.rmSync(cwd, {recursive: true, force: true}));

function review(responses) {
    fs.rmSync(path.join(cwd, '.egress'), {recursive: true, force: true});
    const range = base + '..' + head;
    node('scripts/security-scan-egress.mjs', '--range', range, '--out-dir', '.egress');
    node('scripts/egress-review.mjs', 'prepare', base, head);
    if (!responses) return;
    write('responses.json', JSON.stringify(responses));
    moduleRun('import fs from "node:fs";\n' +
        'const answers = JSON.parse(fs.readFileSync("responses.json"));\n' +
        'await runReviews(".egress", "' + range + '", "test", ({i, prompt}) => {\n' +
        '  if (!prompt.includes(".egress/parts/"+(i+1)+"/push.diff")) throw Error("wrong assignment");\n' +
        '  const reply = answers[i];\n' +
        '  return {command:process.execPath, output:"review.md", args:["-e", ' +
        '"console.log(process.argv[1]);process.exitCode=Number(process.argv[2])",reply.text,String(reply.code || 0)]};\n' +
        '});');
}

function record() {
    node('scripts/egress-check-record.mjs', '--require-parts', '--model', 'test', '--range', base + '..' + head);
    return read('verdict.txt').trim();
}

const clear = {text:'Verdict: CLEAR\nAccepted pattern: same-example'};
function finding(location, extra) {
    return 'Finding: ' + JSON.stringify({rule:5, data:'precise-position', destination:'local log',
        trigger:'load track', limit:'no position', location, fix:'Omit position', ...extra});
}
const alert = {text:'Verdict: ATTENTION\n' + finding('src/one.js:1')};
test('all bytes are covered once, including files larger than the cap and long UTF-8 lines', () => {
    const result = moduleRun(String.raw`
        const header = 'diff --git a/src/X.js b/src/X.js\n--- a/src/X.js\n+++ b/src/X.js\n@@ -0,0 +1 @@\n+';
        const bytes = Buffer.from(header + "🌍".repeat(210000) + "\n");
        const parts = splitDiff(bytes);
        const chunks = parts.map(p => bytes.subarray(p.start,p.end));
        console.log(JSON.stringify([parts.length, Math.max(...chunks.map(c=>c.length)),
            Buffer.concat(chunks).equals(bytes),chunks.every(c => Buffer.from(c.toString()).equals(c)),
            parts.every(p=>p.files[0]==="src/X.js"),splitDiff(Buffer.alloc(0)).length,
            splitDiff(Buffer.from(header.padEnd(400000))).length]));
    `);
    const [count, largest, same, utf8, paths, empty, exact] = JSON.parse(result);
    expect(largest).toBeLessThanOrEqual(400000);
    expect([count,same,utf8,paths,empty,exact]).toEqual([3,true,true,true,0,1]);
});
test('the credit budget applies to the entire review', () => {
    expect(moduleRun('console.log(Array.from({length:3},(_,i)=>creditShare(100,3,i)).join(","))')).toBe('34,33,33');
    expect(() => moduleRun('creditShare(1,2,0)')).toThrow();
});
test('two clean reviews combine with one mention per accepted pattern', () => {
    review([clear, clear]);
    expect(record()).toBe('CLEAR');
    expect(read('review.md').match(/Accepted pattern:/g)).toHaveLength(1);
    expect(read('comment.md')).toContain('2/2 parts complete');
    expect(read('parts/1/push.diff') + read('parts/2/push.diff')).toBe(read('push.diff'));
});
test('related warnings make one decision with all evidence, including when only the last part flags a change', () => {
    const second = {text:['Verdict: ATTENTION',finding('src/two.js:3'),finding('src/two.js:6',{trigger:'on save'}),
        finding('src/two.js:7',{destination:'shared log'}),finding('src/two.js:9',{data:'user-file'}),
        finding('src/two.js:10',{limit:'no exports'})].join('\n')};
    review([alert,second]);
    expect(record()).toBe('ATTENTION');
    const {decisions} = JSON.parse(read('decisions.json'));
    expect(decisions).toHaveLength(5);
    expect(decisions[0].evidence.map(e=>e.location)).toEqual(['src/one.js:1','src/two.js:3']);
    expect(read('comment.md')).toContain('src/one.js:1, src/two.js:3');
    review([clear,{text:'Verdict: ATTENTION\nunstructured warning in src/two.js:1'}]);
    expect(record()).toBe('ATTENTION');
    expect(read('review.md')).toContain('unstructured warning in src/two.js:1');
});
test('failed part retains findings from completed parts and cannot clear the review', () => {
    review([alert, {text:'Verdict: CLEAR',code:1}]);
    expect(record()).toBe('INCOMPLETE');
    expect(read('comment.md')).toContain('src/one.js:1');
    expect(read('comment.md')).toContain('1/2 parts complete');
});
test('a missing, stale, corrupt or incomplete part prevents a clear verdict', () => {
    review([clear,clear]);
    const result = read('parts/2/result.json');
    write('.egress/parts/2/result.json',read('parts/1/result.json'));
    expect(record()).toBe('INCOMPLETE');
    write('.egress/parts/2/result.json',result);
    write('.egress/parts/2/push.diff','shortened');
    expect(record()).toBe('INCOMPLETE');
    review([clear, {text:'No verdict'}]);
    expect(record()).toBe('INCOMPLETE');
    review();
    write('.egress/review.md','Verdict: CLEAR');
    write('.egress/review.exit','0');
    expect(record()).toBe('INCOMPLETE');
    fs.unlinkSync(path.join(cwd,'.egress','parts.json'));
    expect(record()).toBe('INCOMPLETE');
});

test('a change with no code needs no reviewer', () => {
    fs.rmSync(path.join(cwd, '.egress'), {recursive: true, force: true});
    const range = head + '..' + head;
    node('scripts/security-scan-egress.mjs', '--range', range, '--out-dir', '.egress');
    node('scripts/egress-review.mjs', 'prepare', head, head);
    node('scripts/egress-check-record.mjs', '--require-parts', '--range', range);
    expect(read('verdict.txt').trim()).toBe('CLEAR');
    expect(read('comment.md')).toContain('review: skipped');
});
