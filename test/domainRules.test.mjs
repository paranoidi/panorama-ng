import assert from 'node:assert';
import {
  matchDomainRule, groupColor, sameName, GROUP_COLORS,
} from '../src/js/_share/utils.js'; // eslint-disable-line import/extensions

const rules = [
  { pattern: '*.reddit.com', group: 'reddit' },
  { pattern: ' github.com ', group: ' Code ' },
  { pattern: 'half.com', group: '' },
  { pattern: '192.168.*', group: 'lan' },
  { pattern: '*.example.*', group: 'ex' },
];
assert.equal(matchDomainRule(rules, 'www.reddit.com'), 'reddit');
assert.equal(matchDomainRule(rules, 'reddit.com'), 'reddit');
assert.equal(matchDomainRule(rules, 'notreddit.com'), undefined);
assert.equal(matchDomainRule(rules, 'github.com'), 'Code');
assert.equal(matchDomainRule(rules, 'gist.github.com'), undefined);
assert.equal(matchDomainRule(rules, 'half.com'), undefined);
assert.equal(matchDomainRule([], 'reddit.com'), undefined);
assert.equal(matchDomainRule(rules, '192.168.1.10'), 'lan');
assert.equal(matchDomainRule(rules, '10.192.168.1'), undefined);
assert.equal(matchDomainRule(rules, '192x168.1.1'), undefined);
assert.equal(matchDomainRule(rules, 'www.example.org'), 'ex');

const ruleGroups = [{ name: 'Reddit', color: 'red' }, { name: 'plain', color: '' }];
assert.equal(groupColor(ruleGroups, 'reddit'), GROUP_COLORS.red);
assert.equal(groupColor(ruleGroups, 'plain'), undefined);
assert.equal(groupColor(ruleGroups, 'nope'), undefined);
assert.ok(sameName(' Reddit ', 'reddit'));

// path patterns: checked before a broader host rule, first match wins
const pathRules = [
  { pattern: '*.github.com/Flexget/*', group: 'flexget' },
  { pattern: '*.github.*', group: 'github' },
];
assert.equal(matchDomainRule(pathRules, 'github.com', '/Flexget/Flexget'), 'flexget');
assert.equal(matchDomainRule(pathRules, 'github.com', '/flexget/flexget/issues'), 'flexget');
assert.equal(matchDomainRule(pathRules, 'gist.github.com', '/Flexget/x'), 'flexget');
assert.equal(matchDomainRule(pathRules, 'github.com', '/torvalds/linux'), 'github');
assert.equal(matchDomainRule(pathRules, 'github.com', '/Flexget'), 'github'); // needs the trailing /
assert.equal(matchDomainRule(pathRules, 'github.io'), 'github');
assert.equal(matchDomainRule(pathRules, 'notgithub.com', '/Flexget/x'), undefined);
assert.equal(matchDomainRule([{ pattern: 'example.com/docs', group: 'd' }], 'example.com', '/docs'), 'd');
