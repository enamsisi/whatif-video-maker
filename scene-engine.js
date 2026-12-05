import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/**
 * Shared 3D scene engine for WHAT IF? Video Maker.
 * Models are independent GLB assets. Storyboard scenes select model IDs,
 * transforms and animation clip names; the renderer stays the same.
 */
export class WhatIfSceneEngine {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(options.background || '#c9d9e9');
    this.camera = new THREE.OrthographicCamera(-5, 5, 8.89, -8.89, 0.1, 200);
    this.camera.position.set(13, 15, 16);
    this.camera.lookAt(0, 1.4, 0);
    this.renderer = new THREE.WebGLRenderer({
      canvas, antialias: true, alpha: false, preserveDrawingBuffer: true
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;

    this.scene.add(new THREE.HemisphereLight(0xe8edff, 0x8d7890, 2.3));
    const sun = new THREE.DirectionalLight(0xffe6cb, 3);
    sun.position.set(-7, 14, 9);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -18;
    sun.shadow.camera.right = 18;
    sun.shadow.camera.top = 18;
    sun.shadow.camera.bottom = -18;
    sun.shadow.bias = -0.00015;
    this.scene.add(sun);
    const fill = new THREE.DirectionalLight(0xb8ceff, 1.25);
    fill.position.set(8, 7, -8);
    this.scene.add(fill);

    this.loader = new GLTFLoader();
    this.instances = new Map();
    this.clock = new THREE.Clock();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.resize();
    this.running = false;
    this.frameId = 0;
    this._loop = this._loop.bind(this);
  }

  resize() {
    const width = Math.max(1, this.canvas.clientWidth || 720);
    const height = Math.max(1, Math.round(width * 16 / 9));
    this.renderer.setSize(width, height, false);
    const aspect = width / height;
    const viewHeight = 15.5;
    this.camera.left = -viewHeight * aspect / 2;
    this.camera.right = viewHeight * aspect / 2;
    this.camera.top = viewHeight / 2;
    this.camera.bottom = -viewHeight / 2;
    this.camera.updateProjectionMatrix();
  }

  async addModel({ id, url, position = [0, 0, 0], rotation = [0, 0, 0],
    scale = 1, animation = null, loop = true }) {
    if (!id || !url) throw new Error('Model membutuhkan id dan URL GLB.');
    if (this.instances.has(id)) this.removeModel(id);
    const gltf = await this.loader.loadAsync(url);
    const root = gltf.scene;
    root.position.set(...position);
    root.rotation.set(...rotation);
    root.scale.setScalar(scale);
    root.traverse(node => {
      if (node.isMesh) {
        node.castShadow = true;
        node.receiveShadow = true;
        if (node.material) {
          node.material.roughness = Math.max(node.material.roughness ?? 0.8, 0.72);
        }
      }
    });
    this.scene.add(root);
    const mixer = gltf.animations.length ? new THREE.AnimationMixer(root) : null;
    const instance = { id, root, mixer, clips: gltf.animations, activeAction: null };
    this.instances.set(id, instance);
    if (animation) this.playAnimation(id, animation, loop);
    return { id, animations: gltf.animations.map(clip => clip.name) };
  }

  playAnimation(id, clipName, loop = true, fadeSeconds = 0.2) {
    const item = this.instances.get(id);
    if (!item?.mixer) return false;
    const clip = THREE.AnimationClip.findByName(item.clips, clipName);
    if (!clip) return false;
    const next = item.mixer.clipAction(clip);
    next.reset();
    next.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    next.clampWhenFinished = !loop;
    next.fadeIn(fadeSeconds);
    if (item.activeAction && item.activeAction !== next) item.activeAction.fadeOut(fadeSeconds);
    next.play();
    item.activeAction = next;
    return true;
  }

  setTransform(id, transform = {}) {
    const item = this.instances.get(id);
    if (!item) return false;
    if (transform.position) item.root.position.set(...transform.position);
    if (transform.rotation) item.root.rotation.set(...transform.rotation);
    if (transform.scale !== undefined) item.root.scale.setScalar(transform.scale);
    return true;
  }

  removeModel(id) {
    const item = this.instances.get(id);
    if (!item) return;
    if (item.mixer) item.mixer.stopAllAction();
    this.scene.remove(item.root);
    item.root.traverse(node => {
      if (node.isMesh) {
        node.geometry?.dispose();
        const materials = Array.isArray(node.material) ? node.material : [node.material];
        materials.forEach(material => material?.dispose());
      }
    });
    this.instances.delete(id);
  }

  _loop() {
    if (!this.running) return;
    const delta = Math.min(this.clock.getDelta(), 0.05);
    for (const item of this.instances.values()) item.mixer?.update(delta);
    this.renderer.render(this.scene, this.camera);
    this.frameId = requestAnimationFrame(this._loop);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.clock.start();
    this.frameId = requestAnimationFrame(this._loop);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.frameId);
  }

  renderOnce() {
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.stop();
    this.resizeObserver.disconnect();
    for (const id of [...this.instances.keys()]) this.removeModel(id);
    this.renderer.dispose();
  }
}

export { THREE };
