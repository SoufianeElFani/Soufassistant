/*
 * The trust permission mode (server/lib/trust.js): reads and workspace writes
 * go ahead, anything that sends, deletes or acts on the house is asked.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, shellWriteTargets } from '../../server/lib/trust.js';

const ctx = { workspace: '/config/Claude_Travail' };
const bash = (command) => classify('Bash', { command }, ctx);

test('reading is allowed', () => {
  for (const t of ['Read', 'Glob', 'Grep', 'WebSearch', 'WebFetch', 'Task', 'Skill']) assert.equal(classify(t, {}, ctx), 'allow', t);
  assert.equal(bash('ha-tools state sensor.x --json'), 'allow');
  assert.equal(bash('ha-tools history sensor.gaz_index 24 | head'), 'allow');
  assert.equal(bash('ls -la /config && grep -rn foo /config/packages'), 'allow');
});

test('writing inside the workspace or /tmp is allowed, elsewhere asked', () => {
  assert.equal(classify('Write', { file_path: '/config/Claude_Travail/03_Travail/a.md' }, ctx), 'allow');
  assert.equal(classify('Edit', { file_path: '/tmp/x.py' }, ctx), 'allow');
  assert.equal(classify('Edit', { file_path: '/config/automations.yaml' }, ctx), 'ask');
  assert.equal(classify('Write', { file_path: '/config/Claude_Travail/../secrets.yaml' }, ctx), 'ask');
  assert.equal(bash('python3 make.py > /config/Claude_Travail/out.csv'), 'allow');
  assert.equal(bash('echo x > /config/configuration.yaml'), 'ask');
  assert.equal(bash('echo x | tee /config/secrets.yaml'), 'ask');
  assert.equal(bash('node t.js 2>&1 >/dev/null'), 'allow');
});

test('acting is asked', () => {
  for (const c of ['ha-tools call light turn_on \'{}\'', 'ha-tools reload', 'ha-tools lovelace save /tmp/d.json x', 'rm -rf /tmp/x',
    'git push origin next', 'curl -X POST http://supervisor/core/api/services/x', 'apt-get install -y foo', '/data/tools/drive-sync.sh once',
    'mv a b', 'ls && sudo reboot']) assert.equal(bash(c), 'ask', c);
  assert.equal(classify('mcp__soufassistant__send_whatsapp', {}, ctx), 'ask');
  assert.equal(classify('mcp__soufassistant__publish_app', {}, ctx), 'ask');
  assert.equal(classify('mcp__soufassistant__followup_add', {}, ctx), 'allow');
  assert.equal(classify('mcp__other__anything', {}, ctx), 'ask');
});

test('redirect targets are found', () => {
  assert.deepEqual(shellWriteTargets('a > "/x y" ; b >> z.txt; c | tee -a /q'), ['/x y', 'z.txt', '/q']);
  assert.deepEqual(shellWriteTargets('a 2>&1'), []);
});
