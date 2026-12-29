"""run on the hub over SSH stdin; pass only the new client key to incus"""

import fcntl
import hashlib
import http.client
import ipaddress
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
from urllib.parse import urlsplit


CONFIG = Path.home() / '.config/toolbelt/ai-memory.json'
STATE = Path.home() / '.local/share/toolbelt/ai-memory'
CREDENTIALS = '/admin/api-credentials'


# use the tagged peer address for HTTP, keeping the configured hostname for the server allowed_hosts check
def memory_peer_address(hostname):
    result = subprocess.run(['tailscale', 'status', '--json'], check=True, capture_output=True, timeout=30)
    peers = json.loads(result.stdout)['Peer']
    for peer in (peers or {}).values():
        if peer.get('DNSName', '').rstrip('.').lower() != hostname or 'tag:ai-memory-server' not in (peer.get('Tags') or []):
            continue
        for address in peer['TailscaleIPs']:
            if ipaddress.ip_address(address) in ipaddress.ip_network('100.64.0.0/10'):
                return address
    sys.exit('expected the configured ai-memory FQDN on a tailscale peer with tag:ai-memory-server')


class Admin:
    def __init__(self):
        if not CONFIG.exists():
            sys.exit('configure ~/.config/toolbelt/ai-memory.json on the hub (docs/hub.md) or pass --no-ai-memory')
        info = CONFIG.lstat()
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or stat.S_IMODE(info.st_mode) != 0o600:
            sys.exit('expected a private, owned hub ai-memory config file (mode 0600)')

        config = json.loads(CONFIG.read_text())
        self.token = config['rootToken']
        if not re.fullmatch(r'[!-~]+', self.token):
            sys.exit('invalid ai-memory root token in hub config')
        self.url = urlsplit(config['serverUrl'])
        if (not self.url.hostname or self.url.username is not None
                or self.url.path not in ('', '/') or self.url.query or self.url.fragment):
            sys.exit('expected an ai-memory server origin without credentials or path')

        self.host = self.url.hostname
        if self.url.scheme == 'https':
            self.connection = http.client.HTTPSConnection
        elif self.url.scheme == 'http':
            self.connection = http.client.HTTPConnection
            if self.host != '127.0.0.1':
                self.host = memory_peer_address(self.host)
        else:
            sys.exit('expected HTTPS or tailscale HTTP for ai-memory')

    def request(self, path, data=None):
        # no redirects, proxy environment or retries: a timed out POST may already have created a key
        connection = self.connection(self.host, self.url.port, timeout=30)
        headers = {'Host': self.url.netloc, 'Authorization': f'Bearer {self.token}', 'Content-Type': 'application/json'}
        try:
            if data is None:
                connection.request('GET', path, headers=headers)
            else:
                connection.request('POST', path, json.dumps(data), headers)
            response = connection.getresponse()
            if response.status != 200:
                sys.exit(f'ai-memory admin API returned HTTP {response.status}; check credentials before retrying')
            return json.load(response)
        finally:
            connection.close()

    def revoke(self, key_id):
        row = self.request(f'{CREDENTIALS}/{key_id}/revoke', {})['credential']
        if row['id'] != key_id or row['revoked_at'] is None:
            sys.exit('ai-memory did not confirm revocation')


# run as the worker user, never as root in a worker-writable directory
WORKER_SHELL = '''
export PATH=/run/current-system/sw/bin:$PATH
directory="$HOME/.local/share/ai-memory"
file="$directory/auth-token"
'''
PROBE = '''
if [ -L "$file" ]; then exit 1; fi
if [ -e "$file" ]; then
    test -f "$file"
    test "$(stat -c %a "$file")" = 600
    digest=$(sha256sum < "$file")
    printf '%s\\n' "${digest%% *}"
else
    echo missing
fi
'''
INSTALL = '''
umask 077
mkdir -p "$directory"
tmp=$(mktemp "$directory/.auth-token.XXXXXX")
trap 'rm -f "$tmp"' EXIT
IFS= read -r token
printf '%s\\n' "$token" > "$tmp"
ln -T "$tmp" "$file"
'''


def run_in_container(container, script, data=b''):
    result = subprocess.run([
        'incus', 'exec', '-T', '--user', '1000', '--group', '100', '--env', 'HOME=/home/worker',
        container, '--', 'sh', '-eu', '-c', WORKER_SHELL + script,
    ], input=data, capture_output=True, check=True, timeout=30)
    return result.stdout.strip()


