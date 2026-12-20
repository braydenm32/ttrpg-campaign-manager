import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useParams } from 'react-router-dom'
import { buildingWorlds } from './db'
import { resolveWorld } from './paths'
import { useViewMode } from './viewMode'
import { forDevice } from './onPhone'
import { toast } from './undo'

/**
 * Help tips: a small "?" next to each feature that explains it in a sentence or two.
 * Hover or focus to read on a computer, tap on a phone. Tips can be switched off (and back on in
 * World settings) once you know your way around; the setting is per device.
 */
export const HELP = {
  // Getting around
  overview: 'Your Desk: the session in hand with the one button for what comes next, everything waiting on you before it, ticking clocks, the party, the next sessions and what changed lately. “New page” makes a page of any kind.',
  areas:
    'The world is split into areas. On a computer they run down the side with each area’s tabs listed under it (the little arrow folds an area’s tabs away), and the top bar says where you are; on a phone the areas are along the bottom and the tabs in a row under the top bar. Desk is what needs you now. Session is the session in hand: prepare it, play it (the Lectern) and wrap it up. Atlas is the world itself (maps, places, people). Campaign is what the party is doing (quests, clocks, reputation, loot), History is how the world got here (timeline, calendar, relationships) and Stories is what is written about it (the story writer); on a phone the three share one place, Story. Toolbox has every tool (on a phone it is More), and the ones you star are listed under the areas as Starred tools. On a computer the Toolbox and World settings stay at the foot of the side, always in view; when the window is too short for every tab, the areas you are not in fold to one line each (the arrow opens one), and the list fades where there is more to scroll to. Each area remembers where you were. Players get the Common Room and The World instead. On a phone the top bar slides out of the way while you scroll down a page and comes back as soon as you scroll up.',
  sidebarNew: 'Make something new from any screen: a page of any kind (it starts GM only, so nothing is revealed until you choose), or go to where maps, sessions and stories are made. “More kinds of page…” at its foot adds a ready-made Beast or Family kind, or goes to where you make your own.',
  moreKinds:
    'Ready-made kinds of page this world doesn’t have yet: Beast (a sheet, a template and four tables to roll on) and Family (a sheet and a template; its pages can bear a coat of arms). Pressing one adds it, with Undo, and it is in New from then on. Make your own… opens World settings › Sheets and pages, at Kinds of page.',
  sidebarBookmarks: 'Pages you bookmarked, a click away while you prepare as well as at the Lectern. Bookmark a page from its More menu, or pin it in the Lectern’s Bookmarks.',
  worldSwitch: 'Your other worlds and this world’s campaigns, a click away. “All your worlds” opens the shelf with every world, backups and examples.',
  more: 'The Toolbox: every tool in the app in one place (on a phone it is More, with World settings, Viewing as and Tips along its top). Your starred tools come first. Then every screen that has tools inside it gets a card (the Lectern, a map, a session, a page, World settings, the lists and the rest): Open goes to the screen (or to its list, where you pick one first, like Open Maps), and its tools are the small links under it, each going straight to that tool (on a computer, point at one to see exactly where it is). The Worldbuilding kit is one card for the making tools: Generators, Look it up and the Archivist, and what is inside them, with a page’s Dress and coat of arms and the ready-made Beast and Family kinds (first in a world with no game). Last come the screens with nothing inside them, on their own. “Find a tool” narrows the cards and links as you type. Star the ones you use most and they stay in the sidebar. “New” marks a tool that came in an update after this device first opened the Toolbox, for its first two weeks here. The numbers say how many there are (and how much space files take). Search (Ctrl+K) finds every tool here by name too.',
  toolStars: 'Your starred tools. Star or unstar any tool on the Toolbox page; these stay here on every screen.',
  settings:
    'Everything about this world. On a computer the sections are listed down the left and the one you pick opens beside them; on a phone each is a card that opens a short screen, and Back comes back to the cards. Features (the big tools, switched on and off), the world itself (name, description, cover, game system), the calendar (on Date and time), sheets and pages (what a sheet holds, conditions, your own kinds of page, templates), players and sharing (sync, invite links, the wiki link, co-GMs), your account, this device (look, help tips, Discord, AI keys), data and backups (backups, the world as one web page, importing, recently deleted), advanced (one-shot reset, your own map pieces) and about. “Find a setting” finds any of them by name.',
  features:
    'Every big tool of the app in one list: what each is for, where its choice is kept (this world, this device or your account) and the way to set it up. Game tools and AI tools have an On/Off switch: off, they leave the menus for you and your players, and nothing in them is deleted. The others are set up where they live, a tap away.',
  findSetting:
    'Type what you want to change (“dark”, “backup”, “invite”, “Discord”): the list narrows to the sections that have it, and the settings that match are listed underneath. Pick one to open its section right at it.',
  everything:
    'Every kind of page in this world with how many there are, your own kinds included. Maps, places (shops and taverns too), people, factions and legends (deities too) have tabs of their own; items, events and your own kinds are only here.',
  needsYou: 'Everything waiting on you before the next session, each with one button. What players sent (questions, downtime, claims, new characters, the same as the Inbox), a session with no date or no plan yet, a recap for the session you just played, a session whose date went by without being played (“Did you play it?”), a backup that’s due and characters nobody plays yet. Under “Keep in mind” come reminders that aren’t counted in the red number: a few pressing quests and pages you’ve linked but not written. When nothing is waiting you’re all caught up.',
  sampleWorld:
    'A small, simple world for a first look: a coast, a town, a handful of people and two drawn maps with pins. Good for learning the basics in a few minutes. It has no tour: Vael Ardith is the full example, with a campaign ready to run and a Start here tour.',
  exampleWorld:
    'A complete world to explore and learn from: places, people, factions, gods, history, maps (the continent, a region, the town of Cinderford, a battle map and a dungeon), handouts and a campaign ready to run. Open it, look around, borrow ideas, or run it for your group. It lives only on this device unless you switch on sync, and World settings can reset it to new.',
  settingWorld:
    'A small world built for its own sake, with no game in it: a lake valley, three crowns and four hundred years, in about eighty pages. Because it has no campaign it opens as a worldbuilding world, with the game tools out of the way. Its Start here page tours the worldbuilding tools: Private and Public, Legends, the timeline as a line, details that are links and dates with a table of pages, and a map whose realms, roads and towns change as you drag the time bar. It lives only on this device unless you switch on sync, and World settings can reset it to new.',
  settingStartHere: 'Meridew’s Start here page is a tour in eight stops, each a real page or screen in this world. They are Private and Public, Legends, the timeline, details and sheets, the table of pages, roads, realms and layers on the map, the map through time, and places that open into maps of their own.',
  worldLook: 'Give this world its own cover picture and colour. They show on the Desk and on the world’s book in Your worlds. Players see them too.',
  theme: 'Candlelit is the dark look, Parchment the light one. “Match this device” follows your phone or computer’s own setting. Help tips are the little “?” beside titles; the Tips switch in the top bar turns them on and off too.',
  viewingAs:
    'Switch to Player to preview exactly what your players can see. Anything marked 🔒 GM only, GM notes and GM-only passages disappear.',
  previewAs:
    'Pick one player to see the world exactly as they do: what’s revealed to everyone, plus pages revealed just to them and passages written for their character. Without invited players you can still pick a character, to check their passages and their Common Room.',
  people:
    'The people of this world. NPCs and player characters are two kinds of person: the switch at the top goes between them (and to factions, in the player view).',
  places:
    'The places of this world, from regions down to single rooms. Shops (taverns too) are a second kind of place: the switch at the top goes between them. Places sit inside places, so a tavern can be in a town, in a region.',
  lore: 'History, legends and beliefs of this world, with the gods (deities) as a second kind: the switch at the top goes between them.',
  codex:
    'Every page of this kind in your world. A page can be part of a page of its own kind (a faction under a faction), and then the list shows them as a tree you can fold. Switch Cards to Table for a page per row, with a column for each detail. Every other kind of page is in Everything.',
  partOf:
    'A page can be part of another page of its own kind: a smaller faction under a bigger one, a chapter of lore under its subject, a quest’s side quests under it, an item under a set. Pick it in Edit, under “Part of” (places use “Inside” the same way). It then sits where that page is, its trail at the top shows the way up, and its list shows it folded under it. A page can’t go under one of its own pages. Delete a page, or change its kind, and the pages under it move up a level (Undo puts them back). Players see the nesting only between pages they can see.',
  questList:
    'Every quest, hook, mystery, promise and grudge, on one board. The columns are the stages: Hook (set up, not taken up yet) and In play, and with “Show finished” also Done, Failed and Dropped. Pressing, normal and slow burn say how soon a quest bites and order each column. “Next session” marks quests that touch your plan for the next session, and they come first. One that hasn’t moved in three sessions gets flagged so nothing is forgotten. Moving a quest offers Undo. Switch to Table for a quest per row, with a column for each detail. Loose threads used to be a kind of their own: they are quests now, at the same stage (a dangling thread is a hook, a tied-off one is done).',
  questStages:
    'Where the quest stands with the players. Hook: set up, but not taken up yet. In play: they’re on it. Done: finished, paid off or answered. Failed: it went wrong or time ran out. Dropped: left behind, or no longer matters. Done, failed and dropped note the session it ended in. Players see the stage of a quest you’ve revealed; dropped ones leave their Leads.',
  questsFromSession: 'Quests this session raised (a hook added during or after it) or ended. Add a hook here and it’s marked as raised in this session. It starts GM only, like any new quest.',
  quickAdd: 'Make a new page of any kind. It starts as GM only, so nothing is revealed until you choose. You can also press Ctrl+K and type “new npc”.',
  visibility:
    '🔒 GM only means just you. 👁 Players can see this means every player can see it. Click to switch. Pins, maps and sessions work the same way. A file goes wherever what uses it goes (Files says which).',

  // Pages
  entityPage:
    'A page in your world. Link other pages by typing @ or [[ and the start of a name, then pick from the list (or write [[Their Name]] in full); on a computer, point at a link to peek at that page. The sidebar shows the picture, maps it appears on, details and tags; below are the places and people inside it, the pages under it (a faction’s smaller factions) and every page that mentions it.',
  secrets:
    'Hide part of a page with the “GM-only passage” button: players never see it. “Secret for…” keeps a passage for certain characters only: pick their names and it is marked for you (written as “:::for Wren and Silas” on a line of its own, closed with “:::”). Names are suggested as you type.',
  revealTo:
    'This page is GM only, but you can still let particular players see it. Tick their names and only they get it, marked “Revealed to you”. Needs cloud sync and players who have joined.',
  pinRevealTo:
    'This pin is GM only, but you can show it to particular players: a clue only the rogue spotted, the hideout one character knows. Tick their names and only they get it on their map, marked “Only you see this”. It never goes on a map you show the whole table (Show this map (live)) or on the table screen. They see its name, note and layer name, as they would if it were revealed. The usual rules still hold: the map has to be revealed, and a pin under the fog waits until you uncover it. Needs cloud sync and players who have joined.',
  partyMarker:
    'Where the party is, on any map. Press Party and click the map to put the marker down, then drag it as they travel (or press Party and click again). One to a map. Players see it, on their own screens and on a map you show them; untick “Players see it” on the marker to keep it to yourself. A trip planned on this map with the Trip tool starts from the marker, and when the party arrives (Skip to arrival, or the last day at the Lectern) the marker moves to where the trip ended. “Take it off the map” removes it (Recently deleted keeps it).',
  gmNotes: 'Notes for you alone. They are never sent to players, not even on revealed pages.',
  formattedEditor:
    'Formatted: write the text as it will look. The buttons make headings, bold, italic, lists, quotes, web links, tables and a line across the page, and add page links and pictures; Ctrl+B, Ctrl+I, Ctrl+K and Ctrl+Z work too (⌘ on a Mac). A GM-only passage is a marked box you type in; “Reveal to players” on the box takes the box away and keeps the words, for players to read for good. Text pasted from a web page or Word keeps its headings, bold and lists and drops the rest. Markdown: the plain text box, for anyone who prefers it; both edit the same text, so switching loses nothing, and your choice is remembered on this device. A dashed box marked “Kept as typed” is Markdown the formatted view can’t show, kept exactly as it is. As players see it: the text as players will get it, without the GM-only passages. The same editor writes page descriptions, a session’s Plan, What happened and the players’ recap, notes on map pins and story chapters.',
  fields: 'Free-form details like stats, prices or alignment. Add whatever your world needs. Click the eye to make a detail 🔒 GM only: players never get it, even on a revealed page. Any kind of page can also have a sheet (World settings › Sheets and pages): the same details on every faction, say, which come first here, ready to fill in, and can be a link to a page, a date, a pick-list or a tick box.',
  detailKinds:
    'Give every page of a kind the same details, so every faction has a Seat, a Ruler, a Founded and a Standing. Each detail can be a word or two, a number, a link to a page (find it by typing; it follows the page if you rename it), a date (written your way, or picked on your calendar so it sorts exactly), a pick from a short list you write (shown as a coloured chip), a yes-or-no tick box, or a heading to sort the rest under. Pages keep any other details you type, and nothing has to be set up. The same details become the columns when you look at that kind of page as a table. A link to a page players can’t see is left out for them, name and all, until they can see that page.',
  pageTable:
    'Every page of this kind as a table: a row for each page and a column for each detail. Click a heading to sort by it (dates sort by your calendar, pick-lists in the order you wrote them, numbers by size); click it again to turn the order round. “Columns” chooses what shows, “Group by” gathers the rows under each choice of a pick-list, link or tick box, and “Download as a spreadsheet” saves what you see as a file Excel, Numbers and Google Sheets all open. The filter box searches the columns too. The columns come from the kind’s sheet (World settings › Sheets and pages) and from any details its pages have, so it works with no setting up. “Filters” puts a box under each heading: pick one of the things a column says (or “Nothing written”), or type words it must have, and only those rows stay; several filters narrow it together, and “Clear filters” lifts them. Tick rows to change those pages together (see the tip on the bar that appears). A 🔒 marks a detail only you see. Your choices are kept with the world, so the table opens the same way on your other devices.',
  pickPages:
    'The pages you ticked, changed together. Reveal or Hide them (revealing shows first what players will get of each, as on a page). Tags adds a tag to all of them or takes one off. Move puts them under another page (a place holds anything; other pages hold their own kind) or back at the top of the list. “Copy to another world…” copies them into another of your worlds. “Save as a file to share” downloads them as a small file of plain-text pages for another GM (they bring it in with World settings › Data and backups › Import pages › Obsidian or Markdown); GM-only pages and passages are in it. Delete sends them to Recently deleted. Everything here has an Undo in the note at the bottom. Ticks only ever count for rows you can see: filter the table and the hidden rows are let go.',
  tagManager:
    'Every tag in this world, with how many pages have it. Rename changes it on all of them at once; rename it to another tag’s name and the two are folded into one. “Take off everywhere” removes it from every page (the pages stay). Each change has an Undo, and every page keeps its earlier version in History.',
  copyPages:
    'Copies pages into another of your worlds: a pantheon, your random tables, a town and everything in it. Everything written on a page comes along (text, GM notes, details, tags, its picture), and so does whatever ties the copied pages to each other: one inside another, a relationship, a link in a detail. A tie to a page you didn’t copy is left behind (a link stays as its words), and so are map pins, who the page was revealed to and its place on the first world’s timeline. Copies start GM only. A page the other world already has by that name is left out, and you’re told which. A kind of page the other world doesn’t have is made there. Nothing changes in this world, and Undo takes the copies out again.',
  stories:
    'The books written in this world. A story is a set of chapters, written here beside the world it is about: name a place or a person and it links to their page, and each chapter can draw on a session. A story starts private. “New story” makes one with an empty first chapter. Stories are pages underneath, so they sync, keep earlier versions and wait in Recently deleted like any page, but they stay out of the world’s own lists and links.',
  storiesRead:
    'Stories written in this world that have been shared with you. Pick a chapter from Contents and read; the buttons at the foot turn the page. “Take it with you” prints the story or saves it as a PDF, a Word file or an ebook. A chapter marked “Written by” a name was written by that player.',
  storyWriter:
    'Chapters down the left, the chapter you are writing in the middle, and what it can draw on to the right. Everything saves by itself a moment after you stop typing. Each chapter has its own lock: a new one is private, and “Players can see this” (or Public) lets readers have it once the story itself is opened to them in About. A passage marked private inside a chapter is a note to yourself and never leaves your device’s copy. History brings back an earlier version of a chapter; the ⋯ button moves a chapter earlier or later, sets it beside the story, or deletes it. Read shows the story as a book. Export saves it as a Word file or an ebook, or opens the print screen for a PDF: all three leave out private passages and anything set beside the story. “Part” groups chapters into parts; Comment, in the chapter’s toolbar, leaves you a note in the margin; About sets the cover, the typeface and the page size.',
  storyDraw:
    'What the chapter can draw on. Sessions: pick a session and its moments, quotes, recap and your own notes on what happened are listed; Add drops one into the chapter where your caret is, as a line of its own, for you to rewrite in your voice, and marks it Used across the whole story (press Used to unmark it). Lines with a lock come from notes only you can read. World pages: find a place or a person and Link puts a link to their page in the sentence you are writing; the pages a chapter already names are listed first. Players: chapters your players have sent for this story. Nothing here is written for you: what goes in is what was noted at the table.',
  storyParts:
    'A part groups the chapters after it, up to the next part, as books do (“Part Two: The Long Road”). Press “Part” to add one at the end, then move it where it belongs with its ⋯ button, as you move a chapter: a chapter moved past a part changes part. Chapters keep their numbers straight through the book. A part can have a few words of its own (an opening line, a verse), shown on its own page. Reading, print, Word and the ebook all show the parts, and Word’s navigation pane and the ebook’s contents list each part’s chapters under it. Deleting a part keeps its chapters.',
  storyComments:
    'Notes to yourself in the margin. Pick some words in the chapter and press Comment in the toolbar (or Ctrl+Alt+M), then write what you want to remember: “check her age here”, “too slow”. The words are marked in the text; a click on them opens their comment here, and a click on a comment’s words here finds them in the text. Done keeps a comment but stops marking its words; Delete takes it away (with Undo). Comments are yours alone: they are never in the chapter, its files, its print or anything players read, and they follow the chapter to your other devices. If you rewrite the words a comment is on, it stays, marked as changed. In Markdown the words aren’t marked; switch to Formatted to see them.',
  storyLook:
    'How the story looks as a file. The cover is a picture from your world (or a new one): it is the first page of the Word file, the printed book and the ebook, and the picture readers see on the shelf. The typeface and page size are used by the Word file and the printed book (PDF); an ebook takes the typeface, but its reader chooses the page. Smaller pages get slightly smaller type and margins, as printed books do. Players who can open the story see its cover.',
  storyAside:
    'Chapters kept beside the story: not part of the book, so they are left out when you read it through or export it as Word, an ebook or PDF. (One that is marked for readers can still be read under “Beside the story”, in the app and in the world saved as one web page.) A chapter a player sends starts here. Open one and press “Add to the story” to put it at the end of the book (then move it where it belongs), or use ⋯ › “Keep beside the story” to take any chapter out without deleting it.',
  storyPlayers:
    'With “Players can send in chapters” ticked in About (and the story opened to players), a player who has joined sees “Write a chapter” on the story. What they send arrives here and in your Inbox; nothing changes until you take it. A chapter you take is marked “Written by” their name for good, and waits beside the story until you add it in. You can edit it like any chapter.',
  storyCheck:
    'A second pair of eyes for continuity. It gathers the chapter (or the whole story), your own notes on every page it names and the session it draws on, and opens Claude or ChatGPT with one request: list where these don’t agree. It is asked not to rewrite or continue the story. The message is put together on this device and goes only to the chat you open; your private notes are in it, because that is what it checks against. Long stories are copied for you to paste instead. Hidden when the world’s AI tools are hidden.',
  storyWrite:
    'Write a chapter of this story yourself: a scene as your character lived it, a letter, what happened elsewhere. It goes to your GM, who can take it into the story under your name or send it back with a note. Until you send it, what you have typed is kept on this device.',
  campaignStatus:
    'What a campaign’s status does. Planning: not played yet; it becomes Active by itself when you start or play its first session. Active: being played; its next session is on the Desk, and comes first if two campaigns are level. Paused: off the Desk, the Session area, “Needs you” and the players’ “next session”, until you press Carry on (on the Desk, the Session area or the campaign); starting one of its sessions carries it on too. Finished: off them as well, until you press Back on the Desk on the campaign; its sessions and recaps stay on the campaign’s page and the Timeline. A session that is still being played stays on the Desk until you wrap it up, whatever the status.',
  finishCampaign:
    'Marks this campaign Finished. It leaves the Desk and the Session area, its sessions and recaps stay, and this page then offers the keepsake, a book of the whole campaign for everyone who played, with an epilogue you write for each character. Undo in the note, or Back on the Desk, puts it back. The same as Finished under Campaign settings › Status.',
  gameSystem:
    'Which game you’re playing. Each campaign has its own; the world’s default game system is used where no campaign says. The one rule: the game of the campaign on the Desk (the next session’s), else the world’s. Look it up opens on that game, reading a pasted character sheet assumes it, and Claude is told it. A character who plays in one campaign goes by that campaign’s game, and so does a player.',
  hiddenCampaign:
    'A campaign you’re still planning can stay 🔒 GM only: players don’t see it or any of its sessions until you switch it to 👁 Players can see this.',
  pictures:
    'Type @ or [[ and the start of a page’s name to link to it: pick it from the list (arrow keys and Enter work too). Put pictures in the text: paste one, drop one in, or use 🖼️ Picture. Players see a picture once the text around it is revealed to them (not inside a GM-only passage).',
  search: 'Finds pages by name, nickname, summary, details, tags and the words in them, plus sessions and maps. Several words find pages that have all of them, in any order (“mercy fort” finds Fort Mercy), and each result says what kind of page it is. It also does things: type “new npc” to make a page, or “clocks” to go there. Places come first, and the tools inside a screen are there too: “initiative”, “dice” or “timer” open that panel of the Lectern, “fog” the maps, “calendar” Date and time. Press Ctrl+K (⌘K on a Mac) anywhere to open it. In the player view it only searches what players can read.',
  news: 'What’s happened since you last looked: new pages, handouts and session recaps, answers to your questions, and what changed on pages you already had (new writing, someone’s fate, a clock that moved). Tap one to read it, and “Got it” when you’re done.',
  backupReminder: 'A reminder to download a backup of this world every two weeks (monthly with cloud sync on). Save the file somewhere safe, like Google Drive or a USB stick. “Later” asks again in a week.',
  aliases:
    'Other names this page goes by, like “the Harbourmaster” for Corvin Vane. A [[link]] to any of them finds this page. Nicknames are for you: players don’t see them. Renaming a page updates every link to it. For a GM-only page, text your players can read keeps the old name (so the new one stays secret), and the old name is added here.',
  gmTags: 'GM-only tags, like “traitor” or “recurring”. Players get the ordinary tags of a revealed page, never these.',
  history:
    'Every time you save a page, the version before is kept on this device (the last 40). Look at an old version or restore it; restoring keeps today’s version too, and who can see the page stays as it is now.',
  recentlyDeleted:
    'Pages, sessions, campaigns, maps, map pins, files, corkboards and sounds deleted on this device, or on another device that syncs this world. Each asks first, except a map pin, a corkboard and a sound, which go at once. Pages, sessions, campaigns, maps, pins, files, corkboards and sounds leave an Undo note too; after that, Restore here brings anything back as it was: a page with the places inside it and the pages under it, what it carried and its map pins; a session or campaign with its notes, recaps and recordings; a map with its pins; a pin on the same spot of its map (restore the map first if that went too). A whole world, or its cloud copy, never comes here: those ask you to type the world’s name, and only a backup brings them back. When two devices change the same session, corkboard or world setting at once, this device’s version is kept and the other one waits here, marked “changed on another device”. Things other than pages are kept for a month; “Delete forever” or “Delete all for good” frees the space straight away.',
  oneShot:
    'Run this world again and again, for one table after another. Making it a one-shot saves the world as it is now as its starting point; after a game, “Reset for the next table” puts everything back the way it was: reveals, fog of war, clocks, the time of day, handouts, who’s alive, loot, quests and the sessions. Changed your prep? “Update starting point”. The starting point is kept on this device only; on another device, save one there before anyone plays, or use a backup downloaded from this world.',
  oneShotReset:
    'Before anything changes, this lists the pages that changed since the starting point. Tick any fix to your prep you want to keep: it stays as it is now and becomes part of the starting point. A short record of the run (date, who played, recap and notes) goes on the GM-only “Past runs” page, which resets never touch. With players online you can also remove them (the next group joins with the same invite link), free up the characters they claimed and clear their group notes. What the reset replaces stays in Recently deleted for a month.',
  templates:
    'A template is a starting point for new pages, like a “Dungeon room” with the headings and details you always fill in. Templates are always GM only and never appear in lists. Make one with “Save as template” in any page’s editor (Edit).',
  lifeStatus:
    'Mark a character alive, dead, missing or captured. It shows in lists, on map pins and at the Lectern. Players only see it if you tick “Players know”.',
  print: 'A clean copy to print or save as a PDF (choose “Save as PDF” in the print window). The player copy leaves out secrets, GM notes and anything not revealed.',
  customTypes: 'Add your own kinds of page, such as Ships, Spells or Gods of the Deep. Each gets its own section in Everything.',
  kindsOfPage:
    'Everything about what a kind of page is in this world, in one place: your own kinds of page (Ships, Spells…), the sheet each kind has, the conditions offered in a fight, and templates.',
  sheetSetup:
    'The details every page of a kind has (player characters, people, places, factions, your own kinds…), in order and under headings, and where each shows. Characters start with a starter set for the world’s game (D&D, Pathfinder, Daggerheart, Call of Cthulhu and more), so you may never need to open this; other kinds start empty. Each detail is a word or two, a paragraph, a number, a link to a page, a date, a pick from a short list (write the choices with commas between), a yes-or-no tick box, now and most (13 / 20), or tick boxes to count (Hope, Stress, death saves); “A heading” puts the details after it under that name. The details are also the columns when you look at that kind as a table. For characters, tick where each shows: a column on the party card, a chip on the combatant’s line in the turn order, a tile on the player’s phone (tick boxes there can be tapped by the player). Pages keep their details as they are: the sheet finds them by name, including other names it knows (Armor Class for AC). A detail with the lock is GM only: players never learn its name. Players see a page’s details under the same headings as you do. For that they get a heading and the names of the details under it only once a page they can read has one of those details, and never one with a lock or a pick-list’s choices. Click the lock on a heading to keep the heading itself to yourself; the details under it that players know then show with no heading.',
  conditionsList:
    'The conditions offered on every combatant at the Lectern, ready-made for the world’s game (Pathfinder’s Off-guard, Daggerheart’s Vulnerable…). Add your own or take some off; “Back to the ready-made list” undoes your changes. Players are only told ready-made conditions from this list, never one you typed in on the spot.',
  sheetTicks:
    'Tap a box to tick it, or tap the last ticked box to take it off. It changes your character’s sheet at once, and your GM sees it.',

  // Maps
  maps: 'Upload a map image or draw one in the map builder. Then drop pins and draw regions, and link them to pages so clicking them shows what is there. A Dungeondraft export (.dd2vtt) uploads too: it comes in with its squares set, and its walls and doors let the fog’s Room tool uncover one room at a time.',
  mapView:
    'Click a pin, region or line to see what is there. “Enter” opens a more detailed map, such as a town inside a region. As GM, use the toolbar to add pins, regions and lines (roads, rivers, borders). Clicking one shows its page first (Open page); “Edit pin” changes its name, colour, page, layer or note. The row above the map shows and hides the map’s layers. On a laptop the toolbar starts with Build | Play and shows one side at a time. Build has the tools that mark and set up the map: Pin, Region, Line, Party, Edit map, Export, Hexes, Print, Map settings, Layers and Time. Play has the tools for the table: Ruler, Trip, Ping, Draw, Tokens, Shapes and Show this map (live). Select and What players see are on both. A tool of the side you leave is put down; a map you are showing players opens on Play, and otherwise the side you used last in this world comes back (it is kept on this device). On a phone every tool is on the bar along the foot of the map or in All tools.',
  playersSee:
    'Everything that decides what players see of this map, in one panel. Fog: switch it on, then uncover or cover a circle, a box, a shape or a room, with Undo and Redo, Uncover all, Cover all and Remove fog; the fog tools work on the map while the panel is open. How it lifts: By hand (you uncover it), Party’s view (it also uncovers itself where the characters can see) or Each their own, with “They see” on a map with no walls. Light: Daylight, Dim or Dark, the lights you put down and the one the party carries. The longer notes on walls, doors and the torches drawn on the map are under More. Players never get any of this, only the picture with the fog and the dark painted on.',
  mapLines:
    'Draw a road, trail, river, border, sea route or wall over the map: pick Line, click along its way (a few clicks are enough: it is drawn as a flowing curve, except a wall), then Finish line. With “Join to pins” ticked, a click close to a pin puts that bend on the pin, so a road ends in the town and not beside it; clicking the pin itself does the same. Reshaping has the same tick box for the bends you drag. When it is finished, “What is this?” offers to find or make its page. It works like a pin: give it a name, link it to a page (“The Salt Road”), write a note, and reveal it when you are ready. It starts hidden from everyone else, and a page it links to stays hidden until you reveal that page too. Clicking a line shows its page, which two pins it runs between and, on a map with a scale, how long it is and how many days on foot. “Width” in Edit line makes it thinner or heavier. “Reshape” shows a dot on every bend: drag one to move it, tap a small dot to add a bend, tap a big dot to take it out; “Put it back” undoes the reshaping. A new line goes on a layer named for its kind (Roads, Rivers…), which you can change. On a map with fog, a revealed line shows once any bend of it is uncovered, and then all of it shows.',
  lineWidth:
    'How heavy this line is drawn: Thin, Normal, Thick or Bold, measured against the usual weight for its kind (a river is wider than a trail to begin with). A great river or a king’s road can be Bold, a goat track Thin. A realm’s outline takes a width the same way. Players see it as you do, on the map, in print and on the exported picture.',
  mapAges:
    'For a map whose land itself changes: a coast before the sea came in, a forest before it was cleared. The map’s own picture is how it looks today. Give a date and a picture, and that picture is shown whenever the time bar under the map is on that date or before it (up to the next earlier picture, if you add several; a second picture given the same date takes the first one’s place). From today on the map always shows its own picture. Pins, roads and realms keep their places, so use a picture the same shape as the map: it is stretched to fit if it isn’t. The bar marks the day the picture changes, and “Jump to” lists it. These are your own: players and readers get today’s picture at every date, and the files stay GM only. Printing your copy at an earlier date prints that picture.',
  layersElsewhere:
    'Layers your other maps in this world have and this map doesn’t yet. Tap one to add it here, so every map sorts its things under the same names. The Layer box of a pin offers them too. When you rename a layer that other maps also have, the panel asks whether to rename it there as well (Undo in the note at the bottom puts those back).',
  mapRealm:
    'Turns this region into a realm: its outline becomes a flowing dashed border in its colour, with a light wash inside and its name written across it (moved off any pin that stands in its middle). Link it to the faction or place it belongs to, and put it on a layer (it starts on “Realms”) so borders can be hidden when the map gets busy. Untick to go back to a plain region. “Reshape” moves its bends.',
  mapToolBar:
    'On a phone, the map’s tools sit along the foot of the map, five of them in thumb reach, and “All tools” has the rest. Hold a tool (in All tools, or on the bar) to put it on the bar or take it off; a full bar gives its last place to the new one. “Change the bar” does the same with a tap, and “Put back the usual tools” starts again. Which tools are on the bar is kept on this device. The tool you pick puts its options in a sheet over the foot of the map: drag its handle up for more, tap it to fold the sheet down to one line, × puts the tool away.',
  liveMap:
    '“Show this map (live)” puts this map on every player’s screen as they may see it: the fog stays on, and GM-only pins, pieces and labels are left out. It is their copy of the picture, never yours. While it is up it stays live: clear or put back fog, or reveal a pin, and their phones and the table screen follow within a second or two, without pressing Show again. The table screen keeps the whole map in view; on a phone each player can drag and pinch their own view. “Stop showing” at the top takes it down, and Undo puts it back. A map players can’t see goes out under a name you choose, as a picture only, with no pins. A player who opens the app late gets the map as it stands now. If you use two devices, the one where you pressed “Show this map (live)” or last changed the fog is the one that keeps it live.',
  printMap:
    'Print the map, or save it as a PDF. The GM copy is your own picture and, if the map has numbers, every numbered pin and the whole key. The player copy is what players may see: the fog stays on, and GM-only pins, pieces and key entries are left out. A map that is GM only prints as its picture alone, without its name.',
  fog:
    'Hide the map from players and uncover it as they explore. Uncover a circle (its outline follows the pointer at the size you set; drag to uncover a trail), a box or any shape; switch to Cover to hide a part again. Undo takes back the last one you made (a whole room or trail at once) and Redo puts it back. In Party’s view (How it lifts, in What players see) the map also uncovers itself where the characters’ tokens can see. Players get a copy of the picture with the fog painted on, so covered areas and the pins in them can’t be peeked at. While the map is on players’ screens (“Show this map (live)”), what you uncover or cover shows there at once. A region you drew (a room, a district) has its own Uncover and Cover again when you click it, so you draw the outline once and open it with one press. After drawing a fog shape, “Keep as a region” in the note at the bottom turns the same outline into a region you can name.',
  signOut: 'Signing out stops cloud sync on this device; your own worlds stay here. If you joined worlds as a player, it asks whether to remove their copies from this device too. You stay in those worlds: sign in again and Your worlds lists them to open. On a shared or borrowed computer, choose “Sign out and remove all worlds and keys from this device” instead: it saves your latest changes to your account first, says what goes (a world that’s only on this device is gone for good, and so are recordings made here), then removes everything the app keeps on this device, AI keys included.',
  syncProblem: 'Cloud sync stopped, or finished with something to tell you (a file that didn’t upload, say). Nothing is lost: your changes stay on this device and go up once sync works again. “Try again” syncs now; if it keeps failing, check you’re online and signed in (World settings › Players and sharing).',
  appUpdates:
    'The desktop and phone apps carry the Warded Atlas inside them, so they update apart from the website. The desktop app fetches a new version by itself and puts it in when you restart. The phone apps update from Google Play or the App Store, like any other app. Your worlds stay through every update. Saving a file in an app asks where to put it.',
  deviceStorage: 'How much room this app’s worlds, pictures, recordings and Recently deleted take in this browser, and whether the browser has promised to keep them. Without that promise a browser may clear the data when the device runs short of space (Safari on an iPhone can after a week unused), so keep a backup. Installing the app to your home screen usually earns the promise.',
  unusedFiles: 'Files no page, map, handout, sound or session uses (as a picture, in its text, or as a recording). Handy for tidying up: deleted files go to Recently deleted for a month. Each file also says what uses it.',
  stock: 'Items a shop sells (or that are kept at this place): set an item’s “Carried by, or sold at” to the shop. A shop you roll in Generators comes with its stock already made into item pages here. The price is the item’s Price detail; players see it when the item is revealed to them, and a player who joined your world can tap “I’d like this” to ask you for it (or, in a shop with “Players can buy here” ticked, buy it with the party’s purse). “Sold to the party” moves one into the party stash, reveals it, and takes the price from the purse (Undo puts both back).',
  showToSome:
    'Show a handout to some players only: tick who. It pops up on their phones and waits in their Handouts; it never goes on the table screen or anyone else’s phone, and nobody is told who else got it. What’s on everyone’s screens stays as it is. A page revealed to some players by name can be shown only to them. Show this page or Show this picture (for everyone) or Stop showing takes it off their phones.',
  myStory:
    'Your character’s story so far: the sessions they were at (newest first, each with its recap), the awards and lines your GM noted for them, and what people say of them. It’s built from what you can already see, and fills in as you play.',
  myPortrait:
    'A picture of your character, from your own photos or drawings. It’s made smaller on your device, then your GM and everyone at the table see it on your character’s page. Your GM can change or remove it.',
  shopChoices:
    'How the shop is rolled. Prices: bargain, fair or steep. Town: a village has fewer and cheaper things, one of each; a city has more of each and dearer prices. Stock: how full the shelves are. For any game, make a table whose name starts “Stock:” (“Stock: Spaceport chandler”), one thing per line with its price after a bar (“Plasma cell | 40 cr”), and it shows here as a kind of shop. Saving makes each thing an item page in the shop, GM only until you reveal it.',
  tavernMenu:
    'What an inn serves today, with no AI: about 300 dishes and drinks written for the app. Every house has bread, ale and something from the pot; an alehouse stops about there, a merchant’s table adds roasts, pies, fish and sweets. Kitchen picks whose cooking it is: plain country fare, dishes named in English or French cookbooks of the 1300s and 1400s, or the spice road’s (your world has potatoes and tomatoes too, as “earth-apples” and “love-apples”). A fish day serves no meat. The season keeps strawberries to summer and brawn to winter. One line is the cook’s pride, and sometimes there is none of something today. Tick a line to keep it, then roll again.',
  aleCosts:
    'The one number every menu price hangs on. Say what a mug of ordinary ale costs in your world, in the coin people pay with (in plain letters: cp, sp, crowns, credits), and bread, pies, wine and beds are priced beside it the way they were in a medieval town (a loaf a little less than the ale, a meat pie four mugs’ worth). With copper, silver and gold, dearer things are written in the next coin up. Change it and every menu you make follows, in this world only; menus already on a page stay as written.',
  menuButtons:
    'Two ways to keep a menu. “Put it on the page” writes it under a “Menu” heading on the tavern’s page (in place of the menu there before; the old text stays in the page’s History), where players read it once they can see the page. Its last lines, for you alone, link the old dishes to their real recipes at Medieval Cookery. “Make it a shop” makes each line an item with its price in the tavern’s Stock, shown or hidden like the tavern itself, so “Sold to the party” and “Players can buy here” work on a mug of ale. A new menu takes the last one’s items away (they wait in Recently deleted). Both have Undo. For a new tavern, roll one under “Roll something new”: it opens with a menu of its own.',
  shopOpen:
    'Tick it and players who joined your world can buy what this shop sells themselves, with a Buy button by each item they can see. The price (the item’s Price detail, not a GM-only one) comes out of the party’s purse, and one of the item goes into the party’s stash. They can’t spend more than the purse holds, and you see “… bought …” if you have the app open. Untick it to go back to “I’d like this”.',
  buyHere:
    'Your GM opened this shop for buying. Buy pays the price shown from the party’s purse (not your own money) and puts the item in the party’s stash, where everyone sees it. Nothing happens if the purse is too light or your GM just changed the price; you’re told why. Something without a price? Use “I’d like this” to ask your GM.',
  wantThis:
    'Ask your GM for something in this shop. They see your request with your name (in their Inbox, and as a note if they have the app open), and they sell it to the party when it’s agreed.',
  scenePin: 'Where this scene happens on a map. Tapping that pin on the map then shows “Scene: …” with Start, for the session you’re preparing or playing, so you can run it straight from the map.',
  pinLayers:
    'Layers sort what is on a map. Put each pin, region and line on a layer by name, like “Roads”, “Realms”, “Quest sites” or “Danger” (type your own in its Layer box, or pick one you used before, on this map or another map of the world). The row above the map has a chip for each layer: a lit chip is showing, tap it to hide that layer and again to bring it back; “All” shows everything. Your choice stays in the address, so Back keeps it. The Layers button at the top lets you rename layers, put them in order, add one before anything is on it, remove one (its things stay on the map) and tick “Starts hidden” for a layer you only want now and then. Players see the layers of the things they can see, and can hide them on their own screen; a layer whose things are all hidden from them (it has a lock here) never reaches them, not even its name.',
  placePrompt:
    'When you put a pin on a map, or finish drawing a region, a road or another line, this asks what it stands for (for a region or a line it is headed “What is this?”). A region can be a realm: type a name, and “+ New faction … it is their realm” makes the faction’s page and draws the region as a realm, and so does picking a faction you already have. Start typing and pick a place or a map you already have: the pin takes its name, links its page, and opens its map. If it doesn’t exist yet, type its name and press “New place” to make its page, or “New place, and draw its map” to go straight to drawing it (a town on a continent’s map starts as a town map). A new place is kept from players until you reveal it, and it goes inside the place this map shows. “Just a pin” leaves the pin plain. Untick “Ask this each time” to stop the box opening; “Find or make its place…” in a pin’s editor opens it again. In the map builder it opens when you place a single town or landmark on a world map.',
  mapTime:
    'A map through time. Anything on a map (a pin, a region, a road, a river, a realm) can say when it appears and when it is gone, and where it stood or how it was shaped at other dates. Pick it, choose Edit, and open “Through time”: fill in “On the map from” and “Until” with a year (and a month and day if it matters; leave them empty for “always”). For a town that moved or a border that shifted, give the date under “It moves from” or “Its shape changes from” and press Add: the map jumps to that date, and dragging the pin or pressing Reshape now changes it from then on, while earlier dates keep the old spot or shape. The bar under the map picks the date: drag it, step to the next change with the arrows, press Play to watch the map change, or pick from “Jump to”, which lists every change on this map and the events of your timeline. While Play runs, a pin that moves glides to its next spot. If the land itself changed, “Earlier pictures” in Map settings gives the map another picture up to a date. The gold marks on the bar are changes, the grey ones timeline events, and the line under the date says what the timeline has going on then. “Today” goes back to the map as it is now (the date in your calendar; with no calendar, the latest). The Time button at the top shows and hides the bar. Printing prints the date showing; “Show this map (live)” always shows today. Players get the dates only of things they can see, and of those only what has happened by today in the game: see “What players get” under “Through time”.',
  pinDates:
    'Players only ever get what has happened by today in the game (the date on your calendar). A pin that appears later isn’t on their map yet; a move, a new shape or a last day still to come reaches them when its day comes, so you can plan ahead on something they already have. Move today forward and it follows. A world with no date set for today has no “later”: players then get every date. Tick “GM only” beside a date or a move to keep it from them whenever it is: with a GM-only first day the thing looks as if it was always there, with a GM-only last day as if it still is, and a GM-only move never happened for them. The same holds for a map you show players live, print, the exported picture and the world saved as one web page.',
  mapNumbers: 'For dungeons and towns: switch on “Number the pins, with a key” in Map settings and each pin and linked piece gets a number, like a published adventure (“4. The ossuary”). Key lists number, name and one line; tap one to find it. Numbers stay put as you add and reveal pins; “Number again” starts over. The Export picture and Print can include the numbers and key. Players see only the numbers and key entries they can see.',
  pinOnMap: 'Opens the map you pick ready to place a pin for this page: click the spot and the pin is made, linked to the page and named after it. It starts GM only, like a new page.',
  mapVersions:
    'The map builder saves as you draw. Before each spell of drawing it also keeps the map as it was (the last ten, on this device only), so a fill or erase you regret after closing the tab can still be put right. “Name this version” keeps the map as it is now under a name, until you delete it. Restore puts that drawing back, with the pins of its linked pieces, and the players’ copy is redrawn from it; Undo takes a restore back.',
  mapBuilder: 'Draw a map from scratch: paint land and water, draw roads, rivers and borders, place mountains, forests and towns, and add labels. It then works like any uploaded map: pins, regions, fog and the player view. On a computer each tool has a key: V Select, H Pan, B the brush (Land or Ground), D Rooms, C Coast, L Line, P Place, T Label, E Erase; Esc goes back to Select. On a phone the map fills the screen: the tools are along the bottom, tap the line above them for the tool’s options, and ⋯ at the top has zoom, Fit, Export, Versions and the layers. Pinch to zoom and drag with two fingers to move around.',
  newMap:
    'Pick what you are drawing. “World or region (side view)” is for continents and kingdoms: start with open sea or all land. “Town or city (from above)” is a town seen from above. “Battle map or dungeon (5 ft squares)” is on a grid for fights: start with solid rock to dig a dungeon, or with grass, dirt or paving for an outdoor fight. Small, Medium or Large sets how much room you get: pick the size you’ll need, since it can’t be changed afterwards.',
  mapScene:
    'A world or region map is a side view, the old fantasy-map way: mountains, forests and towns drawn as little pictures. A town or city map is seen from above, like a bird flying over: paint the ground, draw streets and town walls, and place houses, a castle, docks and fields. A battle map is also seen from above, on a grid for fights: paint the ground, add fences and walls, and place trees, rocks, tents and buildings. Dungeons are battle maps too: dig rooms out of the rock with the Rooms tool. Changing the kind of a map you have drawn on tells you if something on it (a coast, painted ground, rooms) won’t show on the new kind; it stays in the drawing for when you switch back.',
  mapLight:
    'Make a map dim or dark, and players see only what the lights reach. Pick Dim (dusk, a dim hall: half dark outside the lights) or Dark (night, a dungeon). Put down torches, lanterns, campfires or a Light spell by clicking the map, and drag them to move them; each gives bright light and then dim light as far again, as in the rules. “The party carries” puts a light on the party marker, so it goes wherever the party does; a token’s card says what that token carries (Carries), and its light goes with it. Walls, closed doors and solid pieces drawn in the map builder (and the walls and doors of a Dungeondraft map) stop light, as does a door you shut with a click, while one you open lets it through; torches, braziers and campfires drawn on the map light up too. You see the dark lightly, to work under it; players get the picture with the dark painted on, made on your device, so nothing in the dark can be found by opening it. It works with fog of war: the fog covers what the party hasn’t found, the dark what they can’t see now. Daylight takes the dark away again. Pins players can see still show in the dark.',
  mapDoors:
    'Click a door’s round badge on the map to open it, and click again to shut it (or tab to it and press Enter or Space); the note at the bottom has Undo. It works on the doors drawn in the map builder (secret doors too: their badge is dashed) and on the doors of a map brought in from a Dungeondraft .dd2vtt file. On a .dd2vtt map windows get a badge too, since the file doesn’t say which is which, and every one starts shut. An open door lets light and players’ tokens through; a shut one stops both. A door you haven’t clicked is as it is drawn: one drawn open lets both through. Bars, a portcullis that’s down, iron gates, windows and curtained archways aren’t doors here: they stay as drawn. The badges show while Select, Tokens, the fog or the light is in hand. Players don’t see your badges. Where a door you clicked is open or shut unlike its picture, they get a small badge on it, only where they can see it: where the map is uncovered and, on a dark map, where a light reaches. A secret door you never opened stays a wall for them. On a dim or dark map their picture changes too, as light goes through an open door. A .dd2vtt map brought in before doors could be opened has its doors inside its walls, with nothing to click: bring the file in again (Maps › Upload map image) for doors that open. That makes a new map: the old one’s pins, fog and tokens stay on the old map.',
  partyView:
    'How this map gets uncovered. By hand: you uncover it with the fog tools, as always. Party’s view: it also uncovers itself wherever the player characters’ tokens (and any token you lent to a player) can see as they move, in a straight line until a wall or a shut door stops it (on a map with no walls, all of it at once, or as far as “They see” says). The party shares one view: what one character sees, every player sees. Each always sees the square it stands on; on a dark map they see only what a light reaches, plus each one’s “Sees in the dark” (on its card). What they have seen stays uncovered when they walk away; cover a part again by hand and it stays covered until a character sees it again. A foe no character can see is hidden from players, with “out of sight” under it on your map, and shows again as soon as one does; a foe you hid yourself stays hidden, and a foe you lent to a player is one of the party’s eyes. Each their own: the same, and each player’s own screen also covers what other characters have seen since you switched it on that their own character hasn’t (a player with no token of their own on the map sees it all). There a foe shows only while their own character sees it. What was uncovered when you switched it on, and what you uncover by hand, is everyone’s. A token taken off the map starts again from nothing; move or resize the squares and what each has seen moves with them (on hexes it starts again). Your map, the table screen and your preview keep the party’s view. Players’ apps still get all the party has seen, so it keeps the game fair, not a secret from a player who takes their app apart. Switching it on with the fog off covers everything except what the party sees now; with the fog in use it keeps what you uncovered and adds what they see. Undo takes back what switching on did (a door you opened or a light you moved since stays). By hand keeps what is uncovered and shows again every foe that was out of sight. It is worked out on the device showing the map on players’ screens or, while it isn’t shown, the one with the map open in front of you.',
  seesInTheDark:
    'How far this character (or this token you lent to a player) sees without light, in feet (empty: not at all). It starts from the first number in a “Darkvision” detail on its page; a number here is for this token only. It matters only on a dark map in Party’s view (How it lifts, in What players see): what the token can see within that reach is uncovered, and players’ picture shows it dim, not lit, while the token stands there.',
  theySee:
    'How far the characters see on this map, for a map with no walls at all (an open field, a hex map, a picture with no walls drawn). It is in feet on a map with squares, in miles on a map with hexes, else in the unit of the map’s scale. Each character, and each token you lent to a player, uncovers what is within that distance of its token, in a straight line, and always the square or hex it stands on; on a dark map only where a light reaches or its sight in the dark, within that distance too. A square or hex counts when its middle is within reach. Leave it empty to see the whole map (0 counts as empty). A smaller number later covers nothing they have already seen. A map with walls has no box: the walls stop their sight, and a number left from before counts for nothing.',
  tokenCarries:
    'What this token carries: nothing, or one of the lights the party can carry (a candle, a torch, a lantern, a campfire, a Light or Daylight spell), with the same reach. Its light goes wherever the token goes, and walls and shut doors stop it as they stop any light. It lights the map for players only while they get the token: a hidden token, a token under the fog, or a foe out of sight in Party’s view, carries none, so a light never gives away something hidden. In Party’s view on a dark map a foe carrying a light shows itself by it: players see it whenever a character has a clear line to it, however dark it stands, and it goes out of sight when none has (a foe you hid yourself stays hidden and lights nothing). It matters only on a dim or dark map: in daylight it waits until you make the map dim or dark. The party marker keeps its own light (“The party carries”, under Light in What players see): turning the party into their own tokens doesn’t hand it to anyone, and a new token carries nothing until you pick its light here.',
  drawOnPicture:
    'Use the map builder on a picture you uploaded: your picture stays underneath, untouched, and you add pieces, labels, roads, walls and rooms on top. Anything you tick GM only (a secret door, a trap, a hidden room) is left off the players’ copy, so they never see it. Pick the kind of map so you get the right pieces: a world map for kingdoms, a town for streets and houses, a battle map for fights (its squares are the ones set in Map settings). Land and ground brushes aren’t offered, since your picture is the land. To go back to the picture alone, use “Take the drawing off” in Map settings.',
  coastBrush:
    'Paint land to push the shore out, or Sea to bring the water in. The coastline draws itself with an inked edge and stippled shallows, and your ground painting stays on the land side.',
  cityLines:
    'Street draws a road with inked edges and a worn middle, and River a band of water; pick how wide each is. A street drawn across a river reads as a bridge. Town wall draws a thick stone wall with battlements and puts towers on the corners and along long stretches; pick the tower or None, and finish near where you started to close the loop. Place a gatehouse on a town wall and it snaps on and opens a gap. Wall towers snap on too, if you want one somewhere else.',
  groundBrush:
    'Paint the ground with a soft brush: grass, dirt for paths, sand, rocky ground, mud, snow, paving stones, a smooth stone floor, wooden boards or water. Where two kinds meet they blend unevenly, like real ground. Water gets an inked bank, ripples and darker deep parts on its own. Paint over anything to change it, or click along the middle of a stroke with Select to change its ground, move it or delete it (Erase works the same way).',
  rooms:
    'Drag out rooms, round rooms, passages and caves. Anything that overlaps or touches joins up into one space, and the walls draw themselves round the outside. Fill in puts rock back, to trim a room or leave a pillar standing. Rooms snap to the squares unless you untick it; caves come out rough like real rock. Doors are in the Place tool: click near a wall or in a passage and the door fits itself into it (a faint outline shows where before you click), opens into the room and leaves a gap; pick another version for open, broken or barred doors. Stairs, pillars, pits, altars, coffins and more are in the Dungeon groups. To change or remove a room later, click its edge with Select (or a passage or cave anywhere along it): switch it between Dig out and Fill in, make it secret or not, drag it, or delete it. Erase works on a room’s edge too.',
  roomOutside:
    'Solid rock makes a dungeon: everything outside the rooms is rock, hatched like an old hand-drawn dungeon map, and the grid only shows on the floors. The ground is for buildings and ruins on an outdoor map: the rooms get stone walls and the ground carries on outside them. Paint the floors with the Ground tool (smooth floor, paving, wooden boards, water…).',
  pickSeveral:
    'Pick several things on a map to move, turn, copy or delete them together. With Select, hold Shift and click each thing (click one again to take it out), or hold Shift and drag across the map to pick everything in the box. On a phone or tablet, tick “Pick several” first, then tap things or drag a box. Drag any one of them to move them all; R turns them together about their middle; Delete removes them; Duplicate (Ctrl+D) lays a copy beside them. Esc, or a click on empty map, lets go of them.',
  pieceGroups:
    'A saved group is a set of pieces, lines and labels you want again: a market, a camp, a row of houses. Pick several things, choose “Save as a group…” and name it. It is then listed here on every map of the same kind in this world (town groups on town maps, battle-map groups on battle maps): click it to put a copy in the middle of the view, already picked, and drag it into place. Each copy is its own, so changing one changes no other. Saved groups are yours alone; players never get them, though a copy you put on a map is seen like any other piece (GM-only marks in it stay GM only).',
  mapColours:
    'Change the colours this one map is painted in, over the ones its biome gives: the grass, the trees, the water, earth and timber, sand and thatch, stone, roof tiles and snow. Click a colour to pick another; Reset puts one back, and “Back to the biome’s colours” puts them all back. They show in the Coloured look only (ink maps have no colour to change), on the map your players see as well, and each change is one Undo step.',
  labelInk:
    'A label is written in the map’s own ink unless you give it a colour: a red for a danger, a blue for a river’s name, a pale one over dark ground. “Ink” puts it back. The pale edge round the letters stays, so any colour can be read over the map.',
  birdsEye:
    'Town maps only. From above draws a town plan, every roof seen straight down. Bird’s-eye stands the town up the way old engraved town views do: the plan stays exactly where you drew it, but houses, towers, castles, churches, town walls, trees, wells and market stalls rise up off it, so you see their roofs and the walls that face you. The harbour and the farmland stand too: piers on their piles, ships with their masts and sails, boats, hedges, field walls, fences and the farmstead. To pick a building with Select, click where it stands on the ground. Pins, regions and fog stay where they were, and you can switch back any time.',
  mapLayers:
    'Each kind of thing sits on its own layer. Untick Show to hide a layer (it also disappears from the picture players get). Tick Lock to stop a layer being picked, moved or erased while you work on something else.',
  landBrush:
    'Paint land with the brush and the coastline draws itself, with ripple lines and stippled shallows. Switch to Water to carve out seas, bays and lakes. Bigger brush for continents, smaller for islands and inlets.',
  mapPieces:
    'Pick a piece and click the map to place it. Type in the search box to find one quickly (tree, tent, boat, church…). Each piece has 8 versions, drawn under Version so you can see them; pick one, or Any for a different one each time (best for ranges and forests). Click and hold to scatter lots at once. Click a placed piece with Select to resize, turn, mirror, swap its version or link it to a page.',
  packPicker:
    'Switch between the pieces drawn by the app and Your packs: your own pictures, uploaded once in Map packs and switched on for this world in World settings › Advanced › Map pieces. Only small previews are kept on this device at first; a piece downloads the moment you pick it and stays on this device after that. A tick means it is here already; “Download the whole pack” gets them all, for playing without internet.',
  packTint:
    'Off, your pictures look exactly as you drew them. On, they take on the map’s look: a wash of the climate’s colours in colour, or inked in browns on parchment. See-through parts stay see-through.',
  tileWalls:
    'Build walls and fences square by square from a map pack: pick a brick, stone, timber or cave wall, or a hedge, picket, iron or rope fence, and drag along the squares it runs through. Each square joins up with the wall next to it by itself, so corners, crossings and ends come out right. Doorway leaves a doorway in a straight run of wall (click it again to wall it up), Broken breaks a stretch, and Take away removes wall. Walls go in exports for virtual tabletops, with a door at each doorway; fences other than hedges don’t block sight.',
  packGrounds:
    'Floor textures from your map packs (cobblestones, flagstones, marble, planks, grass, sand, lava and more) paint just like the other grounds, a picture repeated across the brush stroke. Laid floors stop at the walls of rooms unless you untick it. You can also start a whole map on one, in Drawing settings.',
  packCondition:
    'Pieces from an imported pack can come in several conditions: intact, damaged, broken, burned, ruined. Each condition fills exactly the same space, so you can change a piece already on the map and it stays where it is.',
  mapPacks:
    'Your own map pieces: pictures you made or bought (PNG, WebP or JPG; see-through backgrounds work best). Drop in files, a folder or a ZIP. Each folder becomes a group; tree-1, tree-2, tree-3 become versions of one piece “Tree”; “2x3” in a name makes it 2 squares wide and 3 tall. Check what each piece is for and its size, then save. Pictures are kept at most 1024 px across and stored once in your account, however many worlds use them. Switch a pack on for a world in World settings › Advanced › Map pieces. Players never get the pieces, only the finished map picture.',
  worldPacks:
    'Which of your map packs this world can use in the map builder. Switching one off only hides it from the picker: maps that already use its pieces keep them. When you give a piece new pictures, maps keep the old ones until you choose “Use the new pictures” here. Co-GMs of a synced world can draw with the packs that are on, but never change them.',
  pieceMix:
    'Tick this, then click several pieces (say trees, bushes and ferns) to put them all on the brush. Every click or scatter picks one of them at random, so a wood comes out mixed instead of all one kind. Click a piece again to take it out. The size slider scales them all together.',
  pieceTurn:
    'Pieces seen from above can be turned to any angle; mountains, towns and other side-on pieces always stand upright. On town maps, houses and other buildings start on “Square to the nearest street”: each one turns to face the closest street, river or wall, and scattered ones keep off the road. “Each one at random” is good for crates, barrels and camp gear. With a piece selected, press R to turn it a little, or Shift+R to turn it back. Shadows still fall the same way however a piece is turned.',
  linkedPieces:
    'Link a piece to a page and it works like a pin: click the cottage on the map to read about the cottage. Links start as GM only; click the lock to let players use it. Players never see a link you haven’t shared, a link under the fog, or a page you haven’t revealed. Moving, turning or deleting the piece takes its link along.',
  scatterBrush:
    'Click and hold with Place, then drag, and pieces keep landing inside the dashed circle without piling on top of each other: quick forests, mountain ranges and hills. Trees, mountains and towns stay on land; ships and waves stay at sea. Spread is the size of the circle; How thick sets how close together they sit. Letting go makes it one step, so Undo takes the whole lot back. Erase works the same way: drag across pieces to remove several.',
  gmMarks:
    'Marks only you see, in red like the notes in a published adventure: secret doors (the old “S” on the wall), traps, hidden treasure and danger (ambushes, watchers, monsters). Players get a copy of the map picture without them, so they can’t peek. A secret door snaps onto a wall like a door; select it and press “Players found it” to turn it into a normal door they can see. Untick “GM only” on a trap or treasure mark once players know about it.',
  gmOnly:
    'Tick this and the piece, line or label is only on your copy of the map: players get a picture without it. On your copy it has a red dashed line round it so you know. Handy for a cult’s hidden lair on a world map, a secret tunnel, or a label with a note to yourself. A piece linked to a page stays GM only too.',
  secretRooms:
    'Rooms and passages dug with this ticked are only on your copy, washed in red. Players see solid rock (or plain ground) there, and the pieces, labels and lines inside them are left off their copy too (a piece there that’s linked to a page becomes GM only). Put a secret door from the “GM only” pieces where a secret passage meets a room. When the players find the door, select it and press “Players found it”: the door and the secret rooms behind it show up on their copy.',
  playersCopy:
    'Shows the map as players get it, without the secret doors, traps, secret rooms and anything ticked GM only. Untick to go back to your own copy. Players never receive your copy, only theirs (with the fog of war on top, if it’s on).',
  exportMap:
    'Download the map as a picture (PNG) to print or share. Roads, rivers, borders and realms drawn on the map go on the picture as the map shows them now (the date on the time bar, without layers you have hidden; the picture under them is always today’s); untick them to leave them off. The players’ copy has only the ones players can see. On battle maps, pick a size in pixels to a square, since virtual tabletops count that way (Roll20 uses 70, Foundry 100). Battle maps and dungeons can also go out as a virtual tabletop file (.dd2vtt) with their walls, doors and lights already in it. If the map has fog of war, you can also download the fogged picture exactly as players see it now.',
  curvedLabels:
    'Click to place a label, or drag a line on the map and the words will follow it, like a river name or a mountain range. Region lettering is spaced capitals, place names are italic, Title is for the map name.',

  // Story
  timeline:
    'Your world’s history, three ways. Line draws it as a line you can zoom, with each age as a band and events that lasted a while as bars. List has every event in order, age by age, and is where you nudge events up and down. Month shows one month of your calendar, with an event that lasted drawn across every day it ran. Sessions you gave a date in the world show on the Month and along the foot of the Line. Filter by place to see one area’s story. The view, the month and the place stay in the web address, so Back comes back to them. On a phone the List comes first.',
  timelineLine:
    'Scroll (or pinch) to zoom from whole ages down to single days, and drag to move along; −, Fit and + do the same, and so do the arrow keys, + and −. Each age is a band, as wide as it is busy, so thirty crowded years get as much room as a quiet thousand; the ruler along the bottom says the real years. An event with a date sits on its day. One with only a written date (“690 AW”, “1224 to 1255 AW”) sits on the first year in it, and one with no date at all gets a hollow dot between its neighbours in the list. Give an event an “Until” date on its page and it becomes a bar. Click an event to see when and where it was, and double-click an empty spot to add one dated there. When there are too many to name, a bare dot shows its name as you point at it (or press it), and “+3” zooms in on the ones hidden behind it. The numbers along the foot are your sessions, each on the day it was played in the world: click one to open it. “Show on timeline” on an event’s page (under More) opens the Line on that event.',
  timelineMove:
    'Switch “Move dates” on and the Line lets you drag an event to another date; the date it would get shows as you drag. A bar moves whole, and each end can be dragged on its own to change when it started or ended. Zoomed in on a world with a calendar it lands on the day under the pointer; further out it moves by whole years and keeps its month and day (or the words you wrote, so “About 31 AW” becomes “About 45 AW”). A year written beside a calendar date follows it. Esc while dragging puts the event back. An event stays in its own age: to move it to another, change its age on its page. Every drag can be undone from the note that appears. Switch it off again and dragging moves the view as usual. On a phone, use “Change its dates” on the event instead.',
  timelineToScale:
    'Off, each part of the timeline is as wide as it is busy, so thirty crowded years get as much room as a quiet thousand. On, each part is as wide as the time it really covers, so you can see how long the quiet ages were (a part with no dates, or a very short one, keeps a sliver so you can still find it). Your choice is remembered on this device.',
  eventEnd:
    'For something that lasted: a war, a reign, a plague, a voyage. Pick the day it ended and the timeline’s Line view draws it as a bar from its first day to its last, and its page says both dates. Leave it empty for something that happened on one day.',
  ages: 'Split your history into named ages, like “The Age of Kings” or “The Long Peace”. Each age gets its own section on the timeline (a band on the Line), in order, and each event can belong to one. Write its years in “When” like “940 to 1740 AW” and the Line’s ruler follows them. Players see the ages of any events you have revealed.',
  leads:
    'The leads your GM has shared with the party (quests, rumours, hooks and mysteries) that are still open, the ones under way first, and the clocks that are ticking. Ones that are over (done, failed or dropped) are folded away at the bottom.',
  calendar:
    'Your world’s own calendar: month and day names, the year’s name (like DR) moons, leap years, festivals and holidays. Pick a ready-made one (Forgotten Realms, Golarion, Eberron, Greyhawk, Exandria) or make your own. Events can then have real dates.',
  worldToday:
    'Today’s date in your world. Move it on as time passes in the game; each session remembers the date it started on (set when you press Start playing, if you haven’t set one). However the date moves (these buttons, Skip ahead, the time of day passing midnight, a day on the road), the same things come with it: the new day’s weather (when “New weather each morning” is on), progress clocks that fill by themselves, and pages set to reveal on that day. A note says what came up, with one Undo for all of it. Going back a day brings that day’s weather back. Reroll the weather or “Write my own” (players see your words as they are); “Day’s own weather” forgets your change.',
  aheadInWorld:
    'Holidays and dated events in the next ten days of the world’s time (an event page with a world date). GM-only events say so and only you see them; players get the same line from the holidays and the events they can see. When the date moves onto or past one, the note says so.',
  dateTimePanel:
    'Time during play, in one place: the date, season, moons and weather, what’s ahead, and the time of day. Run it, pick a speed, show it to players; jump +10 min, +1 hour, to Next morning (8 o’clock) or +1 day, or “Skip ahead…” by days and hours. Every jump that crosses midnight moves the date through the same step, with one Undo. The journey is the Travel fold. Setting an exact time, “Reach 21:00 in…”, the alarm and how the clock looks are on the Date and time page (press the title).',
  dailyWeather:
    'On: whenever the date moves, the new day brings its own weather from the season and the climate, the same on all your devices, and going back a day brings that day’s weather back. Your rerolls and your own words for a day are kept. Off: the weather stays until you roll it (a day on the road still rolls its own). Players see the weather either way.',
  clockFills:
    'Let a clock fill by itself as the world’s date moves on: a slice every day, every few days or every week (the ritual in six days, the flood rising). It fills when you move the date, Skip ahead or pass midnight, the note says so, and Undo takes it back. Players who know the clock see it fill, never the schedule.',
  relations:
    'How this page connects to others: family, friends, enemies, who serves whom. In the Relationship box, type any words you like (“sworn to”, “owes a life debt to”) and pick from the suggestions that pop up, or press the arrow for the common ones. Players only see a link (and its note) when you tick “Players know”. Every link shows up on both pages.',
  relationWeb:
    'Everyone and how they’re connected, drawn as a web. It opens on one person and everyone within two links of them: your own character for a player, otherwise the best-connected player character. Click someone to move to them (Back goes back), pick Everyone to see the whole web, or switch to the family tree. In a big world it shows just people, factions and gods; switch to every kind of page to see places and items too. Add links from any page’s Relationships box; removing one offers Undo. On a phone, swiping up or down over the web scrolls the page; drag sideways or use + and − to move around it.',
  gameClock:
    'The time of day in your world. Set it, then press Run: at real time, faster (1 real minute = 10 game minutes, or any speed you type), or say “Reach 21:00 in 1 h 30 min real time” and it works out the speed and stops there. Passing midnight moves the world’s date on a day, with its weather (see the date’s tip). Next morning goes to 8 o’clock; “Skip ahead…” moves on by days and hours at once, with Undo. Show the time puts it on the Table screen (a clock face with a sun or moon, or 24-hour digital), in a corner over whatever you’re showing, or filling the screen when nothing else is up; their phones show it too. An alarm (“23:00: the ritual completes”) pings only you. It pauses itself when you mark a session played. It lives on Date and time (press the world’s date in the top bar) beside the date, and at the Lectern while you play. (Progress clocks, in Campaign › Progress clocks, are a different thing.)',
  dateAndTime:
    'The world’s date and time in one place, opened by pressing the date in the top bar (or History › Date and time). Move the date on a day, a week or a month (the new day’s weather, clocks that fill by themselves and pages due on that day come with it, with one Undo), reroll today’s weather or write your own, see what’s ahead, and run the time of day. Players see the date, the season, the moons and the weather, and the time of day only while you show it. This month’s grid lists dated events and sessions; GM-only ones stay yours. “Edit calendar” sets up the calendar itself: months, weekdays, holidays, seasons, climate and moons.',
  dateAndTimePlayers: 'Today’s date in the world, its season and weather, what’s coming up in the next few days, and the time of day while your GM shows it. The month lists the events and sessions you know about.',
  todayInWorld: 'Today in the game world: the date, the season, the weather, the moons and what’s coming up in the next few days (holidays, and events you know about). Your GM moves the date on as time passes in the game.',
  gameTimePlayers: 'The time of day in the game world, as your GM keeps it. It may run faster than real time.',
  clocks:
    'A progress clock is a circle cut into slices. Fill a slice when a villain’s plan moves on, a rival gets closer or danger grows; when it’s full, it happens. Players only see clocks you mark “Players know”, on pages they can see: each clock says which. Start one here or from a page’s Progress clocks box; removing one offers Undo.',
  reputation:
    'How far the party’s name has spread (from Town up to Global) and what people make of them, from notorious to celebrated. Each change asks what happened and in which session, and the history lists them all, newest first. Players see the reach and the lean on their Party tab, and only the reasons and place notes you tick for them.',
  reputationNotes:
    'How particular places see the party: “Cinderford: owe us a debt”, “the Ashen Court: wanted”. Link a note to the place’s page if it has one. Notes are GM only until you tick “Players can see this”.',
  reputationLevels:
    'The steps of the ladder, nearest first. Rename them to suit your world (Village, Barony, Kingdom, the Known Lands), or add and remove steps. Characters use the same ladder as the party.',
  characterFame:
    'This character’s own fame: how far their name has spread and which way the talk leans, with the history folded away. Players see it on the character’s page and the Party tab, with only the reasons you tick for them.',
  safety:
    'Table rules are your table’s safety tools. Agree what’s off limits before you play. Lines never happen in the game; veils can happen, but off screen. Everyone in the world can read this page.',
  xcard:
    'Tap the X-card if something in the game isn’t OK for you. Your GM is told without your name: straight away if their app is open, or as soon as they next open it. They move the story on, and no one asks why.',
  campaign: 'A campaign is one story in your world, with its sessions, party and active quests. A world can hold several.',

  // Sessions
  session:
    'One game night, in three stages along the top: Prepare (the plan), Play (the Lectern) and Wrap up (notes, the players’ recap, the recording, then “Mark as played”). Everything saves as you type.',
  allSessions: 'Every session of this campaign, newest first, with its play date, its day in the world and where it stands (Planned, Preparing, Playing, Played). The one marked next is the one the Desk opens. Open a session to prepare it, play it or wrap it up.',
  stages:
    'Where a session is. Planned: nothing written yet. Preparing: it has a plan. Playing (you pressed “Start playing”, or it’s live or recording) and Played (you marked it played in Wrap up, or it has a recap and was never started). A date going by doesn’t mark a session played: the Desk asks whether you played it. Once a session is played, the next one becomes the one the Desk and the Session area open.',
  startPlaying:
    'One press to start the night. A small box asks two things: “Go live to players” (their Common Room shows the session as being played; only offered when the world is shared with players) and “Record” (opens the recording panel, where you ask everyone and press Start recording: nothing is recorded before that). Your ticks are remembered on this device. Then the session is marked as being played and Play: the Lectern opens. Pressed it by mistake? The note at the bottom has “Not started after all” for a few seconds: it takes back the start and the live link (a recording you have started carries on until you stop it). Session details keeps the same button for later. Both can still be switched on or off at the Lectern while you play.',
  continuePlaying: 'This session is already under way: goes back to Play: the Lectern, where you left it. Nothing is started again.',
  sessionTitle: 'Click the number or the title to change it. It saves as you type.',
  sessionDetails:
    'The real date you play (leave it empty until it’s set; booking a date on the campaign page fills it in), the date in your world, and whether players can read this session’s recap. Print and Delete are here too.',
  featured: 'The pages this session is about. People you put in a scene at the Lectern are added by themselves.',
  wrapUp:
    'Every “Wrap up” button (the Desk, the Lectern, this tab) opens this page and its checklist, and changes nothing by itself. After play, in order: end the live session (the checklist’s first step), what happened (your plan is underneath to look at), the recording and its transcript, the write-up from Claude, the players’ recap, highlights, and changes to your pages. Then “Mark as played”, and the next session is ready to prepare. The line at the top counts how many of the “Before you finish” steps are done (a session with no recording has no recording step to count, and “Who was there” is a check, not a step); “who featured” only counts who came up once you pressed Start playing, and the notes step looks at “What happened”, not at your plan.',
  markPlayed:
    'Marks this session played and moves on. The next session (made now if there isn’t one) becomes the one the Desk and the Session area open, and the clues, scenes and fights you didn’t reach are added to its plan, marked “(from #1)”; a card at the top of its Prepare lists them, to keep or take off. A date still ahead changes to today. If you skipped the first step, it also ends the live session: whatever is on players’ screens, the time of day too, comes down (handouts stay in Handouts). Undo puts it all back.',
  revealRecap:
    'Players can read the recap and the highlights, and see who featured, once the session is revealed to them. Your notes (Plan and What happened), the prep, the recording and the transcript stay yours.',
  undo: 'Removed something by mistake? The note at the bottom of the screen has Undo for a few seconds.',
  recording:
    'Record from one microphone for games at the table, or the microphone plus your Discord or Zoom audio for online games. Mark moments while you play (Mark this moment) to jump back to them. Recording carries on while you use the rest of the app (the Lectern, maps, pages), and is saved every few seconds, so if the app closes by accident you can recover it here. If the microphone stops (unplugged, a flat headset) or goes quiet, a warning says so straight away, and “Save and record again” keeps what was recorded and carries on. Always get everyone’s OK before recording (and a parent’s OK for anyone under 18), and tell them where it goes: the audio stays on the device that made it unless you send it to AssemblyAI (US) for a transcript; the transcript syncs with the world, where any co-GM can read it, and goes to Claude (Anthropic, US) if you ask for a recap.',
  transcript:
    'Turns a recording into text. “On this device” is free and private but slower, and writes no speaker names until you press “Tell voices apart” under the transcript. “Cloud” uploads the recording to AssemblyAI (a US company) with your own key, is faster and tells speakers apart; the first time on a device it asks whether everyone recorded agreed to that. Once the transcript is saved here it’s deleted from AssemblyAI, and so is one you start over. Name the speakers once and “Same as last time” fills the names in for the next session.',
  voices:
    'For a transcript made on this device: say how many people talk in the recording (it guesses the characters at the table and you). It listens to each line again with a small voice model and sorts the lines by voice, lettered A, B, C in the order they first speak. Then name each letter under “Name speakers”, as with cloud transcripts. It all happens on this device: the model downloads once (it needs the internet that first time), and nothing is sent anywhere. When you name a voice, this device remembers it by that name (never in the world, a backup or the cloud), so the next session’s matching voices are named for you: check them, since two similar voices can swap. “Forget them” under Name speakers clears what this device remembers. Very short lines (“Yes.”) take the voice of the line nearest them, and two people talking at once go to one of them.',
  recap:
    'Claude drafts a GM summary, a player recap and updates for your pages from the transcript. “Open in Claude” (or ChatGPT) is free with your own account there; “Write it now” uses your own API key. You review both before saving.',
  worldUpdates:
    'Claude compares the session with your pages and suggests what to change: new NPCs, places and shops that came up, quests moving on, new relationships, timeline events, deaths and captures, loot changing hands, new hooks and the party’s reputation. Tick the ones you want and add them in one go. New pages start GM only, and lines on existing pages go in a “Session log” at the bottom of the page. Every change is listed under “What changed” in this session’s Wrap up and can be undone from the page’s history.',
  whatChanged:
    'In a session’s Wrap up: every change its write-up made to your world (pages made, lines added, quests and fates that changed). Click a line to open the page. It’s GM only.',
  heardIn:
    'Where this page’s name (or a nickname) was said out loud in a session’s transcript. Click a time to open the session and play that moment, if the recording is on this device.',
  sessionMentions: 'Sessions whose notes or recap link to this page.',
  lectern:
    'Play: the Lectern is your screen while you run the session: the scene and its read-aloud text, who is there, the fight, the party, and tools (show players, dice, loot, sounds). The Talk, Fight and Travel chips show the panels for the moment (All shows every one). On a computer it’s three columns. On a phone the turn bar and the row of buttons that jumps to each part stay at the top, the scene comes first (in the Fight layout, Initiative first), In this scene and Progress clocks start folded, and the quick note is a bar at the foot of the screen, just above the tabs. “Record” opens the recording panel. “Wrap up” opens the checklist for after the game and changes nothing by itself: ending the live session is the checklist’s first step (on a phone the button sits at the bottom, away from your thumb). Off the Lectern, the playing bar at the foot of the screen keeps whose turn it is, Next and a quick note in reach.',
  nextScene:
    'Goes on to the next scene you planned: ticks off this one, and puts the next one’s place, read-aloud text and people on screen (and its fight, sounds and handout, if its card has them). A scene with nothing on its card leaves the text and people as you set them. If it reveals pages, you see what players will get first. Undo puts it all back: the last scene, the fight and people it added, and the pages it revealed or showed.',
  sceneChange:
    'Choosing another place starts a new scene: the read-aloud text and who’s here are replaced with what you planned for that place (or cleared). Undo puts the last scene back.',
  lecternLayouts:
    'Layouts show the panels for the moment at the table. Talk keeps to four: the scene, the party, Call for a roll and Show players. Fight has Initiative first, then the party, the scene, Show players, Dice, Timers, What happened and the Soundboard. Travel has Date and time with the journey first, then the scene, the party, Progress clocks, Show players, Dice, Generators and tables and What happened. Show players is in every one. The rest wait under “More panels” at the foot (one tap brings one out for tonight), and the find box in the bar still finds every panel. All shows them all. The ⋯ at the end of the bar folds or opens every panel. Your choice is kept on this device, and a fight switches to Fight by itself (and back when it ends) unless you untick that at the foot. On a phone every panel but the scene (and Initiative) starts folded: tap a title to open it.',
  quickNote: 'Jot something down without stopping the game. It goes at the end of this session’s “What happened”, with the time. On a phone it is a bar at the foot of the screen, there wherever you are on the page. What you’ve typed is kept if you leave the Lectern and come back.',
  lecternJump: 'Jumps to that part of the Lectern. Back brings you to the same place again.',
  partyFound:
    'Party loot as it happens: what the party actually found. Add coins to the purse, or give them an item (a new item page, carried by the party). Players see the item in their Party loot straight away. Tick “Keep it secret” to hold that one back: it stays GM only until you reveal it. If the item’s name has a GM-only page’s name in it, or one of a page’s longer nicknames (nicknames are GM only), you’re asked first. Players only ever get the item’s name and what you write for them: its GM notes and GM-only passages stay yours. Undo takes a gift back before any player gets it. Nothing random.',
  prep:
    'Plan the session: a strong start, the scenes you expect, secrets and clues, and fights ready to run. At the Lectern you tick scenes and clues off as they happen. Removed something by mistake? The note at the bottom of the screen has Undo for a few seconds.',
  lastTime:
    'What happened in the session before this one, to read while you plan: its recap (the one players read, with any GM-only passages you wrote in it) and the awards you gave at the end. A long recap shows its first lines; “Show all of the recap” opens the rest. If there’s no recap yet, your own “What happened” notes from that session show instead, with a link to write the recap. “Open #…” goes to that session. Moments and quotes are folded underneath. It’s GM only: players never see your Prepare page.',
  strongStart: 'How the session opens. Starting in the middle of something happening gets the table going fast.',
  clues:
    'Things the players could learn, not tied to any one scene. Drop each one wherever it fits and tick it off when they find it; once the session is played, the ones not found come with the next session.',
  encounters:
    'Build a fight ahead of time: who’s in it, how many, HP and AC. Pick NPC pages to read their HP and AC from their details. “Fight it at the Lectern” adds everyone to the Lectern’s initiative list, once: pressing it again only opens the Lectern, unless you ask for another set.',
  soundboard:
    'Buttons for ambience, music and sound effects. Upload your own audio files, pick a soundset from your Syrinscape library and play its moods, or add Syrinscape moods and elements as buttons. Tap to play, tap again to stop. Sounds keep playing as you move around the app.',
  syrinscape:
    'Control Syrinscape from here: keep its online player open, add your Syrinscape token once on this device, then paste the remote control link of any mood or element.',
  syrinscapeSets:
    'Pick any soundset in your Syrinscape library and its moods appear as buttons: tap one to start it in Syrinscape, tap again to stop. Keep Syrinscape’s player open: it makes the sound. The soundset you picked stays chosen in this world, here and at the Lectern. “Keep these moods as buttons” saves them to your soundboard.',
  stopShowing:
    'This strip shows while something is on players’ screens or the curtain is down. “Stop showing” takes it all down (the time of day too), and Undo in the note puts it back. With the curtain down it also clears whatever waits behind it, and the curtain stays down, so nothing goes up by accident. “Open the curtain” is its own button: press it only when you want what waits behind it to go up.',
  tvScreen:
    'The live copy is the table screen exactly as it looks right now, drawn small. “Curtain” covers the table screen and players’ own copies of it with a title card (the world’s cover and name, the campaign and the session) while you set up: whatever you show meanwhile waits behind it, phones get no fight or timers yet, and “Open the curtain” puts it all up at once. The layouts and what’s on the table screen fold under one line below the copy: open it to switch pieces on or off: the turn order, timers, the time of day, a title line, the date and weather, the party (their hit points only if you tick it, since the whole room sees the table screen), and the dice the table shares (never secret ones). Left alone, the screen lays itself out. Press Arrange to drag and resize the pieces on the copy yourself (arrow keys move a piece, + and − resize it). Only you see it while you arrange: the table screen and players’ screens stay as they are until you press “Use this layout” (Cancel leaves them be). With the curtain down it stays down (its button waits until you’re done, so it can’t open by a slip), the copy shows the screen as it will look when the curtain opens, with whatever waits behind it, and the layout goes up with everything else when you open it. “Save this layout” to keep it under a name, like “Big map” or “Fight”, and put it up again with one tap or from a scene card. “By itself” goes back to the screen laying itself out.',
  showPlayers:
    'Put a picture, a page or some text on every player’s screen right now, like handing round a letter or showing a monster: press “Show something…” and pick one (Done folds the choices away again). It pops up for players who joined, and the Table screen button by this heading opens the Table screen: a clean screen for a TV or second monitor that shows only what you’re showing (tick “Usable with a touchscreen” beside it and the same button opens it for a touchscreen everyone at the table can reach). What’s up now sits at the top (the time of day too, when it’s on their screens) with a Stop button that takes it all down; Undo in the note puts it back. Pictures from this scene come first. Pick a page that isn’t revealed yet and it’s revealed as you show it. A map’s picture always goes out as the players’ copy, never yours with the secrets or the fog lifted; to show a map that follows the fog as you clear it, use “Show this map (live)” on the map itself. Once a fight starts, the Table screen also shows the turn order (as players’ phones do: no HP, and a combatant from a page they haven’t seen is “Enemy 1”), and any timers you haven’t hidden. At the top sits the curtain, then “Show something…”, then the live copy of what the table screen shows now; its pieces and saved layouts fold under the line below it (see the tip there). With people in the scene, their faces are under “Show something…”: tap one to show who’s speaking. “Spreads” keeps several things you lay out ahead of time, to put up all at once, and everything you show is kept in Handouts, at the foot of the Show players screen (in the Toolbox).',
  showCards:
    'Lay one to seven cards face down on players’ screens (their phones and the table screen), then turn each over when the moment comes: a fortune reading, a draw from a deck, an omen. Type what is on each card, or pick one of your random tables and draw them (a line that is all GM only is drawn again). “Omens” gives the cards a night-sky back and a glow as each turns. Until a card turns over, players get only its back: what is on its face is never sent to them before then. Turn each over under “On players’ screens” at the top of Show players (“Turn back” puts one face down again); every card turning pops the reading up again on players’ phones. The reading is kept in Handouts, as far as it was turned.',
  sessionCard:
    'A picture of the session for the group chat (WhatsApp, Messages, Discord). It has the world’s cover, the session’s number, title and dates, the players’ recap (cut short with “…” if it’s long), up to three highlights and who was at the table, with their portraits. It has only what the whole table may read: no GM-only or just-for-you passages, and only characters players can see. It’s made on this device; “Share” opens your phone’s share sheet, “Save the picture” keeps it as a PNG file and “Copy” puts it on the clipboard to paste.',
  keepsake:
    'When a campaign is finished, its keepsake is a book of the whole campaign for everyone who played. It has a title page, the campaign by the numbers (sessions, people met, places, quests done, the best lines and the awards), the story so far, every session’s recap and highlights, the awards by who won them, and the party, each with an epilogue. Write an epilogue for each character and a few closing words here (they save as you type and stay GM only), then “Open the keepsake” to read it as players will, or print it and save it as a PDF. “Give it to players” lets them open it from this page; change your words later and “Give players your new words” updates their copy, and “Take it back” takes it away again. It is made from what players can see: GM-only pages, sessions and passages are never in it.',
  handouts: 'Show players, the same as at the Lectern, on a screen of its own. At the top is the table screen’s live copy with the curtain, Arrange and its layouts on the left, and what to show on the right, so you can set up the table screen here between sessions. Then the handouts ready to show, and Handouts: everything you’ve shown players, newest first. Players find Handouts in their Journal and can open a letter or picture again any time after you stop showing it. Remove a picture or text to take it back. A page you remove stays revealed unless you choose to hide it again. (Buttons that put one thing up at once say what they send: Show this page, Show this picture, Show this map (live), Show the time, Show this result.)',
  handoutsReady: 'Handouts you’ve prepared but not shown yet: any GM-only page tagged “handout”. Players can’t see them. “Reveal and show” first says what players will see, then reveals the page to everyone and puts it on their screens (with Undo), and it moves to Handouts.',
  showSeveral:
    'Put several handouts up at once, like clues laid out on a table. Pick pictures, pages or text on the right (or on the bottom on a phone), then drag them about on the preview, which is the players’ screen in miniature; drag a corner to resize, or press Tidy up to line them up. Nothing reaches players until you press Show; after that, changes wait until you press Update players’ screen. Players’ phones list them one under another. Pages not revealed yet are revealed when you show the spread, after a look at what players will see. A layout like this is a spread. Make as many as you like (New spread), name each one (“Crime scene”, “The letters”) and set them up while you prep; they wait under Show players › Spreads, at the Lectern and on the Show players screen, ready to put up with one tap. Players never see a spread’s name, only the heading if you give it one.',
  initiative: 'Add everyone in the fight, roll or type initiative, then step through turns. Each combatant is one line: tap the name for the details (initiative, side, conditions, exact HP), or use −5 / −1 / +1 right on the line. “Defeated” moves someone to the Down list and skips them in the turn order; “Back in” returns them. A foe brought to 0 HP goes there by itself (Undo in the note takes it back), while a player character or ally on 0 keeps their turn. In the ± box, type +5 to heal or -5 to damage; a plain number follows the button you press, and Undo puts HP back. A player character’s HP is the one on their page (see the tick under the list). “Something else…” in the condition list lets you type your own, and a number at the end, like “Burning 2”, counts down at the end of their turn. With a keyboard, N moves to the next turn (press ? for all the shortcuts). While you’re live, “Ask for initiative” lets players roll it on their phones.',
  siteGenerators:
    'Makes a whole place in one go. A dungeon: rooms dug out of rock and joined by passages with doors, numbered on the map, with a page for each room saying what is there (foes from your game’s open rules, treasure, the ways on), a trap and a hidden room behind a secret door that only you see on the map until you show it. A village: a road and lanes, a market square with a well, houses, fields, and pages for its tavern, temple, shop and the elder’s house with the people in them. The map is drawn, so open it in the map builder to change anything; everything starts GM only, and Undo in the note takes it all back.',
  initiativeRule:
    'Each game decides who acts when in its own way, and the fight follows the campaign’s game. D&D rolls d20 + Initiative, Pathfinder and Starfinder 2e roll Perception (foes win ties), Shadowdark d20 + Dex, Cyberpunk RED d10 + REF, Call of Cthulhu goes by highest DEX with no roll, Daggerheart passes the spotlight (no numbers: “Their turn” on a line, “GM’s turn” for the foes), and Blades in the Dark and Vampire let the table decide. Switch it here for one fight; the next fight starts with the game’s own way again. Players’ phones and the battle map follow the same order.',
  fromRules:
    'Search the monsters in your game’s open rules (the D&D SRD, the Pathfinder and Starfinder 2e core books, the Daggerheart SRD) and add as many as you need, with HP and AC (or Difficulty) filled in. Each one gets a page in People, GM only, with the whole stat block and its credit line; a page with the same name already in the world is used instead. Press a combatant’s name, then “Stat block”, to read it during the fight.',
  smartAdd:
    'One box for everyone joining a fight. Type a name, and if you like how many and their numbers, like “4 goblins hp 7 ac 15”, “Ogre hp 59 ac 11 init 8”, “goblin x3 hp 2d6” (hit point dice are rolled for each one) or “2 guards ally” (on your side). The line under the box says what it will add before you press Add. Four goblins come in as Goblin, Goblin 2, and so on.',
  dice:
    'One dice roller, the same for you and your players. The quick buttons follow your game: Hope and Fear for Daggerheart, pools for Vampire, d100 for Call of Cthulhu, Advantage and Disadvantage for D&D. Type anything else: 2d6+3, 4d6kh3 (keep the highest three), 3d6! (a die that rolls its top face rolls again and adds), 6d10>=6 (counts the dice that show 6 or more), d100<=45 (under a skill of 45: says Hard, Extreme or Fail), 4dF (Fate dice) or duality+2. “My rolls” keeps rolls you make again and again as buttons, on every device you play from. “Rolled real dice?” lets you type in what real dice showed: it’s marked as typed in, so nobody mistakes it for an app roll.',
  randomTables:
    'Your own tables to roll on: one entry per line. “3x Goblins” makes an entry three times as likely, {2d6} rolls dice inside an entry, and {Weather} rolls on your table called Weather. Every roll you make stays in the list while you’re here, and each one has the same buttons: Copy, Add to What happened (while you play a session), Show this result (as text, without its secret passages) and Save as page (GM only until you reveal it). Each roll shows the number it came to, and “Again” rolls one part of it (the dice, or another table) without changing the rest.',
  shareTables:
    'Downloads all your random tables as one small file of plain-text pages, with their lines, dice and settings, to keep, share with another GM or bring into another world. There, World settings › Data and backups › Import pages › Obsidian or Markdown, and pick the file. GM-only tables and their secret lines come too, so only share it with other GMs.',
  tableNumbers:
    'What to roll on this table, like d20 or 2d6. With a die, a line can say its own numbers: “1-3: Rats” comes up on 1, 2 or 3, “4: A door” on 4 (2d6 tables come up in the middle more often, as with real dice). Lines without numbers take the next number. Leave it empty and each line gets one number (“3x” takes three), so rolling is like drawing a line at random. The numbers show next to each line and with each roll.',
  tableOnce:
    'Each line comes up once, like drawing from a deck: your rolls with the table’s Roll button skip lines already used (they’re crossed out in the list) until you press “Start over”. Only your own rolls use lines up; players never see which are left. A line written twice comes up twice.',
  playersRoll:
    'Players can roll on this table from their phones: on its page, and under the dice in their Common Room while you play live. Their roll goes to everyone at the table, like a dice roll, and you see it with the rest. A passage meant for one player is taken out before it goes, and a GM-only table it rolls on reads “something”. Players only get the lines they can see, and their rolls never use a line up.',
  improvise:
    'Generators and tables: your own random tables first, then a person, a tavern, a shop, names or treasure on the spot, with no AI. Every result has the same buttons: Copy, Add to What happened, and (for your tables) Show this result. Save as page keeps it, GM only: a new person joins the scene, a new place becomes where the party is.',

  // Tools
  boards:
    'Corkboards are retired: you can’t make new ones, and this only shows while your world still has some. “Copy into a page” writes a board’s cards (pages as links, notes as quotes) and its strings into a new GM-only page, so nothing is lost; then delete the board. Until then you can still move cards, tie string and cut it. GM only.',
  generators: 'Your own random tables come first: pick one and roll. Below, a dungeon or a village, then taverns, shops and NPCs without any AI (a tavern opens with today’s menu), a new menu for a tavern you already have, names and treasure; the row under the title jumps to each. Save the ones you like; they start as GM only.',
  playersWillSee:
    'Before something reaches your players you see what they’ll get: which page, which coins, which items. Once you go ahead, Undo takes it back for a few seconds, though anyone looking at that moment may already have seen it.',
  existingImage:
    'A page’s picture can be uploaded, or picked from the pictures already in this world (anything uploaded on another page, as a handout or in Toolbox › Files) with “Use an existing image”. The picture isn’t copied, so one portrait can be on several pages. Players see it once the page is revealed to them, just like an uploaded one.',
  assets:
    'Every file in this world: map images, portraits and handouts. Each one says whether players can see it, and why. Players get a file when something they can see uses it: the world’s cover, the picture on a page they can read, a map they can see, a picture in text they read (not in a GM-only passage), a handout, or what’s on their screens. Hide that and the file goes with it. A file nothing like that uses goes to players only if you mark it “Players can see this”. The full picture of a fogged map, and your copy of a map with secrets on it, never go to players. A PDF (an adventure, a rulebook) has Open, which reads it in your browser’s own PDF reader in a new tab, with search and zoom; a PDF stays GM only unless you mark it, so a rulebook never reaches players by accident.',
  loot:
    'What the party has: the stash, what each player character carries and the party’s coin. Set “Carried by” on any item page. Players see the items they can see (one given at the Lectern shows at once, unless you ticked “Keep it secret”) and the coins in the purse; things an NPC, shop or place holds are listed only for you.',
  lootSteps: 'Use − and + to take coins out of the purse or put them in, by the amount in the box (1 to start with). Click the number to type a new total instead. What other people carry, and items nobody does, are folded under “Everything else in the world”.',
  importPages:
    'Bring pages in from Obsidian (or any folder of plain-text notes), a Kanka export, a World Anvil export or Foundry VTT. Everything arrives as 🔒 GM only, so you can tidy up before revealing anything. From Foundry, pick the world’s folder (in Foundry’s Data folder, under worlds) or a .zip of it, a compendium, or the files “Export Data” saves: journals become pages (secret passages stay GM only, links between them stay links, dice become roll buttons), scenes become maps with their map notes as pins on those pages, actors become characters and NPCs, and roll tables become random tables. A scene’s picture often lives outside the world’s folder; the import says which pictures it still needs, and you can add them before you import.',
  updateFromNotes:
    'Still writing in Obsidian? Pick the same vault again (the folder, or a .zip of it). A page whose note changed is updated, if you haven’t edited it here since; one you have edited is listed, and is replaced only if you tick it. New notes come in 🔒 GM only, and nothing is deleted. A page keeps where it sits, its picture, whether players can see it and your GM notes. Which note each page came from stays with you, never sent to players. Picking a folder needs a computer; on a phone, pick a .zip.',
  lookup:
    'Search the open rules and fan wikis for the game you’re playing. It starts on the game system of the campaign on the Desk (set in that campaign’s settings), or the world’s default game system if the campaign has none, and you can pick another game for a while. It covers the D&D 5e System Reference Documents (spells, monsters, magic items, rules), the Daggerheart SRD and the Pathfinder 2e and Starfinder 2e core rulebooks (built into the app, so they work offline once you’ve searched them; Pathfinder’s come from Player Core 1 and 2, GM Core, Monster Core 1 and 2 and NPC Core, Starfinder’s from Player Core, GM Core, Alien Core and Tech Core), the Forgotten Realms Wiki, PathfinderWiki, Starfinder Wiki, and the Lovecraft, Cyberpunk and White Wolf wikis. Results show as they come in. Open a result to read it: a D&D monster comes as a stat block, with AC, HP, speed and the rest as details Initiative can read. You can keep it as a new page (🔒 GM only until you reveal it) or add it to a page you already have; a line at the bottom says where it came from and its licence, so keep it if you share the page. Players can search and read too (on their Me tab, Look it up), but nothing they find is saved. Rules that aren’t free to copy here (the rest of Pathfinder on Archives of Nethys, D&D Beyond, Shadowdark…) get links that open the right site in a new tab.',
  dress:
    'A detail called Dress (Clothing and Attire work too) links to what was really worn when its words name a period or a people. That can be a decade (“1480s”), a century (“15th century”), a named age (“Tudor”, “Regency”, “Viking Age”) or a people (“Byzantine”, “Ottoman”, “Hanfu”). From 1400 on the link opens that decade on the Fashion History Timeline; earlier ages and dress beyond Europe open on Wikipedia. Add other words freely (“1480s, Burgundian court, worn and patched”). Put Dress on a culture, a faction or a place once, and every person tied to it shows it too: a person takes it from the first of their link details that has one (a “Culture” or “House” detail set up as a link, in World settings › Sheets and pages), else from the nearest place they are in; their own Dress always wins. Players see a Dress detail with the page unless you lock it, and only ever one from a page they can see.',
  beastKind:
    'Adds “Beast” to this world as its own kind of page, for creatures told the way the old bestiaries told them. You get a sheet (Kind, Found in, Stands for, Weakness, Good for), a template whose headings ask the bestiary’s questions, with “The truth of it” kept in your GM notes, and four tables to roll a strange habit, a meaning, a use and a weakness on. Keep a beast from Beast lore and it fills the same sheet. Everything it adds is yours to rename or change, and the note that appears has an Undo.',
  beastLore:
    'About 130 creatures as the bestiaries of the Middle Ages described them: what each was said to do, what it stood for then, an idea for your own world, and how it is beaten. Search by name or by what you need (“mirror”, “envy”, “poison”), or read through a kind. The words are the app’s own, written from old books long out of copyright, so you can keep and change them freely; each beast links to its page at The Medieval Bestiary for the manuscripts and pictures.',
  arms:
    'A coat of arms made here. Pick a shield, the field behind (one colour, split, or patterned), a band or up to six charges (a lion, a tower, a bee: over a hundred and forty to choose from, all drawn for the Atlas), and anything round the edge. The picture and its blazon (the arms in a herald’s words) are worked out as you go, and “Surprise me” deals you one that keeps the classic rules. Factions, people, places and families can each have one. Tap the shield by a page’s name to see it large, with “Change the coat of arms”; a page with none has “Coat of arms…” under More. The arms show beside the page’s name wherever the page does, so players see them once the page is revealed. A person with none of their own shows their family’s or faction’s: the one a link detail names (House, Serves), a “member of” relationship, or the page they are filed inside. Players see that only where they can see both pages and the tie. Only the design is kept, never a picture file, so it costs no space.',
  familyKind:
    'Adds “Family” to this world as its own kind of page, for a noble house, a clan or a dynasty. You get a sheet (Seat, Head of the family, Sworn to, Words, Founded, Standing) and a template with headings to fill, with “What they hide” kept in your GM notes. A family’s page can have a coat of arms: Edit, then Make a coat of arms under Picture and arms. Everything it adds is yours to rename or change, and the note that appears has an Undo.',
  armsRules:
    'Flat colour or hatched ink is how every coat of arms in this world is drawn, for you and your players. Hatching is the old engravers’ way of showing colours without colour (upright lines for red, level for blue, dots for gold, bare paper for silver). Classic rules gives advice when a design breaks what heralds have always held to, above all “never a colour on a colour or a metal on a metal”, each with a button that mends it; nothing is ever forbidden. Anything goes turns the advice off and adds orange, brown, sky blue, pink and more.',
  realObject:
    'A real thing to stand for one in your world: a sword, a cup, a key, a crown, a skull. Take one from the shelf (about a hundred picked by hand) or search The Met’s collection or the Smithsonian’s 3D models. Both museums give these pictures to everyone (public domain, CC0), so the picture is copied into this world’s files, 1280 pixels at most, and is yours to use like one you uploaded: players see it when the page is revealed. The page gets a detail called Source saying what the object is and whose, with a link back to the museum (“See it at the Met”, or “Open in 3D” for a Smithsonian model you can turn around in a new tab); keep it if you share the world, as a courtesy. The small pictures load straight from the museums, and a search sends the words you type to the museum you picked; nothing about you or your world is sent. Public domain covers copyright only: a likeness of a famous person or a branded thing can carry other rights, so the shelf keeps to old things. The Smithsonian’s models are mostly bones, shells and fossils; The Met has the swords and crowns. The Warded Atlas isn’t connected to either museum.',
  fashionSearch:
    'Searches the Fashion History Timeline, by the Fashion Institute of Technology in New York, from inside the app: a garment (“doublet”, “farthingale”), a decade (“1480s”) or a cloth. Each result shows its title, a line and a small picture and opens on the Timeline in a new tab. Its words are for non-commercial use and its pictures belong to museums, so nothing of it is kept as a page: read it there, and write what you take from it in your own words. The words you type are sent to the Timeline. In the Mac and iPhone apps the Timeline can’t be asked from here, and the link under the search box opens the same search on its own site.',
  lookupReferences:
    'Look it up has two halves. “Rules for your game” searches the rules and wikis of the game you’re playing. “Worldbuilding references” is the same for every game: it searches Wikipedia inside the app (the GM can keep an article as a page, with the line saying where it came from), has Beast lore built in (128 creatures as the old bestiaries told them, in the app’s own words, yours to keep and change), finds real objects in two museums whose pictures are free to use (“Real objects”), searches the Fashion History Timeline (what people wore, decade by decade from 1400) and shows what it has as links with a small picture, and lists sites about the real past that are worth borrowing from, each opening in a new tab with your search already made: the Medieval Bestiary (what people believed about animals), the Fashion History Timeline, the SCA College of Arms (how coats of arms work), Smithsonian 3D (the Smithsonian’s own site for turning its models around) and Medieval Cookery (what was cooked and eaten). Apart from the museums’ pictures, their words and pictures aren’t free to copy, so the app keeps none of them. A world with no game opens on the references.',
  importSheet:
    'Bring a character in from another tool. A file: Foundry VTT’s Export Data (any game), a Hero Lab portfolio (.por) or XML statblock, a Fantasy Grounds character export, Shadowdarklings’ JSON, D&D Beyond, Pathbuilder or DiceCloud data, or a fillable PDF sheet. A link: a public D&D Beyond or DiceCloud character, or Pathbuilder’s Export JSON. Anything else (Hero Lab Online, Demiplane, Roll20, notes): paste the sheet’s text and Claude sorts it. Gear becomes item pages the character carries. Import again after a level-up to update the same page; your GM notes and secrets stay as they are.',
  importNotes:
    'Turn your own notes into pages. Add photos or scans of your notebook (one page per photo, flat and in good light), or paste notes you typed, then Claude reads them and sorts out the people, places, factions, items, quests and sessions. It leaves out memes, doodles and table jokes, and lists words it couldn’t read and questions about what a note means: answer them and read again if you like. You look over every page first: untick any, fix a name, or add the notes to a page you already have. Claude guesses which pages your players already know (ticked 👁, shown to them); untick any to keep it 🔒 GM only. Secrets always go into GM notes. Free with “Open in Claude” or “Open in ChatGPT” (add the photos in the chat yourself), or one click with your API key, about 5 to 10 US cents a page of notes.',
  exportMarkdown: 'Download every page as plain-text (Markdown) files in folders, ready to open in Obsidian or any notes app. A table’s lines, a quest’s steps and rewards, clocks, an event’s date and who carries an item come too, and come back if you import the files again. GM notes and secrets are included, so keep it to yourself.',
  discord:
    'Post recaps and session dates to your group’s Discord channel. In Discord: Server settings, Integrations, Webhooks, New webhook, then copy its link here. The link is kept on this device only.',
  oneFile:
    'Saves the world as one web page (a single .html file) that opens in any browser with no account and no internet. It has every page with its links, the lists, the timeline (as a line and as a list), the maps with their pins, your stories and a search box. The public (players’) copy leaves out everything the wiki link leaves out: private or GM-only pages, notes and passages, things players don’t know yet, and what is under a map’s fog. “Everything” is your own copy with all of it in, each private thing marked, so keep that one to yourself. A map with dated pins has a row to step back through its past, and one with layers has a button for each. The public copy holds nothing dated after today in the world: a pin that isn’t founded yet, or where one will move, stays out. A story is in the public copy once it is Public (shown to players), with the chapters you marked for readers. To bring a world back into the app, use a backup instead: this file is for reading.',
  backup: 'Save the whole world, with its uploaded files, as one .zip file. Session recordings are only in it if you tick “Include session recordings”, and they stay on the device that made them, even with sync on, so back them up too. Keep a backup even if sync is on. Older .json backups still import. Importing (Import backup… on your worlds) always adds a new world and never changes one you have; if the name is taken, the copy is called “Name (2)”.',

  // Sharing and players
  cloudSync:
    'Sign in to keep this world in step across your devices. Your world is still saved on each device, so it works offline and catches up when you reconnect. If two devices change the same page at once, both sets of changes are kept where they don’t overlap; where they do, the other version is kept in the page’s history. With the app open in two tabs on one device, one syncs at a time: the other says it is waiting, and goes ahead by itself in a minute or two if the first has stopped.',
  cloudSpace:
    'Pictures, maps, sounds and other files of the worlds you own, and your own map-piece packs, are kept in the cloud so your other devices and your players get them. Each account has 300 MB for them; pages, notes and sessions don’t count. Once it’s full, new files stay on the device they were added on (the sync note names them, and Map packs says when new pieces wait) and everything else keeps syncing. Deleting files you no longer need makes room, and the files waiting go up by themselves. A co-GM’s uploads count against the world owner’s space.',
  deleteAccount:
    'Removes your account and everything stored with it in the cloud: worlds you own, their files and links, and your notes and characters in other people’s worlds. Worlds on this device are kept, so you can still use them without an account.',
  socialLogin:
    'Sign in with your Google account instead of a password. If you already made an account with the same email, you’ll land in that same account. Not available in the desktop app yet, so use email there.',
  shareLink: 'A public, read-only wiki of everything you’ve revealed to the whole table. No account needed, so it suits people outside your group. GM-only things are removed before anything is sent. Players should join with the invite link instead.',
  wiki: 'A read-only wiki of this world, shared by its GM. It shows only what the GM has revealed to everyone, and updates as they add to it.',
  wikiSetting: 'A read-only wiki of this world, shared by the person who is building it. It shows only what they have made public, and updates as they add to it.',
  players:
    'Invite your players with a link. They sign in, join, claim their character and keep notes. They only ever receive what you’ve revealed to them. Someone’s name came out wrong (or as the invite link)? “Rename” by their name fixes it for everyone; players can change their own name in the Common Room under Me.',
  playerNotes:
    '“My notes” are private to you. “Group notes” are shared with the whole party, and your GM can read them. “My notes” save when you click away. “Group notes” show as they will read: type a line in the box and press “Add a line”, or use “Edit the whole notebook” to rewrite them. If someone else changed the group notes while you were typing, nothing is lost: you choose to keep both, yours or theirs.',
  scratchpad:
    'For anything that isn’t about one page: plans, names, clues. Keep your own notes (My notes) or write in the party’s shared Group notes.',
  journal:
    'Everything you keep and ask, in one place. There are the leads the party is following, your notes (My notes, just for you, and the Group notes the whole party writes in), the handouts your GM has shown you, and Ask your GM (questions, suggested changes to pages, and what your character does between sessions). The buttons at the top jump to each part.',
  gmPlayerNotes:
    'What your players have written together in Group notes. Only they can edit it, and their private notes stay private.',
  coGM:
    'A co-GM sees and edits everything in this world, secrets included, from their own account. Only you can invite or remove co-GMs, manage players and links, or delete the cloud copy. Each co-GM link works once: make a new one for each co-GM.',
  schedule:
    'Suggest a few dates for the next session. Players who joined mark each one yes, maybe or no, and you book the one that works. Booking puts the date on the next session you haven’t played (making one if there is none), and players see it there. Times show in each person’s own time zone.',
  nextSession: 'The session in hand, with its stage (Planned, Preparing, Playing, Played), its date, how many scenes and clues you’ve written, and one main button for what comes next: prepare it, start playing, wrap it up, or plan the one after.',
  endSession:
    'The Wrap up checklist: what’s done and what’s left before you mark the session played. First, “End the live session”: players stop seeing the session as being played and whatever is on their screens comes off, the time of day too (handouts stay in Handouts), with Undo. It shows as done once the session isn’t live and nothing is on their screens, and isn’t counted for a session that never went live. The live link belongs to the device (and tab) that went live: if it was another one, the step says so and isn’t counted, and you end it there. Then: what happened written down, the recording transcribed, the recap written, your pages updated, the session revealed to players, the world’s date moved on. “Mark as played” then gets the next session ready, carrying over the clues they didn’t find and the scenes they didn’t reach (and, for a session made now, where the party is).',
  partyNotPlaying:
    'The Lectern’s party is who’s at the table tonight: untick someone in “At the table tonight” at the top and they step out of The party, “Add the party”, Call for a roll and the journey’s rations. Characters marked dead, missing or captured on their page stay out too. Tap “Show” to see them for a moment. Their pages, the Atlas and what players see are unchanged.',
  partyCampaign: 'When a world has more than one group, pick which campaign this character plays in. The campaign page and the Lectern’s “Add the party” then only show that group, and the player who plays this character gets that campaign’s pages and sessions (and not another campaign’s).',
  pageCampaign:
    'When a world has more than one campaign, a page can belong to one of them. Players then get it only if one of their characters plays in that campaign, even once it’s revealed; a page of every campaign (the shared world) goes to all of them, as before. Player characters always reach their players. A campaign you keep hidden holds its pages back from every player with no character in it, and a player with no character approved yet gets only the shared world. Your lists, the Desk and search can show just one campaign’s pages too (the Campaign box at the top). What you show at the table (handouts, scene art, maps, the live session, the party’s reputation) still goes to everyone in the world.',
  campaignFilter:
    'Show only one campaign’s pages here, and the shared world’s (pages that belong to no campaign). It’s remembered on this device and changes the lists, the Desk and search together; nothing is hidden from anyone else. Pick the campaign a page belongs to in its editor.',
  claimRequests: 'A player asked to play one of your characters. Approve it and they can edit that character’s sheet and read passages written for them. Until you do, they don’t get its turns or roll calls at the table.',
  gettingStarted: 'Eight first steps for a new world, each with a button to the place where it’s done. Each one ticks itself when it’s done (the two optional ones can be skipped; bringing in notes ticks the first, pages you type yourself don’t; opening the Toolbox ticks the last), and the card stays on the Desk until all eight are ticked or you press Hide. Toolbox › Getting started brings it back, in any world. It’s remembered on this device. The example worlds don’t show it unless you bring it back.',
  inbox:
    'Everything your players sent that waits on you, oldest first: questions, what their characters do between sessions (downtime), asking to play a character, new characters they wrote up, and edits or new pages they suggest. Answer each one right here. Deleting, approving and turning down wait a few seconds with Undo before they reach the player. The number on Desk and Inbox counts what’s still waiting.',
  comingUp: 'Next sessions: the next few sessions of each running campaign, with their stage. “+ New session” plans the next session of the campaign in hand, bringing what the last one left unplayed if it was played (a card on its Prepare lists it). A campaign is one group’s story in this world; “+ Another campaign” under the list starts another.',
  openQuests: 'The quests still open in this world, whichever campaign they belong to. Open one to see its steps and rewards.',
  recentChanges: 'The pages you changed or added most recently, newest first, to pick up where you left off.',
  deskParty: 'The player characters in the session’s campaign, with their armour class and hit points when their pages have them.',
  worldLoading: 'A world’s pictures and maps arrive after its pages: drawn (the example worlds), downloaded or unpacked from a backup. Look around meanwhile; each one appears as soon as it’s ready.',
  yourWorlds: 'Worlds you made, kept on this device (and in the cloud if you switch on sync). Worlds you play in and the example worlds have shelves of their own.',
  home: 'Each world is kept on this device. Sign in to sync your worlds across devices, invite players, or open worlds you play in.',
  myName: 'The name the GM and the other players see you by: next to your character, in group notes and in the GM’s list of players. Typed it wrong when you joined? Change it here and everyone sees the new name. Your GM can rename you too.',
  joining: 'An invite link from your GM lets you join their world as a player. Paste it here if it opened somewhere else, sign in, type the name the table should call you (your name, not the link), and you’re in. You can change the name later in the Common Room under Me.',
  questions:
    'Ask your GM something privately: about a page, or anything at all. Only your GM sees your question, and only you see the answer.',
  editCharacter:
    'Keep your character’s details up to date: the one-line summary, stats and anything you want to write about them. Your GM sees your changes and can change them back.',
  character: 'Who plays this character. Players ask to play their character from here, and you approve it (here or in World settings) before it counts, so nobody can take someone else’s character or their secrets. You can release a claim later.',
  roomNow:
    'Now changes with the game. Before a session: when you play next, what happened last time and what the party is doing. While your GM runs the session live: the scene, whose turn it is, dice everyone sees, a quiet word to the GM and the X-card, with your character’s numbers right under the scene (tap your HP to change it). At any other time a small Dice card at the foot keeps dice in reach. After a game, until the day of the next one: last time’s recap first, then the loot and the Group notes. In a world with no game in it (no campaign you can see), Now leaves out the game’s cards (next session, recap, dice) and keeps the rest.',
  roomMe: 'Your character at a glance: the numbers that matter, what you carry, passages only you can read, and your own notes. Tap a detail with a dice by it (Stealth +5, Wisdom 14) to roll it, or type in what your own dice showed; while your GM is live the table sees it. “Edit my character” lets you update the sheet, or fill it in from a character sheet file.',
  roomParty: 'Everyone in the party, who plays them and what each one carries, plus the party’s purse, the stash you share and how far your name has spread. Party loot has every item with its notes.',
  tableRules:
    'What your table agreed before playing. Lines never happen in the game; veils can happen, but off screen. The X-card tells your GM, without your name, that something isn’t OK.',
  tableLink:
    'What players’ Common Room shows of this session once you go live (at the top of the Lectern). That is which session is on, the scene (only if its page is revealed), the music, your timers, the turn order once combat starts, and how a journey is going if you tick that in the Travel fold. Each player also sees their own character’s usual conditions (Poisoned, Prone; untick it below to keep them to yourself). HP, conditions you typed in your own words, foes’ conditions and your notes never go, and anyone from a page players haven’t seen shows as “Enemy 1” or “Ally 2”. Their rolls and signals (“I’d like to do something”, “I need a break”) come to you here and pop up wherever you are in the app; a roll a player sent “just to you” is marked so.',
  inspiration:
    'Inspiration or hero points: tap + to hand one out. Players see how many they have in their Common Room and on their character page, and can ask to use one; you’ll get a pop-up with “Use it”.',
  newCharacter:
    'Write up the character you’d like to play and send it to your GM. They can approve it (it becomes your character, ready to play) or get back to you with a note. A note they write when approving shows at the top of your Common Room.',
  newCharacterPicture:
    'A picture of your character, if you have one: a JPEG, PNG or WebP (it’s made smaller before it’s sent). Only your GM sees it until they say yes; then it’s your character’s picture, and you can change it later from your character’s page.',
  newCharacterGm:
    'A player wrote up a character they’d like to play. Approve it and the app makes a player character page from it, revealed and already theirs, with the picture they sent, if any. Or turn it down with a note saying why. A note you write reaches the player either way.',
  suggestEdit:
    'Players can suggest changes to the world: Suggest an edit on any page they can read, or Suggest a new page in their Journal. They write what the page should say and send it to you. Nothing changes until you take it in your Inbox, and they see whether you took it or turned it down, with your note.',
  suggestionsGm:
    'A player suggested an edit to a page, or a page the world doesn’t have yet. For an edit you see just the lines they changed, in red (taken out) and green (put in). Taking it changes only those lines on your page: secret passages, GM notes and everything else they can’t see stay as they are. If a line has changed since they saw it, the app shows you what they wanted, to copy in by hand. A new page is made as the kind you pick, for players or for you alone. Undo is there for a few seconds either way.',
  gmReply: 'Add a line to your players’ Group notes, signed “GM”: a nudge, a reminder of something they saw, an answer to a question they wrote down. They see it next time they look.',
  leapYears:
    'Every so many years, chosen months get extra days: February’s 29th, or a festival that only happens in leap years (give it 0 days and 1 leap day, like Shieldmeet). Tick “festival” for days between months, like Midwinter: their dates read “Midwinter” or “3rd day of Needfest”. To line a moon up with a published calendar, set a date it was full.',
  timers:
    'Countdowns for the table: a fuse burning, a ritual finishing, a time limit on a puzzle. Tap a length to start one (name it first if you like). When it runs out it beeps and says so in a note, wherever you are in the app. Players see your timers on the table screen and, while you’re live, in their Common Room, unless you hide one with the eye.',
  tableDice:
    'Roll with the app, or tap “Rolled real dice?” to type in what your own dice showed (it’s marked as typed in). While your GM is running the session live, rolls here show up for the whole table: the other players and your GM see who rolled what. Tick “Just to my GM” for a roll nobody else should see, like a sneaky Stealth check. When your GM isn’t live, rolls are just for you. “My rolls” keeps rolls you make again and again on this phone.',
  tableSignals:
    'A quiet word to your GM without interrupting: they get a pop-up with your character’s name, and you see when they’ve noticed. For something you’d rather not say out loud, use the X-card instead.',
  building:
    'A world with no campaign yet is a worldbuilding world: the Desk, the menus and search show only what you need to build it (no Session area, no Campaign area, no table tools), and pages say Private and Public. Start a campaign and the Session area, quests, clocks, players and the table tools all appear, with every Private page already GM only. To build in peace in a world that has a campaign, switch Game tools off in World settings › Features.',
  textBoxes:
    'Every text box has a grip along its bottom edge. Drag it to make the box as tall as you like; double-click it to fit the text. The height is remembered for that box on this device. “Write full screen” gives the box the whole window for a long sitting: press Done or Esc to come back.',
  hideGame:
    'For building the world without the game in the way. Switch Game tools off and this world shows no Session area, Inbox, quests, clocks, reputation, handouts, soundboard or table screen, and pages say Private and Public instead of GM only and Players can see this. Nothing is deleted and your players see no difference: switch it on again and everything is back. A world with no campaign yet looks like this already.',
  worldSoFar: 'How many pages of each kind this world has; each number opens its list. “Only a name so far” counts pages with no summary and no description yet.',
  worldQuestion: 'One question about the world as a whole, a new one each day. “Answer on a new page” starts a legend with the question as its heading; “Another” offers a different one.',
  hideAi:
    'Some tables want no AI at all. Switch AI tools off and this world shows none of them, for you or your players: the Archivist, Claude’s help with prep, recaps, highlights and imports, transcripts and “Open in Claude” all go. Dice, tables, generators, Spotlight and Read aloud aren’t AI and stay. Nothing is deleted, and switching it on again brings everything back.',
  playersAsk:
    'Players can ask the Archivist about the world from their Common Room (Journal). The server reads the world as that player sees it, exactly what their own app gets, so an answer can only come from what they can already read: never your secrets, a page you haven’t shown them, or another player’s private passages. Claude answers on the Anthropic key saved to your account, so you pay: set the most it may spend a month and how many questions each player gets a day. Answers can be wrong, and players are told you have the last word. Turn it off, or switch AI tools off, and the box goes.',
  aiTools: 'Keys for transcription, recaps and the Claude tools, and the voice for reading recaps aloud. They stay on this device and are never in worlds or backups, unless you save the keys to your account.',
  archivist:
    'Claude, reading your own world. Ask it anything (“who would want the party dead?”) and it looks up the pages it needs, then answers with links, saying when something is secret. Or have it check your notes for contradictions. Uses your Anthropic API key, or “Open in Claude” or “Open in ChatGPT” for free with your own account there.',
  continuity:
    'Claude reads your pages and sessions and lists where they disagree: someone dead on one page and alive on another, dates that don’t add up, names spelled two ways. Each comes with a suggested fix. Write under any of them what Claude should know (which version is right, what really happened), then “Fix with Claude” at the bottom proposes the changes for you. Tick “Done” once you’ve dealt with one. Checking the whole world reads everything, so it costs more than checking one page and its neighbours.',
  continuityFix:
    'Claude reads every contradiction still listed, with what you wrote under each (your word decides what is true), and proposes exact changes to pages: a sentence swapped for new wording, a detail, or alive or dead. When a session’s recap or notes got it wrong too, those changes wait until the page changes are done, then you’re asked whether to change the session as well. Each change shows the words it replaces (“Just the change”) or the whole text before and after (“Whole text”), with the new words in a box you can edit, and says whether players can see that part. Nothing is saved until you press “Use this”; Skip leaves the page alone. A used change keeps the old version in the page’s history and has an Undo, and once every change for a contradiction is used or skipped, it is marked done. A change that would touch where a GM-only passage starts or ends, or show players anything private, is refused. Uses your Anthropic API key, or “Open in Claude” for free and paste the reply back.',
  prepHelper:
    'Claude reads the last two sessions, the party (with their wants and hooks), open quests and running clocks, and suggests a strong start, likely scenes, secrets and clues, and who to have ready. Untick what you don’t want; the rest goes onto your prep sheet, and the people to have ready are linked to the session so they’re at hand in the Lectern.',
  prepIdeas:
    'Your own plans, before Claude’s: where the party is heading next, and any new hooks, quests, clues or people you want in. Claude builds its suggestions around them instead of guessing. They’re saved with this session (GM only, never shown to players), so they’re still here next time you ask.',
  prepFeedback:
    'Players’ stars and wishes about the last two sessions are their own words, so they go to Claude only when you tick this. It starts unticked for each session, and stays as you left it until you close this tab. Players are told on the form that their GM may share them with Claude.',
  flavour:
    'Claude dresses up what you rolled so it fits your world: a short read-aloud description, rumours tied to people and places you already have, and one secret (kept GM only when you save).',
  npcLines:
    'Say what’s happening and Claude writes four lines this character might say, in their voice, using what their page says about them. Keep the ones you like in your GM notes.',
  spotlight:
    'Who got time at the table. With a transcript that tells speakers apart, it shows how long each person talked; it also counts how often each character came up (in the transcript, or in your recap and the notes you wrote during play without one), and lists the party’s open wants and hooks, longest waiting first: “Came up” marks one as touched tonight. Worked out on this device; nothing is sent anywhere.',
  readAloud: 'Reads recaps aloud with your device’s own voices: free, private, and GM-only passages are never read, nor passages meant only for some characters, not even yours (the whole table would hear them). Pick a voice and speed here.',
  newCharacterName:
    'Secret passages written “for” a character reach whoever plays a character with that full name or first name. If the new character shares a name with another, those secrets would reach both players, so give one of them a different name.',
  pageVisibility:
    'Says who can read this page now: GM only, players, or a few players you revealed it to. Click it to change that. Before anything is revealed you see what players will get (and what stays hidden: GM notes, GM-only passages and details), and a note at the bottom offers Undo afterwards. Hiding a page you also revealed to some players by name leaves it with them, unless you choose “Hide from … too”.',
  pageJumps: 'A long page gets this row: tap a part to go straight to it. Back from a page you opened comes back to where you were.',
  editJumps:
    'The editor is long: tap a part to go straight to it. Picture and arms is the page’s picture, and its coat of arms for a faction, a person, a place or a family. Save and Cancel stay at the foot of the screen.',
  seenMarks: 'In your lists, an open eye marks what players can read, a lock what’s GM only, and a half-shut eye a GM-only page revealed to a few players. The filter and tag you pick stay in the web address, so Back from a page returns to the same list.',
  pageDrafts:
    'Nothing you type here is lost. Save writes it; if you leave another way (a link, Back, another screen) your changes are saved for you, with Undo in the note at the bottom. Closing the tab asks first, and what you typed is also kept on this device. A new page is only added to the world once you write something and save or leave; Cancel, or leaving it untouched, leaves nothing behind. Saving only writes what you changed, so edits made meanwhile by a co-GM or a player are kept.',
  pagePicker: 'Start typing a name to find a page, then click it or press Enter. The ones in the current scene are listed first.',
  goLive:
    'Opening the Lectern doesn’t show players anything. Tick “Go live to players” in the Start playing box, or press it here, at the top of the Lectern, at any time: their Common Room then shows this session as being played, with the scene, music, timers and turn order. A “Live” badge stays at the top of every screen until you press Stop, or “End the live session” in Wrap up. “Live” always means live to players; a picture on their screens is “On screen”.',
  playingBar:
    'While a session is being played, this bar follows you to every screen. Back to Play opens the Lectern again, the middle says whose turn it is (Next passes it on, the same as on the Lectern), and the quick note adds a line to What happened with the time. It goes away when you wrap the session up.',
  tableKit:
    'Table kit pops up everything you reach for mid-game at once: the turn order, the dice (with “Rolled real dice?” for a roll made at the table), your latest notes and your Bookmarks. The same button folds it away. Rolls and notes land in the same session as the Lectern’s, so nothing is lost when you go back.',
  oneHp:
    'A player character’s hit points in the fight are the ones on their page: damage here shows on The party, the table screen and their phone, and when a player changes their HP on their phone it changes here. Only the HP detail players can see is used; one marked GM only stays on this list. Untick it to keep this list as your own scratch copy for the fight.',
  fightsWait:
    'Fights wait for you. A fight you planned and never fought goes on to the next session’s plan when you mark this one played (a scene card that had it keeps it), and a fight still going when the night ended carries on where it stopped. “Copy a fight from an earlier session” brings any fight you planned in this campaign back, fresh. In the HP column you can type dice, like 2d8+4, and each one rolls its own when the fight starts.',
  damageHelper:
    'Hit several: tick the combatants an area spell or a trap hits, type the number once and press Damage, ½ (half, for those who saved) or Heal. Foes at 0 go Down as usual, and one Undo puts everyone back. Each combatant’s own details also have ½ and ×2 for half or double damage, and Temp for temporary hit points, which damage takes first.',
  fightBar: 'On a phone, this bar stays at the top while a fight is on. Tap the name to jump to them in the initiative list.',
  lecternKeys:
    'With a keyboard: N or → for the next turn, B or ← to go back, D to roll a d20, and ? for this list. They don’t work while you’re typing in a box.',
  pinNames:
    'Names shows each pin’s name beside it (regions and drawn places get theirs once you zoom in). Each map remembers the setting and where you were looking on this device. When the party is somewhere on the map, its pin is ringed in blue and a button takes you to it. Players only get names for the pins they can see. On a phone, All tools holds the rest of the toolbar.',
  fogRoom:
    'Click inside a room to uncover just that room, right up to its walls. It stops at walls drawn across the room and at doors, gates and bars, so click in the next room to open that one too. Secret rooms are left alone until you mark their door as found. With Cover chosen, it covers the room again. Only on maps with rooms drawn in the map builder, and on maps uploaded as a Dungeondraft (.dd2vtt) file, whose walls and doors it follows (there, secret doors count as doors).',
  keysInAccount:
    'Keeps your AssemblyAI and Anthropic keys in your Warded Atlas account, so any device you sign in on gets them without pasting, and signing out takes them off that device again. No other user can read them, and they never go into worlds, backups, share links or anything players or co-GMs receive. They are stored as plain text in the app’s database, which only the person who runs the app looks after, so set a monthly spending limit in the Anthropic Console. On a shared computer, keys someone else typed in stay theirs: they never go into your account, and come back when you sign out. Untick to take them out of your account.',
  keepAtAssembly:
    'Once a cloud transcript is saved in your world, the app deletes it from AssemblyAI, so your table’s talk isn’t kept by another company. A transcript you start over, or one still being made when you delete its session (or its campaign, or the whole world), is deleted there too; if a delete doesn’t go through, the app tries again each time you open a session’s recordings on this device. Tick this to leave a copy in your AssemblyAI account instead (for example, to look at it on their website). Applies on this device only.',
  openInChat:
    'The free way to use Claude, or ChatGPT if you prefer it. “Open in Claude” opens a new Claude chat in another tab with everything already typed in (on a phone, the Claude app opens if you have it); “Open in ChatGPT” does the same there. Send it, copy the whole reply, and paste it back into the box here. Anything very long (a big world, a long transcript) is too much to type in for you (the text travels in the web address, which has a limit): the chat opens empty and everything is copied, so just paste it in (Ctrl+V, or press and hold, then Paste). It is always copied as well, in case the box comes up empty. “Copy” only copies, for any other AI chat. Photos of notes can’t be sent this way: add them in the chat yourself. Uses your own Claude or ChatGPT account, under its own privacy settings.',
  claudeJobs:
    'Claude keeps writing when you go to another page: a note at the top says “Claude is writing…”, then “Claude finished”, and takes you back to it. If you leave the page while it writes, you choose to keep it writing or stop it. Closing the tab or the app stops it. Small jobs (flavour, NPC lines, Archivist questions) use Claude Sonnet 5.5, quicker and half the price; recaps, contradiction checks and prep use Claude Opus 5.5.',
  secretNames:
    'Players can read this text, and it links to a GM-only page, so that page’s name goes to them with it. A label like [[Lord Vexis|the stranger]] only changes the words on screen: the name still travels with the text. Move the link into a GM-only passage, or reveal the page. This is only a warning; nothing is blocked.',
  copyPlayerLink:
    'Copies a link to this page for your group chat or a message. It opens the page for you and for every player who has joined the world (each sees it as they can: a player who can’t see it gets a polite note). You get it only for a page players can already read, so a link never gives away the name of a page that’s still a secret.',
  oneWritingBox:
    'Your character has one box everyone reads: “About …” in Edit my character. These are the words you wrote in the second box your character used to have. Move them in there (they go at the end), or clear them. Your private notes are on the Me tab and stay as they are.',
  wants:
    'What this character is after, afraid of or tied to, and their unfinished business: one line each. The prep helper builds its scenes and clues around the open ones, and Spotlight on a session says which have waited longest. Tick one off when it comes to a head. “Players know” lets the table read it on this page; the rest stay yours.',
  wantsPlayer:
    'What your character is after, afraid of or tied to, as your GM wrote it down. Your GM plans sessions around these. The character’s player can add their own on the character’s page.',
  wantsMine:
    'What your character is after, afraid of or tied to. Add your own, tick one off when it comes to a head, or take one away; your GM sees the change and plans sessions around these. Your GM may keep more of their own that you don’t see, and those stay as they are.',
  forNames:
    'A passage for some players (“:::for Ana”) goes to the player of every character whose full name or first name is that name. Two characters called Ana both get it, so write the full name (“:::for Ana Vel”) to keep it to one. This is only a warning; nothing is blocked.',
  backupRecordings:
    'Recordings can be very large. Leave this unticked for a small backup that has everything except the audio; transcripts, marked moments and the rest of each session are kept. Tick it to keep the audio too. Recordings are never sent to the cloud, so a backup is the only other copy.',
  wantedPages:
    'Names you’ve written as [[links]] in pages or sessions that no page answers to yet, most mentioned first. Pick one and choose a kind to make its page (it starts as GM only). You can also click a grey dashed link anywhere to make its page.',
  partyGlance:
    'Every character in one table, with the details you choose as columns: AC, Passive Perception, Languages, Darkvision, anything from their pages. The columns are the “Party card” ticks of the player character sheet (World settings › Sheets and pages, under Sheets), so choose them once and they show here and at the Lectern. This table is GM only.',
  gmScreen:
    'Your bookmarks for the table: pin pages you look up every session (house rules, a monster, a random table) to read them here, and ask the Archivist a question without leaving the Lectern. Your saved rolls are with the dice now, as “My rolls”. It’s GM only.',
  names:
    'Names for people, places, taverns and ships, in eight styles (Common, Elvish, Dwarvish, Orcish, Halfling, Northern, Southern, Infernal). “Like my world’s names” learns from the names already in your world (your NPCs for people, your locations for places) and makes up new ones that sound the same. Press More for another batch.',
  treasure:
    'Roll a pile of treasure, from pocket change to a dragon’s hoard: coins, gems, art and odd things, sometimes something magical. “Give to the party” says what players will see, then puts the coins in the party’s purse and the rest in the party stash, where players can see it. Gem and art values are in gold pieces; change anything afterwards on Party loot.',
  starterTables:
    'Ready-made random tables (rumours, plot hooks, road and wilderness encounters, dungeon dressing, trinkets, NPC quirks, town events) to get you rolling. Four more are for making up a beast (a strange habit, what it stands for, what its parts are good for, its one weakness), which start unticked. They start as GM only, and you can change, add or remove any line.',
  objectives:
    'The steps to finish this quest. Players see the ones with an open eye and can follow the ticks as you make them. A step with a closed eye is GM only (a hidden goal, a twist) until you click the eye to reveal it.',
  rewards:
    'What finishing the quest is worth. A reward is GM only until you click its eye to reveal it. “Give to the party” puts any coins in its text (like “200 gp”) into the party’s purse and its item into the party stash, and reveals it to players.',
  downtime:
    'Tell your GM what your character does between sessions: training, research, crafting, visiting someone, working a job. Only your GM sees it, and their answer appears here, for you alone.',
  askInitiative:
    'While you’re live, “Ask for initiative” puts the characters at the table tonight into the fight. Each of their players gets a Roll initiative button on their phone, with the bonus from their sheet filled in, or a box to type in what their real dice showed. Their numbers land in the list as they come in, marked with a phone (rolled in the app) or a hand (real dice, typed in). Type a number yourself for anyone without a phone; you can type over any of them. Starting the fight stops the asking. A phone only fills its own character, and only once: a second answer from it is ignored, while your own rolls and typed numbers always count.',
  youAtTheTable:
    'Your character while your GM is live: hit points from your sheet (tap them under You to change them), and in a fight the conditions your GM has put on you, like Poisoned or Prone. Only the usual conditions show here; anything your GM writes in their own words stays with them.',
  playersScreen:
    'The table screen on your own laptop, tablet or TV: what your GM shows the table, full size, with the turn order and timers in a fight. It shows only what everyone at the table may see, so a page or passage just for you stays off it, even if you cast it to a TV.',
  callForRoll:
    'Ask the table for a roll. Type a line like “@all roll perception 15” (everyone rolls Perception, DC 15), “@Wren @Silas stealth dc 12 secret” or “@all d20+2 strength”, or fill in the boxes. While you’re live, the players asked get a Roll button with their bonus filled in from their character’s details, or can type in what their real dice showed, and their results land here, marked pass or fail. Roll for anyone who isn’t online, or type what their real dice showed in the small box by their name (it’s marked as typed in). Only the characters at the table tonight are asked. “Secret” keeps results from the other players (a result that can’t reach you isn’t sent anywhere else: the player is told to say it out loud); “Tell them the DC” shows it. Press Done to clear it.',
  sceneCards:
    'Give a planned scene everything it needs. That can be where it happens, read-aloud text, who’s there, its music, sounds to play, one of this session’s fights, a picture or page to show players, scene art, GM-only pages to reveal, and a table screen layout you saved at the Lectern (under Show players). At the Lectern, starting the scene (First scene, Next scene, or its line in the scene list) does it all at once and ticks it as played (it asks before revealing anything).',
  sceneArt:
    'A picture behind everything on the table screen and behind the live card on players’ phones, to set the mood of a place. It stays up until you take it down, put up another, or press Stop. Pick one under Show players › Scene art at the Lectern, or give a planned scene its own and it goes up when the scene starts. Players get only that picture, and only while it’s up; with the curtain down it waits until you open it. The full picture of a fogged map is never used: its fogged copy goes up instead.',
  whoSpeaking:
    'Tap a face under Show players (or under In this scene) to show who’s talking: their portrait and name go along the bottom of the table screen and on players’ phones, with a line they say if you type one. Someone players haven’t met (their page isn’t revealed) shows as a shadow under the name you give, like “the hooded woman”: their page, name and picture are never sent. Tap the face again, or Stop, to take it down. It reaches phones while you’re live with the session.',
  sceneMusic:
    'The scene’s music: a looping sound or a Syrinscape mood from the Soundboard. Starting the scene stops the music that was playing and plays this, so each scene brings its own. Other sounds you tick still play on top.',
  ruler:
    'Measure a route: click points along it on the map and the total distance shows, with how many days it takes on foot, riding, by wagon or by ship. On a battle map drawn here, or one with Squares set in Map settings, one square is 5 feet and the squares are counted as a token’s move counts them, a step on the slant one square like any other (“15 ft · 3 squares”), with the straight distance after it when that is different. GM: if the map has no scale yet, measure something you know the length of and name it. “Plan a trip along this line” turns what you measured into a trip (see Trip).',
  trip:
    'Plan the party’s next trip on the map. Press Trip, then tap where they set out (it starts at the party’s pin when there is one) and each stop along the way, ending on where they’re going; tapping a pin uses its name. The bar shows how far it is, how long at the pace you pick, and the date they’d arrive. “Set out” takes the trip to the Lectern’s Travel fold, filled in, to run day by day with encounters and rations. “Skip to arrival” runs every day at once: the date moves on, each day gets its weather, and the party arrives (their marker moves and a new scene starts there); one Undo takes it all back. The map needs a scale in miles or kilometres, and a session to put the trip in.',
  ping:
    'Point at a spot on the map. Everyone looking at the same map sees a pulsing ring there for a few seconds, with your name: you and your players, whenever the world is synced (you don’t need to be live). On a map that’s still GM only, the ring shows on your screen alone and nothing is sent to players.',
  mapTokens:
    'Tokens are the people standing on this map: the party, the combatants and anyone else. With Tokens on, the panel lists the party (“Put on the map”, or “Put the whole party down” for everyone at once round one spot) and everyone else. “Add a token” puts down one of tonight’s combatants (click the map, and the next one is picked for you, so a whole fight goes down tap after tap), any page, or just a name. “One marker” and “Their own tokens” under The party turn the party marker into the characters’ own tokens and back, with one Undo, for a party that splits up. A token stands in the middle of a square, or of a hex on a map with hexes. Size on its card makes it Large (2 × 2 squares), Huge (3 × 3) or Gargantuan (4 × 4); a page whose “Size” detail says so starts that size. Drag one to move it: your own drag goes anywhere, and a line shows how far it went, in red past its speed (the first number in its page’s “Speed” detail, else 30 ft), counting what it already moved on its own turn in a fight. Click one for its card: what players call it, its size, the light it carries, Hidden from players, how far it sees in the dark, its page, Take off the map, damage and healing, and “Let … move this”, which lends it to a player (a pet, a hireling, an absent friend’s character; untick to take it back). In a fight players are told about, players get a word under a foe’s token (Unhurt, Hurt, Bloodied at half or less, Down), never its hit points. Player characters are out in the open; anyone else starts hidden (a dashed ring) while “New tokens start hidden” is on. In Party’s view a foe no character can see is hidden by itself, with “out of sight” under it, until one does. Players see the tokens you show on a map they can see, never one under the fog, by the name under “Players see” on its card (“Enemy 1” for someone whose page they don’t know). A gold ring goes round whoever’s turn it is, here and on their screens. On a map brought in from a .dd2vtt file every door is shut for tokens until you open it (click its badge).',
  movingTokens:
    'While this map is on players’ screens (“Show this map (live)”), each player can drag their own character’s token on their phone, and any token you lent them (“Let … move this” on its card). Their move shows on your map and everyone’s within a second, so you can always drag it back. Walls, doors and gates drawn closed, bars and the covered map stop a player’s token (a door or gate drawn open lets it through, and so does a door you opened with a click; one you shut stops it): it stops at the last square it reached on the way, and their phone says why. As they drag they see how far they’ve gone, and a warning once they pass their speed; on its own turn in a fight it adds up every move that turn. It never stops them. In a fight their own character’s hit points go out with the live map to the players’ devices and show only on the phone of that character’s player, with its conditions; everyone sees a word for how hurt each foe looks. “Hold still” stops players moving their tokens for now (you still can). “In a fight, only on their own turn” lets a player move only on their character’s turn while a fight is going (a token lent to them moves on its own turn too); turn it off to let them move any time. A player can move a token only while your app is open with the map up.',
  mapShapes:
    'Show where a spell lands: pick Circle, Cone, Line or Square, set its size in feet (a circle’s is its radius, so 20 ft is a fireball), and click the map. A cone or line takes two clicks: where it starts, then the way it points. On a map with squares it snaps to the lines. Everyone looking at this map sees it, players’ phones and the table screen too, until it’s cleared: × by a shape takes it off, and Clear all takes off every shape on the map, players’ ones too. Players can place their own (in their own colour) and clear only theirs. On a map that’s still GM only, your shapes stay on your screen. The map needs squares or a scale in feet.',
  mapDrawing:
    'Draw on the map you’re showing players, for everyone looking at it: their phones and the table screen. Pointer draws a line that fades a few seconds after you finish it, to point something out; Marker stays until it’s wiped. Free follows your mouse or finger, Line goes straight from where you start to where you let go, Arrow adds a head at the end. Your lines are gold; each player draws in their own colour (their character’s token ring, else the colour their spell shapes get). Undo takes off your last marker line, “Wipe mine” all of yours, “Wipe drawings” everyone’s. “Can draw” (here and in the Tokens bar) off hides players’ drawings and rulers on every screen until you switch it on again, when their marker lines come back; yours still show. Drawings are only for the table: they are never saved with the map, and they go when you stop showing it or show another.',
  sharedRuler:
    'While this map is on players’ screens, your ruler shows on theirs too as you measure, dashed in gold with “GM” and how far. Players can measure on their phone the same way (Ruler, then press and drag), each in their own colour with their character’s name, and you see theirs here. “Everyone sees it” is a setting of this device: off, your ruler is yours alone, as before. A ruler goes as soon as its owner lets go or leaves the Ruler. “Can draw” off hides players’ rulers too.',
  mapHexes:
    'Numbered hexes over the map, for a hexcrawl. Set how many go across, flat or pointy tops, and nudge them until they sit on the hexes of your picture (do it before you start: the numbers come from where they sit). Players see the lines, the numbers and the hexes they have explored, never your notes or the ground you set. Then press Start exploring under the tick (or Hexes on the map).',
  hexcrawl:
    'Tap a hex to see its number. Set its ground (yours only: it tells how slow the hex is), uncover or cover it, tick Explored, and add a key note (a GM-only pin on the hex, on the layer “Hex key”). Move the party here does a step in the wilds at once: the party marker moves, the hex and the six around it are uncovered, the clock moves on by the time the ground takes (the date too, past midnight), and the encounter table is rolled. One Undo takes it all back. Hexcrawl settings: how long a hex of open ground takes, the encounter table and chance, a tap that uncovers, and the ground’s colours on your map.',
  mapSquares:
    'For a battle map you uploaded: tick Squares and the ruler counts 5 ft squares, and spell shapes and tokens snap to them. Type how many squares the picture is across, or press “Mark one square” and click two opposite corners of one square on the map. Then nudge them into line with − + and the arrows. “Show the lines” draws them over the picture, for your players and the table screen too; leave it off when the picture has its own grid. A Dungeondraft (.dd2vtt) file comes in with its squares already set.',
  mapScale:
    'How far the map is from its left edge to its right, so the ruler can measure distances and travel time. You can also set it with the ruler: measure a road or river you know the length of and name it. A map drawn here with a scale bar on it already measures by that bar.',
  seasons:
    'Name your world’s seasons and when each starts; “Use the usual four” places spring, summer, autumn and winter like Earth’s. The season shows with the date, and with the climate it decides the weather you roll. Players see the season and the weather.',
  journey:
    'Run a trip day by day, in the Travel fold of the Lectern’s Date and time. Say where to, how far (or use a route you measured with the map ruler) and how fast. “Next day on the road” moves the world’s date on, brings that day’s weather (a blizzard or gale halves the day), checks for an encounter on a table of yours and counts down rations. “Rest a day” does the same without moving. Undo last day moves the date back and brings the earlier weather back. A trip planned on a map (Trip) comes here filled in; when its last stop is a place, arriving moves the party there. “Skip to arrival” runs the rest of the way at once.',
  masterScreen:
    'The table screen with “Usable with a touchscreen” ticked beside its button: for a touchscreen or TV in the middle of the table that everyone can reach. It shows the map you’re showing, exactly as players see it (the fog, the dark, the tokens by the names players know, a foe’s health word, the drawings, rulers, pings and spell shapes), and whose turn it is and who is next. Anyone at the table can drag any token they can see with a finger or the mouse: walls, shut doors, the covered map and the edge stop it as they stop a player’s token, “Hold still” stops it, and in a fight only the token whose turn it is moves while “In a fight, only on their own turn” is on. Undo takes back the moves made here, the last first (the last 10). Ruler, Draw, Ping and Shapes work as on a phone; what is made here shows as “Table” in grey, and “Can draw” off switches Draw and Ruler off here too. Drag the bar of buttons by its grip to any edge of the screen: it stays there on this device. When no map is shown it is the ordinary table screen. Open it on a second device signed in to your account, or in a second window dragged to another screen. Hidden things never show on it, not even with the GM corner open. The browser’s own keys and address bar aren’t locked: put the screen in full screen (or the browser’s kiosk mode) and don’t leave a keyboard on the table.',
  tableTouch:
    'One table screen, two ways. Unticked, “Table screen” opens it for a TV or a second monitor: the table only looks. Ticked, the same button opens it for a touchscreen in the middle of the table, in a window of its own: everyone can move tokens on the map you show, and use Ruler, Draw, Ping and Shapes, with your GM corner behind a PIN (set it in World settings › Features › Table screen with touch). Only this device remembers the tick, and nobody at the table can change it: it is never on the table screen itself. Players see nothing new either way.',
  gmCorner:
    'The GM corner, for you alone: tap GM and type your PIN (set it in World settings › Features › Table screen with touch). It stays open until you press Lock, with a gold ring round the screen. While it is open a drag moves a token anywhere, as your own drag does. Uncover: tap a room, or drag a circle. Cover again: tap a room to hide it. Reveal what’s here: tap a spot and the hidden tokens and pins near the spot (within about a square) appear, never a list, which would give hidden things away. Only tokens and pins: never a region, a road, a realm, a Hex key note, the party marker or a pin you showed to one player. Anything that would stay hidden anyway (under the fog, a foe no character sees in Party’s view) is left as it was, and the note says what it says for an empty spot. Each has Undo in its note. Hold still freezes the players’ tokens, Next turn moves the fight on, and Leave the table screen takes this window back to your Desk. Five wrong PINs in a row and the pad waits 30 seconds; each five more wrong, 1 minute, then 2, then 5 minutes each time, until the right PIN is typed.',
  masterPin:
    'The PIN that opens the GM corner on the table screen with touch on (“Usable with a touchscreen”, for a touchscreen on the table): 4 to 8 digits. Only you know it: it is kept in your world as a scrambled code (never the digits, so a backup file doesn’t show them), and it never goes to players. Type it twice, or tick Show to see it as you type. Change it any time; Remove it and nobody can open the corner until you set one again.',
  journeyPlayers:
    'Tick it and players’ Common Room and the table screen show how the trip is going: “Day 3 on the road to Hollowmere, about 2 days to go”, with a bar. The place is named only if its page is one players can see. The encounter table, the encounters and the rations stay with you.',
  highlights:
    'The best bits of a session: memorable moments, lines worth quoting and playful awards (“Bravest Fool”). Players see them with the session’s recap and in the Common Room. When Claude writes the recap it suggests some; tick the ones to keep.',
  storySoFar:
    'A catch-up of the whole campaign, for players before a session and for anyone joining late. Write it yourself, or have Claude write it from the player recaps (never from your GM notes). Players also get every session’s recap underneath, in order.',
  lecternNotes:
    'What happened in this session, the same box as on Wrap up. Add a line with the time from the quick note at the top (it goes at the end), or press Edit to change it. Your plan, written before the game, is folded underneath to read. Both are GM only.',
  planNotes:
    'Your plan for this session, written before the game: what might happen, who they could meet, what to remember. It stays as you wrote it once you play; what really happened goes in “What happened”. Notes from before there were two boxes are all here. GM only: players never get it.',
  whatHappened:
    'What really happened at the table: who they met, what they chose, what’s left hanging. The Lectern’s quick notes land here as you play, and a summary from Claude is added here. This is the box Wrap up means by “write down what happened”. GM only: players never get it (they read the recap).',
  inspirationPlayer:
    'Inspiration or hero points your GM has given you. Tap “Use one” to ask to spend one: your GM gets a pop-up and says yes at the table.',
  // The first ten minutes, and between sessions
  welcome: 'The big button opens Vael Ardith, the full example with a campaign ready to run, at its Start here tour of the world and the app. Its pages open in a moment; its maps and pictures are drawn after that, and a note in the top bar counts them in. If you’re building a world and not running a game, Meridew is a small setting with no campaign in it, starting at a tour of the worldbuilding tools. For a quicker look, the small sample, The Shattered Coast, opens at once but has no tour. Or start your own world: it asks for a name, and you can bring in notes from Obsidian, Kanka or World Anvil.',
  installApp: 'Put the Warded Atlas on your home screen and it opens like an app, full screen, straight to your table. It’s the same as the website, kept up to date; nothing extra to download from a store. Hold the icon for shortcuts to the Common Room.',
  inlineRolls: 'Write roll:1d8+3 anywhere in a page’s text and it shows as a small dice button: press it to roll, and the result appears beside it. {{Blackwood encounters}} rolls on your table of that name. Players get the buttons too, but only in text they can read. While a session is being played, you can add a roll to its notes.',
  pagePrompts: 'Questions to get a new page going, different for people, places, factions, items, quests and the rest. Answer one and it goes into the description under the question as a heading. Questions that ask for a secret (marked with a lock) go into GM notes instead, so players never see the answer. Change or delete anything afterwards.',
  starterTemplates: 'Three ready-made starting points (a person, a town and a quest), each with the questions worth answering as headings. The secret ones (“Their secret”, “The twist”) sit in GM notes, so players never see what you write there. Add them, change them, or make your own with “Save as template” in any page’s editor (Edit).',
  whoWasThere:
    'Tick the player characters at the table. Everyone starts ticked. While you play it’s tonight’s party at the Lectern: The party, “Add the party”, Call for a roll and the journey’s rations follow it. Afterwards it goes into the recap and highlights Claude writes (no moments for someone who wasn’t there), Spotlight, and players see it with the recap. Players whose characters weren’t there aren’t asked for downtime.',
  starsWishes: 'For a few days after a game, each player can send one star (something they loved) and one wish (something they’d like more of) about last session. They’re signed with the player’s name, not anonymous, and only the GM and any co-GM read them, in the Inbox under that session. The form tells players their GM may share them with Claude: the prep helper sends them only if you tick “Include players’ feedback”.',
  sessionNotes: 'Your own notes on one session, under its recap: what you want to remember, theories, names. Only you can see them. They’re kept with your other notes and come with you to any device you sign in on.',
  addToCalendar: 'Puts the booked game night in your calendar, down as four hours: a calendar file opens in Apple Calendar, Outlook and most phones, or add it to Google Calendar. If the date moves, add it again. A repeating game night (every other Friday, say) isn’t offered yet: book each one as it comes.',
  revealOn:
    'A GM-only page can reveal itself on a day: the letter arrives on 20 Ashfall, the rumour spreads after the festival. Pick a day in the world: it reveals when you move the world’s date onto or past it (the note says so, and Undo hides it again), and players never learn the day. Or pick a real date and time: from then on every player can read it, even if your app is closed (that needs cloud sync and your players invited). Until then it stays GM only, with the day by its lock; revealing it by hand before then works as usual.',
  groupPost: 'Your players won’t know there’s something new unless they look. This copies a short line and the link to their Common Room for your group chat, or opens your phone’s Share sheet (WhatsApp, Messages…). With a Discord webhook set up in World settings it posts there too. Only that line goes out, never the recap, the answer or the page itself.',
  exampleStartHere: 'Vael Ardith comes with four guides written for new GMs: Start Here, the GM’s chapter for the campaign, the clocks and a Player’s Guide. They’re ordinary pages, so you can read them as players would too.',
  recentPages: 'The pages you opened lately on this device, newest first. They’re also the first thing in the search box (Ctrl+K) before you type.',
  duplicate: 'Make a new page that starts as a copy of this one, with “(copy)” after the name. It starts GM only, and who the original was revealed to doesn’t come along.',
  pictureTitle: 'Players aren’t told the name of a page or map they can’t see, so its picture (or a file named after it) goes out as “A picture”, or whatever you call it here (“A hooded stranger”). Want them to know who it is? Reveal the page, then show it. In the list of pictures, a lock marks one whose page or map players can’t see. The same goes for scene cards and spreads: what players see a picture called is under it.',
  beingRecorded: 'Your GM’s app is recording the sound of this session, usually for notes afterwards, and it says so here for as long as it records. The recording stays on your GM’s device unless they send it to AssemblyAI (in the US) to be typed up. A transcript is kept with the world for its GMs (co-GMs too), and may be sent to Anthropic (in the US) to draft a recap. Players never get the recording or the transcript. Not happy being recorded? Say so to your GM.',
} as const

