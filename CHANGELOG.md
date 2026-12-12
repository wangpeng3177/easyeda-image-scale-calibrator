# Changelog

## 1.0.4 (2026-12-12)
- Added original custom 1:1 extension icon (`images/logo.png`).
- Updated `README.md`, `README.en.md`, `CHANGELOG.md`, `package.json`, `.gitignore`, and MIT `LICENSE` for open-source and EasyEDA Extensions Marketplace release.

## 1.0.3 (2026-12-12)
- Fixed duplicate image entries when EasyEDA Pro returns embedded bitmap objects from both `pcb_PrimitiveObject.getAll()` and `pcb_PrimitiveImage.getAll()`.

## 1.0.2 (2026-12-12)
- Added automatic target switching when clicking an image on the PCB canvas.
- Added one-click **定位 (Locate)** button (`zoomToSelectedPrimitives`) and numbered size/position labels.

## 1.0.1 (2026-12-12)
- Fixed `showFollowMouseTip` crash (`window.event.clientX`) in EasyEDA Pro V4.1.126 by switching to safe toast notifications.
- Switched primary picking shortcuts to zero-conflict `F2` / `F7` / `F8` (keeping `Alt+Q` alias), added IFrame keydown bridge, live cursor coordinate readout, and compact no-scroll layout.

## 1.0.0 (2026-12-12)
- Initial release of PCB Image 2-Point Scale Calibrator.
