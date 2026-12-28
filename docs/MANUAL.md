# How Aether OS works

Details for each part. Back to the [README](../README.md).

Switch between the first eight sections with Control+1 to 8 in a Mac browser, Command+1 to 8 in the Mac app, and Alt+1 to 8 on Windows.
On Windows, Ctrl+C copies when text is selected and stops the running program when it is not. Ctrl+V pastes. In Claude and Codex
tabs, Shift+Enter starts a new line.

- **Customize** in the app sets the background (your own photos too), blur, darkness, sections, name, voice and YouTube key.
  Drag the edge of a sidebar to resize it, or hide it with the button at its top (Command+B in the Mac app).
- **Voices:** the computer's own voice works right away. Under Customize you can switch to Kokoro, which runs on your computer
  after one download (117 MB), or to your own ElevenLabs voices with your key. If one of them fails, the computer voice speaks.
  The code of others behind Kokoro is listed in `lib/kokoro/LICENSES.txt`.
- **Voice:** Claude reports through hooks that the app adds for its own sessions, next to any hooks you have. Codex reports
  through its terminal notifications. A `claude` typed inside a Shell tab is not heard.
- **Calendar:** on a Mac it shows everything in Apple Calendar, including Google and Outlook accounts added there, and writes to it
  after macOS asks you. Elsewhere, paste the private address (.ics) of any calendar. That is read only, so changes go to your own
  Claude or Codex, which needs your calendar connected. The address is kept in `~/.personal-os/` and used only to read that calendar.
- **Think ahead** on Today is off until you turn it on. Reminders (events in the next hour, deadlines, follow-ups, goals you are close to) use no AI.
  A brief is one question to your own Claude or Codex, when you press the button or once a day if you choose a time, and only while Aether is open.
  - Emails are a second switch. Aether then reads up to 15 unread ones through the Gmail connector of your Claude account, sorts them and drafts
    replies. It cannot send: you copy a draft and send it in Gmail yourself. Codex never gets your emails.
  - The last brief and its drafts are kept in `~/.personal-os/data.json`.
- **Sources:** connect Notion databases, Google Sheets, CSV files, and any web address or API that answers with JSON or CSV. Set one
  up once under Brand Deals, Customize or a widget, then use it anywhere. On Brand Deals you match its columns with your deals or an
  outreach log. Every widget that shows data has a source page: choose the source, the columns, which rows, their order and how many.
  - Aether only reads, every five minutes: up to 1,000 rows from Notion (the ones that changed last) and 5,000 from the others.
  - A Google Sheet works by link, or stays private with a small script you paste into it. There is no “Sign in with Google”.
  - “Gmail, Drive and more” reads through the connectors of your own Claude account, which you connect at claude.ai. Claude Code fetches
    the rows without asking the AI, so it takes nothing from your plan. These are read every 15 minutes.
  - Keys stay in `~/.personal-os/data.json`, readable only by your user account, and each goes only to its own service. The rows are in
    `~/.personal-os/sources/`.
- **Projects:** the ring on a card fills up as you tick off to-dos, and the first open to-do is the next step. See them as a gallery, a board or a
  timeline. Open a card for its to-dos, notes, links, numbers, dates and look. “Jump back in” goes to the chat that is open in the project's folder, or
  opens a workspace there with a new one. “Chats” lists the latest ones Claude Code and Codex logged for that folder on this computer. Choose one to go
  on with it in a terminal. The notes stay in `~/.personal-os/data.json` and your own cover pictures in `~/.personal-os/backgrounds/`.
- **Workspaces** in Build are yours: add, rename and delete them. Each one shows its own tabs and can start them in a folder.
  Deleting one ends what is open in it and never touches files. Dropping a folder on the Mac app makes one too.
- **Terminal or Aether:** the switch in Build decides how Claude and Codex open. Aether is a clean chat on top of the
  same installed program and sign-in, with buttons when Claude asks for permission. Codex cannot ask there: it may change
  files in its folder without asking, or only read if you choose that under Permissions, and cannot reach outside it.
