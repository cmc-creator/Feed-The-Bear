/**
 * Feed The Bear — 3D Cave Engine (Three.js + Meshy .glb loader)
 * Renders an interactive 3D cave with Meshy PBR .glb models, RoomEnvironment
 * lighting, shadows, and flickering hearth firelight.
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

  const THEME_PALETTES = {
    cozy:      { bg: 0x16100a, fog: 0x16100a, stone: 0x4b453e, floor: 0x2d241b, glow: 0xff8c32, ambient: 0xffe4c4 },
    forest:    { bg: 0x0b1610, fog: 0x0b1610, stone: 0x354037, floor: 0x1e2c1c, glow: 0x9cff68, ambient: 0xd5f2d0 },
    christmas: { bg: 0x0e171c, fog: 0x0e171c, stone: 0x3e4950, floor: 0x2a2016, glow: 0xff9b42, ambient: 0xffe8cc },
    winter:    { bg: 0x0e1824, fog: 0x0e1824, stone: 0x45505e, floor: 0x283545, glow: 0x8ad0ff, ambient: 0xd9ebff },
    royal:     { bg: 0x1c1208, fog: 0x1c1208, stone: 0x4d412c, floor: 0x332210, glow: 0xffcf60, ambient: 0xfff0c4 },
    ember:     { bg: 0x1e0d08, fog: 0x1e0d08, stone: 0x463128, floor: 0x27120c, glow: 0xff5a22, ambient: 0xffc69a },
    cosmic:    { bg: 0x090c1c, fog: 0x090c1c, stone: 0x2b3048, floor: 0x151828, glow: 0x90a8ff, ambient: 0xd0d8ff },
  };

  let threeMod = null;
  let orbitMod = null;
  let gltfMod = null;
  let dracoMod = null;
  let envMod = null;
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
        const [T, O, G, D, E] = await Promise.all([
          import(`${THREE_CDN}`),
          import(`${THREE_CDN}/examples/jsm/controls/OrbitControls.js`),
          import(`${THREE_CDN}/examples/jsm/loaders/GLTFLoader.js`),
          import(`${THREE_CDN}/examples/jsm/loaders/DRACOLoader.js`),
          import(`${THREE_CDN}/examples/jsm/environments/RoomEnvironment.js`),
        ]);
        threeMod = T;
        orbitMod = O;
        gltfMod = G;
        dracoMod = D;
        envMod = E;
        return true;
      } catch (err) {
        console.warn('[Cave3D] Three.js load failed:', err && err.message ? err.message : err);
        loadingPromise = null;
        return false;
      }
    })();
    return loadingPromise;
  }

  // Procedural high-detail canvas textures for untextured Meshy preview meshes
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
      ctx.fillStyle = '#4a433b';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 4500; i++) {
        const x = Math.random() * s;
        const y = Math.random() * s;
        const r = 1 + Math.random() * 5;
        const v = 45 + Math.floor(Math.random() * 55);
        const moss = Math.random() < 0.14;
        ctx.fillStyle = moss
          ? `rgba(${34 + (v % 22)}, ${58 + (v % 28)}, ${28 + (v % 18)}, 0.45)`
          : `rgba(${v + 8}, ${v + 3}, ${v - 4}, 0.35)`;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }, 3);
    return new THREE.MeshStandardMaterial({
      map: tex,
      color: new THREE.Color(pal.stone).lerp(new THREE.Color(0xffffff), 0.35),
      roughness: 0.92,
      metalness: 0.04,
    });
  }

  function makeCampfireMaterial(THREE) {
    const tex = makeCanvasTexture(THREE, 256, (ctx, s) => {
      ctx.fillStyle = '#3b2618';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 1600; i++) {
        const x = Math.random() * s;
        const y = Math.random() * s;
        const ember = Math.random() < 0.18;
        ctx.fillStyle = ember ? 'rgba(255,95,20,0.65)' : 'rgba(28,18,12,0.5)';
        ctx.fillRect(x, y, 2 + Math.random() * 6, 2 + Math.random() * 4);
      }
    }, 2);
    return new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.88,
      metalness: 0.05,
      emissive: new THREE.Color(0xff4a10),
      emissiveIntensity: 0.22,
    });
  }

  function makeFernMaterial(THREE) {
    const tex = makeCanvasTexture(THREE, 256, (ctx, s) => {
      ctx.fillStyle = '#2e5c27';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 1800; i++) {
        const x = Math.random() * s;
        const y = Math.random() * s;
        const g = 75 + Math.floor(Math.random() * 65);
        ctx.fillStyle = `rgba(${Math.floor(g * 0.45)}, ${g}, ${Math.floor(g * 0.38)}, 0.45)`;
        ctx.fillRect(x, y, 2 + Math.random() * 5, 2 + Math.random() * 5);
      }
    }, 2);
    return new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.7,
      metalness: 0.02,
    });
  }

  // Auto-scale and ground any GLB root cleanly onto y = 0 at targetPos
  function fitModel(THREE, root, targetHeight, pos) {
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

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

  function buildPropFallback(THREE, id) {
    const g = new THREE.Group();
    if (id === 'lights') {
      const bulbMat = new THREE.MeshStandardMaterial({
        color: 0xffdf99,
        emissive: new THREE.Color(0xffc864),
        emissiveIntensity: 1.6,
        roughness: 0.25,
      });
      for (let i = 0; i < 11; i++) {
        const t = (i / 10) * 2 - 1;
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 10), bulbMat);
        bulb.position.set(t * 2.1, 2.5 - 0.32 * (1 - t * t), -1.1);
        g.add(bulb);
      }
    } else if (id === 'couch') {
      const mat = new THREE.MeshStandardMaterial({ color: 0x6b4128, roughness: 0.85 });
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.42, 0.72), mat);
      base.position.set(-1.35, 0.21, -0.85);
      base.castShadow = true;
      base.receiveShadow = true;
      g.add(base);
      const back = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.48, 0.18), mat);
      back.position.set(-1.35, 0.56, -1.12);
      back.castShadow = true;
      g.add(back);
    } else if (id === 'rug' || id === 'jeweledrug') {
      const mat = new THREE.MeshStandardMaterial({
        color: id === 'jeweledrug' ? 0x6e2438 : 0x5c361e,
        roughness: 0.95,
      });
      const rug = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 0.025, 32), mat);
      rug.position.set(0, 0.015, 0.25);
      rug.receiveShadow = true;
      g.add(rug);
    } else if (id === 'lamp') {
      const stand = new THREE.Mesh(
        new THREE.CylinderGeometry(0.03, 0.08, 1.25, 12),
        new THREE.MeshStandardMaterial({ color: 0x4a3520, roughness: 0.65 })
      );
      stand.position.set(1.75, 0.62, -0.15);
      g.add(stand);
      const shade = new THREE.Mesh(
        new THREE.ConeGeometry(0.24, 0.26, 16, 1, true),
        new THREE.MeshStandardMaterial({
          color: 0xffdf99,
          emissive: new THREE.Color(0xffb850),
          emissiveIntensity: 0.85,
          side: THREE.DoubleSide,
        })
      );
      shade.position.set(1.75, 1.24, -0.15);
      g.add(shade);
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
    const { RoomEnvironment } = envMod;

    const prev = activeInstances.get(container);
    if (prev && prev.dispose) prev.dispose();

    const width = Math.max(container.clientWidth || 480, 260);
    const height = Math.max(container.clientHeight || 320, 200);
    const theme = opts.theme || 'cozy';
    const pal = THEME_PALETTES[theme] || THEME_PALETTES.cozy;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.domElement.className = 'cave3d-canvas';

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(pal.bg);
    scene.fog = new THREE.FogExp2(pal.fog, 0.065);

    // Subtle PBR environment reflections so fur, eyes, claws, and stone pop
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.52;

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 50);
    camera.position.set(0.25, 1.75, 4.35);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.minDistance = 2.2;
    controls.maxDistance = 6.5;
    controls.minPolarAngle = Math.PI * 0.2;
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.minAzimuthAngle = -Math.PI * 0.35;
    controls.maxAzimuthAngle = Math.PI * 0.35;
    controls.target.set(0, 0.92, 0);

    // Rich 3-point + campfire lighting
    const hemi = new THREE.HemisphereLight(pal.ambient, 0x1a120a, 0.75);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 1.35);
    keyLight.position.set(-2.2, 4.8, 3.6);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x9ec4ff, 0.55);
    rimLight.position.set(2.5, 3.2, -2.5);
    scene.add(rimLight);

    const fireLight = new THREE.PointLight(pal.glow, 4.2, 10, 1.5);
    fireLight.position.set(1.45, 0.65, 0.55);
    fireLight.castShadow = true;
    scene.add(fireLight);

    // Ground plane so shadows always land cleanly even while cave.glb loads
    const floorMesh = new THREE.Mesh(
      new THREE.CircleGeometry(7, 48),
      new THREE.MeshStandardMaterial({ color: pal.floor, roughness: 0.94, metalness: 0.03 })
    );
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);

    // Loading pill overlay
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

    let bearModel = null;
    let bearBaseY = 0;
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

    // 1. Load Meshy Cave
    if (GLB_MANIFEST.cave) {
      const stoneMat = makeStoneMaterial(THREE, pal);
      loadGLB(GLB_MANIFEST.cave, (root) => {
        root.traverse((obj) => {
          if (obj.isMesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
            if (!obj.material || !obj.material.map) {
              obj.material = stoneMat;
            }
          }
        });
        fitModel(THREE, root, 3.8, { x: 0, y: -0.05, z: -0.45 });
        scene.add(root);
      });
    }

    // 2. Load Meshy Grizzly Bear (full PBR textures)
    if (GLB_MANIFEST.bear) {
      loadGLB(GLB_MANIFEST.bear, (root) => {
        root.traverse((obj) => {
          if (obj.isMesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
          }
        });
        fitModel(THREE, root, 1.72, { x: -0.1, y: 0, z: 0.1, rotY: 0.12 });
        bearModel = root;
        bearBaseY = root.position.y;
        scene.add(root);
      });
    }

    // 3. Always show Meshy Campfire (or requested props) + equipped decor/furniture
    const equipped = [...new Set(['campfire', ...(opts.decor || []), ...(opts.furniture || [])])];
    equipped.forEach((id) => {
      if (id === 'campfire' && GLB_MANIFEST.campfire) {
        const campMat = makeCampfireMaterial(THREE);
        loadGLB(GLB_MANIFEST.campfire, (root) => {
          root.traverse((obj) => {
            if (obj.isMesh) {
              obj.castShadow = true;
              obj.receiveShadow = true;
              if (!obj.material || !obj.material.map) obj.material = campMat;
            }
          });
          fitModel(THREE, root, 0.62, { x: 1.45, y: 0, z: 0.55 });
          scene.add(root);
        });
      } else if (id === 'plant' && GLB_MANIFEST.plant) {
        const fernMat = makeFernMaterial(THREE);
        loadGLB(GLB_MANIFEST.plant, (root) => {
          root.traverse((obj) => {
            if (obj.isMesh) {
              obj.castShadow = true;
              obj.receiveShadow = true;
              if (!obj.material || !obj.material.map) obj.material = fernMat;
            }
          });
          fitModel(THREE, root, 0.85, { x: -1.45, y: 0, z: 0.65 });
          scene.add(root);
        });
      } else if (GLB_MANIFEST[id]) {
        loadGLB(GLB_MANIFEST[id], (root) => {
          root.traverse((obj) => {
            if (obj.isMesh) {
              obj.castShadow = true;
              obj.receiveShadow = true;
            }
          });
          fitModel(THREE, root, 0.9, { x: 0.8, y: 0, z: 0.9 });
          scene.add(root);
        });
      } else {
        scene.add(buildPropFallback(THREE, id));
      }
    });

    if (pendingLoads === 0 && loadingBadge.parentNode) loadingBadge.remove();

    let rafId = 0;
    let disposed = false;
    const startTime = performance.now();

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
      rafId = requestAnimationFrame(tick);
      const t = (now - startTime) * 0.001;
      fireLight.intensity = 3.8 + Math.sin(t * 7.3) * 0.55 + Math.cos(t * 11.7) * 0.3;
      if (bearModel) {
        bearModel.position.y = bearBaseY + Math.sin(t * 1.5) * 0.012;
      }
      controls.update();
      renderer.render(scene, camera);
    }
    rafId = requestAnimationFrame(tick);

    activeInstances.set(container, {
      dispose() {
        disposed = true;
        cancelAnimationFrame(rafId);
        if (ro) ro.disconnect();
        controls.dispose();
        dracoLoader.dispose();
        envTex.dispose();
        pmrem.dispose();
        renderer.dispose();
        renderer.domElement.remove();
        if (loadingBadge.parentNode) loadingBadge.remove();
      },
    });
    return true;
  }

  window.Cave3D = { mount: mountCave3D, manifest: GLB_MANIFEST };
})();
