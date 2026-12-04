# 🐉 Tavern Retro

A fantasy role-playing retrospective for agile teams. One shared screen, a Dungeon Master (the facilitator) and a party of heroes (the team) who look back on their sprint as an adventure.

**Live:** https://machaelb.github.io/tavern-retro/

## How a session runs

| # | Phase | What happens |
|---|-------|--------------|
| 1 | Welcome | The quest (sprint goal) and, if there was a previous retro, its actions as quests to tick off. Every completed quest earns party XP. |
| 2 | Heroes | Everyone creates a hero: race, class, level on their own scale, weapon, armour and a spell. Stuck? Roll the die. |
| 3 | The journey | Every sprint ticket is a stretch of road. The team picks the terrain and the map draws itself. |
| 4 | Monsters, traps & treasures | Stop, start and continue, max 3 per category per hero. |
| 5 | The tavern | The die picks who tells their tale. Then vote and capture actions with an owner. |
| 6 | Closing | Fist of five, copy the report as Markdown, export the campaign for next time. |

Terrains: 🛤️ plain road (easy) · ⛰️ mountain (clear path, hard going) · 🌉 lake (had to build a bridge) · 🌲 forest (lost our way) · 🪧 side quest (not part of the sprint goal) · 🏘️ village (a place to rest).

Keyboard: `←` `→` change phase · `T` start/stop timer · `P` beamer mode.

## Players on their own phone

On the Heroes and Monsters screens there's a QR code. Players scan it (or open `hero.html?c=<campaign>`), create their hero and write down their monsters, traps and treasures. **Copy link for the Dungeon Master** puts everything in one link, which they paste in the team chat. The Dungeon Master either opens that link on the shared screen or pastes all links at once under **Paste links from the chat**.

Nothing is sent to a server: the hero and items live inside the link itself. The player's hero is remembered on their own device, so next retro it's ready.

**Before the retro:** send the player link a day ahead. People fill in their hero and items at their own pace and send back their link.

## Preparing a retro

Easiest: give Claude the team, sprint goal, names, tickets and the actions from the last retro, and ask for a campaign file. Or do it yourself:

1. Copy `campaigns/example.json` to a new file, e.g. `campaigns/team-x-sprint-12.json`.
2. Fill in the title, team, quest and the sprint backlog. Commit and push: the site rebuilds by itself.
3. Open `https://machaelb.github.io/tavern-retro/?c=team-x-sprint-12`.

You can also paste tickets during the session (from Jira or Excel, one per line), so the backlog in the file is optional.

### Campaign file

```jsonc
{
  "title": "Sprint 12: The Tower of Deployment",
  "team": "Team X",
  "period": "Sprint 12",
  "quest": "The sprint goal",
  "language": "nl",                         // "nl" or "en", the default for this campaign
  "heroes": [{ "name": "Anna" }],           // optional; filled heroes carry over between retros
  "previousActions": [                      // optional; last retro's actions, shown as quests
    { "text": "Write the runbook", "owner": "Dewi" }
  ],
  "partyXp": 200,                           // optional; XP carried over from earlier retros
  "backlog": [
    { "key": "PLAT-101", "title": "Terraform module", "terrain": "mountain" }  // terrain optional
  ],
  "timers": { "heroes": 8, "journey": 15, "encounters": 10, "tavern": 20 },   // minutes
  "maxPerCategory": 3
}
```

### After the retro

On the closing screen, **Export campaign** downloads the next campaign file: same team and heroes, empty backlog, and this retro's actions as `previousActions`. Drop it in `campaigns/`, rename it, fill the new backlog, and the story continues.

## Encrypted campaigns

This repo is public, so real campaigns are stored **encrypted** (AES-256-GCM, key derived from a password with PBKDF2, 600,000 rounds). The site asks for the password and decrypts in the browser; GitHub only ever sees unreadable text. The password is kept for the current browser tab only.

```bash
# plaintext lives in private/ (gitignored, never committed)
RETRO_PASSWORD='your long passphrase' node scripts/crypt.mjs encrypt private/team-x.json campaigns/team-x.json
RETRO_PASSWORD='your long passphrase' node scripts/crypt.mjs decrypt campaigns/team-x.json private/team-x.json
```

Every file can have its own password, e.g. one per team. The public campaign list shows encrypted campaigns only by file name, so keep file names neutral (`team-a-s12`, not the client's name). `campaigns/example.json` is a public demo and stays unencrypted.

## Running locally

```bash
npm install
npm run build        # output in dist/
npx serve dist       # or any static file server
```

Session state (heroes, votes, actions) lives in the browser's localStorage per campaign. **Start over** clears it.

## Credits

Format by MachaelB, refined over several team retros. Not affiliated with or endorsed by Wizards of the Coast; Dungeons & Dragons is their trademark.
