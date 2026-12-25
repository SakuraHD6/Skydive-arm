#!/usr/bin/env python3
"""Prepare a fast-forward gh-pages commit locally. Never check out a branch or push."""
import os
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

from build_pages import ROOT, collect

BRANCH = 'refs/heads/gh-pages'


def git(*args, data=None, env=None):
    return subprocess.check_output(['git', *args], cwd=ROOT, input=data, env=env)


def rev(ref):
    return git('rev-parse', '--verify', ref).decode().strip()


def main():
    if b'branch refs/heads/gh-pages' in git('worktree', 'list', '--porcelain').splitlines():
        raise SystemExit('Switch the gh-pages worktree to main first.')
    if git('status', '--porcelain', '--untracked-files=no'):
        raise SystemExit('Commit source changes first.')
    source = rev('HEAD')
    parent = rev(BRANCH)
    files = collect()
    # Reuse committed blobs, including their exact line endings. No untracked
    # or ignored working-tree file can enter the distribution.
    entries = []
    for record in git('ls-tree', '-rz', source).split(b'\0'):
        if not record:
            continue
        meta, name = record.split(b'\t', 1)
        path = name.decode('utf-8')
        if path in files:
            if not meta.startswith(b'100644 blob '):
                raise SystemExit(f'Expected a regular file: {path}')
            entries.append(record)
            del files[path]
    if set(files) != {'.nojekyll'}:
        raise SystemExit(f'Uncommitted publication files: {sorted(files)}')
    empty = git('hash-object', '-w', '--stdin', data=b'').strip()
    entries.append(b'100644 blob ' + empty + b'\t.nojekyll')
    with TemporaryDirectory() as temp:
        env = dict(os.environ, GIT_INDEX_FILE=str(Path(temp) / 'index'))
        git('update-index', '-z', '--index-info', data=b'\0'.join(entries) + b'\0', env=env)
        tree = git('write-tree', env=env).decode().strip()
    if tree == rev(parent + '^{tree}'):
        print('gh-pages already matches', source)
        return
    message = f'Publish static simulations from {source}'
    commit = git('commit-tree', tree, '-p', parent, '-m', message).decode().strip()
    git('update-ref', '-m', message, BRANCH, commit, parent)
    print(f'Local gh-pages: {parent[:12]} -> {commit[:12]} ({len(entries)} files)')


if __name__ == '__main__':
    main()
