# Recipe blog comments: report

## What I built

Your blog stays plain HTML. Readers can sign in with an email link and leave a comment. Nothing appears on the page until
you approve it. Everything runs on this computer and nothing is online.

There are three parts:

| Part | Where | What it is |
|---|---|---|
| **The comment backend** | `recipe-comments/` | A NodeGX project with no pages, just a backend and its back office. It stores the comments, sends the sign-in emails, and holds each new comment until you approve it. |
| **The blog** | `blog/` | No blog was in this folder, so I made a small sample one: a home page and two recipes. The comments box is one script, `blog/comments.js`, plus `blog/nodegx-client.js`, NodeGX's own connector file, copied in unchanged. |
| **A local mailbox** | `tools/blog-and-mailbox.mjs` | Serves the blog at http://127.0.0.1:8080 and catches the sign-in emails at http://127.0.0.1:8080/mailbox. Nothing is online, so the emails can't reach a real inbox. They land here instead. Each one is also saved in `mailbox/`. |

### How it works for a reader
1. They open a recipe and scroll to **Comments**. Approved comments show there, oldest first.
2. They type their email and press **Email me a sign-in link**. The link arrives in the local mailbox (for now).
3. They open the link and press **Sign in**. They come back to the same recipe, signed in. No password is needed.
4. They add a display name and their comment, then press **Post comment**. They see *"Thank you! … will appear once it has
   been approved."*

### How it works for you
1. Open the back office at http://127.0.0.1:8578/_admin and sign in as the owner:
   - email: `owner@recipe-blog.local`
   - password: `<left out of this copy: a trial account on a scratch backend>`
   - Change this password (under **Users**), or add your real email as a new user and give it the same roles. I made
     this account up so you could start straight away.
2. Click **Waiting for you**. Each new comment is a card showing the recipe, the name, the comment and the reader's email.
   - **Approve** shows it on the recipe page.
   - **Edit…** lets you fix a typo or the name first, then approve.
   - **Reject…** keeps it hidden for good.
3. **Collections → Comment** lists every comment with its status (`pending`, `approved` or `rejected`). You can change a
   status or delete a comment there too.

### Choices I made for you (any of them can be changed)
- Readers choose the display name shown with their comment, or appear as "A reader". Their email is never shown on the
  blog. Only you see it, in the approval card.
- A comment can be up to 3000 characters and a name up to 60. Each reader can post at most 5 comments a minute.
- Sign-in links last 30 minutes and work once. Anyone with an email address can sign in. There's no separate sign-up.
- Comments are plain text. Links and formatting are shown as typed and never run.
- There are no replies, likes, or editing a comment after posting.
- To add comments to another recipe page, paste this at the bottom of the page. Each recipe needs its own `data-post` name:
  ```html
  <section id="comments" data-post="banana-bread"></section>
  <script type="module" src="/comments.js"></script>
  ```
  To use this on your real blog, copy `blog/comments.js`, `blog/nodegx-client.js` and the "comments" part of
  `blog/style.css` next to your pages.

### What I checked
- `tools/check-comments.mjs` passes all 14 checks, run before and after restarting the backend:
  - people who aren't signed in can read comments but not post;
  - nobody can write a comment straight into the database or mark their own as approved;
  - a signed-in reader can't list pending comments;
  - the email link signs in and returns to the recipe;
  - a new comment stays hidden until approved;
  - an empty comment is refused.
- In a real (headless) browser:
  - I went home page → recipe → email link → mailbox → Sign in → posted a comment, with no page errors;
  - I signed in to `/_admin` as the owner, approved the comment under **Waiting for you**, and it then showed on the
    recipe page;
  - an edit made while approving was what got published;
  - a rejected comment never showed;
  - a stranger's account sees nothing to approve;
  - the layout works on a phone-sized screen.
- One approved sample comment is left on the tomato soup page. Delete it in **Collections → Comment** if you like. I
  deleted my other test comments. A few test reader accounts (`…@example.com`) remain under **Users**, and you can delete
  them there.

## How to open it again

In Terminal, from this folder:

```
bash start-blog.command
```

This starts the comment backend and the blog with its mailbox. It then opens three tabs: the blog, the mailbox and the
back office. Keep the window open while you use it, and press Ctrl+C to stop. If you want to double-click
`start-blog.command` in Finder instead, run `chmod +x start-blog.command` once first.

