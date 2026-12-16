# Replay Photo Booth - Build Plan (final)

## 0. Base decisions
- **Design canvas 1440x960 (3:2), landscape, scales to fit.** Why: the X1 Tablet generations we know of have 3:2 screens.
- **Touch targets:** minimum 80x80 px (about 14 mm on a 12" screen), main action 440x112, 16 px gaps. Why: standing users and groups.
- **One main button per screen, bottom right. Back top left.** No swipe-only actions, hover or typing keyboard. Why: nobody gets training.
- **English only, text 24 px or larger**, headings 56, countdown 480. Font Figtree, bundled (works offline).
- **Sound:** beep on the last 3 seconds, shutter sound on capture. Why: people look at the camera, not the screen.

## 1. Colors (WCAG contrast ratios, calculated)
| Use | Colors | Ratio |
|---|---|---|
| Screen background and text | cream #F6EDE3 on burgundy #4F010E | 13.5 |
| Countdown and capture screens | cream on deep #2B0007 | 16.4 |
| Main button on burgundy; cards and admin pages | burgundy on cream (or white) | 13.5 (15.6) |
| Secondary text on cream | #6B4A4E | 6.7 |
| Secondary button, pressed state | cream on light burgundy #7A1226 | 9.3 |
| Small accents on burgundy | latte #E9D5BD | 11.0 |
| Selection ring on dark screens | amber #FFC46B | 10.0 |
| Borders on cream | #8C6F5E | 4.0 (3.0 needed) |
| Disabled button | #5E4A4C on #D9CCC0 | 5.2 |
| Success / warning / error fill, white text | #1F5C38 / #8A4B00 / #B3261E | 7.9 / 6.8 / 6.5 |

The brand has no status colors, hence the last row. Status always has an icon and words, never color alone.
`logo-art.png` is white, so on cream (screen or paper) it is tinted burgundy using its transparency.

## 2. Customer screens, in order
Welcome > Code > Layout > Timer > Get ready > Shoot > Arrange > (Copies) > Printing > Done.

| # | Layout | Copy | Icons (Lucide) and controls |
|---|---|---|---|
|1 Welcome|Burgundy, logo 420 px, button below|"Replay Photo Booth" / "Tap to start" / "Get your code at the counter"|`camera`, `ticket`. Whole screen is the target|
|2 Code|Left: title, 6 boxes. Right: keys 128x112|"Enter your code" / "6 numbers, from the counter"|`delete`, `arrow-left`. Submits on 6th digit|
|3 Layout|Four cards 300x440 showing the real print template|"Pick your print" / "1, 2, 3 or 4 photos" / "You have {n} prints"|`check` on selected, `arrow-right` "Next"|
|4 Timer|Wheel 360x480, 96 px rows; presets 128x80 on right|"Seconds before each photo" / "5, 10, 15, 30" / "Next"|`timer`, `chevron-up`, `chevron-down` (96x96). 1-59, default 10|
|5 Get ready|Mirrored preview 960x640, button at right|"Get in the frame" / "{n} photos, {s} seconds each" / "Start"|`camera`, `arrow-left`|
|6 Shoot|Preview 960x640, giant number, "2 of 4"|"Get ready", last 3 s "Look at the camera"; photo shown 2 s "Nice one!"|`arrow-up` toward lens, `x` "Stop" (80x80, confirms)|
|7 Arrange|Large print preview; tapped photo gets a ring and an action bar|"Tap a photo to retake or move it" / "Retake this" / "Now tap another to swap" / "Print"|`rotate-ccw`, `arrow-left-right`, `undo-2`, `printer`|
|8 Copies|Preview left, stepper right|"How many copies?" / "{n} left on your code" / "Print"|`minus`, `plus` (96x96), `printer`|
|9 Printing|Preview, spinner|"Sending your print..."|`loader-circle`. No controls|
|10 Done|Cream card|"Your print is coming out" / "Take more photos" (if prints remain) / "Finish"|`circle-check`, `images`, `log-out`. Welcome after 20 s|

Choices and reasons:
- **6-digit numeric code:** big keys, easy to say aloud. 5 wrong tries lock the keypad for 60 s, with a visible countdown.
- **Slots fill in shot order; tap a photo, then another, to swap.** Photo count equals slot count, so swapping covers every arrangement. With 1 photo, the swap text is hidden.
- **Retakes:** from Arrange, one per photo and at most 2 per code. The new photo replaces the old; "Use old one" stays in that photo's action bar.
- **The first countdown is at least 5 s** whatever is picked ("First photo gives you 5 seconds"). Why: it surprises people.
- **The next countdown starts only after the previous file is saved.** A 1 s timer must not outrun the camera.
- **Copies screen appears only if 2 or more prints remain.** With 1, "Print" on Arrange asks "Print now?".
- **Arrange shows a 2 minute timer that only warns** ("Others are waiting"). A 4-photo visit is estimated at 4-5 minutes.
- **The booth is released once the print job is accepted,** so the next group need not wait for paper.
- **Preview is mirrored and cropped to 3:2; the saved photo is not mirrored.** Natural posing, readable printed text, framing matches print.
- **Preview is 960x640** because D5200 live frames are expected to be only about 640x424 and look soft when enlarged.

## 3. Admin screens (counter phone, portrait, buttons 48 px or larger)
Fixed tablet IP reserved on the router, opened by QR from the staff screen (hold top-right corner 3 s, enter PIN; offers status, test print, restart camera, exit).
First-run card on the phone: "Stay connected to this Wi-Fi, or turn mobile data off" and "Add to home screen". Why: some phones abandon Wi-Fi without internet.

| Screen | Content | Icons |
|---|---|---|
|A Login|One shared 6-digit staff PIN; stays logged in 30 days; "Log out"|`lock`, `key-round`|
|B Home|Camera, printer, paper left, disk, tablet time, red problem banner, "New code"|`camera`, `printer`, `activity`, `plus`|
|C New code|Valid 30 or 60 minutes; prints stepper (default 1); "Create"|`clock`, `minus`, `plus`|
|D Code created|Huge code (read it out), "use by 14:35", "Another one"|`ticket`|
|E Codes|One list, status label on each row, time left, prints used; expired hidden behind "Show"|`hourglass`, `check`, `clock`|
|F Code detail|"Add 1 print", "Cancel code"; on a failed print: "Print again", "Cancel job"|`plus`, `ban`, `printer`|
|G Settings|Paper loaded, print footer text, photo retention, PIN|`settings`, `refresh-cw`|

Forgotten PIN: a reset script run on the tablet itself. No "Copy" button (phones block clipboard on plain HTTP).

## 4. Code, session and print rules
- **Unused codes expire at 30/60 minutes. A started code lasts 60 minutes from first use.** Nobody is cut off early, and abandoned codes still die.
- "Add 1 print" on an expired or used-up code reopens it for 60 minutes. This replaces an "extend" button.
- **One code, one session.** Re-entering the code resumes at:
  photos complete and unprinted > Arrange; partly shot > Get ready (saved shots kept); printed with prints left > "Same photos" or "New photos".
- Layout is locked once a shot of the current round exists. "Stop" returns to Get ready.
- Times come from the tablet clock (stored UTC); the phone clock is ignored.
- **One print job per copy,** so "2 of 3 failed" is countable.
- A print is **reserved** on tap and **used** when its job leaves the queue without error. That does not prove paper came out; "Add 1 print" is the remedy.
- "Cancel job" **returns** the reserved print. Staff must not also add one. "Print again" uses that returned print and works even after expiry.
- The app never resends a print by itself.

## 5. Failure states
| Failure | What happens | Customer sees (icon) |
|---|---|---|
|Camera missing|Checked every 10 s when idle; new starts blocked|"We're fixing the camera. Please tell the counter." (`camera-off`)|
|Capture hangs|One capture in flight. After 10 s restart camera software, empty the incoming folder, retry once with a 3 s countdown. Files from abandoned attempts are discarded|"One moment..." (`loader-circle`)|
|Retry also fails|Session saved, no print used; phone banner says "Switch camera off and on" (restarting software cannot unfreeze a camera)|"Camera problem. Your code is safe. Please call staff." (`triangle-alert`)|
|Preview freezes|No frame for 3 s: restart live view; never fire blind|"Reconnecting camera" (`refresh-cw`)|
|Printer off or out of paper|Windows may report ready until a job is sent, so the pre-check is only the queue's known errors and our paper counter (blocks at 0, warns at 5)|"Printer needs attention. Your photos are saved." (`printer`)|
|Job errors or not cleared in 3 min|Chime, booth banner and phone banner; new starts and prints blocked until resolved. Staff refill and press the printer button, or "Cancel job"|"Please call staff" (`bell-ring`)|
|Bad code|Boxes shake and clear|"That code isn't right. Try again." (`circle-alert`)|
|Expired / used up / cancelled|Empty keypad again|"This code has expired" / "All prints used" / "Code not active. Ask at the counter." (`clock`)|
|Walks away|45 s no touch (90 s on Arrange and Copies): "Still there?" 15 s, then Welcome. Not during countdown or printing|"I'm here" button (`hand`)|
|App or tablet restarts|Auto-start to Welcome; state saved after every step; resume rules in section 4|"Welcome back, your photos are saved"|
|Restart during a print|Job checked against the queue; if unclear, marked "unknown" for staff|Booth and phone banner|
|Disk under 2 GB|One warning on the phone|Nothing|

Nothing auto-prints on walk-away (wasted paper), and the screen returns to Welcome so the next person sees no one's photos.

## 6. Print layouts (4x6 in, 300 dpi)
All slots are 3:2, the camera's shape, so photos are not cropped by the layout. Borderless printing trims edges by a driver-dependent amount: photos sit at least 48 px in, **logo and date at least 90 px in**. Background cream.

| Photos | Sheet (px) | Slots: size at x,y | Branding |
|---|---|---|---|
|1|1800x1200|1380x920 at 210,48|Logo + date under photo, y 980-1110|
|2|1200x1800|1080x720 at 60,48 and 60,792|Logo + date footer, y 1536-1710|
|3|1800x1200|804x536 at 80,48; 916,48; 80,616|4th quarter (916,616): burgundy tile, logo centered|
|4|1800x1200|732x488 at 48,100; 804,100; 48,612; 804,612|Logo + date strip, x 1560-1710|

Templates and the safe margin live in one JSON file used by screen preview and print renderer. A ruler test sheet on day 1 sets the margin.

## 7. Data model (SQLite; photos are files on disk)
- `codes`: id, code, created_at, activate_by, prints_allowed, first_used_at, reopened_until, cancelled_at.
- `sessions`: id, code_id, state, layout, countdown_s, slot_order, started_at, updated_at, ended_at.
- `shots`: id, session_id, round, slot_index, reason (first, auto_retry, retake), file_path, chosen, taken_at.
- `print_jobs`: id, session_id, sheet_path, request_key, status (reserved, sent, done, failed, cancelled, unknown), error, created_at.
- `events`: time, type, detail. `settings`: key, value (hashed PIN, paper count).

Code status and prints left are calculated, not stored, so they cannot disagree. `request_key` (one per copy) stops double taps. Photos are deleted after 24 hours.

## 8. Architecture (no internet needed)
- **One Electron app:** kiosk UI plus a local server for the phone. React, shadcn/ui, Lucide, SQLite, `sharp` for sheets. Same code on Mac and Windows.
- **The server owns all state and rules;** screens only display it. Survives reloads; phone and tablet agree.
- Kiosk API listens on the tablet only. The phone reaches only admin routes, over WPA2 Wi-Fi that customers never get. Plain HTTP, because self-signed certificates give scary warnings.
- **Camera adapter:** `status, startPreview, frames, capture(timeout), stopPreview, restart`.
  - `SimCamera` (Mac): webcam feeds the server; switches fake hang, late photo, unplug.
  - `NikonCamera` (Windows): **digiCamControl** over its local web API (port 5513; `slc=capture` returns OK or an error). It runs as a separate process we can kill. Installed by hand from a setup checklist; our app starts and minimizes it.
  - **Block port 5513 inbound in the firewall** and test from a phone: its web server documents no login.
- **Printer adapter:** `status, submit(sheet), jobState, cancel`.
  - `SimPrinter`: outbox folder with offline, no-paper and mid-job switches.
  - `EpsonPrinter`: a small .NET `PrintDocument` helper loads the saved 4x6 borderless driver settings (Electron cannot select them) and watches the queue.
- **Windows:** auto-login, auto-start, restart on crash, no sleep, edge swipes and update timing set (some policies need Pro), only the admin port open.

## 9. Hardware setup checklist
- Manual focus at booth distance; fixed exposure and white balance; Medium JPEG saved to tablet. Avoids focus hunting and slow transfers.
- D5200 AC kit, sleep timers at maximum, live view off when idle, camera at eye level above the screen.
- Tablet always plugged in: set charge limit near 80% (battery swelling). Check one data port stays free while charging.

## 10. Build order
1. **Print spike first:** borderless sheet through the helper on the tablet with any Epson; check queue errors with paper out and printer off.
2. Server, rules, sim adapters, tests (include cancel-job and late-photo cases). 3. Customer and admin screens, renderer. 4. Failure states. 5. Install on tablet.
6. **Camera day-1 gate:** D5200 capture and live view via digiCamControl, 200 shots without a hang, its window never over the kiosk, survives reboot. **Not yet verified.**
   Fallback: Nikon SDK behind the same adapter; request SDK access before the camera arrives.

## Disagreements and how settled
Critique items 1-7 and 9-18 are accepted. Changes of substance or partial disagreement:
- **Item 8 (release booth early):** accepted, with a condition. A later job error blocks new starts and alerts booth and phone, so a second group is not stranded.
- **Cut "Keep new / Keep old":** screen cut, but "Use old one" stays in the action bar. A blink in a retake should not lose a good photo; it costs one button.
- **Cut "Extend 30 min":** accepted; "Add 1 print" now reopens a code, so a long camera fault does not strand a customer.
- **Item 7 (tag files by time and name):** simplified to one capture in flight, kill the software, empty the folder, then retry. The late-photo sim tests it.
- All other cuts (IPP, custom minutes, Copy, timeline, tabs, extra settings, second disk level, bundled installer) are accepted.

## Defaults assumed (decided; change only if the owner raises it)
- Tablet: Windows 10 Pro x64, enrolled for security updates if it cannot run Windows 11. A Gen 3 may need a USB-C adapter for the camera.
- Printer: Epson inkjet, 4x6 glossy. No 2x6 strips.
- Required before go-live: D5200 AC kit, 18-55 kit lens at 18-24 mm, two soft LED lights, fixed stand.
- Today's hanging software may be digiCamControl itself; the 200-shot gate decides.
- Codes: 30 or 60 minutes unused, 60 minutes once started, 1 print by default.
- Countdown 10 s; retakes 1 per photo, 2 per code; photos deleted after 24 h; no digital copies.
- Counter staff make codes with one shared PIN. Paper runs out: staff refill and press the printer button.
