import * as THREE from './three.module.js';
import { OrbitControls } from './OrbitControls.js';
import { GLTFLoader } from './GLTFLoader.js';

const q = new URLSearchParams(location.search);
const modelPath = q.get('model') || 'showcase/PC_T_DashMoves_TestWeb.glb';
const MODEL_URL = './3DAsssets/' + modelPath;

const folderMode  = modelPath.startsWith('scrolls/') ? 'scrolls' : modelPath.startsWith('gallery/') ? 'gallery' : 'showcase';
const SCROLL_MODE = (q.get('scroll') ?? (folderMode === 'scrolls' ? '1' : '0')) === '1';
const AUTO_SPIN   = (q.get('spin')   ?? (folderMode === 'gallery' ? '1' : '0')) === '1';
const HIDE_UI     = (q.get('ui')     ?? (folderMode === 'showcase' ? 'show' : 'none')) === 'none';
const BG_PARAM    = q.get('bg')      ?? (folderMode === 'showcase' ? 'FFAA3B' : 'transparent');
const EDIT_MODE   = q.get('edit') === '1';

const ROOT_NAME = q.get('root') || 'DEF_Root';
const FPS = +(q.get('fps') || 30);
let ANGLE = +(q.get('angle') ?? -45), DIST = +(q.get('dist') ?? 4.0), AIM_Y = +(q.get('aim') ?? 0.7), CAM_Y = 1.1;
const MIN_D = 1.5, MAX_D = 10.0;

const $ = (id) => document.getElementById(id);
const rootStyle = document.documentElement.style;

if (HIDE_UI) $('ui').style.display = 'none';
if (q.get('bot'))   rootStyle.setProperty('--ui-bottom', q.get('bot') + 'px');
if (q.get('left'))  rootStyle.setProperty('--ui-left', q.get('left') + '%');
if (q.get('scale')) rootStyle.setProperty('--ui-scale', q.get('scale'));
if (q.get('gap'))   rootStyle.setProperty('--ui-gap', q.get('gap') + 'px');

const scene = new THREE.Scene();
const isTransparent = BG_PARAM === 'transparent';
if (!isTransparent) scene.background = new THREE.Color('#' + BG_PARAM.replace('#', ''));

const defCam = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.1, 100);
let activeCam = defCam, bakedCam = null, usingBaked = false, targetDist = DIST, currentDist = DIST;

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: isTransparent });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);

const controls = new OrbitControls(defCam, renderer.domElement);
controls.enableDamping = true; controls.dampingFactor = 0.05;
controls.minDistance = MIN_D; controls.maxDistance = MAX_D;
controls.autoRotate = AUTO_SPIN; controls.autoRotateSpeed = 4.0;
if (SCROLL_MODE) { controls.enableZoom = false; controls.enableRotate = false; }

function takeOver() {
  if (!usingBaked || !bakedCam) return;
  bakedCam.getWorldPosition(defCam.position); bakedCam.getWorldQuaternion(defCam.quaternion);
  defCam.fov = bakedCam.fov || 45; defCam.updateProjectionMatrix();
  if (rootBone) { rootBone.getWorldPosition(controls.target); controls.target.y += AIM_Y; }
  currentDist = targetDist = defCam.position.distanceTo(controls.target);
  usingBaked = false; activeCam = defCam; controls.enabled = true; controls.update();
}
renderer.domElement.onpointerdown = (e) => { e.stopPropagation(); takeOver(); };
renderer.domElement.addEventListener('wheel', () => { takeOver(); currentDist = targetDist = THREE.MathUtils.clamp(defCam.position.distanceTo(controls.target), MIN_D, MAX_D); }, { passive: true });

const btnPlay = $('play'), scrub = $('scrub'), lbl = $('lbl'), step = 1 / FPS;
let last = performance.now(), acc = 0, playing = !SCROLL_MODE, frame = 0, total = 1, mixer = null, actions = [], rootBone = null, loadedModel = null;

