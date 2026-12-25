/* Robot and scene dropdowns. Use studio routes when the shared header is present. */
'use strict';
window.SkydiveRobots = (() => {

  const paths = { panda: '/', panda_dual: '/panda-dual/', piper: '/piper-wasm/single/', piper_dual: '/piper-wasm/dual/?dual=1' };

  Object.assign(paths, window.ArmStudio?.routes);
  function populate(select, entries, selected, fallback = '没有可用场景') {
    select.replaceChildren();
    for (const entry of entries) {
      const option = document.createElement('option');
      option.value = entry.id;
      option.textContent = entry.title;
      select.append(option);
    }
    if (!entries.length) {
      const option = document.createElement('option');
      option.textContent = fallback;
      select.append(option);
    }
    select.value = selected;
    select.disabled = !entries.length;
  }

  function initPanda({ scenes, currentScene, onSceneChange }) {
    const robotSelect = document.getElementById('robotSelect');
    const sceneSelect = document.getElementById('sceneSelect');
    populate(sceneSelect, scenes, currentScene);
    robotSelect.disabled = false;
    // Older headers defer the robot selector to this controller.
    robotSelect.onchange ??= () => {
      if (robotSelect.value !== 'panda') location.assign(paths[robotSelect.value]);
    };
    sceneSelect.addEventListener('change', () => {
      if (sceneSelect.value !== currentScene()) onSceneChange(sceneSelect.value);
    });
    return {};
  }

  function initNative({ robotId, scenes, currentScene, onSceneChange }) {
    const robotSelect = document.getElementById('robotSelect');
    const sceneSelect = document.getElementById('sceneSelect');
    if (!robotSelect || !sceneSelect) return;
    document.getElementById('robotSelector')?.setAttribute('hidden', '');
    document.getElementById('sceneSelector')?.setAttribute('hidden', '');
    document.getElementById('stepSelector')?.removeAttribute('hidden');
    robotSelect.value = robotId;
    robotSelect.disabled = false;
    populate(sceneSelect, scenes.map((scene) => ({ id: scene.id, title: scene.name })), currentScene);
    if (!robotSelect.dataset.ready) {
      robotSelect.dataset.ready = 'true';
      robotSelect.addEventListener('change', () => {
        if (robotSelect.value !== robotId) location.assign(paths[robotSelect.value]);
      });
      sceneSelect.addEventListener('change', () => onSceneChange(sceneSelect.value));
    }
  }

  return { initPanda, initNative };
})();