export type HelpTopic = keyof typeof HELP

const KEY = 'codex.help'
const listeners = new Set<() => void>()
const read = () => {
  try {
    return localStorage.getItem(KEY) !== 'off'
  } catch {
    return true
  }
}
/** Whether the "?" tips are on, on this device (for a one-off look; screens use useHelpTips). */
export const readHelpTips = read
export function setHelpTips(on: boolean) {
  try {
    if (on) localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, 'off')
  } catch {
    // Storage blocked: tips stay as they are.
  }
  listeners.forEach((l) => l())
}
export function useHelpTips() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    read,
    () => true,
  )
}

/** A "?" that explains a feature. */
/**
 * The same tips in a worldbuilder's words, for a world with no game in it (src/building.tsx): Private
 * and Public instead of GM only and players. Only the tips met on pages, lists and the sheet are
 * here; a topic not listed reads as it does in a game.
 */
export const BUILDING_HELP: Partial<Record<HelpTopic, string>> = {
  questList:
    'Every quest, mystery, promise and grudge, on one board. The columns are the stages: Hook (set up, not taken up yet) and In play, and with “Show finished” also Done, Failed and Dropped. Pressing, normal and slow burn say how soon a quest bites and order each column. Moving a quest offers Undo. Switch to Table for a quest per row, with a column for each detail.',
  syncProblem:
    'Cloud sync stopped, or finished with something to tell you (a file that didn’t upload, say). Nothing is lost: your changes stay on this device and go up once sync works again. “Try again” syncs now; if it keeps failing, check you’re online and signed in (World settings › Readers and sharing).',
  arms:
    'A coat of arms made here. Pick a shield, the field behind (one colour, split, or patterned), a band or up to six charges (a lion, a tower, a bee: over a hundred and forty to choose from, all drawn for the Atlas), and anything round the edge. The picture and its blazon (the arms in a herald’s words) are worked out as you go, and “Surprise me” deals you one that keeps the classic rules. Factions, people, places and families can each have one. Tap the shield by a page’s name to see it large, with “Change the coat of arms”; a page with none has “Coat of arms…” under More. The arms show beside the page’s name wherever the page does, so readers see them once the page is Public. A person with none of their own shows their family’s or faction’s: the one a link detail names (House, Serves), a “member of” relationship, or the page they are filed inside. Readers see that only where both pages and the tie are Public. Only the design is kept, never a picture file, so it costs no space.',
  familyKind:
    'Adds “Family” to this world as its own kind of page, for a noble house, a clan or a dynasty. You get a sheet (Seat, Head of the family, Sworn to, Words, Founded, Standing) and a template with headings to fill, with “What they hide” kept in your private notes. A family’s page can have a coat of arms: Edit, then Make a coat of arms under Picture and arms. Everything it adds is yours to rename or change, and the note that appears has an Undo.',
  armsRules:
    'Flat colour or hatched ink is how every coat of arms in this world is drawn, for you and your readers. Hatching is the old engravers’ way of showing colours without colour (upright lines for red, level for blue, dots for gold, bare paper for silver). Classic rules gives advice when a design breaks what heralds have always held to, above all “never a colour on a colour or a metal on a metal”, each with a button that mends it; nothing is ever forbidden. Anything goes turns the advice off and adds orange, brown, sky blue, pink and more.',
  menuButtons:
    'Two ways to keep a menu. “Put it on the page” writes it under a “Menu” heading on the tavern’s page (in place of the menu there before; the old text stays in the page’s History), where readers see it once the page is Public. Its last lines, for you alone, link the old dishes to their real recipes at Medieval Cookery. “Make it a shop” makes each line an item with its price, kept on the tavern’s page and Public or Private like the tavern itself. A new menu takes the last one’s items away (they wait in Recently deleted). Both have Undo. For a new tavern, roll one under “Roll something new”: it opens with a menu of its own.',
  beastKind:
    'Adds “Beast” to this world as its own kind of page, for creatures told the way the old bestiaries told them. You get a sheet (Kind, Found in, Stands for, Weakness, Good for), a template whose headings ask the bestiary’s questions, with “The truth of it” kept in your private notes, and four tables to roll a strange habit, a meaning, a use and a weakness on. Keep a beast from Beast lore and it fills the same sheet. Everything it adds is yours to rename or change, and the note that appears has an Undo.',
  dress:
    'A detail called Dress (Clothing and Attire work too) links to what was really worn when its words name a period or a people. That can be a decade (“1480s”), a century (“15th century”), a named age (“Tudor”, “Regency”, “Viking Age”) or a people (“Byzantine”, “Ottoman”, “Hanfu”). From 1400 on the link opens that decade on the Fashion History Timeline; earlier ages and dress beyond Europe open on Wikipedia. Add other words freely (“1480s, Burgundian court, worn and patched”). Put Dress on a culture, a faction or a place once, and every person tied to it shows it too: a person takes it from the first of their link details that has one (a “Culture” or “House” detail set up as a link, in World settings › Sheets and pages), else from the nearest place they are in; their own Dress always wins. A Dress detail is public with its page unless you lock it.',
  realObject:
    'A real thing to stand for one in your world: a sword, a cup, a key, a crown, a skull. Take one from the shelf (about a hundred picked by hand) or search The Met’s collection or the Smithsonian’s 3D models. Both museums give these pictures to everyone (public domain, CC0), so the picture is copied into this world’s files, 1280 pixels at most, and is yours to use like one you uploaded: it is public when its page is. The page gets a detail called Source saying what the object is and whose, with a link back to the museum (“See it at the Met”, or “Open in 3D” for a Smithsonian model you can turn around in a new tab); keep it if you share the world, as a courtesy. The small pictures load straight from the museums, and a search sends the words you type to the museum you picked; nothing about you or your world is sent. Public domain covers copyright only: a likeness of a famous person or a branded thing can carry other rights, so the shelf keeps to old things. The Smithsonian’s models are mostly bones, shells and fossils; The Met has the swords and crowns. The Warded Atlas isn’t connected to either museum.',
  lookupReferences:
    'Look it up has two halves. “Worldbuilding references” searches Wikipedia inside the app (you can keep an article as a page, with the line saying where it came from), has Beast lore built in (128 creatures as the old bestiaries told them, in the app’s own words, yours to keep and change), finds real objects in two museums whose pictures are free to use (“Real objects”), searches the Fashion History Timeline (what people wore, decade by decade from 1400) and shows what it has as links with a small picture, and lists sites about the real past that are worth borrowing from, each opening in a new tab with your search already made: the Medieval Bestiary (what people believed about animals), the Fashion History Timeline, the SCA College of Arms (how coats of arms work), Smithsonian 3D (the Smithsonian’s own site for turning its models around) and Medieval Cookery (what was cooked and eaten). Apart from the museums’ pictures, their words and pictures aren’t free to copy, so the app keeps none of them. “Rules for a game” searches the open rules and fan wikis of tabletop games, if you want a creature or a spell to start from.',
  continuityFix:
    'Claude reads every contradiction still listed, with what you wrote under each (your word decides what is true), and proposes exact changes to pages: a sentence swapped for new wording, a detail, or alive or dead. Each change shows the words it replaces (“Just the change”) or the whole text before and after (“Whole text”), with the new words in a box you can edit, and says whether that part is Public or Private. Nothing is saved until you press “Use this”; Skip leaves the page alone. A used change keeps the old version in the page’s history and has an Undo, and once every change for a contradiction is used or skipped, it is marked done. A change that would touch where a Private passage starts or ends, or make anything Private public, is refused. Uses your Anthropic API key, or “Open in Claude” for free and paste the reply back.',
  playersSee:
    'What decides what readers of your wiki see of this map: the fog. Switch it on, then uncover or cover a circle, a box, a shape or a room, with Undo and Redo, Uncover all, Cover all and Remove fog; the fog tools work on the map while the panel is open. Readers get only the picture with the fog painted on.',
  mapView:
    'Click a pin, region or line to see what is there. “Enter” opens a more detailed map, such as a town inside a region. Use the toolbar to add pins, regions and lines (roads, rivers, borders). Clicking one shows its page first (Open page); “Edit pin” changes its name, colour, page, layer or note. The row above the map shows and hides the map’s layers. What readers see has the fog.',
  fog: 'Hide parts of the map from the people you share it with, and uncover them when you are ready. Uncover a circle (its outline follows the pointer at the size you set; drag to uncover a trail), a box or any shape; switch to Cover to hide a part again. Undo takes back the last one you made (a whole room or trail at once) and Redo puts it back. Readers get a copy of the picture with the fog painted on, so covered areas and the pins in them can’t be peeked at. A region you drew (a room, a district) has its own Uncover and Cover again when you click it, so you draw the outline once and open it with one press. After drawing a fog shape, “Keep as a region” in the note at the bottom turns the same outline into a region you can name.',
  features:
    'Every big tool of the app in one list: what each is for, where its choice is kept (this world, this device or your account) and the way to set it up. Game tools and AI tools have an On/Off switch: off, they leave the menus for you and for anyone you share the world with, and nothing in them is deleted. The others are set up where they live, a tap away.',
  playersAsk:
    'People who joined this world can ask the Archivist about it from their Common Room. The server reads the world as that person sees it, exactly what their own app gets, so an answer only ever comes from Public pages and what you showed them: never anything Private. Claude answers on the Anthropic key saved to your account, so you pay: set the most it may spend a month and how many questions each person gets a day. Turn it off, or switch AI tools off, and the box goes.',
  drawOnPicture:
    'Use the map builder on a picture you uploaded: your picture stays underneath, untouched, and you add pieces, labels, roads and walls on top. Anything you tick Private is left off the copy readers get. Pick the kind of map so you get the right pieces: a world map for kingdoms, a town for streets and houses, a battle map for buildings and rooms. Land and ground brushes aren’t offered, since your picture is the land. To go back to the picture alone, use “Take the drawing off” in Map settings.',
  mapHexes:
    'Numbered hexes over the map. Set how many go across, flat or pointy tops, and nudge them until they sit on the hexes of your picture (the numbers come from where they sit). Anyone you share the map with sees the lines and the numbers, never your notes or the ground you set. Then use Hexes on the map.',
  hexcrawl:
    'Tap a hex to see its number. Set its ground (yours only), uncover or cover it, tick Explored, and add a key note (a Private pin on the hex, on the layer “Hex key”). Hexcrawl settings: a tap that uncovers, and the ground’s colours on your map.',
  dateAndTime:
    'The world’s calendar in one place, opened by pressing the date in the top bar (or History › Calendar). Move the date on a day, a week or a month (the new day’s weather and pages due on that day come with it, with one Undo), reroll today’s weather or write your own, and see what’s ahead. This month’s grid lists dated events; private ones stay yours. “Edit calendar” sets up the calendar itself: months, weekdays, holidays, seasons, climate and moons.',
  lifeStatus: 'Mark a character alive, dead, missing or captured. It shows in lists and on map pins. Readers only see it if you tick “Public”.',
  starterTemplates: 'Two ready-made starting points (a person and a town), each with the questions worth answering as headings. The secret one (“Their secret”) sits in Private notes, so nobody else reads what you write there. Add them, change them, or make your own with “Save as template” in any page’s editor (Edit).',
  people: 'The people of this world, one page each. Factions have a tab of their own. (Player characters, if you ever make one, get a switch at the top.)',
  viewingAs:
    'Switch to A reader to preview exactly what readers of your world will see once you share it. Anything marked 🔒 Private, private notes and private passages disappear.',
  sidebarNew: 'Make something new from any screen: a page of any kind (it starts Private, so nobody else reads it until you make it Public), or go to where maps and stories are made. “More kinds of page…” at its foot adds a ready-made Beast or Family kind, or goes to where you make your own.',
  areas:
    'The world is split into areas. On a computer they run down the side with each area’s tabs listed under it (the little arrow folds an area’s tabs away); on a phone the areas are along the bottom. Desk is what needs you now. Atlas is the world itself (maps, places, people). History is how the world got here: the timeline, the calendar and relationships. Stories is what is written about it (the story writer); on a phone it shares one place with History. Toolbox has every tool (on a phone it is More), and the ones you star are listed under the areas as Starred tools. On a computer the Toolbox and World settings stay at the foot of the side, always in view; when the window is too short for every tab, the areas you are not in fold to one line each (the arrow opens one). Each area remembers where you were.',
  quickAdd: 'Make a new page of any kind. It starts Private, so nobody else reads it until you make it Public. You can also press Ctrl+K and type “new place”.',
  visibility:
    '🔒 Private means just you. 👁 Public means anyone you share the world with can read it: readers of your wiki link, or of the world saved as one web page. Click to switch. Pins and maps work the same way. A file goes wherever what uses it goes (Files says which).',
  secrets: 'Hide part of a page with the “Private passage” button: it is yours alone, even on a Public page, and is left out of your wiki and the Public copy of the world.',
  fields:
    'Free-form details like population, ruler or founding date. Add whatever your world needs. Click the eye to make a detail 🔒 Private: nobody else gets it, even on a Public page. Any kind of page can also have a sheet (World settings › Sheets and pages): the same details on every faction, say, which come first here, ready to fill in, and can be a link to a page, a date, a pick-list or a tick box.',
  pageVisibility:
    'Says who can read this page now: Private (just you) or Public (readers of your wiki, and the Public copy of the world). Click it to change that. Before a page goes Public you see what readers will get and what stays yours (Private notes, Private passages and details), and a note at the bottom offers Undo afterwards.',
  seenMarks: 'In your lists, an open eye marks what is Public and a lock what is Private. The filter and tag you pick stay in the web address, so Back from a page returns to the same list.',
  duplicate: 'Make a new page that starts as a copy of this one, with “(copy)” after the name. It starts Private.',
  gmTags: 'Private tags, like “unfinished” or “check the dates”. Readers get the ordinary tags of a Public page, never these.',
  pinDates:
    'Readers of your wiki, and of the Public copy of the world, only ever get what has happened by today in the world (the date on your calendar). A pin that appears later isn’t on their map yet; a move, a new shape or a last day still to come reaches them when its day comes. Move today forward and it follows. A world with no date set for today has no “later”: readers then get every date. Tick “Private” beside a date or a move to keep it to yourself whenever it is: with a Private first day the thing looks as if it was always there, with a Private last day as if it still is, and a Private move never happened for them.',
  pickPages:
    'The pages you ticked, changed together. Make them Public or Private (before they go Public you see what readers will get of each, as on a page). Tags adds a tag to all of them or takes one off. Move puts them under another page (a place holds anything; other pages hold their own kind) or back at the top of the list. “Copy to another world…” copies them into another of your worlds. “Save as a file to share” downloads them as a small file of plain-text pages for another writer (they bring it in with World settings › Data and backups › Import pages › Obsidian or Markdown); Private pages, notes and passages are in it. Delete sends them to Recently deleted. Everything here has an Undo in the note at the bottom. Ticks only ever count for rows you can see: filter the table and the hidden rows are let go.',
  copyPages:
    'Copies pages into another of your worlds: a pantheon, a town and everything in it. Everything written on a page comes along (text, Private notes, details, tags, its picture), and so does whatever ties the copied pages to each other: one inside another, a relationship, a link in a detail. A tie to a page you didn’t copy is left behind (a link stays as its words), and so are map pins and its place on the first world’s timeline. Copies start Private. A page the other world already has by that name is left out, and you’re told which. A kind of page the other world doesn’t have is made there. Nothing changes in this world, and Undo takes the copies out again.',
  templates:
    'A template is a starting point for new pages, like a “Town” with the headings and details you always fill in. Templates are always Private and never appear in lists. Make one with “Save as template” in any page’s editor (Edit).',
  gmNotes:
    'Notes for you alone. They are never part of a Public page, not in the wiki link nor in the one web page.',
  formattedEditor:
    'Formatted: write the text as it will look. The buttons make headings, bold, italic, lists, quotes, web links, tables and a line across the page, and add page links and pictures; Ctrl+B, Ctrl+I, Ctrl+K and Ctrl+Z work too (⌘ on a Mac). A private passage is a marked box you type in; “Make public” on the box takes the box away and keeps the words, for readers to read for good. Text pasted from a web page or Word keeps its headings, bold and lists and drops the rest. Markdown: the plain text box, for anyone who prefers it; both edit the same text, so switching loses nothing, and your choice is remembered on this device. A dashed box marked “Kept as typed” is Markdown the formatted view can’t show, kept exactly as it is. As readers see it: the text as readers of your wiki will get it, without the private passages. The same editor writes page descriptions, notes on map pins and story chapters.',
  aliases:
    'Other names this page goes by, like “the Harbourmaster” for Corvin Vane. A [[link]] to any of them finds this page. Nicknames are for you: readers don’t see them. Renaming a page updates every link to it. For a Private page, Public text keeps the old name (so the new one stays secret), and the old name is added here.',
  partOf:
    'A page can be part of another page of its own kind: a smaller faction under a bigger one, a chapter of lore under its subject, an item under a set. Pick it in Edit, under “Part of” (places use “Inside” the same way). It then sits where that page is, its trail at the top shows the way up, and its list shows it folded under it. A page can’t go under one of its own pages. Delete a page, or change its kind, and the pages under it move up a level (Undo puts them back). Readers see the nesting only between Public pages.',
  pagePrompts:
    'Questions to get a new page going, different for people, places, factions, items and the rest. Answer one and it goes into the description under the question as a heading. Questions that ask for a secret (marked with a lock) go into Private notes instead, so readers never see the answer. Change or delete anything afterwards.',
  detailKinds:
    'Give every page of a kind the same details, so every faction has a Seat, a Ruler, a Founded and a Standing. Each detail can be a word or two, a number, a link to a page (find it by typing; it follows the page if you rename it), a date (written your way, or picked on your calendar so it sorts exactly), a pick from a short list you write (shown as a coloured chip), a yes-or-no tick box, or a heading to sort the rest under. Pages keep any other details you type, and nothing has to be set up. The same details become the columns when you look at that kind of page as a table. A link to a Private page is left out for readers, name and all, until that page is Public.',
  existingImage:
    'A page’s picture can be uploaded, or picked from the pictures already in this world (anything uploaded on another page, or in Toolbox › Files) with “Use an existing image”. The picture isn’t copied, so one portrait can be on several pages. Readers see it once the page is Public, just like an uploaded one.',
  pictures:
    'Type @ or [[ and the start of a page’s name to link to it: pick it from the list (arrow keys and Enter work too). Put pictures in the text: paste one, drop one in, or use 🖼️ Picture. Readers see a picture once the text around it is Public (not inside a private passage).',
  inlineRolls:
    'Write roll:1d8+3 anywhere in a page’s text and it shows as a small dice button: press it to roll, and the result appears beside it. {{Blackwood encounters}} rolls on your table of that name. Readers get the buttons too, but only in text they can read.',
  pageDrafts:
    'Nothing you type here is lost. Save writes it; if you leave another way (a link, Back, another screen) your changes are saved for you, with Undo in the note at the bottom. Closing the tab asks first, and what you typed is also kept on this device. A new page is only added to the world once you write something and save or leave; Cancel, or leaving it untouched, leaves nothing behind. Saving only writes what you changed, so edits made meanwhile on another of your devices are kept.',
  relations:
    'How this page connects to others: family, friends, enemies, who serves whom. In the Relationship box, type any words you like (“sworn to”, “owes a life debt to”) and pick from the suggestions that pop up, or press the arrow for the common ones. Readers only see a link (and its note) when you tick “Public”. Every link shows up on both pages.',
  relationWeb:
    'Everyone and how they’re connected, drawn as a web. It opens on the best-connected person and everyone within two links of them. Click someone to move to them (Back goes back), pick Everyone to see the whole web, or switch to the family tree. In a big world it shows just people, factions and gods; switch to every kind of page to see places and items too. Add links from any page’s Relationships box; removing one offers Undo. On a phone, swiping up or down over the web scrolls the page; drag sideways or use + and − to move around it.',
  liveMap:
    '“Show this map (live)” puts this map up on the table screen as a reader would see it: the fog stays on, and private pins, pieces and labels are left out. While it is up it stays live: clear or put back fog and the table screen follows within a second or two. “Stop showing” at the top takes it down, and Undo puts it back. To show maps to players’ own phones, start a campaign and invite them.',
  pinNames:
    'Names shows each pin’s name beside it (regions and drawn places get theirs once you zoom in). Each map remembers the setting and where you were looking on this device. Readers only get names for the pins that are Public. On a phone, All tools holds the rest of the toolbar.',
  pinLayers:
    'Layers sort what is on a map. Put each pin, region and line on a layer by name, like “Roads”, “Realms”, “Trade” or “Ruins” (type your own in its Layer box, or pick one you used before, on this map or another map of the world). The row above the map has a chip for each layer: a lit chip is showing, tap it to hide that layer and again to bring it back; “All” shows everything. Your choice stays in the address, so Back keeps it. The Layers button at the top lets you rename layers, put them in order, add one before anything is on it, remove one (its things stay on the map) and tick “Starts hidden” for a layer you only want now and then. Readers see the layers of the Public things, and can hide them on their own screen; a layer whose things are all Private (it has a lock here) never reaches them, not even its name.',
  mapTime:
    'A map through time. Anything on a map (a pin, a region, a road, a river, a realm) can say when it appears and when it is gone, and where it stood or how it was shaped at other dates. Pick it, choose Edit, and open “Through time”: fill in “On the map from” and “Until” with a year (and a month and day if it matters; leave them empty for “always”). For a town that moved or a border that shifted, give the date under “It moves from” or “Its shape changes from” and press Add: the map jumps to that date, and dragging the pin or pressing Reshape now changes it from then on, while earlier dates keep the old spot or shape. The bar under the map picks the date: drag it, step to the next change with the arrows, press Play to watch the map change, or pick from “Jump to”, which lists every change on this map and the events of your timeline. If the land itself changed, “Earlier pictures” in Map settings gives the map another picture up to a date. The gold marks on the bar are changes, the grey ones timeline events. “Today” goes back to the map as it is now (the date in your calendar; with no calendar, the latest). The Time button at the top shows and hides the bar. Readers get the dates only of Public things, and of those only what has happened by today in your world.',
  overview:
    'Your Desk: how your world stands (how many pages of each kind), a question to write to, and what changed lately. “New page” makes a page of any kind.',
  more:
    'The Toolbox: every tool in the app in one place (on a phone it is More, with World settings, Viewing as and Tips along its top). Your starred tools come first. The Worldbuilding kit comes next, one card for the making tools: Generators, Look it up and the Archivist, and what is inside them, with a page’s Dress and coat of arms and the ready-made Beast and Family kinds. Then every screen that has tools inside it gets a card (a map, a page, World settings, the lists and the rest): Open goes to the screen, and its tools are the small links under it (on a computer, point at one to see exactly where it is). Last come the screens with nothing inside them, on their own. “Find a tool” narrows the cards and links as you type. Star the ones you use most and they stay in the sidebar. “New” marks a tool that came in an update after this device first opened the Toolbox, for its first two weeks here. Search (Ctrl+K) finds every tool here by name too.',
  stories:
    'The books written in this world. A story is a set of chapters, written here beside the world it is about: name a place or a person and it links to their page. A story starts private. “New story” makes one with an empty first chapter. Stories are pages underneath, so they sync, keep earlier versions and wait in Recently deleted like any page, but they stay out of the world’s own lists and links.',
  generators:
    'Your own random tables come first: pick one and roll. Below, a dungeon or a village, then taverns, shops and people without any AI (a tavern opens with today’s menu), a new menu for a tavern you already have, names and treasure; the row under the title jumps to each. Save the ones you like; they start Private.',
  randomTables:
    'Your own tables to roll on: one entry per line. “3x Goblins” makes an entry three times as likely, {2d6} rolls dice inside an entry, and {Weather} rolls on your table called Weather. Every roll you make stays in the list while you’re here, with Copy and Save as page (Private until you make it Public). Each roll shows the number it came to, and “Again” rolls one part of it (the dice, or another table) without changing the rest.',
  siteGenerators:
    'Makes a whole place in one go. A dungeon: rooms dug out of rock and joined by passages with doors, numbered on the map, with a page for each room saying what is there (creatures, treasure, the ways on), a trap and a hidden room behind a secret door that only you see on the map until you make it public. A village: a road and lanes, a market square with a well, houses, fields, and pages for its tavern, temple, shop and the elder’s house with the people in them. The map is drawn, so open it in the map builder to change anything; everything starts Private, and Undo in the note takes it all back.',
  treasure:
    'Roll a pile of treasure, from pocket change to a dragon’s hoard: coins, gems, art and odd things, sometimes something magical. Gem and art values are in gold pieces. Copy it, or keep it on a page.',
  flavour:
    'Claude dresses up what you rolled so it fits your world: a short description, rumours tied to people and places you already have, and one secret (kept Private when you save).',
  assets:
    'Every file in this world: map images, portraits and pictures. Each one says whether readers get it, and why. Readers get a file when something Public uses it: the world’s cover, the picture on a Public page, a Public map, a picture in Public text (not in a private passage). Make that private and the file goes with it. A file nothing like that uses goes out only if you mark it Public. The full picture of a fogged map, and your copy of a map with secrets on it, never go out. A PDF has Open, which reads it in your browser’s own PDF reader in a new tab, with search and zoom; a PDF stays Private unless you mark it.',
  mapPacks:
    'Your own map pieces: pictures you made or bought (PNG, WebP or JPG; see-through backgrounds work best). Drop in files, a folder or a ZIP. Each folder becomes a group; tree-1, tree-2, tree-3 become versions of one piece “Tree”; “2x3” in a name makes it 2 squares wide and 3 tall. Check what each piece is for and its size, then save. Pictures are kept at most 1024 px across and stored once in your account, however many worlds use them. Switch a pack on for a world in World settings › Advanced › Map pieces. Readers never get the pieces, only the finished map picture.',
  archivist:
    'Claude, reading your own world. Ask it anything (“who would want the queen dead?”) and it looks up the pages it needs, then answers with links, saying when something is private. Or have it check your pages for contradictions. Uses your Anthropic API key, or “Open in Claude” or “Open in ChatGPT” for free with your own account there.',
  worldToday:
    'Today’s date in your world. However the date moves (these buttons, Skip ahead, the time of day passing midnight), the same things come with it: the new day’s weather (when “New weather each morning” is on) and pages set to go Public on that day. A note says what came up, with one Undo for all of it. Going back a day brings that day’s weather back. Reroll the weather or “Write my own”; “Day’s own weather” forgets your change.',
  settings:
    'Everything about this world. On a computer the sections are listed down the left and the one you pick opens beside them; on a phone each is a card that opens a short screen, and Back comes back to the cards. Features (the big tools, switched on and off), the world itself (name, description, cover), the calendar (on Calendar), sheets and pages (what a sheet holds, your own kinds of page, templates), readers and sharing (sync, the wiki link), your account, this device (look, help tips, AI keys), data and backups (backups, the world as one web page, importing, recently deleted), advanced (your own map pieces) and about. “Find a setting” finds any of them by name.',
  gameSystem:
    'Which game this world is for, if any. A world with no game uses none, and Look it up opens on its worldbuilding references. Start a campaign and each campaign has its own game; this one is used where no campaign says.',
  worldLook:
    'Give this world its own cover picture and colour. They show on the Desk and on the world’s book in Your worlds. Readers of your wiki see them too.',
  sheetSetup:
    'The details every page of a kind has (people, places, factions, your own kinds…), in order and under headings. Each detail is a word or two, a paragraph, a number, a link to a page, a date, a pick from a short list (write the choices with commas between), a yes-or-no tick box, now and most (13 / 20), or tick boxes to count; “A heading” puts the details after it under that name. The details are also the columns when you look at that kind as a table. Pages keep their details as they are: the sheet finds them by name. A detail with the lock is Private: readers never learn its name. Readers see a page’s details under the same headings as you do, but a heading and the names under it only once a Public page has one of those details, and never one with a lock or a pick-list’s choices. Click the lock on a heading to keep the heading itself to yourself.',
  discord:
    'Once a campaign is played in this world, post its recaps and session dates to your group’s Discord channel. In Discord: Server settings, Integrations, Webhooks, New webhook, then copy its link here. The link is kept on this device only.',
  keysInAccount:
    'Keeps your AssemblyAI and Anthropic keys in your Warded Atlas account, so any device you sign in on gets them without pasting, and signing out takes them off that device again. No other user can read them, and they never go into worlds, backups or share links. They are stored as plain text in the app’s database, which only the person who runs the app looks after, so set a monthly spending limit in the Anthropic Console. On a shared computer, keys someone else typed in stay theirs: they never go into your account, and come back when you sign out. Untick to take them out of your account.',
  readAloud:
    'Reads recaps and read-aloud text with your device’s own voices, once a campaign is played in this world: free, private, and private passages are never read. Pick a voice and speed here.',
  oneFile:
    'Saves the world as one web page (a single .html file) that opens in any browser with no account and no internet. It has every page with its links, the lists, the timeline (as a line and as a list), the maps with their pins, your stories and a search box. The public copy leaves out everything the wiki link leaves out: Private pages, notes and passages, and what is under a map’s fog. “Everything” is your own copy with all of it in, each private thing marked, so keep that one to yourself. A map with dated pins has a row to step back through its past, and one with layers has a button for each. The public copy holds nothing dated after today in the world: a pin that isn’t founded yet, or where one will move, stays out. A story is in the public copy once it is Public, with the chapters you marked for readers. To bring a world back into the app, use a backup instead: this file is for reading.',
  importPages:
    'Bring pages in from Obsidian (or any folder of plain-text notes), a Kanka export, a World Anvil export or Foundry VTT. Everything arrives as 🔒 Private, so you can tidy up before making anything Public. From Foundry, pick the world’s folder (in Foundry’s Data folder, under worlds) or a .zip of it, a compendium, or the files “Export Data” saves: journals become pages (secret passages stay private, links between them stay links, dice become roll buttons), scenes become maps with their map notes as pins on those pages, actors become people, and roll tables become random tables. A scene’s picture often lives outside the world’s folder; the import says which pictures it still needs, and you can add them before you import.',
  updateFromNotes:
    'Still writing in Obsidian? Pick the same vault again (the folder, or a .zip of it). A page whose note changed is updated, if you haven’t edited it here since; one you have edited is listed, and is replaced only if you tick it. New notes come in 🔒 Private, and nothing is deleted. A page keeps where it sits, its picture, whether it is Public and your Private notes. Which note each page came from stays with you, never sent to readers. Picking a folder needs a computer; on a phone, pick a .zip.',
  importNotes:
    'Turn your own notes into pages. Add photos or scans of your notebook (one page per photo, flat and in good light), or paste notes you typed, then Claude reads them and sorts out the people, places, factions, items and the rest. It leaves out doodles and jokes, and lists words it couldn’t read and questions about what a note means: answer them and read again if you like. You look over every page first: untick any, fix a name, or add the notes to a page you already have. Every page starts 🔒 Private unless you tick it Public. Secrets always go into Private notes. Free with “Open in Claude” or “Open in ChatGPT” (add the photos in the chat yourself), or one press with your API key, about 5 to 10 US cents a page of notes.',
  importSheet:
    'Bring a character in from another tool. A file: Foundry VTT’s Export Data (any game), a Hero Lab portfolio (.por) or XML statblock, a Fantasy Grounds character export, Shadowdarklings’ JSON, D&D Beyond, Pathbuilder or DiceCloud data, or a fillable PDF sheet. A link: a public D&D Beyond or DiceCloud character, or Pathbuilder’s Export JSON. Anything else: paste the sheet’s text and Claude sorts it. Gear becomes item pages the character carries. Import again to update the same page; your Private notes and secrets stay as they are.',
  exportMarkdown:
    'Download every page as plain-text (Markdown) files in folders, ready to open in Obsidian or any notes app. A table’s lines, an event’s date and who carries an item come too, and come back if you import the files again. Private notes and passages are included, so keep it to yourself.',
  backup:
    'Save the whole world, with its uploaded files, as one .zip file. Keep a backup even if sync is on. Older .json backups still import. Importing (Import backup… on your worlds) always adds a new world and never changes one you have; if the name is taken, the copy is called “Name (2)”.',
  recentlyDeleted:
    'Pages, maps, map pins, files, corkboards and sounds deleted on this device, or on another device that syncs this world. Each asks first, except a map pin, a corkboard and a sound, which go at once. Pages, maps, pins, files, corkboards and sounds leave an Undo note too; after that, Restore here brings anything back as it was: a page with the places inside it and the pages under it, what it carried and its map pins; a map with its pins; a pin on the same spot of its map (restore the map first if that went too). A whole world, or its cloud copy, never comes here: those ask you to type the world’s name, and only a backup brings them back. When two devices change the same corkboard or world setting at once, this device’s version is kept and the other one waits here, marked “changed on another device”. Things other than pages are kept for a month; “Delete forever” or “Delete all for good” frees the space straight away.',
  lookup:
    'Look things up without leaving your world. In a world with no game it opens on Worldbuilding references: Wikipedia, Beast lore, real objects from two museums, and sites about the real past that open in a new tab with your search made. You can still pick a game’s open rules and wikis for a while. Open a result to read it, and keep it as a new page (🔒 Private until you make it Public) or add it to a page you already have; a line at the bottom says where it came from and its licence, so keep it if you share the page.',
  timelineLine:
    'Scroll (or pinch) to zoom from whole ages down to single days, and drag to move along; −, Fit and + do the same, and so do the arrow keys, + and −. Each age is a band, as wide as it is busy, so thirty crowded years get as much room as a quiet thousand; the ruler along the bottom says the real years. An event with a date sits on its day. One with only a written date (“690 AW”, “1224 to 1255 AW”) sits on the first year in it, and one with no date at all gets a hollow dot between its neighbours in the list. Give an event an “Until” date on its page and it becomes a bar. Click an event to see when and where it was, and double-click an empty spot to add one dated there. When there are too many to name, a bare dot shows its name as you point at it (or press it), and “+3” zooms in on the ones hidden behind it. “Show on timeline” on an event’s page (under More) opens the Line on that event.',
  names:
    'Names for people, places, taverns and ships, in eight styles (Common, Elvish, Dwarvish, Orcish, Halfling, Northern, Southern, Infernal). “Like my world’s names” learns from the names already in your world (your people for people, your places for places) and makes up new ones that sound the same. Press More for another batch.',
  kindsOfPage:
    'Everything about what a kind of page is in this world, in one place: your own kinds of page (Ships, Spells…), the sheet each kind has, and templates.',
  unusedFiles:
    'Files no page or map uses (as a picture or in its text). Handy for tidying up: deleted files go to Recently deleted for a month. Each file also says what uses it.',
  worldPacks:
    'Which of your map packs this world can use in the map builder. Switching one off only hides it from the picker: maps that already use its pieces keep them. When you give a piece new pictures, maps keep the old ones until you choose “Use the new pictures” here.',
  hideAi:
    'Some people want no AI at all. Switch AI tools off and this world shows none of them: the Archivist, Claude’s help with imports and “Open in Claude” all go. Generators and tables aren’t AI and stay. Nothing is deleted, and switching it on again brings everything back.',
}

