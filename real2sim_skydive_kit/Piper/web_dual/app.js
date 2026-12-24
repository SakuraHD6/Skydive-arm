/* Dual-arm Piper console of Skydive-Humanoid (real2sim_skydive_kit/Piper/web_dual).
 *
 * The page is robot-agnostic: it fetches /api/robots once, renders robot / scene / step
 * chips and the robot's button panels from that description, and then renders telemetry
 * from /api/state in a way that adapts to the active robot (arm vs. humanoid).
 */
(() => {
  const imgHead = document.getElementById("imgHead");
  const imgDepth = document.getElementById("imgDepth");
  const busyToast = document.getElementById("busyToast");
  const robotToast = document.getElementById("robotToast");
  const modeBadge = document.getElementById("modeBadge");
  const pageTitle = document.getElementById("pageTitle");
  const robotSelector = document.getElementById("robotSelector");
  const sceneSelector = document.getElementById("sceneSelector");
  const stepSelector = document.getElementById("stepSelector");
  const utilitySlot = document.getElementById("utilitySlot");
  const controlDeck = document.getElementById("controlDeck");

  const camTitleRgb = document.getElementById("camTitleRgb");
  const camSubRgb = document.getElementById("camSubRgb");
  const camTitleDepth = document.getElementById("camTitleDepth");
  const camSubDepth = document.getElementById("camSubDepth");

  const hudFrontCard = document.getElementById("hudFrontCard");
  const hudSideCard = document.getElementById("hudSideCard");
  const hudRadarCard = document.getElementById("hudRadarCard");
  const hudFrontTitle = document.getElementById("hudFrontTitle");
  const hudSideTitle = document.getElementById("hudSideTitle");
  const hudRadarTitle = document.getElementById("hudRadarTitle");
  const hudHandsTitle = document.getElementById("hudHandsTitle");
  const imgPoseFront = document.getElementById("imgPoseFront");
  const imgPoseSide = document.getElementById("imgPoseSide");
  const svgFrontPose = document.getElementById("svgFrontPose");
  const svgSidePose = document.getElementById("svgSidePose");
  const svgTopRadar = document.getElementById("svgTopRadar");
  const hudFrontBadge = document.getElementById("hudFrontBadge");
  const hudSideBadge = document.getElementById("hudSideBadge");
  const hudRadarBadge = document.getElementById("hudRadarBadge");
  const hudHandsMeta = document.getElementById("hudHandsMeta");
  const handsPair = document.getElementById("handsPair");
  const hudReceiptBar = document.getElementById("hudReceiptBar");
  const hudReceiptTag = document.getElementById("hudReceiptTag");
  const hudReceiptText = document.getElementById("hudReceiptText");

  const elStepCount = document.getElementById("valStepCount");
  const elTaskProgress = document.getElementById("valTaskProgress");
  const valHeightLabel = document.getElementById("valHeightLabel");
  const elHeight = document.getElementById("valHeight");
  const valGripperLabel = document.getElementById("valGripperLabel");
  const elGrippers = document.getElementById("valGrippers");
  const elLastAction = document.getElementById("valLastAction");
  const elWarning = document.getElementById("valWarning");

  let ROBOTS = [];
  let currentRobotId = null;
  let currentSceneId = null;
  let currentStep = null;
  let isBusy = false;
  let pollTimer = null;
  let lastStatus = null;

  // ------------------------------------------------------------------ helpers
  const byId = (id) => ROBOTS.find((r) => r.id === id);
  const fmt = (v, d = 1) => (Number.isFinite(Number(v)) ? Number(v).toFixed(d) : "—");

  function chip(label, cls, onClick, title) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = cls;
    b.textContent = label;
    if (title) b.title = title;
    b.addEventListener("click", onClick);
    return b;
  }

  function setBusy(busy, label = "") {
    isBusy = busy;
    controlDeck.querySelectorAll("button[data-action]").forEach((b) => { b.disabled = busy; });
    utilitySlot.querySelectorAll("button").forEach((b) => { b.disabled = busy; });
    if (busy) {
      busyToast.textContent = label ? `正在执行: ${label} ...` : "正在执行物理仿真...";
      busyToast.classList.add("show");
    } else {
      busyToast.classList.remove("show");
    }
  }

  function showToast(text, ms = 1600) {
    robotToast.textContent = text;
    robotToast.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => robotToast.classList.remove("show"), ms);
  }

  async function post(url, body) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  // ------------------------------------------------------------------ top bar rendering
  function renderTopBar() {
    const robot = byId(currentRobotId);

    // Robot chips
    robotSelector.querySelectorAll("button").forEach((b) => b.remove());
    for (const r of ROBOTS) {
      const c = chip(r.short, "chip-btn" + (r.id === currentRobotId ? " active" : ""), () => switchRobot(r.id, r.default_scene), r.description);
      robotSelector.appendChild(c);
    }

    // Scene chips for the active robot
    sceneSelector.querySelectorAll("button").forEach((b) => b.remove());
    for (const s of robot.scenes) {
      const c = chip(s.name, "chip-btn" + (s.id === currentSceneId ? " active" : ""), () => switchScene(s.id), s.label);
      sceneSelector.appendChild(c);
    }

    // Step profile chips
    stepSelector.querySelectorAll("button").forEach((b) => b.remove());
    for (const p of robot.step_profiles) {
      const c = chip(p.name, "chip-btn" + (p.id === currentStep ? " active" : ""), () => sendAction(`step_${p.id}`));
      c.dataset.action = `step_${p.id}`;
      stepSelector.appendChild(c);
    }

    // Utility buttons (hold / home / reset ...)
    utilitySlot.querySelectorAll("button").forEach((b) => b.remove());
    for (const a of robot.utility_actions) {
      const danger = a === "reset";
      const c = chip(robot.utility_labels[a] || a, "util-btn" + (danger ? " danger" : ""), () => sendAction(a));
      c.dataset.action = a;
      utilitySlot.appendChild(c);
    }

    pageTitle.textContent = `${robot.name} · 控制台`;
    camTitleRgb.textContent = `1. ${robot.camera_titles.rgb}`;
    camTitleDepth.textContent = `2. ${robot.camera_titles.depth}`;

    // HUD card visibility by robot kind
    const hud = robot.hud || {};
    const dual = robot.kind === "arm_dual";
    hudSideCard.hidden = !hud.side;
    hudFrontTitle.textContent = hud.front || "姿态";
    hudSideTitle.textContent = hud.side || "姿态 · 侧面";
    // The dual-arm console has one radar card per arm with fixed titles in the page.
    if (!dual) hudRadarTitle.textContent = hud.radar_title || "俯视雷达 (X-Y)";
    hudHandsTitle.textContent = hud.hands === "gripper_dual" ? "双臂夹爪 & 动作回执" : (hud.hands === "gripper" ? "夹爪 & 动作回执" : "末端执行器 & 动作回执");
    document.body.dataset.kind = robot.kind;
  }

  // ------------------------------------------------------------------ control deck
  function panelShell(panel) {
    const sec = document.createElement("section");
    sec.className = `panel panel-${panel.id}`;
    const head = document.createElement("div");
    head.className = "panel-head";
    const h2 = document.createElement("h2");
    h2.textContent = panel.title;
    head.appendChild(h2);
    if (panel.tag) {
      const tag = document.createElement("span");
      tag.className = "panel-tag";
      tag.textContent = panel.tag;
      head.appendChild(tag);
    }
    sec.appendChild(head);
    return sec;
  }

  function actionBtn(b, center) {
    const el = document.createElement("button");
    el.type = "button";
    el.className = `act-btn ${b.cls}`;
    el.dataset.action = b.action;
    el.textContent = b.label;
    el.addEventListener("click", () => sendAction(b.action, b.label));
    return el;
  }

  function renderControlDeck() {
    const robot = byId(currentRobotId);
    controlDeck.innerHTML = "";
    // Dual arm: one row of panels per arm, so it is always visible which arm a button drives.
    const groups = robot.kind === "arm_dual"
      ? robot.arms.map((side) => ({ side, panels: robot.panels.filter((p) => p.side === side) }))
      : [{ side: null, panels: robot.panels }];
    for (const group of groups) {
      if (group.side) {
        const row = document.createElement("div");
        row.className = `arm-row arm-row-${group.side}`;
        row.dataset.side = group.side;
        controlDeck.appendChild(row);
        for (const panel of group.panels) row.appendChild(buildPanel(panel, robot));
        continue;
      }
      for (const panel of group.panels) controlDeck.appendChild(buildPanel(panel, robot));
    }
    // Apply the active step profile highlight after the deck is rebuilt.
    highlightStep();
  }

  function buildPanel(panel, robot) {
    const sec = panelShell(panel);
    const bySlot = Object.fromEntries(panel.buttons.map((b) => [b.slot, b]));

      if (panel.layout === "dpad_z") {
        const wrap = document.createElement("div");
        wrap.className = "arm-layout";
        const dpad = document.createElement("div");
        dpad.className = "dpad";
        const center = document.createElement("div");
        center.className = "dpad-center";
        center.innerHTML = panel.center || "";
        dpad.append(document.createElement("div"), actionBtn(bySlot.up), document.createElement("div"));
        dpad.append(actionBtn(bySlot.left), center, actionBtn(bySlot.right));
        dpad.append(document.createElement("div"), actionBtn(bySlot.down), document.createElement("div"));
        const zcol = document.createElement("div");
        zcol.className = "z-col";
        zcol.append(actionBtn(bySlot.zup), actionBtn(bySlot.zdown));
        wrap.append(dpad, zcol);
        sec.appendChild(wrap);
      } else if (panel.layout === "dpad_walk") {
        const dpad = document.createElement("div");
        dpad.className = "dpad";
        const center = document.createElement("div");
        center.className = "dpad-center";
        center.innerHTML = panel.center || "";
        dpad.append(document.createElement("div"), actionBtn(bySlot.up), document.createElement("div"));
        dpad.append(actionBtn(bySlot.left), center, actionBtn(bySlot.right));
        dpad.append(document.createElement("div"), actionBtn(bySlot.down), document.createElement("div"));
        sec.appendChild(dpad);
        const subs = ["sub1", "sub2", "sub3", "sub4"].filter((s) => bySlot[s]);
        if (subs.length) {
          const row = document.createElement("div");
          row.className = `sub-row ${subs.length === 4 ? "four-col" : "three-col"}`;
          subs.forEach((s) => row.appendChild(actionBtn(bySlot[s])));
          sec.appendChild(row);
        }
      } else if (panel.layout === "arm_hand") {
        const wrap = document.createElement("div");
        wrap.className = "arm-layout";
        const dpad = document.createElement("div");
        dpad.className = "dpad";
        const center = document.createElement("div");
        center.className = "dpad-center";
        center.innerHTML = panel.center || "";
        dpad.append(document.createElement("div"), actionBtn(bySlot.up), document.createElement("div"));
        dpad.append(actionBtn(bySlot.left), center, actionBtn(bySlot.right));
        dpad.append(document.createElement("div"), actionBtn(bySlot.down), document.createElement("div"));
        const zcol = document.createElement("div");
        zcol.className = "z-col";
        zcol.append(actionBtn(bySlot.zup), actionBtn(bySlot.zdown));
        const rot = document.createElement("div");
        rot.className = "rot-pair";
        rot.append(actionBtn(bySlot.rot1), actionBtn(bySlot.rot2));
        zcol.appendChild(rot);
        wrap.append(dpad, zcol);
        sec.appendChild(wrap);
        const grip = document.createElement("div");
        grip.className = "sub-row three-col gripper-row";
        grip.append(actionBtn(bySlot.g1), actionBtn(bySlot.g2), actionBtn(bySlot.g3));
        sec.appendChild(grip);
      } else if (panel.layout === "row2x2") {
        const row = document.createElement("div");
        row.className = "sub-row two-col";
        row.append(actionBtn(panel.buttons[0]), actionBtn(panel.buttons[1]));
        const row2 = document.createElement("div");
        row2.className = "sub-row two-col";
        row2.append(actionBtn(panel.buttons[2]), actionBtn(panel.buttons[3]));
        sec.append(row, row2);
      } else if (panel.layout === "row3") {
        const row = document.createElement("div");
        row.className = "sub-row three-col gripper-row";
        panel.buttons.forEach((b) => row.appendChild(actionBtn(b)));
        sec.appendChild(row);
      } else {
        const row = document.createElement("div");
        row.className = "sub-row three-col";
        panel.buttons.forEach((b) => row.appendChild(actionBtn(b)));
        sec.appendChild(row);
      }
      return sec;
    }

  function highlightStep() {
    stepSelector.querySelectorAll("button").forEach((b) => {
      b.classList.toggle("active", b.dataset.action === `step_${currentStep}`);
    });
  }

  // ------------------------------------------------------------------ robot / scene switching
  async function switchRobot(robotId, sceneId) {
    if (isBusy || robotId === currentRobotId) return;
    setBusy(true, `切换到 ${byId(robotId)?.name || robotId}`);
    try {
      const data = await post("/api/robot", { robot: robotId, scene: sceneId });
      currentRobotId = robotId;
      currentSceneId = sceneId;
      renderTopBar();
      renderControlDeck();
      showToast(`已切换到 ${byId(robotId).name} · ${byId(robotId).scenes.find((s) => s.id === sceneId)?.name}`);
      renderState(data);
    } catch (err) {
      elWarning.textContent = `⚠ 切换失败: ${err.message}`;
    } finally {
      setBusy(false);
    }
  }

  async function switchScene(sceneId) {
    if (isBusy || sceneId === currentSceneId) return;
    setBusy(true, "切换场景");
    try {
      const data = await post("/api/robot", { robot: currentRobotId, scene: sceneId });
      currentSceneId = sceneId;
      renderTopBar();
      renderControlDeck();
      showToast(`场景已切换: ${byId(currentRobotId).scenes.find((s) => s.id === sceneId)?.name}`);
      renderState(data);
    } catch (err) {
      elWarning.textContent = `⚠ 切换失败: ${err.message}`;
    } finally {
      setBusy(false);
    }
  }

  async function sendAction(actionId, btnText) {
    if (isBusy) return;
    setBusy(true, btnText || actionId);
    const url = actionId === "reset" ? "/api/reset" : "/api/action";
    try {
      const data = await post(url, { action: actionId, robot: currentRobotId });
      renderState(data);
    } catch (err) {
      elWarning.textContent = `⚠ ${err.message}`;
    } finally {
      setBusy(false);
    }
  }

  // ------------------------------------------------------------------ HUD: arm
  // `targets` lets the dual-arm console draw one radar per arm into its own elements; when it
  // is omitted the single-arm elements are used, as before.
  function renderArmRadar(proprio, telemetry, task, targets) {
    const svg = targets?.svg || svgTopRadar;
    const badge = targets?.badge || hudRadarBadge;
    if (!svg) return;
    const accent = targets?.color || "#34d399";
    const accentText = targets?.textColor || "#6ee7b7";
    const b = proprio.workspace_bounds_cm || { x: [8, 46], y: [-30, 30] };
    const tcp = proprio.tcp_cm || [0, 0, 0];
    const tgt = proprio.tcp_target_cm || tcp;
    // Top-down: +X forward -> up, +Y left -> left
    const W = 220, H = 150, margin = 18;
    const sx = (W - 2 * margin) / (b.y[1] - b.y[0]);
    const sy = (H - 2 * margin) / (b.x[0] === b.x[1] ? 1 : (b.x[1] - b.x[0]));
    const s = Math.min(sx, sy);
    const P = (x, y) => [W / 2 - y * s, H - margin - (x - b.x[0]) * s];

    const corners = [P(b.x[0], b.y[1]), P(b.x[1], b.y[1]), P(b.x[1], b.y[0]), P(b.x[0], b.y[0])];
    const base = P(0, 0);
    const wrist = P(tcp[0], tcp[1]);
    const target = P(tgt[0], tgt[1]);

    let fruitSvg = "";
    const fruits = telemetry?.fruits || {};
    for (const [name, f] of Object.entries(fruits)) {
      if (f.in_basket) continue;
      const p = P(f.xyz_cm[0], f.xyz_cm[1]);
      const color = { apple: "#ef4444", orange: "#f59e0b", banana: "#eab308" }[name] || "#a78bfa";
      fruitSvg += `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="5" fill="${color}" stroke="#fff" stroke-width="1"/><text x="${(p[0] + 7).toFixed(1)}" y="${(p[1] + 3).toFixed(1)}" fill="#e2e8f0" font-size="8" font-weight="700">${f.label}</text>`;
    }
    const bk = telemetry?.basket_xyz_cm;
    let basketSvg = "";
    if (bk) {
      const p = P(bk[0], bk[1]);
      basketSvg = `<rect x="${(p[0] - 9).toFixed(1)}" y="${(p[1] - 7).toFixed(1)}" width="18" height="14" rx="2" fill="none" stroke="#fb923c" stroke-width="1.6"/><text x="${(p[0] - 9).toFixed(1)}" y="${(p[1] + 18).toFixed(1)}" fill="#fdba74" font-size="8" font-weight="700">篮子</text>`;
    }

    const held = task?.held_fruit_label;
    badge.textContent = held ? `夹持: ${held}` : (task?.in_basket_count ? `已入篮 ${task.in_basket_count}/${task.total_fruits}` : "空闲");
    badge.className = "hud-badge " + (held ? "warn" : "ok");

    svg.innerHTML = `
      <rect x="${corners[0][0].toFixed(1)}" y="${corners[0][1].toFixed(1)}" width="${(corners[1][0] - corners[0][0]).toFixed(1)}" height="${(corners[3][1] - corners[0][1]).toFixed(1)}" fill="rgba(16,185,129,0.06)" stroke="#38bdf877" stroke-width="1" stroke-dasharray="3,2"/>
      ${fruitSvg}${basketSvg}
      <line x1="${base[0]}" y1="${base[1]}" x2="${wrist[0].toFixed(1)}" y2="${wrist[1].toFixed(1)}" stroke="${accent}" stroke-width="2.2" stroke-opacity="0.8"/>
      ${Math.hypot(tgt[0] - tcp[0], tgt[1] - tcp[1]) > 1.5 ? `<circle cx="${target[0].toFixed(1)}" cy="${target[1].toFixed(1)}" r="6" fill="none" stroke="#38bdf8" stroke-width="1.2" stroke-dasharray="2,2"/>` : ""}
      <circle cx="${base[0]}" cy="${base[1]}" r="6" fill="#1e293b" stroke="#94a3b8" stroke-width="1.4"/>
      <circle cx="${wrist[0].toFixed(1)}" cy="${wrist[1].toFixed(1)}" r="5.5" fill="${accent}" stroke="#ecfdf5" stroke-width="1.4"/>
      <text x="${(wrist[0] + 8).toFixed(1)}" y="${(wrist[1] + 3).toFixed(1)}" fill="${accentText}" font-size="9.5" font-weight="800">TCP</text>
      <text x="${W / 2 - 12}" y="11" fill="#94a3b8" font-size="8.5" font-weight="700">↑ 前方</text>
    `;
  }

  function gripperCardHtml(proprio, task, options) {
    const pct = Math.max(0, Math.min(100, Number(proprio.gripper_open_pct ?? 0)));
    const mm = Number(proprio.gripper_open_mm ?? 0);
    const held = task?.held_fruit_label;
    const code = held ? "grasped" : (proprio.gripper_contacts && (proprio.gripper_contacts.link7?.length || proprio.gripper_contacts.link8?.length) ? "touch" : (pct < 5 ? "closed" : "open"));
    const label = held ? `夹持 ${held}` : (code === "touch" ? "接触" : (code === "closed" ? "已闭合 (空)" : "张开"));
    const name = options?.name || "平行夹爪";
    const fillClass = options?.fillClass || "left";
    return `
      <div class="hand-box ${options?.boxClass || "left-box"}">
        <div class="hand-box-top">
          <span class="hand-side ${options?.sideClass || "left"}">${name}</span>
          <span class="hand-pill ${code}">${label}</span>
        </div>
        <div class="grip-meter">
          <div class="grip-track"><div class="grip-fill ${fillClass}" style="width:${pct.toFixed(0)}%"></div></div>
          <div class="grip-scale"><span>闭</span><span>${pct.toFixed(0)}%</span><span>开</span></div>
        </div>
        <div class="grip-meta">
          <span>工具俯角 <b>${fmt(proprio.tilt_deg, 0)}°</b></span>
          <span>腕部旋转 <b>${fmt(proprio.roll_deg, 0)}°</b></span>
        </div>
      </div>
    `;
  }

  function renderGripper(proprio, task) {
    hudHandsMeta.textContent = `开度 ${Number(proprio.gripper_open_mm ?? 0).toFixed(0)} mm / 35 mm`;
    handsPair.innerHTML = gripperCardHtml(proprio, task);
  }

  // ------------------------------------------------------------------ HUD: dual arm
  const DUAL_COLORS = {
    left: { accent: "#38bdf8", text: "#7dd3fc" },
    right: { accent: "#34d399", text: "#6ee7b7" },
  };

  function renderDualArm(data) {
    const arms = data.arms || {};
    const receipt = data.proprio?.last_receipt || { level: "info", text: data.last_action || "已就绪" };

    valHeightLabel.textContent = "末端高度 (左 / 右)";
    const h = (side) => fmt(arms[side]?.proprio?.tcp_cm?.[2], 1);
    elHeight.textContent = `${h("left")} / ${h("right")} cm`;
    const gripLabelOf = (side) => {
      const arm = arms[side];
      if (!arm) return "—";
      return arm.task?.held_fruit_label ? `夹持 ${arm.task.held_fruit_label}` : (arm.gripper === "open" ? "张开" : "闭合");
    };
    valGripperLabel.textContent = "夹爪 (左 / 右)";
    elGrippers.textContent = `左 ${gripLabelOf("left")} · 右 ${gripLabelOf("right")}`;
    const task = data.task || {};
    elTaskProgress.textContent = task.success ? "任务完成" : `${task.in_basket_count ?? 0} / ${task.total_fruits ?? 0} 入篮`;

    // Per-arm radar and gripper cards.
    renderArmRadar(arms.left?.proprio || {}, arms.left?.telemetry, arms.left?.task, { svg: document.getElementById("svgTopRadar"), badge: hudRadarBadge, ...DUAL_COLORS.left });
    renderArmRadar(arms.right?.proprio || {}, arms.right?.telemetry, arms.right?.task, { svg: document.getElementById("svgTopRadarRight"), badge: document.getElementById("hudRadarBadgeRight"), ...DUAL_COLORS.right });
    hudHandsMeta.textContent = `左 ${fmt(arms.left?.proprio?.gripper_open_mm, 0)} mm · 右 ${fmt(arms.right?.proprio?.gripper_open_mm, 0)} mm`;
    handsPair.innerHTML =
      gripperCardHtml(arms.left?.proprio || {}, arms.left?.task, { name: "左臂夹爪", fillClass: "left", sideClass: "left", boxClass: "left-box" }) +
      gripperCardHtml(arms.right?.proprio || {}, arms.right?.task, { name: "右臂夹爪", fillClass: "right", sideClass: "right", boxClass: "right-box" });

    // Joint readout for both arms side by side (replaces the single-arm stick figure).
    if (svgFrontPose) {
      const names = ["J1", "J2", "J3", "J4", "J5", "J6"];
      const row = (q, color, x0) => names.map((n, i) => {
        const v = Number(q?.[i]) || 0;
        return `<text x="${x0}" y="${22 + i * 17}" fill="#94a3b8" font-size="9">${n}</text>
          <text x="${x0 + 22}" y="${22 + i * 17}" fill="${color}" font-size="10" font-family="Consolas,monospace">${v.toFixed(0).padStart(4)}°</text>`;
      }).join("");
      svgFrontPose.innerHTML =
        `<text x="70" y="12" fill="#7dd3fc" font-size="9.5" font-weight="700">左臂</text><text x="150" y="12" fill="#6ee7b7" font-size="9.5" font-weight="700">右臂</text>` +
        row(arms.left?.joint_degrees, "#7dd3fc", 48) + row(arms.right?.joint_degrees, "#6ee7b7", 128) +
        `<text x="70" y="148" fill="#64748b" font-size="8">关节角 (度)</text>`;
      svgFrontPose.style.display = "block";
    }

    hudReceiptBar.className = `receipt-bar ${receipt.level || "info"}`;
    hudReceiptTag.textContent = { ok: "成功", warn: "提醒", error: "急停", info: "状态" }[receipt.level || "info"] || "回执";
    hudReceiptText.textContent = receipt.text || "";
  }

  function renderArmSkelFront(proprio) {
    // Simple stick figure of the arm in the front (Y-Z) plane using joint angles is not
    // meaningful for a 6-DOF arm; show the third-person image instead and a compact readout.
    if (!svgFrontPose) return;
    const q = proprio.arm_q_deg || [0, 0, 0, 0, 0, 0];
    const names = ["J1", "J2", "J3", "J4", "J5", "J6"];
    const rows = names.map((n, i) => {
      const v = q[i] || 0;
      const w = Math.min(1, Math.abs(v) / 180) * 40;
      const x0 = v >= 0 ? 110 : 110 - w;
      return `<text x="70" y="${18 + i * 16}" fill="#94a3b8" font-size="9">${n}</text>
        <rect x="70" y="${22 + i * 16}" width="80" height="5" rx="2" fill="#0f172a" stroke="#243554" stroke-width="0.6"/>
        <rect x="${x0.toFixed(1)}" y="${22 + i * 16}" width="${w.toFixed(1)}" height="5" rx="2" fill="${i < 3 ? "#38bdf8" : "#34d399"}"/>
        <text x="154" y="${18 + i * 16}" fill="#e2e8f0" font-size="9" font-family="Consolas,monospace">${v.toFixed(0).padStart(4)}°</text>`;
    }).join("");
    svgFrontPose.innerHTML = rows + `<text x="70" y="142" fill="#64748b" font-size="8">关节角 (度)</text>`;
  }

  // ------------------------------------------------------------------ HUD: humanoid (G1)
  const FINGER_NAMES = ["拇", "食", "中", "无", "小"];

  function renderG1Front(proprio) {
    if (!svgFrontPose || !proprio?.skeleton?.joints) return;
    const j = proprio.skeleton.joints;
    const tilt = Number(proprio.tilt_deg ?? 0);
    hudFrontBadge.textContent = `倾角 ${fmt(tilt, 1)}°`;
    hudFrontBadge.className = "hud-badge " + (tilt > 10 ? "bad" : tilt > 5 ? "warn" : "ok");
    const P = (pt) => [108 + pt[1] * 138, 137 - pt[2] * 85];
    const pts = {};
    for (const k of Object.keys(j)) pts[k] = P(j[k]);
    const pl = (a, b, c) => `${pts[a][0].toFixed(1)},${pts[a][1].toFixed(1)} ${pts[b][0].toFixed(1)},${pts[b][1].toFixed(1)} ${pts[c][0].toFixed(1)},${pts[c][1].toFixed(1)}`;
    svgFrontPose.innerHTML = `
      <line x1="18" y1="137" x2="202" y2="137" stroke="#334155" stroke-width="1.5"/>
      <g stroke="#64748b" stroke-width="6.5" stroke-linecap="round" fill="none">
        <polyline points="${pl("r_hip", "r_knee", "r_ankle")}"/><polyline points="${pl("l_hip", "l_knee", "l_ankle")}"/>
      </g>
      <polygon points="${pts.r_hip},${pts.l_hip},${pts.l_shoulder},${pts.r_shoulder}" fill="#1e293b" stroke="#64748b" stroke-width="1.6"/>
      <line x1="${pts.pelvis[0]}" y1="${pts.pelvis[1]}" x2="${pts.head[0]}" y2="${pts.head[1] + 9}" stroke="#475569" stroke-width="2.2"/>
      <rect x="${pts.head[0] - 10}" y="${pts.head[1] - 10}" width="20" height="17" rx="6" fill="#1e293b" stroke="#94a3b8" stroke-width="1.6"/>
      <polyline points="${pl("r_shoulder", "r_elbow", "r_wrist")}" fill="none" stroke="#10b981" stroke-width="5.5" stroke-linecap="round"/>
      <polyline points="${pl("l_shoulder", "l_elbow", "l_wrist")}" fill="none" stroke="#0ea5e9" stroke-width="5.5" stroke-linecap="round"/>
      <circle cx="${pts.r_wrist[0]}" cy="${pts.r_wrist[1]}" r="5" fill="#34d399" stroke="#ecfdf5" stroke-width="1.3"/>
      <circle cx="${pts.l_wrist[0]}" cy="${pts.l_wrist[1]}" r="5" fill="#38bdf8" stroke="#f0f9ff" stroke-width="1.3"/>
    `;
  }

  function renderG1Hands(proprio, data) {
    const hands = proprio?.hands;
    if (!hands) return;
    hudHandsMeta.textContent = "灵巧手";
    const side = (s, name, cls) => {
      const h = hands[s] || {};
      const closures = h.finger_closure_5 || [0, 0, 0, 0, 0];
      const normals = h.touch_normals_5 || [0, 0, 0, 0, 0];
      let bars = "";
      for (let i = 0; i < 5; i++) {
        const pct = Math.max(4, Math.min(100, Number(closures[i] || 0)));
        const force = Number(normals[i] || 0);
        const led = force > 120 ? "firm" : force > 10 ? "light" : "";
        bars += `<div class="finger-col"><span class="f-led ${led}"></span><div class="f-track"><div class="f-fill ${s}" style="height:${pct.toFixed(0)}%"></div></div><span class="f-lbl">${FINGER_NAMES[i]}</span></div>`;
      }
      return `<div class="hand-box ${s}-box"><div class="hand-box-top"><span class="hand-side ${s}">${name}</span><span class="hand-pill ${h.status_code || "open"}">${h.status_label || "张开"}</span></div><div class="finger-row">${bars}</div></div>`;
    };
    handsPair.innerHTML = side("left", "左手 L") + side("right", "右手 R");
  }

  function renderG1Radar(proprio) {
    if (!svgTopRadar || !proprio) return;
    const b = proprio.workspace_bounds || { x_min: 0.14, x_max: 0.48, y_base: 0.15, y_slope: 0.42, y_max: 0.32 };
    const lAct = proprio.hand_rel_actual?.left || [0.23, 0.16, 0.05];
    const rAct = proprio.hand_rel_actual?.right || [0.23, -0.16, 0.05];
    const P = (x, y) => [110 - y * 215, 126 - x * 195];
    const yOut = (x) => Math.min(b.y_max, b.y_base + b.y_slope * x);
    const cNL = P(b.x_min, yOut(b.x_min)), cNR = P(b.x_min, -yOut(b.x_min)), cFL = P(b.x_max, yOut(b.x_max)), cFR = P(b.x_max, -yOut(b.x_max));
    const pL = P(lAct[0], lAct[1]), pR = P(rAct[0], rAct[1]);
    svgTopRadar.innerHTML = `
      <polygon points="${cNL},${cFL},${cFR},${cNR}" fill="rgba(16,185,129,0.06)" stroke="#38bdf877" stroke-width="1.2"/>
      <rect x="78" y="119" width="64" height="12" rx="6" fill="#1e293b" stroke="#64748b" stroke-width="1.4"/>
      <line x1="84" y1="123" x2="${pL[0].toFixed(1)}" y2="${pL[1].toFixed(1)}" stroke="#0ea5e9" stroke-width="2.4"/>
      <line x1="136" y1="123" x2="${pR[0].toFixed(1)}" y2="${pR[1].toFixed(1)}" stroke="#10b981" stroke-width="2.4"/>
      <circle cx="${pL[0].toFixed(1)}" cy="${pL[1].toFixed(1)}" r="5.5" fill="#38bdf8" stroke="#f0f9ff" stroke-width="1.4"/>
      <circle cx="${pR[0].toFixed(1)}" cy="${pR[1].toFixed(1)}" r="5.5" fill="#34d399" stroke="#ecfdf5" stroke-width="1.4"/>
      <text x="97" y="13" fill="#94a3b8" font-size="8.5" font-weight="700">↑ 前方</text>
    `;
    hudRadarBadge.textContent = "D435i 视野内";
    hudRadarBadge.className = "hud-badge ok";
  }

  // ------------------------------------------------------------------ state rendering
  function renderState(data) {
    lastStatus = data;
    const robot = byId(currentRobotId);
    const isArm = robot?.kind === "arm" || robot?.kind === "arm_dual";
    const isDual = robot?.kind === "arm_dual";

    if (data.images) {
      if (isDual) {
        // One wrist camera per arm; the second card of the top row is the right wrist.
        if (data.images.wrist_left) imgHead.src = data.images.wrist_left;
        if (data.images.wrist_right) imgDepth.src = data.images.wrist_right;
      } else {
        if (data.images.head) imgHead.src = data.images.head;
        if (data.images.depth) imgDepth.src = data.images.depth;
      }
      imgPoseFront.hidden = !data.images.pose_front;
      if (data.images.pose_front) { imgPoseFront.src = data.images.pose_front; svgFrontPose.style.display = "none"; }
      else svgFrontPose.style.display = "block";
      if (data.images.pose_side) { imgPoseSide.src = data.images.pose_side; imgPoseSide.hidden = false; svgSidePose.style.display = "none"; }
      else { imgPoseSide.hidden = true; svgSidePose.style.display = "block"; }
    }

    modeBadge.textContent = `SIM · ${robot?.short || ""}`;
    camSubRgb.textContent = isDual ? "左臂腕部第一人称彩色视角" : (isArm ? "腕部第一人称彩色视角（随夹爪移动）" : "机载第一人称彩色视角");
    camSubDepth.textContent = isDual ? "右臂腕部第一人称彩色视角" : (isArm ? "腕部深度 0.05~0.60 m（暖近 / 冷远）" : "同视角真实深度");

    // Step chip highlight
    currentStep = data.step_profile || currentStep;
    highlightStep();

    elStepCount.textContent = String(data.action_count ?? 0);
    elLastAction.textContent = data.last_action || "已就绪";
    elWarning.textContent = data.warning ? `⚠ ${data.warning}` : "";

    const task = data.task || {};
    const proprio = data.proprio || {};
    if (isDual) {
      renderDualArm(data);
    } else if (isArm) {
      valHeightLabel.textContent = "末端高度";
      elHeight.textContent = `${fmt(proprio.tcp_cm?.[2], 1)} cm`;
      valGripperLabel.textContent = "夹爪";
      elGrippers.textContent = task.held_fruit_label ? `夹持 ${task.held_fruit_label}` : (data.gripper === "open" ? "张开" : "闭合");
      elTaskProgress.textContent = `${task.in_basket_count ?? 0} / ${task.total_fruits ?? 0} 入篮`;
      renderArmSkelFront(proprio);
      renderArmRadar(proprio, data.telemetry, task);
      renderGripper(proprio, task);
    } else {
      valHeightLabel.textContent = "骨盆高度";
      elHeight.textContent = `${fmt(data.pelvis_z_cm, 1)} cm`;
      valGripperLabel.textContent = "接触状态";
      const lg = data.left_gripper || "open", rg = data.right_gripper || "open";
      elGrippers.textContent = `左 ${gripLabel(lg)} · 右 ${gripLabel(rg)}`;
      elTaskProgress.textContent = task.success ? "任务完成" : (task.stage_text || "—");
      renderG1Front(proprio);
      renderG1Radar(proprio);
      renderG1Hands(proprio, data);
      hudSideBadge.textContent = `前倾 ${fmt(proprio.skeleton?.torso_pitch_deg, 0)}° · 骨盆 ${fmt(data.pelvis_z_cm, 0)}cm`;
    }

    // Receipt (the dual-arm renderer has already shown it for the arm that was driven last)
    if (!isDual) {
      const receipt = proprio.last_receipt || { level: "info", text: data.last_action || "已就绪" };
      hudReceiptBar.className = `receipt-bar ${receipt.level || "info"}`;
      hudReceiptTag.textContent = { ok: "成功", warn: "提醒", error: "急停", info: "状态" }[receipt.level || "info"] || "回执";
      hudReceiptText.textContent = receipt.text || "";
    }

    // Recording
    const rec = data.recording;
    const recControls = document.getElementById("recControls");
    const recStatus = document.getElementById("recStatus");
    const videoBtn = document.getElementById("videoBtn");
    if (rec && !rec.error) {
      recControls.hidden = false;
      recStatus.textContent = rec.active ? "录制中" : "已停止";
      videoBtn.dataset.action = rec.active ? "video_stop" : "video_start";
      videoBtn.textContent = rec.active ? "停止并保存" : "开始录制";
    } else {
      recControls.hidden = true;
    }
  }

  function gripLabel(preset) {
    return { open: "张开", half: "预弯", grasp: "包握" }[preset] || preset;
  }

  // ------------------------------------------------------------------ polling
  function startPolling() {
    if (pollTimer !== null) return;
    let inFlight = false;
    pollTimer = window.setInterval(async () => {
      if (inFlight || isBusy) return;
      inFlight = true;
      try {
        const res = await fetch("/api/status", { cache: "no-store" });
        if (res.ok) {
          const data = await res.json();
          if (!isBusy) renderState(data);
        }
      } catch (_) {
        /* ignore transient */
      } finally {
        inFlight = false;
      }
    }, 1500);
  }

  // ------------------------------------------------------------------ init
  async function init() {
    setBusy(true, "加载机器人列表");
    try {
      const res = await fetch("/api/robots");
      const data = await res.json();
      ROBOTS = data.robots || [];
      const state = await (await fetch("/api/state")).json();
      currentRobotId = state.robot || ROBOTS[0]?.id;
      currentSceneId = state.scene_name;
      currentStep = state.step_profile;
      renderTopBar();
      renderControlDeck();
      renderState(state);
      startPolling();
    } catch (err) {
      elWarning.textContent = `⚠ 初始化失败: ${err.message}`;
    } finally {
      setBusy(false);
    }
  }

  init();
})();
