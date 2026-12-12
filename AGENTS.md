# Agent workflow

- Before starting implementation work in a new chat, check this repository's current branch, working tree, and upstream refs. Create a fresh task branch from the latest available `origin/main` (for example, `ai-enhancements`) unless the user explicitly asks to use another branch or continue existing work. If a branch with the requested name already exists, do not reset or overwrite it; ask the user which branch to use.
- Tell the user the branch name in the response before or while starting implementation. Never silently switch branches when the working tree contains changes; preserve them and ask or stash only with the user's permission.
- This repository may share a VS Code workspace with sibling repositories. Treat each repository's Git branch and working tree independently; make branch changes in the repository being worked on.
