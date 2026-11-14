# Hostim

## Storage checks

- One private app was tested in `eu-center` with a 5 GB volume at `/data`.
- `virtiofs` was reported. SQLite WAL, concurrent writes, fsync and restart recovery were tested directly rather than inferred from the filesystem name.
- These checks do not establish durability after physical-host power loss.

Run local fixtures with `node --test hostvim/tests/*.test.mjs`.
Run `storage-probe.mjs` and `sqlite-wal-tests.mjs` only inside the disposable trial container.

## Restart precautions

- Old and new containers were observed running together after both app updates and the restart API.
- Check for active Pi work before maintenance. Stop the old application before starting a replacement on the retained volume.
- `flock --no-fork` retains the volume lock in the supervisor process. Normal SIGTERM shutdown was verified.
- Deleting the app once ended with exit 137 and no shutdown marker. Do not treat deletion as graceful shutdown.
- Set `CLOUD_AGENT_PREFLIGHT=/opt/cloud-agent/hostvim/check-volume.sh` to reject a volume with an unfinished diagnostic instance.
