<p align="center"><img src="icons/logo.webp" alt="Greylock Map App" width="260"></p>

# Greylock Map App: Massachusetts hunting map

A personal web app for your phone: property owners, public land, pins shared with your hunting buddies, group chat, tracks, wind, legal light and seasons. Installs to your home screen and keeps working with no signal in areas you save.

## Put it online (one time, about 10 minutes)

The app is a folder of static files. It needs an **HTTPS** address, because phones only allow GPS and offline mode on secure sites.

**GitHub Pages (free, easiest)**
1. Create a free account at github.com, then a new public repository named `greylock`.
2. Choose "uploading an existing file" and drag in everything in this folder (keep the `fonts`, `icons` and `vendor` folders).
3. Go to Settings → Pages, set the source to the `main` branch and `/ (root)`, and save.
4. After a minute or two the app is live at `https://YOUR-USERNAME.github.io/greylock/`.

**Your own server instead:** copy the folder to any web server with HTTPS (nginx, Apache, Hostinger). No server code is needed.

## Install on your phone

- **iPhone:** open the address in Safari, tap Share, then "Add to Home Screen". Always open Greylock from that icon.
- **Android:** open it in Chrome and tap "Install app" (or menu → Add to Home screen).

Allow location when asked. For the heading arrow, turn on Compass in the Layers panel.

## Turn on accounts and group sharing (one time, about 15 minutes)

Accounts let your group share pins and see each other on the map. It runs on Google Firebase's free plan; no credit card needed. Skip this section and Greylock works exactly as before, with everything stored on the phone.

1. Go to **console.firebase.google.com**, sign in with a Google account, and click **Create a project**. Name it `greylock`. You can turn Google Analytics off.
2. In the left menu open **Build → Authentication → Get started**. Under **Sign-in method**, choose **Email/Password**, switch it on, and save.
3. Open **Build → Firestore Database → Create database**. Pick a US location and choose **production mode**.
4. In Firestore, open the **Rules** tab, delete what's there, paste the contents of `firestore.rules` from this folder, and click **Publish**. These rules are what keep your group's pins and locations private.
5. Click the gear icon → **Project settings**. Under **Your apps**, click the web icon `</>`, name it `Greylock`, and register it (skip Firebase Hosting). Copy the `apiKey`, `authDomain`, `projectId` and `appId` values into `firebase-config.js`.
6. Back in **Authentication → Settings → Authorized domains**, add your site's domain (for example `your-username.github.io`).
7. Upload the updated `firebase-config.js`. Open Greylock twice so phones pick up the change.

**Starting your group:** tap the people button on the map, create your account, then **Create** a group. Send the 8-character invite code to your family and hunting buddies. They install Greylock, create their own accounts, and enter the code. Once everyone's in, you can switch on **Lock the group** so the code stops working for anyone new.

**How sharing works**
- **Pins are one shared pool.** Everyone who's in any group sees every shared pin, whichever group they're in. Groups are for location sharing and chat.
- Turn on **Private** on a pin to keep it to yourself. Only the person who made a shared pin, or the Greylock admin, can change or delete it.
- **Game labels:** tag a pin Deer, Turkey, Bear, Pheasant, Grouse, Woodcock, Waterfowl, Rabbit & hare, Squirrel or Coyote & fox (as many as fit). In the Pins list, pick a game to show only those pins, on the list and on the map; the chip at the top of the map turns it off. New pins start with the game you're filtering on.
- **The Greylock admin** is the first group owner to open version 1.6 (open it yourself first after updating). The admin can tidy up anyone's shared pin. To change who it is, delete `config/founder` in Firestore → Data; the next group owner to open the app takes it.
- **New groups** can only be started by someone already in a group (or the admin), so a stranger who finds the site and signs up can't see the shared pins. Newcomers join with an invite code.
- Leaving your last group hides other people's shared pins from you; your own stay visible and editable. Deleting a group never touches the shared pins.
- **Share my location** is off until you turn it on. It switches itself off an hour after legal light ends (or three hours after you start, if you turn it on after dark).
- A home-screen web app can only send your location while it's open on screen. If your phone is locked, the group sees your last spot and how long ago it was. For safety, keep Find My or Google Maps sharing on as a backup.
- Pin photos are shrunk and stored with the pin, because Firebase's file storage now requires a paid plan.
- The free plan allows 50,000 reads and 20,000 writes a day. A group of 5 sharing all day uses well under half.

