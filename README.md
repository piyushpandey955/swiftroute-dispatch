# SwiftRoute Dispatch

SwiftRoute helps dispatchers fix delivery issues before a driver makes a wasted trip. A demo shift contains 500 fictional deliveries across three cities.

## Try the workflow

1. Open the first delivery, SR-104, and choose **Cut network**. The app blocks its network requests and uses files it has already saved.
2. Use the example flat number or enter your own, then choose **Save address**. The assigned driver and the exact change appear in the handoff.
3. Open **Driver view**. It still shows the original instructions.
4. Record a phone confirmation, or restore the network and confirm receipt in the driver view.
5. Reset and repeat. Advance the shift by ten minutes before restoring the network to see a change move to follow-up.

## Run locally

Use Node.js 22 or later.

```sh
npm ci
npm run dev
```

Development mode skips the service worker so cached assets do not interfere with edits. Build and serve the static site to try **Cut network** or a real offline reload.

```sh
npm run build
python3 -m http.server 4377 --bind 127.0.0.1 --directory out
```

Wait for **Ready for offline reload** in the footer before disconnecting. The app and shift state are stored on this device.

## Checks

```sh
npm run typecheck
npm run build
npx playwright install chromium
npm test
```

## Hosting and data

The Vercel configuration serves the static output from `out`. The demo uses synthetic data and a simulated driver view. A rollout to dispatchers and drivers on separate devices would need a shared service for sending changes and receiving confirmations.