def ensure(admin, container, record):
    digest = run_in_container(container, PROBE)
    rows = admin.request(CREDENTIALS)['credentials']
    active = [row for row in rows if row['label'] == container and row.get('revoked_at') is None]
    if record.exists():
        saved = json.loads(record.read_text())
        matches = any(row['id'] == saved['id'] and row.get('preview') == saved['preview'] for row in active)
        if digest != saved['sha256'].encode() or not matches:
            sys.exit('worker token or active ai-memory credential does not match the hub record; check before replacing it')
        print(f'Reused ai-memory key for {container}')
    elif digest != b'missing' or active:
        sys.exit('unmanaged worker token or matching ai-memory label; check existing credentials before provisioning')
    else:
        issued = admin.request(CREDENTIALS, {'username': 'cap', 'label': container})
        key_id = issued['credential']['id']
        token = issued['token']
        if not re.fullmatch(r'aim_[A-Za-z0-9_-]{43}', token) or token == admin.token:
            sys.exit('unexpected ai-memory key response; check the new credential on the server')

        data = (token + '\n').encode()
        try:
            # keep only the ID and fingerprint on the hub; labels are not unique and worker files are untrusted
            with record.open('x') as output:
                json.dump({
                    'id': key_id,
                    'preview': issued['credential'].get('preview'),
                    'sha256': hashlib.sha256(data).hexdigest(),
                }, output)
            run_in_container(container, INSTALL, data)
        except (OSError, subprocess.SubprocessError):
            print('could not install auth-token; revoking the new ai-memory key', file=sys.stderr)
            admin.revoke(key_id)
            record.unlink(missing_ok=True)
            raise
        print(f'Installed ai-memory key for {container}')


def revoke_client_token(admin, record):
    if not record.exists():
        sys.exit('no hub credential record; check the worker token in ai-memory manually')
    saved = json.loads(record.read_text())
    admin.revoke(saved['id'])
    record.unlink()
    return saved['sha256']


# incus list also returns partial name matches, so check the exact name before revoking anything
def get_verified_instance(container, expected_uuid=None):
    result = subprocess.run(['incus', 'list', container, '--format', 'json'], check=True, capture_output=True, timeout=30)
    matches = [row for row in json.loads(result.stdout) if row['name'] == container]
    if len(matches) != 1 or matches[0]['type'] != 'container' or 'worker' not in matches[0]['profiles']:
        sys.exit(f'expected one container named {container} with the worker profile')
    instance = matches[0]
    instance_id = instance['config'].get('volatile.uuid')
    if not instance_id:
        sys.exit(f'cannot verify the incus UUID for {container}')
    if expected_uuid and instance_id != expected_uuid:
        sys.exit(f'incus UUID changed; refusing to delete {container}')

    # recheck the disk after revocation and shutdown; changing dependent would delete the volume with the container
    volume = instance['config'].get('user.toolbelt.data')
    disk = instance.get('expanded_devices', {}).get('data')
    if volume or disk:
        project = container.rsplit('-', 1)[0]
        if (volume != f'{project}-data' or not disk
                or disk.get('type') != 'disk' or disk.get('source') != volume or disk.get('pool') != 'default'
                or disk.get('path') != '/home' or disk.get('dependent', 'false') != 'false'
                or disk.get('required', 'true') != 'true'):
            sys.exit('expected an independent worker data volume; check the data disk before deletion')
    return instance


# derive the public key from the private key inside the worker, not from a possibly stale .pub file
DEPLOY_KEY = r'''
root="$HOME/.ssh/toolbelt-github-deploy"
if [ ! -e "$root" ] && [ ! -L "$root" ]; then
    echo none
    exit 0
fi
cd "$root"
key=$(find . -mindepth 3 -maxdepth 3 -name id_ed25519 -print)
test -f "$key"
test ! -L "$key"
repository=${key%/id_ed25519}
printf '%s\n' "${repository#./}"
exec ssh-keygen -y -P "" -f "$key"
'''


def inspect_deploy_key(container, instance_id):
    try:
        result = run_in_container(container, DEPLOY_KEY)
    except subprocess.SubprocessError:
        sys.exit('cannot inspect the deploy key; check that the worker is running and has a single managed key')
    get_verified_instance(container, instance_id)
    if result == b'none':
        print(instance_id, 'none')
    else:
        # only send a github slug and an Ed25519 public key to the workstation, never arbitrary worker output
        match = re.fullmatch(rb'([a-z0-9][a-z0-9-]*/[a-z0-9_.-]+)\n(ssh-ed25519 [A-Za-z0-9+/]{68})(?:[ \t][^\r\n]*)?', result)
        if not match or match[1].split(b'/')[1] in (b'.', b'..'):
            sys.exit('invalid managed github repository or deploy key')
        print(instance_id, match[1].decode(), match[2].decode())