**Group chat**
- The chat button (speech bubble, under the people button) appears once you're in a group. Each group has its own chat; with more than one group, tabs at the top switch between them, and a number shows unread messages.
- The pin button next to the message box sends **your spot**. Anyone can tap it to see it on the map, get directions, or be guided there. The "This spot" sheet (after tapping the map or searching) also has a **Send to** button for the group.
- Messages written with no signal wait on the phone and send when you're back in range.
- Tap one of your own messages to delete it. The group owner can delete any message. Deleting a group deletes its chat; restoring a group brings back its pins but not its messages.
- **Alerts:** in the Android and iPhone apps, Greylock asks once to show notifications. You get a notification for new messages while the app is recording a track or sharing your location with the screen off (it checks about once a minute). When the app is fully closed, nothing can alert you; a free Firebase project can't send push notifications without a paid plan and server code. In the home-screen web app, the bell at the top of the chat turns on alerts while Greylock is open in the background.
- Each phone loads the newest 40 messages of each group when it starts, so chat adds a few hundred reads a day per person. That's small next to live locations.

**After updating Greylock to a new version that changes `firestore.rules`** (1.5 added chat, 1.6 added the shared pin pool): paste `firestore.rules` into Firestore → Rules and click **Publish**, ideally before uploading the website files. If the website goes first, nothing is lost: chat stays hidden and new shared pins wait on your account until the rules are published.

**Moving to 1.6:** shared pins made in earlier versions live inside their group. Each person's pins move into the shared pool the first time that person opens 1.6; until then everyone still sees them, but only their maker's updated app can change them.

## Android app (optional)

The Android app is a thin native shell around the live site, so website updates reach it automatically. What it adds: GPS keeps recording and sharing with the screen off, with a notification while it runs.

GitHub builds it from `android-app/` and `.github/workflows/android.yml`, and publishes it at
`https://github.com/Clayton-66261/greylock/releases/download/android/Greylock.apk`.

- **One-time setup:** add the `GREYLOCK_KEYSTORE` and `GREYLOCK_KEYSTORE_PASSWORD` repository secrets (Settings → Secrets and variables → Actions). Keep the signing key backed up; every future APK must be signed with the same key or phones refuse the update.
- **New build:** happens automatically when `android-app/` changes, or run it from the **Actions** tab → Build Android app → Run workflow.
- **Install:** open the download link on the Android phone, open the file, and allow the browser to install apps if asked. New builds install over the old one.

## iPhone app (optional, sideloaded)

Like the Android app, it's a native shell around the live site that keeps GPS recording and sharing with the screen off. GitHub builds it on a Mac from `ios-app/` and `.github/workflows/ios.yml`, and publishes an unsigned file at
`https://github.com/Clayton-66261/greylock/releases/download/iphone/Greylock.ipa`.

**Installing with Sideloadly (Windows):**
1. Install iTunes and iCloud from apple.com (not the Microsoft Store versions), then install Sideloadly from sideloadly.io.
2. Plug in the iPhone, unlock it, and tap **Trust** on the phone.
3. Open Sideloadly, drag in `Greylock.ipa`, enter your Apple ID, and click **Start**.
4. On the iPhone: **Settings → General → VPN & Device Management**, tap your Apple ID, and tap **Trust**. On iOS 16 or later, also turn on **Settings → Privacy & Security → Developer Mode** and restart when asked.
5. Open Greylock, allow location, and sign in.

With a free Apple ID the app stops opening after 7 days. Plug in and click **Start** in Sideloadly again to renew it; your data stays. Sideloadly's automatic refresh can do this over Wi-Fi while the PC is on.

### Getting the iPhone app from a Linux terminal

These steps are written so you, or Claude Code on a Linux machine, can follow them as-is. The IPA can only be compiled on a Mac, so GitHub's Mac builders make it; Linux just downloads it.

1. **Download the latest build:**
   ```bash
   curl -fL -o Greylock.ipa https://github.com/Clayton-66261/greylock/releases/download/iphone/Greylock.ipa
   unzip -l Greylock.ipa | grep -m1 'Payload/App.app/'   # a real build lists Payload/App.app/...
   ```
   With the GitHub CLI signed in, this does the same: `gh release download iphone -R Clayton-66261/greylock -p Greylock.ipa --clobber`.
2. **If curl says 404, nothing has been built yet.** The repository needs the `.github/workflows/ios.yml` file and the `ios-app/` folder (both in `greylock-ios.zip`). From a clone of the repository:
   ```bash
   git clone https://github.com/Clayton-66261/greylock.git && cd greylock
   unzip -o /path/to/greylock-ios.zip -d .      # adds .github/workflows/ios.yml and ios-app/
   git add .github ios-app && git commit -m "Add iPhone build" && git push
   sleep 15   # give GitHub a moment to start the build, then follow it (about 10–15 minutes)
   RUN=$(gh run list -R Clayton-66261/greylock --workflow ios.yml -L 1 --json databaseId -q '.[0].databaseId')
   gh run watch "$RUN" -R Clayton-66261/greylock --exit-status
   ```
   Then run step 1 again. To rebuild later without changing anything: `gh workflow run ios.yml -R Clayton-66261/greylock`.
