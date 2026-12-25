# Shared CMS dependency for independent deployments

Each application declares `@sukachi/shared-cms` as a local **bootstrap**
package in `vendor/shared-cms`. It contains no copied CMS renderer. During
`npm ci`, its install script fetches and verifies this immutable Shared Git
commit, then installs `cms-rendering` into its own npm package directory:

`f8dad521031459ab11155dd33f1091e9cd9facdb`

Keep the committed `.npmrc` (`install-links=true`), `package-lock.json`,
and the entire `vendor/shared-cms` directory in the build context. Run
`npm ci` with lifecycle scripts enabled; do not use `--ignore-scripts`.
Git and outbound access to the Shared repository are required in the build
environment. Production pruning retains this declared dependency.

The default source is the Shared repository over HTTPS. For the private
repository, register a read-only GitHub deploy key and configure **both**
variables in each Coolify application:

- `SHARED_CMS_GIT_URL=git@github.com:shakira1024/Sukachi-Sawali-New-Shared.git`:
  available during build; not needed at runtime.
- `SHARED_CMS_SSH_PRIVATE_KEY`: the matching multiline private key, marked
  build-time only and unavailable at runtime. Use the Coolify UI's multiline
  value entry, not a committed file.

Enable Docker BuildKit secrets and verify the Railpack install step receives
the secret as an environment variable. The installer writes it to a temporary
POSIX 0600 file, restricts SSH to the pinned GitHub ED25519 host key, enables
strict host checking and batch mode, and removes the temporary directory in
its finally block. The secret is removed from Git's child environment. Secret
mode requires a POSIX build environment and an unencrypted deploy key because
the build is non-interactive. The key is never required at runtime.

Without this secret, existing local Git authentication continues to work.
Do not put tokens or passwords in repository URLs, Git files, Docker layers,
logs, or committed environment files. Confirm the platform actually forwards
the build credential to Git invoked by npm; source-checkout access alone does
not prove this.

Coolify/Railpack must make Git and the credential available **during npm
install**, and must retain the installed production `node_modules` in the
runtime image. Verify this in staging; the local verification did not run
Railpack or authenticate to a private repository. Frontend and Admin then run
`npm run build` and `npm start`; Backend runs `npm start` on port 5000.
Keep the Backend healthcheck at `/api/health` and configure its persistent
`MEDIA_STORAGE_PATH=/app/uploads` and public HTTPS media base separately.

When updating Shared, publish its reviewed commit first. Update the exact SHA
in each application's bootstrap `install.cjs` and bootstrap package version,
refresh each lockfile with `npm install --package-lock-only --ignore-scripts`,
then verify clean installs and builds before publishing application changes.
A local Shared working tree is deliberately not used by these installs.

Backend-only fixtures run with `node --test tests/*.test.js`. The Homepage
React fixtures are owned by the Frontend checkout and run there with
`node --test tests/*.test.cjs`; they no longer require sibling repositories.
