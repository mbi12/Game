(() => {
  'use strict';

  const MAP = { width: 200, height: 150 };
  const START = { x: 100, y: 30 };
  const GATES = [
    { x: 123, y: 30, color: '#45d8c3' },
    { x: 148, y: 30, color: '#71b8ff' },
    { x: 155, y: 55, color: '#ac98ff' },
    { x: 155, y: 98, color: '#ff80a1' },
    { x: 124, y: 120, color: '#ffb45e' },
    { x: 77, y: 120, color: '#f5d56a' },
    { x: 45, y: 95, color: '#70e2a0' },
    { x: 45, y: 50, color: '#65d7ee' },
  ];
  const BUILDINGS = [
    { x: 60.5, y: 44.5, w: 17, h: 17, color: '#9c7661', accent: '#45d8c3' },
    { x: 91, y: 42, w: 18, h: 18, color: '#a68762', accent: '#ffbd69' },
    { x: 122.5, y: 44.5, w: 17, h: 17, color: '#66828b', accent: '#79c7ff' },
    { x: 61, y: 81, w: 18, h: 18, color: '#6e8790', accent: '#a899ff' },
    { x: 92, y: 83, w: 16, h: 18, color: '#a16f61', accent: '#ff8b83' },
    { x: 120, y: 83, w: 20, h: 16, color: '#8f805d', accent: '#f5d56a' },
    { x: 15, y: 42.5, w: 12, h: 15, color: '#6b8c86', accent: '#45d8c3' },
    { x: 15, y: 67.5, w: 12, h: 15, color: '#927264', accent: '#ffbd69' },
    { x: 15, y: 92.5, w: 12, h: 15, color: '#687e8f', accent: '#79c7ff' },
    { x: 173, y: 42.5, w: 12, h: 15, color: '#9a765d', accent: '#ff8b83' },
    { x: 173, y: 67.5, w: 12, h: 15, color: '#647f80', accent: '#45d8c3' },
    { x: 173, y: 92.5, w: 12, h: 15, color: '#89765d', accent: '#f5d56a' },
    { x: 59.5, y: 5, w: 13, h: 12, color: '#657c7d', accent: '#45d8c3' },
    { x: 93.5, y: 5, w: 13, h: 12, color: '#9a6d5f', accent: '#ffbd69' },
    { x: 127.5, y: 5, w: 13, h: 12, color: '#667b8d', accent: '#79c7ff' },
    { x: 59.5, y: 133, w: 13, h: 12, color: '#90735e', accent: '#ff8b83' },
    { x: 93.5, y: 133, w: 13, h: 12, color: '#687f7f', accent: '#45d8c3' },
    { x: 127.5, y: 133, w: 13, h: 12, color: '#9b7b5b', accent: '#f5d56a' },
  ];

  const canvas = document.querySelector('#gameCanvas');
  const ctx = canvas.getContext('2d', { alpha: false });
  const stage = document.querySelector('#stage');
  const overlay = document.querySelector('#overlay');
  const overlayKicker = document.querySelector('#overlayKicker');
  const overlayTitle = document.querySelector('#overlayTitle');
  const overlayBody = document.querySelector('#overlayBody');
  const overlayControls = document.querySelector('#overlayControls');
  const overlayFootnote = document.querySelector('#overlayFootnote');
  const startButton = document.querySelector('#startButton');
  const toast = document.querySelector('#toast');
  const progressList = document.querySelector('#routeList');
  const joystick = document.querySelector('#joystick');
  const stickRing = joystick.querySelector('.stick-ring');
  const stickKnob = document.querySelector('#stickKnob');
  const installButton = document.querySelector('#installButton');

  const ui = {
    count: document.querySelector('#checkpointCount'),
    objective: document.querySelector('#objectiveText'),
    timer: document.querySelector('#timerText'),
    speed: document.querySelector('#speedText'),
    sideProgress: document.querySelector('#sideProgress'),
    progressFill: document.querySelector('#progressFill'),
    prompt: document.querySelector('#drivePrompt'),
  };

  const game = {
    mode: 'intro',
    timeLeft: 105,
    nextGate: 0,
    hasLeftStart: false,
    driving: false,
    player: { x: 100, y: 34, heading: -Math.PI / 2 },
    car: { x: 100, y: 30, heading: 0, speed: 0 },
    toastUntil: 0,
    wrongGateUntil: 0,
    lastUiSecond: -1,
  };

  const input = {
    keys: new Set(),
    stick: { x: 0, y: 0, pointerId: null },
    goPointers: new Set(),
    brakePointers: new Set(),
  };

  const view = { dpr: 1, scale: 1, offsetX: 0, offsetY: 0 };
  let previousFrame = 0;
  let installPrompt = null;

  function roundedRect(context, x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height / 2);
    context.beginPath();
    context.moveTo(x + r, y);
    context.arcTo(x + width, y, x + width, y + height, r);
    context.arcTo(x + width, y + height, x, y + height, r);
    context.arcTo(x, y + height, x, y, r);
    context.arcTo(x, y, x + width, y, r);
    context.closePath();
  }

  function resizeCanvas() {
    const bounds = stage.getBoundingClientRect();
    view.dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(bounds.width * view.dpr));
    canvas.height = Math.max(1, Math.round(bounds.height * view.dpr));
    view.scale = Math.min(bounds.width / MAP.width, bounds.height / MAP.height);
    view.offsetX = (bounds.width - MAP.width * view.scale) / 2;
    view.offsetY = (bounds.height - MAP.height * view.scale) / 2;
    draw();
  }

  function drawWater() {
    const gradient = ctx.createLinearGradient(0, 0, MAP.width, MAP.height);
    gradient.addColorStop(0, '#0a3039');
    gradient.addColorStop(0.48, '#0b3941');
    gradient.addColorStop(1, '#092730');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, MAP.width, MAP.height);

    ctx.save();
    ctx.lineWidth = 0.22;
    for (let row = 0; row < 13; row += 1) {
      const y = 5 + row * 12;
      ctx.strokeStyle = row % 2 === 0 ? 'rgba(132, 221, 206, .08)' : 'rgba(132, 221, 206, .045)';
      ctx.beginPath();
      for (let x = 1; x <= MAP.width; x += 3) {
        const wave = Math.sin(x * 0.08 + row * 1.7) * 0.7;
        if (x === 1) ctx.moveTo(x, y + wave);
        else ctx.lineTo(x, y + wave);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawIsland() {
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, .4)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 3;
    roundedRect(ctx, 5, 4, 190, 142, 13);
    const island = ctx.createLinearGradient(8, 8, 190, 145);
    island.addColorStop(0, '#526d5b');
    island.addColorStop(0.56, '#3d604f');
    island.addColorStop(1, '#314f48');
    ctx.fillStyle = island;
    ctx.fill();
    ctx.restore();

    ctx.save();
    roundedRect(ctx, 5, 4, 190, 142, 13);
    ctx.strokeStyle = 'rgba(191, 199, 159, .45)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = 'rgba(210, 197, 155, .26)';
    ctx.fillRect(6, 59, 8, 30);
    ctx.fillRect(186, 62, 8, 28);
    ctx.fillStyle = 'rgba(159, 206, 185, .15)';
    ctx.fillRect(7, 63, 5.5, 22);
    ctx.fillRect(187.5, 66, 5.5, 20);
  }

  function drawRoads() {
    ctx.save();
    roundedRect(ctx, 45, 30, 110, 90, 8);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#b8b69e';
    ctx.lineWidth = 19;
    ctx.stroke();
    ctx.strokeStyle = '#1d2a30';
    ctx.lineWidth = 15.2;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(220, 222, 199, .47)';
    ctx.lineWidth = 0.62;
    ctx.setLineDash([3.1, 3.6]);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = 'rgba(230, 221, 188, .9)';
    ctx.fillRect(99.45, 23.2, 1.1, 13.6);
    ctx.fillStyle = 'rgba(227, 229, 211, .75)';
    ctx.fillRect(44.2, 29.25, 1.4, 1.5);
    ctx.fillRect(154.4, 119.25, 1.4, 1.5);

    // Small curb reflectors around the loop.
    for (let i = 0; i < 6; i += 1) {
      const x = 55 + i * 18;
      for (const y of [20.2, 129.1]) {
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 121, 110, .72)' : 'rgba(232, 221, 184, .72)';
        roundedRect(ctx, x, y, 5.5, 0.9, 0.35);
        ctx.fill();
      }
    }
    for (let i = 0; i < 4; i += 1) {
      const y = 44 + i * 22;
      for (const x of [34.8, 160.2]) {
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 121, 110, .72)' : 'rgba(232, 221, 184, .72)';
        roundedRect(ctx, x, y, 1, 5.5, 0.35);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  function drawBuilding(building, index) {
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, .25)';
    ctx.shadowBlur = 3;
    ctx.shadowOffsetY = 1.8;
    roundedRect(ctx, building.x, building.y, building.w, building.h, 1.4);
    ctx.fillStyle = building.color;
    ctx.fill();
    ctx.restore();

    ctx.save();
    roundedRect(ctx, building.x + 0.45, building.y + 0.45, building.w - 0.9, building.h - 0.9, 1.05);
    ctx.strokeStyle = 'rgba(233, 223, 190, .25)';
    ctx.lineWidth = 0.42;
    ctx.stroke();
    ctx.fillStyle = building.accent;
    ctx.globalAlpha = 0.85;
    roundedRect(ctx, building.x + 1.2, building.y + 1.1, Math.max(3, building.w * 0.42), 1.15, 0.35);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = index % 3 === 0 ? 'rgba(185, 225, 211, .29)' : 'rgba(233, 209, 158, .26)';
    const columns = Math.max(2, Math.floor(building.w / 4.3));
    const rows = Math.max(2, Math.floor(building.h / 4.3));
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const wx = building.x + 2.0 + column * ((building.w - 4.0) / Math.max(1, columns - 1));
        const wy = building.y + 3.4 + row * ((building.h - 6.6) / Math.max(1, rows - 1));
        ctx.fillRect(wx, wy, 1.15, 0.72);
      }
    }
    ctx.restore();
  }

  function drawLamps(time) {
    ctx.save();
    for (let i = 0; i < 5; i += 1) {
      const x = 57 + i * 21.5;
      for (const y of [20.1, 129.9]) {
        ctx.fillStyle = '#273b3c';
        ctx.beginPath();
        ctx.arc(x, y, 0.65, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffdc91';
        ctx.globalAlpha = 0.72 + Math.sin(time * 1.4 + i) * 0.08;
        ctx.beginPath();
        ctx.arc(x, y, 0.32, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  function drawFinishGate(time) {
    const pulse = 0.7 + Math.sin(time * 3.2) * 0.11;
    ctx.save();
    ctx.shadowColor = '#ffc867';
    ctx.shadowBlur = 4.5;
    ctx.strokeStyle = `rgba(255, 199, 103, ${pulse})`;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.arc(100, 30, 4.2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#ffcc73';
    ctx.beginPath();
    ctx.arc(100, 30, 0.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ffe0a5';
    ctx.font = '700 2.1px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('START', 100, 37.5);
    ctx.restore();
  }

  function drawCheckpoints(time) {
    const actor = game.driving ? game.car : game.player;
    const target = GATES[game.nextGate];
    if (target) {
      ctx.save();
      ctx.strokeStyle = 'rgba(119, 237, 211, .16)';
      ctx.lineWidth = 0.42;
      ctx.setLineDash([1.2, 1.8]);
      ctx.beginPath();
      ctx.moveTo(actor.x, actor.y);
      ctx.lineTo(target.x, target.y);
      ctx.stroke();
      ctx.restore();
    }

    GATES.forEach((gate, index) => {
      if (index < game.nextGate) {
        ctx.save();
        ctx.fillStyle = 'rgba(69, 216, 195, .62)';
        ctx.beginPath();
        ctx.arc(gate.x, gate.y, 1.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#c3fff0';
        ctx.font = '600 2.0px var(--font-mono)';
        ctx.textAlign = 'center';
        ctx.fillText('✓', gate.x, gate.y + 0.7);
        ctx.restore();
        return;
      }

      const active = index === game.nextGate;
      const pulse = active ? 1 + Math.sin(time * 4.5) * 0.11 : 1;
      ctx.save();
      ctx.globalAlpha = active ? 1 : 0.68;
      ctx.shadowColor = gate.color;
      ctx.shadowBlur = active ? 6.4 : 1.5;
      ctx.strokeStyle = gate.color;
      ctx.lineWidth = active ? 1.15 : 0.72;
      ctx.beginPath();
      ctx.arc(gate.x, gate.y, (active ? 3.6 : 3.0) * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.fillStyle = active ? gate.color : 'rgba(11, 31, 38, .9)';
      ctx.beginPath();
      ctx.arc(gate.x, gate.y, 1.48, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = active ? '#08252b' : '#e9f5ec';
      ctx.font = '700 1.55px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(index + 1).padStart(2, '0'), gate.x, gate.y + 0.08);
      ctx.restore();
    });
  }

  function drawCar(car, occupied) {
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(car.heading);
    ctx.shadowColor = occupied ? 'rgba(73, 233, 205, .42)' : 'rgba(0,0,0,.35)';
    ctx.shadowBlur = occupied ? 4 : 2.2;

    // Wheels
    ctx.fillStyle = '#10191d';
    roundedRect(ctx, -2.9, -2.65, 1.7, 0.82, 0.28); ctx.fill();
    roundedRect(ctx, 1.3, -2.65, 1.7, 0.82, 0.28); ctx.fill();
    roundedRect(ctx, -2.9, 1.83, 1.7, 0.82, 0.28); ctx.fill();
    roundedRect(ctx, 1.3, 1.83, 1.7, 0.82, 0.28); ctx.fill();

    roundedRect(ctx, -4.05, -2.18, 8.2, 4.36, 1.18);
    ctx.fillStyle = occupied ? '#32b9a8' : '#a57648';
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(247, 234, 199, .63)';
    ctx.lineWidth = 0.32;
    ctx.stroke();

    roundedRect(ctx, -1.45, -1.65, 3.15, 3.3, 0.66);
    ctx.fillStyle = '#173e49';
    ctx.fill();
    ctx.fillStyle = 'rgba(155, 232, 219, .33)';
    ctx.fillRect(-1.08, -1.5, 0.2, 3.0);
    ctx.fillRect(1.2, -1.45, 0.18, 2.9);

    ctx.fillStyle = '#ffe0a2';
    ctx.fillRect(3.58, -1.55, 0.34, 0.9);
    ctx.fillRect(3.58, 0.65, 0.34, 0.9);
    ctx.fillStyle = '#ff766b';
    ctx.fillRect(-3.98, -1.55, 0.28, 0.82);
    ctx.fillRect(-3.98, 0.73, 0.28, 0.82);

    if (occupied) {
      ctx.fillStyle = '#eaf9ee';
      ctx.beginPath();
      ctx.arc(-0.2, 0.65, 0.42, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawPlayer(player) {
    ctx.save();
    ctx.translate(player.x, player.y);
    ctx.rotate(player.heading);
    ctx.shadowColor = 'rgba(3, 14, 20, .4)';
    ctx.shadowBlur = 2.5;
    ctx.fillStyle = '#e8f1e8';
    ctx.beginPath();
    ctx.arc(0, 0, 1.65, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#45d8c3';
    ctx.beginPath();
    ctx.moveTo(2.4, 0);
    ctx.lineTo(-0.8, -0.82);
    ctx.lineTo(-0.8, 0.82);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function draw() {
    if (!ctx || !canvas.width || !canvas.height) return;
    const bounds = stage.getBoundingClientRect();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#092730';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(
      view.dpr * view.scale,
      0,
      0,
      view.dpr * view.scale,
      view.dpr * view.offsetX,
      view.dpr * view.offsetY
    );

    const time = performance.now() / 1000;
    drawWater();
    drawIsland();
    drawRoads();
    BUILDINGS.forEach(drawBuilding);
    drawLamps(time);
    drawFinishGate(time);
    drawCheckpoints(time);
    drawCar(game.car, game.driving);
    if (!game.driving) drawPlayer(game.player);

    // Fine screen-space vignette keeps the map readable under touch controls.
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const vignette = ctx.createRadialGradient(
      canvas.width * 0.5, canvas.height * 0.46, canvas.height * 0.16,
      canvas.width * 0.5, canvas.height * 0.46, canvas.height * 0.74
    );
    vignette.addColorStop(0, 'rgba(3, 12, 18, 0)');
    vignette.addColorStop(1, 'rgba(3, 12, 18, .24)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  function isKey(...names) {
    return names.some((name) => input.keys.has(name));
  }

  function controls() {
    const right = isKey('d', 'arrowright') ? 1 : 0;
    const left = isKey('a', 'arrowleft') ? 1 : 0;
    const up = isKey('w', 'arrowup') || input.goPointers.size > 0;
    const down = isKey('s', 'arrowdown') || input.brakePointers.size > 0;
    return {
      x: clamp(right - left + input.stick.x, -1, 1),
      y: clamp((down ? 1 : 0) - (up ? 1 : 0) + input.stick.y, -1, 1),
      up,
      down,
    };
  }

  function clamp(value, minimum, maximum) {
    return Math.max(minimum, Math.min(maximum, value));
  }

  function distance(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function collidesWithBuilding(x, y, radius) {
    for (const building of BUILDINGS) {
      const nearestX = clamp(x, building.x, building.x + building.w);
      const nearestY = clamp(y, building.y, building.y + building.h);
      if (Math.hypot(x - nearestX, y - nearestY) < radius) return true;
    }
    return false;
  }

  function movePlayer(dx, dy) {
    const nextX = clamp(game.player.x + dx, 12, 188);
    const nextY = clamp(game.player.y + dy, 10, 140);
    if (!collidesWithBuilding(nextX, nextY, 1.5)) {
      game.player.x = nextX;
      game.player.y = nextY;
    }
  }

  function updateCar(control, delta) {
    const reverseLimit = 10.5;
    if (control.up) {
      if (game.car.speed < 0) game.car.speed = Math.min(0, game.car.speed + 38 * delta);
      else game.car.speed = Math.min(23, game.car.speed + 21 * delta);
    } else if (control.down) {
      if (game.car.speed > 0) game.car.speed = Math.max(0, game.car.speed - 38 * delta);
      else game.car.speed = Math.max(-reverseLimit, game.car.speed - 13 * delta);
    } else {
      game.car.speed *= Math.exp(-0.78 * delta);
      if (Math.abs(game.car.speed) < 0.04) game.car.speed = 0;
    }

    const speedFactor = clamp(Math.abs(game.car.speed) / 8, 0.12, 1);
    if (Math.abs(game.car.speed) > 0.16) {
      game.car.heading += control.x * 2.05 * delta * speedFactor * Math.sign(game.car.speed);
    }

    const nextX = game.car.x + Math.cos(game.car.heading) * game.car.speed * delta;
    const nextY = game.car.y + Math.sin(game.car.heading) * game.car.speed * delta;
    const outsideIsland = nextX < 12 || nextX > 188 || nextY < 10 || nextY > 140;
    if (outsideIsland || collidesWithBuilding(nextX, nextY, 3.1)) {
      game.car.speed *= -0.12;
    } else {
      game.car.x = nextX;
      game.car.y = nextY;
    }
  }

  function update(delta) {
    if (game.mode !== 'running') return;
    game.timeLeft = Math.max(0, game.timeLeft - delta);
    const control = controls();

    if (game.driving) {
      updateCar(control, delta);
    } else {
      const length = Math.hypot(control.x, control.y);
      const factor = length > 1 ? 1 / length : 1;
      const speed = isKey('shift') ? 18 : 13;
      const dx = control.x * factor * speed * delta;
      const dy = control.y * factor * speed * delta;
      if (Math.abs(dx) + Math.abs(dy) > 0.001) {
        game.player.heading = Math.atan2(dy, dx);
        movePlayer(dx, dy);
      }
    }

    const actor = game.driving ? game.car : game.player;
    if (!game.hasLeftStart && distance(actor, START) > 13) game.hasLeftStart = true;

    if (game.nextGate < GATES.length) {
      const currentGate = GATES[game.nextGate];
      if (distance(actor, currentGate) < 7.1) {
        game.nextGate += 1;
        showMessage(
          game.nextGate === GATES.length
            ? 'All eight beacons collected — return to the gold start gate!'
            : `Beacon ${String(game.nextGate).padStart(2, '0')} / 08 collected. Keep going!`,
          3200
        );
      } else if (performance.now() > game.wrongGateUntil) {
        for (let index = game.nextGate + 1; index < GATES.length; index += 1) {
          if (distance(actor, GATES[index]) < 5.8) {
            showMessage('Follow the numbered gates in order.', 1700);
            game.wrongGateUntil = performance.now() + 2300;
            break;
          }
        }
      }
    } else if (game.hasLeftStart && distance(actor, START) < 8.2) {
      finishRun(true);
    }

    if (game.timeLeft <= 0) finishRun(false);
    updateHud();
  }

  function formatTime(seconds) {
    const total = Math.ceil(Math.max(0, seconds));
    return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
  }

  function updateHud() {
    const count = game.nextGate;
    ui.count.innerHTML = `${String(count).padStart(2, '0')} <small>/ 08</small>`;
    ui.objective.textContent = count >= GATES.length ? 'RETURN TO START' : `NEXT GATE ${String(count + 1).padStart(2, '0')}`;
    ui.timer.textContent = formatTime(game.timeLeft);
    ui.timer.classList.toggle('is-low', game.timeLeft <= 20);
    ui.speed.textContent = game.driving ? `${String(Math.round(Math.abs(game.car.speed) * 3.6)).padStart(2, '0')} KM/H` : 'ON FOOT';
    ui.sideProgress.textContent = count >= GATES.length ? 'All gates · return to start' : `${count} of 8 gates`;
    ui.progressFill.style.width = `${(count / GATES.length) * 100}%`;
    ui.prompt.textContent = game.driving
      ? 'USE  ·  EXIT VEHICLE'
      : distance(game.player, game.car) < 11.5
        ? 'USE  ·  GET IN THE CAR'
        : 'Walk to the car and tap USE';

    const items = progressList.querySelectorAll('li');
    items.forEach((item, index) => {
      item.classList.toggle('is-done', index < count);
      item.classList.toggle('is-next', index === count && count < GATES.length);
    });
  }

  let toastTimeout = 0;
  function showMessage(message, duration = 2200) {
    toast.textContent = message;
    toast.classList.add('is-visible');
    window.clearTimeout(toastTimeout);
    toastTimeout = window.setTimeout(() => toast.classList.remove('is-visible'), duration);
  }

  function useCar() {
    if (game.mode !== 'running') return;
    if (game.driving) {
      game.driving = false;
      game.player.x = clamp(game.car.x - Math.sin(game.car.heading) * 4.7, 12, 188);
      game.player.y = clamp(game.car.y + Math.cos(game.car.heading) * 4.7, 10, 140);
      game.player.heading = game.car.heading;
      showMessage('You are on foot. Tap USE beside the car to drive.', 1900);
    } else if (distance(game.player, game.car) < 11.5) {
      game.driving = true;
      showMessage('Behind the wheel. GO to accelerate.', 1800);
    } else {
      showMessage('Get closer to the parked car to enter.', 1600);
    }
    updateHud();
  }

  function showOverlay(title, body, buttonText, isWin) {
    overlayKicker.textContent = isWin ? 'HARBOR CIRCUIT  /  RUN COMPLETE' : 'HARBOR CIRCUIT  /  TIME UP';
    overlayTitle.innerHTML = isWin ? 'Circuit <span>Cleared</span>' : 'Time <span>Up</span>';
    overlayBody.textContent = body;
    overlayControls.hidden = true;
    overlayFootnote.textContent = 'Your city. Your lap. Go again.';
    startButton.innerHTML = `${buttonText} <span>↗</span>`;
    overlay.classList.add('is-visible');
    startButton.focus({ preventScroll: true });
    if (isWin) overlay.dataset.result = 'win';
    else overlay.dataset.result = 'loss';
  }

  function beginRun() {
    game.mode = 'running';
    game.timeLeft = 105;
    game.nextGate = 0;
    game.hasLeftStart = false;
    game.driving = false;
    game.player = { x: 100, y: 34, heading: -Math.PI / 2 };
    game.car = { x: 100, y: 30, heading: 0, speed: 0 };
    game.toastUntil = 0;
    overlay.classList.remove('is-visible');
    overlay.removeAttribute('data-result');
    overlayControls.hidden = false;
    showMessage('Eight gates in order — bring it back to gold.', 2600);
    updateHud();
  }

  function finishRun(won) {
    if (game.mode !== 'running') return;
    game.mode = won ? 'won' : 'lost';
    if (won) {
      const score = 8000 + Math.round(game.timeLeft * 100);
      showOverlay(
        'Circuit Cleared',
        `8 / 8 beacons  ·  ${formatTime(game.timeLeft)} remaining  ·  SCORE ${score.toLocaleString()}`,
        'RUN AGAIN',
        true
      );
    } else {
      showOverlay(
        'Time Up',
        'The harbor is still yours to explore. Run it again and make every gate.',
        'TRY AGAIN',
        false
      );
    }
  }

  function setStickFromPointer(event) {
    const bounds = stickRing.getBoundingClientRect();
    const centerX = bounds.left + bounds.width / 2;
    const centerY = bounds.top + bounds.height / 2;
    const maxRadius = bounds.width * 0.35;
    const dx = event.clientX - centerX;
    const dy = event.clientY - centerY;
    const magnitude = Math.hypot(dx, dy);
    const factor = magnitude > maxRadius ? maxRadius / magnitude : 1;
    const x = dx * factor;
    const y = dy * factor;
    input.stick.x = clamp(x / maxRadius, -1, 1);
    input.stick.y = clamp(y / maxRadius, -1, 1);
    const travel = bounds.width * 0.24;
    stickKnob.style.transform = `translate(calc(-50% + ${input.stick.x * travel}px), calc(-50% + ${input.stick.y * travel}px))`;
  }

  function releaseStick(event) {
    if (input.stick.pointerId !== event.pointerId) return;
    input.stick.pointerId = null;
    input.stick.x = 0;
    input.stick.y = 0;
    joystick.classList.remove('is-active');
    stickKnob.style.transform = 'translate(-50%, -50%)';
  }

  joystick.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    if (input.stick.pointerId !== null) return;
    input.stick.pointerId = event.pointerId;
    joystick.setPointerCapture(event.pointerId);
    joystick.classList.add('is-active');
    setStickFromPointer(event);
  });
  joystick.addEventListener('pointermove', (event) => {
    if (input.stick.pointerId === event.pointerId) setStickFromPointer(event);
  });
  joystick.addEventListener('pointerup', releaseStick);
  joystick.addEventListener('pointercancel', releaseStick);
  joystick.addEventListener('lostpointercapture', releaseStick);

  function bindHoldButton(buttonId, pointerSet) {
    const button = document.querySelector(buttonId);
    button.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      pointerSet.add(event.pointerId);
      button.classList.add('is-pressed');
      button.setPointerCapture(event.pointerId);
    });
    const release = (event) => {
      pointerSet.delete(event.pointerId);
      if (pointerSet.size === 0) button.classList.remove('is-pressed');
    };
    button.addEventListener('pointerup', release);
    button.addEventListener('pointercancel', release);
    button.addEventListener('lostpointercapture', release);
  }

  bindHoldButton('#goButton', input.goPointers);
  bindHoldButton('#brakeButton', input.brakePointers);
  document.querySelector('#useButton').addEventListener('pointerdown', (event) => {
    event.preventDefault();
    event.currentTarget.classList.add('is-pressed');
    useCar();
  });
  document.querySelector('#useButton').addEventListener('pointerup', (event) => event.currentTarget.classList.remove('is-pressed'));
  document.querySelector('#useButton').addEventListener('pointercancel', (event) => event.currentTarget.classList.remove('is-pressed'));

  startButton.addEventListener('click', beginRun);

  window.addEventListener('keydown', (event) => {
    const key = event.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) event.preventDefault();
    input.keys.add(key);
    if ((key === 'e' || key === 'enter') && !event.repeat) {
      if (game.mode === 'intro') beginRun();
      else useCar();
    }
  }, { passive: false });
  window.addEventListener('keyup', (event) => input.keys.delete(event.key.toLowerCase()));
  window.addEventListener('blur', () => {
    input.keys.clear();
    input.goPointers.clear();
    input.brakePointers.clear();
    input.stick.x = 0;
    input.stick.y = 0;
    input.stick.pointerId = null;
    stickKnob.style.transform = 'translate(-50%, -50%)';
  });
  window.addEventListener('resize', resizeCanvas, { passive: true });
  if ('ResizeObserver' in window) new ResizeObserver(resizeCanvas).observe(stage);

  function renderRouteList() {
    progressList.innerHTML = GATES.map((_, index) => {
      const number = String(index + 1).padStart(2, '0');
      return `<li><span class="gate-number">${number}</span>BEACON ${number}</li>`;
    }).join('');
  }

  let deferredInstallPrompt = null;
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    installButton.hidden = false;
  });
  installButton.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    installButton.hidden = true;
  });
  window.addEventListener('appinstalled', () => {
    installButton.hidden = true;
    showMessage('Harbor Dash is installed on your device.', 2200);
  });
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
  }

  renderRouteList();
  updateHud();
  resizeCanvas();
  requestAnimationFrame(function frame(timestamp) {
    const delta = previousFrame ? Math.min((timestamp - previousFrame) / 1000, 0.04) : 0;
    previousFrame = timestamp;
    update(delta);
    draw();
    requestAnimationFrame(frame);
  });
})();
