# SwiftRoute Dispatch

SwiftRoute Dispatch helps a small delivery team fix problems before drivers make wasted stops. The demo uses 500 fictional deliveries across three cities.

[Live demo](https://swiftroute-dispatch.vercel.app) · [Driver phone view](https://swiftroute-dispatch.vercel.app/?view=driver)

## Try the demo

1. Choose **Start guided demo**, then **Enter flat number** on Delivery 104. If the network is still on, choose **Cut network** before saving.
2. Enter the confirmed flat number, **4B**, and choose **Save address**. The change stays on the device and the delivery moves to **Waiting for driver**. Dispatch can see the driver's phone number and the exact change to pass on.
3. Choose **Restore network** or **Reconnect demo network**. The driver view shows the update automatically if the deadline has not passed. Choose **Confirm receipt** in the driver view or **Confirm as driver** in the guide.

**Browse deliveries** opens the other cases. Dispatch can reschedule a late delivery, pick a time when the customer is home, share a missing gate code, or send a request to move parcel 47 to the right van. A van transfer shows **Parcel moved** after the receiving driver confirms collection.

**Demo tools** shows the network check and lets you skip ten minutes to test a missed deadline. **Reset demo shift** starts over.

## Run locally

Use Node.js 22 or later.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). Development mode skips the service worker. To try a network cut and an offline reload, build and serve the static site with Python 3.

```sh
npm run build
python3 -m http.server 4377 --bind 127.0.0.1 --directory out
```

Open [127.0.0.1:4377](http://127.0.0.1:4377) and wait for **Ready for offline reload** before disconnecting.

## Run the checks

```sh
npm run typecheck
npm run build
npx playwright install chromium
npm test
```

## How the demo works

Next.js exports a static site that Vercel serves from `out`. A service worker saves the files needed to reopen the desk offline. IndexedDB stores the shift and saved changes. The dispatch desk and the simulated driver screen can share updates in two tabs of the same browser. The phone numbers are fictional, and a deployment with separate devices would need an authenticated service to deliver updates and record acknowledgements.
