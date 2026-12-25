# Skydive 机械臂仿真

[打开在线仿真](https://sakurahd6.github.io/Skydive-arm/) · [模型来源与许可](NOTICE.md)

所有场景在浏览器内使用 MuJoCo WebAssembly 计算运动和接触，使用 three.js 渲染。无需连接机械臂。

| 机型 | 场景 | 夹爪和任务 |
| --- | --- | --- |
| Sawyer | 单臂 | Rethink 电动夹爪，可切换两种安装槽位，抓取 32 或 48 mm 积木 |
| SO-101 | 单臂、双臂 | TheRobotStudio 新标定模型，单侧活动指，积木归位 |
| XLeRobot | 双臂 | 固定底盘，分别控制两侧夹爪，支持头部和双腕视角 |
| Franka Panda | 单臂、双臂 | 80 mm 平行夹爪，单臂五项任务，双臂抬锅或堆叠积木 |
| AgileX Piper | 单臂、双臂 | V100 模型，100 mm 平行夹爪，水果入篮 |

## 本地运行

在仓库根目录启动服务，然后进入 [仿真首页](http://127.0.0.1:8770/gallery/)。服务默认只监听本机地址。

~~~bash
python real2sim_skydive_kit/franka_panda/server_wasm.py
~~~

也可通过静态 HTTP 服务发布仓库根目录。修改脚本、样式或模型后运行 `python tools/make_static_pages.py` 更新页面资源版本。

## 模型与验证

- [Sawyer、SO-101 和 XLeRobot 的模型转换与抓取测试](real2sim_skydive_kit/franka_panda/web_wasm/arms/README.md)
- [Panda 任务与控制测试](real2sim_skydive_kit/franka_panda/README.md)
- [Piper V100 模型与水果入篮测试](real2sim_skydive_kit/Piper/README_WASM.md)

浏览器模型保留上游运动学与几何细节。部分碰撞体、驱动增益、摩擦、相机和工作台参数按仿真任务设定。模型未经过实机标定，未覆盖完整的自碰撞与轨迹碰撞检查。仓库中的原生 Python 仿真控制器与浏览器模型分开维护。
