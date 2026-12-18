# Vendored packages

`vulh-dsys-0.6.0.tgz` is `@vulh/dsys` 0.6.0, built with `npm run build && npm pack` from
[kOpHAIvU/dsys](https://github.com/kOpHAIvU/dsys) at `main` commit `ce08a5e`. The package is not on npm yet, and the
repo does not commit `dist/`, so it cannot be installed from GitHub either.

When `@vulh/dsys` is published, replace the `file:` dependency in `apps/site/package.json` with the version range and
delete this folder.

To refresh it:

```bash
git clone https://github.com/kOpHAIvU/dsys && cd dsys
npm ci && npm run build && npm pack
cp vulh-dsys-*.tgz <skill-lab>/vendor/
```
