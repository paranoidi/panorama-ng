# Panorama NG

Panorama NG is a fork of [Panorama Tab Groups](https://github.com/projectdelphai/panorama-tab-groups).

## New features

Compared to the last upstream Panorama Tab Groups release:

- **Domain rules** – the ⇢ toolbar button opens a rule editor that maps domains to groups. Tabs opening a matching domain move to that group automatically, and the group is created if missing. Groups are defined in the editor with an optional dim color that also colors the name badge of their box in the view; rules pick a group from a dropdown and are checked top to bottom (drag ☰ to reorder). Patterns support wildcards anywhere (`*.reddit.com`, `192.168.*`, `*.example.*`); `*.example.com` also matches `example.com`. A pattern with a path (`*.github.com/flexget/*`) matches only that part of the site; matching ignores case. Saving rules re-sorts already open tabs.
- **Multi-tab selection** – Ctrl/Cmd+click selects several tabs; dragging one of them moves them all.
- **"Create new group" drop target** – while dragging tabs, a drop zone appears in the bottom-right corner, so a new group can be made even when tiling leaves no free space.
- **Tiling lock** – the grid toolbar button turns on automatic tiling (blue = on): groups are arranged automatically, new groups included, and locked in place. Free-form layout unlocks them.
- **Escape cancels a group rename.**

## Other improvements

- The view remembers each window's layout mode (free-form or tiling) instead of always opening in free-form.
- Faster view opening: favicons and thumbnails no longer block rendering (suspended tabs used to stall it).
- Tabs are sized correctly on first render.
- Tabs without a group at startup are assigned to one instead of ending up hidden.
- Dropping a tab after another tab puts it in the right browser position.
- Toolbar icons are readable in dark mode.
- The popup view was removed; the toolbar button always opens the full view.
- Release notes after an update open this project's releases page.
- All dependencies have been updated.
- New cross platform shortcut for displaying the panorama

## Description

Panorama Tab Groups is an easy way to organize a lot of tabs. You can visually group related tabs and switch between groups.

<img src="readme/images/readme-view-freeform.png" alt="" />

Panorama Tab Groups is an updated and maintained fork of [Panorama View](https://github.com/photodiode/panorama-view) which is an implementation of the old [Panorama/Tab Groups add-on](https://addons.mozilla.org/en-US/firefox/addon/tab-groups-panorama/) which was deprecated with the new Firefox web extension system.

## Installation

Original Panorama Tab Groups is available as a Firefox Add-on [here](https://addons.mozilla.org/en-US/firefox/addon/panorama-tab-groups/). Just follow the link, click "Add to Firefox", and you're good to go.

## Usage

The default shortcut to switch to panorama view is Ctrl+Alt+P and you can to the next or previous tab group with Alt+W/Alt+Shift+W. Any of these shortcuts can be changed in the add-on preferences tab.

## Development

Commands use [Task](https://taskfile.dev) and nvm's default Node.

To try changes in a throwaway profile with auto-reload (gone once Firefox closes):

```bash
task run
```

### Run in regular Firefox until it restarts

No signing or version bump needed.

- Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on…** and pick `src/manifest.json`. **Reload** there picks up code changes. It replaces an installed Panorama NG until Firefox quits, and uses your real tab group data.
- `task run:profile` runs the add-on in a throwaway copy of the `default-release` profile; nothing is kept. Don't add `--keep-profile-changes`: web-ext would leave automation settings in the real profile's `user.js`, which turn off session restore, Safe Browsing and add-on updates.

### Install so it survives restarts

**Firefox Developer Edition** accepts unsigned add-ons:

```bash
task install:deved
```

Restart Firefox Developer Edition to load it. After changing the code, run the task and restart again. If the old code still loads, bump `version` in `src/manifest.json` first.

**Regular Firefox** only accepts signed add-ons:

1. Bump `version` in `src/manifest.json`; AMO won't sign the same version twice. A fourth number (`0.9.3.1`) keeps the next release number free.
2. Fill in the AMO keys in `.env` (see `.env.example`) and run `task sign` for a private, unlisted build.
3. Open the `.xpi` from `web-ext-artifacts/` in Firefox.

Signing uses up the version number, so `task release` needs a higher one.

## Contribution

Contributions of all kind are welcome. For example:

- Bug reports and fixes
- Feature requests and solutions
- Translations corrections and additions

For more details look into the [contribution instructions](CONTRIBUTION.md).