3. **Installing:** Sideloadly runs only on Windows and macOS, so copy `Greylock.ipa` to that computer and follow the Sideloadly steps above. To install straight from Linux instead, open-source sideloaders that sign with a free Apple ID include Sideloader (github.com/Dadoum/Sideloader, a command-line tool) and Plume Impactor (on Flathub); the 7-day limit still applies.

The Android app downloads the same way: `curl -fL -o Greylock.apk https://github.com/Clayton-66261/greylock/releases/download/android/Greylock.apk`, then `adb install -r Greylock.apk` with the phone plugged in and USB debugging on.

## Search

Tap the magnifying glass at the top of the map buttons. It finds:

- **Coordinates** in any common format: `42.6372, -73.1659`, `42°38'14"N 73°09'57"W`, `N42 38.230 W73 09.957`, UTM `18T 650370 4722156`, or a pasted Google Maps link. A missing minus sign on the longitude is fine. Coordinates work with no signal.
- **Addresses** from MassGIS's statewide 911 address points (`464 N Houghton St, Clarksburg`). Adding the town makes it faster and more exact. If the house number isn't listed, you get the street.
- **Places:** state forests, WMAs and conservation land (EEA open space), mountains, ponds, streams and villages (USGS place names, plus MassGIS lake and pond names), towns, and ZIP codes. Town names work with no signal.

Picking a result moves the map there and leaves an orange marker; addresses and points also open the owner and land details for that spot. The chip at the top of the map brings you back to it, and its × removes it. Your last eight picks are listed when the search box is empty.

## Measure

Tap the ruler (under the layers button) to measure. Tap the map to drop points, or line up the crosshair and tap **Point**; **My spot** adds where you're standing, and tapping a pin adds the pin. The panel shows the total distance, the last leg with its compass direction, and how far the crosshair is from the last point, so you can pan around to check a distance before committing.

- Three or more points: tap **Area** (or tap the first point) to close the shape and get acres and the perimeter. **Line** reopens it.
- Drag any point to adjust it. **Undo** removes the last point.
- **Done** clears everything; measurements aren't saved.
- Distances are straight-line ("as the crow flies") in yards, switching to miles past a quarter mile. Directions are from true north.

## Before every trip

Open **Layers → Save this view for offline** while you still have signal. Frame the area you'll hunt first; the save covers the whole screen. "Detailed" is right for most trips. This saves the map tiles plus owner and public-land details, so tapping a parcel still works with no service.

## How it works

| Feature | Source |
| --- | --- |
| Property lines and owners | MassGIS Level 3 assessor parcels (updated by MassGIS) |
| Public and conservation land | EEA Protected and Recreational Open Space |
| Aerial imagery | MassGIS 2025 statewide imagery |
| Topo and LiDAR hillshade | MassGIS basemap and LiDAR shaded relief; USGS National Map |
| Wildlife Management Zones | MassWildlife |
| Wind and forecast | Open-Meteo (no account needed) |
| Sun, moon, legal light | Calculated on the phone with SunCalc |
| Accounts, shared pin pool, live locations, group chat | Google Firebase (free Spark plan) |
| Address search | MassGIS 911 address points |
| Place search | USGS place names, MassGIS lakes and ponds, EEA open space, MassGIS town list |

Without an account, pins, photos and tracks are stored **only on your phone**. Use Layers → Back up now and then. With an account they sync to Firebase, and your phone keeps a copy so everything works with no signal. Export GPX if you want your pins in other mapping apps.

## Each new season

1. Open `seasons.js` and add the new dates to each season's `ranges`. Update `checked` and `shotgunWindows`.
2. In `sw.js`, change `VERSION` (for example `greylock-v1.1.0`) so phones pick up the change.
3. Upload both files again. The app updates the next time it's opened twice with signal.

## Known limits

- Assessor parcel lines are approximate and can be off by tens of feet. Owner records lag sales.
- Open space data doesn't say whether hunting is allowed. The app gives general guidance by owner type; confirm with the managing agency.
- The season list is a summary, not the regulations. Check MassWildlife before you hunt.
- Phones pause GPS when the screen locks, so track recording keeps the screen on by default.
- Offline saves are capped at 30,000 tiles at a time. Zoom in or lower the detail for big areas.
- Search covers Massachusetts only. Some local names aren't in the state or USGS lists (Hoosac Lake is listed as Cheshire Reservoir, for example).
- Chat alerts need the app to be awake: recording, sharing, or open in the background.
