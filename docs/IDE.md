# IDE

Editor features for reviewing code and working across Git worktrees.

## Investigations

### Worktrees

✅ supported · ✔️ partial or requires setup · ❌ not supported as described · — not verified

| Feature | VS&nbsp;Code +<br>[Worktree Switcher](https://marketplace.visualstudio.com/items?itemName=SumontaSahaMridul.worktree-switcher)<br>(SumontaSahaMridul) | VSCodium +<br>[Worktree Switcher](https://open-vsx.org/extension/el3ssar/worktree-switcher)<br>(el3ssar) | VSCodium +<br>[Easy Worktree Switcher](https://open-vsx.org/extension/rakshit087/easy-worktree-switcher) | VSCodium +<br>[Git Worktree Manager](https://open-vsx.org/extension/jackiotyu/git-worktree-manager) | [Zed](https://zed.dev/docs/git#git-worktrees)<br>(built-in) |
| --- | --- | --- | --- | --- | --- |
| **Switch&nbsp;worktrees** | | | | | |
| `Ctrl+R` style picker | ✅ | ✅ | ✅ | ✅ | ✅ |
| Fast switch<sup>[1]</sup> | ❌ reloads | ❌ adds folders | ❌ new window | ❌ reloads | ✅ |
| Show changed files in the picker | ✔️ count only | — | ❌ | ❌ | — |
| **Worktree&nbsp;creation** | | | | | |
| Create worktree + branch<sup>[2]</sup> | ✅ | ✅ | ❌ detached HEAD | ✅ | ❌ detached HEAD |
| Auto switch to worktree | ✔️ prompt option | — | ❌ new window | ❌ switch separately | — |
| Auto hyphened branch name | ❌ | — | ❌ folder name only | ✅ | ❌ branch created separately |
| **Worktree&nbsp;name** | | | | | |
| Rename worktree | ❌ | — | ✅<sup>[3]</sup> | ✅ **Move Worktree**<sup>[3]</sup> | — |
| Display name<sup>[4]</sup> | ❌ | — | ❌ | ✔️ label template, not per-worktree aliases | — |
| **Worktree&nbsp;deletion** | | | | | |
| Delete branch with worktree | ❌ | — | ❌ |  ✔️<sup>[5]</sup> | ❌ separate action |


[1] Fast switch replaces the open folder in the current window without reloading it.<br/>
[2] SumontaSahaMridul prefills the folder name from the branch; el3ssar derives it automatically. Git Worktree Manager prefills it from the branch when `worktreeSubdirectoryTemplate` is set to `$REF_NAME`. Easy Worktree Switcher and Zed create the folder first; create the branch separately.<br/>
[3] Renames the checkout folder without changing its branch.<br/>
[4] Changes the label shown in the IDE without renaming the folder or branch.<br/>
[5] Git Worktree Manager has a branch-deletion prompt setting, but a [bug in v3.34.2](https://github.com/jackiotyu/git-worktree-manager/blob/v3.34.2/src/core/command/removeWorktreeCmd.ts#L67-L87) skips the prompt: the branch name is looked up after the worktree folder has been removed.
