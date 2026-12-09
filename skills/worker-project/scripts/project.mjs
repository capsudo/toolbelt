#!/usr/bin/env node
// Agent-only local folders; all repository operations happen through gh SSH.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const gh = process.env.TOOLBELT_GH || 'gh';
export const quote = value => "'" + String(value).replaceAll("'", "'\\''") + "'";
const run = (args, { cli = gh, ...options } = {}) => execFileSync(cli, args, { encoding: 'utf8', timeout: 240000, ...options }).trim();

function validateIdentity(repository, project) {
  if (typeof repository !== 'string' || !/^[\w.-]+\/[\w.-]+$/.test(repository)) {
    throw new Error('Use OWNER/REPO for the repository');
  }
  if (typeof project !== 'string' || !/^[\w.-]+$/.test(project) || ['.', '..'].includes(project)) {
    throw new Error('Use a simple project name');
  }
}

function validateCodespace(codespace) {
  if (codespace !== null && (typeof codespace !== 'string' || !/^[\w][\w-]*$/.test(codespace))) {
    throw new Error('Invalid Codespace name');
  }
}

// read a controller-side mapping; returns { repository, project, codespace, remoteCwd, gh, ... }.
export function readMapping(mappingPath) {
  const config = JSON.parse(readFileSync(mappingPath, 'utf8'));
  validateIdentity(config?.repository, config?.project);
  validateCodespace(config.codespace);
  if (config.remoteCwd !== '/workspaces/' + config.project) {
    throw new Error('Invalid remote workspace path');
  }
  if (config.gh !== undefined && (typeof config.gh !== 'string' || !config.gh)) {
    throw new Error('Invalid github CLI path');
  }
  return config;
}

// record a Codespace mapping at the supplied path; leave harness settings alone.
export function anchor(repository, project, mappingPath, codespace = null) {
  validateIdentity(repository, project);
  validateCodespace(codespace);
  const configPath = resolve(mappingPath);
  const previous = existsSync(configPath) ? readMapping(configPath) : {};
  if (previous.repository && (previous.repository !== repository || previous.project !== project)) {
    throw new Error('Existing project or repository mapping differs');
  }

  const config = {
    ...previous, project, repository, codespace: codespace ?? previous.codespace ?? null,
    remoteCwd: '/workspaces/' + project, gh: previous.gh ?? gh, pcloud: 'pcloud:codesync/' + project,
  };
  mkdirSync(dirname(configPath), { recursive: true });
  writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n');

  return { config, configPath };
}

export function list() {
  return JSON.parse(run(['codespace', 'list', '--limit', '100', '--json', 'name,repository,state']));
}
export function prepare(repo, project, mappingPath, { create = false, selected = null, stopAfter = false } = {}) {
  const local = anchor(repo, project, mappingPath);
  const matches = list().filter(c => c.repository.toLowerCase() === repo.toLowerCase());
  if (matches.length > 1 && !selected && !local.config.codespace) {
    throw new Error(`Multiple Codespaces for ${repo}; ask the user: ${matches.map(c => c.name).join(', ')}`);
  }
  const requested = selected ?? local.config.codespace;
  let cs = requested ? matches.find(c => c.name === requested) : (matches.length === 1 ? matches[0] : null);
  if (requested && !cs) {
    throw new Error('Selected Codespace does not match this repository');
  }
  let created = false;
  if (!cs) {
    if (!create) {
      throw new Error('No Codespace found; pass --create only with user authorization');
    }
    const machineInfo = JSON.parse(run(['api', `repos/${repo}/codespaces/machines`]));
    const machine = machineInfo.machines.slice().sort((a, b) => a.cpus - b.cpus)[0]?.name;
    if (!machine) {
      throw new Error('No available Codespaces machine');
    }
    const name = run(['codespace', 'create', '-R', repo, '-l', 'WestEurope', '-m', machine, '-d', project,
      '--idle-timeout', '30m', '--retention-period', '720h']);
    cs = { name: name.split('\n').at(-1), state: 'Provisioning' };
    created = true;
  }
  const { config, configPath } = anchor(repo, project, mappingPath, cs.name);
  console.log(`${project}: ${cs.name} (${created ? 'created in WestEurope' : 'reused'})`);
  let prepared;
  try {
    prepared = JSON.parse(run(['codespace', 'ssh', '-c', cs.name, '--', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=30',
      `python3 - ${quote(repo)} ${quote(project)}`], { input: readFileSync(join(here, 'prepare-codespace.py')), cli: config.gh }));
    const verified = { ...config, preparedAt: new Date().toISOString(), syncStatus: prepared.sync };
    writeFileSync(configPath, JSON.stringify(verified, null, 2) + '\n');
    console.log(JSON.stringify(prepared));
  } finally {
    if (stopAfter && (created || ['Shutdown', 'Stopped'].includes(cs.state))) {
      const beforeStop = JSON.parse(run(['api', `user/codespaces/${cs.name}`]));
      if (!['Shutdown', 'Failed', 'Archived'].includes(beforeStop.state)) {
        run(['codespace', 'stop', '-c', cs.name]);
      }
      // Wait for this stop to finish before provisioning another space under the running-space limit.
      for (let i = 0; i < 45; i++) {
        const detail = JSON.parse(run(['api', `user/codespaces/${cs.name}`]));
        if (['Shutdown', 'Failed', 'Archived'].includes(detail.state)) {
          break;
        }
        if (i === 44) {
          throw new Error(`Stop did not finish for ${cs.name}; check before creating another Codespace`);
        }
        spawnSync('sleep', ['2']);
      }
    }
  }
  return prepared;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [action, repo, project, mappingPath, ...flags] = process.argv.slice(2);
  if (!['anchor', 'prepare'].includes(action) || !repo || !project || !mappingPath) {
    throw new Error('Usage: node project.mjs anchor|prepare OWNER/REPO PROJECT MAPPING_FILE [--create] [--stop-after] [--codespace NAME]');
  }
  const selected = flags.includes('--codespace') ? flags[flags.indexOf('--codespace') + 1] : null;
  const result = action === 'anchor' ? anchor(repo, project, mappingPath, selected) : prepare(repo, project, mappingPath,
    { create: flags.includes('--create'), stopAfter: flags.includes('--stop-after'), selected });
  console.log(JSON.stringify(result));
}
