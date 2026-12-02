# Organize an existing Hub workspace

From `hub/`, preview the active workspace on the running local Hub. Pass a top-level folder or a workspace-relative file to narrow the selection. With no paths, the command inventories the workspace visible through Hub’s document and file APIs.

```sh
npm run organize -- --collection "Spring term" "Lectures" "Music" "inbox/reading list.pdf"
```

The preview prints the workspace id, root, number of files inspected, missing tag targets and proposed collection change. To apply, repeat **the same command** with the displayed workspace id and `--apply`. For example, replace `WORKSPACE_ID` with the id from your preview.

```sh
npm run organize -- --collection "Spring term" "Lectures" "Music" "inbox/reading list.pdf" --workspace WORKSPACE_ID --apply
```

- Each selected top-level folder gets its folder tag. Hub’s folder planner suggests nested tags for its immediate subfolders, except for mostly-audio folders and folders with more than 30 immediate subfolders. A folder target includes files added to it later.
- Individually selected files, loose reader documents and inbox files get `Files` or `Music`. Recognized audio also gets `Music` wherever the folder or file does not already supply it. Hub Music uses track details for artist and album grouping.
- Use `--tag NAME` for a shared main tag. Existing tag spellings, explicit targets, folder membership and document front-matter tags count toward the plan. The scan includes the inbox and skips other reserved top folders. It skips protected paths even if the local reader has opened their locks.
- `--collection NAME` creates a group or adds missing main tags to an existing group of that name. **The collection gathers all items under those tags, including existing items outside your explicit selections.**
- Apply recomputes the plan, checks the workspace id or root, and asks Hub for a settings copy before writing. It adds tag targets and writes the requested collection through Hub. If a write stops partway, preview again and repeat to finish the missing changes. A repeat with no pending changes writes nothing.

The default address is `http://127.0.0.1:4321`. Use `--hub URL` for another running local Hub, and `npm run organize:win` on Windows. To preview uploads from disk, use `--import` with local paths. That mode prints the upload steps to take in Hub.

```sh
npm run organize -- --import --tag "to read" "/path/to/reading list.pdf"
```
