# PCB Image 2-Point Scale Calibrator (EasyEDA Pro Extension)

<img src="./images/logo.png" width="96" alt="PCB Image 2-Point Scale Calibrator" />

[简体中文](./README.md) | [GitHub Releases](https://github.com/wangpeng3177/easyeda-image-scale-calibrator/releases)

An EasyEDA Pro extension that rescales imported reference images in PCB or Footprint documents to exact **1:1 physical dimensions** in one click by picking any two known reference points on the image.

## Features

- **Supports Both Image Types**: Works with both embedded bitmap/color-silkscreen objects (`PCB_PrimitiveObject`) and traced vector images (`PCB_PrimitiveImage`), with automatic deduplication and layer/filename display.
- **Canvas Click-Follow & One-Click Locate**: Clicking an image on the canvas automatically selects it in the panel; click **定位 (Locate)** to select and zoom directly to any listed image.
- **Fast Canvas Point Picking**: Hover over reference point 1 and press **`F2`**, then hover over point 2 and press **`F2`** (`F7` / `F8` to re-pick point 1 / point 2 individually; `Alt+Q` also supported), with live canvas cursor readout and visual crosshair markers.
- **Line / Dimension Fallback**: Optionally draw and select a temporary PCB line or dimension and click **读取选中直线** to import its endpoints directly.
- **Flexible Calibration Modes**: Supports `mm` / `mil` / `inch`, distance / `ΔX` / `ΔY` basis, uniform or single-axis (`X` / `Y`) stretch, `Point 1` / `Center` / `Top-Left` anchor, optional post-calibration lock, and single-step `Ctrl+Z` undo.

## Installation

1. Download the `.eext` package from [GitHub Releases](https://github.com/wangpeng3177/easyeda-image-scale-calibrator/releases) or the EasyEDA Extensions Marketplace.
2. In **EasyEDA Pro**, open **Advanced → Extension Manager...** → **Import**, and select the `.eext` file.
3. Open **图片校准 → 两点比例校准面板** from the PCB or Footprint top menu.

## Development

Requires Node.js `>= 20.17.0`:

```bash
npm install
npm test
npm run lint
npm run build
```

The packaged `.eext` file will be generated in `build/dist/`.

## License

[MIT](./LICENSE)
