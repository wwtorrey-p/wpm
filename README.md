# Water Pump Monitor

ESP32-S3 firmware and web UI that monitors a Franklin Electric SubDrive/MonoDrive Connect pump controller and enforces a progressive back-off after faults.

## Overview

The well recovers only about 50 gal/day, but a single demand pumps roughly 600 gal. The drive's own restart delay (Underload "Off Time") is too short, so this device gates the float's call-for-water loop and applies its own back-off:

- Any drive fault (Alarm relay) opens the float loop and starts a back-off. The first back-off is user-set (default 48 h), and each further fault doubles it up to a cap (default 30 days).
- If a pump call runs continuously for the maximum run time (default 10 minutes), the float loop opens and a separate run-limit back-off starts (default 24 hours). This limit can be disabled by setting it to 0. A drive fault always takes precedence over the run-time limit.
- When a back-off ends, the pump is allowed to run again.
- The first time the pump stops with no fault, the back-off resets to the initial value.
- The pump can also be disabled manually, and the back-off can be reset or ended early.
- **Add Water** in the top-level menu increases the capacity estimate by a configurable amount (default 210 gal).
- The device logs calls for water, faults, recoveries and run time, and estimates gallons pumped (run time x configured gal/min).

The device is reachable over Wi-Fi only, using HTTPS with a login.

Status: the firmware and web UI build and run on the board. The bench tests below and the drive wiring have not been done yet. Bench-test with jumpers first.

## Hardware

Board: Lonely Binary ESP32-S3 N16R8 with the PinPulse shield (LED shield only, no I/O).

| Signal             | GPIO | Connection                                                                                                                                                                                                                       |
| ------------------ | ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Run sense          | 5    | Drive System Run relay dry contact between GPIO and GND (internal pull-up; closed = running)                                                                                                                                     |
| Alarm sense        | 15   | Drive System Alarm relay dry contact between GPIO and GND (closed = fault)                                                                                                                                                       |
| Float gate control | 6    | Drives the relay module's 3.3 V-compatible input. Its NC contact is in series with the float's call-for-water loop. Low = relay off = contact closed = float signal passed. High = relay energized = contact open = pump blocked |
| Status LED         | 48   | On-board WS2812                                                                                                                                                                                                                  |

The float is normally open and closes when water is needed. Put the relay's COM and NC contacts in series with the existing float/pressure-sensor input loop. With the relay de-energized, NC passes the float signal; when the relay is energized, the loop opens and the pump cannot receive a call for water. If the ESP or relay module loses power, NC closes and the float loop remains available.

- The Run and Alarm relay contacts are rated 5 A at 250 VAC / 30 VDC. Use only these low-voltage terminals. Do not switch mains with the ESP.
- GPIOs 15, 5 and 6 were chosen as free pins on the screwless base. Check them against your wiring, and avoid GPIO 35-37 (octal PSRAM), strapping pins and the USB pins.

Status LED (dim): red = alarm, blue = running, amber = back-off, white = disabled, green = idle/armed.

### Schematic

```
 SubDrive / MonoDrive Connect                              ESP32-S3
 (low-voltage control terminals)                           (PinPulse shield)

  SYSTEM RUN RELAY (dry contact)
    COM ──────────────────────────────────────────────────── GND
    NO  ───────────────────┬────[ 220 R ]──────────────────── GPIO 5  (internal pull-up)
                           └────||── GND   (optional 100 nF)

  SYSTEM ALARM RELAY (dry contact)
    COM ──────────────────────────────────────────────────── GND
    NO  ───────────────────┬────[ 220 R ]──────────────────── GPIO 15 (internal pull-up)
                           └────||── GND   (optional 100 nF)

  Existing float / pressure-sensor call loop          Relay module (3.3 V logic input)
    Loop terminal A ───── FLOAT (NO) ───── COM        VCC ───── 5V
                                             NC ────── GND ───── GND
                                                      IN  ───── GPIO 6
    Loop terminal B ─────────────────────────────── pressure-sensor input
```

Notes:

