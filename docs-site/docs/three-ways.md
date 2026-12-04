---
title: Ways to use NodeGX
sidebar_position: 2
---

# Ways to use NodeGX

There are four ways to see and change a NodeGX app. This page is the short version; the step-by-step guide for someone who has never built an app is at [learn.nodegx.io](https://learn.nodegx.io/ways/three-ways).

<!-- canon: Ways to touch your app -->
Every way opens the same folder and the same backend.

<!-- canon: Ways to touch your app -->
| | what it is | when |
|---|---|---|
| **An editor made for you** | a page your AI coder builds for this app, with only what you check, change or approve | every day |
| **NodeGX Studio** | an open-source editor for pages, elements, workflows and data | the whole app in one place, and changes you make yourself |
| **The NodeGX editor** | a free download that shows every node and every wire | when you want to change all of it |
| **The files** | the project, as a folder | developers put it in git and open it in VS Code |

## Which is available today

| | status | where |
|---|---|---|
| An editor of your own | ask your AI coder; the kit is on npm | [nodegx.io/your-own-editor](https://nodegx.io/your-own-editor/) |
| The part in the chat, and Studio inside the chat | coming soon: a one-click extension for Claude Desktop | [nodegx.io/start](https://nodegx.io/start/) |
| NodeGX Studio as its own app | coming soon as a download; runs from source with Node 22 | [github.com/The-Low-Code-Foundation/nodegx-studio](https://github.com/The-Low-Code-Foundation/nodegx-studio) |
| The NodeGX editor | available, 0.4.3 | [nodegx.io/start#download](https://nodegx.io/start/#download) |

## The wiring underneath

<!-- canon: The wiring underneath -->
Some of what the AI builds is a part Studio does not edit: a script, a logic node with its own states, a function's insides. Studio does not hide them. It shows you the value such a part produces and names the part, and from there you can look at the wiring underneath: the page as it really is, every node and wire, read only. If you want to change what you see there, ask your AI coder for an editor for that part, or download the NodeGX editor. It is the unrestricted version, and it has a learning curve: the lessons inside it take you through the canvas step by step.

The rest of these docs describe the NodeGX editor: [Getting started](./getting-started.md) builds a two-page app in it, and the [node library](./nodes/index.md) lists every node it draws.

## Which AI coder

<!-- canon: Which AI coder -->
NodeGX works inside the AI coder you already use, such as Claude, Cline or Mistral Vibe. The checks are in the NodeGX server, not in a prompt, so they hold in each of them. Claude Desktop can show NodeGX Studio inside the chat. Claude Code and Cline open Studio in a browser window beside the chat.

To connect one: `npm create nodegx my-apps` sets a folder up for Claude Code, Cline or Vibe. In the NodeGX editor, **Connect Claude Code** on the start screen does the same for Claude Code. Studio has the same button in its header.