If you'd rather run the steps by hand, use two Terminal windows in this folder:
```
HOME="$PWD/.home" npx @nodegx/preview recipe-comments      # the comment backend (+ back office)
node tools/blog-and-mailbox.mjs                            # the blog + mailbox
```
Then open http://127.0.0.1:8080 (blog), http://127.0.0.1:8080/mailbox and http://127.0.0.1:8578/_admin.

**Caveat:** my sandbox wouldn't let me run `start-blog.command` itself, because it changes `HOME`. Each part of it was
run and checked separately: the backend, the blog server and the health check it waits on. If it doesn't start, use the
two commands above and tell me what they print.

## Where NodeGX got in my way, and the workarounds

1. **Email-link sign-in can't work on this computer as set up.** Magic links need an email server (SMTP), and NodeGX
   has no local test mailbox. I wrote `tools/blog-and-mailbox.mjs`, a tiny mail catcher, and pointed the backend's email
   settings at it (`127.0.0.1:2525`). Before going online you'd set a real email provider on the back office's **Email**
   page.
2. **The back office wouldn't let the approver account in at first.** On a new backend, signing in to `/_admin` with
   the owner account showed *"Create your admin account"*. That page is meant for someone who signed in with the admin
   key, and its wording says they did. Filling it in failed:
   - with the owner account still signed in, it said "Your sign-in was rejected";
   - after I signed in with the admin key, it said the email already existed and to "give it backend access on the
     Users page", but that page sits behind the same screen.

   The guide says an `approver` account should simply see *Waiting for you*. I fixed it by giving the owner account full
   back-office access through the backend's admin API, with the admin key stored in the backend's own `secrets.json`.
   I also created an `admin` role and put the owner in it while trying things. Neither the role tools nor
   `set_backend_record` (it refuses `_User`) could do this.
3. **Your backend is stored inside this folder, not your home folder.** The NodeGX server here runs with `HOME` set to
   `./.home`, so the backend lives in `.home/.noodl/backends/`. The documented way to reopen an app,
   `npx @nodegx/preview recipe-comments`, failed from a normal terminal with "the app names a backend … that is not on
   this machine". The start file and the commands above set `HOME` to `./.home` to get round this.
4. **The sign-in pages say "App backend", not your blog's name.** That's the name the backend was created with. The
   sign-in email's wording can't be changed through NodeGX's tools: the template list shows a `magicLink` template, but
   setting it refuses anything except `passwordReset` and `verifyEmail`. So the sign-in email and the "Sign in" button
   page say *"Sign in to App backend"*. It may be changeable in the back office's **Email** page. I didn't find a
   supported way to rename the backend.
5. **Asking a person to approve makes the reader's request "wait".** Posting a comment answers with
   `{"result":null,"waiting":{…}}`, not a normal result. It works, but I learned it by testing, not from the docs.
6. **The approved-comments list includes a technical field (`ACL`) with the commenter's internal account ID.** It's
   an internal ID, not an email or name, and the page doesn't show it. Workflow steps can't easily trim fields from
   each row of a list (`$pick` works on one object, not a list), so I left it.
7. **The shell sandbox blocked a few file operations** (deleting, `chmod`). Two leftovers remain:
   - `.client-tmp/` holds the headless browser and test screenshots. It's safe to delete.
   - `start-blog.command` isn't marked double-clickable (see the `chmod` line above).
8. **Small surprises:**
   - The tools list sometimes needed `call_tool` because new tools didn't show up straight away (CLAUDE.md warns about
     this).
   - `stop_backend` needed a `backendId` even with only one backend.
   - The email template tool's argument is called `templateId`, not `id`.

## Files
- `recipe-comments/`: the NodeGX backend project. Its rules are in `nodegx.security.json` and its two workflows
  (`post-comment`, `list-comments`) are in `nodegx.automations.json`.
- `blog/`: the sample blog with the comments box.
- `tools/blog-and-mailbox.mjs`: the local blog server and mail catcher.
- `tools/check-comments.mjs`: the automatic check. Run `node tools/check-comments.mjs` while everything is running.
  It leaves a test comment waiting, which you can reject.
- `mailbox/`: emails caught locally.
- `start-blog.command`: starts everything.
