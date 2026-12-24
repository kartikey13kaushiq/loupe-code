# Security

## Reporting a problem

Please do not open a public issue. Use **[Report a vulnerability](https://github.com/kartikey13kaushiq/loupe-code/security/advisories/new)** instead: only the maintainer can read it. Say which version you have, what happens, and how to make it happen.

Fixes go into the newest version. Older versions are not patched.

## What counts

- Loupe reading a file outside the folder that is open.
- A web page or another program reaching Loupe's local app without its key.
- A key or password from your code, or an AI key you saved, going somewhere it should not.
- Code that Loupe explains being run, or running a command through Loupe.

A wrong explanation is not a security problem. [Report it here](https://github.com/kartikey13kaushiq/loupe-code/issues/new/choose).

## Checking a download

Each release from 1.8.0 on is built by GitHub, not on someone's computer, and signed. With the [GitHub CLI](https://cli.github.com):

```
gh attestation verify loupe.vsix --repo kartikey13kaushiq/loupe-code
```

`SHA256SUMS.txt` has the checksums, and `loupe.spdx.json` lists every package used to build it.

## What runs on every change

Tests on Windows, macOS and Linux; CodeQL; a check of the dependencies for known holes; a check of the workflow files; and OpenSSF Scorecard. Dependabot proposes updates every week.
