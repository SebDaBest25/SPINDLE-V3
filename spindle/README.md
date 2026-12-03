# SPINDLE v2.8

Mod launcher for Hollow Knight: Silksong. Made by Seb.

## Make the download files (Windows, Mac, Linux) – easiest way

1. Make a free account on **github.com**.
2. Click **+** (top right) → **New repository** → name it `spindle` → **Create**.
3. Click **uploading an existing file** and drag in everything from this folder.
   (Including the hidden `.github` folder. On Windows, turn on View → Hidden items first.)
   If the Actions tab shows nothing later: **Add file → Create new file**, name it
   `.github/workflows/build.yml`, paste in the text from that file, and **Commit**.
4. Open the **Actions** tab → **Build SPINDLE** → **Run workflow**.
5. Wait about 10 minutes. Open the finished run and download the files at the bottom:
   - Windows: `SPINDLE-…-win-x64.exe` (installer) and a portable `.exe`
   - Mac: `SPINDLE-…-mac-….dmg`
   - Linux: `SPINDLE-…-linux-….AppImage`

Put those files on your website.

## Or build on your own PC

1. Install **Node.js** from https://nodejs.org (the **LTS** button).
2. Open this folder, click the address bar, type `cmd`, press Enter.
3. Type `npm install`, then `npm run build`.
4. The app is in the `dist` folder.
(A Mac build has to be made on a Mac. GitHub does that for you.)

## What works where

| | Windows | Mac | Linux | Phone / tablet |
|---|---|---|---|---|
| Play modded | ✅ | later | later | – |
| Get mods, virus check, updates | ✅ | ✅ | ✅ | – |
| Modpacks (make, share, ready-made) | ✅ | ✅ | ✅ | – |
| Saves, backups, cloud copy | ✅ | ✅ | ✅ | – |
| Phone play + controller | ✅ | later | later | ✅ (opens from the PC, no download) |

**Phones and tablets** don't download anything. On the PC press **Quick mobile play**,
scan the code, click **Allow** on the PC, then pick **Play on this phone** (the game shows on the phone)
or **Controller only**. Phones can also sign in with the same Xbox or Steam account as the PC.
Use "Add to Home Screen" to keep it like an app. Everything is encrypted, so it's safe on any Wi-Fi.

## Smart tags (new in 2.8)

SPINDLE reads each mod's name, description, Thunderstore categories and its whole info page,
then sorts it into tabs: Visuals, Skins, QoL, Maps & travel, New moves, Bosses, Challenge, Easier,
New content, Audio, Multiplayer, Just for fun (plus Libraries and Dev tools, hidden from All).
Search looks inside the info pages too. Mods whose own page warns about saves get a red **Save risk** tag.

## Modpacks (new in 2.7)

A modpack is its own setup: its own mods and, on Steam, its own saves.

1. Click **Modpacks** on the left.
2. Pick a **Ready-made pack** and click **Get pack**. Or click **New modpack** to make your own.
3. Click **Play** on the pack.

- **Add mods to a pack:** open the pack → **Add mods**. Anything you get goes into that pack.
- **Share a pack:** open it → **Share**. Your friend clicks **Paste a code**, and SPINDLE downloads what they're missing.
- **Game Pass:** Xbox cloud sync makes separate saves unsafe, so SPINDLE backs up your saves before and after every run instead.
- **Deleting a pack** keeps its mods. Its saves go to SPINDLE's trash for 14 days.

## First time on a Mac

Apple shows a warning for apps that aren't from the App Store.
Right-click SPINDLE → **Open** → **Open**. Only needed once.

## First time on Windows

If a blue "Windows protected your PC" box appears: **More info** → **Run anyway**.