- The relay contacts are isolated from the ESP and are only inserted in series with the existing float/pressure-sensor loop. Do not connect that loop to ESP GND or to the relay module's power wiring.
- Run and Alarm each pull their GPIO to GND when the contact closes. The resistor and capacitor are optional filtering for long cable runs.
- Use a relay module with an opto-isolated or transistor driver and a flyback diode, and confirm its input works at 3.3 V. For the pictured module, power VCC from 5 V, set the trigger jumper to **High**, and connect IN to GPIO 6. GPIO 6 low leaves the relay de-energized with NC closed (pump allowed); GPIO 6 high energizes it and opens NC (pump stopped).
- Check the coil voltage printed on the relay. A 5 V coil is powered from the 5V pin and a 3.3 V coil from 3V3.
- Use the relay's COM and NC contacts, not NO. The relay is energized only when the pump is disabled or in back-off, and with the relay unpowered the contact is closed so the float can call for water.

## Initial dev setup

1. Install VS Code and the **PlatformIO IDE** extension. It downloads the ESP-IDF toolchain on first build (several hundred MB, takes a few minutes).
2. Install **Node.js** LTS (`winget install OpenJS.NodeJS.LTS`) for the web UI.
3. Optional, for host unit tests: a C++ compiler on PATH (for example MinGW-w64 via MSYS2).
4. The Wi-Fi network is entered over the serial port the first time the device runs (see *Wi-Fi setup* below). Nothing about the network is stored in the source or in the firmware image. The network must be 2.4 GHz.
5. Connect the board with **one cable, on the CH340 (UART) USB connector**. It handles uploads, the serial log and power. `platformio.ini` sets `upload_port` and `monitor_port` to `COM5`. Change them if your port differs (`pio device list`). The native USB connector (VID:PID 303A:1001, usually COM3) re-enumerates on reset and breaks uploads, so leave it unplugged.

## Build and load the firmware

In a terminal (`$pio` is the path to `pio.exe`, normally `$env:USERPROFILE\.platformio\penv\Scripts\pio.exe`):

```powershell
# 1. Build and upload the firmware. This also builds the web UI (web/ -> data/) and embeds it.
& $pio run -e esp32s3 -t upload

# 2. Open the serial monitor. On a new device it asks for the Wi-Fi network (see Wi-Fi setup below).
#    Look for "connected, https://<ip>/"
& $pio device monitor
```

There is no separate filesystem upload: the web UI is embedded in the firmware image, so one image carries everything. `tools/build_web.py` runs `npm install` (first time only) and `npm run build` before each firmware build, then writes the built files into `src/generated/web_assets.cpp` (git-ignored) as plain C++ arrays, so Node.js must be on the PATH of the terminal that runs PlatformIO. If the UI build fails and `data/` already exists, the build continues with the existing files.

### PowerShell build and release checks

Run `.\build.ps1` from PowerShell, or provide one or more tasks:

```powershell
.\build.ps1 -Task Build                # ESP32-S3 firmware and embedded UI (default)
.\build.ps1 -Task Web,Test             # UI build and native unit tests
.\build.ps1 -Task Security             # audit, static analysis, secrets, configuration
.\build.ps1 -Task Release              # firmware, tests, and all security checks
.\build.ps1 -Task Release -RequireHardenedConfig
```

If Windows PowerShell blocks script execution, use PowerShell 7 (`pwsh`) or follow your organization's approved execution-policy setup.

Individual security tasks are `Audit`, `Analyze`, `Secrets`, and `Config`. The script runs selected tasks in a fixed order, reports each result, and exits nonzero if any task fails or a required tool is missing. It does not upload or flash the board. Firmware builds through the script fail if the web build fails rather than falling back to existing assets. Run `npm ci` in `web/` beforehand if a clean installation matching the lockfile is required; the script does not reset existing dependencies.

PlatformIO must be on PATH or installed at `%USERPROFILE%\.platformio\penv\Scripts\pio.exe`; Node.js/npm is needed for firmware and web builds and the audit. Native tests need a host C++ compiler. `Analyze` runs PlatformIO's configured static analyzer and fails on medium or high findings; PlatformIO may need to download the analyzer. `Audit` runs `npm audit --audit-level=moderate`, including development dependencies, and sends dependency information to the configured npm registry. It covers the web package lockfile, not ESP-IDF or PlatformIO packages. Review firmware platform and component versions against Espressif advisories separately.

