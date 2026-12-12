import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

export function initGame() {

      const reloadGameBtn = document.getElementById("reloadGameBtn");
      if (reloadGameBtn) reloadGameBtn.addEventListener("click", () => window.location.reload());


      // =========================================================================
      // 1. Software-WebGL Probe, Low-End Mobile Defaults & Renderer Config
      // =========================================================================
      const isTouchDevice =
        'ontouchstart' in window ||
        navigator.maxTouchPoints > 0 ||
        Boolean(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
      const isMobileOrLowRam =
        isTouchDevice ||
        (typeof navigator.deviceMemory === 'number' && navigator.deviceMemory <= 3);

      const isSoftwareGl = (() => {
        try {
          const probe = document.createElement('canvas');
          const gl = probe.getContext('webgl2') || probe.getContext('webgl');
          if (!gl) return true;
          const ext = gl.getExtension('WEBGL_debug_renderer_info');
          const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
          const gpu = String(gl.getParameter(param) || '');
          gl.getExtension('WEBGL_lose_context')?.loseContext();
          return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
        } catch {
          return true;
        }
      })();

      const viewportEl = document.getElementById('viewport');
      const fallbackEl = document.getElementById('fallbackOverlay');

      let renderer;
      try {
        renderer = new THREE.WebGLRenderer({
          antialias: !isSoftwareGl && !isMobileOrLowRam,
          powerPreference: 'high-performance',
        });
      } catch {
        fallbackEl.style.display = 'flex';
        throw new Error('WebGL initialization failed');
      }

      const getViewportSize = () => ({
        w: Math.max(1, (viewportEl && viewportEl.clientWidth) || window.innerWidth || 1280),
        h: Math.max(1, (viewportEl && viewportEl.clientHeight) || window.innerHeight || 720),
      });

      const DAY_BG = new THREE.Color(0x6db5e8);
      const SPACE_BG = new THREE.Color(0x02040a);
      const DAY_FOG = new THREE.Color(0xbfdcf0);
      const JUNGLE_FOG = new THREE.Color(0x0d2618);
      const DAY_TOP = new THREE.Color(0x1659b5);
      const DAY_MID = new THREE.Color(0x5faee8);
      const DAY_HORIZ = new THREE.Color(0xeed7be);
      const SPACE_TOP = new THREE.Color(0x010207);
      const SPACE_MID = new THREE.Color(0x050918);
      const SPACE_HORIZ = new THREE.Color(0x1d4ed8);

      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.06;
      renderer.setClearColor(DAY_BG, 1);
      // Strictly cap pixel ratio at 1 and disable real-time shadows by default on Low mode
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1));
      const initSize = getViewportSize();
      renderer.setSize(initSize.w, initSize.h);
      renderer.domElement.style.cssText = 'display:block;width:100%;height:100%;';
      renderer.shadowMap.enabled = false;
      renderer.shadowMap.autoUpdate = false;
      renderer.shadowMap.type = THREE.BasicShadowMap;
      viewportEl.appendChild(renderer.domElement);

      renderer.domElement.addEventListener('webglcontextlost', (e) => {
        e.preventDefault();
        fallbackEl.style.display = 'flex';
      });
      renderer.domElement.addEventListener('webglcontextrestored', () => {
        fallbackEl.style.display = 'none';
      });

      const maxAnisotropy = isMobileOrLowRam
        ? Math.min(renderer.capabilities.getMaxAnisotropy(), 2)
        : Math.min(renderer.capabilities.getMaxAnisotropy(), 8);

      // =========================================================================
      // 2. Scene, Sky-to-Space Transition, Stars, Planets, Moon & Space Station
      // =========================================================================
      const scene = new THREE.Scene();

      let graphicsQuality = 'low'; // Low-End Mode by default
      let qualityConfig = {
        fogDensityGround: 0.0048,
        camFarGround: 220,
        hemiGround: 0.96,
        activeTrafficCap: 4,
        trafficRangeSq: 105 * 105,
        buildingCullDist: 135,
        treeCullDist: 115,
        particleMaxActive: 24,
        explosionParticles: 6,
        maxSpawnedVehicles: 3,
        allowPolicePointLight: false,
      };

      const distanceCullItems = [];
      function registerDistanceCull(obj, x, z, radius = 260, y = 0, isTreeChunk = false) {
        distanceCullItems.push({ obj, x, y, z, radius, isTreeChunk });
      }
      let lastCullX = 99999;
      let lastCullY = 99999;
      let lastCullZ = 99999;
      let lastCullQuality = '';
      function updateDistanceCulling(px, py, pz, force = false) {
        const dxM = px - lastCullX;
        const dyM = py - lastCullY;
        const dzM = pz - lastCullZ;
        if (!force && lastCullQuality === graphicsQuality && dxM * dxM + dyM * dyM + dzM * dzM < 144) {
          return;
        }
        lastCullX = px;
        lastCullY = py;
        lastCullZ = pz;
        lastCullQuality = graphicsQuality;

        const baseBuild = qualityConfig.buildingCullDist;
        const baseTree = qualityConfig.treeCullDist;
        const inDeepSpace = py > 270;
        for (let i = 0; i < distanceCullItems.length; i++) {
          const item = distanceCullItems[i];
          if (inDeepSpace && item.y < 120) {
            item.obj.visible = false;
            continue;
          }
          const range = (item.isTreeChunk ? baseTree : baseBuild) + item.radius;
          const dx = item.x - px;
          const dz = item.z - pz;
          const dy = item.y - py;
          item.obj.visible = dx * dx + dz * dz <= range * range && Math.abs(dy) <= 320;
        }
      }

      scene.background = DAY_BG.clone();
      scene.fog = new THREE.FogExp2(0xbfdcf0, qualityConfig.fogDensityGround);

      const camera = new THREE.PerspectiveCamera(
        60,
        initSize.w / initSize.h,
        0.3,
        qualityConfig.camFarGround
      );

      let envTexture = null;
      function setReflectionsEnabled(enabled) {
        if (enabled) {
          if (!envTexture) {
            const pmremGenerator = new THREE.PMREMGenerator(renderer);
            const roomScene = new RoomEnvironment();
            envTexture = pmremGenerator.fromScene(roomScene, 0.04).texture;
            roomScene.dispose();
            pmremGenerator.dispose();
          }
          scene.environment = envTexture;
        } else {
          scene.environment = null;
          if (envTexture) {
            envTexture.dispose();
            envTexture = null;
          }
        }
      }

      // Dynamic Atmospheric-to-Outer-Space Sky Dome (scales with camera.far, always renders first behind world)
      const skyGeo = new THREE.SphereGeometry(1, 24, 14);
      const skyMat = new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthTest: false,
        depthWrite: false,
        fog: false,
        uniforms: {
          topColor: { value: DAY_TOP.clone() },
          midColor: { value: DAY_MID.clone() },
          horizonColor: { value: DAY_HORIZ.clone() },
        },
        vertexShader: `
          varying vec3 vWorldPos;
          void main() {
            vec4 worldPos = modelMatrix * vec4(position, 1.0);
            vWorldPos = worldPos.xyz;
            gl_Position = projectionMatrix * viewMatrix * worldPos;
          }
        `,
        fragmentShader: `
          uniform vec3 topColor;
          uniform vec3 midColor;
          uniform vec3 horizonColor;
          varying vec3 vWorldPos;
          void main() {
            float h = normalize(vWorldPos - cameraPosition).y;
            vec3 col = mix(horizonColor, midColor, smoothstep(-0.08, 0.25, h));
            col = mix(col, topColor, smoothstep(0.25, 0.84, max(h, 0.0)));
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      });
      const skyDome = new THREE.Mesh(skyGeo, skyMat);
      skyDome.frustumCulled = false;
      skyDome.renderOrder = -1000;
      skyDome.scale.setScalar(qualityConfig.camFarGround * 0.75);
      scene.add(skyDome);

      // Warm Golden Key Sun + Cool Sky/Asphalt Hemisphere + Rim Light
      const hemiLight = new THREE.HemisphereLight(0xd4edff, 0x3b4d3e, qualityConfig.hemiGround);
      hemiLight.position.set(0, 80, 0);
      scene.add(hemiLight);

      const sunLight = new THREE.DirectionalLight(0xffe6c2, 2.25);
      sunLight.position.set(80, 92, 65);
      sunLight.castShadow = false;
      sunLight.shadow.mapSize.set(256, 256);
      const shadowBoundLow = 34;
      sunLight.shadow.camera.left = -shadowBoundLow;
      sunLight.shadow.camera.right = shadowBoundLow;
      sunLight.shadow.camera.top = shadowBoundLow;
      sunLight.shadow.camera.bottom = -shadowBoundLow;
      sunLight.shadow.camera.near = 10;
      sunLight.shadow.camera.far = 140;
      sunLight.shadow.bias = -0.0008;
      sunLight.shadow.normalBias = 0.04;
      scene.add(sunLight);
      scene.add(sunLight.target);

      const rimLight = new THREE.DirectionalLight(0x90caf9, 0.55);
      rimLight.position.set(-70, 50, -80);
      scene.add(rimLight);

      // Instanced High-Altitude Cloud Deck (1 draw call for 72 cloud puffs!)
      const cloudMat = new THREE.MeshStandardMaterial({
        color: 0xfff8f0,
        roughness: 0.95,
        fog: false,
        transparent: true,
        opacity: 0.92,
      });
      const cloudGeo = new THREE.SphereGeometry(1, 9, 7);
      const cloudCount = 72;
      const cloudInst = new THREE.InstancedMesh(cloudGeo, cloudMat, cloudCount);
      const _cDummy = new THREE.Object3D();
      for (let i = 0; i < cloudCount; i++) {
        const clusterIdx = Math.floor(i / 3);
        const puffIdx = i % 3;
        const angle = (clusterIdx / 24) * Math.PI * 2 + (clusterIdx % 3) * 0.12;
        const dist = 160 + (clusterIdx % 5) * 86;
        const cx = Math.cos(angle) * dist + (puffIdx - 1) * 11;
        const cy = 112 + (clusterIdx % 4) * 12 + (puffIdx % 2) * 2.5;
        const cz = Math.sin(angle) * dist + (puffIdx - 1) * 3;
        const s = 8.5 + ((clusterIdx + puffIdx) % 4) * 2.8;
        _cDummy.position.set(cx, cy, cz);
        _cDummy.rotation.set(0, angle, 0);
        _cDummy.scale.set(s * 1.55, s * 0.58, s);
        _cDummy.updateMatrix();
        cloudInst.setMatrixAt(i, _cDummy.matrix);
      }
      cloudInst.instanceMatrix.needsUpdate = true;
      cloudInst.computeBoundingSphere();
      scene.add(cloudInst);

      // Deep-Space Starfield (2,600 stars in 1 GPU Points draw call)
      const STAR_COUNT = 2600;
      const starPositions = new Float32Array(STAR_COUNT * 3);
      const starColors = new Float32Array(STAR_COUNT * 3);
      for (let i = 0; i < STAR_COUNT; i++) {
        const u = ((i * 7919) % 10000) / 10000;
        const v = ((i * 6271) % 10000) / 10000;
        const theta = u * Math.PI * 2;
        const phi = Math.acos(2 * v - 1);
        const rad = 980 + (i % 7) * 55;
        starPositions[i * 3] = rad * Math.sin(phi) * Math.cos(theta);
        starPositions[i * 3 + 1] = Math.abs(rad * Math.cos(phi)) + 160;
        starPositions[i * 3 + 2] = rad * Math.sin(phi) * Math.sin(theta);
        const warm = i % 5 === 0 ? 1.0 : 0.85;
        const cool = i % 3 === 0 ? 1.0 : 0.82;
        starColors[i * 3] = warm;
        starColors[i * 3 + 1] = 0.92;
        starColors[i * 3 + 2] = cool;
      }
      const starGeo = new THREE.BufferGeometry();
      starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
      starGeo.setAttribute('color', new THREE.BufferAttribute(starColors, 3));
      const starMat = new THREE.PointsMaterial({
        size: 3.4,
        sizeAttenuation: true,
        vertexColors: true,
        transparent: true,
        opacity: 0.0,
        fog: false,
      });
      const starField = new THREE.Points(starGeo, starMat);
      scene.add(starField);

      // Outer Space Landmarks: Planets + Landable Moon Base + Orbital Space Station
      const spaceGroup = new THREE.Group();
      scene.add(spaceGroup);

      // Landable RINGED TITAN STARPORT in upper Northwest sky (y = 560.2 plateau)
      const TITAN_BASE = {
        id: 'titan',
        name: 'Titan Starport',
        x: -620,
        y: 504,
        z: -260,
        radius: 56,
        landRadius: 120,
        surfaceY: 560.2,
      };
      const titanGroup = new THREE.Group();
      titanGroup.position.set(TITAN_BASE.x, TITAN_BASE.y, TITAN_BASE.z);
      const titanMat = new THREE.MeshStandardMaterial({
        color: 0xe0a96d,
        roughness: 0.72,
        metalness: 0.1,
        fog: false,
      });
      const titanDeckMat = new THREE.MeshStandardMaterial({
        color: 0xc2854c,
        roughness: 0.84,
        fog: false,
      });
      const titanSphere = new THREE.Mesh(new THREE.SphereGeometry(TITAN_BASE.radius, 28, 22), titanMat);
      titanGroup.add(titanSphere);
      const titanDeck = new THREE.Mesh(
        new THREE.CylinderGeometry(TITAN_BASE.landRadius, TITAN_BASE.radius, 14, 28),
        titanDeckMat
      );
      titanDeck.position.y = TITAN_BASE.radius - 6.8;
      titanGroup.add(titanDeck);
      const planetRing = new THREE.Mesh(
        new THREE.RingGeometry(102, 152, 42),
        new THREE.MeshBasicMaterial({
          color: 0xfde68a,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.65,
          fog: false,
        })
      );
      planetRing.position.set(0, -18, 0);
      planetRing.rotation.set(1.38, 0.22, 0.14);
      titanGroup.add(planetRing);
      spaceGroup.add(titanGroup);

      // Landable RED MARS OUTPOST in upper Southeast sky (y = 540.2 plateau)
      const MARS_BASE = {
        id: 'mars',
        name: 'Mars Outpost',
        x: 640,
        y: 484,
        z: 160,
        radius: 56,
        landRadius: 120,
        surfaceY: 540.2,
      };
      const marsGroup = new THREE.Group();
      marsGroup.position.set(MARS_BASE.x, MARS_BASE.y, MARS_BASE.z);
      const marsMat = new THREE.MeshStandardMaterial({
        color: 0xd95338,
        roughness: 0.86,
        fog: false,
      });
      const marsDeckMat = new THREE.MeshStandardMaterial({
        color: 0x9a3412,
        roughness: 0.88,
        fog: false,
      });
      const marsSphere = new THREE.Mesh(new THREE.SphereGeometry(MARS_BASE.radius, 24, 18), marsMat);
      marsGroup.add(marsSphere);
      const marsDeck = new THREE.Mesh(
        new THREE.CylinderGeometry(MARS_BASE.landRadius, MARS_BASE.radius, 14, 28),
        marsDeckMat
      );
      marsDeck.position.y = MARS_BASE.radius - 6.8;
      marsGroup.add(marsDeck);
      spaceGroup.add(marsGroup);

      // Landable MOON COLONY with expanded plateau, airport, helipad & railway! (y = 526.2 plateau)
      const MOON_BASE = {
        id: 'moon',
        name: 'Lunar Colony',
        x: 250,
        y: 470,
        z: -310,
        radius: 56,
        landRadius: 120,
        surfaceY: 526.2,
      };
      const moonGroup = new THREE.Group();
      moonGroup.position.set(MOON_BASE.x, MOON_BASE.y, MOON_BASE.z);
      const moonMat = new THREE.MeshStandardMaterial({
        color: 0xcbd5e1,
        roughness: 0.92,
        metalness: 0.06,
        fog: false,
      });
      const moonSphere = new THREE.Mesh(new THREE.SphereGeometry(MOON_BASE.radius, 28, 22), moonMat);
      moonSphere.receiveShadow = true;
      moonGroup.add(moonSphere);

      // Lunar Flat Landing Deck on Top Crown (y = 526.2 in world space)
      const moonDeckMat = new THREE.MeshStandardMaterial({
        color: 0x94a3b8,
        roughness: 0.85,
        fog: false,
      });
      const moonDeck = new THREE.Mesh(
        new THREE.CylinderGeometry(MOON_BASE.landRadius, MOON_BASE.radius, 14, 28),
        moonDeckMat
      );
      moonDeck.position.y = MOON_BASE.radius - 6.8;
      moonDeck.receiveShadow = true;
      moonGroup.add(moonDeck);

      // Lunar Rim Craters & Explorer Flag placed cleanly outside runway/helipad apron
      [
        [96, MOON_BASE.radius + 0.12, 54, 7],
        [-94, MOON_BASE.radius + 0.12, -52, 8],
        [40, MOON_BASE.radius + 0.12, -92, 6],
      ].forEach(([cx, cy, cz, cr]) => {
        const rim = new THREE.Mesh(
          new THREE.TorusGeometry(cr, 1.1, 8, 16),
          moonDeckMat
        );
        rim.rotation.x = Math.PI / 2;
        rim.position.set(cx, cy, cz);
        moonGroup.add(rim);
      });
      const flagPole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.14, 0.14, 7.5, 8),
        new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.8, fog: false })
      );
      flagPole.position.set(-66, MOON_BASE.radius + 3.8, 36);
      const flagCloth = new THREE.Mesh(
        new THREE.BoxGeometry(4.2, 2.2, 0.14),
        new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0x7f1d1d, fog: false })
      );
      flagCloth.position.set(-63.8, MOON_BASE.radius + 6.4, 36);
      moonGroup.add(flagPole, flagCloth);
      spaceGroup.add(moonGroup);

      const SPACE_PLANET_BASES = [MOON_BASE, MARS_BASE, TITAN_BASE];

      // Landable ORBITAL SPACE STATION (Docking Deck + Rotating Centrifuge Ring + Solar Wings)
      const SPACE_STATION = { x: -110, y: 420, z: -260, landRadius: 24, surfaceY: 424.2 };
      const stationGroup = new THREE.Group();
      stationGroup.position.set(SPACE_STATION.x, SPACE_STATION.y, SPACE_STATION.z);

      const stationMetalMat = new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        metalness: 0.78,
        roughness: 0.24,
        fog: false,
      });
      const solarMat = new THREE.MeshStandardMaterial({
        color: 0x1d4ed8,
        metalness: 0.65,
        roughness: 0.16,
        fog: false,
      });
      const stationDockDeck = new THREE.Mesh(
        new THREE.CylinderGeometry(SPACE_STATION.landRadius, SPACE_STATION.landRadius - 2, 4.2, 24),
        stationMetalMat
      );
      stationDockDeck.position.y = 2.1;
      stationDockDeck.receiveShadow = true;
      stationGroup.add(stationDockDeck);

      const stationBeaconRing = new THREE.Mesh(
        new THREE.RingGeometry(10, 12, 24),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, fog: false })
      );
      stationBeaconRing.rotation.x = -Math.PI / 2;
      stationBeaconRing.position.y = 4.25;
      stationGroup.add(stationBeaconRing);

      // Rotating Outer Centrifuge Ring + Spokes
      const stationSpinner = new THREE.Group();
      const centrifuge = new THREE.Mesh(
        new THREE.TorusGeometry(32, 3.2, 12, 36),
        stationMetalMat
      );
      centrifuge.rotation.x = Math.PI / 2;
      stationSpinner.add(centrifuge);
      for (let k = 0; k < 4; k++) {
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(64, 1.8, 2.2), stationMetalMat);
        spoke.rotation.y = (k * Math.PI) / 4;
        stationSpinner.add(spoke);
      }
      stationGroup.add(stationSpinner);

      // Huge Dual Solar Array Wings
      [-46, 46].forEach((sx) => {
        const wing = new THREE.Mesh(new THREE.BoxGeometry(28, 0.35, 11), solarMat);
        wing.position.set(sx, 2.0, 0);
        stationGroup.add(wing);
      });
      spaceGroup.add(stationGroup);

      const colliders = [];
      const sharedUnitBox = new THREE.BoxGeometry(1, 1, 1);
      const sharedUnitCyl = new THREE.CylinderGeometry(1, 1, 1, 10);

      // -----------------------------------------------------------------------
      // Upper Space Zone (Y = 440): Floating Platforms, Futuristic Space Roads,
      // Sky Ascent Guidance Rings & Massive Alien Mothership / UFO Space Station
      // -----------------------------------------------------------------------
      const SPACE_ZONE_Y = 440;
      const MOTHERSHIP = {
        x: 0,
        z: -560,
        y: SPACE_ZONE_Y,
        outerR: 92,
        innerR: 56,
        upperY: SPACE_ZONE_Y + 11.5,
        upperR: 34,
      };
      const UPPER_SPACE_PLATFORMS = [
        { id: 'alpha', x: 0, z: -140, w: 144, d: 144, y: SPACE_ZONE_Y },
        { id: 'beta', x: 185, z: -140, w: 112, d: 112, y: SPACE_ZONE_Y },
        { id: 'gamma', x: -185, z: -140, w: 112, d: 112, y: SPACE_ZONE_Y },
        { id: 'north', x: 0, z: -325, w: 116, d: 116, y: SPACE_ZONE_Y },
        { id: 'east-orbital', x: 390, z: -140, w: 120, d: 120, y: SPACE_ZONE_Y },
        { id: 'west-nebula', x: -390, z: -140, w: 120, d: 120, y: SPACE_ZONE_Y },
      ];
      const UPPER_SPACE_ROADS = [
        { x: 0, z: -140, w: 900, d: 16 },     // Mega East-West Space Boulevard
        { x: 0, z: -228, w: 16, d: 306 },     // North-South Central Space Highway
        { x: 0, z: -325, w: 386, d: 16 },     // North Skyway Connector
        { x: -185, z: -232.5, w: 16, d: 185 },// West Skyway Link
        { x: 185, z: -232.5, w: 16, d: 185 }, // East Skyway Link
        { x: 0, z: -425, w: 18, d: 145 },     // Mothership Boarding Space Causeway
      ];

      function makeSpaceRoadTexture() {
        const c = document.createElement('canvas');
        c.width = 512;
        c.height = 512;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#090e1c';
        ctx.fillRect(0, 0, 512, 512);
        // Subtle hexagonal tech decking grid
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
        ctx.lineWidth = 2;
        for (let g = 0; g <= 512; g += 64) {
          ctx.beginPath();
          ctx.moveTo(0, g);
          ctx.lineTo(512, g);
          ctx.stroke();
        }
        // Bright neon cyan outer mag-lev rails
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(14, 0, 12, 512);
        ctx.fillRect(486, 0, 12, 512);
        // Electric sky-blue & gold dashed center energy lane
        for (let y = 16; y < 512; y += 64) {
          ctx.fillStyle = y % 128 === 16 ? '#7dd3fc' : '#facc15';
          ctx.fillRect(249, y, 14, 34);
        }
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.anisotropy = maxAnisotropy;
        return tex;
      }

      const spaceDeckMat = new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        metalness: 0.72,
        roughness: 0.28,
        fog: false,
      });
      const spaceTrimCyanMat = new THREE.MeshStandardMaterial({
        color: 0x7dd3fc,
        emissive: 0x0ea5e9,
        emissiveIntensity: 1.85,
        roughness: 0.2,
        fog: false,
      });
      const spaceThrusterMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        fog: false,
      });
      const spaceRoadBaseTex = makeSpaceRoadTexture();
      const spaceRoadMatNS = new THREE.MeshStandardMaterial({
        map: spaceRoadBaseTex.clone(),
        emissive: 0x075985,
        emissiveIntensity: 0.35,
        metalness: 0.55,
        roughness: 0.32,
        fog: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      spaceRoadMatNS.map.needsUpdate = true;
      spaceRoadMatNS.map.repeat.set(1, 16);

      const spaceRoadMatEW = new THREE.MeshStandardMaterial({
        map: spaceRoadBaseTex.clone(),
        emissive: 0x075985,
        emissiveIntensity: 0.35,
        metalness: 0.55,
        roughness: 0.32,
        fog: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      spaceRoadMatEW.map.needsUpdate = true;
      spaceRoadMatEW.map.repeat.set(1, 22);

      // Composite Multi-Part Floating Orbital Space Platforms
      const platformGroup = new THREE.Group();
      UPPER_SPACE_PLATFORMS.forEach((pf, idx) => {
        const pg = new THREE.Group();
        pg.position.set(pf.x, pf.y, pf.z);

        // 1. Primary deck slab + beveled under-hull
        const slab = new THREE.Mesh(sharedUnitBox, spaceDeckMat);
        slab.scale.set(pf.w, 4.2, pf.d);
        slab.position.y = -2.1;
        slab.receiveShadow = true;
        pg.add(slab);

        const belly = new THREE.Mesh(
          new THREE.CylinderGeometry(pf.w * 0.36, pf.w * 0.16, 12, 8),
          stationMetalMat
        );
        belly.position.y = -10.2;
        pg.add(belly);

        // 2. Glowing Anti-Gravity Thruster Core & Halo Ring
        const thrusterHalo = new THREE.Mesh(
          new THREE.TorusGeometry(pf.w * 0.28, 1.4, 8, 24),
          spaceThrusterMat
        );
        thrusterHalo.rotation.x = Math.PI / 2;
        thrusterHalo.position.y = -15.5;
        pg.add(thrusterHalo);

        // 3. Neon Perimeter Rim Strips
        const rimN = new THREE.Mesh(sharedUnitBox, spaceTrimCyanMat);
        rimN.scale.set(pf.w + 1.2, 0.7, 0.9);
        rimN.position.set(0, 0.25, -pf.d * 0.5);
        const rimS = rimN.clone();
        rimS.position.z = pf.d * 0.5;
        const rimW = new THREE.Mesh(sharedUnitBox, spaceTrimCyanMat);
        rimW.scale.set(0.9, 0.7, pf.d + 1.2);
        rimW.position.set(-pf.w * 0.5, 0.25, 0);
        const rimE = rimW.clone();
        rimE.position.x = pf.w * 0.5;
        pg.add(rimN, rimS, rimW, rimE);

        // 4. Corner Energy Pylons + Futuristic Holo-Arch on Alpha Hub
        const cornerOffX = pf.w * 0.44;
        const cornerOffZ = pf.d * 0.44;
        [
          [-cornerOffX, -cornerOffZ],
          [cornerOffX, -cornerOffZ],
          [-cornerOffX, cornerOffZ],
          [cornerOffX, cornerOffZ],
        ].forEach(([cx, cz]) => {
          const pylon = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.6, 14, 6), stationMetalMat);
          pylon.position.set(cx, 7, cz);
          const orb = new THREE.Mesh(new THREE.OctahedronGeometry(1.9, 0), spaceTrimCyanMat);
          orb.position.set(cx, 15.6, cz);
          pg.add(pylon, orb);
        });

        if (idx === 0) {
          // Futuristic Starport Gateway Arch & Control Spire on Alpha Hub
          const arch = new THREE.Mesh(new THREE.TorusGeometry(26, 1.6, 8, 24, Math.PI), spaceTrimCyanMat);
          arch.position.set(0, 0, -44);
          pg.add(arch);
          const spire = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 4.4, 34, 8), stationMetalMat);
          spire.position.set(-48, 17, 42);
          const spireTop = new THREE.Mesh(new THREE.OctahedronGeometry(3.8, 0), spaceTrimCyanMat);
          spireTop.position.set(-48, 36, 42);
          pg.add(spire, spireTop);
        }

        platformGroup.add(pg);
      });

      // Futuristic Glowing Space Roads connecting the Floating Platforms & Mothership
      UPPER_SPACE_ROADS.forEach((sr) => {
        const isEW = sr.w > sr.d;
        const length = isEW ? sr.w : sr.d;
        const roadDeck = new THREE.Mesh(sharedUnitBox, spaceDeckMat);
        roadDeck.scale.set(sr.w, 1.2, sr.d);
        roadDeck.position.set(sr.x, SPACE_ZONE_Y - 0.6, sr.z);
        platformGroup.add(roadDeck);

        const roadTop = new THREE.Mesh(
          new THREE.PlaneGeometry(isEW ? sr.d : sr.w, length),
          isEW ? spaceRoadMatEW : spaceRoadMatNS
        );
        roadTop.rotation.set(-Math.PI / 2, 0, isEW ? Math.PI / 2 : 0);
        roadTop.position.set(sr.x, SPACE_ZONE_Y + 0.06, sr.z);
        platformGroup.add(roadTop);
      });

      // 4 Sky Ascent Guidance Rings leading straight up to the Upper Space Zone (for Fighter Jet & Rocket)
      const skyRingGeo = new THREE.TorusGeometry(19, 0.75, 8, 28);
      skyRingGeo.rotateX(Math.PI / 2);
      [145, 235, 325, 405].forEach((ry) => {
        const ring = new THREE.Mesh(skyRingGeo, spaceThrusterMat);
        ring.position.set(0, ry, -140);
        platformGroup.add(ring);
      });

      // -----------------------------------------------------------------------
      // Massive Alien Mothership / UFO Space Station (Walkable Interior & Exterior
      // Decks, Plasma Ramps, Glowing Neon Rings & Tractor Beam Core)
      // -----------------------------------------------------------------------
      const alienHullMat = new THREE.MeshStandardMaterial({
        color: 0x1e2538,
        metalness: 0.82,
        roughness: 0.24,
        fog: false,
      });
      const alienDarkMat = new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        metalness: 0.78,
        roughness: 0.34,
        fog: false,
      });
      const alienNeonGreenMat = new THREE.MeshStandardMaterial({
        color: 0x86efac,
        emissive: 0x22c55e,
        emissiveIntensity: 2.1,
        roughness: 0.18,
        fog: false,
      });
      const alienNeonMagentaMat = new THREE.MeshStandardMaterial({
        color: 0xf5d0fe,
        emissive: 0xd946ef,
        emissiveIntensity: 1.9,
        roughness: 0.2,
        fog: false,
      });
      const alienBeamMat = new THREE.MeshBasicMaterial({
        color: 0x4ade80,
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
        depthWrite: false,
        fog: false,
      });

      const mothershipGroup = new THREE.Group();
      mothershipGroup.position.set(MOTHERSHIP.x, MOTHERSHIP.y, MOTHERSHIP.z);

      // 1. Walkable Outer Saucer Promenade + Under-Hull Belly
      const outerSaucer = new THREE.Mesh(
        new THREE.CylinderGeometry(MOTHERSHIP.outerR, MOTHERSHIP.outerR - 6, 3.6, 28),
        alienHullMat
      );
      outerSaucer.position.y = -1.8;
      outerSaucer.receiveShadow = true;
      mothershipGroup.add(outerSaucer);

      const shipBelly = new THREE.Mesh(
        new THREE.CylinderGeometry(52, 16, 22, 20),
        alienDarkMat
      );
      shipBelly.position.y = -14.6;
      mothershipGroup.add(shipBelly);

      // East & West Docking Wings (X = ±100)
      [-100, 100].forEach((wx) => {
        const wingPad = new THREE.Mesh(new THREE.CylinderGeometry(24, 20, 2.8, 16), alienHullMat);
        wingPad.position.set(wx, -1.4, 0);
        const wingRing = new THREE.Mesh(new THREE.TorusGeometry(23.5, 0.7, 6, 24), alienNeonGreenMat);
        wingRing.rotation.x = Math.PI / 2;
        wingRing.position.set(wx, 0.2, 0);
        mothershipGroup.add(wingPad, wingRing);
      });

      // 2. Walkable Interior Hangar Deck Floor & Glowing Energy Grid Ring
      const interiorFloor = new THREE.Mesh(
        new THREE.CylinderGeometry(MOTHERSHIP.innerR, MOTHERSHIP.innerR, 0.22, 24),
        alienDarkMat
      );
      interiorFloor.position.y = 0.04;
      interiorFloor.receiveShadow = true;
      mothershipGroup.add(interiorFloor);

      const interiorFloorRing = new THREE.Mesh(
        new THREE.RingGeometry(18, 20, 28),
        new THREE.MeshBasicMaterial({ color: 0x22c55e, side: THREE.DoubleSide, fog: false })
      );
      interiorFloorRing.rotation.x = -Math.PI / 2;
      interiorFloorRing.position.y = 0.16;
      mothershipGroup.add(interiorFloorRing);

      // Central Glowing Alien Tractor-Beam Core Column
      const coreBase = new THREE.Mesh(new THREE.CylinderGeometry(7.2, 9.2, 3.0, 14), alienHullMat);
      coreBase.position.y = 1.5;
      const coreBeam = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 6.2, 28, 16, 1, true), alienBeamMat);
      coreBeam.position.y = 14.5;
      const coreCrystal = new THREE.Mesh(new THREE.OctahedronGeometry(3.4, 0), alienNeonGreenMat);
      coreCrystal.position.y = 6.2;
      mothershipGroup.add(coreBase, coreBeam, coreCrystal);
      colliders.push({
        minX: MOTHERSHIP.x - 6.8,
        maxX: MOTHERSHIP.x + 6.8,
        minZ: MOTHERSHIP.z - 6.8,
        maxZ: MOTHERSHIP.z + 6.8,
        maxY: MOTHERSHIP.y + 30,
      });

      // 4 Curved Interior Hull Walls with 4 Wide Open Hangar Entry Portals (N/S/E/W)
      [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75].forEach((ang) => {
        const px = Math.cos(ang) * 56;
        const pz = Math.sin(ang) * 56;
        const wallArc = new THREE.Mesh(sharedUnitBox, alienHullMat);
        wallArc.scale.set(28, 11.5, 3.2);
        wallArc.position.set(px, 5.75, pz);
        wallArc.rotation.y = -ang + Math.PI / 2;
        const wallTrim = new THREE.Mesh(sharedUnitBox, alienNeonGreenMat);
        wallTrim.scale.set(28.4, 0.65, 3.5);
        wallTrim.position.set(px, 11.4, pz);
        wallTrim.rotation.y = -ang + Math.PI / 2;
        mothershipGroup.add(wallArc, wallTrim);

        // Diagonal arched roof ribs spanning up over the interior hall
        const rib = new THREE.Mesh(sharedUnitBox, alienHullMat);
        rib.scale.set(3.2, 22, 4.2);
        rib.position.set(Math.cos(ang) * 44, 19.5, Math.sin(ang) * 44);
        rib.rotation.y = -ang;
        rib.rotation.z = 0.58;
        mothershipGroup.add(rib);

        // Pillar collider at each curved sector midpoint (leaves N/S/E/W entryways wide open!)
        colliders.push({
          minX: MOTHERSHIP.x + px - 8.5,
          maxX: MOTHERSHIP.x + px + 8.5,
          minZ: MOTHERSHIP.z + pz - 8.5,
          maxZ: MOTHERSHIP.z + pz + 8.5,
          maxY: MOTHERSHIP.y + 20,
        });
      });

      // 4 Glowing Alien Holo-Consoles inside the Hangar Deck
      [
        [-22, -22],
        [22, -22],
        [-22, 22],
        [22, 22],
      ].forEach(([cx, cz]) => {
        const ped = new THREE.Mesh(sharedUnitBox, alienHullMat);
        ped.scale.set(2.4, 1.4, 1.6);
        ped.position.set(cx, 0.7, cz);
        const holo = new THREE.Mesh(sharedUnitBox, spaceTrimCyanMat);
        holo.scale.set(2.0, 1.1, 0.14);
        holo.position.set(cx, 2.0, cz);
        holo.rotation.y = Math.atan2(-cx, -cz);
        mothershipGroup.add(ped, holo);
      });

      // 3. Two Walkable Interior Plasma Ramps (X = ±36, Z = +18..-18 local) -> Upper Command Deck
      const rampLen = Math.hypot(36, 11.5);
      const rampAng = Math.atan2(11.5, 36);
      [-36, 36].forEach((rx) => {
        const rampDeck = new THREE.Mesh(sharedUnitBox, alienHullMat);
        rampDeck.scale.set(11.5, 0.75, rampLen);
        rampDeck.position.set(rx, 5.75, 0);
        rampDeck.rotation.x = rampAng;
        const rampGlow = new THREE.Mesh(sharedUnitBox, alienNeonGreenMat);
        rampGlow.scale.set(12.0, 0.25, rampLen);
        rampGlow.position.set(rx, 5.95, 0);
        rampGlow.rotation.x = rampAng;
        mothershipGroup.add(rampDeck, rampGlow);
      });

      // 4. Walkable Upper Observation & Command Deck (Y = +11.5, radius = 34)
      const upperDeck = new THREE.Mesh(
        new THREE.CylinderGeometry(MOTHERSHIP.upperR, MOTHERSHIP.upperR + 2, 1.4, 24),
        alienHullMat
      );
      upperDeck.position.y = 10.8;
      upperDeck.receiveShadow = true;
      const upperDeckRim = new THREE.Mesh(
        new THREE.TorusGeometry(MOTHERSHIP.upperR, 0.75, 8, 32),
        spaceTrimCyanMat
      );
      upperDeckRim.rotation.x = Math.PI / 2;
      upperDeckRim.position.y = 11.6;
      mothershipGroup.add(upperDeck, upperDeckRim);

      // 5. High UFO Crown Canopy & 3 Glowing Rotating Neon Rings
      const ufoCrownDome = new THREE.Mesh(
        new THREE.SphereGeometry(28, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.45),
        alienDarkMat
      );
      ufoCrownDome.position.y = 22.0;
      ufoCrownDome.scale.set(1.25, 0.55, 1.25);
      const ufoSpire = new THREE.Mesh(new THREE.ConeGeometry(4.5, 16, 10), alienNeonGreenMat);
      ufoSpire.position.y = 40;
      mothershipGroup.add(ufoCrownDome, ufoSpire);

      const mothershipOuterRing = new THREE.Mesh(
        new THREE.TorusGeometry(96, 1.8, 8, 40),
        alienNeonGreenMat
      );
      mothershipOuterRing.rotation.x = Math.PI / 2;
      mothershipOuterRing.position.y = 0.6;

      const mothershipMidRing = new THREE.Mesh(
        new THREE.TorusGeometry(68, 1.3, 8, 34),
        spaceTrimCyanMat
      );
      mothershipMidRing.rotation.x = Math.PI / 2;
      mothershipMidRing.position.y = 13.5;

      const mothershipUpperRing = new THREE.Mesh(
        new THREE.TorusGeometry(39, 1.1, 8, 28),
        alienNeonMagentaMat
      );
      mothershipUpperRing.rotation.x = Math.PI / 2;
      mothershipUpperRing.position.y = 28.0;

      mothershipGroup.add(mothershipOuterRing, mothershipMidRing, mothershipUpperRing);
      platformGroup.add(mothershipGroup);

      spaceGroup.add(platformGroup);
      registerDistanceCull(platformGroup, 0, -340, 720, SPACE_ZONE_Y, false);
      const upperSpaceLiveGroup = new THREE.Group();
      scene.add(upperSpaceLiveGroup);


      // =========================================================================
      // 3. Detailed Procedural Textures (Memory-Scaled for Mobile RAM Savings)
      // =========================================================================
      function canvasToTexture(srcCanvas, { repeat = false, useAniso = true } = {}) {
        let target = srcCanvas;
        if (isMobileOrLowRam && (srcCanvas.width >= 512 || srcCanvas.height >= 512)) {
          const scaled = document.createElement('canvas');
          scaled.width = Math.max(128, srcCanvas.width >> 1);
          scaled.height = Math.max(128, srcCanvas.height >> 1);
          scaled.getContext('2d').drawImage(srcCanvas, 0, 0, scaled.width, scaled.height);
          srcCanvas.width = 0;
          srcCanvas.height = 0;
          target = scaled;
        }
        const tex = new THREE.CanvasTexture(target);
        tex.colorSpace = THREE.SRGBColorSpace;
        if (repeat) {
          tex.wrapS = THREE.RepeatWrapping;
          tex.wrapT = THREE.RepeatWrapping;
        }
        if (useAniso) tex.anisotropy = maxAnisotropy;
        return tex;
      }

      function makeGrassTexture() {
        const c = document.createElement('canvas');
        c.width = 256;
        c.height = 256;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#478e3f';
        ctx.fillRect(0, 0, 256, 256);
        for (let i = 0; i < 2800; i++) {
          const x = (i * 73) % 256;
          const y = (i * 137) % 256;
          ctx.fillStyle = i % 3 === 0 ? '#559f4b' : i % 3 === 1 ? '#3c7f35' : '#4e9644';
          ctx.fillRect(x, y, 2 + (i % 3), 2 + ((i >> 1) % 3));
        }
        const tex = canvasToTexture(c, { repeat: true });
        tex.repeat.set(92, 92);
        return tex;
      }

      function makeDetailedAsphaltTexture() {
        const c = document.createElement('canvas');
        c.width = 512;
        c.height = 512;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#242830';
        ctx.fillRect(0, 0, 512, 512);

        // Tire wear track darkening in both lanes
        ctx.fillStyle = 'rgba(15, 18, 24, 0.35)';
        ctx.fillRect(92, 0, 54, 512);
        ctx.fillRect(172, 0, 54, 512);
        ctx.fillRect(286, 0, 54, 512);
        ctx.fillRect(366, 0, 54, 512);

        // Aggregate asphalt grain
        for (let i = 0; i < 12000; i++) {
          const x = (i * 131 + (i >> 3) * 17) % 512;
          const y = (i * 257 + (i >> 2) * 29) % 512;
          ctx.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.12)';
          ctx.fillRect(x, y, 2, 2);
        }

        // Crisp white edge lines
        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(18, 0, 8, 512);
        ctx.fillRect(486, 0, 8, 512);

        // Double yellow center divider lines
        ctx.fillStyle = '#facc15';
        ctx.fillRect(247, 0, 6, 512);
        ctx.fillRect(259, 0, 6, 512);

        return canvasToTexture(c, { repeat: true });
      }

      function makeIntersectionTexture() {
        const c = document.createElement('canvas');
        c.width = 512;
        c.height = 512;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#242830';
        ctx.fillRect(0, 0, 512, 512);
        for (let i = 0; i < 8000; i++) {
          const x = (i * 97) % 512;
          const y = (i * 193) % 512;
          ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.1)';
          ctx.fillRect(x, y, 2, 2);
        }
        // Zebra crosswalk stripes on all 4 sides
        ctx.fillStyle = '#e2e8f0';
        for (let s = 54; s < 458; s += 38) {
          ctx.fillRect(s, 14, 20, 56);
          ctx.fillRect(s, 442, 20, 56);
          ctx.fillRect(14, s, 56, 20);
          ctx.fillRect(442, s, 56, 20);
        }
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = maxAnisotropy;
        return tex;
      }

      function makeGlassSkyscraperTexture(tintHex, frameHex, cols, rows) {
        const c = document.createElement('canvas');
        c.width = 256;
        c.height = 512;
        const ctx = c.getContext('2d');
        ctx.fillStyle = frameHex;
        ctx.fillRect(0, 0, 256, 512);

        const cellW = 256 / cols;
        const cellH = 512 / rows;
        for (let r = 0; r < rows; r++) {
          for (let col = 0; col < cols; col++) {
            const x = col * cellW + 3;
            const y = r * cellH + 4;
            const w = cellW - 6;
            const h = cellH - 8;
            const g = ctx.createLinearGradient(x, y, x + w, y + h);
            const warm = ((r * 11 + col * 7) % 9) === 0;
            if (warm) {
              g.addColorStop(0, '#fde68a');
              g.addColorStop(1, '#d97706');
            } else {
              g.addColorStop(0, '#e0f2fe');
              g.addColorStop(0.45, tintHex);
              g.addColorStop(1, '#0f172a');
            }
            ctx.fillStyle = g;
            ctx.fillRect(x, y, w, h);
          }
          // Spandrel metallic floor band
          ctx.fillStyle = 'rgba(255,255,255,0.12)';
          ctx.fillRect(0, r * cellH, 256, 2);
        }
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.anisotropy = maxAnisotropy;
        return tex;
      }

      function makeShopSignTexture(label, bgHex, glowHex) {
        const c = document.createElement('canvas');
        c.width = 512;
        c.height = 128;
        const ctx = c.getContext('2d');
        ctx.fillStyle = bgHex;
        ctx.fillRect(0, 0, 512, 128);
        ctx.strokeStyle = glowHex;
        ctx.lineWidth = 6;
        ctx.strokeRect(8, 8, 496, 112);
        ctx.fillStyle = glowHex;
        ctx.font = 'bold 52px Oxanium, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, 256, 66);
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = maxAnisotropy;
        return tex;
      }

      function makeRampTexture() {
        const c = document.createElement('canvas');
        c.width = 256;
        c.height = 512;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#293241';
        ctx.fillRect(0, 0, 256, 512);
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 18;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (let y = 72; y <= 450; y += 92) {
          ctx.beginPath();
          ctx.moveTo(46, y - 34);
          ctx.lineTo(128, y + 18);
          ctx.lineTo(210, y - 34);
          ctx.stroke();
        }
        for (let y = 0; y < 512; y += 32) {
          ctx.fillStyle = (y / 32) % 2 === 0 ? '#f59e0b' : '#0f172a';
          ctx.fillRect(0, y, 14, 32);
          ctx.fillRect(242, y, 14, 32);
        }
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = maxAnisotropy;
        return tex;
      }

      function makeContactShadowTexture() {
        const c = document.createElement('canvas');
        c.width = 128;
        c.height = 128;
        const ctx = c.getContext('2d');
        const g = ctx.createRadialGradient(64, 64, 14, 64, 64, 62);
        g.addColorStop(0, 'rgba(0,0,0,0.88)');
        g.addColorStop(0.6, 'rgba(0,0,0,0.38)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 128, 128);
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        return tex;
      }

      function makeRunwayTexture() {
        const c = document.createElement('canvas');
        c.width = 256;
        c.height = 1024;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#1f242c';
        ctx.fillRect(0, 0, 256, 1024);
        for (let i = 0; i < 9000; i++) {
          const x = (i * 113) % 256;
          const y = (i * 397) % 1024;
          ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.12)';
          ctx.fillRect(x, y, 2, 2);
        }
        // White runway edge stripes
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(10, 0, 6, 1024);
        ctx.fillRect(240, 0, 6, 1024);
        // Threshold piano keys (North & South ends)
        for (let k = 28; k <= 216; k += 24) {
          ctx.fillRect(k, 18, 12, 54);
          ctx.fillRect(k, 952, 12, 54);
        }
        // Runway numbers 36 / 18
        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 42px Oxanium, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('36', 128, 118);
        ctx.save();
        ctx.translate(128, 906);
        ctx.rotate(Math.PI);
        ctx.fillText('18', 0, 0);
        ctx.restore();
        // Dashed centerline
        for (let y = 160; y < 860; y += 64) {
          ctx.fillRect(123, y, 10, 36);
        }
        return canvasToTexture(c);
      }

      function makeHelipadTexture() {
        const c = document.createElement('canvas');
        c.width = 512;
        c.height = 512;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#334155';
        ctx.fillRect(0, 0, 512, 512);
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 18;
        ctx.beginPath();
        ctx.arc(256, 256, 186, 0, Math.PI * 2);
        ctx.stroke();
        // Bold H symbol
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(172, 146, 36, 220);
        ctx.fillRect(304, 146, 36, 220);
        ctx.fillRect(172, 238, 168, 36);
        // Corner hazard accents
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 10;
        ctx.strokeRect(18, 18, 476, 476);
        return canvasToTexture(c);
      }

      function makeMilitaryPadTexture() {
        const c = document.createElement('canvas');
        c.width = 512;
        c.height = 512;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#474c41';
        ctx.fillRect(0, 0, 512, 512);
        ctx.strokeStyle = '#eab308';
        ctx.lineWidth = 10;
        ctx.strokeRect(16, 16, 480, 480);
        // Tactical Star emblem
        ctx.fillStyle = 'rgba(234, 179, 8, 0.35)';
        ctx.beginPath();
        for (let i = 0; i < 10; i++) {
          const rad = i % 2 === 0 ? 130 : 54;
          const ang = (i * Math.PI) / 5 - Math.PI / 2;
          const x = 256 + Math.cos(ang) * rad;
          const y = 256 + Math.sin(ang) * rad;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.fill();
        return canvasToTexture(c);
      }

      function makePakBrickTexture() {
        const c = document.createElement('canvas');
        c.width = 256;
        c.height = 256;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#c8b8a2'; // Pale lime mortar
        ctx.fillRect(0, 0, 256, 256);
        const rows = 16;
        const cols = 8;
        const rowH = 256 / rows;
        const colW = 256 / cols;
        const shades = ['#9e3f2b', '#ad4831', '#8e3725', '#b6543a', '#a3442e'];
        for (let r = 0; r < rows; r++) {
          const offset = r % 2 === 1 ? colW * 0.5 : 0;
          for (let col = -1; col <= cols; col++) {
            const x = col * colW + offset + 1.5;
            const y = r * rowH + 1.5;
            ctx.fillStyle = shades[(r * 7 + col * 3 + 10) % shades.length];
            ctx.fillRect(x, y, colW - 3, rowH - 3);
          }
        }
        return canvasToTexture(c, { repeat: true });
      }

      function makeEllahabadGroundTexture() {
        const c = document.createElement('canvas');
        c.width = 256;
        c.height = 256;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#b99d74';
        ctx.fillRect(0, 0, 256, 256);
        for (let i = 0; i < 3200; i++) {
          const x = (i * 89) % 256;
          const y = (i * 151) % 256;
          ctx.fillStyle =
            i % 4 === 0 ? '#a98c63' : i % 4 === 1 ? '#c6ab83' : i % 4 === 2 ? '#9a7e58' : '#b2956d';
          ctx.fillRect(x, y, 2 + (i % 3), 2 + ((i >> 1) % 2));
        }
        return canvasToTexture(c, { repeat: true });
      }

      function makeGaliBrickTexture() {
        const c = document.createElement('canvas');
        c.width = 256;
        c.height = 256;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#8d7a65';
        ctx.fillRect(0, 0, 256, 256);
        const pw = 32;
        const ph = 16;
        const shades = ['#a5523b', '#944732', '#b35f46', '#9d513a'];
        for (let r = 0; r < 16; r++) {
          const off = (r % 2) * (pw * 0.5);
          for (let col = -1; col <= 8; col++) {
            ctx.fillStyle = shades[(r * 5 + col * 3 + 16) % shades.length];
            ctx.fillRect(col * pw + off + 1, r * ph + 1, pw - 2, ph - 2);
          }
        }
        return canvasToTexture(c, { repeat: true });
      }

      function makeUrduEnglishSignTexture(urduText, engText, bgHex, borderHex, textHex = '#ffffff') {
        const c = document.createElement('canvas');
        c.width = 512;
        c.height = 160;
        const ctx = c.getContext('2d');
        ctx.fillStyle = bgHex;
        ctx.fillRect(0, 0, 512, 160);
        ctx.strokeStyle = borderHex;
        ctx.lineWidth = 8;
        ctx.strokeRect(8, 8, 496, 144);
        ctx.fillStyle = borderHex;
        ctx.fillRect(14, 14, 484, 6);
        ctx.fillRect(14, 140, 484, 6);

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#fef08a';
        ctx.font = 'bold 40px "Noto Nastaliq Urdu", "Segoe UI", Tahoma, Arial, sans-serif';
        ctx.fillText(urduText, 256, 58);

        ctx.fillStyle = textHex;
        ctx.font = 'bold 26px Oxanium, "Plus Jakarta Sans", sans-serif';
        ctx.fillText(engText, 256, 114);

        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = maxAnisotropy;
        return tex;
      }

      // =========================================================================
      // 4. Massive 4x Open-World Map: Downtown Skyline, Twin-Runway Airport,
      //    Fortified Military Base, Space Center Launchpad & Railway Loop
      // =========================================================================
      const worldGroup = new THREE.Group();
      scene.add(worldGroup);

      const grassTex = makeGrassTexture();
      grassTex.repeat.set(1100, 1100);
      const terrain = new THREE.Mesh(
        new THREE.PlaneGeometry(14000, 14000),
        new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.92 })
      );
      terrain.rotation.x = -Math.PI / 2;
      terrain.receiveShadow = true;
      worldGroup.add(terrain);

      const roadCenters = [-200, -120, -40, 40, 120, 200];
      const roadWidth = 14;
      const roadSpan = 414;
      const asphaltBaseTex = makeDetailedAsphaltTexture();

      const roadMatNS = new THREE.MeshStandardMaterial({
        map: asphaltBaseTex.clone(),
        roughness: 0.72,
        metalness: 0.08,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      roadMatNS.map.needsUpdate = true;
      roadMatNS.map.repeat.set(1, 26);

      const roadMatEW = new THREE.MeshStandardMaterial({
        map: asphaltBaseTex.clone(),
        roughness: 0.72,
        metalness: 0.08,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      roadMatEW.map.needsUpdate = true;
      roadMatEW.map.repeat.set(1, 26);

      const roadGeo = new THREE.PlaneGeometry(roadWidth, roadSpan);
      roadCenters.forEach((coord) => {
        const ns = new THREE.Mesh(roadGeo, roadMatNS);
        ns.rotation.x = -Math.PI / 2;
        ns.position.set(coord, 0.04, 0);
        ns.receiveShadow = true;
        worldGroup.add(ns);

        const ew = new THREE.Mesh(roadGeo, roadMatEW);
        ew.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
        ew.position.set(0, 0.045, coord);
        ew.receiveShadow = true;
        worldGroup.add(ew);
      });

      // Instanced Intersection Crosswalk Pads (6x6 = 36 intersections in 1 draw call!)
      const intersectionMat = new THREE.MeshStandardMaterial({
        map: makeIntersectionTexture(),
        roughness: 0.75,
        metalness: 0.06,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      const interGeo = new THREE.PlaneGeometry(roadWidth + 0.4, roadWidth + 0.4);
      interGeo.rotateX(-Math.PI / 2);
      const interInst = new THREE.InstancedMesh(interGeo, intersectionMat, roadCenters.length * roadCenters.length);
      const _dummy = new THREE.Object3D();
      let interIdx = 0;
      roadCenters.forEach((ix) => {
        roadCenters.forEach((iz) => {
          _dummy.position.set(ix, 0.055, iz);
          _dummy.rotation.set(0, 0, 0);
          _dummy.scale.set(1, 1, 1);
          _dummy.updateMatrix();
          interInst.setMatrixAt(interIdx++, _dummy.matrix);
        });
      });
      interInst.instanceMatrix.needsUpdate = true;
      interInst.computeBoundingSphere();
      interInst.receiveShadow = true;
      worldGroup.add(interInst);

      // Instanced Street Lights lining the expanded avenues
      const poleGeo = new THREE.CylinderGeometry(0.11, 0.16, 6.4, 8);
      poleGeo.translate(0, 3.2, 0);
      const armGeo = new THREE.BoxGeometry(1.8, 0.12, 0.14);
      armGeo.translate(0.75, 6.25, 0);
      const lampHeadGeo = new THREE.BoxGeometry(0.65, 0.14, 0.34);
      lampHeadGeo.translate(1.45, 6.14, 0);

      const poleMat = new THREE.MeshStandardMaterial({
        color: 0x334155,
        metalness: 0.75,
        roughness: 0.35,
      });
      const lampGlowMat = new THREE.MeshStandardMaterial({
        color: 0xfffbeb,
        emissive: 0xfde68a,
        emissiveIntensity: 2.2,
        roughness: 0.15,
      });

      const lampSpecs = [];
      const blockCoords = [-160, -80, 0, 80, 160];
      const blockHalfSize = 33;
      blockCoords.forEach((bx) => {
        blockCoords.forEach((bz) => {
          lampSpecs.push({ x: bx - 31.8, z: bz - 20, rotY: Math.PI });
          lampSpecs.push({ x: bx - 31.8, z: bz + 20, rotY: Math.PI });
          lampSpecs.push({ x: bx + 31.8, z: bz - 20, rotY: 0 });
          lampSpecs.push({ x: bx + 31.8, z: bz + 20, rotY: 0 });
        });
      });

      const glowPoolGeo = new THREE.CircleGeometry(3.2, 14);
      glowPoolGeo.rotateX(-Math.PI / 2);
      const glowPoolMat = new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        transparent: true,
        opacity: 0.14,
        depthWrite: false,
      });

      const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, lampSpecs.length);
      const armInst = new THREE.InstancedMesh(armGeo, poleMat, lampSpecs.length);
      const lampInst = new THREE.InstancedMesh(lampHeadGeo, lampGlowMat, lampSpecs.length);
      const lampPoolInst = new THREE.InstancedMesh(glowPoolGeo, glowPoolMat, lampSpecs.length);
      poleInst.castShadow = true;
      lampSpecs.forEach((lp, i) => {
        _dummy.position.set(lp.x, 0.16, lp.z);
        _dummy.rotation.set(0, lp.rotY, 0);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        poleInst.setMatrixAt(i, _dummy.matrix);
        armInst.setMatrixAt(i, _dummy.matrix);
        lampInst.setMatrixAt(i, _dummy.matrix);

        const forwardOffset = lp.rotY === 0 ? 1.45 : -1.45;
        _dummy.position.set(lp.x + forwardOffset, 0.08, lp.z);
        _dummy.rotation.set(0, 0, 0);
        _dummy.updateMatrix();
        lampPoolInst.setMatrixAt(i, _dummy.matrix);
      });
      poleInst.instanceMatrix.needsUpdate = true;
      armInst.instanceMatrix.needsUpdate = true;
      lampInst.instanceMatrix.needsUpdate = true;
      lampPoolInst.instanceMatrix.needsUpdate = true;
      poleInst.computeBoundingSphere();
      armInst.computeBoundingSphere();
      lampInst.computeBoundingSphere();
      lampPoolInst.computeBoundingSphere();
      worldGroup.add(poleInst, armInst, lampInst, lampPoolInst);

      // Sidewalk & Block Infrastructure
      const sidewalkMat = new THREE.MeshStandardMaterial({
        color: 0x94a3b8,
        roughness: 0.85,
        metalness: 0.05,
      });
      const parkLawnMat = new THREE.MeshStandardMaterial({
        color: 0x43973c,
        roughness: 0.9,
      });
      const glassConfigs = [
        { tint: '#38bdf8', frame: '#1e293b', cols: 5, rows: 12, crown: 0x38bdf8 },
        { tint: '#2dd4bf', frame: '#134e4a', cols: 5, rows: 10, crown: 0x2dd4bf },
        { tint: '#818cf8', frame: '#1e1b4b', cols: 6, rows: 14, crown: 0x818cf8 },
        { tint: '#60a5fa', frame: '#172554', cols: 5, rows: 11, crown: 0xf59e0b },
        { tint: '#cbd5e1', frame: '#334155', cols: 4, rows: 9, crown: 0xf43f5e },
      ];
      const skyscraperMats = glassConfigs.map((cfg) => ({
        glass: new THREE.MeshStandardMaterial({
          map: makeGlassSkyscraperTexture(cfg.tint, cfg.frame, cfg.cols, cfg.rows),
          metalness: 0.65,
          roughness: 0.2,
        }),
        frame: new THREE.MeshStandardMaterial({
          color: cfg.frame,
          metalness: 0.45,
          roughness: 0.45,
        }),
        crown: new THREE.MeshStandardMaterial({
          color: cfg.crown,
          emissive: cfg.crown,
          emissiveIntensity: 0.95,
          roughness: 0.2,
        }),
      }));

      const shopCatalog = [
        { name: '24/7 MART', bg: '#0f172a', glow: '#38bdf8', awning: 0x0284c7 },
        { name: 'SUNSET DINER', bg: '#27121b', glow: '#fb7185', awning: 0xe11d48 },
        { name: 'APEX MOTORS', bg: '#1e1b18', glow: '#f59e0b', awning: 0xd97706 },
        { name: 'ARCADE 88', bg: '#1e1b4b', glow: '#a78bfa', awning: 0x7c3aed },
        { name: 'ESPRESSO BAR', bg: '#14261c', glow: '#34d399', awning: 0x059669 },
      ];
      const shopSignMats = shopCatalog.map((s) => {
        const tex = makeShopSignTexture(s.name, s.bg, s.glow);
        return new THREE.MeshStandardMaterial({
          map: tex,
          emissive: 0xffffff,
          emissiveMap: tex,
          emissiveIntensity: 0.65,
          roughness: 0.3,
        });
      });
      const shopAwningMats = shopCatalog.map(
        (s) => new THREE.MeshStandardMaterial({ color: s.awning, roughness: 0.6 })
      );
      const shopBodyMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.72 });
      const glassStoreMat = new THREE.MeshStandardMaterial({
        color: 0xfef3c7,
        emissive: 0xfde68a,
        emissiveIntensity: 0.55,
        roughness: 0.15,
      });
      const parkPlazaMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.8 });
      const parkBasinMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.5 });
      const parkWaterMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        roughness: 0.1,
        metalness: 0.35,
      });
      const parkLawnGeo = new THREE.BoxGeometry(blockHalfSize * 2 - 5, 0.18, blockHalfSize * 2 - 5);
      const parkPlazaGeo = new THREE.CylinderGeometry(10, 10.5, 0.22, 16);
      const parkBasinGeo = new THREE.CylinderGeometry(4.2, 4.6, 1.1, 14);
      const parkWaterGeo = new THREE.CylinderGeometry(3.7, 3.7, 0.2, 14);

      const steelMat = new THREE.MeshStandardMaterial({
        color: 0x475569,
        metalness: 0.7,
        roughness: 0.32,
      });

      function createSkyscraper(cx, cz, w, d, h, styleIdx, shopIdx, skipSpire = false) {
        const mats = skyscraperMats[styleIdx % skyscraperMats.length];
        const sIdxMod = shopIdx % shopCatalog.length;
        const group = new THREE.Group();
        group.position.set(cx, 0.16, cz);

        const podiumH = 4.6;
        const podium = new THREE.Mesh(sharedUnitBox, mats.frame);
        podium.scale.set(w + 1.0, podiumH, d + 1.0);
        podium.position.y = podiumH * 0.5;
        podium.castShadow = true;
        podium.receiveShadow = true;
        group.add(podium);

        const signMat = shopSignMats[sIdxMod];
        const awningMat = shopAwningMats[sIdxMod];

        [1, -1].forEach((dirZ) => {
          const sign = new THREE.Mesh(sharedUnitBox, signMat);
          sign.scale.set(w * 0.62, 1.15, 0.18);
          sign.position.set(0, 3.85, dirZ * ((d + 1.0) * 0.5 + 0.12));
          if (dirZ < 0) sign.rotation.y = Math.PI;
          group.add(sign);

          const awning = new THREE.Mesh(sharedUnitBox, awningMat);
          awning.scale.set(w * 0.72, 0.22, 1.35);
          awning.position.set(0, 2.95, dirZ * ((d + 1.0) * 0.5 + 0.65));
          awning.rotation.x = dirZ * 0.22;
          group.add(awning);

          const windowBand = new THREE.Mesh(sharedUnitBox, glassStoreMat);
          windowBand.scale.set(w * 0.7, 2.1, 0.14);
          windowBand.position.set(0, 1.4, dirZ * ((d + 1.0) * 0.5 + 0.05));
          group.add(windowBand);
        });

        const lowerH = (h - podiumH) * 0.68;
        const lowerTower = new THREE.Mesh(sharedUnitBox, mats.glass);
        lowerTower.scale.set(w, lowerH, d);
        lowerTower.position.y = podiumH + lowerH * 0.5;
        lowerTower.castShadow = true;
        lowerTower.receiveShadow = true;
        group.add(lowerTower);

        const upperH = (h - podiumH) * 0.32;
        const upperTower = new THREE.Mesh(sharedUnitBox, mats.glass);
        upperTower.scale.set(w * 0.78, upperH, d * 0.78);
        upperTower.position.y = podiumH + lowerH + upperH * 0.5;
        upperTower.castShadow = true;
        upperTower.receiveShadow = true;
        group.add(upperTower);

        const crown = new THREE.Mesh(sharedUnitBox, mats.crown);
        crown.scale.set(w * 0.8, 0.45, d * 0.8);
        crown.position.y = h + 0.22;
        group.add(crown);

        const mech = new THREE.Mesh(sharedUnitBox, steelMat);
        mech.scale.set(w * 0.38, 2.2, d * 0.38);
        mech.position.y = h + 1.5;
        group.add(mech);

        if (h > 30 && !skipSpire) {
          const spire = new THREE.Mesh(sharedUnitCyl, steelMat);
          spire.scale.set(0.24, 8.5, 0.24);
          spire.position.y = h + 6.8;
          group.add(spire);
        }

        worldGroup.add(group);
        registerDistanceCull(group, cx, cz, 48, 0, false);
        colliders.push({
          minX: cx - (w + 1.0) * 0.5,
          maxX: cx + (w + 1.0) * 0.5,
          minZ: cz - (d + 1.0) * 0.5,
          maxZ: cz + (d + 1.0) * 0.5,
          maxY: h + 2.5,
        });
      }

      function createStandaloneShop(cx, cz, w, d, h, shopIdx) {
        const sIdxMod = shopIdx % shopCatalog.length;
        const group = new THREE.Group();
        group.position.set(cx, 0.16, cz);

        const body = new THREE.Mesh(sharedUnitBox, shopBodyMat);
        body.scale.set(w, h, d);
        body.position.y = h * 0.5;
        body.castShadow = true;
        body.receiveShadow = true;
        group.add(body);

        const roofTrim = new THREE.Mesh(sharedUnitBox, shopAwningMats[sIdxMod]);
        roofTrim.scale.set(w + 0.6, 0.55, d + 0.6);
        roofTrim.position.y = h + 0.25;
        group.add(roofTrim);

        const signMat = shopSignMats[sIdxMod];
        [1, -1].forEach((dirZ) => {
          const sign = new THREE.Mesh(sharedUnitBox, signMat);
          sign.scale.set(w * 0.72, 1.35, 0.2);
          sign.position.set(0, h - 1.2, dirZ * (d * 0.5 + 0.12));
          if (dirZ < 0) sign.rotation.y = Math.PI;
          group.add(sign);

          const win = new THREE.Mesh(sharedUnitBox, glassStoreMat);
          win.scale.set(w * 0.78, 2.4, 0.14);
          win.position.set(0, 1.5, dirZ * (d * 0.5 + 0.05));
          group.add(win);
        });

        worldGroup.add(group);
        registerDistanceCull(group, cx, cz, 36, 0, false);
        colliders.push({
          minX: cx - w * 0.5,
          maxX: cx + w * 0.5,
          minZ: cz - d * 0.5,
          maxZ: cz + d * 0.5,
          maxY: h + 0.8,
        });
      }

      function createParkBlock(bx, bz) {
        const parkGroup = new THREE.Group();
        parkGroup.position.set(bx, 0, bz);

        const lawn = new THREE.Mesh(parkLawnGeo, parkLawnMat);
        lawn.position.y = 0.17;
        lawn.receiveShadow = true;
        parkGroup.add(lawn);

        const plaza = new THREE.Mesh(parkPlazaGeo, parkPlazaMat);
        plaza.position.y = 0.2;
        plaza.receiveShadow = true;
        parkGroup.add(plaza);

        const basin = new THREE.Mesh(parkBasinGeo, parkBasinMat);
        basin.position.y = 0.8;
        basin.castShadow = true;
        parkGroup.add(basin);

        const water = new THREE.Mesh(parkWaterGeo, parkWaterMat);
        water.position.y = 1.32;
        parkGroup.add(water);

        worldGroup.add(parkGroup);
        registerDistanceCull(parkGroup, bx, bz, 50, 0, false);
        colliders.push({
          minX: bx - 4.6,
          maxX: bx + 4.6,
          minZ: bz - 4.6,
          maxZ: bz + 4.6,
          maxY: 1.6,
        });
      }

      const treePlacements = [];
      const outerTowerSpecs = [];
      const sidewalkSpecs = [];
      let bIdx = 0;
      let sIdx = 0;

      const CENTRAL_TOWER_H = 68;
      blockCoords.forEach((bx) => {
        blockCoords.forEach((bz) => {
          const isCentralCore = Math.abs(bx) <= 80 && Math.abs(bz) <= 80;
          if (bz === 0) {
            // Keep Z=0 corridor clear for the Elevated Overpass Bridge
            [-22, 22].forEach((dzPad) => {
              sidewalkSpecs.push({ x: bx, z: bz + dzPad, w: blockHalfSize * 2, d: 22 });
            });
            if (isCentralCore) {
              const isLandmarkTower = bx === 0 && bz === 0;
              createSkyscraper(
                bx - 15,
                bz - 22,
                isLandmarkTower ? 22 : 18,
                isLandmarkTower ? 15 : 13,
                isLandmarkTower ? CENTRAL_TOWER_H : 28 + (Math.abs(bx) % 18),
                isLandmarkTower ? 2 : bIdx,
                sIdx++,
                isLandmarkTower
              );
              bIdx++;
              createStandaloneShop(bx + 15, bz - 22, 16, 12, 7.5, sIdx++);
              createStandaloneShop(bx - 15, bz + 22, 16, 12, 8.2, sIdx++);
              createSkyscraper(bx + 15, bz + 22, 18, 13, 32 + (Math.abs(bx) % 14), bIdx++, sIdx++);
            } else {
              outerTowerSpecs.push(
                { x: bx - 15, z: bz - 22, w: 18, d: 13, h: 28 + ((bIdx * 5) % 24) },
                { x: bx + 15, z: bz - 22, w: 17, d: 13, h: 22 + ((bIdx * 3) % 18) },
                { x: bx - 15, z: bz + 22, w: 17, d: 13, h: 24 + ((bIdx * 7) % 20) },
                { x: bx + 15, z: bz + 22, w: 18, d: 13, h: Math.min(52, 32 + ((bIdx * 4) % 20)) }
              );
              bIdx += 4;
            }
            treePlacements.push({ x: bx, z: bz - 27 }, { x: bx, z: bz + 27 });
          } else {
            sidewalkSpecs.push({ x: bx, z: bz, w: blockHalfSize * 2, d: blockHalfSize * 2 });
            if ((bx === -80 && bz === 80) || (bx === 80 && bz === -80) || (bx === -160 && bz === -160)) {
              createParkBlock(bx, bz);
              for (let t = -22; t <= 22; t += 22) {
                treePlacements.push({ x: bx + t, z: bz - 25 }, { x: bx + t, z: bz + 25 });
              }
              treePlacements.push({ x: bx - 25, z: bz }, { x: bx + 25, z: bz });
            } else if (isCentralCore) {
              createSkyscraper(bx - 14.5, bz - 14.5, 18, 18, 28 + ((bIdx * 7) % 22), bIdx++, sIdx++);
              createSkyscraper(bx + 14.5, bz - 14.5, 17, 19, 34 + ((bIdx * 5) % 20), bIdx++, sIdx++);
              createStandaloneShop(bx - 14.5, bz + 14.5, 18, 16, 8.0, sIdx++);
              createSkyscraper(bx + 14.5, bz + 14.5, 18, 17, 30 + ((bIdx * 3) % 20), bIdx++, sIdx++);
              treePlacements.push(
                { x: bx - 29.5, z: bz - 29.5 },
                { x: bx + 29.5, z: bz - 29.5 },
                { x: bx - 29.5, z: bz + 29.5 },
                { x: bx + 29.5, z: bz + 29.5 }
              );
            } else {
              // High-FPS Instanced Outer-City Skyscrapers!
              const hBase = 24 + ((Math.abs(bx + bz) * 3) % 22);
              outerTowerSpecs.push(
                { x: bx - 14.5, z: bz - 14.5, w: 18, d: 18, h: Math.min(54, hBase + ((bIdx * 5) % 18)) },
                { x: bx + 14.5, z: bz - 14.5, w: 17, d: 18, h: Math.min(54, hBase + 8 + ((bIdx * 7) % 20)) },
                { x: bx - 14.5, z: bz + 14.5, w: 18, d: 17, h: Math.min(52, hBase - 4 + ((bIdx * 3) % 16)) },
                { x: bx + 14.5, z: bz + 14.5, w: 18, d: 17, h: Math.min(54, hBase + 4 + ((bIdx * 9) % 18)) }
              );
              bIdx += 4;
              treePlacements.push({ x: bx - 29.5, z: bz - 29.5 }, { x: bx + 29.5, z: bz + 29.5 });
            }
          }
        });
      });

      // -----------------------------------------------------------------------
      // 4A-2. Illuminated 3D Neon Billboards (Central Skyscraper Rooftop &
      //       Airport Highway) + Custom Photo Upload & localStorage Persistence
      // -----------------------------------------------------------------------
      const BILLBOARD_STORAGE_KEY = 'jatt3d_custom_billboard_photo';
      const billboardCanvas = document.createElement('canvas');
      billboardCanvas.width = 1024;
      billboardCanvas.height = 440;
      const billboardCtx = billboardCanvas.getContext('2d');
      const billboardTex = new THREE.CanvasTexture(billboardCanvas);
      billboardTex.colorSpace = THREE.SRGBColorSpace;
      billboardTex.anisotropy = Math.min(maxAnisotropy, 4);

      const billboardScreenMat = new THREE.MeshStandardMaterial({
        map: billboardTex,
        emissive: 0xffffff,
        emissiveMap: billboardTex,
        emissiveIntensity: 0.96,
        roughness: 0.24,
        metalness: 0.08,
      });

      let hasCustomBillboardPhoto = false;

      function drawDefaultBillboardBanner(portraitImg) {
        const ctx = billboardCtx;
        if (!ctx) return;
        const W = billboardCanvas.width;
        const H = billboardCanvas.height;

        // Deep Midnight-Cyber Neon Backdrop
        const bg = ctx.createLinearGradient(0, 0, W, H);
        bg.addColorStop(0, '#040814');
        bg.addColorStop(0.48, '#0c1936');
        bg.addColorStop(1, '#1a1033');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, W, H);

        // Subtle Futuristic Horizon Grid
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
        ctx.lineWidth = 1.5;
        for (let gx = 40; gx < W; gx += 64) {
          ctx.beginPath();
          ctx.moveTo(gx, 0);
          ctx.lineTo(gx, H);
          ctx.stroke();
        }
        for (let gy = 36; gy < H; gy += 56) {
          ctx.beginPath();
          ctx.moveTo(0, gy);
          ctx.lineTo(W, gy);
          ctx.stroke();
        }

        // Neon Aura behind Portrait / Centerpiece
        const halo = ctx.createRadialGradient(
          portraitImg ? 185 : W * 0.5,
          H * 0.5,
          18,
          portraitImg ? 185 : W * 0.5,
          H * 0.5,
          portraitImg ? 220 : 420
        );
        halo.addColorStop(0, 'rgba(56, 189, 248, 0.42)');
        halo.addColorStop(0.55, 'rgba(245, 158, 11, 0.2)');
        halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = halo;
        ctx.fillRect(0, 0, W, H);

        // Glowing Neon Outer Frame
        ctx.save();
        ctx.shadowColor = '#38bdf8';
        ctx.shadowBlur = 24;
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 8;
        ctx.strokeRect(14, 14, W - 28, H - 28);
        ctx.shadowColor = '#facc15';
        ctx.shadowBlur = 16;
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 3;
        ctx.strokeRect(26, 26, W - 52, H - 52);
        ctx.restore();

        let textCenterX = W * 0.5;
        if (portraitImg && portraitImg.naturalWidth > 0) {
          // Framed glowing neon portrait card on the left
          const cardX = 44;
          const cardY = 40;
          const cardW = 264;
          const cardH = H - 80;
          ctx.save();
          ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 3;
          ctx.fillRect(cardX, cardY, cardW, cardH);
          ctx.strokeRect(cardX, cardY, cardW, cardH);

          // Draw portrait aspect-fit inside the glowing card
          const pad = 8;
          const maxW = cardW - pad * 2;
          const maxH = cardH - pad * 2;
          const scale = Math.min(maxW / portraitImg.naturalWidth, maxH / portraitImg.naturalHeight);
          const dw = portraitImg.naturalWidth * scale;
          const dh = portraitImg.naturalHeight * scale;
          const dx = cardX + (cardW - dw) * 0.5;
          const dy = cardY + cardH - pad - dh;
          ctx.drawImage(portraitImg, dx, dy, dw, dh);
          ctx.restore();
          textCenterX = 656;
        }

        // Stylish Glowing Typography: "JATT 3D WORLD - CREATED BY SALMAN JATT"
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        ctx.font = '700 22px "Plus Jakarta Sans", sans-serif';
        ctx.fillStyle = '#7dd3fc';
        ctx.shadowColor = '#0ea5e9';
        ctx.shadowBlur = 12;
        ctx.fillText('SUNRIDGE METROPOLIS  •  OPEN WORLD SANDBOX', textCenterX, 108);

        ctx.font = '800 72px Oxanium, sans-serif';
        ctx.fillStyle = '#ffffff';
        ctx.shadowColor = '#38bdf8';
        ctx.shadowBlur = 28;
        ctx.fillText('JATT 3D WORLD', textCenterX, 198);

        // Glowing gold divider bar
        const barW = portraitImg ? 520 : 680;
        const barGrad = ctx.createLinearGradient(
          textCenterX - barW * 0.5,
          0,
          textCenterX + barW * 0.5,
          0
        );
        barGrad.addColorStop(0, 'rgba(250, 204, 21, 0)');
        barGrad.addColorStop(0.5, '#facc15');
        barGrad.addColorStop(1, 'rgba(250, 204, 21, 0)');
        ctx.shadowColor = '#f59e0b';
        ctx.shadowBlur = 16;
        ctx.fillStyle = barGrad;
        ctx.fillRect(textCenterX - barW * 0.5, 252, barW, 4);

        ctx.font = '700 36px Oxanium, sans-serif';
        ctx.fillStyle = '#fde047';
        ctx.shadowColor = '#f59e0b';
        ctx.shadowBlur = 22;
        ctx.fillText('CREATED BY SALMAN JATT', textCenterX, 314);
        ctx.restore();

        billboardTex.needsUpdate = true;
      }

      function applyCustomBillboardImage(img, persistToStorage) {
        const ctx = billboardCtx;
        if (!ctx || !img) return;
        const iw = img.naturalWidth || img.width;
        const ih = img.naturalHeight || img.height;
        if (!iw || !ih) return;

        hasCustomBillboardPhoto = true;
        const W = billboardCanvas.width;
        const H = billboardCanvas.height;

        // Clean neon dark matte framing
        const bg = ctx.createLinearGradient(0, 0, W, H);
        bg.addColorStop(0, '#070b14');
        bg.addColorStop(1, '#111b33');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, W, H);

        // Draw photo cleanly centered (cover/contain blend with full visibility)
        const pad = 22;
        const availW = W - pad * 2;
        const availH = H - pad * 2;
        const scale = Math.min(availW / iw, availH / ih);
        const dw = iw * scale;
        const dh = ih * scale;
        ctx.drawImage(img, (W - dw) * 0.5, (H - dh) * 0.5, dw, dh);

        // Neon frame overlay
        ctx.save();
        ctx.shadowColor = '#38bdf8';
        ctx.shadowBlur = 20;
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 7;
        ctx.strokeRect(12, 12, W - 24, H - 24);
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(20, 20, W - 40, H - 40);
        ctx.restore();

        billboardTex.needsUpdate = true;

        if (persistToStorage) {
          try {
            const storeCanvas = document.createElement('canvas');
            storeCanvas.width = 768;
            storeCanvas.height = 330;
            const sctx = storeCanvas.getContext('2d');
            if (sctx) {
              sctx.drawImage(billboardCanvas, 0, 0, storeCanvas.width, storeCanvas.height);
              const savedUrl = storeCanvas.toDataURL('image/jpeg', 0.84);
              localStorage.setItem(BILLBOARD_STORAGE_KEY, savedUrl);
            }
          } catch {
            // Ignore localStorage quota failures cleanly
          }
        }
      }

      // Restore persisted billboard photo or load default JATT 3D WORLD + portrait banner
      let savedBillboardUrl = null;
      try {
        savedBillboardUrl = localStorage.getItem(BILLBOARD_STORAGE_KEY);
      } catch {
        savedBillboardUrl = null;
      }

      if (savedBillboardUrl) {
        drawDefaultBillboardBanner(null);
        const savedImg = new Image();
        savedImg.onload = () => applyCustomBillboardImage(savedImg, false);
        savedImg.src = savedBillboardUrl;
      } else {
        drawDefaultBillboardBanner(null);
        const defaultPortrait = new Image();
        defaultPortrait.onload = () => {
          if (!hasCustomBillboardPhoto) {
            drawDefaultBillboardBanner(defaultPortrait);
          }
        };
        defaultPortrait.src = '/assets/aistudio/Stylish_Man_in_Denim_Cutout_476df0b3.png';
      }

      function createNeonBillboard(width, height, mode = 'rooftop', pylonH = 8.5) {
        const group = new THREE.Group();
        const darkMetal = new THREE.MeshStandardMaterial({
          color: 0x0f172a,
          metalness: 0.78,
          roughness: 0.3,
        });
        const cyanNeonMat = new THREE.MeshStandardMaterial({
          color: 0x7dd3fc,
          emissive: 0x38bdf8,
          emissiveIntensity: 1.9,
          roughness: 0.2,
        });
        const goldNeonMat = new THREE.MeshStandardMaterial({
          color: 0xfef08a,
          emissive: 0xf59e0b,
          emissiveIntensity: 1.7,
          roughness: 0.2,
        });
        const lampGlow = new THREE.MeshBasicMaterial({ color: 0xe0f2fe });

        const boardCenterY = mode === 'rooftop' ? 3.2 + height * 0.5 : pylonH + height * 0.5;

        // Backing cabinet chassis
        const cabinet = new THREE.Mesh(
          new THREE.BoxGeometry(width + 1.1, height + 1.1, 0.76),
          darkMetal
        );
        cabinet.position.y = boardCenterY;
        cabinet.castShadow = true;
        group.add(cabinet);

        // Glowing Neon Frame Strips (Cyan Top/Bottom + Gold Left/Right)
        const barThick = 0.28;
        const barDepth = 0.92;
        [-1, 1].forEach((dirY) => {
          const hBar = new THREE.Mesh(
            new THREE.BoxGeometry(width + 1.45, barThick, barDepth),
            cyanNeonMat
          );
          hBar.position.y = boardCenterY + dirY * (height * 0.5 + 0.55);
          group.add(hBar);
        });
        [-1, 1].forEach((dirX) => {
          const vBar = new THREE.Mesh(
            new THREE.BoxGeometry(barThick, height + 1.1, barDepth),
            goldNeonMat
          );
          vBar.position.set(dirX * (width * 0.5 + 0.58), boardCenterY, 0);
          group.add(vBar);
        });

        // Double-Sided Illuminated Billboard Faces
        const faceGeo = new THREE.PlaneGeometry(width, height);
        const frontFace = new THREE.Mesh(faceGeo, billboardScreenMat);
        frontFace.position.set(0, boardCenterY, 0.405);
        const backFace = new THREE.Mesh(faceGeo, billboardScreenMat);
        backFace.position.set(0, boardCenterY, -0.405);
        backFace.rotation.y = Math.PI;
        group.add(frontFace, backFace);

        // Overhead Floodlight Hoods
        const hoodCount = width > 18 ? 4 : 2;
        for (let i = 0; i < hoodCount; i++) {
          const lx = -width * 0.36 + (i / Math.max(1, hoodCount - 1)) * (width * 0.72);
          [-1, 1].forEach((side) => {
            const arm = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 1.35), darkMetal);
            arm.position.set(lx, boardCenterY + height * 0.5 + 0.75, side * 0.9);
            const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.16, 0.34), lampGlow);
            lamp.position.set(lx, boardCenterY + height * 0.5 + 0.65, side * 1.45);
            group.add(arm, lamp);
          });
        }

        if (mode === 'rooftop') {
          // Twin heavy rooftop steel truss columns + diagonal bracing
          const legSpan = width * 0.34;
          [-legSpan, legSpan].forEach((lx) => {
            const leg = new THREE.Mesh(new THREE.BoxGeometry(0.65, 3.6, 0.65), steelMat);
            leg.position.set(lx, 1.8, 0);
            group.add(leg);
            [-1, 1].forEach((sz) => {
              const brace = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.8, 0.24), steelMat);
              brace.position.set(lx, 1.75, sz * 1.1);
              brace.rotation.x = sz * 0.46;
              group.add(brace);
            });
          });
          const roofBeam = new THREE.Mesh(new THREE.BoxGeometry(width * 0.85, 0.45, 2.6), darkMetal);
          roofBeam.position.y = 0.22;
          group.add(roofBeam);
        } else {
          // Roadside steel monopole + concrete footing
          const col = new THREE.Mesh(
            new THREE.CylinderGeometry(0.55, 0.72, pylonH + 1.2, 10),
            steelMat
          );
          col.position.y = (pylonH + 1.2) * 0.5;
          col.castShadow = true;
          const footing = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.65, 0.75, 10), darkMetal);
          footing.position.y = 0.37;
          group.add(col, footing);
        }

        return group;
      }

      // 1) Massive, brightly lit Rooftop Billboard atop the tallest central skyscraper (-15, -22)
      const rooftopBillboard = createNeonBillboard(23.5, 10.2, 'rooftop');
      rooftopBillboard.position.set(-15, CENTRAL_TOWER_H + 0.6, -22);
      worldGroup.add(rooftopBillboard);

      // 2) Smaller illuminated Billboard beside the Airport / Highway Connector (X=282, Z=67)
      const airportBillboard = createNeonBillboard(13.2, 5.7, 'pylon', 6.8);
      airportBillboard.position.set(282, 0.04, 67);
      airportBillboard.rotation.y = -0.34;
      worldGroup.add(airportBillboard);
      colliders.push({ minX: 280.4, maxX: 283.6, minZ: 65.4, maxZ: 68.6, maxY: 13 });

      // Batch all Sidewalks into 1 InstancedMesh!
      const swUnitGeo = new THREE.BoxGeometry(1, 0.16, 1);
      const sidewalkInst = new THREE.InstancedMesh(swUnitGeo, sidewalkMat, sidewalkSpecs.length);
      sidewalkInst.receiveShadow = true;
      sidewalkSpecs.forEach((sw, i) => {
        _dummy.position.set(sw.x, 0.08, sw.z);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.set(sw.w, 1, sw.d);
        _dummy.updateMatrix();
        sidewalkInst.setMatrixAt(i, _dummy.matrix);
      });
      sidewalkInst.instanceMatrix.needsUpdate = true;
      sidewalkInst.computeBoundingSphere();
      worldGroup.add(sidewalkInst);

      // Spatially Chunked Outer Downtown Skyscrapers for Fast Distance Culling
      const unitTowerGeo = new THREE.BoxGeometry(1, 1, 1);
      unitTowerGeo.translate(0, 0.5, 0);
      const towerTints = [
        new THREE.Color(0xffffff),
        new THREE.Color(0xcffafe),
        new THREE.Color(0xe0e7ff),
        new THREE.Color(0xfef3c7),
      ];
      const outerTowerCells = new Map();
      outerTowerSpecs.forEach((t, i) => {
        const key = `${Math.floor(t.x / 200)}_${Math.floor(t.z / 200)}`;
        if (!outerTowerCells.has(key)) outerTowerCells.set(key, []);
        outerTowerCells.get(key).push({ t, i });
        colliders.push({
          minX: t.x - (t.w + 1.0) * 0.5,
          maxX: t.x + (t.w + 1.0) * 0.5,
          minZ: t.z - (t.d + 1.0) * 0.5,
          maxZ: t.z + (t.d + 1.0) * 0.5,
          maxY: t.h + 1.5,
        });
      });
      outerTowerCells.forEach((items) => {
        const cellGroup = new THREE.Group();
        const podiumInst = new THREE.InstancedMesh(unitTowerGeo, skyscraperMats[0].frame, items.length);
        const towerInst = new THREE.InstancedMesh(unitTowerGeo, skyscraperMats[2].glass, items.length);
        const crownInst = new THREE.InstancedMesh(unitTowerGeo, skyscraperMats[3].crown, items.length);
        towerInst.receiveShadow = true;
        podiumInst.receiveShadow = true;
        let sx = 0, sz = 0;
        items.forEach(({ t, i }, idx) => {
          sx += t.x;
          sz += t.z;
          _dummy.position.set(t.x, 0.16, t.z);
          _dummy.rotation.set(0, 0, 0);
          _dummy.scale.set(t.w + 1.0, 4.6, t.d + 1.0);
          _dummy.updateMatrix();
          podiumInst.setMatrixAt(idx, _dummy.matrix);

          _dummy.position.set(t.x, 4.76, t.z);
          _dummy.scale.set(t.w, t.h - 4.6, t.d);
          _dummy.updateMatrix();
          towerInst.setMatrixAt(idx, _dummy.matrix);
          towerInst.setColorAt(idx, towerTints[i % towerTints.length]);

          _dummy.position.set(t.x, t.h + 0.16, t.z);
          _dummy.scale.set(t.w * 0.84, 0.55, t.d * 0.84);
          _dummy.updateMatrix();
          crownInst.setMatrixAt(idx, _dummy.matrix);
        });
        podiumInst.instanceMatrix.needsUpdate = true;
        towerInst.instanceMatrix.needsUpdate = true;
        crownInst.instanceMatrix.needsUpdate = true;
        towerInst.instanceColor.needsUpdate = true;
        podiumInst.computeBoundingSphere();
        towerInst.computeBoundingSphere();
        crownInst.computeBoundingSphere();
        cellGroup.add(podiumInst, towerInst, crownInst);
        worldGroup.add(cellGroup);
        registerDistanceCull(cellGroup, sx / items.length, sz / items.length, 155, 0, false);
      });

      // Elevated Overpass Bridge along Z = 0 (X = -148 to +148, Deck Y = 6.8m)
      const BRIDGE = {
        rampStartX: -148,
        deckStartX: -108,
        deckEndX: 108,
        rampEndX: 148,
        height: 6.8,
        halfW: 5.8,
      };
      const bridgeGroup = new THREE.Group();
      const concreteMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.78 });
      const bridgeDeckMat = new THREE.MeshStandardMaterial({
        map: asphaltBaseTex.clone(),
        roughness: 0.72,
        metalness: 0.08,
      });
      bridgeDeckMat.map.needsUpdate = true;
      bridgeDeckMat.map.repeat.set(1, 16);

      const spanLen = BRIDGE.deckEndX - BRIDGE.deckStartX;
      const spanDeck = new THREE.Mesh(
        new THREE.BoxGeometry(spanLen, 0.8, BRIDGE.halfW * 2),
        concreteMat
      );
      spanDeck.position.set(0, BRIDGE.height - 0.4, 0);
      spanDeck.castShadow = true;
      spanDeck.receiveShadow = true;
      bridgeGroup.add(spanDeck);

      const spanRoad = new THREE.Mesh(
        new THREE.PlaneGeometry(BRIDGE.halfW * 2 - 0.8, spanLen),
        bridgeDeckMat
      );
      spanRoad.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
      spanRoad.position.set(0, BRIDGE.height + 0.03, 0);
      spanRoad.receiveShadow = true;
      bridgeGroup.add(spanRoad);

      const approachLen = BRIDGE.deckStartX - BRIDGE.rampStartX;
      const approachHyp = Math.hypot(approachLen, BRIDGE.height);
      const approachAng = Math.atan2(BRIDGE.height, approachLen);

      [-1, 1].forEach((sideSign) => {
        const rampGroup = new THREE.Group();
        const midX = sideSign * (BRIDGE.deckEndX + approachLen * 0.5);
        rampGroup.position.set(midX, BRIDGE.height * 0.5, 0);
        rampGroup.rotation.z = -sideSign * approachAng;

        const base = new THREE.Mesh(
          new THREE.BoxGeometry(approachHyp, 0.75, BRIDGE.halfW * 2),
          concreteMat
        );
        base.position.y = -0.375;
        base.castShadow = true;
        base.receiveShadow = true;
        rampGroup.add(base);

        const surface = new THREE.Mesh(
          new THREE.PlaneGeometry(BRIDGE.halfW * 2 - 0.8, approachHyp),
          bridgeDeckMat
        );
        surface.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
        surface.position.y = 0.03;
        surface.receiveShadow = true;
        rampGroup.add(surface);

        [-BRIDGE.halfW + 0.2, BRIDGE.halfW - 0.2].forEach((rz) => {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(approachHyp, 0.75, 0.28), steelMat);
          rail.position.set(0, 0.375, rz);
          rampGroup.add(rail);
        });

        bridgeGroup.add(rampGroup);
      });

      [-BRIDGE.halfW + 0.2, BRIDGE.halfW - 0.2].forEach((rz) => {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(spanLen, 0.82, 0.28), steelMat);
        rail.position.set(0, BRIDGE.height + 0.4, rz);
        rail.castShadow = true;
        bridgeGroup.add(rail);

        const archPts = [];
        for (let i = 0; i <= 20; i++) {
          const t = i / 20;
          const ax = THREE.MathUtils.lerp(-32, 32, t);
          const ay = BRIDGE.height + Math.sin(t * Math.PI) * 10.5;
          archPts.push(new THREE.Vector3(ax, ay, rz));
        }
        const archCurve = new THREE.CatmullRomCurve3(archPts);
        const archMesh = new THREE.Mesh(
          new THREE.TubeGeometry(archCurve, 24, 0.38, 8, false),
          new THREE.MeshStandardMaterial({ color: 0xe11d48, metalness: 0.6, roughness: 0.3 })
        );
        archMesh.castShadow = true;
        bridgeGroup.add(archMesh);
      });

      [-80, -14, 14, 80].forEach((px) => {
        [-4.2, 4.2].forEach((pz) => {
          const pier = new THREE.Mesh(
            new THREE.CylinderGeometry(0.65, 0.8, BRIDGE.height, 10),
            concreteMat
          );
          pier.position.set(px, BRIDGE.height * 0.5, pz);
          pier.castShadow = true;
          bridgeGroup.add(pier);
          colliders.push({ minX: px - 0.8, maxX: px + 0.8, minZ: pz - 0.8, maxZ: pz + 0.8, maxY: BRIDGE.height });
        });
      });
      worldGroup.add(bridgeGroup);

      // -----------------------------------------------------------------------
      // 4B. Large International Airport (East District: X = 300..465, Z = -205..+205)
      // -----------------------------------------------------------------------
      const AIRPORT = { x: 396, z: 0, width: 34, length: 390 };
      const airportGroup = new THREE.Group();
      worldGroup.add(airportGroup);
      registerDistanceCull(airportGroup, 385, 0, 220, 0, false);

      // Highway connector from X=207, Z=80 across Rail Loop (X=256) into Airport Terminal
      const airportConn = new THREE.Mesh(new THREE.PlaneGeometry(14, 108), roadMatEW);
      airportConn.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
      airportConn.position.set(260, 0.045, 80);
      airportConn.receiveShadow = true;
      airportGroup.add(airportConn);

      // Broad Taxiway Apron
      const apronMat = new THREE.MeshStandardMaterial({ color: 0x2f3542, roughness: 0.82 });
      const apron = new THREE.Mesh(new THREE.BoxGeometry(108, 0.12, 340), apronMat);
      apron.position.set(355, 0.04, 0);
      apron.receiveShadow = true;
      airportGroup.add(apron);

      // Twin Parallel Runways (36L & 36R)
      const rwMat = new THREE.MeshStandardMaterial({
        map: makeRunwayTexture(),
        roughness: 0.78,
        metalness: 0.06,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      const runwayMain = new THREE.Mesh(new THREE.PlaneGeometry(AIRPORT.width, AIRPORT.length), rwMat);
      runwayMain.rotation.x = -Math.PI / 2;
      runwayMain.position.set(AIRPORT.x, 0.06, AIRPORT.z);
      runwayMain.receiveShadow = true;
      airportGroup.add(runwayMain);

      const runwayParallel = new THREE.Mesh(new THREE.PlaneGeometry(24, 340), rwMat);
      runwayParallel.rotation.x = -Math.PI / 2;
      runwayParallel.position.set(444, 0.06, 0);
      runwayParallel.receiveShadow = true;
      airportGroup.add(runwayParallel);

      // Instanced Runway Edge Guidance Lights
      const rwLightGeo = new THREE.SphereGeometry(0.32, 7, 5);
      const rwBlueMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
      const rwLightInst = new THREE.InstancedMesh(rwLightGeo, rwBlueMat, 72);
      let rwLi = 0;
      for (let rz = -180; rz <= 180; rz += 24) {
        if (rwLi + 4 <= 72) {
          [-17.4, 17.4].forEach((rx) => {
            _dummy.position.set(AIRPORT.x + rx, 0.3, rz);
            _dummy.rotation.set(0, 0, 0);
            _dummy.scale.set(1, 1, 1);
            _dummy.updateMatrix();
            rwLightInst.setMatrixAt(rwLi++, _dummy.matrix);
          });
        }
      }
      rwLightInst.count = rwLi;
      rwLightInst.instanceMatrix.needsUpdate = true;
      rwLightInst.computeBoundingSphere();
      airportGroup.add(rwLightInst);

      // International Terminal Concourse + Illuminated Glass Gate Wing (X=312, Z=65)
      const termBody = new THREE.Mesh(
        new THREE.BoxGeometry(18, 9.5, 76),
        new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.55 })
      );
      termBody.position.set(312, 4.75, 65);
      termBody.castShadow = true;
      termBody.receiveShadow = true;
      const termGlass = new THREE.Mesh(
        new THREE.BoxGeometry(18.6, 5.2, 70),
        skyscraperMats[0].glass
      );
      termGlass.position.set(312, 5.4, 65);
      airportGroup.add(termBody, termGlass);
      colliders.push({ minX: 302.5, maxX: 321.5, minZ: 27, maxZ: 103, maxY: 11 });

      // Tall Air Traffic Control Tower (X=316, Z=12)
      const towerBase = new THREE.Mesh(
        new THREE.BoxGeometry(7.2, 24, 7.2),
        new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.62 })
      );
      towerBase.position.set(316, 12, 12);
      towerBase.castShadow = true;
      airportGroup.add(towerBase);

      const towerCab = new THREE.Mesh(
        new THREE.CylinderGeometry(6.4, 4.8, 4.6, 8),
        new THREE.MeshStandardMaterial({
          color: 0x10b981,
          emissive: 0x064e3b,
          emissiveIntensity: 0.5,
          metalness: 0.55,
          roughness: 0.16,
        })
      );
      towerCab.position.set(316, 26.2, 12);
      airportGroup.add(towerCab);

      const towerRoof = new THREE.Mesh(new THREE.CylinderGeometry(6.8, 6.8, 0.7, 8), steelMat);
      towerRoof.position.set(316, 28.8, 12);
      airportGroup.add(towerRoof);

      const airportRadar = new THREE.Group();
      airportRadar.position.set(316, 30.6, 12);
      const radarDish = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.9, 0.35), steelMat);
      const radarMast = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.35, 2.0, 8), steelMat);
      radarMast.position.y = -0.7;
      airportRadar.add(radarDish, radarMast);
      airportGroup.add(airportRadar);
      colliders.push({ minX: 312, maxX: 320, minZ: 8, maxZ: 16, maxY: 31 });

      // 3 Large Curved Aircraft Hangars
      const hangarMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.6, roughness: 0.4 });
      [-132, -55, 140].forEach((hz) => {
        const hangarRoof = new THREE.Mesh(
          new THREE.CylinderGeometry(13.5, 13.5, 26, 16, 1, false, 0, Math.PI),
          hangarMat
        );
        hangarRoof.rotation.z = Math.PI / 2;
        hangarRoof.rotation.y = Math.PI / 2;
        hangarRoof.position.set(318, 0.05, hz);
        hangarRoof.castShadow = true;
        hangarRoof.receiveShadow = true;
        airportGroup.add(hangarRoof);
        colliders.push({ minX: 304.5, maxX: 331.5, minZ: hz - 13.5, maxZ: hz + 13.5, maxY: 14 });
      });

      // -----------------------------------------------------------------------
      // 4C. North Highway Helipad (X = 40, Z = -308)
      // -----------------------------------------------------------------------
      const HELIPAD = { x: 40, z: -308, size: 30 };
      const helipadGroup = new THREE.Group();
      worldGroup.add(helipadGroup);
      registerDistanceCull(helipadGroup, HELIPAD.x, -280, 95, 0, false);

      const heliConn = new THREE.Mesh(new THREE.PlaneGeometry(14, 92), roadMatNS);
      heliConn.rotation.x = -Math.PI / 2;
      heliConn.position.set(40, 0.045, -252);
      heliConn.receiveShadow = true;
      helipadGroup.add(heliConn);

      const heliPadBase = new THREE.Mesh(
        new THREE.BoxGeometry(HELIPAD.size, 0.32, HELIPAD.size),
        concreteMat
      );
      heliPadBase.position.set(HELIPAD.x, 0.16, HELIPAD.z);
      heliPadBase.receiveShadow = true;
      helipadGroup.add(heliPadBase);

      const heliMarking = new THREE.Mesh(
        new THREE.PlaneGeometry(HELIPAD.size - 1.5, HELIPAD.size - 1.5),
        new THREE.MeshStandardMaterial({
          map: makeHelipadTexture(),
          roughness: 0.72,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        })
      );
      heliMarking.rotation.x = -Math.PI / 2;
      heliMarking.position.set(HELIPAD.x, 0.34, HELIPAD.z);
      heliMarking.receiveShadow = true;
      helipadGroup.add(heliMarking);

      const heliBeacons = [];
      [-13.5, 13.5].forEach((dx) => {
        [-13.5, 13.5].forEach((dz) => {
          const bMat = new THREE.MeshStandardMaterial({
            color: 0xfacc15,
            emissive: 0xf59e0b,
            emissiveIntensity: 2.0,
          });
          const b = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.4, 0.35, 10), bMat);
          b.position.set(HELIPAD.x + dx, 0.45, HELIPAD.z + dz);
          helipadGroup.add(b);
          heliBeacons.push(bMat);
        });
      });

      const windsockPole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 7.5, 8), steelMat);
      windsockPole.position.set(HELIPAD.x + 17.5, 3.75, HELIPAD.z - 12);
      helipadGroup.add(windsockPole);
      const windsockCone = new THREE.Mesh(
        new THREE.ConeGeometry(0.45, 2.4, 10, 1, true),
        new THREE.MeshStandardMaterial({ color: 0xf97316, side: THREE.DoubleSide, roughness: 0.7 })
      );
      windsockCone.rotation.z = -Math.PI / 2;
      windsockCone.position.set(HELIPAD.x + 18.8, 7.2, HELIPAD.z - 12);
      helipadGroup.add(windsockCone);

      // -----------------------------------------------------------------------
      // 4D. Heavily Fortified Military Base (West: X = -470..-300, Z = -180..+120)
      // -----------------------------------------------------------------------
      const MIL_BASE = { x: -385, z: -30, w: 168, d: 296 };
      const milGroup = new THREE.Group();
      worldGroup.add(milGroup);
      registerDistanceCull(milGroup, MIL_BASE.x, MIL_BASE.z, 210, 0, false);

      // Road connector from West Ave (X=-207, Z=-40) across Railway Loop (X=-256) into Base Gate
      const milConn = new THREE.Mesh(new THREE.PlaneGeometry(14, 100), roadMatEW);
      milConn.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
      milConn.position.set(-255, 0.045, -40);
      milConn.receiveShadow = true;
      milGroup.add(milConn);

      const milSlab = new THREE.Mesh(
        new THREE.BoxGeometry(MIL_BASE.w, 0.14, MIL_BASE.d),
        new THREE.MeshStandardMaterial({ color: 0x4b5344, roughness: 0.88 })
      );
      milSlab.position.set(MIL_BASE.x, 0.05, MIL_BASE.z);
      milSlab.receiveShadow = true;
      milGroup.add(milSlab);

      // Military Jet Strip along West Airside of Base (X = -434, Z = -165..+105)
      const milJetStrip = new THREE.Mesh(new THREE.PlaneGeometry(24, 260), rwMat);
      milJetStrip.rotation.x = -Math.PI / 2;
      milJetStrip.position.set(-434, 0.14, -30);
      milJetStrip.receiveShadow = true;
      milGroup.add(milJetStrip);

      const milStarPad = new THREE.Mesh(
        new THREE.PlaneGeometry(28, 28),
        new THREE.MeshStandardMaterial({
          map: makeMilitaryPadTexture(),
          roughness: 0.8,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        })
      );
      milStarPad.rotation.x = -Math.PI / 2;
      milStarPad.position.set(-345, 0.14, -40);
      milStarPad.receiveShadow = true;
      milGroup.add(milStarPad);

      const oliveMat = new THREE.MeshStandardMaterial({ color: 0x3f4d36, roughness: 0.72 });
      const bunkerMat = new THREE.MeshStandardMaterial({ color: 0x525d49, roughness: 0.82 });
      const wallMat = new THREE.MeshStandardMaterial({ color: 0x646b60, roughness: 0.88 });

      function addMilWall(x, z, w, d, h = 4.2) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
        m.position.set(x, h * 0.5, z);
        m.castShadow = true;
        m.receiveShadow = true;
        milGroup.add(m);
        colliders.push({
          minX: x - w * 0.5,
          maxX: x + w * 0.5,
          minZ: z - d * 0.5,
          maxZ: z + d * 0.5,
          maxY: h + 0.5,
        });
      }
      addMilWall(-385, -178, 168, 2.4); // North fortress wall
      addMilWall(-385, 118, 168, 2.4);  // South fortress wall
      addMilWall(-469, -30, 2.4, 298);  // West fortress wall
      addMilWall(-301, -118, 2.4, 120); // East-North wall (leaves gate open Z = -58..-22)
      addMilWall(-301, 48, 2.4, 140);   // East-South wall

      // 3 Munitions Bunkers & Command Depot
      [-135, 35, 86].forEach((bz) => {
        const bunker = new THREE.Mesh(new THREE.BoxGeometry(22, 6.8, 28), bunkerMat);
        bunker.position.set(-372, 3.4, bz);
        bunker.castShadow = true;
        bunker.receiveShadow = true;
        milGroup.add(bunker);

        const roof = new THREE.Mesh(new THREE.BoxGeometry(23, 0.9, 29), oliveMat);
        roof.position.set(-372, 7.1, bz);
        milGroup.add(roof);
        colliders.push({ minX: -383.5, maxX: -360.5, minZ: bz - 14.5, maxZ: bz + 14.5, maxY: 8.0 });
      });

      // 4 Elevated Armored Watchtowers on Corners
      [
        [-312, -166],
        [-312, 106],
        [-458, -166],
        [-458, 106],
      ].forEach(([wx, wz]) => {
        const towerLeg = new THREE.Mesh(new THREE.BoxGeometry(3.8, 12.5, 3.8), oliveMat);
        towerLeg.position.set(wx, 6.25, wz);
        towerLeg.castShadow = true;
        milGroup.add(towerLeg);
        const pod = new THREE.Mesh(new THREE.BoxGeometry(6.2, 3.4, 6.2), bunkerMat);
        pod.position.set(wx, 14.0, wz);
        pod.castShadow = true;
        milGroup.add(pod);
        colliders.push({ minX: wx - 3.0, maxX: wx + 3.0, minZ: wz - 3.0, maxZ: wz + 3.0, maxY: 16 });
      });

      const milRadar = new THREE.Group();
      milRadar.position.set(-372, 9.2, -135);
      const milDish = new THREE.Mesh(new THREE.BoxGeometry(4.6, 1.6, 0.4), oliveMat);
      milRadar.add(milDish);
      milGroup.add(milRadar);

      // -----------------------------------------------------------------------
      // 4E. NASA-Style Space Center & Rocket Launchpad (North-East: X = 300..440, Z = -445..-295)
      // -----------------------------------------------------------------------
      const SPACE_CENTER = { x: 372, z: -372, w: 148, d: 148 };
      const spaceCenterGroup = new THREE.Group();
      worldGroup.add(spaceCenterGroup);
      registerDistanceCull(spaceCenterGroup, 340, -350, 195, 0, false);

      // Access Highway from X=200, Z=-207 North to Z=-360 then East to Space Center
      const spaceRoadNS = new THREE.Mesh(new THREE.PlaneGeometry(14, 165), roadMatNS);
      spaceRoadNS.rotation.x = -Math.PI / 2;
      spaceRoadNS.position.set(200, 0.045, -285);
      spaceRoadNS.receiveShadow = true;
      spaceCenterGroup.add(spaceRoadNS);

      const spaceRoadEW = new THREE.Mesh(new THREE.PlaneGeometry(14, 118), roadMatEW);
      spaceRoadEW.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
      spaceRoadEW.position.set(255, 0.048, -360);
      spaceRoadEW.receiveShadow = true;
      spaceCenterGroup.add(spaceRoadEW);

      // Concrete Spaceport Tarmac
      const spacePadBase = new THREE.Mesh(
        new THREE.BoxGeometry(SPACE_CENTER.w, 0.16, SPACE_CENTER.d),
        concreteMat
      );
      spacePadBase.position.set(SPACE_CENTER.x, 0.06, SPACE_CENTER.z);
      spacePadBase.receiveShadow = true;
      spaceCenterGroup.add(spacePadBase);

      // Mission Control Dome & Radar Dish (X=318, Z=-328)
      const mcBase = new THREE.Mesh(
        new THREE.BoxGeometry(24, 8, 22),
        new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.55 })
      );
      mcBase.position.set(318, 4.0, -328);
      mcBase.castShadow = true;
      const mcDome = new THREE.Mesh(
        new THREE.SphereGeometry(9, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2),
        skyscraperMats[0].glass
      );
      mcDome.position.set(318, 8.0, -328);
      spaceCenterGroup.add(mcBase, mcDome);
      colliders.push({ minX: 306, maxX: 330, minZ: -339, maxZ: -317, maxY: 16 });

      // Twin Liquid-Oxygen Fuel Spheres (X=322, Z=-408)
      const loxMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.45, roughness: 0.25 });
      [-14, 14].forEach((dx) => {
        const tankSphere = new THREE.Mesh(new THREE.SphereGeometry(6.2, 16, 12), loxMat);
        tankSphere.position.set(324 + dx, 7.8, -412);
        tankSphere.castShadow = true;
        const cradle = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 4.2, 3.2, 10), steelMat);
        cradle.position.set(324 + dx, 1.6, -412);
        spaceCenterGroup.add(tankSphere, cradle);
        colliders.push({
          minX: 324 + dx - 6.2,
          maxX: 324 + dx + 6.2,
          minZ: -418.2,
          maxZ: -405.8,
          maxY: 14,
        });
      });

      // Main Launchpad Platform + Steel Launch Gantry Tower (Launchpad Center: X=396, Z=-374)
      const LAUNCHPAD = { x: 396, z: -374, y: 0.9 };
      const padPlatform = new THREE.Mesh(
        new THREE.CylinderGeometry(18, 20, 0.9, 12),
        new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.75 })
      );
      padPlatform.position.set(LAUNCHPAD.x, 0.45, LAUNCHPAD.z);
      padPlatform.receiveShadow = true;
      spaceCenterGroup.add(padPlatform);

      const flameRing = new THREE.Mesh(
        new THREE.RingGeometry(5.5, 14, 24),
        new THREE.MeshBasicMaterial({ color: 0xf59e0b, side: THREE.DoubleSide })
      );
      flameRing.rotation.x = -Math.PI / 2;
      flameRing.position.set(LAUNCHPAD.x, 0.93, LAUNCHPAD.z);
      spaceCenterGroup.add(flameRing);

      // Tall Red & White Truss Gantry Tower alongside Rocket (X = 410, Z = -374)
      const gantryRed = new THREE.MeshStandardMaterial({ color: 0xdc2626, metalness: 0.45, roughness: 0.45 });
      const gantryWhite = new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.3, roughness: 0.5 });
      for (let tier = 0; tier < 6; tier++) {
        const seg = new THREE.Mesh(
          new THREE.BoxGeometry(5.8, 6.2, 5.8),
          tier % 2 === 0 ? gantryRed : gantryWhite
        );
        seg.position.set(LAUNCHPAD.x + 14.5, 3.1 + tier * 6.2, LAUNCHPAD.z);
        seg.castShadow = true;
        spaceCenterGroup.add(seg);
      }
      // Umbilical Swing Arms
      [16, 28].forEach((ay) => {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(9.5, 0.9, 1.4), steelMat);
        arm.position.set(LAUNCHPAD.x + 7.2, ay, LAUNCHPAD.z);
        spaceCenterGroup.add(arm);
      });
      colliders.push({
        minX: LAUNCHPAD.x + 11.4,
        maxX: LAUNCHPAD.x + 17.6,
        minZ: LAUNCHPAD.z - 3.1,
        maxZ: LAUNCHPAD.z + 3.1,
        maxY: 40,
      });

      // -----------------------------------------------------------------------
      // 4F. Closed Railway Track Loop Builder (Earth 2km Loop + Space Planets)
      // -----------------------------------------------------------------------
      const RAIL_HALF = 256;
      const RAIL_CORNER = 38;
      function makeTrackSpec(centerX, centerZ, y, halfX, halfZ, corner, tieCount = 320) {
        const R = Math.min(corner, halfX - 4, halfZ - 4);
        const innerX = halfX - R;
        const innerZ = halfZ - R;
        const straightX = innerX * 2;
        const straightZ = innerZ * 2;
        const arc = (Math.PI * 0.5) * R;
        const perimeter = 2 * straightX + 2 * straightZ + 4 * arc;
        return {
          centerX,
          centerZ,
          y,
          halfX,
          halfZ,
          corner: R,
          innerX,
          innerZ,
          straightX,
          straightZ,
          arc,
          perimeter,
          tieCount,
        };
      }
      const EARTH_TRACK_SPEC = makeTrackSpec(0, 0, 0.16, RAIL_HALF, RAIL_HALF, RAIL_CORNER, 780);
      const TRACK_PERIMETER = EARTH_TRACK_SPEC.perimeter;
      const allTrackSpecs = [EARTH_TRACK_SPEC];
      const trainsList = [];

      function sampleTrackSpecAt(spec, rawS) {
        const P = spec.perimeter;
        let s = ((rawS % P) + P) % P;
        const SX = spec.straightX;
        const SZ = spec.straightZ;
        const A = spec.arc;
        const R = spec.corner;
        const ix = spec.innerX;
        const iz = spec.innerZ;
        const cx = spec.centerX;
        const cz = spec.centerZ;

        // Segment 0: South straight (going East)
        if (s < SX) {
          return { x: cx - ix + s, z: cz + spec.halfZ, heading: -Math.PI / 2, fx: 1, fz: 0 };
        }
        s -= SX;
        // Corner 0: SE arc
        if (s < A) {
          const ang = Math.PI * 0.5 - s / R;
          const fx = Math.sin(ang);
          const fz = -Math.cos(ang);
          return {
            x: cx + ix + Math.cos(ang) * R,
            z: cz + iz + Math.sin(ang) * R,
            heading: Math.atan2(-fx, -fz),
            fx,
            fz,
          };
        }
        s -= A;
        // Segment 1: East straight (going North)
        if (s < SZ) {
          return { x: cx + spec.halfX, z: cz + iz - s, heading: 0, fx: 0, fz: -1 };
        }
        s -= SZ;
        // Corner 1: NE arc
        if (s < A) {
          const ang = -s / R;
          const fx = Math.sin(ang);
          const fz = -Math.cos(ang);
          return {
            x: cx + ix + Math.cos(ang) * R,
            z: cz - iz + Math.sin(ang) * R,
            heading: Math.atan2(-fx, -fz),
            fx,
            fz,
          };
        }
        s -= A;
        // Segment 2: North straight (going West)
        if (s < SX) {
          return { x: cx + ix - s, z: cz - spec.halfZ, heading: Math.PI / 2, fx: -1, fz: 0 };
        }
        s -= SX;
        // Corner 2: NW arc
        if (s < A) {
          const ang = -Math.PI * 0.5 - s / R;
          const fx = Math.sin(ang);
          const fz = -Math.cos(ang);
          return {
            x: cx - ix + Math.cos(ang) * R,
            z: cz - iz + Math.sin(ang) * R,
            heading: Math.atan2(-fx, -fz),
            fx,
            fz,
          };
        }
        s -= A;
        // Segment 3: West straight (going South)
        if (s < SZ) {
          return { x: cx - spec.halfX, z: cz - iz + s, heading: Math.PI, fx: 0, fz: 1 };
        }
        s -= SZ;
        // Corner 3: SW arc
        const ang = Math.PI - s / R;
        const fx = Math.sin(ang);
        const fz = -Math.cos(ang);
        return {
          x: cx - ix + Math.cos(ang) * R,
          z: cz + iz + Math.sin(ang) * R,
          heading: Math.atan2(-fx, -fz),
          fx,
          fz,
        };
      }

      function sampleTrackAt(rawS) {
        return sampleTrackSpecAt(EARTH_TRACK_SPEC, rawS);
      }

      const tieGeo = new THREE.BoxGeometry(3.6, 0.14, 0.42);
      const unitRailGeo = new THREE.BoxGeometry(0.16, 0.18, 1.0);
      const unitBallastGeo = new THREE.BoxGeometry(4.8, 0.06, 1.0);
      const tieWoodMat = new THREE.MeshStandardMaterial({ color: 0x5c3d28, roughness: 0.92 });
      const trackRailMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.88, roughness: 0.24 });
      const trackBallastMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.95 });
      const spaceTieMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.72, metalness: 0.45, fog: false });
      const spaceRailMat = new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        emissive: 0x0ea5e9,
        emissiveIntensity: 0.35,
        metalness: 0.88,
        roughness: 0.2,
        fog: false,
      });
      const spaceBallastMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.88, fog: false });

      function buildRailwayLoopMesh(spec, targetGroup, isSpace = false) {
        const count = spec.tieCount || 320;
        const step = spec.perimeter / count;
        const baseY = spec.y - 0.16;
        const tieInst = new THREE.InstancedMesh(tieGeo, isSpace ? spaceTieMat : tieWoodMat, count);
        const railInst = new THREE.InstancedMesh(unitRailGeo, isSpace ? spaceRailMat : trackRailMat, count * 2);
        const ballastInst = new THREE.InstancedMesh(unitBallastGeo, isSpace ? spaceBallastMat : trackBallastMat, count);
        tieInst.receiveShadow = !isSpace;
        ballastInst.receiveShadow = !isSpace;

        for (let i = 0; i < count; i++) {
          const tp = sampleTrackSpecAt(spec, i * step);
          _dummy.position.set(tp.x, baseY + 0.03, tp.z);
          _dummy.rotation.set(0, tp.heading, 0);
          _dummy.scale.set(1, 1, step + 0.18);
          _dummy.updateMatrix();
          ballastInst.setMatrixAt(i, _dummy.matrix);

          _dummy.position.set(tp.x, baseY + 0.09, tp.z);
          _dummy.scale.set(1, 1, 1);
          _dummy.updateMatrix();
          tieInst.setMatrixAt(i, _dummy.matrix);

          const rx = -tp.fz;
          const rz = tp.fx;
          _dummy.scale.set(1, 1, step + 0.14);
          [-1.08, 1.08].forEach((offset, railSide) => {
            _dummy.position.set(tp.x + rx * offset, baseY + 0.2, tp.z + rz * offset);
            _dummy.updateMatrix();
            railInst.setMatrixAt(i * 2 + railSide, _dummy.matrix);
          });
        }
        ballastInst.instanceMatrix.needsUpdate = true;
        tieInst.instanceMatrix.needsUpdate = true;
        railInst.instanceMatrix.needsUpdate = true;
        ballastInst.computeBoundingSphere();
        tieInst.computeBoundingSphere();
        railInst.computeBoundingSphere();
        targetGroup.add(ballastInst, tieInst, railInst);
        return { ballastInst, tieInst, railInst };
      }

      buildRailwayLoopMesh(EARTH_TRACK_SPEC, worldGroup, false);

      // 4 Railroad Highway Crossing Signs where Roads Cross the Track Loop
      const crossBeaconMat = new THREE.MeshStandardMaterial({
        color: 0xff2222,
        emissive: 0xff0000,
        emissiveIntensity: 1.6,
      });
      [
        { x: 256, z: 71, rotY: 0 },
        { x: -256, z: -31, rotY: Math.PI },
        { x: 31, z: -256, rotY: Math.PI / 2 },
        { x: 191, z: -256, rotY: Math.PI / 2 },
      ].forEach((rc) => {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 4.2, 8), steelMat);
        post.position.set(rc.x, 2.1, rc.z);
        const crossArm = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.24, 0.14), gantryRed);
        crossArm.position.set(rc.x, 3.6, rc.z);
        crossArm.rotation.y = rc.rotY;
        const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 6), crossBeaconMat);
        lamp.position.set(rc.x, 4.3, rc.z);
        worldGroup.add(post, crossArm, lamp);
      });

      // Helper so outer trees & hills stay cleanly outside all roads, railway & special zones
      function isInSpecialZone(x, z) {
        if (Math.abs(x) < 236 && Math.abs(z) < 236) return true; // Inside downtown grid
        if (Math.abs(Math.abs(x) - 256) < 16 && Math.abs(z) < 270) return true; // Track corridor
        if (Math.abs(Math.abs(z) - 256) < 16 && Math.abs(x) < 270) return true;
        if (x > 286 && x < 478 && z > -218 && z < 218) return true; // International Airport
        if (x > 14 && x < 68 && z > -2650 && z < -215) return true; // North Helipad + Extended Alpine Highway
        if (x > -310 && x < 390 && z > -3300 && z < -2580) return true; // Second Modern City: New Horizon City
        if (x > -482 && x < -200 && z > -195 && z < 135) return true; // Military Base + road
        if (x > 186 && x < 460 && z > -460 && z < -220) return true; // Space Center + highway
        if (Math.abs(z - 80) < 22 && x > 200 && x < 1850) return true; // Airport + Sea Bridge Highway
        if (Math.abs(z + 40) < 22 && x < -450 && x > -3320) return true; // Extended West Desert Highway
        if (Math.abs(x - 40) < 22 && z > 200 && z < 2320) return true; // Extended South Jungle Highway
        if (Math.abs(z - 520) < 24 && x > 30 && x < 720) return true; // Ellahabad Link Highway & Bridge
        if (x > 475 && x < 660 && z > 350 && z < 1120) return true; // Ravi Canal River
        if (x > 650 && x < 1280 && z > 370 && z < 995) return true; // Ellahabad City
        if (z > 350 && x > -1550 && x < 515) return true; // Massive Dense Jungle Biome
        if (x < -540 && z > -980 && z < 360) return true; // West Red-Rock Desert Canyon
        if (z < -560 && Math.abs(x) < 1500) return true; // North Alpine Snow Peaks
        if (x > 560 && z > -860 && z < 360) return true; // East Coastal Ocean Bay & Harbor Island
        return false;
      }

      // Instanced Outer Hills (1 draw call for massive 9.6km horizon!)
      const hillGeo = new THREE.ConeGeometry(54, 34, 7);
      const hillMat = new THREE.MeshStandardMaterial({ color: 0x3e8237, roughness: 0.94 });
      const hillMatrices = [];
      for (let i = 0; i < 48; i++) {
        const ang = (i / 48) * Math.PI * 2;
        const r = 2250 + (i % 5) * 125;
        const hx = Math.cos(ang) * r;
        const hz = Math.sin(ang) * r;
        if (isInSpecialZone(hx, hz)) continue;
        const s = 1.25 + (i % 5) * 0.45;
        _dummy.position.set(hx, 15 * s * 0.55, hz);
        _dummy.rotation.set(0, ang, 0);
        _dummy.scale.set(s * 2.1, s, s * 1.85);
        _dummy.updateMatrix();
        hillMatrices.push(_dummy.matrix.clone());
      }
      const hillInst = new THREE.InstancedMesh(hillGeo, hillMat, hillMatrices.length);
      hillMatrices.forEach((m, i) => hillInst.setMatrixAt(i, m));
      hillInst.instanceMatrix.needsUpdate = true;
      hillInst.computeBoundingSphere();
      worldGroup.add(hillInst);

      // Optimized Outer Perimeter Trees across Open World (60% reduced)
      for (let i = 0; i < 168; i++) {
        const ang = (i / 168) * Math.PI * 2 + (i % 3) * 0.03;
        const r = 620 + (i % 15) * 86;
        const tx = Math.cos(ang) * r;
        const tz = Math.sin(ang) * r;
        if (!isInSpecialZone(tx, tz)) {
          treePlacements.push({ x: tx, z: tz });
        }
      }

      const trunkGeo = new THREE.CylinderGeometry(0.32, 0.5, 2.8, 7);
      trunkGeo.translate(0, 1.4, 0);
      const canopyLowGeo = new THREE.ConeGeometry(2.4, 3.6, 7);
      canopyLowGeo.translate(0, 4.1, 0);
      const canopyTopGeo = new THREE.ConeGeometry(1.75, 2.9, 7);
      canopyTopGeo.translate(0, 5.9, 0);

      const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.92 });
      const canopyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });
      const foliagePalette = [
        new THREE.Color(0x2d8a3e),
        new THREE.Color(0x3a9d46),
        new THREE.Color(0x267534),
        new THREE.Color(0x47ad52),
      ];
      const cityTreeCells = new Map();
      treePlacements
        .filter((_, i) => i % 5 < 2)
        .forEach((tp, idx) => {
          const key = `${Math.floor(tp.x / 200)}_${Math.floor(tp.z / 200)}`;
          if (!cityTreeCells.has(key)) cityTreeCells.set(key, []);
          cityTreeCells.get(key).push({ tp, idx });
        });
      cityTreeCells.forEach((items) => {
        const cellGroup = new THREE.Group();
        const tInst = new THREE.InstancedMesh(trunkGeo, trunkMat, items.length);
        const cLowInst = new THREE.InstancedMesh(canopyLowGeo, canopyMat, items.length);
        const cTopInst = new THREE.InstancedMesh(canopyTopGeo, canopyMat, items.length);
        let sx = 0, sz = 0;
        items.forEach(({ tp, idx }, i) => {
          sx += tp.x;
          sz += tp.z;
          const s = 0.88 + ((idx * 37) % 30) * 0.01;
          _dummy.position.set(tp.x, 0, tp.z);
          _dummy.rotation.set(0, (idx * 1.7) % (Math.PI * 2), 0);
          _dummy.scale.set(s, s, s);
          _dummy.updateMatrix();
          tInst.setMatrixAt(i, _dummy.matrix);
          cLowInst.setMatrixAt(i, _dummy.matrix);
          cTopInst.setMatrixAt(i, _dummy.matrix);
          const tint = foliagePalette[idx % foliagePalette.length];
          cLowInst.setColorAt(i, tint);
          cTopInst.setColorAt(i, tint.clone().offsetHSL(0, 0, 0.05));
        });
        tInst.instanceMatrix.needsUpdate = true;
        cLowInst.instanceMatrix.needsUpdate = true;
        cTopInst.instanceMatrix.needsUpdate = true;
        cLowInst.instanceColor.needsUpdate = true;
        cTopInst.instanceColor.needsUpdate = true;
        tInst.computeBoundingSphere();
        cLowInst.computeBoundingSphere();
        cTopInst.computeBoundingSphere();
        cellGroup.add(tInst, cLowInst, cTopInst);
        worldGroup.add(cellGroup);
        registerDistanceCull(cellGroup, sx / items.length, sz / items.length, 115, 0, true);
      });

      // -----------------------------------------------------------------------
      // 4G. Massive South Jungle Expedition Highway & Dense Jungle Biome
      //     (X = -1500..+500, Z = 380..2350) with River, Temple, Instanced
      //     Tropical Trees, 5 Animated Campfires & Tribe Huts
      // -----------------------------------------------------------------------
      const JUNGLE_BOUNDS = { minX: -1500, maxX: 500, minZ: 380, maxZ: 2350 };
      const jungleGroup = new THREE.Group();
      worldGroup.add(jungleGroup);

      // Extended South Jungle Highway connecting Downtown (X=40, Z=207) -> Deep Jungle Outpost (X=40, Z=2280)
      const jungleHighway = new THREE.Mesh(new THREE.PlaneGeometry(14, 2073), roadMatNS);
      jungleHighway.rotation.x = -Math.PI / 2;
      jungleHighway.position.set(40, 0.045, 1243.5);
      jungleHighway.receiveShadow = true;
      jungleGroup.add(jungleHighway);

      const trailheadPad = new THREE.Mesh(
        new THREE.CylinderGeometry(18, 19, 0.14, 20),
        concreteMat
      );
      trailheadPad.position.set(40, 0.06, 540);
      trailheadPad.receiveShadow = true;
      jungleGroup.add(trailheadPad);

      function makeJungleFloorTexture() {
        const c = document.createElement('canvas');
        c.width = 256;
        c.height = 256;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#1f4d27';
        ctx.fillRect(0, 0, 256, 256);
        for (let i = 0; i < 3600; i++) {
          const x = (i * 89) % 256;
          const y = (i * 151) % 256;
          ctx.fillStyle =
            i % 4 === 0
              ? '#183d1f'
              : i % 4 === 1
              ? '#2a5f2f'
              : i % 4 === 2
              ? '#364a22'
              : '#143318';
          ctx.fillRect(x, y, 2 + (i % 3), 2 + ((i >> 1) % 3));
        }
        const tex = canvasToTexture(c, { repeat: true });
        tex.repeat.set(145, 96);
        return tex;
      }

      const jungleFloorMat = new THREE.MeshStandardMaterial({
        map: makeJungleFloorTexture(),
        roughness: 0.96,
      });
      const jungleFloor = new THREE.Mesh(new THREE.PlaneGeometry(2000, 1970), jungleFloorMat);
      jungleFloor.rotation.x = -Math.PI / 2;
      jungleFloor.position.set(-500, 0.025, 1365);
      jungleFloor.receiveShadow = true;
      jungleGroup.add(jungleFloor);

      // Jungle River cutting East-West at Z = 835 + Timber Bridge at X = 40 (feeds Ravi Canal)
      const riverMat = new THREE.MeshStandardMaterial({
        color: 0x0e7490,
        roughness: 0.18,
        metalness: 0.35,
      });
      const jungleRiver = new THREE.Mesh(new THREE.PlaneGeometry(1220, 36), riverMat);
      jungleRiver.rotation.x = -Math.PI / 2;
      jungleRiver.position.set(-100, 0.032, 835);
      jungleGroup.add(jungleRiver);

      const riverBridgeMat = new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.88 });
      const riverBridgeDeck = new THREE.Mesh(
        new THREE.BoxGeometry(14, 0.16, 40),
        riverBridgeMat
      );
      riverBridgeDeck.position.set(40, 0.06, 835);
      riverBridgeDeck.receiveShadow = true;
      jungleGroup.add(riverBridgeDeck);

      // West Jungle Timber Safari Bridge & Dirt Safari Loop Trails (X = -380..40, Z = 580..1240)
      const westRiverBridge = new THREE.Mesh(new THREE.BoxGeometry(12, 0.16, 40), riverBridgeMat);
      westRiverBridge.position.set(-380, 0.06, 835);
      westRiverBridge.receiveShadow = true;
      jungleGroup.add(westRiverBridge);

      const dirtTrailMat = new THREE.MeshStandardMaterial({ color: 0x5b4228, roughness: 0.96 });
      [
        { w: 432, d: 11, x: -170, z: 580 },
        { w: 432, d: 11, x: -170, z: 1240 },
        { w: 11, d: 672, x: -380, z: 910 },
      ].forEach((dt) => {
        const trail = new THREE.Mesh(new THREE.PlaneGeometry(dt.w, dt.d), dirtTrailMat);
        trail.rotation.x = -Math.PI / 2;
        trail.position.set(dt.x, 0.036, dt.z);
        trail.receiveShadow = true;
        jungleGroup.add(trail);
      });

      // Ancient Stepped Stone Jungle Temple Ruin (-145, Z = 690)
      const templeStoneMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.92 });
      const mossStoneMat = new THREE.MeshStandardMaterial({ color: 0x3f6212, roughness: 0.94 });
      const templeGroup = new THREE.Group();
      templeGroup.position.set(-145, 0.05, 690);
      [
        { w: 28, h: 1.8, d: 28, y: 0.9, mat: templeStoneMat },
        { w: 20, h: 1.8, d: 20, y: 2.7, mat: mossStoneMat },
        { w: 12, h: 2.0, d: 12, y: 4.6, mat: templeStoneMat },
        { w: 6.5, h: 2.4, d: 6.5, y: 6.8, mat: mossStoneMat },
      ].forEach((tier) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(tier.w, tier.h, tier.d), tier.mat);
        m.position.y = tier.y;
        m.castShadow = true;
        m.receiveShadow = true;
        templeGroup.add(m);
      });
      jungleGroup.add(templeGroup);
      registerDistanceCull(templeGroup, -145, 690, 45, 0, false);
      colliders.push({ minX: -158, maxX: -132, minZ: 677, maxZ: 703, maxY: 9.0 });

      // 5 Tribe Campgrounds with Animated Campfires, Bamboo Huts & Carved Totems
      const JUNGLE_CAMPS = [
        { x: -240, z: 560 },
        { x: 220, z: 620 },
        { x: -360, z: 940 },
        { x: 290, z: 980 },
        { x: 15, z: 1140 },
      ];
      const campFires = [];
      const bambooMat = new THREE.MeshStandardMaterial({ color: 0xa16207, roughness: 0.88 });
      const thatchMat = new THREE.MeshStandardMaterial({ color: 0x854d0e, roughness: 0.94 });
      const charredLogMat = new THREE.MeshStandardMaterial({ color: 0x292524, roughness: 0.95 });
      const flameOuterMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });
      const flameInnerMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
      const emberMat = new THREE.MeshStandardMaterial({
        color: 0xdc2626,
        emissive: 0xea580c,
        emissiveIntensity: 2.2,
      });

      JUNGLE_CAMPS.forEach((camp, cIdx) => {
        const cg = new THREE.Group();
        cg.position.set(camp.x, 0.04, camp.z);

        // Campfire stone ring + crossed logs + ember pit + 2 flame cones
        const ringStones = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.22, 6, 10), templeStoneMat);
        ringStones.rotation.x = Math.PI / 2;
        ringStones.position.y = 0.16;
        const emberBed = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.95, 0.14, 10), emberMat);
        emberBed.position.y = 0.08;
        cg.add(ringStones, emberBed);

        for (let l = 0; l < 4; l++) {
          const log = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 1.8, 6), charredLogMat);
          log.position.y = 0.28;
          log.rotation.z = Math.PI / 2 - 0.32;
          log.rotation.y = (l * Math.PI) / 4;
          cg.add(log);
        }

        const flameOuter = new THREE.Mesh(new THREE.ConeGeometry(0.65, 2.2, 7), flameOuterMat);
        flameOuter.position.y = 1.15;
        const flameInner = new THREE.Mesh(new THREE.ConeGeometry(0.36, 1.5, 6), flameInnerMat);
        flameInner.position.y = 0.95;
        cg.add(flameOuter, flameInner);

        let fireLight = null;
        if (cIdx < 3) {
          fireLight = new THREE.PointLight(0xff7722, 4.2, 26, 1.8);
          fireLight.position.set(0, 2.2, 0);
          cg.add(fireLight);
        }
        campFires.push({ flameOuter, flameInner, fireLight, phase: cIdx * 1.3 });

        // 2 Composite Bamboo Tribe Huts flanking campfire
        [
          { dx: -7.5, dz: -5.5, rot: 0.6 },
          { dx: 7.5, dz: -4.5, rot: -0.7 },
        ].forEach((hut) => {
          const hg = new THREE.Group();
          hg.position.set(hut.dx, 0, hut.dz);
          hg.rotation.y = hut.rot;
          const wall = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.5, 2.8, 8), bambooMat);
          wall.position.y = 1.4;
          wall.castShadow = true;
          const roof = new THREE.Mesh(new THREE.ConeGeometry(3.2, 2.4, 8), thatchMat);
          roof.position.y = 3.9;
          roof.castShadow = true;
          hg.add(wall, roof);
          cg.add(hg);
          colliders.push({
            minX: camp.x + hut.dx - 2.3,
            maxX: camp.x + hut.dx + 2.3,
            minZ: camp.z + hut.dz - 2.3,
            maxZ: camp.z + hut.dz + 2.3,
            maxY: 5.5,
          });
        });

        // Carved Wooden Tribe Totem Pole
        const totem = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.52, 5.2, 7), bambooMat);
        totem.position.set(0, 2.6, -7.8);
        const totemMask = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.9, 0.6), thatchMat);
        totemMask.position.set(0, 4.2, -7.6);
        cg.add(totem, totemMask);

        jungleGroup.add(cg);
        registerDistanceCull(cg, camp.x, camp.z, 40, 0, false);
      });

      // 680 Instanced Tropical Jungle Trees (4 draw calls) + Local Jungle Colliders
      const jungleTreeColliders = [];
      const jTreePositions = [];
      let jSeed = 1337;
      const nextJHash = () => {
        jSeed = (jSeed * 1664525 + 1013904223) >>> 0;
        return jSeed / 4294967296;
      };
      let attempts = 0;
      while (jTreePositions.length < 300 && attempts < 1950) {
        attempts++;
        const tx = -1420 + nextJHash() * 1885;
        const tz = 394 + nextJHash() * 1900;
        if (Math.abs(tx - 40) < 16 && tz < 2310) continue; // Keep extended jungle highway clear
        if (Math.abs(tz - 520) < 22 && tx > 20) continue; // Keep Ellahabad link highway clear
        if (Math.abs(tz - 835) < 24) continue; // Keep jungle river clear
        if (tx > -398 && tx < 56 && (Math.abs(tz - 580) < 12 || Math.abs(tz - 1240) < 12)) continue;
        if (Math.abs(tx + 380) < 12 && tz > 565 && tz < 1255) continue;
        if (Math.abs(tx + 145) < 24 && Math.abs(tz - 690) < 24) continue; // Keep temple clear
        let nearCamp = false;
        for (let c = 0; c < JUNGLE_CAMPS.length; c++) {
          if (Math.hypot(tx - JUNGLE_CAMPS[c].x, tz - JUNGLE_CAMPS[c].z) < 18) {
            nearCamp = true;
            break;
          }
        }
        if (nearCamp) continue;
        const scale = 1.05 + nextJHash() * 0.95;
        jTreePositions.push({ x: tx, z: tz, scale, rot: nextJHash() * Math.PI * 2 });
        jungleTreeColliders.push({ x: tx, z: tz, r: 0.68 * scale });
      }

      const jTrunkGeo = new THREE.CylinderGeometry(0.42, 0.78, 7.2, 7);
      jTrunkGeo.translate(0, 3.6, 0);
      const jCrownLowGeo = new THREE.DodecahedronGeometry(3.5, 0);
      jCrownLowGeo.scale(1.25, 0.55, 1.25);
      jCrownLowGeo.translate(0, 7.4, 0);
      const jCrownTopGeo = new THREE.DodecahedronGeometry(2.4, 0);
      jCrownTopGeo.scale(1.15, 0.58, 1.15);
      jCrownTopGeo.translate(0, 9.2, 0);
      const jFernGeo = new THREE.ConeGeometry(1.75, 1.25, 6);
      jFernGeo.translate(0, 0.55, 0);
      const jBushGeo = new THREE.DodecahedronGeometry(1.45, 0);
      jBushGeo.scale(1.25, 0.72, 1.25);
      jBushGeo.translate(0, 0.68, 0);

      const jTrunkMat = new THREE.MeshStandardMaterial({ color: 0x4b331d, roughness: 0.95 });
      const jLeafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86 });
      const jungleFoliagePalette = [
        new THREE.Color(0x15803d),
        new THREE.Color(0x166534),
        new THREE.Color(0x22c55e),
        new THREE.Color(0x4d7c0f),
      ];
      const jTreeCells = new Map();
      jTreePositions.forEach((tp, idx) => {
        const key = `${Math.floor(tp.x / 260)}_${Math.floor(tp.z / 260)}`;
        if (!jTreeCells.has(key)) jTreeCells.set(key, []);
        jTreeCells.get(key).push({ tp, idx });
      });
      jTreeCells.forEach((items) => {
        const cellGroup = new THREE.Group();
        const jtInst = new THREE.InstancedMesh(jTrunkGeo, jTrunkMat, items.length);
        const jcLowInst = new THREE.InstancedMesh(jCrownLowGeo, jLeafMat, items.length);
        const jcTopInst = new THREE.InstancedMesh(jCrownTopGeo, jLeafMat, items.length);
        const jfInst = new THREE.InstancedMesh(jFernGeo, jLeafMat, items.length);
        let sx = 0, sz = 0;
        items.forEach(({ tp, idx }, i) => {
          sx += tp.x;
          sz += tp.z;
          _dummy.position.set(tp.x, 0, tp.z);
          _dummy.rotation.set(0, tp.rot, 0);
          _dummy.scale.set(tp.scale, tp.scale, tp.scale);
          _dummy.updateMatrix();
          jtInst.setMatrixAt(i, _dummy.matrix);
          jcLowInst.setMatrixAt(i, _dummy.matrix);
          jcTopInst.setMatrixAt(i, _dummy.matrix);
          _dummy.position.set(tp.x + Math.cos(tp.rot) * 1.4, 0, tp.z + Math.sin(tp.rot) * 1.4);
          _dummy.scale.set(tp.scale * 0.8, tp.scale * 0.8, tp.scale * 0.8);
          _dummy.updateMatrix();
          jfInst.setMatrixAt(i, _dummy.matrix);

          const cTint = jungleFoliagePalette[idx % jungleFoliagePalette.length];
          jcLowInst.setColorAt(i, cTint);
          jcTopInst.setColorAt(i, cTint.clone().offsetHSL(0.01, 0, 0.06));
          jfInst.setColorAt(i, cTint.clone().offsetHSL(-0.02, 0.05, 0.04));
        });
        [jtInst, jcLowInst, jcTopInst, jfInst].forEach((inst) => {
          inst.instanceMatrix.needsUpdate = true;
          if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
          inst.computeBoundingSphere();
        });
        cellGroup.add(jtInst, jcLowInst, jcTopInst, jfInst);
        jungleGroup.add(cellGroup);
        registerDistanceCull(cellGroup, sx / items.length, sz / items.length, 145, 0, true);
      });

      // Spatially Chunked Dense Jungle Undergrowth Bushes (~300 bushes)
      const jBushCells = new Map();
      for (let i = 0; i < 300; i++) {
        const bx = -1400 + nextJHash() * 1850;
        const bz = 400 + nextJHash() * 1880;
        if (Math.abs(bx - 40) < 16 && bz < 2310) continue;
        if (Math.abs(bz - 520) < 20 && bx > 20) continue;
        if (Math.abs(bz - 835) < 22) continue;
        if (bx > -395 && bx < 52 && (Math.abs(bz - 580) < 11 || Math.abs(bz - 1240) < 11)) continue;
        if (Math.abs(bx + 380) < 11 && bz > 565 && bz < 1255) continue;
        const bs = 0.75 + nextJHash() * 1.15;
        const key = `${Math.floor(bx / 260)}_${Math.floor(bz / 260)}`;
        if (!jBushCells.has(key)) jBushCells.set(key, []);
        jBushCells.get(key).push({ bx, bz, bs, rot: nextJHash() * Math.PI * 2, idx: i });
      }
      jBushCells.forEach((items) => {
        const cellGroup = new THREE.Group();
        const bInst = new THREE.InstancedMesh(jBushGeo, jLeafMat, items.length);
        let sx = 0, sz = 0;
        items.forEach((b, i) => {
          sx += b.bx;
          sz += b.bz;
          _dummy.position.set(b.bx, 0, b.bz);
          _dummy.rotation.set(0, b.rot, 0);
          _dummy.scale.set(b.bs, b.bs, b.bs);
          _dummy.updateMatrix();
          bInst.setMatrixAt(i, _dummy.matrix);
          bInst.setColorAt(i, jungleFoliagePalette[(b.idx + 1) % jungleFoliagePalette.length]);
        });
        bInst.instanceMatrix.needsUpdate = true;
        if (bInst.instanceColor) bInst.instanceColor.needsUpdate = true;
        bInst.computeBoundingSphere();
        cellGroup.add(bInst);
        jungleGroup.add(cellGroup);
        registerDistanceCull(cellGroup, sx / items.length, sz / items.length, 135, 0, true);
      });

      // Spatially Chunked Mossy Jungle Boulders
      const rockGeo = new THREE.DodecahedronGeometry(1.45, 0);
      const rockCells = new Map();
      for (let i = 0; i < 82; i++) {
        const rx = -1380 + nextJHash() * 1840;
        const rz = 400 + nextJHash() * 1840;
        if (Math.abs(rx - 40) < 15 && rz < 2310) continue;
        if (Math.abs(rz - 520) < 18 && rx > 25) continue;
        if (Math.abs(rz - 835) < 20) continue;
        const rs = 0.7 + nextJHash() * 1.5;
        const rot = [nextJHash(), nextJHash(), nextJHash()];
        const key = `${Math.floor(rx / 300)}_${Math.floor(rz / 300)}`;
        if (!rockCells.has(key)) rockCells.set(key, []);
        rockCells.get(key).push({ rx, rz, rs, rot });
      }
      rockCells.forEach((items) => {
        const cellGroup = new THREE.Group();
        const rInst = new THREE.InstancedMesh(rockGeo, templeStoneMat, items.length);
        let sx = 0, sz = 0;
        items.forEach((r, idx) => {
          sx += r.rx;
          sz += r.rz;
          _dummy.position.set(r.rx, r.rs * 0.45, r.rz);
          _dummy.rotation.set(r.rot[0], r.rot[1], r.rot[2]);
          _dummy.scale.set(r.rs * 1.3, r.rs * 0.85, r.rs);
          _dummy.updateMatrix();
          rInst.setMatrixAt(idx, _dummy.matrix);
        });
        rInst.instanceMatrix.needsUpdate = true;
        rInst.computeBoundingSphere();
        cellGroup.add(rInst);
        jungleGroup.add(cellGroup);
        registerDistanceCull(cellGroup, sx / items.length, sz / items.length, 150, 0, true);
      });

      // -----------------------------------------------------------------------
      // 4H. Massive Outer Biomes: West Red-Rock Desert Canyon, North Alpine
      //     Snow Peaks & East Coastal Ocean Bay + Sea Bridge Harbor Island
      // -----------------------------------------------------------------------
      const DESERT_BOUNDS = { minX: -2600, maxX: -540, minZ: -950, maxZ: 360 };
      const desertSandMat = new THREE.MeshStandardMaterial({ color: 0xd99b52, roughness: 0.94 });
      const desertFloor = new THREE.Mesh(
        new THREE.PlaneGeometry(
          DESERT_BOUNDS.maxX - DESERT_BOUNDS.minX,
          DESERT_BOUNDS.maxZ - DESERT_BOUNDS.minZ
        ),
        desertSandMat
      );
      desertFloor.rotation.x = -Math.PI / 2;
      desertFloor.position.set(-1570, 0.022, -295);
      desertFloor.receiveShadow = true;
      worldGroup.add(desertFloor);

      // Extended West Desert Highway connecting Military Gate (X=-470) out to Far West Desert (-3250)
      const desertHwy = new THREE.Mesh(new THREE.PlaneGeometry(2780, 14), roadMatEW);
      desertHwy.rotation.x = -Math.PI / 2;
      desertHwy.position.set(-1860, 0.045, -40);
      desertHwy.receiveShadow = true;
      worldGroup.add(desertHwy);

      // Desert Airstrip (-1420, -280)
      const desertStrip = new THREE.Mesh(new THREE.BoxGeometry(260, 0.12, 22), concreteMat);
      desertStrip.position.set(-1420, 0.05, -280);
      desertStrip.receiveShadow = true;
      worldGroup.add(desertStrip);

      // Spatially Chunked Red-Rock Canyon Mesas
      const mesaGeo = new THREE.CylinderGeometry(9, 14, 18, 7);
      const mesaMat = new THREE.MeshStandardMaterial({ color: 0xb4532a, roughness: 0.9 });
      const mesaCells = new Map();
      for (let i = 0; i < 48; i++) {
        let mx = -640 - ((i * 217) % 1840);
        let mz = -860 + ((i * 313) % 1140);
        if (Math.abs(mz + 40) < 42) mz += mz < -40 ? -55 : 55;
        if (Math.abs(mx + 1420) < 165 && Math.abs(mz + 280) < 45) mz += 85;
        const ms = 0.8 + (i % 5) * 0.45;
        const mh = 18 * ms;
        const key = `${Math.floor(mx / 420)}_${Math.floor(mz / 420)}`;
        if (!mesaCells.has(key)) mesaCells.set(key, []);
        mesaCells.get(key).push({ mx, mz, ms, mh, rot: i * 0.7 });
        colliders.push({
          minX: mx - 11 * ms,
          maxX: mx + 11 * ms,
          minZ: mz - 11 * ms,
          maxZ: mz + 11 * ms,
          maxY: mh + 1,
        });
      }
      mesaCells.forEach((items) => {
        const cellGroup = new THREE.Group();
        const mInst = new THREE.InstancedMesh(mesaGeo, mesaMat, items.length);
        let sx = 0, sz = 0;
        items.forEach((m, idx) => {
          sx += m.mx;
          sz += m.mz;
          _dummy.position.set(m.mx, m.mh * 0.5, m.mz);
          _dummy.rotation.set(0, m.rot, 0);
          _dummy.scale.set(m.ms * 1.35, m.ms, m.ms * 1.1);
          _dummy.updateMatrix();
          mInst.setMatrixAt(idx, _dummy.matrix);
        });
        mInst.instanceMatrix.needsUpdate = true;
        mInst.computeBoundingSphere();
        cellGroup.add(mInst);
        worldGroup.add(cellGroup);
        registerDistanceCull(cellGroup, sx / items.length, sz / items.length, 320, 0, false);
      });

      // North Alpine Snow Peaks Biome (Z = -2550 .. -560)
      const SNOW_BOUNDS = { minX: -1450, maxX: 1100, minZ: -2550, maxZ: -560 };
      const snowFloor = new THREE.Mesh(
        new THREE.PlaneGeometry(2550, 1990),
        new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.88 })
      );
      snowFloor.rotation.x = -Math.PI / 2;
      snowFloor.position.set(-175, 0.022, -1555);
      snowFloor.receiveShadow = true;
      worldGroup.add(snowFloor);

      // Extended North Alpine Express Highway connecting Downtown (Z=-335) -> New Horizon City (Z=-2620)
      const alpineHwy = new THREE.Mesh(new THREE.PlaneGeometry(14, 2285), roadMatNS);
      alpineHwy.rotation.x = -Math.PI / 2;
      alpineHwy.position.set(40, 0.045, -1477.5);
      alpineHwy.receiveShadow = true;
      worldGroup.add(alpineHwy);

      // Mountain Summit Pad (X=40, Z=-1680)
      const alpinePad = new THREE.Mesh(new THREE.CylinderGeometry(24, 26, 0.28, 20), concreteMat);
      alpinePad.position.set(40, 0.14, -1680);
      alpinePad.receiveShadow = true;
      worldGroup.add(alpinePad);

      // Spatially Chunked Alpine Snow Mountain Peaks
      const peakGeo = new THREE.ConeGeometry(28, 62, 6);
      const peakMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.78 });
      const peakCells = new Map();
      for (let i = 0; i < 65; i++) {
        let px = -1360 + ((i * 293) % 2360);
        const pz = -680 - ((i * 227) % 1760);
        if (Math.abs(px - 40) < 62) px += px < 40 ? -85 : 85;
        const ps = 0.85 + (i % 5) * 0.42;
        const ph = 62 * ps;
        const key = `${Math.floor(px / 440)}_${Math.floor(pz / 440)}`;
        if (!peakCells.has(key)) peakCells.set(key, []);
        peakCells.get(key).push({ px, pz, ps, ph, rot: i * 0.5 });
        colliders.push({
          minX: px - 22 * ps,
          maxX: px + 22 * ps,
          minZ: pz - 22 * ps,
          maxZ: pz + 22 * ps,
          maxY: ph,
        });
      }
      peakCells.forEach((items) => {
        const cellGroup = new THREE.Group();
        const pInst = new THREE.InstancedMesh(peakGeo, peakMat, items.length);
        let sx = 0, sz = 0;
        items.forEach((p, idx) => {
          sx += p.px;
          sz += p.pz;
          _dummy.position.set(p.px, p.ph * 0.5, p.pz);
          _dummy.rotation.set(0, p.rot, 0);
          _dummy.scale.set(p.ps * 1.4, p.ps, p.ps * 1.4);
          _dummy.updateMatrix();
          pInst.setMatrixAt(idx, _dummy.matrix);
        });
        pInst.instanceMatrix.needsUpdate = true;
        pInst.computeBoundingSphere();
        cellGroup.add(pInst);
        worldGroup.add(cellGroup);
        registerDistanceCull(cellGroup, sx / items.length, sz / items.length, 340, 0, false);
      });

      // East Coastal Ocean Bay, Long Sea Causeway Bridge & Harbor Island
      const OCEAN_BOUNDS = { minX: 560, maxX: 2750, minZ: -820, maxZ: 360 };
      const oceanBay = new THREE.Mesh(
        new THREE.PlaneGeometry(2190, 1180),
        new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.15, metalness: 0.42 })
      );
      oceanBay.rotation.x = -Math.PI / 2;
      oceanBay.position.set(1655, 0.03, -230);
      worldGroup.add(oceanBay);

      // Sea Causeway Bridge (X = 480 .. 1580, Z = 80, Y = 2.4)
      const SEA_BRIDGE = { startX: 480, endX: 1580, z: 80, halfW: 8.5, height: 2.4 };
      const seaBridgeDeck = new THREE.Mesh(
        new THREE.BoxGeometry(SEA_BRIDGE.endX - SEA_BRIDGE.startX, 0.6, SEA_BRIDGE.halfW * 2),
        concreteMat
      );
      seaBridgeDeck.position.set((SEA_BRIDGE.startX + SEA_BRIDGE.endX) * 0.5, SEA_BRIDGE.height - 0.3, SEA_BRIDGE.z);
      seaBridgeDeck.receiveShadow = true;
      worldGroup.add(seaBridgeDeck);

      const seaBridgeAsphalt = new THREE.Mesh(
        new THREE.PlaneGeometry(SEA_BRIDGE.endX - SEA_BRIDGE.startX, 14),
        roadMatEW
      );
      seaBridgeAsphalt.rotation.x = -Math.PI / 2;
      seaBridgeAsphalt.position.set((SEA_BRIDGE.startX + SEA_BRIDGE.endX) * 0.5, SEA_BRIDGE.height + 0.04, SEA_BRIDGE.z);
      worldGroup.add(seaBridgeAsphalt);

      // Suspension Towers along Sea Bridge
      const bridgeArchMat = new THREE.MeshStandardMaterial({
        color: 0xe11d48,
        metalness: 0.6,
        roughness: 0.3,
      });
      [760, 1060, 1360].forEach((bx) => {
        const pylonL = new THREE.Mesh(new THREE.BoxGeometry(2.2, 26, 2.2), bridgeArchMat);
        pylonL.position.set(bx, 13, SEA_BRIDGE.z - SEA_BRIDGE.halfW);
        const pylonR = pylonL.clone();
        pylonR.position.z = SEA_BRIDGE.z + SEA_BRIDGE.halfW;
        const bar = new THREE.Mesh(new THREE.BoxGeometry(2.0, 2.0, SEA_BRIDGE.halfW * 2 + 2), bridgeArchMat);
        bar.position.set(bx, 22, SEA_BRIDGE.z);
        worldGroup.add(pylonL, pylonR, bar);
      });

      // Harbor Island (X = 1660, Z = 80, radius = 240, Y = 2.4) + Coastal Lighthouse
      const HARBOR_ISLAND = { x: 1660, z: 80, radius: 240, y: 2.4 };
      const harborGroup = new THREE.Group();
      const harborSand = new THREE.Mesh(
        new THREE.CylinderGeometry(HARBOR_ISLAND.radius, HARBOR_ISLAND.radius + 18, 2.4, 32),
        desertSandMat
      );
      harborSand.position.set(HARBOR_ISLAND.x, 1.2, HARBOR_ISLAND.z);
      harborSand.receiveShadow = true;
      const harborPlaza = new THREE.Mesh(
        new THREE.CylinderGeometry(165, 165, 0.14, 28),
        concreteMat
      );
      harborPlaza.position.set(HARBOR_ISLAND.x, HARBOR_ISLAND.y + 0.02, HARBOR_ISLAND.z);
      harborPlaza.receiveShadow = true;
      harborGroup.add(harborSand, harborPlaza);

      const lighthouseBase = new THREE.Mesh(
        new THREE.CylinderGeometry(4.2, 6.4, 36, 12),
        new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.55 })
      );
      lighthouseBase.position.set(HARBOR_ISLAND.x + 110, HARBOR_ISLAND.y + 18, HARBOR_ISLAND.z - 80);
      const lighthouseBeacon = new THREE.Mesh(
        new THREE.SphereGeometry(3.6, 12, 10),
        new THREE.MeshBasicMaterial({ color: 0xfacc15 })
      );
      lighthouseBeacon.position.set(HARBOR_ISLAND.x + 110, HARBOR_ISLAND.y + 38, HARBOR_ISLAND.z - 80);
      harborGroup.add(lighthouseBase, lighthouseBeacon);
      worldGroup.add(harborGroup);
      registerDistanceCull(harborGroup, HARBOR_ISLAND.x, HARBOR_ISLAND.z, 290, 0, false);
      colliders.push({
        minX: HARBOR_ISLAND.x + 110 - 6.4,
        maxX: HARBOR_ISLAND.x + 110 + 6.4,
        minZ: HARBOR_ISLAND.z - 80 - 6.4,
        maxZ: HARBOR_ISLAND.z - 80 + 6.4,
        maxY: 42,
      });

      // -----------------------------------------------------------------------
      // 4H-B. Second Modern Metropolis: New Horizon City (Z = -3260..-2620)
      //       Connected ~3 km North via Extended North Express Highway (X = 40)
      // -----------------------------------------------------------------------
      const NEW_HORIZON_BOUNDS = { minX: -280, maxX: 360, minZ: -3260, maxZ: -2620 };
      const nhGroup = new THREE.Group();
      worldGroup.add(nhGroup);

      const nhCityBaseMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.88 });
      const nhCitySlab = new THREE.Mesh(new THREE.PlaneGeometry(640, 640), nhCityBaseMat);
      nhCitySlab.rotation.x = -Math.PI / 2;
      nhCitySlab.position.set(40, 0.032, -2940);
      nhCitySlab.receiveShadow = true;
      nhGroup.add(nhCitySlab);

      const nhRoadXs = [-200, -80, 40, 160, 280];
      const nhRoadZs = [-3180, -3060, -2940, -2820, -2700];
      nhRoadXs.forEach((rx) => {
        const rd = new THREE.Mesh(new THREE.PlaneGeometry(14, 614), roadMatNS);
        rd.rotation.x = -Math.PI / 2;
        rd.position.set(rx, 0.052, -2940);
        rd.receiveShadow = true;
        nhGroup.add(rd);
      });
      nhRoadZs.forEach((rz) => {
        const rd = new THREE.Mesh(new THREE.PlaneGeometry(614, 14), roadMatEW);
        rd.rotation.x = -Math.PI / 2;
        rd.rotation.z = Math.PI / 2;
        rd.position.set(40, 0.054, rz);
        rd.receiveShadow = true;
        nhGroup.add(rd);
      });

      // New Horizon City Helipad Plaza (280, -2700)
      const nhHeliPad = new THREE.Mesh(new THREE.CylinderGeometry(16, 17, 0.22, 20), concreteMat);
      nhHeliPad.position.set(280, 0.12, -2700);
      nhGroup.add(nhHeliPad);
      const nhHeliRing = new THREE.Mesh(
        new THREE.RingGeometry(11, 13, 24),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide })
      );
      nhHeliRing.rotation.x = -Math.PI / 2;
      nhHeliRing.position.set(280, 0.25, -2700);
      nhGroup.add(nhHeliRing);

      // Spatially Chunked Skyscrapers, Glass Towers & Streetlights in New Horizon City
      const nhChunks = new Map();
      const getNhChunk = (x, z) => {
        const key = `${x < 40 ? 'W' : 'E'}_${z < -2940 ? 'N' : 'S'}`;
        if (!nhChunks.has(key)) {
          nhChunks.set(key, { group: new THREE.Group(), cx: x < 40 ? -120 : 200, cz: z < -2940 ? -3100 : -2780 });
        }
        return nhChunks.get(key).group;
      };
      const nhTowerMats = [
        new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.55, roughness: 0.32 }),
        new THREE.MeshStandardMaterial({ color: 0x0f3b5c, metalness: 0.62, roughness: 0.26 }),
        new THREE.MeshStandardMaterial({ color: 0x312e81, metalness: 0.48, roughness: 0.34 }),
        new THREE.MeshStandardMaterial({ color: 0x3f3f46, metalness: 0.42, roughness: 0.44 }),
      ];
      const nhGlassBandMat = new THREE.MeshStandardMaterial({
        color: 0xbae6fd,
        emissive: 0x0284c7,
        emissiveIntensity: 0.55,
        metalness: 0.72,
        roughness: 0.2,
      });
      const nhLampGlowMat = new THREE.MeshStandardMaterial({
        color: 0xfef3c7,
        emissive: 0xfbbf24,
        emissiveIntensity: 2.2,
      });

      const nhBlockXs = [-140, -20, 100, 220];
      const nhBlockZs = [-3120, -3000, -2880, -2760];
      nhBlockXs.forEach((bx, bi) => {
        nhBlockZs.forEach((bz, bj) => {
          const chunk = getNhChunk(bx, bz);
          const pad = new THREE.Mesh(sharedUnitBox, concreteMat);
          pad.scale.set(92, 0.22, 92);
          pad.position.set(bx, 0.11, bz);
          pad.receiveShadow = true;
          chunk.add(pad);

          const towersInBlock = (bi + bj) % 2 === 0
            ? [{ ox: -20, oz: -18, w: 26, d: 26, h: 36 + ((bi * 7 + bj * 11) % 24) }, { ox: 20, oz: 18, w: 24, d: 24, h: 24 + ((bi * 5 + bj * 9) % 18) }]
            : [{ ox: 0, oz: 0, w: 36, d: 34, h: 30 + ((bi * 13 + bj * 7) % 28) }];

          towersInBlock.forEach((tw, ti) => {
            const tx = bx + tw.ox;
            const tz = bz + tw.oz;
            const mat = nhTowerMats[(bi + bj + ti) % nhTowerMats.length];
            const mesh = new THREE.Mesh(sharedUnitBox, mat);
            mesh.scale.set(tw.w, tw.h, tw.d);
            mesh.position.set(tx, tw.h * 0.5 + 0.18, tz);
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            chunk.add(mesh);

            const crown = new THREE.Mesh(sharedUnitBox, nhGlassBandMat);
            crown.scale.set(tw.w * 0.84, 1.4, tw.d * 0.84);
            crown.position.set(tx, tw.h + 0.8, tz);
            chunk.add(crown);

            if (tw.h > 40) {
              const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.65, 9, 6), steelMat);
              spire.position.set(tx, tw.h + 5.5, tz);
              chunk.add(spire);
            }

            colliders.push({
              minX: tx - tw.w * 0.5,
              maxX: tx + tw.w * 0.5,
              minZ: tz - tw.d * 0.5,
              maxZ: tz + tw.d * 0.5,
              maxY: tw.h + 2,
            });
          });
        });
      });

      // Streetlights lining New Horizon City avenues
      nhRoadXs.forEach((rx) => {
        [-3120, -3000, -2880, -2760].forEach((lz, li) => {
          const chunk = getNhChunk(rx, lz);
          const side = li % 2 === 0 ? -8.5 : 8.5;
          const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 6.4, 6), steelMat);
          pole.position.set(rx + side, 3.2, lz);
          const arm = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.14, 0.14), steelMat);
          arm.position.set(rx + side - Math.sign(side) * 0.7, 6.3, lz);
          const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.16, 0.34), nhLampGlowMat);
          bulb.position.set(rx + side - Math.sign(side) * 1.35, 6.18, lz);
          chunk.add(pole, arm, bulb);
        });
      });
      nhChunks.forEach((ch) => {
        nhGroup.add(ch.group);
        registerDistanceCull(ch.group, ch.cx, ch.cz, 240, 0, false);
      });

      // -----------------------------------------------------------------------
      // 4I. Ravi Canal River, Ellahabad GT Link Highway & Grand Highway Bridge
      // -----------------------------------------------------------------------
      const RAVI_RIVER = { minX: 485, maxX: 655, minZ: 355, maxZ: 1100 };
      const ELLAHABAD_BOUNDS = { minX: 660, maxX: 1260, minZ: 380, maxZ: 980 };
      const ELLAHABAD_BRIDGE = {
        rampStartX: 450,
        deckStartX: 486,
        deckEndX: 664,
        rampEndX: 700,
        z: 520,
        height: 7.4,
        halfW: 7.4,
      };

      const ellahabadBridgeGroup = new THREE.Group();
      worldGroup.add(ellahabadBridgeGroup);

      // Dedicated aligned asphalt road materials for Ellahabad & GT Highway
      const ellahabadRoadMatEW = new THREE.MeshStandardMaterial({
        map: asphaltBaseTex.clone(),
        roughness: 0.74,
        metalness: 0.08,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      ellahabadRoadMatEW.map.needsUpdate = true;
      ellahabadRoadMatEW.map.repeat.set(1, 24);

      const ellahabadRoadMatNS = new THREE.MeshStandardMaterial({
        map: asphaltBaseTex.clone(),
        roughness: 0.74,
        metalness: 0.08,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      ellahabadRoadMatNS.map.needsUpdate = true;
      ellahabadRoadMatNS.map.repeat.set(1, 22);

      // Ravi Canal River separating Jungle/Downtown from Ellahabad City
      const raviCanal = new THREE.Mesh(
        new THREE.PlaneGeometry(RAVI_RIVER.maxX - RAVI_RIVER.minX, RAVI_RIVER.maxZ - RAVI_RIVER.minZ),
        riverMat
      );
      raviCanal.rotation.x = -Math.PI / 2;
      raviCanal.position.set(
        (RAVI_RIVER.minX + RAVI_RIVER.maxX) * 0.5,
        0.032,
        (RAVI_RIVER.minZ + RAVI_RIVER.maxZ) * 0.5
      );
      worldGroup.add(raviCanal);

      const pakBrickTex = makePakBrickTexture();
      pakBrickTex.repeat.set(4, 2);
      const pakBrickMat = new THREE.MeshStandardMaterial({ map: pakBrickTex, roughness: 0.88 });
      const canalSandMat = new THREE.MeshStandardMaterial({ color: 0xc2a378, roughness: 0.94 });

      // Canal brick embankments flanking Ravi River
      [RAVI_RIVER.minX - 2, RAVI_RIVER.maxX + 2].forEach((bx) => {
        const bank = new THREE.Mesh(
          new THREE.BoxGeometry(6, 0.45, RAVI_RIVER.maxZ - RAVI_RIVER.minZ),
          canalSandMat
        );
        bank.position.set(bx, 0.22, (RAVI_RIVER.minZ + RAVI_RIVER.maxZ) * 0.5);
        bank.receiveShadow = true;
        worldGroup.add(bank);
      });

      // GT Link Highway (Jungle Trailhead X=40 -> Bridge Ramp X=450 at Z=520)
      const ellahabadLinkHwy = new THREE.Mesh(new THREE.PlaneGeometry(14, 412), ellahabadRoadMatEW);
      ellahabadLinkHwy.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
      ellahabadLinkHwy.position.set(245, 0.048, ELLAHABAD_BRIDGE.z);
      ellahabadLinkHwy.receiveShadow = true;
      worldGroup.add(ellahabadLinkHwy);

      // Highway Junction Directional Sign at Trailhead (X=58, Z=509)
      const hwySignGroup = new THREE.Group();
      const hwySignTex = makeUrduEnglishSignTexture(
        'الہ آباد سٹی ⇦',
        'ELLAHABAD CITY  -->',
        '#065f46',
        '#facc15',
        '#ffffff'
      );
      const hwyPost = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 4.6, 8), steelMat);
      hwyPost.position.set(58, 2.3, 509);
      const hwyBoard = new THREE.Mesh(
        new THREE.BoxGeometry(5.6, 1.8, 0.22),
        new THREE.MeshStandardMaterial({ map: hwySignTex, roughness: 0.4 })
      );
      hwyBoard.position.set(58, 4.6, 509);
      hwySignGroup.add(hwyPost, hwyBoard);
      worldGroup.add(hwySignGroup);
      registerDistanceCull(hwySignGroup, 58, 509, 130, 0, false);

      // Grand Ellahabad Highway Bridge (X=450..700, Z=520, Y=7.4m)
      const eBridgeSpanLen = ELLAHABAD_BRIDGE.deckEndX - ELLAHABAD_BRIDGE.deckStartX;
      const eBridgeMidX = (ELLAHABAD_BRIDGE.deckStartX + ELLAHABAD_BRIDGE.deckEndX) * 0.5;
      const eBridgeMat = new THREE.MeshStandardMaterial({
        map: asphaltBaseTex.clone(),
        roughness: 0.72,
        metalness: 0.08,
      });
      eBridgeMat.map.needsUpdate = true;
      eBridgeMat.map.repeat.set(1, 18);

      const eSpanDeck = new THREE.Mesh(
        new THREE.BoxGeometry(eBridgeSpanLen, 0.85, ELLAHABAD_BRIDGE.halfW * 2),
        concreteMat
      );
      eSpanDeck.position.set(eBridgeMidX, ELLAHABAD_BRIDGE.height - 0.42, ELLAHABAD_BRIDGE.z);
      eSpanDeck.castShadow = true;
      eSpanDeck.receiveShadow = true;
      ellahabadBridgeGroup.add(eSpanDeck);

      const eSpanRoad = new THREE.Mesh(
        new THREE.PlaneGeometry(ELLAHABAD_BRIDGE.halfW * 2 - 0.8, eBridgeSpanLen),
        eBridgeMat
      );
      eSpanRoad.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
      eSpanRoad.position.set(eBridgeMidX, ELLAHABAD_BRIDGE.height + 0.04, ELLAHABAD_BRIDGE.z);
      eSpanRoad.receiveShadow = true;
      ellahabadBridgeGroup.add(eSpanRoad);

      const eApproachLen = ELLAHABAD_BRIDGE.deckStartX - ELLAHABAD_BRIDGE.rampStartX;
      const eApproachHyp = Math.hypot(eApproachLen, ELLAHABAD_BRIDGE.height);
      const eApproachAng = Math.atan2(ELLAHABAD_BRIDGE.height, eApproachLen);

      [-1, 1].forEach((sideSign) => {
        const rampGrp = new THREE.Group();
        const rMidX =
          sideSign < 0
            ? ELLAHABAD_BRIDGE.rampStartX + eApproachLen * 0.5
            : ELLAHABAD_BRIDGE.deckEndX + eApproachLen * 0.5;
        rampGrp.position.set(rMidX, ELLAHABAD_BRIDGE.height * 0.5, ELLAHABAD_BRIDGE.z);
        rampGrp.rotation.z = -sideSign * eApproachAng;

        const rBase = new THREE.Mesh(
          new THREE.BoxGeometry(eApproachHyp, 0.8, ELLAHABAD_BRIDGE.halfW * 2),
          concreteMat
        );
        rBase.position.y = -0.4;
        rBase.receiveShadow = true;
        rampGrp.add(rBase);

        const rSurf = new THREE.Mesh(
          new THREE.PlaneGeometry(ELLAHABAD_BRIDGE.halfW * 2 - 0.8, eApproachHyp),
          eBridgeMat
        );
        rSurf.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
        rSurf.position.y = 0.04;
        rSurf.receiveShadow = true;
        rampGrp.add(rSurf);

        [-ELLAHABAD_BRIDGE.halfW + 0.22, ELLAHABAD_BRIDGE.halfW - 0.22].forEach((rz) => {
          const rRail = new THREE.Mesh(new THREE.BoxGeometry(eApproachHyp, 0.78, 0.28), steelMat);
          rRail.position.set(0, 0.39, rz);
          rampGrp.add(rRail);
        });
        ellahabadBridgeGroup.add(rampGrp);
      });

      // Emerald-Green Pakistani Steel Arches & Guardrails on Highway Bridge
      const pakGreenBridgeMat = new THREE.MeshStandardMaterial({
        color: 0x059669,
        metalness: 0.55,
        roughness: 0.32,
      });
      const lampBulbWarmMat = new THREE.MeshStandardMaterial({
        color: 0xfef3c7,
        emissive: 0xfbbf24,
        emissiveIntensity: 1.9,
        roughness: 0.2,
      });
      [-ELLAHABAD_BRIDGE.halfW + 0.22, ELLAHABAD_BRIDGE.halfW - 0.22].forEach((rz) => {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(eBridgeSpanLen, 0.85, 0.3), steelMat);
        rail.position.set(eBridgeMidX, ELLAHABAD_BRIDGE.height + 0.42, ELLAHABAD_BRIDGE.z + rz);
        ellahabadBridgeGroup.add(rail);

        // Twin emerald steel arches spanning the canal
        [-44, 44].forEach((axOff) => {
          const archPts = [];
          for (let s = 0; s <= 12; s++) {
            const u = s / 12;
            const lx = eBridgeMidX + axOff + (u - 0.5) * 76;
            const ly = ELLAHABAD_BRIDGE.height + Math.sin(u * Math.PI) * 10.5;
            archPts.push(new THREE.Vector3(lx, ly, ELLAHABAD_BRIDGE.z + rz));
          }
          const archGeo = new THREE.TubeGeometry(
            new THREE.CatmullRomCurve3(archPts),
            16,
            0.34,
            6,
            false
          );
          ellahabadBridgeGroup.add(new THREE.Mesh(archGeo, pakGreenBridgeMat));
        });
      });

      // Concrete Bridge Piers under deck (maxY < height so driving on deck is unobstructed)
      [510, 552, 598, 640].forEach((px) => {
        [-4.2, 4.2].forEach((pzOff) => {
          const pier = new THREE.Mesh(
            new THREE.CylinderGeometry(1.05, 1.35, ELLAHABAD_BRIDGE.height - 0.5, 10),
            concreteMat
          );
          pier.position.set(px, (ELLAHABAD_BRIDGE.height - 0.5) * 0.5, ELLAHABAD_BRIDGE.z + pzOff);
          ellahabadBridgeGroup.add(pier);
          colliders.push({
            minX: px - 1.35,
            maxX: px + 1.35,
            minZ: ELLAHABAD_BRIDGE.z + pzOff - 1.35,
            maxZ: ELLAHABAD_BRIDGE.z + pzOff + 1.35,
            maxY: ELLAHABAD_BRIDGE.height - 0.6,
          });
        });

        // Bridge sodium street lights along both parapets
        [-ELLAHABAD_BRIDGE.halfW + 0.5, ELLAHABAD_BRIDGE.halfW - 0.5].forEach((lzOff) => {
          const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 4.6, 6), steelMat);
          pole.position.set(px, ELLAHABAD_BRIDGE.height + 2.3, ELLAHABAD_BRIDGE.z + lzOff);
          const arm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 1.2), steelMat);
          arm.position.set(
            px,
            ELLAHABAD_BRIDGE.height + 4.55,
            ELLAHABAD_BRIDGE.z + lzOff - Math.sign(lzOff) * 0.55
          );
          const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.42), lampBulbWarmMat);
          bulb.position.set(
            px,
            ELLAHABAD_BRIDGE.height + 4.46,
            ELLAHABAD_BRIDGE.z + lzOff - Math.sign(lzOff) * 1.05
          );
          ellahabadBridgeGroup.add(pole, arm, bulb);
        });
      });

      // Ellahabad City Welcome Portal Arch on east bridge exit (X = 702, Z = 520)
      const welcomeGateTex = makeUrduEnglishSignTexture(
        'خوش آمدید الہ آباد شہر',
        'WELCOME TO ELLAHABAD CITY • PUNJAB',
        '#064e3b',
        '#facc15',
        '#ffffff'
      );
      const welcomeMat = new THREE.MeshStandardMaterial({ map: welcomeGateTex, roughness: 0.36 });
      const gateL = new THREE.Mesh(new THREE.BoxGeometry(1.6, 9.2, 1.6), pakBrickMat);
      gateL.position.set(702, 4.6, ELLAHABAD_BRIDGE.z - 8.2);
      const gateR = gateL.clone();
      gateR.position.z = ELLAHABAD_BRIDGE.z + 8.2;
      const gateBeam = new THREE.Mesh(new THREE.BoxGeometry(1.4, 3.0, 18.0), pakGreenBridgeMat);
      gateBeam.position.set(702, 8.2, ELLAHABAD_BRIDGE.z);
      const gateSignW = new THREE.Mesh(new THREE.PlaneGeometry(14.8, 2.6), welcomeMat);
      gateSignW.rotation.y = -Math.PI / 2;
      gateSignW.position.set(701.25, 8.2, ELLAHABAD_BRIDGE.z);
      const gateSignE = new THREE.Mesh(new THREE.PlaneGeometry(14.8, 2.6), welcomeMat);
      gateSignE.rotation.y = Math.PI / 2;
      gateSignE.position.set(702.75, 8.2, ELLAHABAD_BRIDGE.z);
      ellahabadBridgeGroup.add(gateL, gateR, gateBeam, gateSignW, gateSignE);
      colliders.push(
        { minX: 701.1, maxX: 702.9, minZ: 511.0, maxZ: 512.7, maxY: 9.5 },
        { minX: 701.1, maxX: 702.9, minZ: 527.3, maxZ: 529.0, maxY: 9.5 }
      );
      registerDistanceCull(ellahabadBridgeGroup, 580, 520, 260, 0, false);

      // -----------------------------------------------------------------------
      // 4J. Ellahabad City — Realistic Pakistani Punjabi Town (X=660..1260, Z=380..980)
      //     Main Roads, Brick Galiyan, Mohalla Brick Houses & Rooftops,
      //     Bustling Main Bazaar (Urdu/English Signs + Sabzi/Fruit Stalls),
      //     Street Lights & Two Mosques with Minarets (Spatially Culled!)
      // -----------------------------------------------------------------------
      const ellahabadGroup = new THREE.Group();
      worldGroup.add(ellahabadGroup);

      // Town Ground (sandy Punjabi earth)
      const eGroundTex = makeEllahabadGroundTexture();
      eGroundTex.repeat.set(38, 38);
      const eGround = new THREE.Mesh(
        new THREE.PlaneGeometry(
          ELLAHABAD_BOUNDS.maxX - ELLAHABAD_BOUNDS.minX,
          ELLAHABAD_BOUNDS.maxZ - ELLAHABAD_BOUNDS.minZ
        ),
        new THREE.MeshStandardMaterial({ map: eGroundTex, roughness: 0.94 })
      );
      eGround.rotation.x = -Math.PI / 2;
      eGround.position.set(
        (ELLAHABAD_BOUNDS.minX + ELLAHABAD_BOUNDS.maxX) * 0.5,
        0.026,
        (ELLAHABAD_BOUNDS.minZ + ELLAHABAD_BOUNDS.maxZ) * 0.5
      );
      eGround.receiveShadow = true;
      ellahabadGroup.add(eGround);

      // Main Asphalt Roads in Ellahabad
      const eMainRoads = [
        { dir: 'EW', x: 960, z: 520, len: 530, w: 14 }, // Main Bazaar Road (from Bridge Exit X=695..1225)
        { dir: 'EW', x: 965, z: 420, len: 490, w: 10 }, // North Link Road
        { dir: 'EW', x: 965, z: 820, len: 490, w: 12 }, // South Mohalla Road
        { dir: 'NS', x: 760, z: 678, len: 525, w: 12 }, // West Canal Road
        { dir: 'NS', x: 960, z: 678, len: 525, w: 12 }, // Masjid Chowk Road
        { dir: 'NS', x: 1160, z: 678, len: 525, w: 12 }, // East Bypass Road
      ];
      eMainRoads.forEach((rd) => {
        const mesh = new THREE.Mesh(
          new THREE.PlaneGeometry(rd.w, rd.len),
          rd.dir === 'EW' ? ellahabadRoadMatEW : ellahabadRoadMatNS
        );
        if (rd.dir === 'EW') {
          mesh.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
        } else {
          mesh.rotation.x = -Math.PI / 2;
        }
        mesh.position.set(rd.x, rd.dir === 'EW' ? 0.044 : 0.041, rd.z);
        mesh.receiveShadow = true;
        ellahabadGroup.add(mesh);
      });

      // Narrow Herringbone Brick Streets (Galiyan)
      const galiTexEW = makeGaliBrickTexture();
      galiTexEW.repeat.set(2, 34);
      const galiMatEW = new THREE.MeshStandardMaterial({
        map: galiTexEW,
        roughness: 0.9,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      const galiTexNS = makeGaliBrickTexture();
      galiTexNS.repeat.set(2, 26);
      const galiMatNS = new THREE.MeshStandardMaterial({
        map: galiTexNS,
        roughness: 0.9,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });

      const eGaliList = [
        // Central Mohalla NS Galiyan (Z=527..814)
        { dir: 'NS', x: 830, z: 670.5, len: 287, w: 5.4 },
        { dir: 'NS', x: 895, z: 670.5, len: 287, w: 5.4 },
        { dir: 'NS', x: 1030, z: 670.5, len: 287, w: 5.4 },
        { dir: 'NS', x: 1095, z: 670.5, len: 287, w: 5.4 },
        // North Mohalla NS Galiyan (Z=425..513)
        { dir: 'NS', x: 830, z: 469, len: 88, w: 5.4 },
        { dir: 'NS', x: 1060, z: 469, len: 88, w: 5.4 },
        // South Mohalla NS Galiyan (Z=826..940)
        { dir: 'NS', x: 820, z: 883, len: 114, w: 5.4 },
        { dir: 'NS', x: 905, z: 883, len: 114, w: 5.4 },
        { dir: 'NS', x: 1060, z: 883, len: 114, w: 5.4 },
        // EW Galiyan
        { dir: 'EW', x: 960, z: 620, len: 388, w: 5.4 },
        { dir: 'EW', x: 960, z: 720, len: 388, w: 5.4 },
        { dir: 'EW', x: 826, z: 470, len: 120, w: 5.4 }, // West of Jamia Masjid
        { dir: 'EW', x: 1060, z: 470, len: 188, w: 5.4 }, // East of Masjid Chowk
        { dir: 'EW', x: 960, z: 895, len: 388, w: 5.4 },
      ];
      eGaliList.forEach((gl) => {
        const m = new THREE.Mesh(
          new THREE.PlaneGeometry(gl.w, gl.len),
          gl.dir === 'EW' ? galiMatEW : galiMatNS
        );
        if (gl.dir === 'EW') {
          m.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
        } else {
          m.rotation.x = -Math.PI / 2;
        }
        m.position.set(gl.x, 0.048, gl.z);
        m.receiveShadow = true;
        ellahabadGroup.add(m);
      });

      // Shared Punjabi Architecture Materials
      const pakPlasterMats = [
        pakBrickMat,
        new THREE.MeshStandardMaterial({ color: 0xe6d3b3, roughness: 0.88 }), // Warm sandstone
        new THREE.MeshStandardMaterial({ color: 0xd99b7e, roughness: 0.88 }), // Terracotta lime
        new THREE.MeshStandardMaterial({ color: 0xcbe2d4, roughness: 0.86 }), // Mint mohalla plaster
        new THREE.MeshStandardMaterial({ color: 0xebd79c, roughness: 0.88 }), // Ochre yellow
        new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.84 }), // Whitewashed brick
      ];
      const pakRoofMat = new THREE.MeshStandardMaterial({ color: 0x948979, roughness: 0.92 });
      const pakWoodDoorMat = new THREE.MeshStandardMaterial({ color: 0x5c361a, roughness: 0.85 });
      const pakWindowMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5 });
      const pakTankBlueMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.45 });
      const pakTankWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.45 });
      const pakDomeWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.32 });
      const pakDomeGreenMat = new THREE.MeshStandardMaterial({
        color: 0x059669,
        roughness: 0.34,
        metalness: 0.15,
      });
      const pakGoldTrimMat = new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        metalness: 0.85,
        roughness: 0.22,
      });

      // Spatial Chunk Registry for Ellahabad Mohalla Houses & Street Lights
      const ellahabadChunks = new Map();
      const getEllahabadChunk = (wx, wz) => {
        const cx = Math.floor(wx / 160) * 160 + 80;
        const cz = Math.floor(wz / 160) * 160 + 80;
        const key = `${cx}_${cz}`;
        if (!ellahabadChunks.has(key)) {
          const g = new THREE.Group();
          ellahabadGroup.add(g);
          ellahabadChunks.set(key, { group: g, cx, cz });
        }
        return ellahabadChunks.get(key).group;
      };

      function createMohallaHouse(cx, cz, w, d, h, styleIdx, facing = 1) {
        const chunk = getEllahabadChunk(cx, cz);
        const wallMat = pakPlasterMats[styleIdx % pakPlasterMats.length];
        const hg = new THREE.Group();
        hg.position.set(cx, 0.04, cz);

        // Main Brick/Plaster Block
        const body = new THREE.Mesh(sharedUnitBox, wallMat);
        body.scale.set(w, h, d);
        body.position.y = h * 0.5;
        body.castShadow = true;
        body.receiveShadow = true;
        hg.add(body);

        // Flat Punjabi Rooftop Slab + Parapet Walls
        const roof = new THREE.Mesh(sharedUnitBox, pakRoofMat);
        roof.scale.set(w + 0.3, 0.22, d + 0.3);
        roof.position.y = h + 0.1;
        hg.add(roof);

        const paraH = 0.82;
        [
          [w + 0.3, paraH, 0.26, 0, h + paraH * 0.5, d * 0.5],
          [w + 0.3, paraH, 0.26, 0, h + paraH * 0.5, -d * 0.5],
          [0.26, paraH, d, -w * 0.5, h + paraH * 0.5, 0],
          [0.26, paraH, d, w * 0.5, h + paraH * 0.5, 0],
        ].forEach(([pw, ph, pd, px, py, pz]) => {
          const p = new THREE.Mesh(sharedUnitBox, pakBrickMat);
          p.scale.set(pw, ph, pd);
          p.position.set(px, py, pz);
          hg.add(p);
        });

        // Rooftop Mumty (Stairwell Cabin) + Overhead Water Tank
        const mumty = new THREE.Mesh(sharedUnitBox, wallMat);
        mumty.scale.set(Math.min(3.2, w * 0.3), 2.1, Math.min(3.0, d * 0.32));
        mumty.position.set(-w * 0.24, h + 1.05, -d * 0.22);
        hg.add(mumty);

        const tank = new THREE.Mesh(
          new THREE.CylinderGeometry(0.68, 0.68, 1.35, 10),
          styleIdx % 2 === 0 ? pakTankBlueMat : pakTankWhiteMat
        );
        tank.position.set(w * 0.22, h + 0.9, d * 0.18);
        hg.add(tank);

        // Front Chajja Balcony Ledge, Wooden Door & Windows
        const fz = facing * (d * 0.5 + 0.06);
        const door = new THREE.Mesh(sharedUnitBox, pakWoodDoorMat);
        door.scale.set(1.35, 2.25, 0.12);
        door.position.set(0, 1.12, fz);
        hg.add(door);

        [-w * 0.28, w * 0.28].forEach((wxOff) => {
          const win = new THREE.Mesh(sharedUnitBox, pakWindowMat);
          win.scale.set(1.1, 1.15, 0.12);
          win.position.set(wxOff, h > 5.5 ? h - 2.1 : 2.1, fz);
          hg.add(win);
        });

        if (h > 5.5) {
          const chajja = new THREE.Mesh(sharedUnitBox, concreteMat);
          chajja.scale.set(w * 0.65, 0.2, 1.0);
          chajja.position.set(0, 3.6, facing * (d * 0.5 + 0.5));
          hg.add(chajja);
        }

        chunk.add(hg);
        colliders.push({
          minX: cx - w * 0.5,
          maxX: cx + w * 0.5,
          minZ: cz - d * 0.5,
          maxZ: cz + d * 0.5,
          maxY: h + 2.5,
        });
      }

      // Populate Authentic Mohalla Brick Houses across all sub-blocks (clean of Galiyan!)
      const mohallaLotCols = [
        { x: 786, w: 14 },
        { x: 810, w: 14 },
        { x: 851, w: 13 },
        { x: 874, w: 13 },
        { x: 915, w: 13 },
        { x: 938, w: 13 },
        { x: 984, w: 14 },
        { x: 1009, w: 14 },
        { x: 1050, w: 13 },
        { x: 1074, w: 13 },
        { x: 1115, w: 13 },
        { x: 1138, w: 13 },
      ];
      const mohallaRows = [
        { z: 572, d: 16, facing: 1 },
        { z: 600, d: 15, facing: -1 },
        { z: 646, d: 15, facing: 1 },
        { z: 694, d: 15, facing: -1 },
        { z: 746, d: 15, facing: 1 },
        { z: 792, d: 15, facing: -1 },
      ];
      mohallaRows.forEach((row, rIdx) => {
        mohallaLotCols.forEach((col, cIdx) => {
          const idx = rIdx * 13 + cIdx;
          const h = idx % 3 === 0 ? 7.6 : idx % 2 === 0 ? 6.4 : 4.4; // 1 & 2 story brick houses
          createMohallaHouse(col.x, row.z, col.w, row.d, h, idx, row.facing);
        });
      });

      // North & South Mohalla Houses (skipping Grand Jamia Masjid & Noorani Masjid)
      [
        { x: 786, z: 446, w: 14, d: 15, h: 6.4, f: 1 },
        { x: 810, z: 446, w: 14, d: 15, h: 4.5, f: 1 },
        { x: 858, z: 446, w: 15, d: 15, h: 6.8, f: 1 },
        { x: 790, z: 492, w: 16, d: 13, h: 6.2, f: 1 },
        { x: 814, z: 492, w: 13, d: 13, h: 4.5, f: 1 },
        { x: 995, z: 446, w: 16, d: 15, h: 7.2, f: 1 },
        { x: 1028, z: 446, w: 16, d: 15, h: 4.6, f: 1 },
        { x: 1094, z: 446, w: 16, d: 15, h: 6.5, f: 1 },
        { x: 1128, z: 446, w: 16, d: 15, h: 7.4, f: 1 },
        // South Mohalla rows
        { x: 786, z: 856, w: 14, d: 16, h: 6.2, f: -1 },
        { x: 932, z: 856, w: 14, d: 16, h: 7.1, f: -1 },
        { x: 992, z: 856, w: 15, d: 16, h: 4.5, f: -1 },
        { x: 1025, z: 856, w: 15, d: 16, h: 6.6, f: -1 },
        { x: 1096, z: 856, w: 16, d: 16, h: 7.4, f: -1 },
        { x: 1130, z: 856, w: 16, d: 16, h: 4.8, f: -1 },
        { x: 786, z: 922, w: 14, d: 15, h: 4.6, f: -1 },
        { x: 862, z: 922, w: 16, d: 15, h: 6.8, f: -1 },
        { x: 932, z: 922, w: 14, d: 15, h: 6.2, f: -1 },
        { x: 998, z: 922, w: 16, d: 15, h: 7.2, f: -1 },
        { x: 1096, z: 922, w: 16, d: 15, h: 4.6, f: -1 },
        { x: 1130, z: 922, w: 16, d: 15, h: 6.5, f: -1 },
      ].forEach((mh, idx) => createMohallaHouse(mh.x, mh.z, mh.w, mh.d, mh.h, idx + 2, mh.f));

      // -----------------------------------------------------------------------
      // Bustling Main Bazaar (Z = 520, X = 776..1142) — Shops, Urdu/English
      // Signboards, Awnings, Festive Bunting & 10 Vegetable/Fruit Stalls
      // -----------------------------------------------------------------------
      const bazaarGroup = new THREE.Group();
      ellahabadGroup.add(bazaarGroup);

      const bazaarShopCatalog = [
        { urdu: 'الرحیم کریانہ سٹور', eng: 'AL-RAHIM KARYANA', bg: '#065f46', bd: '#facc15', awn: 0x059669 },
        { urdu: 'پنجاب بیکری اینڈ سویٹس', eng: 'PUNJAB SWEETS', bg: '#991b1b', bd: '#fde047', awn: 0xdc2626 },
        { urdu: 'مدینہ کپڑا ہاؤس', eng: 'MADINA CLOTH HOUSE', bg: '#1e3a8a', bd: '#38bdf8', awn: 0x2563eb },
        { urdu: 'لاہور تکہ و چائے خانہ', eng: 'LAHORE CHAI & TIKKA', bg: '#7c2d12', bd: '#fb923c', awn: 0xea580c },
        { urdu: 'الحمد ٹیلرز اینڈ بوتیک', eng: 'AL-HAMD TAILORS', bg: '#581c87', bd: '#e879f9', awn: 0x9333ea },
        { urdu: 'نور میڈیکل سٹور', eng: 'NOOR PHARMACY', bg: '#0f766e', bd: '#5eead4', awn: 0x0d9488 },
        { urdu: 'پنجاب پھل و سبزی منڈی', eng: 'SABZI & FRUIT MANDI', bg: '#3f6212', bd: '#bef264', awn: 0x65a30d },
        { urdu: 'بسم اللہ ہارڈویئر سٹور', eng: 'BISMILLAH HARDWARE', bg: '#334155', bd: '#fbbf24', awn: 0xd97706 },
      ];
      const bazaarSignMats = bazaarShopCatalog.map(
        (s) =>
          new THREE.MeshStandardMaterial({
            map: makeUrduEnglishSignTexture(s.urdu, s.eng, s.bg, s.bd, '#ffffff'),
            roughness: 0.42,
          })
      );
      const bazaarShutterMat = new THREE.MeshStandardMaterial({
        color: 0x64748b,
        metalness: 0.55,
        roughness: 0.48,
      });

      // Bazaar shop segments positioned safely between all NS roads & galiyan
      const bazaarShopXs = [
        782, 796, 812, // block 766..827
        848, 862, 876, // block 833..892
        980, 996, 1012, // block 966..1027
        1048, 1062, 1076, // block 1033..1092
        1112, 1126, 1140, // block 1098..1154
      ];
      bazaarShopXs.forEach((sx, sIdx) => {
        // South Side Shops (Z = 537, facing North toward Main Bazaar Road Z=520)
        // North Side Shops (Z = 503, facing South toward Main Bazaar Road Z=520)
        [-1, 1].forEach((sideSign, rSide) => {
          // Leave Jamia Masjid Chowk frontage (X=902..954 north side) open!
          if (sideSign < 0 && sx > 898 && sx < 955) return;
          const catIdx = (sIdx + rSide * 3) % bazaarShopCatalog.length;
          const cat = bazaarShopCatalog[catIdx];
          const sz = sideSign > 0 ? 537.5 : 502.5;
          const faceZ = -sideSign;
          const sg = new THREE.Group();
          sg.position.set(sx, 0.04, sz);

          const shopWall = new THREE.Mesh(sharedUnitBox, pakPlasterMats[(sIdx + rSide) % pakPlasterMats.length]);
          shopWall.scale.set(11.6, 5.2, 9.6);
          shopWall.position.y = 2.6;
          shopWall.castShadow = true;
          shopWall.receiveShadow = true;
          sg.add(shopWall);

          const shutter = new THREE.Mesh(sharedUnitBox, bazaarShutterMat);
          shutter.scale.set(8.6, 2.7, 0.16);
          shutter.position.set(0, 1.4, faceZ * 4.86);
          sg.add(shutter);

          const awningMat = new THREE.MeshStandardMaterial({ color: cat.awn, roughness: 0.72 });
          const awning = new THREE.Mesh(sharedUnitBox, awningMat);
          awning.scale.set(10.6, 0.22, 2.1);
          awning.position.set(0, 3.05, faceZ * 5.75);
          awning.rotation.x = faceZ * 0.22;
          sg.add(awning);

          const signboard = new THREE.Mesh(new THREE.PlaneGeometry(9.6, 1.45), bazaarSignMats[catIdx]);
          signboard.position.set(0, 4.35, faceZ * 4.92);
          if (faceZ < 0) signboard.rotation.y = Math.PI;
          sg.add(signboard);

          // Parapet rooftop
          const roofParapet = new THREE.Mesh(sharedUnitBox, pakBrickMat);
          roofParapet.scale.set(11.8, 0.65, 9.8);
          roofParapet.position.y = 5.45;
          sg.add(roofParapet);

          bazaarGroup.add(sg);
          colliders.push({
            minX: sx - 5.8,
            maxX: sx + 5.8,
            minZ: sz - 4.8,
            maxZ: sz + 4.8,
            maxY: 6.2,
          });
        });
      });

      // 10 Colorful Vegetable & Fruit Stalls (Sabzi/Fruit Rehri) along Bazaar Curbs
      const produceMats = [
        new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.7 }), // Tomatoes/Apples
        new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.7 }), // Kinnow Oranges
        new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.7 }), // Mangoes/Bananas
        new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.75 }), // Fresh Greens
      ];
      const umbrellaMats = [
        new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.75 }),
        new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.75 }),
        new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.75 }),
        new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.75 }),
      ];
      const stallPlacements = [
        { x: 786, z: 529.2 },
        { x: 814, z: 510.8 },
        { x: 852, z: 529.2 },
        { x: 878, z: 510.8 },
        { x: 918, z: 510.8 },
        { x: 984, z: 529.2 },
        { x: 1010, z: 510.8 },
        { x: 1054, z: 529.2 },
        { x: 1078, z: 510.8 },
        { x: 1124, z: 529.2 },
      ];
      const cartWheelMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 });
      const buntingWireMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.7 });
      stallPlacements.forEach((sp, idx) => {
        const stg = new THREE.Group();
        stg.position.set(sp.x, 0.04, sp.z);

        const cartDeck = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.25, 1.7), pakWoodDoorMat);
        cartDeck.position.y = 0.85;
        stg.add(cartDeck);

        [-1.1, 1.1].forEach((wx) => {
          const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.14, 10), cartWheelMat);
          wh.rotation.x = Math.PI / 2;
          wh.position.set(wx, 0.42, 0.85);
          stg.add(wh);
        });

        // Piled Fruit/Vegetable Crates
        [-1.0, 0, 1.0].forEach((px, pIdx) => {
          const crate = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.3, 1.1), pakWoodDoorMat);
          crate.position.set(px, 1.1, 0);
          const mound = new THREE.Mesh(
            new THREE.SphereGeometry(0.38, 7, 6),
            produceMats[(idx + pIdx) % produceMats.length]
          );
          mound.scale.set(1.15, 0.68, 1.25);
          mound.position.set(px, 1.28, 0);
          stg.add(crate, mound);
        });

        // Umbrella Canopy
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.75, 6), steelMat);
        pole.position.y = 1.45;
        const canopy = new THREE.Mesh(
          new THREE.ConeGeometry(1.95, 0.72, 6),
          umbrellaMats[idx % umbrellaMats.length]
        );
        canopy.position.y = 2.92;
        stg.add(pole, canopy);

        bazaarGroup.add(stg);
        colliders.push({
          minX: sp.x - 1.75,
          maxX: sp.x + 1.75,
          minZ: sp.z - 0.9,
          maxZ: sp.z + 0.9,
          maxY: 2.2,
        });
      });

      // Overhead Festive Bazaar Bunting Flags crossing Main Bazaar Road (Y = 6.2m)
      const buntingColors = [0x16a34a, 0xfacc15, 0xef4444, 0xf8fafc];
      [796, 862, 926, 996, 1062, 1126].forEach((bx) => {
        const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 18, 5), buntingWireMat);
        wire.rotation.x = Math.PI / 2;
        wire.position.set(bx, 6.4, 520);
        bazaarGroup.add(wire);
        for (let f = -3; f <= 3; f++) {
          const flag = new THREE.Mesh(
            new THREE.ConeGeometry(0.34, 0.65, 3),
            new THREE.MeshBasicMaterial({ color: buntingColors[(f + 6) % buntingColors.length] })
          );
          flag.rotation.x = Math.PI;
          flag.position.set(bx, 6.08, 520 + f * 2.1);
          bazaarGroup.add(flag);
        }
      });
      registerDistanceCull(bazaarGroup, 960, 520, 235, 0, false);

      // -----------------------------------------------------------------------
      // Two Authentic Mosques with Domes & Minarets
      // 1) Grand Jamia Masjid Ellahabad (X = 916, Z = 462)
      // 2) Noorani Mohalla Masjid (X = 862, Z = 860)
      // -----------------------------------------------------------------------
      function buildMosque(cx, cz, scale = 1, includeCourtyard = true) {
        const mg = new THREE.Group();
        mg.position.set(cx, 0.04, cz);

        const baseW = 34 * scale;
        const baseD = 30 * scale;
        // Marble & Brick Plinth Courtyard
        const plinth = new THREE.Mesh(new THREE.BoxGeometry(baseW, 0.48, baseD), pakDomeWhiteMat);
        plinth.position.y = 0.24;
        plinth.receiveShadow = true;
        mg.add(plinth);

        if (includeCourtyard) {
          // Courtyard Wuzu Ablution Water Pool
          const poolRim = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.56, 6.2), pakDomeGreenMat);
          poolRim.position.set(0, 0.52, 8.8);
          const poolWater = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.58, 5.2), riverMat);
          poolWater.position.set(0, 0.54, 8.8);
          mg.add(poolRim, poolWater);

          // Courtyard Gateway Facing South Main Bazaar
          const gateBox = new THREE.Mesh(new THREE.BoxGeometry(8.5, 5.8, 2.2), pakDomeWhiteMat);
          gateBox.position.set(0, 3.0, baseD * 0.5 - 1.2);
          const gateArch = new THREE.Mesh(new THREE.BoxGeometry(4.4, 4.2, 2.4), pakDomeGreenMat);
          gateArch.position.set(0, 2.4, baseD * 0.5 - 1.2);
          const masjidSign = new THREE.Mesh(
            new THREE.PlaneGeometry(7.6, 1.45),
            new THREE.MeshStandardMaterial({
              map: makeUrduEnglishSignTexture(
                'جامع مسجد الہ آباد',
                'GRAND JAMIA MASJID ELLAHABAD',
                '#064e3b',
                '#facc15',
                '#ffffff'
              ),
              roughness: 0.35,
            })
          );
          masjidSign.position.set(0, 5.1, baseD * 0.5 + 0.05);
          mg.add(gateBox, gateArch, masjidSign);
        }

        // Main Prayer Hall
        const hallW = 22 * scale;
        const hallD = 12 * scale;
        const hallH = 8.4 * scale;
        const hallZ = includeCourtyard ? -5.5 * scale : -1.5 * scale;
        const hall = new THREE.Mesh(new THREE.BoxGeometry(hallW, hallH, hallD), pakDomeWhiteMat);
        hall.position.set(0, 0.48 + hallH * 0.5, hallZ);
        hall.castShadow = true;
        hall.receiveShadow = true;
        mg.add(hall);

        const trimBand = new THREE.Mesh(
          new THREE.BoxGeometry(hallW + 0.3, 0.7 * scale, hallD + 0.3),
          pakDomeGreenMat
        );
        trimBand.position.set(0, 0.48 + hallH - 0.35 * scale, hallZ);
        mg.add(trimBand);

        // Central Onion Dome + Side Domes + Golden Crescents
        const addDome = (dx, dz, rad) => {
          const drum = new THREE.Mesh(
            new THREE.CylinderGeometry(rad * 0.88, rad * 0.94, rad * 0.65, 14),
            pakDomeWhiteMat
          );
          drum.position.set(dx, 0.48 + hallH + rad * 0.32, dz);
          const dome = new THREE.Mesh(
            new THREE.SphereGeometry(rad, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62),
            pakDomeWhiteMat
          );
          dome.scale.set(1, 1.18, 1);
          dome.position.set(dx, 0.48 + hallH + rad * 0.55, dz);
          dome.castShadow = true;
          const spire = new THREE.Mesh(
            new THREE.CylinderGeometry(0.08 * scale, 0.14 * scale, rad * 0.65, 8),
            pakGoldTrimMat
          );
          spire.position.set(dx, 0.48 + hallH + rad * 1.9, dz);
          const crescent = new THREE.Mesh(
            new THREE.TorusGeometry(0.46 * scale, 0.09 * scale, 6, 14, Math.PI * 1.4),
            pakGoldTrimMat
          );
          crescent.rotation.z = Math.PI * 0.8;
          crescent.position.set(dx, 0.48 + hallH + rad * 2.25, dz);
          mg.add(drum, dome, spire, crescent);
        };

        addDome(0, hallZ, 4.4 * scale);
        if (includeCourtyard) {
          addDome(-6.6 * scale, hallZ, 2.3 * scale);
          addDome(6.6 * scale, hallZ, 2.3 * scale);
        }

        // Tall Minarets (4 for Grand Jamia Masjid, 2 for Mohalla Masjid)
        const minH = 19.5 * scale;
        const minPositions = includeCourtyard
          ? [
              [-baseW * 0.44, -baseD * 0.44],
              [baseW * 0.44, -baseD * 0.44],
              [-baseW * 0.44, baseD * 0.44],
              [baseW * 0.44, baseD * 0.44],
            ]
          : [
              [-baseW * 0.42, baseD * 0.38],
              [baseW * 0.42, baseD * 0.38],
            ];
        minPositions.forEach(([mx, mz]) => {
          const base = new THREE.Mesh(
            new THREE.BoxGeometry(2.4 * scale, 3.2 * scale, 2.4 * scale),
            pakDomeGreenMat
          );
          base.position.set(mx, 0.48 + 1.6 * scale, mz);
          const shaft = new THREE.Mesh(
            new THREE.CylinderGeometry(0.75 * scale, 1.05 * scale, minH, 10),
            pakDomeWhiteMat
          );
          shaft.position.set(mx, 0.48 + minH * 0.5, mz);
          shaft.castShadow = true;
          const balcony = new THREE.Mesh(
            new THREE.CylinderGeometry(1.4 * scale, 1.15 * scale, 0.7 * scale, 10),
            pakDomeGreenMat
          );
          balcony.position.set(mx, 0.48 + minH * 0.74, mz);
          const cupola = new THREE.Mesh(
            new THREE.SphereGeometry(1.0 * scale, 10, 8),
            pakDomeGreenMat
          );
          cupola.position.set(mx, 0.48 + minH + 0.5 * scale, mz);
          const fin = new THREE.Mesh(
            new THREE.ConeGeometry(0.16 * scale, 1.6 * scale, 6),
            pakGoldTrimMat
          );
          fin.position.set(mx, 0.48 + minH + 1.7 * scale, mz);
          mg.add(base, shaft, balcony, cupola, fin);
        });

        ellahabadGroup.add(mg);
        registerDistanceCull(mg, cx, cz, 195, 0, false);
        colliders.push({
          minX: cx - hallW * 0.5,
          maxX: cx + hallW * 0.5,
          minZ: cz + hallZ - hallD * 0.5,
          maxZ: cz + hallZ + hallD * 0.5,
          maxY: hallH + 8,
        });
      }

      buildMosque(916, 462, 1.05, true); // Grand Jamia Masjid Ellahabad
      buildMosque(862, 860, 0.72, false); // Noorani Mohalla Masjid

      // Ellahabad Street Lights along Main Bazaar, Canal Road, Masjid Chowk & Mohalla Ave
      const eStreetLightPositions = [
        { x: 744, z: 511, r: 0 },
        { x: 800, z: 529, r: Math.PI },
        { x: 862, z: 511, r: 0 },
        { x: 924, z: 529, r: Math.PI },
        { x: 996, z: 511, r: 0 },
        { x: 1062, z: 529, r: Math.PI },
        { x: 1124, z: 511, r: 0 },
        { x: 752, z: 600, r: -Math.PI / 2 },
        { x: 752, z: 720, r: -Math.PI / 2 },
        { x: 952, z: 600, r: -Math.PI / 2 },
        { x: 952, z: 720, r: -Math.PI / 2 },
        { x: 820, z: 812, r: 0 },
        { x: 910, z: 828, r: Math.PI },
        { x: 1020, z: 812, r: 0 },
        { x: 1110, z: 828, r: Math.PI },
      ];
      eStreetLightPositions.forEach((sl) => {
        const chunk = getEllahabadChunk(sl.x, sl.z);
        const lg = new THREE.Group();
        lg.position.set(sl.x, 0.04, sl.z);
        lg.rotation.y = sl.r;
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 6.0, 6), steelMat);
        pole.position.y = 3.0;
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 1.4), steelMat);
        arm.position.set(0, 5.9, 0.65);
        const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.16, 0.48), lampBulbWarmMat);
        bulb.position.set(0, 5.78, 1.25);
        lg.add(pole, arm, bulb);
        chunk.add(lg);
      });

      // Shade Neem & Date-Palm Trees around Ellahabad Canal Perimeter
      const eTreeChunk = new THREE.Group();
      ellahabadGroup.add(eTreeChunk);
      [
        { x: 734, z: 450 },
        { x: 734, z: 585 },
        { x: 734, z: 690 },
        { x: 734, z: 790 },
        { x: 734, z: 890 },
        { x: 1185, z: 460 },
        { x: 1185, z: 580 },
        { x: 1185, z: 700 },
        { x: 1185, z: 840 },
        { x: 950, z: 486 },
        { x: 882, z: 486 },
      ].forEach((et) => {
        const tr = new THREE.Mesh(trunkGeo, trunkMat);
        tr.position.set(et.x, 0.04, et.z);
        const cr = new THREE.Mesh(new THREE.DodecahedronGeometry(2.3, 0), pakDomeGreenMat);
        cr.position.set(et.x, 4.4, et.z);
        eTreeChunk.add(tr, cr);
      });
      registerDistanceCull(eTreeChunk, 950, 660, 290, 0, true);

      // Register all Ellahabad Mohalla spatial chunks with distance culling
      ellahabadChunks.forEach(({ group, cx, cz }) => {
        registerDistanceCull(group, cx, cz, 145, 0, false);
      });

      // =========================================================================
      // 5. Five Road Jump Ramps & 20 Glowing Golden Coins (City + Space)
      // =========================================================================
      const ramps = [
        { x0: 0, z0: -12, dx: 0, dz: -1, length: 12.5, width: 6.8, height: 2.7 },
        { x0: 120, z0: -14, dx: 0, dz: 1, length: 13.0, width: 6.8, height: 3.0 },
        { x0: -120, z0: 14, dx: 0, dz: -1, length: 13.0, width: 6.8, height: 2.8 },
        { x0: 200, z0: -230, dx: 0, dz: -1, length: 13.5, width: 7.0, height: 3.2 },
        { x0: -200, z0: 60, dx: 0, dz: 1, length: 13.0, width: 6.8, height: 2.9 },
        { x0: -980, z0: -40, dx: -1, dz: 0, length: 16.0, width: 9.0, height: 4.5 }, // Desert Mega Stunt Ramp
        { x0: 40, z0: -960, dx: 0, dz: -1, length: 16.0, width: 9.0, height: 4.6 },  // Alpine Jump Ramp
      ];
      const rampSurfaceMat = new THREE.MeshStandardMaterial({
        map: makeRampTexture(),
        roughness: 0.55,
        metalness: 0.15,
      });
      const rampSideMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 });
      const rampRailMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.4 });

      ramps.forEach((r) => {
        const rampGroup = new THREE.Group();
        rampGroup.position.set(r.x0, 0.04, r.z0);
        rampGroup.rotation.y = Math.atan2(r.dx, r.dz);

        const shape = new THREE.Shape();
        shape.moveTo(0, 0);
        shape.lineTo(r.length, 0);
        shape.lineTo(r.length, r.height);
        shape.closePath();

        const wedgeGeo = new THREE.ExtrudeGeometry(shape, { depth: r.width, bevelEnabled: false });
        wedgeGeo.rotateY(-Math.PI / 2);
        wedgeGeo.translate(r.width * 0.5, 0, 0);
        const wedge = new THREE.Mesh(wedgeGeo, rampSideMat);
        wedge.castShadow = true;
        wedge.receiveShadow = true;
        rampGroup.add(wedge);

        const slopeLen = Math.hypot(r.length, r.height);
        const slopeAngle = Math.atan2(r.height, r.length);
        const deck = new THREE.Mesh(new THREE.PlaneGeometry(r.width - 0.1, slopeLen), rampSurfaceMat);
        deck.position.set(0, r.height * 0.5 + 0.02, r.length * 0.5);
        deck.rotation.x = -Math.PI / 2 - slopeAngle;
        deck.receiveShadow = true;
        rampGroup.add(deck);

        [-r.width * 0.5 + 0.14, r.width * 0.5 - 0.14].forEach((rx) => {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.32, slopeLen), rampRailMat);
          rail.position.set(rx, r.height * 0.5 + 0.18, r.length * 0.5);
          rail.rotation.x = -slopeAngle;
          rampGroup.add(rail);
        });
        worldGroup.add(rampGroup);
      });

      const coinLocations = [
        // 3 Airborne coins above jump ramps
        { x: 0, y: 3.7, z: -29 },
        { x: 120, y: 4.1, z: 6 },
        { x: -120, y: 3.9, z: -6 },
        // 2 Coins atop the Elevated Bridge
        { x: -25, y: 8.05, z: 0 },
        { x: 25, y: 8.05, z: 0 },
        // 9 Expanded Downtown Avenue & Highway coins
        { x: 40, y: 1.25, z: -40 },
        { x: -40, y: 1.25, z: 40 },
        { x: 120, y: 1.25, z: -120 },
        { x: -120, y: 1.25, z: 120 },
        { x: 200, y: 1.25, z: 40 },
        { x: -200, y: 1.25, z: -40 },
        { x: 120, y: 1.25, z: 200 },
        { x: -120, y: 1.25, z: -200 },
        { x: 200, y: 4.2, z: -248 },
        // 2 Airport coins
        { x: 396, y: 2.4, z: -70 },
        { x: 396, y: 2.4, z: 110 },
        // 2 Military Base coins
        { x: -345, y: 1.35, z: -40 },
        { x: -434, y: 2.4, z: -70 },
        // Outer Space Planet Coins (Moon, Mars, Titan & Orbital Space Station!)
        { x: MOON_BASE.x - 10, y: MOON_BASE.surfaceY + 1.5, z: MOON_BASE.z + 2 },
        { x: MARS_BASE.x - 10, y: MARS_BASE.surfaceY + 1.5, z: MARS_BASE.z + 2 },
        { x: TITAN_BASE.x - 10, y: TITAN_BASE.surfaceY + 1.5, z: TITAN_BASE.z + 2 },
        { x: SPACE_STATION.x, y: SPACE_STATION.surfaceY + 1.5, z: SPACE_STATION.z },
        // 3 Dense Jungle Biome Coins
        { x: 40, y: 1.35, z: 610 },
        { x: -145, y: 9.2, z: 690 },
        { x: 290, y: 1.35, z: 980 },
        // 5 Upper Space Zone Coins (Y = 440 + Mothership Upper Deck)
        { x: 0, y: SPACE_ZONE_Y + 1.5, z: -140 },
        { x: 185, y: SPACE_ZONE_Y + 1.5, z: -140 },
        { x: -185, y: SPACE_ZONE_Y + 1.5, z: -140 },
        { x: 390, y: SPACE_ZONE_Y + 1.5, z: -140 },
        { x: 0, y: MOTHERSHIP.upperY + 1.5, z: MOTHERSHIP.z },
        // 3 New Massive Biome Coins (Desert Canyon, Alpine Summit & Harbor Island)
        { x: -1420, y: 1.5, z: -280 },
        { x: 40, y: 1.5, z: -1680 },
        { x: HARBOR_ISLAND.x, y: HARBOR_ISLAND.y + 1.5, z: HARBOR_ISLAND.z },
        // 3 Ellahabad City Coins (Highway Bridge, Main Bazaar Chowk & Grand Jamia Masjid)
        { x: 575, y: 8.6, z: 520 },
        { x: 960, y: 1.35, z: 520 },
        { x: 916, y: 1.65, z: 486 },
        // 3 New Horizon City Coins & 1 Deep Jungle Coin
        { x: 40, y: 1.35, z: -2940 },
        { x: 160, y: 1.35, z: -2820 },
        { x: 280, y: 1.45, z: -2700 },
        { x: 40, y: 1.35, z: 1680 },
      ];

      const coinOuterGeo = new THREE.TorusGeometry(0.95, 0.22, 12, 28);
      const coinInnerGeo = new THREE.CylinderGeometry(0.68, 0.68, 0.14, 20);
      coinInnerGeo.rotateX(Math.PI / 2);
      const coinGoldMat = new THREE.MeshStandardMaterial({
        color: 0xffd700,
        emissive: 0xd97706,
        emissiveIntensity: 0.45,
        metalness: 0.94,
        roughness: 0.14,
      });
      const coinRingMat = new THREE.MeshStandardMaterial({
        color: 0xfef08a,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.6,
        metalness: 0.96,
        roughness: 0.1,
      });
      const coinHaloMat = new THREE.MeshBasicMaterial({
        color: 0xfde047,
        transparent: true,
        opacity: 0.3,
        depthWrite: false,
      });
      const coinHaloGeo = new THREE.RingGeometry(0.65, 1.35, 24);

      const coins = coinLocations.map((loc, idx) => {
        const group = new THREE.Group();
        group.position.set(loc.x, loc.y, loc.z);
        const outer = new THREE.Mesh(coinOuterGeo, coinRingMat);
        outer.castShadow = loc.y < 100;
        group.add(outer);
        group.add(new THREE.Mesh(coinInnerGeo, coinGoldMat));
        const halo = new THREE.Mesh(coinHaloGeo, coinHaloMat);
        halo.rotation.x = -Math.PI / 2;
        halo.position.y = -(loc.y > 5 ? 1.35 : loc.y - 0.08);
        group.add(halo);
        scene.add(group);
        return { mesh: group, baseY: loc.y, x: loc.x, z: loc.z, phase: idx * 0.45, collected: false };
      });

      // =========================================================================
      // 6. Multi-Vehicle Fleet Builders (Sports Car, Fighter Jet, Space Rocket,
      //    Airliner, Stunt Airplane, Helicopter, Battle Tank, Army Truck,
      //    Moving 4-Car Train, Motorcycle, Bicycle, City Bus)
      // =========================================================================
      const paintMat = new THREE.MeshStandardMaterial({
        color: 0xdc2626,
        metalness: 0.78,
        roughness: 0.18,
      });
      const planeWhiteMat = new THREE.MeshStandardMaterial({
        color: 0xf8fafc,
        metalness: 0.35,
        roughness: 0.22,
      });
      const planeAccentMat = new THREE.MeshStandardMaterial({
        color: 0xe11d48,
        metalness: 0.5,
        roughness: 0.25,
      });
      const airlinerBlueMat = new THREE.MeshStandardMaterial({
        color: 0x0284c7,
        metalness: 0.45,
        roughness: 0.24,
      });
      const jetBodyMat = new THREE.MeshStandardMaterial({
        color: 0x475569,
        metalness: 0.72,
        roughness: 0.28,
      });
      const jetDarkMat = new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        metalness: 0.6,
        roughness: 0.42,
      });
      const afterburnerMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });
      const rocketWhiteMat = new THREE.MeshStandardMaterial({
        color: 0xf8fafc,
        metalness: 0.35,
        roughness: 0.24,
      });
      const rocketOrangeMat = new THREE.MeshStandardMaterial({
        color: 0xea580c,
        roughness: 0.52,
        metalness: 0.2,
      });
      const rocketFlameMat = new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.92,
      });
      const heliBlueMat = new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        metalness: 0.72,
        roughness: 0.24,
      });
      const tankArmorMat = new THREE.MeshStandardMaterial({
        color: 0x4a5d3b,
        metalness: 0.35,
        roughness: 0.72,
      });
      const tankSteelMat = new THREE.MeshStandardMaterial({
        color: 0x2a3326,
        metalness: 0.6,
        roughness: 0.5,
      });
      const trainRedMat = new THREE.MeshStandardMaterial({
        color: 0xb91c1c,
        metalness: 0.55,
        roughness: 0.3,
      });
      const trainGoldMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        metalness: 0.75,
        roughness: 0.26,
      });
      const trainWoodMat = new THREE.MeshStandardMaterial({ color: 0x8b5a2b, roughness: 0.85 });
      const bikeYellowMat = new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        metalness: 0.7,
        roughness: 0.24,
      });
      const motoRedMat = new THREE.MeshStandardMaterial({
        color: 0xef4444,
        metalness: 0.78,
        roughness: 0.2,
      });
      const busTealMat = new THREE.MeshStandardMaterial({
        color: 0x0284c7,
        metalness: 0.45,
        roughness: 0.34,
      });
      const busCreamMat = new THREE.MeshStandardMaterial({
        color: 0xf1f5f9,
        roughness: 0.45,
        metalness: 0.2,
      });
      const carbonMat = new THREE.MeshStandardMaterial({ color: 0x111318, roughness: 0.6, metalness: 0.3 });
      const chromeMat = new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        metalness: 0.94,
        roughness: 0.15,
      });
      const glassMat = new THREE.MeshStandardMaterial({
        color: 0x090d16,
        metalness: 0.35,
        roughness: 0.1,
        transparent: true,
        opacity: 0.88,
      });
      const cockpitGlassMat = new THREE.MeshStandardMaterial({
        color: 0xbae6fd,
        metalness: 0.25,
        roughness: 0.12,
        transparent: true,
        opacity: 0.32,
        depthWrite: false,
      });
      const skinMat = new THREE.MeshStandardMaterial({ color: 0xe6b89c, roughness: 0.72 });
      const FACE_STORAGE_KEY = 'jatt3d_custom_face_photo';
      const faceCanvas = document.createElement('canvas');
      faceCanvas.width = 256;
      faceCanvas.height = 256;
      const faceCtx = faceCanvas.getContext('2d');
      faceCtx.fillStyle = '#e6b89c';
      faceCtx.fillRect(0, 0, 256, 256);
      const faceTex = new THREE.CanvasTexture(faceCanvas);
      faceTex.colorSpace = THREE.SRGBColorSpace;
      const faceFrontMat = new THREE.MeshStandardMaterial({
        map: faceTex,
        roughness: 0.58,
      });
      const headMultiMat = [skinMat, skinMat, skinMat, skinMat, skinMat, faceFrontMat];
      const playerHeadMeshes = [];
      const playerShadesMeshes = [];
      let customFaceActive = false;

      function applyCustomFaceImage(img, persistToStorage = true) {
        if (!img || !img.width || !img.height) return;
        const size = Math.min(img.width, img.height);
        const sx = (img.width - size) * 0.5;
        const sy = (img.height - size) * 0.42;
        faceCtx.clearRect(0, 0, 256, 256);
        faceCtx.drawImage(img, sx, Math.max(0, sy), size, size, 0, 0, 256, 256);
        faceTex.needsUpdate = true;
        customFaceActive = true;
        for (let i = 0; i < playerHeadMeshes.length; i++) {
          playerHeadMeshes[i].material = headMultiMat;
        }
        for (let i = 0; i < playerShadesMeshes.length; i++) {
          playerShadesMeshes[i].visible = false;
        }
        if (persistToStorage) {
          try {
            const dataUrl = faceCanvas.toDataURL('image/jpeg', 0.86);
            window.localStorage.setItem(FACE_STORAGE_KEY, dataUrl);
          } catch {
            // Ignore localStorage quota restrictions
          }
        }
      }

      try {
        const savedFace = window.localStorage.getItem(FACE_STORAGE_KEY);
        if (savedFace) {
          const savedFaceImg = new Image();
          savedFaceImg.onload = () => applyCustomFaceImage(savedFaceImg, false);
          savedFaceImg.src = savedFace;
        }
      } catch {
        // Ignore storage errors
      }

      const jacketMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.55 });
      const shirtMat = new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.7 });
      const pantsMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 });
      const shoeMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.65 });
      const gunMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.8, roughness: 0.25 });
      const rpgOliveMat = new THREE.MeshStandardMaterial({ color: 0x3f4d36, metalness: 0.4, roughness: 0.6 });

      function buildSeatedPlayerMesh(mode = 'cockpit') {
        const g = new THREE.Group();
        const torso = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.56, 0.28), jacketMat);
        torso.position.y = 0.28;
        torso.castShadow = true;
        const chest = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.48, 0.3), shirtMat);
        chest.position.set(0, 0.28, -0.01);
        const head = new THREE.Mesh(
          new THREE.BoxGeometry(0.32, 0.34, 0.32),
          customFaceActive ? headMultiMat : skinMat
        );
        head.position.y = 0.75;
        head.castShadow = true;
        playerHeadMeshes.push(head);
        const hair = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.14, 0.35), carbonMat);
        hair.position.set(0, 0.91, 0.01);
        const shades = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.06), carbonMat);
        shades.position.set(0, 0.77, -0.16);
        shades.visible = !customFaceActive;
        playerShadesMeshes.push(shades);
        g.add(torso, chest, head, hair, shades);

        [-0.32, 0.32].forEach((ax) => {
          const arm = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.48, 0.16), jacketMat);
          arm.position.set(ax, 0.38, -0.2);
          arm.rotation.x = mode === 'tank' ? Math.PI * 0.26 : Math.PI * 0.42;
          arm.castShadow = true;
          g.add(arm);
        });

        if (mode !== 'tank') {
          [-0.14, 0.14].forEach((lx) => {
            const thigh = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.44), pantsMat);
            thigh.position.set(lx, 0.06, -0.22);
            const shin = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.42, 0.18), pantsMat);
            shin.position.set(lx, -0.18, -0.4);
            const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 0.26), shoeMat);
            shoe.position.set(lx, -0.4, -0.44);
            g.add(thigh, shin, shoe);
          });
        }
        return g;
      }

      const headlightMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0xfffbeb,
        emissiveIntensity: 2.6,
      });
      const neonTailMat = new THREE.MeshStandardMaterial({
        color: 0xff1f4b,
        emissive: 0xff003c,
        emissiveIntensity: 2.4,
        roughness: 0.1,
      });
      const tireMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.88 });
      const rimMat = new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        roughness: 0.16,
        metalness: 0.95,
        envMapIntensity: 1.4,
      });

      const bodyProfile = new THREE.Shape();
      bodyProfile.moveTo(-2.15, 0.22);
      bodyProfile.lineTo(2.15, 0.24);
      bodyProfile.lineTo(2.2, 0.68);
      bodyProfile.lineTo(1.85, 0.84);
      bodyProfile.lineTo(1.05, 1.12);
      bodyProfile.lineTo(0.78, 0.86);
      bodyProfile.lineTo(-0.82, 0.86);
      bodyProfile.lineTo(-1.12, 0.82);
      bodyProfile.lineTo(-2.05, 0.68);
      bodyProfile.lineTo(-2.18, 0.42);
      bodyProfile.closePath();

      const carBodyGeo = new THREE.ExtrudeGeometry(bodyProfile, {
        depth: 1.78,
        bevelEnabled: true,
        bevelThickness: 0.08,
        bevelSize: 0.06,
        bevelSegments: 2,
      });
      carBodyGeo.rotateY(-Math.PI / 2);
      carBodyGeo.translate(0.89, 0, 0);

      const wheelRadius = 0.38;
      const wheelWidth = 0.28;
      const tireGeo = new THREE.CylinderGeometry(wheelRadius, wheelRadius, wheelWidth, 20);
      tireGeo.rotateZ(Math.PI / 2);
      const rimGeo = new THREE.CylinderGeometry(0.24, 0.24, wheelWidth + 0.02, 12);
      rimGeo.rotateZ(Math.PI / 2);
      const spokeGeo = new THREE.BoxGeometry(wheelWidth + 0.04, 0.42, 0.06);

      function buildSportsCar() {
        const root = new THREE.Group();
        const body = new THREE.Group();
        body.rotation.order = 'YXZ';
        root.add(body);

        const mainHull = new THREE.Mesh(carBodyGeo, paintMat);
        mainHull.castShadow = true;
        mainHull.receiveShadow = true;
        body.add(mainHull);

        const riderGroup = buildSeatedPlayerMesh('cockpit');
        riderGroup.position.set(-0.36, 0.56, 0.14);
        riderGroup.scale.setScalar(0.86);
        body.add(riderGroup);

        const steerWheel = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.025, 6, 14), carbonMat);
        steerWheel.position.set(-0.36, 0.92, -0.42);
        steerWheel.rotation.x = 0.4;
        body.add(steerWheel);

        const splitter = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.08, 0.48), carbonMat);
        splitter.position.set(0, 0.22, -2.06);
        body.add(splitter);

        [-0.95, 0.95].forEach((sx) => {
          const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 2.55), carbonMat);
          skirt.position.set(sx, 0.26, 0);
          body.add(skirt);
        });

        const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.44, 1.62), cockpitGlassMat);
        canopy.position.set(0, 1.12, 0.04);
        canopy.rotation.x = 0.05;
        canopy.renderOrder = 2;
        body.add(canopy);

        const roofBar = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.08, 0.2), carbonMat);
        roofBar.position.set(0, 1.32, 0.72);
        body.add(roofBar);

        const hoodScoop = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.07, 0.68), carbonMat);
        hoodScoop.position.set(0, 0.78, -1.35);
        body.add(hoodScoop);

        const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.07, 0.36), carbonMat);
        wingBlade.position.set(0, 1.24, 1.98);
        wingBlade.rotation.x = 0.14;
        wingBlade.castShadow = true;
        body.add(wingBlade);

        [-0.56, 0.56].forEach((wx) => {
          const strut = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.36, 0.16), carbonMat);
          strut.position.set(wx, 1.04, 1.95);
          body.add(strut);
        });

        const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.18, 0.24), carbonMat);
        diffuser.position.set(0, 0.28, 2.16);
        body.add(diffuser);

        const tailMat = neonTailMat.clone();
        const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.07, 0.07), tailMat);
        tailBar.position.set(0, 0.68, 2.23);
        body.add(tailBar);

        [-0.68, 0.68].forEach((lx) => {
          const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.12, 0.1), headlightMat);
          lamp.position.set(lx, 0.56, -2.21);
          body.add(lamp);

          const tailBlade = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.15, 0.09), tailMat);
          tailBlade.position.set(lx, 0.66, 2.22);
          body.add(tailBlade);
        });

        const tailGlowLight = new THREE.PointLight(0xff003c, 0.8, 7.5, 2);
        tailGlowLight.position.set(0, 0.7, 2.55);
        body.add(tailGlowLight);

        const headSpot = new THREE.SpotLight(0xfffbeb, 1.0, 36, Math.PI / 5, 0.55, 1.5);
        headSpot.position.set(0, 0.65, -2.1);
        headSpot.target.position.set(0, 0.1, -16);
        body.add(headSpot, headSpot.target);

        const wheels = [];
        [
          { x: -0.94, z: -1.36, isFront: true },
          { x: 0.94, z: -1.36, isFront: true },
          { x: -0.94, z: 1.36, isFront: false },
          { x: 0.94, z: 1.36, isFront: false },
        ].forEach((wc) => {
          const steerPivot = new THREE.Group();
          steerPivot.position.set(wc.x, wheelRadius, wc.z);
          const spinGroup = new THREE.Group();
          const tire = new THREE.Mesh(tireGeo, tireMat);
          tire.castShadow = true;
          spinGroup.add(tire);
          spinGroup.add(new THREE.Mesh(rimGeo, rimMat));
          const spoke1 = new THREE.Mesh(spokeGeo, carbonMat);
          const spoke2 = new THREE.Mesh(spokeGeo, carbonMat);
          spoke2.rotation.x = Math.PI / 2;
          spinGroup.add(spoke1, spoke2);
          steerPivot.add(spinGroup);
          root.add(steerPivot);
          wheels.push({ steerPivot, spinGroup, isFront: wc.isFront });
        });

        return { root, body, wheels, tailMat, tailGlowLight, headSpot, riderGroup };
      }

      function buildFighterJet() {
        const root = new THREE.Group();
        const body = new THREE.Group();
        body.rotation.order = 'YXZ';
        root.add(body);

        // Sleek Supersonic Fuselage (along Z: front -Z, exhaust +Z)
        const fuse = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.78, 8.8, 12), jetBodyMat);
        fuse.rotation.x = Math.PI / 2;
        fuse.position.set(0, 1.38, 0.2);
        fuse.castShadow = true;
        body.add(fuse);

        const radome = new THREE.Mesh(new THREE.ConeGeometry(0.62, 2.8, 12), jetDarkMat);
        radome.rotation.x = -Math.PI / 2;
        radome.position.set(0, 1.38, -5.6);
        radome.castShadow = true;
        body.add(radome);

        // Side Intake Nacelles
        [-0.86, 0.86].forEach((ix) => {
          const intake = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.65, 4.4), jetDarkMat);
          intake.position.set(ix, 1.24, -0.4);
          intake.castShadow = true;
          body.add(intake);
        });

        // Swept Delta Wings (custom 2D extruded wing planform)
        const wingShape = new THREE.Shape();
        wingShape.moveTo(0.6, -1.6);
        wingShape.lineTo(5.6, 1.8);
        wingShape.lineTo(5.6, 2.8);
        wingShape.lineTo(0.6, 3.0);
        wingShape.closePath();
        const deltaGeo = new THREE.ExtrudeGeometry(wingShape, { depth: 0.14, bevelEnabled: false });
        deltaGeo.rotateX(Math.PI / 2);

        const rightWing = new THREE.Mesh(deltaGeo, jetBodyMat);
        rightWing.position.set(0, 1.28, 0.1);
        rightWing.castShadow = true;
        const leftWing = rightWing.clone();
        leftWing.scale.x = -1;
        body.add(rightWing, leftWing);

        // Twin Cantilevered Vertical Tail Stabilizers
        [-0.75, 0.75].forEach((tx) => {
          const fin = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.85, 2.1), jetDarkMat);
          fin.position.set(tx, 2.35, 3.5);
          fin.rotation.x = -0.32;
          fin.rotation.z = tx > 0 ? -0.22 : 0.22;
          fin.castShadow = true;
          body.add(fin);
        });

        // Underwing Air-to-Air Missile Pylons + Visual Missiles
        [-3.2, 3.2].forEach((mx) => {
          const missileBody = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 1.9, 8), planeWhiteMat);
          missileBody.rotation.x = Math.PI / 2;
          missileBody.position.set(mx, 1.0, 1.2);
          const warhead = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.3, 8), planeAccentMat);
          warhead.rotation.x = -Math.PI / 2;
          warhead.position.set(mx, 1.0, 0.1);
          body.add(missileBody, warhead);
        });

        // Clear Bubble Canopy + Seated Fighter Pilot
        const riderGroup = buildSeatedPlayerMesh('cockpit');
        riderGroup.position.set(0, 1.66, -2.05);
        riderGroup.scale.setScalar(0.84);
        body.add(riderGroup);

        const canopy = new THREE.Mesh(new THREE.CapsuleGeometry(0.58, 1.9, 6, 12), cockpitGlassMat);
        canopy.rotation.x = Math.PI / 2;
        canopy.scale.set(0.95, 1.0, 0.86);
        canopy.position.set(0, 1.98, -2.1);
        canopy.renderOrder = 2;
        body.add(canopy);

        // Twin Afterburner Nozzles + Dynamic Exhaust Plumes
        const afterburners = [];
        [-0.36, 0.36].forEach((ex) => {
          const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 0.75, 12), carbonMat);
          nozzle.rotation.x = Math.PI / 2;
          nozzle.position.set(ex, 1.38, 4.75);
          body.add(nozzle);

          const flame = new THREE.Mesh(
            new THREE.ConeGeometry(0.28, 2.2, 10),
            afterburnerMat
          );
          flame.rotation.x = Math.PI / 2;
          flame.position.set(ex, 1.38, 6.0);
          flame.visible = false;
          body.add(flame);
          afterburners.push(flame);
        });

        // Retractable Landing Gear Wheels
        const jetWheelGeo = new THREE.CylinderGeometry(0.26, 0.26, 0.18, 10);
        jetWheelGeo.rotateZ(Math.PI / 2);
        const wheels = [];
        const gearMeshes = [];
        [
          { x: 0, z: -3.5 },
          { x: -1.35, z: 0.9 },
          { x: 1.35, z: 0.9 },
        ].forEach((gp) => {
          const g = new THREE.Group();
          const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.75, 6), chromeMat);
          strut.position.set(gp.x, 0.65, gp.z);
          const wheel = new THREE.Mesh(jetWheelGeo, tireMat);
          wheel.position.set(gp.x, 0.26, gp.z);
          g.add(strut, wheel);
          body.add(g);
          gearMeshes.push(g);
          wheels.push({ steerPivot: wheel, spinGroup: wheel, isFront: gp.x === 0 });
        });

        return { root, body, wheels, riderGroup, afterburners, gearMeshes };
      }

      function buildSpaceRocket() {
        const root = new THREE.Group();
        const body = new THREE.Group();
        body.rotation.order = 'YXZ';
        root.add(body);

        // Quad Stabilizer Landing Legs / Aero Fins
        for (let i = 0; i < 4; i++) {
          const ang = (i * Math.PI) / 2 + Math.PI / 4;
          const fin = new THREE.Mesh(new THREE.BoxGeometry(0.28, 4.4, 2.6), jetDarkMat);
          fin.position.set(Math.cos(ang) * 2.2, 2.3, Math.sin(ang) * 2.2);
          fin.rotation.y = -ang + Math.PI / 2;
          fin.castShadow = true;
          body.add(fin);
        }

        // Core Orange Cryogenic Booster Stage
        const coreStage = new THREE.Mesh(
          new THREE.CylinderGeometry(1.65, 1.85, 11.0, 18),
          rocketOrangeMat
        );
        coreStage.position.set(0, 6.8, 0);
        coreStage.castShadow = true;
        body.add(coreStage);

        // Side Solid Rocket Boosters (SRBs)
        [-2.35, 2.35].forEach((bx) => {
          const srb = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.68, 9.6, 12), rocketWhiteMat);
          srb.position.set(bx, 6.0, 0);
          srb.castShadow = true;
          const srbNose = new THREE.Mesh(new THREE.ConeGeometry(0.62, 1.8, 12), rocketWhiteMat);
          srbNose.position.set(bx, 11.7, 0);
          body.add(srb, srbNose);
        });

        // White Upper Orbital Stage & Interstage Ring
        const interstage = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 1.66, 1.2, 16), carbonMat);
        interstage.position.set(0, 12.9, 0);
        const upperStage = new THREE.Mesh(new THREE.CylinderGeometry(1.42, 1.55, 4.8, 18), rocketWhiteMat);
        upperStage.position.set(0, 15.9, 0);
        upperStage.castShadow = true;
        body.add(interstage, upperStage);

        // Crew Capsule + Panoramic Viewport + Seated Astronaut Player
        const capsuleRing = new THREE.Mesh(new THREE.CylinderGeometry(1.12, 1.42, 1.4, 16), rocketWhiteMat);
        capsuleRing.position.set(0, 19.0, 0);
        body.add(capsuleRing);

        const riderGroup = buildSeatedPlayerMesh('cockpit');
        riderGroup.position.set(0, 19.2, 0.1);
        riderGroup.scale.setScalar(0.95);
        body.add(riderGroup);

        const capsuleDome = new THREE.Mesh(
          new THREE.CylinderGeometry(0.75, 1.15, 1.8, 16),
          cockpitGlassMat
        );
        capsuleDome.position.set(0, 20.5, 0);
        capsuleDome.renderOrder = 2;
        body.add(capsuleDome);

        const escapeTower = new THREE.Mesh(new THREE.ConeGeometry(0.45, 2.6, 10), planeAccentMat);
        escapeTower.position.set(0, 22.6, 0);
        body.add(escapeTower);

        // Engine Nozzle Bells + Blast Exhaust Plume
        const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 1.15, 1.4, 14), carbonMat);
        nozzle.position.set(0, 0.85, 0);
        body.add(nozzle);

        const rocketFlame = new THREE.Mesh(new THREE.ConeGeometry(1.45, 8.5, 14), rocketFlameMat);
        rocketFlame.rotation.x = Math.PI;
        rocketFlame.position.set(0, -3.6, 0);
        rocketFlame.visible = false;
        body.add(rocketFlame);

        return { root, body, wheels: [], riderGroup, rocketFlame };
      }

      function buildAirliner() {
        const root = new THREE.Group();
        const body = new THREE.Group();
        body.rotation.order = 'YXZ';
        root.add(body);

        // Widebody Passenger Jet Fuselage
        const fuse = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.25, 13.8, 18), planeWhiteMat);
        fuse.rotation.x = Math.PI / 2;
        fuse.position.set(0, 2.15, 0.2);
        fuse.castShadow = true;
        body.add(fuse);

        const nose = new THREE.Mesh(new THREE.SphereGeometry(1.35, 16, 12), planeWhiteMat);
        nose.scale.set(1.0, 1.0, 1.7);
        nose.position.set(0, 2.08, -6.6);
        body.add(nose);

        const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.74, 0.34, 12.8), airlinerBlueMat);
        stripe.position.set(0, 2.05, 0.2);
        body.add(stripe);

        const riderGroup = buildSeatedPlayerMesh('cockpit');
        riderGroup.position.set(-0.38, 2.28, -5.85);
        riderGroup.scale.setScalar(0.86);
        body.add(riderGroup);

        const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.72, 1.3), cockpitGlassMat);
        windshield.position.set(0, 2.75, -6.15);
        windshield.rotation.x = 0.26;
        windshield.renderOrder = 2;
        body.add(windshield);

        // Broad Swept Commercial Wings + Twin Large Turbofans
        const wing = new THREE.Mesh(new THREE.BoxGeometry(18.6, 0.24, 3.0), planeWhiteMat);
        wing.position.set(0, 1.65, -0.4);
        wing.castShadow = true;
        body.add(wing);

        [-4.2, 4.2].forEach((ex) => {
          const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.56, 2.4, 14), airlinerBlueMat);
          pod.rotation.x = Math.PI / 2;
          pod.position.set(ex, 1.08, -1.2);
          pod.castShadow = true;
          body.add(pod);
        });

        const hTail = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.18, 1.45), planeWhiteMat);
        hTail.position.set(0, 2.2, 6.4);
        const vTail = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.2, 2.2), airlinerBlueMat);
        vTail.position.set(0, 3.7, 6.3);
        vTail.rotation.x = -0.26;
        vTail.castShadow = true;
        body.add(hTail, vTail);

        const airWheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.28, 12);
        airWheelGeo.rotateZ(Math.PI / 2);
        const wheels = [];
        [
          { x: 0, z: -5.4 },
          { x: -1.8, z: 0.6 },
          { x: 1.8, z: 0.6 },
        ].forEach((gp) => {
          const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.85, 8), chromeMat);
          strut.position.set(gp.x, 0.75, gp.z);
          const wheel = new THREE.Mesh(airWheelGeo, tireMat);
          wheel.position.set(gp.x, 0.42, gp.z);
          body.add(strut, wheel);
          wheels.push({ steerPivot: wheel, spinGroup: wheel, isFront: gp.x === 0 });
        });

        return { root, body, wheels, riderGroup };
      }

      function buildArmyTruck() {
        const root = new THREE.Group();
        const body = new THREE.Group();
        body.rotation.order = 'YXZ';
        root.add(body);

        const cab = new THREE.Mesh(new THREE.BoxGeometry(2.55, 1.75, 2.6), tankArmorMat);
        cab.position.set(0, 1.55, -2.2);
        cab.castShadow = true;
        body.add(cab);

        const hood = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.95, 1.45), tankArmorMat);
        hood.position.set(0, 1.15, -3.9);
        hood.castShadow = true;
        body.add(hood);

        const riderGroup = buildSeatedPlayerMesh('cockpit');
        riderGroup.position.set(-0.62, 1.56, -2.25);
        riderGroup.scale.setScalar(0.92);
        body.add(riderGroup);

        const windshield = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.75, 0.14), cockpitGlassMat);
        windshield.position.set(0, 1.98, -3.52);
        windshield.renderOrder = 2;
        body.add(windshield);

        // Covered Heavy Troop Cargo Bed
        const bedFloor = new THREE.Mesh(new THREE.BoxGeometry(2.65, 0.45, 5.1), tankSteelMat);
        bedFloor.position.set(0, 0.95, 1.75);
        const canopyTop = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.65, 4.9), tankArmorMat);
        canopyTop.position.set(0, 1.98, 1.75);
        canopyTop.castShadow = true;
        body.add(bedFloor, canopyTop);

        const tailMat = neonTailMat.clone();
        [-0.95, 0.95].forEach((lx) => {
          const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 0.08), headlightMat);
          hl.position.set(lx, 0.92, -4.64);
          const tl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 0.08), tailMat);
          tl.position.set(lx, 0.95, 4.32);
          body.add(hl, tl);
        });

        const tWheelR = 0.56;
        const tTireGeo = new THREE.CylinderGeometry(tWheelR, tWheelR, 0.38, 14);
        tTireGeo.rotateZ(Math.PI / 2);
        const wheels = [];
        [
          { x: -1.32, z: -2.9, isFront: true },
          { x: 1.32, z: -2.9, isFront: true },
          { x: -1.32, z: 0.7, isFront: false },
          { x: 1.32, z: 0.7, isFront: false },
          { x: -1.32, z: 2.7, isFront: false },
          { x: 1.32, z: 2.7, isFront: false },
        ].forEach((wc) => {
          const steerPivot = new THREE.Group();
          steerPivot.position.set(wc.x, tWheelR, wc.z);
          const spinGroup = new THREE.Group();
          const tire = new THREE.Mesh(tTireGeo, tireMat);
          tire.castShadow = true;
          spinGroup.add(tire);
          steerPivot.add(spinGroup);
          root.add(steerPivot);
          wheels.push({ steerPivot, spinGroup, isFront: wc.isFront });
        });

        return { root, body, wheels, tailMat, riderGroup };
      }

      const heavyTruckCabMat = new THREE.MeshStandardMaterial({
        color: 0xea580c,
        metalness: 0.48,
        roughness: 0.34,
      });
      const heavyTruckBedMat = new THREE.MeshStandardMaterial({
        color: 0x334155,
        metalness: 0.45,
        roughness: 0.58,
      });

      function buildHeavyTruck() {
        const root = new THREE.Group();
        const body = new THREE.Group();
        body.rotation.order = 'YXZ';
        root.add(body);

        const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.46, 8.9), carbonMat);
        chassis.position.set(0, 0.85, 0);
        chassis.castShadow = true;
        body.add(chassis);

        const cab = new THREE.Mesh(new THREE.BoxGeometry(2.55, 1.85, 2.65), heavyTruckCabMat);
        cab.position.set(0, 1.82, -2.25);
        cab.castShadow = true;
        body.add(cab);

        const hood = new THREE.Mesh(new THREE.BoxGeometry(2.35, 1.05, 1.45), heavyTruckCabMat);
        hood.position.set(0, 1.42, -3.95);
        hood.castShadow = true;
        body.add(hood);

        const bullbar = new THREE.Mesh(new THREE.BoxGeometry(2.45, 0.55, 0.26), chromeMat);
        bullbar.position.set(0, 1.08, -4.74);
        body.add(bullbar);

        [-1.08, 1.08].forEach((sx) => {
          const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 2.2, 8), chromeMat);
          stack.position.set(sx, 2.35, -1.05);
          body.add(stack);
        });

        const riderGroup = buildSeatedPlayerMesh('cockpit');
        riderGroup.position.set(-0.62, 1.82, -2.25);
        riderGroup.scale.setScalar(0.92);
        body.add(riderGroup);

        const windshield = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.78, 0.14), cockpitGlassMat);
        windshield.position.set(0, 2.22, -3.58);
        windshield.renderOrder = 2;
        body.add(windshield);

        // Flatbed Cargo Box & Secured Supply Crates
        const bedFloor = new THREE.Mesh(new THREE.BoxGeometry(2.68, 0.36, 5.2), heavyTruckBedMat);
        bedFloor.position.set(0, 1.16, 1.85);
        const sideL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.72, 5.2), heavyTruckBedMat);
        sideL.position.set(-1.27, 1.68, 1.85);
        const sideR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.72, 5.2), heavyTruckBedMat);
        sideR.position.set(1.27, 1.68, 1.85);
        const crate1 = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.05, 2.0), trainWoodMat);
        crate1.position.set(0, 1.86, 1.05);
        crate1.castShadow = true;
        const crate2 = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.9, 1.8), heavyTruckCabMat);
        crate2.position.set(0, 1.78, 3.25);
        body.add(bedFloor, sideL, sideR, crate1, crate2);

        const tailMat = neonTailMat.clone();
        [-0.95, 0.95].forEach((lx) => {
          const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.2, 0.08), headlightMat);
          hl.position.set(lx, 1.15, -4.68);
          const tl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.2, 0.08), tailMat);
          tl.position.set(lx, 1.15, 4.48);
          body.add(hl, tl);
        });

        const tWheelR = 0.56;
        const tTireGeo = new THREE.CylinderGeometry(tWheelR, tWheelR, 0.4, 14);
        tTireGeo.rotateZ(Math.PI / 2);
        const wheels = [];
        [
          { x: -1.34, z: -2.95, isFront: true },
          { x: 1.34, z: -2.95, isFront: true },
          { x: -1.34, z: 0.75, isFront: false },
          { x: 1.34, z: 0.75, isFront: false },
          { x: -1.34, z: 2.75, isFront: false },
          { x: 1.34, z: 2.75, isFront: false },
        ].forEach((wc) => {
          const steerPivot = new THREE.Group();
          steerPivot.position.set(wc.x, tWheelR, wc.z);
          const spinGroup = new THREE.Group();
          const tire = new THREE.Mesh(tTireGeo, tireMat);
          tire.castShadow = true;
          spinGroup.add(tire);
          steerPivot.add(spinGroup);
          root.add(steerPivot);
          wheels.push({ steerPivot, spinGroup, isFront: wc.isFront });
        });

        return { root, body, wheels, tailMat, riderGroup };
      }

      function buildTrainLocomotive() {
        const root = new THREE.Group();
        const body = new THREE.Group();
        body.rotation.order = 'YXZ';
        root.add(body);

        // Heavy Chassis Deck & Cowcatcher
        const frame = new THREE.Mesh(new THREE.BoxGeometry(3.15, 0.65, 11.4), carbonMat);
        frame.position.set(0, 0.85, 0);
        frame.castShadow = true;
        body.add(frame);

        const cowcatcher = new THREE.Mesh(new THREE.ConeGeometry(1.6, 1.3, 4), trainGoldMat);
        cowcatcher.rotation.y = Math.PI / 4;
        cowcatcher.rotation.x = -Math.PI / 2;
        cowcatcher.position.set(0, 0.55, -6.15);
        body.add(cowcatcher);

        // Long Diesel Nose Hood + Gold Racing Stripe
        const hood = new THREE.Mesh(new THREE.BoxGeometry(2.55, 2.25, 6.4), trainRedMat);
        hood.position.set(0, 2.3, -1.9);
        hood.castShadow = true;
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.62, 0.26, 6.45), trainGoldMat);
        stripe.position.set(0, 1.85, -1.9);
        body.add(hood, stripe);

        // Smokestack
        const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 0.9, 10), carbonMat);
        stack.position.set(0, 3.7, -3.4);
        body.add(stack);

        // Driver Cab + Clear Windshield + Visible Conductor Character
        const cab = new THREE.Mesh(new THREE.BoxGeometry(3.0, 2.65, 3.4), trainRedMat);
        cab.position.set(0, 2.52, 3.15);
        cab.castShadow = true;
        body.add(cab);

        const riderGroup = buildSeatedPlayerMesh('cockpit');
        riderGroup.position.set(-0.65, 2.25, 2.8);
        riderGroup.scale.setScalar(0.95);
        body.add(riderGroup);

        const windshield = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.1, 0.16), cockpitGlassMat);
        windshield.position.set(0, 2.95, 1.42);
        windshield.renderOrder = 2;
        body.add(windshield);

        // Twin Bright Headlights
        [-0.85, 0.85].forEach((lx) => {
          const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 6), headlightMat);
          lamp.position.set(lx, 2.15, -5.12);
          body.add(lamp);
        });

        // 6 Flanged Steel Locomotive Wheels
        const tWheelGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.24, 14);
        tWheelGeo.rotateZ(Math.PI / 2);
        const wheels = [];
        [-3.8, -1.8, 0.4, 2.6, 4.2].forEach((wz) => {
          [-1.12, 1.12].forEach((wx) => {
            const steerPivot = new THREE.Group();
            steerPivot.position.set(wx, 0.46, wz);
            const spinGroup = new THREE.Group();
            spinGroup.add(new THREE.Mesh(tWheelGeo, chromeMat));
            steerPivot.add(spinGroup);
            root.add(steerPivot);
            wheels.push({ steerPivot, spinGroup, isFront: false });
          });
        });

        // 3 Trailing Articulated Rail Cars (Passenger Coach + Rideable Flatbed + Caboose)
        const coaches = [];
        const addCoachWheels = (grp) => {
          [-3.4, -2.0, 2.0, 3.4].forEach((wz) => {
            [-1.1, 1.1].forEach((wx) => {
              const w = new THREE.Mesh(tWheelGeo, chromeMat);
              w.position.set(wx, 0.46, wz);
              grp.add(w);
            });
          });
        };

        // Coach 1: Express Passenger Car
        const pCar = new THREE.Group();
        const pHull = new THREE.Mesh(new THREE.BoxGeometry(2.95, 2.65, 9.2), busTealMat);
        pHull.position.set(0, 2.05, 0);
        pHull.castShadow = true;
        const pWin = new THREE.Mesh(new THREE.BoxGeometry(3.0, 1.0, 7.6), glassMat);
        pWin.position.set(0, 2.35, 0);
        const pRoof = new THREE.Mesh(new THREE.BoxGeometry(2.98, 0.3, 9.3), busCreamMat);
        pRoof.position.set(0, 3.45, 0);
        pCar.add(pHull, pWin, pRoof);
        addCoachWheels(pCar);
        scene.add(pCar);
        coaches.push({ mesh: pCar, distBehind: 11.4, isFlatbed: false });

        // Coach 2: Walkable / Rideable Flatbed Cargo Car (y = 1.48 deck!)
        const flatCar = new THREE.Group();
        const flatChassis = new THREE.Mesh(new THREE.BoxGeometry(3.05, 0.52, 9.0), carbonMat);
        flatChassis.position.set(0, 0.92, 0);
        const flatDeck = new THREE.Mesh(new THREE.BoxGeometry(2.96, 0.3, 8.8), trainWoodMat);
        flatDeck.position.set(0, 1.33, 0);
        flatDeck.receiveShadow = true;
        const crateFront = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.9, 1.2), trainGoldMat);
        crateFront.position.set(-0.55, 1.9, -3.5);
        flatCar.add(flatChassis, flatDeck, crateFront);
        addCoachWheels(flatCar);
        scene.add(flatCar);
        coaches.push({ mesh: flatCar, distBehind: 21.4, isFlatbed: true });

        // Coach 3: Red Caboose
        const caboose = new THREE.Group();
        const cBody = new THREE.Mesh(new THREE.BoxGeometry(2.9, 2.4, 8.2), trainRedMat);
        cBody.position.set(0, 1.95, 0);
        cBody.castShadow = true;
        const cupola = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.95, 2.8), trainGoldMat);
        cupola.position.set(0, 3.55, 0);
        caboose.add(cBody, cupola);
        addCoachWheels(caboose);
        scene.add(caboose);
        coaches.push({ mesh: caboose, distBehind: 31.0, isFlatbed: false });

        return { root, body, wheels, riderGroup, coaches };
      }

      function buildAirplane() {
        const root = new THREE.Group();
        const body = new THREE.Group();
        body.rotation.order = 'YXZ';
        root.add(body);

        const fuse = new THREE.Mesh(
          new THREE.CylinderGeometry(0.72, 0.62, 6.8, 16),
          planeWhiteMat
        );
        fuse.rotation.x = Math.PI / 2;
        fuse.position.set(0, 1.38, 0.2);
        fuse.castShadow = true;
        fuse.receiveShadow = true;
        body.add(fuse);

        const nose = new THREE.Mesh(new THREE.ConeGeometry(0.72, 1.8, 16), planeAccentMat);
        nose.rotation.x = -Math.PI / 2;
        nose.position.set(0, 1.38, -4.1);
        nose.castShadow = true;
        body.add(nose);

        const tailCone = new THREE.Mesh(new THREE.ConeGeometry(0.62, 2.1, 14), planeWhiteMat);
        tailCone.rotation.x = Math.PI / 2;
        tailCone.position.set(0, 1.42, 4.6);
        body.add(tailCone);

        const cockpitPad = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.24, 1.9), carbonMat);
        cockpitPad.position.set(0, 1.88, -1.05);
        body.add(cockpitPad);

        const riderGroup = buildSeatedPlayerMesh('cockpit');
        riderGroup.position.set(0, 1.84, -1.05);
        riderGroup.scale.setScalar(0.85);
        body.add(riderGroup);

        const canopy = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.72, 2.25), cockpitGlassMat);
        canopy.position.set(0, 2.28, -1.08);
        canopy.rotation.x = 0.06;
        canopy.renderOrder = 2;
        body.add(canopy);

        const canopyFrame = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.08, 0.14), planeAccentMat);
        canopyFrame.position.set(0, 2.6, -0.55);
        body.add(canopyFrame);

        const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.16, 6.2), planeAccentMat);
        stripe.position.set(0, 1.36, 0.3);
        body.add(stripe);

        const wing = new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.16, 2.0), planeWhiteMat);
        wing.position.set(0, 1.18, -0.3);
        wing.castShadow = true;
        wing.receiveShadow = true;
        body.add(wing);

        [-5.45, 5.45].forEach((wx, idx) => {
          const tip = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.7, 1.4), planeAccentMat);
          tip.position.set(wx, 1.45, -0.2);
          tip.rotation.z = idx === 0 ? 0.22 : -0.22;
          body.add(tip);

          const nav = new THREE.Mesh(
            new THREE.SphereGeometry(0.14, 8, 6),
            new THREE.MeshBasicMaterial({ color: idx === 0 ? 0xef4444 : 0x22c55e })
          );
          nav.position.set(wx, 1.78, -0.5);
          body.add(nav);
        });

        [-2.3, 2.3].forEach((ex) => {
          const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.34, 1.6, 12), chromeMat);
          pod.rotation.x = Math.PI / 2;
          pod.position.set(ex, 0.88, -0.6);
          pod.castShadow = true;
          body.add(pod);
          const intake = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.12, 12), carbonMat);
          intake.rotation.x = Math.PI / 2;
          intake.position.set(ex, 0.88, -1.42);
          body.add(intake);
        });

        const hTail = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.12, 1.0), planeWhiteMat);
        hTail.position.set(0, 1.5, 4.35);
        hTail.castShadow = true;
        body.add(hTail);

        const vTail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.75, 1.35), planeAccentMat);
        vTail.position.set(0, 2.32, 4.35);
        vTail.rotation.x = -0.22;
        vTail.castShadow = true;
        body.add(vTail);

        const propGroup = new THREE.Group();
        propGroup.position.set(0, 1.38, -5.05);
        const blade1 = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.16, 0.05), carbonMat);
        const blade2 = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.3, 0.05), carbonMat);
        const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.45, 10), chromeMat);
        spinner.rotation.x = -Math.PI / 2;
        spinner.position.z = -0.15;
        propGroup.add(blade1, blade2, spinner);
        body.add(propGroup);

        const gearGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.72, 8);
        const planeWheelGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.2, 12);
        planeWheelGeo.rotateZ(Math.PI / 2);
        const wheels = [];
        [
          { x: 0, z: -2.9 },
          { x: -1.15, z: 0.4 },
          { x: 1.15, z: 0.4 },
        ].forEach((gp) => {
          const strut = new THREE.Mesh(gearGeo, chromeMat);
          strut.position.set(gp.x, 0.65, gp.z);
          body.add(strut);
          const wheel = new THREE.Mesh(planeWheelGeo, tireMat);
          wheel.position.set(gp.x, 0.28, gp.z);
          wheel.castShadow = true;
          body.add(wheel);
          wheels.push({ steerPivot: wheel, spinGroup: wheel, isFront: gp.x === 0 });
        });

        return { root, body, wheels, propGroup, riderGroup };
      }

      function buildHelicopter() {
        const root = new THREE.Group();
        const body = new THREE.Group();
        body.rotation.order = 'YXZ';
        root.add(body);

        [-1.05, 1.05].forEach((sx) => {
          const skid = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 4.2, 8), chromeMat);
          skid.rotation.x = Math.PI / 2;
          skid.position.set(sx, 0.1, 0);
          body.add(skid);
          [-0.9, 0.9].forEach((sz) => {
            const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.65, 8), chromeMat);
            strut.position.set(sx * 0.85, 0.36, sz);
            strut.rotation.z = sx > 0 ? 0.35 : -0.35;
            body.add(strut);
          });
        });

        const rearCabin = new THREE.Mesh(new THREE.BoxGeometry(1.75, 1.45, 1.85), heliBlueMat);
        rearCabin.position.set(0, 1.32, 0.68);
        rearCabin.castShadow = true;
        rearCabin.receiveShadow = true;
        body.add(rearCabin);

        const cockpitFloor = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.24, 1.65), heliBlueMat);
        cockpitFloor.position.set(0, 0.72, -1.08);
        cockpitFloor.castShadow = true;
        body.add(cockpitFloor);

        const cockpitRoof = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.16, 1.45), heliBlueMat);
        cockpitRoof.position.set(0, 2.0, -0.92);
        cockpitRoof.castShadow = true;
        body.add(cockpitRoof);

        [-0.8, 0.8].forEach((px) => {
          const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.28, 0.12), carbonMat);
          pillar.position.set(px, 1.38, -1.35);
          pillar.rotation.x = 0.28;
          body.add(pillar);
        });

        const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.22, 1.9), planeAccentMat);
        stripe.position.set(0, 1.18, 0.68);
        body.add(stripe);

        const heliSeat = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.72, 0.2), carbonMat);
        heliSeat.position.set(0, 1.2, -0.58);
        body.add(heliSeat);
        const cyclic = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.55, 6), chromeMat);
        cyclic.position.set(0, 1.08, -1.45);
        cyclic.rotation.x = -0.25;
        body.add(cyclic);

        const riderGroup = buildSeatedPlayerMesh('cockpit');
        riderGroup.position.set(0, 0.92, -0.96);
        riderGroup.scale.setScalar(0.92);
        body.add(riderGroup);

        const noseGlass = new THREE.Mesh(new THREE.SphereGeometry(0.96, 16, 12), cockpitGlassMat);
        noseGlass.scale.set(0.94, 0.84, 1.42);
        noseGlass.position.set(0, 1.36, -1.46);
        noseGlass.renderOrder = 2;
        body.add(noseGlass);

        const turbine = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.56, 2.0, 10), carbonMat);
        turbine.rotation.x = Math.PI / 2;
        turbine.position.set(0, 2.24, 0.2);
        turbine.castShadow = true;
        body.add(turbine);

        const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.34, 3.8, 10), heliBlueMat);
        boom.rotation.x = Math.PI / 2;
        boom.position.set(0, 1.48, 3.4);
        boom.castShadow = true;
        body.add(boom);

        const tailFin = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.25, 0.72), planeAccentMat);
        tailFin.position.set(0, 1.88, 5.15);
        tailFin.rotation.x = -0.25;
        body.add(tailFin);

        const mainRotorGroup = new THREE.Group();
        mainRotorGroup.position.set(0, 2.74, 0);
        const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 0.45, 8), chromeMat);
        mast.position.y = -0.15;
        mainRotorGroup.add(mast);
        for (let b = 0; b < 4; b++) {
          const blade = new THREE.Mesh(new THREE.BoxGeometry(7.8, 0.04, 0.26), carbonMat);
          blade.rotation.y = (b * Math.PI) / 2;
          blade.castShadow = true;
          mainRotorGroup.add(blade);
        }
        body.add(mainRotorGroup);

        const tailRotorGroup = new THREE.Group();
        tailRotorGroup.position.set(0.24, 1.75, 5.15);
        const tBlade1 = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.25, 0.14), planeAccentMat);
        const tBlade2 = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.14, 1.25), planeAccentMat);
        tailRotorGroup.add(tBlade1, tBlade2);
        body.add(tailRotorGroup);

        const heliSpot = new THREE.SpotLight(0xfffbeb, 1.8, 42, Math.PI / 5, 0.5, 1.4);
        heliSpot.position.set(0, 0.65, -2.1);
        heliSpot.target.position.set(0, -4, -14);
        body.add(heliSpot, heliSpot.target);

        return { root, body, wheels: [], mainRotorGroup, tailRotorGroup, riderGroup };
      }

      function buildTank() {
        const root = new THREE.Group();
        const body = new THREE.Group();
        body.rotation.order = 'YXZ';
        root.add(body);

        const hull = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.92, 5.2), tankArmorMat);
        hull.position.set(0, 0.85, 0);
        hull.castShadow = true;
        hull.receiveShadow = true;
        body.add(hull);

        const glacis = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.45, 1.15), tankArmorMat);
        glacis.position.set(0, 0.92, -2.55);
        glacis.rotation.x = 0.48;
        glacis.castShadow = true;
        body.add(glacis);

        const roadWheelGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.42, 12);
        roadWheelGeo.rotateZ(Math.PI / 2);
        const wheels = [];

        [-1.48, 1.48].forEach((tx) => {
          const trackBelt = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.86, 5.6), tireMat);
          trackBelt.position.set(tx, 0.46, 0);
          trackBelt.castShadow = true;
          body.add(trackBelt);

          const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.52, 5.5), tankSteelMat);
          skirt.position.set(tx + (tx > 0 ? 0.28 : -0.28), 0.72, 0);
          skirt.castShadow = true;
          body.add(skirt);

          for (let wz = -2.1; wz <= 2.15; wz += 0.84) {
            const rw = new THREE.Mesh(roadWheelGeo, tankArmorMat);
            rw.position.set(tx, 0.38, wz);
            body.add(rw);
            wheels.push({ steerPivot: rw, spinGroup: rw, isFront: false });
          }
        });

        const turretGroup = new THREE.Group();
        turretGroup.position.set(0, 1.38, 0.15);

        const turretHull = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.76, 2.7), tankArmorMat);
        turretHull.position.set(0, 0.38, 0.15);
        turretHull.castShadow = true;
        turretGroup.add(turretHull);

        const cupolaRing = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.08, 8, 16), tankSteelMat);
        cupolaRing.rotation.x = Math.PI / 2;
        cupolaRing.position.set(-0.42, 0.78, 0.42);
        turretGroup.add(cupolaRing);

        const hatchLid = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.07, 12), tankSteelMat);
        hatchLid.position.set(-0.42, 1.02, 0.82);
        hatchLid.rotation.x = 1.22;
        turretGroup.add(hatchLid);

        const riderGroup = buildSeatedPlayerMesh('tank');
        riderGroup.position.set(-0.42, 0.66, 0.42);
        riderGroup.scale.setScalar(0.9);
        turretGroup.add(riderGroup);

        const barrelGroup = new THREE.Group();
        barrelGroup.position.set(0, 0.44, -1.15);
        const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 3.6, 12), tankSteelMat);
        barrel.rotation.x = Math.PI / 2;
        barrel.position.set(0, 0, -1.65);
        barrel.castShadow = true;
        const muzzleBrake = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.28, 0.42), carbonMat);
        muzzleBrake.position.set(0, 0, -3.45);
        barrelGroup.add(barrel, muzzleBrake);
        turretGroup.add(barrelGroup);

        body.add(turretGroup);

        return { root, body, wheels, turretGroup, barrelGroup, riderGroup };
      }

      function buildBicycle() {
        const root = new THREE.Group();
        const body = new THREE.Group();
        body.rotation.order = 'YXZ';
        root.add(body);

        const bikeWheelRadius = 0.36;
        const bikeTireGeo = new THREE.TorusGeometry(bikeWheelRadius, 0.055, 8, 20);
        bikeTireGeo.rotateY(Math.PI / 2);
        const bikeRimGeo = new THREE.TorusGeometry(bikeWheelRadius - 0.05, 0.025, 6, 18);
        bikeRimGeo.rotateY(Math.PI / 2);
        const bikeSpokeGeo = new THREE.BoxGeometry(0.02, bikeWheelRadius * 1.75, 0.02);

        const wheels = [];
        [{ z: -0.68, isFront: true }, { z: 0.68, isFront: false }].forEach((wc) => {
          const steerPivot = new THREE.Group();
          steerPivot.position.set(0, bikeWheelRadius, wc.z);
          const spinGroup = new THREE.Group();
          const tire = new THREE.Mesh(bikeTireGeo, tireMat);
          tire.castShadow = true;
          spinGroup.add(tire, new THREE.Mesh(bikeRimGeo, chromeMat));
          for (let s = 0; s < 3; s++) {
            const sp = new THREE.Mesh(bikeSpokeGeo, chromeMat);
            sp.rotation.x = (s * Math.PI) / 3;
            spinGroup.add(sp);
          }
          steerPivot.add(spinGroup);
          root.add(steerPivot);
          wheels.push({ steerPivot, spinGroup, isFront: wc.isFront });
        });

        const topTube = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.78, 8), bikeYellowMat);
        topTube.rotation.x = Math.PI / 2 - 0.08;
        topTube.position.set(0, 0.84, -0.04);
        body.add(topTube);

        const downTube = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.82, 8), bikeYellowMat);
        downTube.rotation.x = 0.92;
        downTube.position.set(0, 0.62, -0.18);
        body.add(downTube);

        const seatTube = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.65, 8), bikeYellowMat);
        seatTube.rotation.x = -0.22;
        seatTube.position.set(0, 0.65, 0.24);
        body.add(seatTube);

        const rearStay = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.58, 8), bikeYellowMat);
        rearStay.rotation.x = Math.PI / 2 + 0.15;
        rearStay.position.set(0, 0.42, 0.46);
        body.add(rearStay);

        const fork = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.025, 0.72, 8), chromeMat);
        fork.rotation.x = -0.26;
        fork.position.set(0, 0.72, -0.52);
        body.add(fork);

        const handleBar = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.68, 8), chromeMat);
        handleBar.rotation.z = Math.PI / 2;
        handleBar.position.set(0, 1.05, -0.44);
        body.add(handleBar);

        const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.07, 0.32), carbonMat);
        saddle.position.set(0, 0.98, 0.32);
        body.add(saddle);

        const crankGroup = new THREE.Group();
        crankGroup.position.set(0, 0.38, 0.14);
        const gearRing = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.04, 12), chromeMat);
        gearRing.rotation.z = Math.PI / 2;
        crankGroup.add(gearRing);
        [-0.14, 0.14].forEach((px, idx) => {
          const arm = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.18, 0.04), chromeMat);
          arm.position.set(px, idx === 0 ? 0.08 : -0.08, 0);
          crankGroup.add(arm);
        });
        body.add(crankGroup);

        const riderGroup = new THREE.Group();
        const rTorso = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.54, 0.26), jacketMat);
        rTorso.position.set(0, 1.24, 0.15);
        rTorso.rotation.x = -0.38;
        rTorso.castShadow = true;
        const rChest = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.46, 0.28), shirtMat);
        rChest.position.set(0, 1.24, 0.14);
        rChest.rotation.x = -0.38;
        const rHead = new THREE.Mesh(
          new THREE.BoxGeometry(0.3, 0.32, 0.3),
          customFaceActive ? headMultiMat : skinMat
        );
        rHead.position.set(0, 1.59, -0.02);
        rHead.castShadow = true;
        playerHeadMeshes.push(rHead);
        const rHair = new THREE.Mesh(new THREE.BoxGeometry(0.33, 0.13, 0.33), carbonMat);
        rHair.position.set(0, 1.74, -0.01);
        const rShades = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.08, 0.06), carbonMat);
        rShades.position.set(0, 1.61, -0.17);
        rShades.visible = !customFaceActive;
        playerShadesMeshes.push(rShades);
        [-0.28, 0.28].forEach((ax) => {
          const rArm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.5, 0.15), jacketMat);
          rArm.position.set(ax, 1.24, -0.16);
          rArm.rotation.x = 1.05;
          rArm.castShadow = true;
          riderGroup.add(rArm);
        });

        const leftLegPivot = new THREE.Group();
        leftLegPivot.position.set(-0.14, 0.96, 0.28);
        const lLegMesh = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.52, 0.18), pantsMat);
        lLegMesh.position.y = -0.26;
        const lShoeMesh = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.12, 0.24), shoeMat);
        lShoeMesh.position.set(0, -0.54, -0.04);
        leftLegPivot.add(lLegMesh, lShoeMesh);

        const rightLegPivot = new THREE.Group();
        rightLegPivot.position.set(0.14, 0.96, 0.28);
        const rLegMesh = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.52, 0.18), pantsMat);
        rLegMesh.position.y = -0.26;
        const rShoeMesh = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.12, 0.24), shoeMat);
        rShoeMesh.position.set(0, -0.54, -0.04);
        rightLegPivot.add(rLegMesh, rShoeMesh);

        riderGroup.add(rTorso, rChest, rHead, rHair, rShades, leftLegPivot, rightLegPivot);
        riderGroup.visible = false;
        body.add(riderGroup);

        return { root, body, wheels, crankGroup, riderGroup, leftLegPivot, rightLegPivot };
      }

      function buildMotorcycle() {
        const root = new THREE.Group();
        const body = new THREE.Group();
        body.rotation.order = 'YXZ';
        root.add(body);

        const mWheelR = 0.34;
        const mTireGeo = new THREE.CylinderGeometry(mWheelR, mWheelR, 0.2, 18);
        mTireGeo.rotateZ(Math.PI / 2);
        const mRimGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.22, 12);
        mRimGeo.rotateZ(Math.PI / 2);

        const wheels = [];
        [{ z: -0.78, isFront: true }, { z: 0.78, isFront: false }].forEach((wc) => {
          const steerPivot = new THREE.Group();
          steerPivot.position.set(0, mWheelR, wc.z);
          const spinGroup = new THREE.Group();
          const tire = new THREE.Mesh(mTireGeo, tireMat);
          tire.castShadow = true;
          spinGroup.add(tire, new THREE.Mesh(mRimGeo, rimMat));
          steerPivot.add(spinGroup);
          root.add(steerPivot);
          wheels.push({ steerPivot, spinGroup, isFront: wc.isFront });
        });

        const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.44, 1.35), carbonMat);
        chassis.position.set(0, 0.56, 0.05);
        chassis.castShadow = true;
        body.add(chassis);

        const tank = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.32, 0.68), motoRedMat);
        tank.position.set(0, 0.88, -0.22);
        tank.rotation.x = -0.15;
        tank.castShadow = true;
        body.add(tank);

        const fairing = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.42, 0.55), motoRedMat);
        fairing.position.set(0, 0.84, -0.66);
        fairing.rotation.x = 0.38;
        body.add(fairing);

        const visor = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.26, 0.32), glassMat);
        visor.position.set(0, 1.06, -0.62);
        visor.rotation.x = 0.55;
        body.add(visor);

        const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.14, 0.08), headlightMat);
        lamp.position.set(0, 0.82, -0.94);
        body.add(lamp);

        const tailMat = neonTailMat.clone();
        const tailLamp = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.1, 0.08), tailMat);
        tailLamp.position.set(0, 0.78, 0.88);
        body.add(tailLamp);

        [-0.24, 0.24].forEach((ex) => {
          const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.82, 8), chromeMat);
          pipe.rotation.x = Math.PI / 2 - 0.18;
          pipe.position.set(ex, 0.44, 0.56);
          body.add(pipe);
        });

        const riderGroup = new THREE.Group();
        const mTorso = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.56, 0.28), jacketMat);
        mTorso.position.set(0, 1.18, 0.14);
        mTorso.rotation.x = -0.52;
        mTorso.castShadow = true;
        const mChest = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.46, 0.3), shirtMat);
        mChest.position.set(0, 1.18, 0.13);
        mChest.rotation.x = -0.52;
        const mHead = new THREE.Mesh(
          new THREE.BoxGeometry(0.3, 0.32, 0.3),
          customFaceActive ? headMultiMat : skinMat
        );
        mHead.position.set(0, 1.5, -0.1);
        mHead.castShadow = true;
        playerHeadMeshes.push(mHead);
        const mHair = new THREE.Mesh(new THREE.BoxGeometry(0.33, 0.13, 0.33), carbonMat);
        mHair.position.set(0, 1.65, -0.09);
        const mShades = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.08, 0.06), carbonMat);
        mShades.position.set(0, 1.52, -0.26);
        mShades.visible = !customFaceActive;
        playerShadesMeshes.push(mShades);
        [-0.3, 0.3].forEach((side) => {
          const mArm = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.5, 0.16), jacketMat);
          mArm.position.set(side, 1.16, -0.2);
          mArm.rotation.x = 1.0;
          riderGroup.add(mArm);

          const mLeg = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.52, 0.2), pantsMat);
          mLeg.position.set(side * 0.82, 0.72, 0.05);
          mLeg.rotation.x = -0.45;
          const mShoe = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 0.26), shoeMat);
          mShoe.position.set(side * 0.85, 0.48, 0.2);
          riderGroup.add(mLeg, mShoe);
        });
        riderGroup.add(mTorso, mChest, mHead, mHair, mShades);
        riderGroup.visible = false;
        body.add(riderGroup);

        return { root, body, wheels, tailMat, riderGroup };
      }

      function buildCityBus() {
        const root = new THREE.Group();
        const body = new THREE.Group();
        body.rotation.order = 'YXZ';
        root.add(body);

        const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(2.52, 1.35, 10.4), busTealMat);
        lowerBody.position.set(0, 1.05, 0);
        lowerBody.castShadow = true;
        lowerBody.receiveShadow = true;
        body.add(lowerBody);

        const upperBody = new THREE.Mesh(new THREE.BoxGeometry(2.48, 1.35, 9.0), busCreamMat);
        upperBody.position.set(0, 2.4, 0.6);
        upperBody.castShadow = true;
        body.add(upperBody);

        const roofCap = new THREE.Mesh(new THREE.BoxGeometry(2.48, 0.22, 10.2), busCreamMat);
        roofCap.position.set(0, 2.98, 0);
        body.add(roofCap);

        const riderGroup = buildSeatedPlayerMesh('cockpit');
        riderGroup.position.set(-0.68, 1.72, -4.35);
        riderGroup.scale.setScalar(0.92);
        riderGroup.visible = false;
        body.add(riderGroup);

        const sideGlass = new THREE.Mesh(new THREE.BoxGeometry(2.54, 0.92, 8.8), glassMat);
        sideGlass.position.set(0, 2.25, 0.15);
        body.add(sideGlass);

        const frontGlass = new THREE.Mesh(new THREE.BoxGeometry(2.28, 1.38, 0.14), cockpitGlassMat);
        frontGlass.position.set(0, 2.22, -5.14);
        frontGlass.renderOrder = 2;
        body.add(frontGlass);

        const destSign = new THREE.Mesh(
          new THREE.BoxGeometry(1.65, 0.24, 0.1),
          new THREE.MeshStandardMaterial({
            color: 0xf59e0b,
            emissive: 0xf59e0b,
            emissiveIntensity: 1.6,
          })
        );
        destSign.position.set(0, 2.86, -5.14);
        body.add(destSign);

        [-2.2, 2.1].forEach((az) => {
          const ac = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.34, 1.85), chromeMat);
          ac.position.set(0, 3.24, az);
          ac.castShadow = true;
          body.add(ac);
        });

        const tailMat = neonTailMat.clone();
        [-0.95, 0.95].forEach((lx) => {
          const hl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.18, 0.1), headlightMat);
          hl.position.set(lx, 0.68, -5.22);
          const tl = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.28, 0.1), tailMat);
          tl.position.set(lx, 0.85, 5.22);
          body.add(hl, tl);
        });

        const busWheelR = 0.52;
        const busTireGeo = new THREE.CylinderGeometry(busWheelR, busWheelR, 0.34, 16);
        busTireGeo.rotateZ(Math.PI / 2);
        const busRimGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.36, 10);
        busRimGeo.rotateZ(Math.PI / 2);

        const wheels = [];
        [
          { x: -1.24, z: -3.2, isFront: true },
          { x: 1.24, z: -3.2, isFront: true },
          { x: -1.24, z: 3.1, isFront: false },
          { x: 1.24, z: 3.1, isFront: false },
        ].forEach((wc) => {
          const steerPivot = new THREE.Group();
          steerPivot.position.set(wc.x, busWheelR, wc.z);
          const spinGroup = new THREE.Group();
          const tire = new THREE.Mesh(busTireGeo, tireMat);
          tire.castShadow = true;
          spinGroup.add(tire, new THREE.Mesh(busRimGeo, rimMat));
          steerPivot.add(spinGroup);
          root.add(steerPivot);
          wheels.push({ steerPivot, spinGroup, isFront: wc.isFront });
        });

        return { root, body, wheels, tailMat, riderGroup };
      }

      const spaceCarHullMat = new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        metalness: 0.78,
        roughness: 0.2,
        fog: false,
      });
      const spaceCarAccentMat = new THREE.MeshStandardMaterial({
        color: 0x0284c7,
        emissive: 0x0ea5e9,
        emissiveIntensity: 0.65,
        metalness: 0.6,
        roughness: 0.25,
        fog: false,
      });
      const spaceCarGlowMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        fog: false,
      });

      function buildSpaceCar() {
        const root = new THREE.Group();
        const body = new THREE.Group();
        body.rotation.order = 'YXZ';
        root.add(body);

        // 1. Sleek Wedge Aero-Hull
        const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.54, 4.35), spaceCarHullMat);
        chassis.position.y = 0.56;
        chassis.castShadow = true;
        body.add(chassis);

        const nose = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.34, 1.15), spaceCarAccentMat);
        nose.position.set(0, 0.48, -2.18);
        nose.rotation.x = 0.16;
        body.add(nose);

        // 2. Seated Pilot inside Bubble Canopy
        const riderGroup = buildSeatedPlayerMesh('cockpit');
        riderGroup.position.set(-0.32, 0.58, 0.1);
        riderGroup.scale.setScalar(0.84);
        body.add(riderGroup);

        const bubbleCanopy = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.48, 1.85), cockpitGlassMat);
        bubbleCanopy.position.set(0, 1.04, 0.08);
        bubbleCanopy.renderOrder = 2;
        body.add(bubbleCanopy);

        // 3. Twin Delta Energy Fins & Ion Spoiler
        [-0.96, 0.96].forEach((fx) => {
          const pod = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.34, 3.3), spaceCarAccentMat);
          pod.position.set(fx, 0.54, 0.25);
          const fin = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.48, 1.1), spaceCarHullMat);
          fin.position.set(fx, 0.92, 1.55);
          fin.rotation.x = -0.25;
          body.add(pod, fin);
        });

        const ionWing = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.07, 0.36), spaceCarGlowMat);
        ionWing.position.set(0, 1.14, 1.98);
        body.add(ionWing);

        // 4. Ion Thruster Tailbar & Under-Chassis Hover Repulsors
        const tailMat = new THREE.MeshStandardMaterial({
          color: 0x38bdf8,
          emissive: 0x0ea5e9,
          emissiveIntensity: 2.2,
          fog: false,
        });
        const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.16, 0.12), tailMat);
        tailBar.position.set(0, 0.62, 2.2);
        const noseLed = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.09, 0.09), spaceCarGlowMat);
        noseLed.position.set(0, 0.52, -2.72);
        body.add(tailBar, noseLed);

        const wheels = [];
        [
          { x: -0.96, z: -1.35, isFront: true },
          { x: 0.96, z: -1.35, isFront: true },
          { x: -0.96, z: 1.35, isFront: false },
          { x: 0.96, z: 1.35, isFront: false },
        ].forEach((wc) => {
          const steerPivot = new THREE.Group();
          steerPivot.position.set(wc.x, 0.36, wc.z);
          const spinGroup = new THREE.Group();
          const magRim = new THREE.Mesh(tireGeo, spaceCarAccentMat);
          const magCore = new THREE.Mesh(rimGeo, spaceCarGlowMat);
          spinGroup.add(magRim, magCore);
          steerPivot.add(spinGroup);
          root.add(steerPivot);
          wheels.push({ steerPivot, spinGroup, isFront: wc.isFront });
        });

        return { root, body, wheels, tailMat, riderGroup };
      }

      const rickshawGreenMat = new THREE.MeshStandardMaterial({
        color: 0x059669,
        metalness: 0.45,
        roughness: 0.34,
      });
      const rickshawYellowMat = new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        roughness: 0.52,
        metalness: 0.12,
      });
      const rickshawTrimMat = new THREE.MeshStandardMaterial({
        color: 0xe11d48,
        roughness: 0.42,
      });

      function buildAutoRickshaw() {
        const root = new THREE.Group();
        const body = new THREE.Group();
        body.rotation.order = 'YXZ';
        root.add(body);

        const rWheelR = 0.28;
        const rTireGeo = new THREE.CylinderGeometry(rWheelR, rWheelR, 0.18, 16);
        rTireGeo.rotateZ(Math.PI / 2);
        const rRimGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.2, 10);
        rRimGeo.rotateZ(Math.PI / 2);

        const wheels = [];
        [
          { x: 0, z: -1.12, isFront: true },
          { x: -0.72, z: 0.88, isFront: false },
          { x: 0.72, z: 0.88, isFront: false },
        ].forEach((wc) => {
          const steerPivot = new THREE.Group();
          steerPivot.position.set(wc.x, rWheelR, wc.z);
          const spinGroup = new THREE.Group();
          const tire = new THREE.Mesh(rTireGeo, tireMat);
          tire.castShadow = true;
          spinGroup.add(tire, new THREE.Mesh(rRimGeo, rimMat));
          steerPivot.add(spinGroup);
          root.add(steerPivot);
          wheels.push({ steerPivot, spinGroup, isFront: wc.isFront });
        });

        // Lower green steel chassis & front nose shield
        const floorPan = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.28, 2.35), rickshawGreenMat);
        floorPan.position.set(0, 0.44, 0.08);
        floorPan.castShadow = true;
        const noseShield = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.88, 0.52), rickshawGreenMat);
        noseShield.position.set(0, 0.78, -0.96);
        noseShield.rotation.x = 0.14;
        noseShield.castShadow = true;
        const fender = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 0.54), rickshawYellowMat);
        fender.position.set(0, 0.58, -1.16);
        body.add(floorPan, noseShield, fender);

        // Windshield frame + glass
        const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.54, 0.08), glassMat);
        windshield.position.set(0, 1.38, -0.76);
        windshield.rotation.x = 0.22;
        body.add(windshield);

        // Passenger rear bay + truck-art colorful rear stripe
        const rearBay = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.76, 1.32), rickshawGreenMat);
        rearBay.position.set(0, 0.82, 0.58);
        rearBay.castShadow = true;
        const artStripe = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.16, 0.12), rickshawTrimMat);
        artStripe.position.set(0, 0.68, 1.22);
        const bench = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.26, 0.56), carbonMat);
        bench.position.set(0, 0.72, 0.78);
        body.add(rearBay, artStripe, bench);

        // Iconic Yellow Canvas Roof Canopy & Support Pillars
        const canopyTop = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.18, 1.98), rickshawYellowMat);
        canopyTop.position.set(0, 1.76, 0.22);
        canopyTop.castShadow = true;
        const canopyBack = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.66, 0.12), rickshawYellowMat);
        canopyBack.position.set(0, 1.44, 1.18);
        body.add(canopyTop, canopyBack);
        [
          [-0.66, -0.66],
          [0.66, -0.66],
          [-0.66, 1.14],
          [0.66, 1.14],
        ].forEach(([px, pz]) => {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.72, 6), chromeMat);
          post.position.set(px, 1.38, pz);
          body.add(post);
        });

        // Headlight + Twin Tail Lights
        const headLamp = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.12, 10), headlightMat);
        headLamp.rotation.x = Math.PI / 2;
        headLamp.position.set(0, 0.92, -1.24);
        const tailMat = neonTailMat.clone();
        [-0.52, 0.52].forEach((tx) => {
          const tl = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 0.08), tailMat);
          tl.position.set(tx, 0.54, 1.25);
          body.add(tl);
        });
        body.add(headLamp);

        // Driver Rider Group (hidden until player drives, supports custom face photo!)
        const riderGroup = new THREE.Group();
        const rTorso = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.56, 0.28), shirtMat);
        rTorso.position.set(0, 1.05, -0.26);
        const rHead = new THREE.Mesh(
          new THREE.BoxGeometry(0.3, 0.32, 0.3),
          customFaceActive ? headMultiMat : skinMat
        );
        rHead.position.set(0, 1.48, -0.26);
        playerHeadMeshes.push(rHead);
        const rHair = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.12, 0.32), carbonMat);
        rHair.position.set(0, 1.62, -0.25);
        const rShades = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.08, 0.06), carbonMat);
        rShades.position.set(0, 1.5, -0.42);
        rShades.visible = !customFaceActive;
        playerShadesMeshes.push(rShades);
        [-0.26, 0.26].forEach((sx) => {
          const arm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.44, 0.14), shirtMat);
          arm.position.set(sx, 1.12, -0.48);
          arm.rotation.x = 0.85;
          riderGroup.add(arm);
        });
        riderGroup.add(rTorso, rHead, rHair, rShades);
        riderGroup.visible = false;
        body.add(riderGroup);

        return { root, body, wheels, tailMat, riderGroup };
      }

      const VEHICLE_SPECS = {
        car: {
          label: 'Sports Car',
          maxSpeed: 50,
          maxReverse: 16,
          accel: 32,
          turnRate: 2.55,
          wheelRadius: 0.38,
          radius: 1.65,
          mass: 1.2,
          camDist: 9.6,
          camHeight: 4.2,
          canDrift: true,
          maxHp: 110,
        },
        spacecar: {
          label: 'Space Car',
          maxSpeed: 64,
          maxReverse: 20,
          accel: 42,
          turnRate: 2.8,
          wheelRadius: 0.38,
          radius: 1.75,
          mass: 1.15,
          camDist: 10.2,
          camHeight: 4.4,
          canDrift: true,
          maxHp: 140,
        },
        fighter: {
          label: 'Fighter Jet',
          maxSpeed: 108,
          maxReverse: 8,
          accel: 46,
          turnRate: 2.15,
          wheelRadius: 0.26,
          radius: 3.6,
          mass: 2.4,
          camDist: 16.0,
          camHeight: 5.4,
          isAircraft: true,
          isPlane: true,
          isFighter: true,
          maxHp: 210,
        },
        rocket: {
          label: 'Space Rocket',
          maxSpeed: 96,
          maxReverse: 0,
          accel: 32,
          turnRate: 1.25,
          wheelRadius: 0.4,
          radius: 4.5,
          mass: 12.0,
          camDist: 28.0,
          camHeight: 11.5,
          isAircraft: true,
          isRocket: true,
          maxHp: 340,
        },
        train: {
          label: 'Locomotive Train',
          maxSpeed: 38,
          maxReverse: 16,
          accel: 14,
          turnRate: 1.0,
          wheelRadius: 0.46,
          radius: 5.6,
          mass: 40.0,
          camDist: 18.0,
          camHeight: 7.4,
          isTrain: true,
          maxHp: 900,
        },
        airliner: {
          label: 'Passenger Airliner',
          maxSpeed: 76,
          maxReverse: 8,
          accel: 22,
          turnRate: 1.15,
          wheelRadius: 0.42,
          radius: 5.2,
          mass: 6.5,
          camDist: 22.0,
          camHeight: 7.6,
          isAircraft: true,
          isPlane: true,
          maxHp: 300,
        },
        airplane: {
          label: 'Stunt Airplane',
          maxSpeed: 70,
          maxReverse: 8,
          accel: 25,
          turnRate: 1.5,
          wheelRadius: 0.28,
          radius: 3.4,
          mass: 2.2,
          camDist: 14.5,
          camHeight: 5.0,
          isAircraft: true,
          isPlane: true,
          maxHp: 120,
        },
        helicopter: {
          label: 'Helicopter',
          maxSpeed: 46,
          maxReverse: 18,
          accel: 28,
          turnRate: 2.25,
          wheelRadius: 0.3,
          radius: 2.5,
          mass: 1.8,
          camDist: 12.8,
          camHeight: 5.2,
          isAircraft: true,
          maxHp: 150,
        },
        tank: {
          label: 'Battle Tank',
          maxSpeed: 22,
          maxReverse: 11,
          accel: 18,
          turnRate: 1.9,
          wheelRadius: 0.38,
          radius: 2.35,
          mass: 5.5,
          camDist: 11.4,
          camHeight: 4.8,
          maxHp: 420,
        },
        armytruck: {
          label: 'Armored Army Truck',
          maxSpeed: 32,
          maxReverse: 12,
          accel: 19,
          turnRate: 1.85,
          wheelRadius: 0.56,
          radius: 2.5,
          mass: 4.2,
          camDist: 13.5,
          camHeight: 5.4,
          maxHp: 260,
        },
        bicycle: {
          label: 'BMX Bicycle',
          maxSpeed: 23,
          maxReverse: 7,
          accel: 26,
          turnRate: 3.7,
          wheelRadius: 0.36,
          radius: 0.85,
          mass: 0.45,
          camDist: 6.2,
          camHeight: 2.9,
          leanFactor: 0.32,
          canBunnyHop: true,
          maxHp: 45,
        },
        motorcycle: {
          label: 'Street Motorcycle',
          maxSpeed: 56,
          maxReverse: 10,
          accel: 40,
          turnRate: 3.1,
          wheelRadius: 0.34,
          radius: 1.1,
          mass: 0.75,
          camDist: 7.4,
          camHeight: 3.3,
          leanFactor: 0.44,
          canDrift: true,
          maxHp: 70,
        },
        bus: {
          label: 'City Bus',
          maxSpeed: 31,
          maxReverse: 11,
          accel: 18,
          turnRate: 1.75,
          wheelRadius: 0.52,
          radius: 2.55,
          mass: 4.0,
          camDist: 15.0,
          camHeight: 6.0,
          maxHp: 220,
        },
        rickshaw: {
          label: 'Auto Rickshaw',
          maxSpeed: 32,
          maxReverse: 11,
          accel: 25,
          turnRate: 3.35,
          wheelRadius: 0.28,
          radius: 1.18,
          mass: 0.78,
          camDist: 7.2,
          camHeight: 3.2,
          leanFactor: 0.16,
          canDrift: true,
          maxHp: 85,
        },
        truck: {
          label: 'Heavy Truck',
          maxSpeed: 36,
          maxReverse: 13,
          accel: 22,
          turnRate: 1.95,
          wheelRadius: 0.56,
          radius: 2.55,
          mass: 4.5,
          camDist: 13.8,
          camHeight: 5.5,
          maxHp: 300,
        },
      };

      const wreckFlameGeo = new THREE.ConeGeometry(0.65, 1.85, 7);
      const wreckFlameMat = new THREE.MeshBasicMaterial({
        color: 0xf97316,
        transparent: true,
        opacity: 0.88,
      });
      const wreckCoreMat = new THREE.MeshBasicMaterial({
        color: 0xfacc15,
        transparent: true,
        opacity: 0.92,
      });
      const SHARED_VEHICLE_GEOS = new Set([carBodyGeo, tireGeo, rimGeo, spokeGeo, wreckFlameGeo]);

      function disposeVehicleVisual(v) {
        if (!v || !v.root) return;
        scene.remove(v.root);
        v.root.traverse((obj) => {
          if (obj.isMesh && obj.geometry && !SHARED_VEHICLE_GEOS.has(obj.geometry)) {
            obj.geometry.dispose();
          }
        });
      }

      const vehicles = [];
      let nextVehicleId = 1;

      function createVehicleEntity(type, x, y, z, heading, opts = {}) {
        let model;
        if (type === 'car') model = buildSportsCar();
        else if (type === 'spacecar') model = buildSpaceCar();
        else if (type === 'fighter') model = buildFighterJet();
        else if (type === 'rocket') model = buildSpaceRocket();
        else if (type === 'train') model = buildTrainLocomotive();
        else if (type === 'airliner') model = buildAirliner();
        else if (type === 'airplane') model = buildAirplane();
        else if (type === 'helicopter') model = buildHelicopter();
        else if (type === 'tank') model = buildTank();
        else if (type === 'armytruck') model = buildArmyTruck();
        else if (type === 'truck') model = buildHeavyTruck();
        else if (type === 'bicycle') model = buildBicycle();
        else if (type === 'motorcycle') model = buildMotorcycle();
        else if (type === 'rickshaw') model = buildAutoRickshaw();
        else model = buildCityBus();

        const wreckFireGroup = new THREE.Group();
        const wfOuter = new THREE.Mesh(wreckFlameGeo, wreckFlameMat);
        wfOuter.position.y = 0.9;
        const wfInner = new THREE.Mesh(wreckFlameGeo, wreckCoreMat);
        wfInner.scale.set(0.55, 0.72, 0.55);
        wfInner.position.y = 0.7;
        wreckFireGroup.add(wfOuter, wfInner);
        wreckFireGroup.position.set(0, VEHICLE_SPECS[type].isPlane ? 1.15 : 0.95, 0);
        wreckFireGroup.visible = false;
        model.root.add(wreckFireGroup);

        model.root.position.set(x, y, z);
        model.root.rotation.set(0, heading, 0);
        scene.add(model.root);

        const maxHp = VEHICLE_SPECS[type].maxHp || 100;
        const resolvedTrackSpec = opts.trackSpec || (type === 'train' ? EARTH_TRACK_SPEC : null);
        const entity = {
          id: nextVehicleId++,
          type,
          spec: VEHICLE_SPECS[type],
          ...model,
          wreckFireGroup,
          x,
          y,
          z,
          vx: 0,
          vz: 0,
          vy: 0,
          heading,
          steerAngle: 0,
          wheelSpin: 0,
          pitch: 0,
          roll: 0,
          grounded: true,
          drifting: false,
          airSpeed: 0,
          throttle: 0,
          rotorSpin: 0,
          rotorSpeed: 0,
          propSpin: 0,
          pedalPhase: 0,
          turretYaw: 0,
          barrelRecoil: 0,
          maxHp,
          hp: maxHp,
          destroyed: false,
          wreckTimer: 0,
          smokeTick: 0,
          burnTick: 0,
          trackS: opts.trackS || 0,
          trackSpec: resolvedTrackSpec,
          defaultTrainSpeed: opts.trainSpeed !== undefined ? opts.trainSpeed : 17,
          trainSpeed: opts.trainSpeed !== undefined ? opts.trainSpeed : 17,
          isSpawned: !!opts.isSpawned,
          home: { x, y, z, heading, trackS: opts.trackS || 0 },
        };
        vehicles.push(entity);
        if (type === 'train') trainsList.push(entity);
        return entity;
      }

      // Player starts in the flagship Sports Car on the central Downtown avenue facing the skyline & rooftop billboard
      const SPAWN = { x: 40, y: 0.06, z: 54, heading: 0 };
      const starterCar = createVehicleEntity('car', SPAWN.x, SPAWN.y, SPAWN.z, SPAWN.heading);

      // Extra Sports Cars around Downtown, Airport Terminal & Jungle Trailhead
      [
        { x: 120, y: 0.05, z: 54, h: 0 },
        { x: -120, y: 0.05, z: -54, h: Math.PI },
        { x: 200, y: 0.05, z: 140, h: -Math.PI / 2 },
        { x: 332, y: 0.1, z: 74, h: 0 },
        { x: 52, y: 0.06, z: 534, h: Math.PI },
      ].forEach((p) => createVehicleEntity('car', p.x, p.y, p.z, p.h));

      // Parked Rideable Space Cars in the Upper Space Zone (Y = 440)
      [
        { x: 28, y: SPACE_ZONE_Y + 0.06, z: -116, h: Math.PI / 2 },
        { x: 185, y: SPACE_ZONE_Y + 0.06, z: -124, h: 0 },
        { x: -185, y: SPACE_ZONE_Y + 0.06, z: -124, h: 0 },
      ].forEach((p) => createVehicleEntity('spacecar', p.x, p.y, p.z, p.h));

      // International Airport Fleet (2 Widebody Passenger Airliners + 2 Stunt Airplanes + Airport Heli)
      createVehicleEntity('airliner', 356, 0.1, -92, -Math.PI / 3);
      createVehicleEntity('airliner', 444, 0.06, 95, 0);
      createVehicleEntity('airplane', AIRPORT.x, 0.06, 128, 0);
      createVehicleEntity('airplane', 352, 0.1, 14, -Math.PI / 2);
      createVehicleEntity('helicopter', 346, 0.1, -28, Math.PI / 2);

      // North Helipad Helicopter
      createVehicleEntity('helicopter', HELIPAD.x, 0.34, HELIPAD.z, Math.PI);

      // Fortified Military Base Fleet (2 Fighter Jets on strip, 3 Battle Tanks, 2 Army Trucks, 1 Heli)
      createVehicleEntity('fighter', -434, 0.14, 48, 0);
      createVehicleEntity('fighter', -434, 0.14, -108, Math.PI);
      createVehicleEntity('tank', -338, 0.14, -12, -Math.PI / 2);
      createVehicleEntity('tank', -355, 0.14, -95, -Math.PI / 2);
      createVehicleEntity('tank', -338, 0.14, 72, Math.PI);
      createVehicleEntity('armytruck', -326, 0.14, -48, -Math.PI / 2);
      createVehicleEntity('armytruck', -326, 0.14, 18, 0);
      createVehicleEntity('helicopter', -345, 0.14, -40, -Math.PI / 2);

      // Outer-Biome Parked Vehicles (Desert Airstrip, Alpine Summit, Harbor Island)
      createVehicleEntity('airplane', -1420, 0.12, -280, Math.PI / 2);
      createVehicleEntity('tank', -1385, 0.12, -255, Math.PI / 2);
      createVehicleEntity('helicopter', 40, 0.28, -1680, Math.PI);
      createVehicleEntity('car', HARBOR_ISLAND.x - 18, HARBOR_ISLAND.y + 0.08, HARBOR_ISLAND.z + 18, -Math.PI / 2);
      createVehicleEntity('helicopter', HARBOR_ISLAND.x + 28, HARBOR_ISLAND.y + 0.08, HARBOR_ISLAND.z - 12, Math.PI);
      createVehicleEntity('spacecar', 390, SPACE_ZONE_Y + 0.06, -124, Math.PI / 2);
      createVehicleEntity('spacecar', -390, SPACE_ZONE_Y + 0.06, -124, -Math.PI / 2);
      createVehicleEntity('spacecar', 96, SPACE_ZONE_Y + 0.08, MOTHERSHIP.z, Math.PI / 2);

      // NASA-Style Space Center Fleet (Main Launchpad Rocket + Secondary Pad Rocket + Support Heli)
      createVehicleEntity('rocket', LAUNCHPAD.x, LAUNCHPAD.y, LAUNCHPAD.z, 0);
      createVehicleEntity('rocket', 352, 0.14, -374, 0);
      createVehicleEntity('helicopter', 318, 0.14, -365, Math.PI / 2);

      // Moving Multi-Car Locomotive Train continuously cruising the 2km Railway Loop
      const mainTrackStart = sampleTrackAt(160);
      const mainTrain = createVehicleEntity(
        'train',
        mainTrackStart.x,
        0.16,
        mainTrackStart.z,
        mainTrackStart.heading,
        { trackS: 160, trainSpeed: 17 }
      );

      // Scattered Bicycles, Motorcycles & City Buses across the 4x City Sidewalks
      [
        { x: 29.5, y: 0.16, z: -24, h: 0 },
        { x: -29.5, y: 0.16, z: 24, h: Math.PI },
        { x: -72, y: 0.16, z: 108.5, h: Math.PI / 2 },
        { x: 80, y: 0.16, z: -108.5, h: -Math.PI / 2 },
        { x: 189.5, y: 0.16, z: 40, h: 0 },
        { x: -189.5, y: 0.16, z: -120, h: Math.PI },
        { x: 895, y: 0.16, z: 560, h: Math.PI },
        { x: 1095, y: 0.16, z: 716, h: Math.PI / 2 },
      ].forEach((p) => createVehicleEntity('bicycle', p.x, p.y, p.z, p.h));

      [
        { x: -29.5, y: 0.16, z: -24, h: 0 },
        { x: 80, y: 0.16, z: 108.5, h: Math.PI },
        { x: -109, y: 0.16, z: -80, h: -Math.PI / 2 },
        { x: 189.5, y: 0.16, z: -140, h: 0 },
        { x: -189.5, y: 0.16, z: 140, h: Math.PI },
        { x: 28, y: 0.16, z: 538, h: Math.PI },
        { x: 830, y: 0.16, z: 542, h: 0 },
        { x: 1030, y: 0.16, z: 625, h: -Math.PI / 2 },
      ].forEach((p) => createVehicleEntity('motorcycle', p.x, p.y, p.z, p.h));

      [
        { x: 30.0, y: 0.05, z: 62, h: 0 },
        { x: -30.0, y: 0.05, z: -62, h: Math.PI },
        { x: 190.0, y: 0.05, z: -18, h: 0 },
      ].forEach((p) => createVehicleEntity('bus', p.x, p.y, p.z, p.h));

      // Local Ellahabad CNG Auto-Rickshaws parked at Canal Gate, Main Bazaar, Jamia Masjid & Mohalla
      [
        { x: 748, y: 0.06, z: 531, h: -Math.PI / 2 },
        { x: 968, y: 0.06, z: 531, h: Math.PI / 2 },
        { x: 944, y: 0.06, z: 494, h: Math.PI },
        { x: 888, y: 0.06, z: 812, h: -Math.PI / 2 },
      ].forEach((p) => createVehicleEntity('rickshaw', p.x, p.y, p.z, p.h));

      // Heavy Cargo Trucks on Earth Highways, Airport, Jungle Trailhead & New Horizon City
      [
        { x: 26, y: 0.06, z: 120, h: 0 },
        { x: 325, y: 0.1, z: -45, h: -Math.PI / 2 },
        { x: 52, y: 0.06, z: 556, h: Math.PI },
        { x: -380, y: 0.06, z: 635, h: Math.PI },
        { x: 752, y: 0.06, z: 505, h: -Math.PI / 2 },
        { x: 56, y: 0.06, z: -2685, h: 0 },
      ].forEach((p) => createVehicleEntity('truck', p.x, p.y, p.z, p.h));
      createVehicleEntity('car', 52, 0.06, 1520, Math.PI);

      // New Horizon City Second Metropolis Fleet (Cars, Bikes, Bicycles, Bus & Helipad Helicopter)
      createVehicleEntity('car', 28, 0.06, -2930, 0);
      createVehicleEntity('car', -88, 0.06, -2820, Math.PI / 2);
      createVehicleEntity('motorcycle', 50, 0.12, -2945, Math.PI);
      createVehicleEntity('motorcycle', 165, 0.12, -3060, -Math.PI / 2);
      createVehicleEntity('bicycle', 32, 0.12, -2915, 0);
      createVehicleEntity('bicycle', -72, 0.12, -2940, Math.PI);
      createVehicleEntity('bus', 152, 0.06, -2820, 0);
      createVehicleEntity('helicopter', 280, 0.25, -2700, Math.PI);

      // -----------------------------------------------------------------------
      // 6B. Space Planet Airports, Helipads, Railways, Trains & Vehicle Fleets
      //     Built cleanly on Moon (526.2), Mars (540.2) & Titan (560.2)
      // -----------------------------------------------------------------------
      const spaceRunwayMat = new THREE.MeshStandardMaterial({
        map: makeRunwayTexture(),
        roughness: 0.72,
        metalness: 0.1,
        fog: false,
      });
      const spaceApronMat = new THREE.MeshStandardMaterial({
        color: 0x334155,
        roughness: 0.84,
        fog: false,
      });
      const spaceHeliMarkMat = new THREE.MeshStandardMaterial({
        map: makeHelipadTexture(),
        roughness: 0.68,
        fog: false,
      });
      const spaceTowerMat = new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        roughness: 0.48,
        metalness: 0.35,
        fog: false,
      });
      const spaceRwLightGeo = new THREE.SphereGeometry(0.32, 6, 5);

      function buildSpacePlanetInfrastructure(base, accentHex) {
        const infraGroup = new THREE.Group();
        spaceGroup.add(infraGroup);
        registerDistanceCull(infraGroup, base.x, base.z, 260, base.surfaceY, false);

        const y0 = base.surfaceY;

        // 1. Planetary Airport Runway (132m E-W x 18m N-S)
        const runwayMesh = new THREE.Mesh(new THREE.PlaneGeometry(18, 132), spaceRunwayMat);
        runwayMesh.rotation.order = 'YXZ';
        runwayMesh.rotation.set(-Math.PI / 2, Math.PI / 2, 0);
        runwayMesh.position.set(base.x, y0 + 0.04, base.z - 22);
        infraGroup.add(runwayMesh);

        // Runway edge beacon lights (instanced)
        const lightMat = new THREE.MeshBasicMaterial({ color: accentHex, fog: false });
        const rwLights = new THREE.InstancedMesh(spaceRwLightGeo, lightMat, 26);
        let li = 0;
        for (let rx = -60; rx <= 60; rx += 10) {
          if (li + 2 <= 26) {
            [-9.5, 9.5].forEach((rz) => {
              _dummy.position.set(base.x + rx, y0 + 0.28, base.z - 22 + rz);
              _dummy.rotation.set(0, 0, 0);
              _dummy.scale.set(1, 1, 1);
              _dummy.updateMatrix();
              rwLights.setMatrixAt(li++, _dummy.matrix);
            });
          }
        }
        rwLights.count = li;
        rwLights.instanceMatrix.needsUpdate = true;
        rwLights.computeBoundingSphere();
        infraGroup.add(rwLights);

        // 2. Spaceport Parking Apron & Perimeter Safety Ring
        const apronMesh = new THREE.Mesh(new THREE.BoxGeometry(66, 0.14, 30), spaceApronMat);
        apronMesh.position.set(base.x - 4, y0 + 0.02, base.z + 12);
        infraGroup.add(apronMesh);

        const rimRing = new THREE.Mesh(
          new THREE.TorusGeometry(base.landRadius - 2.5, 0.45, 6, 48),
          lightMat
        );
        rimRing.rotation.x = Math.PI / 2;
        rimRing.position.set(base.x, y0 + 0.25, base.z);
        infraGroup.add(rimRing);

        // 3. Spaceport Control Tower (X = +50, Z = +24)
        const tx = base.x + 50;
        const tz = base.z + 24;
        const towerShaft = new THREE.Mesh(new THREE.BoxGeometry(6.4, 18, 6.4), spaceTowerMat);
        towerShaft.position.set(tx, y0 + 9, tz);
        const towerCab = new THREE.Mesh(
          new THREE.CylinderGeometry(5.6, 4.2, 3.8, 8),
          new THREE.MeshStandardMaterial({
            color: accentHex,
            emissive: accentHex,
            emissiveIntensity: 0.45,
            roughness: 0.25,
            fog: false,
          })
        );
        towerCab.position.set(tx, y0 + 19.6, tz);
        const towerRoof = new THREE.Mesh(new THREE.CylinderGeometry(5.8, 5.8, 0.6, 8), spaceTowerMat);
        towerRoof.position.set(tx, y0 + 21.8, tz);
        infraGroup.add(towerShaft, towerCab, towerRoof);
        colliders.push({
          minX: tx - 4.0,
          maxX: tx + 4.0,
          minZ: tz - 4.0,
          maxZ: tz + 4.0,
          minY: y0,
          maxY: y0 + 22.5,
        });

        // 4. Space Helipad (X = -50, Z = +26)
        const hx = base.x - 50;
        const hz = base.z + 26;
        const hBase = new THREE.Mesh(new THREE.BoxGeometry(22, 0.24, 22), spaceApronMat);
        hBase.position.set(hx, y0 + 0.08, hz);
        const hMark = new THREE.Mesh(new THREE.PlaneGeometry(20.5, 20.5), spaceHeliMarkMat);
        hMark.rotation.x = -Math.PI / 2;
        hMark.position.set(hx, y0 + 0.22, hz);
        infraGroup.add(hBase, hMark);
        [-9.5, 9.5].forEach((bx) => {
          [-9.5, 9.5].forEach((bz) => {
            const bMat = new THREE.MeshStandardMaterial({
              color: 0xfacc15,
              emissive: 0xf59e0b,
              emissiveIntensity: 2.0,
              fog: false,
            });
            const bm = new THREE.Mesh(spaceRwLightGeo, bMat);
            bm.position.set(hx + bx, y0 + 0.35, hz + bz);
            infraGroup.add(bm);
            heliBeacons.push(bMat);
          });
        });

        // 5. Closed Planetary Railway Loop & Drivable 3-Car Planetary Train
        const planetTrackSpec = makeTrackSpec(base.x, base.z, y0 + 0.16, 86, 72, 24, 180);
        allTrackSpecs.push(planetTrackSpec);
        buildRailwayLoopMesh(planetTrackSpec, infraGroup, true);
        const startTP = sampleTrackSpecAt(planetTrackSpec, 40);
        createVehicleEntity('train', startTP.x, y0 + 0.16, startTP.z, startTP.heading, {
          trackSpec: planetTrackSpec,
          trackS: 40,
          trainSpeed: 12,
        });

        // 6. Full Rideable Planetary Fleet (Airplane, Helicopter, Car, Truck, Motorcycle, Bicycle & Space Car)
        createVehicleEntity('airplane', base.x + 48, y0 + 0.08, base.z - 22, Math.PI / 2);
        createVehicleEntity('helicopter', hx, y0 + 0.3, hz, Math.PI);
        createVehicleEntity('car', base.x - 18, y0 + 0.06, base.z + 12, 0);
        createVehicleEntity('truck', base.x + 12, y0 + 0.06, base.z + 14, 0);
        createVehicleEntity('motorcycle', base.x - 28, y0 + 0.14, base.z + 12, 0);
        createVehicleEntity('bicycle', base.x - 36, y0 + 0.14, base.z + 12, 0);
        createVehicleEntity('spacecar', base.x + 26, y0 + 0.08, base.z + 12, 0);
      }

      buildSpacePlanetInfrastructure(MOON_BASE, 0x38bdf8);
      buildSpacePlanetInfrastructure(MARS_BASE, 0xf97316);
      buildSpacePlanetInfrastructure(TITAN_BASE, 0xfacc15);

      const contactShadow = new THREE.Mesh(
        new THREE.PlaneGeometry(3.4, 5.6),
        new THREE.MeshBasicMaterial({
          map: makeContactShadowTexture(),
          transparent: true,
          opacity: 0.56,
          depthWrite: false,
        })
      );
      contactShadow.rotation.x = -Math.PI / 2;
      contactShadow.position.y = 0.07;
      scene.add(contactShadow);

      // =========================================================================
      // 7. On-Foot 3D Character Model (Articulated Limbs + 6 Switchable Weapons)
      // =========================================================================
      const playerGroup = new THREE.Group();
      playerGroup.visible = false;
      scene.add(playerGroup);

      const torso = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.62, 0.3), jacketMat);
      torso.position.y = 1.06;
      torso.castShadow = true;
      playerGroup.add(torso);

      const chest = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.52, 0.32), shirtMat);
      chest.position.set(0, 1.06, -0.01);
      playerGroup.add(chest);

      const head = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.34, 0.32),
        customFaceActive ? headMultiMat : skinMat
      );
      head.position.y = 1.56;
      head.castShadow = true;
      playerHeadMeshes.push(head);
      playerGroup.add(head);

      const hair = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.14, 0.35), carbonMat);
      hair.position.set(0, 1.72, 0.01);
      playerGroup.add(hair);

      const shades = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.06), carbonMat);
      shades.position.set(0, 1.58, -0.16);
      shades.visible = !customFaceActive;
      playerShadesMeshes.push(shades);
      playerGroup.add(shades);

      function makeLeg(xOff) {
        const pivot = new THREE.Group();
        pivot.position.set(xOff, 0.76, 0);
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.62, 0.22), pantsMat);
        leg.position.y = -0.32;
        leg.castShadow = true;
        const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.14, 0.3), shoeMat);
        shoe.position.set(0, -0.68, -0.04);
        pivot.add(leg, shoe);
        playerGroup.add(pivot);
        return pivot;
      }
      const leftLeg = makeLeg(-0.14);
      const rightLeg = makeLeg(0.14);

      const leftArmPivot = new THREE.Group();
      leftArmPivot.position.set(-0.36, 1.32, 0);
      const leftArm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.54, 0.18), jacketMat);
      leftArm.position.y = -0.24;
      leftArm.castShadow = true;
      const leftFist = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.16), skinMat);
      leftFist.position.y = -0.52;
      leftArmPivot.add(leftArm, leftFist);
      playerGroup.add(leftArmPivot);

      const rightArmPivot = new THREE.Group();
      rightArmPivot.position.set(0.36, 1.32, 0);
      const rightArm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.54, 0.18), jacketMat);
      rightArm.position.y = -0.24;
      rightArm.castShadow = true;
      const rightFist = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.16), skinMat);
      rightFist.position.y = -0.52;
      rightArmPivot.add(rightArm, rightFist);

      // Weapon 1: Fist
      const fistMeshGroup = new THREE.Group();
      const fistWrap = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.18), shirtMat);
      fistWrap.position.y = -0.52;
      fistMeshGroup.add(fistWrap);
      fistMeshGroup.visible = false;
      rightArmPivot.add(fistMeshGroup);

      // Weapon 2: Pistol
      const pistolMeshGroup = new THREE.Group();
      const pSlide = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 0.36), gunMat);
      pSlide.position.set(0, -0.46, -0.2);
      const pGrip = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.16, 0.1), carbonMat);
      pGrip.position.set(0, -0.56, -0.06);
      pGrip.rotation.x = 0.2;
      pistolMeshGroup.add(pSlide, pGrip);
      rightArmPivot.add(pistolMeshGroup);

      // Weapon 3: Assault Rifle
      const rifleMeshGroup = new THREE.Group();
      const rBody = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.13, 0.56), carbonMat);
      rBody.position.set(0, -0.46, -0.24);
      const rBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.42, 8), gunMat);
      rBarrel.rotation.x = Math.PI / 2;
      rBarrel.position.set(0, -0.44, -0.66);
      const rStock = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 0.24), gunMat);
      rStock.position.set(0, -0.47, 0.12);
      const rMag = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.22, 0.1), gunMat);
      rMag.position.set(0, -0.6, -0.26);
      rMag.rotation.x = -0.22;
      const rOptic = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.07, 0.16), gunMat);
      rOptic.position.set(0, -0.37, -0.22);
      rifleMeshGroup.add(rBody, rBarrel, rStock, rMag, rOptic);
      rifleMeshGroup.visible = false;
      rightArmPivot.add(rifleMeshGroup);

      // Weapon 3: Pump-Action Shotgun (Dual Tube + Walnut Pump & Stock)
      const shotgunMeshGroup = new THREE.Group();
      const sgRec = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.13, 0.42), carbonMat);
      sgRec.position.set(0, -0.46, -0.2);
      const sgBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.56, 8), gunMat);
      sgBarrel.rotation.x = Math.PI / 2;
      sgBarrel.position.set(0, -0.42, -0.62);
      const sgTube = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.48, 8), gunMat);
      sgTube.rotation.x = Math.PI / 2;
      sgTube.position.set(0, -0.47, -0.58);
      const sgPump = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.085, 0.24), rpgOliveMat);
      sgPump.position.set(0, -0.48, -0.56);
      const sgStock = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.13, 0.28), rpgOliveMat);
      sgStock.position.set(0, -0.49, 0.12);
      shotgunMeshGroup.add(sgRec, sgBarrel, sgTube, sgPump, sgStock);
      shotgunMeshGroup.visible = false;
      rightArmPivot.add(shotgunMeshGroup);

      // Weapon 4: Sniper Rifle (Long Fluted Barrel + High-Power Scope)
      const sniperMeshGroup = new THREE.Group();
      const snBody = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.12, 0.72), rpgOliveMat);
      snBody.position.set(0, -0.46, -0.24);
      const snBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.024, 0.88, 8), chromeMat);
      snBarrel.rotation.x = Math.PI / 2;
      snBarrel.position.set(0, -0.44, -0.94);
      const snScope = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.036, 0.34, 8), carbonMat);
      snScope.rotation.x = Math.PI / 2;
      snScope.position.set(0, -0.34, -0.28);
      sniperMeshGroup.add(snBody, snBarrel, snScope);
      sniperMeshGroup.visible = false;
      rightArmPivot.add(sniperMeshGroup);

      // Weapon 5: Heavy Rotary Minigun (Spinning 6-Barrel Cluster + Ammo Drum)
      const minigunMeshGroup = new THREE.Group();
      const mgHousing = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.36, 10), carbonMat);
      mgHousing.rotation.x = Math.PI / 2;
      mgHousing.position.set(0, -0.48, -0.18);
      const mgDrum = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.24, 10), rpgOliveMat);
      mgDrum.rotation.z = Math.PI / 2;
      mgDrum.position.set(-0.08, -0.62, -0.15);
      const minigunRotor = new THREE.Group();
      minigunRotor.position.set(0, -0.48, -0.68);
      for (let b = 0; b < 6; b++) {
        const ang = (b / 6) * Math.PI * 2;
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.68, 6), gunMat);
        bar.rotation.x = Math.PI / 2;
        bar.position.set(Math.cos(ang) * 0.065, Math.sin(ang) * 0.065, 0);
        minigunRotor.add(bar);
      }
      const mgCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.06, 10), chromeMat);
      mgCollar.rotation.x = Math.PI / 2;
      mgCollar.position.z = -0.22;
      minigunRotor.add(mgCollar);
      minigunMeshGroup.add(mgHousing, mgDrum, minigunRotor);
      minigunMeshGroup.visible = false;
      rightArmPivot.add(minigunMeshGroup);

      // Weapon 6: Shoulder Rocket Launcher (RPG)
      const rocketMeshGroup = new THREE.Group();
      const rpgTube = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 1.32, 12), rpgOliveMat);
      rpgTube.rotation.x = Math.PI / 2;
      rpgTube.position.set(0.02, -0.34, -0.22);
      const rpgCone = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.1, 0.24, 12), carbonMat);
      rpgCone.rotation.x = Math.PI / 2;
      rpgCone.position.set(0.02, -0.34, 0.52);
      const rpgWarhead = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.34, 10), shirtMat);
      rpgWarhead.rotation.x = -Math.PI / 2;
      rpgWarhead.position.set(0.02, -0.34, -0.96);
      const rpgGrip = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.18, 0.1), carbonMat);
      rpgGrip.position.set(0.02, -0.48, -0.18);
      rocketMeshGroup.add(rpgTube, rpgCone, rpgWarhead, rpgGrip);
      rocketMeshGroup.visible = false;
      rightArmPivot.add(rocketMeshGroup);

      const muzzleFlash = new THREE.Mesh(
        new THREE.SphereGeometry(0.14, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0xfef08a })
      );
      muzzleFlash.position.set(0, -0.46, -0.45);
      muzzleFlash.visible = false;
      rightArmPivot.add(muzzleFlash);
      playerGroup.add(rightArmPivot);

      // =========================================================================
      // 8. Diverse AI City Traffic (Cars, Buses, Vans, Motos, Bikes) & 6 Police
      // =========================================================================
      const trafficBodyGeo = new THREE.BoxGeometry(1.85, 0.72, 4.1);
      const trafficCabinGeo = new THREE.BoxGeometry(1.56, 0.56, 2.05);
      const trafficWheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 12);
      trafficWheelGeo.rotateZ(Math.PI / 2);

      function buildTrafficVehicleMesh(colorHex, variant = 'sedan') {
        const root = new THREE.Group();
        const isPolice = variant === 'police';
        const bodyMat = new THREE.MeshStandardMaterial({
          color: isPolice ? 0x0f172a : colorHex,
          metalness: variant === 'bus' ? 0.35 : 0.68,
          roughness: variant === 'bus' ? 0.38 : 0.24,
        });
        const carWheels = [];

        if (variant === 'bus') {
          const hull = new THREE.Mesh(new THREE.BoxGeometry(2.35, 2.25, 8.8), bodyMat);
          hull.position.y = 1.55;
          hull.castShadow = true;
          const win = new THREE.Mesh(new THREE.BoxGeometry(2.38, 0.75, 7.6), glassMat);
          win.position.set(0, 2.0, 0);
          root.add(hull, win);
          [
            [-1.12, -2.7],
            [1.12, -2.7],
            [-1.12, 2.6],
            [1.12, 2.6],
          ].forEach(([wx, wz]) => {
            const w = new THREE.Mesh(trafficWheelGeo, tireMat);
            w.scale.setScalar(1.3);
            w.position.set(wx, 0.44, wz);
            root.add(w);
            carWheels.push(w);
          });
        } else if (variant === 'truck') {
          const cab = new THREE.Mesh(new THREE.BoxGeometry(2.35, 1.55, 2.2), bodyMat);
          cab.position.set(0, 1.48, -1.85);
          cab.castShadow = true;
          const bed = new THREE.Mesh(new THREE.BoxGeometry(2.42, 1.05, 4.1), heavyTruckBedMat);
          bed.position.set(0, 1.15, 1.35);
          bed.castShadow = true;
          const win = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.56, 0.14), glassMat);
          win.position.set(0, 1.82, -2.96);
          root.add(cab, bed, win);
          [
            [-1.2, -2.1],
            [1.2, -2.1],
            [-1.2, 0.6],
            [1.2, 0.6],
            [-1.2, 2.3],
            [1.2, 2.3],
          ].forEach(([wx, wz]) => {
            const w = new THREE.Mesh(trafficWheelGeo, tireMat);
            w.scale.setScalar(1.38);
            w.position.set(wx, 0.47, wz);
            root.add(w);
            carWheels.push(w);
          });
        } else if (variant === 'van') {
          const vanBody = new THREE.Mesh(new THREE.BoxGeometry(1.98, 1.55, 4.6), bodyMat);
          vanBody.position.y = 1.15;
          vanBody.castShadow = true;
          const win = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.52, 1.55), glassMat);
          win.position.set(0, 1.48, -1.25);
          root.add(vanBody, win);
          [
            [-0.98, -1.4],
            [0.98, -1.4],
            [-0.98, 1.4],
            [0.98, 1.4],
          ].forEach(([wx, wz]) => {
            const w = new THREE.Mesh(trafficWheelGeo, tireMat);
            w.position.set(wx, 0.36, wz);
            root.add(w);
            carWheels.push(w);
          });
        } else if (variant === 'moto' || variant === 'bike') {
          const isBike = variant === 'bike';
          const frame = new THREE.Mesh(
            new THREE.BoxGeometry(isBike ? 0.16 : 0.42, isBike ? 0.48 : 0.52, 1.35),
            bodyMat
          );
          frame.position.y = 0.65;
          frame.castShadow = true;
          const riderHead = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), isBike ? skinMat : carbonMat);
          riderHead.position.set(0, 1.48, -0.05);
          const riderTorso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.52, 0.24), jacketMat);
          riderTorso.position.set(0, 1.1, 0.08);
          root.add(frame, riderHead, riderTorso);
          [-0.68, 0.68].forEach((wz) => {
            const w = new THREE.Mesh(trafficWheelGeo, tireMat);
            w.scale.set(0.65, 0.9, 0.9);
            w.position.set(0, 0.32, wz);
            root.add(w);
            carWheels.push(w);
          });
        } else if (variant === 'rickshaw') {
          const base = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.78, 2.2), rickshawGreenMat);
          base.position.set(0, 0.68, 0.08);
          base.castShadow = true;
          const nose = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.76, 0.45), rickshawGreenMat);
          nose.position.set(0, 0.74, -0.92);
          const hood = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.18, 1.88), rickshawYellowMat);
          hood.position.set(0, 1.66, 0.18);
          hood.castShadow = true;
          const hoodBack = new THREE.Mesh(new THREE.BoxGeometry(1.34, 0.62, 0.12), rickshawYellowMat);
          hoodBack.position.set(0, 1.35, 1.1);
          const win = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.48, 0.08), glassMat);
          win.position.set(0, 1.34, -0.74);
          const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.14, 0.1), rickshawTrimMat);
          stripe.position.set(0, 0.62, 1.16);
          root.add(base, nose, hood, hoodBack, win, stripe);
          [
            [0, -1.04],
            [-0.68, 0.84],
            [0.68, 0.84],
          ].forEach(([wx, wz]) => {
            const w = new THREE.Mesh(trafficWheelGeo, tireMat);
            w.scale.set(0.8, 0.82, 0.82);
            w.position.set(wx, 0.28, wz);
            root.add(w);
            carWheels.push(w);
          });
        } else {
          const body = new THREE.Mesh(trafficBodyGeo, bodyMat);
          body.position.y = 0.56;
          body.castShadow = true;
          body.receiveShadow = true;
          root.add(body);

          const cabinMat = new THREE.MeshStandardMaterial({
            color: isPolice ? 0xf8fafc : colorHex,
            metalness: 0.55,
            roughness: 0.24,
          });
          const cabin = new THREE.Mesh(trafficCabinGeo, cabinMat);
          cabin.position.set(0, 1.15, 0.15);
          cabin.castShadow = true;
          root.add(cabin);

          const win = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.4, 1.8), glassMat);
          win.position.set(0, 1.15, 0.15);
          root.add(win);

          [-0.62, 0.62].forEach((lx) => {
            const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.08), headlightMat);
            hl.position.set(lx, 0.6, -2.06);
            const tl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.08), neonTailMat);
            tl.position.set(lx, 0.62, 2.06);
            root.add(hl, tl);
          });

          [
            [-0.92, -1.25],
            [0.92, -1.25],
            [-0.92, 1.25],
            [0.92, 1.25],
          ].forEach(([wx, wz]) => {
            const w = new THREE.Mesh(trafficWheelGeo, tireMat);
            w.position.set(wx, 0.34, wz);
            w.castShadow = true;
            root.add(w);
            carWheels.push(w);
          });
        }

        let redBeacon = null;
        let blueBeacon = null;
        let sirenLight = null;
        if (isPolice) {
          const doorPanel = new THREE.Mesh(
            new THREE.BoxGeometry(1.88, 0.5, 1.7),
            new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3 })
          );
          doorPanel.position.set(0, 0.62, 0);
          root.add(doorPanel);

          const bumper = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.35, 0.25), carbonMat);
          bumper.position.set(0, 0.45, -2.14);
          root.add(bumper);

          const barBase = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.1, 0.32), carbonMat);
          barBase.position.set(0, 1.48, 0.1);
          root.add(barBase);

          const redMat = new THREE.MeshStandardMaterial({
            color: 0xff2222,
            emissive: 0xff0000,
            emissiveIntensity: 0.2,
          });
          const blueMat = new THREE.MeshStandardMaterial({
            color: 0x2266ff,
            emissive: 0x0066ff,
            emissiveIntensity: 0.2,
          });
          redBeacon = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.16, 0.28), redMat);
          redBeacon.position.set(-0.34, 1.56, 0.1);
          blueBeacon = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.16, 0.28), blueMat);
          blueBeacon.position.set(0.34, 1.56, 0.1);
          root.add(redBeacon, blueBeacon);

          sirenLight = new THREE.PointLight(0xff0022, 0, 18, 2);
          sirenLight.position.set(0, 2.1, 0.1);
          root.add(sirenLight);
        }

        scene.add(root);
        return { root, carWheels, redBeacon, blueBeacon, sirenLight, variant };
      }

      // 6 Expanded Traffic Loops across the 4x Downtown Avenue Grid & Outer Ring
      const laneOffset = 3.4;
      const trafficLoops = [
        // Outer Perimeter Boulevard CW
        [
          { x: -200 + laneOffset, z: -200 + laneOffset },
          { x: 200 - laneOffset, z: -200 + laneOffset },
          { x: 200 - laneOffset, z: 200 - laneOffset },
          { x: -200 + laneOffset, z: 200 - laneOffset },
        ],
        // Outer Perimeter Boulevard CCW
        [
          { x: -200 - laneOffset, z: 200 + laneOffset },
          { x: 200 + laneOffset, z: 200 + laneOffset },
          { x: 200 + laneOffset, z: -200 - laneOffset },
          { x: -200 - laneOffset, z: -200 - laneOffset },
        ],
        // Mid Ring CW
        [
          { x: -120 + laneOffset, z: -120 + laneOffset },
          { x: 120 - laneOffset, z: -120 + laneOffset },
          { x: 120 - laneOffset, z: 120 - laneOffset },
          { x: -120 + laneOffset, z: 120 - laneOffset },
        ],
        // Inner Core Loop
        [
          { x: -40 - laneOffset, z: -40 - laneOffset },
          { x: 40 + laneOffset, z: -40 - laneOffset },
          { x: 40 + laneOffset, z: 40 + laneOffset },
          { x: -40 - laneOffset, z: 40 + laneOffset },
        ],
        // East Midtown Loop
        [
          { x: 40 - laneOffset, z: -200 + laneOffset },
          { x: 200 - laneOffset, z: -200 + laneOffset },
          { x: 200 - laneOffset, z: 200 - laneOffset },
          { x: 40 - laneOffset, z: 200 - laneOffset },
        ],
        // West Industrial Loop
        [
          { x: -200 + laneOffset, z: -120 + laneOffset },
          { x: -40 - laneOffset, z: -120 + laneOffset },
          { x: -40 - laneOffset, z: 120 - laneOffset },
          { x: -200 + laneOffset, z: 120 - laneOffset },
        ],
        // Loop 6: Ellahabad GT Highway & Canal Bridge Crossing <-> Main Bazaar
        [
          { x: 52, z: 520 + laneOffset },
          { x: 760 - laneOffset, z: 520 + laneOffset },
          { x: 760 - laneOffset, z: 820 - laneOffset },
          { x: 960 - laneOffset, z: 820 - laneOffset },
          { x: 960 - laneOffset, z: 520 - laneOffset },
          { x: 52, z: 520 - laneOffset },
        ],
        // Loop 7: Ellahabad Main Bazaar & Mohalla Perimeter Ring
        [
          { x: 760 + laneOffset, z: 520 + laneOffset },
          { x: 1160 - laneOffset, z: 520 + laneOffset },
          { x: 1160 - laneOffset, z: 820 - laneOffset },
          { x: 760 + laneOffset, z: 820 - laneOffset },
        ],
        // Loop 8: Ellahabad North Link & Jamia Masjid Bazaar Loop
        [
          { x: 760 + laneOffset, z: 420 + laneOffset },
          { x: 1160 - laneOffset, z: 420 + laneOffset },
          { x: 1160 - laneOffset, z: 520 - laneOffset },
          { x: 760 + laneOffset, z: 520 - laneOffset },
        ],
        // Loop 9: New Horizon City Outer Boulevard Ring
        [
          { x: -200 + laneOffset, z: -3180 + laneOffset },
          { x: 280 - laneOffset, z: -3180 + laneOffset },
          { x: 280 - laneOffset, z: -2700 - laneOffset },
          { x: -200 + laneOffset, z: -2700 - laneOffset },
        ],
        // Loop 10: New Horizon City Central Avenue Loop
        [
          { x: -80 + laneOffset, z: -3060 + laneOffset },
          { x: 160 - laneOffset, z: -3060 + laneOffset },
          { x: 160 - laneOffset, z: -2820 - laneOffset },
          { x: -80 + laneOffset, z: -2820 - laneOffset },
        ],
        // Loop 11: Dangerous Jungle Safari Off-Road Loop
        [
          { x: -380, z: 580 },
          { x: 40, z: 580 },
          { x: 40, z: 1240 },
          { x: -380, z: 1240 },
        ],
      ];
      const trafficColors = [0x3b82f6, 0x10b981, 0xf59e0b, 0x8b5cf6, 0xe2e8f0, 0x06b6d4, 0xf97316, 0xec4899];
      const trafficVariants = ['sedan', 'sedan', 'van', 'bus', 'moto', 'bike', 'sedan', 'van'];

      const trafficCars = [];
      for (let i = 0; i < 10; i++) {
        const loop = trafficLoops[i % 6];
        const wpIdx = i % loop.length;
        const nextIdx = (wpIdx + 1) % loop.length;
        const a = loop[wpIdx];
        const b = loop[nextIdx];
        const t = ((i * 0.23) % 0.82) + 0.08;
        const x = THREE.MathUtils.lerp(a.x, b.x, t);
        const z = THREE.MathUtils.lerp(a.z, b.z, t);
        const heading = Math.atan2(-(b.x - a.x), -(b.z - a.z));
        const variant = trafficVariants[i % trafficVariants.length];
        const visual = buildTrafficVehicleMesh(trafficColors[i % trafficColors.length], variant);
        visual.root.position.set(x, 0.05, z);
        visual.root.rotation.y = heading;

        const baseSpd = variant === 'bike' ? 8.5 : variant === 'bus' ? 11.5 : variant === 'moto' ? 19 : 14.5;
        trafficCars.push({
          ...visual,
          x,
          y: 0.05,
          z,
          vx: 0,
          vz: 0,
          heading,
          speed: baseSpd + (i % 3) * 1.4,
          loop,
          targetWp: nextIdx,
          wheelSpin: 0,
          hp: variant === 'bus' ? 6 : variant === 'bike' ? 2 : 4,
          maxHp: variant === 'bus' ? 6 : variant === 'bike' ? 2 : 4,
          disabledTimer: 0,
          active: true,
          distSq: 0,
        });
      }

      // 6 Local Ellahabad Traffic Vehicles (Auto-Rickshaws, Motorbikes, Bikes & Van — distance-culled!)
      const ellahabadTrafficSpecs = [
        { loopIdx: 6, wpIdx: 0, t: 0.55, variant: 'rickshaw', color: 0x059669 },
        { loopIdx: 6, wpIdx: 4, t: 0.48, variant: 'moto', color: 0xdc2626 },
        { loopIdx: 7, wpIdx: 0, t: 0.32, variant: 'rickshaw', color: 0x059669 },
        { loopIdx: 7, wpIdx: 1, t: 0.65, variant: 'bike', color: 0x1e293b },
        { loopIdx: 7, wpIdx: 2, t: 0.4, variant: 'rickshaw', color: 0x059669 },
        { loopIdx: 8, wpIdx: 2, t: 0.52, variant: 'van', color: 0xf8fafc },
      ];
      ellahabadTrafficSpecs.forEach((es, idx) => {
        const loop = trafficLoops[es.loopIdx];
        const nextIdx = (es.wpIdx + 1) % loop.length;
        const a = loop[es.wpIdx];
        const b = loop[nextIdx];
        const x = THREE.MathUtils.lerp(a.x, b.x, es.t);
        const z = THREE.MathUtils.lerp(a.z, b.z, es.t);
        const startY = sampleGroundBridgeRamp(x, z, 8.0).surfaceY;
        const heading = Math.atan2(-(b.x - a.x), -(b.z - a.z));
        const visual = buildTrafficVehicleMesh(es.color, es.variant);
        visual.root.position.set(x, startY, z);
        visual.root.rotation.y = heading;
        const spd =
          es.variant === 'bike'
            ? 8.0
            : es.variant === 'rickshaw'
            ? 12.5
            : es.variant === 'moto'
            ? 17.5
            : 13.5;
        trafficCars.push({
          ...visual,
          x,
          y: startY,
          z,
          vx: 0,
          vz: 0,
          heading,
          speed: spd + (idx % 2) * 1.2,
          loop,
          targetWp: nextIdx,
          wheelSpin: 0,
          hp: es.variant === 'bike' ? 2 : 3,
          maxHp: es.variant === 'bike' ? 2 : 3,
          disabledTimer: 0,
          active: true,
          distSq: 0,
        });
      });

      // 6 New Horizon City AI Traffic Vehicles (distance-culled until player drives North)
      const newHorizonTrafficSpecs = [
        { loopIdx: 9, wpIdx: 0, t: 0.25, variant: 'sedan', color: 0x38bdf8 },
        { loopIdx: 9, wpIdx: 1, t: 0.55, variant: 'bus', color: 0x0ea5e9 },
        { loopIdx: 9, wpIdx: 2, t: 0.45, variant: 'truck', color: 0xea580c },
        { loopIdx: 10, wpIdx: 0, t: 0.4, variant: 'van', color: 0xe2e8f0 },
        { loopIdx: 10, wpIdx: 1, t: 0.7, variant: 'moto', color: 0xf43f5e },
        { loopIdx: 10, wpIdx: 2, t: 0.3, variant: 'sedan', color: 0x8b5cf6 },
      ];
      newHorizonTrafficSpecs.forEach((ns, idx) => {
        const loop = trafficLoops[ns.loopIdx];
        const nextIdx = (ns.wpIdx + 1) % loop.length;
        const a = loop[ns.wpIdx];
        const b = loop[nextIdx];
        const x = THREE.MathUtils.lerp(a.x, b.x, ns.t);
        const z = THREE.MathUtils.lerp(a.z, b.z, ns.t);
        const heading = Math.atan2(-(b.x - a.x), -(b.z - a.z));
        const visual = buildTrafficVehicleMesh(ns.color, ns.variant);
        visual.root.position.set(x, 0.05, z);
        visual.root.rotation.y = heading;
        const spd = ns.variant === 'bus' || ns.variant === 'truck' ? 12.0 : ns.variant === 'moto' ? 19.0 : 15.0;
        trafficCars.push({
          ...visual,
          x,
          y: 0.05,
          z,
          vx: 0,
          vz: 0,
          heading,
          speed: spd + (idx % 2) * 1.4,
          loop,
          targetWp: nextIdx,
          wheelSpin: 0,
          hp: ns.variant === 'bus' || ns.variant === 'truck' ? 6 : 4,
          maxHp: ns.variant === 'bus' || ns.variant === 'truck' ? 6 : 4,
          disabledTimer: 0,
          active: true,
          distSq: 0,
        });
      });
      // 4 Jungle Safari Off-Road Trucks & Expedition Vans (Loop 11)
      const jungleTrafficSpecs = [
        { loopIdx: 11, wpIdx: 0, t: 0.35, variant: 'truck', color: 0x3f6212 },
        { loopIdx: 11, wpIdx: 1, t: 0.55, variant: 'van', color: 0xb45309 },
        { loopIdx: 11, wpIdx: 2, t: 0.42, variant: 'truck', color: 0x713f12 },
        { loopIdx: 11, wpIdx: 3, t: 0.62, variant: 'van', color: 0x4d7c0f },
      ];
      jungleTrafficSpecs.forEach((js, idx) => {
        const loop = trafficLoops[js.loopIdx];
        const nextIdx = (js.wpIdx + 1) % loop.length;
        const a = loop[js.wpIdx];
        const b = loop[nextIdx];
        const x = THREE.MathUtils.lerp(a.x, b.x, js.t);
        const z = THREE.MathUtils.lerp(a.z, b.z, js.t);
        const heading = Math.atan2(-(b.x - a.x), -(b.z - a.z));
        const visual = buildTrafficVehicleMesh(js.color, js.variant);
        visual.root.position.set(x, 0.05, z);
        visual.root.rotation.y = heading;
        trafficCars.push({
          ...visual,
          x,
          y: 0.05,
          z,
          vx: 0,
          vz: 0,
          heading,
          speed: 11.5 + (idx % 2) * 1.5,
          loop,
          targetWp: nextIdx,
          wheelSpin: 0,
          hp: js.variant === 'truck' ? 6 : 4,
          maxHp: js.variant === 'truck' ? 6 : 4,
          disabledTimer: 0,
          active: true,
          distSq: 0,
        });
      });

      const trafficIndices = trafficCars.map((_, idx) => idx);

      // Create 4 Police Interceptor Cruisers (hidden until wanted stars trigger)
      const policeSpawns = [
        { x: -40 + laneOffset, z: -85, heading: Math.PI },
        { x: 40 - laneOffset, z: 85, heading: 0 },
        { x: 120 - laneOffset, z: -95, heading: Math.PI / 2 },
        { x: -120 + laneOffset, z: 95, heading: -Math.PI / 2 },
      ];
      const policeCars = policeSpawns.map((ps, idx) => {
        const visual = buildTrafficVehicleMesh(0x0f172a, 'police');
        visual.root.position.set(ps.x, 0.05, ps.z);
        visual.root.rotation.y = ps.heading;
        visual.root.visible = false;
        return {
          ...visual,
          x: ps.x,
          z: ps.z,
          vx: 0,
          vz: 0,
          heading: ps.heading,
          patrolLoop: trafficLoops[idx % trafficLoops.length],
          patrolWp: idx % 4,
          wheelSpin: 0,
          hp: 5,
          maxHp: 5,
          disabledTimer: 0,
          active: false,
        };
      });

      // City Pedestrians (sidewalk walkers — running over or shooting them triggers Wanted Stars)
      const pedPantsGeo = new THREE.BoxGeometry(0.16, 0.68, 0.17);
      const pedTorsoGeo = new THREE.BoxGeometry(0.46, 0.62, 0.26);
      const pedHeadGeo = new THREE.BoxGeometry(0.3, 0.32, 0.3);
      const pedArmGeo = new THREE.BoxGeometry(0.14, 0.52, 0.14);
      const pedShirtMats = [
        new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.72 }),
        new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.72 }),
        new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.72 }),
        new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.72 }),
        new THREE.MeshStandardMaterial({ color: 0x7c3aed, roughness: 0.72 }),
        new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.72 }),
      ];
      const pedPantsMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 });

      function buildCityPedestrianMesh(shirtMat) {
        const root = new THREE.Group();
        const torso = new THREE.Mesh(pedTorsoGeo, shirtMat);
        torso.position.y = 1.05;
        torso.castShadow = true;
        const head = new THREE.Mesh(pedHeadGeo, skinMat);
        head.position.y = 1.54;
        root.add(torso, head);

        const makeLimb = (x, y, geo, mat) => {
          const p = new THREE.Group();
          p.position.set(x, y, 0);
          const m = new THREE.Mesh(geo, mat);
          m.position.y = geo === pedPantsGeo ? -0.34 : -0.26;
          p.add(m);
          root.add(p);
          return p;
        };
        const leftLeg = makeLimb(-0.12, 0.7, pedPantsGeo, pedPantsMat);
        const rightLeg = makeLimb(0.12, 0.7, pedPantsGeo, pedPantsMat);
        const leftArm = makeLimb(-0.31, 1.32, pedArmGeo, shirtMat);
        const rightArm = makeLimb(0.31, 1.32, pedArmGeo, shirtMat);
        scene.add(root);
        return { root, leftLeg, rightLeg, leftArm, rightArm };
      }

      const PED_SPAWNS = [
        { x: -16, z: -26, ax: 'z', span: 42 },
        { x: 18, z: 32, ax: 'z', span: 44 },
        { x: -54, z: -18, ax: 'x', span: 38 },
        { x: 54, z: 18, ax: 'x', span: 38 },
        { x: -54, z: -102, ax: 'z', span: 48 },
        { x: 54, z: 102, ax: 'z', span: 48 },
        { x: -104, z: -54, ax: 'x', span: 44 },
        { x: 104, z: 54, ax: 'x', span: 44 },
        { x: -136, z: 22, ax: 'z', span: 50 },
        { x: 136, z: -22, ax: 'z', span: 50 },
        { x: -24, z: 136, ax: 'x', span: 42 },
        { x: 24, z: -136, ax: 'x', span: 42 },
        // Ellahabad Bazaar & Mohalla Galiyan Pedestrians
        { x: 805, z: 528.2, ax: 'x', span: 28 },
        { x: 870, z: 511.6, ax: 'x', span: 28 },
        { x: 942, z: 505.0, ax: 'x', span: 26 },
        { x: 1018, z: 528.2, ax: 'x', span: 30 },
        { x: 1090, z: 511.6, ax: 'x', span: 28 },
        { x: 830, z: 610, ax: 'z', span: 46 },
        { x: 895, z: 710, ax: 'z', span: 48 },
        { x: 1030, z: 660, ax: 'z', span: 44 },
        { x: 930, z: 620, ax: 'x', span: 55 },
        { x: 916, z: 484, ax: 'x', span: 16 },
        // New Horizon City Sidewalk Pedestrians
        { x: 28, z: -2940, ax: 'z', span: 44 },
        { x: 52, z: -2820, ax: 'x', span: 42 },
        { x: -92, z: -2940, ax: 'z', span: 46 },
        { x: 172, z: -2940, ax: 'z', span: 46 },
        { x: 40, z: -3072, ax: 'x', span: 44 },
        { x: 160, z: -2712, ax: 'x', span: 38 },
      ];
      const pedestrians = PED_SPAWNS.map((ps, idx) => {
        const visual = buildCityPedestrianMesh(pedShirtMats[idx % pedShirtMats.length]);
        const h = ps.ax === 'z' ? 0 : Math.PI / 2;
        visual.root.position.set(ps.x, 0.05, ps.z);
        visual.root.rotation.y = h;
        return {
          ...visual,
          x: ps.x,
          z: ps.z,
          homeX: ps.x,
          homeZ: ps.z,
          axis: ps.ax,
          span: ps.span,
          dir: idx % 2 === 0 ? 1 : -1,
          heading: h,
          stride: idx * 0.9,
          hp: 2,
          disabledTimer: 0,
          panicTimer: 0,
          active: true,
        };
      });

      // Armed Police Officers (1-5 Stars) & Military Army Forces (6 Stars)
      const copNavyMat = new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.65 });
      const copHatMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.55 });
      const copBadgeMat = new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        metalness: 0.7,
        roughness: 0.25,
      });
      const armyCamoMat = new THREE.MeshStandardMaterial({ color: 0x3f4f2b, roughness: 0.8 });
      const armyDarkCamoMat = new THREE.MeshStandardMaterial({ color: 0x26311b, roughness: 0.85 });
      const armyArmorMat = new THREE.MeshStandardMaterial({ color: 0x334125, metalness: 0.25, roughness: 0.65 });
      const armyMetalMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.72, roughness: 0.35 });
      const armyGlassMat = new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        metalness: 0.8,
        roughness: 0.15,
      });
      const armyStarMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xb45309,
        emissiveIntensity: 0.45,
      });

      function buildShooterNpcMesh(isMilitary) {
        const root = new THREE.Group();
        const suitMat = isMilitary ? armyCamoMat : copNavyMat;
        const vestMat = isMilitary ? armyDarkCamoMat : copHatMat;

        const torso = new THREE.Mesh(pedTorsoGeo, suitMat);
        torso.position.y = 1.05;
        torso.castShadow = true;
        const vest = new THREE.Mesh(new THREE.BoxGeometry(0.49, 0.42, 0.3), vestMat);
        vest.position.y = 1.1;
        const head = new THREE.Mesh(pedHeadGeo, skinMat);
        head.position.y = 1.54;
        const helmet = new THREE.Mesh(
          new THREE.BoxGeometry(0.35, isMilitary ? 0.22 : 0.14, 0.36),
          isMilitary ? armyArmorMat : copHatMat
        );
        helmet.position.set(0, isMilitary ? 1.67 : 1.69, 0);
        root.add(torso, vest, head, helmet);

        if (!isMilitary) {
          const badge = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.04), copBadgeMat);
          badge.position.set(-0.12, 1.18, -0.16);
          root.add(badge);
        } else {
          const visor = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.1, 0.06), armyStarMat);
          visor.position.set(0, 1.57, -0.15);
          root.add(visor);
        }

        const makeLimb = (x, y, geo, mat) => {
          const p = new THREE.Group();
          p.position.set(x, y, 0);
          const m = new THREE.Mesh(geo, mat);
          m.position.y = geo === pedPantsGeo ? -0.34 : -0.26;
          p.add(m);
          root.add(p);
          return p;
        };
        const leftLeg = makeLimb(-0.12, 0.7, pedPantsGeo, isMilitary ? armyDarkCamoMat : copHatMat);
        const rightLeg = makeLimb(0.12, 0.7, pedPantsGeo, isMilitary ? armyDarkCamoMat : copHatMat);
        const leftArm = makeLimb(-0.31, 1.32, pedArmGeo, suitMat);
        const rightArm = makeLimb(0.31, 1.32, pedArmGeo, suitMat);
        rightArm.rotation.x = Math.PI * 0.46;

        const gun = new THREE.Mesh(
          new THREE.BoxGeometry(0.09, 0.12, isMilitary ? 0.72 : 0.36),
          armyMetalMat
        );
        gun.position.set(0, -0.44, isMilitary ? -0.38 : -0.22);
        rightArm.add(gun);

        root.visible = false;
        scene.add(root);
        return { root, leftLeg, rightLeg, leftArm, rightArm };
      }

      const policeOfficers = Array.from({ length: 4 }, (_, idx) => {
        const visual = buildShooterNpcMesh(false);
        return {
          ...visual,
          x: -20 + idx * 14,
          z: -45,
          heading: 0,
          stride: idx * 0.8,
          hp: 3,
          maxHp: 3,
          disabledTimer: 0,
          fireCooldown: 0.8 + idx * 0.35,
          active: false,
        };
      });

      const armySoldiers = Array.from({ length: 4 }, (_, idx) => {
        const visual = buildShooterNpcMesh(true);
        return {
          ...visual,
          x: -24 + idx * 16,
          z: -60,
          heading: 0,
          stride: idx * 0.6,
          hp: 5,
          maxHp: 5,
          disabledTimer: 0,
          fireCooldown: 0.55 + idx * 0.25,
          active: false,
        };
      });

      function buildArmoredArmyTruckMesh() {
        const root = new THREE.Group();
        const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.65, 1.15, 6.4), armyCamoMat);
        chassis.position.y = 1.05;
        chassis.castShadow = true;
        const cab = new THREE.Mesh(new THREE.BoxGeometry(2.45, 1.0, 2.2), armyArmorMat);
        cab.position.set(0, 1.85, -1.35);
        cab.castShadow = true;
        const windshield = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.44, 0.12), armyGlassMat);
        windshield.position.set(0, 1.98, -2.45);
        const troopBed = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.15, 3.6), armyDarkCamoMat);
        troopBed.position.set(0, 1.9, 1.35);
        troopBed.castShadow = true;
        const bullbar = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.48, 0.32), armyMetalMat);
        bullbar.position.set(0, 0.82, -3.32);

        const turretGroup = new THREE.Group();
        turretGroup.position.set(0, 2.52, 0.6);
        const turretRing = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.62, 0.28, 10), armyMetalMat);
        const gunBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 1.9, 8), armyMetalMat);
        gunBarrel.rotation.x = Math.PI / 2;
        gunBarrel.position.set(0, 0.14, -0.95);
        turretGroup.add(turretRing, gunBarrel);

        root.add(chassis, cab, windshield, troopBed, bullbar, turretGroup);

        const wheels = [];
        const wheelGeo = new THREE.CylinderGeometry(0.54, 0.54, 0.38, 12);
        wheelGeo.rotateZ(Math.PI / 2);
        [-2.0, 0.3, 2.2].forEach((wz) => {
          [-1.34, 1.34].forEach((wx) => {
            const w = new THREE.Mesh(wheelGeo, tireMat);
            w.position.set(wx, 0.54, wz);
            root.add(w);
            wheels.push(w);
          });
        });

        root.visible = false;
        scene.add(root);
        return { root, turretGroup, wheels };
      }

      const armyTrucks = Array.from({ length: 2 }, () => {
        const mesh = buildArmoredArmyTruckMesh();
        return {
          ...mesh,
          x: 0,
          z: 0,
          heading: 0,
          wheelSpin: 0,
          hp: 10,
          maxHp: 10,
          disabledTimer: 0,
          fireCooldown: 0.9,
          active: false,
        };
      });

      function buildMilitaryChopperMesh() {
        const root = new THREE.Group();
        const fuselage = new THREE.Mesh(new THREE.BoxGeometry(1.75, 1.45, 5.4), armyCamoMat);
        fuselage.position.y = 0.9;
        fuselage.castShadow = true;
        const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.9, 1.9), armyGlassMat);
        canopy.position.set(0, 1.12, -2.05);
        const tailBoom = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.48, 4.4), armyDarkCamoMat);
        tailBoom.position.set(0, 1.15, 4.3);
        const podL = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.44, 1.75), armyMetalMat);
        podL.position.set(-1.35, 0.72, -0.2);
        const podR = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.44, 1.75), armyMetalMat);
        podR.position.set(1.35, 0.72, -0.2);

        const mainRotor = new THREE.Group();
        mainRotor.position.set(0, 1.98, 0);
        const bladeA = new THREE.Mesh(new THREE.BoxGeometry(9.4, 0.06, 0.34), armyMetalMat);
        const bladeB = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.06, 9.4), armyMetalMat);
        mainRotor.add(bladeA, bladeB);

        const tailRotor = new THREE.Group();
        tailRotor.position.set(0.32, 1.25, 6.25);
        const tBlade = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.6, 0.2), armyStarMat);
        tailRotor.add(tBlade);

        root.add(fuselage, canopy, tailBoom, podL, podR, mainRotor, tailRotor);
        root.visible = false;
        scene.add(root);
        return { root, mainRotor, tailRotor };
      }

      const armyChoppers = Array.from({ length: 2 }, (_, idx) => {
        const mesh = buildMilitaryChopperMesh();
        return {
          ...mesh,
          x: 0,
          y: 28,
          z: 0,
          heading: 0,
          orbitPhase: idx * Math.PI,
          hp: 8,
          maxHp: 8,
          disabledTimer: 0,
          fireCooldown: 1.0 + idx * 0.5,
          active: false,
        };
      });

      function buildMilitaryJetMesh() {
        const root = new THREE.Group();
        const fuselage = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.86, 7.6), armyArmorMat);
        fuselage.castShadow = true;
        const wings = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.14, 2.3), armyCamoMat);
        wings.position.set(0, -0.04, 0.4);
        const cockpit = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.52, 2.0), armyGlassMat);
        cockpit.position.set(0, 0.56, -1.4);
        const tailFin = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.45, 1.3), armyDarkCamoMat);
        tailFin.position.set(0, 0.92, 2.95);
        const thrusterL = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.7, 8), armyStarMat);
        thrusterL.rotation.x = Math.PI / 2;
        thrusterL.position.set(-0.34, 0, 3.8);
        const thrusterR = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.7, 8), armyStarMat);
        thrusterR.rotation.x = Math.PI / 2;
        thrusterR.position.set(0.34, 0, 3.8);
        root.add(fuselage, wings, cockpit, tailFin, thrusterL, thrusterR);
        root.visible = false;
        scene.add(root);
        return { root };
      }

      const armyJets = Array.from({ length: 2 }, (_, idx) => {
        const mesh = buildMilitaryJetMesh();
        return {
          ...mesh,
          x: 0,
          y: 55,
          z: 0,
          heading: 0,
          pitch: 0,
          roll: 0,
          hp: 6,
          maxHp: 6,
          disabledTimer: 0,
          fireCooldown: 1.4 + idx * 0.7,
          passAngle: idx * Math.PI,
          active: false,
        };
      });

      // =========================================================================
      // 8B. Roaming 3D Dinosaurs, Hostile Jungle Tribe Warriors,
      //     Upper Space Zone Astronaut NPCs & AI Space Cars
      // =========================================================================
      const dinoTorsoGeo = new THREE.BoxGeometry(1.5, 1.4, 2.8);
      const dinoNeckGeo = new THREE.BoxGeometry(0.8, 1.35, 0.9);
      const dinoHeadGeo = new THREE.BoxGeometry(0.95, 0.72, 1.45);
      const dinoJawGeo = new THREE.BoxGeometry(0.84, 0.28, 1.25);
      const dinoTailGeo = new THREE.ConeGeometry(0.55, 3.0, 6);
      dinoTailGeo.rotateX(Math.PI / 2);
      const dinoLegGeo = new THREE.BoxGeometry(0.45, 1.35, 0.52);
      const dinoHornGeo = new THREE.ConeGeometry(0.14, 0.9, 6);
      dinoHornGeo.rotateX(-Math.PI / 2);
      const dinoPlateGeo = new THREE.BoxGeometry(0.14, 0.65, 0.55);

      const dinoPredatorMat = new THREE.MeshStandardMaterial({ color: 0x365314, roughness: 0.8 });
      const dinoRaptorMat = new THREE.MeshStandardMaterial({ color: 0x9a3412, roughness: 0.76 });
      const dinoTrikeMat = new THREE.MeshStandardMaterial({ color: 0x713f12, roughness: 0.84 });
      const dinoStegoMat = new THREE.MeshStandardMaterial({ color: 0x115e59, roughness: 0.82 });
      const dinoBellyMat = new THREE.MeshStandardMaterial({ color: 0xd9f99d, roughness: 0.88 });
      const dinoEyeMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });

      function buildDinosaurMesh(kind) {
        const root = new THREE.Group();
        const bodyGroup = new THREE.Group();
        const isPredator = kind === 'trex' || kind === 'raptor';
        const s = kind === 'trex' ? 1.55 : kind === 'raptor' ? 0.88 : kind === 'triceratops' ? 1.22 : 1.18;
        bodyGroup.scale.setScalar(s);
        root.add(bodyGroup);

        const mainMat =
          kind === 'trex'
            ? dinoPredatorMat
            : kind === 'raptor'
            ? dinoRaptorMat
            : kind === 'triceratops'
            ? dinoTrikeMat
            : dinoStegoMat;

        const torso = new THREE.Mesh(dinoTorsoGeo, mainMat);
        torso.position.set(0, 1.85, 0);
        if (isPredator) torso.rotation.x = 0.28;
        torso.castShadow = true;
        bodyGroup.add(torso);

        const belly = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.5, 2.2), dinoBellyMat);
        belly.position.set(0, 1.32, 0.05);
        if (isPredator) belly.rotation.x = 0.28;
        bodyGroup.add(belly);

        // Tail Pivot
        const tailGroup = new THREE.Group();
        tailGroup.position.set(0, 1.85, 1.3);
        const tail = new THREE.Mesh(dinoTailGeo, mainMat);
        tail.position.z = 1.45;
        tailGroup.add(tail);
        bodyGroup.add(tailGroup);

        // Neck + Skull + Hinged Jaw
        const headGroup = new THREE.Group();
        headGroup.position.set(0, isPredator ? 2.85 : 1.95, isPredator ? -1.45 : -1.55);
        if (isPredator) {
          const neck = new THREE.Mesh(dinoNeckGeo, mainMat);
          neck.position.set(0, -0.35, 0.28);
          neck.rotation.x = 0.45;
          headGroup.add(neck);
        }
        const skull = new THREE.Mesh(dinoHeadGeo, mainMat);
        skull.position.set(0, 0.16, -0.45);
        skull.castShadow = true;
        headGroup.add(skull);

        const jawGroup = new THREE.Group();
        jawGroup.position.set(0, -0.14, -0.1);
        const jaw = new THREE.Mesh(dinoJawGeo, dinoBellyMat);
        jaw.position.set(0, -0.06, -0.45);
        jawGroup.add(jaw);
        headGroup.add(jawGroup);

        [-0.44, 0.44].forEach((ex) => {
          const eye = new THREE.Mesh(new THREE.SphereGeometry(0.11, 6, 6), dinoEyeMat);
          eye.position.set(ex, 0.3, -0.62);
          headGroup.add(eye);
        });

        if (kind === 'triceratops') {
          const frill = new THREE.Mesh(new THREE.BoxGeometry(1.85, 1.3, 0.22), mainMat);
          frill.position.set(0, 0.55, 0.18);
          frill.rotation.x = -0.25;
          headGroup.add(frill);
          [-0.45, 0.45].forEach((hx) => {
            const horn = new THREE.Mesh(dinoHornGeo, dinoBellyMat);
            horn.position.set(hx, 0.42, -1.35);
            headGroup.add(horn);
          });
        } else if (kind === 'stegosaurus') {
          for (let p = -1; p <= 1; p++) {
            const plate = new THREE.Mesh(dinoPlateGeo, dinoRaptorMat);
            plate.position.set(0, 2.75, p * 0.85);
            plate.rotation.x = p * 0.18;
            bodyGroup.add(plate);
          }
        }
        bodyGroup.add(headGroup);

        // Articulated Legs
        const makeDinoLeg = (lx, lz) => {
          const legPivot = new THREE.Group();
          legPivot.position.set(lx, 1.3, lz);
          const legMesh = new THREE.Mesh(dinoLegGeo, mainMat);
          legMesh.position.y = -0.65;
          legMesh.castShadow = true;
          legPivot.add(legMesh);
          bodyGroup.add(legPivot);
          return legPivot;
        };
        const legBL = makeDinoLeg(-0.62, 0.82);
        const legBR = makeDinoLeg(0.62, 0.82);
        const legFL = isPredator ? null : makeDinoLeg(-0.62, -0.82);
        const legFR = isPredator ? null : makeDinoLeg(0.62, -0.82);

        scene.add(root);
        return { root, bodyGroup, jawGroup, tailGroup, legBL, legBR, legFL, legFR, scale: s, isPredator };
      }

      const DINO_SPAWNS = [
        { kind: 'trex', x: -90, z: 620 },
        { kind: 'raptor', x: 130, z: 545 },
        { kind: 'triceratops', x: -75, z: 745 },
        { kind: 'stegosaurus', x: 85, z: 675 },
        { kind: 'trex', x: -290, z: 1080 },
        { kind: 'raptor', x: -120, z: 1180 },
        { kind: 'raptor', x: 185, z: 960 },
        { kind: 'triceratops', x: -460, z: 760 },
      ];
      const dinosaurs = DINO_SPAWNS.map((ds, idx) => {
        const meshData = buildDinosaurMesh(ds.kind);
        const h = (idx * 1.1) % (Math.PI * 2);
        meshData.root.position.set(ds.x, 0.04, ds.z);
        meshData.root.rotation.y = h;
        return {
          ...meshData,
          kind: ds.kind,
          x: ds.x,
          z: ds.z,
          homeX: ds.x,
          homeZ: ds.z,
          heading: h,
          patrolTarget: { x: ds.x + 25, z: ds.z + 18 },
          stride: idx * 0.7,
          hp: ds.kind === 'trex' ? 8 : 5,
          maxHp: ds.kind === 'trex' ? 8 : 5,
          disabledTimer: 0,
          aggroTimer: 0,
          roarCooldown: 0,
          attackCooldown: 0,
        };
      });

      // Animated Roaring 3D Jungle Lions
      const lionFurMat = new THREE.MeshStandardMaterial({ color: 0xd99b38, roughness: 0.78 });
      const lionManeMat = new THREE.MeshStandardMaterial({ color: 0x5c2e0e, roughness: 0.88 });
      const lionBellyMat = new THREE.MeshStandardMaterial({ color: 0xfde68a, roughness: 0.84 });

      function buildLionMesh() {
        const root = new THREE.Group();
        const torso = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.78, 1.82), lionFurMat);
        torso.position.set(0, 0.96, 0);
        torso.castShadow = true;
        const belly = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.2, 1.5), lionBellyMat);
        belly.position.set(0, 0.62, 0);
        const mane = new THREE.Mesh(new THREE.DodecahedronGeometry(0.66, 0), lionManeMat);
        mane.scale.set(1.05, 1.12, 0.85);
        mane.position.set(0, 1.24, -0.82);
        const head = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.48, 0.62), lionFurMat);
        head.position.set(0, 1.26, -1.16);
        const jawGroup = new THREE.Group();
        jawGroup.position.set(0, 1.06, -1.04);
        const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.5), lionBellyMat);
        jaw.position.set(0, -0.05, -0.2);
        jawGroup.add(jaw);
        const eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 0.06), dinoEyeMat);
        eyeL.position.set(-0.18, 1.36, -1.46);
        const eyeR = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 0.06), dinoEyeMat);
        eyeR.position.set(0.18, 1.36, -1.46);
        const tailGroup = new THREE.Group();
        tailGroup.position.set(0, 1.18, 0.88);
        const tailShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.95, 5), lionFurMat);
        tailShaft.rotation.x = Math.PI * 0.34;
        tailShaft.position.set(0, -0.18, 0.4);
        const tailTuft = new THREE.Mesh(new THREE.DodecahedronGeometry(0.14, 0), lionManeMat);
        tailTuft.position.set(0, -0.34, 0.82);
        tailGroup.add(tailShaft, tailTuft);
        root.add(torso, belly, mane, head, jawGroup, eyeL, eyeR, tailGroup);

        const makePawLeg = (lx, lz) => {
          const p = new THREE.Group();
          p.position.set(lx, 0.72, lz);
          const leg = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.72, 0.26), lionFurMat);
          leg.position.y = -0.36;
          leg.castShadow = true;
          p.add(leg);
          root.add(p);
          return p;
        };
        const legFL = makePawLeg(-0.28, -0.62);
        const legFR = makePawLeg(0.28, -0.62);
        const legBL = makePawLeg(-0.28, 0.62);
        const legBR = makePawLeg(0.28, 0.62);
        scene.add(root);
        return { root, jawGroup, tailGroup, legFL, legFR, legBL, legBR };
      }

      const LION_SPAWNS = [
        { x: -220, z: 740 },
        { x: -500, z: 620 },
        { x: 185, z: 775 },
        { x: -165, z: 1090 },
        { x: 165, z: 1340 },
      ];
      const lions = LION_SPAWNS.map((ls, idx) => {
        const meshData = buildLionMesh();
        const h = (idx * 1.45) % (Math.PI * 2);
        meshData.root.position.set(ls.x, 0.04, ls.z);
        meshData.root.rotation.y = h;
        return {
          ...meshData,
          x: ls.x,
          z: ls.z,
          homeX: ls.x,
          homeZ: ls.z,
          heading: h,
          patrolTarget: { x: ls.x + 22, z: ls.z + 18 },
          stride: idx * 0.9,
          hp: 4,
          maxHp: 4,
          disabledTimer: 0,
          aggroTimer: 0,
          roarCooldown: 0,
          attackCooldown: 0,
        };
      });

      // Hostile Jungle Tribe Warriors guarding the 5 Campfires + Jungle Trail Patrols
      const tribeSkinMat = new THREE.MeshStandardMaterial({ color: 0x8d5524, roughness: 0.78 });
      const tribePaintMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.65 });
      const tribeMaskMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.55 });
      const tribeSpearMat = new THREE.MeshStandardMaterial({ color: 0x5c3d28, roughness: 0.85 });

      function buildTribeNpcMesh() {
        const root = new THREE.Group();
        const torso = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.64, 0.28), tribeSkinMat);
        torso.position.y = 1.05;
        torso.castShadow = true;
        const warStripe = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.16, 0.3), tribePaintMat);
        warStripe.position.y = 1.14;
        const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.38, 8), thatchMat);
        skirt.position.y = 0.68;
        const head = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.34, 0.32), tribeSkinMat);
        head.position.y = 1.56;
        const mask = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.24, 0.08), tribeMaskMat);
        mask.position.set(0, 1.57, -0.15);
        const crest = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.34, 0.26), tribePaintMat);
        crest.position.set(0, 1.84, 0.02);
        root.add(torso, warStripe, skirt, head, mask, crest);

        const makeLimb = (x, y, w, h, d) => {
          const p = new THREE.Group();
          p.position.set(x, y, 0);
          const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), tribeSkinMat);
          m.position.y = -h * 0.5;
          p.add(m);
          root.add(p);
          return p;
        };
        const leftLeg = makeLimb(-0.13, 0.7, 0.17, 0.68, 0.18);
        const rightLeg = makeLimb(0.13, 0.7, 0.17, 0.68, 0.18);
        const rightArm = makeLimb(0.33, 1.32, 0.15, 0.52, 0.15);
        const spearShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 2.25, 6), tribeSpearMat);
        spearShaft.rotation.x = Math.PI / 2;
        spearShaft.position.set(0, -0.45, -0.38);
        const spearTip = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.32, 6), flameOuterMat);
        spearTip.rotation.x = -Math.PI / 2;
        spearTip.position.set(0, -0.45, -1.58);
        rightArm.add(spearShaft, spearTip);

        scene.add(root);
        return { root, leftLeg, rightLeg, rightArm };
      }

      const tribeNpcs = [];
      JUNGLE_CAMPS.forEach((camp, cIdx) => {
        const count = 2;
        for (let k = 0; k < count; k++) {
          const ang = (k / count) * Math.PI * 2 + cIdx * 0.6;
          const sx = camp.x + Math.cos(ang) * 4.8;
          const sz = camp.z + Math.sin(ang) * 4.8;
          const meshData = buildTribeNpcMesh();
          meshData.root.position.set(sx, 0.04, sz);
          tribeNpcs.push({
            ...meshData,
            campX: camp.x,
            campZ: camp.z,
            x: sx,
            z: sz,
            heading: ang + Math.PI / 2,
            orbitAng: ang,
            stride: k * 1.4,
            hp: 3,
            disabledTimer: 0,
            throwCooldown: 1.5 + k * 0.8,
          });
        }
      });
      [
        { x: -165, z: 1290 },
        { x: 145, z: 1450 },
      ].forEach((patrol, pIdx) => {
        const meshData = buildTribeNpcMesh();
        meshData.root.position.set(patrol.x, 0.04, patrol.z);
        tribeNpcs.push({
          ...meshData,
          campX: patrol.x,
          campZ: patrol.z,
          x: patrol.x,
          z: patrol.z,
          heading: pIdx * 1.7,
          orbitAng: pIdx * 1.5,
          stride: pIdx * 0.9,
          hp: 3,
          disabledTimer: 0,
          throwCooldown: 1.8,
        });
      });

      // Upper Space Zone Astronaut Space NPCs (inside upperSpaceLiveGroup for fast ground culling!)
      const astroSuitMat = new THREE.MeshStandardMaterial({
        color: 0xf8fafc,
        roughness: 0.35,
        metalness: 0.25,
        fog: false,
      });
      const astroVisorMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        metalness: 0.85,
        roughness: 0.14,
        fog: false,
      });
      const astroPackMat = new THREE.MeshStandardMaterial({
        color: 0x0284c7,
        metalness: 0.55,
        roughness: 0.3,
        fog: false,
      });

      function buildSpaceNpcMesh() {
        const root = new THREE.Group();
        const torso = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.66, 0.34), astroSuitMat);
        torso.position.y = 1.08;
        const pack = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.48, 0.22), astroPackMat);
        pack.position.set(0, 1.12, 0.24);
        const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), astroSuitMat);
        helmet.position.y = 1.62;
        const visor = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 0.16), astroVisorMat);
        visor.position.set(0, 1.62, -0.14);
        root.add(torso, pack, helmet, visor);

        const makeAstroLimb = (x, y, h, isArm) => {
          const p = new THREE.Group();
          p.position.set(x, y, 0);
          const m = new THREE.Mesh(
            new THREE.BoxGeometry(isArm ? 0.16 : 0.2, h, isArm ? 0.16 : 0.22),
            astroSuitMat
          );
          m.position.y = -h * 0.5;
          p.add(m);
          root.add(p);
          return p;
        };
        const leftLeg = makeAstroLimb(-0.14, 0.74, 0.72, false);
        const rightLeg = makeAstroLimb(0.14, 0.74, 0.72, false);
        const leftArm = makeAstroLimb(-0.36, 1.34, 0.52, true);
        const rightArm = makeAstroLimb(0.36, 1.34, 0.52, true);

        upperSpaceLiveGroup.add(root);
        return { root, leftLeg, rightLeg, leftArm, rightArm };
      }

      const SPACE_NPC_HOME_PLATFORMS = [
        UPPER_SPACE_PLATFORMS[0],
        UPPER_SPACE_PLATFORMS[1],
        UPPER_SPACE_PLATFORMS[2],
        UPPER_SPACE_PLATFORMS[3],
      ];
      const spaceNpcs = SPACE_NPC_HOME_PLATFORMS.map((pf, idx) => {
        const meshData = buildSpaceNpcMesh();
        const ox = ((idx % 3) - 1) * 18;
        const oz = ((idx % 2) * 2 - 1) * 16;
        meshData.root.position.set(pf.x + ox, SPACE_ZONE_Y + 0.04, pf.z + oz);
        return {
          ...meshData,
          pf,
          x: pf.x + ox,
          z: pf.z + oz,
          targetX: pf.x - ox,
          targetZ: pf.z - oz,
          heading: idx * 0.9,
          stride: idx,
        };
      });

      // Autonomous AI Space Cars cruising UPPER_SPACE_ROADS (Y = 440) inside upperSpaceLiveGroup
      const spaceTrafficLoops = [
        [
          { x: -185, z: -140 },
          { x: 185, z: -140 },
          { x: 185, z: -325 },
          { x: -185, z: -325 },
        ],
        [
          { x: 0, z: -140 },
          { x: 185, z: -140 },
          { x: 185, z: -325 },
          { x: 0, z: -325 },
        ],
        [
          { x: -185, z: -325 },
          { x: 0, z: -325 },
          { x: 0, z: -140 },
          { x: -185, z: -140 },
        ],
      ];
      const spaceTrafficColors = [0x38bdf8, 0xa855f7, 0xfacc15];
      const spaceTrafficCars = spaceTrafficColors.map((col, idx) => {
        const loop = spaceTrafficLoops[idx % spaceTrafficLoops.length];
        const wpIdx = idx % loop.length;
        const nextIdx = (wpIdx + 1) % loop.length;
        const sx = loop[wpIdx].x;
        const sz = loop[wpIdx].z;
        const h = Math.atan2(-(loop[nextIdx].x - sx), -(loop[nextIdx].z - sz));

        const root = new THREE.Group();
        const hull = new THREE.Mesh(
          new THREE.BoxGeometry(1.9, 0.56, 4.2),
          new THREE.MeshStandardMaterial({ color: col, metalness: 0.72, roughness: 0.22, fog: false })
        );
        hull.position.y = 0.56;
        const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.44, 1.75), cockpitGlassMat);
        canopy.position.set(0, 1.02, 0.08);
        const strip = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.12, 3.6), spaceCarGlowMat);
        strip.position.y = 0.34;
        root.add(hull, canopy, strip);
        root.position.set(sx, SPACE_ZONE_Y + 0.08, sz);
        root.rotation.y = h;
        upperSpaceLiveGroup.add(root);

        return {
          root,
          loop,
          targetWp: nextIdx,
          x: sx,
          z: sz,
          heading: h,
          speed: 22 + (idx % 3) * 4,
        };
      });

      // 8 Flying Alien UFO Spaceships orbiting the Mothership & Space Platforms
      const ufoDiscGeo = new THREE.CylinderGeometry(5.8, 3.6, 1.4, 16);
      const ufoDomeGeo = new THREE.SphereGeometry(2.5, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
      const ufoRingGeo = new THREE.TorusGeometry(6.3, 0.32, 6, 22);
      ufoRingGeo.rotateX(Math.PI / 2);
      const ufoHullMat = new THREE.MeshStandardMaterial({
        color: 0x334155,
        metalness: 0.84,
        roughness: 0.22,
        fog: false,
      });
      const ufoGlowPalette = [alienNeonGreenMat, spaceTrimCyanMat, alienNeonMagentaMat];
      const alienShips = Array.from({ length: 3 }, (_, idx) => {
        const g = new THREE.Group();
        const disc = new THREE.Mesh(ufoDiscGeo, ufoHullMat);
        const dome = new THREE.Mesh(ufoDomeGeo, cockpitGlassMat);
        dome.position.y = 0.65;
        const glowRing = new THREE.Mesh(ufoRingGeo, ufoGlowPalette[idx % ufoGlowPalette.length]);
        glowRing.position.y = 0.05;
        const bellyLight = new THREE.Mesh(
          new THREE.CylinderGeometry(1.4, 2.8, 3.2, 10, 1, true),
          alienBeamMat
        );
        bellyLight.position.y = -2.2;
        g.add(disc, dome, glowRing, bellyLight);

        const isOuterOrbit = idx >= 2;
        const cx = isOuterOrbit ? 0 : MOTHERSHIP.x;
        const cz = isOuterOrbit ? -235 : MOTHERSHIP.z;
        const orbitR = isOuterOrbit ? 220 : 118 + (idx % 2) * 32;
        const baseY = SPACE_ZONE_Y + 14 + idx * 10;
        const angle = (idx / 3) * Math.PI * 2;
        const x = cx + Math.cos(angle) * orbitR;
        const z = cz + Math.sin(angle) * orbitR;
        g.position.set(x, baseY, z);
        upperSpaceLiveGroup.add(g);

        return {
          root: g,
          glowRing,
          cx,
          cz,
          orbitR,
          baseY,
          angle,
          angularSpeed: (idx % 2 === 0 ? 1 : -1) * (0.24 + (idx % 3) * 0.07),
          x,
          y: baseY,
          z,
          hp: 120,
          maxHp: 120,
          disabledTimer: 0,
        };
      });

      // =========================================================================
      // 9. Skid Marks Pool, Drift Smoke & Projectiles (Bullets, Shells, Missiles)
      // =========================================================================
      const SKID_POOL_SIZE = 220;
      const skidGeo = new THREE.PlaneGeometry(0.32, 0.95);
      const skidMat = new THREE.MeshBasicMaterial({
        color: 0x0b0d12,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      });
      const skidMarks = [];
      for (let i = 0; i < SKID_POOL_SIZE; i++) {
        const m = new THREE.Mesh(skidGeo, skidMat);
        m.visible = false;
        m.rotation.order = 'YXZ';
        scene.add(m);
        skidMarks.push(m);
      }
      let skidCursor = 0;

      function dropSkidMark(x, y, z, heading) {
        const m = skidMarks[skidCursor];
        skidCursor = (skidCursor + 1) % SKID_POOL_SIZE;
        m.position.set(x, y + 0.04, z);
        m.rotation.set(-Math.PI / 2, heading, 0);
        m.visible = true;
      }

      const particleCount = 72;
      const particleGeo = new THREE.SphereGeometry(0.24, 5, 4);
      const particles = [];
      for (let i = 0; i < particleCount; i++) {
        const mat = new THREE.MeshBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0,
          depthWrite: false,
        });
        const m = new THREE.Mesh(particleGeo, mat);
        m.visible = false;
        scene.add(m);
        particles.push({ mesh: m, mat, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 1, s0: 1, s1: 2 });
      }
      let particleCursor = 0;
      let activeParticleCount = 0;

      function spawnParticle(x, y, z, vx, vy, vz, colorHex, maxLife, s0, s1) {
        if (activeParticleCount >= qualityConfig.particleMaxActive) return;
        const p = particles[particleCursor];
        particleCursor = (particleCursor + 1) % particleCount;
        if (p.life <= 0) activeParticleCount++;
        p.mesh.position.set(x, y, z);
        p.vx = vx;
        p.vy = vy;
        p.vz = vz;
        p.life = maxLife;
        p.maxLife = maxLife;
        p.s0 = s0;
        p.s1 = s1;
        p.mat.color.setHex(colorHex);
        p.mat.opacity = 0.78;
        p.mesh.scale.setScalar(s0);
        p.mesh.visible = true;
      }

      // Expanded 96-Round Pool (Player Weapons, Police/Army Rounds, Shells, Rockets, Fighter Homing Missiles)
      const BULLET_COUNT = 96;
      const bulletGeo = new THREE.SphereGeometry(0.16, 8, 8);
      const bulletMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
      const enemyBulletMat = new THREE.MeshBasicMaterial({ color: 0xf87171 });
      const sniperMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
      const shellMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });
      const rocketProjMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
      const missileProjMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
      const bullets = [];
      for (let i = 0; i < BULLET_COUNT; i++) {
        const m = new THREE.Mesh(bulletGeo, bulletMat);
        m.visible = false;
        scene.add(m);
        bullets.push({
          mesh: m,
          vx: 0,
          vy: 0,
          vz: 0,
          life: 0,
          isShell: false,
          isRocket: false,
          isHoming: false,
          isSniper: false,
          isShotgun: false,
          isEnemySpear: false,
          isEnemyBullet: false,
          enemyDmg: 0,
          targetRef: null,
        });
      }
      let bulletCursor = 0;

      const shockwavePool = [];
      const shockGeo = new THREE.RingGeometry(0.6, 1.4, 24);
      shockGeo.rotateX(-Math.PI / 2);
      for (let i = 0; i < 8; i++) {
        const mat = new THREE.MeshBasicMaterial({
          color: 0xfb923c,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const m = new THREE.Mesh(shockGeo, mat);
        m.visible = false;
        scene.add(m);
        shockwavePool.push({ mesh: m, mat, life: 0, maxLife: 0.45 });
      }
      let shockCursor = 0;

      // =========================================================================
      // 10. Procedural Web Audio: Engine, Drift, Siren, Weapons, Train Horn & Radio
      // =========================================================================
      let audioCtx = null;
      let engineOsc = null;
      let engineGain = null;
      let driftGain = null;
      let sirenOsc = null;
      let sirenGain = null;
      let sfxEnabled = true;

      const RADIO_STATIONS = [
        { name: 'Radio: Off', bpm: 0, notes: [] },
        { name: 'Synthwave FM', bpm: 118, notes: [146.83, 174.61, 220.0, 196.0, 146.83, 220.0, 261.63, 196.0] },
        { name: 'Night Bass', bpm: 126, notes: [110.0, 110.0, 130.81, 146.83, 110.0, 98.0, 130.81, 164.81] },
        { name: 'Sunset Chill', bpm: 96, notes: [196.0, 246.94, 293.66, 220.0, 196.0, 261.63, 293.66, 329.63] },
      ];
      let radioIdx = 0;
      let radioStep = 0;
      let nextRadioBeat = 0;

      function initAudio() {
        if (audioCtx || !sfxEnabled) return;
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return;
        audioCtx = new Ctx();

        engineOsc = audioCtx.createOscillator();
        engineOsc.type = 'sawtooth';
        engineOsc.frequency.value = 56;
        const eFilter = audioCtx.createBiquadFilter();
        eFilter.type = 'lowpass';
        eFilter.frequency.value = 260;
        engineGain = audioCtx.createGain();
        engineGain.gain.value = 0;
        engineOsc.connect(eFilter);
        eFilter.connect(engineGain);
        engineGain.connect(audioCtx.destination);
        engineOsc.start();

        const bufSize = audioCtx.sampleRate;
        const noiseBuf = audioCtx.createBuffer(1, bufSize, audioCtx.sampleRate);
        const data = noiseBuf.getChannelData(0);
        for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;
        const noiseSrc = audioCtx.createBufferSource();
        noiseSrc.buffer = noiseBuf;
        noiseSrc.loop = true;
        const bandpass = audioCtx.createBiquadFilter();
        bandpass.type = 'bandpass';
        bandpass.frequency.value = 1150;
        bandpass.Q.value = 4.5;
        driftGain = audioCtx.createGain();
        driftGain.gain.value = 0;
        noiseSrc.connect(bandpass);
        bandpass.connect(driftGain);
        driftGain.connect(audioCtx.destination);
        noiseSrc.start();

        sirenOsc = audioCtx.createOscillator();
        sirenOsc.type = 'triangle';
        sirenOsc.frequency.value = 660;
        sirenGain = audioCtx.createGain();
        sirenGain.gain.value = 0;
        sirenOsc.connect(sirenGain);
        sirenGain.connect(audioCtx.destination);
        sirenOsc.start();
      }

      function playCoinSound() {
        if (!sfxEnabled || !audioCtx) return;
        const now = audioCtx.currentTime;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(880, now);
        osc.frequency.exponentialRampToValueAtTime(1320, now + 0.09);
        gain.gain.setValueAtTime(0.15, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now);
        osc.stop(now + 0.26);
      }

      function playPunchSound() {
        if (!sfxEnabled || !audioCtx) return;
        const now = audioCtx.currentTime;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(190, now);
        osc.frequency.exponentialRampToValueAtTime(52, now + 0.09);
        gain.gain.setValueAtTime(0.14, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now);
        osc.stop(now + 0.11);
      }

      function playGunshotSound() {
        if (!sfxEnabled || !audioCtx) return;
        const now = audioCtx.currentTime;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(340, now);
        osc.frequency.exponentialRampToValueAtTime(55, now + 0.11);
        gain.gain.setValueAtTime(0.14, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now);
        osc.stop(now + 0.13);
      }

      function playRifleSound() {
        if (!sfxEnabled || !audioCtx) return;
        const now = audioCtx.currentTime;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(460, now);
        osc.frequency.exponentialRampToValueAtTime(85, now + 0.07);
        gain.gain.setValueAtTime(0.11, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now);
        osc.stop(now + 0.085);
      }

      function playSniperSound() {
        if (!sfxEnabled || !audioCtx) return;
        const now = audioCtx.currentTime;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(920, now);
        osc.frequency.exponentialRampToValueAtTime(42, now + 0.24);
        gain.gain.setValueAtTime(0.24, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now);
        osc.stop(now + 0.27);
      }

      function playShotgunSound() {
        if (!sfxEnabled || !audioCtx) return;
        const now = audioCtx.currentTime;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(240, now);
        osc.frequency.exponentialRampToValueAtTime(34, now + 0.22);
        gain.gain.setValueAtTime(0.3, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now);
        osc.stop(now + 0.26);
      }

      function playMinigunSound() {
        if (!sfxEnabled || !audioCtx) return;
        const now = audioCtx.currentTime;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(560, now);
        osc.frequency.exponentialRampToValueAtTime(110, now + 0.045);
        gain.gain.setValueAtTime(0.09, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now);
        osc.stop(now + 0.055);
      }

      function playTrainHornSound() {
        if (!sfxEnabled || !audioCtx) return;
        const now = audioCtx.currentTime;
        [277.18, 349.23, 415.3].forEach((freq) => {
          const osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(freq, now);
          gain.gain.setValueAtTime(0.07, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.62);
          osc.connect(gain);
          gain.connect(audioCtx.destination);
          osc.start(now);
          osc.stop(now + 0.65);
        });
      }

      function playRocketLaunchSound() {
        if (!sfxEnabled || !audioCtx) return;
        const now = audioCtx.currentTime;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(220, now);
        osc.frequency.exponentialRampToValueAtTime(58, now + 0.34);
        gain.gain.setValueAtTime(0.2, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now);
        osc.stop(now + 0.38);
      }

      function playCannonFireSound() {
        if (!sfxEnabled || !audioCtx) return;
        const now = audioCtx.currentTime;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(160, now);
        osc.frequency.exponentialRampToValueAtTime(34, now + 0.28);
        gain.gain.setValueAtTime(0.24, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now);
        osc.stop(now + 0.32);
      }

      function playExplosionSound() {
        if (!sfxEnabled || !audioCtx) return;
        const now = audioCtx.currentTime;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(95, now);
        osc.frequency.exponentialRampToValueAtTime(22, now + 0.45);
        gain.gain.setValueAtTime(0.32, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now);
        osc.stop(now + 0.5);
      }

      function playBumpSound(strength) {
        if (!sfxEnabled || !audioCtx || strength < 3) return;
        const now = audioCtx.currentTime;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(110, now);
        osc.frequency.exponentialRampToValueAtTime(38, now + 0.14);
        gain.gain.setValueAtTime(Math.min(0.22, strength * 0.015), now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now);
        osc.stop(now + 0.17);
      }

      function playDinoRoarSound() {
        if (!sfxEnabled || !audioCtx) return;
        const now = audioCtx.currentTime;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(92, now);
        osc.frequency.exponentialRampToValueAtTime(42, now + 0.42);
        gain.gain.setValueAtTime(0.16, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now);
        osc.stop(now + 0.46);
      }

      function updateRadioAudio(nowMs) {
        if (!sfxEnabled || !audioCtx || radioIdx === 0 || !activeVehicle) return;
        const station = RADIO_STATIONS[radioIdx];
        const intervalMs = (60 / station.bpm / 2) * 1000;
        if (nowMs >= nextRadioBeat) {
          nextRadioBeat = nowMs + intervalMs;
          const freq = station.notes[radioStep % station.notes.length];
          const t = audioCtx.currentTime;

          const osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          osc.type = radioIdx === 3 ? 'sine' : 'sawtooth';
          osc.frequency.setValueAtTime(freq, t);
          const filter = audioCtx.createBiquadFilter();
          filter.type = 'lowpass';
          filter.frequency.value = radioIdx === 3 ? 650 : 1200;
          gain.gain.setValueAtTime(0.055, t);
          gain.gain.exponentialRampToValueAtTime(0.001, t + intervalMs / 1000);
          osc.connect(filter);
          filter.connect(gain);
          gain.connect(audioCtx.destination);
          osc.start(t);
          osc.stop(t + intervalMs / 1000);

          if (radioStep % 2 === 0) {
            const kick = audioCtx.createOscillator();
            const kGain = audioCtx.createGain();
            kick.type = 'sine';
            kick.frequency.setValueAtTime(125, t);
            kick.frequency.exponentialRampToValueAtTime(42, t + 0.09);
            kGain.gain.setValueAtTime(0.09, t);
            kGain.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
            kick.connect(kGain);
            kGain.connect(audioCtx.destination);
            kick.start(t);
            kick.stop(t + 0.11);
          } else {
            const hat = audioCtx.createOscillator();
            const hGain = audioCtx.createGain();
            hat.type = 'square';
            hat.frequency.setValueAtTime(4200, t);
            hGain.gain.setValueAtTime(0.015, t);
            hGain.gain.exponentialRampToValueAtTime(0.001, t + 0.03);
            hat.connect(hGain);
            hGain.connect(audioCtx.destination);
            hat.start(t);
            hat.stop(t + 0.035);
          }
          radioStep++;
        }
      }

      // =========================================================================
      // 11. Input, Mode Switching ('F'), Spawner ('V'), Radio, Camera & Combat
      // =========================================================================
      const keys = Object.create(null);
      const touchState = {
        gas: false,
        brake: false,
        left: false,
        right: false,
        drift: false,
        climb: false,
        descend: false,
        joyX: 0,
        joyY: 0,
      };

      let activeVehicle = starterCar;
      let spawnerOpen = false;
      let weaponWheelOpen = false;
      let isPointerDown = false;
      let activeWeapon = 'pistol'; // 'pistol' | 'rifle' | 'shotgun' | 'sniper' | 'rocket'
      let wheelHoveredWeapon = 'pistol';

      const WEAPON_WHEEL_ORDER = ['pistol', 'rifle', 'shotgun', 'sniper', 'rocket'];
      const WEAPON_META = {
        pistol: {
          label: 'Pistol',
          tag: 'PISTOL',
          sub: '[1] Semi-Auto',
          dmg: 42,
          rate: 65,
          range: 55,
          icon: '<path d="M-12,-4 L8,-4 L8,1 L-3,1 L-6,9 L-11,9 L-8,1 L-12,1 Z" fill="currentColor"/>',
        },
        rifle: {
          label: 'Assault Rifle',
          tag: 'RIFLE',
          sub: '[2] Full-Auto',
          dmg: 54,
          rate: 88,
          range: 74,
          icon: '<path d="M-16,-3 L15,-3 L15,1 L4,1 L2,8 L-2,8 L0,1 L-8,1 L-12,7 L-16,7 Z" fill="currentColor"/>',
        },
        shotgun: {
          label: 'Shotgun',
          tag: 'SHOTGUN',
          sub: '[3] 6-Pellet Blast',
          dmg: 86,
          rate: 34,
          range: 36,
          icon: '<path d="M-16,-3 L16,-3 L16,0 L3,0 L3,3 L-6,3 L-11,9 L-16,9 L-11,2 L-16,2 Z" fill="currentColor"/>',
        },
        sniper: {
          label: 'Sniper Rifle',
          tag: 'SNIPER',
          sub: '[4] Piercing Bolt',
          dmg: 96,
          rate: 24,
          range: 98,
          icon: '<path d="M-17,-2 L17,-2 L17,0 L2,0 L2,3 L-7,3 L-12,8 L-17,8 L-12,2 L-17,2 Z M-4,-6 L4,-6 L4,-3 L-4,-3 Z" fill="currentColor"/>',
        },
        rocket: {
          label: 'RPG Launcher',
          tag: 'RPG',
          sub: '[5] Explosive Blast',
          dmg: 100,
          rate: 18,
          range: 85,
          icon: '<path d="M-15,-4 L11,-4 L16,0 L11,4 L-15,4 L-12,0 Z M-3,4 L-5,10 L-9,10 L-7,4 Z" fill="currentColor"/>',
        },
      };
      const CAMERA_MODES = { CHASE: 'chase', TOP: 'top' };
      let cameraMode = CAMERA_MODES.CHASE;

      const cameraLabelEl = document.getElementById('cameraLabel');
      const coinScoreEl = document.getElementById('coinScore');
      const wantedStarsEl = document.getElementById('wantedStars');
      const wantedLabelEl = document.getElementById('wantedLabel');
      const policeToggleBtn = document.getElementById('policeToggleBtn');
      const policeToggleLabel = document.getElementById('policeToggleLabel');
      const clearWantedBtn = document.getElementById('clearWantedBtn');
      const speedValueEl = document.getElementById('speedValue');
      const speedBarEl = document.getElementById('speedBar');
      const gearReadoutEl = document.getElementById('gearReadout');
      const statusReadoutEl = document.getElementById('statusReadout');
      const modeBtnLabelEl = document.getElementById('modeBtnLabel');
      const radioBtnEl = document.getElementById('radioBtn');
      const radioLabelEl = document.getElementById('radioLabel');
      const weaponBarEl = document.getElementById('weaponBar');
      const contextPromptEl = document.getElementById('contextPrompt');
      const controlsLegendEl = document.getElementById('controlsLegend');
      const spawnerOverlayEl = document.getElementById('spawnerOverlay');
      const victoryBannerEl = document.getElementById('victoryBanner');
      const victoryTitleEl = document.getElementById('victoryTitle');
      const victoryTimeEl = document.getElementById('victoryTime');
      const lockonHudEl = document.getElementById('lockonHud');
      const crosshairHudEl = document.getElementById('crosshairHud');
      const vehHpWrapEl = document.getElementById('vehHpWrap');
      const vehHpTagEl = document.getElementById('vehHpTag');
      const vehHpTextEl = document.getElementById('vehHpText');
      const vehHpFillEl = document.getElementById('vehHpFill');
      const wreckToastEl = document.getElementById('wreckToast');
      const weaponWheelOverlayEl = document.getElementById('weaponWheelOverlay');
      const weaponWheelContainerEl = document.getElementById('weaponWheelContainer');
      const weaponWheelSvgEl = document.getElementById('weaponWheelSvg');
      const wheelHubTitleEl = document.getElementById('wheelHubTitle');
      const wheelHubSubEl = document.getElementById('wheelHubSub');
      const wheelDmgBarEl = document.getElementById('wheelDmgBar');
      const wheelRateBarEl = document.getElementById('wheelRateBar');
      const wheelRangeBarEl = document.getElementById('wheelRangeBar');
      const weaponsWheelBtnEl = document.getElementById('weaponsWheelBtn');
      const touchControlsEl = document.getElementById('touchControls');
      const touchToggleBtn = document.getElementById('touchToggleBtn');
      const touchToggleLabelEl = document.getElementById('touchToggleLabel');
      const hudMenuToggleBtn = document.getElementById('hudMenuToggleBtn');
      const hudMenuToggleLabelEl = document.getElementById('hudMenuToggleLabel');
      const hudMenuBackdropEl = document.getElementById('hudMenuBackdrop');
      const mobileQuickSpawnBtn = document.getElementById('mobileQuickSpawnBtn');
      const qualityBtn = document.getElementById('qualityBtn');
      const qualityLabelEl = document.getElementById('qualityLabel');
      const touchJoystickEl = document.getElementById('touchJoystick');
      const touchJoyThumbEl = document.getElementById('touchJoyThumb');
      const touchFireBtn = document.getElementById('touchFireBtn');
      const touchFireLabel = document.getElementById('touchFireLabel');
      const touchDriftBtn = document.getElementById('touchDriftBtn');
      const touchDriftLabel = document.getElementById('touchDriftLabel');
      const touchDriftSub = document.getElementById('touchDriftSub');
      const touchEnterBtn = document.getElementById('touchEnterBtn');
      const touchEnterLabel = document.getElementById('touchEnterLabel');
      const touchClimbBtn = document.getElementById('touchClimbBtn');
      const touchDescendBtn = document.getElementById('touchDescendBtn');
      const soundBtn = document.getElementById('soundBtn');
      const billboardPhotoBtn = document.getElementById('billboardPhotoBtn');
      const billboardPhotoLabel = document.getElementById('billboardPhotoLabel');
      const billboardFileInput = document.getElementById('billboardFileInput');
      const facePhotoBtn = document.getElementById('facePhotoBtn');
      const facePhotoLabel = document.getElementById('facePhotoLabel');
      const faceFileInput = document.getElementById('faceFileInput');
      const minimapCtx = document.getElementById('minimapCanvas').getContext('2d');

      if (coinScoreEl) coinScoreEl.textContent = `0 / ${coins.length}`;

      const isMobileViewport = () =>
        isTouchDevice ||
        window.innerWidth <= 900 ||
        Boolean(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);

      let touchManualOverride = null;
      let showTouchPad = isMobileViewport();
      let hudMenuOpen = false;

      function setHudMenuOpen(nextOpen) {
        hudMenuOpen = Boolean(nextOpen);
        document.body.classList.toggle('hud-menu-open', hudMenuOpen);
        if (hudMenuToggleBtn) {
          hudMenuToggleBtn.classList.toggle('active', hudMenuOpen);
          hudMenuToggleBtn.setAttribute('aria-expanded', hudMenuOpen ? 'true' : 'false');
        }
        if (hudMenuToggleLabelEl) {
          hudMenuToggleLabelEl.textContent = hudMenuOpen ? 'Close' : 'Menu';
        }
        if (hudMenuOpen && document.pointerLockElement && document.exitPointerLock) {
          try {
            document.exitPointerLock();
          } catch {
            // Ignore unlock errors
          }
        }
      }

      function syncRendererSize() {
        const size = getViewportSize();
        camera.aspect = size.w / size.h;
        camera.updateProjectionMatrix();
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1));
        renderer.setSize(size.w, size.h);
        if (hudMenuOpen && size.w > 1080) {
          setHudMenuOpen(false);
        }
        if (touchManualOverride === null) {
          const nextTouch = isMobileViewport();
          if (nextTouch !== showTouchPad) {
            showTouchPad = nextTouch;
            updateControlsUI();
          }
        }
      }

      function applyGraphicsQuality(mode) {
        graphicsQuality = mode === 'high' ? 'high' : 'low';
        const isLow = graphicsQuality === 'low';

        qualityConfig = isLow
          ? {
              fogDensityGround: 0.0048,
              camFarGround: 220,
              hemiGround: 0.96,
              activeTrafficCap: 4,
              trafficRangeSq: 105 * 105,
              buildingCullDist: 135,
              treeCullDist: 115,
              particleMaxActive: 24,
              explosionParticles: 6,
              maxSpawnedVehicles: 3,
              allowPolicePointLight: false,
            }
          : {
              fogDensityGround: 0.0018,
              camFarGround: 520,
              hemiGround: 0.72,
              activeTrafficCap: 10,
              trafficRangeSq: 220 * 220,
              buildingCullDist: 280,
              treeCullDist: 250,
              particleMaxActive: 50,
              explosionParticles: 14,
              maxSpawnedVehicles: 6,
              allowPolicePointLight: true,
            };

        syncRendererSize();
        setReflectionsEnabled(!isLow);

        const shadowsActive = !isLow && !isSoftwareGl;
        renderer.shadowMap.enabled = shadowsActive;
        renderer.shadowMap.autoUpdate = shadowsActive;
        sunLight.castShadow = shadowsActive;

        if (sunLight.shadow.map) {
          sunLight.shadow.map.dispose();
          sunLight.shadow.map = null;
        }
        if (shadowsActive) {
          sunLight.shadow.mapSize.set(1024, 1024);
          sunLight.shadow.camera.left = -58;
          sunLight.shadow.camera.right = 58;
          sunLight.shadow.camera.top = 58;
          sunLight.shadow.camera.bottom = -58;
          sunLight.shadow.camera.far = 210;
          sunLight.shadow.camera.updateProjectionMatrix();
          renderer.shadowMap.type = THREE.PCFSoftShadowMap;
          renderer.shadowMap.needsUpdate = true;
        }

        if (isLow) {
          const removable = vehicles.filter((v) => v.isSpawned && v !== activeVehicle);
          while (removable.length > qualityConfig.maxSpawnedVehicles) {
            const oldV = removable.shift();
            const idx = vehicles.indexOf(oldV);
            if (idx !== -1) vehicles.splice(idx, 1);
            disposeVehicleVisual(oldV);
          }
          for (let i = 0; i < policeCars.length; i++) {
            if (policeCars[i].sirenLight) policeCars[i].sirenLight.intensity = 0;
          }
        }

        const pRef = activeVehicle || SPAWN;
        updateDistanceCulling(pRef.x, pRef.y, pRef.z, true);

        qualityLabelEl.textContent = isLow ? 'Graphics: Low' : 'Graphics: High';
        qualityBtn.classList.toggle('active', !isLow);
      }
      applyGraphicsQuality('low');

      // Build 5-Sector GTA-Style SVG Weapon Wheel
      const wheelSectorEls = {};
      function buildWeaponWheelSVG() {
        if (!weaponWheelSvgEl) return;
        const svgNS = 'http://www.w3.org/2000/svg';
        weaponWheelSvgEl.innerHTML = '';
        const n = WEAPON_WHEEL_ORDER.length;
        const step = (Math.PI * 2) / n;
        const gap = 0.04;
        const rIn = 69;
        const rOut = 158;
        const rMid = (rIn + rOut) * 0.5;

        WEAPON_WHEEL_ORDER.forEach((key, idx) => {
          const meta = WEAPON_META[key];
          const a0 = -Math.PI / 2 - step * 0.5 + idx * step + gap * 0.5;
          const a1 = a0 + step - gap;
          const aMid = (a0 + a1) * 0.5;

          const x0i = Math.cos(a0) * rIn;
          const y0i = Math.sin(a0) * rIn;
          const x0o = Math.cos(a0) * rOut;
          const y0o = Math.sin(a0) * rOut;
          const x1o = Math.cos(a1) * rOut;
          const y1o = Math.sin(a1) * rOut;
          const x1i = Math.cos(a1) * rIn;
          const y1i = Math.sin(a1) * rIn;

          const d = [
            `M ${x0i.toFixed(1)} ${y0i.toFixed(1)}`,
            `L ${x0o.toFixed(1)} ${y0o.toFixed(1)}`,
            `A ${rOut} ${rOut} 0 0 1 ${x1o.toFixed(1)} ${y1o.toFixed(1)}`,
            `L ${x1i.toFixed(1)} ${y1i.toFixed(1)}`,
            `A ${rIn} ${rIn} 0 0 0 ${x0i.toFixed(1)} ${y0i.toFixed(1)}`,
            'Z',
          ].join(' ');

          const g = document.createElementNS(svgNS, 'g');
          g.setAttribute('class', 'wheel-sector');
          g.dataset.weapon = key;

          const path = document.createElementNS(svgNS, 'path');
          path.setAttribute('class', 'sector-bg');
          path.setAttribute('d', d);
          g.appendChild(path);

          const cx = Math.cos(aMid) * rMid;
          const cy = Math.sin(aMid) * rMid;

          const iconG = document.createElementNS(svgNS, 'g');
          iconG.setAttribute('transform', `translate(${cx.toFixed(1)}, ${(cy - 10).toFixed(1)}) scale(1.25)`);
          iconG.setAttribute('style', 'color:#e2e8f0;pointer-events:none;');
          iconG.innerHTML = meta.icon;
          g.appendChild(iconG);

          const lbl = document.createElementNS(svgNS, 'text');
          lbl.setAttribute('class', 'wheel-sector-label');
          lbl.setAttribute('x', cx.toFixed(1));
          lbl.setAttribute('y', (cy + 14).toFixed(1));
          lbl.textContent = meta.label;
          g.appendChild(lbl);

          const keyHint = document.createElementNS(svgNS, 'text');
          keyHint.setAttribute('class', 'wheel-sector-key');
          keyHint.setAttribute('x', cx.toFixed(1));
          keyHint.setAttribute('y', (cy + 27).toFixed(1));
          keyHint.textContent = `[${idx + 1}]`;
          g.appendChild(keyHint);

          g.addEventListener('pointerenter', () => updateWeaponWheelSelection(key));
          g.addEventListener('click', (ev) => {
            ev.stopPropagation();
            initAudio();
            selectWeapon(key);
            toggleWeaponWheel(false);
          });

          weaponWheelSvgEl.appendChild(g);
          wheelSectorEls[key] = g;
        });
      }
      buildWeaponWheelSVG();

      function updateWeaponWheelSelection(key) {
        if (!WEAPON_META[key]) return;
        wheelHoveredWeapon = key;
        const meta = WEAPON_META[key];
        for (let i = 0; i < WEAPON_WHEEL_ORDER.length; i++) {
          const wk = WEAPON_WHEEL_ORDER[i];
          const el = wheelSectorEls[wk];
          if (!el) continue;
          el.classList.toggle('hovered', wk === key);
          el.classList.toggle('equipped', wk === activeWeapon);
        }
        if (wheelHubTitleEl) wheelHubTitleEl.textContent = meta.label;
        if (wheelHubSubEl) wheelHubSubEl.textContent = meta.sub;
        if (wheelDmgBarEl) wheelDmgBarEl.style.width = `${meta.dmg}%`;
        if (wheelRateBarEl) wheelRateBarEl.style.width = `${meta.rate}%`;
        if (wheelRangeBarEl) wheelRangeBarEl.style.width = `${meta.range}%`;
      }

      function toggleWeaponWheel(forceState) {
        const nextOpen = forceState !== undefined ? forceState : !weaponWheelOpen;
        weaponWheelOpen = nextOpen;
        if (weaponWheelOverlayEl) weaponWheelOverlayEl.classList.toggle('open', weaponWheelOpen);
        if (weaponsWheelBtnEl) weaponsWheelBtnEl.classList.toggle('active', weaponWheelOpen);
        if (weaponWheelOpen) {
          isPointerDown = false;
          camOrbit.rightDragging = false;
          if (document.pointerLockElement && document.exitPointerLock) {
            try {
              document.exitPointerLock();
            } catch {
              // Ignore unlock errors in headless/sandboxed environments
            }
          }
          updateWeaponWheelSelection(activeWeapon);
        }
      }

      if (weaponWheelOverlayEl && weaponWheelContainerEl) {
        weaponWheelOverlayEl.addEventListener('pointermove', (e) => {
          if (!weaponWheelOpen) return;
          const rect = weaponWheelContainerEl.getBoundingClientRect();
          const dx = e.clientX - (rect.left + rect.width * 0.5);
          const dy = e.clientY - (rect.top + rect.height * 0.5);
          if (Math.hypot(dx, dy) < 28) return;
          const n = WEAPON_WHEEL_ORDER.length;
          const step = (Math.PI * 2) / n;
          let ang = Math.atan2(dy, dx) + Math.PI / 2 + step * 0.5;
          ang = ((ang % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
          const idx = Math.floor(ang / step) % n;
          updateWeaponWheelSelection(WEAPON_WHEEL_ORDER[idx]);
        });
        weaponWheelOverlayEl.addEventListener('click', (e) => {
          if (e.target === weaponWheelOverlayEl) {
            selectWeapon(wheelHoveredWeapon);
            toggleWeaponWheel(false);
          }
        });
      }

      function selectWeapon(key) {
        if (!WEAPON_META[key]) return;
        activeWeapon = key;
        fistMeshGroup.visible = false;
        minigunMeshGroup.visible = false;
        pistolMeshGroup.visible = key === 'pistol';
        rifleMeshGroup.visible = key === 'rifle';
        shotgunMeshGroup.visible = key === 'shotgun';
        sniperMeshGroup.visible = key === 'sniper';
        rocketMeshGroup.visible = key === 'rocket';
        muzzleFlash.visible = false;
        if (key === 'rifle') muzzleFlash.position.set(0, -0.44, -0.92);
        else if (key === 'shotgun') muzzleFlash.position.set(0, -0.44, -0.94);
        else if (key === 'sniper') muzzleFlash.position.set(0, -0.44, -1.38);
        else if (key === 'rocket') muzzleFlash.position.set(0.02, -0.34, -1.16);
        else muzzleFlash.position.set(0, -0.46, -0.46);

        weaponBarEl.querySelectorAll('.weapon-slot').forEach((btn) => {
          btn.classList.toggle('active', btn.dataset.weapon === key);
        });
        updateWeaponWheelSelection(key);
        if (!activeVehicle) {
          touchFireLabel.textContent = 'SHOOT';
        }
      }
      selectWeapon('pistol');

      function updateControlsUI() {
        const type = activeVehicle ? activeVehicle.type : 'foot';
        const isFlight = !!(activeVehicle && activeVehicle.spec.isAircraft);
        const isFighter = type === 'fighter';
        const isArmed = type === 'foot' || type === 'tank' || isFighter;

        document.body.classList.toggle('touch-active', showTouchPad);
        touchControlsEl.classList.toggle('visible', showTouchPad);
        touchToggleBtn.classList.toggle('active', showTouchPad);
        if (touchToggleLabelEl) {
          touchToggleLabelEl.textContent = showTouchPad ? 'Touch: On' : 'Touch: Off';
        }
        weaponBarEl.classList.toggle('visible', !activeVehicle);
        if (crosshairHudEl) {
          crosshairHudEl.classList.toggle(
            'visible',
            !activeVehicle || type === 'tank' || isFighter
          );
        }
        touchFireBtn.style.display = isArmed ? 'flex' : 'none';
        touchClimbBtn.style.display = isFlight ? 'flex' : 'none';
        touchDescendBtn.style.display = isFlight ? 'flex' : 'none';

        const showActionBtn = type === 'foot' || isFighter || (!isFlight && type !== 'tank');
        touchDriftBtn.style.display = showActionBtn ? 'flex' : 'none';
        if (type === 'foot') {
          touchDriftLabel.textContent = 'JUMP';
          touchDriftSub.textContent = 'Space';
        } else if (isFighter) {
          touchDriftLabel.textContent = 'MSL';
          touchDriftSub.textContent = 'Missile';
        } else if (type === 'bicycle') {
          touchDriftLabel.textContent = 'HOP';
          touchDriftSub.textContent = 'Jump';
        } else if (type === 'train') {
          touchDriftLabel.textContent = 'HORN';
          touchDriftSub.textContent = 'Blast';
        } else {
          touchDriftLabel.textContent = 'DRIFT';
          touchDriftSub.textContent = 'Space';
        }

        touchFireLabel.textContent = 'SHOOT';
        touchEnterLabel.textContent = activeVehicle ? 'EXIT' : 'ENTER';
        touchEnterBtn.classList.toggle('highlight', !!activeVehicle);

        let legendHtml = '';
        if (type === 'fighter') {
          legendHtml =
            '<span><span class="kbd-hint">W/S</span> Throttle</span><span class="legend-sep">·</span>' +
            '<span><span class="kbd-hint">E/Q</span> Pitch</span><span class="legend-sep">·</span>' +
            '<span><span class="kbd-hint">RMB/Mouse</span> 360° Cam</span><span class="legend-sep">·</span>' +
            '<span><span class="kbd-hint">Click/Space</span> Guns/Missile</span><span class="legend-sep">·</span>' +
            '<span><span class="kbd-hint">F</span> Exit</span>';
        } else if (type === 'rocket') {
          legendHtml =
            '<span><span class="kbd-hint">E</span> Blast Up to Space</span><span class="legend-sep">·</span>' +
            '<span><span class="kbd-hint">Q</span> Descend</span><span class="legend-sep">·</span>' +
            '<span><span class="kbd-hint">RMB/Mouse</span> 360° Cam</span><span class="legend-sep">·</span>' +
            '<span><span class="kbd-hint">WASD</span> Steer</span><span class="legend-sep">·</span>' +
            '<span><span class="kbd-hint">F</span> Exit</span>';
        } else if (type === 'train') {
          legendHtml =
            '<span><span class="kbd-hint">W/S</span> Rail Speed</span><span class="legend-sep">·</span>' +
            '<span><span class="kbd-hint">Space</span> Air Horn</span><span class="legend-sep">·</span>' +
            '<span><span class="kbd-hint">RMB/Mouse</span> 360° Cam</span><span class="legend-sep">·</span>' +
            '<span><span class="kbd-hint">F</span> Exit</span>';
        } else if (type === 'airplane' || type === 'airliner') {
          legendHtml =
            '<span><span class="kbd-hint">W/S</span> Throttle</span><span class="legend-sep">·</span>' +
            '<span><span class="kbd-hint">E/Q</span> Pitch</span><span class="legend-sep">·</span>' +
            '<span><span class="kbd-hint">A/D</span> Turn</span><span class="legend-sep">·</span>' +
            '<span><span class="kbd-hint">RMB/Mouse</span> 360° Cam</span><span class="legend-sep">·</span>' +
            '<span><span class="kbd-hint">F</span> Exit</span>';
        } else if (type === 'helicopter') {
          legendHtml =
            '<span><span class="kbd-hint">E/Q</span> Fly Up/Down</span><span class="legend-sep">·</span>' +
            '<span><span class="kbd-hint">WASD</span> Fly</span><span class="legend-sep">·</span>' +
            '<span><span class="kbd-hint">RMB/Mouse</span> 360° Cam</span><span class="legend-sep">·</span>' +
            '<span><span class="kbd-hint">F</span> Exit</span>';
        } else if (type === 'tank') {
          legendHtml =
            '<span><span class="kbd-hint">WASD</span> Drive</span><span class="legend-sep">·</span>' +
            '<span><span class="kbd-hint">RMB/Mouse</span> Turret &amp; 360° Cam</span><span class="legend-sep">·</span>' +
            '<span><span class="kbd-hint">Click/Space</span> Fire Cannon</span><span class="legend-sep">·</span>' +
            '<span><span class="kbd-hint">F</span> Exit</span>';
        } else if (type === 'bicycle') {
          legendHtml =
            '<span><span class="kbd-hint">WASD</span> Pedal</span><span class="legend-sep">·</span>' +
            '<span><span class="kbd-hint">Space</span> Bunny-Hop</span><span class="legend-sep">·</span>' +
            '<span><span class="kbd-hint">RMB/Mouse</span> 360° Cam</span><span class="legend-sep">·</span>' +
            '<span><span class="kbd-hint">F</span> Exit</span>';
        } else if (type === 'foot') {
          legendHtml =
            '<span><span class="kbd-hint">WASD</span> Move</span><span class="legend-sep">·</span>' +
            '<span><span class="kbd-hint">Mouse/RMB</span> 360° Look</span><span class="legend-sep">·</span>' +
            '<span><span class="kbd-hint">1–5 / Tab</span> Weapons</span><span class="legend-sep">·</span>' +
            '<span><span class="kbd-hint">Click</span> Shoot</span><span class="legend-sep">·</span>' +
            '<span><span class="kbd-hint">F</span> Enter</span>';
        } else {
          legendHtml =
            '<span><span class="kbd-hint">WASD</span> Drive</span><span class="legend-sep">·</span>' +
            '<span><span class="kbd-hint">Space</span> Drift</span><span class="legend-sep">·</span>' +
            '<span><span class="kbd-hint">RMB/Mouse</span> 360° Cam</span><span class="legend-sep">·</span>' +
            '<span><span class="kbd-hint">F</span> Exit</span><span class="legend-sep">·</span>' +
            '<span><span class="kbd-hint">R</span> Repair</span>';
        }
        controlsLegendEl.innerHTML = legendHtml;
        modeBtnLabelEl.textContent = activeVehicle ? 'On Foot' : 'Enter';
      }

      // 360-Degree Free-Look Mouse Orbit State (Pointer Lock + Right-Click Drag + Scroll Zoom)
      const camOrbit = {
        yaw: 0,
        vehOffsetYaw: 0,
        pitch: 0.28,
        zoom: 1.0,
        rightDragging: false,
        lastX: 0,
        lastY: 0,
        lastUserLookTime: -10000,
        touchId: null,
        touchLastX: 0,
        touchLastY: 0,
      };
      let camShake = 0;

      const aimRaycaster = new THREE.Raycaster();
      const centerNDC = new THREE.Vector2(0, 0);
      const _aimTargetPoint = new THREE.Vector3();

      function wrapAngle(a) {
        let r = a;
        while (r > Math.PI) r -= Math.PI * 2;
        while (r < -Math.PI) r += Math.PI * 2;
        return r;
      }

      function dampAngle(current, target, lambda, dt) {
        const diff = wrapAngle(target - current);
        return current + diff * (1 - Math.exp(-lambda * dt));
      }

      renderer.domElement.addEventListener('contextmenu', (e) => {
        e.preventDefault();
      });

      document.addEventListener('pointermove', (e) => {
        if (spawnerOpen || weaponWheelOpen) return;
        const locked = document.pointerLockElement === renderer.domElement;
        if (locked || camOrbit.rightDragging) {
          const dx = locked ? e.movementX || 0 : e.clientX - camOrbit.lastX;
          const dy = locked ? e.movementY || 0 : e.clientY - camOrbit.lastY;
          camOrbit.lastX = e.clientX;
          camOrbit.lastY = e.clientY;
          const sens = 0.0034;
          if (activeVehicle) {
            camOrbit.vehOffsetYaw = wrapAngle(camOrbit.vehOffsetYaw - dx * sens);
          } else {
            camOrbit.yaw = wrapAngle(camOrbit.yaw - dx * sens);
            footState.camYaw = camOrbit.yaw;
          }
          camOrbit.pitch = THREE.MathUtils.clamp(camOrbit.pitch + dy * sens * 0.85, -0.35, 1.15);
          camOrbit.lastUserLookTime = performance.now();
        } else if (camOrbit.touchId === e.pointerId) {
          const dx = e.clientX - camOrbit.touchLastX;
          const dy = e.clientY - camOrbit.touchLastY;
          camOrbit.touchLastX = e.clientX;
          camOrbit.touchLastY = e.clientY;
          const sens = 0.0052;
          if (activeVehicle) {
            camOrbit.vehOffsetYaw = wrapAngle(camOrbit.vehOffsetYaw - dx * sens);
          } else {
            camOrbit.yaw = wrapAngle(camOrbit.yaw - dx * sens);
            footState.camYaw = camOrbit.yaw;
          }
          camOrbit.pitch = THREE.MathUtils.clamp(camOrbit.pitch + dy * sens * 0.85, -0.35, 1.15);
          camOrbit.lastUserLookTime = performance.now();
        }
      });

      renderer.domElement.addEventListener('pointerdown', (e) => {
        if (spawnerOpen || weaponWheelOpen) return;
        initAudio();
        if (e.pointerType === 'touch') {
          camOrbit.touchId = e.pointerId;
          camOrbit.touchLastX = e.clientX;
          camOrbit.touchLastY = e.clientY;
          return;
        }
        if (e.button === 2) {
          camOrbit.rightDragging = true;
          camOrbit.lastX = e.clientX;
          camOrbit.lastY = e.clientY;
          camOrbit.lastUserLookTime = performance.now();
          return;
        }
        if (e.button !== 0) return;
        if (document.pointerLockElement !== renderer.domElement) {
          try {
            const p = renderer.domElement.requestPointerLock?.();
            if (p && typeof p.catch === 'function') p.catch(() => {});
          } catch {
            // Pointer lock optional; right-click drag always remains available
          }
        }
        isPointerDown = true;
        if (!activeVehicle) {
          fireWeapon();
        } else if (activeVehicle.type === 'tank' && !activeVehicle.destroyed) {
          fireTankCannon();
        } else if (activeVehicle.type === 'fighter' && !activeVehicle.destroyed) {
          fireFighterGuns();
        }
      });

      window.addEventListener('pointerup', (e) => {
        if (e.button === 2) camOrbit.rightDragging = false;
        if (e.button === 0) isPointerDown = false;
        if (camOrbit.touchId === e.pointerId) camOrbit.touchId = null;
      });

      renderer.domElement.addEventListener(
        'wheel',
        (e) => {
          e.preventDefault();
          camOrbit.zoom = THREE.MathUtils.clamp(camOrbit.zoom + e.deltaY * 0.0008, 0.65, 1.85);
        },
        { passive: false }
      );

      function toggleCamera() {
        cameraMode = cameraMode === CAMERA_MODES.CHASE ? CAMERA_MODES.TOP : CAMERA_MODES.CHASE;
        cameraLabelEl.textContent =
          cameraMode === CAMERA_MODES.CHASE ? '360° Free-Look' : 'Top-Down Camera';
      }
      cameraLabelEl.textContent = '360° Free-Look';

      function cycleRadio() {
        initAudio();
        radioIdx = (radioIdx + 1) % RADIO_STATIONS.length;
        radioLabelEl.textContent = RADIO_STATIONS[radioIdx].name;
        radioBtnEl.classList.toggle('radio-on', radioIdx > 0);
        nextRadioBeat = performance.now();
      }

      function toggleSpawner(forceState) {
        spawnerOpen = forceState !== undefined ? forceState : !spawnerOpen;
        spawnerOverlayEl.classList.toggle('open', spawnerOpen);
        if (spawnerOpen) {
          isPointerDown = false;
          camOrbit.rightDragging = false;
          if (document.pointerLockElement && document.exitPointerLock) {
            try {
              document.exitPointerLock();
            } catch {
              // Ignore unlock errors
            }
          }
        }
      }

      const aimReticle = new THREE.Mesh(
        new THREE.RingGeometry(0.35, 0.55, 22),
        new THREE.MeshBasicMaterial({
          color: 0xfef08a,
          transparent: true,
          opacity: 0.78,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      aimReticle.rotation.x = -Math.PI / 2;
      aimReticle.visible = false;
      scene.add(aimReticle);

      function findNearestVehicle(px, pz, py = 0) {
        let best = null;
        let bestDist = Infinity;
        for (let i = 0; i < vehicles.length; i++) {
          const v = vehicles[i];
          if (v.destroyed) continue;
          if (Math.abs(py - v.y) > 6.5) continue;
          const reach = v.spec.radius + 4.4;
          const d = Math.hypot(px - v.x, pz - v.z);
          if (d <= reach && d < bestDist) {
            best = v;
            bestDist = d;
          }
        }
        return best;
      }

      let wreckToastTimer = 0;
      function showWreckToast(msg) {
        if (!wreckToastEl) return;
        wreckToastEl.textContent = msg;
        wreckToastEl.classList.add('show');
        wreckToastTimer = 2.8;
      }

      function updateVehicleHealthHUD() {
        if (!vehHpWrapEl) return;
        if (!activeVehicle) {
          if (footHp >= 100 && wantedLevel === 0) {
            vehHpWrapEl.classList.add('hidden');
            return;
          }
          vehHpWrapEl.classList.remove('hidden');
          const pct = THREE.MathUtils.clamp(Math.round(footHp), 0, 100);
          vehHpFillEl.style.width = `${pct}%`;
          vehHpFillEl.style.backgroundColor =
            pct >= 60 ? '#22c55e' : pct >= 30 ? '#f59e0b' : '#ef4444';
          vehHpTagEl.style.color = pct >= 60 ? '#4ade80' : pct >= 30 ? '#fbbf24' : '#f87171';
          vehHpTagEl.textContent = `HEALTH ${pct}%`;
          vehHpTextEl.textContent = `${Math.max(0, Math.ceil(footHp))} / 100`;
          return;
        }
        vehHpWrapEl.classList.remove('hidden');
        const v = activeVehicle;
        const pct = THREE.MathUtils.clamp(Math.round((v.hp / v.maxHp) * 100), 0, 100);
        vehHpFillEl.style.width = `${pct}%`;
        vehHpFillEl.style.backgroundColor =
          pct >= 60 ? '#22c55e' : pct >= 30 ? '#f59e0b' : '#ef4444';
        vehHpTagEl.style.color = pct >= 60 ? '#4ade80' : pct >= 30 ? '#fbbf24' : '#f87171';
        vehHpTagEl.textContent = v.destroyed ? 'WRECKED' : `HULL ${pct}%`;
        vehHpTextEl.textContent = `${Math.max(0, Math.ceil(v.hp))} / ${v.maxHp}`;
      }

      function damagePlayerFoot(amount) {
        if (activeVehicle || amount <= 0) return;
        footHp = Math.max(0, footHp - amount);
        camShake = Math.max(camShake, 0.35);
        if (footHp <= 0) {
          const wasWanted = wantedLevel > 0;
          footHp = 100;
          footState.x = SPAWN.x - 2;
          footState.y = 0.05;
          footState.z = SPAWN.z;
          footState.vy = 0;
          footState.speed = 0;
          playerGroup.position.set(footState.x, footState.y, footState.z);
          clearWantedLevel(wasWanted ? 'BUSTED! Respawned at Plaza' : 'KNOCKED OUT! Respawned at Plaza');
        }
        updateVehicleHealthHUD();
      }

      function ejectPlayerFromVehicle(v, toastMsg) {
        const rx = Math.cos(v.heading);
        const rz = -Math.sin(v.heading);
        const sideOffset = v.spec.radius + 1.85;
        footState.x = v.x - rx * sideOffset;
        footState.z = v.z - rz * sideOffset;
        const groundCheck = sampleGroundBridgeRamp(footState.x, footState.z, v.y);
        footState.y = Math.max(groundCheck.surfaceY, v.y < 1.5 ? groundCheck.surfaceY : v.y);
        footState.vy = v.y > 4 ? 2.5 : 0;
        footState.heading = v.heading;
        camOrbit.yaw = wrapAngle(v.heading + camOrbit.vehOffsetYaw);
        footState.camYaw = camOrbit.yaw;
        resolvePointCollisions(footState, 0.55);

        activeVehicle = null;
        isPointerDown = false;
        lockonHudEl.classList.remove('active');
        playerGroup.visible = true;
        playerGroup.position.set(footState.x, footState.y, footState.z);
        playerGroup.rotation.y = footState.heading;
        updateControlsUI();
        updateVehicleHealthHUD();
        if (toastMsg) showWreckToast(toastMsg);
      }

      function resetVehicleEntity(v) {
        if (!v) return;
        v.x = v.home.x;
        v.y = v.home.y;
        v.z = v.home.z;
        v.vx = 0;
        v.vy = 0;
        v.vz = 0;
        v.airSpeed = 0;
        v.throttle = 0;
        v.heading = v.home.heading;
        v.pitch = 0;
        v.roll = 0;
        v.grounded = true;
        v.drifting = false;
        v.hp = v.maxHp;
        v.destroyed = false;
        v.wreckTimer = 0;
        v.smokeTick = 0;
        v.burnTick = 0;
        if (v.wreckFireGroup) v.wreckFireGroup.visible = false;
        if (v.type === 'train') {
          v.trackS = v.home.trackS || 160;
          v.trainSpeed = v.defaultTrainSpeed !== undefined ? v.defaultTrainSpeed : 17;
        }
        v.root.visible = true;
        v.root.position.set(v.x, v.y, v.z);
        v.root.rotation.set(0, v.heading, 0);
        v.body.rotation.set(0, 0, 0);
      }

      function destroyVehicle(v, skipExplosion = false) {
        if (!v || v.destroyed) return;
        v.destroyed = true;
        v.hp = 0;
        v.wreckTimer = 14.0;
        v.drifting = false;
        v.throttle = 0;
        if (v.wreckFireGroup) v.wreckFireGroup.visible = true;
        if (!skipExplosion) {
          triggerExplosion(v.x, Math.max(0.4, v.y + 0.8), v.z, v);
          camShake = Math.max(camShake, 1.35);
        }
        if (activeVehicle === v) {
          ejectPlayerFromVehicle(v, `${v.spec.label.toUpperCase()} DESTROYED! Ejected to safety`);
        } else {
          updateVehicleHealthHUD();
        }
      }

      function applyVehicleDamage(v, amount, opts = {}) {
        if (!v || v.destroyed || amount <= 0) return;
        v.hp = Math.max(0, v.hp - amount);
        if (v.hp <= 0) {
          destroyVehicle(v, !!opts.skipExplosion);
        } else if (activeVehicle === v) {
          updateVehicleHealthHUD();
        }
      }

      function togglePlayerMode() {
        if (activeVehicle) {
          ejectPlayerFromVehicle(activeVehicle, '');
        } else {
          const nearV = findNearestVehicle(footState.x, footState.z, footState.y);
          if (nearV) {
            activeVehicle = nearV;
            camOrbit.vehOffsetYaw = wrapAngle(camOrbit.yaw - nearV.heading);
            isPointerDown = false;
            playerGroup.visible = false;
            aimReticle.visible = false;
            contextPromptEl.classList.remove('show');
            updateControlsUI();
            updateVehicleHealthHUD();
          }
        }
      }

      const SPAWN_KEYS = [
        'fighter',
        'rocket',
        'train',
        'tank',
        'airplane',
        'helicopter',
        'car',
        'motorcycle',
        'bicycle',
        'spacecar',
        'truck',
      ];

      function findNearestTrainAndS(px, pz, py = 0) {
        let bestTrain = mainTrain;
        let bestS = 0;
        let bestD = Infinity;
        for (let ti = 0; ti < trainsList.length; ti++) {
          const tr = trainsList[ti];
          const spec = tr.trackSpec || EARTH_TRACK_SPEC;
          const dy = Math.abs(py - spec.y);
          if (dy > 140) continue;
          const P = spec.perimeter;
          const steps = 64;
          for (let i = 0; i < steps; i++) {
            const s = (i / steps) * P;
            const tp = sampleTrackSpecAt(spec, s);
            const d = Math.hypot(px - tp.x, pz - tp.z) + dy * 1.5;
            if (d < bestD) {
              bestD = d;
              bestS = s;
              bestTrain = tr;
            }
          }
        }
        return { train: bestTrain, s: bestS };
      }

      function spawnVehicleInFront(type) {
        if (!VEHICLE_SPECS[type]) return;
        const actor = activeVehicle || footState;

        if (type === 'train') {
          const { train: targetTrain, s: nearS } = findNearestTrainAndS(actor.x, actor.z, actor.y);
          const spec = targetTrain.trackSpec || EARTH_TRACK_SPEC;
          const tp = sampleTrackSpecAt(spec, nearS);
          resetVehicleEntity(targetTrain);
          targetTrain.trackS = nearS;
          targetTrain.trainSpeed = targetTrain.defaultTrainSpeed || 17;
          targetTrain.x = tp.x;
          targetTrain.y = spec.y;
          targetTrain.z = tp.z;
          targetTrain.heading = tp.heading;
          targetTrain.root.position.set(tp.x, spec.y, tp.z);
          targetTrain.root.rotation.set(0, tp.heading, 0);
          playTrainHornSound();
          toggleSpawner(false);
          return;
        }

        const fx = -Math.sin(actor.heading);
        const fz = -Math.cos(actor.heading);
        const forwardDist = type === 'fighter' || type === 'airplane' || type === 'rocket' ? 13.5 : 8.5;
        const sx = THREE.MathUtils.clamp(actor.x + fx * forwardDist, -3900, 3900);
        const sz = THREE.MathUtils.clamp(actor.z + fz * forwardDist, -3900, 3900);
        const g = sampleGroundBridgeRamp(sx, sz, actor.y);
        const spawnHeading = actor.heading + Math.PI / 2;

        const extraSpawned = vehicles.filter((v) => v.isSpawned && v !== activeVehicle);
        let entity = extraSpawned.find((v) => v.type === type) || null;
        if (entity) {
          entity.x = sx;
          entity.y = g.surfaceY;
          entity.z = sz;
          entity.vx = 0;
          entity.vz = 0;
          entity.vy = 0;
          entity.airSpeed = 0;
          entity.throttle = 0;
          entity.pitch = 0;
          entity.roll = 0;
          entity.grounded = true;
          entity.heading = spawnHeading;
          entity.hp = entity.maxHp;
          entity.destroyed = false;
          entity.wreckTimer = 0;
          if (entity.wreckFireGroup) entity.wreckFireGroup.visible = false;
        } else {
          while (extraSpawned.length >= qualityConfig.maxSpawnedVehicles) {
            const oldV = extraSpawned.shift();
            const idx = vehicles.indexOf(oldV);
            if (idx !== -1) vehicles.splice(idx, 1);
            disposeVehicleVisual(oldV);
          }
          entity = createVehicleEntity(type, sx, g.surfaceY, sz, spawnHeading, { isSpawned: true });
        }
        resolvePointCollisions(entity, entity.spec.radius);
        const finalG = sampleGroundBridgeRamp(entity.x, entity.z, entity.y);
        entity.y = finalG.surfaceY;
        entity.root.position.set(entity.x, entity.y, entity.z);
        entity.root.rotation.set(0, entity.heading, 0);

        for (let p = 0; p < 14; p++) {
          const ang = (p / 14) * Math.PI * 2;
          spawnParticle(
            entity.x + Math.cos(ang) * 1.4,
            entity.y + 0.5,
            entity.z + Math.sin(ang) * 1.4,
            Math.cos(ang) * 3,
            1.6 + Math.random() * 1.8,
            Math.sin(ang) * 3,
            0x38bdf8,
            0.45,
            0.5,
            1.6
          );
        }
        playCoinSound();
        toggleSpawner(false);
      }

      window.addEventListener('keydown', (e) => {
        initAudio();
        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(e.code)) {
          e.preventDefault();
        }
        keys[e.code] = true;
        if (!e.repeat) {
          if (e.code === 'Tab' && !spawnerOpen && !activeVehicle) {
            toggleWeaponWheel(true);
            return;
          }
          if (e.code === 'KeyV') {
            if (weaponWheelOpen) toggleWeaponWheel(false);
            toggleSpawner();
            return;
          }
          if (e.code === 'Escape') {
            if (weaponWheelOpen) {
              toggleWeaponWheel(false);
              return;
            }
            if (spawnerOpen) {
              toggleSpawner(false);
              return;
            }
            if (hudMenuOpen) {
              setHudMenuOpen(false);
              return;
            }
          }
          if (spawnerOpen && (e.code.startsWith('Digit') || e.code === 'KeyT')) {
            if (e.code === 'KeyT') {
              spawnVehicleInFront('truck');
              return;
            }
            const rawDigit = Number(e.code.replace('Digit', ''));
            const idx = rawDigit === 0 ? 9 : rawDigit - 1;
            if (idx >= 0 && idx < SPAWN_KEYS.length) {
              spawnVehicleInFront(SPAWN_KEYS[idx]);
              return;
            }
          }
          if (!spawnerOpen && !activeVehicle) {
            if (e.code === 'Digit1') {
              selectWeapon('pistol');
              return;
            }
            if (e.code === 'Digit2') {
              selectWeapon('rifle');
              return;
            }
            if (e.code === 'Digit3') {
              selectWeapon('shotgun');
              return;
            }
            if (e.code === 'Digit4') {
              selectWeapon('sniper');
              return;
            }
            if (e.code === 'Digit5') {
              selectWeapon('rocket');
              return;
            }
          }
          if (e.code === 'KeyC') toggleCamera();
          if (e.code === 'KeyR') resetActiveVehicle();
          if (e.code === 'KeyF') {
            if (weaponWheelOpen) toggleWeaponWheel(false);
            togglePlayerMode();
          }
          if (
            e.code === 'KeyQ' &&
            activeVehicle &&
            !activeVehicle.spec.isAircraft
          ) {
            cycleRadio();
          }
          if (e.code === 'Space' && activeVehicle && !activeVehicle.destroyed) {
            if (activeVehicle.type === 'tank') {
              fireTankCannon();
            } else if (activeVehicle.type === 'fighter') {
              fireFighterMissile();
            } else if (activeVehicle.type === 'train') {
              playTrainHornSound();
            } else if (activeVehicle.type === 'bicycle' && activeVehicle.grounded) {
              activeVehicle.vy = 9.8;
              activeVehicle.grounded = false;
              playBumpSound(4);
            }
          }
        }
      });

      window.addEventListener('keyup', (e) => {
        keys[e.code] = false;
        if (e.code === 'Tab' && weaponWheelOpen) {
          selectWeapon(wheelHoveredWeapon);
          toggleWeaponWheel(false);
        }
      });

      window.addEventListener('blur', () => {
        for (const k in keys) keys[k] = false;
        for (const t in touchState) {
          touchState[t] = typeof touchState[t] === 'number' ? 0 : false;
        }
        touchJoyThumbEl.style.transform = 'translate(0px, 0px)';
        touchJoystickEl.classList.remove('active');
        isPointerDown = false;
        camOrbit.rightDragging = false;
        camOrbit.touchId = null;
        if (weaponWheelOpen) toggleWeaponWheel(false);
      });

      // Multi-Touch Virtual Analog Joystick (Left Thumb)
      let joyPointerId = null;
      const updateJoystickFromEvent = (e) => {
        const rect = touchJoystickEl.getBoundingClientRect();
        const cx = rect.left + rect.width * 0.5;
        const cy = rect.top + rect.height * 0.5;
        const maxR = rect.width * 0.36;
        let dx = e.clientX - cx;
        let dy = e.clientY - cy;
        const dist = Math.hypot(dx, dy);
        if (dist > maxR) {
          dx = (dx / dist) * maxR;
          dy = (dy / dist) * maxR;
        }
        touchJoyThumbEl.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
        const nx = dx / maxR;
        const ny = dy / maxR;
        touchState.joyX = Math.abs(nx) > 0.12 ? nx : 0;
        touchState.joyY = Math.abs(ny) > 0.14 ? ny : 0;
        touchState.left = nx < -0.2;
        touchState.right = nx > 0.2;
      };
      const resetJoystick = () => {
        joyPointerId = null;
        touchState.joyX = 0;
        touchState.joyY = 0;
        touchState.left = false;
        touchState.right = false;
        touchJoyThumbEl.style.transform = 'translate(0px, 0px)';
        touchJoystickEl.classList.remove('active');
      };
      touchJoystickEl.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        initAudio();
        joyPointerId = e.pointerId;
        touchJoystickEl.setPointerCapture?.(e.pointerId);
        touchJoystickEl.classList.add('active');
        updateJoystickFromEvent(e);
      });
      touchJoystickEl.addEventListener('pointermove', (e) => {
        if (joyPointerId !== e.pointerId) return;
        e.preventDefault();
        updateJoystickFromEvent(e);
      });
      touchJoystickEl.addEventListener('pointerup', (e) => {
        if (joyPointerId === e.pointerId) resetJoystick();
      });
      touchJoystickEl.addEventListener('pointercancel', (e) => {
        if (joyPointerId === e.pointerId) resetJoystick();
      });

      // Multi-Touch Action Buttons (Right Cluster)
      document.querySelectorAll('.touch-btn').forEach((btn) => {
        const ctrl = btn.dataset.control;
        let btnPointerId = null;
        const press = (e) => {
          e.preventDefault();
          initAudio();
          btnPointerId = e.pointerId;
          btn.setPointerCapture?.(e.pointerId);
          if (ctrl === 'enter') {
            togglePlayerMode();
          } else if (ctrl === 'fire') {
            isPointerDown = true;
            if (!activeVehicle) fireWeapon();
            else if (activeVehicle.type === 'tank' && !activeVehicle.destroyed) fireTankCannon();
            else if (activeVehicle.type === 'fighter' && !activeVehicle.destroyed) fireFighterGuns();
          } else {
            touchState[ctrl] = true;
            if (ctrl === 'drift' && activeVehicle && !activeVehicle.destroyed) {
              if (activeVehicle.type === 'fighter') {
                fireFighterMissile();
              } else if (activeVehicle.type === 'bicycle' && activeVehicle.grounded) {
                activeVehicle.vy = 9.8;
                activeVehicle.grounded = false;
              } else if (activeVehicle.type === 'train') {
                playTrainHornSound();
              }
            }
          }
          btn.classList.add('pressed');
        };
        const release = (e) => {
          if (btnPointerId !== null && e.pointerId !== btnPointerId) return;
          e.preventDefault();
          btnPointerId = null;
          if (ctrl === 'fire') isPointerDown = false;
          else if (ctrl !== 'enter') touchState[ctrl] = false;
          btn.classList.remove('pressed');
        };
        btn.addEventListener('pointerdown', press);
        btn.addEventListener('pointerup', release);
        btn.addEventListener('pointercancel', release);
      });

      weaponBarEl.querySelectorAll('.weapon-slot').forEach((slot) => {
        slot.addEventListener('click', () => {
          initAudio();
          selectWeapon(slot.dataset.weapon);
        });
      });

      if (hudMenuToggleBtn) {
        hudMenuToggleBtn.addEventListener('click', () => {
          initAudio();
          setHudMenuOpen(!hudMenuOpen);
        });
      }
      if (hudMenuBackdropEl) {
        hudMenuBackdropEl.addEventListener('click', () => setHudMenuOpen(false));
      }
      if (mobileQuickSpawnBtn) {
        mobileQuickSpawnBtn.addEventListener('click', () => {
          initAudio();
          setHudMenuOpen(false);
          toggleSpawner();
        });
      }

      if (weaponsWheelBtnEl) {
        weaponsWheelBtnEl.addEventListener('click', () => {
          initAudio();
          setHudMenuOpen(false);
          if (activeVehicle) togglePlayerMode();
          toggleWeaponWheel();
        });
      }

      contextPromptEl.addEventListener('click', () => {
        initAudio();
        if (!activeVehicle) togglePlayerMode();
      });

      document.getElementById('spawnMenuBtn').addEventListener('click', () => {
        initAudio();
        setHudMenuOpen(false);
        toggleSpawner();
      });
      document.getElementById('closeSpawnerBtn').addEventListener('click', () => toggleSpawner(false));
      spawnerOverlayEl.addEventListener('click', (e) => {
        if (e.target === spawnerOverlayEl) toggleSpawner(false);
      });
      document.querySelectorAll('.spawner-card').forEach((card) => {
        card.addEventListener('click', () => {
          initAudio();
          spawnVehicleInFront(card.dataset.spawnType);
        });
      });

      document.getElementById('modeBtn').addEventListener('click', () => {
        initAudio();
        setHudMenuOpen(false);
        togglePlayerMode();
      });
      document.getElementById('cameraBtn').addEventListener('click', () => {
        initAudio();
        toggleCamera();
      });
      radioBtnEl.addEventListener('click', cycleRadio);
      document.getElementById('resetBtn').addEventListener('click', () => {
        initAudio();
        setHudMenuOpen(false);
        resetActiveVehicle();
      });
      qualityBtn.addEventListener('click', () => {
        initAudio();
        applyGraphicsQuality(graphicsQuality === 'low' ? 'high' : 'low');
        const p = activeVehicle || footState;
        updateDistanceCulling(p.x, p.y, p.z, true);
      });
      if (billboardPhotoBtn && billboardFileInput) {
        billboardPhotoBtn.addEventListener('click', () => {
          initAudio();
          setHudMenuOpen(false);
          if (document.pointerLockElement && document.exitPointerLock) {
            document.exitPointerLock();
          }
          billboardFileInput.click();
        });
        billboardFileInput.addEventListener('change', (e) => {
          const inputEl = e.target;
          const file = inputEl && inputEl.files && inputEl.files[0];
          if (!file) return;
          const objUrl = URL.createObjectURL(file);
          const img = new Image();
          img.onload = () => {
            applyCustomBillboardImage(img, true);
            URL.revokeObjectURL(objUrl);
            if (billboardPhotoLabel) {
              billboardPhotoLabel.textContent = 'Billboard Updated!';
              window.setTimeout(() => {
                billboardPhotoLabel.textContent = 'Set Billboard Photo';
              }, 2000);
            }
          };
          img.onerror = () => {
            URL.revokeObjectURL(objUrl);
          };
          img.src = objUrl;
          inputEl.value = '';
        });
      }
      if (facePhotoBtn && faceFileInput) {
        facePhotoBtn.addEventListener('click', () => {
          initAudio();
          setHudMenuOpen(false);
          if (document.pointerLockElement && document.exitPointerLock) {
            document.exitPointerLock();
          }
          faceFileInput.click();
        });
        faceFileInput.addEventListener('change', (e) => {
          const inputEl = e.target;
          const file = inputEl && inputEl.files && inputEl.files[0];
          if (!file) return;
          const objUrl = URL.createObjectURL(file);
          const img = new Image();
          img.onload = () => {
            applyCustomFaceImage(img, true);
            URL.revokeObjectURL(objUrl);
            if (facePhotoLabel) {
              facePhotoLabel.textContent = 'Face Updated!';
              window.setTimeout(() => {
                facePhotoLabel.textContent = 'Set Face Photo';
              }, 2000);
            }
          };
          img.onerror = () => {
            URL.revokeObjectURL(objUrl);
          };
          img.src = objUrl;
          inputEl.value = '';
        });
      }
      touchToggleBtn.addEventListener('click', () => {
        showTouchPad = !showTouchPad;
        touchManualOverride = showTouchPad;
        updateControlsUI();
      });
      soundBtn.addEventListener('click', () => {
        sfxEnabled = !sfxEnabled;
        if (sfxEnabled) {
          initAudio();
          if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
        } else if (engineGain && driftGain && sirenGain) {
          engineGain.gain.value = 0;
          driftGain.gain.value = 0;
          sirenGain.gain.value = 0;
        }
        soundBtn.textContent = sfxEnabled ? 'SFX: On' : 'SFX: Off';
      });
      document.getElementById('respawnCoinsBtn').addEventListener('click', respawnCoins);
      if (policeToggleBtn) {
        policeToggleBtn.addEventListener('click', () => {
          initAudio();
          policeEnabled = !policeEnabled;
          if (policeToggleLabel) {
            policeToggleLabel.textContent = policeEnabled ? 'Police: On' : 'Police: Off';
          }
          policeToggleBtn.classList.toggle('active', policeEnabled);
          policeToggleBtn.classList.toggle('police-off', !policeEnabled);
          if (!policeEnabled) {
            clearWantedLevel('POLICE & ARMY CHASING DISABLED');
          } else {
            showWreckToast('POLICE & ARMY CHASING ENABLED');
          }
        });
      }
      if (clearWantedBtn) {
        clearWantedBtn.addEventListener('click', () => {
          initAudio();
          if (wantedLevel > 0) {
            clearWantedLevel('WANTED LEVEL CLEARED');
          } else {
            showWreckToast('NO ACTIVE WANTED LEVEL');
          }
        });
      }

      // =========================================================================
      // 12. Physics: Ground Vehicles, Fighter Jet Weapons, Space Rocket Flight,
      //     Articulated Moving Train, Tank Cannon, Police AI & On-Foot Combat
      // =========================================================================
      const footState = {
        x: SPAWN.x - 2,
        y: 0.05,
        z: SPAWN.z,
        vy: 0,
        heading: 0,
        camYaw: 0,
        speed: 0,
        stride: 0,
        grounded: true,
        recoilTimer: 0,
      };

      let collectedCount = 0;
      let runStartTime = performance.now();
      let wantedLevel = 0;
      let wantedCooldown = 0;
      let policeEnabled = true;
      let footHp = 100;
      let lastCrimeMs = -2000;
      let fireCooldown = 0;
      let tankCooldown = 0;
      let fighterGunCooldown = 0;
      let fighterMissileCooldown = 0;
      let fighterLockedTarget = null;
      let skidTick = 0;

      function hideAllResponders() {
        for (let i = 0; i < policeCars.length; i++) {
          const pc = policeCars[i];
          pc.active = false;
          pc.root.visible = false;
          pc.sirenLight.intensity = 0;
        }
        for (let i = 0; i < policeOfficers.length; i++) {
          policeOfficers[i].active = false;
          policeOfficers[i].root.visible = false;
        }
        for (let i = 0; i < armyTrucks.length; i++) {
          armyTrucks[i].active = false;
          armyTrucks[i].root.visible = false;
        }
        for (let i = 0; i < armyChoppers.length; i++) {
          armyChoppers[i].active = false;
          armyChoppers[i].root.visible = false;
        }
        for (let i = 0; i < armyJets.length; i++) {
          armyJets[i].active = false;
          armyJets[i].root.visible = false;
        }
        for (let i = 0; i < armySoldiers.length; i++) {
          armySoldiers[i].active = false;
          armySoldiers[i].root.visible = false;
        }
        if (audioCtx && sirenGain) {
          sirenGain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.05);
        }
      }

      function deployForceNearPlayer(entity, minDist, maxDist, angOffset, yHeight = 0.05) {
        const p = activeVehicle || footState;
        const r = minDist + Math.random() * (maxDist - minDist);
        const sx = THREE.MathUtils.clamp(p.x + Math.cos(angOffset) * r, -2600, 2600);
        const sz = THREE.MathUtils.clamp(p.z + Math.sin(angOffset) * r, -2600, 2600);
        entity.x = sx;
        entity.z = sz;
        if (yHeight > 5) {
          entity.y = yHeight;
        } else {
          resolvePointCollisions(entity, 1.8);
        }
        entity.heading = Math.atan2(-(p.x - entity.x), -(p.z - entity.z));
        entity.disabledTimer = 0;
        entity.hp = entity.maxHp;
        entity.active = true;
        entity.root.visible = true;
        entity.root.position.set(entity.x, yHeight > 5 ? entity.y : 0.05, entity.z);
        entity.root.rotation.y = entity.heading;
      }

      function clearWantedLevel(toastMsg = '') {
        wantedLevel = 0;
        wantedCooldown = 0;
        hideAllResponders();
        updateWantedHUD();
        updateVehicleHealthHUD();
        if (toastMsg) showWreckToast(toastMsg);
      }

      function registerCrime(minStars = 1, stepStars = 1, forceStep = false) {
        const pActor = activeVehicle || footState;
        if (!policeEnabled || pActor.y > 185) return;
        const now = performance.now();
        const prevLevel = wantedLevel;
        if (wantedLevel < minStars) {
          wantedLevel = Math.min(6, minStars);
          lastCrimeMs = now;
        } else if (forceStep || now - lastCrimeMs > 950) {
          wantedLevel = Math.min(6, wantedLevel + stepStars);
          lastCrimeMs = now;
        }
        wantedCooldown = 16.0;

        if (prevLevel === 0 && wantedLevel > 0) {
          for (let i = 0; i < 2; i++) {
            deployForceNearPlayer(policeCars[i], 52, 74, (i * Math.PI) + 0.5, 0.05);
          }
          deployForceNearPlayer(policeOfficers[0], 30, 42, 0.9, 0.05);
        }
        if (prevLevel < 6 && wantedLevel >= 6) {
          for (let i = 0; i < armyTrucks.length; i++) {
            deployForceNearPlayer(armyTrucks[i], 62, 85, i * Math.PI + 0.35, 0.05);
          }
          for (let i = 0; i < armyChoppers.length; i++) {
            deployForceNearPlayer(armyChoppers[i], 68, 92, i * Math.PI + 1.1, 28 + i * 5);
          }
          for (let i = 0; i < armyJets.length; i++) {
            deployForceNearPlayer(armyJets[i], 140, 185, i * Math.PI + 0.8, 54 + i * 10);
          }
          for (let i = 0; i < armySoldiers.length; i++) {
            deployForceNearPlayer(armySoldiers[i], 32, 48, (i / armySoldiers.length) * Math.PI * 2, 0.05);
          }
          showWreckToast('6 STARS! MILITARY ARMY DEPLOYED!');
        } else if (wantedLevel > prevLevel && prevLevel === 0) {
          showWreckToast(`CRIME COMMITTED! WANTED ${wantedLevel}★`);
        }
        updateWantedHUD();
        updateVehicleHealthHUD();
      }

      function updateWantedHUD() {
        const stars = wantedStarsEl.querySelectorAll('.star');
        stars.forEach((s, i) => s.classList.toggle('active', i < wantedLevel));
        wantedStarsEl.classList.toggle('alert', wantedLevel > 0 && wantedLevel < 6);
        wantedStarsEl.classList.toggle('military', wantedLevel >= 6);
        wantedStarsEl.setAttribute('aria-label', `Wanted level ${wantedLevel} of 6`);
        if (wantedLabelEl) {
          wantedLabelEl.textContent = wantedLevel >= 6 ? 'Military' : 'Wanted';
        }
        if (clearWantedBtn) {
          clearWantedBtn.classList.toggle('wanted-active', wantedLevel > 0);
        }
      }

      updateControlsUI();
      updateVehicleHealthHUD();
      updateWantedHUD();

      function resetActiveVehicle() {
        if (!activeVehicle) {
          activeVehicle = starterCar;
          playerGroup.visible = false;
          aimReticle.visible = false;
          camOrbit.vehOffsetYaw = 0;
          updateControlsUI();
        }
        resetVehicleEntity(activeVehicle);
        footHp = 100;
        clearWantedLevel('');
      }

      function respawnCoins() {
        collectedCount = 0;
        runStartTime = performance.now();
        coins.forEach((c) => {
          c.collected = false;
          c.mesh.visible = true;
        });
        coinScoreEl.textContent = `0 / ${coins.length}`;
        victoryBannerEl.classList.remove('show');
      }

      function sampleGroundBridgeRamp(x, z, currentY) {
        let surfaceY = 0.04;
        let rampPitch = 0;
        let activeRamp = null;
        let onBridge = false;

        // 1. North Helipad & Alpine Summit Pads
        if (Math.abs(x - HELIPAD.x) <= HELIPAD.size * 0.5 && Math.abs(z - HELIPAD.z) <= HELIPAD.size * 0.5) {
          surfaceY = 0.34;
        }
        if (Math.hypot(x - 40, z + 1680) <= 25) {
          surfaceY = Math.max(surfaceY, 0.28);
        }

        // 2. NASA Rocket Launchpad Deck
        if (Math.hypot(x - LAUNCHPAD.x, z - LAUNCHPAD.z) <= 19) {
          surfaceY = Math.max(surfaceY, LAUNCHPAD.y);
        }

        // 2B. East Coastal Harbor Island & Sea Causeway Bridge
        if (Math.hypot(x - HARBOR_ISLAND.x, z - HARBOR_ISLAND.z) <= HARBOR_ISLAND.radius && currentY >= HARBOR_ISLAND.y - 2.3) {
          surfaceY = Math.max(surfaceY, HARBOR_ISLAND.y);
        }
        if (
          x >= SEA_BRIDGE.startX &&
          x <= SEA_BRIDGE.endX &&
          Math.abs(z - SEA_BRIDGE.z) <= SEA_BRIDGE.halfW &&
          currentY >= SEA_BRIDGE.height - 2.3
        ) {
          surfaceY = Math.max(surfaceY, SEA_BRIDGE.height);
          onBridge = true;
        }

        // 3. Outer Space Planet Bases (Moon, Mars & Titan top plateaus)
        for (let i = 0; i < SPACE_PLANET_BASES.length; i++) {
          const pb = SPACE_PLANET_BASES[i];
          if (Math.hypot(x - pb.x, z - pb.z) <= pb.landRadius && currentY >= pb.surfaceY - 8) {
            return { surfaceY: pb.surfaceY, rampPitch: 0, activeRamp: null, onBridge: false };
          }
        }

        // 4. Outer Space Orbital Space Station Docking Deck (y = 424.2)
        if (
          Math.hypot(x - SPACE_STATION.x, z - SPACE_STATION.z) <= SPACE_STATION.landRadius &&
          currentY >= SPACE_STATION.surfaceY - 8
        ) {
          return { surfaceY: SPACE_STATION.surfaceY, rampPitch: 0, activeRamp: null, onBridge: false };
        }

        // 4B. Upper Space Zone Floating Platforms, Futuristic Roads & Alien Mothership (Y = 440)
        if (currentY >= SPACE_ZONE_Y - 12) {
          const distShip = Math.hypot(x - MOTHERSHIP.x, z - MOTHERSHIP.z);
          if (distShip <= MOTHERSHIP.upperR + 0.5 && currentY >= MOTHERSHIP.upperY - 2.6) {
            return { surfaceY: MOTHERSHIP.upperY, rampPitch: 0, activeRamp: null, onBridge: false };
          }
          const localZ = z - MOTHERSHIP.z;
          if (
            Math.abs(Math.abs(x - MOTHERSHIP.x) - 36) <= 6.2 &&
            localZ >= -18.4 &&
            localZ <= 18.4
          ) {
            const u = THREE.MathUtils.clamp((18 - localZ) / 36, 0, 1);
            const rampY = SPACE_ZONE_Y + u * (MOTHERSHIP.upperY - SPACE_ZONE_Y);
            if (currentY >= rampY - 2.6) {
              return { surfaceY: rampY, rampPitch: Math.atan2(11.5, 36), activeRamp: null, onBridge: false };
            }
          }
          const distWing = Math.hypot(Math.abs(x - MOTHERSHIP.x) - 100, localZ);
          if (distShip <= MOTHERSHIP.outerR + 0.5 || distWing <= 24.5) {
            return { surfaceY: SPACE_ZONE_Y + 0.08, rampPitch: 0, activeRamp: null, onBridge: false };
          }
          for (let i = 0; i < UPPER_SPACE_PLATFORMS.length; i++) {
            const pf = UPPER_SPACE_PLATFORMS[i];
            if (Math.abs(x - pf.x) <= pf.w * 0.5 && Math.abs(z - pf.z) <= pf.d * 0.5) {
              return { surfaceY: SPACE_ZONE_Y + 0.06, rampPitch: 0, activeRamp: null, onBridge: false };
            }
          }
          for (let i = 0; i < UPPER_SPACE_ROADS.length; i++) {
            const sr = UPPER_SPACE_ROADS[i];
            if (Math.abs(x - sr.x) <= sr.w * 0.5 && Math.abs(z - sr.z) <= sr.d * 0.5) {
              return { surfaceY: SPACE_ZONE_Y + 0.06, rampPitch: 0, activeRamp: null, onBridge: false };
            }
          }
        }

        // 5. Road Jump Ramps
        for (let i = 0; i < ramps.length; i++) {
          const r = ramps[i];
          const relX = x - r.x0;
          const relZ = z - r.z0;
          const along = relX * r.dx + relZ * r.dz;
          const across = relX * -r.dz + relZ * r.dx;
          if (along >= 0 && along <= r.length && Math.abs(across) <= r.width * 0.5) {
            const h = 0.04 + r.height * (along / r.length);
            if (h > surfaceY) {
              surfaceY = h;
              rampPitch = Math.atan2(r.height, r.length);
              activeRamp = r;
            }
          }
        }

        // 6. Elevated Overpass Bridge & Sloped Approaches (Z in [-5.8, +5.8])
        if (Math.abs(z) <= BRIDGE.halfW) {
          let bridgeY = -1;
          if (x >= BRIDGE.deckStartX && x <= BRIDGE.deckEndX) {
            bridgeY = BRIDGE.height;
          } else if (x >= BRIDGE.rampStartX && x < BRIDGE.deckStartX) {
            const u = (x - BRIDGE.rampStartX) / (BRIDGE.deckStartX - BRIDGE.rampStartX);
            bridgeY = 0.04 + (BRIDGE.height - 0.04) * u;
          } else if (x > BRIDGE.deckEndX && x <= BRIDGE.rampEndX) {
            const u = (BRIDGE.rampEndX - x) / (BRIDGE.rampEndX - BRIDGE.deckEndX);
            bridgeY = 0.04 + (BRIDGE.height - 0.04) * u;
          }
          if (bridgeY > 0 && currentY >= bridgeY - 2.3) {
            surfaceY = bridgeY;
            onBridge = true;
          }
        }

        // 7. Ellahabad Highway Bridge over Ravi Canal (Z = 520 ± 7.4, X = 450..700)
        if (Math.abs(z - ELLAHABAD_BRIDGE.z) <= ELLAHABAD_BRIDGE.halfW) {
          let eBridgeY = -1;
          if (x >= ELLAHABAD_BRIDGE.deckStartX && x <= ELLAHABAD_BRIDGE.deckEndX) {
            eBridgeY = ELLAHABAD_BRIDGE.height;
          } else if (x >= ELLAHABAD_BRIDGE.rampStartX && x < ELLAHABAD_BRIDGE.deckStartX) {
            const u = (x - ELLAHABAD_BRIDGE.rampStartX) / (ELLAHABAD_BRIDGE.deckStartX - ELLAHABAD_BRIDGE.rampStartX);
            eBridgeY = 0.04 + (ELLAHABAD_BRIDGE.height - 0.04) * u;
          } else if (x > ELLAHABAD_BRIDGE.deckEndX && x <= ELLAHABAD_BRIDGE.rampEndX) {
            const u = (ELLAHABAD_BRIDGE.rampEndX - x) / (ELLAHABAD_BRIDGE.rampEndX - ELLAHABAD_BRIDGE.deckEndX);
            eBridgeY = 0.04 + (ELLAHABAD_BRIDGE.height - 0.04) * u;
          }
          if (eBridgeY > 0 && currentY >= eBridgeY - 2.4) {
            surfaceY = Math.max(surfaceY, eBridgeY);
            onBridge = true;
          }
        }

        return { surfaceY, rampPitch, activeRamp, onBridge };
      }

      function resolvePointCollisions(entity, radius) {
        const ey = entity.y || 0;
        if (ey > 72 && ey < SPACE_ZONE_Y - 10) return; // Above tallest city skyline & Alpine peaks
        for (let i = 0; i < colliders.length; i++) {
          const box = colliders[i];
          if (ey < 200 && box.maxY !== undefined && box.maxY > 200) continue;
          if (ey >= 200 && (box.maxY === undefined || box.maxY < 200)) continue;
          if (box.minY !== undefined && ey < box.minY - 0.5) continue;
          if (box.maxY !== undefined && ey > box.maxY - 0.25) continue;
          const cx = THREE.MathUtils.clamp(entity.x, box.minX, box.maxX);
          const cz = THREE.MathUtils.clamp(entity.z, box.minZ, box.maxZ);
          const dx = entity.x - cx;
          const dz = entity.z - cz;
          const d2 = dx * dx + dz * dz;
          if (d2 < radius * radius) {
            const d = Math.sqrt(d2);
            let nx = 0;
            let nz = 0;
            let pen = 0;
            if (d > 0.0001) {
              nx = dx / d;
              nz = dz / d;
              pen = radius - d;
            } else {
              nx = 1;
              pen = radius;
            }
            entity.x += nx * pen;
            entity.z += nz * pen;
            if (entity.vx !== undefined) {
              const vn = entity.vx * nx + entity.vz * nz;
              if (vn < 0) {
                const impactSpd = -vn;
                playBumpSound(impactSpd);
                if (entity.maxHp !== undefined && impactSpd > 15) {
                  const dmgMult = entity.spec && entity.spec.isPlane ? 3.2 : entity.type === 'tank' ? 0.55 : 1.45;
                  applyVehicleDamage(entity, (impactSpd - 14) * dmgMult);
                }
                entity.vx -= 1.35 * vn * nx;
                entity.vz -= 1.35 * vn * nz;
              }
            }
          }
        }
        // Spatial fast-skip: resolve dense Jungle tree trunk collisions only inside Jungle biome
        if (ey < 14 && entity.z > 340) {
          for (let i = 0; i < jungleTreeColliders.length; i++) {
            const tr = jungleTreeColliders[i];
            const minR = radius + tr.r;
            const dx = entity.x - tr.x;
            const dz = entity.z - tr.z;
            const d2 = dx * dx + dz * dz;
            if (d2 < minR * minR) {
              const d = Math.sqrt(d2) || 0.01;
              const nx = dx / d;
              const nz = dz / d;
              const pen = minR - d;
              entity.x += nx * pen;
              entity.z += nz * pen;
              if (entity.vx !== undefined) {
                const vn = entity.vx * nx + entity.vz * nz;
                if (vn < 0) {
                  const impactSpd = -vn;
                  playBumpSound(impactSpd);
                  if (entity.maxHp !== undefined && impactSpd > 15) {
                    applyVehicleDamage(entity, (impactSpd - 14) * 1.15);
                  }
                  entity.vx -= 1.2 * vn * nx;
                  entity.vz -= 1.2 * vn * nz;
                }
              }
            }
          }
        }
      }

      const _aimRayDir = new THREE.Vector3();
      function computeCrosshairAimRay(originX, originY, originZ) {
        aimRaycaster.setFromCamera(centerNDC, camera);
        const dir = aimRaycaster.ray.direction;
        const orig = aimRaycaster.ray.origin;
        // Aim point 75m ahead along camera center ray so shots align cleanly with crosshair
        _aimTargetPoint.set(orig.x + dir.x * 75, orig.y + dir.y * 75, orig.z + dir.z * 75);
        _aimRayDir.set(
          _aimTargetPoint.x - originX,
          _aimTargetPoint.y - originY,
          _aimTargetPoint.z - originZ
        );
        if (_aimRayDir.lengthSq() < 0.01) {
          _aimRayDir.set(-Math.sin(camOrbit.yaw), 0, -Math.cos(camOrbit.yaw));
        }
        _aimRayDir.normalize();
        return _aimRayDir;
      }

      function fireWeapon() {
        if (fireCooldown > 0 || weaponWheelOpen || spawnerOpen) return;

        const muzzleY = footState.y + 1.12;
        const dir = computeCrosshairAimRay(footState.x, muzzleY, footState.z);
        const aimX = dir.x;
        const aimY = dir.y;
        const aimZ = dir.z;
        const horizLen = Math.hypot(aimX, aimZ);
        if (horizLen > 0.05) {
          footState.heading = Math.atan2(-aimX, -aimZ);
        }

        // Weapon 5: RPG Rocket Launcher
        if (activeWeapon === 'rocket') {
          fireCooldown = 0.92;
          footState.recoilTimer = 0.24;
          const b = bullets[bulletCursor];
          bulletCursor = (bulletCursor + 1) % BULLET_COUNT;
          b.isShell = false;
          b.isRocket = true;
          b.isHoming = false;
          b.isSniper = false;
          b.isShotgun = false;
          b.isEnemySpear = false;
          b.isEnemyBullet = false;
          b.enemyDmg = 0;
          b.targetRef = null;
          b.mesh.material = rocketProjMat;
          b.mesh.scale.setScalar(2.15);
          b.mesh.position.set(footState.x + aimX * 1.15, footState.y + 1.38, footState.z + aimZ * 1.15);
          b.vx = aimX * 62;
          b.vy = aimY * 62;
          b.vz = aimZ * 62;
          b.life = 2.6;
          b.mesh.visible = true;

          muzzleFlash.visible = true;
          playRocketLaunchSound();
          return;
        }

        // Weapon 4: Sniper Rifle (Ultra-fast piercing round)
        if (activeWeapon === 'sniper') {
          fireCooldown = 0.78;
          footState.recoilTimer = 0.16;
          const b = bullets[bulletCursor];
          bulletCursor = (bulletCursor + 1) % BULLET_COUNT;
          b.isShell = false;
          b.isRocket = false;
          b.isHoming = false;
          b.isSniper = true;
          b.isShotgun = false;
          b.isEnemySpear = false;
          b.isEnemyBullet = false;
          b.enemyDmg = 0;
          b.targetRef = null;
          b.mesh.material = sniperMat;
          b.mesh.scale.setScalar(1.45);
          b.mesh.position.set(footState.x + aimX * 1.35, muzzleY, footState.z + aimZ * 1.35);
          b.vx = aimX * 260;
          b.vy = aimY * 260;
          b.vz = aimZ * 260;
          b.life = 1.25;
          b.mesh.visible = true;

          muzzleFlash.visible = true;
          playSniperSound();
          return;
        }

        // Weapon 3: Shotgun (6-Pellet Wide Spread Blast)
        if (activeWeapon === 'shotgun') {
          fireCooldown = 0.72;
          footState.recoilTimer = 0.22;
          const pellets = 6;
          for (let k = 0; k < pellets; k++) {
            const spreadYaw = (Math.random() - 0.5) * 0.22;
            const spreadPitch = (Math.random() - 0.5) * 0.11;
            const cosS = Math.cos(spreadYaw);
            const sinS = Math.sin(spreadYaw);
            const sx = aimX * cosS - aimZ * sinS;
            const sz = aimX * sinS + aimZ * cosS;
            const sy = aimY + spreadPitch;

            const b = bullets[bulletCursor];
            bulletCursor = (bulletCursor + 1) % BULLET_COUNT;
            b.isShell = false;
            b.isRocket = false;
            b.isHoming = false;
            b.isSniper = false;
            b.isShotgun = true;
            b.isEnemySpear = false;
            b.isEnemyBullet = false;
            b.enemyDmg = 0;
            b.targetRef = null;
            b.mesh.material = bulletMat;
            b.mesh.scale.setScalar(0.95);
            b.mesh.position.set(footState.x + aimX * 1.05, muzzleY, footState.z + aimZ * 1.05);
            const spd = 105 + Math.random() * 14;
            b.vx = sx * spd;
            b.vy = sy * spd;
            b.vz = sz * spd;
            b.life = 0.44;
            b.mesh.visible = true;
          }
          muzzleFlash.visible = true;
          playShotgunSound();
          return;
        }

        // Weapon 1 (Pistol) & Weapon 2 (Assault Rifle)
        const isRifle = activeWeapon === 'rifle';
        fireCooldown = isRifle ? 0.095 : 0.22;
        footState.recoilTimer = isRifle ? 0.065 : 0.1;

        const spread = isRifle ? (Math.random() - 0.5) * 0.045 : (Math.random() - 0.5) * 0.014;
        const cosS = Math.cos(spread);
        const sinS = Math.sin(spread);
        const sx = aimX * cosS - aimZ * sinS;
        const sz = aimX * sinS + aimZ * cosS;

        const b = bullets[bulletCursor];
        bulletCursor = (bulletCursor + 1) % BULLET_COUNT;
        b.isShell = false;
        b.isRocket = false;
        b.isHoming = false;
        b.isSniper = false;
        b.isShotgun = false;
        b.isEnemySpear = false;
        b.isEnemyBullet = false;
        b.enemyDmg = 0;
        b.targetRef = null;
        b.mesh.material = bulletMat;
        b.mesh.scale.setScalar(isRifle ? 1.15 : 1.0);
        b.mesh.position.set(footState.x + aimX * 0.95, muzzleY, footState.z + aimZ * 0.95);
        const spd = isRifle ? 120 : 98;
        b.vx = sx * spd;
        b.vy = aimY * spd;
        b.vz = sz * spd;
        b.life = 1.15;
        b.mesh.visible = true;

        muzzleFlash.visible = true;
        if (isRifle) playRifleSound();
        else playGunshotSound();
      }

      function fireFighterGuns() {
        if (!activeVehicle || activeVehicle.type !== 'fighter' || fighterGunCooldown > 0) return;
        const jet = activeVehicle;
        fighterGunCooldown = 0.075;

        const cosP = Math.cos(jet.pitch);
        const fx = -Math.sin(jet.heading) * cosP;
        const fy = Math.sin(jet.pitch);
        const fz = -Math.cos(jet.heading) * cosP;
        const rx = Math.cos(jet.heading);
        const rz = -Math.sin(jet.heading);

        [-1.6, 1.6].forEach((wingX) => {
          const b = bullets[bulletCursor];
          bulletCursor = (bulletCursor + 1) % BULLET_COUNT;
          b.isShell = false;
          b.isRocket = false;
          b.isHoming = false;
          b.isSniper = true;
          b.isShotgun = false;
          b.isEnemySpear = false;
          b.isEnemyBullet = false;
          b.enemyDmg = 0;
          b.targetRef = null;
          b.mesh.material = bulletMat;
          b.mesh.scale.setScalar(1.6);
          b.mesh.position.set(jet.x + rx * wingX + fx * 3.0, jet.y + 1.25 + fy * 3.0, jet.z + rz * wingX + fz * 3.0);
          const spd = Math.max(150, Math.abs(jet.airSpeed) + 120);
          b.vx = fx * spd;
          b.vy = fy * spd;
          b.vz = fz * spd;
          b.life = 1.4;
          b.mesh.visible = true;
        });

        playMinigunSound();
      }

      function fireFighterMissile() {
        if (!activeVehicle || activeVehicle.type !== 'fighter' || fighterMissileCooldown > 0) return;
        const jet = activeVehicle;
        fighterMissileCooldown = 0.75;

        const cosP = Math.cos(jet.pitch);
        const fx = -Math.sin(jet.heading) * cosP;
        const fy = Math.sin(jet.pitch);
        const fz = -Math.cos(jet.heading) * cosP;

        const b = bullets[bulletCursor];
        bulletCursor = (bulletCursor + 1) % BULLET_COUNT;
        b.isShell = false;
        b.isRocket = true;
        b.isHoming = true;
        b.isSniper = false;
        b.isShotgun = false;
        b.isEnemySpear = false;
        b.isEnemyBullet = false;
        b.enemyDmg = 0;
        b.targetRef = fighterLockedTarget;
        b.mesh.material = missileProjMat;
        b.mesh.scale.setScalar(2.4);
        b.mesh.position.set(jet.x + fx * 4.2, jet.y + 1.1 + fy * 4.2, jet.z + fz * 4.2);
        const spd = Math.max(95, Math.abs(jet.airSpeed) + 60);
        b.vx = fx * spd;
        b.vy = fy * spd;
        b.vz = fz * spd;
        b.life = 3.2;
        b.mesh.visible = true;

        playRocketLaunchSound();
      }

      function fireTankCannon() {
        if (!activeVehicle || activeVehicle.type !== 'tank' || tankCooldown > 0) return;
        const tank = activeVehicle;
        tankCooldown = 0.65;
        tank.barrelRecoil = 0.55;

        const worldTurretHeading = tank.heading + tank.turretYaw;
        const ax = -Math.sin(worldTurretHeading);
        const az = -Math.cos(worldTurretHeading);

        const muzzleX = tank.x + ax * 4.5;
        const muzzleY = tank.y + 1.85;
        const muzzleZ = tank.z + az * 4.5;

        const b = bullets[bulletCursor];
        bulletCursor = (bulletCursor + 1) % BULLET_COUNT;
        b.isShell = true;
        b.isRocket = false;
        b.isHoming = false;
        b.isSniper = false;
        b.isShotgun = false;
        b.isEnemySpear = false;
        b.isEnemyBullet = false;
        b.enemyDmg = 0;
        b.targetRef = null;
        b.mesh.material = shellMat;
        b.mesh.scale.setScalar(2.4);
        b.mesh.position.set(muzzleX, muzzleY, muzzleZ);
        b.vx = ax * 76;
        b.vy = -1.2;
        b.vz = az * 76;
        b.life = 1.8;
        b.mesh.visible = true;

        for (let p = 0; p < 10; p++) {
          spawnParticle(
            muzzleX,
            muzzleY,
            muzzleZ,
            ax * (5 + Math.random() * 5) + (Math.random() - 0.5) * 3,
            1.2 + Math.random() * 2,
            az * (5 + Math.random() * 5) + (Math.random() - 0.5) * 3,
            p % 2 === 0 ? 0xfef08a : 0xe2e8f0,
            0.35,
            0.7,
            2.1
          );
        }
        playCannonFireSound();
      }

      function triggerExplosion(ex, ey, ez, skipVehicle = null, fromPlayerWeapon = false) {
        playExplosionSound();
        const actorPos = activeVehicle || footState;
        const distToCam = Math.hypot(actorPos.x - ex, (actorPos.y || 0) - ey, actorPos.z - ez);
        if (distToCam < 95) {
          camShake = Math.max(camShake, (1 - distToCam / 95) * 1.25);
        }

        const sw = shockwavePool[shockCursor];
        shockCursor = (shockCursor + 1) % shockwavePool.length;
        sw.mesh.position.set(ex, Math.max(0.12, ey + 0.12), ez);
        sw.mesh.scale.setScalar(0.8);
        sw.life = sw.maxLife;
        sw.mat.opacity = 0.9;
        sw.mesh.visible = true;

        const burstCount = qualityConfig.explosionParticles;
        const smokeCutoff = Math.floor(burstCount * 0.65);
        for (let p = 0; p < burstCount; p++) {
          const ang = Math.random() * Math.PI * 2;
          const spd = 2 + Math.random() * 11;
          const isSmoke = p > smokeCutoff;
          spawnParticle(
            ex + (Math.random() - 0.5) * 1.4,
            ey + 0.6,
            ez + (Math.random() - 0.5) * 1.4,
            Math.cos(ang) * spd,
            3 + Math.random() * 7,
            Math.sin(ang) * spd,
            isSmoke ? 0x334155 : p % 2 === 0 ? 0xf97316 : 0xfacc15,
            isSmoke ? 0.85 : 0.5,
            isSmoke ? 1.2 : 1.0,
            isSmoke ? 3.5 : 2.6
          );
        }

        let blastCrimeMin = 0;
        const applyBlast = (veh, isAuthority = false) => {
          if (veh.active === false) return;
          const dx = veh.x - ex;
          const dy = (veh.y !== undefined ? veh.y : 0.5) - ey;
          const dz = veh.z - ez;
          const d = Math.hypot(dx, dy, dz);
          if (d < 15.0) {
            veh.disabledTimer = 11.0;
            veh.hp = veh.maxHp || 4;
            const nx = dx / (d || 1);
            const nz = dz / (d || 1);
            const push = (1 - d / 15.0) * 8.5;
            veh.x += nx * push * 0.45;
            veh.z += nz * push * 0.45;
            if (veh.y === undefined) veh.root.position.set(veh.x, 0.05, veh.z);
            if (fromPlayerWeapon) {
              blastCrimeMin = Math.max(blastCrimeMin, isAuthority ? 4 : 2);
            }
          }
        };
        for (let i = 0; i < trafficCars.length; i++) applyBlast(trafficCars[i], false);
        for (let i = 0; i < policeCars.length; i++) applyBlast(policeCars[i], true);
        for (let i = 0; i < armyTrucks.length; i++) applyBlast(armyTrucks[i], true);
        for (let i = 0; i < armyChoppers.length; i++) applyBlast(armyChoppers[i], true);
        for (let i = 0; i < armyJets.length; i++) applyBlast(armyJets[i], true);

        for (let i = 0; i < pedestrians.length; i++) {
          const ped = pedestrians[i];
          if (ped.active && ped.disabledTimer <= 0 && Math.hypot(ped.x - ex, ped.z - ez) < 14 && ey < 10) {
            ped.disabledTimer = 14.0;
            ped.hp = 2;
            if (fromPlayerWeapon) blastCrimeMin = Math.max(blastCrimeMin, 2);
          }
        }
        for (let i = 0; i < policeOfficers.length; i++) {
          const cop = policeOfficers[i];
          if (cop.active && cop.disabledTimer <= 0 && Math.hypot(cop.x - ex, cop.z - ez) < 14 && ey < 10) {
            cop.disabledTimer = 12.0;
            cop.hp = cop.maxHp;
            if (fromPlayerWeapon) blastCrimeMin = Math.max(blastCrimeMin, 4);
          }
        }
        for (let i = 0; i < armySoldiers.length; i++) {
          const sol = armySoldiers[i];
          if (sol.active && sol.disabledTimer <= 0 && Math.hypot(sol.x - ex, sol.z - ez) < 14 && ey < 10) {
            sol.disabledTimer = 12.0;
            sol.hp = sol.maxHp;
            if (fromPlayerWeapon) blastCrimeMin = Math.max(blastCrimeMin, 6);
          }
        }

        for (let i = 0; i < vehicles.length; i++) {
          const v = vehicles[i];
          if (v === skipVehicle || v.destroyed) continue;
          const d = Math.hypot(v.x - ex, (v.y || 0) - ey, v.z - ez);
          if (d < 13.5) {
            const falloff = 1 - d / 13.5;
            applyVehicleDamage(v, 95 * falloff, { skipExplosion: true });
            if (fromPlayerWeapon) blastCrimeMin = Math.max(blastCrimeMin, 2);
          }
        }

        if (blastCrimeMin > 0) {
          registerCrime(blastCrimeMin, 1, true);
        }

        for (let i = 0; i < dinosaurs.length; i++) {
          const dino = dinosaurs[i];
          if (dino.disabledTimer <= 0 && Math.hypot(dino.x - ex, dino.z - ez) < 16 && ey < 12) {
            dino.disabledTimer = 12.0;
            dino.hp = dino.maxHp;
          }
        }
        for (let i = 0; i < lions.length; i++) {
          const lion = lions[i];
          if (lion.disabledTimer <= 0 && Math.hypot(lion.x - ex, lion.z - ez) < 15 && ey < 12) {
            lion.disabledTimer = 12.0;
            lion.hp = lion.maxHp;
          }
        }
        for (let i = 0; i < tribeNpcs.length; i++) {
          const npc = tribeNpcs[i];
          if (npc.disabledTimer <= 0 && Math.hypot(npc.x - ex, npc.z - ez) < 15 && ey < 12) {
            npc.disabledTimer = 14.0;
            npc.hp = 3;
          }
        }
      }

      const _camDesiredPos = new THREE.Vector3();
      const _camDesiredTarget = new THREE.Vector3();
      const _camCurrentTarget = new THREE.Vector3(SPAWN.x, 1.5, SPAWN.z - 6.5);
      const _projVec = new THREE.Vector3();
      camera.position.set(SPAWN.x, 4.8, SPAWN.z + 10.2);
      camera.lookAt(_camCurrentTarget);

      function updateFighterLockOn(jet) {
        const fx = -Math.sin(jet.heading) * Math.cos(jet.pitch);
        const fy = Math.sin(jet.pitch);
        const fz = -Math.cos(jet.heading) * Math.cos(jet.pitch);
        let best = null;
        let bestScore = -1;
        const evalCandidate = (t) => {
          if (t.active === false || t.disabledTimer > 0) return;
          const targetY = t.y !== undefined ? t.y : 1.0;
          const dx = t.x - jet.x;
          const dy = targetY - jet.y;
          const dz = t.z - jet.z;
          const dist = Math.hypot(dx, dy, dz);
          if (dist < 14 || dist > 320) return;
          const dot = (dx * fx + dy * fy + dz * fz) / dist;
          if (dot > 0.72) {
            const score = dot * 2 - dist / 320;
            if (score > bestScore) {
              bestScore = score;
              best = t;
            }
          }
        };
        for (let i = 0; i < armyChoppers.length; i++) evalCandidate(armyChoppers[i]);
        for (let i = 0; i < armyJets.length; i++) evalCandidate(armyJets[i]);
        for (let i = 0; i < armyTrucks.length; i++) evalCandidate(armyTrucks[i]);
        for (let i = 0; i < policeCars.length; i++) evalCandidate(policeCars[i]);
        for (let i = 0; i < trafficCars.length; i++) {
          if (trafficCars[i].active) evalCandidate(trafficCars[i]);
        }
        for (let i = 0; i < alienShips.length; i++) evalCandidate(alienShips[i]);
        fighterLockedTarget = best;
        if (best) {
          _projVec.set(best.x, best.y !== undefined ? best.y : 1.2, best.z).project(camera);
          if (_projVec.z < 1) {
            const sx = (_projVec.x * 0.5 + 0.5) * window.innerWidth;
            const sy = (-_projVec.y * 0.5 + 0.5) * window.innerHeight;
            lockonHudEl.style.left = `${sx}px`;
            lockonHudEl.style.top = `${sy}px`;
            lockonHudEl.classList.add('active');
            return;
          }
        }
        lockonHudEl.classList.remove('active');
      }

      function updateAirplaneVehicle(v, isDriving, dt) {
        const activeDrive = isDriving && !v.destroyed;
        const throttleInput = activeDrive
          ? (keys['KeyW'] || touchState.gas ? 1 : 0) - (keys['KeyS'] || touchState.brake ? 1 : 0)
          : 0;
        const pitchInput = activeDrive
          ? (keys['ArrowUp'] || keys['KeyE'] || touchState.climb ? 1 : 0) -
            (keys['ArrowDown'] || keys['KeyQ'] || touchState.descend ? 1 : 0)
          : 0;
        const keyTurn =
          (keys['KeyA'] || keys['ArrowLeft'] ? 1 : 0) - (keys['KeyD'] || keys['ArrowRight'] ? 1 : 0);
        const turnInput = activeDrive
          ? keyTurn !== 0
            ? keyTurn
            : -touchState.joyX
          : 0;

        if (activeDrive) {
          v.throttle = THREE.MathUtils.clamp(v.throttle + throttleInput * 0.75 * dt, 0, 1);
          if (throttleInput < 0 && v.grounded && v.airSpeed < 10) {
            v.airSpeed -= 18 * dt;
          } else {
            const targetSpd = v.throttle * v.spec.maxSpeed;
            v.airSpeed = THREE.MathUtils.damp(v.airSpeed, targetSpd, throttleInput !== 0 ? 2.0 : 0.7, dt);
          }
          v.airSpeed = THREE.MathUtils.clamp(v.airSpeed, -6, v.spec.maxSpeed);
        } else {
          v.throttle = THREE.MathUtils.damp(v.throttle, 0, 2.5, dt);
          v.airSpeed *= Math.exp(-0.9 * dt);
        }

        const speedAbs = Math.abs(v.airSpeed);
        if (activeDrive && (speedAbs > 1.2 || !v.grounded)) {
          const turnAuthority = v.grounded
            ? THREE.MathUtils.clamp(speedAbs / 10, 0.32, 1.0)
            : 1.0;
          v.heading += turnInput * v.spec.turnRate * turnAuthority * dt;
        }

        const maxPitch = v.spec.isFighter ? 0.78 : 0.62;
        let targetPitch = 0;
        if (!v.grounded) {
          targetPitch = THREE.MathUtils.clamp(v.pitch + pitchInput * (v.spec.isFighter ? 1.45 : 1.15) * dt, -0.64, maxPitch);
          if (pitchInput === 0) targetPitch = THREE.MathUtils.damp(v.pitch, 0.02, 0.6, dt);
        } else if (activeDrive && pitchInput > 0 && v.airSpeed > 14) {
          targetPitch = THREE.MathUtils.clamp(v.pitch + pitchInput * 0.9 * dt, 0, 0.45);
        } else {
          targetPitch = THREE.MathUtils.damp(v.pitch, 0, 6, dt);
        }
        v.pitch = targetPitch;

        const targetRoll = !v.grounded ? turnInput * (v.spec.isFighter ? 0.74 : 0.52) : 0;
        v.roll = THREE.MathUtils.damp(v.roll, targetRoll, 5.5, dt);

        if (v.grounded && activeDrive && v.airSpeed > 20 && (pitchInput > 0 || v.airSpeed > 34)) {
          v.grounded = false;
          v.vy = Math.max(5.0, v.airSpeed * Math.sin(Math.max(0.2, v.pitch)));
        }

        const cosP = Math.cos(v.pitch);
        const fx = -Math.sin(v.heading) * cosP;
        const fz = -Math.cos(v.heading) * cosP;
        v.vx = fx * v.airSpeed;
        v.vz = fz * v.airSpeed;

        const maxCeiling = v.spec.isFighter ? 940 : 860;
        if (!v.grounded) {
          const liftVy = v.airSpeed * Math.sin(v.pitch);
          const inSpaceHoverAssist = (v.type === 'fighter' || v.spec.isPlane) && v.y > 410;
          const stallSink = !inSpaceHoverAssist && v.airSpeed < 16 ? (16 - v.airSpeed) * 0.65 : 0;
          v.vy = THREE.MathUtils.damp(v.vy, liftVy - stallSink, 5.5, dt);
          v.y += v.vy * dt;
          if (v.y > maxCeiling) {
            v.y = maxCeiling;
            v.vy = Math.min(0, v.vy);
            v.pitch = Math.min(0, v.pitch);
          }
        }

        v.x = THREE.MathUtils.clamp(v.x + v.vx * dt, -3900, 3900);
        v.z = THREE.MathUtils.clamp(v.z + v.vz * dt, -3900, 3900);
        resolvePointCollisions(v, v.spec.radius);

        const currG = sampleGroundBridgeRamp(v.x, v.z, v.y);
        if (v.y <= currG.surfaceY + 0.04) {
          const impactVy = -v.vy;
          v.y = currG.surfaceY;
          v.vy = 0;
          v.grounded = true;
          v.pitch = Math.max(0, v.pitch * 0.5);
          if (impactVy > 22 && !v.destroyed) {
            applyVehicleDamage(v, (impactVy - 18) * 3.8);
          }
        }

        const propRpm = activeDrive ? 8 + v.throttle * 34 : speedAbs * 0.5;
        v.propSpin += propRpm * dt;
        if (v.propGroup) v.propGroup.rotation.z = v.propSpin;
        if (v.afterburners) {
          const showBurn = activeDrive && v.throttle > 0.25;
          v.afterburners.forEach((f) => {
            f.visible = showBurn;
            if (showBurn) f.scale.set(1, 0.7 + v.throttle * 0.9 + Math.random() * 0.3, 1);
          });
        }
        if (v.gearMeshes) {
          const showGear = v.y < 8;
          v.gearMeshes.forEach((g) => (g.visible = showGear));
        }

        v.wheelSpin -= (v.airSpeed * dt) / v.spec.wheelRadius;
        for (let i = 0; i < v.wheels.length; i++) {
          v.wheels[i].spinGroup.rotation.x = v.wheelSpin;
        }
      }

      function updateSpaceRocketVehicle(v, isDriving, dt) {
        const activeDrive = isDriving && !v.destroyed;
        const fwdInput = activeDrive
          ? (keys['KeyW'] || keys['ArrowUp'] || touchState.gas ? 1 : 0) -
            (keys['KeyS'] || keys['ArrowDown'] || touchState.brake ? 1 : 0)
          : 0;
        const keyTurnR =
          (keys['KeyA'] || keys['ArrowLeft'] ? 1 : 0) - (keys['KeyD'] || keys['ArrowRight'] ? 1 : 0);
        const strafeTurn = activeDrive
          ? keyTurnR !== 0
            ? keyTurnR
            : -touchState.joyX
          : 0;
        const thrustInput = activeDrive
          ? (keys['KeyE'] || touchState.climb ? 1 : 0) - (keys['KeyQ'] || touchState.descend ? 1 : 0)
          : 0;

        if (activeDrive) {
          if (thrustInput > 0) {
            v.grounded = false;
            v.vy = THREE.MathUtils.damp(v.vy, 76, 1.9, dt);
          } else if (thrustInput < 0) {
            v.vy = THREE.MathUtils.damp(v.vy, -36, 3.0, dt);
          } else if (!v.grounded) {
            const targetSink = v.y > 330 ? 0 : -10;
            v.vy = THREE.MathUtils.damp(v.vy, targetSink, 2.2, dt);
          }

          v.heading += strafeTurn * v.spec.turnRate * dt;
          if (!v.grounded) {
            const fx = -Math.sin(v.heading);
            const fz = -Math.cos(v.heading);
            v.vx = THREE.MathUtils.damp(v.vx, fx * fwdInput * 44, 2.8, dt);
            v.vz = THREE.MathUtils.damp(v.vz, fz * fwdInput * 44, 2.8, dt);
          } else {
            v.vx *= Math.exp(-4 * dt);
            v.vz *= Math.exp(-4 * dt);
          }
        } else {
          v.vx *= Math.exp(-2 * dt);
          v.vz *= Math.exp(-2 * dt);
          if (!v.grounded) v.vy -= 14 * dt;
        }

        v.x = THREE.MathUtils.clamp(v.x + v.vx * dt, -3900, 3900);
        v.z = THREE.MathUtils.clamp(v.z + v.vz * dt, -3900, 3900);
        v.y = Math.min(940, v.y + v.vy * dt);

        const currG = sampleGroundBridgeRamp(v.x, v.z, v.y);
        if (v.y <= currG.surfaceY) {
          const impactVy = -v.vy;
          v.y = currG.surfaceY;
          v.vy = 0;
          v.vx = 0;
          v.vz = 0;
          v.grounded = true;
          if (impactVy > 28 && !v.destroyed) {
            applyVehicleDamage(v, (impactVy - 25) * 3.0);
          }
        } else {
          v.grounded = false;
        }

        v.pitch = THREE.MathUtils.damp(v.pitch, !v.grounded ? -fwdInput * 0.24 : 0, 5, dt);
        v.roll = THREE.MathUtils.damp(v.roll, !v.grounded ? strafeTurn * 0.2 : 0, 5, dt);

        if (v.rocketFlame) {
          const firing = activeDrive && thrustInput > 0;
          v.rocketFlame.visible = firing;
          if (firing) {
            v.rocketFlame.scale.set(
              1 + Math.random() * 0.16,
              0.85 + Math.random() * 0.45,
              1 + Math.random() * 0.16
            );
            if (Math.random() < 0.7) {
              spawnParticle(
                v.x + (Math.random() - 0.5) * 2.2,
                v.y - 1.5,
                v.z + (Math.random() - 0.5) * 2.2,
                (Math.random() - 0.5) * 8,
                -10 - Math.random() * 8,
                (Math.random() - 0.5) * 8,
                Math.random() < 0.5 ? 0xf97316 : 0xe2e8f0,
                0.55,
                1.6,
                4.2
              );
            }
          }
        }
      }

      function updateTrainVehicle(v, isDriving, dt) {
        const spec = v.trackSpec || EARTH_TRACK_SPEC;
        const P = spec.perimeter;
        const activeDrive = isDriving && !v.destroyed;
        const throttleInput = activeDrive
          ? (keys['KeyW'] || keys['ArrowUp'] || touchState.gas ? 1 : 0) -
            (keys['KeyS'] || keys['ArrowDown'] || touchState.brake ? 1 : 0)
          : 0;

        if (v.destroyed) {
          v.trainSpeed = THREE.MathUtils.damp(v.trainSpeed, 0, 2.5, dt);
        } else if (activeDrive) {
          if (throttleInput !== 0) {
            v.trainSpeed = THREE.MathUtils.clamp(
              v.trainSpeed + throttleInput * v.spec.accel * dt,
              -v.spec.maxReverse,
              v.spec.maxSpeed
            );
          } else {
            v.trainSpeed = THREE.MathUtils.damp(v.trainSpeed, 0, 0.7, dt);
          }
        } else {
          const cruiseSpd = v.defaultTrainSpeed !== undefined ? v.defaultTrainSpeed : 17.0;
          v.trainSpeed = THREE.MathUtils.damp(v.trainSpeed, cruiseSpd, 1.2, dt);
        }

        v.trackS = ((v.trackS + v.trainSpeed * dt) % P + P) % P;
        const tp = sampleTrackSpecAt(spec, v.trackS);
        v.x = tp.x;
        v.y = spec.y;
        v.z = tp.z;
        v.heading = tp.heading;
        v.vx = tp.fx * v.trainSpeed;
        v.vz = tp.fz * v.trainSpeed;
        v.grounded = true;

        v.wheelSpin -= (v.trainSpeed * dt) / v.spec.wheelRadius;
        for (let i = 0; i < v.wheels.length; i++) {
          v.wheels[i].spinGroup.rotation.x = v.wheelSpin;
        }

        if (v.coaches) {
          for (let c = 0; c < v.coaches.length; c++) {
            const coach = v.coaches[c];
            const cp = sampleTrackSpecAt(spec, v.trackS - coach.distBehind);
            coach.x = cp.x;
            coach.z = cp.z;
            coach.heading = cp.heading;
            coach.mesh.visible = v.root.visible;
            coach.mesh.position.set(cp.x, spec.y, cp.z);
            coach.mesh.rotation.set(0, cp.heading, 0);
          }
        }

        const checkTrainBlock = (blk) => {
          if (blk.disabledTimer > 0) return;
          const dx = blk.x - v.x;
          const dz = blk.z - v.z;
          const d = Math.hypot(dx, dz);
          if (d < 5.6) {
            const nx = dx / (d || 1);
            const nz = dz / (d || 1);
            blk.x += nx * (5.8 - d);
            blk.z += nz * (5.8 - d);
            blk.disabledTimer = 6.0;
            playBumpSound(14);
          }
        };
        for (let i = 0; i < trafficCars.length; i++) {
          if (trafficCars[i].active) checkTrainBlock(trafficCars[i]);
        }
        for (let i = 0; i < policeCars.length; i++) {
          if (policeCars[i].active) checkTrainBlock(policeCars[i]);
        }
        for (let i = 0; i < armyTrucks.length; i++) {
          if (armyTrucks[i].active) checkTrainBlock(armyTrucks[i]);
        }
      }

      function updateHelicopterVehicle(v, isDriving, dt) {
        const activeDrive = isDriving && !v.destroyed;
        const fwdInput = activeDrive
          ? (keys['KeyW'] || keys['ArrowUp'] || touchState.gas ? 1 : 0) -
            (keys['KeyS'] || keys['ArrowDown'] || touchState.brake ? 1 : 0)
          : 0;
        const keyTurnH =
          (keys['KeyA'] || keys['ArrowLeft'] ? 1 : 0) - (keys['KeyD'] || keys['ArrowRight'] ? 1 : 0);
        const turnInput = activeDrive
          ? keyTurnH !== 0
            ? keyTurnH
            : -touchState.joyX
          : 0;
        const climbInput = activeDrive
          ? (keys['KeyE'] || touchState.climb ? 1 : 0) - (keys['KeyQ'] || touchState.descend ? 1 : 0)
          : 0;

        const targetRotor = activeDrive ? 24 + (climbInput > 0 ? 10 : 0) : 0;
        v.rotorSpeed = THREE.MathUtils.damp(v.rotorSpeed, targetRotor, 2.8, dt);
        v.rotorSpin += v.rotorSpeed * dt;
        if (v.mainRotorGroup) v.mainRotorGroup.rotation.y = v.rotorSpin;
        if (v.tailRotorGroup) v.tailRotorGroup.rotation.x = v.rotorSpin * 1.6;

        if (activeDrive) {
          v.heading += turnInput * v.spec.turnRate * dt;
          const fx = -Math.sin(v.heading);
          const fz = -Math.cos(v.heading);

          if (!v.grounded || climbInput > 0 || Math.abs(fwdInput) > 0) {
            const targetVx = fx * fwdInput * v.spec.maxSpeed;
            const targetVz = fz * fwdInput * v.spec.maxSpeed;
            v.vx = THREE.MathUtils.damp(v.vx, targetVx, 3.2, dt);
            v.vz = THREE.MathUtils.damp(v.vz, targetVz, 3.2, dt);
          }

          if (climbInput > 0) {
            v.grounded = false;
            v.vy = THREE.MathUtils.damp(v.vy, 19, 4.5, dt);
          } else if (climbInput < 0) {
            v.vy = THREE.MathUtils.damp(v.vy, -17, 4.5, dt);
          } else if (!v.grounded) {
            v.vy = THREE.MathUtils.damp(v.vy, 0, 5.5, dt);
          }
        } else {
          v.vx *= Math.exp(-1.5 * dt);
          v.vz *= Math.exp(-1.5 * dt);
          if (!v.grounded) v.vy -= 14 * dt;
        }

        v.x = THREE.MathUtils.clamp(v.x + v.vx * dt, -3900, 3900);
        v.z = THREE.MathUtils.clamp(v.z + v.vz * dt, -3900, 3900);
        v.y = Math.min(840, v.y + v.vy * dt);
        resolvePointCollisions(v, v.spec.radius);

        const currG = sampleGroundBridgeRamp(v.x, v.z, v.y);
        if (v.y <= currG.surfaceY) {
          const impactVy = -v.vy;
          v.y = currG.surfaceY;
          v.vy = 0;
          v.grounded = true;
          if (impactVy > 22 && !v.destroyed) {
            applyVehicleDamage(v, (impactVy - 18) * 3.5);
          }
          if (!activeDrive || climbInput <= 0) {
            v.vx *= Math.exp(-3.5 * dt);
            v.vz *= Math.exp(-3.5 * dt);
          }
        } else {
          v.grounded = false;
        }

        const targetPitch = !v.grounded ? -fwdInput * 0.24 : 0;
        const targetRoll = !v.grounded ? turnInput * 0.28 : 0;
        v.pitch = THREE.MathUtils.damp(v.pitch, targetPitch, 5.5, dt);
        v.roll = THREE.MathUtils.damp(v.roll, targetRoll, 5.5, dt);
      }

      function updateGroundVehicle(v, isDriving, dt) {
        const activeDrive = isDriving && !v.destroyed;
        const accelInput = activeDrive
          ? (keys['KeyW'] || keys['ArrowUp'] || touchState.gas ? 1 : 0) -
            (keys['KeyS'] || keys['ArrowDown'] || touchState.brake ? 1 : 0)
          : 0;
        const keySteer =
          (keys['KeyA'] || keys['ArrowLeft'] ? 1 : 0) - (keys['KeyD'] || keys['ArrowRight'] ? 1 : 0);
        const steerInput = activeDrive
          ? keySteer !== 0
            ? keySteer
            : -touchState.joyX
          : 0;
        const handbrake =
          activeDrive && v.spec.canDrift && !!(keys['Space'] || touchState.drift);

        const fx = -Math.sin(v.heading);
        const fz = -Math.cos(v.heading);
        const rx = Math.cos(v.heading);
        const rz = -Math.sin(v.heading);

        let forwardVel = v.vx * fx + v.vz * fz;
        let lateralVel = v.vx * rx + v.vz * rz;

        v.steerAngle = THREE.MathUtils.damp(v.steerAngle, steerInput * 0.44, 14, dt);

        const speedMag = Math.hypot(v.vx, v.vz);
        if (
          !v.destroyed &&
          (v.grounded || v.type === 'bicycle') &&
          (speedMag > 0.25 || (Math.abs(steerInput) > 0.05 && (accelInput !== 0 || v.type === 'tank' || v.type === 'bicycle')))
        ) {
          const dirSign = forwardVel < -0.5 ? -1 : 1;
          const speedFactor =
            v.type === 'tank' || v.type === 'bicycle'
              ? 1.0
              : THREE.MathUtils.clamp(0.42 + (speedMag / 14) * 0.58, 0.42, 1.0);
          const turnRate = steerInput * v.spec.turnRate * speedFactor * (handbrake ? 1.38 : 1.0) * dirSign;
          v.heading = wrapAngle(v.heading + turnRate * dt);
        }

        if (v.grounded) {
          if (v.destroyed) {
            forwardVel *= Math.exp(-5.0 * dt);
            lateralVel *= Math.exp(-12.0 * dt);
            v.drifting = false;
          } else {
            if (accelInput > 0) {
              forwardVel += (handbrake ? 14 : v.spec.accel) * dt;
            } else if (accelInput < 0) {
              forwardVel -= (forwardVel > 0.8 ? v.spec.accel * 1.45 : v.spec.accel * 0.65) * dt;
            } else {
              forwardVel *= Math.exp((activeDrive ? -1.35 : -4.2) * dt);
            }
            if (handbrake) forwardVel *= Math.exp(-1.3 * dt);
            forwardVel = THREE.MathUtils.clamp(forwardVel, -v.spec.maxReverse, v.spec.maxSpeed);
            lateralVel *= Math.exp(-(handbrake ? 2.2 : 11.5) * dt);
            v.drifting =
              activeDrive &&
              !!v.spec.canDrift &&
              handbrake &&
              speedMag > 6 &&
              (Math.abs(steerInput) > 0 || Math.abs(lateralVel) > 2.2);
          }
        } else {
          forwardVel *= Math.exp(-0.18 * dt);
          lateralVel *= Math.exp(-0.3 * dt);
          v.drifting = false;
        }

        const nfx = -Math.sin(v.heading);
        const nfz = -Math.cos(v.heading);
        const nrx = Math.cos(v.heading);
        const nrz = -Math.sin(v.heading);
        v.vx = nfx * forwardVel + nrx * lateralVel;
        v.vz = nfz * forwardVel + nrz * lateralVel;

        const prevGround = sampleGroundBridgeRamp(v.x, v.z, v.y);
        v.x = THREE.MathUtils.clamp(v.x + v.vx * dt, -3900, 3900);
        v.z = THREE.MathUtils.clamp(v.z + v.vz * dt, -3900, 3900);

        if (prevGround.onBridge) {
          if (v.x >= SEA_BRIDGE.startX && v.x <= SEA_BRIDGE.endX && Math.abs(v.z - SEA_BRIDGE.z) <= SEA_BRIDGE.halfW + 1) {
            if (Math.abs(v.z - SEA_BRIDGE.z) > SEA_BRIDGE.halfW - 1.2) {
              v.z = SEA_BRIDGE.z + Math.sign(v.z - SEA_BRIDGE.z) * (SEA_BRIDGE.halfW - 1.2);
              v.vz *= -0.4;
            }
          } else if (Math.abs(v.z) > BRIDGE.halfW - 1.2) {
            v.z = Math.sign(v.z) * (BRIDGE.halfW - 1.2);
            v.vz *= -0.4;
          }
        }

        resolvePointCollisions(v, v.spec.radius);
        const currGround = sampleGroundBridgeRamp(v.x, v.z, v.y);

        if (
          v.grounded &&
          prevGround.activeRamp &&
          !currGround.activeRamp &&
          prevGround.surfaceY > 1.2
        ) {
          const r = prevGround.activeRamp;
          const rampSpeed = v.vx * r.dx + v.vz * r.dz;
          if (rampSpeed > 4) {
            v.vy = rampSpeed * (r.height / r.length) * 1.25 + 2.2;
            v.grounded = false;
          }
        }

        if (!v.grounded) {
          v.vy -= 24.0 * dt;
          v.y += v.vy * dt;
          if (v.y <= currGround.surfaceY) {
            const impact = -v.vy;
            v.y = currGround.surfaceY;
            v.vy = 0;
            v.grounded = true;
            if (impact > 5) {
              v.pitch = -0.09;
              if (impact > 24 && !v.destroyed) {
                applyVehicleDamage(v, (impact - 20) * 1.8);
              }
              for (let p = 0; p < 6; p++) {
                spawnParticle(
                  v.x + (Math.random() - 0.5) * 1.5,
                  v.y + 0.15,
                  v.z + (Math.random() - 0.5) * 1.5,
                  (Math.random() - 0.5) * 3.5,
                  1.4 + Math.random() * 1.8,
                  (Math.random() - 0.5) * 3.5,
                  0xd6d3d1,
                  0.42,
                  0.5,
                  1.5
                );
              }
            }
          }
        } else {
          const drop = v.y - currGround.surfaceY;
          if (drop > 0.45) v.grounded = false;
          else v.y = currGround.surfaceY;
        }

        let targetPitch = 0;
        if (v.grounded && currGround.activeRamp) {
          const r = currGround.activeRamp;
          targetPitch = currGround.rampPitch * (nfx * r.dx + nfz * r.dz);
        } else if (!v.grounded) {
          targetPitch = THREE.MathUtils.clamp(v.vy * 0.032, -0.35, 0.42);
        } else {
          targetPitch = -accelInput * (v.type === 'motorcycle' ? 0.065 : 0.025);
        }

        let targetRoll = 0;
        if (v.spec.leanFactor) {
          targetRoll = THREE.MathUtils.clamp(
            steerInput * v.spec.leanFactor * THREE.MathUtils.clamp(speedMag / 10, 0.1, 1.0),
            -0.46,
            0.46
          );
        } else if (v.grounded) {
          targetRoll = THREE.MathUtils.clamp(-lateralVel * 0.015 - steerInput * 0.035, -0.14, 0.14);
        }

        v.pitch = THREE.MathUtils.damp(v.pitch, targetPitch, 9, dt);
        v.roll = THREE.MathUtils.damp(v.roll, targetRoll, 10, dt);

        v.wheelSpin -= (forwardVel * dt) / v.spec.wheelRadius;
        for (let i = 0; i < v.wheels.length; i++) {
          if (v.wheels[i].isFront) v.wheels[i].steerPivot.rotation.y = v.steerAngle;
          v.wheels[i].spinGroup.rotation.x = v.wheelSpin;
        }

        if (v.type === 'bicycle' && v.crankGroup) {
          if (speedMag > 0.2) v.pedalPhase += forwardVel * dt * 1.4;
          v.crankGroup.rotation.x = -v.pedalPhase;
          v.leftLegPivot.rotation.x = Math.sin(v.pedalPhase) * 0.62 - 0.15;
          v.rightLegPivot.rotation.x = Math.sin(v.pedalPhase + Math.PI) * 0.62 - 0.15;
        }

        if (v.type === 'tank' && v.turretGroup) {
          if (activeDrive) {
            const desiredWorldYaw = wrapAngle(v.heading + camOrbit.vehOffsetYaw);
            const relYaw = wrapAngle(desiredWorldYaw - v.heading);
            const diff = wrapAngle(relYaw - v.turretYaw);
            v.turretYaw += THREE.MathUtils.clamp(diff * 6.5 * dt, -3.4 * dt, 3.4 * dt);
          }
          v.turretGroup.rotation.y = v.turretYaw;
          v.barrelRecoil = THREE.MathUtils.damp(v.barrelRecoil, 0, 12, dt);
          v.barrelGroup.position.z = -1.15 + v.barrelRecoil;
        }

        const braking = activeDrive && (accelInput < 0 || handbrake);
        if (v.tailMat) {
          v.tailMat.emissiveIntensity = activeDrive ? (braking ? 3.8 : 2.1) : v.destroyed ? 0 : 0.65;
        }
        if (v.tailGlowLight) {
          v.tailGlowLight.intensity = activeDrive ? (braking ? 2.4 : 1.0) : v.destroyed ? 0 : 0.2;
        }
        if (v.headSpot) {
          v.headSpot.intensity = activeDrive ? 3.4 : v.destroyed ? 0 : 0.4;
        }

        if (v.drifting || (braking && speedMag > 14 && v.grounded && v.type !== 'bicycle')) {
          skidTick += dt;
          if (skidTick > 0.028) {
            skidTick = 0;
            const trackSide = v.type === 'motorcycle' ? [0] : [-0.92, 0.92];
            for (const side of trackSide) {
              const wx = v.x + nrx * side - nfx * 1.3;
              const wz = v.z + nrz * side - nfz * 1.3;
              dropSkidMark(wx, v.y, wz, v.heading);
              spawnParticle(
                wx,
                v.y + 0.16,
                wz,
                (Math.random() - 0.5) * 2.2,
                1.0 + Math.random() * 1.4,
                (Math.random() - 0.5) * 2.2,
                0xe2e8f0,
                0.62,
                0.5,
                2.2
              );
            }
          }
        }
      }

      function updateAllVehicles(dt) {
        tankCooldown = Math.max(0, tankCooldown - dt);
        fighterGunCooldown = Math.max(0, fighterGunCooldown - dt);
        fighterMissileCooldown = Math.max(0, fighterMissileCooldown - dt);
        if (wreckToastTimer > 0) {
          wreckToastTimer -= dt;
          if (wreckToastTimer <= 0 && wreckToastEl) wreckToastEl.classList.remove('show');
        }
        camShake = Math.max(0, camShake - dt * 2.8);

        if (activeVehicle && activeVehicle.type === 'fighter' && !activeVehicle.destroyed) {
          if (isPointerDown && !spawnerOpen && !weaponWheelOpen && fighterGunCooldown <= 0) {
            fireFighterGuns();
          }
          updateFighterLockOn(activeVehicle);
        } else {
          lockonHudEl.classList.remove('active');
        }

        const pActor = activeVehicle || footState;
        const vehCullSq = Math.pow(qualityConfig.buildingCullDist + 45, 2);
        for (let i = vehicles.length - 1; i >= 0; i--) {
          const v = vehicles[i];
          const isDriving = activeVehicle === v;
          if (v.riderGroup) v.riderGroup.visible = isDriving && !v.destroyed;

          if (!isDriving && !v.destroyed) {
            const vdx = v.x - pActor.x;
            const vdz = v.z - pActor.z;
            if (Math.abs(v.y - pActor.y) > 280 || vdx * vdx + vdz * vdz > vehCullSq) {
              v.root.visible = false;
              if (v.spec.isTrain) {
                if (v.coaches) v.coaches.forEach((c) => (c.mesh.visible = false));
                updateTrainVehicle(v, false, dt);
              }
              continue;
            }
          }
          v.root.visible = true;

          if (v.spec.isPlane) updateAirplaneVehicle(v, isDriving, dt);
          else if (v.spec.isRocket) updateSpaceRocketVehicle(v, isDriving, dt);
          else if (v.spec.isTrain) updateTrainVehicle(v, isDriving, dt);
          else if (v.type === 'helicopter') updateHelicopterVehicle(v, isDriving, dt);
          else updateGroundVehicle(v, isDriving, dt);

          // Damage Smoke, Critical Sparks & Wreck Fire/Respawn Lifecycle
          if (v.destroyed) {
            v.wreckTimer -= dt;
            v.burnTick += dt;
            if (v.wreckFireGroup) {
              v.wreckFireGroup.visible = true;
              const flick = 0.85 + Math.random() * 0.45;
              v.wreckFireGroup.scale.set(1, flick, 1);
            }
            if (v.burnTick > 0.14) {
              v.burnTick = 0;
              spawnParticle(
                v.x + (Math.random() - 0.5) * 1.2,
                v.y + 1.15,
                v.z + (Math.random() - 0.5) * 1.2,
                (Math.random() - 0.5) * 1.8,
                2.5 + Math.random() * 2.2,
                (Math.random() - 0.5) * 1.8,
                Math.random() < 0.72 ? 0x1e293b : 0xf97316,
                0.75,
                0.75,
                2.6
              );
            }
            if (v.wreckTimer <= 0) {
              if (v.isSpawned && activeVehicle !== v) {
                vehicles.splice(i, 1);
                disposeVehicleVisual(v);
                continue;
              } else {
                resetVehicleEntity(v);
              }
            }
          } else if (v.hp < v.maxHp * 0.45) {
            v.smokeTick += dt;
            if (v.smokeTick > 0.12) {
              v.smokeTick = 0;
              const critical = v.hp < v.maxHp * 0.25;
              spawnParticle(
                v.x + (Math.random() - 0.5) * 0.8,
                v.y + 0.9,
                v.z + (Math.random() - 0.5) * 0.8,
                (Math.random() - 0.5) * 1.4,
                2.1 + Math.random() * 1.4,
                (Math.random() - 0.5) * 1.4,
                critical && Math.random() < 0.35 ? 0xf97316 : 0x475569,
                0.55,
                0.5,
                1.8
              );
            }
          }

          v.root.position.set(v.x, v.y, v.z);
          v.root.rotation.set(0, v.heading, 0);
          v.body.rotation.set(v.pitch, 0, v.roll);

          if (isDriving) {
            const speedMag = v.spec.isPlane
              ? Math.abs(v.airSpeed)
              : v.spec.isRocket
              ? Math.hypot(v.vx, v.vy, v.vz)
              : Math.hypot(v.vx, v.vz);
            const kmh = speedMag * 3.6;

            const currG = sampleGroundBridgeRamp(v.x, v.z, v.y);
            const heightAboveGround = Math.max(0, v.y - currG.surfaceY);
            contactShadow.position.set(v.x, currG.surfaceY + 0.06, v.z);
            contactShadow.rotation.z = v.heading;
            contactShadow.scale.setScalar(v.spec.isPlane || v.type === 'bus' || v.spec.isRocket ? 2.1 : 1.0);
            contactShadow.material.opacity = THREE.MathUtils.clamp(0.56 - heightAboveGround * 0.015, 0.08, 0.56);

            speedValueEl.textContent = String(Math.round(kmh));
            speedBarEl.style.width = `${Math.min(100, (kmh / (v.spec.maxSpeed * 3.6)) * 100)}%`;

            if (v.spec.isAircraft) {
              const alt = Math.max(0, Math.round(v.y));
              gearReadoutEl.textContent = v.spec.label;
              if (v.y > 320) statusReadoutEl.textContent = `SPACE ${alt}M`;
              else statusReadoutEl.textContent = alt > 2 ? `ALT ${alt}M` : v.spec.isRocket ? 'LAUNCHPAD' : 'RUNWAY';
            } else if (v.spec.isTrain) {
              gearReadoutEl.textContent = v.spec.label;
              statusReadoutEl.textContent = v.trainSpeed < -0.5 ? 'REVERSE' : 'RAIL LOOP';
            } else if (!v.grounded) {
              gearReadoutEl.textContent = v.spec.label;
              statusReadoutEl.textContent = v.type === 'bicycle' ? 'BUNNY HOP' : 'JUMP';
            } else if (v.drifting) {
              gearReadoutEl.textContent = v.spec.label;
              statusReadoutEl.textContent = 'DRIFT';
            } else {
              gearReadoutEl.textContent = v.spec.label;
              statusReadoutEl.textContent = v.type === 'tank' ? 'CANNON' : '';
            }
          }
        }
        if (!activeVehicle) {
          const g = sampleGroundBridgeRamp(footState.x, footState.z, footState.y);
          contactShadow.position.set(footState.x, g.surfaceY + 0.05, footState.z);
          contactShadow.scale.setScalar(0.45);
          contactShadow.material.opacity = 0.4;
        }
      }

      function updateFootPhysics(dt) {
        if (activeVehicle) return;
        fireCooldown = Math.max(0, fireCooldown - dt);
        if (
          isPointerDown &&
          !spawnerOpen &&
          !weaponWheelOpen &&
          activeWeapon === 'rifle' &&
          fireCooldown <= 0
        ) {
          fireWeapon();
        }
        if (footState.recoilTimer > 0) {
          footState.recoilTimer -= dt;
          if (footState.recoilTimer <= 0) muzzleFlash.visible = false;
        }

        const keyZ =
          (keys['KeyW'] || keys['ArrowUp'] || touchState.gas ? 1 : 0) -
          (keys['KeyS'] || keys['ArrowDown'] || touchState.brake ? 1 : 0);
        const keyX =
          (keys['KeyD'] || keys['ArrowRight'] ? 1 : 0) -
          (keys['KeyA'] || keys['ArrowLeft'] ? 1 : 0);
        const moveZ = keyZ !== 0 ? keyZ : -touchState.joyY;
        const moveX = keyX !== 0 ? keyX : touchState.joyX;

        const isSprinting = !!(keys['ShiftLeft'] || keys['ShiftRight']);
        const moveSpeed = isSprinting ? 12.5 : 8.2;
        footState.camYaw = camOrbit.yaw;

        const isFiringOrAiming =
          footState.recoilTimer > 0 || (isPointerDown && !spawnerOpen && !weaponWheelOpen);

        if (moveX !== 0 || moveZ !== 0) {
          const len = Math.max(1, Math.hypot(moveX, moveZ));
          const fwdInput = moveZ / len;
          const strafeInput = moveX / len;
          const cfx = -Math.sin(camOrbit.yaw);
          const cfz = -Math.cos(camOrbit.yaw);
          const crx = Math.cos(camOrbit.yaw);
          const crz = -Math.sin(camOrbit.yaw);
          const vx = (cfx * fwdInput + crx * strafeInput) * moveSpeed;
          const vz = (cfz * fwdInput + crz * strafeInput) * moveSpeed;
          footState.x += vx * dt;
          footState.z += vz * dt;
          footState.speed = moveSpeed * Math.min(1, Math.hypot(moveX, moveZ));
          const targetHeading = isFiringOrAiming ? camOrbit.yaw : Math.atan2(-vx, -vz);
          footState.heading = dampAngle(footState.heading, targetHeading, 14, dt);
          footState.stride += dt * (isSprinting ? 14 : 10);
        } else {
          footState.speed = 0;
          if (isFiringOrAiming) {
            footState.heading = dampAngle(footState.heading, camOrbit.yaw, 16, dt);
          }
        }

        footState.x = THREE.MathUtils.clamp(footState.x, -3900, 3900);
        footState.z = THREE.MathUtils.clamp(footState.z, -3900, 3900);
        resolvePointCollisions(footState, 0.55);

        let groundY = sampleGroundBridgeRamp(footState.x, footState.z, footState.y).surfaceY;

        // Rideable Train Flatbed Cargo Car Carry Logic (Earth & All Space Planet Trains)
        for (let ti = 0; ti < trainsList.length; ti++) {
          const tr = trainsList[ti];
          if (!tr || !tr.coaches || !tr.trackSpec) continue;
          if (Math.abs(footState.y - tr.trackSpec.y) > 4.2) continue;
          const flat = tr.coaches[1];
          if (flat && flat.x !== undefined) {
            const dx = footState.x - flat.x;
            const dz = footState.z - flat.z;
            const ch = flat.heading;
            const localX = dx * Math.cos(ch) - dz * Math.sin(ch);
            const localZ = dx * Math.sin(ch) + dz * Math.cos(ch);
            if (Math.abs(localX) <= 1.75 && Math.abs(localZ) <= 4.55) {
              groundY = Math.max(groundY, tr.trackSpec.y + 1.4);
              const tp = sampleTrackSpecAt(tr.trackSpec, tr.trackS - flat.distBehind);
              footState.x += tp.fx * tr.trainSpeed * dt;
              footState.z += tp.fz * tr.trainSpeed * dt;
              break;
            }
          }
        }

        // Smooth foot jump/fall physics (Spacebar or Mobile Touch JUMP button)
        if ((keys['Space'] || touchState.drift) && Math.abs(footState.y - groundY) < 0.12) {
          footState.vy = 8.4;
        }
        if (footState.y > groundY + 0.08 || footState.vy > 0) {
          footState.vy -= 22.0 * dt;
          footState.y += footState.vy * dt;
          if (footState.y <= groundY) {
            footState.y = groundY;
            footState.vy = 0;
          }
        } else {
          footState.y = groundY;
          footState.vy = 0;
        }

        const swing = footState.speed > 0 ? Math.sin(footState.stride) * 0.65 : 0;
        leftLeg.rotation.x = swing;
        rightLeg.rotation.x = -swing;

        if (activeWeapon === 'rifle' || activeWeapon === 'shotgun' || activeWeapon === 'sniper') {
          leftArmPivot.rotation.set(Math.PI * 0.42, 0, 0.48);
          rightArmPivot.rotation.set(Math.PI * 0.48 + (footState.recoilTimer > 0 ? 0.14 : 0), 0, 0);
        } else if (activeWeapon === 'rocket') {
          leftArmPivot.rotation.set(Math.PI * 0.46, 0, 0.42);
          rightArmPivot.rotation.set(Math.PI * 0.56 + (footState.recoilTimer > 0 ? 0.3 : 0), 0, 0);
        } else {
          leftArmPivot.rotation.set(-swing * 0.8, 0, 0);
          rightArmPivot.rotation.set(Math.PI * 0.45 + (footState.recoilTimer > 0 ? 0.25 : 0), 0, 0);
        }

        playerGroup.position.set(footState.x, footState.y, footState.z);
        playerGroup.rotation.y = footState.heading;

        const nearV = findNearestVehicle(footState.x, footState.z, footState.y);
        if (nearV) {
          contextPromptEl.innerHTML = `Press <span class="kbd-hint">F</span> to Enter ${nearV.spec.label}`;
          contextPromptEl.classList.add('show');
          touchEnterBtn.classList.add('highlight');
        } else {
          contextPromptEl.classList.remove('show');
          touchEnterBtn.classList.remove('highlight');
        }

        const kmh = Math.round(footState.speed * 3.6);
        speedValueEl.textContent = String(kmh);
        speedBarEl.style.width = `${Math.min(100, (kmh / 50) * 100)}%`;
        gearReadoutEl.textContent = isSprinting && footState.speed > 0 ? 'Sprinting' : 'On Foot';
        statusReadoutEl.textContent = WEAPON_META[activeWeapon].tag;
      }

      function spawnEnemyBullet(sx, sy, sz, tx, ty, tz, speed, dmg, spread = 0.05, scale = 1.1) {
        const dx = tx - sx;
        const dy = ty - sy;
        const dz = tz - sz;
        const dist = Math.hypot(dx, dy, dz) || 1;
        const b = bullets[bulletCursor];
        bulletCursor = (bulletCursor + 1) % BULLET_COUNT;
        b.isShell = false;
        b.isRocket = false;
        b.isHoming = false;
        b.isSniper = false;
        b.isShotgun = false;
        b.isEnemySpear = false;
        b.isEnemyBullet = true;
        b.enemyDmg = dmg;
        b.targetRef = null;
        b.mesh.material = enemyBulletMat;
        b.mesh.scale.setScalar(scale);
        b.mesh.position.set(sx, sy, sz);
        b.vx = (dx / dist + (Math.random() - 0.5) * spread) * speed;
        b.vy = (dy / dist + (Math.random() - 0.5) * spread * 0.5) * speed;
        b.vz = (dz / dist + (Math.random() - 0.5) * spread) * speed;
        b.life = 1.85;
        b.mesh.visible = true;
      }

      function updateTrafficAndPolice(dt, elapsed) {
        const playerPos = activeVehicle || footState;
        const inHighOrbit = playerPos.y > 185;
        const playerSpeed = activeVehicle
          ? Math.hypot(activeVehicle.vx || 0, activeVehicle.vz || 0)
          : footState.speed;

        if (!activeVehicle && wantedLevel === 0 && footHp < 100) {
          footHp = Math.min(100, footHp + dt * 4.5);
          updateVehicleHealthHUD();
        }

        // 1. Score & update City Traffic (mild taps do NOT trigger wanted stars)
        for (let i = 0; i < trafficCars.length; i++) {
          const tc = trafficCars[i];
          const dx = tc.x - playerPos.x;
          const dz = tc.z - playerPos.z;
          tc.distSq = dx * dx + dz * dz;
        }
        trafficIndices.sort((a, b) => trafficCars[a].distSq - trafficCars[b].distSq);

        for (let k = 0; k < trafficIndices.length; k++) {
          const tc = trafficCars[trafficIndices[k]];
          const shouldBeActive =
            !inHighOrbit &&
            k < qualityConfig.activeTrafficCap &&
            tc.distSq <= qualityConfig.trafficRangeSq;
          tc.active = shouldBeActive;
          tc.root.visible = shouldBeActive;
          if (!shouldBeActive) continue;

          if (tc.disabledTimer > 0) {
            tc.disabledTimer -= dt;
            if (Math.random() < 0.16) {
              spawnParticle(tc.x, 1.1, tc.z, 0, 1.8, 0, 0x475569, 0.5, 0.4, 1.3);
            }
            continue;
          }

          const wp = tc.loop[tc.targetWp];
          const dx = wp.x - tc.x;
          const dz = wp.z - tc.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 4.5) {
            tc.targetWp = (tc.targetWp + 1) % tc.loop.length;
          } else {
            const desiredHeading = Math.atan2(-dx, -dz);
            let diff = desiredHeading - tc.heading;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            tc.heading += THREE.MathUtils.clamp(diff * 4.5 * dt, -2.5 * dt, 2.5 * dt);

            const fx = -Math.sin(tc.heading);
            const fz = -Math.cos(tc.heading);

            let moveSpd = tc.speed;
            if (activeVehicle && Math.abs(activeVehicle.y - (tc.y || 0.05)) < 2.2) {
              const pdx = activeVehicle.x - tc.x;
              const pdz = activeVehicle.z - tc.z;
              if (pdx * fx + pdz * fz > 0 && Math.hypot(pdx, pdz) < 9.5) {
                moveSpd *= 0.25;
              }
            }
            tc.x += fx * moveSpd * dt;
            tc.z += fz * moveSpd * dt;
            tc.wheelSpin -= (moveSpd * dt) / 0.34;
          }

          if (
            activeVehicle &&
            !activeVehicle.spec.isTrain &&
            Math.abs(activeVehicle.y - (tc.y || 0.05)) < 2.2
          ) {
            const hitRad = activeVehicle.spec.radius + 1.45;
            const cdx = activeVehicle.x - tc.x;
            const cdz = activeVehicle.z - tc.z;
            const cDist = Math.hypot(cdx, cdz);
            if (cDist < hitRad) {
              const nx = cdx / (cDist || 1);
              const nz = cdz / (cDist || 1);
              const overlap = hitRad - cDist;
              const isHeavy =
                activeVehicle.type === 'tank' ||
                activeVehicle.type === 'bus' ||
                activeVehicle.type === 'armytruck' ||
                activeVehicle.type === 'truck';
              if (isHeavy) {
                tc.x -= nx * overlap * 1.1;
                tc.z -= nz * overlap * 1.1;
                if (playerSpeed > 5) {
                  tc.disabledTimer = 7.0;
                  registerCrime(2, 1, true);
                }
                playBumpSound(14);
              } else {
                if (playerSpeed > 12) applyVehicleDamage(activeVehicle, playerSpeed * 0.3);
                activeVehicle.x += nx * overlap * 0.6;
                activeVehicle.z += nz * overlap * 0.6;
                tc.x -= nx * overlap * 0.4;
                tc.z -= nz * overlap * 0.4;
                activeVehicle.vx = activeVehicle.vx * 0.65 + nx * 6;
                activeVehicle.vz = activeVehicle.vz * 0.65 + nz * 6;
                playBumpSound(10);
                if (playerSpeed > 19) {
                  tc.disabledTimer = 7.0;
                  registerCrime(1, 1, true);
                }
              }
            }
          }

          const tcG = sampleGroundBridgeRamp(tc.x, tc.z, tc.y !== undefined ? tc.y : 0.05);
          tc.y = tcG.surfaceY;
          tc.root.position.set(tc.x, tc.y, tc.z);
          tc.root.rotation.y = tc.heading;
          tc.carWheels.forEach((w) => (w.rotation.x = tc.wheelSpin));
        }

        // 2. City Pedestrians (sidewalk patrol; running them over triggers Wanted Stars)
        for (let i = 0; i < pedestrians.length; i++) {
          const ped = pedestrians[i];
          const dxp = ped.x - playerPos.x;
          const dzp = ped.z - playerPos.z;
          const dSq = dxp * dxp + dzp * dzp;
          const vis = !inHighOrbit && dSq <= qualityConfig.trafficRangeSq;

          if (ped.disabledTimer > 0) {
            ped.disabledTimer -= dt;
            ped.root.visible = vis;
            ped.root.position.set(ped.x, 0.22, ped.z);
            ped.root.rotation.set(Math.PI / 2, ped.heading, 0);
            if (ped.disabledTimer <= 0) {
              ped.hp = 2;
              ped.root.rotation.set(0, ped.heading, 0);
              ped.root.position.y = 0.05;
            }
            continue;
          }

          ped.active = vis;
          ped.root.visible = vis;
          if (!vis) continue;

          if (ped.panicTimer > 0) ped.panicTimer -= dt;
          const dPlayer = Math.sqrt(dSq);

          if (ped.panicTimer > 0 && dPlayer < 35) {
            const awayH = Math.atan2(-(ped.x - playerPos.x), -(ped.z - playerPos.z));
            ped.heading = awayH;
            ped.x += -Math.sin(ped.heading) * 6.2 * dt;
            ped.z += -Math.cos(ped.heading) * 6.2 * dt;
            ped.stride += dt * 11;
          } else {
            const walkSpd = 2.1;
            if (ped.axis === 'z') {
              ped.z += ped.dir * walkSpd * dt;
              if (Math.abs(ped.z - ped.homeZ) > ped.span) ped.dir *= -1;
              ped.heading = ped.dir > 0 ? Math.PI : 0;
            } else {
              ped.x += ped.dir * walkSpd * dt;
              if (Math.abs(ped.x - ped.homeX) > ped.span) ped.dir *= -1;
              ped.heading = ped.dir > 0 ? -Math.PI / 2 : Math.PI / 2;
            }
            ped.stride += dt * 5.5;
          }

          ped.x = THREE.MathUtils.clamp(ped.x, -2600, 2600);
          ped.z = THREE.MathUtils.clamp(ped.z, -2600, 2600);
          resolvePointCollisions(ped, 0.65);

          if (activeVehicle && !activeVehicle.spec.isTrain && activeVehicle.y < 2.2) {
            if (dPlayer < activeVehicle.spec.radius + 0.85 && playerSpeed > 4.2) {
              ped.disabledTimer = 14.0;
              ped.hp = 2;
              playBumpSound(9);
              registerCrime(2, 1, true);
              continue;
            }
          }

          const sw = Math.sin(ped.stride) * 0.55;
          ped.leftLeg.rotation.x = sw;
          ped.rightLeg.rotation.x = -sw;
          ped.leftArm.rotation.x = -sw * 0.6;
          ped.rightArm.rotation.x = sw * 0.6;
          ped.root.position.set(ped.x, 0.05, ped.z);
          ped.root.rotation.set(0, ped.heading, 0);
        }

        // 3. Police & Military Deployment (ONLY when wantedLevel > 0 && policeEnabled)
        let closestChaserDist = Infinity;
        const sirenPhase = Math.floor(elapsed * 8) % 2 === 0;
        const chaseActive = policeEnabled && wantedLevel > 0 && !inHighOrbit;

        if (!policeEnabled && wantedLevel > 0) {
          clearWantedLevel('');
        }

        const targetPoliceCars = !chaseActive
          ? 0
          : wantedLevel >= 5
          ? 4
          : wantedLevel >= 3
          ? 3
          : 2;
        const targetPoliceOfficers = !chaseActive
          ? 0
          : wantedLevel >= 4
          ? 4
          : wantedLevel >= 2
          ? 2
          : 1;
        const militaryActive = chaseActive && wantedLevel >= 6;

        // 3A. Police Interceptor Cruisers (1-5 Stars + support at 6 Stars)
        for (let i = 0; i < policeCars.length; i++) {
          const pc = policeCars[i];
          const shouldDeploy = i < targetPoliceCars;
          if (!shouldDeploy) {
            pc.active = false;
            pc.root.visible = false;
            pc.sirenLight.intensity = 0;
            continue;
          }

          if (!pc.active) {
            deployForceNearPlayer(pc, 54, 78, (i / targetPoliceCars) * Math.PI * 2 + 0.4, 0.05);
          }

          const distToPlayer = Math.hypot(playerPos.x - pc.x, playerPos.z - pc.z);
          if (distToPlayer > 145 && pc.disabledTimer <= 0) {
            deployForceNearPlayer(pc, 58, 80, (i / targetPoliceCars) * Math.PI * 2 + elapsed * 0.3, 0.05);
          }
          if (pc.disabledTimer <= 0 && distToPlayer < closestChaserDist) {
            closestChaserDist = distToPlayer;
          }
          pc.root.visible = true;

          if (pc.disabledTimer > 0) {
            pc.disabledTimer -= dt;
            pc.sirenLight.intensity = 0;
            if (Math.random() < 0.2) {
              spawnParticle(pc.x, 1.2, pc.z, 0, 2.0, 0, 0x334155, 0.55, 0.45, 1.5);
            }
            if (pc.disabledTimer <= 0) {
              deployForceNearPlayer(pc, 60, 82, i * 1.6 + 0.8, 0.05);
            }
            continue;
          }

          const flank = (i % 2 === 0 ? 1 : -1) * 3.0;
          const targetX = playerPos.x + flank;
          const targetZ = playerPos.z - flank;
          const chaseSpeed = Math.min(36, 22 + wantedLevel * 2.6);

          pc.redBeacon.material.emissiveIntensity = sirenPhase ? 4.2 : 0.2;
          pc.blueBeacon.material.emissiveIntensity = sirenPhase ? 0.2 : 4.2;
          pc.sirenLight.color.setHex(sirenPhase ? 0xff1122 : 0x1166ff);
          pc.sirenLight.intensity =
            qualityConfig.allowPolicePointLight && distToPlayer < 110 && playerPos.y < 140 ? 5.2 : 0;

          const dx = targetX - pc.x;
          const dz = targetZ - pc.z;
          let desiredHeading = Math.atan2(-dx, -dz);

          const probeBlocked = (angOffset, distAhead) => {
            const h = pc.heading + angOffset;
            const px = pc.x - Math.sin(h) * distAhead;
            const pz = pc.z - Math.cos(h) * distAhead;
            for (let b = 0; b < colliders.length; b++) {
              const box = colliders[b];
              if (box.maxY !== undefined && box.maxY < 1.2) continue;
              if (
                px > box.minX - 1.8 &&
                px < box.maxX + 1.8 &&
                pz > box.minZ - 1.8 &&
                pz < box.maxZ + 1.8
              ) {
                return true;
              }
            }
            return false;
          };
          if (probeBlocked(0, 7.5)) {
            const leftBlocked = probeBlocked(0.55, 8.5);
            const rightBlocked = probeBlocked(-0.55, 8.5);
            if (!leftBlocked && rightBlocked) desiredHeading = pc.heading + 1.15;
            else if (leftBlocked && !rightBlocked) desiredHeading = pc.heading - 1.15;
            else desiredHeading = pc.heading + (i % 2 === 0 ? 1.35 : -1.35);
          }

          let diff = desiredHeading - pc.heading;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          pc.heading += THREE.MathUtils.clamp(diff * 4.2 * dt, -3.1 * dt, 3.1 * dt);

          const fx = -Math.sin(pc.heading);
          const fz = -Math.cos(pc.heading);
          const moveSpd = distToPlayer < 5.5 && !activeVehicle ? 0 : chaseSpeed;
          pc.x = THREE.MathUtils.clamp(pc.x + fx * moveSpd * dt, -2650, 2650);
          pc.z = THREE.MathUtils.clamp(pc.z + fz * moveSpd * dt, -2650, 2650);
          resolvePointCollisions(pc, 1.65);

          pc.wheelSpin -= (moveSpd * dt) / 0.34;

          if (activeVehicle && !activeVehicle.spec.isTrain && activeVehicle.y < 2.5) {
            const hitRad = activeVehicle.spec.radius + 1.5;
            const cdx = activeVehicle.x - pc.x;
            const cdz = activeVehicle.z - pc.z;
            const cDist = Math.hypot(cdx, cdz);
            if (cDist < hitRad) {
              const nx = cdx / (cDist || 1);
              const nz = cdz / (cDist || 1);
              const overlap = hitRad - cDist;
              if (
                activeVehicle.type === 'tank' ||
                activeVehicle.type === 'bus' ||
                activeVehicle.type === 'armytruck'
              ) {
                pc.x -= nx * overlap * 1.15;
                pc.z -= nz * overlap * 1.15;
                pc.disabledTimer = 8.0;
                registerCrime(3, 1, true);
              } else {
                applyVehicleDamage(activeVehicle, 6.0);
                activeVehicle.x += nx * overlap * 0.55;
                activeVehicle.z += nz * overlap * 0.55;
                pc.x -= nx * overlap * 0.45;
                pc.z -= nz * overlap * 0.45;
                activeVehicle.vx += nx * 8;
                activeVehicle.vz += nz * 8;
                if (playerSpeed > 15) registerCrime(3, 1, false);
              }
              playBumpSound(12);
            }
          }

          pc.root.position.set(pc.x, 0.05, pc.z);
          pc.root.rotation.y = pc.heading;
          pc.carWheels.forEach((w) => (w.rotation.x = pc.wheelSpin));
        }

        // 3B. Armed Police Officers (1-5 Stars) & Heavily Armed Army Soldiers (6 Stars)
        const updateShooterSquad = (squad, maxCount, isMilitary) => {
          for (let i = 0; i < squad.length; i++) {
            const npc = squad[i];
            if (i >= maxCount) {
              npc.active = false;
              npc.root.visible = false;
              continue;
            }
            if (!npc.active) {
              deployForceNearPlayer(
                npc,
                isMilitary ? 32 : 28,
                isMilitary ? 48 : 42,
                (i / maxCount) * Math.PI * 2 + 0.7,
                0.05
              );
            }
            npc.root.visible = true;

            if (npc.disabledTimer > 0) {
              npc.disabledTimer -= dt;
              npc.root.position.set(npc.x, 0.22, npc.z);
              npc.root.rotation.set(Math.PI / 2, npc.heading, 0);
              if (npc.disabledTimer <= 0) {
                deployForceNearPlayer(npc, 32, 48, i * 1.5 + 0.3, 0.05);
                npc.root.rotation.set(0, npc.heading, 0);
              }
              continue;
            }

            const dx = playerPos.x - npc.x;
            const dz = playerPos.z - npc.z;
            const dist = Math.hypot(dx, dz);
            if (dist > 110) {
              deployForceNearPlayer(npc, 32, 46, (i / maxCount) * Math.PI * 2 + elapsed, 0.05);
            }
            if (dist < closestChaserDist) closestChaserDist = dist;

            npc.heading = Math.atan2(-dx, -dz);
            const stopDist = isMilitary ? 16 : 15;
            if (dist > stopDist) {
              const spd = isMilitary ? 8.8 : 7.6;
              npc.x += (dx / (dist || 1)) * spd * dt;
              npc.z += (dz / (dist || 1)) * spd * dt;
              npc.stride += dt * 10;
              resolvePointCollisions(npc, 0.7);
            }

            if (activeVehicle && !activeVehicle.spec.isTrain && activeVehicle.y < 2.3) {
              if (dist < activeVehicle.spec.radius + 0.9 && playerSpeed > 5.0) {
                npc.disabledTimer = 12.0;
                playBumpSound(9);
                registerCrime(isMilitary ? 6 : 4, 1, true);
                continue;
              }
            }

            npc.fireCooldown -= dt;
            if (npc.fireCooldown <= 0 && dist < 58 && playerPos.y < 28) {
              npc.fireCooldown = isMilitary ? 0.65 + Math.random() * 0.25 : 1.25 + Math.random() * 0.45;
              spawnEnemyBullet(
                npc.x - Math.sin(npc.heading) * 0.6,
                1.35,
                npc.z - Math.cos(npc.heading) * 0.6,
                playerPos.x,
                (playerPos.y || 0) + 1.05,
                playerPos.z,
                isMilitary ? 88 : 74,
                isMilitary ? 6 : 4,
                isMilitary ? 0.045 : 0.065,
                isMilitary ? 1.15 : 1.0
              );
              playGunshotSound();
            }

            const swing = dist > stopDist ? Math.sin(npc.stride) * 0.55 : 0;
            npc.leftLeg.rotation.x = swing;
            npc.rightLeg.rotation.x = -swing;
            npc.root.position.set(npc.x, 0.05, npc.z);
            npc.root.rotation.set(0, npc.heading, 0);
          }
        };

        updateShooterSquad(policeOfficers, targetPoliceOfficers, false);
        updateShooterSquad(armySoldiers, militaryActive ? armySoldiers.length : 0, true);

        // 3C. 6-Star Military Army: Armored Army Trucks, Gunship Helicopters & Fighter Jets
        for (let i = 0; i < armyTrucks.length; i++) {
          const tr = armyTrucks[i];
          if (!militaryActive) {
            tr.active = false;
            tr.root.visible = false;
            continue;
          }
          if (!tr.active) {
            deployForceNearPlayer(tr, 60, 84, i * Math.PI + 0.25, 0.05);
          }
          tr.root.visible = true;
          if (tr.disabledTimer > 0) {
            tr.disabledTimer -= dt;
            if (Math.random() < 0.25) {
              spawnParticle(tr.x, 1.8, tr.z, 0, 2.2, 0, 0x334155, 0.6, 0.5, 1.8);
            }
            if (tr.disabledTimer <= 0) {
              deployForceNearPlayer(tr, 64, 88, i * Math.PI + 1.0, 0.05);
            }
            continue;
          }

          const dx = playerPos.x - tr.x;
          const dz = playerPos.z - tr.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 155) {
            deployForceNearPlayer(tr, 62, 85, i * Math.PI + 0.6, 0.05);
          }
          if (dist < closestChaserDist) closestChaserDist = dist;

          const desiredH = Math.atan2(-dx, -dz);
          let diff = desiredH - tr.heading;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          tr.heading += THREE.MathUtils.clamp(diff * 3.0 * dt, -2.2 * dt, 2.2 * dt);

          const spd = dist > 14 ? 23.5 : 0;
          tr.x = THREE.MathUtils.clamp(tr.x - Math.sin(tr.heading) * spd * dt, -2640, 2640);
          tr.z = THREE.MathUtils.clamp(tr.z - Math.cos(tr.heading) * spd * dt, -2640, 2640);
          resolvePointCollisions(tr, 2.4);
          tr.wheelSpin -= (spd * dt) / 0.54;

          tr.turretGroup.rotation.y = desiredH - tr.heading;
          tr.fireCooldown -= dt;
          if (tr.fireCooldown <= 0 && dist < 85 && playerPos.y < 36) {
            tr.fireCooldown = 0.72;
            spawnEnemyBullet(
              tr.x,
              2.65,
              tr.z,
              playerPos.x,
              (playerPos.y || 0) + 1.05,
              playerPos.z,
              96,
              7,
              0.045,
              1.35
            );
            playRifleSound();
          }

          if (activeVehicle && !activeVehicle.spec.isTrain && activeVehicle.y < 2.8) {
            const hitRad = activeVehicle.spec.radius + 2.3;
            const cDist = Math.hypot(activeVehicle.x - tr.x, activeVehicle.z - tr.z);
            if (cDist < hitRad) {
              const nx = (activeVehicle.x - tr.x) / (cDist || 1);
              const nz = (activeVehicle.z - tr.z) / (cDist || 1);
              const overlap = hitRad - cDist;
              applyVehicleDamage(activeVehicle, 9);
              activeVehicle.x += nx * overlap * 0.75;
              activeVehicle.z += nz * overlap * 0.75;
              activeVehicle.vx += nx * 12;
              activeVehicle.vz += nz * 12;
              playBumpSound(14);
            }
          }

          tr.root.position.set(tr.x, 0.05, tr.z);
          tr.root.rotation.y = tr.heading;
          tr.wheels.forEach((w) => (w.rotation.x = tr.wheelSpin));
        }

        for (let i = 0; i < armyChoppers.length; i++) {
          const ch = armyChoppers[i];
          if (!militaryActive) {
            ch.active = false;
            ch.root.visible = false;
            continue;
          }
          if (!ch.active) {
            deployForceNearPlayer(ch, 58, 78, i * Math.PI + 0.9, 26 + i * 6);
          }
          ch.root.visible = true;
          if (ch.disabledTimer > 0) {
            ch.disabledTimer -= dt;
            ch.root.visible = false;
            if (ch.disabledTimer <= 0) {
              deployForceNearPlayer(ch, 68, 90, i * Math.PI + 1.3, 28 + i * 6);
            }
            continue;
          }

          ch.orbitPhase += dt * 0.55;
          const orbitR = 40 + i * 10;
          const tx = playerPos.x + Math.cos(ch.orbitPhase) * orbitR;
          const tz = playerPos.z + Math.sin(ch.orbitPhase) * orbitR;
          const ty = Math.max(24, (playerPos.y || 0) + 18 + i * 5);

          ch.x = THREE.MathUtils.damp(ch.x, tx, 1.8, dt);
          ch.y = THREE.MathUtils.damp(ch.y, ty, 2.2, dt);
          ch.z = THREE.MathUtils.damp(ch.z, tz, 1.8, dt);
          const d = Math.hypot(playerPos.x - ch.x, playerPos.z - ch.z);
          if (d < closestChaserDist) closestChaserDist = d;

          ch.heading = Math.atan2(-(playerPos.x - ch.x), -(playerPos.z - ch.z));
          ch.mainRotor.rotation.y += dt * 22;
          ch.tailRotor.rotation.x += dt * 28;
          ch.root.position.set(ch.x, ch.y, ch.z);
          ch.root.rotation.set(0.16, ch.heading, 0);

          ch.fireCooldown -= dt;
          if (ch.fireCooldown <= 0 && d < 95) {
            ch.fireCooldown = 0.85;
            spawnEnemyBullet(
              ch.x,
              ch.y - 0.3,
              ch.z,
              playerPos.x,
              (playerPos.y || 0) + 1.0,
              playerPos.z,
              105,
              6,
              0.055,
              1.35
            );
            playMinigunSound();
          }
        }

        for (let i = 0; i < armyJets.length; i++) {
          const jet = armyJets[i];
          if (!militaryActive) {
            jet.active = false;
            jet.root.visible = false;
            continue;
          }
          if (!jet.active) {
            deployForceNearPlayer(jet, 130, 170, i * Math.PI + 0.5, 52 + i * 10);
          }
          jet.root.visible = true;
          if (jet.disabledTimer > 0) {
            jet.disabledTimer -= dt;
            jet.root.visible = false;
            if (jet.disabledTimer <= 0) {
              deployForceNearPlayer(jet, 145, 185, i * Math.PI + 1.1, 56 + i * 8);
            }
            continue;
          }

          jet.passAngle += dt * 0.52;
          const sweepR = 115;
          const targetX = playerPos.x + Math.cos(jet.passAngle) * sweepR;
          const targetZ = playerPos.z + Math.sin(jet.passAngle) * sweepR;
          const targetY = Math.max(46, (playerPos.y || 0) + 32 + i * 8);
          const dx = targetX - jet.x;
          const dz = targetZ - jet.z;
          const desiredH = Math.atan2(-dx, -dz);
          let diff = desiredH - jet.heading;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          jet.heading += THREE.MathUtils.clamp(diff * 2.4 * dt, -2.2 * dt, 2.2 * dt);

          const jetSpd = 66;
          jet.x += -Math.sin(jet.heading) * jetSpd * dt;
          jet.z += -Math.cos(jet.heading) * jetSpd * dt;
          jet.y = THREE.MathUtils.damp(jet.y, targetY, 2.0, dt);
          jet.roll = THREE.MathUtils.clamp(-diff * 0.85, -0.65, 0.65);

          const distToPlayer = Math.hypot(playerPos.x - jet.x, playerPos.z - jet.z);
          if (distToPlayer < closestChaserDist) closestChaserDist = distToPlayer;

          jet.root.position.set(jet.x, jet.y, jet.z);
          jet.root.rotation.set(0, jet.heading, jet.roll);

          jet.fireCooldown -= dt;
          if (jet.fireCooldown <= 0 && distToPlayer < 145) {
            jet.fireCooldown = 1.05;
            spawnEnemyBullet(
              jet.x,
              jet.y - 0.6,
              jet.z,
              playerPos.x,
              (playerPos.y || 0) + 1.0,
              playerPos.z,
              125,
              8,
              0.06,
              1.5
            );
            playMinigunSound();
          }
        }

        // 4. Wanted Star Escape Fade (stars drop off if player escapes far away)
        if (wantedLevel > 0) {
          if (closestChaserDist > 92 || inHighOrbit) {
            wantedCooldown -= dt;
            if (wantedCooldown <= 0) {
              wantedLevel = Math.max(0, wantedLevel - 1);
              wantedCooldown = 7.5;
              if (wantedLevel === 0) {
                clearWantedLevel('ESCAPED! WANTED LEVEL CLEARED');
              } else {
                updateWantedHUD();
              }
            }
          } else {
            wantedCooldown = Math.max(wantedCooldown, 6.0);
          }
        }

        if (audioCtx && sfxEnabled && sirenGain) {
          if (wantedLevel > 0 && policeEnabled && closestChaserDist < 130 && playerPos.y < 140) {
            const hi = Math.floor(elapsed * 2.4) % 2 === 0;
            sirenOsc.frequency.setTargetAtTime(hi ? 780 : 580, audioCtx.currentTime, 0.04);
            const prox = THREE.MathUtils.clamp(1 - closestChaserDist / 130, 0.15, 1.0);
            sirenGain.gain.setTargetAtTime(0.032 * prox, audioCtx.currentTime, 0.06);
          } else {
            sirenGain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.08);
          }
        }
      }

      function updateJungleAndSpaceEntities(dt, elapsed) {
        const playerPos = activeVehicle || footState;
        const groundActive = playerPos.y < 210;
        const activeRangeSq = graphicsQuality === 'low' ? 125 * 125 : 240 * 240;

        // 1. Animate Jungle Campfires
        for (let i = 0; i < campFires.length; i++) {
          const cf = campFires[i];
          const flick = 0.88 + 0.24 * Math.sin(elapsed * 13 + cf.phase);
          cf.flameOuter.scale.set(1.0, flick, 1.0);
          cf.flameInner.scale.set(1.0, 0.9 + 0.25 * Math.cos(elapsed * 17 + cf.phase), 1.0);
          if (cf.fireLight) {
            cf.fireLight.intensity = groundActive && playerPos.z > 300 ? 3.8 * flick : 0;
          }
        }

        // 2. Roaming Animated 3D Dinosaurs (Patrol, Predator Roar & Chase, Vehicle/Player Collisions)
        for (let i = 0; i < dinosaurs.length; i++) {
          const dino = dinosaurs[i];
          const dxP = playerPos.x - dino.x;
          const dzP = playerPos.z - dino.z;
          const distSqP = dxP * dxP + dzP * dzP;

          if (!groundActive || distSqP > activeRangeSq) {
            dino.root.visible = false;
            continue;
          }

          if (dino.disabledTimer > 0) {
            dino.disabledTimer -= dt;
            dino.root.visible = true;
            dino.root.rotation.z = Math.PI * 0.48;
            continue;
          }
          dino.root.visible = true;
          dino.root.rotation.z = 0;

          dino.roarCooldown = Math.max(0, dino.roarCooldown - dt);
          dino.attackCooldown = Math.max(0, dino.attackCooldown - dt);
          dino.aggroTimer = Math.max(0, dino.aggroTimer - dt);

          const distP = Math.sqrt(distSqP);
          const chasing =
            playerPos.y < 14 &&
            ((dino.isPredator && distP < 72) || (dino.aggroTimer > 0 && distP < 90));

          if (chasing && dino.roarCooldown <= 0) {
            dino.roarCooldown = 5.5;
            if (distP < 58) playDinoRoarSound();
          }

          let tx = dino.patrolTarget.x;
          let tz = dino.patrolTarget.z;
          if (chasing) {
            tx = playerPos.x;
            tz = playerPos.z;
          } else if (Math.hypot(tx - dino.x, tz - dino.z) < 4) {
            const ang = elapsed * 0.7 + i * 2.1;
            dino.patrolTarget.x = THREE.MathUtils.clamp(dino.homeX + Math.cos(ang) * 44, -850, 850);
            dino.patrolTarget.z = THREE.MathUtils.clamp(dino.homeZ + Math.sin(ang) * 38, 430, 1580);
            tx = dino.patrolTarget.x;
            tz = dino.patrolTarget.z;
          }

          const desiredH = Math.atan2(-(tx - dino.x), -(tz - dino.z));
          let hDiff = desiredH - dino.heading;
          while (hDiff > Math.PI) hDiff -= Math.PI * 2;
          while (hDiff < -Math.PI) hDiff += Math.PI * 2;
          dino.heading += THREE.MathUtils.clamp(hDiff * 3.4 * dt, -2.4 * dt, 2.4 * dt);

          const moveSpd = chasing ? (dino.kind === 'raptor' ? 14.2 : 10.6) : 3.6;
          if (!chasing || distP > (activeVehicle ? activeVehicle.spec.radius + 2.2 : 2.1)) {
            dino.x += -Math.sin(dino.heading) * moveSpd * dt;
            dino.z += -Math.cos(dino.heading) * moveSpd * dt;
            // Keep outside river water channel unless chasing over bridge
            if (Math.abs(dino.z - 835) < 20 && Math.abs(dino.x - 40) > 10) {
              dino.z = dino.z < 835 ? 814 : 856;
            }
          }

          dino.stride += moveSpd * dt * 0.9;
          const sw = Math.sin(dino.stride) * 0.58;
          dino.legBL.rotation.x = sw;
          dino.legBR.rotation.x = -sw;
          if (dino.legFL) dino.legFL.rotation.x = -sw;
          if (dino.legFR) dino.legFR.rotation.x = sw;
          dino.tailGroup.rotation.y = Math.sin(dino.stride * 0.6) * 0.25;
          dino.jawGroup.rotation.x = chasing ? 0.16 + Math.abs(Math.sin(elapsed * 8)) * 0.28 : 0.04;

          // Contact knockback / heavy-vehicle ramming
          if (playerPos.y < 8 && distP < (activeVehicle ? activeVehicle.spec.radius + 2.4 : 2.5)) {
            if (
              activeVehicle &&
              (activeVehicle.type === 'tank' ||
                activeVehicle.type === 'bus' ||
                activeVehicle.type === 'armytruck' ||
                activeVehicle.type === 'truck') &&
              Math.hypot(activeVehicle.vx, activeVehicle.vz) > 8
            ) {
              dino.disabledTimer = 12;
              dino.hp = dino.maxHp;
              playDinoRoarSound();
            } else if (dino.attackCooldown <= 0) {
              dino.attackCooldown = 1.25;
              const nx = dxP / (distP || 1);
              const nz = dzP / (distP || 1);
              if (activeVehicle) {
                activeVehicle.vx += nx * 10;
                activeVehicle.vz += nz * 10;
              } else {
                footState.x += nx * 2.2;
                footState.z += nz * 2.2;
              }
              playDinoRoarSound();
              spawnParticle(playerPos.x, playerPos.y + 1.2, playerPos.z, 0, 3, 0, 0xf97316, 0.35, 0.4, 1.1);
            }
          }

          dino.root.position.set(dino.x, 0.04, dino.z);
          dino.root.rotation.y = dino.heading;
        }

        // 2B. Roaming Animated 3D Jungle Lions (Roar, Stalk, Pounce & Heavy Ramming)
        for (let i = 0; i < lions.length; i++) {
          const lion = lions[i];
          const dxP = playerPos.x - lion.x;
          const dzP = playerPos.z - lion.z;
          const distSqP = dxP * dxP + dzP * dzP;

          if (!groundActive || distSqP > activeRangeSq) {
            lion.root.visible = false;
            continue;
          }
          if (lion.disabledTimer > 0) {
            lion.disabledTimer -= dt;
            lion.root.visible = true;
            lion.root.rotation.z = Math.PI * 0.48;
            continue;
          }
          lion.root.visible = true;
          lion.root.rotation.z = 0;
          lion.roarCooldown = Math.max(0, lion.roarCooldown - dt);
          lion.attackCooldown = Math.max(0, lion.attackCooldown - dt);
          lion.aggroTimer = Math.max(0, lion.aggroTimer - dt);

          const distP = Math.sqrt(distSqP);
          const chasing = playerPos.y < 12 && (distP < 58 || (lion.aggroTimer > 0 && distP < 82));
          if (chasing && lion.roarCooldown <= 0) {
            lion.roarCooldown = 4.6;
            if (distP < 54) playDinoRoarSound();
          }

          let tx = lion.patrolTarget.x;
          let tz = lion.patrolTarget.z;
          if (chasing) {
            tx = playerPos.x;
            tz = playerPos.z;
          } else if (Math.hypot(tx - lion.x, tz - lion.z) < 4) {
            const ang = elapsed * 0.8 + i * 1.9;
            lion.patrolTarget.x = THREE.MathUtils.clamp(lion.homeX + Math.cos(ang) * 38, -1200, 420);
            lion.patrolTarget.z = THREE.MathUtils.clamp(lion.homeZ + Math.sin(ang) * 34, 430, 1750);
            tx = lion.patrolTarget.x;
            tz = lion.patrolTarget.z;
          }

          const desiredH = Math.atan2(-(tx - lion.x), -(tz - lion.z));
          let hDiff = desiredH - lion.heading;
          while (hDiff > Math.PI) hDiff -= Math.PI * 2;
          while (hDiff < -Math.PI) hDiff += Math.PI * 2;
          lion.heading += THREE.MathUtils.clamp(hDiff * 4.2 * dt, -3.0 * dt, 3.0 * dt);

          const moveSpd = chasing ? 13.8 : 4.2;
          if (!chasing || distP > (activeVehicle ? activeVehicle.spec.radius + 1.6 : 1.7)) {
            lion.x += -Math.sin(lion.heading) * moveSpd * dt;
            lion.z += -Math.cos(lion.heading) * moveSpd * dt;
            if (Math.abs(lion.z - 835) < 20 && Math.abs(lion.x - 40) > 10) {
              lion.z = lion.z < 835 ? 814 : 856;
            }
          }

          lion.stride += moveSpd * dt * 1.15;
          const sw = Math.sin(lion.stride) * 0.62;
          lion.legFL.rotation.x = sw;
          lion.legFR.rotation.x = -sw;
          lion.legBL.rotation.x = -sw;
          lion.legBR.rotation.x = sw;
          lion.tailGroup.rotation.y = Math.sin(lion.stride * 0.7) * 0.32;
          lion.jawGroup.rotation.x = chasing ? 0.18 + Math.abs(Math.sin(elapsed * 9.5)) * 0.34 : 0.04;

          if (playerPos.y < 6 && distP < (activeVehicle ? activeVehicle.spec.radius + 1.9 : 2.1)) {
            if (
              activeVehicle &&
              (activeVehicle.type === 'tank' ||
                activeVehicle.type === 'bus' ||
                activeVehicle.type === 'armytruck' ||
                activeVehicle.type === 'truck') &&
              Math.hypot(activeVehicle.vx, activeVehicle.vz) > 7.5
            ) {
              lion.disabledTimer = 12;
              lion.hp = lion.maxHp;
              playDinoRoarSound();
            } else if (lion.attackCooldown <= 0) {
              lion.attackCooldown = 1.15;
              const nx = dxP / (distP || 1);
              const nz = dzP / (distP || 1);
              if (activeVehicle) {
                activeVehicle.vx += nx * 8.5;
                activeVehicle.vz += nz * 8.5;
              } else {
                footState.x += nx * 2.0;
                footState.z += nz * 2.0;
              }
              playDinoRoarSound();
              spawnParticle(playerPos.x, playerPos.y + 1.0, playerPos.z, 0, 2.8, 0, 0xf59e0b, 0.3, 0.35, 1.0);
            }
          }

          lion.root.position.set(lion.x, 0.04, lion.z);
          lion.root.rotation.y = lion.heading;
        }

        // 3. Hostile Jungle Tribe Warriors around Campfires (Patrol + Flaming Spear Throw)
        for (let i = 0; i < tribeNpcs.length; i++) {
          const npc = tribeNpcs[i];
          const dx = playerPos.x - npc.x;
          const dz = playerPos.z - npc.z;
          const distSq = dx * dx + dz * dz;
          if (!groundActive || distSq > activeRangeSq) {
            npc.root.visible = false;
            continue;
          }
          if (npc.disabledTimer > 0) {
            npc.disabledTimer -= dt;
            npc.root.visible = false;
            continue;
          }
          npc.root.visible = true;
          npc.throwCooldown = Math.max(0, npc.throwCooldown - dt);
          const dist = Math.sqrt(distSq);

          if (dist < 46 && playerPos.y < 14) {
            npc.heading = Math.atan2(-dx, -dz);
            if (dist > 14) {
              npc.x += (-Math.sin(npc.heading)) * 5.2 * dt;
              npc.z += (-Math.cos(npc.heading)) * 5.2 * dt;
              npc.stride += 9 * dt;
            }
            if (npc.throwCooldown <= 0 && dist > 6) {
              npc.throwCooldown = 2.4 + (i % 3) * 0.4;
              const b = bullets[bulletCursor];
              bulletCursor = (bulletCursor + 1) % BULLET_COUNT;
              b.isShell = false;
              b.isRocket = false;
              b.isHoming = false;
              b.isSniper = false;
              b.isEnemySpear = true;
              b.targetRef = null;
              b.mesh.material = shellMat;
              b.mesh.scale.setScalar(1.35);
              b.mesh.position.set(npc.x, 1.45, npc.z);
              const invD = 1 / (dist || 1);
              b.vx = dx * invD * 28;
              b.vy = 2.8;
              b.vz = dz * invD * 28;
              b.life = 1.9;
              b.mesh.visible = true;
            }
          } else {
            npc.orbitAng += 0.55 * dt;
            const gx = npc.campX + Math.cos(npc.orbitAng) * 4.8;
            const gz = npc.campZ + Math.sin(npc.orbitAng) * 4.8;
            npc.heading = Math.atan2(-(gx - npc.x), -(gz - npc.z));
            npc.x = THREE.MathUtils.damp(npc.x, gx, 4, dt);
            npc.z = THREE.MathUtils.damp(npc.z, gz, 4, dt);
            npc.stride += 5.5 * dt;
          }

          const legSwing = Math.sin(npc.stride) * 0.55;
          npc.leftLeg.rotation.x = legSwing;
          npc.rightLeg.rotation.x = -legSwing;
          npc.rightArm.rotation.x = dist < 46 ? Math.PI * 0.45 + Math.sin(elapsed * 8) * 0.3 : legSwing * 0.4;
          npc.root.position.set(npc.x, 0.04, npc.z);
          npc.root.rotation.y = npc.heading;
        }

        // 4. Upper Space Zone Astronaut NPCs, AI Space Cars, Mothership Rings & 8 Alien UFOs
        const inUpperSpace = playerPos.y > 210;
        upperSpaceLiveGroup.visible = inUpperSpace;
        if (inUpperSpace) {
          mothershipOuterRing.rotation.z = elapsed * 0.42;
          mothershipMidRing.rotation.z = -elapsed * 0.65;
          mothershipUpperRing.rotation.z = elapsed * 0.95;
          coreCrystal.rotation.y = elapsed * 1.4;
          coreCrystal.position.y = 6.2 + Math.sin(elapsed * 2.4) * 0.65;

          for (let i = 0; i < spaceNpcs.length; i++) {
            const sn = spaceNpcs[i];
            const dx = sn.targetX - sn.x;
            const dz = sn.targetZ - sn.z;
            const d = Math.hypot(dx, dz);
            if (d < 2.2) {
              const ang = elapsed * 0.8 + i * 1.7;
              sn.targetX = sn.pf.x + Math.cos(ang) * (sn.pf.w * 0.36);
              sn.targetZ = sn.pf.z + Math.sin(ang) * (sn.pf.d * 0.36);
            } else {
              sn.heading = Math.atan2(-dx, -dz);
              sn.x += (-Math.sin(sn.heading)) * 3.1 * dt;
              sn.z += (-Math.cos(sn.heading)) * 3.1 * dt;
              sn.stride += 5.2 * dt;
            }
            const sw = Math.sin(sn.stride) * 0.48;
            sn.leftLeg.rotation.x = sw;
            sn.rightLeg.rotation.x = -sw;
            sn.leftArm.rotation.x = -sw * 0.6;
            sn.rightArm.rotation.x = sw * 0.6;
            sn.root.position.set(sn.x, SPACE_ZONE_Y + 0.04, sn.z);
            sn.root.rotation.y = sn.heading;
          }

          for (let i = 0; i < spaceTrafficCars.length; i++) {
            const sc = spaceTrafficCars[i];
            const wp = sc.loop[sc.targetWp];
            const dx = wp.x - sc.x;
            const dz = wp.z - sc.z;
            const d = Math.hypot(dx, dz);
            if (d < 4.5) {
              sc.targetWp = (sc.targetWp + 1) % sc.loop.length;
            } else {
              const desiredH = Math.atan2(-dx, -dz);
              let diff = desiredH - sc.heading;
              while (diff > Math.PI) diff -= Math.PI * 2;
              while (diff < -Math.PI) diff += Math.PI * 2;
              sc.heading += THREE.MathUtils.clamp(diff * 4.5 * dt, -2.5 * dt, 2.5 * dt);
              sc.x += -Math.sin(sc.heading) * sc.speed * dt;
              sc.z += -Math.cos(sc.heading) * sc.speed * dt;
            }
            if (activeVehicle && Math.abs(activeVehicle.y - SPACE_ZONE_Y) < 4) {
              const cdx = activeVehicle.x - sc.x;
              const cdz = activeVehicle.z - sc.z;
              const cd = Math.hypot(cdx, cdz);
              const hitR = activeVehicle.spec.radius + 1.5;
              if (cd < hitR) {
                const nx = cdx / (cd || 1);
                const nz = cdz / (cd || 1);
                activeVehicle.vx += nx * 9;
                activeVehicle.vz += nz * 9;
                playBumpSound(9);
              }
            }
            sc.root.position.set(sc.x, SPACE_ZONE_Y + 0.08, sc.z);
            sc.root.rotation.y = sc.heading;
          }

          for (let i = 0; i < alienShips.length; i++) {
            const ufo = alienShips[i];
            if (ufo.disabledTimer > 0) {
              ufo.disabledTimer -= dt;
              ufo.root.visible = false;
              continue;
            }
            ufo.root.visible = true;
            ufo.angle += ufo.angularSpeed * dt;
            ufo.x = ufo.cx + Math.cos(ufo.angle) * ufo.orbitR;
            ufo.z = ufo.cz + Math.sin(ufo.angle) * ufo.orbitR;
            ufo.y = ufo.baseY + Math.sin(elapsed * 1.9 + i * 1.2) * 2.2;
            ufo.root.position.set(ufo.x, ufo.y, ufo.z);
            ufo.root.rotation.y = -ufo.angle + (ufo.angularSpeed > 0 ? Math.PI : 0);
            ufo.glowRing.rotation.z = elapsed * 2.6 + i;
          }
        }
      }

      function updateBullets(dt) {
        for (let i = 0; i < bullets.length; i++) {
          const b = bullets[i];
          if (b.life <= 0) continue;
          b.life -= dt;

          if (b.isHoming && b.targetRef && b.targetRef.disabledTimer <= 0) {
            const tx = b.targetRef.x - b.mesh.position.x;
            const ty = (b.targetRef.y !== undefined ? b.targetRef.y : 1.0) - b.mesh.position.y;
            const tz = b.targetRef.z - b.mesh.position.z;
            const dist = Math.hypot(tx, ty, tz) || 1;
            const spd = 112;
            b.vx = THREE.MathUtils.damp(b.vx, (tx / dist) * spd, 8.0, dt);
            b.vy = THREE.MathUtils.damp(b.vy, (ty / dist) * spd, 8.0, dt);
            b.vz = THREE.MathUtils.damp(b.vz, (tz / dist) * spd, 8.0, dt);
          } else if (b.isShell || b.isEnemySpear) {
            b.vy -= (b.isEnemySpear ? 4.4 : 5.2) * dt;
          } else if (b.isRocket && !b.isHoming) {
            b.vy -= 0.7 * dt;
          }

          b.mesh.position.x += b.vx * dt;
          b.mesh.position.y += b.vy * dt;
          b.mesh.position.z += b.vz * dt;

          const bx = b.mesh.position.x;
          const by = b.mesh.position.y;
          const bz = b.mesh.position.z;

          if ((b.isRocket || b.isHoming) && (graphicsQuality === 'high' || Math.random() < 0.45)) {
            spawnParticle(
              bx,
              by,
              bz,
              (Math.random() - 0.5) * 1.4,
              0.4 + Math.random() * 0.8,
              (Math.random() - 0.5) * 1.4,
              b.isHoming ? 0x38bdf8 : Math.random() < 0.4 ? 0xf97316 : 0xcbd5e1,
              0.34,
              0.55,
              1.4
            );
          }

          let hit = false;
          if (by <= 0.12) {
            hit = true;
          }
          if (!hit && by < 88) {
            for (let c = 0; c < colliders.length; c++) {
              const box = colliders[c];
              if (box.maxY !== undefined && by > box.maxY) continue;
              if (bx >= box.minX && bx <= box.maxX && bz >= box.minZ && bz <= box.maxZ) {
                hit = true;
                break;
              }
            }
          }

          const isExplosive = b.isShell || b.isRocket || b.isHoming;
          if ((b.isEnemySpear || b.isEnemyBullet) && !hit) {
            const pActor = activeVehicle || footState;
            const pRad = activeVehicle ? activeVehicle.spec.radius + 0.55 : 0.95;
            if (Math.hypot(bx - pActor.x, bz - pActor.z) < pRad && Math.abs(by - (pActor.y + 1.0)) < 1.9) {
              hit = true;
              playBumpSound(7);
              if (activeVehicle) {
                applyVehicleDamage(activeVehicle, b.isEnemySpear ? 6 : b.enemyDmg || 4);
                activeVehicle.vx += b.vx * 0.06;
                activeVehicle.vz += b.vz * 0.06;
              } else {
                damagePlayerFoot(b.isEnemySpear ? 12 : b.enemyDmg || 7);
                footState.x += b.vx * 0.03;
                footState.z += b.vz * 0.03;
              }
            }
          } else if (!hit && (by < 82 || by > SPACE_ZONE_Y - 12)) {
            const hitRadius = isExplosive ? 3.2 : b.isSniper ? 2.5 : 2.1;
            const checkVehHit = (veh, crimeMin = 1, isAuthority = false) => {
              if (veh.active === false || veh.disabledTimer > 0) return false;
              const vehY = veh.y !== undefined ? veh.y : 1.1;
              const vRadius = veh.y !== undefined ? hitRadius + 2.4 : hitRadius;
              if (Math.hypot(bx - veh.x, bz - veh.z) < vRadius && Math.abs(by - vehY) < (veh.y !== undefined ? 3.4 : 2.6)) {
                hit = true;
                const dmg = isExplosive ? 10 : b.isSniper ? 6 : 1;
                veh.hp -= dmg;
                if (veh.hp <= 0) {
                  veh.disabledTimer = 10.0;
                  veh.hp = veh.maxHp || 4;
                  if (isAuthority || veh.y !== undefined) triggerExplosion(veh.x, Math.max(0.6, vehY), veh.z, null, false);
                  registerCrime(Math.max(crimeMin + 1, 2), 1, true);
                } else {
                  registerCrime(crimeMin, 1, isAuthority);
                }
                return true;
              }
              return false;
            };
            const checkNpcHit = (npc, crimeMin, rad = 1.35) => {
              if (!npc.active || npc.disabledTimer > 0) return false;
              if (Math.hypot(bx - npc.x, bz - npc.z) < rad && Math.abs(by - 1.0) < 1.65) {
                hit = true;
                npc.hp -= isExplosive || b.isSniper ? 5 : 1;
                if (npc.hp <= 0) {
                  npc.disabledTimer = 13.0;
                  npc.hp = npc.maxHp || 3;
                  registerCrime(crimeMin, 1, true);
                } else {
                  registerCrime(crimeMin, 1, false);
                }
                return true;
              }
              return false;
            };
            if (by < 82) {
              for (let t = 0; t < armyJets.length; t++) {
                if (checkVehHit(armyJets[t], 6, true)) break;
              }
              if (!hit) {
                for (let t = 0; t < armyChoppers.length; t++) {
                  if (checkVehHit(armyChoppers[t], 6, true)) break;
                }
              }
            }
            if (!hit && by < 36) {
              for (let t = 0; t < trafficCars.length; t++) {
                if (trafficCars[t].active && checkVehHit(trafficCars[t], 1, false)) break;
              }
              if (!hit) {
                for (let t = 0; t < policeCars.length; t++) {
                  if (checkVehHit(policeCars[t], 3, true)) break;
                }
              }
              if (!hit) {
                for (let t = 0; t < armyTrucks.length; t++) {
                  if (checkVehHit(armyTrucks[t], 6, true)) break;
                }
              }
              if (!hit && by < 6) {
                for (let p = 0; p < pedestrians.length; p++) {
                  if (checkNpcHit(pedestrians[p], 2, 1.35)) {
                    pedestrians[p].panicTimer = 6.0;
                    break;
                  }
                }
              }
              if (!hit && by < 6) {
                for (let c = 0; c < policeOfficers.length; c++) {
                  if (checkNpcHit(policeOfficers[c], 3, 1.4)) break;
                }
              }
              if (!hit && by < 6) {
                for (let s = 0; s < armySoldiers.length; s++) {
                  if (checkNpcHit(armySoldiers[s], 6, 1.45)) break;
                }
              }
            }
            if (!hit && by > SPACE_ZONE_Y - 12) {
              for (let u = 0; u < alienShips.length; u++) {
                const ufo = alienShips[u];
                if (
                  ufo.disabledTimer <= 0 &&
                  Math.hypot(bx - ufo.x, bz - ufo.z) < hitRadius + 5.6 &&
                  Math.abs(by - ufo.y) < 4.4
                ) {
                  hit = true;
                  ufo.hp -= isExplosive ? 120 : b.isSniper ? 65 : 24;
                  if (ufo.hp <= 0) {
                    ufo.disabledTimer = 14.0;
                    ufo.hp = ufo.maxHp;
                    triggerExplosion(ufo.x, ufo.y, ufo.z);
                  }
                  break;
                }
              }
            }
            if (!hit) {
              for (let v = 0; v < vehicles.length; v++) {
                const veh = vehicles[v];
                if (veh === activeVehicle || veh.destroyed) continue;
                const vRad = Math.max(hitRadius, veh.spec.radius + 0.6);
                const vH = veh.spec.isRocket ? 10 : 3.2;
                if (
                  Math.hypot(bx - veh.x, bz - veh.z) < vRad &&
                  Math.abs(by - (veh.y + vH * 0.45)) < vH
                ) {
                  hit = true;
                  const dmg = isExplosive ? 75 : b.isSniper ? 42 : b.isShotgun ? 14 : 16;
                  applyVehicleDamage(veh, dmg);
                  registerCrime(1, 1, veh.destroyed);
                  break;
                }
              }
            }
            if (!hit && bz > 350 && by < 12) {
              for (let d = 0; d < dinosaurs.length; d++) {
                const dino = dinosaurs[d];
                if (dino.disabledTimer <= 0 && Math.hypot(bx - dino.x, bz - dino.z) < hitRadius + 1.2) {
                  hit = true;
                  dino.hp -= isExplosive || b.isSniper ? 5 : 1;
                  dino.aggroTimer = 14;
                  if (dino.hp <= 0) {
                    dino.disabledTimer = 12;
                    dino.hp = dino.maxHp;
                  }
                  playDinoRoarSound();
                  break;
                }
              }
              if (!hit) {
                for (let l = 0; l < lions.length; l++) {
                  const lion = lions[l];
                  if (lion.disabledTimer <= 0 && Math.hypot(bx - lion.x, bz - lion.z) < hitRadius + 0.9) {
                    hit = true;
                    lion.hp -= isExplosive || b.isSniper ? 4 : 1;
                    lion.aggroTimer = 14;
                    if (lion.hp <= 0) {
                      lion.disabledTimer = 12;
                      lion.hp = lion.maxHp;
                    }
                    playDinoRoarSound();
                    break;
                  }
                }
              }
              if (!hit) {
                for (let w = 0; w < tribeNpcs.length; w++) {
                  const npc = tribeNpcs[w];
                  if (npc.disabledTimer <= 0 && Math.hypot(bx - npc.x, bz - npc.z) < hitRadius) {
                    hit = true;
                    npc.hp -= isExplosive || b.isSniper ? 3 : 1;
                    if (npc.hp <= 0) {
                      npc.disabledTimer = 14;
                      npc.hp = 3;
                    }
                    break;
                  }
                }
              }
            }
          }

          if (hit || b.life <= 0) {
            if (isExplosive && !b.isEnemyBullet && !b.isEnemySpear) {
              triggerExplosion(bx, Math.max(0.2, by), bz, null, true);
            } else if (hit) {
              for (let p = 0; p < 5; p++) {
                spawnParticle(
                  bx,
                  by,
                  bz,
                  (Math.random() - 0.5) * 6,
                  1.5 + Math.random() * 3,
                  (Math.random() - 0.5) * 6,
                  b.isSniper ? 0x38bdf8 : b.isEnemySpear || b.isEnemyBullet ? 0xf87171 : 0xfde047,
                  0.28,
                  0.3,
                  0.08
                );
              }
            }
            b.life = 0;
            b.isShell = false;
            b.isRocket = false;
            b.isHoming = false;
            b.isSniper = false;
            b.isShotgun = false;
            b.isEnemySpear = false;
            b.isEnemyBullet = false;
            b.enemyDmg = 0;
            b.targetRef = null;
            b.mesh.visible = false;
          }
        }

        for (let i = 0; i < shockwavePool.length; i++) {
          const sw = shockwavePool[i];
          if (sw.life <= 0) continue;
          sw.life -= dt;
          if (sw.life <= 0) {
            sw.mesh.visible = false;
            continue;
          }
          const t = 1 - sw.life / sw.maxLife;
          sw.mesh.scale.setScalar(0.8 + t * 9.5);
          sw.mat.opacity = 0.85 * (1 - t);
        }
      }

      function updateCoins(elapsed) {
        const actor = activeVehicle || footState;
        const hitRadiusSq = activeVehicle ? Math.pow(activeVehicle.spec.radius + 1.8, 2) : 4.2;
        const vertReach = activeVehicle && activeVehicle.spec.isRocket ? 14 : 4.2;
        for (let i = 0; i < coins.length; i++) {
          const c = coins[i];
          if (c.collected) continue;
          c.mesh.rotation.y = elapsed * 2.4 + c.phase;
          c.mesh.position.y = c.baseY + Math.sin(elapsed * 3.2 + c.phase) * 0.25;

          const dx = actor.x - c.x;
          const dz = actor.z - c.z;
          const dy = actor.y + 0.9 - c.mesh.position.y;
          if (dx * dx + dz * dz < hitRadiusSq && Math.abs(dy) < vertReach) {
            c.collected = true;
            c.mesh.visible = false;
            collectedCount++;
            coinScoreEl.textContent = `${collectedCount} / ${coins.length}`;
            playCoinSound();
            for (let p = 0; p < 12; p++) {
              const a = (p / 12) * Math.PI * 2;
              spawnParticle(
                c.x,
                c.mesh.position.y,
                c.z,
                Math.cos(a) * 4,
                2.5 + Math.random() * 3,
                Math.sin(a) * 4,
                0xfde047,
                0.5,
                0.5,
                0.15
              );
            }
            if (collectedCount === coins.length) {
              const secs = ((performance.now() - runStartTime) / 1000).toFixed(1);
              if (victoryTitleEl) victoryTitleEl.textContent = `All ${coins.length} Coins Collected!`;
              victoryTimeEl.textContent = `Completed in ${secs}s`;
              victoryBannerEl.classList.add('show');
            }
          }
        }
      }

      function updateParticles(dt) {
        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];
          if (p.life <= 0) continue;
          p.life -= dt;
          if (p.life <= 0) {
            p.mesh.visible = false;
            activeParticleCount = Math.max(0, activeParticleCount - 1);
            continue;
          }
          p.mesh.position.x += p.vx * dt;
          p.mesh.position.y += p.vy * dt;
          p.mesh.position.z += p.vz * dt;
          const t = 1 - p.life / p.maxLife;
          p.mat.opacity = 0.78 * (1 - t);
          p.mesh.scale.setScalar(THREE.MathUtils.lerp(p.s0, p.s1, t));
        }
      }

      function updateCamera(dt) {
        const actor = activeVehicle || footState;
        const fx = -Math.sin(actor.heading);
        const fz = -Math.cos(actor.heading);
        const speedMag = activeVehicle
          ? activeVehicle.spec.isPlane
            ? Math.abs(activeVehicle.airSpeed)
            : activeVehicle.spec.isRocket
            ? Math.hypot(activeVehicle.vx, activeVehicle.vy, activeVehicle.vz)
            : Math.hypot(activeVehicle.vx, activeVehicle.vz)
          : footState.speed;

        sunLight.position.set(actor.x + 80, actor.y + 92, actor.z + 65);
        sunLight.target.position.set(actor.x, actor.y, actor.z);

        if (cameraMode === CAMERA_MODES.CHASE) {
          const nowMs = performance.now();
          if (activeVehicle) {
            if (
              speedMag > 2.2 &&
              !camOrbit.rightDragging &&
              camOrbit.touchId === null &&
              nowMs - camOrbit.lastUserLookTime > 750
            ) {
              camOrbit.vehOffsetYaw = dampAngle(camOrbit.vehOffsetYaw, 0, 3.0, dt);
            }
            const worldCamYaw = wrapAngle(actor.heading + camOrbit.vehOffsetYaw);
            const wfx = -Math.sin(worldCamYaw);
            const wfz = -Math.cos(worldCamYaw);
            const spec = activeVehicle.spec;
            const dist = (spec.camDist + Math.min(speedMag * 0.055, 3.4)) * camOrbit.zoom;
            const cosP = Math.cos(camOrbit.pitch);
            const sinP = Math.sin(camOrbit.pitch);
            const pitchLift = spec.isPlane ? -Math.sin(activeVehicle.pitch) * 3.8 : 0;
            const pivotY = spec.isRocket
              ? 10.5
              : spec.isTrain
              ? 2.6
              : activeVehicle.type === 'bus'
              ? 2.1
              : 1.55;
            const cx = actor.x - wfx * dist * cosP;
            const cz = actor.z - wfz * dist * cosP;
            const groundFloor = sampleGroundBridgeRamp(cx, cz, actor.y).surfaceY;
            const cy = Math.max(
              groundFloor + 0.65,
              actor.y + spec.camHeight * 0.55 + dist * sinP + pitchLift
            );
            _camDesiredPos.set(cx, cy, cz);
            _camDesiredTarget.set(actor.x + wfx * 5.0, actor.y + pivotY, actor.z + wfz * 5.0);
          } else {
            const isFiringOrAiming =
              footState.recoilTimer > 0 || (isPointerDown && !spawnerOpen && !weaponWheelOpen);
            if (
              footState.speed > 0.5 &&
              !isFiringOrAiming &&
              !camOrbit.rightDragging &&
              camOrbit.touchId === null &&
              nowMs - camOrbit.lastUserLookTime > 550
            ) {
              camOrbit.yaw = dampAngle(camOrbit.yaw, footState.heading, 3.6, dt);
            }
            footState.camYaw = camOrbit.yaw;
            const wfx = -Math.sin(camOrbit.yaw);
            const wfz = -Math.cos(camOrbit.yaw);
            const rightX = Math.cos(camOrbit.yaw);
            const rightZ = -Math.sin(camOrbit.yaw);
            const dist = 6.2 * camOrbit.zoom;
            const cosP = Math.cos(camOrbit.pitch);
            const sinP = Math.sin(camOrbit.pitch);
            const cx = actor.x - wfx * dist * cosP + rightX * 0.65;
            const cz = actor.z - wfz * dist * cosP + rightZ * 0.65;
            const groundFloor = sampleGroundBridgeRamp(cx, cz, actor.y).surfaceY;
            const cy = Math.max(groundFloor + 0.6, actor.y + 1.55 + dist * sinP);
            _camDesiredPos.set(cx, cy, cz);
            _camDesiredTarget.set(
              actor.x + wfx * 6.0 + rightX * 0.45,
              actor.y + 1.48 - sinP * 1.4,
              actor.z + wfz * 6.0 + rightZ * 0.45
            );
          }

          camera.position.lerp(_camDesiredPos, 1 - Math.exp(-10.5 * dt));
          _camCurrentTarget.lerp(_camDesiredTarget, 1 - Math.exp(-13.5 * dt));
          if (camShake > 0.005) {
            camera.position.x += (Math.random() - 0.5) * camShake * 0.55;
            camera.position.y += (Math.random() - 0.5) * camShake * 0.45;
            camera.position.z += (Math.random() - 0.5) * camShake * 0.55;
          }
          camera.lookAt(_camCurrentTarget);

          const targetFov = 58 + (activeVehicle ? THREE.MathUtils.clamp(speedMag * 0.24, 0, 18) : 0);
          if (Math.abs(camera.fov - targetFov) > 0.05) {
            camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 6, dt);
            camera.updateProjectionMatrix();
          }
        } else {
          _camDesiredPos.set(actor.x - fx * 6, actor.y + 84, actor.z - fz * 6 + 10);
          _camDesiredTarget.set(actor.x, actor.y, actor.z);
          camera.position.lerp(_camDesiredPos, 1 - Math.exp(-6.5 * dt));
          _camCurrentTarget.lerp(_camDesiredTarget, 1 - Math.exp(-10.5 * dt));
          camera.lookAt(_camCurrentTarget);
        }
      }

      // =========================================================================
      // 13. Circular GTA-Style Minimap Renderer (4x World, Railway Loop, Space
      //     Landmarks & Crisp Vehicle Icons)
      // =========================================================================
      function drawVehicleMinimapIcon(ctx, type, x, y, sizeScale = 1) {
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(sizeScale, sizeScale);

        if (type === 'fighter') {
          // Supersonic Delta Fighter Jet Icon (Amber/Crimson)
          ctx.fillStyle = '#f59e0b';
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.moveTo(0, -7);
          ctx.lineTo(1.8, -2);
          ctx.lineTo(6.8, 3.2);
          ctx.lineTo(1.8, 3.2);
          ctx.lineTo(2.4, 6);
          ctx.lineTo(-2.4, 6);
          ctx.lineTo(-1.8, 3.2);
          ctx.lineTo(-6.8, 3.2);
          ctx.lineTo(-1.8, -2);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else if (type === 'rocket') {
          // Space Rocket Icon (Orange/White)
          ctx.fillStyle = '#f97316';
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.moveTo(0, -7.2);
          ctx.lineTo(2.6, -2);
          ctx.lineTo(2.6, 4.5);
          ctx.lineTo(4.6, 6.5);
          ctx.lineTo(1.5, 5.5);
          ctx.lineTo(-1.5, 5.5);
          ctx.lineTo(-4.6, 6.5);
          ctx.lineTo(-2.6, 4.5);
          ctx.lineTo(-2.6, -2);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#f8fafc';
          ctx.fillRect(-1.3, -2.5, 2.6, 4.5);
        } else if (type === 'train') {
          // Locomotive Train Engine Icon
          ctx.fillStyle = '#dc2626';
          ctx.strokeStyle = '#fde047';
          ctx.lineWidth = 1.1;
          ctx.fillRect(-3.4, -6.5, 6.8, 13);
          ctx.strokeRect(-3.4, -6.5, 6.8, 13);
          ctx.fillStyle = '#fbbf24';
          ctx.fillRect(-2.5, -5.5, 5, 2.5);
        } else if (type === 'airliner') {
          // Widebody Commercial Airliner Icon
          ctx.fillStyle = '#f8fafc';
          ctx.strokeStyle = '#0284c7';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(0, -7.5);
          ctx.lineTo(1.8, -2);
          ctx.lineTo(7.5, 1.5);
          ctx.lineTo(7.5, 3.2);
          ctx.lineTo(1.8, 2.0);
          ctx.lineTo(1.4, 5.2);
          ctx.lineTo(3.6, 6.8);
          ctx.lineTo(-3.6, 6.8);
          ctx.lineTo(-1.4, 5.2);
          ctx.lineTo(-1.8, 2.0);
          ctx.lineTo(-7.5, 3.2);
          ctx.lineTo(-7.5, 1.5);
          ctx.lineTo(-1.8, -2);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else if (type === 'airplane') {
          // Cyan Stunt Airplane Icon
          ctx.fillStyle = '#38bdf8';
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.moveTo(0, -6.5);
          ctx.lineTo(1.5, -1.5);
          ctx.lineTo(6.5, 1.5);
          ctx.lineTo(6.5, 3);
          ctx.lineTo(1.5, 1.8);
          ctx.lineTo(1.2, 4.8);
          ctx.lineTo(3, 6);
          ctx.lineTo(-3, 6);
          ctx.lineTo(-1.2, 4.8);
          ctx.lineTo(-1.5, 1.8);
          ctx.lineTo(-6.5, 3);
          ctx.lineTo(-6.5, 1.5);
          ctx.lineTo(-1.5, -1.5);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else if (type === 'helicopter') {
          // Emerald Rotor Helicopter Icon
          ctx.strokeStyle = '#34d399';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(-5, -5);
          ctx.lineTo(5, 5);
          ctx.moveTo(5, -5);
          ctx.lineTo(-5, 5);
          ctx.stroke();
          ctx.fillStyle = '#ecfdf5';
          ctx.beginPath();
          ctx.arc(0, 0, 2.3, 0, Math.PI * 2);
          ctx.fill();
        } else if (type === 'tank') {
          // Lime-Olive Battle Tank Icon
          ctx.fillStyle = '#a3e635';
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = 1;
          ctx.fillRect(-4, -3.5, 8, 7);
          ctx.strokeRect(-4, -3.5, 8, 7);
          ctx.fillStyle = '#ecfccb';
          ctx.fillRect(-1.2, -7.5, 2.4, 5.5);
        } else if (type === 'armytruck') {
          // Olive Armored Army Truck Icon
          ctx.fillStyle = '#84cc16';
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = 1;
          ctx.fillRect(-3.2, -5.2, 6.4, 10.4);
          ctx.strokeRect(-3.2, -5.2, 6.4, 10.4);
        } else if (type === 'truck') {
          // Heavy Orange Cargo Truck Icon
          ctx.fillStyle = '#f97316';
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = 1;
          ctx.fillRect(-3.4, -5.5, 6.8, 11.0);
          ctx.strokeRect(-3.4, -5.5, 6.8, 11.0);
        } else if (type === 'bicycle') {
          // Bright Yellow Twin-Wheel Bicycle Icon
          ctx.strokeStyle = '#fde047';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(-2.8, 1.5, 2.2, 0, Math.PI * 2);
          ctx.moveTo(5, 1.5);
          ctx.arc(2.8, 1.5, 2.2, 0, Math.PI * 2);
          ctx.moveTo(-2.8, 1.5);
          ctx.lineTo(0, -2.5);
          ctx.lineTo(2.8, 1.5);
          ctx.stroke();
        } else if (type === 'motorcycle') {
          ctx.fillStyle = '#fb7185';
          ctx.fillRect(-2, -4, 4, 8);
        } else if (type === 'rickshaw') {
          ctx.fillStyle = '#10b981';
          ctx.strokeStyle = '#facc15';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(0, -4.5);
          ctx.lineTo(3.2, 4);
          ctx.lineTo(-3.2, 4);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else if (type === 'bus') {
          ctx.fillStyle = '#0ea5e9';
          ctx.fillRect(-2.8, -5, 5.6, 10);
        } else if (type === 'spacecar') {
          ctx.fillStyle = '#38bdf8';
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.moveTo(0, -5);
          ctx.lineTo(3.5, 4);
          ctx.lineTo(-3.5, 4);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else {
          ctx.fillStyle = '#f87171';
          ctx.beginPath();
          ctx.arc(0, 0, 3.8, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.restore();
      }

      function drawMinimap(elapsed) {
        const ctx = minimapCtx;
        const size = 160;
        const r = size / 2;
        const actor = activeVehicle || footState;
        const inSpace = actor.y > 260;
        const scale = inSpace ? 0.24 : 0.34; // ~235m ground radar radius, wider in orbit

        ctx.clearRect(0, 0, size, size);
        ctx.save();
        ctx.beginPath();
        ctx.arc(r, r, r - 2, 0, Math.PI * 2);
        ctx.clip();

        ctx.fillStyle = inSpace ? '#090e1c' : '#18241d';
        ctx.fillRect(0, 0, size, size);

        const toMapX = (wx) => r + (wx - actor.x) * scale;
        const toMapY = (wz) => r + (wz - actor.z) * scale;

        if (!inSpace) {
          // Outer Biomes: West Red-Rock Desert, North Alpine Snow, East Ocean Bay & Harbor Island
          ctx.fillStyle = '#854d0e';
          ctx.fillRect(
            toMapX(DESERT_BOUNDS.minX),
            toMapY(DESERT_BOUNDS.minZ),
            (DESERT_BOUNDS.maxX - DESERT_BOUNDS.minX) * scale,
            (DESERT_BOUNDS.maxZ - DESERT_BOUNDS.minZ) * scale
          );
          ctx.fillStyle = '#94a3b8';
          ctx.fillRect(
            toMapX(SNOW_BOUNDS.minX),
            toMapY(SNOW_BOUNDS.minZ),
            (SNOW_BOUNDS.maxX - SNOW_BOUNDS.minX) * scale,
            (SNOW_BOUNDS.maxZ - SNOW_BOUNDS.minZ) * scale
          );
          ctx.fillStyle = '#0369a1';
          ctx.fillRect(
            toMapX(OCEAN_BOUNDS.minX),
            toMapY(OCEAN_BOUNDS.minZ),
            (OCEAN_BOUNDS.maxX - OCEAN_BOUNDS.minX) * scale,
            (OCEAN_BOUNDS.maxZ - OCEAN_BOUNDS.minZ) * scale
          );
          ctx.fillStyle = '#d97706';
          ctx.beginPath();
          ctx.arc(
            toMapX(HARBOR_ISLAND.x),
            toMapY(HARBOR_ISLAND.z),
            HARBOR_ISLAND.radius * scale,
            0,
            Math.PI * 2
          );
          ctx.fill();
          ctx.fillStyle = '#475569';
          ctx.beginPath();
          ctx.arc(toMapX(HARBOR_ISLAND.x), toMapY(HARBOR_ISLAND.z), 165 * scale, 0, Math.PI * 2);
          ctx.fill();

          // Dense Jungle Biome floor, Jungle River & Safari Dirt Trails
          ctx.fillStyle = '#12381c';
          ctx.fillRect(
            toMapX(JUNGLE_BOUNDS.minX),
            toMapY(JUNGLE_BOUNDS.minZ),
            (JUNGLE_BOUNDS.maxX - JUNGLE_BOUNDS.minX) * scale,
            (JUNGLE_BOUNDS.maxZ - JUNGLE_BOUNDS.minZ) * scale
          );
          ctx.fillStyle = '#0e7490';
          ctx.fillRect(toMapX(-710), toMapY(817), 1220 * scale, 36 * scale);
          ctx.fillStyle = '#5b4228';
          ctx.fillRect(toMapX(-386), toMapY(574), 432 * scale, 11 * scale);
          ctx.fillRect(toMapX(-386), toMapY(1234), 432 * scale, 11 * scale);
          ctx.fillRect(toMapX(-386), toMapY(574), 11 * scale, 672 * scale);
          ctx.fillStyle = '#94a3b8';
          ctx.fillRect(toMapX(-159), toMapY(676), 28 * scale, 28 * scale);

          // New Horizon City Ground Slab & Avenues (North Metropolis)
          ctx.fillStyle = '#334155';
          ctx.fillRect(
            toMapX(NEW_HORIZON_BOUNDS.minX),
            toMapY(NEW_HORIZON_BOUNDS.minZ),
            (NEW_HORIZON_BOUNDS.maxX - NEW_HORIZON_BOUNDS.minX) * scale,
            (NEW_HORIZON_BOUNDS.maxZ - NEW_HORIZON_BOUNDS.minZ) * scale
          );

          // Ravi Canal River & Ellahabad City Ground
          ctx.fillStyle = '#5c4a35';
          ctx.fillRect(
            toMapX(ELLAHABAD_BOUNDS.minX),
            toMapY(ELLAHABAD_BOUNDS.minZ),
            (ELLAHABAD_BOUNDS.maxX - ELLAHABAD_BOUNDS.minX) * scale,
            (ELLAHABAD_BOUNDS.maxZ - ELLAHABAD_BOUNDS.minZ) * scale
          );
          ctx.fillStyle = '#0e7490';
          ctx.fillRect(
            toMapX(RAVI_RIVER.minX),
            toMapY(RAVI_RIVER.minZ),
            (RAVI_RIVER.maxX - RAVI_RIVER.minX) * scale,
            (RAVI_RIVER.maxZ - RAVI_RIVER.minZ) * scale
          );

          // Building blocks (Earth ground colliders only)
          ctx.fillStyle = '#2b3445';
          for (let i = 0; i < colliders.length; i++) {
            const b = colliders[i];
            if (b.maxY !== undefined && b.maxY > 200) continue;
            const x = toMapX(b.minX);
            const y = toMapY(b.minZ);
            const w = (b.maxX - b.minX) * scale;
            const h = (b.maxZ - b.minZ) * scale;
            if (x + w > 0 && x < size && y + h > 0 && y < size) {
              ctx.fillRect(x, y, w, h);
            }
          }

          // 6x6 Downtown Avenue Grid + District Connectors + Extended Highways
          ctx.fillStyle = '#475569';
          const roadPx = roadWidth * scale;
          roadCenters.forEach((rc) => {
            ctx.fillRect(toMapX(rc) - roadPx * 0.5, toMapY(-207), roadPx, 414 * scale);
            ctx.fillRect(toMapX(-207), toMapY(rc) - roadPx * 0.5, 414 * scale, roadPx);
          });
          // Airport, Space Center, Helipad, Military, Desert, Alpine, Sea Bridge & Extended Jungle Highway
          ctx.fillRect(toMapX(207), toMapY(80) - roadPx * 0.5, 108 * scale, roadPx);
          ctx.fillRect(toMapX(200) - roadPx * 0.5, toMapY(-305), roadPx, 98 * scale);
          ctx.fillRect(toMapX(40) - roadPx * 0.5, toMapY(-296), roadPx, 89 * scale);
          ctx.fillRect(toMapX(-301), toMapY(-40) - roadPx * 0.5, 94 * scale, roadPx);
          ctx.fillRect(toMapX(40) - roadPx * 0.5, toMapY(207), roadPx, 2073 * scale);
          // Extended West Desert Highway & Desert Airstrip
          ctx.fillRect(toMapX(-3250), toMapY(-40) - roadPx * 0.5, 2780 * scale, roadPx);
          ctx.fillStyle = '#1e293b';
          ctx.fillRect(toMapX(-1550), toMapY(-291), 260 * scale, 22 * scale);
          // Extended North Alpine -> New Horizon Express Highway & Summit Pad
          ctx.fillStyle = '#475569';
          ctx.fillRect(toMapX(40) - roadPx * 0.5, toMapY(-2620), roadPx, 2285 * scale);
          ctx.beginPath();
          ctx.arc(toMapX(40), toMapY(-1680), Math.max(3.5, 25 * scale), 0, Math.PI * 2);
          ctx.fill();
          // New Horizon City 5x5 Avenues & Helipad
          nhRoadXs.forEach((rx) => {
            ctx.fillRect(toMapX(rx) - roadPx * 0.5, toMapY(-3247), roadPx, 614 * scale);
          });
          nhRoadZs.forEach((rz) => {
            ctx.fillRect(toMapX(-267), toMapY(rz) - roadPx * 0.5, 614 * scale, roadPx);
          });
          ctx.fillStyle = '#38bdf8';
          ctx.beginPath();
          ctx.arc(toMapX(280), toMapY(-2700), Math.max(3.5, 16 * scale), 0, Math.PI * 2);
          ctx.fill();

          // East Sea Causeway Bridge
          ctx.fillStyle = '#64748b';
          ctx.fillRect(
            toMapX(SEA_BRIDGE.startX),
            toMapY(SEA_BRIDGE.z - SEA_BRIDGE.halfW),
            (SEA_BRIDGE.endX - SEA_BRIDGE.startX) * scale,
            SEA_BRIDGE.halfW * 2 * scale
          );

          // Ellahabad GT Link Highway, Grand Canal Bridge, Main Bazaar Roads & Brick Galiyan
          ctx.fillStyle = '#475569';
          ctx.fillRect(toMapX(40), toMapY(ELLAHABAD_BRIDGE.z) - roadPx * 0.5, 412 * scale, roadPx);
          eMainRoads.forEach((rd) => {
            if (rd.dir === 'EW') {
              ctx.fillRect(
                toMapX(rd.x - rd.len * 0.5),
                toMapY(rd.z - rd.w * 0.5),
                rd.len * scale,
                rd.w * scale
              );
            } else {
              ctx.fillRect(
                toMapX(rd.x - rd.w * 0.5),
                toMapY(rd.z - rd.len * 0.5),
                rd.w * scale,
                rd.len * scale
              );
            }
          });
          ctx.fillStyle = '#9a533c';
          eGaliList.forEach((gl) => {
            if (gl.dir === 'EW') {
              ctx.fillRect(
                toMapX(gl.x - gl.len * 0.5),
                toMapY(gl.z - gl.w * 0.5),
                gl.len * scale,
                Math.max(1.4, gl.w * scale)
              );
            } else {
              ctx.fillRect(
                toMapX(gl.x - gl.w * 0.5),
                toMapY(gl.z - gl.len * 0.5),
                Math.max(1.4, gl.w * scale),
                gl.len * scale
              );
            }
          });
          ctx.fillStyle = '#10b981';
          ctx.fillRect(
            toMapX(ELLAHABAD_BRIDGE.rampStartX),
            toMapY(ELLAHABAD_BRIDGE.z - ELLAHABAD_BRIDGE.halfW),
            (ELLAHABAD_BRIDGE.rampEndX - ELLAHABAD_BRIDGE.rampStartX) * scale,
            ELLAHABAD_BRIDGE.halfW * 2 * scale
          );
          // Grand Jamia Masjid & Noorani Mohalla Masjid markers
          [
            { x: 916, z: 462, rad: 4.5 },
            { x: 862, z: 860, rad: 3.3 },
          ].forEach((mq) => {
            ctx.fillStyle = '#f8fafc';
            ctx.beginPath();
            ctx.arc(toMapX(mq.x), toMapY(mq.z), mq.rad, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#059669';
            ctx.lineWidth = 1.4;
            ctx.stroke();
          });

          // 2km Railway Track Loop
          const rx0 = toMapX(-RAIL_HALF);
          const ry0 = toMapY(-RAIL_HALF);
          const rSize = RAIL_HALF * 2 * scale;
          const rRad = RAIL_CORNER * scale;
          ctx.strokeStyle = '#94a3b8';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.moveTo(rx0 + rRad, ry0);
          ctx.lineTo(rx0 + rSize - rRad, ry0);
          ctx.arcTo(rx0 + rSize, ry0, rx0 + rSize, ry0 + rRad, rRad);
          ctx.lineTo(rx0 + rSize, ry0 + rSize - rRad);
          ctx.arcTo(rx0 + rSize, ry0 + rSize, rx0 + rSize - rRad, ry0 + rSize, rRad);
          ctx.lineTo(rx0 + rRad, ry0 + rSize);
          ctx.arcTo(rx0, ry0 + rSize, rx0, ry0 + rSize - rRad, rRad);
          ctx.lineTo(rx0, ry0 + rRad);
          ctx.arcTo(rx0, ry0, rx0 + rRad, ry0, rRad);
          ctx.closePath();
          ctx.stroke();

          // Airport Apron & Twin Parallel Runways
          ctx.fillStyle = '#293241';
          ctx.fillRect(toMapX(301), toMapY(-170), 108 * scale, 340 * scale);
          ctx.fillStyle = '#1e293b';
          ctx.fillRect(
            toMapX(AIRPORT.x - AIRPORT.width * 0.5),
            toMapY(AIRPORT.z - AIRPORT.length * 0.5),
            AIRPORT.width * scale,
            AIRPORT.length * scale
          );
          ctx.fillRect(toMapX(444 - 12), toMapY(-170), 24 * scale, 340 * scale);

          // Military Base Slab
          ctx.fillStyle = '#4d5742';
          ctx.fillRect(
            toMapX(MIL_BASE.x - MIL_BASE.w * 0.5),
            toMapY(MIL_BASE.z - MIL_BASE.d * 0.5),
            MIL_BASE.w * scale,
            MIL_BASE.d * scale
          );

          // NASA Space Center & Launchpad
          ctx.fillStyle = '#334155';
          ctx.fillRect(
            toMapX(SPACE_CENTER.x - SPACE_CENTER.w * 0.5),
            toMapY(SPACE_CENTER.z - SPACE_CENTER.d * 0.5),
            SPACE_CENTER.w * scale,
            SPACE_CENTER.d * scale
          );
          ctx.fillStyle = '#ea580c';
          ctx.beginPath();
          ctx.arc(toMapX(LAUNCHPAD.x), toMapY(LAUNCHPAD.z), Math.max(4.5, 16 * scale), 0, Math.PI * 2);
          ctx.fill();

          // Helipad Zone
          ctx.fillStyle = '#334155';
          ctx.fillRect(
            toMapX(HELIPAD.x - HELIPAD.size * 0.5),
            toMapY(HELIPAD.z - HELIPAD.size * 0.5),
            HELIPAD.size * scale,
            HELIPAD.size * scale
          );

          // Elevated Overpass Bridge
          ctx.fillStyle = '#64748b';
          ctx.fillRect(
            toMapX(BRIDGE.rampStartX),
            toMapY(-BRIDGE.halfW),
            (BRIDGE.rampEndX - BRIDGE.rampStartX) * scale,
            BRIDGE.halfW * 2 * scale
          );

          // Tribe Campfire Blips, Dinosaurs & Roaring Lions
          ctx.fillStyle = '#f97316';
          for (let i = 0; i < JUNGLE_CAMPS.length; i++) {
            ctx.beginPath();
            ctx.arc(toMapX(JUNGLE_CAMPS[i].x), toMapY(JUNGLE_CAMPS[i].z), 3.0, 0, Math.PI * 2);
            ctx.fill();
          }
          for (let i = 0; i < dinosaurs.length; i++) {
            const dn = dinosaurs[i];
            if (dn.disabledTimer > 0) continue;
            ctx.fillStyle = dn.isPredator ? '#ef4444' : '#84cc16';
            ctx.beginPath();
            ctx.arc(toMapX(dn.x), toMapY(dn.z), 2.8, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.fillStyle = '#f59e0b';
          for (let i = 0; i < lions.length; i++) {
            const ln = lions[i];
            if (ln.disabledTimer > 0) continue;
            ctx.beginPath();
            ctx.arc(toMapX(ln.x), toMapY(ln.z), 2.6, 0, Math.PI * 2);
            ctx.fill();
          }
        } else {
          // Upper Space Zone Floating Platforms, Futuristic Roads & Alien Mothership
          ctx.fillStyle = '#1e293b';
          ctx.strokeStyle = '#22c55e';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(toMapX(MOTHERSHIP.x), toMapY(MOTHERSHIP.z), MOTHERSHIP.outerR * scale, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.strokeStyle = '#38bdf8';
          ctx.beginPath();
          ctx.arc(toMapX(MOTHERSHIP.x), toMapY(MOTHERSHIP.z), MOTHERSHIP.upperR * scale, 0, Math.PI * 2);
          ctx.stroke();

          ctx.fillStyle = '#1e293b';
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 1.2;
          for (let i = 0; i < UPPER_SPACE_PLATFORMS.length; i++) {
            const pf = UPPER_SPACE_PLATFORMS[i];
            const px = toMapX(pf.x - pf.w * 0.5);
            const py = toMapY(pf.z - pf.d * 0.5);
            ctx.fillRect(px, py, pf.w * scale, pf.d * scale);
            ctx.strokeRect(px, py, pf.w * scale, pf.d * scale);
          }
          ctx.fillStyle = '#0284c7';
          for (let i = 0; i < UPPER_SPACE_ROADS.length; i++) {
            const sr = UPPER_SPACE_ROADS[i];
            ctx.fillRect(toMapX(sr.x - sr.w * 0.5), toMapY(sr.z - sr.d * 0.5), sr.w * scale, sr.d * scale);
          }
          ctx.fillStyle = '#e2e8f0';
          for (let i = 0; i < spaceNpcs.length; i++) {
            ctx.fillRect(toMapX(spaceNpcs[i].x) - 1.2, toMapY(spaceNpcs[i].z) - 1.2, 2.4, 2.4);
          }
          ctx.fillStyle = '#38bdf8';
          for (let i = 0; i < spaceTrafficCars.length; i++) {
            ctx.fillRect(toMapX(spaceTrafficCars[i].x) - 1.8, toMapY(spaceTrafficCars[i].z) - 1.8, 3.6, 3.6);
          }
          ctx.fillStyle = '#4ade80';
          for (let i = 0; i < alienShips.length; i++) {
            if (alienShips[i].disabledTimer > 0) continue;
            ctx.beginPath();
            ctx.arc(toMapX(alienShips[i].x), toMapY(alienShips[i].z), 2.8, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // Outer Space Planets (Moon, Mars, Titan) & Orbital Station when ascending / in orbit
        if (actor.y > 130) {
          const planetColors = {
            moon: { fill: '#475569', stroke: '#cbd5e1', label: 'Moon' },
            mars: { fill: '#7c2d12', stroke: '#f97316', label: 'Mars' },
            titan: { fill: '#78350f', stroke: '#facc15', label: 'Titan' },
          };
          SPACE_PLANET_BASES.forEach((pb) => {
            const pc = planetColors[pb.id] || planetColors.moon;
            const px = toMapX(pb.x);
            const py = toMapY(pb.z);
            const pDist = Math.hypot(px - r, py - r);
            ctx.strokeStyle = pc.stroke;
            ctx.fillStyle = pc.fill;
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.arc(px, py, Math.max(6, pb.landRadius * scale), 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            if (pDist <= r - 8) {
              // Runway strip & railway loop indicator
              ctx.fillStyle = '#1e293b';
              ctx.fillRect(toMapX(pb.x - 66), toMapY(pb.z - 31), 132 * scale, 18 * scale);
              ctx.strokeStyle = pc.stroke;
              ctx.lineWidth = 1.0;
              ctx.strokeRect(toMapX(pb.x - 86), toMapY(pb.z - 72), 172 * scale, 144 * scale);
            } else {
              const pAng = Math.atan2(py - r, px - r);
              const rimX = r + Math.cos(pAng) * (r - 9);
              const rimY = r + Math.sin(pAng) * (r - 9);
              ctx.fillStyle = pc.stroke;
              ctx.beginPath();
              ctx.arc(rimX, rimY, 4.0, 0, Math.PI * 2);
              ctx.fill();
            }
          });

          ctx.strokeStyle = '#38bdf8';
          ctx.fillStyle = '#1e293b';
          const sx = toMapX(SPACE_STATION.x);
          const sy = toMapY(SPACE_STATION.z);
          ctx.beginPath();
          ctx.arc(sx, sy, Math.max(5, SPACE_STATION.landRadius * scale), 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }

        // Golden Coins
        ctx.fillStyle = '#facc15';
        for (let i = 0; i < coins.length; i++) {
          const c = coins[i];
          if (c.collected) continue;
          ctx.beginPath();
          ctx.arc(toMapX(c.x), toMapY(c.z), 2.8, 0, Math.PI * 2);
          ctx.fill();
        }

        // AI Traffic Dots (only active nearby vehicles)
        if (!inSpace) {
          ctx.fillStyle = '#cbd5e1';
          for (let i = 0; i < trafficCars.length; i++) {
            if (!trafficCars[i].active) continue;
            ctx.fillRect(toMapX(trafficCars[i].x) - 1.6, toMapY(trafficCars[i].z) - 1.6, 3.2, 3.2);
          }
        }

        // Train Coaches along Earth & Space Planet Railway Tracks
        for (let ti = 0; ti < trainsList.length; ti++) {
          const tr = trainsList[ti];
          if (!tr || !tr.coaches || Math.abs((tr.trackSpec ? tr.trackSpec.y : 0) - actor.y) > 170) continue;
          for (let c = 0; c < tr.coaches.length; c++) {
            const coach = tr.coaches[c];
            ctx.fillStyle = coach.isFlatbed ? '#f59e0b' : '#cbd5e1';
            ctx.beginPath();
            ctx.arc(toMapX(coach.x), toMapY(coach.z), 2.6, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // Vehicle Icons (Fighter Jet, Space Rocket, Train, Airliner, Airplane, Helicopter, Tank, Heavy Truck...)
        for (let i = 0; i < vehicles.length; i++) {
          const v = vehicles[i];
          if (v === activeVehicle) continue;
          if (Math.abs(v.y - actor.y) > 190) continue;
          const vx = toMapX(v.x);
          const vy = toMapY(v.z);
          const distFromCenter = Math.hypot(vx - r, vy - r);

          if (distFromCenter <= r - 7) {
            drawVehicleMinimapIcon(ctx, v.type, vx, vy, 0.96);
          } else if (
            v.type === 'fighter' ||
            v.type === 'rocket' ||
            v.type === 'train' ||
            v.type === 'airplane' ||
            v.type === 'airliner' ||
            v.type === 'helicopter' ||
            v.type === 'tank'
          ) {
            // Clamp key aircraft, train, rocket & armor indicators to the radar rim so player can locate them!
            const ang = Math.atan2(vy - r, vx - r);
            const rimR = r - 9;
            drawVehicleMinimapIcon(
              ctx,
              v.type,
              r + Math.cos(ang) * rimR,
              r + Math.sin(ang) * rimR,
              0.74
            );
          }
        }

        // Pedestrians + Police / Military Army Blips (Police/Army shown ONLY when wanted & enabled)
        if (!inSpace) {
          ctx.fillStyle = '#e2e8f0';
          for (let i = 0; i < pedestrians.length; i++) {
            const ped = pedestrians[i];
            if (!ped.active || ped.disabledTimer > 0) continue;
            ctx.fillRect(toMapX(ped.x) - 1.1, toMapY(ped.z) - 1.1, 2.2, 2.2);
          }
          if (policeEnabled && wantedLevel > 0) {
            const sirenFlash = Math.floor(elapsed * 6) % 2 === 0;
            for (let i = 0; i < policeCars.length; i++) {
              const pc = policeCars[i];
              if (!pc.active) continue;
              ctx.fillStyle = sirenFlash ? '#ef4444' : '#3b82f6';
              ctx.beginPath();
              ctx.arc(toMapX(pc.x), toMapY(pc.z), 3.6, 0, Math.PI * 2);
              ctx.fill();
              ctx.strokeStyle = '#ffffff';
              ctx.lineWidth = 1.0;
              ctx.stroke();
            }
            for (let i = 0; i < policeOfficers.length; i++) {
              const cop = policeOfficers[i];
              if (!cop.active || cop.disabledTimer > 0) continue;
              ctx.fillStyle = '#60a5fa';
              ctx.fillRect(toMapX(cop.x) - 1.6, toMapY(cop.z) - 1.6, 3.2, 3.2);
            }
            if (wantedLevel >= 6) {
              ctx.fillStyle = '#f97316';
              ctx.strokeStyle = '#fef08a';
              ctx.lineWidth = 1.0;
              for (let i = 0; i < armyTrucks.length; i++) {
                const tr = armyTrucks[i];
                if (!tr.active) continue;
                ctx.fillRect(toMapX(tr.x) - 3.0, toMapY(tr.z) - 3.0, 6.0, 6.0);
                ctx.strokeRect(toMapX(tr.x) - 3.0, toMapY(tr.z) - 3.0, 6.0, 6.0);
              }
              for (let i = 0; i < armySoldiers.length; i++) {
                const sol = armySoldiers[i];
                if (!sol.active || sol.disabledTimer > 0) continue;
                ctx.fillStyle = '#84cc16';
                ctx.fillRect(toMapX(sol.x) - 1.6, toMapY(sol.z) - 1.6, 3.2, 3.2);
              }
              const drawAirBlip = (x, z, color) => {
                const mx = toMapX(x);
                const my = toMapY(z);
                ctx.fillStyle = color;
                ctx.beginPath();
                ctx.moveTo(mx, my - 4.5);
                ctx.lineTo(mx + 4, my + 3.5);
                ctx.lineTo(mx - 4, my + 3.5);
                ctx.closePath();
                ctx.fill();
              };
              for (let i = 0; i < armyChoppers.length; i++) {
                const ch = armyChoppers[i];
                if (ch.active && ch.disabledTimer <= 0) drawAirBlip(ch.x, ch.z, '#ef4444');
              }
              for (let i = 0; i < armyJets.length; i++) {
                const jet = armyJets[i];
                if (jet.active && jet.disabledTimer <= 0) drawAirBlip(jet.x, jet.z, '#facc15');
              }
            }
          }
          // City Labels (Ellahabad & New Horizon — on-map or directional rim badge)
          [
            { label: 'Ellahabad', x: 960, z: 520, bg: 'rgba(6, 78, 59, 0.86)', border: '#facc15', text: '#fef08a', dot: '#10b981', w: 56 },
            { label: 'New Horizon', x: 40, z: -2940, bg: 'rgba(15, 23, 42, 0.88)', border: '#38bdf8', text: '#bae6fd', dot: '#0ea5e9', w: 68 },
          ].forEach((city) => {
            const cx = toMapX(city.x);
            const cy = toMapY(city.z);
            const cDist = Math.hypot(cx - r, cy - r);
            ctx.font = 'bold 10px "Plus Jakarta Sans", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            if (cDist <= r - 12) {
              ctx.fillStyle = city.bg;
              ctx.fillRect(cx - city.w * 0.5, cy - 19, city.w, 14);
              ctx.strokeStyle = city.border;
              ctx.lineWidth = 1;
              ctx.strokeRect(cx - city.w * 0.5, cy - 19, city.w, 14);
              ctx.fillStyle = city.text;
              ctx.fillText(city.label, cx, cy - 12);
            } else {
              const eAng = Math.atan2(cy - r, cx - r);
              const dotX = r + Math.cos(eAng) * (r - 8);
              const dotY = r + Math.sin(eAng) * (r - 8);
              ctx.fillStyle = city.dot;
              ctx.beginPath();
              ctx.arc(dotX, dotY, 4.2, 0, Math.PI * 2);
              ctx.fill();
              ctx.strokeStyle = city.text;
              ctx.lineWidth = 1.2;
              ctx.stroke();
              const lblX = THREE.MathUtils.clamp(r + Math.cos(eAng) * (r - 27), city.w * 0.5 + 2, size - city.w * 0.5 - 2);
              const lblY = THREE.MathUtils.clamp(r + Math.sin(eAng) * (r - 22), 14, size - 14);
              ctx.fillStyle = city.bg;
              ctx.fillRect(lblX - city.w * 0.5, lblY - 7, city.w, 14);
              ctx.fillStyle = city.text;
              ctx.fillText(city.label, lblX, lblY);
            }
          });
        }

        // Player Center Directional Arrow
        ctx.translate(r, r);
        ctx.rotate(-actor.heading);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(0, -7);
        ctx.lineTo(5, 6);
        ctx.lineTo(0, 3);
        ctx.lineTo(-5, 6);
        ctx.closePath();
        ctx.fill();

        ctx.restore();
      }

      // =========================================================================
      // 14. Engine Audio Update, Sky-to-Space Transition, Resize & Main Loop
      // =========================================================================
      window.addEventListener('resize', syncRendererSize);
      if (typeof ResizeObserver !== 'undefined' && viewportEl) {
        const ro = new ResizeObserver(syncRendererSize);
        ro.observe(viewportEl);
      }

      if (!isSoftwareGl && !isMobileOrLowRam) {
        try {
          renderer.compile(scene, camera);
        } catch {
          // Allow lazy shader compilation on render if pre-compile is unsupported
        }
      }

      const clock = new THREE.Clock();
      let frameId = 0;
      let lastMinimapMs = -100;

      function tick() {
        const dt = Math.min(clock.getDelta(), 0.05);
        const elapsed = clock.elapsedTime;
        const nowMs = performance.now();

        // Ambient animated base scenery (radars, orbital station centrifuge, helipad beacons, windsock)
        airportRadar.rotation.y = elapsed * 1.4;
        milRadar.rotation.y = -elapsed * 1.1;
        stationSpinner.rotation.y = elapsed * 0.28;
        windsockCone.rotation.y = Math.sin(elapsed * 3.0) * 0.14;
        const beaconPulse = 0.6 + 1.4 * Math.abs(Math.sin(elapsed * 3.5));
        for (let b = 0; b < heliBeacons.length; b++) {
          heliBeacons[b].emissiveIntensity = beaconPulse;
        }

        updateAllVehicles(dt);
        updateFootPhysics(dt);
        const pActor = activeVehicle || footState;
        updateDistanceCulling(pActor.x, pActor.y, pActor.z);
        updateTrafficAndPolice(dt, elapsed);
        updateJungleAndSpaceEntities(dt, elapsed);
        updateBullets(dt);
        updateCoins(elapsed);
        updateParticles(dt);
        updateCamera(dt);

        // Smooth Atmospheric-to-Outer-Space Sky, Fog & Dynamic Render Distance
        const altY = Math.max(pActor.y, camera.position.y);
        const spaceMix = THREE.MathUtils.smoothstep(altY, 95, 310);
        const spaceFar = graphicsQuality === 'low' ? 1100 : 1600;
        const targetFar = THREE.MathUtils.lerp(qualityConfig.camFarGround, spaceFar, spaceMix);
        if (Math.abs(camera.far - targetFar) > 6) {
          camera.far = targetFar;
          camera.updateProjectionMatrix();
        }
        skyDome.position.copy(camera.position);
        skyDome.scale.setScalar(camera.far * 0.75);

        const inJungleZone =
          pActor.x >= JUNGLE_BOUNDS.minX &&
          pActor.x <= JUNGLE_BOUNDS.maxX &&
          pActor.z >= JUNGLE_BOUNDS.minZ &&
          pActor.z <= JUNGLE_BOUNDS.maxZ;
        const jungleBorderEdge = inJungleZone
          ? Math.min(
              pActor.x - JUNGLE_BOUNDS.minX,
              JUNGLE_BOUNDS.maxX - pActor.x,
              pActor.z - JUNGLE_BOUNDS.minZ,
              JUNGLE_BOUNDS.maxZ - pActor.z
            )
          : 0;
        const jungleMix = THREE.MathUtils.clamp(jungleBorderEdge / 65, 0, 1) * (1 - spaceMix);

        skyMat.uniforms.topColor.value.copy(DAY_TOP).lerp(SPACE_TOP, spaceMix);
        skyMat.uniforms.midColor.value.copy(DAY_MID).lerp(SPACE_MID, spaceMix);
        skyMat.uniforms.horizonColor.value.copy(DAY_HORIZ).lerp(SPACE_HORIZ, spaceMix);
        scene.background.copy(DAY_BG).lerp(JUNGLE_FOG, jungleMix * 0.55).lerp(SPACE_BG, spaceMix);
        scene.fog.color.copy(DAY_FOG).lerp(JUNGLE_FOG, jungleMix).lerp(SPACE_BG, spaceMix);
        const jungleFogTarget = graphicsQuality === 'low' ? 0.0068 : 0.0046;
        const groundFogDensity = THREE.MathUtils.lerp(qualityConfig.fogDensityGround, jungleFogTarget, jungleMix);
        scene.fog.density = THREE.MathUtils.lerp(groundFogDensity, 0.00004, spaceMix);
        hemiLight.intensity = THREE.MathUtils.lerp(qualityConfig.hemiGround, 0.58, spaceMix);
        starMat.opacity = spaceMix;
        cloudInst.visible = spaceMix < 0.98;
        cloudMat.opacity = 0.92 * (1 - spaceMix);

        if (nowMs - lastMinimapMs >= 50) {
          lastMinimapMs = nowMs;
          drawMinimap(elapsed);
        }
        updateRadioAudio(nowMs);

        if (audioCtx && sfxEnabled && engineGain && driftGain) {
          if (activeVehicle && activeVehicle.type !== 'bicycle') {
            const v = activeVehicle;
            const spd = v.spec.isPlane
              ? Math.abs(v.airSpeed)
              : v.spec.isRocket
              ? Math.hypot(v.vx, v.vy, v.vz)
              : v.spec.isTrain
              ? Math.abs(v.trainSpeed)
              : Math.hypot(v.vx, v.vz);
            const ratio = THREE.MathUtils.clamp(spd / v.spec.maxSpeed, 0, 1);

            let baseFreq = 52;
            let freqSpan = 150;
            let vol = 0.025 + ratio * 0.045;
            if (v.type === 'fighter') {
              baseFreq = 112;
              freqSpan = 240;
              vol = 0.032 + v.throttle * 0.058;
            } else if (v.spec.isPlane) {
              baseFreq = 86;
              freqSpan = 190;
              vol = 0.03 + v.throttle * 0.055;
            } else if (v.spec.isRocket) {
              baseFreq = 40;
              freqSpan = 96;
              vol = 0.02 + Math.min(1, v.throttle + ratio * 0.5) * 0.072;
            } else if (v.spec.isTrain) {
              baseFreq = 34;
              freqSpan = 52;
              vol = 0.028 + ratio * 0.045;
            } else if (v.type === 'helicopter') {
              baseFreq = 32;
              freqSpan = 26;
              vol = 0.035 + (v.rotorSpeed / 34) * 0.04;
            } else if (v.type === 'tank' || v.type === 'bus' || v.type === 'armytruck' || v.type === 'truck') {
              baseFreq = 38;
              freqSpan = 65;
            } else if (v.type === 'motorcycle') {
              baseFreq = 72;
              freqSpan = 185;
            }

            engineOsc.frequency.setTargetAtTime(baseFreq + ratio * freqSpan, audioCtx.currentTime, 0.06);
            engineGain.gain.setTargetAtTime(vol, audioCtx.currentTime, 0.08);
            driftGain.gain.setTargetAtTime(v.drifting ? 0.065 : 0, audioCtx.currentTime, 0.05);
          } else {
            engineGain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.08);
            driftGain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.05);
          }
        }

        renderer.render(scene, camera);
        frameId = requestAnimationFrame(tick);
      }

      tick();
    
}
