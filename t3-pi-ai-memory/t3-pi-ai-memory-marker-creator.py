import asyncio
from contextlib import suppress
import logging
import os
from pathlib import Path
import re
import sys
from tempfile import NamedTemporaryFile


# call a T3 MCP tool and return its structured result, not the text shown to the model
async def tool_result(session, name, **arguments):
    result = await session.call_tool(name, arguments)
    if result.isError or result.structuredContent is None:
        raise ValueError(f"missing T3 result for {name}")
    else:
        return result.structuredContent


async def prepare_project_marker(url, token):
    from httpx import AsyncClient
    from mcp import ClientSession
    from mcp.client.streamable_http import streamable_http_client

    # 2. connect to T3 over MCP with a five-second limit on the lookup
    authorization = token if token.startswith("Bearer ") else f"Bearer {token}"
    async with (
        asyncio.timeout(5),
        AsyncClient(headers={"Authorization": authorization}, trust_env=False) as http,
        streamable_http_client(url, http_client=http) as (read, write, _),
        ClientSession(read, write) as session,
    ):
        await session.initialize()
        # 3. ask which project owns this thread; stop marker setup for "No project"
        caller = await tool_result(session, "t3_thread_list", limit=1)
        project_id = caller["projectId"]
        thread_id = caller.get("currentThreadId")
        if not isinstance(thread_id, str) or not thread_id:
            raise ValueError("missing T3 caller thread")
        elif project_id is None:
            return False
        elif not isinstance(project_id, str) or not project_id:
            raise ValueError("invalid T3 project ID")

        # 4. check existing marker, starting from current dir but also look-up in the hierarchy, until one found (or ~ dir reached).
        # Note: this avoids creating a marker when starting from a subfolder ex `~/code/vps-setup/scripts` → `~/code/vps-setup`.
        cwd, home = Path.cwd(), Path.home().resolve()
        marker = cwd / ".ai-memory.toml"
        for directory in (cwd, *cwd.parents):
            # existing marker found, stop here, no need to create one
            if os.path.lexists(directory / marker.name):
                return True
            # don't look up if current dir is not inside ~
            elif home not in directory.parents:
                break

        # 5. search the T3 project list by ID to get the display name, not the folder name
        arguments = {"limit": 100}
        while True:
            page = await tool_result(session, "t3_project_list", **arguments)
            project = next((p for p in page["projects"] if p["id"] == project_id), None)
            if project is not None:
                break
            if page["nextCursor"] is None:
                raise ValueError("T3 project not found")
            arguments["cursor"] = page["nextCursor"]

    # 6. write the new marker in the starting folder before Pi can read it
    title = project["title"]
    # use a literal name that the installed ai-memory marker reader accepts
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,127}", title):
        raise ValueError("unsupported ai-memory project name")
    with NamedTemporaryFile(mode="w", encoding="utf-8", dir=cwd) as file:
        file.write(f'workspace = "default"\nproject = "{title}"\n')
        file.flush()
        # publish the complete marker without replacing a concurrent writer's file
        with suppress(FileExistsError):
            os.link(file.name, marker)
    return True


def main(pi_launcher, *args):
    # 1. run marker setup (steps 2–6) only when T3 supplies an MCP URL and token
    project_session = False
    # skip marker setup after a token-loading failure (indicated by TOOLBELT_AI_MEMORY_DISABLED flag)
    if (
        os.getenv("TOOLBELT_AI_MEMORY_DISABLED") != "1"
        and (url := os.getenv("T3_MCP_URL"))
        and (token := os.getenv("T3_MCP_BEARER_TOKEN"))
    ):
        try:
            # report failed preparation without printing MCP responses or credentials
            logging.disable(logging.CRITICAL)
            project_session = asyncio.run(prepare_project_marker(url, token))
        except Exception:
            print("t3-pi-ai-memory: marker setup failed; starting pi without automatic memory capture", file=sys.stderr)
    # 7. skip ai-memory automatic capture and handoff if no project was confirmed or marker setup failed
    if not project_session:
        os.environ["AI_MEMORY_CAPTURE_OWNER"] = "t3-pi-ai-memory"
        os.environ["AI_MEMORY_AUTO_HANDOFF"] = "0"
    # 8. start pi (with its original arguments) using current process; this keeps the T3 connection open
    os.execv(pi_launcher, [pi_launcher, *args])


if __name__ == "__main__":
    main(*sys.argv[1:])