/**
 * The same tips in a player's words, for the screens players share with the GM. A player (or the GM
 * previewing as one) gets these; a topic not listed here reads the same for both.
 */
export const PLAYER_HELP: Partial<Record<HelpTopic, string>> = {
  openQuests: 'The leads still open in this world, whichever campaign they belong to. Open one to see its steps and rewards.',
  allSessions: 'Every session of this campaign your GM has shared, newest first. Open one to read its recap.',
  realObject:
    'Real swords, cups, keys, crowns and skulls from two museums, The Met and the Smithsonian, to help you picture the things of this world. Look along the shelf or search, and open any of them at the museum in a new tab (a Smithsonian model can be turned around). The small pictures load straight from the museums, and a search sends the words you type to the museum you picked; nothing about you is sent. The Warded Atlas isn’t connected to either museum.',
  beastLore:
    'About 130 creatures as the bestiaries of the Middle Ages described them: what each was said to do, what it stood for, and how it is beaten. Search by name or by an idea (“mirror”, “envy”, “poison”), or read through a kind. Each beast links to its page at The Medieval Bestiary for the manuscripts and pictures.',
  more: 'What isn’t on a tab of its own: the relationships between the people you know, and today’s date in the world. What your GM has shown you is in your Journal, under Handouts. Search (Ctrl+K) finds all of it by name too.',
  questList: 'The leads your GM has shared, by where they stand: In play (the party is on it), Hooks (set up, not taken up yet) and Over (done, failed or dropped). Open one for its steps and what it’s worth.',
  questStages: 'Where the lead stands: a hook not taken up yet, in play, or over (done, failed or dropped).',
  suggestEdit:
    'See something wrong on a page, or something your character knows that isn’t there? Suggest an edit (on the page) or a new page (here in the Journal) and send it to your GM. Only your GM sees it. Nothing changes until they take it; you’ll see here whether they did, with any note they wrote.',
  aheadInWorld: 'What’s coming up in the game world in the next ten days: holidays, and dated events you know about.',
  mapTime: 'This map changes with time. Drag the bar under it to pick a date and the map shows what was there then: towns that weren’t built yet are gone, borders sit where they used to. The arrows step to the next change, Play runs through them, and “Jump to” lists them. “Today” goes back to the map as it is now. It only changes your own screen.',
  pinLayers: 'Layers sort what is on this map: roads, realms, places and so on. A lit chip is showing: tap it to hide that layer and again to bring it back; “All” shows everything. It only changes your own screen.',
  areas:
    'Your world has two areas, down the side on a computer and along the bottom on a phone. The Common Room is the table: when you play next, what happened last time, your character, the party, and dice while your GM runs the session. The World is everything your GM has shown you: maps, places, people, the story so far and the timeline.',
  everything: 'Every kind of page you can read in this world, with how many there are.',
  people: 'The people you know about: the characters you’ve met, and the party. The switch at the top goes between NPCs, player characters and factions.',
  places: 'The places you know about, from regions down to single rooms. Shops (and taverns) are a second kind of place: the switch at the top goes between them.',
  lore: 'The history, legends and gods you’ve learned about. The switch at the top goes between lore and the gods.',
  codex: 'Every page of this kind you can read. Your GM adds pages here as you discover things.',
  pageTable:
    'Every page of this kind you can read, as a table: a row for each page and a column for each detail. Click a heading to sort by it, and again to turn the order round. “Columns” chooses what shows, “Group by” gathers the rows, “Filters” puts a box under each heading to keep only the rows that match, and “Download as a spreadsheet” saves what you see. Your choices are remembered on this device.',
  entityPage:
    'A page your GM has shared with you. Links take you to other pages you know about; on a computer, point at one to peek. A passage marked “for you” is just for your character: the others at the table don’t see it.',
  search: 'Finds pages you can read by name, nickname and the words in them, plus maps and sessions. It also takes you places: type “dice”, “notes” or “party”. Press Ctrl+K (⌘K on a Mac) anywhere to open it.',
  maps: 'The maps your GM has shown you. Tap one to open it.',
  mapView:
    'Tap a pin or region to see what is there. “Enter” opens a more detailed map, such as a town inside a region. Parts still hidden by fog are places you haven’t explored yet.',
  timeline: 'What you know of this world’s history and of your own story, as a line you can zoom, a list in order, or a month of the calendar. Filter by place to see one area’s story.',
  timelineLine:
    'Scroll (or pinch) to zoom from whole ages down to single days, and drag to move along. Each age is a band, events are dots, and events that lasted a while are bars. Tap one to see when and where it was. A hollow dot has no date: it sits between its neighbours. The numbers along the foot are sessions, on the day they were played in the world.',
  timelineToScale: 'Off, each part of the timeline is as wide as it is busy. On, each part is as wide as the time it really covers. Your choice is remembered on this device.',
  clocks:
    'A progress clock is a circle cut into slices. Your GM fills a slice when something moves closer: a villain’s plan, a rival, a danger. When it’s full, it happens. You only see the clocks your GM has let you know about.',
  handouts: 'Everything your GM has shown you, newest first. Open a letter or picture again whenever you like.',
  loot: 'What the party has: the shared stash, what each of you carries and the coins in the purse.',
  mapTokens:
    'The tokens on this map: your characters and anyone else your GM shows you, each with the name you know them by. A gold ring goes round whoever’s turn it is. In a fight a word under a foe says how hurt it looks: Unhurt, Hurt, Bloodied (half its hit points or less) or Down; tap it to see it at the bottom too.',
  movingTokens:
    'Your own token has a white outline: drag it to move. As you drag, a line shows your way and a chip says how far you’ve gone (feet and squares), with a warning once you pass your speed (it doesn’t stop you). It looks faint until your GM’s map takes the move, then everyone sees it there. A wall, a closed door or gate, bars, the edge of the covered map or the edge of the map stops it where it got to, and a note says so. If it springs back, a note says why: your GM may be holding tokens still, it may not be your turn in a fight, or a wall or the covered map may be right beside it. Undo asks to put your last move back, the way it came. On your own turn in a fight the chip adds up every move you made that turn. Your GM can lend you another token to move too (a pet or a hireling, say): it says “lent to you” at the bottom. Your own character’s hit points (in a fight, as your GM keeps them, with any temporary ones) and conditions show at the bottom. Your hit points come to every player’s app with the live map, but only yours shows them.',
  mapShapes:
    'Show where your spell lands: pick Circle, Cone, Line or Square, set its size in feet (a circle’s is its radius, so 20 ft is a fireball), and tap the map. A cone or line takes two taps: where it starts, then the way it points. Everyone at the table sees it in your colour, on their phones and the table screen, until you (or your GM) clear it with the × by it.',
  mapDrawing:
    'Draw on the map your GM is showing, for everyone looking at it. Pointer draws a line that fades a few seconds after you finish it; Marker stays until it’s wiped. Free follows your finger, Line goes straight from where you start to where you let go, Arrow adds a head at the end. Everyone sees your lines in your colour (the dot: your character’s token ring). Undo takes off your last marker line, “Wipe mine” all of yours. Two fingers still move and zoom the map. Your GM can wipe every drawing, or switch drawing off for now. Drawings go when your GM stops showing the map.',
  sharedRuler:
    'Press and drag to measure from one spot to another: a chip says how far (feet and squares, or hexes and miles, as the map is measured). While “Everyone sees it” is on (a setting of this phone), everyone looking at the map sees your ruler in your colour with your character’s name; off, only you do. It goes when you let go. You see your GM’s ruler and the other players’ the same way.',
}