function syncPlay() {
    $('ico-pause').style.display = playing ? 'block' : 'none';
    $('ico-play').style.display = playing ? 'none' : 'block';
}

const mouseTilt = new THREE.Vector2(0, 0);
if (folderMode === 'gallery') {
    window.addEventListener('pointermove', (e) => {
        mouseTilt.x = (e.clientX / innerWidth) * 2 - 1;
        mouseTilt.y = (e.clientY / innerHeight) * 2 - 1;
    });
    window.addEventListener('message', (e) => {
        if (e.data?.type === 'wixMouse') {
            mouseTilt.x = e.data.nx;
            mouseTilt.y = e.data.ny;
        }
    });
}


new GLTFLoader().load(MODEL_URL, (gltf) => {
  const model = gltf.scene; loadedModel = model;
  model.traverse((c) => {
    if (c.name === ROOT_NAME) rootBone = c;
    if (c.isMesh && c.material) {
      if (c.isSkinnedMesh) c.frustumCulled = false;
      const mats = (Array.isArray(c.material) ? c.material : [c.material]).map((m) => {
        if (m.map) { m.map.colorSpace = THREE.SRGBColorSpace; m.map.needsUpdate = true; }
        return new THREE.MeshBasicMaterial({ map: m.map || null, color: m.color || 0xffffff, vertexColors: m.vertexColors || false, side: THREE.FrontSide, transparent: false, alphaTest: m.map ? 0.5 : 0 });
      });
      c.material = Array.isArray(c.material) ? mats : mats[0];
    }
  });
  if (!rootBone) rootBone = model.getObjectByName(ROOT_NAME) || model;
  scene.add(model);

  if (gltf.animations?.length) {
    mixer = new THREE.AnimationMixer(model);
    total = Math.max(1, Math.round(Math.max(...gltf.animations.map((a) => a.duration)) * FPS));
    scrub.max = total - 1;
    actions = gltf.animations.map((clip) => { const a = mixer.clipAction(clip); a.play(); return a; });
  }
  if (gltf.cameras?.length && !EDIT_MODE) {
    bakedCam = gltf.cameras[0]; bakedCam.aspect = innerWidth / innerHeight; bakedCam.updateProjectionMatrix();
    usingBaked = true; activeCam = bakedCam; controls.enabled = false;
  } else {
    positionCam();
  }
  setFrame(0);
});

function positionCam() {
  const t = new THREE.Vector3(0, AIM_Y, 0);
  if (rootBone) { rootBone.updateWorldMatrix(true, false); rootBone.getWorldPosition(t); t.y += AIM_Y; }
  const rad = THREE.MathUtils.degToRad(ANGLE);
  controls.target.copy(t);
  defCam.position.set(t.x + Math.sin(rad) * DIST, t.y + (CAM_Y - AIM_Y), t.z + Math.cos(rad) * DIST);
  currentDist = targetDist = defCam.position.distanceTo(controls.target);
  controls.update();
}

function setFrame(idx) {
  if (!mixer || !actions.length) return;
  frame = ((idx % total) + total) % total;
  actions.forEach((a) => { a.time = Math.min(frame * step, a.getClip().duration - 0.0001); });
  mixer.update(0); scrub.value = frame;   lbl.textContent = String(frame + 1).padStart(3, '0');
  if (!usingBaked && rootBone) {
    const p = new THREE.Vector3(); rootBone.updateWorldMatrix(true, false); rootBone.getWorldPosition(p); p.y += AIM_Y;
    const d = p.sub(controls.target); controls.target.add(d); defCam.position.add(d);
  }
}

window.addEventListener('message', (e) => {
  if (SCROLL_MODE && e.data?.type === 'wixScroll') {
    const pct = e.data.progress;
    if (total > 1) setFrame(Math.floor(pct * (total - 1)));
    else if (loadedModel) loadedModel.rotation.y = pct * Math.PI * 2;
  }
});

