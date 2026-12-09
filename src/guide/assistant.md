---
id: assistant
title: Assistant
summary: Ask about your project, a run, a warning or a setting in a chat. It reads the log, the project summary and the help, with your own API key from an AI provider, and changes nothing.
category: Check and troubleshoot
order: 111
---
The assistant answers questions in a chat at the right of the window: did the last run
go well, why were photos left out of the sparse model, what a warning means, which
settings suit the project. To answer, it reads the console's log, the project summary
(the [Quality Report](guide:quality-report)'s figures), this help, the description of the
methods WebSfM uses and the internal tuning values (Debug ▸ Flags), and it shows each
thing it read as a line in its answer. It can only read: it never changes the project,
runs a step or changes a setting, but tells you where to do so.

It is off until you turn it on, and it uses your own API key: the provider bills you for
what it uses. Open it with **Other ▸ Assistant**; drag its left edge to make it wider.
Answers can be wrong; check them against this guide and the Quality Report before you
act on them.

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
Ollama, set `OLLAMA_ORIGINS`), and needs a key only if it asks for one.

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
assistant reads: lines of the log (which can name photos, products and control points
and hold coordinates), the project summary, help and methods text, and the internal
tuning values with any you changed. Photos, point clouds, meshes, rasters and other
files are never sent. **New chat** starts over, and opening another project starts a new chat. When you switch
to another provider in the middle of a conversation, the conversation so far goes to that
provider with the next question.
