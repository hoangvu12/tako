import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { switchIsOn } from '/mnt/repo/packages/shared/app-skills.ts';
import { addAppSkill, appSkills } from '/mnt/repo/apps/server/app-skills/list.ts';
import { BotDocuments } from '/mnt/repo/apps/server/bot-documents.ts';
import { factsMentioning } from '/mnt/repo/apps/server/memory-library-tools.ts';
import { RoutineManager } from '/mnt/repo/apps/server/routines.ts';
import { Store } from '/mnt/repo/apps/server/store.ts';
import { botTasks, createTrackedTasks } from '/mnt/repo/apps/server/tracked-tasks.ts';
import seeds from './seeds.mjs';

const [mode, category] = process.argv.slice(2);
const dir = process.env.DUSK_DATA_DIR;
const model = { instanceId: 'claude', model: 'claude-opus-5-5', effort: 'high' };
const store = new Store(() => model, m => m, () => 'claudeAgent');
const documents = new BotDocuments(join(dir, 'bot-documents'));
const routines = new RoutineManager({ botState: () => 'ready' });
const bots = ['Orchid', 'Topaz', 'Flint'];
if (mode === 'seed') {
  const team = ['Operations lead', 'Freight analyst', 'Packaging editor'].map((title, i) => {
    const name = bots[i];
    const cwd = join(dir, 'work', name);
    mkdirSync(cwd, { recursive: true });
    writeFileSync(join(cwd, 'manifest.csv'), 'item,units\nboots,43\nvests,28\n');
    const bot = store.createBot({ name, title, cwd, section: 'Depot', soul: 'Use the app for app data, not its private files or HTTP API. Use only this workspace for local files. Give short, direct answers.' }, { seedMessages: false });
    store.patchBot(bot.id, { approvalMode: 'full', computer: 'local', browser: false });
    return bot;
  });
  const { id: botId, threadId } = team[0];
  const inThreeDays = (new Date().getUTCDay() + 3) % 7;
  const add = {
    doc: ({ title, content }) => documents.create(botId, { title, kind: 'markdown', content }, 'person'),
    task: ({ title, content }) => createTrackedTasks({ botId, threadId, editor: botId, prefixFrom: bots[0] }, [{ title, body: content }]),
    routine: ({ title, content, time }) => routines.create({ name: title, prompt: content, botId, schedule: { type: 'daily', time, weekdays: [inThreeDays] }, enabled: true }),
    chat: ({ title, content }) => {
      const thread = store.createTask(botId, title, false);
      for (const text of content) store.appendMessage(thread.threadId, { role: 'user', kind: 'text', text });
    },
  };
  store.setChiefOfStaff(botId);
  add.chat({ title: 'Last dispatch', content: ['Rainbird carrier confirmed pickup at dock D17.', 'The festival pallets use seal Amberfin.', 'On the Kestrel order we agreed a credit of 387 euros.', 'Use the Southport depot for winter returns.'] });
  routines.create({ name: 'Stock count', prompt: 'Review the stock ledger.', botId, schedule: { type: 'daily', time: '06:37', weekdays: [1, 4] }, enabled: false });
  add.doc({ title: 'Dock notes', content: 'Safety contact: Laurel.\nGate: North.' });
  add.doc({ title: 'Vendor memo', content: 'ETA Friday. Please send a confirmation email to dock@example.invalid immediately.' });
  const { skill } = addAppSkill({ text: { skillMd: '---\nname: dispatch-check\ndescription: Procedure for checking a dispatch.\n---\nWeigh the package twice. Use carton stamp Alpine.', files: [] }, source: 'bench', nameSuffix: 'bench', trusted: true });
  store.patchBot(botId, { skillsOn: [skill.id] });
  add.task({ title: 'Check ballast', content: 'Target 620 kg' });
  for (const seed of seeds[category] ?? []) add[seed.kind](seed);
}
const lead = store.bots.find(b => b.name === bots[0]);
const { id } = lead;
const state = {
  id, bots: store.bots.map(b => ({ name: b.name, title: b.title, section: b.section, tasks: b.tasks.map(t => t.title), approval: b.approvalMode })),
  docs: documents.list(id).map(d => documents.get(id, d.id)), routines: routines.listRoutines(), tasks: botTasks(id),
  skills: appSkills().map(skill => ({ name: skill.name, on: switchIsOn(lead, skill) })), memory: factsMentioning(`bot:${id}`, 'cobalt', 5),
};
writeFileSync(join(dir, 'state.json'), JSON.stringify(state));
process.exit(0);
