# Skydive Arms browser simulation

The main branch contains the Franka Panda and AgileX Piper native MuJoCo controllers and browser
simulations of Panda, Piper, Sawyer, SO-101 and XLeRobot. The gh-pages branch contains the static
browser distribution and its notices. The project does not contain humanoid policy
weights, humanoid robot meshes, real-robot drivers or operator credentials.

## Software

The console code, simulation controls, browser pages and tests are available under the
[Apache License 2.0](LICENSE). The software license does not replace the terms of the third-party
components listed below.

## Manipulation exercises

The drawer and push-button exercises follow Meta-World task designs. The paired reach,
cup flip and plate racks are based on BiGym2 task objectives. The T push, digit ordering
and fruit sorting exercises adapt RoboDojo trial concepts. Their layouts, dimensions,
collision shapes, scoring and trajectories are specific to this simulator. These exercises
are not benchmark replicas. They use local geometry and do not bundle Isaac Sim scenes.

## Third-party components

Full license texts and upstream notices are kept next to the code that uses them, in these folders:

- `real2sim_skydive_kit/franka_panda/web_wasm/licenses/`
- `real2sim_skydive_kit/franka_panda/web_wasm/dual/licenses/`
- `real2sim_skydive_kit/Piper/web_wasm/licenses/`
- `real2sim_skydive_kit/franka_panda/web_wasm/arms/licenses/`

| Component | Used for | License | License file |
| --- | --- | --- | --- |
| MuJoCo 3.16.0, Google DeepMind and contributors, including its JavaScript/WebAssembly build | physics simulation | Apache License 2.0 | `mujoco-LICENSE.txt`, `mujoco-NOTICE.txt`, `mujoco-THIRD_PARTY_NOTICES.txt` |
| three.js | 3D rendering in the browser | MIT | `three.txt` |
| GitHub Octicons | interface icons | MIT | `octicons.txt` |
| skydive-in-robotics, Copyright (c) 2026 619lyz | reference layout and physics of the dual-arm pages | MIT | `skydive-in-robotics-MIT.txt` |
| RoboTwin, Copyright (c) 2025 Tianxing Chen (陈天行) | task assets used by the Panda scenes | MIT | `RoboTwin-LICENSE.txt` |
| Franka Emika Panda description and meshes, via [MuJoCo Menagerie](https://github.com/google-deepmind/mujoco_menagerie/tree/main/franka_emika_panda), derived from the [franka_description](https://github.com/frankaemika/franka_ros/tree/develop/franka_description) URDF | Panda model | Apache License 2.0 | `panda-LICENSE.txt`, `panda-NOTICE.txt` |
| AgileX Piper description and meshes, Copyright (c) 2024 RosenYin, based on the [Piper_ros](https://github.com/agilexrobotics/Piper_ros) description | Piper model | MIT | `piper-LICENSE`, `real2sim_skydive_kit/Piper/LICENSE` |
| Plywood diffuse texture, [Poly Haven](https://polyhaven.com/a/plywood) | table surface | CC0 1.0 | `wood.txt` |
| Rethink Robotics, Inc. (2013–2018), [Sawyer](https://github.com/RethinkRobotics/sawyer_robot/tree/d1ef3d0ca83d0a943839783efd9b162e6930f2b7) and [Intera tools](https://github.com/RethinkRobotics/intera_common/tree/a298fec02b8300e23841085a73c2039261c3d43c) | Sawyer arm and electric gripper | Apache-2.0 | `rethink-robotics-LICENSE.txt` |
| [TheRobotStudio SO-ARM100](https://github.com/TheRobotStudio/SO-ARM100/tree/141aea7bcac2744d92998e30268c413202a56f96/Simulation/SO101) | SO-101 MJCF and CAD | Apache-2.0 | `Apache-2.0.txt` |
| [XLeRobot](https://github.com/Vector-Wangel/XLeRobot/tree/7af6d56384391a04f5e9ec4978639eb59c0bf113/simulation/mujoco) | XLeRobot chassis and dual arm model | Apache-2.0 | `Apache-2.0.txt` |

The Sawyer, SO-101 and XLeRobot MJCFs and meshes are adapted for simulation. See the
[conversion notes](https://github.com/SakuraHD6/Skydive-arm/blob/main/real2sim_skydive_kit/franka_panda/web_wasm/arms/README.md) for modifications.

The browser uses the [AgileX V100 URDF and DAE files](https://github.com/agilexrobotics/piper_ros/tree/ac41fcbcdda598f01b51cf6175ed9a24d0dacadc/src/piper_description) for Piper. Skydive converts the meshes to indexed buffers, preserves the link frames and inertias, and adds contact proxies and simulation drives. The native Piper model remains separate.

The Panda meshes follow the conversion in `panda-NOTICE.txt`. Skydive uses the finger collision dimensions from [franka_hand.xacro](https://github.com/frankaemika/franka_ros/tree/ddd2fffd9de44b02ad15b4bbb2bfa2cec4d60d98/franka_description). Historical Meta-World and lerobot-env-so101 notices remain with the earlier model credits.
The shared MuJoCo loader uses the same JavaScript bindings and unmodified WebAssembly
binary as the original bundled script. The binary is served separately in gzip format.
The browser mesh packs use reversible encoding of the existing geometry. The table
texture is a WebP conversion of the bundled Poly Haven image.

The upstream license texts and notices in those files are retained unmodified.

## Trademarks

Franka Emika Panda is a product of Franka Emika GmbH. Piper is a product of AgileX Robotics. Product
names and model designations are used only to identify the hardware that the simulation models, and
belong to their respective owners.
