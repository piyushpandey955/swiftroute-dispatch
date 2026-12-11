# SwiftRoute Dispatch

SwiftRoute helps dispatchers fix delivery issues before a driver makes a wasted trip. A demo shift contains 500 fictional deliveries across three cities.

## Try the workflow

Choose **Start guided demo** and follow the prompts. Enter the flat number provided by customer service. Saving moves the parcel to **Waiting for driver** and opens the next delivery. The driver view stays on the parcel you just updated. Restore the connection and confirm receipt there or in the guided demo.

Use **Browse deliveries** to try the five cases: missing flat number, delayed driver, customer unavailable, missing gate code, and a parcel on the wrong van. **Demo tools** lets you cut the network or skip ten minutes to see what happens when an update arrives too late.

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
