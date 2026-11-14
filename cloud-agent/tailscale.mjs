// supervise rootless userspace Tailscale, retain its identity, and configure private ai-memory forwarding after authorization without delaying t3 startup.
import { execFile } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { startService, stopService } from './runtime.mjs';

// return command arrays for the daemon, status inspection, explicit first login, settings and memory-port forwarding.
// Note: login deliberately blocks incoming connections; only an operator may unblock them after verifying the tailnet's access rules.
export function tailscaleCommands(stateDirectory = '/data/tailscale', binaryDirectory = '/usr/local/bin') {
  const client = [join(binaryDirectory, 'tailscale'), `--socket=${join(stateDirectory, 'tailscaled.sock')}`];
  const settings = ['--hostname=cloud-agent', '--accept-dns=false', '--accept-routes=false', '--ssh=false'];
  return {
    daemon: [join(binaryDirectory, 'tailscaled'), '--tun=userspace-networking', `--state=${join(stateDirectory, 'tailscaled.state')}`, `--socket=${join(stateDirectory, 'tailscaled.sock')}`, '--port=0'],
    status: [...client, 'status', '--json', '--peers=false'],
    login: [...client, 'up', '--shields-up=true', ...settings],
    configure: [...client, 'set', ...settings],
    serve: [...client, 'serve', '--bg', '--tcp=49374', 'tcp://127.0.0.1:49374'],
  };
}

// restart only tailscaled when it exits; awaiting login or network recovery must not stop t3, Pi or ai-memory.
// Note: the optional directories and polling interval let tests exercise the real child-process lifecycle with disposable command fixtures.
export async function superviseTailscale({ stateDirectory = '/data/tailscale', binaryDirectory = '/usr/local/bin', logDirectory = '/data/logs', pollMilliseconds = 5000 } = {}) {
  mkdirSync(stateDirectory, { recursive: true, mode: 0o700 });
  const commands = tailscaleCommands(stateDirectory, binaryDirectory);
  const execute = promisify(execFile);
  let daemon;
  let stopping = false;
  let previousState;

  const stop = () => {
    stopping = true;
    daemon?.child.kill('SIGTERM');
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);

  const run = command => execute(command[0], command.slice(1), { timeout: 5000, maxBuffer: 1024 * 1024 });

  try {
    while (!stopping) {
      daemon = startService('tailscaled', commands.daemon, logDirectory);
      let exited = false;
      daemon.closed.then(() => { exited = true; }, () => { exited = true; });

      try {
        while (!stopping && !exited) {
          try {
            const { stdout } = await run(commands.status);
            const state = JSON.parse(stdout).BackendState;
            if (state !== previousState) {
              // log only the state name, never the complete status object or CLI errors, which can contain sign-in links.
              console.log(JSON.stringify({ event: 'tailscale-state', state }));
              previousState = state;
            }
            if (state === 'Running') {
              await run(commands.configure);
              await run(commands.serve);
              console.log(JSON.stringify({ event: 'tailscale-forwarding-configured', port: 49374, incomingAccessUnchanged: true }));
              break;
            }
          }
          catch {
            // the daemon may still be starting or reconnecting; leave the application services running while waiting.
          }
          if (!stopping && !exited) { await delay(pollMilliseconds); }
        }
        if (!stopping && !exited) { await daemon.closed; }
      }
      catch {
        // retain daemon diagnostics in its private log, without copying them to the supervisor output.
      }
      finally {
        try {
          await stopService(daemon);
        }
        catch {
          // a daemon that could not be spawned has no process to stop; retry it without terminating the controller.
        }
      }
      if (!stopping) {
        console.log(JSON.stringify({ event: 'tailscale-daemon-retry' }));
        previousState = undefined;
        await delay(pollMilliseconds);
      }
    }
  }
  finally {
    process.removeListener('SIGTERM', stop);
    process.removeListener('SIGINT', stop);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await superviseTailscale();
}
