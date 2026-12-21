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
  const lock = JSON.parse(readFileSync(join(repoRoot, 'ruler/ruler-lock.json'), 'utf8'));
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

test('the rules activation installs AGENTS.md without propagating skills', () => {
  const module = readFileSync(join(repoRoot, 'ruler/module.nix'), 'utf8');
  const rulerPackage = readFileSync(join(repoRoot, 'ruler/package.nix'), 'utf8');
  assert.match(rulerPackage, /packageName = "@intellectronica\/ruler";/);
  assert.match(rulerPackage, /lockFile = \.\/ruler-lock\.json;/);
  assert.match(module, /import \.\/package\.nix/);
  assert.match(module, /cfg\.inputFiles/);
  assert.match(module, /home\.activation\.toolbeltRuler/);
  assert.match(module, /XDG_CONFIG_HOME=/);
  assert.doesNotMatch(module, /home\.file|trigger: always_on/);
  assert.match(module, /--no-gitignore/);
  assert.match(module, /--no-mcp/);
  assert.match(module, /--no-skills/);
  for (const source of ['pi', 'rules', 'instructions']) {
    const contributor = readFileSync(join(repoRoot, source, 'module.nix'), 'utf8');
    assert.doesNotMatch(contributor, /XDG_CONFIG_HOME=|dist\/cli\/index\.js apply/);
  }
});

test('rules and instructions select separate inputs to Ruler', () => {
  const rules = readFileSync(join(repoRoot, 'rules/module.nix'), 'utf8');
  const instructions = readFileSync(join(repoRoot, 'instructions/module.nix'), 'utf8');
  const markdownFiles = readFileSync(join(repoRoot, 'ruler/markdown-files.nix'), 'utf8');
  assert.match(markdownFiles, /builtins\.readDir/);
  assert.match(markdownFiles, /== "regular"/);
  assert.match(markdownFiles, /hasSuffix "\.md"/);
  assert.match(rules, /"rule-template\.md"/);
  assert.match(rules, /inputFiles =/);
  assert.doesNotMatch(rules, /instructions\//);
  assert.match(instructions, /types\.enum \[ "worker" "workstation" \]/);
  assert.match(instructions, /inputFiles = markdownFiles \.\/shared \+\+ markdownFiles \(\.\/\. \+ "\/\$\{cfg\.setup\}"\)/);
  assert.doesNotMatch(instructions, /rules\/module\.nix/);
});

test('the skills module defaults to the workstation setup and discovers skills by SKILL.md metadata.setup', () => {
  const skills = readFileSync(join(repoRoot, 'skills/module.nix'), 'utf8');
  assert.match(skills, /types\.enum \[ "worker" "workstation" \];\s*default = "workstation";/);
  assert.match(skills, /builtins\.readDir \.\/\./);
  assert.match(skills, /readSkillSetup/);
});

test('shared syntax instructions tell agents when to apply the embedded rules', () => {
  const guidance = readFileSync(join(repoRoot, 'instructions/shared/syntax-rules.md'), 'utf8');
  assert.match(guidance, /Applicability/);
  assert.match(guidance, /AGENTS\.md/);
  assert.doesNotMatch(guidance, /config\/rules/);
});

test('workstation instructions reference the shared skill paths', () => {
  for (const skill of ['create-worker', 'update-workers', 'delete-worker']) {
    const source = readFileSync(join(repoRoot, `instructions/workstation/${skill}.md`), 'utf8');
    assert.ok(source.includes(`~/.agents/skills/${skill}/SKILL.md`), skill);
  }
});

test('worker instructions forward hub operations to a confirmed workstation thread', () => {
  const instructions = readFileSync(join(repoRoot, 'instructions/worker/forward-worker-requests.md'), 'utf8');

  for (const skill of ['create-worker', 'update-workers', 'delete-worker']) {
    assert.ok(instructions.includes(`\`${skill}\``), skill);
    const source = readFileSync(join(repoRoot, `skills/${skill}.md`), 'utf8');
    assert.match(source, /^  setup: workstation$/m);
  }

  assert.match(instructions, /t3_environment_links.*confirmation.*t3_thread_launch/s);
  assert.match(instructions, /environmentId.*scratch: true/);
  assert.match(instructions, /workers management.*toolbelt-setup.*t3_thread_send.*t3_thread_launch/s);
  assert.match(instructions, /t3_thread_read.*link/);
  assert.match(instructions, /never.*SSH.*hub/i);
});

test('a request to delete this worker identifies the target locally and leaves confirmation on the workstation', () => {
  const instructions = readFileSync(join(repoRoot, 'instructions/worker/forward-worker-requests.md'), 'utf8');
  assert.match(instructions, /delete this worker.*uname -n.*PROJECT-worker/s);
  assert.match(instructions, /delete-worker.*explicit operator confirmation on the workstation/s);
  assert.match(instructions, /workstation thread.*T3 server/s);
});

test('Pi supplies only its delegation file, and only when opted in', () => {
  const module = readFileSync(join(repoRoot, 'pi/module.nix'), 'utf8');
  assert.match(module, /--setup .*\\\n\s*--model-definitions/);
  assert.match(module, /modelDelegationInstructions = lib\.mkOption \{\s*type = lib\.types\.bool;\s*default = false;/);
  assert.match(module, /programs\.toolbelt-ruler = lib\.mkIf \(cfg\.applyOnActivation && cfg\.modelDelegationInstructions\) \{\s+enable = true;\s+piDir = cfg\.piDir;\s+piInputFiles = \[ \.\/models-delegation-instructions\.md \];/);
  assert.doesNotMatch(module, /rules\/module\.nix|instructions\/module\.nix|--model-profile/);
});

test('the flake exports Ruler and independent contributor modules', () => {
  const flake = readFileSync(join(repoRoot, 'flake.nix'), 'utf8');
  for (const module of ['ruler', 'rules', 'instructions', 'skills']) {
    assert.ok(flake.includes(`${module} = ./${module}/module.nix;`));
  }
});
