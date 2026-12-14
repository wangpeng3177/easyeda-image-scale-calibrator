# Changelog

## 1.0.7 (2026-12-14)
- Added two-point calibration demo GIF (`images/demo.gif`) to `README.md` and `README.en.md`.
- Removed HTML tags from `README.md` and `README.en.md` to use pure Markdown syntax for EasyEDA Extensions Marketplace compliance.

## 1.0.6 (2026-12-12)
- Fixed duplicate point picks when pressing `F2` / `Alt+Q` (added async in-flight mutex, 350ms post-completion cooldown, `e.repeat` guard, `reqId` RPC/MessageBus deduplication, and coincident-point protection when cursor has not moved from Point 1).
- Fixed missed point picks by syncing `panelOpen` on live IFrame actions, forcing stale shortcut cleanup on reopen/upgrade, and reusing cached image geometry during picking for instant response.

## 1.0.5 (2026-12-12)
- Fixed "读取选中直线" failing on graphic straight lines / polylines (`PCB_PrimitivePolyline`, e.g., lines drawn on Document/Silkscreen/Mechanical/Board Outline layers) and added support for `Arc` traces.
- Added smart diagnostics when closed rectangles/circles or unsupported primitives are selected.
- Extended optional post-calibration deletion ("校准后删除参考图元") to support `Polyline`, `Line`, `Arc`, and `Dimension`.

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
