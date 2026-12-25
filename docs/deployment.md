# 部署与分支维护

| 分支 | 内容 | 入口 |
| --- | --- | --- |
| `main` | 完整工程、原生控制器、模型、网页与服务、构建工具和测试 | Jetson 或本机的 `/gallery/` |
| `gh-pages` | 首页、场景页面、运行脚本、压缩模型、WebAssembly、封面和许可 | [GitHub Pages](https://sakurahd6.github.io/Skydive-arm/) |

在 `main` 开发和修复。发布工具只选取网页依赖，保留项目子路径、原有场景链接及资源版本号。不要把完整工程合并进 `gh-pages`，也不要在发布分支手改生成文件。

## 在 Jetson 运行 main

在完整工程根目录执行以下命令。网页服务只依赖 Python 3.9 或更高版本的标准库，默认监听本机。只在可信局域网内使用下面的监听地址。

~~~bash
python3 -I real2sim_skydive_kit/franka_panda/server_wasm.py --host 0.0.0.0 --port 8770
~~~

打开 `http://<host>:8770/gallery/` 选择八个场景。`/` 仍指向 Panda 单臂，双臂使用 `/panda-dual/`。Piper 单臂和双臂分别使用 `/piper-wasm/single/` 和 `/piper-wasm/dual/?dual=1`。其余四个入口位于 `/arms/`。浏览器完成物理仿真，无需启动原生控制器，也无需连接实机。

完整检出时，服务读取仓库根目录的 `index.html` 和 `docs/*.webp`。已有板端工程若没有根首页，服务会从 `real2sim_skydive_kit/franka_panda/web_wasm/gallery/` 读取同一份首页及其 `docs/`。两种布局都由服务转换页面链接。Piper 和 Panda 的目录名区分大小写。

更新已有板端工程时，保留板端解释器配置、启动脚本和无关文件。先同步变更的运行资源，再更新场景 HTML 和首页。若修改了服务脚本，先在另一端口验证，再重启服务。两个 `web_wasm` 目录与原生 `Piper/web`、`Piper/web_dual` 目录都应保留。

## 生成并验收静态站点

以下命令从 `main` 根目录运行。修改模型时，先按[网页资源说明](../README.md#网页资源)重新生成模型包。仅修改脚本或样式时，从更新 HTML 版本号开始。

~~~bash
python tools/make_static_pages.py
node real2sim_skydive_kit/franka_panda/web_wasm/tests/check_assets.cjs
python -m unittest discover -s tools
python tools/build_pages.py --output build/preview/Skydive-arm --list
python -m http.server 8771 --bind 127.0.0.1 --directory build/preview
~~~

构建器从首页遍历链接、脚本和样式，收集内联下载清单中的五种机型包、引擎和贴图，保留第三方许可与 `.nojekyll`。它校验文件是否存在及 URL 版本号。遇到未识别的输出文件时会停止，以免误删本地内容。可用 `--output` 指定新的空目录。默认输出在 `build/pages/`。

在另一个终端用 Playwright 和 Chrome 验证项目子路径、八个场景和深度。新增动态请求时，同步更新构建器和测试，确保浏览器能找到资源。

~~~bash
node real2sim_skydive_kit/franka_panda/web_wasm/tests/check_locale.cjs http://127.0.0.1:8771/Skydive-arm/
node real2sim_skydive_kit/franka_panda/web_wasm/tests/check_depth.cjs http://127.0.0.1:8771/Skydive-arm/
node real2sim_skydive_kit/franka_panda/web_wasm/tests/check_hold.cjs http://127.0.0.1:8771/Skydive-arm/
~~~

## 发布与回退

将验证过的源码提交到本地 `main` 后执行以下命令。确保没有工作树检出 `gh-pages`。首次生成也可从远端已有的发布分支开始。

~~~bash
git fetch origin gh-pages:gh-pages
python tools/commit_pages.py
git log -1 --oneline gh-pages
git diff --stat gh-pages~1 gh-pages
git push --atomic origin main gh-pages
~~~

`commit_pages.py` 重新计算发布清单，从当前提交提取文件，不读取预览目录。它使用临时 Git 索引，只推进本地 `gh-pages`，提交说明记录对应的源码版本。内容相同时跳过提交。最后一条命令才会推送两个分支。

发布后用线上地址重新运行浏览器检查。需要回退时，在 `main` 用 `git revert` 撤销引入问题的提交，重新验证并生成发布版本。板端从同一修复提交同步受影响的文件。
