# HITIQ release workflow

The owner has authorized publishing completed, tested HITIQ updates to `Royalgood6/hitiq` on `main` as part of the development task. This approval carries forward to future HITIQ updates unless the owner requests a preview, a draft, or a different branch.

1. Run the relevant regressions for the change and review the release diff.
2. Commit the tested changes and push to `origin/main` using a normal Git push.
3. Verify that GitHub Pages serves the deployed version and exercise the changed flow on the live site when feasible. Include the live URL and the verification result in the handoff.

Keep private videos, personal session data, and local test artifacts out of the public repository. If GitHub access, branch protections, or failing tests block release, report the blocker and keep the tested or in-progress work in the workspace.
