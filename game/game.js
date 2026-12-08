/* ============================================================================
 * LIFESTYLE AFRICAN — Gaborone 3D Open-World Prototype (Three.js + Offline)
 * Original code & procedural 3D city, vehicles, pedestrians, missions, SAPS.
 * ============================================================================ */
(() => {
  'use strict';

  const WORLD_SIZE = 2400;
  const BLOCK = 240;
  const ROAD_W = 56;
  const SAVE_KEY = 'lifestyle_african_save_v1';

  // ---- DOM ----
  const $ = (id) => document.getElementById(id);
  const canvas = $('game');
  const minimapCanvas = $('minimap');
  const mmCtx = minimapCanvas ? minimapCanvas.getContext('2d') : null;

  const ui = {
    mainMenu: $('mainMenu'),
    pauseMenu: $('pauseMenu'),
    msgBusted: $('msgBusted'),
    msgWasted: $('msgWasted'),
    btnPlay: $('btnPlay'),
    btnContinue: $('btnContinue'),
    btnResume: $('btnResume'),
    btnSave: $('btnSave'),
    btnQuit: $('btnQuit'),
    money: $('money'),
    health: $('health'),
    stars: $('stars'),
    objective: $('objective'),
    prompt: $('prompt'),
    speedo: $('speedo'),
    toast: $('toast'),
    clock: $('clock'),
    radioinfo: $('radioinfo'),
    touchJoy: $('touchJoy'),
    touchKnob: $('touchKnob'),
    tbEnter: $('tbEnter'),
    tbPunch: $('tbPunch'),
    tbSprint: $('tbSprint'),
    tbBrake: $('tbBrake'),
    tbRadio: $('tbRadio'),
    tbPause: $('tbPause'),
  };

  // ---- Audio (procedural WebAudio) ----
  let audioCtx = null;
  let muted = false;
  const STATIONS = [
    { name: 'RB2 — Gaborone Beats', freq: 110 },
    { name: 'Yarona FM — City Drive', freq: 146.8 },
    { name: 'Duma FM — Sunset Soul', freq: 98 },
    { name: 'Radio Off', freq: 0 },
  ];
  let stationIdx = 0;

  function ensureAudio() {
    if (muted || typeof window === 'undefined') return;
    if (!audioCtx && (window.AudioContext || window.webkitAudioContext)) {
      const AC = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
  }

  function beep(freq = 440, dur = 0.08, type = 'sine', vol = 0.06) {
    if (muted || !audioCtx) return;
    try {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = type;
      o.frequency.value = freq;
      g.gain.setValueAtTime(vol, audioCtx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + dur);
      o.connect(g);
      g.connect(audioCtx.destination);
      o.start();
      o.stop(audioCtx.currentTime + dur);
    } catch (_) {}
  }

  // ---- State ----
  let state = 'menu'; // 'menu' | 'playing' | 'paused' | 'busted' | 'wasted'
  let gameTime = 16.5 * 60; // 16:30 golden hour
  let toastTimer = 0;
  let stateTimer = 0;

  const keys = Object.create(null);
  const touchInput = { active: false, dx: 0, dy: 0, sprint: false, brake: false };

  const player = {
    x: 0,
    y: 0,
    angle: 0,
    vx: 0,
    vy: 0,
    speed: 0,
    hp: 100,
    money: 250,
    wanted: 0,
    wantedTimer: 0,
    inCar: null,
    punchCd: 0,
    walkPhase: 0,
  };

  const cars = [];
  const peds = [];
  const buildings = [];
  const missions = [
    {
      id: 'm1',
      title: 'Main Mall Pickup',
      desc: 'Grab the package near Main Mall and deliver it to Riverwalk.',
      giver: { x: 120, y: 120 },
      target: { x: 600, y: -360 },
      points: [{ x: 600, y: -360 }],
      giverX: 120, giverY: 120,
      targetX: 600, targetY: -360,
      reward: 250,
    },
    {
      id: 'm2',
      title: 'Station Taxi Run',
      desc: 'Drive a VIP from Gaborone Station to Phakalane.',
      giver: { x: -360, y: 120 },
      target: { x: 360, y: 600 },
      points: [{ x: 360, y: 600 }],
      giverX: -360, giverY: 120,
      targetX: 360, targetY: 600,
      reward: 350,
    },
    {
      id: 'm3',
      title: 'CBD Express',
      desc: 'Deliver urgent documents across the Central Business District.',
      giver: { x: -120, y: -360 },
      target: { x: -600, y: 360 },
      points: [{ x: -600, y: 360 }],
      giverX: -120, giverY: -360,
      targetX: -600, targetY: 360,
      reward: 500,
    },
    {
      id: 'm4',
      title: 'Game City Dash',
      desc: 'Beat the clock to Game City.',
      giver: { x: 360, y: -120 },
      target: { x: -360, y: -600 },
      points: [{ x: -360, y: -600 }],
      giverX: 360, giverY: -120,
      targetX: -360, targetY: -600,
      reward: 400,
    },
  ];
  let activeMission = null;
  let missionGiverIdx = 0;

  // ---- 3D Three.js Scene (when THREE is available) ----
  const hasThree = typeof THREE !== 'undefined';
  let renderer, scene, camera, sunLight;
  let playerMesh = null;
  let playerParts = null;
  let missionBeacon = null;
  const carMeshes = new Map();
  const pedMeshes = new Map();

  function init3D() {
    if (!hasThree || renderer) return;
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth || 1280, window.innerHeight || 720, false);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0xd99b66);
    scene.fog = new THREE.FogExp2(0xd99b66, 0.0018);

    camera = new THREE.PerspectiveCamera(60, (window.innerWidth || 1280) / (window.innerHeight || 720), 0.5, 1400);

    // Lighting: African golden-hour sun + warm hemisphere light
    const hemi = new THREE.HemisphereLight(0xffe6c7, 0x2b303a, 0.75);
    scene.add(hemi);

    sunLight = new THREE.DirectionalLight(0xfff1d6, 1.35);
    sunLight.position.set(180, 260, 140);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 1024;
    sunLight.shadow.mapSize.height = 1024;
    sunLight.shadow.camera.near = 20;
    sunLight.shadow.camera.far = 700;
    const d = 220;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    scene.add(sunLight);
    scene.add(sunLight.target);

    // Ground plane (savanna/concrete base)
    const groundGeo = new THREE.PlaneGeometry(WORLD_SIZE * 1.4, WORLD_SIZE * 1.4);
    const groundMat = new THREE.MeshLambertMaterial({ color: 0x3b3d38 });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    // Roads grid
    const roadMat = new THREE.MeshLambertMaterial({ color: 0x22252b });
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xe6b800 });
    for (let g = -WORLD_SIZE / 2; g <= WORLD_SIZE / 2; g += BLOCK) {
      const hRoad = new THREE.Mesh(new THREE.PlaneGeometry(WORLD_SIZE, ROAD_W), roadMat);
      hRoad.rotation.x = -Math.PI / 2;
      hRoad.position.set(0, 0.05, g);
      hRoad.receiveShadow = true;
      scene.add(hRoad);

      const vRoad = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_W, WORLD_SIZE), roadMat);
      vRoad.rotation.x = -Math.PI / 2;
      vRoad.position.set(g, 0.06, 0);
      vRoad.receiveShadow = true;
      scene.add(vRoad);

      const hLine = new THREE.Mesh(new THREE.PlaneGeometry(WORLD_SIZE, 1.2), lineMat);
      hLine.rotation.x = -Math.PI / 2;
      hLine.position.set(0, 0.08, g);
      scene.add(hLine);

      const vLine = new THREE.Mesh(new THREE.PlaneGeometry(1.2, WORLD_SIZE), lineMat);
      vLine.rotation.x = -Math.PI / 2;
      vLine.position.set(g, 0.09, 0);
      scene.add(vLine);
    }

    // Buildings & Trees
    const bPalette = [0xc9b99b, 0x8d99ae, 0xd4a373, 0x6c757d, 0xb5838d, 0xa3b18a];
    const trunkMat = new THREE.MeshLambertMaterial({ color: 0x5c4033 });
    const leafMat = new THREE.MeshLambertMaterial({ color: 0x3a6b35 });

    for (const b of buildings) {
      const h = 24 + ((Math.abs(b.x * 7 + b.y * 13) % 70));
      const color = bPalette[Math.abs(Math.floor(b.x + b.y)) % bPalette.length];
      const mat = new THREE.MeshLambertMaterial({ color });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(b.w, h, b.h), mat);
      mesh.position.set(b.x + b.w / 2, h / 2, b.y + b.h / 2);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      scene.add(mesh);

      // Rooftop rim
      const roof = new THREE.Mesh(
        new THREE.BoxGeometry(b.w + 2, 2, b.h + 2),
        new THREE.MeshLambertMaterial({ color: 0x2b2d42 })
      );
      roof.position.set(b.x + b.w / 2, h + 1, b.y + b.h / 2);
      scene.add(roof);

      // Add a tree near some blocks
      if ((Math.abs(b.x + b.y) % 3) === 0) {
        const tx = b.x - 10;
        const tz = b.y - 10;
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.6, 10, 6), trunkMat);
        trunk.position.set(tx, 5, tz);
        trunk.castShadow = true;
        scene.add(trunk);
        const canopy = new THREE.Mesh(new THREE.DodecahedronGeometry(7, 0), leafMat);
        canopy.position.set(tx, 12, tz);
        canopy.scale.set(1.3, 0.7, 1.3);
        canopy.castShadow = true;
        scene.add(canopy);
      }
    }

    // Player 3D articulated mesh
    playerMesh = new THREE.Group();
    const skinMat = new THREE.MeshLambertMaterial({ color: 0x6f4e37 });
    const shirtMat = new THREE.MeshLambertMaterial({ color: 0xffb703 });
    const pantsMat = new THREE.MeshLambertMaterial({ color: 0x1d3557 });

    const torso = new THREE.Mesh(new THREE.BoxGeometry(3.2, 4.2, 1.8), shirtMat);
    torso.position.y = 6.2;
    torso.castShadow = true;
    const head = new THREE.Mesh(new THREE.BoxGeometry(2.0, 2.0, 2.0), skinMat);
    head.position.y = 9.5;
    head.castShadow = true;
    const legL = new THREE.Mesh(new THREE.BoxGeometry(1.3, 4.0, 1.4), pantsMat);
    legL.position.set(-0.85, 2.0, 0);
    legL.castShadow = true;
    const legR = new THREE.Mesh(new THREE.BoxGeometry(1.3, 4.0, 1.4), pantsMat);
    legR.position.set(0.85, 2.0, 0);
    legR.castShadow = true;
    const armL = new THREE.Mesh(new THREE.BoxGeometry(1.0, 3.6, 1.0), skinMat);
    armL.position.set(-2.2, 6.2, 0);
    const armR = new THREE.Mesh(new THREE.BoxGeometry(1.0, 3.6, 1.0), skinMat);
    armR.position.set(2.2, 6.2, 0);

    playerMesh.add(torso, head, legL, legR, armL, armR);
    playerParts = { legL, legR, armL, armR };
    scene.add(playerMesh);

    // Load uploaded realistic 3D character model (091_W_Aya_30K.obj) if available
    if (typeof THREE.OBJLoader === 'function') {
      const loader = new THREE.OBJLoader();
      loader.load(
        'models/091_W_Aya_30K.obj',
        (obj) => {
          const box = new THREE.Box3().setFromObject(obj);
          const size = new THREE.Vector3();
          box.getSize(size);
          const scale = 10.5 / Math.max(size.y, 0.001);
          obj.scale.setScalar(scale);
          const center = new THREE.Vector3();
          box.getCenter(center);
          obj.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
          obj.traverse((child) => {
            if (child.isMesh) {
              child.castShadow = true;
              child.receiveShadow = true;
              if (!child.material) {
                child.material = new THREE.MeshLambertMaterial({ color: 0xd4a373 });
              }
            }
          });
          // Replace procedural box character with the realistic OBJ model
          while (playerMesh.children.length > 0) playerMesh.remove(playerMesh.children[0]);
          playerParts = null;
          playerMesh.add(obj);
        },
        undefined,
        () => {}
      );
    }

    // Glowing Mission Beacon
    missionBeacon = new THREE.Mesh(
      new THREE.CylinderGeometry(3.5, 3.5, 40, 16, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffb703, transparent: true, opacity: 0.45, side: THREE.DoubleSide })
    );
    scene.add(missionBeacon);

    // Populate 3D meshes for cars and peds already created by buildWorld()
    for (const c of cars) {
      if (!carMeshes.get(c)) carMeshes.set(c, makeCarMesh(c));
    }
    for (const p of peds) {
      if (!pedMeshes.get(p)) pedMeshes.set(p, makePedMesh(p));
    }
  }

  function makeCarMesh(car) {
    if (!hasThree || !scene) return null;
    const g = new THREE.Group();
    const bodyColor = car.isPolice ? 0x111827 : car.color;
    const bodyMat = new THREE.MeshLambertMaterial({ color: bodyColor });
    const glassMat = new THREE.MeshLambertMaterial({ color: 0x1e293b });
    const wheelMat = new THREE.MeshLambertMaterial({ color: 0x111111 });

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(car.w, 3.2, car.l), bodyMat);
    chassis.position.y = 2.4;
    chassis.castShadow = true;
    chassis.receiveShadow = true;
    g.add(chassis);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(car.w * 0.84, 2.4, car.l * 0.52), glassMat);
    cabin.position.set(0, 5.0, -car.l * 0.06);
    cabin.castShadow = true;
    g.add(cabin);

    if (car.isPolice) {
      const bar = new THREE.Mesh(
        new THREE.BoxGeometry(car.w * 0.6, 0.8, 1.6),
        new THREE.MeshBasicMaterial({ color: 0x3b82f6 })
      );
      bar.position.set(0, 6.6, 0);
      g.add(bar);
    }

    const wheelGeo = new THREE.CylinderGeometry(1.3, 1.3, 1.0, 10);
    wheelGeo.rotateZ(Math.PI / 2);
    const wx = car.w * 0.52;
    const wz = car.l * 0.32;
    for (const [sx, sz] of [[-wx, wz], [wx, wz], [-wx, -wz], [wx, -wz]]) {
      const w = new THREE.Mesh(wheelGeo, wheelMat);
      w.position.set(sx, 1.3, sz);
      g.add(w);
    }

    scene.add(g);
    return g;
  }

  function makePedMesh(ped) {
    if (!hasThree || !scene) return null;
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 5.0, 1.6),
      new THREE.MeshLambertMaterial({ color: ped.color })
    );
    body.position.y = 4.5;
    body.castShadow = true;
    const head = new THREE.Mesh(
      new THREE.BoxGeometry(1.8, 1.8, 1.8),
      new THREE.MeshLambertMaterial({ color: 0x5c3a21 })
    );
    head.position.y = 8.0;
    g.add(body, head);
    scene.add(g);
    return g;
  }

  // ---- World Generation ----
  function buildWorld() {
    buildings.length = 0;
    cars.length = 0;
    peds.length = 0;

    for (let gx = -WORLD_SIZE / 2; gx < WORLD_SIZE / 2; gx += BLOCK) {
      for (let gy = -WORLD_SIZE / 2; gy < WORLD_SIZE / 2; gy += BLOCK) {
        const bx = gx + ROAD_W / 2 + 12;
        const by = gy + ROAD_W / 2 + 12;
        const bw = BLOCK - ROAD_W - 24;
        const bh = BLOCK - ROAD_W - 24;
        if (bw > 20 && bh > 20) {
          buildings.push({ x: bx, y: by, w: bw, h: bh });
        }
      }
    }

    const carColors = [0xe63946, 0x457b9d, 0xf4a261, 0x2a9d8f, 0xe9c46a, 0xffffff, 0x4a4e69];
    for (let i = 0; i < 56; i++) {
      const horizontal = i % 2 === 0;
      const laneIdx = Math.floor(Math.random() * 9) - 4;
      const roadCoord = laneIdx * BLOCK;
      const dir = Math.random() < 0.5 ? 1 : -1;
      // Left-hand traffic offset
      const laneOffset = dir * -12;
      const x = horizontal ? (Math.random() - 0.5) * (WORLD_SIZE - 200) : roadCoord + laneOffset;
      const y = horizontal ? roadCoord + laneOffset : (Math.random() - 0.5) * (WORLD_SIZE - 200);
      const angle = horizontal ? (dir > 0 ? 0 : Math.PI) : (dir > 0 ? Math.PI / 2 : -Math.PI / 2);
      const car = {
        x, y, angle,
        vx: 0, vy: 0, speed: 0,
        w: 11, l: 22,
        maxSpeed: 320 + Math.random() * 80,
        color: carColors[i % carColors.length],
        isPolice: false,
        aiSpeed: 90 + Math.random() * 50,
        driver: true,
      };
      cars.push(car);
      if (hasThree) carMeshes.set(car, makeCarMesh(car));
    }

    const pedColors = [0xd62828, 0x003049, 0xf77f00, 0x2a9d8f, 0x6d597a, 0x588157];
    for (let i = 0; i < 70; i++) {
      const ped = {
        x: (Math.random() - 0.5) * (WORLD_SIZE - 160),
        y: (Math.random() - 0.5) * (WORLD_SIZE - 160),
        angle: Math.random() * Math.PI * 2,
        speed: 35 + Math.random() * 20,
        color: pedColors[i % pedColors.length],
        down: false,
        downTimer: 0,
      };
      peds.push(ped);
      if (hasThree) pedMeshes.set(ped, makePedMesh(ped));
    }
  }

  // ---- Helpers ----
  function showToast(title, sub = '') {
    if (!ui.toast) return;
    ui.toast.innerHTML = `${title}${sub ? `<span class="sub">${sub}</span>` : ''}`;
    ui.toast.classList.add('show');
    toastTimer = 3.0;
  }

  function updateHUD() {
    if (ui.money) ui.money.textContent = `P${Math.floor(player.money)}`;
    if (ui.health) ui.health.style.width = `${Math.max(0, Math.min(100, player.hp))}%`;
    if (ui.stars) {
      let html = '';
      for (let i = 0; i < 5; i++) {
        html += `<span class="${i < player.wanted ? 'on' : 'off'}">★</span>`;
      }
      ui.stars.innerHTML = html;
    }
    if (ui.clock) {
      const mins = Math.floor(gameTime) % (24 * 60);
      const hh = String(Math.floor(mins / 60)).padStart(2, '0');
      const mm = String(mins % 60).padStart(2, '0');
      ui.clock.textContent = `${hh}:${mm}`;
    }
    if (ui.objective) {
      if (activeMission) {
        ui.objective.innerHTML = `${activeMission.title}<span class="sub">${activeMission.desc}</span>`;
        ui.objective.classList.add('show');
      } else {
        const g = missions[missionGiverIdx];
        ui.objective.innerHTML = `Free Roam — Gaborone<span class="sub">Head to the gold beacon for: ${g.title}</span>`;
        ui.objective.classList.add('show');
      }
    }
    if (ui.speedo) {
      if (player.inCar) {
        const kmh = Math.round(Math.abs(player.inCar.speed) * 0.36);
        ui.speedo.innerHTML = `${kmh} <small>KM/H</small><div class="cartype">${player.inCar.isPolice ? 'SAPS Cruiser' : 'City Sedan'}</div>`;
        ui.speedo.classList.add('show');
      } else {
        ui.speedo.classList.remove('show');
      }
    }
  }

  function setState(next) {
    state = next;
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('playing', next === 'playing');
    }
    if (ui.mainMenu) ui.mainMenu.classList.toggle('hidden', next !== 'menu');
    if (ui.pauseMenu) ui.pauseMenu.classList.toggle('hidden', next !== 'paused');
    if (ui.msgBusted) ui.msgBusted.classList.toggle('hidden', next !== 'busted');
    if (ui.msgWasted) ui.msgWasted.classList.toggle('hidden', next !== 'wasted');
  }

  function saveGame() {
    try {
      const data = {
        money: player.money,
        hp: player.hp,
        x: player.x,
        y: player.y,
        missionGiverIdx,
      };
      localStorage.setItem(SAVE_KEY, JSON.stringify(data));
      showToast('Game Saved', 'Progress stored offline');
    } catch (_) {}
  }

  function loadGame() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return false;
      const data = JSON.parse(raw);
      player.money = data.money ?? 250;
      player.hp = data.hp ?? 100;
      player.x = data.x ?? 0;
      player.y = data.y ?? 0;
      missionGiverIdx = data.missionGiverIdx ?? 0;
      return true;
    } catch (_) {
      return false;
    }
  }

  // ---- Actions ----
  function enterOrExitCar() {
    if (state !== 'playing') return;
    if (player.inCar) {
      const c = player.inCar;
      player.inCar = null;
      player.x = c.x + Math.cos(c.angle + Math.PI / 2) * 18;
      player.y = c.y + Math.sin(c.angle + Math.PI / 2) * 18;
      beep(240, 0.08, 'triangle');
      return;
    }
    let best = null;
    let bestD = 42;
    for (const c of cars) {
      const d = Math.hypot(c.x - player.x, c.y - player.y);
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    if (best) {
      player.inCar = best;
      best.driver = false;
      if (best.isPolice && player.wanted < 2) {
        player.wanted = 2;
        player.wantedTimer = 25;
      }
      beep(360, 0.1, 'sawtooth');
    }
  }

  function doPunch() {
    if (state !== 'playing' || player.inCar || player.punchCd > 0) return;
    player.punchCd = 0.35;
    beep(180, 0.06, 'square');
    for (const p of peds) {
      if (p.down) continue;
      const d = Math.hypot(p.x - player.x, p.y - player.y);
      if (d < 28) {
        p.down = true;
        p.downTimer = 6;
        player.wanted = Math.min(5, player.wanted + 1);
        player.wantedTimer = 25;
        spawnPoliceIfNeeded();
        beep(120, 0.12, 'sawtooth');
        break;
      }
    }
  }

  function cycleRadio() {
    stationIdx = (stationIdx + 1) % STATIONS.length;
    const st = STATIONS[stationIdx];
    if (ui.radioinfo) {
      ui.radioinfo.textContent = `📻 ${st.name}`;
      ui.radioinfo.classList.add('show');
    }
    if (st.freq > 0) beep(st.freq * 2, 0.12, 'sine');
  }

  function spawnPoliceIfNeeded() {
    if (player.wanted <= 0) return;
    const policeCount = cars.filter((c) => c.isPolice).length;
    const target = Math.min(4, player.wanted);
    for (let i = policeCount; i < target; i++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = 260 + Math.random() * 140;
      const cop = {
        x: player.x + Math.cos(ang) * dist,
        y: player.y + Math.sin(ang) * dist,
        angle: ang + Math.PI,
        vx: 0, vy: 0, speed: 0,
        w: 11, l: 22,
        maxSpeed: 370,
        color: 0x111827,
        isPolice: true,
        aiSpeed: 220,
        driver: true,
      };
      cars.push(cop);
      if (hasThree) carMeshes.set(cop, makeCarMesh(cop));
    }
  }

  // ---- Simulation Step ----
  function step(dt) {
    if (toastTimer > 0) {
      toastTimer -= dt;
      if (toastTimer <= 0 && ui.toast) ui.toast.classList.remove('show');
    }

    if (state === 'busted' || state === 'wasted') {
      stateTimer -= dt;
      if (stateTimer <= 0) {
        player.hp = 100;
        player.wanted = 0;
        player.inCar = null;
        player.x = 0;
        player.y = 0;
        setState('playing');
      }
      return;
    }

    if (state !== 'playing') return;

    gameTime += dt * 0.5;
    if (player.punchCd > 0) player.punchCd -= dt;

    // Input vector
    let ix = 0, iy = 0;
    if (keys.KeyW || keys.ArrowUp) iy -= 1;
    if (keys.KeyS || keys.ArrowDown) iy += 1;
    if (keys.KeyA || keys.ArrowLeft) ix -= 1;
    if (keys.KeyD || keys.ArrowRight) ix += 1;
    if (touchInput.active) {
      ix += touchInput.dx;
      iy += touchInput.dy;
    }
    const mag = Math.hypot(ix, iy);
    if (mag > 1) { ix /= mag; iy /= mag; }

    const sprinting = !!(keys.ShiftLeft || keys.ShiftRight || touchInput.sprint);
    const braking = !!(keys.Space || touchInput.brake);

    if (player.inCar) {
      const c = player.inCar;
      const throttle = -iy; // W / up = forward
      const steer = ix;
      const accel = 420;
      if (braking) {
        c.speed *= Math.max(0, 1 - 6 * dt);
      } else if (Math.abs(throttle) > 0.05) {
        c.speed += throttle * accel * dt;
      } else {
        c.speed *= Math.max(0, 1 - 1.8 * dt);
      }
      c.speed = Math.max(-140, Math.min(c.maxSpeed, c.speed));
      if (Math.abs(c.speed) > 8) {
        c.angle += steer * 2.4 * (c.speed > 0 ? 1 : -1) * dt;
      }
      c.x += Math.cos(c.angle) * c.speed * dt;
      c.y += Math.sin(c.angle) * c.speed * dt;
      c.x = Math.max(-WORLD_SIZE / 2, Math.min(WORLD_SIZE / 2, c.x));
      c.y = Math.max(-WORLD_SIZE / 2, Math.min(WORLD_SIZE / 2, c.y));
      player.x = c.x;
      player.y = c.y;
      player.angle = c.angle;
    } else {
      const moveSpeed = sprinting ? 210 : 125;
      if (mag > 0.05) {
        player.vx = ix * moveSpeed;
        player.vy = iy * moveSpeed;
        player.angle = Math.atan2(player.vy, player.vx);
        player.walkPhase += dt * (sprinting ? 14 : 9);
      } else {
        player.vx = 0;
        player.vy = 0;
      }
      player.x = Math.max(-WORLD_SIZE / 2, Math.min(WORLD_SIZE / 2, player.x + player.vx * dt));
      player.y = Math.max(-WORLD_SIZE / 2, Math.min(WORLD_SIZE / 2, player.y + player.vy * dt));
    }

    // AI Cars & Police
    for (const c of cars) {
      if (c === player.inCar) continue;
      if (c.isPolice && player.wanted > 0) {
        const dx = player.x - c.x;
        const dy = player.y - c.y;
        const dist = Math.hypot(dx, dy);
        c.angle = Math.atan2(dy, dx);
        c.speed = Math.min(c.maxSpeed, 180 + player.wanted * 30);
        c.x += Math.cos(c.angle) * c.speed * dt;
        c.y += Math.sin(c.angle) * c.speed * dt;
        if (dist < 24 && (!player.inCar || Math.abs(player.inCar.speed) < 30)) {
          player.money = Math.floor(player.money * 0.9);
          stateTimer = 2.5;
          setState('busted');
          return;
        }
      } else if (c.driver) {
        c.x += Math.cos(c.angle) * c.aiSpeed * dt;
        c.y += Math.sin(c.angle) * c.aiSpeed * dt;
        if (c.x > WORLD_SIZE / 2) c.x = -WORLD_SIZE / 2;
        if (c.x < -WORLD_SIZE / 2) c.x = WORLD_SIZE / 2;
        if (c.y > WORLD_SIZE / 2) c.y = -WORLD_SIZE / 2;
        if (c.y < -WORLD_SIZE / 2) c.y = WORLD_SIZE / 2;
      }
    }

    // Pedestrians
    for (const p of peds) {
      if (p.down) {
        p.downTimer -= dt;
        if (p.downTimer <= 0) p.down = false;
        continue;
      }
      p.x += Math.cos(p.angle) * p.speed * dt;
      p.y += Math.sin(p.angle) * p.speed * dt;
      if (Math.abs(p.x) > WORLD_SIZE / 2 || Math.abs(p.y) > WORLD_SIZE / 2) {
        p.angle += Math.PI;
      }
    }

    // Wanted decay
    if (player.wanted > 0) {
      spawnPoliceIfNeeded();
      player.wantedTimer -= dt;
      if (player.wantedTimer <= 0) {
        player.wanted = Math.max(0, player.wanted - 1);
        player.wantedTimer = 20;
      }
    }

    // Missions
    if (!activeMission) {
      const g = missions[missionGiverIdx];
      if (Math.hypot(player.x - g.giverX, player.y - g.giverY) < 28) {
        activeMission = g;
        showToast(g.title, g.desc);
        beep(520, 0.14, 'triangle');
      }
    } else {
      if (Math.hypot(player.x - activeMission.targetX, player.y - activeMission.targetY) < 32) {
        player.money += activeMission.reward;
        showToast('Mission Complete!', `+P${activeMission.reward}`);
        beep(660, 0.2, 'triangle');
        activeMission = null;
        missionGiverIdx = (missionGiverIdx + 1) % missions.length;
      }
    }

    updateHUD();
  }

  // ---- Render 3D + Minimap ----
  function render() {
    if (hasThree && renderer && scene && camera) {
      // Sync player 3D mesh
      if (playerMesh) {
        playerMesh.visible = !player.inCar;
        playerMesh.position.set(player.x, 0, player.y);
        playerMesh.rotation.y = -player.angle + Math.PI / 2;
        if (playerParts) {
          const swing = (Math.hypot(player.vx, player.vy) > 5) ? Math.sin(player.walkPhase) * 0.6 : 0;
          playerParts.legL.rotation.x = swing;
          playerParts.legR.rotation.x = -swing;
          playerParts.armL.rotation.x = -swing * 0.8;
          playerParts.armR.rotation.x = swing * 0.8;
        }
      }

      // Sync cars
      for (const c of cars) {
        const m = carMeshes.get(c);
        if (m) {
          m.position.set(c.x, 0, c.y);
          m.rotation.y = -c.angle + Math.PI / 2;
        }
      }

      // Sync peds
      for (const p of peds) {
        const m = pedMeshes.get(p);
        if (m) {
          m.position.set(p.x, p.down ? -2.5 : 0, p.y);
          m.rotation.x = p.down ? Math.PI / 2 : 0;
          m.rotation.y = -p.angle + Math.PI / 2;
        }
      }

      // Sync mission beacon
      if (missionBeacon) {
        const target = activeMission
          ? { x: activeMission.targetX, y: activeMission.targetY }
          : { x: missions[missionGiverIdx].giverX, y: missions[missionGiverIdx].giverY };
        missionBeacon.position.set(target.x, 20, target.y);
        missionBeacon.material.color.setHex(activeMission ? 0x2dc653 : 0xffb703);
      }

      // Third-person chase camera
      const camDist = player.inCar ? 52 : 34;
      const camHeight = player.inCar ? 22 : 16;
      const targetCamX = player.x - Math.cos(player.angle) * camDist;
      const targetCamZ = player.y - Math.sin(player.angle) * camDist;
      camera.position.x += (targetCamX - camera.position.x) * 0.14;
      camera.position.z += (targetCamZ - camera.position.z) * 0.14;
      camera.position.y += (camHeight - camera.position.y) * 0.14;
      camera.lookAt(player.x, 5, player.y);

      if (sunLight) {
        sunLight.position.set(player.x + 160, 240, player.y + 120);
        sunLight.target.position.set(player.x, 0, player.y);
      }

      renderer.render(scene, camera);
    }

    // 2D Minimap
    if (mmCtx && minimapCanvas) {
      const w = minimapCanvas.width;
      const h = minimapCanvas.height;
      mmCtx.fillStyle = '#10141b';
      mmCtx.fillRect(0, 0, w, h);
      const scale = w / 600;
      mmCtx.save();
      mmCtx.translate(w / 2, h / 2);

      // Roads on minimap
      mmCtx.strokeStyle = '#2b303a';
      mmCtx.lineWidth = 6;
      for (let g = -WORLD_SIZE / 2; g <= WORLD_SIZE / 2; g += BLOCK) {
        const rx = (g - player.x) * scale;
        const ry = (g - player.y) * scale;
        mmCtx.beginPath(); mmCtx.moveTo(-w, ry); mmCtx.lineTo(w, ry); mmCtx.stroke();
        mmCtx.beginPath(); mmCtx.moveTo(rx, -h); mmCtx.lineTo(rx, h); mmCtx.stroke();
      }

      // Mission dot
      const mt = activeMission
        ? { x: activeMission.targetX, y: activeMission.targetY, col: '#2dc653' }
        : { x: missions[missionGiverIdx].giverX, y: missions[missionGiverIdx].giverY, col: '#ffb703' };
      mmCtx.fillStyle = mt.col;
      mmCtx.beginPath();
      mmCtx.arc((mt.x - player.x) * scale, (mt.y - player.y) * scale, 5, 0, Math.PI * 2);
      mmCtx.fill();

      // Player dot
      mmCtx.fillStyle = '#ffffff';
      mmCtx.beginPath();
      mmCtx.arc(0, 0, 4, 0, Math.PI * 2);
      mmCtx.fill();
      mmCtx.restore();
    }
  }

  // ---- Input & Touch ----
  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', (e) => {
      keys[e.code] = true;
      if (e.code === 'KeyE') enterOrExitCar();
      if (e.code === 'KeyF') doPunch();
      if (e.code === 'KeyR') cycleRadio();
      if (e.code === 'KeyM') { muted = !muted; showToast(muted ? 'Audio Muted' : 'Audio On'); }
      if (e.code === 'Escape') {
        if (state === 'playing') setState('paused');
        else if (state === 'paused') setState('playing');
      }
    });
    window.addEventListener('keyup', (e) => { keys[e.code] = false; });
    window.addEventListener('resize', () => {
      if (renderer && camera) {
        renderer.setSize(window.innerWidth, window.innerHeight, false);
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
      }
    });
    window.addEventListener('blur', () => {
      if (state === 'playing') setState('paused');
    });
  }

  function enableTouch() {
    if (typeof document !== 'undefined') {
      document.documentElement.classList.add('touch');
    }
  }

  const isTouchDevice = typeof window !== 'undefined' && (
    (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
    ('ontouchstart' in window && Math.min(window.screen.width || 999, window.screen.height || 999) < 820)
  );
  if (isTouchDevice) enableTouch();

  // Touch joystick
  let joyOrigin = null;
  function joyStart(cx, cy) {
    joyOrigin = { x: cx, y: cy };
    touchInput.active = true;
    if (ui.touchJoy) {
      ui.touchJoy.classList.add('active');
      ui.touchJoy.style.left = `${cx}px`;
      ui.touchJoy.style.top = `${cy}px`;
    }
  }
  function joyMove(cx, cy) {
    if (!joyOrigin) return;
    const maxR = 48;
    let dx = cx - joyOrigin.x;
    let dy = cy - joyOrigin.y;
    const d = Math.hypot(dx, dy);
    if (d > maxR) { dx = (dx / d) * maxR; dy = (dy / d) * maxR; }
    const nx = dx / maxR;
    const ny = dy / maxR;
    touchInput.dx = Math.abs(nx) < 0.30 ? 0 : nx;
    touchInput.dy = Math.abs(ny) < 0.30 ? 0 : ny;
    if (ui.touchKnob) {
      ui.touchKnob.style.transform = `translate(${dx}px, ${dy}px)`;
    }
  }
  function joyEnd() {
    joyOrigin = null;
    touchInput.active = false;
    touchInput.dx = 0;
    touchInput.dy = 0;
    if (ui.touchJoy) ui.touchJoy.classList.remove('active');
    if (ui.touchKnob) ui.touchKnob.style.transform = 'translate(0px, 0px)';
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('touchstart', (e) => {
      if (state !== 'playing') return;
      for (const t of e.changedTouches) {
        if (t.clientX < window.innerWidth * 0.45 && !joyOrigin) {
          joyStart(t.clientX, t.clientY);
        }
      }
    }, { passive: true });
    document.addEventListener('touchmove', (e) => {
      if (!joyOrigin) return;
      for (const t of e.changedTouches) {
        if (t.clientX < window.innerWidth * 0.6) joyMove(t.clientX, t.clientY);
      }
    }, { passive: true });
    document.addEventListener('touchend', () => { if (joyOrigin) joyEnd(); }, { passive: true });
  }

  // Touch buttons
  if (ui.tbEnter) ui.tbEnter.addEventListener('click', enterOrExitCar);
  if (ui.tbPunch) ui.tbPunch.addEventListener('click', doPunch);
  if (ui.tbRadio) ui.tbRadio.addEventListener('click', cycleRadio);
  if (ui.tbPause) ui.tbPause.addEventListener('click', () => setState(state === 'playing' ? 'paused' : 'playing'));
  if (ui.tbSprint) {
    ui.tbSprint.addEventListener('touchstart', () => { touchInput.sprint = true; }, { passive: true });
    ui.tbSprint.addEventListener('touchend', () => { touchInput.sprint = false; }, { passive: true });
  }
  if (ui.tbBrake) {
    ui.tbBrake.addEventListener('touchstart', () => { touchInput.brake = true; }, { passive: true });
    ui.tbBrake.addEventListener('touchend', () => { touchInput.brake = false; }, { passive: true });
  }

  // Menu buttons
  if (ui.btnPlay) {
    ui.btnPlay.addEventListener('click', () => {
      ensureAudio();
      setState('playing');
      try { init3D(); } catch (e) { console.error(e); }
      showToast('Gaborone — 3D', 'Steal a ride or head to the gold beacon');
    });
  }
  if (ui.btnContinue) {
    try {
      if (localStorage.getItem(SAVE_KEY)) ui.btnContinue.style.display = 'inline-block';
    } catch (_) {}
    ui.btnContinue.addEventListener('click', () => {
      ensureAudio();
      loadGame();
      setState('playing');
      try { init3D(); } catch (e) { console.error(e); }
    });
  }
  if (ui.btnResume) ui.btnResume.addEventListener('click', () => setState('playing'));
  if (ui.btnSave) ui.btnSave.addEventListener('click', saveGame);
  if (ui.btnQuit) ui.btnQuit.addEventListener('click', () => setState('menu'));

  // ---- Init & Loop ----
  buildWorld();
  setState('menu');

  let last = typeof performance !== 'undefined' ? performance.now() : Date.now();
  function loop(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
    last = now;
    step(dt);
    render();
    if (typeof requestAnimationFrame !== 'undefined') {
      requestAnimationFrame(loop);
    }
  }
  if (typeof requestAnimationFrame !== 'undefined') {
    requestAnimationFrame(loop);
  }

  // ---- Test Hook (__LA) ----
  if (typeof window !== 'undefined') {
    window.__LA = {
      get state() { return state; },
      getState: () => state,
      setState,
      player,
      cars,
      peds,
      missions,
      get money() { return player.money; },
      get wanted() { return player.wanted; },
      set wanted(v) { player.wanted = v; player.wantedTimer = 25; spawnPoliceIfNeeded(); },
      get activeMission() { return activeMission; },
      getActiveMission: () => activeMission,
      abandonMission: () => { activeMission = null; },
      clearWanted: () => { player.wanted = 0; player.wantedTimer = 0; },
      step: (dt = 1 / 60) => { step(dt); render(); },
      enableTouch,
      touchBtn: (id) => {
        if (id === 'tbEnter') enterOrExitCar();
        else if (id === 'tbPunch') doPunch();
        else if (id === 'tbRadio') cycleRadio();
        else if (id === 'tbPause') setState(state === 'playing' ? 'paused' : 'playing');
        else if (id === 'tbBrake') { touchInput.brake = true; step(1 / 60); touchInput.brake = false; }
      },
      joyPointerDown: (_id, x, y) => joyStart(x, y),
      joyPointerStart: (x, y) => joyStart(x, y),
      joyPointerMove: (a, b, c) => (c !== undefined ? joyMove(b, c) : joyMove(a, b)),
      joyPointerUp: () => joyEnd(),
      joyPointerEnd: () => joyEnd(),
    };
  }
})();
