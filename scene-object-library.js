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


function createTree({position=[0,0,0],scale=1}={}) {
  const root=new THREE.Group();root.name='tree';root.position.set(...position);root.scale.setScalar(scale);
  const trunkMat=material('#9b6846'),leafA=material('#72a96b'),leafB=material('#8fbd79'),leafC=material('#5e9563');
  mesh(root,new THREE.CylinderGeometry(.18,.27,1.8,9),trunkMat,[0,.9,0]);
  const crown=new THREE.Group();crown.position.set(0,1.65,0);root.add(crown);
  [[0,.45,0,.72,leafA],[-.42,.18,.08,.55,leafB],[.42,.18,-.06,.58,leafC],[0,.05,.42,.48,leafB],[0,.1,-.4,.5,leafA]].forEach(([x,y,z,s,m])=>ellipsoid(crown,[x,y,z],[s,s*1.05,s],m));
  root.userData.setAction=name=>{root.userData.action=name==='sway'?'sway':'idle'};
  root.userData.update=t=>{const sway=root.userData.action==='sway'?Math.sin(t*1.8)*.11:0;crown.rotation.z=sway;};
  root.userData.objectId='tree';root.userData.animations=['idle','sway'];return root;
}

function createCar({position=[0,0,0],scale=1}={}) {
  const root=new THREE.Group();root.name='car';root.position.set(...position);root.scale.setScalar(scale);
  const bodyMat=material('#e87550'),glass=material('#9fc8d7'),rubber=material('#30333b'),hub=material('#d6d4c9');
  const chassis=mesh(root,new THREE.BoxGeometry(2.35,.62,1.12),bodyMat,[0,.78,0]);
  mesh(root,new THREE.BoxGeometry(1.2,.62,.94),glass,[.12,1.34,0]);
  mesh(root,new THREE.BoxGeometry(.72,.25,1.05),bodyMat,[.78,1.02,0]);
  const wheels=[];
  for(const x of [-.78,.78]) for(const z of [-.59,.59]){
    const pivot=new THREE.Group();pivot.position.set(x,.48,z);root.add(pivot);
    const tire=mesh(pivot,new THREE.CylinderGeometry(.29,.29,.16,18),rubber);tire.rotation.x=Math.PI/2;
    const center=mesh(pivot,new THREE.CylinderGeometry(.13,.13,.17,12),hub);center.rotation.x=Math.PI/2;
    wheels.push(pivot);
  }
  for(const z of [-.38,.38]) mesh(root,new THREE.BoxGeometry(.12,.16,.08),material('#fff0b0'),[1.2,.84,z]);
  root.userData.setAction=name=>{root.userData.action=['drive','brake','turn'].includes(name)?name:'idle'};
  root.userData.update=t=>{const a=root.userData.action;root.position.x=position[0]+(a==='drive'?Math.sin(t*.8)*.9:0);root.position.z=position[2]+(a==='drive'?Math.cos(t*.8)*.22:0);root.rotation.y=a==='turn'?Math.sin(t*1.6)*.22:0;chassis.position.y=.78+((a==='drive'||a==='brake')?Math.abs(Math.sin(t*3))*.055:0);};
  root.userData.objectId='car';root.userData.animations=['idle','drive','brake','turn'];return root;
}

function createPlanet({position=[0,0,0],scale=1}={}) {
  const root=new THREE.Group();root.name='planet';root.position.set(...position);root.scale.setScalar(scale);
  const ocean=material('#4c91c8'),land=material('#78ad75'),cloud=material('#e9f0e9');
  const surface=new THREE.Group();surface.position.y=1.15;root.add(surface);
  mesh(surface,new THREE.SphereGeometry(1.15,40,28),ocean);
  const patch=(x,y,z,sx,sy,sz,mat)=>ellipsoid(surface,[x,y,z],[sx,sy,sz],mat);
  patch(-.48,.57,.75,.32,.17,.09,land);patch(.43,.20,.96,.27,.21,.08,land);patch(.12,-.43,.88,.22,.13,.08,land);
  const cloudBand=mesh(surface,new THREE.TorusGeometry(1.2,.025,6,64),cloud);cloudBand.rotation.x=Math.PI/2.5;
  root.userData.setAction=name=>{root.userData.action=name==='rotate'||name==='orbit'?name:'idle'};
  root.userData.update=t=>{if(root.userData.action==='rotate')surface.rotation.y=t*.5;if(root.userData.action==='orbit'){root.position.x=position[0]+Math.cos(t*.7)*.8;root.position.z=position[2]+Math.sin(t*.7)*.8;}};
  root.userData.objectId='planet';root.userData.animations=['idle','rotate','orbit'];return root;
}



