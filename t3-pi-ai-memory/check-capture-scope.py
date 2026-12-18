import asyncio
import logging
import os
from pathlib import Path
import re
import sys
import tomllib


# call a T3 MCP tool and return its structured result, not the text shown to the model
async def tool_result(session, name, **arguments):
    result = await session.call_tool(name, arguments)
    if result.isError or result.structuredContent is None:
        raise ValueError(f"missing T3 result for {name}")
    else:
        return result.structuredContent


async def thread_has_project(url, token):
    from httpx import AsyncClient
    from mcp import ClientSession
    from mcp.client.streamable_http import streamable_http_client

    # connect to T3 over MCP with a five-second limit on the lookup
    authorization = token if token.startswith("Bearer ") else f"Bearer {token}"
    async with (
        asyncio.timeout(5),
        AsyncClient(headers={"Authorization": authorization}, trust_env=False) as http,
        streamable_http_client(url, http_client=http) as (read, write, _),
        ClientSession(read, write) as session,
    ):
        await session.initialize()
        # require a project even if the T3 scratch directory happens to contain a marker
        caller = await tool_result(session, "t3_thread_list", limit=1)
        project_id = caller["projectId"]
        thread_id = caller.get("currentThreadId")
        if not isinstance(thread_id, str) or not thread_id:
            raise ValueError("missing T3 caller thread")
        elif project_id is None:
            return False
        elif not isinstance(project_id, str) or not project_id:
            raise ValueError("invalid T3 project ID")
        else:
            return True


# ai-memory reads literal, double-quoted names; don't let an unsupported value fall back to git
def has_literal_project(marker):
    body = marker.read_text(encoding="utf-8")
    project = tomllib.loads(body).get("project")
    match = re.search(r'^\s*project\s*=\s*"([A-Za-z0-9][A-Za-z0-9._-]{0,127})"', body, re.MULTILINE)
    if not match or match[1] != project:
        raise ValueError("invalid ai-memory project")
    return True


# check the nearest marker within the same search boundary as the pi extension
def has_project_marker():
    cwd, home = Path.cwd(), Path.home().resolve()
    directories = (cwd, *cwd.parents)
    if cwd.is_relative_to(home):
        boundary = home
    else:
        boundary = next((path for path in directories if (path / ".git").exists()), cwd)

    for directory in directories:
        marker = directory / ".ai-memory.toml"
        if os.path.lexists(marker):
            return marker.is_file() and has_literal_project(marker)
        elif directory == boundary:
            break
    return False


def main(pi_launcher, *args):
    project_session = False
    # skip the lookup after a token-loading failure
    if (
        os.getenv("TOOLBELT_AI_MEMORY_DISABLED") != "1"
        and (url := os.getenv("T3_MCP_URL"))
        and (token := os.getenv("T3_MCP_BEARER_TOKEN"))
    ):
        try:
            # report failed checks without printing MCP responses or credentials
            logging.disable(logging.CRITICAL)
            project_session = asyncio.run(thread_has_project(url, token)) and has_project_marker()
        except Exception:
            print("t3-pi-ai-memory: scope check failed; starting pi without automatic memory capture", file=sys.stderr)
    # require both a T3 project and an existing ai-memory scope for automatic capture and handoff
    if not project_session:
        os.environ["AI_MEMORY_CAPTURE_OWNER"] = "t3-pi-ai-memory"
        os.environ["AI_MEMORY_AUTO_HANDOFF"] = "0"
    # start pi (with its original arguments) using current process; this keeps the T3 connection open
    os.execv(pi_launcher, [pi_launcher, *args])


if __name__ == "__main__":
    main(*sys.argv[1:])
