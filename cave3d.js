/* ════════════════════════════════════════════════════════════
   Feed The Bear — Interactive 3D Cave Engine (Three.js + GLB)
   ════════════════════════════════════════════════════════════
   Renders a real-time 3D cave room with flickering hearth light,
   orbit controls, a 3D Grizzly Bear (Meshy .glb when present,
   procedural 3D fallback otherwise), and 3D-placed Cave Shop
   decor & furniture items. Falls back cleanly to the 2D still
   if WebGL is unavailable, with zero console/page errors.
   ════════════════════════════════════════════════════════════ */
(function () {
  const THREE_CDN = 'https://esm.sh/three@0.170.0';
  // Register Meshy .glb files here as they are added to /assets/3d/
  // so missing models never trigger 404 network errors.
  const GLB_MANIFEST = {
    // bear: '/assets/3d/bear.glb',
    // cave: '/assets/3d/cave.glb',
  };

  const THEME_PALETTES = {
    cozy:      { bg: 0x1a1008, fog: 0x1a1008, stone: 0x3b2d23, floor: 0x2a1d14, glow: 0xff8a30, ambient: 0xffe0b8 },
    forest:    { bg: 0x0b1a10, fog: 0x0b1a10, stone: 0x263829, floor: 0x1e2c1b, glow: 0x8fd07a, ambient: 0xd4f0c0 },
    christmas: { bg: 0x0d171c, fog: 0x0d171c, stone: 0x2c3842, floor: 0x2a1c14, glow: 0xff9b42, ambient: 0xffe4c4 },
    winter:    { bg: 0x0e1822, fog: 0x0e1822, stone: 0x344656, floor: 0x263442, glow: 0x88ccff, ambient: 0xd8eeff },
    royal:     { bg: 0x1f1506, fog: 0x1f1506, stone: 0x423018, floor: 0x33200e, glow: 0xffcf60, ambient: 0xfff0c0 },
    ember:     { bg: 0x1f0c06, fog: 0x1f0c06, stone: 0x3a1c12, floor: 0x26100a, glow: 0xff5a1f, ambient: 0xffb890 },
    cosmic:    { bg: 0x080b20, fog: 0x080b20, stone: 0x1e204a, floor: 0x141534, glow: 0x8f9eff, ambient: 0xcfd8ff },
  };

  let _threeMod = null;
  let _orbitMod = null;
  let _gltfMod = null;
  let _loadingPromise = null;

  async function ensureThree () {
    if (_threeMod) return true;
    if (_loadingPromise) return _loadingPromise;
    _loadingPromise = (async () => {
      try {
        const [three, orbit, gltf] = await Promise.all([
          import(`${THREE_CDN}`),
          import(`${THREE_CDN}/examples/jsm/controls/OrbitControls.js`),
          import(`${THREE_CDN}/examples/jsm/loaders/GLTFLoader.js`),
        ]);
        _threeMod = three;
        _orbitMod = orbit;
        _gltfMod = gltf;
        return true;
      } catch (err) {
        console.warn('[Cave3D] Three.js load failed:', err?.message || err);
        _loadingPromise = null;
        return false;
      }
    })();
    return _loadingPromise;
  }

  function hasWebGL () {
    try {
      const c = document.createElement('canvas');
      return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
    } catch (_) { return false; }
  }

  // Procedural 3D Grizzly Bear fallback (replaced seamlessly when assets/3d/bear.glb exists)
  function buildProceduralBear (THREE) {
    const g = new THREE.Group();
    const furMat = new THREE.MeshStandardMaterial({ color: 0x5a3822, roughness: 0.88, metalness: 0.04 });
    const snoutMat = new THREE.MeshStandardMaterial({ color: 0x8b6242, roughness: 0.8 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x1a110b, roughness: 0.4 });

    const torso = new THREE.Mesh(new THREE.SphereGeometry(0.62, 24, 18), furMat);
    torso.scale.set(1.0, 1.15, 0.9);
    torso.position.set(0, 0.72, 0);
    torso.castShadow = true;
    g.add(torso);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.38, 22, 16), furMat);
    head.position.set(0, 1.52, 0.14);
    head.castShadow = true;
    g.add(head);

    const snout = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 12), snoutMat);
    snout.scale.set(1, 0.85, 1.2);
    snout.position.set(0, 1.44, 0.46);
    g.add(snout);

    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10), darkMat);
    nose.position.set(0, 1.48, 0.62);
    g.add(nose);

    [-0.24, 0.24].forEach(x => {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), furMat);
      ear.position.set(x, 1.82, 0.06);
      g.add(ear);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), darkMat);
      eye.position.set(x * 0.55, 1.58, 0.45);
      g.add(eye);
    });

    [[-0.36, 0.22, 0.45], [0.36, 0.22, 0.45], [-0.42, 0.85, 0.35], [0.42, 0.85, 0.35]].forEach(([x, y, z]) => {
      const limb = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.32, 8, 12), furMat);
      limb.position.set(x, y, z);
      limb.rotation.x = Math.PI / 2.6;
      limb.castShadow = true;
      g.add(limb);
    });
    return g;
  }

  function buildProceduralCave (THREE, pal) {
    const g = new THREE.Group();
    const floorMat = new THREE.MeshStandardMaterial({ color: pal.floor, roughness: 0.92, metalness: 0.05 });
    const floor = new THREE.Mesh(new THREE.CircleGeometry(6.5, 36), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    g.add(floor);

    // Stone cavern arch & rocks
    const stoneMat = new THREE.MeshStandardMaterial({ color: pal.stone, roughness: 0.95, metalness: 0.02, flatShading: true });
    for (let i = 0; i < 18; i++) {
      const angle = (i / 17) * Math.PI * 1.45 - Math.PI * 0.22;
      const r = 3.9 + (i % 3) * 0.45;
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.85 + (i % 4) * 0.28, 1), stoneMat);
      rock.position.set(Math.cos(angle) * r, 0.9 + (i % 3) * 0.55, -Math.sin(angle) * r - 0.5);
      rock.scale.set(1.2, 1.7 + (i % 2) * 0.6, 1.1);
      rock.rotation.set(i * 0.4, i * 0.7, 0);
      rock.castShadow = true;
      rock.receiveShadow = true;
      g.add(rock);
    }

    // Hearth / Fireplace logs + glowing embers on right
    const logMat = new THREE.MeshStandardMaterial({ color: 0x3b2110, roughness: 0.95 });
    for (let i = 0; i < 4; i++) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.75, 10), logMat);
      log.position.set(1.65, 0.12 + (i % 2) * 0.08, -0.75);
      log.rotation.set(Math.PI / 2, 0, (i - 1.5) * 0.45);
      log.castShadow = true;
      g.add(log);
    }
    const flameMat = new THREE.MeshBasicMaterial({ color: pal.glow });
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.55, 8), flameMat);
    flame.position.set(1.65, 0.38, -0.75);
    flame.name = 'hearthFlame';
    g.add(flame);
    return g;
  }

  function buildProceduralProp (THREE, id) {
    const g = new THREE.Group();
    if (id === 'plant') {
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.16, 0.34, 14), new THREE.MeshStandardMaterial({ color: 0xb85d38, roughness: 0.85 }));
      pot.position.y = 0.17; pot.castShadow = true; g.add(pot);
      const leafMat = new THREE.MeshStandardMaterial({ color: 0x3b7a38, roughness: 0.7 });
      for (let i = 0; i < 6; i++) {
        const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), leafMat);
        leaf.scale.set(1.2, 0.45, 0.7);
        const a = (i / 6) * Math.PI * 2;
        leaf.position.set(Math.cos(a) * 0.16, 0.42 + (i % 2) * 0.08, Math.sin(a) * 0.16);
        leaf.castShadow = true; g.add(leaf);
      }
      g.position.set(-1.55, 0, 0.75);
    } else if (id === 'lights') {
      const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffd578 });
      for (let i = 0; i < 11; i++) {
        const t = (i / 10) * 2 - 1;
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), bulbMat);
        bulb.position.set(t * 2.2, 2.55 - (1 - t * t) * 0.35, -1.2);
        g.add(bulb);
      }
    } else if (id === 'couch') {
      const mat = new THREE.MeshStandardMaterial({ color: 0x7c4f2b, roughness: 0.85 });
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.42, 0.72), mat);
      base.position.set(-1.25, 0.21, -1.05); base.castShadow = true; g.add(base);
      const back = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.48, 0.18), mat);
      back.position.set(-1.25, 0.56, -1.32); back.castShadow = true; g.add(back);
    } else if (id === 'campfire') {
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.48, 8), new THREE.MeshBasicMaterial({ color: 0xff7a22 }));
      flame.position.set(1.2, 0.24, 0.9); g.add(flame);
    } else if (id === 'rug' || id === 'jeweledrug') {
      const rug = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.35, 0.02, 24), new THREE.MeshStandardMaterial({ color: id === 'jeweledrug' ? 0x7a2038 : 0x6b3a24, roughness: 0.95 }));
      rug.position.set(0, 0.015, 0.25); rug.receiveShadow = true; g.add(rug);
    } else if (id === 'lamp') {
      const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.08, 1.25, 10), new THREE.MeshStandardMaterial({ color: 0x4d3420, roughness: 0.7 }));
      stand.position.set(1.85, 0.62, -0.2); g.add(stand);
      const shade = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.26, 12, 1, true), new THREE.MeshBasicMaterial({ color: 0xffe29a, side: THREE.DoubleSide }));
      shade.position.set(1.85, 1.24, -0.2); g.add(shade);
    } else {
      // Generic carved pedestal/accent for other decor/furniture until Meshy .glb is added
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.34), new THREE.MeshStandardMaterial({ color: 0xc9964a, roughness: 0.65 }));
      box.position.set(-0.9 + (id.length % 4) * 0.55, 0.17, 1.05); box.castShadow = true; g.add(box);
    }
    return g;
  }

  const _instances = new WeakMap();

  async function mountCave3D (container, opts = {}) {
    if (!container || !hasWebGL()) return false;
    const ok = await ensureThree();
    if (!ok || !_threeMod) return false;
    const THREE = _threeMod;
    const { OrbitControls } = _orbitMod;
    const { GLTFLoader } = _gltfMod;

    // Dispose previous instance on same container
    const prev = _instances.get(container);
    if (prev && prev.dispose) prev.dispose();

    const w = Math.max(container.clientWidth || 480, 260);
    const h = Math.max(container.clientHeight || 320, 200);
    const theme = opts.theme || 'cozy';
    const pal = THEME_PALETTES[theme] || THEME_PALETTES.cozy;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.domElement.className = 'cave3d-canvas';

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(pal.bg);
    scene.fog = new THREE.FogExp2(pal.fog, 0.085);

    const camera = new THREE.PerspectiveCamera(44, w / h, 0.1, 40);
    camera.position.set(0.35, 1.95, 4.35);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.minDistance = 2.4;
    controls.maxDistance = 6.2;
    controls.minPolarAngle = Math.PI * 0.22;
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.minAzimuthAngle = -Math.PI * 0.35;
    controls.maxAzimuthAngle = Math.PI * 0.35;
    controls.target.set(0, 0.95, 0);

    // Warm cave lighting + crackling firelight
    scene.add(new THREE.HemisphereLight(pal.ambient, 0x1a1008, 0.65));
    const keyLight = new THREE.DirectionalLight(0xfff0d4, 1.15);
    keyLight.position.set(-2.5, 4.5, 3.2);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    scene.add(keyLight);

    const fireLight = new THREE.PointLight(pal.glow, 3.4, 9, 1.6);
    fireLight.position.set(1.65, 0.85, -0.65);
    fireLight.castShadow = true;
    scene.add(fireLight);

    const loader = new GLTFLoader();
    let caveGroup = buildProceduralCave(THREE, pal);
    scene.add(caveGroup);

    let bearGroup = buildProceduralBear(THREE);
    scene.add(bearGroup);

    if (GLB_MANIFEST.cave) {
      loader.load(GLB_MANIFEST.cave, gltf => {
        scene.remove(caveGroup);
        caveGroup = gltf.scene;
        caveGroup.traverse(n => { if (n.isMesh) { n.castShadow = true; n.receiveShadow = true; } });
        scene.add(caveGroup);
      }, undefined, () => {});
    }

    if (GLB_MANIFEST.bear) {
      loader.load(GLB_MANIFEST.bear, gltf => {
        scene.remove(bearGroup);
        bearGroup = gltf.scene;
        bearGroup.traverse(n => { if (n.isMesh) { n.castShadow = true; n.receiveShadow = true; } });
        scene.add(bearGroup);
      }, undefined, () => {});
    }

    const props = [...new Set([...(opts.decor || []), ...(opts.furniture || [])])];
    props.forEach(id => {
      if (GLB_MANIFEST[id]) {
        loader.load(GLB_MANIFEST[id], gltf => {
          const obj = gltf.scene;
          obj.traverse(n => { if (n.isMesh) { n.castShadow = true; n.receiveShadow = true; } });
          scene.add(obj);
        }, undefined, () => {});
      } else {
        scene.add(buildProceduralProp(THREE, id));
      }
    });

    container.querySelectorAll('.cave3d-canvas').forEach(el => el.remove());
    container.appendChild(renderer.domElement);

    let rafId = 0;
    let disposed = false;
    const t0 = performance.now();

    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
      if (disposed) return;
      const nw = container.clientWidth;
      const nh = container.clientHeight;
      if (nw > 0 && nh > 0) {
        camera.aspect = nw / nh;
        camera.updateProjectionMatrix();
        renderer.setSize(nw, nh);
      }
    }) : null;
    if (ro) ro.observe(container);

    function tick (now) {
      if (disposed) return;
      rafId = requestAnimationFrame(tick);
      const t = (now - t0) * 0.001;
      fireLight.intensity = 3.1 + Math.sin(t * 7.3) * 0.45 + Math.cos(t * 11.7) * 0.25;
      const flame = caveGroup.getObjectByName('hearthFlame');
      if (flame) flame.scale.set(1 + Math.sin(t * 9) * 0.08, 1 + Math.cos(t * 12) * 0.14, 1);
      if (bearGroup) bearGroup.position.y = Math.sin(t * 1.6) * 0.015;
      controls.update();
      renderer.render(scene, camera);
    }
    rafId = requestAnimationFrame(tick);

    _instances.set(container, {
      dispose () {
        disposed = true;
        cancelAnimationFrame(rafId);
        if (ro) ro.disconnect();
        controls.dispose();
        renderer.dispose();
        renderer.domElement.remove();
      },
    });
    return true;
  }

  window.Cave3D = { mount: mountCave3D, manifest: GLB_MANIFEST };
})();
