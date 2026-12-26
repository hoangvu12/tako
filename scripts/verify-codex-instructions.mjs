import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startCodexAppServer } from './testing/codex-app-server.mjs';
import { messageItem, startFakeResponses } from './testing/fake-responses.mjs';
const root = mkdtempSync(join(tmpdir(), 'tako-native-instructions-'));
process.env.TAKO_DATA_DIR = join(root, 'tako');
const { codexDeveloperInstructions, syncCodexInstructions } = await import('../apps/server/drivers/codex-instructions.ts');
const responses = await startFakeResponses((_body, n) => messageItem('Fixture reply; remembered code ALPHA.', n), { isTurn: () => true });
const { captures } = responses;
const home = join(root, 'home');
const cwd = join(root, 'cwd');
mkdirSync(home);
mkdirSync(cwd);
writeFileSync(join(home, 'config.toml'), `developer_instructions="NATIVE_RULE: Preserve configured instructions."\nmodel="gpt-5.6-sol"\nmodel_provider="fixture"\napproval_policy="never"\nsandbox_mode="read-only"\n[model_providers.fixture]\nname="Fixture"\nbase_url="${responses.url}"\nwire_api="responses"\nrequires_openai_auth=false\n`);
let child, codex;
const start = () => startCodexAppServer({
    env: { HOME: root, CODEX_HOME: home },
    clientInfo: { name: 'tako-instruction-probe', version: '1' },
    onSpawn: started => { child = started; },
    onStderr: c => writeFileSync(join(root, 'stderr.log'), c, { flag: 'a' }),
});
const timeout = setTimeout(() => { child?.kill(); console.error('probe timeout', root); process.exit(1); }, 60000);
let cursor;
try {
    for (const [index, instructions] of [...Array(5).fill('BOT_RULE_A: You are Testy. Always answer briefly.'), 'BOT_RULE_B: You are Renamed. Use new rules.', 'BOT_RULE_B: You are Renamed. Use new rules.', '', ''].entries()) {
        codex = await start();
        const configured = await codex.rpc('config/read', { cwd, includeLayers: false });
        const developerInstructions = codexDeveloperInstructions(configured.config, instructions);
        const method = cursor ? 'thread/resume' : 'thread/start';
        const t = await codex.rpc(method, { ...(cursor ? { threadId: cursor } : { cwd, model: 'gpt-5.6-sol', ephemeral: false }), developerInstructions, approvalPolicy: 'never', sandbox: 'read-only' });
        cursor = t.thread.id;
        await syncCodexInstructions("native-probe", cursor, developerInstructions, "", index > 0, codex.rpc);
        await codex.rpc('turn/start', { threadId: cursor, input: [{ type: 'text', text: index === 0 ? 'Remember ALPHA.' : 'Continue ' + index }] });
        const completed = await codex.takeNextEvent('turn/completed');
        assert.equal(completed.params?.turn?.status, 'completed');
        console.log(JSON.stringify({ index, method, status: completed.params?.turn?.status, captures: captures.length }));
        if (index === 5 || index === 7) {
            await codex.rpc('thread/compact/start', { threadId: cursor });
            const compacted = await codex.takeNextEvent('turn/completed');
            console.log('compaction', JSON.stringify(compacted));
        }
        await codex.stop();
    }
    const text = (index, role) => (captures[index].body.input ?? []).filter(item => item.role === role).flatMap(item => item.content ?? []).map(part => part.text ?? '').join('\n');
    for (let i = 0; i < captures.length; i++) {
        assert(text(i, 'developer').includes('NATIVE_RULE: Preserve configured instructions.'));
        assert(!text(i, 'user').includes('NATIVE_RULE'));
    }
    for (let i = 0; i < captures.length; i++) {
        assert(!text(i, 'user').includes('BOT_RULE_'));
        assert(text(i, 'user').includes('Remember ALPHA.'));
    }
    for (let i = 0; i < 5; i++)
        assert.equal(text(i, 'developer').split('BOT_RULE_A').length - 1, 1);
    assert(text(5, 'developer').includes('BOT_RULE_B'));
    assert(text(5, 'developer').indexOf('BOT_RULE_B') > text(5, 'developer').indexOf('BOT_RULE_A'));
    assert(!text(7, 'developer').includes('BOT_RULE_A') && text(7, 'developer').includes('BOT_RULE_B'));
    assert(text(8, 'developer').includes('No Tako-specific instructions remain.'));
    assert(!text(10, 'developer').includes('BOT_RULE_'));
    console.log('Native instruction assertions passed.');
}
finally {
    clearTimeout(timeout);
    await codex?.stop();
    await responses.close();
    writeFileSync(join(root, 'captures.json'), JSON.stringify(captures, null, 2));
    console.log(root);
}
