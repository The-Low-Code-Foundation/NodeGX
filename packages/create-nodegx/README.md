# create-nodegx

<!-- canon: What NodeGX is for -->
Your AI coder can already build you a whole app. Every app has a backend behind it. That's the part that keeps the
records, signs people in and sends the reminder email the night before. Your AI coder often chooses one for you without
showing it to you.

<!-- canon: What NodeGX is for -->
NodeGX is a backend you can see and change. It comes with a back office. That's where you check orders, answer requests
and change prices. It goes online free, on your own Cloudflare account.

This command sets a folder up so your AI coder can build [NodeGX](https://nodegx.io) apps in it.

```
npm create nodegx my-apps
cd my-apps
claude
```

Then say what you want to build. Your agent talks it through with you, makes the app in a folder inside `my-apps`,
and builds it. To see it running:

```
npx @nodegx/preview my-apps/<your app> --open
```

To try it on your phone, on the same Wi-Fi: add `--host 0.0.0.0`, and open the address it prints on the phone. The
address carries a token, so nobody else on the network can open it without being handed the whole link.

The command writes `my-apps/.mcp.json`, which gives your agent the NodeGX server (`@nodegx/mcp`, pinned to the
version this release was made with), a short `CLAUDE.md` and `AGENTS.md` that tell the agent apps here are NodeGX
apps, and the same server for Mistral Vibe (`.vibe/config.toml`) and OpenCode (`opencode.json`). It also writes four
skills into `.claude/skills/`. `nodegx-first-project` is how the apps and games people loved were built, and
`nodegx-making-a-game` holds the mistakes we made building games. The other two show your agent how to build you an
editor of your own for these apps, or for their backend. It never touches your global agent settings, never replaces a file you already have, and if
`.mcp.json` already has a server called `nodegx` it leaves it alone.

Not using Claude Code? Any agent that speaks MCP can use the same server, with NodeGX Studio fetched beside it:
`npx -y -p @nodegx/studio@<version> -p @nodegx/mcp@<version> noodl-mcp --allow-writes` over stdio.

You can open the app in the NodeGX visual editor whenever you like. It is the same project, and nothing needs
converting.

## Licence

GPL-3.0-only. The source is in [The-Low-Code-Foundation/NodeGX](https://github.com/The-Low-Code-Foundation/NodeGX),
under `packages/create-nodegx`.

The project it creates isn't under the GPL. Its pages, data and assets belong to whoever builds it, and the
runtime it runs on is MIT.