// General-purpose reusable procedural objects. These are built from native
// Three.js geometry so they work offline after the module has loaded.
function createCommonObject(id,{position=[0,0,0],scale=1}={}) {
  const root=new THREE.Group();root.name=id;root.position.set(...position);root.scale.setScalar(scale);
  const wood=material('#b8875b'),darkWood=material('#76513b'),cream=material('#eee3cf');
  const accent=material('#e87550'),blue=material('#6d9fbd'),green=material('#79a96d');
  const dark=material('#343943'),metal=material('#aeb8bd'),red=material('#cf665d');
  const box=(w,h,d,m,p)=>mesh(root,new THREE.BoxGeometry(w,h,d),m,p);
  const ball=(p,s,m)=>ellipsoid(root,p,s,m);
  const cyl=(rt,rb,h,m,p,n=16)=>mesh(root,new THREE.CylinderGeometry(rt,rb,h,n),m,p);
  const limb=(p,r,l,m)=>capsule(root,p,r,l,m);
  let movers=[];
  if(id==='human'){
    ball([0,1.15,0],[.34,.48,.22],blue);
    ellipsoid(root,[0,1.83,0],[.25,.29,.24],material('#d9a77f'));
    ellipsoid(root,[0,2.06,0],[.15,.09,.14],dark);
    for(const side of [-1,1]){
      const arm=new THREE.Group();arm.position.set(side*.39,1.42,0);root.add(arm);
      capsule(arm,[0,-.24,0],.09,.35,blue);ellipsoid(arm,[0,-.46,.01],[.09,.1,.09],material('#d9a77f'));
      const leg=new THREE.Group();leg.position.set(side*.16,.76,0);root.add(leg);
      capsule(leg,[0,-.27,0],.105,.39,dark);ellipsoid(leg,[0,-.5,.08],[.12,.08,.2],dark);
      movers.push({arm,leg,side});
    }
    root.userData.update=t=>{const a=root.userData.action;const swing=a==='walk'||a==='run'?Math.sin(t*(a==='run'?8:4.5)):0;movers.forEach(m=>{m.leg.rotation.x=swing*m.side*.65;m.arm.rotation.x=-swing*m.side*.5});root.position.y=position[1]+(a==='jump'?Math.abs(Math.sin(t*3))*0.65:Math.abs(swing)*.025);};
  } else if(id==='house'){
    box(1.8,1.25,1.5,cream,[0,.72,0]);
    const roof=mesh(root,new THREE.ConeGeometry(1.25,.8,4),red,[0,1.72,0]);roof.rotation.y=Math.PI/4;
    box(.42,.78,.08,wood,[0,.39,.79]);box(.32,.32,.07,blue,[-.53,.9,.79]);box(.32,.32,.07,blue,[.53,.9,.79]);
  } else if(id==='table'){
    box(1.5,.16,1,wood,[0,.9,0]);
    for(const x of [-.62,.62])for(const z of [-.38,.38])box(.13,.85,.13,darkWood,[x,.43,z]);
  } else if(id==='chair'){
    box(.85,.14,.8,wood,[0,.58,0]);box(.85,.9,.14,darkWood,[0,1.05,-.32]);
    for(const x of [-.32,.32])for(const z of [-.28,.28])box(.12,.55,.12,wood,[x,.28,z]);
  } else if(id==='book'){
    box(.95,.13,.72,red,[0,.12,0]);box(.9,.025,.66,cream,[0,.2,0]);box(.08,.16,.74,darkWood,[-.43,.12,0]);
  } else if(id==='phone'){
    box(.62,1.05,.08,dark,[0,.55,0]);box(.53,.82,.018,blue,[0,.58,.05]);ball([0,.09,.06],[.035,.035,.018],metal);
  } else if(id==='computer'){
    box(1.15,.75,.09,dark,[0,1.05,-.08]);box(1.02,.61,.025,blue,[0,1.07,-.02]);
    box(.12,.35,.12,metal,[0,.57,-.08]);box(1.35,.09,.65,dark,[0,.35,.12]);
  } else if(id==='coin'||id==='money'){
    const coin=cyl(.58,.58,.09,material('#e4b94e'),[0,.45,0],32);coin.rotation.x=Math.PI/2;
    cyl(.4,.4,.095,material('#f3d77a'),[0,.45,.055],32).rotation.x=Math.PI/2;
  } else if(id==='cup'){
    cyl(.35,.43,.7,cream,[0,.4,0],24);
    mesh(root,new THREE.TorusGeometry(.32,.055,8,24),cream,[0,.77,0]);
    const handle=mesh(root,new THREE.TorusGeometry(.22,.055,8,20),cream,[.37,.48,0]);handle.rotation.y=Math.PI/2;
  } else if(id==='bottle'){
    cyl(.25,.32,.72,blue,[0,.43,0],20);cyl(.14,.14,.25,blue,[0,.9,0],20);cyl(.15,.15,.1,red,[0,1.08,0],20);
  } else if(id==='bowl'||id==='plate'){
    const isPlate=id==='plate';cyl(isPlate ? .58 : .48,isPlate ? .62 : .18,isPlate ? .09 : .25,cream,[0,.12,0],32);
  } else if(id==='apple'||id==='food'){
    ball([0,.38,0],[.42,.43,.4],red);limb([0,.82,0],.035,.16,darkWood);ellipsoid(root,[.18,.76,0],[.16,.07,.09],green);
  } else if(id==='bread'){
    ball([0,.28,0],[.62,.32,.38],material('#d9a15d'));
    for(let i=-1;i<=1;i++)box(.035,.015,.48,cream,[i*.22,.56,0]);
  } else if(id==='banana'){
    const curve=new THREE.TorusGeometry(.42,.14,12,24,Math.PI);const b=mesh(root,curve,material('#e8d15b'),[0,.4,0]);b.rotation.z=Math.PI/2;
  } else if(id==='sun'){
    ball([0,.8,0],[.55,.55,.55],material('#f3c65b'));
    for(let i=0;i<8;i++){const a=i*Math.PI/4;const ray=mesh(root,new THREE.ConeGeometry(.09,.28,8),material('#f3c65b'),[Math.cos(a)*.78,.8+Math.sin(a)*.78,0]);ray.rotation.z=-a+Math.PI/2;}
  } else if(id==='cloud'){
    const m=material('#f5f4ee');ball([0,.5,0],[.52,.32,.3],m);ball([-.35,.43,0],[.34,.25,.28],m);ball([.34,.44,0],[.38,.26,.29],m);ball([-.1,.68,0],[.32,.3,.28],m);
  } else if(id==='mountain'){
    const m=material('#8d9c91');mesh(root,new THREE.ConeGeometry(.85,1.8,5),m,[0,.9,0]);mesh(root,new THREE.ConeGeometry(.32,.55,5),cream,[0,1.55,.02]);
  } else if(id==='rock'){
    const r=mesh(root,new THREE.DodecahedronGeometry(.55,1),material('#858b88'),[0,.42,0]);r.scale.set(1,.75,.85);
  } else if(id==='fire'){
    const flame=mesh(root,new THREE.ConeGeometry(.42,1.15,9),material('#ef8c42'),[0,.62,0]);ellipsoid(root,[0,.22,0],[.3,.22,.3],material('#d85d3e'));
    root.userData.update=t=>{flame.scale.y=1+Math.sin(t*7)*.12;flame.rotation.z=Math.sin(t*5)*.08;};
  }
  const actions=['idle','move','rotate','sway','walk','run','jump'];
  root.userData.action='idle';
  root.userData.setAction=name=>{root.userData.action=actions.includes(name)?name:'idle'};
  if(!root.userData.update)root.userData.update=t=>{
    const a=root.userData.action;
    if(a==='rotate')root.rotation.y=t*.7;
    if(a==='sway')root.rotation.z=Math.sin(t*2)*.09;
    if(a==='move'||a==='walk')root.position.x=position[0]+Math.sin(t*1.2)*.65;
    if(a==='jump')root.position.y=position[1]+Math.abs(Math.sin(t*3))*.5;
  };
  root.userData.objectId=id;root.userData.animations=actions;return root;
}

