<p align="center">
  <img src=".github/readme/banner-en.png" width="100%" alt="Capivarii: your games, your friends, one button. Six covers of made-up capybara games.">
</p>

<p align="center">
  <a href="https://github.com/LuccasHenrique1/Capivarii/releases/latest"><img src=".github/readme/btn-download.png" height="54" alt="Download"></a>
  &nbsp;
  <a href="https://cdn.jsdelivr.net/gh/LuccasHenrique1/Capivarii@v0.4.0/.github/readme/capivarii.mp4"><img src=".github/readme/btn-watch.png" height="54" alt="Watch the video"></a>
</p>

<p align="center">
  <a href="README.md">Português</a> · <strong>English</strong><br>
  <sub>Free · open source · Windows 10 and 11 · Linux · no ads</sub>
</p>

**Capivarii** puts the games of all your emulators on one console-like screen. When your friends show up, it opens the same game on everyone's PC. The app speaks Brazilian Portuguese and English.

## 👑 Squad: from "wanna play?" to playing

<p align="center">
  <img src=".github/readme/squad.gif" width="840" alt="Two friends join the squad, suggest games, vote, and a 3, 2, 1 countdown opens Capivara Kart">
</p>

1. **Invite** whoever is online.
2. **Vote.** Each person suggests a game from their own library.
3. **Open.** Whoever wears the crown presses one button, and Capivarii counts 3, 2, 1.

Before the countdown, it checks that everyone has the same version of the game and sets up any missing emulator.

<p align="center">
  <img src=".github/readme/pcs.gif" width="100%" alt="Three Capivarii screens side by side count down and open the same game together">
</p>

**Done playing?** The controller's Home button, or <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Home</kbd>, lets you leave together or alone. Where the emulator has save states, the game is saved first.

## 📦 The box really opens

<p align="center">
  <img src=".github/readme/box.gif" width="760" alt="The game's 3D box opens, shows the disc and turns with the mouse">
</p>

## 📺 Wii U: one person opens it, everybody plays

On Wii U, only the host needs the game. Capivarii opens Cemu through Steam, and friends join that screen with Remote Play Together, each with their own controller. No Steam account? The Steam Link app works too.

## 🎮 What you can play

| Console | Emulator | With friends |
| --- | --- | --- |
| Switch | Eden | ✅ Room, up to 8 |
| Nintendo 3DS | Azahar | ✅ Room, up to 8 |
| GameCube and Wii | Dolphin | ✅ Netplay, up to 4 |
| Nintendo DS | melonDS | ✅ LAN, up to 8 members, or the host + 1 guest |
| PSP | PPSSPP | ✅ Ad hoc, up to 8 members |
| Wii U | Cemu | ✅ On the host's screen, through Steam, up to 4 |
| PlayStation 2 | PCSX2 | This PC only |
| Game Boy Advance | mGBA | This PC only |

The real limit is the game's own, and each game's label shows it.

