<p align="center"><img src="docs/banner.png" alt="The Aether OS logo, a white eclipse ring, over a dusk sky" width="820"></p>

<p align="center">
  <a href="https://github.com/cluefulldev/AetherOS/releases"><b>Download</b></a> ·
  <a href="#install">Install</a> ·
  <a href="docs/MANUAL.md">Manual</a> ·
  <a href="https://github.com/cluefulldev/AetherOS/issues">Report a problem</a>
</p>

**Aether OS is one window for building with AI and keeping track of everything you make.** Run Claude, Codex and terminals side by
side, and see your projects, calendar, games, social accounts, brand deals and money in the same place. It runs on your own
computer, on Mac and Windows, and you can change almost everything about it.

> **This is an early pre-release.** Expect rough edges, and keep your own copy of anything important.

![Two Aether tabs next to the panel that changes their look](docs/customize.jpg)

## What it does

- **Build:** Claude, Codex and normal terminals as cards on a canvas, sorted into workspaces. Open an AI as a terminal, or as an Aether
  tab: a chat with its own theme, colors, background and buttons. Switch the model, type `/` for your skills and `@`
  for files, attach pictures, PDFs and other files with the plus, and dictate.
- **Your own sections:** drag widgets onto a page, or say what you want and your AI puts it together.
- **Sources:** show rows from Notion, Google Sheets, CSV files, any web API, or the Gmail and Google Drive you connected to your Claude
  account, in widgets and brand deals. Read only.
- **Calendar:** Apple Calendar on a Mac, or the private address of any other calendar.
- **Projects:** a card and a page for everything you make, with the next step, notes, links, live numbers and its Claude and Codex chats.
  See them as a gallery, a board or a timeline.
- **Tracking:** ideas, goals, games (Roblox, Fortnite, VRChat and more), social accounts, brand deals and money.
- **Skills:** write, sync and install skills for Claude and Codex.
- **Memory:** Claude and Codex remember what matters to you, as plain notes that you can read, change and delete. Keep them in Obsidian and
  map how they connect with Graphify, if you like.
- **Permissions:** choose once what the AI does on its own and what it asks first, such as sending, deleting or buying.
- **Think ahead** (off until you turn it on): reminders, a short brief of your day and draft replies on Today. Nothing is ever sent for you.
- **Usage:** how many tokens you used, and how full your plan is.
- **Voice:** tells you out loud when an AI is finished or needs you.

| Today | Calendar | Brand Deals |
| --- | --- | --- |
| ![The Today page with events, numbers, goals and ideas](docs/today.jpg) | ![A week in the calendar](docs/calendar.jpg) | ![A table of brand deals](docs/deals.jpg) |

<sub>All names and numbers in the pictures are made up.</sub>

## Install

For the AI parts Aether uses the [Claude Code](https://code.claude.com/docs/en/setup) or [Codex](https://github.com/openai/codex) on your
computer. If you have neither, press Connect account: it gets the official program and opens that program's own sign-in. Claude Code
needs a Claude Pro, Max, Team or Enterprise plan or an API account; the free Claude plan does not include it. Codex works best with
ChatGPT Plus or higher, or an API key. Everything else in Aether works without them.

### Mac

1. Download the `.dmg` file from [Releases](https://github.com/cluefulldev/AetherOS/releases). It works on Apple silicon and Intel.
2. Open it and drag Aether OS into Applications.
3. Open Aether OS. **macOS will block it the first time**, because the app is not signed with a paid Apple developer account and Apple
   has not checked it. If you trust it, choose Done, go to System Settings, Privacy & Security, and choose Open Anyway next to Aether OS.
   If you would rather not, use the browser version below and read the code first.

### Windows, and the browser version for Mac

1. Install the LTS version of [Node.js](https://nodejs.org) (20.11 or newer).
2. On this page choose **Code**, **Download ZIP**, and unzip it.
3. Start it. The first start needs internet and takes about a minute.
   - **Windows:** double-click `Start Aether OS.bat`. If Windows warns about an unknown publisher, choose More info, then Run anyway.
   - **Mac:** open Terminal, type `bash ` with a space after it, drag `Start Aether OS.command` into the window and press Return.

It opens in its own window with Chrome or Edge, and otherwise in your browser. Leave the starter window open: closing it stops the app
and every terminal in it. On Windows, install Claude and Codex in Windows itself. Copies inside WSL are not found.

### Update

Quit Aether OS, then put the new version where the old one was. On a Mac, drag it into Applications and choose Replace.
Your data is in a folder of its own, `~/.personal-os`, so it stays. There are no automatic updates yet.

## Your data and keys

- Everything is kept in `~/.personal-os` on your computer. There is no Aether account and no Aether server.
- Keys you add are saved in that folder as plain text that only your user account can read. Each one goes only to its own service.
- Aether goes online for what you connect, such as a game, a channel, a calendar or a source, and for downloads you ask for.
  Claude, Codex and the programs in your terminals go online on their own terms.
- Only windows that Aether opens itself have access to it. To use another browser, start Aether again while it runs: the starter
  window shows a link that works once. Other accounts on the same computer cannot get in.

## About signing in to Claude and Codex

Aether has no sign-in of its own. It starts the official Claude Code or Codex, unchanged, and you sign in with that program on
Anthropic's or OpenAI's own page. Connect account only runs the official install and sign-in commands where you can see them. Aether never
stores your password or key.

Anthropic does not allow other apps to offer Claude sign-in themselves, and tells developers to use API keys. Its rules do not say
exactly how that applies to an app that starts the Claude Code on your computer. If you want to be on the safe side, use Claude Code with an API key,
and read [Anthropic's rules](https://code.claude.com/docs/en/legal-and-compliance).

Aether OS is an independent project. It is not made, endorsed or supported by Anthropic, OpenAI, Apple, Google, Notion or any other
company named here.

## Build it yourself

```sh
npm install
npm start     # opens http://localhost:4747
npm test
mac/build.sh  # on a Mac: makes mac/dist/Aether-OS.dmg
```

It is plain JavaScript on Node.js, with Electron around it for the Mac app. The [manual](docs/MANUAL.md) explains each part, and
[tabs/GUIDE.md](tabs/GUIDE.md) describes the blocks that sections are made of.

## License

[MIT](LICENSE). Code and pictures by others are listed in [THIRD-PARTY.md](THIRD-PARTY.md).