If PlatformIO reports that Cppcheck failed without details, rerun `pio check -e esp32s3 --fail-on-defect medium -v`. With the current toolchain, Cppcheck can report syntax errors in the ESP toolchain's C++ headers; an analyzer failure is not a clean scan.

Install Gitleaks and put it on PATH for `Secrets`. It scans all local Git refs and the working directory, including ignored files such as dependencies and build outputs; findings are redacted in its output. It does not scan remote refs that have not been fetched. Consider the scan scope and runtime before using it on a populated build tree.

`Config` checks the generated `sdkconfig.esp32s3` for Secure Boot and flash encryption. It warns if either is disabled or absent; `-RequireHardenedConfig` makes those warnings fail the task. The config must already exist when running `Config` or `Security` alone; `Release` builds first. This is not a device security certification: verify the actual device eFuses, provisioning, TLS, authentication, OTA update protections, and deployment requirements separately. Do not enable Secure Boot or flash encryption without following Espressif's provisioning and recovery guidance.

Settings, counters and the event log live in the NVS partition, so flashing does not erase them.

**First flash after moving to the OTA layout.** The partition table now has two app slots (`ota_0`, `ota_1`) plus `otadata`, replacing the old `factory` and `spiffs` partitions. Flash it once over USB with `upload`. The NVS partition keeps the same address, so stored settings survive. To turn on rollback, delete the generated `sdkconfig.esp32s3` once before that build so the new default in `sdkconfig.defaults` is picked up.

Editing `platformio.ini` makes PlatformIO rebuild everything. To change the port without that, pass it on the command line (`--upload-port COM5`), or flash the last build with `-t nobuild -t upload`.

UI development without hardware:

```powershell
cd web
npm run dev                                  # fake device API (web/mock-api.js), hot reload
$env:DEVICE_URL="https://<device-ip>"; npm run dev   # or proxy to a real device
```

With the fake API, `curl -X POST localhost:5173/api/control -d '{"action":"fault"}'` switches the dashboard into the back-off view.

Host unit tests for the back-off logic (needs a compiler):

```powershell
& $pio test -e native
```

Notes:

- If the upload cannot connect, hold BOOT, tap RESET, release BOOT, and retry.
- `platformio.ini` passes `-DPROJECT_VER=0.1.0` so the build works in a repo with no commits.
- The monitor holds the serial port. Stop it (Ctrl+C) before uploading.

## Updating the firmware over Wi-Fi

After the first USB flash you can update over Wi-Fi from the UI:

1. Build the firmware (`& $pio run -e esp32s3`). The image is `.pio/build/esp32s3/firmware.bin`.
2. In the app, open the menu, then *Settings*, and find **Firmware update**. It shows the running version and build time.
3. Choose `firmware.bin` and press *Upload and restart*, then confirm.
4. The device checks that the file is an app image for this project, writes it to the idle slot, validates it, switches slot and restarts. The page reloads when the device is back.

### PowerShell command-line client

If the UI is unavailable, open PowerShell 7 (`pwsh`) in the project root and provide the device's IPv4 address and dashboard credentials:

```powershell
$cred = Get-Credential
$ip = '192.168.1.63'  # replace with the device's IP
```

Read status, settings, or another GET API endpoint:

```powershell
.\scripts\wpm-cli.ps1 -Ip $ip -Credential $cred -Command Get
.\scripts\wpm-cli.ps1 -Ip $ip -Credential $cred -Command Get -Endpoint '/api/settings'
.\scripts\wpm-cli.ps1 -Ip $ip -Credential $cred -Command Get -Endpoint '/api/flo/usage?days=7&interval=1d'
```

To update settings, supply only the values you want to change. This example changes the pump rate and run limit:

```powershell
.\scripts\wpm-cli.ps1 -Ip $ip -Credential $cred -Command SetSettings -Settings @{ gpm = 5; maxRunM = 10 }
```

To update firmware, build first and upload only if the build passes:

```powershell
.\build.ps1 -Task Build
.\scripts\wpm-cli.ps1 -Ip $ip -Credential $cred -Command Firmware
```

`Get` defaults to `/api/status`; `-Endpoint` accepts other `/api/` paths and query strings. `SetSettings` uses the API's PUT method; setting names are case-sensitive, values must be numeric, and the device validates their ranges. `Firmware` defaults to `.pio\build\esp32s3\firmware.bin`; use `-File <path>` to select another image. It uploads and restarts the device but does not wait for it to come back; retry a status request after the restart. See the safety notes below before uploading.

