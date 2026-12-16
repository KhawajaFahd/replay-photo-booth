# Replay Photo Booth - Brief

## What the owner asked for
- Customer screen: full-screen touch UI on a Lenovo ThinkPad X1 Tablet (Windows, x64; generation unknown).
- Customer enters a code that the owner generates. Codes expire after 30 or 60 minutes (configurable).
- Choose a print layout: 1, 2, 3 or 4 photo collage.
- Choose a countdown with a scroll-wheel / clock style picker, 1-59 seconds (presets like 15/30/45). The same delay applies between each shot.
- Countdown on screen, camera fires for each shot.
- Then the customer chooses which photo goes in which slot, presses Print.
- Number of prints allowed is set per code (admin decides).
- Admin screen, used from the owner's phone: generate codes, set expiry and print limits, see codes.
- Owner wants a good UI, icons from the shadcn/ui set (Lucide), colored in Replay brand colors.

## Hardware
- Camera: Nikon D5200 by USB (not available yet). Printer: new Epson, model unknown, over Wi-Fi.
- Current third-party software hangs on capture.
- Small dedicated router; phone reaches the admin page over it. Must work without internet.

## Suggestions already made to the owner (not yet confirmed)
Live preview; one retake per shot; default timer 10s; expire only unused codes; assume 4x6 prints for now.

## Build now (before hardware arrives)
Built on a Mac. Webcam stands in for the Nikon; camera and printer sit behind swappable adapters.
The final product is one Windows app/program on the tablet.

## Brand
burgundy #4F010E, deep #2B0007, light burgundy #7A1226, cream #F6EDE3, latte #E9D5BD, white.
Logo: assets/logo-art.png (white on transparent).
