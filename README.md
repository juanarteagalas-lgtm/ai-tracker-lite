# AI Tracker Lite

The simple version of AI Tracker: it counts people from a camera and shows the numbers. There is no license plate reading and no following of individual people around a site.

Connect a camera and get live people counts. Two sites live side by side in the app, and their numbers never mix:

- **My Space:** real data. People detection runs in your browser on a webcam, a network camera or a video file. Video is never uploaded.
- **Harbor Street Market:** the demo. All footage, people and numbers are simulated, and it says so on screen.

## Run it

You need [Node.js](https://nodejs.org) 20 or newer. Then, in this `web` folder:

```bash
npm install
npm run dev
```

Then open http://localhost:3300. `npm install` also puts the detection model (7 MB) into `public/vision/`, so it needs internet the first time. If that step ever fails, run `npm run setup:vision`.

Use **Chrome, Edge or Safari**, and open the app on `localhost`, because browsers only allow camera access on secure pages. Using a camera from another device needs HTTPS.

## Connect a camera

Open **Add camera** in the app and pick one:

- **A webcam.** Built in, plugged in over USB, or an iPhone near a Mac (Continuity Camera). If there's more than one, pick it from the list under the picture, or next to the camera's name on its page.
- **A network camera**, Wi‑Fi or wired. This needs the camera bridge, below.
- **A video you've recorded**, from any camera or phone.

### Network cameras (Wi‑Fi or wired)

Browsers can't open the stream a security camera sends (RTSP), so a small program on this computer, the **camera bridge**, reads it with FFmpeg and passes plain frames to the app. People are still detected in the browser.

1. Install FFmpeg once: `brew install ffmpeg`
2. In a second Terminal window, in this `web` folder, start the bridge and leave it open: `npm run bridge`
3. In the app: **Add camera**, then **Network camera**. Pick the brand, then type the camera's IP address and login. For other brands, paste the RTSP address from the camera's manual or app.

What works: most cameras that support RTSP or ONVIF, on the same network as this computer. Brands that usually do: TP-Link Tapo, Reolink, Hikvision, Dahua, Amcrest, Lorex, Axis and UniFi Protect. Ring, Nest, Blink, Arlo and most Wyze cameras only stream to their own apps, so they can't be connected.

- **Tapo:** create a camera account in the Tapo app first (camera settings, then Advanced settings, then Camera account), and use that, not your TP-Link ID.
- **Reolink:** turn on RTSP in the app's network settings.
- **UniFi Protect:** turn on RTSP for the camera in Protect, choose "Another brand", and paste the address it shows.

Where the login goes: only to the bridge, which keeps it in `~/.aitracker-lite/cameras.json`, readable only by you. The browser just remembers the bridge's id for the camera. A camera is only written to that file once setup is finished, and removing it in the app deletes it there too. The bridge listens on `127.0.0.1` only, and refuses any website other than this app.

Network cameras reconnect on their own: after a reload, and after the camera or the bridge drops out. An outage of more than 10 seconds raises a "Camera offline" alert, which closes by itself once the picture is back.

## Use it on your phone

Phones only allow the camera on secure (`https://`) pages, so the phone needs a secure link to the app running on your Mac:

1. Install the link tool once: `brew install cloudflared` (and `brew install qrencode` for a QR code)
2. In this `web` folder, run `npm run phone`. It builds the app, starts it, and prints a link and a QR code.
3. Scan the code with your phone's camera, or open the link in Safari or Chrome.

On the phone, **Add camera** offers **This phone's camera**, which uses the back camera. The demo site works too: switch sites from the top of the menu. The screen stays on while a camera is counting.

Worth knowing:

- The link is free and temporary: it works while `npm run phone` runs on your Mac, and it's new each time. Press Ctrl+C to stop it.
- Anyone with the link can open the app, but nothing is stored on your Mac. Counts and video stay in the phone's browser.
- Each link is its own site to the phone, so a new link starts the phone's My Space empty. The phone and the Mac don't share counts until accounts and a database are added.
- Keep the app open with the phone plugged in. Switching apps or locking the phone stops counting.
- Network cameras can't be added from a phone. They run through the camera bridge on the computer.

## Reports, queues and heatmaps

- **Reports** (in the menu): a daily or weekly summary with total visitors, busiest hours, the most people inside at once, and the change from the same period last week. While a day or week is still running, last week is compared only up to the same time. **Download CSV** saves a spreadsheet; **Save as PDF** opens the print dialog with a clean, light layout (choose "Save as PDF" there).
- **Queues:** in a camera's zone editor, draw an area over the line and turn on **Queue**. The People page then shows how many are in line, the average and longest wait, and an estimated wait for someone joining now. Anyone in the area for under 4 seconds counts as walking past. Wait times are measured while the app is open and aren't saved yet.
- **Heatmap:** on a camera's page, turn on **Heatmap** to shade where people have spent the most time. It stores positions only, never pictures, and **Start over** clears it.

## Landing page

`/welcome` is a marketing page with a live "try it" box: a visitor turns on their webcam and sees people boxed and counted across a line, all in their own browser. Nothing is uploaded or saved.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Runs the app for development, at http://localhost:3300 |
| `npm run bridge` | Runs the camera bridge for network cameras (needs FFmpeg) |
| `npm run phone` | Builds the app and opens it on your phone through a temporary secure link (needs cloudflared) |
| `npm test` | Tests the tracker and line counter |
| `npm run typecheck` | Checks types |
| `npm run build` | Makes a production build |

## How counting works

1. `src/vision/liveCamera.ts` draws each video frame onto one fixed 16:9 canvas, about 15 times a second.
2. `src/vision/detector.ts` finds people in it, using MediaPipe's EfficientDet Lite0 model.
3. `src/vision/tracker.ts` follows each person between frames, ignoring one-off false detections and riding out brief dropouts.
4. `src/vision/counting.ts` works out who crossed a line and who's inside an area.
5. `src/engine/live.ts` turns that into the numbers, events and alerts the screens read, and saves counts in this browser.

No names, faces or identities are involved. A person is only an anonymous box with a temporary number.

### Limits worth knowing

- Counting only runs while the tab is open, and slows down in a background tab.
- Counts are saved in this browser. Alert clips stay in memory and disappear when the tab closes.
- Webcams never start on their own. After a reload, press Start. Network cameras do reconnect by themselves, since they're meant to be always on.
- The bridge only accepts the app from `localhost:3300` or `localhost:3301`. To use another address, start it with `AITRACKER_ORIGINS=http://my-address npm run bridge`.

## Measuring accuracy

Change the tracker with data, not by feel. While `npm run dev` is running, use the browser console on any page:

```js
await __aitracker.evaluate({
  url: "/__fixtures__/my-clip.mp4", // put test videos in public/__fixtures__ (not committed)
  fps: 10,
  line: [{ x: 0.5, y: 0.02 }, { x: 0.5, y: 0.98 }], // optional
  tracker: { weakScore: 0.25 }, // optional settings to try
});
```

It steps through the video frame by frame and returns everyone it tracked, each line crossing, and the count per second. Detections are cached, so trying different tracker settings on a clip you've already run is instant.

## Where things live

- `src/vision/`: real detection, tracking and counting. `bridge.ts` talks to the camera bridge.
- `../bridge/bridge.mjs`: the camera bridge itself. Plain Node with no dependencies, plus FFmpeg.
- `src/engine/`: the two sites. `base.ts` is what they share, `live.ts` is real data, `demo.ts` is the simulation, and `index.ts` switches between them.
- `src/sim/`: the simulated cameras behind the demo, plus shared drawing code and types.
- `src/app/`: the pages. Everything with the sidebar is under `(app)/`, and `onboarding/` is the add-camera flow.
- `src/components/`: shared UI, charts, camera feeds and the zone editor.
