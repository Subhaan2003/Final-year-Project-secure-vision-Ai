# Secure Vision AI — On-premises service

Runs on a Windows laptop in the home. It connects to the cameras, tells the backend which ones work, and
answers the connection tests of the web app. It has **no AI** yet, and live video comes in the next part.

```
Cameras ──RTSP, home network──► this service ──HTTPS, machine token──► backend (/api/v1/machine/...)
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
3. **Double-click `setup.cmd`** in this folder. It installs the packages and asks for the address of the
   backend API (`https://...`, the value of `AZURE_API_URL` in GitHub) and for the token.

The token is encrypted by Windows, so only your Windows account on this computer can read it. It is the only
secret that is saved. One machine token belongs to one property.

## Use

| File | What it does |
|---|---|
| `start.cmd` | Runs the service in a window. You see there what happens with each camera. |
| `status.cmd` | Shows the connection to the backend and the state of every camera |
| `stop.cmd` | Ends everything: all camera connections are closed. A service that hangs is ended after 25 seconds. |
| `setup.cmd` | Again, when the address or the token changes (stop the service first) |

- **Only one copy** can run on a computer. A second `start.cmd` says so and ends.
- **Do not run the simulator for the same property at the same time.** `backend/scripts/onprem_simulator.py`
  without options also reports camera status, and the two would overwrite each other. Single commands such as
  `--send-events` are fine.
- Switch off sleep mode while you present: a sleeping laptop reports nothing.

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
- **Sound is never requested** from a camera.

**Secrets:** camera addresses and passwords come from the backend and stay in memory. They are never written to
a file or the log. Files are in `%LOCALAPPDATA%\SecureVision\OnPrem`: `onprem.log` (up to 4 files of 1 MB),
`address.txt`, `token.bin` (encrypted) and, while it runs, `status.json` with camera names and states.

## Where the AI plugs in

`securevision_onprem/detection.py`. Write a class with the two methods of `Detector` and return it from
`create_detector()`. It gets a `Picture`: the image (as OpenCV uses it), the time, and the camera's AI switches,
sensitivity and zones, but never its address or password. It always gets the newest picture, so slow AI cannot
hold up a camera. Without a detector, pictures are not even decoded.

## Tests

No real camera is needed: a local RTSP server ([MediaMTX](https://github.com/bluenviron/mediamtx)) plays the
cameras with generated video, and a small web server plays the backend.

```bash
cd onprem
uv sync
uv run python scripts/get_mediamtx.py     # once; checks the official checksum
uv run pytest
uv run ruff check .
uv run mypy securevision_onprem scripts tests
```

One more test runs the service against the real backend code. It uses only the local Docker test database,
never `backend/.env`, and needs the backend's own `.venv` (`uv sync` in `backend`):

```bash
docker compose -f ../backend/docker-compose.test.yml up -d
uv run pytest -m real_api -n 0
```
