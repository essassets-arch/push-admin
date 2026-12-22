import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGameTopicName,
  extractAndValidateTemplateVariables,
  isSafeDeepLink,
  isSafePublicHttpsUrl,
  isValidGameTopicForSlug,
  maskFcmToken,
  renderTemplateString,
} from './index';

test('maskFcmToken masks long tokens and hides short strings', () => {
  assert.equal(maskFcmToken('fK9aBc1234567890xyz7xQ2'), 'fK9aBc••••••yz7xQ2');
  assert.equal(maskFcmToken('short'), '••••••••');
});

test('game topic namespace enforces strict per-game isolation', () => {
  const topic = buildGameTopicName('block_grid_zen', 'announcements');
  assert.equal(topic, 'ess_game_block_grid_zen_announcements');
  assert.equal(isValidGameTopicForSlug(topic, 'block_grid_zen'), true);
  assert.equal(isValidGameTopicForSlug(topic, 'carrom_clash'), false);
  assert.equal(isValidGameTopicForSlug('all_games_news', 'block_grid_zen'), false);
});

test('template variable validator extracts valid vars and rejects malformed/XSS input', () => {
  const ok = extractAndValidateTemplateVariables('Namaste {{player_name}}, claim {{coins}} coins!');
  assert.equal(ok.valid, true);
  assert.deepEqual(ok.variables, ['player_name', 'coins']);
  assert.equal(
    renderTemplateString('Hi {{player_name}}!', { player_name: 'Karan' }),
    'Hi Karan!',
  );

  const badSyntax = extractAndValidateTemplateVariables('Hi {{123-bad}}!');
  assert.equal(badSyntax.valid, false);

  const xss = extractAndValidateTemplateVariables('Hello <script>alert(1)</script>');
  assert.equal(xss.valid, false);
});

test('SSRF and deep-link validators reject dangerous URLs and allow valid ones', () => {
  assert.equal(isSafePublicHttpsUrl('https://cdn.emperorsmartsolutions.com/push/banner.png'), true);
  assert.equal(isSafePublicHttpsUrl('https://p'), false);
  assert.equal(isSafePublicHttpsUrl('http://127.0.0.1:4400/secret'), false);
  assert.equal(isSafePublicHttpsUrl('https://169.254.169.254/latest/meta-data/'), false);
  assert.equal(isSafePublicHttpsUrl('https://10.0.0.1/internal'), false);

  assert.equal(isSafeDeepLink('blockgrid://rewards'), true);
  assert.equal(isSafeDeepLink('https://emperorsmartsolutions.com/play'), true);
  assert.equal(isSafeDeepLink('javascript:alert(1)'), false);
  assert.equal(isSafeDeepLink('intent://malicious#Intent;end'), false);
});
