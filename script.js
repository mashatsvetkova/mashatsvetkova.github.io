import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const scaleData = [
  { category: 1, label: 'Cat 1', wind: '74-95 mph', note: 'Very dangerous wind.' },
  { category: 2, label: 'Cat 2', wind: '96-110 mph', note: 'Major roof and siding damage.' },
  { category: 3, label: 'Cat 3', wind: '111-129 mph', note: 'Devastating damage begins.' },
  { category: 4, label: 'Cat 4', wind: '130-156 mph', note: 'Severe structural failures likely.' },
  { category: 5, label: 'Cat 5', wind: '157+ mph', note: 'Catastrophic destruction potential.' },
];

const stormProfiles = {
  1: { wind: 82, gust: 95, tint: 0x77b5e6, shake: 0.003 },
  2: { wind: 103, gust: 121, tint: 0x4f9ad2, shake: 0.007 },
  3: { wind: 120, gust: 140, tint: 0x2d7db7, shake: 0.012 },
  4: { wind: 143, gust: 170, tint: 0x1f5f97, shake: 0.018 },
  5: { wind: 175, gust: 215, tint: 0x0f4c81, shake: 0.026 },
};

const fileInput = document.getElementById('designFile');
const formatButtons = Array.from(document.querySelectorAll('[data-format]'));
const formatTitle = document.getElementById('formatTitle');
const formatHelp = document.getElementById('formatHelp');
const viewerCanvas = document.getElementById('viewerCanvas');
const viewerNote = document.getElementById('viewerNote');
const categorySlider = document.getElementById('categorySlider');
const durationSlider = document.getElementById('durationSlider');
const categoryLabel = document.getElementById('categoryLabel');
const durationLabel = document.getElementById('durationLabel');
const categoryScale = document.getElementById('categoryScale');
const scaleTable = document.getElementById('scaleTable');
const fileMeta = document.getElementById('fileMeta');
const statusRing = document.getElementById('statusRing');
const statusText = document.getElementById('statusText');
const statusDetail = document.getElementById('statusDetail');
const windValue = document.getElementById('windValue');
const durationValue = document.getElementById('durationValue');
const resistanceValue = document.getElementById('resistanceValue');
const summaryLine = document.getElementById('summaryLine');
const controlCard = document.querySelector('.controls');
const simulationCard = document.querySelector('.simulation');

let currentFile = null;
let currentFormat = 'gltf';
let currentObjectUrl = null;
let currentSceneModel = null;
let animationFrameId = 0;

