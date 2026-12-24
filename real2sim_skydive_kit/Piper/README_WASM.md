# Piper 单臂 / 双臂 · 浏览器 MuJoCo Wasm

## Jetson 页面

- 统一入口：`http://<host>:8770/`（`<host>` 为运行 `server_wasm.py` 的机器地址），顶部机械臂下拉框选择 Piper 单臂或双臂。
- 单臂：`http://<host>:8770/piper-wasm/single/`
- 双臂：`http://<host>:8770/piper-wasm/dual/`
- 原生控制台仍由 `8766`（单臂）、`8767`（双臂）提供，未删除；新页面不再读取 JPEG 相机或调用原控制器执行动作。

物理、运动学、原始网格和多视角渲染均在浏览器本地执行。Jetson 只提供静态网页与 Wasm 资源，不连接实机。

## 双臂界面（2026-12-24，按 skydive-in-robotics 参考实现）

- Panda/Piper 双臂共用参考项目 `web/dual/` 的页面结构、样式和交互（`dual-reference.css/js`，由 `tools_wasm/make_dual_pages.py` 从参考 `index.html` 生成）：左侧大主视角，右侧上下左/右腕相机；中间工具条为任务、随机/重置、世界系/工具系、平移/旋转步长（含自定义输入）、双臂同步；下方左右臂面板含夹爪滑块与长按连续的六维增量。
- 每路腕相机右上角均有“普通/深度”切换，默认普通；主视角右上角切换机械臂。
- Panda 双臂使用参考 `view.js` 的腕部安装参数。Piper 腕部坐标轴与 Panda 不同，已修正 X 轴反向：相机位于基座侧后上方 `(x=+0.09, z=0.10) m`，看向工具轴 `0.28 m`，画面上方为工作台前方，FOV 84°。
- Piper 双臂复位为夹爪基本朝下的就绪姿态（TCP ≈ `(0.28, 0, 0.18) m`，相对竖直倾 10°；J5≈67°，仍在 MJCF 限位内），使两路腕相机直接观察水果与盒子。单臂 home 不变。
- 双臂左右各有苹果、橙子、香蕉、桃子 4 个水果，使用一个位于前中部的共享横向盒子，而非左右各一个盒子。盒中心世界坐标 `(0.32, 0, 0) m`，底面内尺寸 `0.18 × 0.80 m`；物理与显示共用 `PiperTasks.dualLayout()`，两臂仍可独立抓放。
- 两台 Piper 的世界基座坐标为 `(-0.17, ±0.30, 0) m`，安装在桌面后沿；桌面为 `0.76 × 1.30 × 0.03 m`，中心 `(0.29, 0, -0.015) m`。
- 四个单/双臂页面的顶栏均固定在视口顶部，滚动不消失；双臂也保留机械臂切换、简约模式和重置按钮。
- 测试已验证右臂动作/闭合不影响左臂、两路深度独立切换、共享盒的真实苹果抓放入盒，以及四个页面的顶栏固定。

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

页面按钮另行检查了场景下拉、Z 移动、夹爪开合、视角交换和关节面板收起。当前没有宣称双臂六种水果全部完整轨迹已验收，也没有 Panda 的五项任务复制到 Piper。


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
