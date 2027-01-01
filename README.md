<div align="center">

<img src="assets/logo.png" width="96" alt="Robs AI Cockpit logo" />

# Robs AI Cockpit

**Talk to your AI team. Watch it work.**

Claude Code and Codex agents with names, faces and roles work side by side on one live board,<br/>
led by an assistant you simply talk to. On your own plan, on your own computer.

[![CI](https://github.com/darkcool70/robs-ai-cockpit/actions/workflows/ci.yml/badge.svg)](https://github.com/darkcool70/robs-ai-cockpit/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/darkcool70/robs-ai-cockpit?include_prereleases&sort=semver)](https://github.com/darkcool70/robs-ai-cockpit/releases)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
![Platform: Windows 11](https://img.shields.io/badge/platform-Windows%2011-0078D6)
![Built with Tauri 2](https://img.shields.io/badge/built%20with-Tauri%202-24C8DB)

<!-- Website URL: GitHub Pages from /docs on main. Update here if a custom domain is added. -->
<a href="https://darkcool70.github.io/robs-ai-cockpit/"><img src="https://img.shields.io/badge/Visit%20Website-2fd67a?style=for-the-badge&logo=googlechrome&logoColor=04120b&labelColor=2fd67a&color=2fd67a" alt="Visit Website" height="36" /></a>
&nbsp;
<a href="https://github.com/darkcool70/robs-ai-cockpit/releases/latest"><img src="https://img.shields.io/badge/Download%20for%20Windows-0078D6?style=for-the-badge" alt="Download for Windows" height="36" /></a>
&nbsp;
<a href="https://github.com/darkcool70/robs-ai-cockpit/stargazers"><img src="https://img.shields.io/github/stars/darkcool70/robs-ai-cockpit?style=for-the-badge&logo=github&label=Star%20on%20GitHub&color=e3b341" alt="Star on GitHub" height="36" /></a>

</div>

<p align="center">
  <img src="docs/images/board.webp" alt="The board of a made-up café: five agents with faces work on research, design, a website, tests and numbers, with charts, a website draft and decisions around them" width="100%" />
</p>
<p align="center"><sub>A made-up café, five agents, one board. Example data, pictures straight from the app.</sub></p>

> **You:** Our café opens on 1 June. Set up a team and get everything ready.<br/>
> **Jana:** Five people are on it: research, design, website, tests and numbers.<br/>
> <sub>a little later</sub><br/>
> **Jana:** Nobody nearby serves the 7:30 commuters, so I suggest we open at 7. One question: pre-orders from day one?

Robs AI Cockpit is a Windows app around the official `claude` and `codex` programs. They do the work and
handle the login; the cockpit turns them into a team you can see, steer and talk to.

**No API key. No account with us. No telemetry.**

## What it feels like

### Lead a team, not a row of terminals · *Pro*

“Set up a team for the website” is enough. The assistant creates the people, starts them and hands out the
tasks. You see who works on what, who is done and who needs you.

<img src="docs/images/org.webp" alt="Organisation chart with the departments Marketing, Product and Office, their leads, models and daily budgets" width="100%" />

* **Departments** with a lead, a daily budget and cheaper models further down.
* **They talk to each other:** agents ask colleagues, hand work over and meet, visibly on the board and only
  where you opened the door.
* **They learn:** show a task once and it becomes a skill. A cheaper model practises it, exams check whether it holds.
* **They start by themselves:** at a time, when a file changes, or when someone is done. Each run has a limit you set.

### A board that is alive · *Pro*

<img src="docs/images/website.webp" alt="Close-up of the board: Kai builds the café website while Tom tests the pre-order, the website draft beside them" width="100%" />

Every card knows who made it and why. Agents work right on it, with their task list and what they are doing
this second.

* **Draw and point:** circle something and say “turn this into a table”.
* **Dive in:** double-click an agent and you are in its workplace, with its tasks, its file and its terminal.
* **Figures with a source:** charts say where a number comes from, estimates are marked as estimates.
* **Time travel:** wind the board back, search earlier decisions, ask “what did I miss?”.

### From board to stage · *Pro*

<img src="docs/images/stage.webp" alt="A slide on stage: the line chart of income and costs, made from the card on the board" width="100%" />

“Make six slides of it.” Present them in the app with notes and a second screen, or export a PowerPoint file with
charts you can still edit.

### You have the last word

<img src="docs/images/today.webp" alt="The page Today: what waits for you, the rooms, who is at work and what was finished last" width="100%" />

* **Asked once:** before agents first work in a folder, the cockpit asks. After that they work on their own.
* **Rooms with rules** · *Pro*: web yes, writing no. The rules are checked before every tool a Claude Code agent uses.
* **Before it goes out:** an automation that wants to push, send or delete asks you first. So does an agent
  that has read something foreign.
* **Own copies:** each coding task can run in its own git worktree. You look at the changes, then take them.
* **When your plan hits its limit,** the cockpit waits for the reset and carries on.

### Speak, type, or let it run

Hold a key in any program and talk. Speech is recognised on your computer, answers come in natural offline voices,
and one word decides how much it says. `Ctrl+Alt+Space` opens a chat bar over every program. A pop-up
tells you when an agent needs you, and your phone can follow along at home.

## Free and Pro

| | Free, open source | Pro |
|---|:---:|:---:|
| Claude Code, Codex and Copilot agents side by side, several accounts | ✅ | ✅ |
| Chat, and a chat bar over every program | ✅ | ✅ |
| Pop-ups with reply, voice input, answers read aloud | ✅ | ✅ |
| Task board, review and commit, worktrees, loops and queues | ✅ | ✅ |
| Measured tokens, 5-hour and weekly quota, carries on after a limit | ✅ | ✅ |
| The assistant who leads your team, by voice or text | | ✅ |
| The live board with rooms, charts, slides and time travel | | ✅ |
| People, departments, skills, automations and goals | | ✅ |

The download includes Pro for **7 days, no account and no card**. After that you can subscribe in the app
(Settings → Pro); everything free stays free. Building from source gives the open-source edition. How the
split works: [docs/PRO.md](docs/PRO.md).

New features reach the download with each release. What is in which version, and what comes next, is in the
[changelog](CHANGELOG.md).

## Installation

### Download

1. Download the latest `Robs AI Cockpit_x.y.z_x64-setup.exe` from
   [**Releases**](https://github.com/darkcool70/robs-ai-cockpit/releases).
2. Run the installer. The builds are not code-signed yet, so Windows SmartScreen may warn you.
   Choose *More info → Run anyway*.

### Requirements

* Windows 11 (Windows 10 with the WebView2 runtime should work but is untested)
* A Claude or ChatGPT plan, and [Claude Code](https://docs.anthropic.com/en/docs/claude-code) or the
  [Codex CLI](https://github.com/openai/codex). If one is missing, the cockpit guides you through the
  installation. The Codex CLI bundled with the Codex desktop app is found by itself.

### Build from source

```bash
pnpm install
pnpm tauri dev      # run with hot reload
pnpm tauri build    # NSIS installer
```

Prerequisites (Node 22+, pnpm 10, Rust stable, Visual Studio Build Tools) and details are in
[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Getting started

1. Start the app and follow the three steps: choose Claude or ChatGPT, sign in on the provider's own page, pick a folder.
2. Write in **Chat**, or open the **Headquarters** and say what you need.
3. Prefer terminals? `Ctrl+N` starts an agent in a pane, `Ctrl+P` finds every command, `F1` lists the keys.

## Privacy

* Everything stays on your computer: the SQLite database and run files are under
  `~/.ai-cockpit`.
* The cockpit never reads or stores passwords, OAuth tokens or cookies. Logins are done by the
  official CLIs.
* API-key environment variables are stripped from every spawned CLI, so your subscription logins
  are used and you are never billed per token by accident.
* The only network traffic the cockpit itself causes is opt-in: the voice model and voice downloads, phone
  push and phone remote, plus, in Pro, the license check. The license check sends only the key and a
  random device id. See [docs/SECURITY.md](docs/SECURITY.md).

## Documentation

| Document | Contents |
|---|---|
| [ARCHITECTURE](docs/ARCHITECTURE.md) | components, decisions, lifecycle |
| [SECURITY](docs/SECURITY.md) | trust model, data at rest, what is never done |
| [ACCOUNT_ISOLATION](docs/ACCOUNT_ISOLATION.md) | how profiles are separated |
| [USAGE_ANALYTICS](docs/USAGE_ANALYTICS.md) | parsers, dedup, quota sources |
| [STABILITY](docs/STABILITY.md) | lifecycle guarantees, login isolation, verification |
| [DEVELOPMENT](docs/DEVELOPMENT.md) | setup, tests, conventions |
| [PRO](docs/PRO.md) | open core: what Pro is, how it is built and licensed |

## Contributing

Bug reports, ideas and pull requests are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md)
first. Security issues: please report them privately, as described in [SECURITY.md](SECURITY.md).

## Disclaimer

Robs AI Cockpit is an independent open-source project. It is **not affiliated with, endorsed by
or sponsored by Anthropic or OpenAI**. "Claude" and "Claude Code" are trademarks of Anthropic,
PBC. "OpenAI" and "Codex" are trademarks of OpenAI. They are used here only to describe
compatibility.

The cockpit only starts the official CLIs; it does not access provider APIs itself. You are
responsible for using your accounts in line with each provider's terms of service and usage
policies. This includes running several accounts and moving a conversation to another account.

## License

[Apache License 2.0](LICENSE) © 2026–2027 Robert Bansimer
