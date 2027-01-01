# Secure Vision AI — On-premises service

Runs on a Windows laptop in the home. It connects to the cameras, tells the backend which ones work, and
answers the connection tests of the web app. It also sends live video to the web app. It has **no AI** yet.

```
Cameras ──RTSP, home network──► this service ──HTTPS, machine token──► backend (/api/v1/machine/...)
                                     └──────live video, HTTPS─────────► browser of the Homeowner
```

## Run it only while you test or present

While the service runs, it calls the backend every few seconds, so the API in Azure never goes to sleep and
may cost more. Slower calls would not help: a camera counts as offline after 2 minutes without a report.
So start it when you need it and run `stop.cmd` afterwards. About 2 minutes later the web app shows the
cameras as offline ("No report from the on-premises machine"). That is normal.

## Set up (once)

You need Windows 10 or 11, Python ([python.org](https://www.python.org/downloads/)) and internet.

1. **Add the property and the camera in the web app**, as the Homeowner.
2. **Make a machine token** for that property. Somebody with the project's `backend/.env` does this, in the
   `backend` folder. The property id is the last part of the property page's address:

   ```bash
   uv run python -m app.cli create-machine --property <property-id> --name "Home laptop"
   ```

   This adds one row to the database in `backend/.env`. It does not run migrations. The token is shown once.
   Do not paste it into chats, files or screenshots.
3. **Double-click `setup.cmd`** in this folder. It installs the packages and MediaMTX (for live video) and asks for the address of the
   backend API (`https://...`, the value of `AZURE_API_URL` in GitHub) and for the token.

The token is encrypted by Windows, so only your Windows account on this computer can read it. It is the only
secret that is saved. One machine token belongs to one property.

## Use

| File | What it does |
|---|---|
| `start.cmd` | Runs the service in a window. You see there what happens with each camera. |
| `status.cmd` | Shows the connection to the backend, whether live video is ready, and the state of every camera |
| `stop.cmd` | Ends everything: all camera connections, MediaMTX and the public address are closed. A service that hangs is ended after 25 seconds. |
| `setup.cmd` | Again, when the address or the token changes (stop the service first) |

- **Only one copy** can run on a computer. A second `start.cmd` says so and ends.
- **Do not run the simulator for the same property at the same time.** `backend/scripts/onprem_simulator.py`
  without options also reports camera status, and the two would overwrite each other. Single commands such as
  `--send-events` are fine.
- Switch off sleep mode while you present: a sleeping laptop reports nothing.

## Live video (Tailscale, once)

Live video goes straight from this laptop to the browser, never through our cloud. The laptop gets a public
`https` address from [Tailscale](https://tailscale.com) Funnel (free account). **Without these steps everything
else works**, and `status.cmd` and the service window say what is missing.

```
browser ──https──► Tailscale Funnel ──► gate (checks every request) ──► MediaMTX ──RTSP──► camera
                                        └──────── on this laptop, not reachable from the network ───────┘
```

1. Install Tailscale for Windows from <https://tailscale.com/download>, start it and sign in.
2. Give the laptop a **neutral name** in the [admin console](https://login.tailscale.com/admin/machines)
   (... > Edit machine name), e.g. `cam-home-1`. The name is part of the public address, and the names of all
   `https` certificates are public. So use no family name, street or project name.
3. [DNS page](https://login.tailscale.com/admin/dns): turn on **MagicDNS** and **HTTPS Certificates**.
4. Allow Funnel: open a **new** terminal, run `tailscale funnel 443` and open the link that it shows. When it
   says "Available on the internet", press Ctrl+C. The service opens and closes the address by itself.
5. Run `setup.cmd` again if you installed the service before live video existed (it downloads MediaMTX; press
   Enter to keep the saved values). Then `start.cmd`.
6. `status.cmd` must say `Live video: Ready`. The very first time this can take 10 minutes.

`stop.cmd` closes the public address and MediaMTX. They also end by themselves if the service crashes.

**Watching on this laptop, or on another device with Tailscale:** the address then leads to a private
Tailscale number, so Chrome and Edge may ask whether the web app may reach devices on your local network. Choose
**Allow**. If you chose Block, change it in the site's settings (the icon left of the address). Phones and
computers without Tailscale are not asked. *Not tested with a real Tailscale account yet.*

### Picture size and bitrate

The upload speed of the home connection is the limit:

> **needed upload = cameras that play × browsers that watch × bitrate of one camera**

Measure your upload speed first (any speed test) and use at most half of it. Good values to start with:

| Cameras at once | Size | Frames per second | Bitrate per camera | Upload per viewer |
|---|---|---|---|---|
| 1 | 1280x720 | 15 | 1500–2000 kbit/s | about 2 Mbit/s |
| 4 | 640x360 (or 640x480) | 10–15 | 400–500 kbit/s | about 2 Mbit/s |

Choose H.264 with a **constant bitrate** if the camera offers it, and a complete picture ("key frame",
"I-frame") every **1 second**. Example: a Samsung S23 Ultra with the app IP Webcam, set to 1280x720 and 15
frames per second, fits the first row; for four cameras use the second row. Nothing in the code depends on it.
Tailscale also limits the speed of Funnel, without saying how much.

### What to expect

- **Delay:** measured on one computer with a generated 1280x720 stream (15 frames per second): about
  **3 seconds** with a complete picture every second, and about **8 seconds** with one every 3 seconds.
  The internet and Funnel add to that; this is **not measured yet**. Measure it yourself: film a clock with seconds
  and compare it with the web app.
- **Limits:** 4 cameras and 3 browsers at once. After that the web app says so, and starts by itself when a
  place is free. Several tabs of one signed-in browser count as one.
- **The camera needs two connections while somebody watches:** one for the service, one for the live video.
  If it allows only one, the web app says "The camera sends no live video".
- **The camera is opened only while somebody watches,** and closed about 12 seconds after the last viewer.
- **Access ends** within about 10 seconds after signing out, deactivation or privacy mode. If the backend cannot
  be reached, a running video may go on for 30 seconds at most.
- **Turning a phone:** the picture keeps its real shape. The video starts again, which takes a few seconds.
  Zones are saved relative to the picture, so draw them again if the phone stays in the new position.
- **Zone editor:** the picture comes directly from this laptop. It is not stored in the cloud.

### How the public address is protected

- Every request needs the token of a live view: for one camera, 5 minutes, renewed by the web app. It is sent in a
  header, never in an address. Made-up tokens are refused on this laptop without asking the backend, and
  after 20 wrong ones in a minute that visitor has to wait.
- Only the web app's own address (`WEB_ORIGIN` of the backend) may use it from a browser.
- Only fixed addresses exist: state, video list, pieces from that list, one picture. Anything else is "not found".
- MediaMTX listens on this computer only, with a new random password at every start. Its messages are thrown
  away, because they may contain camera addresses. Camera passwords are in no file and no command line.

| `status.cmd` says at "Live video" | What to do |
|---|---|
| Tailscale is not installed / not running / switched off / nobody is signed in | Open the Tailscale app (steps 1 and 4) |
| HTTPS is off for your Tailscale account | Step 3 |
| Funnel is not allowed yet | Step 4 |
| Tailscale could not open the public address | Another program uses it: `tailscale funnel status` |
| The public address does not answer yet | Wait up to 10 minutes, the first time only |
| MediaMTX is missing / does not start | Run `setup.cmd` again |
| The backend does not support live video yet | The new version is not deployed yet |
| Ready, but the web app says that the computer cannot be reached | Open the web app at exactly the address in the backend's `WEB_ORIGIN`; allow the local network if the browser asks |

## Connect an Android phone as a camera

Any app that offers an **RTSP** address with a **username and password** works, for example "IP Webcam".

1. Connect the phone and the laptop to the **same Wi-Fi** (not a guest network).
2. In the app: set a username and a password, choose **H.264** if it asks, and start the server. Keep the app
   open and the phone on a charger.
3. Find the RTSP address in the app. It looks like `rtsp://192.168.1.50:8080/h264.sdp`; the number, the port
   and the last part differ per app and network.
4. Check it on the laptop first, with [VLC](https://www.videolan.org/): Media > Open Network Stream > the
   address. VLC asks for the username and password. If VLC shows no picture, the service cannot either.
5. Web app > Cameras > Add camera: the address **without** username and password, and those two in their own
   fields.
6. Run `start.cmd`. The window shows `<camera>: Receiving video`, and the web app shows the camera online.

The phone can get another address from the router later. Then use "Update connection details" on the camera's page.

| The window says | What to do |
|---|---|
| The camera does not answer | Is the app running? Same Wi-Fi? Did the phone's address change? |
| The camera rejected the username or password | Update the connection in the web app. The next try can take up to 5 minutes, because many cameras lock after wrong passwords; "Test connection" tries at once. |
| ... has no video at this address | The last part of the address is wrong |
| Something answers ... not a camera stream | The port is wrong |
| The camera sends H.265 | Choose H.264 in the camera's settings. Nothing else works in a browser. |
| The camera is busy | Close other viewers of the camera |
| The backend does not accept the machine token | Make a new token and run `setup.cmd` |

## How it behaves

- **Regular calls:** connection tests every 5 seconds, cameras and settings every 10, status every 15 (and at
  once when something changes). If a call fails: after 5, 10, 20 and then every 30 seconds.
- **Every camera has its own thread,** so a broken one does not stop the others. It is tried again after 2, 4,
  8, 16, 32 and then every 60 seconds; after a wrong password after 15, 30, 60, 120 and then every 300.
- **Internet failure:** the cameras keep running, and reports start again by themselves.
- **Privacy mode:** the service disconnects from the camera at its next call (within about 10 seconds) and does
  not contact it, also not for a connection test.
- **Token not accepted:** all cameras are disconnected.
- **Older backend:** the field for the video format (migration `0007`) is left out when the backend refuses it.
  Such a camera then counts as "No response" there. The service tries the field again every 10 minutes.
  Without migration `0008` there is no live video, and everything else works.
- **Sound is never requested** by the service. MediaMTX may receive it, but viewers never get it.

**Secrets:** camera addresses and passwords come from the backend and stay in memory. They are never written to
a file or the log. Files are in `%LOCALAPPDATA%\SecureVision\OnPrem`: `onprem.log` (up to 4 files of 1 MB),
`address.txt`, `token.bin` (encrypted) and, while it runs, `status.json` (camera names and states) and
`mediamtx.json` (settings of MediaMTX, no camera and no readable password).

## Where the AI plugs in

`securevision_onprem/detection.py`. Write a class with the two methods of `Detector` and return it from
`create_detector()`. It gets a `Picture`: the image (as OpenCV uses it), the time, and the camera's AI switches,
sensitivity and zones, but never its address or password. It always gets the newest picture, so slow AI cannot
hold up a camera. Without a detector, pictures are not even decoded.

## Tests

No real camera is needed: a local RTSP server ([MediaMTX](https://github.com/bluenviron/mediamtx)) plays the
cameras with generated video, a small web server plays the backend, and a small program plays Tailscale.

```bash
cd onprem
uv sync
uv run python -m securevision_onprem.get_mediamtx     # once; checks the official checksum
uv run pytest
uv run ruff check .
uv run mypy securevision_onprem tests
```

More tests run the service against the real backend code, with real live-view tokens. They use only the local Docker test database,
never `backend/.env`, and need the backend's own `.venv` (`uv sync` in `backend`):

```bash
docker compose -f ../backend/docker-compose.test.yml up -d
uv run pytest -m real_api -n 0
```
