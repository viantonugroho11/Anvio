# Automatic release and deploy

Every push to `main`, a merge included, goes through these steps:

1. `ci.yml` runs. Nothing is released unless it passes.
2. `auto-release.yml` picks the version, updates `CHANGELOG.md`, commits and tags.
3. `release.yml` publishes the GitHub release and the npm package.
4. The `deploy` job of `release.yml` tells the server to install that release.

| Commits since the last tag                     | Version               |
| ---------------------------------------------- | --------------------- |
| `feat!:`, or a `BREAKING CHANGE:` footer       | major                 |
| `feat:`                                        | minor                 |
| `fix:`, `chore:`, `build:` and everything else | patch                 |
| only `docs:`, `test:`, `ci:`, `style:`         | no release, no deploy |

For a changelog text of your own, write it under `## [Unreleased]` in the pull request. Without it, the entries are the commit subjects.

`auto-release.yml` pushes to `main` as `github-actions[bot]`, so a rule that requires a pull request for every change to `main` blocks it.

## On the server

`anvio-deploy.sh` checks the tarball's SHA-256, installs the release beside the running one, waits until no chat is being answered, backs up the workspace, switches, and goes back to the previous release when the new one is not healthy. It keeps 3 of its own releases and backups and deletes no others. Details are in `~/.anvio/deploy.log`.

The Node version is copied from the current release. Changing it is a manual step.

## Setup

1. Copy `anvio-deploy.sh` to `~/.anvio/bin/anvio-deploy` on the server and make it executable. Repeat this when the script changes; a deploy does not update it.
2. Create a key only for deploys: `ssh-keygen -t ed25519 -N '' -C anvio-deploy -f anvio-deploy`
3. Add its public key to `~/.ssh/authorized_keys` on the server. It can then run nothing but the deploy script:

   ```
   restrict,command="/home/<user>/.anvio/bin/anvio-deploy" ssh-ed25519 AAAA... anvio-deploy
   ```

4. In the GitHub repository, create the environment `production`, limited to tags `v*`, with the secrets `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY` and `DEPLOY_KNOWN_HOSTS`.
5. Set the repository variable `DEPLOY_ENABLED` to `true`. Until then the deploy job is skipped.