HTTPS certificate verification is enabled by default. Install and trust a device certificate valid for its IP (see [Using the app](#using-the-app)), or, only on a trusted network, add `-SkipCertificateCheck` to the desired command. This disables server identity verification:

```powershell
.\scripts\wpm-cli.ps1 -Ip $ip -Credential $cred -Command Get -SkipCertificateCheck
```

Run the CLI's focused tests with `pwsh -NoProfile -File .\test\test_wpm_cli.ps1`.

Behaviour and safety:

- The upload needs a signed-in user and runs over HTTPS. It is refused while the pump is running, so a call for water is not interrupted.
- The restart drops the relay, so the float loop is available while the device is down (see the NC wiring note). A back-off is not enforced during the restart.
- Rollback: a new image must get a Wi-Fi address, start the web server and run for 30 s before it marks itself valid. If it does not, or it resets before then, the bootloader returns to the previous firmware. A new image that stays up but never gets online restarts itself after 5 minutes, which also rolls back.
- Rollback needs `CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE` (set in `sdkconfig.defaults`; delete the generated `sdkconfig.esp32s3` once so it takes effect).
- The version shown is `PROJECT_VER` from `platformio.ini`, plus the build date and time, so you can tell builds apart. Change `PROJECT_VER` to label releases.

## Wi-Fi setup

The network name and password are entered over the serial port and stored in flash. They are never compiled in.

- **First run:** if no network is saved, the device asks for one in the serial monitor (`& $pio device monitor`, 115200 baud). If a network is already saved, it does not ask.
- **Change the network:** hold the **BOOT** button for 2 seconds while the device is running. The status LED turns purple and the prompt opens. Leave the network name empty, or stop typing for 60 s, to cancel and keep the current network.
- **Test before saving:** the new network is tried for up to 30 s. It is saved only if the device gets an IP address. If it fails, the prompt says why (for example wrong password or network not found), nothing is saved, and you are asked again. If a network was already saved, the device reconnects to it in the meantime.
- Typed passwords are shown as `*`. A WPA2 password needs at least 8 characters, and an empty password means an open network.
- The pump keeps being controlled while the prompt is open. The web page is unavailable while a new network is being tested.
- To forget the network entirely, erase the flash (see Limitations), which also clears all other settings.
- Holding BOOT while resetting the board enters the USB download mode instead. Only hold it while the device is already running.

## Using the app

Open `https://<device-ip>/`. The IP is printed in the serial log when Wi-Fi connects and is also listed in your router. The certificate is self-signed, so the browser shows a warning. Accept it once (Advanced, then continue). To remove the warning, open Settings, then Certificate, enter the device's fixed IP (for example `192.168.1.63`) and choose "Create new certificate". The device restarts. Accept the warning once more, then download `/cert.crt` and install it. On Windows, run in an administrator shell `certutil -addstore -f Root water-pump-monitor.crt`, or double-click the file, choose Install Certificate, Local Machine, Trusted Root Certification Authorities. Restart the browser and use `https://<that-ip>/`. A new certificate has a new key, so reinstall it on each client, and recreate it if the IP changes.

Sign in on the login screen as `admin` / `admin`, then change the login right away (the UI warns while the default is in use). The username can be changed on the Settings page; passwords must be at least 6 characters and not `admin`. The login is also used for the Moen Flo cloud (see Limitations). The UI keeps the credentials for the browser tab only and sends them with each API request.

Dashboard (dark theme, phone friendly):

- **Title bar:** the title on the left and a menu (hamburger) on the right.
- **Status card:** two large icons, *Control* (Enabled, Disabled, Backoff) and *Pump* (Off, On, Fault), then an *Estimated capacity* gauge with ticks at the low and high levels. Pump shows Fault whenever the drive alarm relay is active; otherwise it shows On or Off from the run relay. When the alarm clears during a back-off, Pump returns to On or Off while Control remains in back-off until the retry time. Tap the Control icon to disable (when Enabled), enable (when Disabled) or end the back-off (when Backoff, after a confirmation). Metrics include the estimated well production today and its 7- and 30-day averages against the target. "Gallons this demand" and "Demand runtime" count up while the pump runs and keep their last values after it stops, until the next pump start resets them. They are not saved across a reboot.
- **Capacity graph:** estimated capacity (left scale, gal) and the 30-day average well production (right scale, gal/day), with a dashed target. The 7 / 30 / 90 day buttons change the displayed range, not the averaging window. Averages cover completed UTC days, including days with no recorded pumping, and exclude today; today's production is shown separately. If fewer days are available since the earliest stored pumping record, the dashboard shows that shorter period. A missing record may mean no pumping or missing data, so older averages can be incomplete. Capacity and well production remain separate: externally added water changes capacity, not well production.
- **Menu:**
  - *Settings*: initial and maximum fault back-off (hours), maximum continuous run time (minutes, default 10; 0 disables), run-limit back-off (minutes, default 1440), restart check delay (seconds, minimum 35), pump rate (gal/min, default 5), target (gal/day, display only), low and high capacity levels (gal), change password, and firmware update.
  - *Event log*: the last 100 events, newest first, with a *Clear log* button. Each pump start logs *Pump on*, and every stop logs *Pump off* with the run time and gallons pumped, whatever the cause (clean stop, fault or disable).
  - *Device Report*: generate a self-contained HTML snapshot on the device and either view it in a new tab or download it without opening it. The report includes current conditions, settings, network and hardware information, the retained event log, daily well production, and capacity history. It contains network details but no passwords; keep downloaded copies private. All report times are UTC. The report reflects the device's retained data (up to 100 events, 90 daily buckets, and 256 capacity samples), not an unlimited archive.
  - *Disable pump* / *Enable pump*: opens or closes the float gate. A back-off in progress is kept while disabled.
  - *Reset back-off*: returns to the initial duration and resumes immediately.
  - *End back-off now* (only during a back-off): resumes immediately but keeps the escalated duration.
  - *Sign out*.

States:

| State      | Float gate | Meaning                                                                                 |
| ---------- | ---------- | --------------------------------------------------------------------------------------- |
| Settling   | closed     | Float gate just closed; alarm ignored until the delay passes or the pump starts running |
| Armed      | closed     | Normal. An alarm triggers a fault and back-off, except an alarm already active when the pump starts during settling is ignored until it clears |
| Backoff    | open       | Waiting until the retry time                                                            |
| RunBackoff | open       | Maximum run time reached; waiting until the run-limit retry time                        |
| Disabled   | open       | Manually disabled                                                                       |

## Architecture

```
src/
  main.cpp        pins, NTP, 100 ms control loop, BOOT button, OTA self-confirmation
  wifi.*          Wi-Fi driver, saved network, serial setup prompt
  controller.*    pure state machine (no ESP dependencies, host-testable)
  app.*           owns controller, persistence, event log, daily history, credentials; mutex-guarded
  web.*           HTTPS server, Basic auth, JSON API, OTA upload, embedded UI files
  cert.*          generates and stores a self-signed ECDSA certificate on first boot
  storage.h       NVS blob helpers
  led.*           WS2812 status LED
web/              Preact + Vite UI; built into data/ and embedded in the firmware
tools/            build_web.py (pre-build step that builds the UI)
test/             Unity tests for the controller
```

Flash layout (16 MB): `nvs`, `otadata`, `phy_init`, and two 3 MB app slots `ota_0` and `ota_1`.

Data flow: the control loop reads the Run and Alarm GPIOs every 100 ms, calls `App::tick`, which runs `Controller::tick`, and then sets the float-gate relay GPIO from `Controller::auxClosed()`. HTTP handlers take the same mutex.

Controller details:

- Inputs are debounced (Run 0.5 s, Alarm 0.5 s). A Run drop is confirmed as a clean stop only after 3 s with no alarm, because the drive can drop Run slightly before raising Alarm.
- During settling, the controller ignores alarms until the restart delay expires or the pump starts. If the pump starts while an alarm is already active, that alarm is ignored for fault detection until it clears; the Pump tile still shows the sensed alarm.
- A new pump start resets the per-demand gallons and runtime, unless the pump restarted within the 3 s stop-confirm window. They are not reset by a stop, so the last run stays visible.
- **Capacity estimate** (0 to 2000 gal, `kMaxCapacityGal`). It rises by the pump rate (gal/min) while the pump runs and is corrected to a known level at two trusted moments, because the well has other water sources and the estimate drifts:
  - **Low level** (default 1400 gal) when the pump starts with no fault or back-off in play, meaning the state is armed. A start while the device is still settling (after boot, enable, or a back-off) does not count, nor does a restart within the 3 s stop-confirm window.
  - **High level** (default 1700 gal) when the pump goes from running to off without a fault, which is the same event that resets the back-off.
  - Both levels are settings; low must be below high and neither can exceed 2000. With nothing saved yet the estimate starts at the low level. Nothing lowers it while the pump is off, since outflow is not measured.
  - Capacity history: a sample is saved just before and just after each correction (so the graph shows a clean step), and every 10 minutes while the pump runs. Samples need the wall-clock time, so none are recorded before NTP syncs. The newest 256 are kept, written to flash about once a minute when there is something new.
- The back-off end is stored as a wall-clock epoch time. If the clock is not yet set after a reboot (NTP not synced), the device stays in back-off until it is, so it fails safe.
- The run-limit back-off expiry is also persisted across reboot and waits for the wall clock if needed.
- Float-gate relay output is low (the high-level-trigger relay is de-energized, NC closed, float signal passed) from the first instructions of `app_main`. Before that, during the bootloader, the pin floats and the float loop may be available briefly.

Persistence (NVS, namespace `pump`): settings, controller state (`persist`), the combined capacity estimate, capacity history and Flo checkpoint (`level`), event log (`events2`), 90 days of daily gallons (`days`), credentials (`cred`, salted SHA-256), and the TLS certificate and key. On upgrade, the level and Flo state are migrated from the existing `capacity`, `caphist` and `flo` keys without resetting them. The old keys are not kept up to date; downgrading to older firmware can therefore restore an outdated level. Structural changes are saved immediately and run-time counters about once a minute, to limit flash wear.

HTTP API (all `/api` routes require Basic auth):

| Method  | Path              | Purpose                                                 |
| ------- | ----------------- | ------------------------------------------------------- |
| GET     | `/api/status`   | Current state and counters                              |
| GET/PUT | `/api/settings` | Read or update settings                                 |
| POST    | `/api/control`  | `{"action": "enable" \| "disable" \| "reset" \| "skip"}` |
| GET     | `/api/log`      | Event log                                               |
| DELETE  | `/api/log`      | Clear the event log                                     |
| GET     | `/api/network`  | Wi-Fi connection info: IP, netmask, gateway, DNS, hostname, MAC, SSID, signal, channel |
| GET     | `/api/system`   | Hardware info: chip, temperature, uptime, reset reason, heap, flash, OTA slot, NVS use, Wi-Fi disconnects |
| GET     | `/api/history`  | Daily gallons                                           |
| GET     | `/api/capacity` | Capacity samples (`t`, `gal`), oldest first         |
| POST    | `/api/cert`     | `{"ip": "192.168.1.63"}` creates a certificate for that IP and restarts (409 while the pump runs) |
| GET     | `/cert.crt`     | Public. Downloads the current certificate for installing on a client |
| POST    | `/api/password` | `{"username": "...", "password": "..."}` (either one) |
| GET     | `/api/flo/usage` | Moen Flo consumption: `?days=7&interval=1d`, or an explicit range `?start=<epoch>&end=<epoch>&interval=1h` (`end` defaults to now; `1h` up to 7 days, `1d`/`1m` up to 93) |
| POST    | `/api/firmware` | Raw `.bin` body; installs it and restarts             |
| GET     | `/*`            | Static UI files (public; the login page needs them)     |

## Bench test (drive disconnected)

Wire the relay module (VCC to 5V, GND to GND, IN to GPIO 6, trigger jumper High) with a multimeter across COM and NC.

1. **Boot state:** with the board unpowered the contact (COM-NC) is closed, so the float signal can pass. After power-up the high-level-trigger input is held low, so the relay remains de-energized and the contact stays closed. Unplugging the board also closes it.
2. **Login:** sign in with `admin` / `admin`. A wrong password shows an error. Change the password and sign in again.
3. **Run sense:** touch a jumper from GPIO 5 to GND. The Pump tile shows On and the log records *Pump on*. Remove it, and the log shows *Pump off* with the run time and gallons, and the dashboard keeps those numbers.
4. **Fault and back-off:** touch GPIO 15 to GND. Within about a second the contact opens (relay energizes), Control shows Backoff, Pump shows Fault, and the log records a fault with a 48 h back-off. Use *End back-off now*, trigger again, and confirm the next back-off doubles (96 h, then 192 h). *Reset back-off* returns it to 48 h.
5. **Early fault:** within 60 s of boot, start the pump (GPIO 5) and then raise the alarm (GPIO 15). The fault is reported straight away.
6. **Manual control:** tap the Control icon or use the menu to disable and enable. The contact opens (relay energized) when disabled and closes when enabled.
7. **Reboot persistence:** reset the board during a back-off. It should come back in Backoff with the countdown kept and the contact open.
8. **Short back-off (optional):** set the initial back-off to 0.01 hours (36 s), trigger a fault, and confirm it ends by itself. Set it back to 48.

## Limitations and notes

- The drive does not report which fault occurred, so any alarm is treated the same.
- Gallons are an estimate (run time x gal/min), not a measurement.
- Flo corrections run automatically in a background task approximately every hour; the dashboard shows the latest result and last successful correction. Failures are retried after five minutes, and the pump control loop does not wait for Flo. The correction subtracts measured consumption since the last capacity reset (a call for water starting, or a clean stop) or last correction, up to the last whole hour that ended at least 30 minutes ago. Each hour is applied once; partial hours at a reset are prorated, so those portions are estimates. Until a known level is available there is nothing to correct from. Gaps over seven days are fetched in multiple batches. The level estimate can be stale between updates and during failures; a reset establishes a new level and anchor.
- Daily buckets use UTC. The browser displays dates in local time.
- Updates are over USB or Wi-Fi (see above). Images are not signed.
- The Wi-Fi password is stored in the device's flash (NVS) in plain text. It is not in the firmware image or the repository, but anyone with physical access to the board could read it. Flash encryption is not enabled.
- The self-signed certificate is generated once and kept in flash. Erasing flash makes a new one. The first-boot certificate has no address, so create one for your IP in Settings to make it installable. It is valid for that IPv4 address only.
- Static UI files are served without a login so the login page can load. All data is behind `/api`.
- The default login is `admin` / `admin`. Change it on first use. The username can be changed too (1-64 printable characters, no `:`).
- The same login is used for the Moen Flo cloud, so set it to your Flo email and password. The password is kept in flash in plain text (alongside its hash) so the device can sign in to Flo. Anyone with physical access to the board could read it; consider a separate Flo account with limited access. The Flo call is unavailable until the password has been changed from the default.
- To factory-reset stored data: `& $pio run -e esp32s3 -t erase`, then upload again.

## Troubleshooting

| Symptom                                                     | Check                                                                                                                       |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `Could not open COM3` on upload                           | Use the CH340 port (`upload_port` in `platformio.ini`); close the serial monitor                                        |
| Wi-Fi setup says "wrong password?" or reason 15             | Wrong password, 5 GHz-only or WPA3-only network, or MAC filtering                                                           |
| Wi-Fi setup says "network not found"                        | Check the name (it is case sensitive) and that the network is 2.4 GHz                                                       |
| No prompt appears in the monitor                            | The prompt only appears when no network is saved. Hold the BOOT button for 2 s to open it                                   |
| No IP in the log                                            | Wi-Fi not connected; see the disconnect reason in the log                                                                   |
| Blank page or 404                                           | The UI is embedded at build time. Make sure `npm run build` succeeded (check the build output) and re-upload the firmware |
| Firmware upload says "Not a firmware image for this device" | Upload `.pio/build/esp32s3/firmware.bin` from this project, not a bootloader or other `.bin`                            |
| Firmware upload says the pump is running                    | Try again when the pump is idle                                                                                             |
| Pump won't start after enabling                             | Float-gate contact wiring, trigger jumper on High, and the settle delay (60 s)                                              |
| Rebuilds everything when only the port changed              | Editing `platformio.ini` triggers a full rebuild; use `--upload-port` on the command line                               |
| Browser warns about the certificate                         | Expected for a self-signed cert; accept it once (see Limitations)                                                           |
| `MissingPackageManifestError` on build                    | Delete the half-downloaded folder in `~/.platformio/packages` and rebuild                                                 |