> [!NOTE]
> The squad and Wii U are new in 0.4.0. The squad has been tested with several copies of the app on one PC, and testing between two PCs is only starting. Wii U with friends is experimental: on Linux the real Steam has opened a game through the app, but inviting a friend is still untested. The Linux version is new too. If something fails, [tell us what happened](https://github.com/LuccasHenrique1/Capivarii/issues).

- **Everyone needs their own copy of the game**, in the same version. On Wii U, only the host does.
- **Wii U uses the host's Steam** and a free third-party program, [RemotePlayWhatever](https://github.com/Casual-Gamer8001/RemotePlayWhatever). Capivarii asks before downloading it. Friends come in through Steam or the Steam Link app.
- **One click is still needed** inside Eden, Dolphin, Azahar and melonDS to connect. Home shows where, with the fields already filled in.
- **Eden and Cemu have no save states**, and PPSSPP refuses them while connected. Capivarii reminds you to save in the game.
- **Guests can't play PSP**, because the PCs have to reach each other directly.
- **Dolphin between Linux and Windows:** the app downloads a different version on each, and netplay usually wants the same one. Agree on one and pick it in **Settings › Emulators**.

## 💾 Install

### Windows

1. Open the [latest release](https://github.com/LuccasHenrique1/Capivarii/releases/latest) and download **one** file: **Setup** installs it, **Portable** just runs.
2. If you see **"Windows protected your PC"**, click **More info → Run anyway**. The app has no digital signature.
3. Pick your games folder. Your files stay where they are.

### Linux

For 64-bit PCs (x86-64). From the [same page](https://github.com/LuccasHenrique1/Capivarii/releases/latest), download **one** file:

- **AppImage**: runs on any distribution and updates itself. Allow it to run, then open it:

  ```bash
  chmod +x Capivarii-*.AppImage
  ./Capivarii-*.AppImage
  ```

- **.deb**: for Debian, Ubuntu and their relatives.
- **.tar.gz**: unpack it and open `capivarii`.

If the AppImage complains about **FUSE**, install `libfuse2` (`libfuse2t64` on Ubuntu 24.04 or newer) or use the `.deb`.

- **Wayland:** the emulators run through XWayland, which most systems include. That is how the app saves, closes the game and hears <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Home</kbd>.
- **Keyring:** invitations and the network token are kept in the system keyring (gnome-keyring or KWallet). Without one, the app cannot keep them.
- **Your controller settings stay:** the app only sets up an emulator that has no settings yet.
- **The Flatpak Steam does not work** for Wii U with friends. Use your distribution's.

> [!IMPORTANT]
> Capivarii **includes no games, BIOS or keys**, and never shows where to download them. Only use copies you have the right to use.

## 🤝 First time with friends

**One person looks after the network, once:** go to **Settings › Online** and set yourself up as the network owner. Then open **Friends**, invite a new friend and send the message.

**Whoever got the invitation:** install Capivarii, paste the code, sign in with your own account and click **Accept** on the pages the app opens.

<p align="center">
  <img src=".github/readme/setup.png" width="840" alt="The Getting online screen, in Portuguese, with four steps: install Tailscale, sign in, use the invitation, join the squad">
</p>

The connection uses [Tailscale](https://tailscale.com), which Capivarii installs and sets up (on Linux, it shows you the command to install it). Its free plan has room for 6 members. Guests are unlimited: they play, vote and lead, while a member hosts.

## 🛠️ Build it

```powershell
git clone https://github.com/LuccasHenrique1/Capivarii.git
cd Capivarii/app-desktop
npm ci
npm start
```

More in the [desktop README](app-desktop/README.md) (Portuguese). Found a problem? [Open an issue](https://github.com/LuccasHenrique1/Capivarii/issues).

## 🧡 Credits

Capivarii grew out of **[Emufii](https://github.com/jojodogm-ctrl/emufii)**, by jojodogm-ctrl and contributors, and the desktop version by **[Noobiez16](https://github.com/Noobiez16)**. It is a separate project, not affiliated with the Emufii team.

- **Player counts:** GameTDB, libretro-database (CC BY-SA 4.0), titledb (MIT) and Wikidata (CC0). [Details](licenses/PLAYERS-DATA.txt).
- **3D models:** Emufii contributors, Grab3D (CC0), satchii_ (CC BY 4.0), Cutlass Digital (CC BY 4.0), HippoStance (CC BY 4.0) and jmsaltzman (CC0). The DS case is based on photographs by Multicherry (CC BY-SA 4.0). [Full credits](android-3.0/project/shared/physical-media/assets/LICENSES.md).
- **Typeface:** [Rounded M+](licenses/ROUNDED-MPLUS-OFL.txt) (OFL 1.1).
- **Emufii's Android code** is still in this repository, with its [original notices](NOTICE.md).

**License:** [GNU AGPL-3.0](LICENSE).

<sub>The games and covers in the pictures are made up and were drawn for this page. The squad scenes were recorded in test mode, with three copies of the app on one PC. Console and emulator names belong to their owners and only say what is compatible.</sub>
