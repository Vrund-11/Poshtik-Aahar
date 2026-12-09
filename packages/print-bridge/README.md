# PostiKK Aaharr Silent ESC/POS Print Bridge (Optional)

Run this lightweight local agent on your counter billing PC for popup-free silent thermal printing to USB (`COM`/printer share) or Kitchen LAN (`tcp://192.168.1.50:9100`):

```bash
node packages/print-bridge/index.js
```

Configure target URIs inside **Owner -> Business Settings -> Silent Printer Targets** (for example `tcp://192.168.1.50:9100` for Kitchen KOT).

Zero-code alternative for Windows USB printers:
Launch Chrome with `--kiosk-printing --app=https://<your-app>.vercel.app/pos`.
