import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

/**
 * Converts storyboard language into deterministic Three.js action and camera cues.
 * No external AI API or paid rendering service is required.
 */
const textOf = value => {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'object') return Object.values(value).map(textOf).join(' ');
  return String(value);
};
const norm = value => textOf(value).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const ACTION_RULES = [
  ['scratch', /mengais|menggaruk|mengorek|mencakar|mengais tanah|scratch|scrape/],
  ['peck', /mematuk|patuk|memungut makanan|memakan dari tanah|peck|pecking/],
  ['run', /berlari|lari cepat|run|running/],
  ['walk', /berjalan|melangkah|mendekati|menghampiri|menjauh|berjalan menuju|walk|walking/],
  ['jump', /melompat|meloncat|jump|leap/],
  ['drive', /mengemudi|melaju|berkendara|drive|driving/],
  ['brake', /mengerem|berhenti mendadak|brake/],
  ['turn', /berbelok|membelok|berputar arah|turn left|turn right/],
  ['sway', /bergoyang|tertiup angin|melambai|sway|swing/],
  ['grow', /tumbuh|bertumbuh|membesar|grow|growing/],
  ['orbit', /mengorbit|mengelilingi|orbit/],
  ['rotate', /berotasi|berputar pada poros|berputar|rotate|spinning/]
];

export function inferObjectAction(scene, object) {
  const explicit = norm(object?.action || '');
  if (explicit && explicit !== 'idle') return explicit;
  const evidence = norm([
    object?.motion,
    object?.actionMotion,
    scene?.actionMotion,
    scene?.visual,
    scene?.narration
  ].map(textOf).join(' '));
  for (const [action, pattern] of ACTION_RULES) {
    if (pattern.test(evidence)) return action;
  }
  const id = norm(object?.id || object?.object || object?.label || '');
  if (/pohon|tree|daun|leaf/.test(id)) return /angin|wind|bergoyang/.test(evidence) ? 'sway' : 'idle';
  if (/planet|bumi|earth/.test(id) && /berputar|rotasi|rotate/.test(evidence)) return 'rotate';
  return 'idle';
}

export function applyStoryboardCamera(camera, scene, seconds, activeObjects = []) {
  const description = norm([scene?.camera, scene?.cameraMotion].join(' '));
  const duration = Math.max(0.5, Number(scene?.duration) || 5);
  const progress = Math.max(0, Math.min(1, seconds / duration));
  const ease = progress * progress * (3 - 2 * progress);
  const baseOffset = new THREE.Vector3(12, 14, 15);
  const tracked = /mengikuti|ikuti|membuntuti|tracking|follow|track/.test(description);
  const targetObject = tracked ? activeObjects[0] : null;
  const target = targetObject
    ? targetObject.position.clone().add(new THREE.Vector3(0, 1.05, 0))
    : new THREE.Vector3(0, 1.05, 0);

  let shiftX = 0, shiftY = 0, zoom = 1;
  if (/close.?up|close up|detail|sangat dekat|jarak dekat/.test(description)) zoom = 1.32;
  else if (/medium|sedang/.test(description)) zoom = 1.04;
  else if (/wide|long shot|jauh|establishing/.test(description)) zoom = 0.82;

  if (/zoom.?in|mendekat|perbesar|memperbesar/.test(description)) zoom *= 1 + 0.22 * ease;
  if (/zoom.?out|menjauh|perkecil|memperkecil/.test(description)) zoom *= 1 - 0.16 * ease;
  if (/pan.?right|geser kanan|ke kanan|slide.?right/.test(description)) shiftX = 1.05 * ease;
  if (/pan.?left|geser kiri|ke kiri|slide.?left/.test(description)) shiftX = -1.05 * ease;
  if (/tilt.?up|dongak|ke atas|slide.?up/.test(description)) shiftY = 0.55 * ease;
  if (/tilt.?down|menunduk|ke bawah|slide.?down/.test(description)) shiftY = -0.45 * ease;

  const orbit = /orbit|mengitari|mengelilingi kamera/.test(description);
  let offset = baseOffset.clone();
  if (orbit) {
    const angle = ease * Math.PI * 0.42;
    const radius = Math.hypot(baseOffset.x, baseOffset.z);
    offset.x = Math.sin(angle) * radius;
    offset.z = Math.cos(angle) * radius;
  }
  offset.x += shiftX;
  offset.y += shiftY;
  camera.position.copy(target).add(offset);
  camera.lookAt(target.x + shiftX * 0.28, target.y, target.z);
  camera.zoom = zoom;
  camera.updateProjectionMatrix();
}