/**
 * Where a "?" shows: beside a title (a heading, a panel's or a section's name, a folding summary, a
 * box's label, a bar's bold name), or at the end of a line of explanation. A "?" anywhere else,
 * beside a button, stays out of the way: the title above it already explains that part of the
 * screen. `keep` shows one anyway (the sidebar's "How the menus work"). tests/help-tips.spec.ts
 * opens every screen and fails when a tip can't show anywhere (unless it's listed there as quiet).
 */
const TITLE = 'h1, h2, h3, h4, h5, h6, legend, summary, label, .label, .text-field > span, p, small, strong, [role=heading], .help-keep'
/** A bar or row named by a bold word or two before the "?" ("Combatants ?"), or by a map's name, the title of its bar. */
const NAMED_BY = 'strong, b, [role=heading], .map-title'
const besideTitle = (el: HTMLElement) => {
  for (let x = el.previousElementSibling; x; x = x.previousElementSibling) if (x.matches(NAMED_BY)) return true
  return false
}

/** Words in a tip's short view at most, and a tip short enough to show whole (WORDS-3). */
export const SHORT_WORDS = 40
const WHOLE_WORDS = 50
const words = (s: string) => s.split(/\s+/).filter(Boolean).length

/**
 * A tip's opening, and the rest ('' for a short tip). A sentence ends at . ! ? or … (after any
 * closing quote or bracket) followed by a space and a capital, a number, an opening quote or
 * bracket, or 🔒. The tip shows its first two sentences, and “More” opens the rest (the owner's 19a,
 * December 2026), so the opening is really short: a tip of 50 words or fewer shows whole, and the
 * second sentence is left for More when the two together would pass 40 words (WORDS-3). Nothing in
 * a tip is rewritten for it.
 */
