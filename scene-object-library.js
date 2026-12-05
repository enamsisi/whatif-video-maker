import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

const material = (color, roughness = 0.92) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness: 0 });

function mesh(parent, geometry, mat, position = [0,0,0]) {
  const item = new THREE.Mesh(geometry, mat);
  item.position.set(...position);
  item.castShadow = true;
  item.receiveShadow = true;
  parent.add(item);
  return item;
}
function ellipsoid(parent, position, scale, mat) {
  const item = mesh(parent, new THREE.SphereGeometry(1, 24, 18), mat, position);
  item.scale.set(...scale);
  return item;
}
function capsule(parent, position, radius, length, mat) {
  return mesh(parent, new THREE.CapsuleGeometry(radius, length, 5, 10), mat, position);
}

/** Reusable stylized hen. Returned object owns its animation update function. */
export function createChicken({ position = [0, 0, 0], scale = 1 } = {}) {
  const root = new THREE.Group();
  root.name = 'chicken';
  root.position.set(...position);
  root.scale.setScalar(scale);

  const feather = material('#f5f0e5');
  const cream = material('#f6edda');
  const shade = material('#ddd5c7');
  const wingMat = material('#e9e0d1');
  const beakMat = material('#efa94b');
  const legMat = material('#d99143');
  const combMat = material('#d66d69');
  const eyeMat = material('#333747');
  const white = material('#fff9eb');

  const body = new THREE.Group();
  body.position.y = 0.9;
  root.add(body);
  const torso = ellipsoid(body, [0,0,-0.02], [0.82,0.61,0.94], feather);
  torso.rotation.x = -0.08;
  const breast = ellipsoid(body, [0,-0.12,0.48], [0.62,0.48,0.52], cream);
  breast.rotation.x = -0.12;

  for (let i=0;i<5;i++) {
    const angle=(i-2)*0.19;
    const tail=capsule(body,[Math.sin(angle)*0.29,0.34,-0.78-Math.abs(i-2)*0.025],0.105,0.43,i%2?shade:feather);
    tail.rotation.x=-0.72;
    tail.rotation.z=-angle-0.18;
  }
  ellipsoid(body,[0,0.19,-0.68],[0.32,0.28,0.28],shade);

  const neck = new THREE.Group();
  neck.position.set(0,0.22,0.57);
  body.add(neck);
  const neckStem=capsule(neck,[0,0.25,0.02],0.205,0.42,feather);
  neckStem.rotation.x=-0.16;
  ellipsoid(neck,[0,0.49,0.10],[0.285,0.30,0.30],feather);
  ellipsoid(neck,[0,0.39,0.27],[0.19,0.25,0.12],cream);

  const comb=new THREE.Group();
  comb.position.set(0,0.72,0.08);
  neck.add(comb);
  ellipsoid(comb,[0,0.055,0],[0.115,0.12,0.12],combMat);
  ellipsoid(comb,[-0.105,0.12,0],[0.105,0.16,0.115],combMat);
  ellipsoid(comb,[0,0.17,0],[0.105,0.18,0.12],combMat);
  ellipsoid(comb,[0.105,0.12,0],[0.105,0.16,0.115],combMat);

  const beak=mesh(neck,new THREE.ConeGeometry(0.13,0.28,5),beakMat,[0,0.43,0.43]);
  beak.rotation.x=Math.PI/2;
  const lower=mesh(neck,new THREE.ConeGeometry(0.075,0.17,5),legMat,[0,0.34,0.405]);
  lower.rotation.x=-Math.PI/2;
  for (const side of [-1,1]) {
    const w=ellipsoid(neck,[side*0.075,0.22,0.30],[0.065,0.12,0.055],combMat);
    w.rotation.z=side*0.18;
    ellipsoid(neck,[side*0.255,0.52,0.285],[0.047,0.055,0.035],eyeMat);
    ellipsoid(neck,[side*0.274,0.54,0.312],[0.014,0.017,0.012],white);
  }

  const wings=[];
  for (const side of [-1,1]) {
    const pivot=new THREE.Group();
    pivot.position.set(side*0.59,-0.015,-0.02);
    body.add(pivot);
    const cover=ellipsoid(pivot,[side*0.07,0.015,0.02],[0.245,0.36,0.56],wingMat);
    cover.rotation.x=-0.12;
    cover.rotation.z=side*0.12;
    for (let j=0;j<3;j++) {
      const f=capsule(pivot,[side*(0.12+j*0.055),-0.16+j*0.10,0.28-j*0.19],0.075,0.28,j===1?shade:feather);
      f.rotation.x=-0.92;
      f.rotation.z=side*(0.18+j*0.12);
    }
    wings.push({pivot,side});
  }

  const legs=[];
  for (const side of [-1,1]) {
    const upper=new THREE.Group();
    upper.position.set(side*0.31,-0.43,0.16);
    body.add(upper);
    const shank=capsule(upper,[0,-0.23,0.02],0.052,0.31,legMat);
    shank.rotation.x=-0.06;
    ellipsoid(upper,[0,-0.40,0.045],[0.075,0.075,0.085],legMat);
    const foot=new THREE.Group();
    foot.position.set(0,-0.43,0.055);
    upper.add(foot);
    ellipsoid(foot,[0,-0.015,0.12],[0.09,0.045,0.16],legMat);
    for(let k=-1;k<=1;k++) {
      const toe=capsule(foot,[k*0.075,-0.045,0.27],0.027,0.18,legMat);
      toe.rotation.x=Math.PI/2;
      toe.rotation.z=-k*0.22;
      ellipsoid(foot,[k*0.075,-0.045,0.37],[0.035,0.03,0.045],legMat);
    }
    const rear=capsule(foot,[0,-0.04,-0.08],0.025,0.12,legMat);
    rear.rotation.x=-Math.PI/2;
    legs.push({upper,foot});
  }

  const crumbs=[];
  const soil=material('#b98d69');
  for(let i=0;i<10;i++) {
    const c=ellipsoid(root,[(Math.random()-0.5)*1.8,0.18,0.95+(Math.random()-0.5)], [0.07,0.045,0.07], i%2?soil:material('#caa17c'));
    crumbs.push({obj:c,phase:i*0.63});
  }

  let activeAction = 'idle';
  root.userData.setAction = (name) => { activeAction = ['idle','peck','scratch','walk'].includes(name) ? name : 'idle'; };
  root.userData.update = (seconds) => {
    const t=seconds;
    const peck=activeAction==='peck' ? Math.max(0,Math.sin(t*3.1)) : 0;
    const scratch=activeAction==='scratch' ? Math.max(0,Math.sin(t*2.1+1.2)) : 0;
    const walking=activeAction==='walk' ? Math.sin(t*5.2) : 0;
    root.position.x=position[0]+Math.sin(t*0.55)*0.08;
    body.position.y=0.9+Math.abs(Math.sin(t*2.5))*0.025+Math.abs(walking)*0.045;
    body.rotation.z=Math.sin(t*1.5)*0.018+walking*0.035;
    neck.rotation.x=0.04+peck*0.62;
    wings.forEach(w=>w.pivot.rotation.z=w.side*(0.035+scratch*0.1));
    legs.forEach((leg,i)=>{
      const a=activeAction==='scratch' ? (i===0?scratch:0) : activeAction==='walk' ? Math.max(0,Math.sin(t*5.2+i*Math.PI)) : 0;
      leg.upper.rotation.x=-a*0.78;
      leg.upper.position.z=0.08-a*0.13;
      leg.foot.rotation.x=a*0.18;
    });
    crumbs.forEach(c=>{
      const burst=Math.max(0,Math.sin(t*2.1+1.2+c.phase));
      c.obj.position.y=0.18+burst*0.22;
      c.obj.position.x=Math.sin(c.phase+t*1.4)*0.06+(c.phase%3-0.9)*0.16;
    });
  };
  root.userData.animations=['idle','peck','scratch','walk'];
  root.userData.objectId='chicken';
  return root;
}

export const OBJECT_BUILDERS = {
  chicken: createChicken
};

export function resolveObjectId(requestedId, catalog) {
  const needle=String(requestedId||'').trim().toLowerCase();
  if (!needle) return null;
  const items=catalog?.objects||[];
  return items.find(item =>
    item.id.toLowerCase()===needle ||
    (item.aliases||[]).some(alias=>alias.toLowerCase()===needle)
  ) || null;
}

export function createLibraryObject(requestedId, options = {}, catalog) {
  const entry=resolveObjectId(requestedId,catalog);
  if (!entry) return { ok:false, reason:'unknown-object', requestedId };
  const builder=OBJECT_BUILDERS[entry.id];
  if (!builder || entry.status!=='available') {
    return { ok:false, reason:'asset-not-ready', requestedId, objectId:entry.id, status:entry.status };
  }
  return { ok:true, objectId:entry.id, object:builder(options), reused:true };
}
