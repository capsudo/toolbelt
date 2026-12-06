from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from threading import Thread
import unittest


HERE = Path(__file__).resolve().parent
LAUNCHER = HERE.parent / 't3-pi-ai-memory-marker-creator.py'
TOKEN_LOADER = HERE.parent / 'load-ai-memory-token.sh'
TOKEN = 'fixture-token-not-for-logs'
MEMORY_TOKEN = 'fixture-ai-memory-credential'
MARKER_NAME = '.ai-memory.toml'
MARKER = 'workspace = "default"\nproject = "Exact.T3-title_9"\n'
CUSTOM = 'workspace = "custom"\nproject = "custom-project"\n'
ARGS = ['--mode', 'rpc', '', 'space and \'quotes\'', '--no-session']
RPC = '{"type":"get_state","id":"fixture"}\n'


class McpHandler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_POST(self):
        request = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        fixture = self.server.fixture
        fixture.requests.append((request, self.headers.get('Authorization')))
        method = request['method']
        if fixture.reject_mcp:
            self.send_response(401)
            self.end_headers()
            self.wfile.write(TOKEN.encode())
            return
        elif method == 'notifications/initialized':
            self.send_response(202)
            self.end_headers()
            return
        elif method == 'initialize':
            result = {
                'protocolVersion': request['params']['protocolVersion'],
                'capabilities': {'tools': {}},
                'serverInfo': {'name': 't3-fixture', 'version': '1'},
            }
        elif method == 'tools/list':
            result = {'tools': [
                {'name': name, 'inputSchema': {'type': 'object'}, 'outputSchema': {'type': 'object'}}
                for name in ('t3_thread_list', 't3_project_list')
            ]}
        else:
            params = request['params']
            if params['name'] == 't3_thread_list':
                data = fixture.caller
            elif params['arguments'].get('cursor') == 100:
                if fixture.concurrent_marker is not None:
                    fixture.concurrent_marker.write_text(CUSTOM)
                data = {'projects': [{'id': 'caller-project', 'title': fixture.title}], 'nextCursor': None}
            else:
                data = {'projects': [{'id': 'not-caller', 'title': 'Wrong'}], 'nextCursor': 100}
            result = {'content': [], 'isError': False, 'structuredContent': data}

        body = json.dumps({'jsonrpc': '2.0', 'id': request['id'], 'result': result}).encode()
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)


