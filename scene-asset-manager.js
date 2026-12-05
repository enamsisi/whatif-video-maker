/**
 * WHAT IF? — Scene Asset Manager
 * Checks reusable assets before requesting a new object.
 * Browser-native ES module; no build step or paid service required.
 */
export class SceneAssetManager {
  constructor({ catalogUrl = './scene-library.json' } = {}) {
    this.catalogUrl = catalogUrl;
    this.catalog = null;
    this.proceduralFactories = new Map();
    this.loadedAssets = new Map();
  }

  async load() {
    const response = await fetch(this.catalogUrl, { cache: 'no-store' });
    if (!response.ok) throw new Error(`Gagal membaca katalog aset: HTTP ${response.status}`);
    this.catalog = await response.json();
    if (!Array.isArray(this.catalog.objects)) {
      throw new Error('Format katalog tidak valid: objects harus berupa array.');
    }
    return this.catalog;
  }

  registerProceduralFactory(objectId, factory) {
    if (typeof factory !== 'function') throw new TypeError('Factory harus berupa fungsi.');
    this.proceduralFactories.set(this.normalize(objectId), factory);
  }

  normalize(value) {
    return String(value || '').trim().toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  }

  findEntry(request = {}) {
    if (!this.catalog) throw new Error('Panggil load() sebelum mencari objek.');
    const candidates = [
      request.model, request.object, request.id, request.name,
      ...(Array.isArray(request.tags) ? request.tags : [])
    ].map(value => this.normalize(value)).filter(Boolean);

    return this.catalog.objects.find(entry => {
      const searchable = [
        entry.id, entry.name, ...(entry.aliases || []), ...(entry.tags || [])
      ].map(value => this.normalize(value));
      return candidates.some(candidate => searchable.includes(candidate));
    }) || null;
  }

  async resolveObject(request = {}) {
    const entry = this.findEntry(request);
    if (!entry) {
      return {
        status: 'needs_creation',
        reused: false,
        requested: request.model || request.object || request.name || request.id || 'unknown',
        reason: 'Objek belum tercatat di perpustakaan.',
        creationSpec: this.makeCreationSpec(request)
      };
    }

    const factory = this.proceduralFactories.get(this.normalize(entry.id));
    if (factory) {
      return {
        status: 'reused_procedural',
        reused: true,
        entry,
        create: options => factory(options || {})
      };
    }

    if (entry.asset && entry.asset.url && entry.asset.status === 'ready') {
      return {
        status: 'reused_asset',
        reused: true,
        entry,
        assetUrl: entry.asset.url,
        animationMap: entry.animations || {}
      };
    }

    return {
      status: entry.status === 'prototype-procedural' ? 'prototype_not_packaged' : 'needs_creation',
      reused: false,
      entry,
      reason: entry.status === 'prototype-procedural'
        ? 'Prototipe tersedia di halaman uji, tetapi belum dipisahkan menjadi aset yang dapat dipanggil ulang.'
        : 'Belum ada aset siap pakai untuk objek ini.',
      creationSpec: this.makeCreationSpec(request, entry)
    };
  }

  async resolveStoryboard(storyboard = {}) {
    const scenes = Array.isArray(storyboard.scenes) ? storyboard.scenes : [storyboard];
    const results = [];
    for (let sceneIndex = 0; sceneIndex < scenes.length; sceneIndex++) {
      const scene = scenes[sceneIndex] || {};
      const objects = Array.isArray(scene.objects) ? scene.objects : [];
      const resolved = [];
      for (const object of objects) resolved.push(await this.resolveObject(object));
      results.push({ sceneId: scene.scene_id ?? sceneIndex + 1, objects: resolved });
    }
    return {
      scenes: results,
      summary: {
        reusable: results.flatMap(scene => scene.objects).filter(item => item.reused).length,
        needsCreation: results.flatMap(scene => scene.objects).filter(item => !item.reused).length
      }
    };
  }

  makeCreationSpec(request = {}, entry = null) {
    return {
      objectId: entry?.id || this.normalize(request.model || request.object || request.name || request.id),
      description: request.description || entry?.description || '',
      category: request.category || entry?.category || 'unknown',
      requiredParts: request.requiredParts || entry?.requiredParts || [],
      materials: request.materials || entry?.materials || [],
      actions: request.actions || entry?.actions || {},
      animationRequirements: request.animationRequirements || entry?.animationRequirements || [],
      style: request.style || this.catalog?.visualStyle || {},
      outputFormat: 'glb',
      mustBeRiggedIfAnimated: true,
      reusePolicy: 'check-library-before-create'
    };
  }
}
