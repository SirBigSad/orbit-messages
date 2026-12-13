# Orbit Messages

A one-handed texting app for Android in the Orbit style: chats on top, your favorite people on a thumb wheel in the corner, and a big send button under your thumb.

It isn't a separate texting service. Every text, photo and RCS feature goes through **Google Messages** on the same phone, the same way Google Messages for Web does. Orbit Messages is a new look and feel on top.

## Download

Every push builds the app on GitHub. Open **Releases**, tap the newest **OrbitMessages.apk** to download it, then open it to install. Updates install over the old version.

## First run

1. Keep **Google Messages** installed, set as your default texting app, with RCS chats on.
2. In Google Messages: profile picture › **Device pairing** › use **Google account pairing**.
3. Open Orbit Messages, tap **Sign in with Google**, and use the account Google Messages uses.
4. On your phone, Google Messages shows a few emoji. Tap the one Orbit Messages shows.
5. Allow notifications. In Settings, turn on **Keep the link running** so texts arrive in the background, and use **Silence Google Messages' alerts** so you don't get each text twice.

## What to know

- Your phone stays the hub, so it needs an internet connection.
- Google lets only one Messages for Web session be active at a time. If you open Messages for Web on a computer, Orbit Messages pauses until you tap **Use here**.
- This uses Google Messages' web connection, which Google doesn't officially offer to other apps. A Google change can break it until the app is updated.

## How it's built

- `engine/`: Go code that links to Google Messages using libgm from [mautrix-gmessages](https://github.com/mautrix/gmessages), built for Android with gomobile.
- `android/`: the Android app shell (Java): the window, Google sign-in, background link, notifications with Reply.
- `src/`: the screens (HTML, CSS, JavaScript).
- `tests/`: `node tests/check.js` checks the screens' logic. `python3 tests/shots.py` takes screenshots against a fake engine.
- `.github/workflows/build.yml`: builds the engine, the APK and the release.

## License

Orbit Messages includes mautrix-gmessages, which is licensed under the GNU Affero General Public License v3.0, so Orbit Messages is under the same license: <https://www.gnu.org/licenses/agpl-3.0.html>. The full source is in this repository.
