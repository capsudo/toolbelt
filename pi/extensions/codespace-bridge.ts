// Load on worker and replace tools only inside a managed project folder.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import {
  type ExtensionAPI, type BashOperations,
  createReadTool, createWriteTool, createEditTool, createBashTool,
} from '@earendil-works/pi-coding-agent';

export const quote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;
export function remotePath(path: string, local: string, remote: string) {
  return path === local ? remote : path.startsWith(local + sep) ? remote + path.slice(local.length) : path;
}

type Mapping = { project: string; repository: string; codespace: string; remoteCwd: string; gh?: string; pcloud?: string };

export function parseMapping(data: string, project: string): Mapping {
  const config = JSON.parse(data);
  if (!/^[\w.-]+$/.test(project) || !config || config.project !== project || config.remoteCwd !== '/workspaces/' + project
    || typeof config.repository !== 'string' || !/^[\w.-]+\/[\w.-]+$/.test(config.repository)
    || typeof config.codespace !== 'string' || !/^[\w][\w-]*$/.test(config.codespace)
    || (config.gh !== undefined && (typeof config.gh !== 'string' || !config.gh))) {
    throw new Error('Invalid worker project mapping');
  } else {
    return config;
  }
}

export default function(pi: ExtensionAPI) {
  registerCodespaceTools(pi, process.cwd(), '/data/home/code');
}