const renderer = new THREE.WebGLRenderer({ canvas: viewerCanvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = null;

const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
camera.position.set(2.4, 1.5, 2.8);

const controls = new OrbitControls(camera, viewerCanvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 1.6;
controls.maxDistance = 8;
controls.target.set(0, 0.8, 0);

const ambientLight = new THREE.AmbientLight(0xffffff, 1.9);
scene.add(ambientLight);

const keyLight = new THREE.DirectionalLight(0xffffff, 2.6);
keyLight.position.set(4, 6, 3);
scene.add(keyLight);

const rimLight = new THREE.DirectionalLight(0x9fd7ff, 1.2);
rimLight.position.set(-3, 1.5, -2);
scene.add(rimLight);

const floor = new THREE.Mesh(
  new THREE.CircleGeometry(3.6, 64),
  new THREE.MeshStandardMaterial({ color: 0xe8f1f8, roughness: 0.95, metalness: 0.02 })
);
floor.rotation.x = -Math.PI / 2;
floor.position.y = -0.02;
scene.add(floor);

const loader = new GLTFLoader();

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function formatFileSize(bytes) {
  if (!bytes) {
    return '0 KB';
  }

  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb.toFixed(kb < 10 ? 1 : 0)} KB`;
  }

  return `${(kb / 1024).toFixed(1)} MB`;
}

function estimateResistance(file) {
  if (!file) {
    return null;
  }

  const sizeKB = file.size / 1024;
  const extension = file.name.split('.').pop().toLowerCase();
  const formatBonus = {
    glb: 12,
    gltf: 10,
    obj: 6,
    stl: 8,
    fbx: 8,
    dae: 7,
    '3mf': 9,
  }[extension] ?? 4;
  const sizeScore = clamp(Math.log10(sizeKB + 1) * 24, 8, 70);

  return Math.round(clamp(sizeScore + formatBonus, 18, 92));
}

function getFormatMeta(format) {
  if (format === 'glb') {
    return {
      title: 'Import GLB design',
      help: 'Best for packaged binary assets with everything in one file.',
      accept: '.glb',
      label: 'GLB',
    };
  }

  return {
    title: 'Import GLTF design',
    help: 'Best for editable, multi-file assets.',
    accept: '.gltf',
    label: 'GLTF',
  };
}

function setFormat(format) {
  currentFormat = format;
  const meta = getFormatMeta(format);

  formatButtons.forEach((button) => {
    const isActive = button.dataset.format === format;
    button.classList.toggle('is-active', isActive);
    button.setAttribute('aria-pressed', String(isActive));
  });

  formatTitle.textContent = meta.title;
  formatHelp.textContent = meta.help;
  fileInput.setAttribute('accept', meta.accept);
  fileMeta.textContent = currentFile
    ? `${currentFile.name} · ${formatFileSize(currentFile.size)} · Estimated resistance ${estimateResistance(currentFile)}/100`
    : 'No file loaded yet.';
}

function cleanupModel() {
  if (currentSceneModel) {
    scene.remove(currentSceneModel);
    currentSceneModel.traverse((child) => {
      if (child.isMesh) {
        child.geometry?.dispose?.();
        if (Array.isArray(child.material)) {
          child.material.forEach((material) => material.dispose?.());
        } else {
          child.material?.dispose?.();
        }
      }
    });
    currentSceneModel = null;
  }

  if (currentObjectUrl) {
    URL.revokeObjectURL(currentObjectUrl);
    currentObjectUrl = null;
  }
}

function frameModel(object3d) {
  const bounds = new THREE.Box3().setFromObject(object3d);
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  const longestEdge = Math.max(size.x, size.y, size.z) || 1;

  object3d.position.sub(center);
  object3d.scale.setScalar(1.4 / longestEdge);
  object3d.position.y += (size.y / longestEdge) * 0.2;

  controls.target.set(0, 0.05, 0);
  controls.update();
}

function buildFallbackModel() {
  const group = new THREE.Group();
  const base = new THREE.Mesh(
    new THREE.BoxGeometry(1.6, 0.25, 1.1),
    new THREE.MeshStandardMaterial({ color: 0xbfd5e4, roughness: 0.75 })
  );
  base.position.y = 0.12;
  group.add(base);

  const tower = new THREE.Mesh(
    new THREE.CylinderGeometry(0.45, 0.6, 1.35, 5),
    new THREE.MeshStandardMaterial({ color: 0x6ea5d6, roughness: 0.6 })
  );
  tower.position.y = 0.9;
  group.add(tower);

  const roof = new THREE.Mesh(
    new THREE.ConeGeometry(0.62, 0.45, 5),
    new THREE.MeshStandardMaterial({ color: 0x325d84, roughness: 0.55 })
  );
  roof.position.y = 1.72;
  roof.rotation.y = Math.PI / 5;
  group.add(roof);

  frameModel(group);
  scene.add(group);
  currentSceneModel = group;
  viewerNote.textContent = 'Previewing a simple test shape until a GLTF or GLB file is loaded.';
}

function loadModelFromFile(file) {
  cleanupModel();

  if (!file) {
    buildFallbackModel();
    return;
  }

  currentObjectUrl = URL.createObjectURL(file);
  viewerNote.textContent = `Loading ${file.name}...`;

  loader.load(
    currentObjectUrl,
    (gltf) => {
      currentSceneModel = gltf.scene;
      gltf.scene.traverse((child) => {
        if (child.isMesh) {
          child.castShadow = true;
          child.receiveShadow = true;
          if (child.material) {
            child.material.metalness = child.material.metalness ?? 0.08;
            child.material.roughness = child.material.roughness ?? 0.7;
          }
        }
      });
      frameModel(gltf.scene);
      scene.add(gltf.scene);
      viewerNote.textContent = `${file.name} loaded in ${currentFormat.toUpperCase()} mode.`;
      updateView();
    },
    undefined,
    () => {
      viewerNote.textContent = `Couldn't load ${file.name}. Showing fallback preview.`;
      buildFallbackModel();
      updateView();
    }
  );
}

function resizeRenderer() {
  const width = viewerCanvas.clientWidth || viewerCanvas.parentElement?.clientWidth || 1;
  const height = viewerCanvas.clientHeight || viewerCanvas.parentElement?.clientHeight || 1;

  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}

function animate() {
  animationFrameId = window.requestAnimationFrame(animate);
  const category = Number(categorySlider.value);
  const duration = Number(durationSlider.value);
  const profile = stormProfiles[category];

  if (currentSceneModel) {
    currentSceneModel.rotation.y += 0.0035 + duration * 0.0002;
    currentSceneModel.rotation.x = Math.sin(performance.now() * 0.0012) * profile.shake;
    currentSceneModel.rotation.z = Math.cos(performance.now() * 0.001) * profile.shake * 0.75;
  }

  scene.fog = new THREE.Fog(profile.tint, 4, 11);
  renderer.setClearColor(profile.tint, 0.08);
  controls.update();
  renderer.render(scene, camera);
}

function windSpeedForCategory(category) {
  const band = scaleData[category - 1];
  return band.wind;
}

