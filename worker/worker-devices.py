"""manage tailscale devices from the workstation without forwarding management credentials"""

import argparse
import http.client
import json
import os
from pathlib import Path
import re
import shlex
import stat
import subprocess
import sys
from urllib.parse import urlencode


CONFIG = Path.home() / '.config/toolbelt/worker-tailscale-management.json'
TAGS = {'tag:worker', 'tag:ai-memory-client'}
RECORD = 'user.toolbelt.tailscale'
WORKER = r'[a-z0-9][a-z0-9-]{0,48}-worker'


def require(condition, message):
    if not condition:
        sys.exit(message)


# keep secrets out of command arguments, SSH, redirects and error messages
class Tailscale:
    def __init__(self):
        require(CONFIG.exists(), f'configure {CONFIG} on the workstation (docs/hub.md)')
        info = CONFIG.lstat()
        require(stat.S_ISREG(info.st_mode) and info.st_uid == os.getuid() and stat.S_IMODE(info.st_mode) == 0o600,
                'expected an owned tailscale management config file (mode 0600)')
        config = json.loads(CONFIG.read_text())
        require(config['clientId'] and config['clientSecret'], 'missing management client ID or secret')
        self.form = urlencode({
            'grant_type': 'client_credentials', 'client_id': config['clientId'], 'client_secret': config['clientSecret'],
            'scope': 'devices:core', 'tags': ' '.join(sorted(TAGS)),
        })
        self.token = None

    def request(self, method, path, body=None):
        if path == '/oauth/token':
            headers = {'Content-Type': 'application/x-www-form-urlencoded'}
        else:
            # a hub rebuild can take longer than the access token lifetime
            if self.token is None:
                self.token = self.request('POST', '/oauth/token', self.form)['access_token']
                require(re.fullmatch(r'[!-~]+', self.token), 'invalid tailscale OAuth response')
            headers = {'Authorization': f'Bearer {self.token}', 'Content-Type': 'application/json'}

        connection = http.client.HTTPSConnection('api.tailscale.com', timeout=30)
        try:
            connection.request(method, '/api/v2' + path, body, headers)
            response = connection.getresponse()
            require(response.status in (200, 204), f'tailscale {method} {path}: HTTP {response.status}')
            if method == 'GET' or path == '/oauth/token':
                return json.load(response)
        finally:
            connection.close()

    # the API tag operation replaces the entire set; never overwrite unrelated tags
    def device(self, name, node, dns=None):
        require(re.fullmatch(r'[A-Za-z0-9_-]+', node), 'invalid tailscale node ID')
        device = self.request('GET', f'/device/{node}?fields=all')
        fqdn = device['name'].removesuffix('.')
        require(device['nodeId'] == node and device['hostname'] == name
                and re.fullmatch(rf'{name}\.[a-z0-9-]+\.ts\.net', fqdn) and (not dns or dns == fqdn),
                f'tailscale identity mismatch for {name}')
        require(set(device.get('tags') or []) <= TAGS, f'unexpected tags on {name}; check Machines')
        return device


class Hub:
    def __init__(self, host, config):
        require(host and not host.startswith('-') and not re.search(r'\s', host), 'expected a hub SSH alias')
        self.ssh = ['ssh', *(['-F', config] if config else []), host]

    def run(self, *args):
        result = subprocess.run([*self.ssh, shlex.join(args)], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                check=True, text=True, timeout=30)
        return result.stdout.strip()

    def list_instances(self):
        rows = json.loads(self.run('incus', 'list', '--format', 'json'))
        require(isinstance(rows, list), 'expected an incus container list')
        return rows

    def selected_workers(self, target):
        if target and not target.endswith('-worker'):
            target += '-worker'
        rows = [row for row in self.list_instances() if row['name'].endswith('-worker') and 'worker' in row['profiles']
                and row['type'] == 'container' and (not target or row['name'] == target)]
        require(not target or len(rows) == 1, f'worker not found on hub: {target}')
        return rows

    def worker(self, name):
        matches = [row for row in self.list_instances() if row['name'] == name]
        require(len(matches) == 1 and matches[0]['type'] == 'container' and 'worker' in matches[0]['profiles'],
                f'expected one container named {name} with the worker profile')
        return matches[0]

    # bind the stable node ID to the incus UUID so a copied record cannot identify a replacement
    def identify(self, api, row, *, deleting=False, expected_dns=None):
        name = row['name']
        require(re.fullmatch(WORKER, name), 'invalid worker name')
        uuid = row['config']['volatile.uuid']
        require(re.fullmatch(r'[A-Za-z0-9-]+', uuid), 'invalid incus UUID')
        saved = row['config'].get(RECORD)
        dns = None
        if row['status'] == 'Running':
            status = json.loads(self.run('incus', 'exec', name, '--', '/run/current-system/sw/bin/tailscale', 'status', '--json'))
            require(status['BackendState'] == 'Running', f'tailscale not running on {name}')
            node = status['Self']['ID']
            dns = status['Self']['DNSName'].removesuffix('.')
            require(dns and (not expected_dns or dns == expected_dns), f'MagicDNS name changed for {name}')
        else:
            require(row['status'] == 'Stopped' and saved, f'start {name} to verify its tailscale identity')
            node = saved.partition(':')[2]

        binding = f'{uuid}:{node}'
        require(not saved or saved == binding, f'incus UUID or tailscale node changed for {name}')
        device = api.device(name, node, dns)
        require(saved or device.get('tags'), f'refusing to manage an unrecognized untagged device for {name}')
        require(self.worker(name)['config']['volatile.uuid'] == uuid, f'incus UUID changed for {name}')
        if not deleting:
            if set(device.get('tags') or []) != TAGS:
                api.request('POST', f'/device/{node}/tags', json.dumps({'tags': sorted(TAGS)}))
                require(set(api.device(name, node, dns)['tags']) == TAGS, f'tag repair unconfirmed for {name}')
            if not saved:
                self.run('incus', 'config', 'set', name, f'{RECORD}={binding}')
        return uuid, node, dns or device['name'].removesuffix('.')


