import fcntl
import json
import os
from pathlib import Path
import subprocess
import sys


def credentials():
    base = os.getenv('XDG_DATA_HOME', '').strip() or Path.home() / '.local/share'
    data = Path(os.getenv('AI_MEMORY_DATA_DIR', '').strip() or Path(base) / 'ai-memory')
    try:
        stored = (data / 'auth-token').read_text().strip()
    except (OSError, UnicodeError):
        stored = ''

    token = os.getenv('AI_MEMORY_AUTH_TOKEN', '').strip() or stored
    return data, token, token != stored


# complete the stdio handshake without advertising tools or contacting the server
def disabled_mcp():
    for line in sys.stdin:
        request = json.loads(line)
        if 'id' not in request:
            continue

        response = {'jsonrpc': '2.0', 'id': request['id']}
        match request.get('method'):
            case 'initialize':
                response['result'] = {
                    'protocolVersion': request['params']['protocolVersion'],
                    'capabilities': {'tools': {}},
                    'serverInfo': {'name': 'ai-memory', 'version': 'off'},
                }
            case 'tools/list':
                response['result'] = {'tools': []}
            case 'ping':
                response['result'] = {}
            case _:
                response['error'] = {'code': -32601, 'message': 'ai-memory off'}
        print(json.dumps(response), flush=True)


# native hooks read auth-token, not AI_MEMORY_AUTH_TOKEN. keep overrides out of argv and the user credential file.
def run_with_override(data, token, command, payload):
    private = data / 'toolbelt-env'
    private.mkdir(parents=True, exist_ok=True, mode=0o700)
    with (private / '.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        path = private / 'auth-token'
        # after an interrupted hook only remove the temporary descriptor link
        if path.is_symlink() and path.readlink().parent == Path('/proc/self/fd'):
            path.unlink()

        # expose the override only through an inherited in-memory file for this hook
        with os.fdopen(os.memfd_create('ai-memory'), 'wb') as file:
            file.write(token.encode())
            file.seek(0)
            try:
                path.symlink_to(f'/proc/self/fd/{file.fileno()}')
            except FileExistsError:
                print('ai-memory: unexpected credential in the override directory; skipping capture', file=sys.stderr)
                print('{}')
                return 0

            try:
                return subprocess.run(
                    [*command, '--data-dir', private], input=payload, pass_fds=(file.fileno(),),
                ).returncode
            finally:
                path.unlink(missing_ok=True)


def main(binary, url, agent, event):
    os.umask(0o077)
    data, token, override = credentials()
    if event == 'mcp':
        if token:
            os.environ['AI_MEMORY_AUTH_TOKEN'] = token
            os.execv(binary, [binary, 'mcp-bridge', '--no-session-id', '--server-url', url])
        else:
            return disabled_mcp()

    payload = sys.stdin.buffer.read()
    status = event == 'status'
    warn = agent == 'codex' and event in ('session-start', 'user-prompt-submit')
    if not token:
        if status:
            print('ai-memory off')
        else:
            print(json.dumps({'systemMessage': 'ai-memory off'} if warn else {}))
        return 0
    else:
        command = [
            binary, 'hook', '--agent', agent, '--event', 'session-start' if status else event,
            '--capture-mode', 'allowlist', '--server-url', url,
        ]
        # use the native marker search for status as well as capture, including checkout boundaries
        if status or warn:
            check = subprocess.run([*command, '--check-capture'], input=payload, stdout=subprocess.PIPE)
            if check.returncode or not json.loads(check.stdout).get('admits_capture'):
                print('ai-memory capture off' if status else '{"systemMessage":"ai-memory capture off"}')
                return 0
            elif status:
                return 0

        if override:
            return run_with_override(data, token, command, payload)
        else:
            return subprocess.run([*command, '--data-dir', data], input=payload).returncode


if __name__ == '__main__':
    sys.exit(main(*sys.argv[1:]))
