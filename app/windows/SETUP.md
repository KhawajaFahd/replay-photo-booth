# Setting up the booth on the Lenovo X1 Tablet

This folder has everything: the installer and the tablet setup script. Copy the whole folder to the tablet with a USB stick.

## Before you start
- Tablet, its charger, and internet for the downloads
- Nikon D5200, USB cable, mains power adapter for the camera (or a full battery for a first test)
- Epson printer and 4x6 glossy paper
- A small Wi-Fi router for the booth (your home Wi-Fi is fine for the first test)

## 1. Connect the tablet to the booth Wi-Fi
Settings > Network & Internet > Wi-Fi. Put the printer and your phone on the same Wi-Fi.
On the router, reserve the tablet's IP address so the admin link never changes.

## 2. Set up the printer
1. Install the Epson driver for your model from Epson's website and add the printer over Wi-Fi.
2. Settings > Printers & scanners > your Epson > Printing preferences.
3. Choose paper size 4x6 in (10x15 cm), Borderless, Glossy. Save.
4. Print any photo from Windows once, to confirm it comes out borderless.

## 3. Set up the camera software
1. Install digiCamControl from https://digicamcontrol.com/download
2. Turn the camera on and plug it into the tablet. Close any other camera software, including the one that hangs now.
3. In digiCamControl, take one photo with its own capture button.
4. In its settings, open the web server section: turn the web server ON, turn "allow interaction/actions" ON, port 5513.
5. Set photos to save to the PC.
6. Close and reopen digiCamControl.

## 4. Set the camera
- Image quality: JPEG only (not RAW), size Medium
- Lens switch on M (manual focus). Focus once on the spot where people will stand
- Auto-off timers at the longest setting
- Fix exposure and white balance once the booth lights are in place

## 5. Install the booth app
1. Double-click ReplayPhotoBooth-Setup.exe. If Windows shows a blue warning, click "More info" then "Run anyway" (the app is not signed).
2. The app opens full screen and shows your **staff PIN once**. Write it down.
3. Double-click setup-tablet.cmd and choose Yes. This opens the admin page to your phone, blocks outside access to the camera software, and stops the tablet sleeping.

## 6. Choose the printer in the booth app
1. **Hold the top-right corner for 3 seconds** and enter the PIN.
2. Printer: "Real printer", then pick your Epson.
3. Tap "Test print". Check which of the labelled frames are fully visible and send me a photo of the print.
4. Camera: "Nikon (digiCamControl)". It should say Ready.

## 7. Admin panel on your phone
1. Connect the phone to the same Wi-Fi as the tablet. If it has no internet, turn mobile data off.
2. In the tablet's staff menu, scan the QR code. The address looks like http://192.168.x.x:4600/admin
3. Enter the staff PIN. Add the page to your home screen.

From there: New code, see codes, add a print, cancel a code, reprint a failed job, set paper count, text under photos, and PIN.

## 8. Test before customers use it
- [ ] Make a code on the phone and do a full 4-photo print
- [ ] Take 200 photos over a few sessions with no hang
- [ ] Turn the camera off mid-countdown: the booth should ask for staff
- [ ] Turn the printer off and print: the phone should show the problem
- [ ] Restart the tablet: the booth should open by itself

## If something goes wrong
| Problem | Try |
|---|---|
| Camera "Not found" | Camera on, cable in, digiCamControl open with web server ON, then "Restart camera software" in the staff menu |
| Camera frozen | Switch the camera off and on |
| Black live view | Take one photo in digiCamControl itself, then restart camera software |
| Print not borderless or cropped | Recheck step 2 |
| Phone cannot open admin | Same Wi-Fi, mobile data off, run setup-tablet.cmd again |
| Forgot PIN | Close the app. Right-click its desktop shortcut > Properties, add --reset-pin after the Target text, open it once, then remove it |
| Close the app | Staff menu > Close the booth app |

For anything else, send me the file %APPDATA%\Replay Photo Booth\booth.log (paste that path into File Explorer). If it is not there, look in %APPDATA%\replay-photo-booth
