# Piper 单臂 / 双臂 · 浏览器 MuJoCo Wasm

## Jetson 页面

- 统一入口：`http://<host>:8770/`（`<host>` 为运行 `server_wasm.py` 的机器地址），顶部机械臂下拉框选择 Piper 单臂或双臂。
- 单臂：`http://<host>:8770/piper-wasm/single/`
- 双臂：`http://<host>:8770/piper-wasm/dual/`
- 原生控制台仍由 `8766`（单臂）、`8767`（双臂）提供，未删除；新页面不再读取 JPEG 相机或调用原控制器执行动作。

物理、运动学、原始网格和多视角渲染均在浏览器本地执行。Jetson 只提供静态网页与 Wasm 资源，不连接实机。

## Piper 操作界面

- 单臂与双臂都显示任务名称和操作说明。全部水果放好时显示“已完成”，重置后提示消失。仿真仍通过 `piper.getState().task` 提供入篮数量、目标总数和完成状态。
- 单臂工作台为 `0.74 × 0.80 m`。主视角和腕部画面可以互换。双臂主视角从后方斜向俯视，左臂在画面左侧，两路腕部画面可分别切换彩色与深度。
- 两种模式使用相同的腕部相机安装位置。相对 Piper 的 link6，视点为 `(0.115, 0, 0.015) m`，朝向 `(0, 0, 0.45) m`。视场角随画面比例调整。
- 双臂基座位于世界坐标 `(-0.17, ±0.30, 0) m`。工作台尺寸为 `0.76 × 1.20 × 0.03 m`，中心为 `(0.09, 0, -0.015) m`。安装板后缘距桌边 35 mm。
- 左右各有苹果、橙子、香蕉和桃子。共享盒的底面中心位于 `(0.245, 0, 0) m`，外尺寸为 `30 × 18 cm`，盒沿高 `6.5 cm`。渲染与碰撞使用同一份 `PiperTasks.dualLayout()` 配置。
- 工具条提供世界系与工具系切换、平移与旋转步长、关节角面板和双臂同步开关。下方左右面板可独立控制夹爪和末端位姿。

## 模型与操作

模型来自本包原有 `piper.xml` 和 MIT 许可的 `assets/`。浏览器模型由 `tools_wasm/build_model.py` 生成，许可证保留于 `web_wasm/licenses/piper-LICENSE`。

- 六轴限位直接来自 Piper MJCF：J1 ±150°；J2 0…179.91°；J3 −154.53…0°；J4 ±104.97°；J5 ±69.90°；J6 ±179.91°。不是 Panda 的七轴或限位。
- 夹爪总开度为 **0…70 mm**，两个滑动指关节由 MuJoCo 等式约束同步。
- 支持六轴关节微调、完整末端六维增量、基座/工具坐标系、高清主视角与腕部视角、视角交换、重置和双臂独立控制。
- 腕部旋转通过完整目标四元数进入 IK。不可达、关节越界或 IK 不收敛时，拒绝动作并显示误差，不把状态变量改变当作已执行。
- 水果使用真实刚体接触和摩擦，没有吸附。已经实测苹果、橙子、香蕉的接触抓取；单双臂苹果完整抓取→抬升→搬运→释放→入篮通过。香蕉释放时应靠近篮子中央，落在篮沿不算入篮。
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

浏览器测试还会检查两种页面均无进度条和计数、双臂安装板位于桌面内，以及两路腕部相机可独立切换深度画面。

## Jetson Orin 优化

- `tools_wasm/build_model.py` 将几何拆成 `piper-geometry.bin`（12,407,148 bytes）、轻量 JSON 描述和模型脚本，替代原 16.6 MB Base64 文本与逐字符转换。原始网格、关节和碰撞参数不降低精度。
- 统一 8770 静态服务按文件修改时间缓存内容，支持 ETag/304 与 gzip。MuJoCo JS 实测压缩后 2,729,372 bytes，HTML 和 API 不缓存。
- ARM 浏览器（或 `?quality=orin`）使用 1.35 MP 像素预算、1024 阴影图与低功耗 WebGL；工作站保留原高清路径。后台标签页不推进 Piper 物理。
- 部署优化资源时应分别解压至 `Piper/` 和 `franka_panda/`，不要让相对路径的 `web_wasm/` 在另一个机械臂目录重复展开。

## 官方资料核对（2026-12-22）

- MuJoCo Menagerie `agilex_piper/piper.xml` 与 `scene.xml`：当前仿真使用的六轴限位、夹爪安装方向与执行器定义。主视角参考其较低俯角的近景，不照搬 Panda 的七轴长臂展示方式。
- AgileX `piper_ros` 当前 `noetic` 分支 URDF 的 J3 为 −2.967…0 rad、J4 为 ±1.745 rad、J6 为 ±2.0944 rad，与仿真 MJCF 的 J3 −2.697…0、J4 ±1.832、J6 ±3.14 rad 不同。**当前页面明确使用 MJCF 限位，不将其称为所有硬件版本的统一限位。**
- AgileX MoveIt `piper_with_gripper_moveit/config/joint_limits.yaml` 给出 J1–J5 5 rad/s、J6 3 rad/s，且默认速度/加速度缩放均为 0.1。当前小步细分与关节反馈展示与低速精细操作一致，但浏览器动作不宣称等同于真实硬件轨迹限速。
- 模型与场景：https://github.com/google-deepmind/mujoco_menagerie/tree/main/agilex_piper
- URDF 与配置：https://github.com/agilexrobotics/piper_ros/tree/noetic/src/piper_description/urdf 和 https://github.com/agilexrobotics/piper_ros/tree/noetic/src/piper_moveit/piper_with_gripper_moveit/config
