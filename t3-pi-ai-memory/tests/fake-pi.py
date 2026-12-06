import hashlib
import json
import os
from pathlib import Path
import sys

marker = Path('.ai-memory.toml')
auth_token = os.getenv('AI_MEMORY_AUTH_TOKEN')
print(json.dumps({
    'args': sys.argv[1:],
    'pid': os.getpid(),
    'capture_owner': os.getenv('AI_MEMORY_CAPTURE_OWNER'),
    'auto_handoff': os.getenv('AI_MEMORY_AUTO_HANDOFF'),
    'ai_memory_disabled': os.getenv('TOOLBELT_AI_MEMORY_DISABLED'),
    'fixture_environment': os.getenv('PI_LAUNCHER_FIXTURE'),
    'python_no_user_site': os.getenv('PYTHONNOUSERSITE'),
    'nix_python_prefix': os.getenv('NIX_PYTHONPREFIX'),
    'marker': marker.read_text() if marker.is_file() else None,
    'auth_token_hash': hashlib.sha256(auth_token.encode()).hexdigest() if auth_token else None,
    'rpc': sys.stdin.read(),
}))