- **Permissions** (first-time setup or Customize): choose what goes ahead and what asks first. Aether hands this to Claude Code as its own
  permission rules for the tabs you open here, so you are asked once, and your saved Claude settings stay as they are. Rules there that ask or forbid still count.
  - Sending, deleting and buying are recognized by the command (`git push`, `rm`) or by the name of the connector's tool (`send_message`). A connector tool Aether
    does not recognize asks. Claude's auto mode is off in these tabs, because there Claude decides by itself. If you let commands go ahead, a script can still delete or send without asking.
  - In your home folder, hidden files and Library always ask, also when changing files goes ahead.
  - Codex has no such rules. Its sandbox keeps commands inside the folder and off the internet, or lets it only read if changing files asks first.
- **Connect account** (first-time setup, Customize, or the Claude and Codex buttons in Build) uses what is installed. If something is missing it runs
  the official installer, then `claude auth login` or `codex login`, in a small terminal you can see.
- **Customize an Aether tab:** themes, colors, a picture or see-through background, font and size, how messages look, which buttons
  show, quick prompts, and the model, effort and personality of the AI. Do it by hand or say what you want. Save a look to use it again.
- **In the message box** of an Aether tab: `/` lists your skills, quick prompts and Claude's own commands, `@` finds a file in the folder
  of the tab, and the menu next to the plus switches the model from the next message on.
- **Dictation** in an Aether tab: the Mac app writes speech down on the Mac itself, with Apple's speech recognition, and the sound is not sent
  anywhere. In a browser it uses the browser's own recognition, on the computer if the browser can. If not, it tells you first that the browser sends the sound to its maker.
- **Attachments:** press the plus, paste, or drop files on the tab. They are copied to `~/.personal-os/attached/` and deleted after 30 days, so
  the AI can read them without asking and never changes the original. The Mac app uses files from the tab's own folder, and those over 60 MB, where
  they are. Claude opens pictures and PDFs itself. Codex gets pictures directly and reads other files with the programs on your computer.
- **Sections:** everything in the left sidebar is a section, and the windows inside Build are tabs. New section… opens the widget gallery. Drag widgets in, arrange them, or say what you want and Claude (or Codex)
  puts it together. The plus in every section except Build changes that section the same way. A section of your own is a small file of ready-made blocks in `~/.personal-os/tabs/`. That file holds no code. A section can reach a service only after you press Connect.
  Keys are kept in `~/.personal-os/keys.json`, readable only by your user account, and go only to that service.
  The blocks are described in [tabs/GUIDE.md](../tabs/GUIDE.md).
- **Skills:** each folder in `~/.personal-os/skills/<Group>/` with a `SKILL.md` is one skill. Sync also shows the ones in
  `~/.claude/skills`, `~/.claude/agents`, `~/.agents/skills`, `~/.codex/skills` and any folder you add, and reads them where
  they are. “Always there in Claude” (or Codex) puts a link to the skill in that program's folder. A marketplace is any public
  GitHub repository with skills. It is downloaded only when you open Marketplaces, and you see the files before you add one.
  Deleted skills move to `~/.personal-os/deleted-skills`.
- **Memory** is off until you switch it on. The notes are Markdown files in `~/.personal-os/memory/<Group>/`. New Claude and Codex chats
  opened from the app start with the first lines of each note (up to about 5,000 characters), and can read and change the files. Claude
  normally asks before it changes one. Codex does not ask. Chats that are open already do not notice a switch.
  A deleted note is really gone, though a chat that has read it still knows it.
  - **Obsidian:** the notes move to the folder `Aether Memory` in the vault you choose, and back when you switch it off. Aether can make a vault
    in `~/Aether Vault`. Open that folder as a vault in Obsidian once, because an app cannot add it there for you.
  - **Graphify:** [Graphify](https://github.com/Graphify-Labs/graphify) reads the `[[links]]` in the notes and Aether draws the map. It runs on this
    computer, gets none of your keys, and keeps its files in `~/.personal-os/memory-map/`. Switching it off deletes those, not Graphify itself:
    `uv tool uninstall graphifyy` does that.
- **Prices:** `prices.json` holds the price per million tokens. To add a Codex model or change a price, put the rows you
  want in `~/.personal-os/prices.json`. They win over the built-in ones and survive updates.
  Money adds up what each day cost for as long as you use Aether, also after Claude Code deletes its old logs. It says so when a model has no price.
