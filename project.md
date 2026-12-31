# DevSync

DevSync helps developers return to a GitHub repository and decide what to read first. The next product milestone answers two questions together — **What did I miss?** and **How does this affect me?**

## Who needs it

Start with contributors who switch projects, rotate through support, or return after time away. A developer who maintains sign-in may come back to thirty commits across the product. A one-line change to session handling could matter more to them than the largest merge. A teammate working on billing should see the same history in a different order.

## The gap today

The current web app lets a signed-in developer search repositories, browse recent commits, inspect files and request summaries. The developer still has to remember where they stopped, choose commits and work out how those changes relate to their work. A short list can leave out the very change they needed to see.

## The next experience

Open **Catch up** for one repository. See the default branch, the last point you marked reviewed and the exact head being reviewed. Start with changes to paths you follow or have worked on recently. Each suggestion gives a reason you can check against the changed files. Switch to **All changes** at any time, correct a suggestion, then explicitly mark the displayed range reviewed. The next visit starts there.

On a first visit, DevSync should label the recent history it can show and let you choose a starting point. If history is incomplete, say what is missing and keep the previous checkpoint. A path match suggests where to look. It cannot establish that a change will break your code.

## How DevSync differs

Repository chat works well when you know what to ask. An MCP integration can give an assistant access to tools and repository context. DevSync's specific job is to remember an individual review boundary and present an explainable reading order before the developer asks a question. Phase 1 must work with AI unavailable.

The unit of work is one developer reviewing a known range of integrated changes. Each person controls their own checkpoint, even when teammates share a repository.

## Product direction

1. **Personal catch-up.** Make the default-branch range trustworthy, the ordering understandable and every change reachable. Keep existing browsing and optional summaries available separately.
2. **Active work.** Evaluate overlap with open pull requests and show the exact files behind a match.
3. **Wider impact.** Explore dependency and cross-repository relationships where access permits. Distinguish direct evidence from possible downstream effects.

Test the first milestone by asking returning developers to find a relevant change, explain its placement and predict what will appear next time. Compare time to first relevant change with chronological browsing. Check for missed items in All changes before treating faster review as success.

## Architecture

Authify provides sign-in and single sign-on. The planned DevSync backend manages its own browser session and connects a separate read-only GitHub App to repositories selected by the developer. Today React still calls Authify directly. See the [accepted architecture](docs/architecture.md) and [implementation plan](docs/authify-devsync-implementation.md).

See the [Phase 1 plan](docs/personalized-catch-up.md) for proposed decisions and the [project log](project-state.md) for current status.
