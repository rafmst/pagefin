# Pagefin agent instructions

## Versioning

- For every user request that changes the repository, review the impact and bump the app version once before handing off the work. Read-only requests do not require a bump.
- Use a patch bump for backward-compatible bug fixes, visual adjustments, maintenance, and documentation. Use a minor bump for backward-compatible features or substantial new functionality. Use a major bump for incompatible changes to supported behavior, data, or interfaces. Choose the highest applicable bump when a request includes several changes.
- Keep `web/package.json` and `web/package-lock.json` in sync. Run `npm --prefix web version patch --no-git-tag-version`, substituting `minor` or `major` when appropriate.
- Use the package version as the source for the version shown in Profile and reported to Jellyfin. State the new version and bump type in the handoff.