export const OBJECT_BUILDERS = {
  chicken: createChicken,
  tree: createTree,
  car: createCar,
  planet: createPlanet,
  human: (options={}) => createCommonObject('human',options),
  house: (options={}) => createCommonObject('house',options),
  table: (options={}) => createCommonObject('table',options),
  chair: (options={}) => createCommonObject('chair',options),
  book: (options={}) => createCommonObject('book',options),
  phone: (options={}) => createCommonObject('phone',options),
  computer: (options={}) => createCommonObject('computer',options),
  coin: (options={}) => createCommonObject('coin',options),
  money: (options={}) => createCommonObject('money',options),
  cup: (options={}) => createCommonObject('cup',options),
  bottle: (options={}) => createCommonObject('bottle',options),
  bowl: (options={}) => createCommonObject('bowl',options),
  plate: (options={}) => createCommonObject('plate',options),
  apple: (options={}) => createCommonObject('apple',options),
  food: (options={}) => createCommonObject('food',options),
  bread: (options={}) => createCommonObject('bread',options),
  banana: (options={}) => createCommonObject('banana',options),
  sun: (options={}) => createCommonObject('sun',options),
  cloud: (options={}) => createCommonObject('cloud',options),
  mountain: (options={}) => createCommonObject('mountain',options),
  rock: (options={}) => createCommonObject('rock',options),
  fire: (options={}) => createCommonObject('fire',options)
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

function createCustomObject(definition, { position = [0,0,0], scale = 1 } = {}) {
  const root = new THREE.Group();
  root.name = definition.id || 'custom-object';
  root.position.set(...position);
  root.scale.setScalar(scale);
  const shapeBuilders = {
    box: (p,m,d) => mesh(p,new THREE.BoxGeometry(d.width,d.height,d.depth),m,d.position),
    sphere: (p,m,d) => { const o=mesh(p,new THREE.SphereGeometry(1,24,18),m,d.position);o.scale.set(d.width/2,d.height/2,d.depth/2);return o; },
    cylinder: (p,m,d) => mesh(p,new THREE.CylinderGeometry(d.radiusTop,d.radiusBottom,d.height,24),m,d.position),
    cone: (p,m,d) => mesh(p,new THREE.ConeGeometry(d.width/2,d.height,20),m,d.position),
    torus: (p,m,d) => mesh(p,new THREE.TorusGeometry(d.width/2,Math.max(.025,d.depth/8),10,28),m,d.position)
  };
  for (const part of definition.parts || []) {
    const dims = {
      width: Math.max(.03,Number(part.width)||.5),
      height: Math.max(.03,Number(part.height)||.5),
      depth: Math.max(.03,Number(part.depth)||.5),
      radiusTop: Math.max(.02,Number(part.radiusTop)||.16),
      radiusBottom: Math.max(.02,Number(part.radiusBottom)||.22),
      position: [Number(part.x)||0,Number(part.y)||0,Number(part.z)||0]
    };
    const builder=shapeBuilders[part.shape]||shapeBuilders.box;
    const mat=material(/^#[0-9a-f]{6}$/i.test(part.color||'')?part.color:'#d8b38a');
    const item=builder(root,mat,dims);
    if(part.shape==='cylinder'||part.shape==='cone') item.rotation.z=Number(part.rotationZ)||0;
    if(part.shape==='torus') item.rotation.x=Math.PI/2;
  }
  root.userData.objectId=definition.id;
  root.userData.action='idle';
  root.userData.setAction=name=>{root.userData.action=['idle','move','rotate','sway','walk','run','jump'].includes(name)?name:'idle';};
  root.userData.update=t=>{
    const action=root.userData.action;
    root.position.x=position[0]+(action==='move'||action==='walk'||action==='run'?Math.sin(t*(action==='run'?3:1.4))*.55:0);
    root.position.y=position[1]+(action==='jump'?Math.abs(Math.sin(t*3))*.5:0);
    root.rotation.y=action==='rotate'?t*.7:0;
    root.rotation.z=action==='sway'?Math.sin(t*2)*.09:0;
  };
  return root;
}

export function createLibraryObject(requestedId, options = {}, catalog) {
  const entry=resolveObjectId(requestedId,catalog);
  if (!entry) return { ok:false, reason:'unknown-object', requestedId };
  if (entry.customDefinition && entry.status==='available') {
    return { ok:true, objectId:entry.id, object:createCustomObject(entry.customDefinition,options), reused:true, custom:true };
  }
  const builder=OBJECT_BUILDERS[entry.id];
  if (!builder || entry.status!=='available') {
    return { ok:false, reason:'asset-not-ready', requestedId, objectId:entry.id, status:entry.status };
  }
  return { ok:true, objectId:entry.id, object:builder(options), reused:true };
}
