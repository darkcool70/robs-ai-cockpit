# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.13.0] - 2027-01-01

### Added
- **Never into the terminal:** before agents first work in a folder, the cockpit asks once whether they may, together with
  the tools the project brings along. After that they start without a question. Should a CLI ask something anyway, the
  question appears as a card with its answers as buttons.
- **Sign in and install from the cockpit:** the sign-in runs in a dialog (browser, code field, state), and missing CLIs are
  installed with one click, using the makers' own installers. Agents that stopped for an expired sign-in go on afterwards.
- **"Set up a team" does it (Pro):** the assistant creates the people, starts them all and hands out their tasks in one go.
  Writing to someone who is asleep wakes them up.
- Agent cards on the board show the agent's face and no longer a piece of its terminal while it says what it does. What was still
  German in the English interface there is translated, and the firm's head is called "You", not by a fixed name.
- New website, README and pictures.
- **Starts by itself (Pro):** give a room an order and a moment: a time of day, a file that changes, or someone who is
  done. An agent then works in that room under its rules, up to an amount you set. Whatever goes outside or deletes
  something asks you first. Times missed while the cockpit was closed are caught up the same day. Under Today → Automatic,
  or tell the assistant.
- **Dive in (Pro):** double-click an agent's card and you are where it works: its real terminal, its tasks and
  the file it is changing, and a field to talk along with ✓/✓✓. Quick words: shorter, show the source, explain
  it, stop after this step. ← / → goes to the next agent, Esc back to the board.
  Zooming further in over a card leads in as well, zooming out leads back.
- **Steer an agent (Pro):** pause and go on; **branch off** a second agent that knows the whole conversation and
  works in its own copy of the files (open changes included) to try a variant; **hand over** task, result and
  files to a running agent or a new one.
- **Duel (Pro):** two agents get the same task, each in its own copy from the same commit. A card compares result,
  time, cost, changes and tests; one click takes one into the project, the other stays as an alternative or is dropped.
- **Back with attention (Pro):** coming out of an agent's workplace, the cards that changed meanwhile glow (at most nine).
  After a longer stay up to six lines name every finished job and what waits for you, taken from the message journal.
  Ask any time with "What did I miss?".
- **Context packs (Pro):** tie cards, files, marked text and notes into one card that knows its size, age and sources.
  Keys and passwords it recognises are flagged and blacked out before anything leaves the pack.
- **Hand context over (Pro):** drop a pack on an agent and it lies as a file in its working folder; drop one agent on another
  to pass its result on. A small parcel shows what went where, and the journal keeps who gave whom what.
- **Rooms (Pro):** turn a frame (or the whole board) into a room with rules – web, writing, commands, other tools, budget –
  and a memory only its members see. Drag an agent in and the rules hold from its next tool on (Claude Code only).
- **Doors (Pro):** draw a line from room to room or from agent to agent: shut, ask me, open for n, or open – with a direction
  and what may pass (messages, packs, results). It holds at once, and the door lists everything that came to it.
- **A room remembers, and you find it again (Pro):** after each job the assistant notes its decisions, facts and open questions in
  the room's memory. Type “what do we know about …” on the board (`/`): cards, packs, room memories and earlier answers, searched locally.
- **An agent's questions and plans as cards:** when Claude Code asks with options or presents a plan, a card shows it: click an
  option, write your own answer, or let the agent decide; for a plan "Go", "Change" or "No". Also on the phone and by voice
  ("the second one", "answer: dark green"), and in Pro on the agent's own card on the board. The agent gets exactly your words.
