# The hub, as a release

This folder is a whole hub: the server (`hubd`), the page and its libraries (`hub/`), and starter documents
(`sample/`). It needs nothing installed and nothing from the internet: no Node, npm, git or compiler. It was made by
`release.sh` in the hub's repository (`klyle-11/cs-learning`); `VERSION` says from which commit.

There is one archive for each kind of machine. `hubd` only runs on the kind it was made for:

| Archive ends in | For |
|---|---|
| `aarch64` | a Raspberry Pi with a 64-bit system (Pi 3, 4, 5, Zero 2 W with 64-bit Raspberry Pi OS) |
| `armhf` | a Raspberry Pi with a 32-bit system, ARMv7 or later (Pi 2, 3, 4, Zero 2 W with 32-bit Raspberry Pi OS) |
| `x86_64` | an ordinary Linux computer |
| none of them | the first Raspberry Pi and the Pi Zero / Zero W (ARMv6): build `hubd` on the board, "Building on the board" below |

## Try it

```
./start.sh check      # every file is as released
./start.sh            # serves data/ (made from sample/ the first time) to the home network
```

It prints the address for other devices (`https://learner-servr.local:4321`), where to go to trust the hub on each
device once (`http://learner-servr.local:4321/trust`), and a pairing code for the first device.

If `release.pub` is in this folder, the release is signed: the archive came with a `.sig` file, and a hub installed
from it takes updates from a USB drive only when they are signed by the same maker ("A USB drive", below).

## Install it on a Raspberry Pi

1. Copy the archive to the Pi (a USB stick will do) and unpack it: `tar xzf hub-*.tar.gz && cd hub-*`
2. `sudo ./install.sh`
3. `install.sh` ends by printing a **setup code** and where the **setup card** is
   (`/var/lib/hub/state/setup-card.html`). Write the code down, or print the card: see "The first device".
4. On a phone on the same network, open `http://learner-servr.local:4321/trust` and follow it; when the reader asks
   for a pairing code, type the setup code.

From then on the hub starts with the Pi, and starts again three seconds after it stops for any reason, a power cut
among them. Nothing is typed again. What `install.sh` puts where is written at its top; the short of it:

- `/opt/hub`: the program (this release). The one before is kept as `/opt/hub.previous`.
- `/var/lib/hub`: `data/` (documents and notes), `state/` (the certificate authority and the paired devices),
  `workspaces/`. With `--data /somewhere/else` they go there instead: use it to keep them on a second disk.
- The hub runs as its own user, `hub`, and can write nowhere but its data.

The Pi is not renamed. The hub answers for the name `learner-servr.local` itself, on every network the Pi is on,
and says so in its log (`name: announced learner-servr.local at …`). If another machine on the network already has
that name, the log says which, and the hub takes the name within 30 seconds of that machine giving it up.

To move to a newer release: unpack it and run its `sudo ./install.sh` (it keeps the folder and the title chosen
before, which are in `/etc/hub.conf`), or use a USB drive ("A USB drive"). The data is never written over. To go back:
`sudo ./install.sh` from the older release, or by hand `sudo systemctl stop hub`, put `/opt/hub.previous` back as
`/opt/hub`, `sudo systemctl start hub`.

## The first device

A hub in a cupboard has no screen to read a pairing code from. So an installed hub that no device is paired with has
a **setup code**: twelve characters, like `ABCD-EFGH-JKLM`. It pairs one device. It does not run out: it can wait for
weeks. The first device that pairs with it uses it up; more devices are then added from that one (in the reader:
Settings, then devices, makes a ten-minute code for each).

The **setup card** is one page with everything the first person needs: the Wi-Fi network to join (a blank to fill
in), the address to open, the fingerprint to compare with what that page shows, and the code. Print it and hand it
over with the Pi. Keep it private until it is used: whoever has the code can pair one device. If it does not work for
the household, someone else used it: make a new one (below) and look at the paired devices in Settings.

- At install: `install.sh` prints the code and writes the card to `/var/lib/hub/state/setup-card.html`
  (`sudo cp` it somewhere to print it).
- Later, with no terminal (every phone lost, say): put in a USB drive that has a folder named `hub-setup`. The hub
  writes `setup-card.html` into it. If the last code was used, this is a new one.
