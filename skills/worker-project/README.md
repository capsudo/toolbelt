# worker-project skill

The [worker-project skill](SKILL.md) tell the agent to use a codespace for source code and commands.<br/>
It provides scripts to prepare it and set up pCloud sync for `codesync/`.<br/>
After setup the agent connects to codespace and runs source file operations / shell commands on it.<sup>[1]</sup>

## Setup

When using this skill the agent runs:

1. [`project.mjs`](scripts/project.mjs) selects or creates the codespace and then:

	1.1. saves the project mapping (worker-project.json) in project dir (at `/data/home/code/PROJECT/.pi/worker-project.json`). It defines the codespace id and the folder to use inside it (/workspaces/PROJECT)<sup>[2]</sup>. 

	1.2. run [`prepare-codespace.py`](scripts/prepare-codespace.py) which checks the repo origin and prepares the gitignored `codesync/` directory and sync worker inside the Codespace.

2. [`enable-sync.mjs`](scripts/enable-sync.mjs). which sets up rclone with a private config and verifies transfers in both directions.

## Connection

After  setup the agent connects to a codespace using github CLI `gh codespace ssh` to read and edit source files and run shell commands in the selected codespace.

[1] agent itself runs on the host. The commands it sends are executed in the codespace.<br/>
[2] it is read by [codespace-bridge.ts extension](../../pi/extensions/codespace-bridge.ts).