import { resolveObjectId, createLibraryObject } from './scene-object-library.js';
import { inferObjectAction } from './storyboard-motion-director.js';

const KNOWN_ACTIONS = new Set(['idle','move','peck','scratch','walk','run','jump','drive','turn','brake','sway','grow','rotate','orbit']);

function parseJsonArray(raw) {
  if (!raw) return [];
  try { const value=JSON.parse(raw); return Array.isArray(value)?value:[]; }
  catch { return []; }
}

/** Parse one scene block from the WHAT IF storyboard format. */
export function parseStoryboard3D(storyboardText) {
  const text=String(storyboardText||'').replace(/\r/g,'');
  const chunks=text.split(/(?=^ADEGAN\s+\d+\s*\|)/m).filter(x=>/^ADEGAN\s+\d+\s*\|/m.test(x.trim()));
  return chunks.map((chunk,index)=>{
    const get=key=>{const m=chunk.match(new RegExp('^'+key+':\\s*(.*)$','mi'));return m?m[1].trim():''};
    const header=chunk.match(/^ADEGAN\s+(\d+)\s*\|\s*DURASI:\s*([\d.]+)/mi);
    const objects=parseJsonArray(get('OBJEK_3D')).map((item,objectIndex)=>{
      const requestedAction=String(inferObjectAction({visual:get('VISUAL'),narration:get('NARASI'),actionMotion:get('ACTION_MOTION')||get('AKSI')},{...item,action:item.action||'idle'})).toLowerCase();
      const action=KNOWN_ACTIONS.has(requestedAction)?requestedAction:'idle';
      const pos=Array.isArray(item.position)&&item.position.length===3?item.position.map(Number):[0,0,0];
      const scale=Number(item.scale);
      return {
        instanceId:item.instanceId||'scene'+(index+1)+'_object'+(objectIndex+1),
        requestedId:String(item.id||item.object||item.label||'').trim(),
        action, requestedAction, actionValid:KNOWN_ACTIONS.has(requestedAction),
        position:pos.every(Number.isFinite)?pos:[0,0,0],
        rotation:Array.isArray(item.rotation)&&item.rotation.length===3?item.rotation:[0,0,0],
        scale:Number.isFinite(scale)&&scale>0?scale:1,
        motion:item.motion&&typeof item.motion==='object'?item.motion:{}
      };
    });
    return {
      sceneId:header?Number(header[1]):index+1,
      duration:header?Math.max(.5,Number(header[2])):5,
      narration:get('NARASI'),visual:get('VISUAL'),camera:get('KAMERA'),
      cameraMotion:get('CAMERA_MOTION')||get('GERAKAN_KAMERA')||get('GERAKAN'),
      actionMotion:get('ACTION_MOTION')||get('AKSI'),environment:get('LINGKUNGAN_3D'),objects
    };
  });
}

export function resolveStoryboardAssets(scenes,catalog) {
  return scenes.map(scene=>({...scene,resolvedObjects:scene.objects.map(object=>{
    const entry=resolveObjectId(object.requestedId,catalog);
    if(!entry)return {...object,status:'unknown-object',catalogId:null};
    if(entry.status!=='available')return {...object,status:'asset-not-ready',catalogId:entry.id};
    const supportedActions=new Set(['idle',...Object.keys(entry.actions||{})]);
    const actionValid=supportedActions.has(object.requestedAction);
    return {...object,status:actionValid?'available':'unsupported-action',catalogId:entry.id,reusable:entry.reusable===true,actionValid,supportedActions:[...supportedActions]};
  })}));
}

export function instantiateStoryboardScene(scene,catalog) {
  return scene.resolvedObjects.map(spec=>{
    if(spec.status!=='available')return {...spec,instance:null};
    const result=createLibraryObject(spec.catalogId,{position:spec.position,scale:spec.scale},catalog);
    if(result.ok){
      result.object.rotation.set(...spec.rotation);
      result.object.userData.setAction?.(spec.actionValid===false?'idle':spec.action);
    }
    return {...spec,instance:result.ok?result.object:null,status:result.ok?(spec.actionValid===false?'loaded-idle-fallback':'loaded'):result.reason};
  });
}

export function buildMissingAssetQueue(resolvedScenes) {
  const queue=new Map();
  for(const scene of resolvedScenes)for(const object of scene.resolvedObjects||[]){
    if(object.status==='available'||object.status==='unsupported-action')continue;
    const key=String(object.requestedId||'unnamed').toLowerCase();
    if(!queue.has(key))queue.set(key,{requestedId:object.requestedId||'unnamed',status:object.status,occurrences:[],requestedActions:[]});
    const item=queue.get(key);
    item.occurrences.push({sceneId:scene.sceneId,action:object.action,visual:scene.visual});
    if(!item.requestedActions.includes(object.action))item.requestedActions.push(object.action);
  }
  return [...queue.values()];
}