- **Toolbox (Pro):** the new tab "Tools" in the headquarters lists every tool your agents have – built in, programs, scripts, other
  servers, the board's own – with what it may do, how often it was used, how well that went and by whom. Switch any of them off
  everywhere, for a department or in one room; it holds from the next call on (Codex: only the cockpit's own tools).
- **Skills (Pro):** the new tab "Skills" is a library of instructions your agents load by themselves when a task fits: when to
  use it, steps, examples, tools, what it builds on. For all agents, a department, a room or one assistant. A change counts only
  once you say its check was passed. You see how often each was loaded and vote; agents vote and propose too. Your project and
  `~/.claude` are not touched.
- **Show how, and let a cheap model learn it (Pro):** do a task once on the board or lead an agent through it, or pick a finished
  job – the recorded steps become a skill, as they are or written up by Sonnet or Opus with checks. Then Haiku practises on the
  checks; where it fails, the stronger model makes the steps clearer, at most three rounds. The skill tells your agents whether
  they may hand the task down. Models are only called when you click, on your own quota.
- **Exams for skills (Pro):** a model does the skill's tasks by its steps, another judges. A change that does worse than the
  version in use fails. Important skills have three independent judges, two must agree. Have new tasks written that nobody
  practised on. If you switch it on, every change is tested at once and, at night, each skill once a week, never beyond the
  calls a day you allow. The result stands on the card of every agent that has the skill.
- **Rulebook (Pro):** "when X, do Y" for one person, a department, a room or everyone. Proposals come from you, from your
  retros, from work you send back and from agents. A rule is tried on the same tasks with and without it, judged blind, and
  shows what it is worth ("+40 % on offers, 5 instead of 3 of 5"). What does harm does not pass; what stops helping fades.
- **Workshop (Pro):** agents lack a tool? Describe it, or let them wish for it. A strong model writes it, a second one tests it
  without knowing the program and then reviews it. It runs in a sandbox without files, net or the app, and no agent gets it
  before you say yes. Try it yourself first, keep your own tests, have it changed later.
- **Chains (Pro):** instead of ten tool calls whose results all fill the conversation, an agent writes a small program that makes
  them; only the result comes back. In our test the same task took 92 % fewer tokens. The same rules and switches hold inside, you see
  every call and what it saved, and a good chain becomes a skill that runs by its name.
- **Ontology (Pro):** say which kinds of things your topic has, how they are related and what can be done with them – as a graph
  over the board: drag cards, pull arrows, double-click for a new type, or start from a template. Jana builds along, other agents
  only propose; every change is a version you can go back to.
- **Cards become objects (Pro):** give a card a type from your ontology and it gets its properties as fields; an arrow gets its
  relation. "Suggest types" fills in what is obvious at once, Jana reads the rest, you take it all with one click and one undo.
  The card itself stays as it is, and its values are kept when the type goes. Agents read cards by type, value and relation.
- **Actions become tools (Pro):** an action of your ontology does something: it sets values, asks for some, makes a new linked card.
  Right-click a card to use it. For your agents it is a tool the moment you save it, without a restart; per action you say whether
  they ask you first (default), may do it at once, or may not. Answer on the board, in the inbox or on the phone; the journal keeps every call.
- The project's tests can run in an agent's worktree.
- Sessions can branch off a Claude Code conversation (`--fork-session`), and a worktree can start with the files of
  another checkout as they are now.
- **Rules (Pro):** say what follows from what ("if an offer was sent and its date has passed: expired"; "if a task waits for
  something overdue: at risk") and the cards show it at once, with the reasons down to the values it rests on. Put a rule together
  from choices or say it in a sentence and the assistant proposes it; rules from agents always wait for your yes. Rules can also fill
  in a missing value or a relation that follows from two others. Agents read the conclusions along with the board.
- **Guard before actions (Pro):** a rule can also say what must not happen: an action is not allowed, agents ask you first, or agents leave the
  card alone ("no price: do not send the offer"). Agents are refused with the reason; you see a lock and can go on anyway.
- **Memory for smuggled-in instructions (Pro):** what agents get from others (messages, web pages, packs, other tools) is read along. If an
  instruction stands out, the agent is warned, approvals show the sentence, and it is recognised next time, also in other words.
  Tools → Guard lists what was noticed and how often that was a false alarm; "Was harmless" takes it back. Not every one is noticed the
  first time, so deleting, pushing and sending still always ask after foreign content.
- **Knowledge meets the ontology (Pro):** connections the cockpit only inferred between tables carry ✓ and ✗ on the board
  “Wissen”. Confirmed, one becomes a relation of your ontology (with both types, if they are missing), so rules, the guard
  and questions can use it; dropped, it is not guessed again. A list keeps what you said and brings it back.
- **An ontology from your material (Pro):** give the editor a PDF, Word, Excel, CSV or text file, or the open board, and get a proposal
  of types, relations and examples. The cockpit looks up every example and quote in the material, shows the page and marks what is not
  there. Tables are read without AI. You tick what counts, rename it, and can have the examples put on the board as cards.
- **Ask your cards (Pro):** "Which offers depend on the old price list?" The assistant turns the question into a query, the
  cockpit works out the answer and shows it as cards on the board, as a table or as a picture of what it rests on. The query
  stands beside it as a sentence you can check and change by hand, and says which cards it could not count.
- **What an agent knows, and a fresh start (Pro):** its card shows how full its context is and warns before the CLI sums the
  conversation up. Its workplace lists the packs, files and room memory it knows. "Start fresh" carries on in a new session
  with a summary you can read and change first; card, room and task stay (fill level: Claude Code only).
- **Agents' messages, complete and with times (Pro):** a long question or answer arrives with its line breaks and a pointer to
  the rest, which the agent reads in full. A person's conversations show sent ✓, delivered ✓✓ and read. When an agent starts
  fresh, open messages and answers go to the new session, and a sender learns when the colleague is not at work.
- **Conversations on the board (Pro):** when two agents talk, a curve between their cards points to who gets the message, with
  at most two bubbles of two lines. After 8 seconds they fold into a chip „Conversation (n)“. A click opens the whole
  conversation with times, ticks and the door between them, and plays it again on the board from the start.
- **You decide at the door, and loops stop (Pro):** a held message shows its full text at the door, in the inbox and in the
  conversation: change it before it goes out, or refuse it with a reason the sender gets. Agents who go round in circles are
  paused and you are asked once. Each door has its own limit per hour (20 unless you change it), counted for all who pass it.
- **Patterns, one click each (Pro):** *Second opinion* – another model checks an agent's result and the card turns green or red with
  reasons, which one click sends back. *Split* – the assistant splits a task, up to three agents work side by side, it brings the
  results together. *Debate* – for and against, at most three rounds, summed up. *Relay* – one after the other, each hands on a pack;
  several cards are the stages. Changes wait in the agents' own copies until you take them.
- **Protection against smuggled-in instructions (Pro):** once an agent has read something that is not from you – a colleague's
  message, a pack, a web page, another server's tool – deleting, pushing, publishing and sending ask you each time, whatever you
  allowed for good; the card says why. A room can be *confidential*: together with foreign content, everything that goes outside
  asks first. Keys and passwords do not leave a room, not even onto the board.
- **Edit slides (Pro):** *Präsentieren › Folien bearbeiten* opens the slides beside the board's cards. Pick one of eight
  layouts and drag cards in: they snap into place, two on a slide swap. Click a line to change it, add notes and a
  transition, reorder in the strip, Ctrl+Z takes any step back. A board without slides turns its camera tour into
  slides with one click. The assistant reads your edits before it changes slides.
- **Charts for the stage (Pro):** all 15 chart kinds in one calm look, light and dark. The bar that matters stands out,
  estimates are hatched or dashed, and up to six series stay easy to tell apart. From slide to slide the same data
  turns from bars into a pie or a line. Numbers follow your language; point at a chart while presenting for exact values.
- **Live elements on slides (Pro):** an agent's real terminal, or a recording of its work from the journal; tables you
  sort and mark; code with the lines that matter; a map; a web page, live once you allow the site; the timeline of the
  board, the ontology and the knowledge graph of the project (smooth with 5,000 points, click one for its neighbours).
  What you mark in the editor stays on the slide, what you click while presenting does not. In PDF and PowerPoint they
  are pictures; tables and code stay text in PowerPoint.
- **Slides that check themselves (Pro):** ask for "six slides" from a board, a frame, a room or a section. The assistant gets a
  draft that runs from where you stand to the numbers, what they mean and the next step, with the chart kind that suits the
  data. Seven checks follow: every number has a source, at most 40 words a slide, no empty places, nothing cut off or
  overlapping, readable contrast, a complete story, the right chart. The report is a card on the board; click a finding to
  open that slide. Later changes to a finished deck come as a suggestion, slide by slide, before and after.
- **Present (Pro):** F5 shows the slides full screen, on the second screen when there is one, with a speaker view on the first:
  this slide and the next, notes, clock, black screen, swap screens. Works with keys, a clicker and your voice (“next slide”,
  “back”, “slide three”); on request the assistant tells the slides. Meanwhile nothing pops up, and approvals wait until you are done.
- **Slides to pass on (Pro):** PowerPoint, PDF and web page now look like the stage. In PowerPoint, text, tables and code can be
  edited, and bars, stacks, lines, areas, pies, rings, scatter, bubbles and radars are its own charts with the numbers behind
  them; other kinds come as sharp pictures. The PDF can be searched. The web page is one file that runs offline in any browser.
- **How we got here (Pro):** one click in a room's panel turns the cockpit's journal into up to five slides: the jobs along the
  time, who did what, what it cost, what was decided. Every number is counted from the journal and names it as its source; what
  the journal does not know is left out. The assistant can do it too. New in the journal: who came into a room and left it,
  and what a session has cost (Claude Code).
- **Lenses (Pro):** look at the same cards as the board, an org chart, a timeline, a graph, a wall of numbers or by slide. What you
  selected stays marked in every one. V shows the switch, Alt+1 to Alt+6 change, or say “show that as a timeline”.
- **Layers (Pro):** switch content, agents, trails, figures, notes and comments of a board off one by one, or make them see-through.
  Each board remembers it. Shift+L opens them. What was called “Layers” before (key L) is now “Filter”.
- **Time travel (Pro):** see a board as it was at any moment of the last 30 days, compare two moments, see who changed what, and
  bring a deleted card back with all its arrows. Shift+H opens it. Replaces the old history of 40 steps.
- **Windows (Pro):** a card that shows another board, or one room of it, small and live. Drag cards in and copies arrive there, by the
  rules of the door between the two rooms; one click takes them back. Double-click goes there.
- **Sound at the edge (Pro):** calm tones for done, waiting for you and something off, and a soft pulse for how it is all going. At most
  one sound a minute, its own instrument for each department, volume and quiet hours. Off until you turn it on (Voice tab).
- Bubble charts (Pro): a scatter chart's points may have a size.
- **Talk to the departments (Pro):** in a conversation a name is enough: “Marketing, how's it going?”. The state comes at once and
  without a model, an open question is read out and answered with a word, everything else goes to the lead. Each department has a
  voice of its own. “Connect this with that” takes both cards you point at along.
- **Interrupting by word:** only words stop an answer. After a cough, a film or its own echo it goes on with the sentence it was in,
  and what was queued behind it is no longer lost. The listening panel lets the pointer through to the cards behind it.
- **Pen and touch (Pro):** a stylus draws on the board at once, a finger or the mouse while the pen is on. Circle
  cards to select them, draw from card to card to connect them, strike a card out to discard it; every step can be
  taken back or kept as a plain line. Handwriting becomes text on request, read by Windows on your computer. The
  eraser end removes strokes. Two fingers zoom, flicked sideways they change the lens.
- **The phone as a second eye (Pro):** what waits for you is on top, allowed or answered with one tap; below it a short report and
  a small wall of numbers. Write or speak to a department or a person and read the answer there; speech becomes text on your
  computer. A photo becomes a card on the open board. On the road it works through a VPN into your home network.
- **Second screen (Pro):** put a view of the headquarters (numbers, org chart, inbox, map, …) into a window of its own
  while the board stays on the first screen. Both stay in step, and you can answer and change things in either.
- **Focus (Pro):** one job fills the window. Pop-ups, sounds, other voices and other agents' approvals wait, with only
  their number shown; afterwards they come together, what needs you first.
- **Show and tell (Pro):** say “look” or press Alt+Shift+S in any program and draw a frame: your assistant sees that part,
  explains it and puts it on the board. “Look here” takes the place around the mouse pointer. Nothing is taken without
  your word or key, only the framed part is saved, and it is deleted after 7 days. A photo of a paper sketch, from the
  phone or on a card, becomes clean cards.
- **Today (Pro):** the "Today" lens opens with an overview of all projects: what waits for you (decide right there), rooms and
  boards with their state, who is working, quota and budgets, and what was finished lately. Looking costs no tokens. The operator
  can propose up to five things for the day; nothing starts before you say go. Ask "What's on today?", or let the cockpit start here.

### Fixed
- Agents without a picture have their colour everywhere, not only on the board (Pro).
- Shortcuts are no longer reported as "not available" when two registrations overlap.
- The menu for circled cards closes when you change the lens, the board or the moment, and the bar of the past no longer
  lies over the lenses (Pro).
- Agents reading the board now see the numbers of its charts and tables, not just their titles; a table drawn as a chart
  keeps the table's own source (Pro).
- Word files with tables or tabs were read with leftovers of their file format in the text.
- Seen from afar, an agent that had finished still showed as „working“ (Pro).
- The panels of rooms, doors and conversations close with Esc wherever the focus is (Pro).
- Now and then the first message right after a session had started was refused („Session is not running“).
- An agent that finished just while the window was reloading stayed „working“ for good.
- Frame titles no longer overlap when the board is zoomed far out (Pro).
- On the dashboard the key 0 fits the whole board again instead of opening „Results“ (Pro).
- A colleague's message sent while a shift is just starting now arrives during its first task instead of after it (Pro).
- Two messages waiting for the same agent both arrive; the second no longer replaces the first.
- Long messages between agents lost their end without a word: hand-overs over 4000 characters, and anything over 1500 on delivery (Pro).
- A message between agents counted as delivered as soon as it was queued; if the session or the app ended first, it was lost.
  Now it waits until it has really arrived, and none comes twice, also when the window reloads or the agent reads its inbox itself (Pro).
- An answer like "Yes, but …" to a held message counted as a plain yes; now only a plain yes lets it out (Pro).
- A held message can no longer be passed on to an agent, who would then have decided about it (Pro).
- A message typed into a session that was stopped and started again at once stayed "typed" for ever; the chat now says it was lost.

## [0.12.0] - 2026-12-22

### Added
- **Build your people (Pro):** a kit in four steps with 12 role templates and calm faces; character, skills, rights (files, shell, web, git push) and a budget per person, plus their history and memory. A temporary agent can be hired for good.
- **Missions (Pro):** describe a goal, the cockpit drafts the line-up, one click sends the team off. The lead plans the tasks, everyone works in their own git worktree on a kanban; a substitute takes over when someone drops out, you accept the result, a short retro follows.
- **The team talks (Pro):** members tell, ask and answer each other, hand work over and hold short meetings; you can listen in. A guard stops endless back-and-forth. When someone's context is nearly full, a fresh shift takes over with a hand-over note.
- **The firm (Pro):** departments with a lead in an organisation chart, founded by a sentence or by dragging faces. Each department has its own models (lead, member, helper) – rework moves one step up – and a daily budget that stops new work. Reports go up the line, leads hire and assign, a job board matches wishes with work, goals show progress, a view shows the numbers per person and per account. Drag an open task onto a department; the firm's history keeps every decision.
- **Helpers for small side jobs (Pro):** people in a department hand searching and reading to a cheaper Claude Code subagent; a dot per running helper shows under their face, with its model and what it does.
- **A boss's day (Pro):** “Heute” with what matters now, a map of the firm, a gallery of results, a demo, more by voice.
- **On the phone:** the team with its status, open questions, reports and notices to read and tick off.

### Changed
- Notes for a working agent arrive with its next tool call over the hooks instead of waiting for the end of its step.

### Fixed
- An additional system prompt with several lines was cut at the first line break when the CLI is an npm `.cmd` starter, and every option after it was lost.
- What a subagent does no longer changes the task list and the state of its session.
- Board (Pro): slides and the shape you picked survive closing and opening the board.

## [0.8.0] - 2026-12-18

### Added
- **The Zentrale (Pro):** the assistants tab becomes the cockpit's headquarters. The dashboard (the operator's room with the board, chat, info and crew) stays its first view; above it a team bar shows everyone at work with a status ring and today's load. Further views: “Lage” (who waits for you, who works, who is free), “Postfach” and “Team”. A card per person shows their numbers (time at work, turns, files, cost, tests) and the boss buttons: command, note, pause/continue, look inside, more power.
- **Status bubbles without disturbing (Pro):** rest on a face, hold it or press S for all: a short line of what each one does right now, read from what the cockpit already sees – nobody is interrupted and no quota is spent.
- **Inbox (Pro):** agents ask you with `ask_boss` instead of stopping; questions with answer buttons wait in the Postfach, the answer reaches the agent after its current step. Notes for a working agent are held until its step ends and delivered once.
- **Firms & projects on the left (Pro):** instead of a projects list plus a long session list, the sidebar shows your firms (project folders) with faces and who is waiting; a click opens the Zentrale of that firm. The full session list stays one click away, folded.
- **Teams with a lead (Pro):** drag a person onto another to form a team led by the target, onto a team to join, onto free space to leave; Ctrl-click or a lasso picks several. Right-click: make lead, new team with the picked, rename, dissolve. Closed teams show the lead large and the members small, so the bar stays calm. A double-click jumps to the person's card on the board.
- **“+ Member” creates many at once (Pro):** 1–12 agents with role, account, model, effort, an optional lead and an optional first task; they join the lead's team right away.
- **Shared context and team settings (Pro):** a team note (up to 2000 characters) reaches every member once – when it changes or someone joins. A member's question goes to their lead first, who answers or passes it on to you. Per team: model, effort (taken over by new members) and a daily budget shown as a light.
- **Agent card v2 and work trail (Pro):** the board's agent card shows signs of life (ring, current thought, tool, tasks, run time, cost, buttons) and a trail of dots per step with a time slider; tasks are handed out by dragging cards onto agents, onto “+ Agent” or onto “the operator splits it”.

### Changed
- **Update from the source folder keeps the edition:** a Pro cockpit builds Pro again (it refuses with a clear reason instead of quietly building the free edition), copies the database first (the five newest copies are kept) and leaves the previous version next to the new one as the way back. Chats and data in `~/.ai-cockpit` are never touched by an update.

## [0.7.0] - 2026-12-17

### Added
- **Approvals as cards:** when an agent asks for permission (Claude Code's `PermissionRequest` hook over the hook bus), the question waits in the cockpit instead of only in the terminal. A card in the corner says who asks, what (the command, file or page), how risky it is and how long it waits; answer with “Einmal”, “Diese Sitzung”, “Immer in diesem Raum” or “Nein”, with J / N on the keyboard, by voice („ja“, „nein“, „immer“), from the phone (owner link only) or in the chat. The first answer counts. “Im Terminal” hands the question back to the CLI's own dialog. Without an answer the request is refused after the deadline (10 minutes, Settings → Freigaben) and the agent is told why. Rules kept per project folder are listed in the settings and can be forgotten one by one; every decision is written to the audit log.
- **Charts (Pro):** 15 chart kinds (area, stacked, scatter, heatmap, treemap, sankey, waterfall, radar, gauge, calendar …), several series, a source required; wrong data is refused with a friendly reason.
- **Board care (Pro):** “Aufräumen” is a suggestion with a preview — groups, merging duplicates, shorter texts — taken per group, with “Vorher” to compare and undo.
- **Slides (Pro):** the assistant builds real slides from the board's cards (title, big number, chart with text, comparison), drawn with ECharts, with speaker notes in the presenter view.

### Changed
- **Leaner assistant prompt (Pro):** the operator's long board rules come with its first board change instead of the system prompt (38 % smaller); large source files split into smaller modules without changing behaviour.

## [0.6.0] - 2026-12-17

### Added
- **Updates by themselves:** the cockpit looks for a newer version on GitHub 20 seconds after the start and every 6 hours and offers it in a calm bar — “Jetzt neu starten” fetches the signed installer, running sessions stop as on a normal exit (resumable after the restart), the new version starts. “Später” waits for the next one; Settings → Updates shows the version, “Jetzt suchen” and the switch. Releases are signed when the updater key is set as a repository secret (docs: release workflow).
- **The quick-chat bar can do more:** text you copied (Ctrl+C) or a picture in the clipboard goes along with one click (“Kopierten Text mitschicken”, without a question it asks “Was ist das?”); the scissors open Windows' snipping and the part of the screen comes along; files dropped on the bar too. Under an answer: “Einfügen” pastes it into the program that was in front before, “Kopieren” copies it. The speaker reads answers to the bar aloud in two sentences; the magnifier searches earlier conversations.

## [0.5.1] - 2026-12-17

### Added
- **Dev servers in view:** what an agent leaves running in the background (`python -m http.server`, `npm run dev` …) shows as a chip “1 Dev-Server” in the status bar — port, program, session, “Öffnen” and “Stoppen”. Only processes of a cockpit session are listed or stopped: below the agent by parent chain and start time (a reused process id never counts), or – for servers started detached like `(python -m http.server &)`, whose shell is already gone – started after the session, running in its folder and without any window (so a `code .` or browser opened from there is never touched). Closing a session or the cockpit ends them, also the `python` of the Python Install Manager, which used to escape and keep running.
- **Live page knows its server (Pro):** a browser card on `http://localhost:<port>` says “Server läuft” or “Server aus”, with “Starten lassen” (asks the assistant) and “Neu laden” once it is back.
- **Form card (Pro):** the assistant asks for real details (prices, opening hours, address, texts) with a card you fill in right on the board; drop a photo or logo on it; “Übergeben” hands everything over in one click.
- **Keywords card (Pro):** words as calm chips — a click copies one, add or remove by hand; the command centre's “Stichworte” zone starts with one.
- **Palette by hand (Pro):** add, change and remove colours on the palette card (Ctrl+Z undoes each step).
- **Moodboard (Pro):** a new frame layout that packs pictures and cards as a wall, keeping each picture's shape; the command centre's design zone uses it. Mind maps are joined by real arrows; a card added to a mind map gets its arrow by itself.
- **Empty board offers the command centre (Pro)** with one click.
- **The command centre keeps its order (Pro):** every new card finds its zone by itself — named by the zone's title or id, next to a card in it, or by its kind (a task into the plan, a form into the open questions, a palette into design) — instead of opening new sections beside the frames; the first real card in a zone clears the template's placeholders.
- **The live page remembers how it looked (Pro):** when the page looks different from the last picture, the card keeps it (the last five) and says “geändert 14:32”; the clock button shows the earlier looks on the card. A phone button shows the page 390 px wide, in its own phone layout.
- **Drop files into the chat:** drag files from Explorer onto the chat view; they become attachments of the next message.
- **Interface language of its own:** Settings → Appearance → “Sprache der Oberfläche” (like Windows, Deutsch, English). Spoken words and what the assistant writes keep the voice language; before, the voice language set both.
- **Quick starts in an empty pane:** “Projekt erklären”, “Code prüfen”, “Tests schreiben” start a session in the open project with that task.
- **The palette (Ctrl+K) finds more:** tasks, pins and – from three letters – past conversations; every page is reachable from it.
- **Voice pace:** “Ruhig · Normal · Schnell” sets the five pause values at once; the single values are under “Feintuning”.
- `scripts/check-free.mjs`: runs the CI of the open-source edition (without `./pro`) locally before a tag.

### Changed
- **Tidier sidebar:** two groups, “Täglich” and “Verwalten”, 10 entries instead of 14. Usage is a tab of Accounts, Loops & templates of Tasks, Pins of History, Security of Settings — palette, shortcuts and voice commands still lead there.
- **Settings in two levels:** on top what everyone needs (appearance and language, AI programs, voice, notifications, updates, Pro); the rest under “Erweitert”, which names its sections and remembers whether it is open. “Preise einstellen” opens it at the prices.
- **Own confirm dialogs** in the cockpit's look instead of Windows boxes: the question as title, details below, Enter / Esc, risky actions with a red button.
- **New session remembers the account** you chose last, also after a restart (Ctrl+N, Enter).
- **The release checks itself:** the release workflow runs the type check, the frontend and the backend tests before it builds an installer.
- **In a terminal, Ctrl+W, Ctrl+P and Ctrl+N belong to the shell;** the cockpit's actions are on Ctrl+Shift+W / P / N there.
- **Quieter assistant (Pro):** long answers fold after three sentences (“Mehr”); news of agents that needs nothing from you no longer asks for a next step; its working agreements (agent.md) can no longer override the short way of talking (a starter agent.md asked for “Done · Verified · Next” lines). Spoken “keeping you posted” lines are off by default (the instant “Okay.” stays).

### Fixed
- The reading-size preview at far zoom stays inside the board (it stuck out on the left).
- The two-finger hint goes away after the first scroll or pan, or by itself after 20 seconds.
- **A live page leaves its picture on the card again (Pro):** the picture shown while the page steps aside (a menu over it, zooming, another board) was never taken — the card said “Seite lädt …” instead.

## [0.5.0] - 2026-12-16

### Added
- **Chat:** a plain AI chat at the top of the sidebar for everyone who just wants to ask — conversations on the left, answers as bubbles with Markdown, copy and read aloud, dictation, attached files, stop. Settings for account, speed (fast · balanced · thorough), answer length, tone and reading aloud. Each conversation runs as its own Claude or Codex session in `~/.ai-cockpit/chat` (no pane, no sidebar entry) and goes on after a restart; when the AI asks for permission, “Ja / Nein / Ansehen” right in the chat.
- **Quick-chat bar over every program:** Ctrl+Alt+Space shows a slim chat field bottom centre above the taskbar, over whatever program is in front — type or dictate, the answer appears above it; “Größer” shows the whole conversation, “Im Cockpit öffnen” jumps into the chat, Esc hides it. Shortcut and “show at start” in the chat settings.
- **“Los geht's” — first start in three steps:** AI program found? (else the install line to copy and “Erneut suchen”) → account logged in → ask in the chat or pick a folder and start an agent. A chip “Einrichtung 1/3” in the status bar until everything is set; the empty workspace shows the next step instead of a dead end. The tour is down to five steps.
- **Quieter assistant (Pro):** the operator acts first and says in one sentence what changed; it asks only before something irreversible or costly, then as a quick choice; no closing questions, no “Shall I …?”, typed answers at most three sentences. Up to three one-click suggestions under its last answer (never delete, merge, push or stop).
- **Project command centre (Pro):** “Mit Vorlage beginnen: Projekt-Lagezentrum” — or just tell the assistant you want to build a website — lays out the project like a wall in an investigation room: the running site in the middle (a browser card that may now show your own dev server on `http://localhost:<port>`; web search and pop-outs stay closed to local addresses) and calm zones around it: Plan (Kanban), Ideen, Mindmap, Stichworte, Design & Farben, Entscheidungen, Offene Fragen, Quellen. The tidiness hint now counts per zone.
- **Colour palette card (Pro):** swatches with names; a click copies the colour value.
- **Boards with a method (Pro):** three new shapes — Kanban (state and column belong together: tick a task and it moves, drag it and its state follows; the heading says “4 von 3” when too much is in progress), data project (CRISP-DM) and argument (the answer first). Their sections stand there even when empty.
- **Boards within boards (Pro):** a card that leads to another board shows what is behind it — its result in a sentence, its sections, open questions, tasks done — and “Eintauchen →”. Inside, the way back is at the top, every level one click.
- **Knowledge folder (Pro):** “Ordnen → Wissensordner” makes real folders in the project (`.cockpit/wissen/`). Put notes and tables in; the cockpit reads their heads (no model, no tokens), writes a one-line-per-file map and a small ontology, and draws them on the board “Wissen” with their connections — stated ones and inferred ones (`kunden_id` ↔ `kunden`), marked as such. Agents look at the map first and read only what fits; the file being read lights up.
- **Data Agent (Pro):** “Data Agent fragen” on a card answers a question from the knowledge folder. Watch him on the board “Wissen”: numbers show which files he opened and in which order, the rest steps back, with the effort in (estimated) tokens. A note worth keeping is only proposed; your click files it.
- **One hand per agent (Pro):** whoever writes on the board has a pointer of its own with face and name; Jana's no longer jumps to an agent's cards. A hand fades after five quiet seconds.
- **Take back one agent's work (Pro):** “Änderungen von Codex der letzten 10 Minuten zurücknehmen” — in “Wer hat das gemacht?”, on the actor's layer chip, in the palette, or by asking Jana. Only that one's changes go; a card someone else changed after stays. Undo now survives switching boards and restarting the app (the last 60 steps per board).
- **Agents on every board (Pro):** an agent keeps writing on its own board while you open another one, or on any board of the project it names; several agents on several boards at once, nothing lost, the board in front of you stays smooth.
- **Who made what (Pro):** every assistant and agent has a lasting name and colour, which you can change. As soon as several work on a board, each card wears its maker's face; show only one's cards in the layers (L), or ask a card “Wer hat das gemacht?” for its history.
- **A section that grew too big offers itself a board of its own (Pro):** only on your click. One card stays, leads there and says the result; Ctrl+Z takes back both boards, “Karten zurückholen” works later too.
- **Knowledge folder, more files (Pro):** Excel sheets with their fields and Word text are on the map and readable for agents; PDFs show title and page count. The board “Wissen” follows its folder by itself, and files dropped on it are copied into the topic they land on.
- **Agents' findings reach their board even while another one is open (Pro):** cards, result and “done” no longer get lost when you look elsewhere.
- **Reading card (Pro):** a paragraph in full on the board, wide and in larger type (card menu “Als Lesekarte”).
- **Agents see all boards as one flat list (Pro):** tools `board_map`, `board_read` with `board` (reads another board without opening it), `knowledge_map`, `knowledge_read`.
- **“Nicht gespeichert” on the board (Pro):** a board that could not be saved says so until it is.
- **Plan → Los (Pro):** a plan on the board runs as agents. Every step card gets its own coding agent in its own worktree; arrows give the order, steps without one between them run side by side (at most 3 agents at once). A step starts once the steps before it are green (tests and a second review passed), on top of their branch. The cards show each step's state (waiting, running, being checked, green, red, merged), with „Übernehmen“, „Nochmal“ and „Trotzdem weiter“; a bar above the board shows the overview before „Los“, then pause, cancel and „Alles übernehmen“. Starting and taking over wait for your yes (enforced by the cockpit); after a restart a running plan is paused; no new agent starts above a quota use you set (90 %). The assistant says once at the end how it went (tool `plan_run`). Green steps are committed on their branch; two green branches that would conflict are marked on both cards (checked with `git merge-tree`, nothing is touched); at the end a card sums up every step. How many agents at once: Mission control → „Plan → Los“. „Anhören“ tells the plan before it starts and how it went (two voices, made from the run), „Vorher/Nachher“ shows what changed on the board since it started; a card says when its agent needs you, and what is being checked.
- **A chat field that grows (Pro):** the assistant's input grows with what you write, up to about a third of the window, and scrolls beyond that. It empties the moment you send; pressing Enter twice sends once.
- **Go on with another account (voice, Pro):** when the assistant's usage limit is used up and another Claude or Codex account has quota, it offers „… ich kann sofort mit Codex weitermachen – sag einfach ja“; on yes it moves there and sends your last request again — the board stays as it is. Never without your yes.
- **Pick up where you left off:** after a restart or a crash a banner names the agents that were running („2 Agenten liefen beim Beenden“) with „Alle fortsetzen“ and „Einzeln ansehen“. Nothing resumes without the click.
- **Sections by hand (Board 3.0, Pro):** drag a section's heading to put it elsewhere (a marker shows where it lands, one undo step); a pencil on hover renames it. Several selected cards resize together.
- **A stop key that works everywhere (voice):** Ctrl+Alt+Shift+Space silences the assistant from any program at once — speech, waiting phrases, the open microphone — and ends the conversation; when nothing is going on it mutes / unmutes. Changeable in the Voice tab.
- **A second source for pictures:** when Wikimedia has hardly anything that fits („green pig“, „robot cooking“), Openverse (Flickr and other open collections) is asked too; the card names where the picture comes from.
- **Log in while the account works:** the login dialog names the account's running sessions and offers to stop them and log in, instead of a raw error.
- **`scripts/install-local.ps1`** updates the installation you actually run (Pro build, licence server from `-LicenseUrl` or `ROBS_LICENSE_URL`, a database backup first).
- **Whiteboard (Board 3.0, Pro):** align and distribute a selection, card colours, bring to front / send to back, lock a card (no drag, resize or delete), arrows from all four edges, snap guides while dragging (Alt turns them off) — in the card menu, the palette and with shortcuts.
- **Better pictures:** the picture search prefers Wikimedia's reviewed quality photos when their title names the motif, then the plain results.

- **Double-click edits** every text card (note, idea, question, hypothesis …); Space or „Groß lesen“ still opens the read view.
- **„Mausrad zoomt (wie Miro)“** in the command palette: the mouse wheel zooms around the pointer, the touchpad still pans.
- **Noise stays out of the conversation:** Whisper's typical inventions on silence („Untertitel der Amara.org-Community“, „[Musik]“), lone filler sounds and cut-off fragments no longer start a turn of the assistant.
- **Web without asking (Pro):** a choice in the assistant's form says what the operator may do on the web without a permission prompt, from its next start: always ask (default), search only (WebSearch), or search and read pages (WebFetch too). The form says what it risks (a page with hidden instructions could put board content into an address it opens), and that pages and web cards it puts on the board load without a question either way.
- **„Warum wartet das?“ (diagnosis):** a line under the assistant's chat (Pro) says why the session waits or what it does — starting, does not come up, waits for your approval (and for what), quota used up until when, working, may hang (a minute without output or signal), crashed with its exit code, ready. Opened, it shows what the cockpit knows: state, last signal, what is on its way, the terminal's last lines — and copies it as a report without private data. New command `session_diagnose`.
- **Every message's way (journal):** the cockpit records what becomes of each message you send a session — queued, typed into its terminal, arrived (the CLI began a turn with it), answered — in a new `journal` table (kept 90 days, setting `journalKeepDays`). The chat (Pro) says why a message still waits and for how long („liegt seit 40 s in der Warteschlange: … startet noch“), shows ✓ typed and ✓✓ arrived, the ✓✓ in colour once answered, with the whole way as tooltip. A message that never got its answer — the app or the session ended, a restart cut it off, an error ended the turn — stays in the chat with „Erneut senden“. A restart (also a model switch) hands what waits to the new process and types again what was typed but did not arrive, unless the conversation shows it did.

### Changed
- **Large boards move more smoothly (Pro):** only the cards in view are drawn and moving the view no longer redraws them.
- **The assistants page speaks German (Pro):** gallery, assistant cards and the whole editor (roles, characters, personality dials, voice, engine, supervisor, buttons and messages) follow the language setting — German by default, English with „en“. A new test looks for user-facing text fixed in English in the parts that are already translated.
- **Less noise from your agents (Pro):** news of agents that finish close together reaches the operator as one message instead of one turn each — gathered for 30 s after the first (setting „Neues von Agenten sammeln“: at once, 10 s, 30 s, 1 min, 2 min). What needs you (a decision, a failure) still goes out within seconds and takes the rest along. When you are looking at an agent's card on the board (it or its result selected), the card lights up instead.
- **Sessions the cockpit starts refuse messages from other Claude sessions** (Claude Code's cross-session messaging): such a message could open a dialog in a terminal nobody is looking at, and the session would seem to hang. The setting `claudeCrossSession` (accept / hold / refuse) changes it.
- **The sidebar, the command palette and the overview speak German** unless the voice language is English, like the rest of the app's German texts.
- **The overview, workspace, tasks, review, pins, loops and every dialog speak German too,** as do the heads-up window, the voice overlay, the shortcut sheet, the command palette and the account chip. The tour uses the new German names.
- **The voice page speaks German too:** voices, effects, sounds, spoken commands, the wake-word test, the log and the hotkey checks. The voice and recognition hints from the catalogue are shown in German, and the shortcut sheet says Strg and Umschalt.
- **A crew is one story:** while other agents of a crew still work, the news of one that is done waits for the rest (five minutes at most); its card shows the result at once. Questions and failures still come right away.
- **Your operator now starts on Sonnet 5.5** unless you gave it a model of its own. *Fast start* (Haiku) is still there as a switch, now off by default.
- **You always see which model your operator thinks with** — also in a narrow window and while it sleeps. For a big task (tidying the whole board, a deck, big research) the cockpit itself asks once whether to switch to a bigger model.
- **Sessions start again when the CLI sits in a folder with a space.** If Claude Code or Codex was installed through npm below such a folder (for example a user name with a space), a session whose name had a space ended the moment it started.
- **Claude sessions report what happens at once.** With a recent Claude Code, its hooks reach the cockpit over its local server instead of starting a small process each time, so a message's arrival, the end of a turn and an approval request show up within a few hundredths of a second. Older versions keep the previous hooks. The setting `claudeHttpHooks: false` switches back.
- **A model switch no longer cuts off an answer.** It now also waits for a message that was just typed or has arrived, and a message written while a session restarts is taken once it runs again instead of being refused.
- **Cards the agents create follow your language.** The operator is told to write cards, titles and answers in German unless the voice language is English, whatever language the events come in.
- **Accounts, usage, history, security and settings speak German too,** as do the status bar, the sidebar's project and session lists, the charts and the Pro license card. English stays one setting away (voice language „en“). The test for text fixed in English now lives in the main app and covers these views.

### Fixed
- **“Do you trust this folder?” with Claude Code 2.1:** its cursor starts on “No, exit”, so a plain Enter ended Claude. The cockpit now reads the dialog and moves to the answer you chose: the chat trusts its own empty folder by itself, the assistant's room shows “Ja, vertrauen / Nein” for a new project folder, and the chat's “Ja” picks yes. A dialog of a process that has ended no longer shows as a question.
- **Chat answers are not agent events:** a chat conversation never pops up “ready for your next command”, is not read out as an agent, gets no tasks or tests and is not a target for voice routing (“weiter an alle”); only its permission questions show up.
- **A database that cannot be opened** (locked, broken) used to end the app without a word; now a message says what happened and what to try.
- **Settings for a first start:** appearance and the AI programs first (✓ found / ✗ not found with the install line, the path folded away), licence and whiteboard further down; “update from the source folder” only where that folder exists. “Neue Sitzung” without an account or project offers “Konto hinzufügen” and “Ordner wählen”. The wake word and texts use the operator's name instead of a fixed “Atlas”. Remaining English words in the palette and cheat sheet are German.
- **Messages sent in quick succession are no longer lost:** the cockpit no longer types a new message into the terminal while the previous one still sits unsent in the CLI's input box; it waits until the CLI took it.
- **Auto-continue after a usage limit no longer replaces a message you queued meanwhile:** your message goes first and continues the work.
- **Switching boards no longer loses the last changes (Pro):** every board keeps its own save. The board you leave is written at once (a change on the next board used to cancel its pending save), a board is read only after its own saves are through, and nothing is written while a board is still loading — the assistant is told to try again in a moment instead of writing onto a board that is not there yet.
- **Switching the assistant's model no longer leaves it silent:** a switch (say from Haiku to Opus) restarts the CLI, which asks the terminal where its cursor is and waits for the answer. The cockpit's terminal now answers, so the restarted assistant comes up instead of waiting forever.
- **Nothing you write while the assistant starts or restarts gets lost:** messages wait until it is ready (with 30 s of grace) and go along when it restarts; the room shows „Startet …“, says in plain words why a message waits (not started, a dialog in the terminal, text typed but not sent) and offers buttons when it does not come up.
- **Agents on single cards (Pro) start in folders without git** and write only into their own frame.
- **The waiting bubble shows only your words (Pro):** a cockpit event that went along in the same turn appears as a note („Cockpit → assistant: news from your agents“), no longer as your message.
- **Agent cards and their arrows speak German (Pro),** and the assistant's pointer stays on its own cards while agents write on the board.
- **Real charts from the assistant (Pro):** the board tool for new cards now describes the fields for charts (real numbers with their source), tables and lists of records, so the assistant draws a chart instead of writing the numbers into a note.
- **A permission question is not the end of a task:** an agent asking for your OK moved its task to “review” as if it were finished. It stays running until the turn is over.
- Reading a page read the older of two pages opened side by side; it now reads the one opened last (or the card named with `card`).
- Light theme: the knowledge graph's controls and the demo stage follow the theme (the graph's starfield stays dark on purpose).
- Your own drag or resize during the assistant's round is its own undo step (it could merge with the round).
- A card you resize inside a section stays there at your size; the section's frame follows it. A quick choice that receded leaves no gap.
- The microphone's follow-up time was never saved (the backend refused the setting); the Voice tab now has it, the welcome delay, a clear „muted“ banner, and no duplicate settings.

## [0.4.2] - 2026-11-17

### Added
- **Quick choice on the board (Board 3.0, Pro):** for small matters of taste the assistant puts 2–4 short chips on the board and goes on with its own pick right away. After a few seconds the card shrinks to one faint line; hover brings it back, a click on another option tells the assistant to change it (only when it differs), × removes it.
- **Pictures side by side:** pictures that follow each other in a section stand in a row (three at most); two picture cards with the same words show two different pictures.
- **A calmer notification bubble:** compact cards with ×, „Clear all“, gone by themselves after a few seconds (longer only when something needs you), at most three at once, the window only as large as what it shows, the orb hideable, light theme.
- **No more „Moment, gleich“ when nothing can come (voice):** when the assistant's usage limit is used up, its login expired or the provider is down, it says so once and plainly — „Mein Kontingent ist aufgebraucht. Ab 2:20 Uhr kann ich weitermachen.“ — the waiting phrases stop, the conversation ends, and new sentences are not queued to be carried out hours later.
- **The board like a whiteboard (Board 3.0, Pro):** every card and frame has handles to drag it larger or smaller (pictures keep their proportions, Shift switches that, a double-click on a handle resets it); a selection moves together; Shift + drag draws a selection rectangle, Ctrl+A selects all; Ctrl+C / V / D copy, paste and duplicate cards with their arrows; Alt + arrows nudge; the middle mouse button pans.
- **Log in where the accounts are:** the login button on the Accounts page opens a dialog with the steps, the CLI's login terminal inside it and „Open login in private window“; it notices by itself when the login worked. No more switch to the Workspace.
- **Closing and reopening:** closing the window ends the cockpit (a hidden notification window used to keep it alive, so it could not be started again until it was ended in the Task Manager); it asks first when agents are still working; the window's size and position are remembered.
- **A conversation that ends (voice, Pro):** „Ne, das passt so“, „fertig“, „danke, das war's“, „alles gut“, „tschüss“ no longer go to Atlas as a new request — they end the conversation at once, with a soft sound, and nothing is sent. After an answer that asks nothing, the microphone stays open only for a short follow-up (5 s, „voiceFollowUpMs“; 0 = not at all) and then rests quietly, without „Standby.“; after a question it waits as before. Atlas answers a command in one sentence, asks no questions out of politeness, says one or two words when you are content, and stays silent when the microphone caught words that were not for him.
- **The name by its sound (wake word):** „Yana“, „Janna“, „Jahna“, „Hey Jana“, „Okay, Jana“, „So, Jana …“ wake Jana — Whisper writes a short name differently from one time to the next, so the name now counts by how it sounds, with a greeting or filler word in front. The name is checked at the first short pause instead of after two seconds, and the name alone is answered without a second listening pass.
- **„Mach die Karte kleiner“ (Board 3.0, Pro):** a card's size by word — smaller, bigger, small, normal, large, „ganz groß“ or a factor; it keeps its proportions and the camera shows it. „Die Karte“ without a name is the one you selected, point at, or Atlas touched last.
- **„Mach mir ein neues Board und füge ein Katzenbild ein“ (Board 3.0, Pro):** Atlas now finds pictures himself. A picture card only says what it should show (`find`: „cute kitten“); the cockpit looks for a free photo on Wikimedia Commons, puts the best one that loads on the card and notes who made it and its licence — no address needed, no guessed links, no sketch instead of a photo. And a new, empty board is one step (`board_open` with `new`): a board of that name with cards stays untouched, and „ein neues Dashboard, komplett von vorne“ means exactly that — an empty board, not a page of numbers from somewhere else.
- **The big view grows out of the card (Board 3.0, Pro):** Space (or „Groß“) no longer just fades the big view in: the card grows out of its place on the board into the middle, on the same spring as the camera, and its evidence comes in around it. Going deeper, the next card grows out of the piece you clicked.
- **„veraltet?“ for pages (Board 3.0, Pro):** a page card now remembers when its page was read. „Info“ shows it („Gelesen: vor 41 Tagen“) and, after a month, asks quietly „veraltet?“; „Neu laden“ reads the page again, and what Atlas wrote about it stays. The card itself stays as it is.
- **„Folgen“ (Board 3.0, Pro):** when you move the board yourself while Atlas works, his new cards no longer pull the camera back to them. The capsule then offers „Folgen“: one click and the camera goes to where he works and follows again. The next round follows from the start. Atlas' pointer glides on the camera's spring too.
- **Slides that build themselves (Board 3.0, Pro):** when you present, the cards of a section fly from their places on the board into a slide: rows shaped for the screen, in reading order, clearly larger than the tall column they stand in. On the next slide they fly back and the next section's cards come forward; when the talk ends, everything is where it was. The board itself never changes. Cards that already sit well, a chapter with its own layout and the overview stay put.
- **Presenter view (Board 3.0, Pro):** „Referentenansicht“ in the slide bar (or the palette) opens a window of its own, on the second screen when there is one. It shows the slide you are on with what to say, the next slide with its cards, the time since you started and the clock. „Weiter“, „Zurück“ and „Beenden“ there (or ← → Esc) steer the presentation; the window closes when the talk ends.
- **Start from a template (Board 3.0, Pro):** after you pick what a board is for, „Mit Vorlage beginnen“ lays a few cards that ask what belongs on a board of its kind, each in its section — for a decision „Was entscheiden wir?“, „Option A“, „Option B“, „Unsere Empfehlung“, „Erster Schritt“. Fill them in yourself or ask Atlas: he fills a template card in right away (it is no suggestion on your card). The checklist does not count an empty prompt as done.
- **The demo starts with a decision (Board 3.0, Pro):** „Zeig mir, was du kannst“ opens a new first tab, „Demo · Entscheidung“ — Nordlicht Shop's checkout in sections from the question to the next step, with numbers, the finding, two options with their sources, the recommendation and the result in one sentence. Every part its recipe asks for is there. The film opens on it.
- **Cards say what is missing (Board 3.0, Pro):** every card family says calmly when it has nothing to show yet („Noch kein Wert“, „Noch keine Antworten zur Auswahl“, „Leer – Doppelklick zum Schreiben“). A page or picture that cannot be fetched says so with its site and „Erneut versuchen“ instead of a raw error as its text or a shimmer that never ends. What Atlas wrote about a page stays readable.
- **The crew works live on the board (Board 3.0, Pro):** research agents on Claude or Codex put each important finding on the board as soon as they have it, as cards in their own crew frame next to their question. They get only the tools for that (read, add, change their own cards, link them), cannot touch anything else, and do not interfere with Atlas' round.
- **Easier to hit:** the smallest controls on the board (a task's status circle, the dot on an unlabelled arrow, „Gesehen“) got a larger invisible target of about 28 px. They look the same.
- **Readable for everyone:** the quiet secondary text on the board now meets WCAG AA (at least 4.5:1) in dark and light. A test keeps every text colour on cards and canvas at that level. A glossary (`docs/GLOSSAR.md`) fixes the words the cockpit uses.
- **What is this board for? (Board 3.0, Pro):** an empty board asks, with seven chips (Entscheiden, Vergleichen, Fehlersuche, Planen, Ideen sammeln, Recherche, Verstehen). Your pick shows its sections and stays, even when your question would suggest another kind. Without a pick, the board still takes its kind from your question.
- **The board by keyboard and screen reader (Board 3.0, Pro):** Tab / Shift+Tab and the arrow keys go from card to card in reading order (section by section, top to bottom), Home/End to the first and last card. Enter edits, Space opens the card large, Delete removes it (undo brings it back). A card off screen or too small comes into view. A screen reader hears every card reached („Zahl, Abbruchrate, 68 %, von Atlas“), gets the board as sections with their cards, and hears when Atlas is done.
- **The camera on a spring (Board 3.0, Pro):** camera flights start at once, never swing past the target, and keep their momentum when the camera changes course mid-flight. With „reduce motion“ the camera goes straight there.
- **Briefing (Board 3.0, Pro):** „Teilen → Briefing (eine Seite)“ puts the board on one calm page to pass on: the result first, the recommendation, the key numbers, what was found (with source and confidence), the options, what is still open, the next steps with their status, and the sources. It is ready to print on A4 (Ctrl+P makes a PDF). Also in the command palette, and Atlas can make it when you ask.
- **See where Atlas looks (Board 3.0, Pro):** the cards Atlas is reading right now (a section, a few cards, a word) get a fine rim in his colour for a few seconds, without any glow.
- **„Im Gespräch erwähnt“ (Board 3.0, Pro):** a selected card shows under „Info“ the sentences in which Atlas talked about it in the chat. A click brings the chat forward at that answer, which lights up once.
- **History (Board 3.0, Pro):** the board rewound. Every round is a step: Atlas' whole round, and your changes once you pause. Under „Info → Verlauf“ a slider plays the board back. A past step shows slightly muted and can only be looked at. The bar on top says when it was and who did what („Atlas · 8 neu“) and offers „Wiederherstellen“ (one undo step) and „Als neues Board“; Esc goes back to now. Up to 40 steps per board, kept next to the board.
- **Suggestions instead of overwriting (Board 3.0, Pro):** when Atlas wants to change, move or remove a card you made on his own, the change waits under the card as a suggestion („Atlas schlägt vor: Titel kürzen ✓ ✗“). ✓ makes it your change (undo takes it back), ✗ lets it go. When you told him to change exactly that card, it happens at once. With several suggestions at once, a bar on top offers „Vorschau“ (the board with all of them applied), „Alle übernehmen“ and „Alle verwerfen“.
- **Recipes (Board 3.0, Pro):** every board shape knows what a good board of its kind holds. A decision has a recommendation and at least two options, each backed by evidence. In research every finding has a source and every hypothesis a confidence. A plan has a goal, steps and risks, and an explanation has an example. „Info“ shows it as a calm checklist under „Aufbau“: open points take you to the cards, and „Atlas ergänzt das“ hands the rest to Atlas. Atlas gets the same list from his board check before he ends a round.
- **Atlas does what you tell him (Board 3.0, Pro):** what you can do in the cockpit with mouse, keyboard or the command palette, Atlas can do when you say it. „Zoom raus“, „näher ran“, „auf 50 %“, „geh zu den Zahlen“, „weiter nach rechts“, „wähl die aus“, „zeig mir das groß“ move the camera, the selection and the big view. „Schieb das zu den Erkenntnissen / neben die Hypothese / in den Rahmen“ moves cards. „Mach daraus eine Aufgabe“, „Kreis drum“, „weg mit dem Pfeil“, „klapp das zu“ rebuild the board. Every command of the palette works by word too, in German or English („räum auf“, „rückgängig“, „Röntgenblick“, „als PowerPoint“). Every view of the cockpit opens by word („öffne die Konten“). Atlas now runs commands in the terminal and searches the web himself when you ask, and does bigger code work himself when you say „mach du das“. He asks once only before something that cannot be undone and that you did not say outright. Atlas also knows how far you have zoomed in. New board tools: `view`, `card_move`, `board_ops`, `command`; `link` can remove an arrow.
- **Atlas works live on the board (Board 3.0, Pro):** the cockpit runs its own local MCP server (127.0.0.1, a key per session) and Atlas gets board tools — plan, read, what changed, add / update / remove cards, arrows, sections, show, „Kurz gesagt“, a board check, a picture of the board, a question to you as a choice card. Cards appear while Atlas researches instead of all at once at the end; your question stands as the first card the moment you ask (0.5 s on an empty board); a capsule shows Atlas' plan and „Fertig · 13 Karten · Ansehen“. Every tool runs through the same checked board ops as before; undo takes back Atlas' whole round. With the tools on, the snapshot sent to Atlas has one line about the board instead of up to 2,200 characters.
- **Board 3.0 foundation:** design tokens, a card gallery, visual comparison tests and a performance baseline (`pro/scripts/visual.mjs`, `perf.mjs`).
- **Error messages in plain words:** backend errors in the German room read as a helpful sentence with the next step („Die Sitzung läuft gerade nicht – starte sie zuerst.“).

- **A calm Atlas room (Board 3.0, Pro):** one 44 px header (Atlas and what it is doing, the board switcher in the middle, model, how much it talks as a menu, a round „Sprechen“ button, ⋯) instead of the big header, the talk bar and the tabs row over the board. The **board switcher** („Bereich › Board ▾“) finds a board as you type, starts a new one with Enter, shows what is new on the others and opens the overview.
- **„Info“ next to the chat:** the inspector — for a selected card its kind, section, text, details, origin, source, connections (as sentences) and tags; with nothing selected the board: its result, its sections (a click goes there) and the legend. **„Crew“** holds the agents and the terminal.
- **Sticky section headings:** zoomed in, a section's heading stays at the top while its cards are on screen.
- **Selection bar and card menu:** a selected card gets a small bar (Ask · Agent · Large · ⋯); everything else is in the card menu (⋯ or right-click). The 8-button bar that appeared when hovering is gone.
- **Space opens a card large** (like Quick Look): the selected card — or, in the overview, the card under the pointer — with its evidence around it and, for notes, its whole text and details; Space closes it again. The big view now fits the board area instead of shrinking (next to the chat its text was about 9 px).
- **Focus and context:** select a card and its arrows light up in the accent colour with what they mean („stützt“, „verursacht“ …), the cards they reach stay clear and everything else steps back.
- **Point and say (Pro):** the card under your pointer goes with what you say or type — „Was bedeutet das hier?“ while pointing at „~48 %“ and Atlas answers about that card. A card you left a moment ago still counts (you moved to the mic); with „das hier“, „diese“, „this“ even one from up to two minutes ago. The card rings once so you see Atlas got it.
- **Cards come forward as they are named:** in a spoken presentation the cards of a slide wait in the background and each comes forward the moment it is named — picture and word at the same time, like a keynote build. When the talk ends (or is cut short) all are there; without a voice nothing waits.
- **X-ray (hold Alt):** every card says where it comes from — who made it (you, Atlas or an agent), how old it is, its site or file, how many sources back it, how sure a hypothesis is — and a claim of Atlas' with nothing behind it gets an orange dashed ring and „Annahme“. Also in the command palette; a short list of these moves is in „Info“.
- **A voice from the card's side:** when Atlas names a card, his voice comes softly from that side of the screen (at most 45 % to one side, best with headphones; Voice → „Voice from the card's side“).
- **Atlas tells it so it sticks:** a hook first, one idea per slide, numbers made concrete, never reading out a card, a strong end — in the presentation brief, the board tools and the persona; the board check flags numbers without their meaning („48 %“ with nothing that says what it means).
- **The board takes the shape of the question (Pro):** a board no longer forces every topic into the columns of a decision. Asked „Wie funktioniert die Tabby-Zeichnung?“, it reads *Worum es geht · Das Wichtigste · its own chapters · Beispiele · Grenzen & Irrtümer · Quellen* — no „Optionen“ or „Entscheidung“ on a topic that has none. Seven shapes: Verstehen, Recherche, Vergleichen (one section per candidate side by side), Entscheiden, Planen, Ideen sammeln, Fehlersuche (Problem · Spuren · Vermutungen · Befunde · Ursache · Lösung). The board picks it from your question; you change it under **Info → Aufbau** or in the palette („Aufbau: …“). Older boards stay as they were.
- **Sense, not schema:** a chapter is one topic, so its cards stand in one block (the core first, its sources last) instead of being cut into „Erkenntnisse | Entscheidung“ inside „Genetik“. Atlas hears right away when an arrow says nothing (an arrow to the chapter a card is in, „supports“ into a web page, the same relation twice) or when a key fact is drawn as a decision, and fixes it. An agent's result stays below its agent instead of landing among the topic's findings.
- **Think aloud (Pro):** say „Ich denk mal laut“ (or the palette's *Laut denken*) and just talk. Every thought lands on the board the moment you say it, sorted by how you said it, in your words, as your cards: a goal to the goal, a question or a worry to the open questions and risks, „wir müssen …“ to the next steps, „wir nehmen …“ to the decision, and an idea where the board's shape puts ideas (on a plan: „Ansätze“). Long pauses to think do not end it. „Fertig“ says what is still missing („Es fehlen noch ein Ziel und ein nächster Schritt“). No quota.
- **Sketch → clean:** on your own pen drawing, the card menu has „Atlas zeichnet es sauber“. Atlas looks at it and puts a clean version next to it: real cards with arrows for a flow or structure, a clean drawing otherwise. Your drawing stays.
- **Test me (Pro):** *Präsentieren › Teste mich*, the palette or by voice („Teste mich“, „Frag mich ab“). A calm panel asks a few questions on the board: what it recommends (against its other options) and which value is right for its numbers (with believable wrong values). After each answer you see at once whether it was right, and the camera flies to the card that proves it; at the end, „3 von 4 richtig“. It costs no quota and puts no cards on the board. Atlas can write its own questions too.
- **Critic in red:** a claim's card menu has „Atlas greift an: Was spricht dagegen?“. Atlas looks for real counter-evidence, puts it next to the card with red „widerspricht“ arrows and corrects the card if needed. If nothing serious speaks against it, he says so honestly.
- **Before/after a round of Atlas (Pro):** „Was ist neu?“ in Atlas' capsule (or the palette, „Was hat Atlas geändert?“) shows what the round did, like tracked changes. New cards get a green ring, changed ones an orange ring with what changed („~9.000 € → ~7.500 €“, „erledigt“, „Text“), and removed ones a dashed shadow where they stood. A bar reads „Atlas' Runde · 2 neu · 2 geändert · 1 entfernt“, and **Rückgängig** takes the whole round back in one step. Moving cards around is not counted as a change. Esc closes it.
- **Living numbers (Pro):** a number card can be computed from other number cards, like a cell in Excel („Umsatz = Käufe × Warenkorb“). The numbers it is made of get a slim slider. Move one and every number that depends on it recomputes and glides to its new value. The card shows its formula in words („= Besucher × Quote“), Info shows the calculation with every input, and the X-ray calls it „berechnet“ instead of an assumption. Atlas models a calculation instead of writing its result; a loop or an unknown name is shown, not hidden. The whole move is one undo step.
- **An arrow while Atlas speaks (Pro):** when Atlas says how two cards connect („[[a]] führt zu [[b]]“, „… weil [[b]] …“), his pen draws the arrow between them with its meaning („verursacht“) and lets it fade. Two cards merely named together get no arrow; an arrow the board already has is drawn in its own meaning and direction. On a new slide it waits until the slide's title has gone.
- **Layers (Ebenen, Pro):** **L** (or *Ansicht › Ebenen*) opens a calm bar above the dock: *Alles · Belege · Aussagen · Offenes · Von mir · Von Atlas · Crew*, each with how many cards it holds. Pick one and the rest steps back; Esc brings everything back. **Offenes** shows what is not settled yet: open questions and choices, unfinished tasks, hypotheses in between, and Atlas' claims and numbers that nothing backs (the X-ray's „Annahme“). By voice: „Zeig nur das Offene“, „nur die Belege“, „zeig wieder alles“.
- **The board as a conversation (Pro):** *Präsentieren › Als Gespräch* tells the board like a podcast you can listen to without looking. A guest asks what a listener would ask („Worum geht es?“, „Gibt es Zahlen dazu?“, „Erzähl mir von *Genetik*“, „Wenn ich mir nur eins merke?“), and Atlas answers with the cards. The camera goes to every card the moment it is named, and the subtitles show who is speaking. The guest gets a second installed voice that sounds different (else Atlas' voice, pitched up). It is made from the board, so it costs no quota; Atlas can also write the dialogue itself („erzähl es als Podcast“). The next line is prepared while the current one plays, so the voices answer each other without a pause. Esc ends it; muted, it runs as subtitles at reading speed.
- **The board as PowerPoint (Pro):** *Präsentieren › Als PowerPoint* (or the palette, or Atlas: „als PowerPoint“) writes real, editable slides. You get a title slide with the result, the whole board as a picture, then one slide per section and chapter in the order they stand. Numbers come large, charts and tables are native PowerPoint charts and tables, and sources are links. A single thought is set as a statement slide, the deck closes with „Kurz gesagt“, and what to say goes into the speaker notes (every card in full, its details and how the cards connect). You choose where it goes. Until the next build the file lands in Downloads.
- **Info lists the chapters too:** the sections and chapters in reading order, as they stand on the board.
- **Ghost cards — Copilot for the board:** Atlas' next step („Soll ich die Primärstudie suchen …?“) stands below the board as a translucent card. **Tab** takes it (also in the empty message field) and Atlas sets to work, **Esc** wipes it away for this answer. It stays readable at every zoom and keeps clear of the cards.
- **docs/BEGEISTERUNG_ANALYSE.md:** what makes a seeing, speaking AI exciting, what great presentations and great tools (Excel, PowerPoint, VS Code, Photoshop, Figma …) do, and the prioritised plan in three waves.

### Changed
- **Big boards are fast (Board 3.0, Pro):** a board of 300 cards and 400 arrows opens in 0.3 s instead of 2–4 s and moves at 60 frames per second instead of 9–25 (measured on mains power). Moving the board no longer recalculates the style of every card on each frame, the world is its own layer, and the arrows are routed with the same result at a tenth of the work (a test compares every arrow with the old way).
- „Dieses Board nach Abschnitten ordnen?“ only appears on boards whose cards lie loose — no longer on a crew board, a dashboard or a board in chapters, where arranging would take their order apart.
- Cards glide on the same spring as the camera when they are moved, tidied or fly into a slide.
- Arrows are easier to see in light mode: every arrow now has at least 3:1 contrast on the canvas (WCAG 1.4.11), in light and dark alike; a test keeps it that way.
- Recipes apply to boards built in sections only. A dashboard, a crew board or a freely laid board no longer shows a checklist that does not fit it.
- Effects belong on the stage: the aurora over the board and the comet trail behind Atlas' hand show only in the demo and while presenting. At work the status capsule says that Atlas is working.
- Atlas now runs terminal commands and web searches himself when you ask, and changes files himself when you say „mach du das“. Bigger code work still goes to coding agents in their own worktree.
- One status capsule at the top centre shows what Atlas is doing (its plan, the step, „denkt nach …“); the note about selected cards stands above the message field, with „Aufheben“.
- The board's tools sit in a dock at the bottom centre with the zoom; the board's title and „Kurz gesagt“ stand at the top of the board like a document heading (the „Was du siehst“ panel and the zoom bar are gone).
- The tool chips under an answer and the line under Atlas' name say what Atlas does with the board („legt Karten an“, „prüft das Board“); section headings in the overview shrink to fit instead of being cut; the „Done / Verified / Next“ footer is recognised even when sources follow it.

### Fixed
- Atlas puts short answers on the board too (a few cards and „Kurz gesagt“) instead of a Markdown table in the chat; tables in chat answers render as tables.
- The placeholder „Atlas bereitet vor …“ stays until Atlas' first real card (the pinned question no longer ends it) and keeps clear of the board's title.
- Permission notes read „Atlas braucht deine Freigabe für die Websuche“; the header and the capsule say „Braucht dich“ and stop the moment you answer; after an answer the header says „Bereit“.
- Card names in older answers no longer go blank after switching boards; long messages to Atlas are kept in full (up to 2,000 characters) instead of being cut at 300.
- In the big view an arrow pointing at the card reads from the card („kommt von Zusatzkosten“) instead of „führt zu“ over the card it comes from; long titles wrap instead of being cut.
- Camera moves no longer hang while the window is in the background (they go straight to the target); section names in the overview share one size.
- Presenting tells sections and chapters in the order they stand on the board (chapters used to come after all sections).
- „Ja, mach das“ also comes for one proposal with two words for it („… zu bestätigen oder zu korrigieren?“); only a real choice („Zug oder Auto?“, „…, oder die Preise prüfen?“) has none.
- The voice no longer ends a sentence at „ca.“ or „z. B.“ („Durchschnittlich ca.“ – pause – „70 % …“).

## [0.4.1] - 2026-10-14

A tidier Atlas room: sections you can rename and move, a compact header that gives the board
the height, and the board fully in English in English mode.

### Added
- **Rename and move sections on the board (Pro):** double-click a section heading to give it your own name („Erkenntnisse“ → „Was wir wissen“), the ‹ › arrows next to it move it one step left or right — its cards go along, Ctrl+Z undoes it. Atlas can do the same when asked (`{"op":"lane"}`).

### Changed
- **The board speaks English in English mode:** entity kinds (Organisation, Technology …), relation words in the card zoom, the crew view and the card zoom's hints follow the room's language — also in the board picture and the saved web page.
- **Status notes on the board** („1 ausgewählt …“, „Atlas denkt nach …“) moved to the bottom right above the zoom bar, so they never collide with the welcome card at the top.
- The app tour's spotlight uses a calm accent ring instead of a glow.
- **A compact room header:** Atlas' header is about 95 px instead of 160 (smaller face, name and line in one block, the „Missionszentrale“ line moved into the name's tooltip) — the board gets the height.

### Fixed
- Card names in an answer's footer („Als Nächstes“) stayed empty when the answer was about another board than the open one; footer and answer now share the same card references and refresh once the project's boards are loaded.

## [0.4.0] - 2026-10-12

Atlas, the AI operator you talk to, with a structured whiteboard (Board 2.0), presentations that
follow its words, natural offline voices, a ribbon toolbar, touchpad zoom that works, free
Copilot accounts and much more. The first part of 0.4.0 (until 2026-10-05) is listed further
down.

### Added
- **„Klang“ for the Supertonic voices:** Schnell · Ausgewogen · Beste (4 / 5 / 8 denoising steps) in the Voice tab — a quicker first sentence or the finest sound.
- **Card references in the chat belong to their board:** every operator answer remembers the board it was about (from the snapshot or its own board switch); `[[g1]]` shows that board's card, a click opens it there — before, an older answer pointed at the open board's `g1` (`pro/src/chatRefs.ts`). References to cards that are gone no longer show as bare ids.
- **After a big build the camera steps back:** six new cards or new cards in three sections in one turn → at the end the whole board is shown, like a presenter showing the whole picture first (`overviewAfterTurn`).
- **English crew view:** progress, „Merge all“, review badges and the agent card's steering buttons follow the room's language.
- **Atlas presents like a person in a meeting (Pro):** a board in sections is presented section by section (long ones in parts of four cards), and the slides follow the talk — when Atlas names a card (`[[id]]`) that is on another slide, the presentation moves there by itself. While presenting the stage is calm: toolbar and board tabs step aside, only the slide bar stays. The persona learned the presenter's rules: the result first, „stell vor“ → present section by section, „warum? / Belege?“ → show it on the board (spotlight, supports/contradicts arrows, corrected cards), one truth on the board (move instead of duplicating). Findings and plan: docs/ERLEBNIS_ANALYSE.md.
- **Answer footer in the chat (Pro):** the „Done / Verified / Next“ lines at the end of an answer become a small footer — „Erledigt · geprüft“ folds open, the next step stands as a suggestion with a „Ja, mach das“ button on the latest answer (`pro/src/answerReport.ts`).
- **Resizable assistant panel (Pro):** drag the edge between the board and Chat/Mission/Terminal; double-click resets it, the width is remembered (`pro/src/SideSplitter.tsx`).
- **„Dieses Board nach Abschnitten ordnen?“:** older boards offer the new order once (one click, undoable) instead of moving anything silently.
- **Board 2.0 — a structured whiteboard (Pro):** the board has a grammar now (`pro/src/boardGrammar.ts`, brief in docs/BOARD_DESIGN.md): sections stand as columns from left to right in the order a project lead runs a decision — Ziel & Kontext · Quellen · Zahlen · Erkenntnisse · Optionen · Offene Fragen · Entscheidung · Nächste Schritte — each with a calm panel and its number, heading and count. Every card of the operator goes into its section (`"zone"`, or derived from its kind), stacked top to bottom (chains in arrow order, a step's prompt right below it), a tall section continues in a second column; a new topic opens an own chapter to the right (`{"op":"section","title":"…"}`), the operator's frames are chapters with sections inside; docked pages take their section's full width. Cards you placed, moved or resized stay where they are; new cards keep clear of them. `{"op":"layout"}` / „Aufräumen“ puts an older board into sections.
- **Connectors that carry meaning:** arrows run orthogonally with soft corners through the gutters, around cards and section headings (`pro/src/edgeRoute.ts`), fan out where several meet one side; a label only where the operator wrote one, a relation shows in the line (green „stützt“, red dashed „widerspricht“); no sparks.
- **Text never leaves a card:** German hyphenation (`lang="de"`, `hyphens:auto`, `overflow-wrap`), long words broken in the height model and in the board picture (`wrapWords`), cards as tall as their text up to a limit, then „mehr ›“.
- **Natural German voices — „Stimmen-Engine“ in the Voice tab:** Supertonic 3 (local, ten natural voices — five male, five female — one download of ~415 MB, checksum-pinned; ONNX Runtime loaded at run time from the cockpit's own copy) next to Piper, and Microsoft Azure voices (Seraphina, Florian, HD, Katja, Conrad) as an explicit cloud opt-in with your own key (checked before it is stored, DPAPI-encrypted, never shown or logged; a cloud voice is never picked automatically). Each sentence goes to the engine in its language (Supertonic and the multilingual Azure voices read English too); Azure gets speed and moods (Conrad „cheerful“ for good news). When Supertonic or Azure fails (offline, quota, key), that sentence is spoken by the local Piper voice, with one notice. Research and measurements in docs/VOICE_LANGUAGE.md („Bessere deutsche Stimmen“): all ten Supertonic voices understood word for word by Whisper where Piper misheard „Rob“, „Dashboard“, „Codex“.
- **One control bar in the assistant's room (Pro):** „Sprechen“ / „Gespräch beenden“ as the primary action with the conversation's state (Hört zu · Versteht · Denkt nach · Spricht), „Unterbrechen“ while it speaks, a segmented voice control **Stumm · Kurz · Normal · Alles** (one click sets voiceMuted / voiceSpeakWhen / voiceBrief; Ctrl+Shift+M and the spoken / typed controls land on the same segment), the model chip and „Aufwecken“ / „Schlafen“ on the right, edit / workspace / terminal / voice settings in a quiet „⋯“ menu. Narrow rooms show icons with tooltips; fixed widths keep it from jumping. Replaces the scattered header buttons, the separate mute icon and the second „Sprechen“ at the chat input (dictate + send stay).
- **Free-tier accounts: GitHub Copilot CLI and Antigravity CLI** (research in docs/PROVIDERS.md — the free Gemini CLI login and Qwen OAuth ended in 2026). Copilot is a full provider: isolated profiles (`COPILOT_HOME`), „Log in with GitHub“, the GitHub login name read from its `config.json`, live status / activity / answers / context % from its own `session-state/<id>/events.jsonl`, resume by id, a `session.error` 429 becomes „rate-limited“ (failover can move the work); `GH_TOKEN`/`GITHUB_TOKEN` are kept out of its sessions so the profile's login counts. Antigravity (`agy`, Gemini CLI's successor) runs with its one profile (login in the system keyring), status from the screen, Google API keys kept out so it stays on the free login. Approval levels are deliberately not mapped to their allow-all switches — these agents ask before tools.
- **„free“ badge and tiered account choice:** free-tier accounts carry a „free“ badge (Accounts, new-session dialog); crew research members take a free account first, the operator can send simple tasks there with `"provider":"free"`, code work and reviews stay on Claude / Codex (work done for free is reviewed by Claude); the snapshot marks free accounts for Atlas.
- Screen detection knows free-tier limit messages („You've reached your rate limit“, `RESOURCE_EXHAUSTED`, „quota exceeded“, „out of AI credits“); GitHub's device-login page and Google sign-in can open in the private login window.
- **„Anderes Konto“ on a failed agent (Pro):** an agent stuck on an error gets a chip on its card that restarts the same task in the same worktree on the best other account (another provider first after a model error, never an account that failed recently); partial work in the worktree is kept and the new agent continues from it.
- **The operator shows what a card rests on (Pro):** while it explains, `{"op":"zoominto","id":…}` opens the card's evidence view („off“ closes it) — verified live: asked about the hypothesis, Atlas explained it and opened its evidence by itself. Same-titled pieces in the evidence view show their entity („#OpenAI“, „#Google“).
- **A partner, not a tool (Pro):** „Was als Nächstes?“ in the board caption — the operator looks at the board and puts 2–3 concrete next steps on a choice card, the one it recommends first (verified live). Spoken: „was ist neu?“ (a briefing of what changed since you were last here), „was jetzt?“, „öffne das Board …“, „nächster / voriger Tab“.
- **„Übernehmen“ on a diff card (Pro):** an agent's reviewed changes go into the project with one click (after a yes) — its agents in the worktree are stopped, the branch is merged, the task is closed.
- **The command palette finds cards on every board** of the project („Andere Boards“), not only the open one.
- **Frames tidy themselves:** an AI frame with five or more cards dropped in without places is laid out as a grid.
- **Crew dashboard (Pro):** when the operator sends two or more agents off in one answer, the cockpit gathers them in one calm frame by itself — the live crew, tests and build on top, then one row per agent with its card, its changes and its result (they land in its row) — instead of cards all over the board. When all are done the operator is told once and fills the frame's „Crew-Ergebnis“ card, citing the agents' cards.
- **Crew progress at a glance (Pro):** a crew frame's header shows one dot per agent (working / needs you / done) and „2/3 fertig“; the operator's snapshot carries it too.
- **A research crew folds away (Pro):** once the operator's summary stands in the „Ergebnis“ frame, the raw crew frame (with its pages) folds into one compact card; the consolidation message names each agent's result card so the summary can cite it.
- **Steer one agent from its card (Pro):** „Anweisung“ (a new instruction, taken as soon as it is ready) and „Stopp“ (after a yes) on every running agent's card; „Nochmal“ on a finished one — its task prefilled to correct, sent to it again (restarted in its worktree when it was stopped); its old review counts as stale and a new one runs when it is done.
- **Crew card for its own crew (Pro):** the live Crew card inside a crew frame lists only that crew — finished and stopped members too, with their state and „2/3 fertig“.
- **Review verdict on the diff card (Pro):** a calm „Review ✓ / ✗ / läuft / alt“ badge next to an agent's changes (a click shows the review); in a crew frame the review card sits at the end of the agent's row. On a failed review, „Befunde zurück“ sends its findings to that agent as a new round (restarted in its worktree when it was stopped).
- **„Alle übernehmen“ (Pro):** once every member of a code crew is done and no review runs or failed, the crew frame's header offers to take all changes over — confirmed once, merged branch by branch, stopping at the first conflict with a clear message; merged diff cards turn „übernommen“. A stale review (the agent ran again after it) blocks it until the new review is in. Afterwards the project's tests run once on the main tree and the header shows „übernommen · Tests ✓ / ✗“ (red tests are reported to the operator); when all is well the dashboard folds into one calm card „Crew: alles übernommen ✓“, opened again with „Aufklappen“.
- **Cited cards light up (Pro):** when the operator's answer is read rather than heard, the cards it cites with [[id]] glow together as it arrives; the persona asks for brief citations when answering from cards.
- **What changed since you last looked (Pro):** opening a board — or coming back to the window after ten minutes or more — the cards that are new or changed since then wear a soft halo with a small „neu“, which fades once the card has been on screen for a moment (or you click it). One calm line says „3 Karten neu seit deinem letzten Blick · Zeigen“; when more than nine cards (or nearly the whole board) changed it says „Viel Neues: … · Zeigen · In 30 Sekunden“ once instead of glowing everywhere. A board redrawn from its source glows only the cards that really changed.
- **Where to look next (Pro):** at most one card breathes gently, three times, then rests with a faint ring — an agent that needs you, a choice card waiting for your answer, red tests or build, a watch that rang, an agent that just finished, the answer to what you asked (in that order). Clicking the card (or × on the line) settles it; when the card is off screen the line says „Als Nächstes: … ›“ and flies you there. Quiet while presenting, filming, drawing or in the spotlight.
- **Briefings that fit your time (Pro):** „gib mir 30 Sekunden“, „was ist neu, ganz kurz“, „erklär mir das Board in fünf Minuten“, „Kurzfassung“ — the briefing keeps to the time (about 2.2 spoken words a second: one or two sentences, the three main points, or chapter by chapter), short ones without new cards, and names the cards new on this board with [[id]] so they light up. Also „In 30 Sekunden“ in the welcome-back banner and the palette.
- **„Quelle geändert – aktualisieren?“ (Pro):** a file or data card notices when its file changed since it was read (checked every 15 s while the board is open); one click reads it again and the card glows as changed.
- **A heat map of the project (Pro):** in the overview every tile warms calmly with how much changed on its board since you last looked (border, glow, a light wash — nothing new stays as it was), and lists „Was sich geändert hat“ in at most three lines („Chart: Preise 2026“, „+ 4 weitere“); the briefing gets those lines too.
- **The operator says where to look (Pro):** `{"op":"look","id":"…","why":"…"}` makes a card the one to look at next (after an agent that needs you, before everything else, for three hours; `"id":"off"` takes it back). „Als Nächstes: …“ is said once — at the end of a „was ist neu?“ briefing, or by itself when you come back in a voice conversation; „Wo soll ich hinschauen?“ flies there and says why.
- **Changes stay visible from far away (Pro):** zoomed out, new cards keep a bolder halo and are not counted as seen yet, and a frame holding new cards glows with „3 neu“ (folded frames show the count at any zoom; during a summary the frames still say where the news is).
- **The board as a web page to pass on (Pro):** „Als Webseite speichern“ (toolbar and palette) saves the open board as one calm, self-contained HTML file — title, caption, a picture of the whole board, then its chapters in reading order with every card (charts as small SVGs, tables, hypotheses with their confidence, choices, sources as links, details folded behind „mehr“, folded frames folded). Read-only: no scripts, nothing loaded from elsewhere, local paths reduced to file names, card ids left out. Opens in any browser, prints cleanly.
- **The board on your phone (Pro):** while the phone remote is on, its page gets a „Board“ tab — the open board, live and read-only (it refreshes a few seconds after the board changes and keeps your place), the operator's latest answer on top and a line to message it. The operator is listed first among the agents with its answer cleaned of its action block; messages from the phone reach it marked „[Vom Handy]“ so it answers short.
- **QR code for the phone remote:** „QR code“ next to the link in Settings shows the link as a code for the phone's camera (on request only — it carries the key).
- **Agent failures are seen:** when an API or CLI error ends an agent's turn — a model the account may not use („The 'gpt-6.1-sol' model is not supported when using Codex with a ChatGPT account“), login expired, provider overloaded, network down — the session gets the new status „error“ with what went wrong (from Codex's rollout `task_complete.error`, Claude Code's `StopFailure` hook, else the error line on screen for CLIs without those signals). A red dot, the error on the agent's card and in Mission Control, „1 Fehler“ in the crew frame's header, a notification, and „Als Nächstes“ points at it. A limit stays „rate limited“ with its own recovery.
- **The operator hears about a failed agent once (Pro)** — with the error and a concrete fix (another model / account, log in again, wait and continue) — and asks before acting. One automatic step only when clearly safe: a first turn that failed on the model or the login, with nothing answered and nothing changed in its worktree, moves once to another logged-in account (for a model error the other provider) in the same worktree; its board card and crew frame follow.
- **„Seit du weg bist“ (Pro):** while you are away from the cockpit window the crew keeps working, and one digest says what happened in at most six calm lines, the most important first — an agent stuck on an error, an agent that needs you, a question waiting, red tests or build, „Crew fertig – 2 Änderungen warten auf dich“, „Atlas und Scout sind fertig“, what is new on the boards, who still works (nothing at all: „Nichts Neues, seit du weg bist“). The same lines show in three places: at the top of the phone page (while the remote is on and you are away; gone when you are back), in the welcome-back banner (back after ten minutes or more with news, or at start-up after four hours — a click on a line flies to its cards), and in the „was ist neu?“ / „In 30 Sekunden“ briefing.
- **One push while you are away (Pro):** once you have been away longer than the push minutes in Settings, the digest's news („Crew fertig – 2 Änderungen warten auf dich“, below it „Atlas ist fertig“) go out as one push through the existing push address — each thing once, at most one push every eight minutes, failures and limits as before. Off without a push address; „One short digest while you are away“ in Settings turns it off (then the old „is waiting for you“ push comes back).
- **What changed, as a film (Pro):** „Abspielen“ in the „N Karten neu“ line and in the welcome-back banner — or spoken „spiel ab, was neu ist“, „zeig mir, was sich geändert hat“ — plays only the cards that changed, one by one and close up, in reading order (the newest twelve at most).
- **News dots on the tabs (Pro):** a tab whose board holds cards new since you last looked at it wears a small calm dot (the count in its tooltip, no numbers on the bar); checked when the tabs change, when you come back to the window and every minute, reading only boards saved since you looked.
- **Account health:** an account whose turn failed on the model or the login is remembered (with the message and the time) until a later turn on it answers. For six hours new agents, crew members and reviewers — and the recommended account in „New session“ and the limit failover — go to another account as long as one works (never no choice); the operator's snapshot marks it „avoid“, and when it asked for that provider it hears why it got another. Its card in Accounts says „⚠ Model not available — …“ with the fix (the profile's own `config.toml` `model = "…"` / `settings.json`, never edited by the cockpit) and „Try again“; logging in again clears a login failure.
- **The cockpit's own model per account:** with a model failure the account card suggests another model from the account's catalog — „Use for cockpit sessions“ passes it to every new session on that account that picks no model of its own (agents, reviewers, New session); „Back to the CLI default“ undoes it. Your CLI config stays as it is.
- **The operator's own turn failing is seen (Pro):** it cannot tell you itself — its chat shows a calm bar above the input with the error and the fix („Edit Atlas“ / „Accounts“), and one toast per failure reaches you wherever you are („Open Atlas“).
- **Entity clusters at the farthest zoom (Pro):** zoomed far out (below 30 %), cards that share an entity (a tag or an entity card's name) and lie near each other read as one soft region with one name and a count — „Anthropic · 5 Karten“ — like a map names a region instead of its streets. At most seven, a card in one at most, none that only repeats a frame, no label over a frame's name; a region holding changed cards glows with „N neu“. A click on the name flies there; a double-click on a card from far away flies to it.
- **Zoom into a card (Pro):** „Hineinzoomen“ (the magnifier on a card, Z, „Belege“ on its page, the palette, or spoken „zoom in die Karte …“, „zeig mir die Belege zu …“, „was steckt hinter …“) shows the card large in the middle with its evidence around it — what supports or contradicts it on the left, its sources and quotes above, what it leads to on the right, where else it comes up on the project's other boards below — at most nine pieces, the rest one click away. A click on a piece goes one level deeper (a breadcrumb back; Esc, „zurück“ or „raus“ step back), a piece from another board opens there. Nothing is stored; the board stays as it is.
- **The first five minutes (Pro):** Atlas in one click — while there is no operator, the Assistants page opens with „Atlas – dein Operator“ and „Atlas starten“ (on a logged-in Claude account first, then Codex; „Erst anpassen“ opens the editor as before; without a logged-in account it says so and leads to Accounts). Atlas's empty board says „Probier es“ with three one-click requests that go to Atlas like typed messages — „Erklär mir dieses Projekt als Board“ (with a project folder; in a git repo also what was worked on last) or „Plane etwas mit mir“ (without one), „Mach mir ein Dashboard“ (live accounts, agents, tasks), „Recherchiere mit einer Crew“ — then „Atlas ist dran – gleich erscheint es hier“ until it draws; later empty boards keep the three as small chips. „Kurze Tour“ (also in the board's palette) points in five calm steps at the chat, the board, the crew („Mission“), boards and overview, and „Talk“ — a soft ring and a small card, skippable, remembered. One quiet hint „Lern Atlas kennen“ after the core tour while no operator exists, and one line in the empty workspace. Palette „Erste Schritte wieder zeigen“ brings it all back. Texts follow the voice language (German by default).
- **„Zeig mir, was du kannst“ — a built-in demo (Pro):** one click on the empty board (or in the palette) opens a showcase at zero quota — no agent, no AI turn — as its own workspace „Demo“ next to your boards: „Demo · Recherche“ (three entities, a hypothesis with evidence for and against and a source, the timeline folded), „Demo · Dashboard“ (three KPIs, two charts, a sortable data grid) and „Demo · Crew“ (a finished crew of three — agent cards, their changes with +/− and „Review ✓“, the „Crew-Ergebnis“, the raw results folded). All real cards, calm (5–9 visible per board), every caption saying it is invented example data. A guided film of about 80 seconds plays right away — each board builds itself, the camera glides to what is said, subtitles throughout and the voice when voice output is on; Esc or „Anhalten“ stops it, „Film abspielen“ plays it again. A small bar on the demo's tabs says „Beispieldaten · keine echten Agenten“, and „Demo entfernen“ deletes its tabs and workspace and goes back to the board you came from. Recall, backlinks, the knowledge graph and briefings leave the demo out unless you are in it; demo agent cards show their finished state instead of a terminal.
- **The demo for anyone — by voice, by Atlas, on stage, in English (Pro):** say „Atlas, zeig mir, was du kannst“ / „zeig mir die Demo“ (opens it with its film), „spiel die Demo ab“, „präsentier die Demo“, „Demo anhalten“, „Demo entfernen“ — or ask Atlas, which opens it itself (`{"do":"demo"}`, with „present“, „film“, „stop“, „remove“; never waits for an OK). „Präsentieren“ (on the demo's bar and in the palette: „Demo präsentieren“) plays the film full screen for an audience: every bar and the side panel hidden, the sentence large and calm at the bottom, a quiet progress line with one segment per step, „Esc · Beenden“; at the end a closing card „Das war Robs AI Cockpit — jetzt mit deinem Projekt“ with „Atlas starten“ (the demo goes, you are back on your own board, Atlas wakes — or, without one yet, the Assistants page to meet Atlas), „Nochmal ansehen“ and „Schließen“. With the voice language English the demo is English: „Demo · Research / Dashboard / Crew“ with the same cards, places and timing in natural English, the film's eleven sentences, the bar and the closing card; a demo in the other language is replaced, and the film always speaks the language of the demo that is there.
- **Phone keys that expire:** the phone remote's key now has a lifetime — 8 hours, 24 hours (default) or 7 days, chosen in Settings („Key lifetime“) — and Settings says until when it works („Key valid until Fri 18:30 (in 5 h)“). „New key“ is always there (also while the remote is off) and swaps the key on the running remote without a restart; the old link stops at once. An expired link gets a calm page on the phone, „Link abgelaufen – scanne den QR-Code neu“ (an open phone page switches to it by itself); in its last two hours the phone's header says „Link bis 18:30“. A key from before keeps working for the chosen lifetime from the first start.
- **A view-only link for colleagues (Pro):** „Create view-only link“ in Settings makes a second key with its own QR code — it opens only the open board with the operator's answer, live and read-only: no message line, no agent list, no „Seit du weg bist“. The server enforces it (the key gets the board page and its title only, sending is refused with 403), it expires like yours and „Revoke“ stops it at once.
- **„Seit du weg bist“ on the phone's Board tab too (Pro):** compact at the top of the board (hide with ×; it comes back when something new happens). Tapping a line — there or on the Agenten tab — scrolls the phone's board page to the card it is about (folded chapters open), with a short ring around it.
- **Boards that are laid out, not dropped (Pro):** the operator's new cards are placed by the board's structure (autoLayout.ts) — linked cards as a diagram from left to right (evidence in one column right before the hypothesis it supports, prompts below their step, long chains wrapping into rows), unlinked cards grouped by kind (numbers in a row, charts side by side, sources together) with one size per kind, frames sized to their cards, everything on a 10 px grid in reading order. The user's cards and cards with coordinates never move; „Aufräumen“ uses the same layout. The operator is told to leave out x/y. Cards are as tall as their text (no empty bodies); everything packs into one compact block as wide as the widest part (entities as a context row above the diagram, small groups beside or under it), groups in a row grow so every row ends at the same right edge (a dashboard: numbers, charts, then table and notes). The layout check also names arrows that run through cards.
- **Arrow labels never sit on a card (Pro):** a label stands on its arrow where no card is — nor its buttons above nor its tags below (middle first, then a little before or after), shortened with „…“ when there is no room whole, the full text as tooltip; diagram columns leave room for their labels, and an arrow that skips a column is led around the card standing in it (edgeLabel.ts, also in the operator's picture). The camera keeps every card it follows fully in view, with the cards linked straight to them (a source leading into the evidence) while they stay readable, the hypothesis first when not all fit; a context row sits right on top of the diagram; a new frame around cards already on the board hugs them.
- **Line charts draw their line with „reduce motion“ on**, and the picture the operator sees draws lines, entities as on the board and no text outside a card.
- **„Wann spricht Atlas?“ — one rule for everything the cockpit says (Voice tab → Spoken answers):** „Nur wenn ich frage“ (default) speaks the answers to what you said (Talk, wake word, dictation — including the follow-up round after it read something) and, when something truly needs you (an agent asks for a decision, a failure, red tests after a merge, a watch you set), one short sentence, once; everything else stays silent text. „Wichtiges auch melden“ adds the agents' results (finished, review verdict, crew done) and „Als Nächstes“ in one sentence each, and the welcome-back briefing; „Alles vorlesen“ is the old behaviour. It governs the operator's answers to events and typed messages, answers in a voice conversation, other agents' answers and „braucht dich“ calls, the welcome-back briefing and „Als Nächstes“ (speakPolicy.ts, unit tested). Slides, the demo film, reading a page, reminders and the status report are things you start yourself and speak as before.
- **Eva, a third German woman's voice** (`de_DE-eva_k-x_low`, 20 MB, pinned like every voice), and „Amy · Deutsch mit Akzent“ as a choice for German text with an English voice (Amy reads German herself — understandable, strongly American; she then also says German fillers). Measured with Piper → local Whisper on two German sentences: Kerstin the clearest (stays the automatic choice for Amy, 1.12× higher to match her), Eva close — only names and English words misheard (matched at 1.06×), Ramona more slips; the many-speaker German „mls“ voice was unintelligible and is not offered.
- **Chart labels that never overlap (Pro):** axis labels fit their bar's slot — as they are, on two lines, or at an angle with „…“ (full text as tooltip), thinned out when there are very many; value labels only where they have room; a pie gets a legend of its largest slices and „+n weitere“ (chartLabels.ts, also in the picture the operator sees).
- **The camera comes close when the operator talks about cards (Pro):** cards it names ([[id]] spoken or written, point) are shown together at a readable zoom; new cards are brought into view with readable titles even from far out; a long way steps back halfway and comes close again; after a spoken explanation the camera returns to where you were — unless you moved it yourself (camera.ts).
- **Clearer cards (Pro):** title with what the card is (one calm word; the id only on hover), text clamped to whole lines with „mehr ›“ for the rest, the source under a card („Quelle: …“, a click goes there), the operator's tiny sizes raised to a readable card. The layout check names long titles, untitled cards, cut chart labels, cards in no reading order and cards too small to read.
- **Mute with one click:** a speaker button in Atlas's room header and in the voice bar, Strg+Umschalt+M, or the Voice tab („Stumm“, `voiceMuted`, kept across restarts) silences every spoken output — answers, fillers, callouts, briefings, the presentation. Only the output: everything still arrives as text (the cards an answer cites light up as for a read answer), and the microphone, „Sprechen“ and the wake word keep working, so you can say „sprich wieder“.
- **Tell it how much to talk — spoken or typed in the chat:** „sprich erstmal nicht“ / „sei still“ / „psst“ / „mute“ mutes (one soft sound, no sentence), „du darfst wieder sprechen“ / „sprich wieder“ unmutes („Okay.“), „sprich weniger“ / „nur das Wichtigste“ → „Nur wenn ich frage“ plus short answers (two sentences, `voiceBrief`, „Kurz fassen“ in the Voice tab), „sag mir alles“ / „sprich mehr“ → „Wichtiges auch melden“, „lies alles vor“ → „Alles vorlesen“; English too, also after the wake word („Atlas, sei still“). A toast confirms each change. Only whole short sentences count — „sprich mit dem Agenten über …“ stays a message (speechControl.ts, checked before every other voice command).
- **Never feel a wait:** while it works on what you said, it says what it is actually doing — „Ich suche kurz im Netz.“, „Ich lese gerade bei MDN nach.“, „Ich schau mir den Code an.“, „Ich lass kurz die Tests laufen.“, „Ich baue die Karten auf.“ — from its live tool activity, the first ~2.5 s in, then at most one line every 6–8 s (calmer after 45 s), never the same line twice; only with nothing to report a light filler („Ich bin noch dran.“). It stops the moment the answer starts, and stays silent when muted (progress.ts).

### Changed
- **Card bodies in the calm Board 2.0 look, and a light board (Pro):** every colour of the board is a token now (`--b-*` in `src/index.css`, dark by default, light with the app's light theme — „Hell“ or „Wie Windows“ on a light Windows), and the card bodies, sections, frames, connectors, toolbar, tabs, caption and zoom panels, menus, the command palette, the overview, the reader and the zoom-into view use them instead of fixed `text-white` / dark backgrounds. Charts: bars and line in the one accent, pies in the accent, two tints of it and greys with a hairline between slices (the exported picture uses the same palette), values in tabular figures. Numbers: 32 px, tabular, no gradient or glow. Tables: a header over a hairline, 18 px rows as the layout sizes them, number columns right-aligned, „+n weitere“ instead of half a row. Hypothesis: a thin meter in the accent (green confirmed, red rejected), a small pill instead of the rubber stamp. Choice, search, calculator, code (Xcode colours dark/light), diff, tests, crew list, entity faces, web, topic, watch and the data grid calm too — no neon, no glows; colour only for status and meaning. Text next to a meter, number or picture gets whole lines only (`linesIn`, `tableFit`, `numericColumns` in `pro/src/cardText.ts`).
- **The board's toolbar is a ribbon (Pro):** instead of ~30 unlabelled icons in one row, six named groups — **Hinzufügen** (Gedanken: Notiz, Idee, Frage, Hypothese · Arbeit: Aufgabe, Prompt, Code, Rechner · Von außen: Websuche, Bild, Link, Datei · „Weitere Kartenarten …“ opens the commands) · **Ordnen** (Aufräumen, Rahmen, Thema) · **Zeichnen** (Stift) · **Ansicht** (Alles zeigen, Hinein-/Herauszoomen, Wissensgraph, 3D-Raum, Vollbild) · **Präsentieren** (Präsentation, Film, Kamera folgt, Folien als PDF) · **Teilen** (Mit Agenten teilen, Automatisch teilen, Als Webseite speichern) — with Rückgängig, Wiederholen and Befehle (Strg+K) always in the bar. Hovering a group for a moment (with a grace period on the way into the panel) or clicking it opens a translucent panel: every tool with its name, one line on what it is for and when, and its shortcut; on/off tools show a switch and their group a small blue dot. Keyboard: Enter/Space/↓ open, ↑↓ move, ←→ go to the next group, Esc closes; touch and pen toggle by tap. Narrow boards (below ~720 px, or when the names do not fit) show only the group icons; panels never leave the board. New on the way: „Datei“ (file picker, same cards as dropping files from Explorer), the link field takes a bare domain (`heise.de` → `https://heise.de`), and the palette gained „Automatisch teilen“ and „Kamera folgt“ (`pro/src/BoardToolbar.tsx`, `pro/src/toolbarGroups.ts`).
- **Board look (Apple-quality restyle, Pro):** system font stack, a type scale on an 8-pt grid, cards with 14 px radius, hairline and soft layered shadows, the kind as a small muted sign instead of coloured borders and gradients, calm frames, translucent toolbar and tabs with monochrome icons, quiet card entrance instead of flash/sweep/sparks (reduced motion respected). The board picture (`{"do":"look"}`, slides PDF, overview, saved web page) is drawn in the same look with sections and routed arrows.
- Atlas thinks in sections: the persona tells it to place cards by `"zone"` and open chapters to the right instead of coordinates; the snapshot shows „Sections (left → right)“ and each card's §section; the layout check no longer calls cards in a section „lonely“ and judges crossings on the routed arrows.
- **German is always spoken by a German voice:** „Amy · Deutsch mit Akzent“ is gone from „Deutsch spricht“ (Amy stays for English); with Supertonic installed, German text of an English voice goes to Supertonic Anna / Max first.
- **No card ids in shared board pages (Pro):** „Als Webseite speichern“ and the phone's board page anchor their cards opaquely (by position in the file, salted per run on the phone) instead of by the board's card ids.
- **The phone pages are locked down further:** the phone remote's own pages now carry a Content-Security-Policy too (only their own script, talking only to the cockpit, framing only the board; they cannot be framed themselves).
- **Live cards speak the board's language:** quota, agents and tasks cards say „übrig bei …“, „1 arbeitet · 0 brauchen dich“, „3 warten auf Prüfung“ (English when the voice language is English).
- **A calmer sidebar:** a reviewer leaves the sidebar once its verdict stands on the review card (or another model took over); it stays in History. A reviewer that failed for good stays visible to look into.
- **The phone remote answers only the home network:** requests from addresses outside private / link-local / loopback ranges are dropped, on top of the secret key; the board page is served with a strict Content-Security-Policy (no scripts, inline pictures only).
- **Live pages sleep:** a page out of sight for two minutes is closed to free memory — its card keeps its last picture and it opens again when you look.
- **Spoken answers skip the report lines:** „Done: … / Verified: …“ stay in the chat, only the next step is read aloud.
- **A dashboard rebuild keeps your own cards** (only the operator's cards are replaced).
- **Moving a card no longer counts as changing it:** dragging, resizing or putting a card in a frame keeps its time, so „new since you last looked“ (the overview's tiles, the glow, the briefing) means what really changed; cards a source refresh redraws unchanged keep their time too.
- **A click into a page on the board is not leaving:** the board's focus going to a docked web page no longer counts as being away (the cockpit asks whether its window is still in front); leaving the window from inside a page, and coming back to it, are still noticed.
- **Calmer first states (Pro):** the operator's empty chat says in one sentence what to do and how to start (asleep: which button wakes it); starting the operator speaks the voice language („Leg zuerst Atlas an“ with „Atlas anlegen“ instead of „Create an operator first: Assistants → New assistant → Role: Operator“, „Atlas ist da“, „Atlas konnte nicht starten: …“ instead of a bare error).
- **One language in Atlas's room (Pro):** the room, Mission control and the board speak the voice language — German by default, English when the voice language is English — instead of mixing both: header „Missionszentrale – sag, was du brauchst, Atlas verteilt die Arbeit an deine Agenten“, status chip „Bereit / Arbeitet / Wartet auf dich / Schläft“, „Aufwecken“, „Sprechen“, „Im Arbeitsbereich“, the chat input, permission bar („fragt“, „Ja / Nein“), action receipts („Auf das Board gezeichnet (3)“, „claude-Agenten im eigenen Worktree starten: …“), Mission control's log, memory and reminders, the operator's toasts and review cards („Review läuft …“), the board's toolbar and card tooltips, the hint line at the bottom, the palette (groups, labels, „Notiz hinzufügen“), the caption panel, the zoom control and the live cards. What goes *to* the operator (results, events, declined actions) stays English for the model; the chat shows „Ergebnisse zurückgemeldet“ / „Neues von deinen Agenten“ in its place. The smoke test clicks the board's buttons by either language's title.

### Fixed
- **Touchpad pinch never reached the board:** Tauri/wry ties WebView2's pinch zoom to the zoom hotkeys, and with those off a precision-touchpad pinch was dropped before the page — now the window's zoom is on (the pinch arrives as Ctrl+wheel and zooms the board) while the app itself never scales: every Ctrl+wheel and Ctrl + / − / 0 is cancelled app-wide, touch pinch outside the board is blocked by `touch-action`. Verified with a synthetic touchpad pinch (board 70 % → 106 %, app scale unchanged).
- **A new question stops the old answer being read aloud;** the „Atlas bereitet vor“ placeholder never covers cards or section headings; arrow labels like „then“ / „dann“ are gone; a frame's description sits in its head instead of loose under it; tags and „↗ other boards“ show only when you look at a card; a task shows one circle (its state), not two; card titles get the full width (kind and id appear on hover).
- **German where the room is German:** chat times („gerade eben“, „vor 5 Min.“), built-in personalities show a German subtitle instead of the model instruction „You are calm …“, the expired-trial message; the room offers „Pro holen“ instead of a wake button that cannot work. The operator's snapshot names the tasks in review (it had only a count).
- **Board zoom that always works (Pro):** a touchpad pinch zooms around the fingers 1:1 and smoothly (all events of a frame applied together — before, every wheel event re-rendered the board), Ctrl/Alt + mouse wheel zooms a calm ~20 % per notch, two fingers and the plain mouse wheel move the board (Shift: sideways) — a fast two-finger swipe was misread as a mouse wheel and zoomed. Over cards, the caption panel and toolbars the board keeps the gesture; a card body or panel that can still scroll scrolls first and a gesture stays with whoever took it (no jumping); overlays (reader, overview, palette, zoomed-in card) scroll themselves without moving the board underneath. A pinch over a page docked on a card zooms the board (the page hands back its pinch and the moves it cannot scroll through WebView2's own message channel, no Tauri IPC); other pinned pages step aside while zooming. Camera flights give way to your fingers, a lost touch no longer blocks the next pinch, + / − / 0 work in full screen (they did nothing there), Ctrl + / Ctrl − zoom the board, the app's own page zoom is off for the window and docked pages. Pure, tested gesture math in `pro/src/gestures.ts`; a one-time hint „Zwei Finger: verschieben · Zusammenziehen/Spreizen: zoomen“.
- **Opening the demo leaves a workspace of yours called „Demo“ alone:** the demo tabs then open without their own workspace instead of replacing its tabs.
- **A reviewer that is still working is not cut off at 8 minutes:** the 8-minute limit applies to a silent reviewer; one that visibly works gets up to 20 minutes before another model takes over.
- **A crew merged one by one closes too:** when the last change of a crew is taken over with its own „Übernehmen“, the tests run on the main tree and the dashboard folds — as after „Alle übernehmen“.
- **Full screen really is full screen:** the board's full-screen mode (and the demo's presentation) carried both `relative` and `fixed`, and the stylesheet order let `relative` win — the board stayed in its box with the sidebar and chat around it. Now only one is set; the stage header and the demo bar count as top bars for the camera, and the stage subtitle sits above the voice pill.
- **„Show everything“ keeps the cards in the open:** fitting the board now leaves out the caption panel (cards go beside or above it, whichever shows them larger) and any bar under the tabs (e.g. the demo's) — before, a frame's last card or its title could sit hidden underneath.
- **The demo film's subtitle no longer vanishes mid-sentence:** with a slow voice a sentence could outlast the board's 9-second subtitle; it now stays until the sentence is spoken.
- **A crew frame's tooltip names its members by their card** when their sessions are gone (after a restart), instead of a session id; a diff card that was never read from a folder no longer offers „↻ refresh“ (it would have emptied the card).
- **Crews after a restart:** members without a running session count as done when their result card stands, otherwise as stopped — the header says „2/2 beendet · 2 gestoppt“ instead of a false „alle fertig ✓“ (before, every crew showed „0/2 fertig“ forever after a restart).
- **Reviews cut off by a restart no longer hang:** a review card still "running" when the app starts (the review chain lives in memory) says „Review unterbrochen“, blocks „Alle übernehmen“, and „Neu prüfen“ starts it anew.
- **Claude agents took your messages for foreign text:** the cockpit handed messages to Claude Code as a paste, which Claude Code now wraps as `<pasted_content>` — and the model then asked for an OK instead of doing what you said (seen live). Messages are now typed in small bursts (line breaks as Alt+Enter), so they arrive as your own words; Codex still gets a paste.
- **A new agent's task got lost in Claude Code's "Claude in Chrome extension detected" question:** the cockpit now waits for that dialog and answers it with the default (browser tools stay off, `/chrome` turns them on), then sends the task (seen live with a worktree agent).
- **No review of nothing:** an agent that finished without any change (e.g. stopped on an error) is not reviewed forever — the operator is told what happened and proposes the next step.
- **One sidebar entry per assistant:** when an assistant gets a new session (new persona after an update, another project), its old stopped session steps aside (it stays in History).
- **The operator would not start** once its persona outgrew the Windows command line (32 767 characters, „CreateProcessW failed“): long system prompts now go to the CLI as a file (`--append-system-prompt-file`).
- **A failed turn counted as finished:** an agent whose turn ended in an API error went to „review“ and a review of nothing started; now its task stays open and nothing treats it as done.
- **A review hung at „Review running…“ forever (Pro):** a reviewer that fails (model not available, limit, crashed CLI) is noticed, and the review moves once to the other provider; when there is none — or the second one fails too — the card says „Review nicht möglich“ and the operator asks whether to merge. A silent reviewer is given up after 8 minutes on a clock (before, only a session change could notice it).
- **„Anderes Konto“ said „läuft jetzt auf …“ when nothing was restarted (Pro):** when the move to another account fails (the worktree cannot be read, the new session does not start), the card's button now shows the error instead of a success toast.
- **The demo never touches a board of yours that shares a demo tab's name (Pro):** a tab you called „Demo Crew“ or „Demo Research“ lands on the same scope as a demo tab — opening the demo overwrote it and „Demo entfernen“ deleted it. The demo now replaces or deletes only its own boards (its tab title or its „Demo mit Beispieldaten“ caption) and otherwise asks you to rename the tab.
- **Phone remote turned on twice in a row stayed off:** a second start on the same port (a quick off/on, React's dev double-start) failed with „Port … is not available“ while the old listener still held the port, and left the remote off. Stopping now waits for the old listener, and starts and stops run one at a time.
- **Phone remote: an endless request no longer grows memory:** a peer in the network that sends a request line without end gets „400“ once the request exceeds ~260 KB, instead of being read into memory until the 10-second timeout.
- **The cockpit no longer presses Esc into a Claude session because of output that quotes the Chrome dialog:** the "keep browser tools off" answer is given only when the dialog's own option line is on screen — not when the phrase appears in a grep, a file or an answer (Esc interrupts a working Claude turn).
- **A failed turn on Claude Code below 2.1.295 looked finished:** those CLIs have hooks but no `StopFailure`, so an API error ended the turn without any hook and the on-screen error was ignored while hooks reported state. The monitor now remembers per run whether `StopFailure` is registered; without it the error line on screen counts unless a later hook shows the turn went on (newer CLIs are unchanged).
- **A Claude API error could show the previous answer as its message:** a `StopFailure` without text fell back to the transcript's last message, which may be the last successful answer; it is now used only when it is the API error itself, else „API error (rate_limit)“ etc.
- **Messages typed into Claude Code no longer open its menus:** a message starting with `#` (memory), or with `/` that is not a slash command (a path, a heading), gets a space in front; a line ending in an `@` word gets a space after it, so the Enter sends instead of picking a file suggestion. A slash command you type (`/compact`, `/review …`) still runs.
- **„übernommen · Tests laufen …“ no longer sticks after a restart (Pro):** a crew's test run after „Alle übernehmen“ that was cut off by a restart shows „Tests ?“ (result unknown) and the dashboard folds as it would without tests.
- **The phone could show an older board (Pro):** two overlapping pushes of the live board raced; they now run one at a time, with one more run afterwards, so the newest board always arrives last.
- **„Demo entfernen“ dissolved a workspace of yours called „Demo“ (Pro):** it removed any workspace of that name; now only the demo's own one (all of its tabs are demo tabs).
- **Addressing Atlas by name works while a conversation is open:** the wake word was paused for as long as a voice conversation existed — also while the microphone was closed because Atlas was thinking or waiting for results — so „Atlas, …“ went unheard until the conversation ended. It now pauses only while the cockpit records or speaks.
- **„Atlas?“ — „Ja?“ no longer ends up in your sentence:** after the bare name the microphone opened 650 ms later while „Ja?“ was often still playing, so it calibrated on (and transcribed) its own voice; it now opens right after „Ja?“ has been played.
- **The microphone no longer reopens after news nobody asked for:** in a voice conversation it listens again after an answer to you (or a question for you), not after the operator reported an agent's result — that is what made it hear the room and drop to „Standby“ again and again.
- **One dictation no longer makes an agent talk forever:** answers were read aloud for the last session you ever dictated to, including later typed turns; now only the turn you started by voice is answered aloud.
- **Review cards while a reviewer starts (Pro):** a replacement reviewer's card was briefly labelled „Review unterbrochen“ while it started, and a review that found no reviewer left its card marked as starting (so a later interruption went unnoticed); both fixed.
- **Atlas starts fast and asks before switching up (Pro):** with „Schnell starten“ (Atlas editor, on by default; an explicit model still wins) Atlas starts on Haiku (`haiku` alias). For a crew, research across many sources, code/architecture or a long document it asks in one sentence („Für das hier würde ich auf Opus wechseln – gründlicher, aber langsamer. Wechseln?“, action `{"do":"model","to":"opus"}`). That question always waits for your Ja/Nein, whatever „Frag mich vor“ is set to. On yes its session restarts with `--model opus --resume`, so the conversation is kept. This avoids `/model`, which Claude Code saves as the account default for every new session. After a big task Atlas proposes going back down; if Atlas sits idle for 10 minutes on a bigger model, the cockpit proposes it too. The room header shows the model („Haiku · schnell“), and you can click it to choose another.
- **Something on screen at once (Pro):** when you send Atlas a request, the board shows a calm placeholder „Atlas bereitet vor: …“ in the same frame. It sits where the cards will land, shows the live activity („liest store.ts“, „sucht im Netz: …“) and is replaced as soon as the first card lands. It is never a card, never saved and never part of Atlas' snapshot. What Atlas has already said in the running turn appears as a live caption in the chat, and its activity there is in German.

## 0.4.0, first part (2026-10-05, released together with the above)

### Added
- **Natural fillers while it thinks:** the acknowledgement now comes in the *answering* voice (same speaker, same effect, a touch quicker and softer) instead of the deep robot callout voice. When the answer takes longer it says a little more — “Moment.”, “Hm, ich schau kurz.”, “Ich bin noch dran.”, “Dauert noch einen kleinen Moment.” — at ~6 s, ~15 s, then every ~20 s, slightly irregular, never the same twice in a row, rotating through all phrases. Worded for a question (“Gute Frage.”) or a task (“Mach ich.”), shorter for agents that usually answer quickly and longer for slow ones (learned per agent), in the language of the voice (an English voice says English fillers). Only sounds Piper really pronounces (“Hm”, “Öhm” — not “Hmm”/“Mhm”/“Ähm”, checked phoneme by phoneme and by listening back with Whisper). Voice tab → “Keep me posted while it thinks”.
- **The knowledge graph (ontology) under the boards:** arrows now carry meaning — *leads to, causes, depends on, part of, supports, contradicts, example of, source of* — each with its own colour and stroke; sparks flow along “leads to”, “causes” and “source of”, a ⚡ marks a contradiction; click the middle of an arrow to say what it means. Cards carry entities (`#tags`); when an entity also appears on another board the card shows “↗ 1 board” and a click takes you there. The **knowledge graph** view shows every card of every board of the project as one living, force-laid-out constellation — boards in their colours, entities as glowing hubs that link cards across boards, relations in their colours, hover for neighbours, click to jump to the card. The operator sets relations and tags, sees the main entities in its snapshot, and can **recall** (`{"do":"recall"}`) across all boards before researching again. Verified live: Atlas built “Backend-Entscheidung” with 12 typed relations and tagged cards; asked “Was hatten wir zu Performance und Rust?” it recalled “bis 7×” and “Kernlogik in Rust” from another board and linked them in; the graph showed 25 cards and 7 entities over 3 boards.
- **Cards the operator puts on top of each other move apart** by themselves (the shorter way), so guessed coordinates never hide a card.
- **What an agent changed, right on the board:** when an agent working in its own worktree finishes a turn, a *Changes* card appears next to it — the files with added / removed lines as bars, a click shows the patch in colour (green / red), ↻ reads it again. Also by the operator: `{"kind":"diff","path":"…"}`. Verified live: plan → prompt → agent in a worktree → result → “Changes · greet.py +7/−0” with the patch → the automatic review started.
- **Build live:** a live card shows whether the project builds and how long it takes, over time (`{"do":"build"}`; npm/pnpm/yarn `build`, `cargo build`, `go build`), the failing output goes back to the operator.
- **The operator picks the shape:** a plan becomes a timeline, work in progress a kanban, a topic a mind map — without being asked.
- **Frames in a shape:** any frame shows its cards as a *timeline* (left to right in the order of the arrows, alternating around a glowing axis), a *kanban* (columns by status with heads and counts — or by kind), a *mind map* (the first card in the middle, branches to the rest) or a *grid* — one click in the frame's head, or the operator with `{"op":"arrange"}`. New cards in such a frame are arranged with the others, and a frame that grows pushes other frames and loose cards out of its way. Verified live: kanban and mind map by click, “Zeig den Release-Plan als Zeitleiste” by Atlas.
- **Voice on the board:** the operator knows where each card lies (left / right, top / bottom) and which cards are on your screen, so “die zwei Notizen unten links: pack sie in einen Rahmen” works (verified live). Short board commands work at once without the AI: “Stift an / aus”, “zeig das ganze Board”, “näher” / “weiter weg”, “aufräumen”, “Licht aus”.
- **Live tests on the board:** the cockpit finds how a project tests itself (npm / pnpm / yarn, Cargo, pytest, Go), runs it (button on the card, or the operator with `{"do":"test"}`) and a live card shows green / red, passed / failed, the time and the last runs; the end of the failing output goes back to the operator. Verified live: a pytest project with one wrong test → “1 failing · 2 passed · 1.4 s”, Atlas named `test_wrong` in `tests/test_calc.py:10` and put the cause next to the card.
- **Real pages on the board:** PDF pages rendered with pdf.js and PowerPoint slides exported by PowerPoint itself (read-only, hidden, cached per file version; PowerPoint is only closed again when it was not running before) — large on the card, turned with arrows or by the operator (`"page"`), the card takes the page's shape. Verified live: 3 slides exported in 2.6 s (then from the cache in 1 ms), PDF and slides turned to page 2 and 3.
- **Board sounds:** soft pops when cards land, a pen scratch when the operator marks something, a shimmer for the spotlight, a whoosh when a page turns (Voice tab → “Board sounds”).
- **Boards complete themselves when opened:** file, data and search cards that were saved without their preview load it when the board opens (before, only newly added cards did).
- **Drawing on the board:** the operator sketches freely — flows, architectures, mind maps, little illustrations — as SVG that draws itself stroke by stroke (a strict filter keeps only drawing elements: no scripts, links, images or foreign content; ids made unique per card). You draw too: the pen (P) puts ink on the board. Verified live: Atlas drew “Quellcode → Compiler → app.wasm → Browser” with labelled arrows in 25 s.
- **Gestures:** circle cards with the pen and a menu appears — *explain*, *summarise*, *give to an agent*, *frame around* (verified live).
- **Crew rooms:** `{"do":"crew"}` sends up to five research agents off side by side on one topic (they read, search the web and report; they change no files — works in folders without git), each in a “Crew” frame with its sub-question; when all are done the operator consolidates their findings in the “Ergebnis” frame. Verified live with “Rust vs Go für CLI-Tools”: two agents with speech bubbles, then decisions, a big number “bis 7×” in a pen circle, a benchmark table, contradictions as questions and “Wie weiter?”.
- **Live numbers:** stat and chart cards bound to the cockpit — quota per account, agents working / needing you, tasks, context — update by themselves (verified live: Claude A 36 %, Codex 14 %).
- **A taken card id no longer misdirects arrows:** when the operator names a new card with an id that exists, the card gets a fresh id and the rest of that batch (arrows, frames, marks) follows it — found by Atlas itself in the crew test.
- **Named workspaces (Pro):** tabs grouped under a name (“mach daraus ein Projekt Marketing”) — a calm switcher next to the tabs (name + menu: all workspaces, “Neuer Bereich”, “Tabs zuordnen”); the tabs row and the overview show only that workspace, new tabs join it, and it remembers which tab was open (also after a restart). Kept per project under its own board scope, never shown as a tab. The operator makes and opens them (`{"do":"workspace","name":…,"tabs":[…]}` / `{"open":…}`) and sees them in its snapshot.
- **Dashboard on demand (Pro):** “mach mir ein Dashboard zu …” — the operator only gives the content (`{"do":"dashboard","topic":…,"kpis":[…],"charts":[…],"tables":[…],"live":[…]}`) and the cockpit lays out its own tab “Dashboard · …” as a tidy grid: KPI cards in a row on top, charts in two columns, tables full width, live cards (agents, tests, build …) in their place, a caption.
- **Data grid (Pro):** the data card is now a calm spreadsheet — sticky header, columns that know their type (number, %, €, date, year — guessed from values and names, changeable per column), click a header to sort (dates as dates, empty cells last), quick search, column menus with value filters, number ranges, “Gruppieren nach …” and the sum / Ø / min / max, smooth with hundreds of rows (only the rows in sight are drawn). Double-click a cell to edit (Enter saves, Esc cancels, Tab moves on), add and remove rows — all undoable, and the operator sees that you edited by hand. One click makes or updates a linked chart card (“als Diagramm”), another saves the current view as CSV next to the project (or downloads it). Double-click the card opens the grid large. The operator gives formats, search, ranges and read-only in the view and changes a grid in place without resending it (`{"op":"cells","append":…,"set":…,"remove":…}`); its snapshot shows columns with types, the view and the first rows.
- **The crew works on the board (Pro):** drag any card onto an agent's card — it lights up (“Let go — Scout takes it”), the agent gets the card as its next task with the board context, an arrow “zugewiesen” shows who has it, the task goes doing → done and the result lands next to it (verified live). Every card can send a fresh agent off (“Agent”), agents show their own words as speech bubbles over their card, and the operator consolidates what its crew found.
- **Ask the operator about a card:** “Atlas” on any card → type what it should do → the card shows *sent → the operator is on it → answered* and the answer appears right next to it with an arrow (verified live).
- **Choice cards:** the operator asks on the board (“Wie weiter?”) with buttons; your click comes back to it and it carries on (verified live in 16 s).
- **Data cards, Power BI-like:** a dataset from the operator (rows, objects or CSV) or from a CSV/JSON file — filter chips, grouping with sum/avg/count/max, sorting by clicking a column, table ↔ bars ↔ line ↔ pie, totals; the operator steers the view with `{"op":"view"}`. Verified live: an operator-built sales dashboard filtered on EU as bars by month, and a dropped CSV turned into a data card with Σ and ø.
- **Calculator cards** (formulas line by line with names, %, k/M and functions — a small parser, no eval), **web search cards** (DuckDuckGo results on the board, one click pins a result as a web card), and **real files as cards**: pictures show the picture, text/Markdown/code/CSV their content (“As data”), PowerPoint its thumbnail and slide titles, Word its text, PDF its pages; cards size themselves to what they show.
- **Cards glide** to their new place when the operator moves or regroups them.
- **A render error stays in its card:** error boundaries around every card, the board and the app — a broken card says so, the rest keeps working (before, one bad card could blank the whole window).
- **The board feels like magic (Pro):** cards the operator conjures materialise out of light and blur with a flash of their colour, a sweep of light and sparks — one after another in the order it explains them; arrows draw themselves after their cards; its hand leaves a comet trail of glowing dots; a slow aurora runs over the board while it works; between slides the slide's title appears large in the middle and makes way. Everything is CSS/SVG and stands still with “reduce motion”.
- **New tools for the operator:** *chart* cards (bars grow, the line draws itself, the pie opens), *stat* cards (one big number that counts up), *table* cards (rows slide in), a **pen** (`{"op":"mark"}` — circle, underline, check, cross, star, question, drawn stroke by stroke) and a **spotlight** (`{"op":"spotlight"}` — these cards stay bright, the rest steps back; Esc ends it). While presenting, the slide's cards are lit automatically. Charts, numbers and tables also appear in the board picture, the PDF, `BOARD.md` and the slide narration. Verified live: asked for “Wasm vs JS”, Atlas built a big number in a pen circle with the spotlight on it, a bar chart, a comparison table, an underline and a star in 20 s.
- **Slides from documents:** drop files from Explorer onto the board — they become cards where you drop them (“Make slides from it”); file, web and video cards have a **Slides** action: the operator reads the source (PDF, Markdown, a page …), builds its own board (a frame per chapter, key points, numbers as stat/chart, comparisons as tables, quotes, open questions, pen marks on the two most important points), links it from a topic card and presents it. Verified live with `docs/VISION.md`: 31 cards in 6 frames, presented.
- **Reminders at slides:** “erklär mir das morgen nochmal” — the operator sets `{"do":"remind"}` (in 2h / at 09:00 / an ISO time) at the board and slide that are open; at that time you hear it at a quiet moment and “Zeig's mir” opens the board right at that slide. Listed (and removable) in Mission control; the snapshot now carries the date so “tomorrow” works. Verified live: “Erinnere mich morgen um 9 Uhr …” → reminder for 07.10. 09:00.
- **Thorsten Emotional:** a German voice with moods — “Auto” whispers at night (22–7 h), sounds friendly for good news (“Fertig”, “grün”, “done”) and neutral otherwise; or pick one (neutral, friendly, whisper, surprised, sleepy) in the Voice tab. Measured: the whisper style is half as loud and breathy, as it should be.
- **Faster voice:** up to three Piper engines stay loaded (answers, fillers and callouts use different speeds and voices — each switch used to restart Piper and reload the model). Warm: 0.1 s per sentence.
- **Frames wrap their cards in every direction** (also to the left and up), cards of different sizes in a frame no longer land on top of each other, and frames the operator builds are moved apart when they would run into each other. The layout check now reports frames overlapping and cards lying in a frame they don't belong to, instead of false alarms.
- **Big answers are no longer cut:** the live view kept only 6,000 characters of the last answer, so the action block of a large board (from a document) was lost; it now keeps the whole answer (the timeline still stores an excerpt).
- **Presenting on its own:** in a voice conversation the presentation goes on by itself — after each slide it waits 4.5 s for your question, then shows the next one (or, when the operator presents, asks it to explain the next slide); “warte” stops that and keeps the slide, “weiter” moves on, at the end it asks “Noch Fragen?”. Toggle in the slide bar.
- **Slides as PDF (Pro):** one page per slide (overview first) with title, page number and the board's name, drawn sharp from the board without the internal card ids, saved as `.cockpit/<board>.pdf` and opened (Shift+click: only save) — also by the operator (`{"do":"pdf"}`). Written by a tiny built-in PDF writer, no library.
- **More and better voices:** Thorsten HD (the most natural German voice, high-quality tier), Ramona (German, female), Cori HD and Lessac HD (English, female, high quality) and Jenny (British, female) — all pinned by SHA-256 like the others. Verified: Thorsten HD downloads in 11 s and speaks.
- **Pitch per voice:** higher or deeper at (nearly) the same speed — Piper speaks slower and the sound plays faster, so the pitch moves but the tempo stays. In the Voice tab (“Pitch”) and per assistant next to its voice and effect.
- **Codex talks while it works, too:** its own “commentary” messages from the rollout (“Ich prüfe kurz die Tests.”) are spoken at once in conversations, like Claude's interim sentences.
- **Slides (Pro):** the board as a presentation — the overview first, then every frame (or every step with what hangs below it) as a slide. The camera glides to the slide's cards, a bar at the top shows where you are, and it can tell you what is on each slide, with each card lighting up and subtitles while it is mentioned. Keys: ← → / Space, Home, Enter (go deeper), Esc. By voice: “präsentier das Board”, then “weiter”, “zurück”, “nochmal”, “tiefer”, “von vorne”, “Ende”. “Tiefer” goes into the slide's topic card and presents that board; an empty one the operator fills first. The operator presents as well (`{"do":"present"}`): verified live with Atlas — start and first slide explained after 12 s, “Nächste Folie bitte” after 8 s, the camera on the slide and its cards glowing while it speaks.
- **“Warte” and “weiter”:** interrupt an answer (barge-in or your dictation key) and say “warte” / “Moment” — it stays quiet and keeps the rest; “weiter” continues from the sentence it stopped in (for ten minutes). Anything else you say starts something new. Sentences are no longer cut at dots inside words (“.wasm”, “1.2”).
- **It talks while it works (M17):** in spoken turns agents now say one short sentence before they start reading or researching (“Ich schau kurz im Netz nach.”). The cockpit picks that sentence out of the transcript the moment the tool starts and speaks it in the agent's voice — measured live with Atlas: first own words after 6.0 s instead of silence until the answer at 39 s. The final answer waits until that sentence is finished instead of cutting it off.
- **Fillers that say what it is doing:** when nothing else was said for a while, the live tool activity becomes a sentence — “Ich lese gerade bei MDN nach.” (MDN, GitHub, Wikipedia … by name), “Ich suche kurz im Netz.”, “Ich schau mir den Code an.”, “Ich schreib gerade am Code.”, “Ich hab einen Helfer losgeschickt.” — each only once per answer, never right after its own words; the timed “Moment.” steps back while it reports.
- **The operator sees its board (M19):** `{"do":"look"}` draws the board as a picture into the project (`.cockpit/board.png`) for the operator's Read tool; every snapshot carries a *layout check* (cards on top of each other, cards out of their frame, crossing or board-wide arrows, lone cards, a sprawling board). Verified live: Atlas looked at a deliberately messed-up board, regrouped it into two frames with straight arrows, looked again and confirmed nothing overlaps.
- **Voice tab**: everything about talking to your agents in one place — who the shortcut talks
  to, sending, pauses, the AI's voice, spoken answers, signals, the spoken commands and a voice log.
- **Natural neural voices**, offline: Piper voices (German: Thorsten, Kerstin; English: Alan,
  Ryan, Amy) are downloaded on request and verified by checksum. Answers are synthesised sentence
  by sentence (first sentence in ~0.1–0.6 s); the orb pulses with the voice.
- **Voice effects**: Natural, Jarvis (crisp with a little room) and Robot (ring-modulated).
- **Sci-fi signals and spoken callouts**: chirps, a whoosh when something is sent, chimes when an
  agent is done, plus short robot callouts (“Gesendet.”, “Standby.”); classic beeps or off.
- **Dictation sends by itself**: after you stop talking the text goes out after a short countdown
  (Esc keeps it typed but unsent, Enter sends at once); “only type it” is still available.
- **Spoken answers by default** for the agent you just talked to; optional announcements when the
  other agents finish or need you.
- **Conversations go to standby** when nobody speaks for a while; “Tschüss” ends them.
- New spoken commands: “Status” / “Was ist los?” (instant spoken report of all agents),
  “Fenster 2 vorlesen”, “Fenster 2 weiter”, “Antworten aus / an”, “Neuer Agent”, “Zeig Sprache”.
- **Operator (Pro)**: an assistant role that steers the whole cockpit — your own Jarvis. It sees a
  live snapshot of agents, accounts and tasks with every message, starts agents (in their own
  worktree, on the account with the most quota left), hands out work, reads results, watches the
  agents it dispatched and tells you by voice when they are done. Stopping agents and work outside
  a worktree wait for your “yes”. The main voice shortcut can talk to it hands-free.
- **The board (Pro)**: the operator's visual world, shared with you — an endless canvas per
  project with notes, ideas, steps, ready-to-run prompts, code, files, questions, decisions, frames
  and arrows. Ask “Erstell mir einen Plan für …” and the operator draws it while it talks (cards
  write themselves, arrows draw in); steps run left to right, each prompt hangs below its step.
  You drag, write, connect and select on the same board; the operator reads all of it with your
  next message, so the board becomes the project's shared context. “Run” on a prompt starts an
  agent in its own worktree, which appears as a live mini terminal with an arrow from its prompt.
- Board: **pictures** (paste a screenshot with Ctrl+V or upload one), the operator **points** at cards
  while it explains (they glow), and **“Share with agents”** writes the plan to
  `.cockpit/BOARD.md` in the project (Markdown with a Mermaid diagram; optionally kept up to date).
  “Run” on a prompt gives the agent the board context around it: goal, earlier steps, decisions and
  open questions.
- **Living board (Pro)**: cards of agents follow them — their step turns “doing” when the agent
  starts and “done” when it finishes, with its answer pinned as a result card.
- **Presenting (Pro)**: when the operator explains the board, the card it talks about glows exactly
  while that sentence is spoken.
- **Decide by voice (Pro)**: an agent's permission question reaches the operator with its options
  (“Datei-Agent möchte cockpit-ok.txt anlegen — erlauben?”); your “yes” answers it in the agent.
- **Several boards per project (Pro)**: Plan, Architecture, Ideas… as tabs; the operator can open
  or create them.
- **Review chain (Pro)**: when an agent the operator started in a worktree is done, the project's
  tests run and a second model reviews the changes (Codex reviews Claude and the other way round;
  if one fails, the other takes over). The verdict lands on the board and the operator asks you
  whether to merge — “yes” merges.
- **Wake word**: say the operator's name — “Atlas, wie ist der Status?” — anywhere, without a key.
  A light voice detector listens; only the start of an utterance is checked by the local Whisper,
  and the rest of the same breath becomes the command. Off by default (Voice tab); paused while the
  cockpit speaks or records; other sentences that merely contain the name do not wake it.
- **Interrupt it by talking**: in a conversation the microphone stays open while it speaks; when
  you start talking it stops at once and your words (from the first syllable) are the next
  message. Its own voice coming back from the speakers is filtered out.
- **No dead air**: the moment your sentence goes out it acknowledges (“Bin dran.”), and a
  “thinking” bar shows what it is doing until the answer comes.
- **“Welcome back” briefing**: after 10 minutes away, a short spoken summary of what the agents did
  — only if something happened.
- **The presenting board (Pro)**: the operator answers every question on the board, like a teacher
  with a whiteboard — it researches with its web tools and pins **web cards** (the page's picture,
  summary and source fill themselves), **pictures** from the web, **videos** that play right on the
  board (YouTube / Vimeo), code, and **topic cards**: doors to a deeper board with a way back. While
  it talks, the **camera glides** to the card it explains, its **cursor** moves across the board and
  **subtitles** show what it says. `zoom` moves the camera like slides.
- Board interaction: two fingers move, pinch zooms (touchpad), the wheel zooms at the pointer;
  smooth camera; double-click opens a card large (reader) or goes into a topic, F zooms to the
  selection; paste a link to add a web or video card.
- The operator can end the voice conversation itself (“ich schau mir das erstmal selbst an”).
- Wake phrase: set your own (“Hey Atlas”, “Computer”…) and test it with a button.
- **Memory (Pro)**: the operator keeps notes of lasting preferences, decisions and conventions
  (“Before every merge, show the test results”) across sessions; see, add and delete them in
  Mission control.
- **Ambient orb**: while the cockpit is in the background, a small orb bottom right shows the
  crew at a glance — blue breathes while agents work, amber pulses when one needs you, green when
  all are done, red on limits or errors. Hover for the list, click to open the cockpit.
- **Personality dials (Pro)**: humour, brevity and initiative as sliders, written into soul.md.
- **Undo on the board (Pro)**: Ctrl+Z / Ctrl+Y or “rückgängig” takes back any change — yours or
  the operator's.
- **Speaks up at a pause**: reports outside a conversation wait until you stop typing for a moment
  (in any program), at the latest 45 seconds — interruptions at a breakpoint cost the least.
- Conversations end a spoken sentence after 0.9 s of quiet (was 1.5 s).
- **“Mhm” while you talk**: a soft hum in your breath pauses during longer sentences shows it is
  listening.
- **It learns when to speak up**: cutting a report short makes it wait for a longer pause next
  time; listening to the end makes it bolder again (2–10 s).
- Agents started by the operator run even when every pane is taken (no pane dialog in between).
- Spoken answers show as a slim bar at the bottom instead of covering the screen.
- **Hypotheses on the board (Pro)**: the operator thinks out loud — a hypothesis card with a
  confidence bar that glides as evidence flows in (supports / contradicts arrows; measured facts
  weigh more than ideas, examples and estimates count half, red tests count against), “+12” floating
  up, and a stamp “bestätigt” / “verworfen” once two pieces of evidence decide it.
- **Watches (Pro)**: “wenn Agent X fertig ist / die Tests rot werden / die Aufgabe erledigt ist,
  dann …” as cards — breathing while armed, ringing when they fire; the board points at what they
  mean and the operator carries out their “then”. Re-arm with one click.
- **One undo per operator answer (Pro)**: everything the operator does to the board in one answer
  is one step for Ctrl+Z / “rückgängig”.
- **Command palette (Pro)**: Ctrl+K or “/” on the board — every tool, new card, watch and card on
  the board by name; whatever matches nothing goes to the operator as a request.
- **Semantic zoom (Pro)**: zoomed out, cards become their titles (big enough to read) and frames
  carry their name above them like places on a map; closer, the full content returns.
- **Code as a board (Pro)**: “wie ist das Projekt aufgebaut?” — the operator scans a folder
  (`{"do":"map"}`, or “Code als Architektur-Board” in the palette) and draws its architecture: a
  card per module (files, lines, language, entry points, biggest files), depends-on arrows weighted
  by the imports that cross (×12), laid out in layers — what starts things on top, the foundation
  at the bottom, import cycles cut on their light side — and the libraries it builds on. Imports
  are read for TypeScript/JavaScript (incl. aliases), Rust, Python, Go, C/C++, Java/Kotlin/C#.
- **The board as a space of understanding (Pro)**: “Was du siehst” — a caption written by the
  operator, a legend that builds itself, the chapters in reading order; **looks** the operator
  picks: an investigation wall (cork, pinned cards, sagging red strings) or a storyboard (film
  frames, big chapter numbers); **entity cards** (people, organisations, technologies, events …)
  as round portraits; **dates** on cards and a real time axis with years in timeline frames;
  **depth (3D)** — the board tilts into space and the cards stand on glowing stems by time,
  importance, confidence or chapter, drag to orbit; **pages** — any card opens as a page:
  Markdown, code like an editor (colours, line numbers, a range highlighted, pick lines → a code
  card as context), diffs with red / green gutters, “Als Kontext”, “Im Editor”, “Quelle”,
  “Verbunden mit”; **[[wiki links]]** between cards with backlinks; code cards with path + lines
  show the real lines on the board. Zoom: touch pinch, Ctrl / Alt + two fingers, + / − / 0, a
  slider, and a “two fingers zoom” switch for touchpads.
- **Calm by default (Pro)**: the operator shows the core first (5–9 short cards), keeps depth in
  each card's details (“mehr ›” opens the page) and in **folded frames** (one compact card with a
  count and “Aufklappen”), and offers where to go deeper; investigation wall, storyboard and 3D
  only on request or for a deliberate illustration. The wall got a calmer look (no cork, no tilt,
  small pins, fine red threads), 3D a quiet floor grid.
- **Maps, browser, OSINT (Pro)**: map cards with a place or a route (Google Maps, live on the
  board); browser cards and **browser windows** inside the cockpit (for pages that refuse to be
  framed — consoles, Google Maps); `{"do":"osint"}` — public facts about a domain or IP (DNS,
  registration, certificate names, web archive, network, rough server location) as a summary
  card, a map and folded details. Nothing about private persons.
- **More depth on demand (Pro)**: answers cite board cards — `[[id]]` in the chat is the card's
  name, a click flies to it; **film** — a board builds itself chapter by chapter; **“Tiefer”** on
  any card — the operator builds a board of its own for it (code modules: their files, one level
  deeper, flat folders kept to 12 cards); **logs as timelines** (start, every distinct error with
  its count, warnings, end — times on a real axis); **“Wissen herausziehen”** on documents; an
  **OSINT graph** of who and what stands behind a domain; a **picture of a browser window** onto
  the board; the knowledge graph with **depth (time)** on request; and a board check after every
  bigger build (too many cards, long texts, too many arrows, 3D left on) that the operator fixes.
- **Web pages on the board (Pro)**: any page as a real browser view in the cockpit — large over
  the whole board (with back, reload, pin, window, close), pinned small on its card (it moves and
  resizes with the board) or in a window of its own; it steps aside under menus, the palette,
  pages you read, far zoom and 3D, and the card keeps its last picture. The operator reads pages
  and — with your OK — clicks, types and navigates in them (`{"do":"page"}`); page content is
  passed on as untrusted data.
- **Pages you can watch and speak to (Pro)**: before the operator clicks, types or searches in a
  page, the element lights up with its name (“◆ Atlas klickt”); search fields hidden behind a
  button are opened first. Say “scroll weiter”, “klick auf …”, “such nach …”, “groß”,
  “anpinnen” or “schließ die Seite” while a page is open on the board. The crew card shows each
  agent's code changes (+/−).
- **Comparing and quoting pages (Pro)**: two pages large side by side, each with its own bar; a
  strip of the pages visited under the bar; a selection — or a passage the operator names —
  becomes a quote card with its source next to the page.
- **Web crew and page wall (Pro)**: up to eight pages large on the board at once, tiled calmly;
  `{"do":"crew","pages":true}` sends a crew of up to eight agents onto pages of their own — each
  page's bar shows the agent's name and what it does, the page follows the addresses the agent
  reads, and when the crew is done the pages go back onto their cards and the operator
  consolidates. On a wall the bars stay compact.
- **Project overview (Pro)**: all boards of a project as tiles with a picture, caption, what is
  on them and what is new since you last looked; “Willkommen zurück” after a while, and a
  briefing by the operator (“Briefing”, “zeig mir die Übersicht”, `{"do":"overview"}`).
- **Compare, read aloud, keep (Pro)**: two pages side by side become a calm comparison table on
  the board (“Vergleichen”); a page is read aloud with the passage being read lit up on it
  (“Vorlesen”, “lies mir die Seite vor”); a page is kept as a PDF card next to it.
- **Living source boards (Pro)**: architecture and log boards follow their source — a changed
  repo or log redraws the board by itself, your own cards stay, what changed glows.
- **Crew card (Pro)**: with two or more agents at work, one calm card shows them all — state,
  current step, task, tests.
- **File watches (Pro)**: “wenn sich Datei Y ändert …” — a watch on a file or a folder (anything
  inside it) fires when it changes; the operator reads and reports.

### Fixed

- The cockpit could go blank (endless re-render) when the Mission tab opened with no reminders or
  operator memory saved.
- New settings of this release were refused by the backend (“Unknown setting”); a test now checks
  that every setting the UI writes is allowed.
- Long prompts to Codex were sometimes left in its input box: Codex took the Enter right after a
  long paste for a line break. A second Enter now submits them.
- Codex sessions started by the cockpit no longer stop at the "Update available" menu.
- Uploading an assistant's own picture failed silently (the app's content security policy blocks
  blob: images); pictures are now read as data: URLs.
- Long answers of Claude agents were cut at 1,500 characters before the cockpit saw them.
- **Assistant roles (Pro)**: Advisor (talks and plans, plan mode), Builder (codes, goals, task
  proposals) and Operator; each assistant can have its own voice and effect.
- The heads-up pop-up shows the send countdown and who is speaking.

## [0.3.1] - 2026-10-05

### Added
- **New voice overlay**: a glowing orb in the lower third that reacts to your voice, swirls while
  Whisper transcribes and pulses while an answer is read aloud.
- **Dictate into any text field**: with the cursor in a field of the cockpit (task, chat, search),
  the main voice shortcut types there instead of into a terminal.
- Dictation **stops by itself** after about 1.5 seconds of quiet (Settings → Voice); Esc while
  transcribing discards the text.
- **Assistants (Pro)**: chat first (they ask questions and only start goals when you say so), voice
  conversations (answers are read aloud, then the mic opens again), and task proposals you confirm
  and hand to running agents or new agents in their own worktrees.
- Review: "Add repository…" and a hint when a folder has no git yet.

### Fixed
- Only one cockpit runs at a time; starting it again brings the window to the front. Several
  instances ran loops twice and kept old voice shortcuts alive.
- Voice shortcuts that would break typing or editing everywhere (Shift+letter, Ctrl+A/C/V…)
  are refused with an explanation.
- The phone remote closes connections gracefully.

## [0.3.0] - 2026-10-04

### Added
- The official installer is the **Pro edition**: assistants and goals are free for 7 days from
  the first start, then a monthly or yearly subscription (Settings → Pro). The license is
  checked with Ed25519-signed tokens; see docs/PRO.md.
- The free open-source build marks Assistants as Pro in the sidebar and links to the
  official download.

## [0.2.0] - 2026-10-03

### Added
- Groundwork for **Robs AI Cockpit Pro** (coming soon): assistants and goals, free for 7 days,
  then a monthly or yearly subscription. The free edition shows an info page instead.
  See docs/PRO.md.
- **Assistants** (Pro): named agents with an animated face (8 characters or your own picture), a
  personality (soul.md), working agreements (agent.md), their own terminal and a goal they
  pursue on their own. Each has a room with an immersive chat (answers, your messages,
  supervisor notes, live tool activity), the live terminal next to it, and permission requests
  you can answer right from the chat. Notifications show the assistant's face.
- **Goals** (Pro) as a third mode next to queues and loops: no fixed prompts. After every answer a
  small supervisor model (Claude Haiku or a small Codex model, run in the background with your
  own login) rates the progress and writes the next instruction, until the goal is reached, the
  agent needs you, or the round limit is used up.
- Accounts show which login (email and organisation) each Claude profile uses: on the
  Accounts page, in the account picker of "New session", in the overview and the status bar.
  Taken from `claude auth status`; the Codex CLI does not report it.
- Agent answers keep their line breaks in the overview and notifications.

### Fixed
- Prompts typed by the cockpit (start task, loops, auto-continue) were sometimes left in the
  input box without being sent: Codex took the Enter as part of the paste. Prompts are now sent
  as one bracketed paste, and the cockpit presses Enter again if the CLI did not start.
- Loops and goals no longer hang when the session restarts in the middle of a turn.
- Pop-ups no longer fire after every single round of a running loop or goal, only at its end
  or when the agent needs you.
- The phone remote sometimes dropped a request: on Windows an accepted connection inherited
  the listener's non-blocking mode.

## [0.1.0] - 2026-09-30

First public release.

### Added
- 1–8 live terminal panes running the official Claude Code and Codex CLIs, plus custom CLIs.
- Multiple isolated accounts per provider, login via the CLIs' own flows.
- Mission control overview, task board, review & commit, loops and prompt queues.
- Heads-up notifications (done / needs input / limit / loop finished), phone push via ntfy.
- Auto-continue after usage limits, optional failover to another account.
- Local voice input (whisper.cpp), spoken commands, read-aloud.
- Token analytics and 5-hour / weekly quota from local provider logs.

### Fixed
- Notifications were delayed by minutes while the cockpit was minimized or in the background:
  WebView2 background throttling is now disabled for the main and the notification window.
- Claude Code's new "You've hit your weekly limit · resets Oct 2, 11am" message was not
  recognised, so limits showed as "working" and auto-continue never started.
- Several Codex agents started together in one folder could be attached to the same Codex
  conversation, so "resume" opened the same thread in every pane.
- Codex's "Update available" prompt now counts as a dialog: queued text is never typed into it
  (Enter there would run `npm install -g`), and the pane asks you to answer it.

[Unreleased]: https://github.com/darkcool70/robs-ai-cockpit/compare/v0.8.0...HEAD
[0.8.0]: https://github.com/darkcool70/robs-ai-cockpit/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/darkcool70/robs-ai-cockpit/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/darkcool70/robs-ai-cockpit/compare/v0.5.1...v0.6.0
[0.5.1]: https://github.com/darkcool70/robs-ai-cockpit/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/darkcool70/robs-ai-cockpit/compare/v0.4.2...v0.5.0
[0.4.2]: https://github.com/darkcool70/robs-ai-cockpit/compare/v0.4.1...v0.4.2
[0.4.1]: https://github.com/darkcool70/robs-ai-cockpit/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/darkcool70/robs-ai-cockpit/compare/v0.3.1...v0.4.0
[0.2.0]: https://github.com/darkcool70/robs-ai-cockpit/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/darkcool70/robs-ai-cockpit/releases/tag/v0.1.0
