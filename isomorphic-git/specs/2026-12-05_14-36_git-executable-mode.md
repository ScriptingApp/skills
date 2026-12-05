# Git checkout: allow executable (100755) files

2026-12-05 — clone / pull / branch-checkout / stash-save preflight.

## Problem

`git clone` of repositories that contain executable files (Git mode `100755`,
e.g. committed `*.sh` scripts) failed with:

```
REMOTE_TREE_UNSUPPORTED / Remote checkout only regular100644 files
```

The same `100644`-only guard also rejected `pull` and full branch `checkout`
for such repositories.

## Change

- `scripts/remote-safety.ts` `guardRemoteTree`: accept blob entries with mode
  `100644` (regular) and `100755` (executable). Symlinks (`120000`) and
  submodules (`160000` / `commit` type) still refuse.
- `scripts/worktree-mutation.ts` `scanner().entry`: accept `100644` and
  `100755`. Symlinks and submodules still refuse.

The vendored isomorphic-git writes executable files via
`fs.write(path, data, { mode: 0o777 })`, which the fs adapter treats as a
plain write (the exec bit is not meaningful on iOS); no `fs.chmod` is
required.

## Why safe

Executable files are ordinary blobs that differ only by a mode bit. The
change does not relax symlink or submodule handling, path-traversal checks,
or size budgets.

## Verification

- TypeScript diagnostics: 0.
- Live clone of `thomfang/scripting-common-api` (contains 100755 `*.sh`
  deploy scripts) succeeded into the workspace; `scripts/*.sh` and
  `deploy/*.sh` were checked out.

## Tests updated

- `scripts/__tests__/test-remote-acceptance.ts`: executable clone now expects
  success; added a symlink (`120000`) case that still expects
  `REMOTE_TREE_UNSUPPORTED`.
- `scripts/__tests__/test-worktree-phase2.ts`: branch checkout of an
  executable target now expects success.

## Not changed

Single-file `restore`/`checkout <filepath>` (`restoreWorktreeFile`), stash
apply/pop (`guardStashApply`), and `revert` remain `100644`-only.