function numericStormLoad(category, durationHours) {
  const categoryImpact = [0, 24, 38, 55, 74, 92][category];
  return Math.round(categoryImpact * (0.85 + durationHours / 18));
}

function renderScaleControls(activeCategory) {
  categoryScale.innerHTML = scaleData
    .map((entry) => {
      const active = entry.category === activeCategory ? 'is-active' : '';
      return `
        <div class="scale-item ${active}">
          <strong>${entry.label}</strong>
          <span>${entry.wind}</span>
        </div>
      `;
    })
    .join('');

  scaleTable.innerHTML = scaleData
    .map((entry) => {
      return `
        <article class="scale-card-item">
          <strong>Category ${entry.category}</strong>
          <span>${entry.wind}</span>
          <em>${entry.note}</em>
        </article>
      `;
    })
    .join('');
}

function updateStatusTone(state) {
  controlCard.classList.remove('is-safe', 'is-warn', 'is-danger');
  simulationCard.classList.remove('is-safe', 'is-warn', 'is-danger');
  controlCard.classList.add(state);
  simulationCard.classList.add(state);
}

function updateView() {
  const category = Number(categorySlider.value);
  const duration = Number(durationSlider.value);
  const windBand = windSpeedForCategory(category);
  const resistance = estimateResistance(currentFile);
  const load = numericStormLoad(category, duration);
  const profile = stormProfiles[category];

  categoryLabel.textContent = `Category ${category}`;
  durationLabel.textContent = `${duration} hour${duration === 1 ? '' : 's'}`;
  windValue.textContent = windBand;
  durationValue.textContent = `${duration} hour${duration === 1 ? '' : 's'}`;
  resistanceValue.textContent = resistance ? `${resistance}/100` : '--';
  renderScaleControls(category);
  viewerNote.textContent = currentFile
    ? `${currentFormat.toUpperCase()} mode active. Category ${category} winds reach ${profile.wind} mph with gusts to ${profile.gust} mph.`
    : 'No model loaded yet.';

  if (!currentFile) {
    updateStatusTone('is-warn');
    statusText.textContent = 'Awaiting design';
    statusDetail.textContent = `Upload a ${currentFormat.toUpperCase()} file to estimate storm damage.`;
    summaryLine.textContent = 'The storm controls are ready. Import a model to run the test.';
    return;
  }

  const destroyed = resistance !== null && load >= resistance;
  const nearFailure = resistance !== null && load >= resistance * 0.78 && load < resistance;

  if (destroyed) {
    updateStatusTone('is-danger');
    statusText.textContent = 'Destroyed';
    statusDetail.textContent = 'The design failed under the selected hurricane load.';
    summaryLine.textContent = `Category ${category} winds held for ${duration} hour${duration === 1 ? '' : 's'} exceeded the model's estimated resistance.`;
  } else if (nearFailure) {
    updateStatusTone('is-warn');
    statusText.textContent = 'Severely damaged';
    statusDetail.textContent = 'The model is close to failure.';
    summaryLine.textContent = `The imported design is strained but still standing at this storm level.`;
  } else {
    updateStatusTone('is-safe');
    statusText.textContent = 'Survived';
    statusDetail.textContent = 'The design stays intact under the current storm.';
    summaryLine.textContent = `The design holds against Category ${category} conditions for ${duration} hour${duration === 1 ? '' : 's'}.`;
  }
}

formatButtons.forEach((button) => {
  button.addEventListener('click', () => {
    const nextFormat = button.dataset.format;

    if (nextFormat !== currentFormat) {
      currentFile = null;
      fileInput.value = '';
    }

    setFormat(nextFormat);
    updateView();
  });
});

fileInput.addEventListener('change', () => {
  currentFile = fileInput.files?.[0] ?? null;

  if (!currentFile) {
    fileMeta.textContent = 'No file loaded yet.';
    loadModelFromFile(null);
    updateView();
    return;
  }

  const extension = currentFile.name.split('.').pop().toLowerCase();
  if (extension !== currentFormat) {
    fileMeta.textContent = `Please choose a .${currentFormat} file while GL${currentFormat === 'gltf' ? 'TF' : 'B'} mode is selected.`;
    currentFile = null;
    fileInput.value = '';
    loadModelFromFile(null);
    updateView();
    return;
  }

  const resistance = estimateResistance(currentFile);
  fileMeta.textContent = `${currentFile.name} · ${formatFileSize(currentFile.size)} · Estimated resistance ${resistance}/100`;
  loadModelFromFile(currentFile);
  updateView();
});

categorySlider.addEventListener('input', updateView);
durationSlider.addEventListener('input', updateView);

window.addEventListener('resize', resizeRenderer);

setFormat(currentFormat);
renderScaleControls(Number(categorySlider.value));
resizeRenderer();
buildFallbackModel();
animate();
updateView();
