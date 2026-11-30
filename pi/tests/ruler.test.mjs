import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const rulesDir = join(repoRoot, 'rules');

function listRuleFiles() {
  return readdirSync(rulesDir, { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.md') && entry.name !== 'rule-template.md')
    .map(entry => entry.name)
    .sort();
}

test('rules/ keeps active syntax rules in top-level Markdown files', () => {
  const ruleFiles = listRuleFiles();
  assert.ok(ruleFiles.includes('brace-spacing.md'));
  assert.ok(ruleFiles.includes('ordinary-language.md'));
  assert.ok(ruleFiles.every(file => !['AGENTS.md', 'coding.md', 'writing.md', 'models.md'].includes(file)));
});

test('every rule file uses a level-2 title, sequential headings, and no broken relative rule links', () => {
  for (const file of listRuleFiles()) {
    const path = join(rulesDir, file);
    const content = readFileSync(path, 'utf8');
    assert.match(content, /^## .+\n/, `${file}: missing H2 title`);
    assert.doesNotMatch(content, /<ai-memory-server-url>/, `${file}: stale ai-memory placeholder`);
    assert.doesNotMatch(content, /\(\.\/[^)]+\.md\)/, `${file}: relative markdown link breaks after concatenation`);

    let fence = null;
    let previousLevel = 0;

    for (const line of content.split('\n')) {
      const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);

      if (fenceMatch) {
        const marker = fenceMatch[1];

        if (!fence) {
          fence = marker[0].repeat(marker.length);
        }
        else if (line.trim().startsWith(fence) && line.trim().replace(new RegExp(`^${fence[0]}+`), '').trim() === '') {
          fence = null;
        }

        continue;
      }

      if (!fence) {
        const headingMatch = line.match(/^(#+) /);

        if (headingMatch) {
          const level = headingMatch[1].length;
          assert.ok(level >= 2, `${file}: unexpected H1 heading "${line}"`);

          if (previousLevel > 0) {
            assert.ok(level <= previousLevel + 1, `${file}: skipped heading level h${previousLevel} -> h${level} ("${line}")`);
          }

          previousLevel = level;
        }
      }
    }
  }
});

test('ruler lockfile matches the offline npm-package.nix runtime contract', () => {
  const lock = JSON.parse(readFileSync(join(repoRoot, 'rules/ruler-lock.json'), 'utf8'));
  const rootManifest = lock.packages[''];
  assert.equal(rootManifest.name, '@intellectronica/ruler');
  assert.equal(rootManifest.version, '0.3.46');
  assert.match(rootManifest.resolved, /^https:\/\/registry\.npmjs\.org\/@intellectronica\/ruler\/-\/ruler-0\.3\.46\.tgz$/);
  assert.match(rootManifest.integrity, /^sha512-/);
  assert.equal(rootManifest.devDependencies, undefined);

  const dependencyEntries = Object.entries(lock.packages).filter(([key]) => key !== '');
  assert.ok(dependencyEntries.length > 0);

  for (const [key, entry] of dependencyEntries) {
    assert.ok(entry.resolved, `${key}: missing resolved URL`);
    assert.ok(entry.integrity, `${key}: missing integrity hash`);
    assert.notEqual(entry.dev, true, `${key}: unexpected dev dependency`);
  }
});

test('the standalone rules module wires ruler apply and copies only top-level rules plus shared and setup instructions', () => {
  const module = readFileSync(join(repoRoot, 'rules/module.nix'), 'utf8');
  assert.match(module, /packageName = "@intellectronica\/ruler";/);
  assert.match(module, /lockFile = \.\/ruler-lock\.json;/);
  assert.match(module, /\$\{\.\/\.\}\/\*\.md/);
  assert.match(module, /\[\[ "\$rule" == \*\/rule-template\.md \]\]; then\s+continue/);
  assert.match(module, /\$\{\.\.\/instructions\/shared\}\/\*\.md/);
  assert.match(module, /\$\{\.\.\/instructions \+ "\/\$\{cfg\.setup\}"\}\/\*\.md/);
  assert.doesNotMatch(module, /cp -R/);
  assert.doesNotMatch(module, /manageRules/);
  assert.match(module, /XDG_CONFIG_HOME=/);
  assert.match(module, /--agents pi/);
  assert.match(module, /--no-gitignore/);
  assert.match(module, /--no-mcp/);
  assert.match(module, /--no-skills/);
});

test('shared syntax instructions tell agents when to apply the embedded rules', () => {
  const guidance = readFileSync(join(repoRoot, 'instructions/shared/syntax-rules.md'), 'utf8');
  assert.match(guidance, /Applicability/);
  assert.match(guidance, /AGENTS\.md/);
});

test('the module always applies model definitions and adds delegation instructions only by opt-in', () => {
  const module = readFileSync(join(repoRoot, 'pi/module.nix'), 'utf8');
  assert.match(module, /--setup .*\\\n\s*--model-definitions/);
  assert.match(module, /modelDelegationInstructions = lib\.mkOption \{\s*type = lib\.types\.bool;\s*default = false;/);
  assert.match(module, /extraInstructions = lib\.optional cfg\.modelDelegationInstructions \.\/models-delegation-instructions\.md;/);
  assert.doesNotMatch(module, /--model-profile/);
});

test('the flake exports the rules module and Pi uses it as the only AGENTS.md writer', () => {
  const flake = readFileSync(join(repoRoot, 'flake.nix'), 'utf8');
  const pi = readFileSync(join(repoRoot, 'pi/module.nix'), 'utf8');
  assert.match(flake, /rules = \.\/rules\/module\.nix;/);
  assert.match(pi, /imports = \[ \.\.\/rules\/module\.nix \];/);
  assert.match(pi, /programs\.toolbelt-rules = lib\.mkIf cfg\.applyOnActivation \{\s+enable = true;\s+inherit \(cfg\) setup;\s+targetDir = cfg\.piDir;/);
  assert.doesNotMatch(pi, /XDG_CONFIG_HOME=/);
});
