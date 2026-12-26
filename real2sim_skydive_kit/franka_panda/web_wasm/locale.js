/* Shared gallery and simulation UI. Chinese source strings are also the fallback.
 * Language changes affect only the display, never the scene or its API values. */
(() => {
  'use strict';
  const english = {
    'Skydive · 机械臂仿真': 'Skydive · Robot Arm Simulator',
    '在浏览器里操作 Sawyer、SO-101、XLeRobot、Franka Panda 和 AgileX Piper，体验单臂抓取与双臂协作。': 'Try single-arm grasping and dual-arm tasks with Sawyer, SO-101, XLeRobot, Franka Panda and AgileX Piper in your browser.',
    '主导航': 'Main navigation', '操作指南': 'Guide', '机械臂仿真': 'Robot Arm Simulator',
    '选择单臂抓取或双臂协作。仿真在浏览器本地运行，无需安装，也不连接真机。': 'Try a single-arm grasp or coordinate two arms. Everything runs in your browser, with no installation or hardware required.',
    '按机械臂数量筛选': 'Filter by arm count', '全部机型': 'All robots', '单臂': 'Single arm', '双臂': 'Dual arm',
    '红色 Sawyer 机械臂和绿色积木': 'Red Sawyer arm and green block',
    '切换两种指爪安装槽位，抓取 32 或 48 毫米的积木。': 'Choose a finger mounting slot to pick up a 32 or 48 mm block.',
    'XLeRobot 双臂和工作台上的两块积木': 'XLeRobot with two arms and two blocks on the workbench',
    '固定底盘，分别控制双臂。可切换头部视角、双腕相机和全景。': 'Control each arm on a fixed base. Switch between the head, wrist and wide views.',
    '黄色 SO-101 和桌面上的抓取目标': 'Yellow SO-101 and a block on the table',
    '调整五轴机械臂的俯仰和滚转，用单侧活动夹爪抓取积木。': 'Adjust pitch and roll on a five-axis arm and pick up a block with a single moving jaw.',
    '两台独立的 SO-101 和两个同色目标区': 'Two SO-101 arms and color-matched targets',
    '独立操控两台桌面机械臂，将积木分别放回同色区域。': 'Move the two tabletop arms independently to place each block on its matching target.',
    'Panda 夹爪对准桌上的红色积木': 'Panda gripper aligned with a red block',
    '取碗、分离叠碗、积木归位、饮料收纳和圆环套柱。': 'Move or unstack bowls, place a block, put away a can or slide a ring onto a peg.',
    '两台 Panda 分别对准锅的左右把手': 'Two Panda arms aligned with the handles of a pot',
    '两臂配合抬锅，或分工完成积木堆叠。': 'Use both arms to lift a pot together or stack blocks.',
    'Piper 单臂、水果和收纳篮': 'Piper arm, fruit and basket',
    '通过腕部相机对准水果，用 V100 夹爪将水果逐个放入篮中。': 'Line up the V100 gripper with the wrist camera and place each fruit in the basket.',
    '两台 Piper 之间的共享收纳盒': 'Shared bin between two Piper arms',
    '左右各抓取 4 个水果，共用一个 30 × 18 厘米的收纳盒。': 'Pick four pieces of fruit per arm and place them in a shared 30 × 18 cm bin.',
    '切换场景': 'Choose a scene', '在顶部选择机械臂和任务。点击 Skydive 标志可返回首页。': 'Select a robot and task in the top bar. Click the Skydive logo to return to the gallery.',
    '观看演示': 'Watch a demo', 'Sawyer、SO-101 和 XLeRobot 可点击“演示抓取”，从初始位置完成一次积木归位。点击“停止演示”或使用手动控制即可接管。': 'On Sawyer, SO-101 and XLeRobot, select “Run demo” to watch a pick-and-place cycle. Select “Stop demo” or use any motion control to take over.',
    '移动夹爪': 'Move the gripper', '点按加减键移动一步，按住连续移动，松开停止。用 X、Y、Z 平移。SO-101 和 XLeRobot 可调俯仰、滚转，其他机型可调 Rx、Ry、Rz。': 'Tap + or − for one step. Hold to move continuously and release to stop. Use X, Y and Z for translation. SO-101 and XLeRobot support pitch and roll. Other arms support Rx, Ry and Rz.',
    '抓取物体': 'Grasp an object', '将指垫降到物体两侧，再点击夹紧。滑块设置目标开度，毫米读数显示实际间距。夹住积木时，读数应接近积木宽度。': 'Lower the pads on either side of the object and select Close. The slider sets the target gap. The measured gap in millimeters should be close to the block width during a grasp.',
    'Piper 水果入篮': 'Collecting fruit with Piper',
    '用腕部相机对准香蕉中段，让两指横跨果身。将香蕉长边对齐篮子长边，靠近篮口再松开。': 'Use the wrist camera to center the fingers across the middle of the banana. Align it with the long side of the basket and lower it close to the rim before releasing.',
    '调节关节': 'Adjust joints', '切换到“关节角”后逐个调整关节。双臂场景可以分别控制左右臂。': 'Choose Joints to adjust each joint. In dual-arm scenes you can move the arms independently.',
    '查看视角': 'Camera views', '拖动主视角旋转，滚轮缩放，双击复位。Sawyer、SO-101 和 XLeRobot 可切换俯视，单臂还提供侧视。XLeRobot 可切换头部视角和全景。': 'Drag the main view to orbit, scroll to zoom and double-click to reset. Sawyer, SO-101 and XLeRobot have an overhead view. Single-arm variants also have a side view. XLeRobot adds head and wide views.',
    '仅供仿真。模型基于公开的机器人描述和网格，部分碰撞几何经过简化，未覆盖完整的自碰撞和轨迹碰撞检查。': 'Simulation only. Models use public robot descriptions and meshes. Some collision shapes are simplified, and self-collision and trajectory checks are incomplete. ',
    '模型与许可声明': 'Model credits and licenses',

    '开合抽屉': 'Drawer cycle',
    '弹簧按钮': 'Press button',
    '推 T 形块': 'Push T',
    '双臂触达': 'Dual reach',
    '数字排序': 'Sort digits',
    '双篮分拣': 'Sort fruit',
    '翻转杯子': 'Flip cup',
    '双盘入架': 'Rack plates',
    '夹住把手拉开至少 14 cm，松手后再推回并撤离。': 'Pull the handle at least 14 cm. Release, push the drawer closed and withdraw.',
    '从上方按下红色按钮，再抬手让按钮回弹。': 'Press the red button from above, then lift the gripper to let it spring back.',
    '沿桌面将 T 形块推入轮廓，保持方向一致后撤回夹爪。': 'Slide the T into its outline without lifting it. Match the angle and withdraw.',
    '两臂指尖中心对准同色光环，同时保持 0.5 秒。': 'Center both grippers in their matching rings for 0.5 seconds.',
    '按标记从左至右排出最大三位数，松开两爪。': 'Make the largest three-digit number from left to right. Release both grippers.',
    '香蕉放入黄色篮，其他水果放入青色篮。': 'Put bananas in the yellow basket and all other fruit in the teal basket.',
    '沿 Y 轴靠近并侧夹杯身，抬高后绕工具 Z 轴转动 −180°，放稳松爪。': 'Move along +Y, grip and lift. Rotate −180° about tool Z. Set down and release.',
    '夹住两只盘子的上沿，移入同色盘架，松开双爪。': 'Grip both plates by the rim, lower them into matching racks and release.',
    '方块已抬离桌面，请重置任务。': 'The T left the table. Reset to try again.',
    '张开夹爪，松开把手。': 'Open the gripper to release the handle.',
    '推回抽屉，再将夹爪抬离把手。': 'Push the drawer closed and lift the gripper clear.',
    '抬起夹爪，让按钮回弹。': 'Lift the gripper to let the button spring back.',
    '将夹爪撤回起点圆环内。': 'Return the gripper to the starting ring.',
    '演示任务': 'Run demo',
    '从初始位置演示当前任务': 'Run the current task from its starting pose',
    '按钮': 'Button',
    '把手': 'Handle',
    '方块': 'Tile',
    '无法创建任务场景': 'Could not create task scene',
    '切换夹爪槽位抓积木，或练习开合抽屉、按压弹簧按钮。': 'Pick up blocks, open and close a drawer or press a spring-loaded button.',
    '从头部或双腕视角观察积木归位、数字排序和双臂触达。': 'Use the head and wrist cameras to place blocks, sort digits or reach paired targets.',
    '用单侧活动夹爪抓取积木，或将 T 形块推入目标轮廓。': 'Pick up a block with a single moving jaw or push a T into its outline.',
    '将积木放回同色区域，或让两臂同时对准目标光环。': 'Match blocks to their colors or reach both target rings at once.',
    '练习翻杯、取碗、分离叠碗、积木归位、饮料收纳和套环。': 'Flip a cup, move or unstack bowls, place a block, store a can or slide a ring onto a peg.',
    '双臂协作抬锅、堆叠积木，或将两只盘子分别放入架槽。': 'Lift a pot, stack blocks or place both plates in their racks.',
    '用腕部相机对准水果，练习单篮收纳或双篮分拣。': 'Line up fruit with the wrist camera. Collect it in one basket or sort it into two.',
    '左右各抓取 4 件水果，放入共享收纳盒或按种类分篮。': 'Pick four pieces of fruit per arm. Use a shared tray or sort by type.',
    'Sawyer、SO-101 和 XLeRobot 支持任务演示。点击“停止演示”或使用手动控制即可接管。': 'Sawyer, SO-101 and XLeRobot support task demos. Select “Stop demo” or move an arm to take over.',

    // Navigation, tasks and feedback
    '返回仿真首页': 'Back to the gallery', '选择机械臂': 'Select robot', '选择场景': 'Select task',
    '仿真': 'simulation', '全局控制': 'Simulator controls', '简约模式': 'Focus', '退出简约': 'Exit focus',
    '退出简约模式': 'Exit focus', '保持当前姿态': 'Hold current pose', '保持姿态': 'Hold', '重置场景': 'Reset',
    '任务与进度': 'Task and progress', '任务说明': 'Task instructions', '单臂任务': 'Single-arm task',
    '目标误差': 'Target error', '已完成': 'Complete', '加载场景…': 'Loading task…', '加载中': 'Loading',
    '正在加载模型…': 'Loading model…', '正在加载本地仿真': 'Loading simulation', '准备中': 'Preparing',
    '正在加载双臂仿真…': 'Loading dual-arm simulation…', '加载本地物理引擎': 'Loading physics engine',
    '仿真已就绪': 'Simulation ready', '动作': 'Actions', '执行中…': 'Running…', '执行浏览器 MuJoCo 仿真中…': 'Running MuJoCo…',
    '未完成': 'Incomplete', '没有可用场景': 'No tasks available', '观察两路画面': 'Check both views',
    '积木归位': 'Place block', '把红色积木放进红色方框内': 'Place the red block inside the red square.',
    '桌面取碗': 'Move bowl', '将桌面中央的黑碗放到白盘上': 'Move the black bowl from the center of the table onto the white plate.',
    '叠碗分离': 'Unstack bowls', '将白色烤盅上的黑碗放到白盘上': 'Lift the black bowl off the white ramekin and put it on the white plate.',
    '饮料收纳': 'Store can', '将黄色饮料罐放入蓝绿色收纳篮': 'Place the yellow can in the teal basket.',
    '圆环套柱': 'Ring on peg', '将蓝色圆环套到橙色立柱上': 'Slide the blue ring onto the orange peg.',
    '水果入篮': 'Collect fruit', '将三个水果放入收纳篮': 'Place all three pieces of fruit in the basket.',
    '双臂水果入盒': 'Collect fruit', '双臂水果入篮': 'Collect fruit', '将两侧的水果放入中间的收纳盒': 'Place the fruit from both sides in the center bin.',
    '双臂抬锅': 'Lift pot', '两只夹爪分别夹住两侧锅柄，一起将锅水平抬离桌面。': 'Grasp both handles and lift the pot together, keeping it level.',
    '积木堆叠': 'Stack blocks', '把红色积木放在桌面标记内，再将绿色积木叠在红色积木上，松开双爪。': 'Place the red block on the mark, stack the green block on top and release both grippers.',
    '随机布局': 'Shuffle layout', '重置当前布局': 'Reset layout', '重置当前布局，双击主视角仅复位镜头': 'Reset the layout. Double-click the main view to reset just the camera.',
    '夹指安装槽位，切换后重置场景': 'Finger slot. Changing slots resets the scene.', '切换夹指槽位会重置场景': 'Changing slots resets the scene',
    '第一槽 · 小件': 'Slot 1 · Small', '第二槽 · 原厂示例': 'Slot 2 · Factory',
    '第二槽最小间距 15.5 mm，抓取 48 mm 积木。': 'Slot 2 closes to 15.5 mm. Pick up the 48 mm block.',
    '第一槽可完全闭合，抓取 32 mm 积木。': 'Slot 1 closes fully. Pick up the 32 mm block.',
    '夹起积木，放到桌面的绿色标记内。': 'Pick up the block and place it on the green mark.',
    '左右臂分别将积木放到同色标记内。': 'Use each arm to place its block on the matching mark.',
    '底盘已固定。左右臂分别将积木放到同色标记内。': 'The base is fixed. Place each block on the matching mark.',
    '从初始位置演示一次抓取': 'Run a pick-and-place demo from the starting pose', '演示抓取': 'Run demo', '停止演示': 'Stop demo',
    '演示中，随时可接管': 'Demo running. Move an arm to take over.', '已停止移动': 'Motion stopped', '积木已归位': 'Block placed',
    '点按微调，长按连续移动': 'Tap to step, hold to move', '已保持当前姿态': 'Holding position', '场景已重置': 'Scene reset',

    // Views and controls
    '仿真视角': 'Simulation views', '画面和状态': 'Views and state', '主视角': 'Main view',
    '主视角，拖动旋转、滚轮缩放、双击复位': 'Main view. Drag to orbit, scroll to zoom and double-click to reset.',
    '拖动旋转，滚轮缩放，双击恢复视角': 'Drag to orbit, scroll to zoom and double-click to reset.',
    '显示桌面网格': 'Show table grid', '恢复默认视角': 'Reset camera', '恢复视角': 'Reset camera',
    '全屏查看': 'Full screen', '切换全屏': 'Toggle full screen', '交换视角': 'Swap views',
    '交换主视角与腕部相机': 'Swap main and wrist views', '与主画面交换': 'Swap with main view',
    '双臂相机': 'Dual-arm cameras', '腕部相机': 'Wrist camera', '左腕相机': 'Left wrist', '右腕相机': 'Right wrist',
    '腕部图像类型': 'Wrist camera mode', '切换深度后，点按画面测量光轴方向的距离': 'In depth mode, tap the image to measure depth along the optical axis',
    '左腕图像类型': 'Left wrist camera mode', '右腕图像类型': 'Right wrist camera mode', '彩色': 'Color', '深度': 'Depth',
    '俯视': 'Top', '侧视': 'Side', '全景': 'Wide', '头部视角': 'Head', '末端位姿': 'Tool pose',
    '工作台坐标': 'Table coordinates', '位置': 'Position', '夹爪': 'Gripper', '积木': 'Block', '目标': 'Target',
    '基座系 · 7 轴': 'Base · 7 axes', '基座系 · 6 轴': 'Base · 6 axes', '5 轴 · 夹爪独立': '5 axes + gripper',
    '末端增量控制': 'Tool motion controls', '单臂控制': 'Arm controls', '机械臂控制': 'Arm controls',
    '末端控制': 'Tool', '左臂': 'Left arm', '右臂': 'Right arm', '双臂同步': 'Sync',
    '开启后，操作任一侧会让两臂同时执行相同增量。Esc 取消同步': 'Apply each step to both arms. Press Esc to stop syncing.',
    '夹爪开度': 'Gripper gap', '指垫实际间距': 'Measured pad gap', '闭合': 'Close', '夹紧': 'Close', '张开': 'Open',
    '夹爪开度，毫米': 'Gripper gap in millimeters', '夹爪目标开度百分比': 'Target opening in percent',
    '闭合夹爪': 'Close gripper', '夹紧夹爪': 'Close gripper', '张开夹爪': 'Open gripper',
    '开度减小 1 mm': 'Decrease gap by 1 mm', '开度增加 1 mm': 'Increase gap by 1 mm',
    '夹爪减小 5 毫米': 'Decrease gap by 5 mm', '夹爪增大 5 毫米': 'Increase gap by 5 mm',
    '减小 5 mm': 'Decrease by 5 mm', '增大 5 mm': 'Increase by 5 mm', '调整夹爪开度': 'Set gripper gap', '调整夹爪': 'Adjust gripper',
    '增量坐标系': 'Motion frame', '基座系': 'Base', '工具系': 'Tool', '世界系': 'World',
    '世界系，两臂共用同一组固定方向': 'World frame. Both arms use the same fixed axes.',
    '工具系，各自沿当前夹爪轴运动': 'Tool frame. Each arm follows its own gripper axes.',
    '世界坐标系 · 角度 (°)': 'World frame · Angle (°)', '世界坐标系 · 位置 (mm)': 'World frame · Position (mm)',
    '操作方式': 'Control mode', '按钮控制': 'Buttons', '拖拽控制': 'Drag', '关节角': 'Joints',
    '展开关节角控制': 'Show joint controls', '收起关节角控制': 'Hide joint controls', '关节角控制': 'Joint controls',
    '1° / 步': '1° / step', '平移控制': 'Translation controls', '平移': 'Move', '平移步长': 'Translation step',
    '旋转控制': 'Rotation controls', '旋转': 'Rotate', '旋转步长': 'Rotation step', '平移 · mm': 'Move · mm', '旋转 · °': 'Rotate · °',
    '自定义平移步长，毫米': 'Custom translation step in millimeters', '自定义旋转步长，度': 'Custom rotation step in degrees',
    '前后': 'Fwd/back', '左右': 'Left/right', '上下': 'Up/down', '滚转': 'Roll', '俯仰': 'Pitch', '偏航': 'Yaw',
    '保持当前关节与夹爪': 'Holding joints and gripper', '重置当前任务': 'Task reset',
    '拖动夹爪平移，按住 Shift 调高度': 'Drag to move. Hold Shift to change height.',
    // Errors can be shown after switching languages mid-task.
    '动作未执行': 'Motion rejected', '动作未执行，请调整目标': 'Motion rejected. Adjust the target.',
    '单次指令过大': 'Step too large', '动作受限': 'Motion limited', '已到关节限位': 'Joint limit reached',
    '逆运动学未收敛，请减小增量或调整姿态': 'IK did not converge. Try a smaller step or a different pose.',
    '关节变化过大，请减小增量或调整姿态': 'Joint change too large. Reduce the step or adjust the pose.',
    '超出可达范围，请减小步长或调整姿态': 'Out of reach. Reduce the step or adjust the pose.',
    '动力学状态异常，请重置场景': 'Invalid simulation state. Reset the scene.', '关节目标超限': 'Joint target exceeds limits',
    '未知场景': 'Unknown scene', '未知双臂任务': 'Unknown dual-arm task', '未知机械臂': 'Unknown arm',
    '夹爪开度超限': 'Gripper gap out of range', '夹爪开度应在 0–80 mm 之间': 'Gripper gap must be 0–80 mm',
    '夹爪开度应为 0 到 80 mm': 'Gripper gap must be 0–80 mm', 'Piper 夹爪开度为 0 至 100 mm': 'Piper gripper gap must be 0–100 mm',
    '相机应为 main 或 wrist': 'Choose the main or wrist camera', '请选择左臂或右臂': 'Choose the left or right arm',
    '请选择 left 或 right 腕相机': 'Choose the left or right wrist camera',
    '请选择 main、leftWrist 或 rightWrist': 'Choose main, leftWrist or rightWrist',
    '布局编号须为无符号 32 位整数': 'The layout ID must be an unsigned 32-bit integer',
    '坐标系应为 world 或 tool': 'Choose the world or tool frame', '坐标系必须为 world 或 tool': 'Choose the world or tool frame',
    '组合指令需要 joints、ee 或 gripper': 'Specify joints, ee or gripper', '夹爪增量应为有限数值': 'Gripper step must be finite',
    '关节编号为 1 至 7，增量单位为度': 'Choose a joint from 1 to 7 and specify the step in degrees',
    '请用布尔值指定 joint 或 ee 控制区显隐': 'Use a boolean to toggle joint or ee controls', '请传入回调函数': 'Provide a callback function',
    '需要六个关节角': 'Six joint angles required', '目标位姿需要有限数值': 'Target pose requires finite values',
    '增量需包含 6 个有限数值': 'The step requires six finite values', '关节增量需要 7 个有限角度': 'Seven finite joint angles required',
    '每步合计最多平移 300 mm、旋转 90°': 'Maximum per step is 300 mm and 90°', '双臂动作格式错误': 'Invalid dual-arm command',
    '缺少末端或夹爪增量': 'Missing tool or gripper step', '末端需要 6 个有限数，夹爪需要 1 个有限数': 'Expected six finite tool values and one gripper value',
    '浏览器未允许全屏': 'Full screen is unavailable', '环境光贴图尺寸错误': 'Invalid lighting texture dimensions',
    'Piper 模型加载失败': 'Could not load the Piper model', '无法启动仿真，请刷新页面或启用 WebGL。': 'Could not start the simulation. Refresh the page or enable WebGL.',
    '加载失败：请使用支持 WebGL 2 与 WebAssembly 的现代浏览器，并完整保留本目录。': 'Could not load. Check the files and use a browser with WebGL 2 and WebAssembly.',
  };
  const side = {左臂:'Left arm', 右臂:'Right arm'};
  function translate(s) {
    if (Object.hasOwn(english, s)) return english[s];
    if (s.startsWith('⚠ ')) return '⚠ ' + translate(s.slice(2));
    if (s.startsWith('Skydive · ')) return 'Skydive · ' + translate(s.slice('Skydive · '.length));
    const arm = s.match(/^(左臂|右臂)\s*(.+)$/);
    if (arm) return side[arm[1]] + ' ' + translate(arm[2]);
    const task = s.match(/^(切换至|正在执行：|加载失败：|仿真无法运行，建议用最新版 Chrome 打开。)(.*)$/);
    if (task) return ({'切换至':'Switch to ', '正在执行：':'Running · ', '加载失败：':'Load failed. ',
      '仿真无法运行，建议用最新版 Chrome 打开。':'Simulation unavailable. Try a recent version of Chrome. '})[task[1]] + translate(task[2]);
    const loading = s.match(/^正在加载 (.+?)(?: 仿真)?…$/);
    if (loading) return 'Loading ' + translate(loading[1]) + '…';
    const action = s.match(/^(J\d|R?[XYZxyz]|俯仰|滚转) (减少|增加|减小|增大)( 1 度)?$/);
    if (action) return (action[2][0] === '减' ? 'Decrease ' : 'Increase ') + translate(action[1]) + (action[3] ? ' by 1°' : '');
    return s.replace(/(单臂|双臂)仿真$/, (_, a) => english[a] + ' simulation')
      .replace(/ · (单臂|双臂)$/, (_, a) => ' · ' + english[a])
      .replace(/^需要 (\d+) 个有限数值$/, 'Expected $1 finite values')
      .replace(/^桌面训练 /, 'Tabletop ').replace(/(\d) 轴$/, '$1 axes')
      .replace(/^末端增量$/, 'tool motion').replace(/^(J\d) 关节角$/, '$1 angle')
      .replace(/^设定 /, 'Set ').replace(/^平移 /, 'Move ').replace(/^旋转 /, 'Rotate ')
      .replace(/^目标开度 /, 'Target gap ').replace(/ 连续$/, ' continuous')
      .replace('俯仰', 'Pitch').replace('滚转', 'Roll').replace('超出关节限位', 'exceeds joint limits')
      .replace('超出 Piper 限位', 'exceeds Piper limits').replace('步长范围 ', 'Step range ')
      .replace('目标不可达：位置误差 ', 'Out of reach. Position error ').replace('，姿态误差 ', ', orientation error ')
      .replace('；请减小步幅或调整姿态', '. Reduce the step or adjust the pose.')
      .replace('无法加载资源 ', 'Failed to load ').replace('模型资源加载失败 ', 'Failed to load model ').replace('模型缺少 ', 'Missing model component ');
  }

  const key = 'skydive.language';
  const originals = new WeakMap();
  const attributes = ['title', 'aria-label', 'alt', 'placeholder'];
  function preference() {
    try { return localStorage.getItem(key) === 'en' ? 'en' : 'zh-CN'; }
    catch { return null; }
  }
  let language = preference() || 'zh-CN';
  let control;

  // Keep the source on the actual text/attribute node. Newly rendered panels
  // can be collected normally, and switching back never needs a reverse lookup.
  function localize(node, source = originals.get(node) ?? node.nodeValue) {
    if (language === 'en' && /[\u3400-\u9fff]/.test(source)) {
      originals.set(node, source);
      const value = source.trim();
      const translated = source.replace(value, () => translate(value));
      if (node.nodeValue !== translated) node.nodeValue = translated;
    } else {
      originals.delete(node);
      if (node.nodeValue !== source) node.nodeValue = source;
    }
  }
  function text(element, source) {
    const node = element.firstChild;
    if (node?.nodeType === Node.TEXT_NODE && !node.nextSibling) {
      if ((originals.get(node) ?? node.data) !== source) localize(node, source);
    } else if (source) {
      element.textContent = source;
      localize(element.firstChild, source);
    }
  }
  function attr(element, name, source) {
    if (!element.hasAttribute(name)) element.setAttribute(name, source);
    localize(element.getAttributeNode(name), source);
  }
  // Visit static markup once when mounted and on explicit language changes.
  // Camera frames and numeric telemetry do not need a DOM observer.
  function refresh(root = document) {
    if (root.nodeType === Node.TEXT_NODE) { localize(root); return; }
    if (root.nodeType === Node.ELEMENT_NODE) {
      if (root === control || root.matches('script, style, svg, template')) return;
      for (const name of attributes) {
        const attribute = root.getAttributeNode(name);
        if (attribute) localize(attribute);
      }
      if (root.matches('meta[name="description"]')) localize(root.getAttributeNode('content'));
    }
    for (const child of root.childNodes) refresh(child);
  }
  function apply() {
    document.documentElement.lang = language;
    control.setAttribute('aria-label', language === 'en' ? 'Language' : '语言选择');
    for (const button of control.querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(button.lang === language));
    }
    refresh();
  }
  function mount(nav) {
    control = document.createElement('div');
    control.className = 'language-switch';
    control.setAttribute('role', 'group');
    control.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/>' +
      '<ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/></svg>' +
      '<div class="language-track"><button type="button" lang="zh-CN" title="简体中文">中文</button>' +
      '<button type="button" lang="en" aria-label="English" title="English">EN</button></div>';
    nav.append(control);
    // Browser history may restore the gallery without running its scripts again.
    window.addEventListener('pageshow', event => {
      if (!event.persisted) return;
      const restored = preference();
      if (restored && restored !== language) {
        language = restored;
        apply();
      }
    });
    control.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button || button.lang === language) return;
      language = button.lang;
      try { localStorage.setItem(key, language); } catch { /* This page still works. */ }
      apply();
    });
    apply();
  }
  window.ArmLocale = Object.freeze({mount, refresh, text, attr});
  const gallery = document.querySelector('header nav.wrap');
  if (gallery) mount(gallery);
})();
