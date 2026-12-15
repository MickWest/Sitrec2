import fs from 'fs';
import path from 'path';
import {spawnSync} from 'child_process';
import {buildToolSet, buildSystemPrompt, buildSystemPromptParts} from '../src/CDirectLLMClient';

const serverDir = path.resolve(__dirname, '../sitrecServer');
const phpAvailable = spawnSync('php', ['-v']).status === 0;

// Execute the real prompt parser and assembly without the authenticated endpoint
// bootstrap or any provider calls. This catches a missing scope substitution on PHP.
(phpAvailable ? test : test.skip)('server prompt stays focused and matches the default browser prompt', () => {
    const source = fs.readFileSync(path.join(serverDir, 'chatbot.php'), 'utf8');
    const start = source.indexOf('function failPromptConfig(');
    const end = source.indexOf('// A capped response', start);
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    const assembly = source.slice(start, end).replaceAll('__DIR__', JSON.stringify(serverDir));
    const args = {
        simDateTime: '2026-09-05T12:00:00Z',
        menuSummary: {view: ['Camera Pos', 'FOV']},
        availableDocs: {WhatsNew: 'Recent changes'},
    };
    const input = JSON.stringify({...args, sitrecFocused: false, byokSitrecFocused: false});
    const php = `$input = json_decode(base64_decode('${Buffer.from(input).toString('base64')}'), true);
        $simDateTime = $input['simDateTime'];
        $menuSummary = $input['menuSummary'];
        $availableDocs = $input['availableDocs'];
        ${assembly}
        echo json_encode(['prompt' => $systemPrompt, 'parts' => $systemParts]);`;
    const result = spawnSync('php', ['-r', php], {encoding: 'utf8'});
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    const parsed = JSON.parse(result.stdout);
    expect(parsed.prompt).toBe(buildSystemPrompt(args));
    const parts = buildSystemPromptParts(args);
    expect(parsed.parts).toEqual({static: parts.staticPart, menu: parts.menuPart, volatile: parts.volatilePart});
    expect(parsed.prompt).toContain('Do not discuss anything unrelated to Sitrec');
    expect(parsed.prompt).not.toContain('You can discuss any topic');
    expect(parsed.prompt).not.toContain('{{topicScope}}');
});

(phpAvailable ? test : test.skip)('PHP and JS publish the same analysis and specialist inputs', () => {
    const source = fs.readFileSync(path.join(serverDir,'chatbot.php'),'utf8');
    const builder = source.slice(source.indexOf('function buildToolsFromDoc('),source.indexOf('function convertToolsForAnthropic('))
        .replaceAll('__DIR__',JSON.stringify(serverDir));
    const docs = {
        sampleTrack:'Sample. Parameters: id (string)',
        startAnalysis:'Start. Parameters: kind (string)',
        matchSkylineEdit:'Edit. Parameters: points (Pairs (array, optional))',
        pickWorldPoint:'Pick. Parameters: useTiles (Prefer tiles (roofs) over the surface (bool, optional)), fx (float)',
    };
    const php = spawnSync('php',['-r',builder + '\necho json_encode(buildToolsFromDoc(json_decode(stream_get_contents(STDIN),true), []));'],
        {encoding:'utf8',input:JSON.stringify(docs)});
    expect(php.stderr).toBe('');
    const server = JSON.parse(php.stdout);
    const direct = buildToolSet(docs,{});
    const get = (set,name) => (set.specialistTools[name] ?? set.tools.find(t=>t.function.name===name)).function;
    for (const name of Object.keys(docs)) expect(get(server,name)).toEqual(get(direct,name));
    expect(get(server,'startAnalysis').parameters.properties.kind.enum).toContain('stars');
});