- By hand: `sudo -u hub /opt/hub/hubd --setup-card /var/lib/hub/state/setup-card.html --state /var/lib/hub/state`

## A USB drive

An installed hub acts on a USB drive when it is put in. The drive says what it is for by folders at its top, which
anyone can make on any computer. A drive with none of them is left alone.

| Folder on the drive | What the hub does |
|---|---|
| `hub-backup` | Copies its documents, notes, paired devices and certificates into it. The newest three copies are kept. |
| `hub-import` | Adds the files in it to the hub's documents, at the same places (`hub-import/Books/a.pdf` becomes `Books/a.pdf`). Nothing already there is written over. |
| `hub-update` | Installs the newer release in it (the `hub-….tar.gz` for this kind of Pi **and** its `.sig` file), if it is signed by the maker of the release the hub runs. If the hub does not start with it, the release before is put back. |
| `hub-setup` | Writes a setup card for one new device into it ("The first device"). |
| `hub-restore`, with `hub-backup` beside it | On a hub **no device is paired with** (a replacement Pi, just installed): puts the newest copy in `hub-backup` in place of this hub's data. Phones that used the old hub reach this one with nothing to do. |

In the reader on any paired phone, Settings, then "status…" beside Hub, shows when the last backup was and the
last things drives did, with the hub's clock, disk and certificate (it says when one of them needs someone).

How to tell it worked, with no screen: the Pi's green light blinks evenly while the drive is in use and goes back to
its usual flicker when the drive can be taken out. Wait for that. Then, on any computer, read `hub-result.txt` on
the drive: the hub writes there, in sentences, what it did and what it did not, each time.

Good to know:

- **The backup is not locked.** It holds every document and note, and the keys by which phones know the hub. Keep
  the drive where you would keep the hub. Two drives, swapped now and then, one kept in another building, is the
  usual advice.
- A backup is read back from the drive before the hub calls it done. If the drive is too small it says so, after
  removing older copies to make room. Big libraries need big drives: a copy is as large as the documents.
- A restore by hand, onto a hub that has paired devices: `sudo /opt/hub/usb.sh --restore /media/…/the-drive`.
  What was there is not deleted: it is kept as `/var/lib/hub/data.before-restore-<time>` (and `state`, `workspaces`).
- Import does not take hidden files, links, or the hub's own `notes/` folder and `hub.json`.
- Format the drive as FAT32 or ext4. exFAT works only if the Pi's system has its driver (Raspberry Pi OS 12 does).
- `sudo ./install.sh --no-usb` makes the hub leave all drives alone. Anyone who can put a drive into the Pi can
  take a backup or get a setup card: where that is not wanted, use this, or keep the Pi out of reach.
- What it says as it works: `sudo journalctl -u 'hub-usb@*' -n 40`.

### Signing releases (for whoever makes them)

`./release.sh --new-key` once, on the computer releases are made on: it writes
`~/.config/hub-release/release-key.pem`. From then on `./release.sh` writes a `.sig` beside each archive and puts
`release.pub` inside. A hub installed from a signed release takes a USB update only when it is signed with that same
key. Keep the key private and keep a copy: without it, hubs already handed out cannot be updated by a drive (someone
has to run `install.sh` on them), and with it, anyone can make a release those hubs will install.

## Power cuts

What the hub does by itself:

- Every file it writes (a note, a setting, an upload, a paired device, a certificate) is on the disk, not only in
  memory, before the write counts, and takes its name in one step: a power cut leaves the old file or the new one,
  never half of one or an empty one.
- If the notes or the settings are damaged all the same (a failing card), they are put back from the newest earlier
  copy that can be read (the hub keeps the version before each write, and for the notes one a day for a week). What
  the damaged file held is kept beside them (`.notes.damaged-<time>.json`), never deleted. At most the last write is
  missing from the copy, and a phone that made it still holds it.
- The same for the list of paired devices, and for the certificate authority, which has a second copy in
  `state/backup/`: a damaged one is put back, the same authority, so no phone has anything to do.
- Each of these is said in the log, on a line beginning `recovered:`.

What is yours to do, because it is about the hardware:

- **Back up `/var/lib/hub` to a second medium now and then** (a USB stick: `sudo cp -a /var/lib/hub /media/…`). The
  copies above are on the same card as the originals, and a card that dies takes both. Above all `state/`: with the
  authority lost, every phone has to trust a new one by hand.
