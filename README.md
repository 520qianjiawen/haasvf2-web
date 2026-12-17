# VF-2 Simulator

**English** · [日本語](README.ja.md) · [简体中文](README.zh-CN.md)

**[Open the simulator](https://haasvf2-web.vercel.app/)** · [Operator guide (Japanese)](docs/operation.md)

Simulate a Haas VF-2 three-axis vertical machining center in your browser. A virtual CNC controller connects the pendant keys, jog handle, and NC programs to a Three.js model of the machine and workpiece. Follow the active block and coordinates on the LCD as the table moves, the spindle turns, and each tool cuts the workpiece.

![VF-2 machine and control pendant at startup](docs/simulator.png)

**For learning and visualization only.** This independent project contains no official Haas software or machine firmware. NC command support and collision detection are limited. Do not use the simulator to operate a real machine or verify a program, cutting conditions, or machine safety. The examples are designed for the simulator’s default setup.

## Run your first program

Use a browser with WebGL 2 support. For offline use, open `VF-2-Simulator.html` directly in your browser. The standalone file needs no server or internet connection. To run from source, see [Development](#development).

The simulator starts powered on and homed, with a 160 × 100 × 32 mm aluminum block in the vise. The interface is in Japanese. The steps below include the labels you’ll see on screen.

1. Press the green **▶** button at the bottom left or **CYCLE START** on the pendant to run `O01001.nc`.
2. The camera moves to the tool tip. Press **FEED HOLD** to pause the feed and inspect the spindle and active block. Press **CYCLE START** to resume. Use the speed multiplier at the top right to change playback speed.
3. Watch T01 mill a pocket. The machine then switches to T02 and drills a hole at each corner.
4. When the program finishes, select **Top (上面)** and click the ruler icon. Click the pocket floor, then the uncut top surface. The readout should show a height difference of **5.00 mm**.

![Measuring the height difference between the pocket floor and the uncut surface](docs/measurement.png)

## Replace the stock

1. Open **Setup (段取り)** next to the camera controls in the 3D view.
2. Enter the width (X), depth (Y), and thickness (Z) in millimeters and choose a material. To start with a fresh block of the same size and material, keep the current values.
3. Select **Open vise (バイスを開く)**, then **Replace and clamp (交換して固定)**. This clears the previous cuts, measurement points, and program progress. To keep the current workpiece and its cuts, select **Close vise (バイスを閉じる)** instead.

**Replacing the stock preserves G54–G59 work offsets and tool offsets.** If you change the thickness, check the Z coordinate of the top center in **Setup**. For example, increasing the thickness from 32 to 40 mm puts the new top surface at Z +8 mm in the original G54 coordinate system. Use **OFFSET** on the pendant to adjust the work origin. The programmed toolpath keeps its original dimensions.

[Stock replacement and worked example (Japanese)](docs/operation.md#ワークを交換する)

## Controls

| Task | How to do it |
| --- | --- |
| Change the view | Choose **Machine (全体)**, **Inside (機内)**, **Cutting area (加工部)**, or **Top (上面)**. Drag to rotate, right-drag to pan, and scroll or pinch to zoom. |
| Change the stock | Use **Setup (段取り)** in the 3D view to set dimensions, choose a material, and operate the vise. |
| Enlarge the pendant | Click the expand button at the top right of the LCD, the keyboard icon in the 3D view, or the display or keys on the 3D machine. |
| Manage programs | Click the filename at the bottom left to select, create, or import a program. Click the pencil to edit it. You can also drop a supported NC text file into the simulator. |
| Jog or enter commands | Press **HANDLE JOG**, select an axis and increment, then drag the handle. In **MDI**, type a command and press **ENTER** to add a line. |
| View positions and set offsets | Press **POSITION** to cycle through coordinate displays. Press **OFFSET** to switch between tool and work offsets. Select a cell, enter a value, and press **ENTER**. |
| Preview a toolpath | Press **GRAPHICS**, then **CYCLE START** to preview the program on the LCD without moving the virtual axes. Press **F3** to toggle the 3D toolpath. |
| Pause, resume, or cancel | Press **Space** to hold the feed, **Ctrl + Enter** or **⌘ + Enter** to start or resume, and **Esc** to cancel or close a dialog. |
| Trigger an emergency stop | Press the red **EMERGENCY STOP** button or **Shift + Esc**. Press the virtual button again to release it, then press **RESET**. |

The [operator guide (Japanese)](docs/operation.md) covers power-up, homing, offsets, MDI, alarm recovery, supported commands, and simulation limits. You can also open **Help (操作ガイド)** at the top right of the simulator.

## Sample programs

| Program | What to watch for |
| --- | --- |
| [O01001](examples/O01001.nc) | T01 mills a pocket, followed by an optional stop (M01), a tool change, and four holes drilled with T02 using G81. |
| [O01002](examples/O01002.nc) | G83 peck drilling produces eight holes on a bolt circle. |
| [O01003](examples/O01003.nc) | The tool descends along a helix and cuts concentric grooves. |
| [O01004](examples/O01004.nc) | G42 D03 applies cutter compensation to a contour of lines and arcs. Change the diameter wear offset for T03 to compare toolpaths. |

## Development

Use Node.js 22.14 or later, npm, and a browser with WebGL 2 support.

```sh
npm ci
npm run dev
```

Open the local URL printed in the terminal. If the 3D view is slow, check that your browser has hardware acceleration enabled.

| Command | Purpose |
| --- | --- |
| `npm run build` | Type-check the project and build the static site in `dist/`. |
| `npm run preview` | Serve the built site from `dist/` locally. |
| `npm run standalone` | Create `release/VF-2-Simulator.html` with the code, fonts, sample programs, and license notices embedded. |
| `npm test` | Run unit tests for the CNC controller, pendant, offsets, and material removal. |
| `npm run format:check` | Check code formatting. |

The Playwright tests exercise both the web build and the standalone file in Chromium. Run the commands in order to save screenshots to `test-results/`.

```sh
npx playwright install chromium
npm run build
npm run test:browser
npm run standalone
npm run test:standalone
```

### Deploy to Vercel

[vercel.json](vercel.json) configures the Vite build and sets `dist/` as the output directory. [.vercelignore](.vercelignore) limits uploads to the files needed for the build.

Sign in with the Vercel CLI. From a fresh clone, run `vercel link` and select the existing project. Check which files will be uploaded with `--dry`, then deploy to production.

```sh
vercel deploy --prod --dry
vercel deploy --prod
```

## Project structure and references

The controller and the machine model are separate, following the architecture in the [original design notes](https://chatgpt.com/share/6b21fdee-a1dc-83e8-bd0a-c88eb78b26ff). The simulator generates the 3D model, pendant, and display in code.

- [src/cnc](src/cnc) handles coordinate transforms, NC parsing, motion planning, cutter compensation, machine state, and material removal. You can test it without a renderer.
- [src/panel](src/panel) implements the keypad, jog handle input, operating modes, program management, and LCD. The layout draws on the Haas manuals for the [control pendant](https://www.haascnc.com/service/online-operator-s-manuals/mill-operator-s-manual/mill---control-pendant.html) and [control display](https://www.haascnc.com/service/online-operator-s-manuals/mill-operator-s-manual/mill---control-display.html).
- [src/scene](src/scene) models the enclosure, spindle, tools, tool changer, vise, workpiece, and cameras. The geometry follows the [VF-2 specifications](https://www.haas.co.uk/machines/vf-2/) and [machine layout drawing](https://pub-aem.haascnc.com/content/dam/haascnc/pdp_feed/mld/vf-2_mld__1_2023.pdf).
- [src/ui](src/ui) contains the Japanese in-app guide, program editor, setup dialog, simulator settings, keyboard shortcuts, and synthesized sounds.

Haas, VF-2, and related marks identify the machine being simulated. See [third-party.txt](public/third-party.txt) for library and font licenses.
