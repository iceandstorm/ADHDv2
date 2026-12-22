# ADHDv2

A gamified to-do list for Obsidian.

- **Finish a line:** with the cursor in a line, click at its end, or use the command "Toggle line completion state". Do it again to undo it.
- **Points:** each `#`, `!` and `?` in the line gives points, fewer the deeper it is indented. The values are in the settings.
- **Habits:** `#habit` in a line counts a streak. Run "Reset habits for a new day and update streaks" once a day in the note.
- **The Plan:** the compass icon or the command "Open The Plan" opens your list. On a phone, add the command to the toolbar under Settings > Toolbar.

## How the score is stored

Each device writes its own note in the folder `ADHD Score`, one line per change. The score is the sum of all these notes, so devices never overwrite each other. The folder has to be part of your sync. It is hidden in the file explorer, which you can change in the settings.

If the notes get long, run "Clean up the score note of this device". It puts all changes older than 7 days into one line and never changes the score. Run it on each device, because a device only ever touches its own note. All devices need version 1.2.0 or newer for this.

The first start takes over `CurrentScore` and `TotalScore` from the properties of The Plan. After that these properties are no longer used. **Update all devices before you go on collecting points.**

## Development

You need [Node.js](https://nodejs.org) 22 or newer.

- `npm install` once.
- `npm test` runs the tests, `npm run build` makes `main.js`.
- `npm run dev` rebuilds on every change. Put the path of a **test vault** into a file named `.vault-path`, and it also copies the plugin there. With the Hot Reload plugin, Obsidian then reloads it by itself.
- To release, raise the version with `npm version patch` and push it with its tag, or publish a release with that version as the tag on the GitHub page. GitHub builds the plugin and adds its files, and [BRAT](https://github.com/TfTHacker/obsidian42-brat) can install it on PC and phone.
