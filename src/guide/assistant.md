---
id: assistant
title: Assistant
summary: Ask about your project, a run, a warning or a setting in a chat. It reads the log, the project's figures, the dialogs' settings and the help, with your own API key from an AI provider. It changes nothing itself; a command it proposes runs when you click Run.
category: Check and troubleshoot
order: 111
---
The assistant answers questions in a chat at the right of the window: did the last run
go well, why were photos left out of the sparse model, what a warning means, which
settings suit the project. To answer, it reads the console's log, the project summary
and the tables behind it (the [Quality Report](guide:quality-report)'s figures for each
photo, sensor and GCP), a dialog's settings with their defaults and the values its last
run in this project used, this help, the console's commands, the description of the
methods WebSfM uses, the internal tuning values (Debug ▸ Flags) and System info. It
shows each thing it read as a line in its answer. It never changes the project, runs a step
or changes a setting by itself: it tells you where to do so, and can propose the command.

It is off until you turn it on, and it uses your own API key: the provider bills you for
what it uses. Open it with **Other ▸ Assistant**; drag its left edge to make it wider.
Answers can be wrong; check them against this guide and the Quality Report before you
act on them.

## Proposed commands
When you ask for something to be done, or a step is the clear next one, the assistant
can propose a [command line](guide:command-console) command: a card in its answer shows
the command and why, and the answer waits there for you. **Run** runs it as if you had
typed it in the console, with the same checks; **Dismiss** leaves it. A step
(`run <stage> key=value …`, run at once with those settings, so read the card before you
click) or an edit runs to its end: the card shows its time, the log shows the command as
the assistant's, and the assistant reads how it went and carries on its answer. A menu
command opens its dialog for you to review; the assistant does not see what you do there.
**Stop** ends the answer and the step it started. A command that removes something from
the project, or writes over a value you set that no command brings back (a GCP's
coordinates, a camera's calibration, the region, a tuning value), asks you once more
before it runs. When an answer breaks off before it
finishes, its cards are marked as not run and cannot be used; ask again.

## Suggested settings
With the assistant on, the Reconstruct dialogs and the Tools that keep their settings
have **Suggest…** beside **Presets ▾**. It asks the assistant which settings suit this
project: it reads what the dialog holds and what its steps will do, the project summary
and, where they matter, the photos, sensors, GCPs and the log. Its answer opens under the
button: each change with the value now, the value it suggests and why, ticked. **Apply**
fills the ticked ones into the dialog; nothing runs until you press the dialog's own run
button. **Discard** leaves the dialog as it is. It leaves the defaults alone unless your
project gives a reason, so it may suggest nothing. The exchange is in the chat too, to
ask about after the dialog closes.

## Turning it on
In **Settings ▸ Assistant**, switch the assistant on first; the rest of the tab waits
for it. Then open a provider's row with **Set up**, paste its API key and **Save** it. Add
keys for as many providers as you like: the chat offers the models of all of them. A key
stays in this browser: it is never saved in a project, a settings export or a bug report.
**Forget key** removes it; switching the assistant off keeps it.

## Providers
Who runs the model that answers: Anthropic, OpenAI, Google Gemini, Mistral AI or
OpenRouter (the models of many companies with one key), each with its own key. **Other
(OpenAI-compatible)** takes any server with an OpenAI-compatible API, such as Ollama or
LM Studio on your own computer: enter its address (for Ollama
`http://localhost:11434/v1`). Such a server must allow requests from this page (for
Ollama, set `OLLAMA_ORIGINS`), and needs a key only if it asks for one. Changing the
address forgets the key saved for the old server.

## Model
Pick the model in the menu beside **Send** in the chat, among those of every provider with a key. A new
model answers from the next question on, and the conversation goes on with it, even
with another provider; each answer names the model that wrote it. For Anthropic, **Claude
Opus 5.5** explains best and costs the most; **Claude Sonnet 5.5** is nearly as good and
cheaper; **Claude Haiku 5.5** is the cheapest, for simple questions. For the other
providers, add the models you want in the chat to the provider's row in Settings: pick
them from the list the provider gives for your key, or type their names. A model must
take tool calls, as the assistant reads through them; a small local model may answer
poorly.

## What is sent
Each question goes from this browser straight to the provider of the model chosen in the
chat, or to the server you named; WebSfM has no server in between. With it go the conversation so far and what the
assistant reads: lines of the log (which can name photos, products and GCPs and hold
coordinates), the project summary, tables of the photos, sensors and GCPs (names, sizes,
counts, calibration and residuals; whether a photo has GPS, not its position), a dialog's
settings, help and methods text, the internal tuning values with any you changed, and
System info (browser, system, GPU, cores, memory and storage). Photos, point clouds, meshes, rasters and other
files are never sent. **New chat** starts over, and opening another project starts a new chat. When you switch
to another provider in the middle of a conversation, the conversation so far goes to that
provider with the next question.
