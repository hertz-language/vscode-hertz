const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const root = join(__dirname, '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const snippets = JSON.parse(readFileSync(join(root, 'snippets/hertz.json'), 'utf8'));
const language = JSON.parse(readFileSync(join(root, 'language-configuration.json'), 'utf8'));
const grammar = JSON.parse(readFileSync(join(root, 'syntaxes/hertz.tmLanguage.json'), 'utf8'));

assert.equal(pkg.name, 'hertz-language');
assert.equal(pkg.version, '0.0.2');
assert.equal(pkg.license, 'MIT');
assert.ok(pkg.contributes.languages.some(item => item.id === 'hertz' && item.extensions.includes('.hz')));
assert.match(snippets.main.body.join('\n'), /def main\(\) -> int:/);
assert.match(snippets.main.body.join('\n'), /return 0/);
assert.ok(language.brackets.some(pair => pair[0] === '(' && pair[1] === ')'));
assert.equal(grammar.scopeName, 'source.hertz');
assert.ok(pkg.contributes.commands.some(command => command.command === 'hertz.doctor'));
console.log('Hertz extension manifest, grammar, language configuration and snippets tests passed.');
