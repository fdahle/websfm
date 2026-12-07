---
id: assistant
title: Assistant
summary: Ask about your project, a run, a warning or a setting in a chat. It reads the log, the project summary and the help, with your own Anthropic API key, and changes nothing.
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

It is off until you turn it on, and it uses your own Anthropic API key: Anthropic bills
you for what it uses. Open it with **Other ▸ Assistant**. Answers can be wrong; check
them against this guide and the Quality Report before you act on them.

## Turning it on
In **Settings ▸ Assistant**, paste an API key (create one at console.anthropic.com) and
**Save** it, then switch the assistant on. The key stays in this browser: it is never
saved in a project, a settings export or a bug report. **Forget key** removes it and
turns the assistant off.

## Model
The model that answers. **Claude Opus 5.5** explains best and costs the most per
question; **Claude Sonnet 5.5** is nearly as good, faster and cheaper; **Claude Haiku
5.5** is the cheapest, for simple questions. A follow-up question in the same chat
costs less than the first, since what was already sent is reused.

## What is sent
Each question goes from this browser straight to Anthropic; WebSfM has no server in
between. With it go the conversation so far and what the assistant reads: lines of the
log (which can name photos, products and control points and hold coordinates), the
project summary, help and methods text, and the internal tuning values with any you
changed. Photos, point clouds, meshes, rasters and other files are
never sent. **New chat** starts over, and opening another project starts a new chat.