- **Prefer an SSD or a good second card for the data** (`sudo ./install.sh --data /mnt/ssd/hub`). SD cards wear out
  and are the part most likely to be damaged by cuts.
- A system partition that is read-only survives cuts best (Raspberry Pi OS: `sudo raspi-config`, Performance
  Options, Overlay File System). **Only with the data on another disk or partition** (`--data`): with the overlay on,
  everything written to the system card, `/var/lib/hub` included, is gone at the next restart.

## A home with no router: the Pi as the Wi-Fi network

```
sudo ./access-point.sh --name "Hub" --password "at least 8 characters" --country GB
```

Phones then join the network "Hub" and reach the hub on it at the same address as always. A phone will say the
network has no internet; it has to be told once to stay connected. `sudo ./access-point.sh --off` undoes it.
Raspberry Pi OS 12 (Bookworm) or later. See "What has not been tried".

## The clock

A Raspberry Pi keeps no time while it is off (the Pi 5 does, with its battery fitted). Without the internet it starts
again at about the time it was switched off, so after many cuts its clock runs behind. The hub's certificates carry
dates, and phones check them against their own clocks.

- The hub does not make a certificate authority or a certificate when the clock says a day before the hub's own
  program was made, or before its authority began: it says `clock says …` and, if it has a certificate from before,
  goes on with that one. Set the clock (`sudo date -s "2026-11-17 09:00"`, or connect the Pi to the internet once)
  and it carries on by itself.
- **The first start matters most**: the authority is made then, for ten years. Start a new hub once with the right
  time.
- It cannot tell a clock that is ahead, or one that is behind by less than that. For a hub meant to run for years,
  fit a clock module with a battery: a DS3231 on the I2C pins costs little. The usual steps on Raspberry Pi OS: add
  `dtoverlay=i2c-rtc,ds3231` to `/boot/firmware/config.txt`, restart, set the time once, `sudo hwclock -w`. On a
  Pi 5, fit the clock battery to its `BAT` connector instead. See "What has not been tried".

## Building on the board

For a Pi no archive is made for (ARMv6), or to check that the program is what its source says:

```
cd source && ./build.sh
```

It needs the board's own compiler (`sudo apt install g++ make`) and nothing else; mbedTLS's source is in `source/`.
It puts the new `hubd` in place of the one that came. Then `./start.sh` or `sudo ./install.sh` as above.

## What has not been tried

Written and tested without a Raspberry Pi at hand. Tried: each archive unpacked on its own and started (the Pi ones
through an emulator of the processor, `qemu`), every file a browser asks for served from it; the server's own tests
on the ARM programs through the same emulator; `install.sh` into a folder standing in for the system; the reader in a
browser against a release, with the server then stopped.

The setup code and card, the backup, restore, import and update were tried with folders standing in for the Pi's
system and for the drive (`server-cpp/test/setup.sh`, `server-cpp/test/usb.sh` in the repository).

Not tried, and to be tried on a real Pi before a hub is handed to anyone:

- **A USB drive put into a Pi at all.** That the system hands the drive to the hub (a udev rule and
  `hub-usb@.service`), that it mounts FAT32, exFAT and ext4 drives, the light, a large backup onto a slow stick,
  pulling the drive out half way, an update and its roll back through systemd.

- `install.sh` on Raspberry Pi OS itself: the service starting at boot and after the plug is pulled.
- The name `learner-servr.local` found by an iPhone and an Android phone when answered by the hub on a Pi (it is
  answered correctly to test questions on Linux; phones differ).
- `access-point.sh` at all: it has never been run. Whether phones stay on a network with no internet.
- The clock module steps.
- Pulling the plug during writes, many times, on an SD card.
- `source/build.sh` on an ARMv6 board, and how long it takes there.
- Speed: how long a phone waits for a secure connection on the slowest boards.

## Licences

The hub's own code and its document engine are the author's. What is carried inside this release from others, with
each one's licence in `LICENSES/` (versions in `LICENSES/VERSIONS.txt`): mbedTLS, cJSON, PDF.js, marked, DOMPurify,
highlight.js, Tesseract.js and its English model, and the typefaces.
