# Contributing to Kelid

Thanks for considering contributing to Kelid!

## Repository layout

```text
packages/kelid     Server library (Node 20+, ESM, zero runtime dependencies)
packages/web       <kelid-captcha> custom element & headless client
examples/express   Express integration example
examples/vanilla   Framework-free node:http example
demo/              Interactive GitHub Pages playground
```

## Development setup

Requires **Node.js >= 20**.

```sh
npm install
npm run build      # builds @tejaratshayan/kelid and @tejaratshayan/kelid-web
npm test           # runs vitest suite (set REDIS_URL to also test a real Redis server)
npm run typecheck  # TypeScript check for both packages
npm run lint       # ESLint + Prettier check
npm run format     # auto-format with Prettier
npm run bench      # benchmark puzzle generation speed
```

## Guidelines

- **Zero runtime dependencies on `@tejaratshayan/kelid`**: keep the server package dependency-free.
- **Tests**: include unit/regression tests for every bug fix or new feature.
  - Custom store adapters must pass the contract suite in `packages/kelid/test/store.contract.ts`.
  - Web component changes should be covered in `packages/web/test/`.
- **Accessibility & RTL**: every puzzle interaction must work with pointer, touch, and keyboard, and stay readable in both English (`en`) and Persian (`fa`, RTL).
- **Formatting**: run `npm run lint` and `npm run typecheck` before opening a pull request.

## Pull requests

1. Fork the repository and create a branch from `main`.
2. Make your changes with clear, focused commits.
3. Run `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build`.
4. Open a pull request describing the motivation and verification steps.

## Releasing to npm

Releases are staged on npm from GitHub by [`.github/workflows/publish.yml`](.github/workflows/publish.yml),
with npm provenance, never from a local machine.

1. Set the same new `version` in `packages/kelid/package.json` and `packages/web/package.json`, move
   the `Unreleased` entries in `CHANGELOG.md` under that version, update the pinned CDN version in
   the READMEs, and merge to `main`.
2. Create a GitHub Release from `main` with the tag `v<version>` (for example `v0.2.0`). Publishing
   the release starts the workflow: it checks the tag against both versions, runs typecheck, lint
   and tests, then stages both packages on npm.
3. Approve the staged versions: on npmjs.com open **Staged Packages**, review each version and
   click **Approve** (2FA required). Only then can they be installed.
4. To check a release without publishing, run the workflow by hand (Actions → Publish to npm → Run
   workflow) with `dry-run` checked.
