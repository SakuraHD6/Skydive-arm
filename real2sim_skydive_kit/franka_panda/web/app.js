(() => {
  const $ = (id) => document.getElementById(id);
  const buttons = [...document.querySelectorAll('[data-action]')];
  let busy = false;
  const jointRows = [];
  for (let i = 1; i <= 7; i++) {
    const row = document.createElement('div');
    row.className = 'joint-row';
    row.innerHTML = `<label>J${i}</label><progress max="100" value="50"></progress><output>—</output><button data-action="joint_${i}_minus" aria-label="J${i} 减小">−</button><button data-action="joint_${i}_plus" aria-label="J${i} 增大">+</button>`;
    $('jointControls').appendChild(row);
    jointRows.push(row);
    row.querySelectorAll('button').forEach((button) => {
      button.addEventListener('click', () => send(button.dataset.action, button.textContent));
      buttons.push(button);
    });
  }

  function setBusy(value, label = '') {
    busy = value;
    buttons.forEach((button) => { button.disabled = value; });
    $('btnReset').disabled = value;
    $('busyToast').textContent = label ? `正在执行：${label}` : '执行 MuJoCo 仿真中...';
    $('busyToast').classList.toggle('show', value);
  }

  function render(data) {
    if (data.images?.head) $('imgMain').src = data.images.head;
    if (data.images?.depth) $('imgWrist').src = data.images.depth;
    $('taskTitle').textContent = data.task?.title || '积木归位';
    $('instruction').textContent = data.task?.instruction || '';
    $('successBadge').hidden = !data.task?.success;
    ['eeX', 'eeY', 'eeZ'].forEach((id, i) => { $(id).textContent = Number(data.ee_position?.[i] ?? 0).toFixed(3); });
    $('gripperWidth').textContent = `${Number(data.gripper_width_mm ?? 0).toFixed(1)} mm`;
    $('goalError').textContent = `${Number(data.task?.goal_error_mm ?? 0).toFixed(1)} mm`;
    $('actionCount').textContent = data.action_count ?? 0;
    $('lastAction').textContent = data.last_action || '已就绪';
    $('warning').textContent = data.warning || '';
    $('translationLabel').textContent = Math.round((data.step_cm || 2) * 10);
    $('jointStepLabel').textContent = `${data.joint_step_deg || 5}° / 步`;
    ['fine', 'medium', 'large'].forEach((profile) => {
      $(`step${profile[0].toUpperCase() + profile.slice(1)}`).classList.toggle('active', data.step_profile === profile);
    });
    (data.joint_degrees || []).forEach((degrees, i) => {
      const [low, high] = data.joint_limits_deg[i];
      jointRows[i].querySelector('progress').value = (degrees - low) / (high - low) * 100;
      jointRows[i].querySelector('output').textContent = `${degrees.toFixed(1)}°`;
    });
  }

  async function send(action, label = '') {
    if (busy) return;
    setBusy(true, label);
    try {
      const response = await fetch(action === 'reset' ? '/api/reset' : '/api/action', {
        method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({action}),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || '请求失败');
      render(data);
    } catch (error) {
      $('warning').textContent = `⚠ ${error.message}`;
    } finally {
      setBusy(false);
    }
  }

  buttons.forEach((button) => button.addEventListener('click', () => send(button.dataset.action, button.textContent.trim())));
  $('btnReset').addEventListener('click', () => send('reset', '重置场景'));
  $('jointEye').addEventListener('click', () => {
    const expanded = $('jointPanel').classList.contains('closed');
    $('jointPanel').classList.toggle('closed', !expanded);
    $('controlColumn').classList.toggle('body-hidden', !expanded);
    $('jointEye').setAttribute('aria-expanded', String(expanded));
  });
  function focus(enabled) {
    document.body.classList.toggle('focus-mode', enabled);
    $('exitFocus').hidden = !enabled;
    $('btnFocus').setAttribute('aria-pressed', String(enabled));
    if (enabled) {
      $('jointPanel').classList.add('closed');
      $('controlColumn').classList.add('body-hidden');
    }
  }
  $('btnFocus').addEventListener('click', () => focus(!document.body.classList.contains('focus-mode')));
  $('exitFocus').addEventListener('click', () => focus(false));
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') focus(false); });

  (async () => {
    setBusy(true, '加载 Panda 初始状态');
    try {
      const response = await fetch('/api/state');
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || '初始化失败');
      render(data);
    } catch (error) {
      $('warning').textContent = `⚠ ${error.message}`;
    } finally {
      setBusy(false);
    }
  })();
})();
