# Franka Panda · 浏览器 MuJoCo 仿真

Franka Emika Panda 单臂与双臂仿真。物理、逆运动学、模型和相机渲染全部在浏览器本地通过
MuJoCo WebAssembly 与 three.js 执行，服务端只提供静态文件，不连接实机。

## 当前范围

- **单臂**（7 个旋转关节与平行夹爪）：五项任务 `spatial03`、`spatial06`、`block`（积木入框）、
  `can`（易拉罐）、`ring`（套环）。
- **双臂**：参考 `skydive-in-robotics` 的页面结构与物理实现，包含双臂抬锅与积木堆叠。
- 主视角与腕部相机；双臂为左侧大主视角、右侧上下排列左/右腕相机，每路腕相机可独立切换普通/深度视图。
- 六维末端增量（基座系/工具系）、独立平移/旋转步长、关节角控制、夹爪控制、重置与简约模式。
- 双臂支持左右臂独立控制与双臂同步。
- 四个页面（Panda/Piper × 单臂/双臂）的顶栏在滚动时固定在视口顶部。

已知边界：使用简化碰撞代理与 MuJoCo 接触，不包含完整的自碰撞与轨迹级碰撞检查，
也不构成任何实机安全保证。

## 启动

需要 Python 3（仅使用标准库）和较新的 Chrome/Edge/Firefox。在仓库根目录运行：

```bash
python real2sim_skydive_kit/franka_panda/server_wasm.py --host 0.0.0.0 --port 8770
```

也可以在 `real2sim_skydive_kit/franka_panda/` 下运行 `start_wasm.sh`。随后在浏览器打开：

| 页面 | 地址 |
| --- | --- |
| 仿真首页（八个场景） | `http://<host>:8770/gallery/` |
| Panda 单臂（顶部可切换机械臂） | `http://<host>:8770/` |
| Panda 双臂 | `http://<host>:8770/panda-dual/` |
| Piper 单臂 | `http://<host>:8770/piper-wasm/single/` |
| Piper 双臂 | `http://<host>:8770/piper-wasm/dual/` |

## 测试

浏览器回归测试需要 Node.js、Playwright 和 Chrome。仓库不包含 `node_modules`，首次使用前需在任意目录执行
`npm install playwright`，并通过 `NODE_PATH` 指向该目录下的 `node_modules`（或全局安装）。先启动上面的服务，再在仓库根目录运行：

```bash
node real2sim_skydive_kit/franka_panda/web_wasm/tests/check_console.cjs
node real2sim_skydive_kit/franka_panda/web_wasm/tests/check_dual.cjs http://127.0.0.1:8770/panda-dual/
node real2sim_skydive_kit/franka_panda/web_wasm/tests/check_hold.cjs http://127.0.0.1:8770/gallery/

PIPER_URL=http://127.0.0.1:8770/piper-wasm/single/ \
PIPER_DUAL_URL=http://127.0.0.1:8770/piper-wasm/dual/ \
node real2sim_skydive_kit/Piper/web_wasm/tests/check_piper.cjs
```

`check_console.cjs` 默认访问 `http://127.0.0.1:8770/`，`check_piper.cjs` 默认访问 8772 端口，
所以运行 Piper 测试时需要像上面那样通过环境变量指定地址。测试会点击真实按钮并读取仿真状态。
原生控制器的单元测试需要 Python 环境中已安装 `mujoco`：

```bash
python -m unittest real2sim_skydive_kit.franka_panda.tests.test_controller
python -m unittest real2sim_skydive_kit.Piper.tests.test_controller real2sim_skydive_kit.Piper.tests.test_dual_controller
```

## 文件

- `server_wasm.py`：统一静态入口（8770），提供 Panda/Piper 单双臂页面；`start_wasm.sh` 为其启动脚本。
- `web_wasm/`：单臂页面（`index.html`、`app.js`、`style.css`）与引擎（`engine/`）。
- `web_wasm/dual/`：双臂页面与引擎；`dual-reference.css/js` 为 Panda/Piper 双臂共用的界面适配层。
- `web_wasm/licenses/`、`web_wasm/dual/licenses/`：第三方许可证。
- `tools_wasm/make_dual_pages.py`：由参考页面生成双臂页面。
- `assets/panda/`：Menagerie Panda 模型与网格；`assets/tasks/block.xml` 为积木任务场景。
- `src/`：原生 MuJoCo 控制器（`kinematics.py`、`controller.py`、`tasks.py`），由 `tests/test_controller.py` 直接加载验证。
- `web/`：原生控制台页面。启动它的上层服务不在本仓库中，因此该页面目前无法单独启动。