def verify_connectivity_after_update(hub, api, row):
    name = row['name']
    if row['status'] != 'Running':
        # repair known nodes while the workstation is available; boot checks need no API credentials
        if row['config'].get(RECORD):
            hub.identify(api, row)
        print(f'{name}: connectivity checks deferred until boot')
    else:
        _, _, dns = hub.identify(api, row)
        probe = subprocess.run([
            'curl', '--fail', '--silent', '--show-error', '--max-time', '10', '--retry', '5',
            '--retry-connrefused', '--retry-delay', '2', f'https://{dns}/.well-known/t3/environment',
        ], stdout=subprocess.DEVNULL)
        require(probe.returncode == 0, f'{name}: T3 HTTPS failed at {dns}')
        print(f'{name}: verified tailscale tags and T3 HTTPS')


def update(hub, args):
    options = []
    for key in ('worker', 'repo', 'ref'):
        value = getattr(args, key)
        if value is not None:
            options.extend(['--' + key, value])
    for flag in ('no-profiles', 'no-config', 'skip-self-update', 'print-plan'):
        if getattr(args, flag.replace('-', '_')):
            options.append('--' + flag)

    check = not args.print_plan and not args.no_config
    if check:
        api = Tailscale()
        original = {row['name']: row['config']['volatile.uuid'] for row in hub.selected_workers(args.worker)}

    command = '~/.local/bin/update-workers.sh ' + shlex.join(options)
    subprocess.run([*hub.ssh, command], stdin=subprocess.DEVNULL, check=True)

    if check:
        rows = hub.selected_workers(args.worker)
        require(original == {row['name']: row['config']['volatile.uuid'] for row in rows},
                'worker selection or incus UUID changed during update; check the hub before retrying')
        for row in rows:
            verify_connectivity_after_update(hub, api, row)


def main():
    parser = argparse.ArgumentParser(allow_abbrev=False)
    commands = parser.add_subparsers(dest='action', required=True)
    commands.add_parser('check-config')
    for action in ('verify', 'inspect', 'remove', 'update'):
        cmd = commands.add_parser(action, allow_abbrev=False)
        cmd.add_argument('--host', default=os.getenv('HUB_HOST'))
        cmd.add_argument('--ssh-config', default=os.getenv('SSH_CONFIG'))
        if action != 'update':
            cmd.add_argument('name')
    commands.choices['verify'].add_argument('--dns')
    commands.choices['remove'].add_argument('--node', required=True)
    commands.choices['remove'].add_argument('--confirm', required=True)
    cmd = commands.choices['update']
    for key in ('worker', 'repo', 'ref'):
        cmd.add_argument('--' + key)
    for flag in ('no-profiles', 'no-config', 'skip-self-update', 'print-plan'):
        cmd.add_argument('--' + flag, action='store_true')

    args = parser.parse_args()
    if args.action == 'check-config':
        Tailscale()
        sys.exit(0)

    hub = Hub(args.host, args.ssh_config)
    if args.action == 'update':
        update(hub, args)
    else:
        require(re.fullmatch(WORKER, args.name), 'invalid worker name')
        api = Tailscale()
        if args.action == 'remove':
            require(args.confirm == args.name, 'expected explicit confirmation of the deleted worker')
            require(not any(row['name'] == args.name for row in hub.list_instances()), 'container still present; check incus')
            api.device(args.name, args.node)
            api.request('DELETE', f'/device/{args.node}')
            print(f'Removed tailscale device {args.node} for {args.name}')
        elif args.action == 'inspect':
            uuid, node, dns = hub.identify(api, hub.worker(args.name), deleting=True)
            print(uuid, node, dns)
        else:
            hub.identify(api, hub.worker(args.name), expected_dns=args.dns)


if __name__ == '__main__':
    try:
        main()
    except (OSError, ValueError, TypeError, KeyError, AttributeError, http.client.HTTPException, subprocess.SubprocessError) as error:
        sys.exit(f'worker device operation failed ({type(error).__name__}); check SSH, incus, tailscale and T3')
