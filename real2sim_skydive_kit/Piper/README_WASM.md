# Piper 单臂 / 双臂 · 浏览器 MuJoCo Wasm

## Jetson 页面

- 统一入口：`http://<host>:8770/`（`<host>` 为运行 `server_wasm.py` 的机器地址），顶部机械臂下拉框选择 Piper 单臂或双臂。
- 单臂：`http://<host>:8770/piper-wasm/single/`
- 双臂：`http://<host>:8770/piper-wasm/dual/`
- 原生控制台仍由 `8766`（单臂）、`8767`（双臂）提供，未删除；新页面不再读取 JPEG 相机或调用原控制器执行动作。

物理、运动学、原始网格和多视角渲染均在浏览器本地执行。Jetson 只提供静态网页与 Wasm 资源，不连接实机。

## Piper 操作界面

- 单臂与双臂都显示任务名称和操作说明。全部水果放好时显示“已完成”，重置后提示消失。仿真仍通过 `piper.getState().task` 提供入篮数量、目标总数和完成状态。
- 单臂工作台为 `0.74 × 0.80 m`。腕部画面可切换彩色与深度，也可与主视角互换。点按深度图可读取光轴方向的毫米值。双臂主视角从后方斜向俯视，左臂在画面左侧，两路腕部画面可分别切换彩色与深度。
- 两种模式使用相同的腕部相机安装位置。相对绕 link6 局部 Z 轴旋转 −90° 的操作坐标系，视点为 `(0.115, 0, 0.015) m`，朝向 `(0, 0, 0.45) m`。视场角随画面比例调整。
- 双臂基座位于世界坐标 `(-0.17, ±0.30, 0) m`。工作台尺寸为 `0.76 × 1.20 × 0.03 m`，中心为 `(0.09, 0, -0.015) m`。安装板后缘距桌边 35 mm。
- 左右各有苹果、橙子、香蕉和桃子。共享盒的底面中心位于 `(0.245, 0, 0) m`，外尺寸为 `30 × 18 cm`，盒沿高 `6.5 cm`。渲染与碰撞使用同一份 `PiperTasks.dualLayout()` 配置。
- 工具条提供世界系与工具系切换、平移与旋转步长、关节角面板和双臂同步开关。下方左右面板可独立控制夹爪和末端位姿。

## 模型与操作

浏览器的单臂和双臂共用 AgileX [piper_ros](https://github.com/agilexrobotics/piper_ros/tree/ac41fcbcdda598f01b51cf6175ed9a24d0dacadc/src/piper_description) 的 `piper_description_v100.urdf`。构建器读取关节、质量、质心、惯性张量与 DAE 材质和网格，过滤孤立的单三角面。许可见 `web_wasm/licenses/piper-LICENSE`。原生 Python 控制器继续使用原有的 `piper.xml`。

- 六轴限位来自该版本 URDF，J1 ±150°、J2 0…179.91°、J3 −154.53…0°、J4 ±104.97°、J5 ±69.90°、J6 ±179.91°。
- 总开度为 **0…100 mm**。两指分别连接到 link6，沿各自滑轨反向联动，每侧行程 50 mm。显示值来自物理关节反馈。
- 夹指使用三段接触盒，臂身使用简化碰撞体。夹爪力限、位置增益、摩擦和相机安装位置属于仿真参数，未做实机标定。
- 支持六轴关节微调、完整末端六维增量、基座/工具坐标系、高清主视角与腕部视角、视角交换、重置和双臂独立控制。
- 腕部旋转通过完整目标四元数进入 IK。不可达、关节越界或 IK 不收敛时，拒绝动作并显示误差，不把状态变量改变当作已执行。
- 单臂有苹果、橙子和香蕉，双臂每侧另有一个桃子。浏览器用程序生成果皮、果梗和叶片，同种水果复用网格和材质，无需下载额外的模型或纹理。水果外形未经实物扫描。
- 水果靠 MuJoCo 的刚体接触与摩擦夹持，无吸附或软体形变。苹果、橙子和桃子以单球近似接触，果梗和叶片只参与显示。香蕉沿果皮的弧形中心线布置 12 个重叠的接触球，共用一个自由关节，总质量为 59 g。
- 抓香蕉时，让两指跨过弯曲的中段，夹持后实际间距约 32 mm。将香蕉长边对齐篮子长边，移到篮口上方再放低松开。高处斜放容易卡住篮沿。
- Piper 的腕部行程限制使高位搬运和低位抓取需要不同工具倾角；不能强制所有位置使用相同朝向。当前使用简化碰撞代理与 MuJoCo 接触，不宣称完整自碰撞、轨迹碰撞或实机安全保证。

## 原生控制器修复

`piper_env.py::ik_solve` 增加可选 `roll_deg`；`piper_sim_controller.py` 与 `piper_dual_sim_controller.py` 将实际腕部滚转传入 IK，修复原来只更新显示变量的问题。原控制器和页面保留作回退。

```bash
cd <repo>
MUJOCO_GL=egl PYOPENGL_PLATFORM=egl \
  python -m unittest \
  real2sim_skydive_kit.Piper.tests.test_controller \
  real2sim_skydive_kit.Piper.tests.test_dual_controller
```

## 浏览器测试

`web_wasm/tests/check_piper.cjs` 需要 Node.js 与 Playwright（在任意目录执行 `npm install playwright`，或在 `NODE_PATH` 中提供），浏览器默认使用 Chrome，可用环境变量 `PLAYWRIGHT_CHANNEL` 更换。它检查六轴原始限位、末端平移与旋转、限位拒绝、真实接触抬升和入篮，以及双臂另一臂保持。测试可指定两个独立 URL：

```bash
PIPER_URL=http://<host>:8770/piper-wasm/single/ \
PIPER_DUAL_URL='http://<host>:8770/piper-wasm/dual/' \
node real2sim_skydive_kit/Piper/web_wasm/tests/check_piper.cjs
```

测试使用同一场景连续抓取、抬升并释放所有水果，检查单臂 3 个、双臂 8 个水果全部入篮及重置。还会检查两种页面均无进度条和计数、双臂安装板位于桌面内，以及两路腕部相机可独立切换深度画面。

## Jetson Orin 优化

- `tools/build_piper.py` 生成网格、描述和模型脚本。模型与几何使用独立的内容版本号，避免浏览器混用两个版本的资源。
- 单双臂并行加载共享的 MuJoCo 引擎和 `piper-pack.bin`。模型包保留原有浮点顶点、法线与索引。两页共用相同的缓存地址，发布时需同时提供 `franka_panda/web_wasm/` 中的引擎、脚本、木纹与模型包。
- ARM 浏览器（或 `?quality=orin`）使用 1.35 MP 像素预算、1024 阴影图与低功耗 WebGL；工作站保留原高清路径。后台标签页不推进 Piper 物理。
- 部署优化资源时应分别解压至 `Piper/` 和 `franka_panda/`，不要让相对路径的 `web_wasm/` 在另一个机械臂目录重复展开。

## 从源模型重建

在仓库外将上述固定版本检出到 `<sources>/factory/piper_ros/`，保留 URDF 和 meshes 的目录结构。在仓库根目录使用安装了 NumPy 和 SciPy 的 Python 运行以下命令。

```bash
python tools/build_piper.py path/to/sources
python tools/build_web_assets.py
python tools/make_static_pages.py
```
