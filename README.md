# Skydive 机械臂仿真

[打开在线仿真](https://sakurahd6.github.io/Skydive-arm/) · [模型来源与许可](NOTICE.md)

所有场景在浏览器内使用 MuJoCo WebAssembly 计算运动和接触，使用 three.js 渲染。无需连接机械臂。

**开发和 Jetson 部署使用 `main`**。它包含原生 MuJoCo 控制器、模型源文件、网页、服务端和测试。`gh-pages` 由 `main` 生成，只发布浏览器所需文件和许可声明。详见[部署与分支维护](docs/deployment.md)。

首页和所有仿真场景右上角均可切换 **中文 / EN**。切换时保留当前任务、姿态和相机视角。浏览器默认显示中文，允许本地存储时会在同一站点记住选择。

| 机型 | 场景 | 夹爪和任务 |
| --- | --- | --- |
| Sawyer | 单臂 | Rethink 电动夹爪，可切换两种安装槽位，抓取 32 或 48 mm 积木、开合抽屉、按压弹簧按钮 |
| SO-101 | 单臂、双臂 | TheRobotStudio 新标定模型，单侧活动指，积木归位、推 T 形块、双臂触达 |
| XLeRobot | 双臂 | 固定底盘，积木归位、数字排序、双臂触达，支持头部和双腕视角 |
| Franka Panda | 单臂、双臂 | 80 mm 平行夹爪，单臂六项任务（含翻杯），双臂抬锅、堆叠积木、双盘入架 |
| AgileX Piper | 单臂、双臂 | V100 模型，100 mm 平行夹爪，水果入篮、双篮分拣 |

## 新增仿真任务

从机型顶部的场景菜单选取任务。Sawyer、SO-101、XLeRobot 支持可中断演示。Panda 和 Piper 使用手动控制，也可通过浏览器仿真接口操作。所有物体通过 MuJoCo 接触传力。

| 任务 | 完成条件 |
| --- | --- |
| 开合抽屉 | 拉出超过 14 cm，松手，推回到距起点 6 mm 内，再抬起夹爪 |
| 弹簧按钮 | 压下超过 46 mm，松手后回到距初始位置 2 mm 内 |
| 推 T 形块 | 不抬起，位置误差小于 7 mm，朝向误差小于 7°，夹爪回到起点附近 |
| 双臂触达 | 两臂的指尖中心同时进入各自目标 5 mm 内，保持 0.5 秒 |
| 数字排序 | 固定练习布局，5 在中间，两臂将 8 和 2 放到两侧，排成 852 后松爪 |
| 双篮分拣 | 香蕉入黄篮，其余水果入青篮，全部落底且脱离夹爪。单臂 3 件，双臂 8 件 |
| 翻转杯子 | 从侧面夹杯，翻正后释放。杯底接触桌面，倾角不超过 5°，静置 0.35 秒 |
| 双盘入架 | 两只盘子分别直立落入同色架槽，双爪松开并稳定 0.35 秒，可随机调整起始位置 |

在工程根目录运行 `node real2sim_skydive_kit/franka_panda/web_wasm/tests/check_tasks.cjs` 可使用随项目提供的 MuJoCo WASM 检查完整任务轨迹、释放和复位。

## 腕部深度相机

Piper 与 Panda 单臂、双臂都可以在腕部画面右上角切换 **彩色 / 深度**。双臂的两个视角独立切换。单臂交换画面后，测距功能跟随腕部相机。

点按深度图可移动测量点。读数是可见表面沿相机光轴的深度，单位为毫米。色标从 50 mm（红）到 600 mm（蓝），范围外仍保留实际读数。未命中物体时显示 `— mm`。深度来自仿真可见网格，未加入实机的噪声、失真或材质相关的测量误差。

在浏览器控制台可直接读取深度帧，无需先切换显示模式。Piper 使用 `piper.captureDepth()`，双臂可传入 `'left'` 或 `'right'`。Panda 使用 `panda.captureDepth()` 或双臂的 `skydive.captureDepth('left')`、`skydive.captureDepth('right')`。每次返回与当前腕部画面同尺寸的 `{width, height, unit, data}`。以左上角为原点，`data[y * width + x]` 是 `Uint16Array` 中的毫米值，0 表示无效。仅在显式调用时回读整帧。

## 本地运行

在仓库根目录启动服务，然后进入 [仿真首页](http://127.0.0.1:8770/gallery/)。服务默认只监听本机地址。

~~~bash
python real2sim_skydive_kit/franka_panda/server_wasm.py
~~~

需要独立静态站点时，运行 `python tools/build_pages.py`，然后用 `python -m http.server 8771 --bind 127.0.0.1 --directory build/pages` [预览发布目录](http://127.0.0.1:8771/)。浏览器需要支持 WebGL 2、WebAssembly 和 `DecompressionStream('gzip')`。

## 网页资源

页面并行下载 MuJoCo 和所选机型的网格，同机型的单双臂共用模型包。脚本、样式、贴图和压缩包使用内容哈希作为版本号，浏览器可以跨场景复用缓存。模型包与引擎的 `.bin` 文件本身已压缩，静态服务应原样返回文件，避免额外标记 `Content-Encoding: gzip`。

仓库已包含发布文件。修改脚本或样式后运行 `python tools/make_static_pages.py`。修改模型、场景或引擎后，在仓库根目录依次运行以下命令，需安装 NumPy 和 Node.js 20 或更高版本。

~~~bash
python tools/build_web_assets.py
node real2sim_skydive_kit/franka_panda/web_wasm/tests/check_assets.cjs
python tools/make_static_pages.py
~~~

网格压缩可逆。测试会对照原始浏览器资源检查模型、场景 XML、任务配置和 MuJoCo 二进制。更新封面 PNG 或木纹后用 `node tools/build_images.cjs` 生成 WebP，需要 sharp。修改 Panda 固定照明时同步修改 `tools/bake_panda.cjs` 中的灯光参数，再用 Playwright 和 Chrome 运行 `node tools/bake_panda.cjs` 预计算环境贴图。更换贴图后也要运行 `python tools/make_static_pages.py`。

## 模型与验证

启动上面的本地服务后，使用 Playwright 和 Chrome 验证双语界面、窄屏布局及切换前后的仿真状态。

~~~bash
node real2sim_skydive_kit/franka_panda/web_wasm/tests/check_locale.cjs http://127.0.0.1:8770/gallery/
node real2sim_skydive_kit/franka_panda/web_wasm/tests/check_depth.cjs http://127.0.0.1:8770/gallery/
~~~

- [Sawyer、SO-101 和 XLeRobot 的模型转换与抓取测试](real2sim_skydive_kit/franka_panda/web_wasm/arms/README.md)
- [Panda 任务与控制测试](real2sim_skydive_kit/franka_panda/README.md)
- [Piper V100 模型与水果入篮测试](real2sim_skydive_kit/Piper/README_WASM.md)

浏览器模型保留上游运动学与几何细节。部分碰撞体、驱动增益、摩擦、相机和工作台参数按仿真任务设定。模型未经过实机标定，未覆盖完整的自碰撞与轨迹碰撞检查。仓库中的原生 Python 仿真控制器与浏览器模型分开维护。
