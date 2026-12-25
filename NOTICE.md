# Skydive Arms browser simulation

This repository contains the Franka Panda and AgileX Piper native MuJoCo controllers and browser
simulations of Panda, Piper, Sawyer, SO-101 and XLeRobot. It does not contain humanoid policy
weights, humanoid robot meshes, real-robot drivers or operator credentials.

## Software

The console code, simulation controls, browser pages and tests are available under the
[Apache License 2.0](LICENSE). The software license does not replace the terms of the third-party
components listed below.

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
| [Meta-World](https://github.com/Farama-Foundation/Metaworld/tree/6a4cdc4a4dd14f09fdc3153aefcfd02fc579d874), Copyright (c) 2019 Meta-World Team | Sawyer arm description and geometry | MIT | `metaworld-LICENSE.txt` |
| [lerobot-env-so101 0.4.0](https://pypi.org/project/lerobot-env-so101/0.4.0/), based on Paul Loh’s gym-hil port and TheRobotStudio CAD | SO-101 arm description and geometry | Apache-2.0 | `Apache-2.0.txt`, `so101-provenance.md` |
| [XLeRobot](https://github.com/Vector-Wangel/XLeRobot/tree/7af6d56384391a04f5e9ec4978639eb59c0bf113/simulation/mujoco) | XLeRobot chassis and dual arm model | Apache-2.0 | `Apache-2.0.txt` |

The Sawyer, SO-101 and XLeRobot MJCFs and meshes are adapted for simulation. See the
[conversion notes](real2sim_skydive_kit/franka_panda/web_wasm/arms/README.md) for modifications.

The Panda meshes are converted for the browser: the conversion is described in `panda-NOTICE.txt`.
The MuJoCo browser loader is repackaged for offline use, as described in `mujoco-NOTICE.txt`; the
WebAssembly binary itself is unmodified.

The upstream license texts and notices in those files are retained unmodified.

## Trademarks

Franka Emika Panda is a product of Franka Emika GmbH. Piper is a product of AgileX Robotics. Product
names and model designations are used only to identify the hardware that the simulation models, and
belong to their respective owners.