# check the credential record before github cleanup and again before deletion
def verify_deletion_target(container, record, revoke_token, expected_uuid):
    instance = get_verified_instance(container, expected_uuid)
    if revoke_token and not record.exists():
        sys.exit('no hub credential record; check the worker token in ai-memory manually')
    if not revoke_token and (record.exists() or record.is_symlink()):
        sys.exit('hub credential record exists; refusing to skip revocation')
    if revoke_token and instance['config'].get('user.toolbelt.data'):
        if instance['status'] != 'Running':
            sys.exit(f'start {container} to verify and remove its ai-memory token from the data volume')
        digest = run_in_container(container, PROBE)
        if digest not in (b'missing', json.loads(record.read_text())['sha256'].encode()):
            sys.exit('worker token does not match the hub record; check before deletion')
    return instance


# keep the credential lock until deletion finishes so provisioning cannot issue another token in between
def delete_container(container, instance, record, revoke_token):
    instance_id = instance['config']['volatile.uuid']
    volume = instance['config'].get('user.toolbelt.data')
    if revoke_token:
        digest = revoke_client_token(Admin(), record)
        print(f'Revoked ai-memory client token for {container}', flush=True)

    get_verified_instance(container, instance_id)
    if volume:
        # a revoked token left in the saved home would block token issuance on recreation
        if revoke_token:
            run_in_container(container, PROBE + '''
if [ -f "$file" ]; then
    read -r expected
    test "${digest%% *}" = "$expected"
    rm -- "$file"
fi
''', (digest + '\n').encode())

        # revoke active T3 pairing sessions stored on the retained data volume
        if instance['status'] == 'Running':
            t3_result = subprocess.run([
                'incus', 'exec', '-T', '--user', '1000', '--group', '100', '--env', 'HOME=/home/worker',
                container, '--', 'sh', '-eu', '-c', WORKER_SHELL + '''
t3_bin="${TOOLBELT_WORKER_T3_BIN:-/etc/profiles/per-user/worker/bin/t3}"
if [ ! -x "$t3_bin" ] || [ ! -d "$HOME/.t3/userdata" ]; then
    exit 0
fi
sessions=$("$t3_bin" auth session list --base-dir "$HOME/.t3" --json)
printf '%s\n' "$sessions" | jq -r '.[] | select(.sessionId != null) | .sessionId' | while IFS= read -r sid; do
    if [ -n "$sid" ]; then
        "$t3_bin" auth session revoke --base-dir "$HOME/.t3" "$sid" >/dev/null
        printf '%s\n' "$sid"
    fi
done
''',
            ], capture_output=True, text=True, timeout=30)
            if t3_result.returncode == 0:
                revoked_ids = [line for line in t3_result.stdout.splitlines() if line]
                if revoked_ids:
                    print(f'Revoked {len(revoked_ids)} T3 session(s) on {container}', flush=True)
            else:
                print(f'warning: failed to revoke T3 sessions on {container}', file=sys.stderr)

        # let T3 and codesync shut down before detaching the volume
        if instance['status'] != 'Stopped':
            subprocess.run(['incus', 'stop', container], check=True)
        get_verified_instance(container, instance_id)
        subprocess.run(['incus', 'delete', container], check=True)
        print(f'Kept default/{volume}')
    else:
        subprocess.run(['incus', 'delete', '--force', container], check=True)
    print(f'Deleted {container}')
    cache = Path.home() / '.local/share/toolbelt/tailscale-certs' / container
    if cache.exists():
        try:
            shutil.rmtree(cache)
        except OSError:
            print(f'warning: certificate cleanup pending at {cache}', file=sys.stderr)


def main():
    action, container, *args = sys.argv[1:]
    if args and (len(args) != 1 or action not in ('delete', 'delete-without-token')):
        sys.exit('unexpected worker arguments')
    if not re.fullmatch(r'[a-z0-9][a-z0-9-]{0,48}-worker', container):
        sys.exit('expected a container name of the form <project>-worker')
    os.umask(0o077)
    STATE.mkdir(parents=True, exist_ok=True)
    with (STATE / f'{container}.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        record = STATE / f'{container}.json'
        if action == 'ensure':
            ensure(Admin(), container, record)
        elif action == 'revoke':
            revoke_client_token(Admin(), record)
            print(f'Revoked ai-memory client token for {container}')
        elif action in ('inspect', 'inspect-without-token', 'delete', 'delete-without-token'):
            revoke_token = not action.endswith('-without-token')
            instance = verify_deletion_target(container, record, revoke_token, args[0] if args else None)
            if action.startswith('inspect'):
                inspect_deploy_key(container, instance['config']['volatile.uuid'])
            else:
                delete_container(container, instance, record, revoke_token)
        else:
            sys.exit('unknown worker action')


if __name__ == '__main__':
    try:
        main()
    except (OSError, ValueError, TypeError, KeyError, http.client.HTTPException, subprocess.SubprocessError) as error:
        # server responses and incus output may contain credentials
        sys.exit(f'worker operation failed ({type(error).__name__}); check incus and ai-memory state before retrying')
