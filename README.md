# Vitals OS for Windows and Mac

Your workday in its own window, with a small panel in the tray (Windows) or the menu bar (Mac): today's work, check-in, breaks, inbox and chats. For companies that use Vitals OS at https://app.vitalsos.ai.

## Install

Take the newest version from [Releases](https://github.com/Estate-Autopilots/pulse-companion/releases/latest).

- **Windows:** open `VitalsOS-…-windows-setup.exe`. If Windows says it protected your PC, choose More info, then Run anyway.
- **Mac:** open `VitalsOS-…-mac-universal.dmg` and drag Vitals OS into Applications. If the Mac does not open it the first time, go to System Settings, Privacy & Security and choose Open Anyway.

Sign in by approving a code in your browser. Updates come by themselves and keep you signed in. You can sign a device out in Vitals OS under Settings, Devices.

`VitalsOS-…-windows.msi` is for IT teams that install through device management. `SHA256SUMS.txt` lists the checksum of every file.

## What is in this repository

The source of the apps only: the computer app (`apps/desktop`), the phone app's shell (`apps/mobile`), the Chrome extension (`apps/chrome-extension`) and what they share. No server, no people's data, no keys. Some technical names still say Pulse, the product's earlier name.

GitHub's machines build and test every version. A computer release is offered to installed apps only after the version before it has updated itself to it on a real Windows and a real Mac. Phone builds are a release of their own; installed phones get one only after an explicit promote step.

## Build

Node from `.nvmrc`, `corepack enable`, `pnpm install --frozen-lockfile`.

- Computer: `pnpm --dir apps/desktop run build`, then `pnpm --dir apps/desktop exec tauri build` on Windows or a Mac.
- Phone: `pnpm --dir apps/mobile exec cap sync`, then `gradle assembleRelease` in `apps/mobile/android` (Gradle 8.14, JDK 21), or Xcode with `apps/mobile/ios/App/App.xcodeproj`.
- Chrome: `node apps/chrome-extension/scripts/package.mjs vitals-chrome.zip`.

All rights reserved. See LICENSE.
