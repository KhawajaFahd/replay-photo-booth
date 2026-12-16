# Critique of PLAN.md (v1)

Verdict: the screen flow and code accounting are sound. The risk is in the hardware layer: printing, printer status and digiCamControl are assumed to do things they may not. Fix 1-5 before building the adapters.

## Ranked issues

### Blockers
1. **Printer status before printing will not work as written.** Windows reports an idle queue as ready even when the printer is off or out of paper; real state appears only while a job is sending. [1]
   Fix: treat pre-check as best effort (IPP or ping if it answers, plus our paper counter). Always submit, watch the job, and show "call staff" on error or if it is not clear in 3 min.
2. **"Job completes" does not mean paper came out.** It can mean only that the data was sent.
   Fix: "used" = job left the queue with no error. "Add 1 print" stays the remedy. One job per copy, so 2 of 3 failing is countable.
3. **Electron cannot pick a saved driver preset.** `webContents.print` has no preset, paper-type or borderless option. [2]
   Fix: print through a small Windows helper (.NET `PrintDocument`) that loads the saved Epson settings (DEVMODE). Keep it behind `EpsonPrinter`. Test on any Epson early, not after the installer.
4. **digiCamControl "runs hidden" is unproven.** Its web live view starts with `CMD=LiveViewWnd_Show`, which opens a window that may cover or steal focus from the kiosk. [3] D5200 control and live view are on its supported list [4], but frames are about 640x424, so the 1200x800 preview will look soft.
   Fix: day-1 gate adds "window never appears over kiosk, survives reboot". Show preview at 960x640. Name the Nikon SDK as fallback.
5. **digiCamControl's web server documents no login.** [3] Anyone on the router Wi-Fi could fire the camera or fetch customers' photos.
   Fix: firewall blocks port 5513 inbound; test from a phone. Only the admin port is open.
6. **gphoto2 fallback is not realistic on Windows** (no supported native build; needs WSL or driver swapping). Fix: delete it.

### High
7. **A late photo can land in the wrong slot.** After a 10 s timeout and retry, the first shot may still arrive. Killing software also does not unfreeze a hung camera.
   Fix: one capture in flight, tag files by time and name, discard files from abandoned attempts. After two failures show staff "Switch camera off and on". Use `slc=capture` (returns OK or error text). [3]
8. **Queue throughput.** A normal 4-photo visit is about 4-5 min (estimate), so 12-15 groups an hour; 59 s timers and 4 retakes push it past 8 min.
   Fix: release the booth once the job is accepted: "Your print is coming out", then Done. Cap retakes at 2 per session. Arrange has a visible 2 min limit that only warns. Keep the 1-59 wheel (owner asked), default 10.
9. **Resume is undefined.** Idle timeout or restart can happen on any screen, and the plan does not say where the code re-enters.
   Fix: photos complete -> Arrange; partly shot -> Get ready, keep saved shots; printed with prints left -> "Same photos" or "New photos". Layout is locked once a shot exists.
10. **Print accounting has a double-credit path.** "Staff cancels and adds a print": if cancel returns the reservation, the customer gets two.
    Fix: cancel returns the reserved print; staff do not also add one. Test this case.
11. **Phone admin traps.** (a) "Copy" fails: the clipboard API needs HTTPS, and this is plain HTTP. [5] (b) Some Android phones send traffic to mobile data when Wi-Fi has no internet. (c) Codes can only be made by someone on the booth Wi-Fi.
    Fix: drop Copy; show the code huge. First-run card: "Stay connected" or mobile data off. Add the page to the home screen. Keep the login for 30 days. Counter phone does the generating.
12. **Borderless trim is not a fixed 4 mm.** It depends on driver enlargement. Layout 1 puts branding exactly 48 px from the bottom, and "nothing is cropped" holds only for photos inside the margin.
    Fix: keep logo and date 90 px from edges; print a ruler test sheet on day 1; make the margin a value in the template JSON. (Slot sizes themselves are correct 3:2.)

### Medium
13. **Data model clash:** `attempt (1 or 2)` cannot hold both a hang retry and a customer retake. Fix: separate `reason` (first, auto_retry, retake).
14. **First-timer snags:** "Tap two photos to swap" sits beside a separate Retake list, so tapping a photo to retake it swaps instead. Fix: tap a photo to get a ring plus "Retake this" and "tap another to swap". Hide swap text for 1 photo.
15. **Copies screen is pointless when 1 print is left** (the default). Fix: skip it; "Print" on Arrange with a confirm.
16. **First shot surprises people.** Fix: first countdown is at least 5 s whatever is picked.
17. **Code lockout locks the booth for everyone** and resets nothing about expiry. Fine for a cafe, but show the countdown. Add a forgotten-PIN reset (a local script on the tablet).
18. **Tablet checks missing:** always-plugged battery can swell (set charge limit about 80%); camera needs a free data port while charging (Gen 3 is likely USB-C only, verify); Gen 1-2 likely cannot run Windows 11 (Windows 10 consumer security updates run to 12 Oct 2027 [6], and need enrolment). Edge-swipe and update policies may need Windows Pro.

## Cut from version 1
- IPP status (add only if the model answers and the queue proves too weak).
- "Keep new / Keep old" screen: the retake replaces the photo.
- Custom code minutes (offer 30 and 60), Copy button, code timeline, four status tabs (one list, status label, Expired hidden).
- Settings beyond: paper loaded, footer text, photo retention, PIN.
- Two-level disk rule: one warning is enough with 24 h deletion.
- Silent bundling of digiCamControl in our installer: install it by hand from a checklist.
- "Extend 30 min": make a new code instead. Keep "Add 1 print" and "Cancel".

## Defaults for open questions (use these, confirm when convenient)
| Question | Default |
|---|---|
|Tablet / Windows|Design for 1440x960, scale to fit; assume Windows 10 Pro x64|
|Printer and paper|Unknown Epson inkjet, 4x6 glossy; no 2x6 strips in v1|
|Power kit, lens, light, stand|Required before go-live: AC kit, 18-55 kit lens at 18-24 mm, two soft LED lights, fixed stand|
|Software that hangs today|Assume it may be digiCamControl: day-1 gate of 200 shots, Nikon SDK if it fails|
|Expiry rule|Unused code expires at 30/60; started code lasts 60 min from first use|
|Retakes / timer / photo deletion|Max 2 per session / 10 s / 24 h|
|Digital copies|No|
|Who makes codes|Counter staff, one shared admin PIN|
|Paper runs out|Staff refill and press the printer button; app never resends|

## Sources
[1] https://learn.microsoft.com/en-us/troubleshoot/windows/win32/printer-print-job-status
[2] https://www.electronjs.org/docs/latest/api/web-contents
[3] https://digicamcontrol.com/doc/userguide/web
[4] http://digicamcontrol.com/learn/basics/supported
[5] https://developer.mozilla.org/docs/Web/API/Navigator/clipboard
[6] https://www.microsoft.com/en-my/windows/extended-security-updates

Not tested on hardware: items 4, 7, 11(b), 12 and 18 are risks to check, not confirmed faults.