class LauncherTest(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        root = Path(temporary.name)
        self.home = root / 'home'
        self.cwd = self.home / 'different-folder' / 'nested'
        self.cwd.mkdir(parents=True)
        self.marker = self.cwd / MARKER_NAME
        token_path = os.getenv('T3_PI_AI_MEMORY_TEST_TOKEN_FILE') if os.getenv('T3_PI_AI_MEMORY_TEST_BIN') else None
        self.token_file = Path(token_path) if token_path else root / 'credential directory' / 'client-token'
        self.token_file.parent.mkdir(parents=True, exist_ok=True)
        with self.token_file.open('x') as token_file:
            self.addCleanup(self.token_file.unlink, missing_ok=True)
            token_file.write(MEMORY_TOKEN + '\n')
        self.fake_pi = root / "pi target's executable"
        self.fake_pi.write_text(f'#!{sys.executable}\n' + (HERE / 'fake-pi.py').read_text())
        self.fake_pi.chmod(0o700)
        self.requests = []
        self.caller = {'currentThreadId': 'caller-thread', 'projectId': 'caller-project'}
        self.title = 'Exact.T3-title_9'
        self.reject_mcp = False
        self.concurrent_marker = None
        self.env = {
            **os.environ,
            'HOME': str(self.home),
            'PI_CODING_AGENT_DIR': str(root / 'pi-agent'),
            'T3_MCP_BEARER_TOKEN': TOKEN,
            'PI_LAUNCHER_FIXTURE': 'forwarded',
            'AI_MEMORY_CAPTURE_OWNER': 'pi',
            'AI_MEMORY_AUTO_HANDOFF': '1',
        }
        self.env.pop('AI_MEMORY_AUTH_TOKEN', None)
        self.env.pop('TOOLBELT_AI_MEMORY_DISABLED', None)
        self.env.pop('PYTHONNOUSERSITE', None)
        self.env.pop('NIX_PYTHONPREFIX', None)
        server = ThreadingHTTPServer(('127.0.0.1', 0), McpHandler)
        server.fixture = self
        self.env['T3_MCP_URL'] = f'http://127.0.0.1:{server.server_port}/mcp'
        thread = Thread(target=server.serve_forever, kwargs={'poll_interval': 0.02}, daemon=True)
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)

    def launch(self, *, direct=False):
        binary = os.getenv('T3_PI_AI_MEMORY_TEST_BIN')
        if direct:
            command = [os.getenv('T3_PI_AI_MEMORY_TEST_DIRECT_PI', str(self.fake_pi))]
        elif binary:
            command = [binary]
        else:
            command = ['/bin/sh', str(TOKEN_LOADER), str(self.token_file), sys.executable, str(LAUNCHER), str(self.fake_pi)]
        with subprocess.Popen(
            [*command, *ARGS], cwd=self.cwd, env=self.env,
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
        ) as process:
            try:
                stdout, stderr = process.communicate(RPC, timeout=10)
            except subprocess.TimeoutExpired:
                process.kill()
                process.communicate()
                raise
        self.assertEqual(process.returncode, 0, stderr)
        self.assertNotIn(TOKEN, stderr + stdout)
        self.assertNotIn(MEMORY_TOKEN, stderr + stdout)
        lines = stdout.splitlines()
        self.assertEqual(len(lines), 1, stdout)
        reply = json.loads(lines[0])
        self.assertEqual(reply['args'], ARGS)
        self.assertEqual(reply['rpc'], RPC)
        self.assertEqual(reply['pid'], process.pid)
        self.assertEqual(reply['fixture_environment'], 'forwarded')
        if binary:
            self.assertIsNone(reply['python_no_user_site'])
            self.assertIsNone(reply['nix_python_prefix'])
        return reply, stderr

    def assert_disabled(self, *, failed=False):
        reply, stderr = self.launch()
        self.assertEqual(reply['capture_owner'], 't3-pi-ai-memory')
        self.assertEqual(reply['auto_handoff'], '0')
        self.assertFalse(self.marker.exists())
        if failed:
            self.assertIn('marker setup failed', stderr)
        else:
            self.assertEqual(stderr, '')

    def test_loads_configured_client_token_file(self):
        reply, _ = self.launch()
        self.assertEqual(reply['auth_token_hash'], hashlib.sha256(MEMORY_TOKEN.encode()).hexdigest())
        self.assertIsNone(reply['ai_memory_disabled'])

    def test_inherited_token_does_not_require_token_file(self):
        self.token_file.unlink()
        self.env['AI_MEMORY_AUTH_TOKEN'] = 'inherited-credential'
        reply, stderr = self.launch()
        self.assertEqual(reply['auth_token_hash'], hashlib.sha256(b'inherited-credential').hexdigest())
        self.assertIsNone(reply['ai_memory_disabled'])
        self.assertEqual(stderr, '')

    def assert_launch_without_ai_memory(self, reason):
        reply, stderr = self.launch()
        self.assertIn(reason, stderr)
        self.assertIn('ai-memory could not be loaded', stderr)
        self.assertEqual(reply['ai_memory_disabled'], '1')
        self.assertIsNone(reply['auth_token_hash'])
        self.assertEqual(reply['capture_owner'], 't3-pi-ai-memory')
        self.assertEqual(reply['auto_handoff'], '0')
        self.assertFalse(self.marker.exists())
        self.assertEqual(self.requests, [])

    def test_missing_token_file_warns_and_starts_pi_without_ai_memory(self):
        self.token_file.unlink()
        self.assert_launch_without_ai_memory('cannot read ai-memory token file')

    def test_empty_token_file_warns_and_starts_pi_without_ai_memory(self):
        self.env['AI_MEMORY_AUTH_TOKEN'] = ''
        self.token_file.write_text('\n')
        self.assert_launch_without_ai_memory('empty ai-memory token file')

    @unittest.skipIf(os.geteuid() == 0, 'filesystem permission fixture requires an unprivileged user')
    def test_unreadable_token_file_warns_and_starts_pi_without_ai_memory(self):
        self.token_file.chmod(0)
        self.assert_launch_without_ai_memory('cannot read ai-memory token file')

    def test_exact_t3_title_before_exec(self):
        reply, stderr = self.launch()
        self.assertEqual(stderr, '')
        self.assertEqual(reply['marker'], MARKER)
        self.assertEqual(reply['capture_owner'], 'pi')
        self.assertEqual(reply['auto_handoff'], '1')
        self.assertEqual(self.marker.read_text(), MARKER)
        self.assertTrue(all(auth == f'Bearer {TOKEN}' for _, auth in self.requests))
        calls = [request['params'] for request, _ in self.requests if request['method'] == 'tools/call']
        self.assertEqual(calls, [
            {'name': 't3_thread_list', 'arguments': {'limit': 1}},
            {'name': 't3_project_list', 'arguments': {'limit': 100}},
            {'name': 't3_project_list', 'arguments': {'limit': 100, 'cursor': 100}},
        ])

    def test_direct_pi_ignores_t3_launcher_settings(self):
        reply, stderr = self.launch(direct=True)
        self.assertEqual(stderr, '')
        self.assertEqual(reply['capture_owner'], 'pi')
        self.assertEqual(reply['auto_handoff'], '1')
        self.assertIsNone(reply['auth_token_hash'])
        self.assertIsNone(reply['marker'])
        self.assertFalse(self.marker.exists())
        self.assertEqual(self.requests, [])

    def test_existing_custom_marker(self):
        self.marker.write_text(CUSTOM)
        self.title = 'ignored'
        reply, _ = self.launch()
        self.assertEqual(reply['marker'], CUSTOM)
        self.assertEqual(self.marker.read_text(), CUSTOM)
        self.assertEqual(reply['capture_owner'], 'pi')
        self.assertFalse(any('t3_project_list' in str(request) for request, _ in self.requests))

    def test_home_and_ancestor_markers(self):
        for directory in (self.cwd.parent, self.home):
            with self.subTest(directory=directory):
                marker = directory / MARKER_NAME
                marker.write_text(CUSTOM)
                reply, _ = self.launch()
                self.assertEqual(reply['capture_owner'], 'pi')
                self.assertFalse(self.marker.exists())
                self.assertEqual(marker.read_text(), CUSTOM)
                marker.unlink()

    def test_symlinked_home_still_bounds_marker_search(self):
        home_link = self.home.parent / 'home-link'
        home_link.symlink_to(self.home, target_is_directory=True)
        self.env['HOME'] = str(home_link)
        (self.home / MARKER_NAME).write_text(CUSTOM)
        reply, _ = self.launch()
        self.assertEqual(reply['capture_owner'], 'pi')
        self.assertFalse(self.marker.exists())

    def test_outside_home_ignores_ancestor(self):
        self.env['HOME'] = str(self.cwd.parent.parent.parent / 'elsewhere')
        ancestor = self.cwd.parent / MARKER_NAME
        ancestor.write_text(CUSTOM)
        reply, _ = self.launch()
        self.assertEqual(reply['marker'], MARKER)
        self.assertEqual(ancestor.read_text(), CUSTOM)

    def test_marker_above_home_is_ignored(self):
        ancestor = self.home.parent / MARKER_NAME
        ancestor.write_text(CUSTOM)
        reply, _ = self.launch()
        self.assertEqual(reply['marker'], MARKER)
        self.assertEqual(ancestor.read_text(), CUSTOM)

    def test_concurrent_marker_is_not_replaced(self):
        self.concurrent_marker = self.marker
        reply, _ = self.launch()
        self.assertEqual(reply['marker'], CUSTOM)
        self.assertEqual(list(self.cwd.iterdir()), [self.marker])

    def test_no_project_does_not_create_marker(self):
        self.caller['projectId'] = None
        self.assert_disabled()
        self.assertFalse(any('t3_project_list' in str(request) for request, _ in self.requests))

    def test_unscoped_call_cannot_use_project_id_from_mcp(self):
        self.caller['currentThreadId'] = None
        self.assert_disabled(failed=True)

    def test_missing_credentials(self):
        del self.env['T3_MCP_BEARER_TOKEN']
        self.assert_disabled()
        self.assertEqual(self.requests, [])

    def test_unsupported_title_is_not_rewritten(self):
        self.title = 'Unsupported Title'
        self.assert_disabled(failed=True)

    def test_mcp_failure(self):
        self.reject_mcp = True
        self.assert_disabled(failed=True)

    @unittest.skipIf(os.geteuid() == 0, 'filesystem permission fixture requires an unprivileged user')
    def test_marker_write_failure(self):
        self.cwd.chmod(0o500)
        self.addCleanup(self.cwd.chmod, 0o700)
        self.assert_disabled(failed=True)
        self.assertEqual(list(self.cwd.iterdir()), [])


if __name__ == '__main__':
    unittest.main()