export function registerCodespaceTools(pi: ExtensionAPI, local: string, projectsRoot: string) {
  const subpath = relative(projectsRoot, local);

  if (!subpath || subpath === '..' || subpath.startsWith('..' + sep) || subpath.startsWith(sep)) {
    return;
  }

  const project = subpath.split(sep)[0];
  const anchor = join(projectsRoot, project);
  const remote = '/workspaces/' + project;
  let trusted = false;
  let config: Mapping | null = null;
  let diagnostic = 'No valid Codespace mapping. Use /skill:worker-project; do not work locally.';

  function readWorkerMapping(): string {
    try {
      return readFileSync(join(anchor, '.pi/worker-project.json'), 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return readFileSync(join(anchor, '.pi/cloud-project.json'), 'utf8');
      } else {
        throw error;
      }
    }
  }

  function requireMapping(): Mapping {
    if (!trusted) {
      throw new Error('Project trust is required before connecting to its Codespace.');
    } else if (!config) {
      throw new Error(diagnostic);
    } else {
      return config;
    }
  }

  async function execute(command: string, input?: Buffer | string, signal?: AbortSignal, timeout = 180,
    onData?: (chunk: Buffer) => void): Promise<{ stdout: Buffer; exitCode: number | null }> {
    const { gh = '/data/pi/bin/gh', codespace: cs } = requireMapping();
    if (signal?.aborted) {
      return Promise.reject(new Error('aborted'));
    }
    return new Promise((done, reject) => {
      const child = spawn(gh, ['codespace', 'ssh', '-c', cs, '--', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=30', command],
        { stdio: ['pipe', 'pipe', 'pipe'], detached: true });
      const chunks: Buffer[] = [], errors: Buffer[] = [];
      let bytes = 0, failure: Error | undefined, settled = false;
      const kill = () => { try { process.kill(-child.pid!, 'SIGKILL'); } catch { child.kill('SIGKILL'); } };
      const timer = setTimeout(() => { failure = new Error(`Codespace command timed out after ${timeout}s`); kill(); }, timeout * 1000);
      const abort = () => { failure = new Error('aborted'); kill(); };
      signal?.addEventListener('abort', abort, { once: true });
      const finish = (error?: Error, exitCode: number | null = null) => {
        if (settled) { return; }
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
        if (error) { reject(error); } else { done({ stdout: Buffer.concat(chunks), exitCode }); }
      };
      child.stdout.on('data', (data: Buffer) => {
        if (onData) { onData(data); return; }
        bytes += data.length;
        if (bytes > 64 * 1024 * 1024) { failure = new Error('Remote read exceeds 64 MiB'); kill(); return; }
        chunks.push(data);
      });
      child.stderr.on('data', (data: Buffer) => {
        if (onData) { onData(data); } else if (errors.reduce((n, x) => n + x.length, 0) < 65536) { errors.push(data); }
      });
      child.on('error', (error) => finish(error));
      child.on('close', (code) => finish(failure ?? (!onData && code !== 0
        ? new Error(`Codespace command failed (${code}): ${Buffer.concat(errors).toString()}`) : undefined), code));
      child.stdin.on('error', () => {});
      child.stdin.end(input);
    });
  }
  const pathFor = (p: string) => remotePath(p, anchor, remote);
  // Skills live locally, source files remotely. Read-only access to Pi internals remains local.
  const localRead = createReadTool(local);
  const internal = (p: string) => p.startsWith('/data/pi/') || p === join(anchor, '.ai-memory.toml')
    || p.startsWith(join(anchor, '.pi') + sep);
  const readOps = {
    readFile: async (p: string) => (await execute(`python3 -c ${quote('import pathlib,sys; sys.stdout.buffer.write(pathlib.Path(sys.argv[1]).read_bytes())')} ${quote(pathFor(p))}`)).stdout,
    access: async (p: string) => { await execute(`test -r ${quote(pathFor(p))}`); },
    detectImageMimeType: async (p: string) => {
      const mime = (await execute(`file --mime-type -b -- ${quote(pathFor(p))}`)).stdout.toString().trim();
      return ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/bmp'].includes(mime) ? mime : null;
    },
  };
  const writeOps = {
    writeFile: async (p: string, content: string) => {
      await execute(`python3 -c ${quote('import pathlib,sys; pathlib.Path(sys.argv[1]).write_bytes(sys.stdin.buffer.read())')} ${quote(pathFor(p))}`, content);
    },
    mkdir: async (p: string) => { await execute(`mkdir -p -- ${quote(pathFor(p))}`); },
  };
  const read = createReadTool(local, { operations: readOps });
  const write = createWriteTool(local, { operations: writeOps });
  const edit = createEditTool(local, { operations: { ...readOps, ...writeOps } });
  const bashOps: BashOperations = {
    exec: async (command, cwd, { onData, signal, timeout }) => {
      const script = `cd ${quote(pathFor(cwd))} || exit 1\n"$HOME/.local/bin/codesync-${project}" start >/dev/null 2>&1 || true\n${command}`;
      return { exitCode: (await execute(`bash -lc ${quote(script)}`, undefined, signal, timeout || 180, onData)).exitCode };
    },
  };
  const bash = createBashTool(local, { operations: bashOps, exposeSessionEnvironment: false });
  pi.registerTool({ ...read, async execute(id, params, signal, update) {
    const p = resolve(local, params.path.replace(/^@/, ''));
    return (internal(p) ? localRead : read).execute(id, params, signal, update);
  }});
  pi.registerTool({ ...write, execute: (...args) => write.execute(...args) });
  pi.registerTool({ ...edit, execute: (...args) => edit.execute(...args) });
  pi.registerTool({ ...bash, execute: (...args) => bash.execute(...args) });
  pi.on('user_bash', () => ({ operations: bashOps }));
  pi.on('session_start', (_event, ctx) => {
    trusted = ctx.isProjectTrusted();
    config = null;
    if (trusted) {
      try {
        config = parseMapping(readWorkerMapping(), project);
      } catch {
        diagnostic = 'Missing or invalid .pi/worker-project.json. Use /skill:worker-project; do not work locally.';
      }
    }
    ctx.ui.setStatus('codespace', config ? 'Codespace: ' + config.codespace : 'Codespace unavailable');
  });
  pi.on('before_agent_start', (event) => {
    event.systemPromptOptions.sections ??= {};
    event.systemPromptOptions.sections['cloud_codespace'] = `Source tools and ! commands execute in ${config?.codespace ?? 'an unconfigured Codespace'} at ${remote}. The local ${local} folder is only an agent anchor, never a source folder. Read the live remote AGENTS.md or CLAUDE.md before source changes; read nested rules when applicable. Connection failures must stop work, never fall back locally. Pi skill files under /data/pi are read locally. Do not use local grep/find/ls/powershell for sources: use remote bash searches. pCloud sync is two-way: codesync/ <-> ${config?.pcloud ?? 'not configured'}.`;
  });
}
