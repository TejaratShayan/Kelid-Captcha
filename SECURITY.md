# Security Policy

## Supported versions

Security fixes are applied to the latest minor release on the `main` branch.

| Version | Supported |
| ------- | --------- |
| `0.1.x` | Yes       |

## Reporting a vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Instead, report them privately using [GitHub Security Advisories](https://github.com/TejaratShayan/Kelid-Captcha/security/advisories/new).

Please include:

- A clear description of the vulnerability and its impact.
- Minimal reproduction steps or a proof of concept.
- The affected package (`@tejaratshayan/kelid` or `@tejaratshayan/kelid-web`), version, and environment.

You can expect an acknowledgement within 72 hours and a coordinated disclosure timeline once a fix is ready.

## Security model notes

Before reporting a puzzle-solving bypass, please review the [Security model and limitations](README.md#security-model-and-limitations) section of the README:

- Automated vision models or human captcha farms solving individual puzzles are out of scope as standalone vulnerabilities; Kelid mitigates them through the combination of puzzles, proof of work, motion checks, rate limiting, and adaptive risk scoring.
- Vulnerabilities in single-use atomicity (`GETDEL`), challenge binding (`action` / `bindTo`), HMAC/MAC verification, clearance minting (`KelidProof`), rate-limit bypasses, or XSS/injection in `@tejaratshayan/kelid-web` are **in scope** and treated as high priority.
