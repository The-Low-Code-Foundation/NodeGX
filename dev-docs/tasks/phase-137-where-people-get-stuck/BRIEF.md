# The brief: where people get stuck

**Who asked:** Richard, ruled in conversation on 2026-12-09. **Written by:** a scoping session on the same day, from
the requirements the session that started it passed on. They are **not Richard's verbatim words**: no quote of his
was handed over, so none is invented here. The quotes below are the scoping session's own short sentences, marked as
such. **No client is named here, and no client message is quoted.**

## Where it came from

On nearly every project, Richard gets asked how to find out where an app's users get stuck. He has no light answer to
give. PostHog and tools like it are too heavy for a small app: one more account, one more script from somebody else's
server, a cookie banner, session recordings nobody watches.

This time the question came from someone building a marketplace who also asked for "recently viewed" and "similar
products". **That second ask is handled separately**: it runs on the device with `localStorage` and is not part of this
phase.

NodeGX has an advantage over a generic analytics tool. It already knows each app's pages, its components and its cloud
functions, so most of the tracking can happen without anyone writing tracking code. And whatever front end an app
uses, its backend already sees the refusals and errors.

## What Richard ruled (2026-12-09)

1. **The question is WHERE, not WHO.** "Where do people get stuck in my app?" The answer has to cover anonymous
   visitors, who are most of the people who give up.
2. **Who got stuck is known only with that person's consent.** It is an opt-in mode, tied to a signed-in user. Without
   their yes, nobody is named.
3. **No session replay.** Session replay records a visitor's screen so someone can watch it later. Also out of scope:
   following one person across devices, and advertising attribution (working out which advert brought someone in).
4. **Any front end.** It must work for NodeGX front ends, and also for a standard React, Vue or plain HTML front end
   that uses the NodeGX backend through the npm packages, without the nodes.
5. **The design direction:** anonymous by default, consent before anyone is identified, no replays, works with any
   front end that uses the NodeGX backend.

## The person sentences (the scoping session's words, for Richard to correct)

> **The builder:** "I opened my backend's Journeys page. 212 people started checking out this week and 61 paid. Most of
> the rest stopped at the delivery address step, and the reason they were refused most often was 'A phone number the
> sellers can call.' I didn't add any tracking code."

> **The builder, asking Claude:** "Where do people get stuck in my app?" Claude answered with the same numbers, and
> any group smaller than five people was hidden.

> **The visitor:** "No cookie banner appeared for this. The page said, in one line, that it counts visits without
> knowing who I am, and gave me a link to turn that off."

> **The signed-in user who said yes:** "Support could see the steps I got stuck on because I'd allowed it, and when I
> withdrew that, the link to my name was gone."

## What "done" means for this folder

This folder is a scope, not a build. It is done when the README holds the design checked against the code with the
files named, the legal defaults, the comparison table, the slices with their sizes and the rulings Richard owes.
Nothing goes on `BOARD.md` until he rules.
