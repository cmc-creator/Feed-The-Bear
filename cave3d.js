/**
 * Feed The Bear — 3D Cave Engine (Three.js + Meshy .glb loader)
 * Renders an interactive 3D cave with Meshy PBR .glb models, RoomEnvironment
 * lighting, raycast floor-grounding, shadows, and flickering hearth firelight.
 */
(function () {
  'use strict';

  const THREE_CDN = 'https://esm.sh/three@0.170.0';
  const DRACO_DECODER_PATH = 'https://www.gstatic.com/draco/versioned/decoders/1.5.7/';

  // Meshy .glb asset manifest (served from /assets/models/)
  const GLB_MANIFEST = {
    bear: '/assets/models/bear.glb',
    cave: '/assets/models/cave.glb',
    campfire: '/assets/models/campfire.glb',
    plant: '/assets/models/plant.glb',
  };

  const THEME_SCENES = {
    cozy: '/assets/caves/bg-cozy-3d.jpg',
    forest: '/assets/caves/bg-forest-3d.jpg',
    christmas: '/assets/caves/bg-christmas-3d.jpg',
    winter: '/assets/caves/bg-christmas-3d.jpg',
    royal: '/assets/caves/bg-cozy-3d.jpg',
    ember: '/assets/caves/bg-cozy-3d.jpg',
    cosmic: '/assets/caves/bg-cosmic-3d.jpg',
    neon: '/assets/caves/bg-cosmic-3d.jpg',
    pastel: '/assets/caves/bg-cosmic-3d.jpg',
    witchy: '/assets/caves/bg-cosmic-3d.jpg',
    elf: '/assets/caves/bg-forest-3d.jpg',
    cute: '/assets/caves/bg-cozy-3d.jpg',
    mancave: '/assets/caves/bg-cozy-3d.jpg',
    beach: '/assets/caves/bg-beach-3d.jpg',
    jungle: '/assets/caves/bg-forest-3d.jpg',
    den: '/assets/caves/bg-cozy-3d.jpg',
    grotto: '/assets/caves/bg-beach-3d.jpg',
    lookout: '/assets/caves/bg-forest-3d.jpg',
    arch: '/assets/caves/bg-cozy-3d.jpg',
    halloween: '/assets/caves/bg-halloween-3d.jpg',
  };

  const THEME_PALETTES = {
    cozy:      { bg: 0x1c140c, fog: 0x1c140c, stone: 0x7a6c5d, floor: 0x3b2d20, glow: 0xff9438, ambient: 0xffe8cc },
    forest:    { bg: 0x101e14, fog: 0x101e14, stone: 0x5c6e5b, floor: 0x263824, glow: 0x9cff68, ambient: 0xdcf7d8 },
    christmas: { bg: 0x121d24, fog: 0x121d24, stone: 0x677580, floor: 0x33281d, glow: 0xff9f45, ambient: 0xffeacc },
    winter:    { bg: 0x122030, fog: 0x122030, stone: 0x6b7c8f, floor: 0x2e3d4f, glow: 0x8ad0ff, ambient: 0xddebff },
    royal:     { bg: 0x24180b, fog: 0x24180b, stone: 0x7a6648, floor: 0x3d2a15, glow: 0xffcf60, ambient: 0xfff2cc },
    ember:     { bg: 0x24110b, fog: 0x24110b, stone: 0x6b4b3e, floor: 0x331810, glow: 0xff6228, ambient: 0xffcfa6 },
    cosmic:    { bg: 0x0e1226, fog: 0x0e1226, stone: 0x4b5478, floor: 0x1d2238, glow: 0x96aeff, ambient: 0xd8e0ff },
    neon:      { bg: 0x160d28, fog: 0x160d28, stone: 0x5c4f7a, floor: 0x231838, glow: 0xd966ff, ambient: 0xe6ccff },
    pastel:    { bg: 0x261e2a, fog: 0x261e2a, stone: 0x7e7184, floor: 0x3f3245, glow: 0xffb8d9, ambient: 0xffeef7 },
    witchy:    { bg: 0x140e22, fog: 0x140e22, stone: 0x584c6b, floor: 0x241c33, glow: 0xb678ff, ambient: 0xe2d0ff },
    elf:       { bg: 0x0e2016, fog: 0x0e2016, stone: 0x536b58, floor: 0x1f3624, glow: 0x88ffb0, ambient: 0xd9ffe5 },
    cute:      { bg: 0x261822, fog: 0x261822, stone: 0x806374, floor: 0x3d2834, glow: 0xff9ec4, ambient: 0xffe4f0 },
    mancave:   { bg: 0x1a140e, fog: 0x1a140e, stone: 0x6e5c4c, floor: 0x362a1e, glow: 0xff9838, ambient: 0xffe0bd },
    beach:     { bg: 0x102229, fog: 0x102229, stone: 0x6b7c7d, floor: 0x5e4d34, glow: 0xffd278, ambient: 0xfff0cc },
    jungle:    { bg: 0x0c1c0f, fog: 0x0c1c0f, stone: 0x4f664b, floor: 0x1e331c, glow: 0xa6ff5c, ambient: 0xdaf7cc },
    den:       { bg: 0x1c140d, fog: 0x1c140d, stone: 0x756352, floor: 0x3b2c1f, glow: 0xffa042, ambient: 0xffe6c7 },
    grotto:    { bg: 0x0d1c1b, fog: 0x0d1c1b, stone: 0x4f6b69, floor: 0x1b3331, glow: 0x66ffe8, ambient: 0xd0fff8 },
    lookout:   { bg: 0x161d24, fog: 0x161d24, stone: 0x636f7a, floor: 0x2c343d, glow: 0xffb866, ambient: 0xe6f0fa },
    arch:      { bg: 0x211810, fog: 0x211810, stone: 0x856a52, floor: 0x473322, glow: 0xffa852, ambient: 0xffe8cc },
    halloween: { bg: 0x1c1008, fog: 0x1c1008, stone: 0x69503d, floor: 0x2e1e12, glow: 0xff7315, ambient: 0xffd6b0 },
  };

  let threeMod = null;
  let orbitMod = null;
  let gltfMod = null;
  let dracoMod = null;
  let loadingPromise = null;
  const activeInstances = new WeakMap();

  function hasWebGL() {
    try {
      const c = document.createElement('canvas');
      return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
    } catch (_) {
      return false;
    }
  }

  async function ensureThree() {
    if (threeMod) return true;
    if (loadingPromise) return loadingPromise;
    loadingPromise = (async () => {
      try {
        const [T, O, G, D] = await Promise.all([
          import(`${THREE_CDN}`),
          import(`${THREE_CDN}/examples/jsm/controls/OrbitControls.js`),
          import(`${THREE_CDN}/examples/jsm/loaders/GLTFLoader.js`),
          import(`${THREE_CDN}/examples/jsm/loaders/DRACOLoader.js`),
        ]);
        threeMod = T;
        orbitMod = O;
        gltfMod = G;
        dracoMod = D;
        return true;
      } catch (err) {
        console.warn('[Cave3D] Three.js load failed:', err && err.message ? err.message : err);
        loadingPromise = null;
        return false;
      }
    })();
    return loadingPromise;
  }

  function makeCanvasTexture(THREE, size, drawFn, repeat) {
    const cv = document.createElement('canvas');
    cv.width = size;
    cv.height = size;
    const ctx = cv.getContext('2d');
    drawFn(ctx, size);
    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    if (repeat) tex.repeat.set(repeat, repeat);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  function makeStoneMaterial(THREE, pal) {
    const tex = makeCanvasTexture(THREE, 512, (ctx, s) => {
      ctx.fillStyle = '#4e453b';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 5500; i++) {
        const x = Math.random() * s;
        const y = Math.random() * s;
        const r = 1.5 + Math.random() * 6;
        const v = 52 + Math.floor(Math.random() * 58);
        const moss = Math.random() < 0.18;
        ctx.fillStyle = moss
          ? `rgba(${34 + (v % 22)}, ${66 + (v % 30)}, ${26 + (v % 16)}, 0.5)`
          : `rgba(${v + 8}, ${v + 3}, ${v - 5}, 0.42)`;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }, 3);
    return new THREE.MeshStandardMaterial({
      map: tex,
      color: new THREE.Color(pal.stone).lerp(new THREE.Color(0xd8cfc4), 0.18),
      roughness: 0.91,
      metalness: 0.04,
      side: THREE.DoubleSide,
      envMapIntensity: 0.55,
    });
  }

  function makeCampfireMaterial(THREE) {
    const tex = makeCanvasTexture(THREE, 256, (ctx, s) => {
      ctx.fillStyle = '#b8b0a8';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 1600; i++) {
        const x = Math.random() * s;
        const y = Math.random() * s;
        const v = 135 + Math.floor(Math.random() * 75);
        ctx.fillStyle = `rgba(${v},${v - 6},${v - 12},0.45)`;
        ctx.fillRect(x, y, 2 + Math.random() * 6, 2 + Math.random() * 4);
      }
    }, 2);
    return new THREE.MeshStandardMaterial({
      map: tex,
      vertexColors: true,
      roughness: 0.9,
      metalness: 0.05,
      side: THREE.DoubleSide,
    });
  }

  function makeFernMaterial(THREE) {
    const tex = makeCanvasTexture(THREE, 256, (ctx, s) => {
      ctx.fillStyle = '#c8cfc4';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 1800; i++) {
        const x = Math.random() * s;
        const y = Math.random() * s;
        const v = 155 + Math.floor(Math.random() * 70);
        ctx.fillStyle = `rgba(${v - 10},${v},${v - 14},0.42)`;
        ctx.fillRect(x, y, 2 + Math.random() * 5, 2 + Math.random() * 5);
      }
    }, 2);
    return new THREE.MeshStandardMaterial({
      map: tex,
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
  }

  function applyCampfireVertexColors(THREE, obj) {
    const pos = obj.geometry && obj.geometry.attributes && obj.geometry.attributes.position;
    if (!pos) return;
    const cols = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const r = Math.hypot(x, z);
      let cr, cg, cb;
      if (r > 0.52) {
        // Outer granite stone ring
        cr = 0.28; cg = 0.26; cb = 0.25;
      } else if (y < -0.06 && r < 0.36) {
        // Glowing ember bed
        cr = 1.0; cg = 0.38; cb = 0.08;
      } else {
        // Charred split oak logs
        cr = 0.36; cg = 0.2; cb = 0.12;
      }
      cols[i * 3] = cr;
      cols[i * 3 + 1] = cg;
      cols[i * 3 + 2] = cb;
    }
    obj.geometry.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  }

  function applyFernVertexColors(THREE, obj) {
    const pos = obj.geometry && obj.geometry.attributes && obj.geometry.attributes.position;
    if (!pos) return;
    const cols = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const r = Math.hypot(x, z);
      let cr, cg, cb;
      if (y < -0.17) {
        // Weathered terracotta planter pot
        cr = 0.62; cg = 0.32; cb = 0.2;
      } else if (y < -0.05 && r < 0.32) {
        // Dark potting soil
        cr = 0.22; cg = 0.16; cb = 0.12;
      } else {
        // Lush forest fern fronds
        cr = 0.22; cg = 0.52; cb = 0.18;
      }
      cols[i * 3] = cr;
      cols[i * 3 + 1] = cg;
      cols[i * 3 + 2] = cb;
    }
    obj.geometry.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  }

  function ensureNormalsAndUVs(THREE, obj) {
    const geom = obj.geometry;
    if (!geom) return;
    if (!geom.attributes.normal) {
      geom.computeVertexNormals();
    }
    if (!geom.attributes.uv && geom.attributes.position) {
      const pos = geom.attributes.position;
      const uvs = new Float32Array(pos.count * 2);
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const z = pos.getZ(i);
        uvs[i * 2] = (x + z) * 0.65;
        uvs[i * 2 + 1] = (y + z * 0.5) * 0.65;
      }
      geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    }
  }

  function fitModel(THREE, root, targetHeight, pos) {
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    const size = new THREE.Vector3();
    box.getSize(size);

    const maxDim = Math.max(size.y, 0.001);
    const scale = targetHeight / maxDim;
    root.scale.setScalar(scale);

    root.updateMatrixWorld(true);
    const scaledBox = new THREE.Box3().setFromObject(root);
    const scaledCenter = new THREE.Vector3();
    scaledBox.getCenter(scaledCenter);

    root.position.x += (pos.x || 0) - scaledCenter.x;
    root.position.z += (pos.z || 0) - scaledCenter.z;
    root.position.y += (pos.y || 0) - scaledBox.min.y;
    if (pos.rotY) root.rotation.y = pos.rotY;
    return root;
  }

  // Find the top surface of the cave floor at (x, z) so props never sink into rock
  function sampleFloorY(THREE, caveRoot, x, z, fallbackY) {
    if (!caveRoot) return fallbackY;
    caveRoot.updateMatrixWorld(true);
    const ray = new THREE.Raycaster(new THREE.Vector3(x, 2.6, z), new THREE.Vector3(0, -1, 0), 0.05, 4.2);
    const hits = ray.intersectObject(caveRoot, true);
    if (hits.length > 0) {
      for (const h of hits) {
        if (h.point.y < 2.0) return h.point.y + 0.02;
      }
    }
    return fallbackY;
  }

  function buildPropFallback(THREE, id) {
    const g = new THREE.Group();
    if (id === 'lights') {
      const bulbMat = new THREE.MeshStandardMaterial({
        color: 0xffe4a8,
        emissive: new THREE.Color(0xffb84d),
        emissiveIntensity: 2.0,
        roughness: 0.2,
      });
      const wirePts = [];
      for (let i = 0; i < 11; i++) {
        const t = (i / 10) * 2 - 1;
        const p = new THREE.Vector3(t * 2.75, 3.35 - 0.36 * (1 - t * t), 0.15);
        wirePts.push(p);
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 10), bulbMat);
        bulb.position.copy(p);
        g.add(bulb);
      }
      const wireCurve = new THREE.CatmullRomCurve3(wirePts);
      const wire = new THREE.Mesh(
        new THREE.TubeGeometry(wireCurve, 32, 0.01, 6, false),
        new THREE.MeshStandardMaterial({ color: 0x1e1812, roughness: 0.85 })
      );
      g.add(wire);
    } else if (id === 'couch') {
      const tex = new THREE.TextureLoader().load('/assets/caves/prop-couch.png');
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.2, roughness: 0.72, side: THREE.DoubleSide });
      const geo = new THREE.PlaneGeometry(1.75, 1.3);
      const p1 = new THREE.Mesh(geo, mat);
      p1.position.set(-1.35, 0.64, -0.75);
      p1.rotation.y = 0.25;
      p1.castShadow = true;
      const p2 = new THREE.Mesh(geo, mat);
      p2.position.set(-1.35, 0.64, -0.75);
      p2.rotation.y = -0.18;
      g.add(p1, p2);
    } else if (id === 'rug' || id === 'jeweledrug') {
      const tex = new THREE.TextureLoader().load('/assets/caves/prop-rug.png');
      tex.colorSpace = THREE.SRGBColorSpace;
      const rug = new THREE.Mesh(
        new THREE.PlaneGeometry(3.1, 1.85),
        new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.2, roughness: 0.92, side: THREE.DoubleSide })
      );
      rug.rotation.x = -Math.PI / 2;
      rug.position.set(0, 0.018, 0.25);
      rug.receiveShadow = true;
      g.add(rug);
    } else if (id === 'lamp') {
      const tex = new THREE.TextureLoader().load('/assets/caves/prop-lamp.png');
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.2, roughness: 0.65, emissive: new THREE.Color(0x3a2408), emissiveIntensity: 0.4, side: THREE.DoubleSide });
      const p1 = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 1.28), mat);
      p1.position.set(1.85, 0.64, -0.35);
      p1.rotation.y = -0.25;
      p1.castShadow = true;
      const lLight = new THREE.PointLight(0xffc970, 2.2, 4.2, 1.5);
      lLight.position.set(1.85, 0.95, -0.2);
      g.add(p1, lLight);
    } else if (id === 'christmastree') {
      const tex = new THREE.TextureLoader().load('/assets/caves/prop-christmastree.png');
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshStandardMaterial({
        map: tex,
        transparent: true,
        alphaTest: 0.2,
        roughness: 0.72,
        emissive: new THREE.Color(0x2a1b08),
        emissiveIntensity: 0.45,
        side: THREE.DoubleSide,
      });
      const geo = new THREE.PlaneGeometry(1.65, 2.2);
      const p1 = new THREE.Mesh(geo, mat);
      p1.position.y = 1.08;
      p1.rotation.y = 0.35;
      p1.castShadow = true;
      const p2 = new THREE.Mesh(geo, mat);
      p2.position.y = 1.08;
      p2.rotation.y = -0.42;
      const treeLight = new THREE.PointLight(0xffbe5c, 2.4, 3.8, 1.5);
      treeLight.position.set(0, 1.25, 0.35);
      g.add(p1, p2, treeLight);
      g.position.set(-1.65, 0, -0.25);
    } else if (id === 'gifts') {
      const tex = new THREE.TextureLoader().load('/assets/caves/prop-gifts.png');
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshStandardMaterial({
        map: tex,
        transparent: true,
        alphaTest: 0.2,
        roughness: 0.55,
        side: THREE.DoubleSide,
      });
      const geo = new THREE.PlaneGeometry(1.05, 0.78);
      const p1 = new THREE.Mesh(geo, mat);
      p1.position.y = 0.38;
      p1.rotation.y = 0.22;
      p1.castShadow = true;
      const p2 = new THREE.Mesh(geo, mat);
      p2.position.y = 0.38;
      p2.rotation.y = -0.35;
      g.add(p1, p2);
      g.position.set(-1.15, 0, 0.2);
    } else if (id === 'snowman') {
      const tex = new THREE.TextureLoader().load('/assets/caves/prop-snowman.png');
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.2, roughness: 0.8, side: THREE.DoubleSide });
      const geo = new THREE.PlaneGeometry(1.05, 1.4);
      const p1 = new THREE.Mesh(geo, mat);
      p1.position.y = 0.68;
      p1.rotation.y = -0.22;
      p1.castShadow = true;
      const p2 = new THREE.Mesh(geo, mat);
      p2.position.y = 0.68;
      p2.rotation.y = -0.58;
      g.add(p1, p2);
      g.position.set(1.95, 0, 0.85);
    } else if (id === 'fireplace' || id === 'marblehearth') {
      const tex = new THREE.TextureLoader().load('/assets/caves/prop-fireplace.png');
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.2, roughness: 0.78, emissive: new THREE.Color(0x2e1404), emissiveIntensity: 0.35, side: THREE.DoubleSide });
      const geo = new THREE.PlaneGeometry(1.85, 1.4);
      const p1 = new THREE.Mesh(geo, mat);
      p1.position.set(-2.05, 0.68, -0.95);
      p1.rotation.y = 0.35;
      p1.castShadow = true;
      g.add(p1);
    } else if (id === 'honeypot') {
      const tex = new THREE.TextureLoader().load('/assets/caves/prop-honeypot.png');
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.2, roughness: 0.45, side: THREE.DoubleSide });
      const geo = new THREE.PlaneGeometry(0.58, 0.58);
      const p1 = new THREE.Mesh(geo, mat);
      p1.position.set(-0.78, 0.28, 0.62);
      p1.rotation.y = 0.18;
      p1.castShadow = true;
      g.add(p1);
    } else if (id === 'chandelier') {
      const tex = new THREE.TextureLoader().load('/assets/caves/prop-chandelier.png');
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.2, roughness: 0.65, emissive: new THREE.Color(0x3a2008), emissiveIntensity: 0.45, side: THREE.DoubleSide });
      const geo = new THREE.PlaneGeometry(1.45, 1.45);
      const p1 = new THREE.Mesh(geo, mat);
      p1.position.set(0, 2.65, -0.3);
      const chLight = new THREE.PointLight(0xffcb78, 3.2, 6.5, 1.4);
      chLight.position.set(0, 2.35, -0.2);
      g.add(p1, chLight);
    } else if (id === 'candelabra') {
      const tex = new THREE.TextureLoader().load('/assets/caves/prop-candelabra.png');
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.2, roughness: 0.45, emissive: new THREE.Color(0x3a2208), emissiveIntensity: 0.35, side: THREE.DoubleSide });
      const geo = new THREE.PlaneGeometry(1.0, 1.35);
      const p1 = new THREE.Mesh(geo, mat);
      p1.position.set(2.05, 0.66, 0.15);
      p1.rotation.y = -0.28;
      p1.castShadow = true;
      g.add(p1);
    } else if (id === 'goldenbear') {
      const tex = new THREE.TextureLoader().load('/assets/caves/prop-goldenbear.png');
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.2, roughness: 0.35, metalness: 0.35, side: THREE.DoubleSide });
      const geo = new THREE.PlaneGeometry(0.95, 1.25);
      const p1 = new THREE.Mesh(geo, mat);
      p1.position.set(-1.05, 0.62, -0.85);
      p1.rotation.y = 0.2;
      p1.castShadow = true;
      g.add(p1);
    } else if (id === 'throne') {
      const tex = new THREE.TextureLoader().load('/assets/caves/prop-throne.png');
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.2, roughness: 0.65, side: THREE.DoubleSide });
      const geo = new THREE.PlaneGeometry(1.25, 1.65);
      const p1 = new THREE.Mesh(geo, mat);
      p1.position.set(-1.45, 0.82, -0.65);
      p1.rotation.y = 0.28;
      p1.castShadow = true;
      g.add(p1);
    } else if (id === 'candle') {
      const tex = new THREE.TextureLoader().load('/assets/caves/prop-candle.png');
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.2, roughness: 0.65, emissive: new THREE.Color(0x3a2008), emissiveIntensity: 0.4, side: THREE.DoubleSide });
      const p1 = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.62), mat);
      p1.position.set(0.85, 0.31, 0.68);
      p1.castShadow = true;
      g.add(p1);
    } else if (id === 'lantern') {
      const tex = new THREE.TextureLoader().load('/assets/caves/prop-lantern.png');
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.2, roughness: 0.55, emissive: new THREE.Color(0x3a2408), emissiveIntensity: 0.4, side: THREE.DoubleSide });
      const p1 = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.74), mat);
      p1.position.set(1.05, 0.37, -0.35);
      p1.castShadow = true;
      g.add(p1);
    } else if (id === 'crystal') {
      const tex = new THREE.TextureLoader().load('/assets/caves/prop-crystal.png');
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.2, roughness: 0.35, emissive: new THREE.Color(0x281448), emissiveIntensity: 0.45, side: THREE.DoubleSide });
      const p1 = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 0.85), mat);
      p1.position.set(-2.15, 0.42, 0.45);
      p1.rotation.y = 0.28;
      p1.castShadow = true;
      g.add(p1);
    } else if (id === 'mushroom') {
      const tex = new THREE.TextureLoader().load('/assets/caves/prop-mushroom.png');
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.2, roughness: 0.7, emissive: new THREE.Color(0x143328), emissiveIntensity: 0.4, side: THREE.DoubleSide });
      const p1 = new THREE.Mesh(new THREE.PlaneGeometry(0.88, 0.88), mat);
      p1.position.set(1.92, 0.42, 0.95);
      p1.rotation.y = -0.32;
      p1.castShadow = true;
      g.add(p1);
    } else if (id === 'barcart') {
      const tex = new THREE.TextureLoader().load('/assets/caves/prop-barcart.png');
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.2, roughness: 0.55, side: THREE.DoubleSide });
      const p1 = new THREE.Mesh(new THREE.PlaneGeometry(1.45, 1.08), mat);
      p1.position.set(1.75, 0.54, -0.75);
      p1.rotation.y = -0.25;
      p1.castShadow = true;
      g.add(p1);
    } else if (id === 'picnic') {
      const tex = new THREE.TextureLoader().load('/assets/caves/prop-picnic.png');
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.2, roughness: 0.78, side: THREE.DoubleSide });
      const p1 = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 1.3), mat);
      p1.position.set(-1.55, 0.64, 0.65);
      p1.rotation.y = 0.22;
      p1.castShadow = true;
      g.add(p1);
    } else if (id === 'trophy') {
      const tex = new THREE.TextureLoader().load('/assets/caves/prop-trophy.png');
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.2, roughness: 0.35, metalness: 0.35, side: THREE.DoubleSide });
      const p1 = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.82), mat);
      p1.position.set(-0.95, 0.41, -0.65);
      p1.rotation.y = 0.16;
      p1.castShadow = true;
      g.add(p1);
    } else if (id === 'shelf') {
      const tex = new THREE.TextureLoader().load('/assets/caves/prop-shelf.png');
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.2, roughness: 0.78, side: THREE.DoubleSide });
      const p1 = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.12), mat);
      p1.position.set(1.15, 1.45, -1.05);
      p1.rotation.y = -0.18;
      g.add(p1);
    }
    return g;
  }

  async function mountCave3D(container, opts = {}) {
    if (!container || !hasWebGL()) return false;
    const ready = await ensureThree();
    if (!ready || !threeMod) return false;

    const THREE = threeMod;
    const { OrbitControls } = orbitMod;
    const { GLTFLoader } = gltfMod;
    const { DRACOLoader } = dracoMod;

    const prev = activeInstances.get(container);
    if (prev && prev.dispose) prev.dispose();

    const width = Math.max(container.clientWidth || 480, 260);
    const height = Math.max(container.clientHeight || 320, 200);
    const theme = opts.theme || 'cozy';
    const pal = THEME_PALETTES[theme] || THEME_PALETTES.cozy;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    let isSoftwareGL = false;
    try {
      const gl = renderer.getContext();
      const dbg = gl && gl.getExtension('WEBGL_debug_renderer_info');
      const rName = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
      isSoftwareGL = /SwiftShader|llvmpipe|Software|Mesa/i.test(rName);
    } catch (_) {}
    renderer.setPixelRatio(isSoftwareGL ? 1 : Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGL;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.domElement.className = 'cave3d-canvas';

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(pal.bg);
    scene.fog = new THREE.FogExp2(pal.fog, 0.012);

    const backdropUrl = THEME_SCENES[theme] || THEME_SCENES.cozy;
    if (backdropUrl) {
      const texLoader = new THREE.TextureLoader();
      texLoader.load(backdropUrl, (tex) => {
        if (disposed) { tex.dispose(); return; }
        tex.colorSpace = THREE.SRGBColorSpace;
        const panGeo = new THREE.CylinderGeometry(7.8, 7.8, 6.8, 48, 1, true, Math.PI * 0.45, Math.PI * 1.1);
        const panMat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false });
        const panMesh = new THREE.Mesh(panGeo, panMat);
        panMesh.position.set(0, 1.45, 0.4);
        scene.add(panMesh);
      });
    }

    const camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 60);
    camera.position.set(0.22, 1.92, 5.15);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.minDistance = 2.4;
    controls.maxDistance = 8.5;
    controls.minPolarAngle = Math.PI * 0.2;
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.minAzimuthAngle = -Math.PI * 0.35;
    controls.maxAzimuthAngle = Math.PI * 0.35;
    controls.target.set(0, 0.95, 0);

    // Rich interior + entrance lighting (cozy cavern contrast + warm campfire bounce)
    const hemi = new THREE.HemisphereLight(pal.ambient, 0x1a110a, 0.85);
    scene.add(hemi);

    const entranceLight = new THREE.PointLight(0xffd7a8, 5.5, 16, 1.25);
    entranceLight.position.set(-0.35, 2.35, 2.65);
    scene.add(entranceLight);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 1.25);
    keyLight.position.set(-1.8, 4.6, 3.8);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(512, 512);
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xa8ccff, 0.55);
    rimLight.position.set(2.4, 3.0, -2.0);
    scene.add(rimLight);

    const fireLight = new THREE.PointLight(pal.glow, 10.5, 11, 1.25);
    fireLight.position.set(1.48, 0.62, 0.45);
    fireLight.castShadow = false;
    scene.add(fireLight);

    const floorTex = makeCanvasTexture(THREE, 512, (ctx, s) => {
      ctx.fillStyle = '#241c15';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 6000; i++) {
        const x = Math.random() * s;
        const y = Math.random() * s;
        const rx = 2 + Math.random() * 14;
        const ry = 1.5 + Math.random() * 8;
        const v = 24 + Math.floor(Math.random() * 44);
        const warm = Math.random() < 0.25;
        ctx.fillStyle = warm
          ? `rgba(${v + 24}, ${v + 12}, ${v}, 0.36)`
          : `rgba(${v + 4}, ${v + 2}, ${v}, 0.42)`;
        ctx.beginPath();
        ctx.ellipse(x, y, rx, ry, Math.random() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(10, 8, 6, 0.45)';
      ctx.lineWidth = 1.4;
      for (let i = 0; i < 45; i++) {
        let cx = Math.random() * s;
        let cy = Math.random() * s;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        for (let k = 0; k < 4; k++) {
          cx += (Math.random() - 0.5) * 48;
          cy += (Math.random() - 0.5) * 32;
          ctx.lineTo(cx, cy);
        }
        ctx.stroke();
      }
    }, 6);
    const floorAlpha = makeCanvasTexture(THREE, 256, (ctx, s) => {
      const g = ctx.createRadialGradient(s / 2, s / 2, s * 0.14, s / 2, s / 2, s * 0.49);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.55, '#ffffff');
      g.addColorStop(0.85, '#666666');
      g.addColorStop(1, '#000000');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, s, s);
    }, 1);
    const floorMesh = new THREE.Mesh(
      new THREE.CircleGeometry(9.2, 48),
      new THREE.MeshStandardMaterial({
        map: floorTex,
        alphaMap: floorAlpha,
        transparent: true,
        color: 0xd8cec2,
        roughness: 0.94,
        metalness: 0.04,
      })
    );
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.y = 0;
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);

    container.querySelectorAll('.cave3d-canvas, .cave3d-loading').forEach((el) => el.remove());
    const loadingBadge = document.createElement('div');
    loadingBadge.className = 'cave3d-loading';
    loadingBadge.textContent = 'Loading 3D Cave...';
    loadingBadge.style.cssText = 'position:absolute;top:14px;left:50%;transform:translateX(-50%);z-index:6;padding:6px 14px;border-radius:999px;background:rgba(16,12,8,0.82);color:#f7d58b;font-size:12px;font-weight:700;letter-spacing:0.03em;pointer-events:none;border:1px solid rgba(247,213,139,0.28);';
    container.appendChild(renderer.domElement);
    container.appendChild(loadingBadge);

    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath(DRACO_DECODER_PATH);
    const loader = new GLTFLoader();
    loader.setDRACOLoader(dracoLoader);

    let caveRoot = null;
    let bearModel = null;
    let bearBaseY = 0;
    let bearBaseScale = 1;
    let flameGroup = null;
    let pendingFeed = null;
    let feedAnim = null;
    const crumbs = [];
    const groundedObjects = [];

    function buildFoodMesh(T, foodType) {
      const ft = String(foodType || 'cheeseburger').toLowerCase();
      const g = new T.Group();
      if (ft === 'pizza') {
        const crust = new T.Mesh(
          new T.CylinderGeometry(0.24, 0.24, 0.032, 3, 1, false, 0, Math.PI * 0.42),
          new T.MeshStandardMaterial({ color: 0xd99442, roughness: 0.72 })
        );
        const cheese = new T.Mesh(
          new T.CylinderGeometry(0.21, 0.21, 0.036, 3, 1, false, 0, Math.PI * 0.42),
          new T.MeshStandardMaterial({ color: 0xf7c336, roughness: 0.4 })
        );
        cheese.position.y = 0.004;
        const pepMat = new T.MeshStandardMaterial({ color: 0xb8281c, roughness: 0.55 });
        [[0.08, 0.025, 0.05], [0.14, 0.025, 0.09], [0.06, 0.025, 0.13]].forEach(([px, py, pz]) => {
          const pep = new T.Mesh(new T.CylinderGeometry(0.026, 0.026, 0.01, 12), pepMat);
          pep.position.set(px, py, pz);
          g.add(pep);
        });
        g.add(crust, cheese);
        return g;
      }
      if (ft === 'taco') {
        const shell = new T.Mesh(
          new T.CylinderGeometry(0.16, 0.16, 0.28, 16, 1, true, 0, Math.PI),
          new T.MeshStandardMaterial({ color: 0xe6b24c, roughness: 0.72, side: T.DoubleSide })
        );
        shell.rotation.z = Math.PI / 2;
        shell.rotation.y = Math.PI / 2;
        shell.position.y = 0.16;
        const beef = new T.Mesh(
          new T.CylinderGeometry(0.08, 0.08, 0.24, 12),
          new T.MeshStandardMaterial({ color: 0x5c2c16, roughness: 0.85 })
        );
        beef.rotation.z = Math.PI / 2;
        beef.position.y = 0.09;
        const lettuce = new T.Mesh(
          new T.BoxGeometry(0.24, 0.05, 0.09),
          new T.MeshStandardMaterial({ color: 0x4eab34, roughness: 0.6 })
        );
        lettuce.position.y = 0.14;
        const salsa = new T.Mesh(
          new T.BoxGeometry(0.2, 0.03, 0.05),
          new T.MeshStandardMaterial({ color: 0xd93829, roughness: 0.45 })
        );
        salsa.position.y = 0.17;
        g.add(shell, beef, lettuce, salsa);
        return g;
      }
      if (ft === 'honeycomb') {
        const combMat = new T.MeshStandardMaterial({ color: 0xf2a922, roughness: 0.35, metalness: 0.08 });
        const slab = new T.Mesh(new T.CylinderGeometry(0.18, 0.18, 0.1, 6), combMat);
        slab.position.y = 0.08;
        const drip1 = new T.Mesh(new T.SphereGeometry(0.045, 10, 10), combMat);
        drip1.position.set(0.12, 0.03, 0.06);
        const drip2 = new T.Mesh(new T.SphereGeometry(0.035, 10, 10), combMat);
        drip2.position.set(-0.1, 0.02, -0.05);
        g.add(slab, drip1, drip2);
        return g;
      }
      if (ft === 'salmon') {
        const flesh = new T.Mesh(
          new T.BoxGeometry(0.34, 0.09, 0.18),
          new T.MeshStandardMaterial({ color: 0xfa7852, roughness: 0.42 })
        );
        flesh.position.y = 0.06;
        const skin = new T.Mesh(
          new T.BoxGeometry(0.345, 0.02, 0.185),
          new T.MeshStandardMaterial({ color: 0x5c6870, roughness: 0.55, metalness: 0.25 })
        );
        skin.position.y = 0.015;
        const lemon = new T.Mesh(
          new T.CylinderGeometry(0.06, 0.06, 0.018, 14),
          new T.MeshStandardMaterial({ color: 0xf7e036, roughness: 0.45 })
        );
        lemon.position.set(0.05, 0.115, 0);
        g.add(flesh, skin, lemon);
        return g;
      }

      // Default: Cheeseburger
      const bunTex = makeCanvasTexture(T, 256, (ctx, s) => {
        ctx.fillStyle = '#d48b3b';
        ctx.fillRect(0, 0, s, s);
        for (let i = 0; i < 650; i++) {
          ctx.fillStyle = 'rgba(180,105,35,0.3)';
          ctx.fillRect(Math.random() * s, Math.random() * s, 3, 3);
        }
        ctx.fillStyle = '#f8e6be';
        for (let i = 0; i < 48; i++) {
          ctx.beginPath();
          ctx.ellipse(Math.random() * s, Math.random() * s, 3.2, 1.8, Math.random() * Math.PI, 0, Math.PI * 2);
          ctx.fill();
        }
      }, 1);
      const bunMat = new T.MeshStandardMaterial({ map: bunTex, roughness: 0.62, metalness: 0.02 });
      const bottomBun = new T.Mesh(new T.CylinderGeometry(0.16, 0.15, 0.06, 22), bunMat);
      bottomBun.position.y = 0.03;
      bottomBun.castShadow = true;

      const pattyTex = makeCanvasTexture(T, 128, (ctx, s) => {
        ctx.fillStyle = '#4c2414';
        ctx.fillRect(0, 0, s, s);
        for (let i = 0; i < 400; i++) {
          ctx.fillStyle = Math.random() < 0.35 ? 'rgba(28,12,6,0.55)' : 'rgba(98,50,28,0.4)';
          ctx.fillRect(Math.random() * s, Math.random() * s, 4, 3);
        }
      }, 1);
      const patty = new T.Mesh(
        new T.CylinderGeometry(0.168, 0.168, 0.06, 22),
        new T.MeshStandardMaterial({ map: pattyTex, roughness: 0.78 })
      );
      patty.position.y = 0.088;
      patty.castShadow = true;

      const cheese = new T.Mesh(
        new T.BoxGeometry(0.28, 0.018, 0.28),
        new T.MeshStandardMaterial({ color: 0xf7b228, roughness: 0.34, metalness: 0.04 })
      );
      cheese.position.y = 0.125;
      cheese.rotation.y = 0.42;

      const lettuce = new T.Mesh(
        new T.CylinderGeometry(0.178, 0.172, 0.024, 18),
        new T.MeshStandardMaterial({ color: 0x4eab34, roughness: 0.55 })
      );
      lettuce.position.y = 0.145;

      const tomato = new T.Mesh(
        new T.CylinderGeometry(0.145, 0.145, 0.024, 20),
        new T.MeshStandardMaterial({ color: 0xd93829, roughness: 0.38 })
      );
      tomato.position.y = 0.168;

      const topBun = new T.Mesh(new T.SphereGeometry(0.164, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.55), bunMat);
      topBun.position.y = 0.175;
      topBun.scale.set(1, 0.72, 1);
      topBun.castShadow = true;

      g.add(bottomBun, patty, cheese, lettuce, tomato, topBun);
      return g;
    }

    function spawnCrumbs(origin) {
      const crumbMat = new THREE.MeshStandardMaterial({ color: 0xe3a857, roughness: 0.7 });
      for (let i = 0; i < 16; i++) {
        const mesh = new THREE.Mesh(new THREE.DodecahedronGeometry(0.022 + Math.random() * 0.016, 0), crumbMat);
        mesh.position.copy(origin);
        scene.add(mesh);
        crumbs.push({
          mesh,
          vx: (Math.random() - 0.5) * 1.9,
          vy: 0.9 + Math.random() * 1.4,
          vz: 0.4 + Math.random() * 1.3,
          life: 0,
          maxLife: 0.7 + Math.random() * 0.4,
        });
      }
    }

    function triggerFeed(foodType) {
      if (!bearModel) {
        pendingFeed = foodType || 'cheeseburger';
        return true;
      }
      if (feedAnim && feedAnim.mesh) {
        scene.remove(feedAnim.mesh);
      }
      bearModel.updateMatrixWorld(true);
      const bBox = new THREE.Box3().setFromObject(bearModel);
      const bSize = new THREE.Vector3();
      const bCenter = new THREE.Vector3();
      bBox.getSize(bSize);
      bBox.getCenter(bCenter);
      const mouthPos = new THREE.Vector3(
        bCenter.x,
        bBox.min.y + bSize.y * 0.76,
        bBox.max.z - bSize.z * 0.08
      );

      const foodMesh = buildFoodMesh(THREE, foodType);
      const startPos = new THREE.Vector3(bCenter.x + 0.35, bBox.min.y + bSize.y * 0.65, bBox.max.z + 2.1);
      foodMesh.position.copy(startPos);
      scene.add(foodMesh);
      feedAnim = {
        mesh: foodMesh,
        start: performance.now(),
        startPos,
        endPos: mouthPos,
        chomped: false,
      };
      return true;
    }

    let sfxCtx = null;
    let sfxMuted = false;
    try { sfxMuted = localStorage.getItem('ftb_cave3d_mute') === '1'; } catch (_) {}
    function playCaveSfx(kind) {
      if (sfxMuted) return;
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        if (!sfxCtx) sfxCtx = new AC();
        if (sfxCtx.state === 'suspended') sfxCtx.resume().catch(() => {});
        const nowT = sfxCtx.currentTime;
        const g = sfxCtx.createGain();
        g.connect(sfxCtx.destination);
        if (kind === 'roar') {
          const osc = sfxCtx.createOscillator();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(115, nowT);
          osc.frequency.exponentialRampToValueAtTime(58, nowT + 0.55);
          const filt = sfxCtx.createBiquadFilter();
          filt.type = 'lowpass';
          filt.frequency.setValueAtTime(340, nowT);
          g.gain.setValueAtTime(0.001, nowT);
          g.gain.exponentialRampToValueAtTime(0.18, nowT + 0.08);
          g.gain.exponentialRampToValueAtTime(0.001, nowT + 0.65);
          osc.connect(filt); filt.connect(g);
          osc.start(nowT); osc.stop(nowT + 0.68);
        } else if (kind === 'yawn') {
          const osc = sfxCtx.createOscillator();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(240, nowT);
          osc.frequency.exponentialRampToValueAtTime(120, nowT + 0.7);
          g.gain.setValueAtTime(0.001, nowT);
          g.gain.exponentialRampToValueAtTime(0.1, nowT + 0.15);
          g.gain.exponentialRampToValueAtTime(0.001, nowT + 0.75);
          osc.connect(g);
          osc.start(nowT); osc.stop(nowT + 0.78);
        } else if (kind === 'chomp') {
          const osc = sfxCtx.createOscillator();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(380, nowT);
          osc.frequency.exponentialRampToValueAtTime(620, nowT + 0.14);
          g.gain.setValueAtTime(0.12, nowT);
          g.gain.exponentialRampToValueAtTime(0.001, nowT + 0.22);
          osc.connect(g);
          osc.start(nowT); osc.stop(nowT + 0.24);
        } else if (kind === 'pet') {
          const osc = sfxCtx.createOscillator();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(440, nowT);
          osc.frequency.exponentialRampToValueAtTime(554, nowT + 0.18);
          g.gain.setValueAtTime(0.08, nowT);
          g.gain.exponentialRampToValueAtTime(0.001, nowT + 0.25);
          osc.connect(g);
          osc.start(nowT); osc.stop(nowT + 0.28);
        }
      } catch (_) {}
    }
    const sfxBtn = document.createElement('button');
    sfxBtn.type = 'button';
    sfxBtn.className = 'cave3d-sfx-btn';
    sfxBtn.textContent = sfxMuted ? 'Sound: Off' : 'Sound: On';
    sfxBtn.style.cssText = 'position:absolute;top:10px;right:10px;z-index:7;padding:4px 10px;border-radius:999px;background:rgba(16,12,8,0.78);color:#f7d58b;font-size:11px;font-weight:700;border:1px solid rgba(247,213,139,0.3);cursor:pointer;';
    sfxBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      sfxMuted = !sfxMuted;
      sfxBtn.textContent = sfxMuted ? 'Sound: Off' : 'Sound: On';
      try { localStorage.setItem('ftb_cave3d_mute', sfxMuted ? '1' : '0'); } catch (_) {}
      if (!sfxMuted) playCaveSfx('pet');
    });
    container.querySelectorAll('.cave3d-sfx-btn').forEach((el) => el.remove());
    container.appendChild(sfxBtn);

    function triggerMood(moodName) {
      const m = String(moodName || '').toLowerCase();
      if (m === 'pet') {
        petBounceStart = performance.now();
        playCaveSfx('pet');
        return true;
      }
      const durs = { roar: 1900, nap: 4400, yawn: 2600, sniff: 2100 };
      if (!durs[m]) return false;
      bearMood = { kind: m, start: performance.now(), dur: durs[m] };
      nextMoodAt = performance.now() + durs[m] + 5500;
      if (m === 'roar' || m === 'yawn') playCaveSfx(m);
      return true;
    }

    function regroundAll() {
      for (const item of groundedObjects) {
        const floorY = sampleFloorY(THREE, caveRoot, item.x, item.z, 0);
        const box = new THREE.Box3().setFromObject(item.obj);
        const delta = floorY - box.min.y;
        item.obj.position.y += delta;
        if (item.isBear) {
          bearBaseY = item.obj.position.y;
          bearBaseScale = item.obj.scale.x;
        }
        if (item.isCampfire && flameGroup) {
          flameGroup.position.set(item.x, floorY + 0.14, item.z);
          fireLight.position.set(item.x, floorY + 0.55, item.z);
        }
      }
      renderer.shadowMap.needsUpdate = true;
    }

    let pendingLoads = 0;
    const markLoaded = () => {
      pendingLoads = Math.max(0, pendingLoads - 1);
      if (pendingLoads === 0 && loadingBadge.parentNode) loadingBadge.remove();
    };

    function loadGLB(url, onLoaded) {
      pendingLoads += 1;
      loader.load(
        url,
        (gltf) => {
          onLoaded(gltf.scene);
          markLoaded();
        },
        undefined,
        (err) => {
          console.warn('[Cave3D] Failed to load GLB:', url, err);
          markLoaded();
        }
      );
    }

    // Photorealistic theme backdrop (panMesh) provides the cavern walls;
    // keep caveRoot null so floorMesh (-0.62) grounds all 3D models cleanly.

    const bearShaderUniforms = {
      uBreath: { value: 0 },
      uHeadYaw: { value: 0 },
      uHeadPitch: { value: 0 },
      uHeadRoll: { value: 0 },
      uTorsoSlump: { value: 0 },
    };

    // 2. Load Meshy Grizzly Bear (full PBR textures + 3D game-style spine/neck/head motion)
    if (GLB_MANIFEST.bear) {
      loadGLB(GLB_MANIFEST.bear, (root) => {
        root.traverse((obj) => {
          if (obj.isMesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            mats.forEach((mat) => {
              if (!mat || mat._bearAlivePatched) return;
              mat._bearAlivePatched = true;
              mat.onBeforeCompile = (shader) => {
                shader.uniforms.uBreath = bearShaderUniforms.uBreath;
                shader.uniforms.uHeadYaw = bearShaderUniforms.uHeadYaw;
                shader.uniforms.uHeadPitch = bearShaderUniforms.uHeadPitch;
                shader.uniforms.uHeadRoll = bearShaderUniforms.uHeadRoll;
                shader.uniforms.uTorsoSlump = bearShaderUniforms.uTorsoSlump;
                shader.vertexShader = `
                  uniform float uBreath;
                  uniform float uHeadYaw;
                  uniform float uHeadPitch;
                  uniform float uHeadRoll;
                  uniform float uTorsoSlump;
                \n` + shader.vertexShader.replace(
                  '#include <begin_vertex>',
                  `#include <begin_vertex>
                  float chestW = smoothstep(-0.45, 0.05, transformed.y) * (1.0 - smoothstep(0.2, 0.55, transformed.y));
                  transformed.xz *= 1.0 + uBreath * 0.025 * chestW;
                  float torsoW = smoothstep(-0.3, 0.35, transformed.y);
                  transformed.y -= uTorsoSlump * 0.1 * torsoW;
                  transformed.z += uTorsoSlump * 0.09 * torsoW;
                  float neckW = smoothstep(0.08, 0.42, transformed.y);
                  vec3 hp = transformed - vec3(0.0, 0.22, 0.04);
                  float cy = cos(uHeadYaw * neckW), sy = sin(uHeadYaw * neckW);
                  hp.xz = mat2(cy, -sy, sy, cy) * hp.xz;
                  float cp = cos(uHeadPitch * neckW), sp = sin(uHeadPitch * neckW);
                  hp.yz = mat2(cp, -sp, sp, cp) * hp.yz;
                  float cr = cos(uHeadRoll * neckW), sr = sin(uHeadRoll * neckW);
                  hp.xy = mat2(cr, -sr, sr, cr) * hp.xy;
                  transformed = hp + vec3(0.0, 0.22, 0.04);
                  `
                );
              };
              mat.needsUpdate = true;
            });
          }
        });
        fitModel(THREE, root, 1.65, { x: -0.08, y: 0, z: 0.25, rotY: 0.1 });
        bearModel = root;
        bearBaseScale = root.scale.x;
        groundedObjects.push({ obj: root, x: -0.08, z: 0.25, isBear: true });
        scene.add(root);
        regroundAll();
        if (pendingFeed) {
          const queuedFood = pendingFeed;
          pendingFeed = null;
          triggerFeed(queuedFood);
        }
      });
    }

    // 3. Always show Meshy Campfire + glowing flame + equipped props (+ holiday tree/gifts on Christmas Cave)
    const seasonalDefaults = theme === 'christmas' ? ['christmastree', 'gifts'] : [];
    const equipped = [...new Set(['campfire', ...seasonalDefaults, ...(opts.decor || []), ...(opts.furniture || [])])];
    const groundMap = { christmastree: [-1.65, -0.25], gifts: [-1.15, 0.2], snowman: [1.95, 0.85] };
    equipped.forEach((id) => {
      if (id === 'campfire' && GLB_MANIFEST.campfire) {
        const campMat = makeCampfireMaterial(THREE);
        loadGLB(GLB_MANIFEST.campfire, (root) => {
          root.traverse((obj) => {
            if (obj.isMesh) {
              ensureNormalsAndUVs(THREE, obj);
              applyCampfireVertexColors(THREE, obj);
              obj.castShadow = true;
              obj.receiveShadow = true;
              if (!obj.material || !obj.material.map) obj.material = campMat;
            }
          });
          fitModel(THREE, root, 0.36, { x: 1.48, y: 0, z: 0.45 });
          groundedObjects.push({ obj: root, x: 1.48, z: 0.45, isCampfire: true });
          scene.add(root);

          // Glowing animated flame core above the campfire logs
          flameGroup = new THREE.Group();
          const outerFlame = new THREE.Mesh(
            new THREE.ConeGeometry(0.13, 0.34, 12),
            new THREE.MeshBasicMaterial({ color: 0xff6a1a, transparent: true, opacity: 0.86 })
          );
          outerFlame.position.y = 0.16;
          const innerFlame = new THREE.Mesh(
            new THREE.ConeGeometry(0.065, 0.2, 10),
            new THREE.MeshBasicMaterial({ color: 0xffe478, transparent: true, opacity: 0.95 })
          );
          innerFlame.position.y = 0.11;
          flameGroup.add(outerFlame, innerFlame);
          flameGroup.position.set(1.48, 0.14, 0.45);
          scene.add(flameGroup);

          regroundAll();
        });
      } else if (id === 'plant' && GLB_MANIFEST.plant) {
        const fernMat = makeFernMaterial(THREE);
        loadGLB(GLB_MANIFEST.plant, (root) => {
          root.traverse((obj) => {
            if (obj.isMesh) {
              ensureNormalsAndUVs(THREE, obj);
              applyFernVertexColors(THREE, obj);
              obj.castShadow = true;
              obj.receiveShadow = true;
              if (!obj.material || !obj.material.map) obj.material = fernMat;
            }
          });
          fitModel(THREE, root, 0.78, { x: 2.15, y: 0, z: -0.25 });
          groundedObjects.push({ obj: root, x: 2.15, z: -0.25 });
          scene.add(root);
          regroundAll();
        });
      } else {
        const prop = buildPropFallback(THREE, id);
        if (groundMap[id]) {
          groundedObjects.push({ obj: prop, x: groundMap[id][0], z: groundMap[id][1] });
        }
        scene.add(prop);
        regroundAll();
      }
    });

    if (pendingLoads === 0 && loadingBadge.parentNode) loadingBadge.remove();

    // Pointer tracking + tap-to-pet so the bear feels alive & aware
    let targetLookX = 0;
    let targetLookY = 0;
    let smoothLookX = 0;
    let smoothLookY = 0;
    let petBounceStart = -1;
    let downPos = null;
    const pointerRay = new THREE.Raycaster();
    const pointerNDC = new THREE.Vector2();

    function onPointerMove(e) {
      const rect = renderer.domElement.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
      targetLookX = Math.max(-1, Math.min(1, nx));
      targetLookY = Math.max(-1, Math.min(1, ny));
    }
    function onPointerDown(e) {
      downPos = { x: e.clientX, y: e.clientY };
    }
    function onPointerUp(e) {
      if (!downPos || !bearModel) return;
      const dist = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
      downPos = null;
      if (dist > 8) return; // was an orbit drag
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNDC.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      pointerRay.setFromCamera(pointerNDC, camera);
      if (pointerRay.intersectObject(bearModel, true).length > 0) {
        petBounceStart = performance.now();
      }
    }
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    // Rising campfire ember sparks
    const sparks = [];
    const sparkMat = new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.9 });
    const sparkGeo = new THREE.SphereGeometry(0.014, 6, 6);
    let nextSpark = 0;

    // Theme-reactive 3D weather & ambiance (single Points draw call)
    const weatherKind = (theme === 'christmas' || theme === 'winter') ? 'snow'
      : (theme === 'forest' || theme === 'jungle' || theme === 'elf') ? 'fireflies'
      : (theme === 'ember' || theme === 'halloween') ? 'embers'
      : (theme === 'cosmic' || theme === 'witchy' || theme === 'neon' || theme === 'grotto') ? 'stars'
      : 'dust';
    const wCount = weatherKind === 'snow' ? 55 : 34;
    const wPos = new Float32Array(wCount * 3);
    const wVel = [];
    for (let i = 0; i < wCount; i++) {
      wPos[i * 3] = (Math.random() - 0.5) * 6.5;
      wPos[i * 3 + 1] = Math.random() * 3.8;
      wPos[i * 3 + 2] = (Math.random() - 0.5) * 4.5 + 0.5;
      wVel.push({
        vx: (Math.random() - 0.5) * 0.16,
        vy: weatherKind === 'snow' ? -(0.35 + Math.random() * 0.35)
          : weatherKind === 'embers' ? (0.28 + Math.random() * 0.35)
          : (Math.random() - 0.5) * 0.08,
        phase: Math.random() * Math.PI * 2,
      });
    }
    const wGeo = new THREE.BufferGeometry();
    wGeo.setAttribute('position', new THREE.BufferAttribute(wPos, 3));
    const wColor = weatherKind === 'snow' ? 0xeaf4ff
      : weatherKind === 'fireflies' ? 0xb4ff66
      : weatherKind === 'embers' ? 0xff7832
      : weatherKind === 'stars' ? 0xaec4ff
      : 0xffe4a8;
    const particleTex = makeCanvasTexture(THREE, 64, (ctx, s) => {
      const g = ctx.createRadialGradient(s / 2, s / 2, 1, s / 2, s / 2, s / 2);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.45, 'rgba(255,255,255,0.75)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, s, s);
    }, 1);
    const wMat = new THREE.PointsMaterial({
      color: wColor,
      map: particleTex,
      size: weatherKind === 'snow' ? 0.095 : 0.075,
      transparent: true,
      opacity: weatherKind === 'snow' ? 0.85 : 0.78,
      depthWrite: false,
      alphaTest: 0.01,
    });
    const weatherPoints = new THREE.Points(wGeo, wMat);
    scene.add(weatherPoints);

    let rafId = 0;
    let throttleTimer = 0;
    let disposed = false;
    const startTime = performance.now();
    let lastTime = startTime;
    let bearMood = null;
    let nextMoodAt = startTime + 5000;

    const ro = typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => {
          if (disposed) return;
          const w = container.clientWidth;
          const h = container.clientHeight;
          if (w > 0 && h > 0) {
            camera.aspect = w / h;
            camera.updateProjectionMatrix();
            renderer.setSize(w, h);
          }
        })
      : null;
    if (ro) ro.observe(container);

    function tick(now) {
      if (disposed) return;
      const dt = Math.min((now - lastTime) * 0.001, 0.05);
      lastTime = now;
      const t = (now - startTime) * 0.001;
      fireLight.intensity = 9.5 + Math.sin(t * 7.3) * 1.1 + Math.cos(t * 11.7) * 0.6;
      // Animate theme weather particles
      const posAttr = wGeo.attributes.position;
      for (let i = 0; i < wCount; i++) {
        const v = wVel[i];
        let x = posAttr.getX(i) + (v.vx + Math.sin(t * 1.4 + v.phase) * 0.06) * dt;
        let y = posAttr.getY(i) + v.vy * dt;
        const z = posAttr.getZ(i);
        if (weatherKind === 'snow' && y < 0) y = 3.8;
        else if (weatherKind === 'embers' && y > 3.8) y = 0.05;
        else if (y < 0.1) y = 3.5;
        else if (y > 3.8) y = 0.15;
        if (x < -3.3) x = 3.3;
        if (x > 3.3) x = -3.3;
        posAttr.setXYZ(i, x, y, z);
      }
      posAttr.needsUpdate = true;

      if (flameGroup) {
        flameGroup.scale.set(1 + Math.sin(t * 9.5) * 0.09, 1 + Math.cos(t * 13.1) * 0.16, 1);
        if (now > nextSpark && sparks.length < 18) {
          nextSpark = now + 140 + Math.random() * 180;
          const sm = new THREE.Mesh(sparkGeo, sparkMat);
          sm.position.set(
            flameGroup.position.x + (Math.random() - 0.5) * 0.14,
            flameGroup.position.y + 0.18,
            flameGroup.position.z + (Math.random() - 0.5) * 0.14
          );
          scene.add(sm);
          sparks.push({ mesh: sm, vx: (Math.random() - 0.5) * 0.18, vy: 0.45 + Math.random() * 0.35, life: 0, maxLife: 1.1 + Math.random() * 0.7 });
        }
      }
      for (let i = sparks.length - 1; i >= 0; i--) {
        const sp = sparks[i];
        sp.life += dt;
        if (sp.life >= sp.maxLife) {
          scene.remove(sp.mesh);
          sparks.splice(i, 1);
          continue;
        }
        sp.mesh.position.x += sp.vx * dt + Math.sin(t * 5 + i) * 0.0015;
        sp.mesh.position.y += sp.vy * dt;
        sp.mesh.scale.setScalar(1 - sp.life / sp.maxLife);
      }

      // Smooth pointer look + natural breathing + curious head tilt
      smoothLookX += (targetLookX - smoothLookX) * Math.min(1, dt * 4.5);
      smoothLookY += (targetLookY - smoothLookY) * Math.min(1, dt * 4.5);

      const breath = Math.sin(t * 1.85);
      let headPitch = smoothLookY * 0.14 + Math.sin(t * 0.9) * 0.04;
      let headYaw = smoothLookX * 0.34 + Math.sin(t * 0.55) * 0.09;
      let headRoll = Math.sin(t * 0.72) * 0.045 - smoothLookX * 0.06;
      let torsoSlump = 0;
      let bodyHopY = 0;

      if (feedAnim || petBounceStart > 0) {
        bearMood = null;
        nextMoodAt = now + 6500;
      } else if (!bearMood && bearModel && now > nextMoodAt) {
        const moods = [
          { kind: 'yawn', dur: 2600 },
          { kind: 'nap', dur: 4400 },
          { kind: 'roar', dur: 1900 },
          { kind: 'sniff', dur: 2100 },
        ];
        const pick = moods[Math.floor(Math.random() * moods.length)];
        bearMood = { kind: pick.kind, start: now, dur: pick.dur };
      }

      if (bearMood) {
        const me = now - bearMood.start;
        if (me >= bearMood.dur) {
          bearMood = null;
          nextMoodAt = now + 5500 + Math.random() * 4500;
        } else {
          const p = me / bearMood.dur;
          const env = Math.sin(p * Math.PI);
          if (bearMood.kind === 'yawn') {
            headPitch -= env * 0.24;
            torsoSlump -= env * 0.18;
            if (p > 0.72) headRoll += Math.sin((p - 0.72) * 35) * 0.08;
          } else if (bearMood.kind === 'nap') {
            torsoSlump = env * 0.75;
            headPitch += env * 0.34;
            headRoll += env * 0.12;
          } else if (bearMood.kind === 'roar') {
            headPitch -= env * 0.26;
            torsoSlump -= env * 0.22;
            headRoll += Math.sin(p * Math.PI * 10) * 0.09 * env;
            headYaw += Math.sin(p * Math.PI * 8) * 0.11 * env;
          } else if (bearMood.kind === 'sniff') {
            headPitch += env * 0.2;
            headYaw += Math.sin(p * Math.PI * 6) * 0.18 * env;
          }
        }
      }

      if (petBounceStart > 0) {
        const pe = (now - petBounceStart) * 0.001;
        if (pe < 0.75) {
          const p = pe / 0.75;
          headRoll += Math.sin(p * Math.PI * 4) * 0.16;
          headYaw += Math.sin(p * Math.PI * 4) * 0.14;
        } else {
          petBounceStart = -1;
        }
      }

      if (feedAnim) {
        const elapsed = (now - feedAnim.start) * 0.001;
        if (elapsed < 0.62) {
          const p = elapsed / 0.62;
          const ease = 1 - Math.pow(1 - p, 2);
          feedAnim.mesh.position.lerpVectors(feedAnim.startPos, feedAnim.endPos, ease);
          feedAnim.mesh.position.y += Math.sin(p * Math.PI) * 0.65;
          feedAnim.mesh.rotation.y = p * 5.2;
          feedAnim.mesh.rotation.x = p * 0.5;
          headPitch -= 0.14 * p;
        } else if (elapsed < 1.28) {
          const chompP = (elapsed - 0.62) / 0.66;
          if (!feedAnim.chomped) {
            feedAnim.chomped = true;
            spawnCrumbs(feedAnim.endPos);
            playCaveSfx('chomp');
          }
          const bite = Math.max(0, 1 - chompP);
          feedAnim.mesh.position.copy(feedAnim.endPos);
          feedAnim.mesh.scale.setScalar(bite * (0.85 + 0.15 * Math.sin(chompP * 24)));
          headPitch = Math.sin(chompP * Math.PI * 6) * 0.22;
        } else if (elapsed < 1.85) {
          if (feedAnim.mesh.parent) scene.remove(feedAnim.mesh);
          const hopP = (elapsed - 1.28) / 0.57;
          bodyHopY = Math.abs(Math.sin(hopP * Math.PI * 2)) * 0.07;
          headRoll += Math.sin(hopP * Math.PI * 4) * 0.1;
        } else {
          if (feedAnim.mesh.parent) scene.remove(feedAnim.mesh);
          feedAnim = null;
        }
      }

      for (let i = crumbs.length - 1; i >= 0; i--) {
        const c = crumbs[i];
        c.life += dt;
        if (c.life >= c.maxLife) {
          scene.remove(c.mesh);
          crumbs.splice(i, 1);
          continue;
        }
        c.vy -= 4.8 * dt;
        c.mesh.position.x += c.vx * dt;
        c.mesh.position.y += c.vy * dt;
        c.mesh.position.z += c.vz * dt;
        c.mesh.scale.setScalar(1 - c.life / c.maxLife);
      }

      bearShaderUniforms.uBreath.value = breath;
      bearShaderUniforms.uHeadYaw.value = headYaw;
      bearShaderUniforms.uHeadPitch.value = headPitch;
      bearShaderUniforms.uHeadRoll.value = headRoll;
      bearShaderUniforms.uTorsoSlump.value = torsoSlump;

      if (bearModel) {
        bearModel.position.y = bearBaseY + bodyHopY;
        bearModel.rotation.set(0, 0.1, 0);
        bearModel.scale.setScalar(bearBaseScale);
      }
      controls.update();
      const renderStart = performance.now();
      renderer.render(scene, camera);
      const renderMs = performance.now() - renderStart;
      if (!disposed) {
        if (isSoftwareGL || renderMs > 40) {
          const delay = isSoftwareGL ? Math.max(120, Math.min(300, Math.round(renderMs * 1.5))) : Math.min(250, Math.round(renderMs * 1.5));
          throttleTimer = setTimeout(() => {
            if (!disposed) rafId = requestAnimationFrame(tick);
          }, delay);
        } else {
          rafId = requestAnimationFrame(tick);
        }
      }
    }
    rafId = requestAnimationFrame(tick);

    activeInstances.set(container, {
      feed: triggerFeed,
      mood: triggerMood,
      dispose() {
        disposed = true;
        clearTimeout(throttleTimer);
        cancelAnimationFrame(rafId);
        if (ro) ro.disconnect();
        renderer.domElement.removeEventListener('pointermove', onPointerMove);
        renderer.domElement.removeEventListener('pointerdown', onPointerDown);
        renderer.domElement.removeEventListener('pointerup', onPointerUp);
        controls.dispose();
        dracoLoader.dispose();
        wGeo.dispose();
        wMat.dispose();
        renderer.dispose();
        renderer.domElement.remove();
        if (loadingBadge.parentNode) loadingBadge.remove();
        if (sfxBtn.parentNode) sfxBtn.remove();
      },
    });
    return true;
  }

  function feedCave3D(container, foodType) {
    const inst = activeInstances.get(container);
    return !!(inst && inst.feed && inst.feed(foodType));
  }

  function moodCave3D(container, moodName) {
    const inst = activeInstances.get(container);
    return !!(inst && inst.mood && inst.mood(moodName));
  }

  function unmountCave3D(container) {
    const inst = activeInstances.get(container);
    if (inst && inst.dispose) {
      inst.dispose();
      activeInstances.delete(container);
      return true;
    }
    return false;
  }

  window.Cave3D = { mount: mountCave3D, feed: feedCave3D, mood: moodCave3D, unmount: unmountCave3D, manifest: GLB_MANIFEST };
})();