export function tipParts(text: string): [string, string] {
  if (words(text) <= WHOLE_WORDS) return [text, '']
  let n = 0
  let cut = 0
  for (const m of text.matchAll(/[.!?…][”’"')\]]*\s+(?=[A-Z0-9“‘"'(🔒])/gu)) {
    const at = m.index + m[0].length
    if (n && words(text.slice(0, at)) > SHORT_WORDS) break
    cut = at
    if (++n === 2) break
  }
  return cut ? [text.slice(0, cut).trimEnd(), text.slice(cut)] : [text, '']
}

export function Help({ topic, text, keep }: { topic?: HelpTopic; text?: string; keep?: boolean }) {
  const on = useHelpTips()
  const [byTitle, setByTitle] = useState<boolean>()
  const { isGM } = useViewMode()
  // A worldbuilding world (the Sidebar's useBuilding keeps the list) reads in its own words.
  const { worldId: inWorld = '' } = useParams()
  const [open, setOpenState] = useState(false)
  const [pinned, setPinned] = useState(false)
  // “More” pressed: the whole tip, in a wider box, until it closes (kept in a ref too, for measuring).
  const [whole, setWholeState] = useState(false)
  const wide = useRef(false)
  const setWhole = (v: boolean) => {
    wide.current = v
    setWholeState(v)
  }
  const [place, setPlace] = useState<{ left: number; width: number; top?: number; bottom?: number; maxHeight: number }>()
  const ref = useRef<HTMLSpanElement>(null)
  const bubble = useRef<HTMLSpanElement>(null)
  const id = useId()
  const closing = useRef<ReturnType<typeof setTimeout>>(undefined)
  // The bubble is placed in fixed position, kept inside the window on narrow phones.
  const measure = () => {
    if (!ref.current) return
    const r = ref.current.getBoundingClientRect()
    // One width for the short view and the whole tip, so “More” only ever adds lines (WORDS-3).
    const width = Math.min(440, window.innerWidth - 24)
    const left = Math.max(8, Math.min(r.left + r.width / 2 - width / 2, window.innerWidth - width - 12))
    // Below the "?" when there's room, otherwise above it (the sidebar's "Viewing as" sits at the bottom).
    // A long tip that would run off the bottom (a phone, half way down a page) goes above when there is
    // more room there, and scrolls inside whichever room it gets, so its end can always be read.
    const roomBelow = window.innerHeight - r.bottom - 14
    const roomAbove = r.top - 14
    const tall = bubble.current?.scrollHeight ?? 0
    const below = (roomBelow > 166 || r.top < 180) && !(tall > roomBelow && roomAbove > roomBelow)
    setPlace(below ? { left, width, top: r.bottom + 6, maxHeight: Math.max(120, roomBelow) } : { left, width, bottom: window.innerHeight - r.top + 6, maxHeight: Math.max(120, roomAbove) })
  }
  const shut = () => {
    setOpenState(false)
    setWhole(false)
  }
  const setOpen = (v: boolean) => {
    clearTimeout(closing.current)
    if (!v) return shut()
    measure()
    setOpenState(true)
  }
  // A short delay on closing lets the mouse cross the gap into the bubble.
  const closeSoon = () => {
    clearTimeout(closing.current)
    closing.current = setTimeout(shut, 200)
  }
  // Once the bubble is there its height is known: placed again, in case it is too long for where it went
  // (and again when “More” makes it wider and longer).
  useLayoutEffect(() => {
    if (open) measure()
  }, [open, whole])
  useEffect(() => {
    if (!open) return
    window.addEventListener('scroll', measure, true)
    window.addEventListener('resize', measure)
    return () => {
      window.removeEventListener('scroll', measure, true)
      window.removeEventListener('resize', measure)
    }
  }, [open])
  useEffect(() => {
    if (!pinned) return
    const close = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) {
        setPinned(false)
        setOpen(false)
      }
    }
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // Focus inside the tip goes back to its “?”, so the keyboard keeps its place.
      const inside = !!ref.current?.contains(document.activeElement)
      setPinned(false)
      setOpen(false)
      if (inside) ref.current?.querySelector<HTMLElement>('.help-button')?.focus()
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [pinned])
  useLayoutEffect(() => {
    if (ref.current) setByTitle(Boolean(keep || ref.current.closest(TITLE) || besideTitle(ref.current)))
  }, [keep, on])
  if (!on) return null
  if (byTitle === false) return <span ref={ref} className="help" data-topic={topic} hidden />
  const building = isGM && !!inWorld && buildingWorlds.has(resolveWorld(inWorld))
  // Written as a computer names things (“Toolbox › Files”); a phone calls the Toolbox More.
  const body = forDevice(text ?? (topic ? ((!isGM && PLAYER_HELP[topic]) || (building && BUILDING_HELP[topic]) || HELP[topic]) : ''))
  const [first, rest] = tipParts(body)
  return (
    <span
      ref={ref}
      className="help"
      data-topic={topic}
      // (pinned open: a full-screen layer leaves Escape to it, LiveMapLayer in src/showing.tsx)
      data-pinned={pinned || undefined}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => !pinned && closeSoon()}
      // From the keyboard the “?” is one stop: focus alone doesn't open it (POLISH-2), Enter or Space
      // does (the click below), and then Tab reaches More and Hide all tips inside it. It closes on
      // Escape, or once focus leaves the tip altogether.
      onBlur={(e) => {
        const to = e.relatedTarget as Node | null
        if (e.currentTarget.contains(to)) return
        if (!pinned) closeSoon()
        else if (to) {
          setPinned(false)
          setOpen(false)
        }
      }}
    >
      <button
        type="button"
        className="help-button"
        aria-label="What’s this?"
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setPinned(!pinned)
          setOpen(!pinned)
        }}
      >
        ?
      </button>
      {open && (
        <span ref={bubble} role="tooltip" id={id} className={`help-bubble ${whole ? 'whole' : ''}`} style={place}>
          {whole ? body : first}
          {/* More and Hide all tips share one line, so the short view is never the taller (WORDS-3). */}
          <span className="help-actions">
          {rest && !whole && (
            <button
              type="button"
              className="link help-more"
              aria-label="More of this tip"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.preventDefault()
                e.stopPropagation()
                // Kept open (pinned) while it is read, as a click on the “?” would.
                setPinned(true)
                setOpen(true)
                setWhole(true)
                // More goes once pressed: the focus goes back to the “?”, the next Tab is Hide all tips.
                if (e.currentTarget === document.activeElement) requestAnimationFrame(() => ref.current?.querySelector<HTMLElement>('.help-button')?.focus())
              }}
            >
              More
            </button>
          )}
          <button
            type="button"
            className="link help-off"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.preventDefault()
              e.stopPropagation()
              setHelpTips(false)
              // Said where they come back, with Undo (WORDS-9).
              toast(forDevice('Tips are hidden. The Tips switch in the top bar turns them on again.'), () => setHelpTips(true))
            }}
          >
            Hide all tips
          </button>
          </span>
        </span>
      )}
    </span>
  )
}

/** The Tips switch in the top bar: turns the "?" tips on and off everywhere, on this device. */
export function TipsSwitch() {
  const on = useHelpTips()
  return (
    <button
      type="button"
      className="ghost small tips-switch"
      role="switch"
      aria-checked={on}
      title={on ? 'Hide the ? tips' : 'Show the ? tips beside titles'}
      onClick={() => setHelpTips(!on)}
    >
      Tips <span className="tips-knob" aria-hidden="true" />
    </button>
  )
}

/** The switch for help tips (World settings and the home page). */
export function HelpTipsToggle() {
  const on = useHelpTips()
  return (
    <label className="row help-toggle">
      <input type="checkbox" checked={on} onChange={(e) => setHelpTips(e.target.checked)} />
      Show help tips (the little ? buttons)
    </label>
  )
}
