# VF-2 Simulator

[English](README.md) · [日本語](README.ja.md) · **简体中文**

**[在浏览器中打开模拟器](https://haasvf2-web.vercel.app/)** · [操作指南（日文）](docs/operation.md)

在浏览器中模拟 Haas VF-2 三轴立式加工中心。虚拟 CNC 控制器将操作面板按键、手轮和 NC 程序与 Three.js 构建的机床及工件模型相连。随着工作台移动、主轴旋转及各刀具切削工件，可以在 LCD 上实时查看当前执行程序段和坐标。

![启动时的 VF-2 机床与操作面板](docs/simulator.png)

**仅用于学习与可视化。** 本项目为独立实现，不包含 Haas 官方软件或机床固件。对 NC 指令的支持及干涉检测均有限制，请勿用于实际机床操作，也不要用于验证程序、切削条件或机床安全性。示例程序仅适用于本模拟器的默认装夹设置。

## 运行第一个程序

请使用支持 WebGL 2 的浏览器。如需离线使用，可直接在浏览器中打开 `VF-2-Simulator.html`，该单文件无需服务器或网络连接。若需从源码启动，请参阅[开发](#开发)。

模拟器启动时默认处于上电且已完成回零的状态，台虎钳上装夹着一块 160 × 100 × 32 mm 的铝块。界面为日文，以下步骤同时列出了界面上显示的日文标签。

1. 点击左下角的绿色 **▶** 按钮，或按下操作面板上的 **CYCLE START**，运行 `O01001.nc`。
2. 视角会自动切换至刀尖附近。按下 **FEED HOLD** 可暂停进给，查看主轴状态和当前执行行；再次按下 **CYCLE START** 即可继续。右上角的倍率滑块可用于调整播放速度。
3. 观察 T01 铣削型腔后，机床切换至 T02 并在四角各钻一个孔。
4. 加工完成后，选择 **上面 (Top)** 视角并点击标尺图标。依次点击型腔底面与未加工顶面，读数应显示高度差为 **5.00 mm**。

![测量型腔底面与未加工表面的高度差](docs/measurement.png)

## 更换毛坯

1. 在 3D 视图的视角切换按钮旁打开 **段取り (Setup)**。
2. 以毫米为单位输入宽度（X）、深度（Y）和厚度（Z），并选择材质。如需换一块同尺寸同材质的全新毛坯，保持当前数值不变即可。
3. 点击 **バイスを開く (Open vise)**，再点击 **交換して固定 (Replace and clamp)**。这会清除此前的切削结果、测量点和程序进度。如需保留当前工件及其切削结果，请改为点击 **バイスを閉じる (Close vise)**。

**更换毛坯会保留 G54–G59 工件偏置和刀具偏置。** 如果修改了厚度，请在 **段取り** 中检查顶面中心的 Z 坐标。例如，将厚度从 32 mm 增加到 40 mm 后，新顶面在原 G54 坐标系中的位置为 Z +8 mm。可通过操作面板的 **OFFSET** 调整工件原点；程序刀具路径本身仍保持原有尺寸。

[毛坯更换步骤与计算示例（日文）](docs/operation.md#ワークを交換する)

## 操作速查

| 操作 | 方法 |
| --- | --- |
| 切换视角 | 选择 **全体 (Machine)**、**機内 (Inside)**、**加工部 (Cutting area)** 或 **上面 (Top)**。拖动旋转、右键拖动平移、滚轮或双指捏合缩放。 |
| 更换毛坯 | 在 3D 视图中打开 **段取り (Setup)**，设置尺寸、选择材质并操作台虎钳。 |
| 放大操作面板 | 点击 LCD 右上角的放大按钮、3D 视图中的键盘图标，或直接点击 3D 机床上的屏幕或按键区域。 |
| 管理程序 | 点击左下角文件名以选择、新建或导入程序，点击铅笔图标进行编辑；也可以直接拖入支持的 NC 文本文件。 |
| 手动进给与 MDI | 按下 **HANDLE JOG**，选择坐标轴和倍率后拖动电子手轮。在 **MDI** 中输入指令并按 **ENTER** 添加程序行。 |
| 查看坐标与设置偏置 | 按 **POSITION** 循环切换坐标显示；按 **OFFSET** 在刀具偏置和工件偏置之间切换。选中单元格，输入数值后按 **ENTER**。 |
| 预览刀具路径 | 按 **GRAPHICS** 后再按 **CYCLE START**，可在不移动虚拟坐标轴的情况下于 LCD 上预览路径；按 **F3** 切换 3D 刀具路径显示。 |
| 暂停、继续或取消 | 按 **Space** 暂停进给，按 **Ctrl + Enter** 或 **⌘ + Enter** 启动或继续，按 **Esc** 取消操作或关闭对话框。 |
| 触发急停 | 按下红色 **EMERGENCY STOP** 按钮或 **Shift + Esc**。再次点击虚拟急停按钮解除锁定后，按 **RESET** 复位。 |

[操作指南（日文）](docs/operation.md) 涵盖了上电、回零、偏置设置、MDI、报警恢复、支持的指令范围以及模拟限制。也可以点击模拟器右上角的 **操作ガイド (Help)** 查看。

## 示例程序

| 程序 | 观察重点 |
| --- | --- |
| [O01001](examples/O01001.nc) | T01 铣削型腔，随后执行选择性停止（M01）、换刀，并用 T02 以 G81 钻 4 个孔。 |
| [O01002](examples/O01002.nc) | 使用 G83 深孔啄钻在圆周上加工 8 个孔。 |
| [O01003](examples/O01003.nc) | 刀具沿螺旋线下刀并切削同心圆槽。 |
| [O01004](examples/O01004.nc) | 使用 G42 D03 对由直线和圆弧组成的轮廓进行刀具半径补偿；修改 T03 的径向磨损偏置可对比刀具路径变化。 |

## 开发

请使用 Node.js 22.14 或更高版本、npm 以及支持 WebGL 2 的浏览器。

```sh
npm ci
npm run dev
```

在浏览器中打开终端输出的本地 URL。如果 3D 视图运行缓慢，请检查浏览器是否已开启硬件加速。

| 命令 | 用途 |
| --- | --- |
| `npm run build` | 执行 TypeScript 类型检查并将静态站点构建到 `dist/`。 |
| `npm run preview` | 在本地预览 `dist/` 中的构建产物。 |
| `npm run standalone` | 生成内嵌代码、字体、示例程序及许可声明的单文件 `release/VF-2-Simulator.html`。 |
| `npm test` | 运行 CNC 控制器、操作面板、偏置与材料去除的单元测试。 |
| `npm run format:check` | 检查代码格式。 |

Playwright 浏览器测试会在 Chromium 中同时测试 Web 构建版和离线单文件版。按以下顺序执行，截图将保存至 `test-results/`：

```sh
npx playwright install chromium
npm run build
npm run test:browser
npm run standalone
npm run test:standalone
```

### 部署到 Vercel

[vercel.json](vercel.json) 配置了 Vite 构建并将输出目录设为 `dist/`；[.vercelignore](.vercelignore) 仅上传构建所需文件。

通过 Vercel CLI 登录后，若为新克隆的仓库，请先运行 `vercel link` 选择已有项目。建议先用 `--dry` 检查待上传文件，再部署到生产环境：

```sh
vercel deploy --prod --dry
vercel deploy --prod
```

如需部署后默认显示简体中文界面，请在 Vercel 项目环境变量中设置 `VITE_DEFAULT_LOCALE=zh-CN`（重新部署后生效）。语言优先级：`?lang=` URL 参数 > 浏览器 `localStorage`（`vf2-locale`）> `VITE_DEFAULT_LOCALE` > 默认 `ja`。

## 项目结构与参考资料

控制器与机床模型相互分离，架构参考了[原始设计笔记](https://chatgpt.com/share/6b21fdee-a1dc-83e8-bd0a-c88eb78b26ff)。3D 模型、操作面板及显示界面均通过代码生成。

- [src/cnc](src/cnc)：负责坐标变换、NC 解析、运动规划、刀具半径补偿、机床状态和材料去除，可脱离渲染器独立测试。
- [src/panel](src/panel)：实现按键布局、手轮输入、工作模式、程序管理及 LCD 显示。布局参考了 Haas 的[操作面板手册](https://www.haascnc.com/service/online-operator-s-manuals/mill-operator-s-manual/mill---control-pendant.html)和[控制屏幕手册](https://www.haascnc.com/service/online-operator-s-manuals/mill-operator-s-manual/mill---control-display.html)。
- [src/scene](src/scene)：构建外罩、主轴、刀具、刀库换刀机构、台虎钳、工件和相机。几何尺寸参考了 [VF-2 规格](https://www.haas.co.uk/machines/vf-2/)与[机床布局图](https://pub-aem.haascnc.com/content/dam/haascnc/pdp_feed/mld/vf-2_mld__1_2023.pdf)。
- [src/ui](src/ui)：包含日文应用内指南、程序编辑器、装夹对话框、模拟器设置、键盘快捷键和合成音效。

Haas、VF-2 及相关标识仅用于指代被模拟的机型。依赖库与字体许可证请参阅 [third-party.txt](public/third-party.txt)。
