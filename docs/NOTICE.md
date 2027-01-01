# A notice for everyone

You can put one line in front of everyone who has the Warded Atlas open, in a browser or an app. It is for
the day something is wrong ("Sync is down. Your work is safe on this device.") or about to change.

It shows at the bottom of every screen except the table screens, a few seconds after the app opens. An app
already open looks again about every half hour. Each person can close it, and it stays closed for them until you
change the words. The website is kept apart from the cloud, so the notice still gets through when the cloud is
what is down.

## Show a notice

1. On GitHub, open the project, then **public**, then **notice.json**.
2. Press the pencil (**Edit this file**).
3. Change it to one of the examples below, with your own words between the quotes.
4. Press **Commit changes…**, then **Commit changes**. If GitHub says the branch is protected, choose
   **Create a new branch** and **Propose changes**, press **Create pull request**, and merge it once its
   checks are green.
5. The website is built again by itself. That takes a few minutes. Open wardedatlas.com in a private window
   and wait five seconds: the notice should be there.

Or ask Claude: "Put up a notice that says …".

Something is wrong:

```
{
  "text": "Sync is down. Your work is safe on this device, and goes up when it is back.",
  "link": "",
  "until": ""
}
```

With a last day, after which it goes by itself (year-month-day), and a page to read more:

```
{
  "text": "Sync stops for an hour on Sunday 7 February at 10:00 UTC. Everything else keeps working.",
  "link": "https://wardedatlas.com/support",
  "until": "2027-02-07"
}
```

- **text**: the words, 300 letters at most. Keep it to a line or two. Say what is wrong, that their work is
  safe (if it is), and what to do.
- **link**: empty, or an address starting with `https://`. It shows as "Read more".
- **until**: empty, or the last day it shows.

If a quote or a comma goes missing, the website keeps the version it has, and the commit gets a red cross
on GitHub with a line saying what to change.

## Take it down

Edit the same file and leave the words empty:

```
{
  "text": "",
  "link": "",
  "until": ""
}
```
