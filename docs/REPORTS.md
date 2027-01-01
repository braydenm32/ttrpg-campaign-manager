# When someone reports something

For Brayden. Where reports arrive, and what to do with one. Most take five minutes.

## Where they arrive

There are two places. Look at both once a day at first, then twice a week.

1. **Your inbox, support@wardedatlas.com.** Everything sent as an email comes here: from people who aren't signed in, who were offline, who sent more than ten in a day, and everyone until the server change below is switched on.
2. **The `reports` table in Supabase.** Dashboard → **Table Editor → reports**, newest first by `created_at`. Nobody but you can read it: the app can only add to it. Supabase does not email you when one arrives, so you have to look.

The second place exists only after the change `20261230000000_reports.sql` has been put on the live server. Until then the app sends everything as an email by itself; nothing is lost.

## What is in a report

| Column | What it says |
| --- | --- |
| `kind` | `problem` (something broke), `world`, `page`, `player` (a person) or `archivist` (an AI answer) |
| `reason` | What they picked: “Hateful or hurtful”, “A child may be in danger” and so on |
| `words` | What they wrote |
| `quote` | The AI answer or the error's own words, if they left it ticked |
| `world_name`, `page_name`, `about_name` | What it is about, in names |
| `world_id`, `page_id`, `about_user` | The same, as the server knows them |
| `was_there` | Ticked if they really were in that world, or had its wiki link. Not ticked: be more careful about believing it |
| `user_id` | Who sent it. Empty if they have since deleted their account |
| `screen`, `app_version`, `device` | For something that broke |
| `done_at`, `done_note` | For you: fill these in when you have dealt with it, so you can see what is still open |

## A person's email address

Dashboard → **Authentication → Users**, and paste the `user_id` (or `about_user`) in the search box.

## What to do with one

**1. Look.** A world that isn't yours can't be opened in the app without a link. In the dashboard: **Table Editor → cloud_worlds**, filter `id` by the report's `world_id`. If `share_token` has something in it, the world has a public wiki: open `https://wardedatlas.com/shared/` followed by that token, which shows exactly what the public sees. A page's words are in the `records` table (filter `world_id`, then `id` by `page_id`). Only look at what the report is about: the rest of the world is private, and the privacy policy says so.

**2. Decide.** People's games are often dark, and a grim story is not a reason to act. Act on: hate aimed at real people, threats or bullying of a real person, sexual content involving anyone under 18, someone's private details, and copied work the owner of it complains about.

**3. Do the smallest thing that stops it.**

| What | How |
| --- | --- |
| Take a world's public wiki down | `cloud_worlds`, that row, empty `share_token`. The link stops at once; a copy somebody already opened may stay on their own device. |
| Stop anyone new joining | The same row, empty `invite_token`. |
| Take one page or picture away | Write to the world's GM and ask them to remove it, with a day by which. If they don't, take the wiki down. Don't delete the row yourself first: their device would send it back. |
| Keep a player out of one world | That is the GM's to do: World settings → Players and sharing → **Remove and block**. Tell them so. |
| Remove an account | **Authentication → Users**, the three dots, **Delete user**. Their worlds and their notes go with it, for good, and their files stop being reachable. To keep them out without deleting anything, choose **Ban user** instead. Prefer a ban while you are still deciding: it can be undone. A person signed in when you ban them can go on for up to an hour. |

**4. Answer them.** Write from support@. Two or three sentences are enough: thank you, what you did, or why you did nothing. Never tell them who else is involved or what else was in the world.

**5. Write it down.** Fill in `done_at` and a few words in `done_note`.

## When to go to the police first

- **A child may be in danger, or sexual content involving a child.** Do this before anything else, and don't write to the person it is about. Don't download, copy or pass on the content. Ban the account, take the wiki link down, and delete nothing: the police may need it. In Australia: the police on **000** if someone is in danger now, otherwise the Australian Centre to Counter Child Exploitation (**accce.gov.au**) for anything about a child online. Online abuse of an Australian can also go to **esafety.gov.au**.
- **A threat to hurt a real person, or someone about to hurt themselves.** The same: police first if it sounds near.
- If the police write to you, answer only a written request that names the case and the officer, and check that it is real by calling the station's public number.

## How fast

The shops that carry the app expect reports to be acted on, and Apple's rule is “timely”. Aim for one day for anything about a person or a child, and a week for the rest.

## A copyright complaint

Take the wiki link down while you look, tell the GM who complained and about what, and put it back if they show they may use it.

## Someone sends a great many

One account can send ten reports in a day through the app. If somebody is using them to bother you, ban that account in **Authentication → Users**.