if (EDIT_MODE) {
  $('editor').style.display = 'flex';
  const syncEditor = () => {
    rootStyle.setProperty('--ui-bottom', $('e-bot').value + 'px');
    rootStyle.setProperty('--ui-left', $('e-left').value + '%');
    rootStyle.setProperty('--ui-scale', $('e-scale').value);
    rootStyle.setProperty('--ui-gap', $('e-gap').value + 'px');
    ANGLE = +$('e-ang').value; DIST = +$('e-dist').value; AIM_Y = +$('e-aim').value;
    if (!usingBaked) positionCam();
  };
  ['e-bot','e-left','e-scale','e-gap','e-ang','e-dist','e-aim'].forEach((id) => $(id).oninput = syncEditor);
  $('copy-url').onclick = () => {
    const u = new URL(location.href);
    u.searchParams.delete('edit');
    ['bot','left','scale','gap','ang','dist','aim'].forEach((k) => u.searchParams.set(k === 'ang' ? 'angle' : k, $('e-' + k).value));
    navigator.clipboard.writeText(u.toString());
    $('copy-url').textContent = 'Copied!';
    setTimeout(() => $('copy-url').textContent = 'Copy Wix Embed URL', 1500);
  };
}

function zoom(d) { takeOver(); currentDist = defCam.position.distanceTo(controls.target); targetDist = THREE.MathUtils.clamp(targetDist + d, MIN_D, MAX_D); }
$('zin').onclick = () => zoom(-0.8); $('zout').onclick = () => zoom(0.8);
btnPlay.onclick = () => { playing = !playing; syncPlay(); acc = 0; };
$('prev').onclick = () => { playing = false; syncPlay(); setFrame(frame - 1); };
$('next').onclick = () => { playing = false; syncPlay(); setFrame(frame + 1); };
scrub.oninput = (e) => { playing = false; syncPlay(); setFrame(+e.target.value); };
onkeydown = (e) => { if (e.code === 'Space') { e.preventDefault(); btnPlay.click(); } else if (e.code === 'ArrowLeft') $('prev').click(); else if (e.code === 'ArrowRight') $('next').click(); else if (e.key === '+' || e.key === '=') $('zin').click(); else if (e.key === '-' || e.key === '_') $('zout').click(); };
onresize = () => { defCam.aspect = innerWidth / innerHeight; defCam.updateProjectionMatrix(); if (bakedCam) { bakedCam.aspect = innerWidth / innerHeight; bakedCam.updateProjectionMatrix(); } renderer.setSize(innerWidth, innerHeight); };

const zDir = new THREE.Vector3();
(function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min((now - last) / 1000, 0.1); last = now;
  if (playing && mixer) { acc += dt; while (acc >= step) { setFrame(frame + 1); acc -= step; } }
  if (controls.enabled) {
    controls.update();
    if (Math.abs(targetDist - currentDist) > 0.001) {
      currentDist = THREE.MathUtils.lerp(currentDist, targetDist, 1 - Math.exp(-10 * dt));
      zDir.subVectors(defCam.position, controls.target).normalize();
      defCam.position.copy(controls.target).addScaledVector(zDir, currentDist);
    }
    }
    if (folderMode === 'gallery' && loadedModel) {
    const maxTilt = 0.28; // ~16 degrees max lean toward mouse
    const ease = 1 - Math.exp(-8 * dt);
    loadedModel.rotation.x = THREE.MathUtils.lerp(loadedModel.rotation.x, mouseTilt.y * maxTilt, ease);
    loadedModel.rotation.z = THREE.MathUtils.lerp(loadedModel.rotation.z, -mouseTilt.x * maxTilt, ease);
  }
    if (folderMode === 'gallery' && loadedModel) {
        const maxTilt = 0.28; // ~16 degrees max lean toward mouse
        const ease = 1 - Math.exp(-8 * dt);
        loadedModel.rotation.x = THREE.MathUtils.lerp(loadedModel.rotation.x, mouseTilt.y * maxTilt, ease);
        loadedModel.rotation.z = THREE.MathUtils.lerp(loadedModel.rotation.z, -mouseTilt.x * maxTilt, ease);
    }

  renderer.render(scene, activeCam);
})(performance.now());
