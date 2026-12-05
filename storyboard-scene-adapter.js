import { resolveObjectId, createLibraryObject } from './scene-object-library.js';

const KNOWN_ACTIONS = new Set(['idle','peck','scratch','walk','run','jump','drive','turn','brake','sway','grow','rotate','orbit']);

function parseJsonArray(raw) {
  if (!raw) return [];
  try {
    const value = JSON.parse(raw);
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

/**
 * Reads the existing Indonesian storyboard format plus an optional OBJEK_3D JSON line.
 * Legacy fields (NARASI/VISUAL/KAMERA/GERAKAN) are retained for existing renderers.
 */
export function parseStoryboard3D(storyboardText) {
  const text = String(storyboardText || '').replace(/\r/g, '');
  const chunks = text.split(/(?=^ADEGAN\s+\d+\s*\|)/m).filter(x => /^ADEGAN\s+\d+\s*\|/m.test(x.trim()));
  return chunks.map((chunk, index) => {
    const get = key => {
      const match = chunk.match(new RegExp('^' + key + ':\\s*(.*)$','mi'));
      return match ? match[1].trim() : '';
    };
    const header = chunk.match(/^ADEGAN\s+(\d+)\s*\|\s*DURASI:\s*([\d.]+)/mi);
    const objects = parseJsonArray(get('OBJEK_3D')).map((item, objectIndex) => {
      const id = String(item.id || item.object || item.label || '').trim();
      const action = String(item.action || 'idle').toLowerCase();
      return {
        instanceId: item.instanceId || 'scene' + (index + 1) + '_object' + (objectIndex + 1),
        requestedId: id,
        action: KNOWN_ACTIONS.has(action) ? action : 'idle',
        position: Array.isArray(item.position) && item.position.length === 3 ? item.position : [0,0,0],
        scale: Number.isFinite(Number(item.scale)) ? Number(item.scale) : 1
      };
    });
    return {
      sceneId: header ? Number(header[1]) : index + 1,
      duration: header ? Number(header[2]) : 5,
      narration: get('NARASI'),
      visual: get('VISUAL'),
      camera: get('KAMERA'),
      cameraMotion: get('GERAKAN'),
      environment: get('LINGKUNGAN_3D'),
      objects
    };
  });
}

export function resolveStoryboardAssets(scenes, catalog) {
  return scenes.map(scene => ({
    ...scene,
    resolvedObjects: scene.objects.map(object => {
      const entry = resolveObjectId(object.requestedId, catalog);
      if (!entry) return { ...object, status:'unknown-object', catalogId:null };
      if (entry.status !== 'available') return { ...object, status:'asset-not-ready', catalogId:entry.id };
      return { ...object, status:'available', catalogId:entry.id, reusable:entry.reusable === true };
    })
  }));
}

export function instantiateStoryboardScene(scene, catalog) {
  return scene.resolvedObjects.map(spec => {
    if (spec.status !== 'available') return { ...spec, instance:null };
    const result = createLibraryObject(spec.catalogId, {
      position: spec.position,
      scale: spec.scale
    }, catalog);
    if (result.ok) result.object.userData.setAction?.(spec.action);\n    return { ...spec, instance: result.ok ? result.object : null, status: result.ok ? 'loaded' : result.reason };
  });
}


/** Collects unresolved objects once, retaining every scene/action requirement for future generation. */
export function buildMissingAssetQueue(resolvedScenes) {
  const queue = new Map();
  for (const scene of resolvedScenes) {
    for (const object of scene.resolvedObjects || []) {
      if (object.status === 'available') continue;
      const key = String(object.requestedId || 'unnamed').toLowerCase();
      if (!queue.has(key)) queue.set(key, {
        requestedId: object.requestedId || 'unnamed',
        status: object.status,
        occurrences: [],
        requestedActions: []
      });
      const item = queue.get(key);
      item.occurrences.push({ sceneId: scene.sceneId, action: object.action, visual: scene.visual });
      if (!item.requestedActions.includes(object.action)) item.requestedActions.push(object.action);
    }
  }
  return [...queue.values()];
}
