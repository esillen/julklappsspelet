"use strict";

const canvas = document.querySelector("#game");
const ctx = canvas.getContext("2d");
const scoreEl = document.querySelector("#score");
const healthEl = document.querySelector("#health");
const startPanel = document.querySelector("#startPanel");
const messagePanel = document.querySelector("#messagePanel");
const gamepadStatus = document.querySelector("#gamepadStatus");

const WORLD = { width: 3600, height: 3600 };
const TARGET_GIFTS = 20;
const MAX_HEALTH = 3;
const CHILD_COUNT = 24;
const ISO_X = 0.62;
const ISO_Y = 0.31;
const keys = new Set();
const decorations = [];
const groundDetails = [];
const sprites = {
  elf: loadSprite("assets/elf-sheet-clean.png"),
  children: loadSprite("assets/children-sheet-clean.png"),
  childRuns: [
    loadSprite("assets/child-run-orange-clean.png"),
    loadSprite("assets/child-run-blue-clean.png"),
    loadSprite("assets/child-run-purple-clean.png"),
    loadSprite("assets/child-run-green-clean.png")
  ],
  childThrowsAway: loadSprite("assets/child-throw-away-clean.png"),
  childPrep: [
    loadSprite("assets/child-prep-sw-clean.png"),
    loadSprite("assets/child-prep-se-clean.png"),
    loadSprite("assets/child-prep-ne-clean.png"),
    loadSprite("assets/child-prep-nw-clean.png")
  ],
  childCoverThrows: [
    loadSprite("assets/child-cover-throw-sw-clean.png"),
    loadSprite("assets/child-cover-throw-se-clean.png"),
    loadSprite("assets/child-cover-throw-ne-clean.png"),
    loadSprite("assets/child-cover-throw-nw-clean.png")
  ],
  props: loadSprite("assets/winter-props-clean.png"),
  environment: loadSprite("assets/winter-environment-clean.png"),
  santa: loadSprite("assets/santa-sleigh-sheet-clean.png"),
  groundDetails: loadSprite("assets/snow-ground-details-clean.png"),
  raidWarning: loadSprite("assets/raid-warning-atlas-clean.png")
};

let state = "menu";
let lastTime = 0;
let elapsed = 0;
let shake = 0;
let player;
let gifts;
let children;
let snowballs;
let particles;
let impacts;
let pickupEffects;
let hearts;
let heartSpawnTimer;
let healthFeedback;
let playerIntro;
let santaAttack;
let camera = { x: WORLD.width / 2, y: WORLD.height / 2 };
let gamepadActionHeld = false;

function loadSprite(source) {
  const image = new Image();
  image.src = source;
  return image;
}

function random(min, max) { return min + Math.random() * (max - min); }
function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }
function distanceSq(a, b) { return (a.x - b.x) ** 2 + (a.y - b.y) ** 2; }

function resize() {
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(innerWidth * ratio);
  canvas.height = Math.floor(innerHeight * ratio);
  canvas.style.width = `${innerWidth}px`;
  canvas.style.height = `${innerHeight}px`;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
}

function iso(x, y, z = 0) {
  return {
    x: (x - camera.x - (y - camera.y)) * ISO_X + innerWidth / 2,
    y: (x - camera.x + y - camera.y) * ISO_Y + innerHeight / 2 - z
  };
}

function makeDecorations() {
  decorations.length = 0;
  for (let i = 0; i < 210; i++) {
    let x;
    let y;
    do {
      x = random(50, WORLD.width - 50);
      y = random(50, WORLD.height - 50);
    } while (Math.hypot(x - WORLD.width / 2, y - WORLD.height / 2) < 125);

    const roll = Math.random();
    if (roll < .56) {
      const usesNewAtlas = Math.random() < .48;
      decorations.push({
        x, y,
        size: random(16, 32),
        kind: "tree",
        sheet: usesNewAtlas ? "environment" : "props",
        row: usesNewAtlas ? 0 : 1,
        variant: Math.floor(random(0, 4))
      });
    } else if (roll < .76) {
      decorations.push({ x, y, size: random(10, 27), kind: "snow", sheet: "props", row: 2, variant: Math.floor(random(0, 2)) });
    } else {
      const row = roll < .85 ? 1 : roll < .94 ? 2 : 3;
      const variants = row === 2 ? [0, 1] : row === 3 ? [0, 2, 3] : [0, 1, 2, 3];
      decorations.push({
        x, y,
        size: random(15, 27),
        kind: "prop",
        sheet: "environment",
        row,
        variant: variants[Math.floor(random(0, variants.length))]
      });
    }
  }
}

function makeGroundDetails() {
  groundDetails.length = 0;
  for (let i = 0; i < 90; i++) {
    groundDetails.push({
      x: random(80, WORLD.width - 80),
      y: random(80, WORLD.height - 80),
      row: Math.floor(random(0, 4)),
      variant: Math.floor(random(0, 4)),
      size: random(90, 155),
      alpha: random(.26, .5)
    });
  }
}

function resolvePlayerTreeCollision(x, y) {
  const resolved = { x, y };
  for (const tree of decorations) {
    if (tree.kind !== "tree" || tree.size < 24) continue;
    const dx = resolved.x - tree.x;
    const dy = resolved.y - tree.y;
    const distance = Math.hypot(dx, dy);
    const minimumDistance = player.radius + 7;
    if (distance < minimumDistance) {
      const normalX = distance > .001 ? dx / distance : 1;
      const normalY = distance > .001 ? dy / distance : 0;
      resolved.x = tree.x + normalX * minimumDistance;
      resolved.y = tree.y + normalY * minimumDistance;
    }
  }
  return resolved;
}

function giftPositionIsClear(x, y, placedGifts) {
  if (placedGifts.some(gift => distanceSq(gift, { x, y }) < 120 ** 2)) return false;
  return decorations.every(tree => {
    if (tree.kind !== "tree") return true;
    const screenX = ((x - y) - (tree.x - tree.y)) * ISO_X;
    const screenY = ((x + y) - (tree.x + tree.y)) * ISO_Y;
    const overlapsTreeSprite = Math.abs(screenX) < tree.size * 2.8 + 38
      && screenY > -tree.size * 5.4 - 42
      && screenY < 34;
    return !overlapsTreeSprite && distanceSq(tree, { x, y }) > (tree.size * 2.2 + 72) ** 2;
  });
}

function findGiftPosition(index, placedGifts) {
  const centerX = WORLD.width / 2;
  const centerY = WORLD.height / 2;
  for (let attempt = 0; attempt < 400; attempt++) {
    const angle = (index / TARGET_GIFTS) * Math.PI * 2 + random(-.28, .28);
    const radius = random(460, 1540);
    const x = centerX + Math.cos(angle) * radius;
    const y = centerY + Math.sin(angle) * radius;
    if (giftPositionIsClear(x, y, placedGifts)) return { x, y };
  }
  for (let y = 180; y < WORLD.height - 180; y += 120) {
    for (let x = 180; x < WORLD.width - 180; x += 120) {
      if (giftPositionIsClear(x, y, placedGifts)) return { x, y };
    }
  }
  throw new Error("Kunde inte placera en julklapp fritt från granar");
}

function createGame() {
  const centerX = WORLD.width / 2;
  const centerY = WORLD.height / 2;
  elapsed = 0;
  player = { x: centerX, y: centerY, radius: 25, speed: 250, health: MAX_HEALTH, score: 0, invulnerable: 0, direction: 1, moving: false };
  gifts = [];
  for (let i = 0; i < TARGET_GIFTS; i++) {
    const position = findGiftPosition(i, gifts);
    gifts.push({ ...position, bob: random(0, Math.PI * 2), variant: i % 4, taken: false });
  }
  children = Array.from({ length: CHILD_COUNT }, (_, i) => {
    const angle = (i / CHILD_COUNT) * Math.PI * 2;
    return {
      x: centerX + Math.cos(angle) * random(520, 1540),
      y: centerY + Math.sin(angle) * random(520, 1540),
      vx: 0, vy: 0, radius: 22,
      color: ["#f0a43c", "#62a7d7", "#bd6acb", "#69b67c"][i % 4],
      targetAngle: random(0, Math.PI * 2),
      changeDirection: random(.3, 2),
      animTime: random(0, 4),
      flip: false,
      direction: 0,
      variant: i % 4,
      ...window.childTactics.initialState(random)
    };
  });
  snowballs = [];
  particles = [];
  impacts = [];
  pickupEffects = [];
  hearts = [];
  heartSpawnTimer = random(9, 15);
  healthFeedback = null;
  playerIntro = 3.2;
  santaAttack = { state: "idle", timer: random(8, 11), payloads: [], axis: "x", direction: 1, lane: centerY, progress: 0, dropTimer: 0 };
  camera.x = player.x;
  camera.y = player.y;
  updateHud();
}

function startGame() {
  createGame();
  state = "playing";
  startPanel.hidden = true;
  messagePanel.hidden = true;
  window.gameMusic.start();
  window.gameSfx.start();
}

function finishGame(won) {
  state = won ? "won" : "lost";
  document.querySelector("#messageEyebrow").textContent = won ? "Bra jobbat!" : "Aj då!";
  document.querySelector("#messageTitle").textContent = won ? "Julen är räddad!" : "Snöbollad!";
  document.querySelector("#messageText").textContent = won
    ? `Du samlade alla presenter på ${Math.ceil(elapsed)} sekunder.`
    : `Du hann samla ${player.score} av ${TARGET_GIFTS} presenter. Försök igen!`;
  messagePanel.hidden = false;
  window.gameMusic.stop();
  window.gameSfx.play(won ? "win" : "lose");
}

function inputVector() {
  let x = 0;
  let y = 0;
  if (keys.has("KeyA") || keys.has("ArrowLeft")) x--;
  if (keys.has("KeyD") || keys.has("ArrowRight")) x++;
  if (keys.has("KeyW") || keys.has("ArrowUp")) y--;
  if (keys.has("KeyS") || keys.has("ArrowDown")) y++;

  const gamepads = navigator.getGamepads?.() || [];
  const pad = Array.from(gamepads).find(Boolean);
  gamepadStatus.textContent = pad ? `Handkontroll: ${pad.id.split("(")[0].trim()}` : "Handkontroll: inte ansluten";
  if (pad) {
    const deadzone = .18;
    const axisX = Math.abs(pad.axes[0] || 0) > deadzone ? pad.axes[0] : 0;
    const axisY = Math.abs(pad.axes[1] || 0) > deadzone ? pad.axes[1] : 0;
    if (axisX || axisY) { x = axisX; y = axisY; }
  }

  const length = Math.hypot(x, y);
  const screenX = length > 1 ? x / length : x;
  const screenY = length > 1 ? y / length : y;

  // Inverse isometric projection: input directions are relative to the camera,
  // so pushing straight up always moves straight up on the screen.
  return {
    x: screenX / (2 * ISO_X) + screenY / (2 * ISO_Y),
    y: screenY / (2 * ISO_Y) - screenX / (2 * ISO_X)
  };
}

function burst(x, y, color, count = 10) {
  for (let i = 0; i < count; i++) {
    const angle = random(0, Math.PI * 2);
    const speed = random(35, 120);
    particles.push({ x, y, z: random(10, 45), vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, vz: random(30, 95), life: random(.35, .8), color });
  }
}

function snowballImpact(x, y) {
  impacts.push({ x, y, life: .48, duration: .48, rotation: random(-.22, .22) });
  burst(x, y, "#f6fbff", 9);
}

function changeHealth(amount) {
  const previous = player.health;
  player.health = clamp(player.health + amount, 0, MAX_HEALTH);
  if (player.health === previous) return;
  healthFeedback = { timer: 2.2, amount: player.health - previous };
  window.gameSfx.play(amount > 0 ? "heal" : "hit");
  updateHud();
  if (player.health <= 0) finishGame(false);
}

function releaseSnowball(child) {
  const target = child.throwTarget || player;
  const angle = Math.atan2(target.y - child.y, target.x - child.x) + random(-.1, .1);
  snowballs.push({
    x: child.x,
    y: child.y,
    z: 38,
    vx: Math.cos(angle) * 270,
    vy: Math.sin(angle) * 270,
    life: 2.35,
    owner: child,
    ignoredCover: child.cover,
    coverGrace: child.cover ? .22 : 0
  });
  child.throwReleased = true;
  child.hasSnowball = false;
}

const childTacticsWorld = {
  random,
  distanceSq,
  releaseSnowball,
  get player() { return player; },
  get children() { return children; },
  get decorations() { return decorations; }
};

function startSantaWarning() {
  santaAttack.axis = Math.random() < .5 ? "x" : "y";
  santaAttack.direction = Math.random() < .5 ? -1 : 1;
  const playerCross = santaAttack.axis === "x" ? player.y : player.x;
  const limit = santaAttack.axis === "x" ? WORLD.height : WORLD.width;
  santaAttack.lane = clamp(playerCross + random(-240, 240), 180, limit - 180);
  santaAttack.state = "warning";
  santaAttack.timer = 1.5;
  santaAttack.progress = 0;
}

function updateSantaAttack(dt) {
  santaAttack.timer -= dt;
  if (santaAttack.state === "idle" && santaAttack.timer <= 0) {
    startSantaWarning();
  } else if (santaAttack.state === "warning" && santaAttack.timer <= 0) {
    santaAttack.state = "active";
    santaAttack.timer = 3.4;
    santaAttack.progress = 0;
    santaAttack.dropTimer = 0;
  } else if (santaAttack.state === "active") {
    santaAttack.progress = clamp(1 - santaAttack.timer / 3.4, 0, 1);
    santaAttack.dropTimer -= dt;
    if (santaAttack.dropTimer <= 0) {
      const span = santaAttack.axis === "x" ? WORLD.width : WORLD.height;
      const along = santaAttack.direction > 0
        ? -120 + (span + 240) * santaAttack.progress
        : span + 120 - (span + 240) * santaAttack.progress;
      const across = santaAttack.lane + random(-190, 190);
      santaAttack.payloads.push({
        x: santaAttack.axis === "x" ? along : across,
        y: santaAttack.axis === "x" ? across : along,
        z: 235,
        vz: random(175, 205),
        active: true
      });
      santaAttack.dropTimer = .22;
    }
    if (santaAttack.timer <= 0) {
      santaAttack.state = "idle";
      santaAttack.timer = random(11, 15);
    }
  }

  for (const snowball of santaAttack.payloads) {
    if (!snowball.active) continue;
    snowball.z -= snowball.vz * dt;
    if (snowball.z <= 0) {
      snowball.active = false;
      shake = Math.max(shake, 7);
      snowballImpact(snowball.x, snowball.y);
      if (player.invulnerable <= 0 && distanceSq(player, snowball) < 95 ** 2) {
        player.invulnerable = 1.1;
        changeHealth(-1);
      }
    }
  }
  santaAttack.payloads = santaAttack.payloads.filter(snowball => snowball.active);
}

function update(dt) {
  if (state !== "playing") return;
  elapsed += dt;
  player.invulnerable = Math.max(0, player.invulnerable - dt);
  playerIntro = Math.max(0, playerIntro - dt);
  if (healthFeedback) {
    healthFeedback.timer -= dt;
    if (healthFeedback.timer <= 0) healthFeedback = null;
  }
  shake = Math.max(0, shake - dt * 30);
  updateSantaAttack(dt);

  const input = inputVector();
  player.moving = Math.hypot(input.x, input.y) > .08;
  if (player.moving) {
    if (Math.abs(input.x) > Math.abs(input.y)) player.direction = input.x > 0 ? 1 : 3;
    else player.direction = input.y > 0 ? 0 : 2;
  }
  const nextPosition = resolvePlayerTreeCollision(
    clamp(player.x + input.x * player.speed * dt, 45, WORLD.width - 45),
    clamp(player.y + input.y * player.speed * dt, 45, WORLD.height - 45)
  );
  player.x = clamp(nextPosition.x, 45, WORLD.width - 45);
  player.y = clamp(nextPosition.y, 45, WORLD.height - 45);

  for (const gift of gifts) {
    gift.bob += dt * 2.5;
    if (!gift.taken && distanceSq(player, gift) < 52 ** 2) {
      gift.taken = true;
      player.score++;
      window.gameSfx.play("gift");
      pickupEffects.push({ x: gift.x, y: gift.y, variant: gift.variant, life: .95, duration: .95 });
      burst(gift.x, gift.y, "#ffd764", 16);
      updateHud();
      if (player.score === TARGET_GIFTS) finishGame(true);
    }
  }

  heartSpawnTimer -= dt;
  if (heartSpawnTimer <= 0) {
    if (player.health < MAX_HEALTH && hearts.length === 0) {
      const angle = random(0, Math.PI * 2);
      const radius = random(180, 420);
      hearts.push({
        x: clamp(player.x + Math.cos(angle) * radius, 80, WORLD.width - 80),
        y: clamp(player.y + Math.sin(angle) * radius, 80, WORLD.height - 80),
        bob: random(0, Math.PI * 2),
        life: 14
      });
    }
    heartSpawnTimer = random(10, 17);
  }
  for (const heart of hearts) {
    heart.bob += dt * 3;
    heart.life -= dt;
    if (heart.life > 0 && distanceSq(player, heart) < 55 ** 2) {
      heart.life = 0;
      changeHealth(1);
      burst(heart.x, heart.y, "#ff5964", 20);
    }
  }
  hearts = hearts.filter(heart => heart.life > 0);

  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    window.childTactics.update(child, dt, childTacticsWorld);

    const speed = Math.hypot(child.vx, child.vy);
    if (speed > 85) { child.vx = child.vx / speed * 85; child.vy = child.vy / speed * 85; }
    if ((child.aiState === "roam" || child.aiState === "seekCover") && speed > 4) child.animTime += dt * (1.2 + speed / 17);
    child.flip = child.vx - child.vy < 0;
    if (speed > 4) {
      if (Math.abs(child.vx) > Math.abs(child.vy)) child.direction = child.vx > 0 ? 1 : 3;
      else child.direction = child.vy > 0 ? 0 : 2;
    }
    child.x += child.vx * dt;
    child.y += child.vy * dt;
    if (child.x < 80 || child.x > WORLD.width - 80) { child.vx *= -1; child.targetAngle = Math.atan2(child.vy, child.vx); }
    if (child.y < 80 || child.y > WORLD.height - 80) { child.vy *= -1; child.targetAngle = Math.atan2(child.vy, child.vx); }
    child.x = clamp(child.x, 70, WORLD.width - 70);
    child.y = clamp(child.y, 70, WORLD.height - 70);
  }

  for (const ball of snowballs) {
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;
    ball.life -= dt;
    ball.coverGrace = Math.max(0, (ball.coverGrace || 0) - dt);
    ball.z = 16 + Math.sin((2.2 - ball.life) * Math.PI * 2.1) * 28;
    if (ball.life > 0 && player.invulnerable <= 0 && distanceSq(ball, player) < (player.radius + 10) ** 2) {
      ball.life = 0;
      player.invulnerable = 1.4;
      shake = 10;
      snowballImpact(player.x, player.y);
      changeHealth(-1);
    }
    if (ball.life > 0) {
      for (const cover of decorations) {
        if (!window.childTactics.isCover(cover)) continue;
        if (cover === ball.ignoredCover && ball.coverGrace > 0) continue;
        const collisionRadius = cover.kind === "tree" ? Math.max(19, cover.size * 1.15) : Math.max(15, cover.size * .8);
        if (distanceSq(ball, cover) < collisionRadius ** 2) {
          ball.life = 0;
          snowballImpact(ball.x, ball.y);
          break;
        }
      }
    }
    for (const child of children) {
      const hitRadius = window.childTactics.isDucking(child) ? 15 : 28;
      if (ball.life > 0 && child !== ball.owner && distanceSq(ball, child) < hitRadius ** 2) {
        ball.life = 0;
        snowballImpact(child.x, child.y);
        child.targetAngle += Math.PI;
        break;
      }
    }
  }
  snowballs = snowballs.filter(ball => ball.life > 0 && ball.x > 0 && ball.y > 0 && ball.x < WORLD.width && ball.y < WORLD.height);

  for (const p of particles) {
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    p.vz -= 170 * dt; p.life -= dt;
  }
  particles = particles.filter(p => p.life > 0);
  for (const impact of impacts) impact.life -= dt;
  impacts = impacts.filter(impact => impact.life > 0);
  for (const effect of pickupEffects) effect.life -= dt;
  pickupEffects = pickupEffects.filter(effect => effect.life > 0);

  camera.x += (player.x - camera.x) * Math.min(1, dt * 5);
  camera.y += (player.y - camera.y) * Math.min(1, dt * 5);
}

function updateHud() {
  scoreEl.textContent = `${player.score} / ${TARGET_GIFTS}`;
  healthEl.textContent = "♥ ".repeat(player.health).trim() || "—";
}

function diamond(x, y, width, height, fill, stroke) {
  ctx.beginPath();
  ctx.moveTo(x, y - height / 2); ctx.lineTo(x + width / 2, y);
  ctx.lineTo(x, y + height / 2); ctx.lineTo(x - width / 2, y); ctx.closePath();
  ctx.fillStyle = fill; ctx.fill();
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
}

function drawAtlas(image, column, row, x, y, width, height, flip = false) {
  if (!image.complete || !image.naturalWidth) return false;
  const sourceWidth = image.naturalWidth / 4;
  const sourceHeight = image.naturalHeight / 4;
  ctx.save();
  if (flip) {
    ctx.translate(x, 0);
    ctx.scale(-1, 1);
    x = 0;
  }
  ctx.drawImage(
    image,
    column * sourceWidth, row * sourceHeight, sourceWidth, sourceHeight,
    flip ? -width / 2 : x - width / 2, y - height, width, height
  );
  ctx.restore();
  return true;
}

function drawGround() {
  const center = iso(WORLD.width / 2, WORLD.height / 2);
  diamond(center.x, center.y, WORLD.width * ISO_X * 2, WORLD.height * ISO_Y * 2, "#d8edf0", "#a8cdd2");
  ctx.save();
  ctx.globalAlpha = .16;
  for (let v = 0; v <= WORLD.width; v += 100) {
    const a = iso(v, 0), b = iso(v, WORLD.height);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.strokeStyle = "#6e9da6"; ctx.stroke();
  }
  for (let v = 0; v <= WORLD.height; v += 100) {
    const a = iso(0, v), b = iso(WORLD.width, v);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.strokeStyle = "#6e9da6"; ctx.stroke();
  }
  ctx.restore();
}

function drawGroundDetails() {
  for (const detail of groundDetails) {
    const p = iso(detail.x, detail.y, 1);
    ctx.save();
    ctx.globalAlpha = detail.alpha;
    drawAtlas(sprites.groundDetails, detail.variant, detail.row, p.x, p.y + detail.size * .5, detail.size, detail.size);
    ctx.restore();
  }
}

function drawTree(item) {
  const p = iso(item.x, item.y);
  if (item.sheet === "environment") {
    const scale = item.row === 0 ? 5.4 : item.row === 1 ? 4.1 : 4.5;
    if (drawAtlas(sprites.environment, item.variant, item.row, p.x, p.y + 18, item.size * scale, item.size * scale)) return;
  }
  if (item.kind === "snow") {
    if (!drawAtlas(sprites.props, item.variant % 2, 2, p.x, p.y + 14, item.size * 3.8, item.size * 3.8)) {
      ctx.fillStyle = "rgba(255,255,255,.55)";
      ctx.beginPath(); ctx.ellipse(p.x, p.y, item.size, item.size * .42, 0, 0, Math.PI * 2); ctx.fill();
    }
    return;
  }
  if (drawAtlas(sprites.props, item.variant, 1, p.x, p.y + 18, item.size * 5.2, item.size * 5.2)) return;
  ctx.fillStyle = "rgba(25,63,70,.15)";
  ctx.beginPath(); ctx.ellipse(p.x + 10, p.y + 8, item.size, item.size * .35, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#73533d"; ctx.fillRect(p.x - 3, p.y - item.size, 6, item.size);
  ctx.fillStyle = "#1c775b";
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - item.size * (2.9 - i * .55));
    ctx.lineTo(p.x + item.size * (1 - i * .12), p.y - item.size * (.65 + i * .4));
    ctx.lineTo(p.x - item.size * (1 - i * .12), p.y - item.size * (.65 + i * .4));
    ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = "#eef9fa";
  ctx.beginPath(); ctx.ellipse(p.x, p.y - item.size * 2.45, item.size * .34, item.size * .15, 0, 0, Math.PI * 2); ctx.fill();
}

function drawGift(gift) {
  if (gift.taken) return;
  const p = iso(gift.x, gift.y, 12 + Math.sin(gift.bob) * 4);
  ctx.fillStyle = "rgba(17,49,56,.18)";
  ctx.beginPath(); ctx.ellipse(p.x, p.y + 12, 24, 9, 0, 0, Math.PI * 2); ctx.fill();
  if (drawAtlas(sprites.props, gift.variant, 0, p.x, p.y + 20, 84, 84)) return;
  ctx.fillStyle = "#e83c45"; ctx.fillRect(p.x - 17, p.y - 22, 34, 30);
  ctx.fillStyle = "#ffd764"; ctx.fillRect(p.x - 4, p.y - 22, 8, 30); ctx.fillRect(p.x - 17, p.y - 13, 34, 7);
  ctx.strokeStyle = "#9e2029"; ctx.strokeRect(p.x - 17, p.y - 22, 34, 30);
}

function drawPerson(entity, isPlayer) {
  const tacticalAnimation = isPlayer ? null : window.childTactics.animation(entity);
  const childRunning = !isPlayer && tacticalAnimation.kind === "run" && Math.hypot(entity.vx, entity.vy) > 4;
  const p = iso(entity.x, entity.y);
  const flash = isPlayer && entity.invulnerable > 0 && Math.floor(entity.invulnerable * 12) % 2 === 0;
  if (flash) ctx.globalAlpha = .35;
  const ground = iso(entity.x, entity.y);
  ctx.fillStyle = "rgba(17,49,56,.22)";
  ctx.beginPath(); ctx.ellipse(ground.x + 5, ground.y + 5, 23, 9, 0, 0, Math.PI * 2); ctx.fill();
  const frame = isPlayer
    ? (entity.moving ? Math.floor(elapsed * 8) % 4 : 1)
    : tacticalAnimation.frame;
  let drawn;
  if (isPlayer) {
    drawn = drawAtlas(sprites.elf, frame, entity.direction, p.x, p.y + 20, 126, 126);
  } else if (tacticalAnimation.kind === "prep") {
    drawn = drawAtlas(sprites.childPrep[entity.throwDirection], frame, entity.variant, p.x, p.y + 18, 118, 118);
  } else if (tacticalAnimation.kind === "cover") {
    drawn = drawAtlas(sprites.childCoverThrows[entity.throwDirection], frame, entity.variant, p.x, p.y + 18, 118, 118);
  } else if (tacticalAnimation.kind === "throw") {
    const throwDirection = entity.throwDirection ?? entity.direction;
    const throwFlip = throwDirection === 0 || throwDirection === 3;
    if (throwDirection >= 2) {
      drawn = drawAtlas(sprites.childThrowsAway, frame, entity.variant, p.x, p.y + 18, 118, 118, throwFlip);
    } else {
      drawn = drawAtlas(sprites.children, frame, entity.variant, p.x, p.y + 18, 118, 118, throwFlip);
    }
  } else {
    drawn = drawAtlas(sprites.childRuns[entity.variant], frame, entity.direction, p.x, p.y + 18, 122, 122);
  }
  if (drawn) { ctx.globalAlpha = 1; return; }
  ctx.fillStyle = isPlayer ? "#208253" : entity.color;
  ctx.beginPath(); ctx.ellipse(p.x, p.y - 24, 17, 26, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#f4c9a1";
  ctx.beginPath(); ctx.arc(p.x, p.y - 51, 13, 0, Math.PI * 2); ctx.fill();
  if (isPlayer) {
    ctx.fillStyle = "#e83c45";
    ctx.beginPath(); ctx.moveTo(p.x - 15, p.y - 57); ctx.lineTo(p.x + 18, p.y - 57); ctx.lineTo(p.x - 5, p.y - 87); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#fff"; ctx.fillRect(p.x - 16, p.y - 60, 33, 6);
    ctx.beginPath(); ctx.arc(p.x - 5, p.y - 87, 5, 0, Math.PI * 2); ctx.fill();
  } else {
    ctx.fillStyle = "#173a53"; ctx.fillRect(p.x - 14, p.y - 61, 28, 8);
    ctx.fillStyle = "#f4c632"; ctx.beginPath(); ctx.arc(p.x + 9, p.y - 61, 5, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawSnowball(ball) {
  const p = iso(ball.x, ball.y, Math.max(6, ball.z));
  ctx.fillStyle = "rgba(18,55,64,.18)";
  const ground = iso(ball.x, ball.y);
  ctx.beginPath(); ctx.ellipse(ground.x, ground.y, 8, 3, 0, 0, Math.PI * 2); ctx.fill();
  if (drawAtlas(sprites.props, 0, 3, p.x, p.y + 15, 50, 50)) return;
  ctx.fillStyle = "#fff"; ctx.strokeStyle = "#b5dce2";
  ctx.beginPath(); ctx.arc(p.x, p.y, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
}

function drawHeartPickup(heart) {
  const p = iso(heart.x, heart.y, 22 + Math.sin(heart.bob) * 7);
  ctx.save();
  ctx.globalAlpha = heart.life < 2 ? heart.life / 2 : 1;
  ctx.fillStyle = "rgba(255,60,78,.2)";
  ctx.beginPath(); ctx.arc(p.x, p.y - 20, 28 + Math.sin(heart.bob) * 3, 0, Math.PI * 2); ctx.fill();
  drawAtlas(sprites.props, 3, 3, p.x, p.y + 22, 72, 72);
  ctx.restore();
}

function drawWarningArrow(x, y, direction, alpha) {
  const p = iso(x, y, 5);
  const size = 88 + Math.sin(elapsed * 8 + (x + y) * .02) * 8;
  ctx.save();
  ctx.globalAlpha = alpha;
  drawAtlas(sprites.raidWarning, direction, 0, p.x, p.y + size * .5, size, size);
  ctx.restore();
}

function drawSantaWarning() {
  if (santaAttack.state !== "warning") return;
  const halfWidth = 220;
  const corners = santaAttack.axis === "x"
    ? [[0, santaAttack.lane - halfWidth], [WORLD.width, santaAttack.lane - halfWidth], [WORLD.width, santaAttack.lane + halfWidth], [0, santaAttack.lane + halfWidth]]
    : [[santaAttack.lane - halfWidth, 0], [santaAttack.lane + halfWidth, 0], [santaAttack.lane + halfWidth, WORLD.height], [santaAttack.lane - halfWidth, WORLD.height]];
  const pulse = .22 + (Math.sin(elapsed * 8) + 1) * .1;
  ctx.beginPath();
  corners.forEach(([x, y], index) => {
    const p = iso(x, y, 2);
    if (index === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
  });
  ctx.closePath();
  ctx.fillStyle = `rgba(255,35,48,${pulse})`;
  ctx.fill();
  ctx.strokeStyle = "rgba(255,40,48,.85)";
  ctx.lineWidth = 4;
  ctx.stroke();

  const direction = santaAttack.axis === "x"
    ? (santaAttack.direction > 0 ? 1 : 3)
    : (santaAttack.direction > 0 ? 0 : 2);
  const span = santaAttack.axis === "x" ? WORLD.width : WORLD.height;
  for (let along = 120; along < span; along += 210) {
    const x = santaAttack.axis === "x" ? along : santaAttack.lane;
    const y = santaAttack.axis === "x" ? santaAttack.lane : along;
    drawWarningArrow(x, y, direction, .72 + Math.sin(elapsed * 8 + along) * .18);
  }

  ctx.save();
  ctx.textAlign = "center";
  ctx.font = "900 22px system-ui";
  ctx.fillStyle = "#fff";
  ctx.strokeStyle = "#8e1018";
  ctx.lineWidth = 7;
  const label = `⚠ SNÖBOLLSRÄD OM ${Math.ceil(santaAttack.timer)}`;
  ctx.strokeText(label, innerWidth / 2, 128);
  ctx.fillText(label, innerWidth / 2, 128);
  ctx.restore();
}

function drawSantaSnowball(snowball) {
  const ground = iso(snowball.x, snowball.y);
  const p = iso(snowball.x, snowball.y, snowball.z);
  const danger = clamp(1 - snowball.z / 235, 0, 1);
  ctx.save();
  ctx.strokeStyle = `rgba(49,139,171,${.4 + danger * .55})`;
  ctx.fillStyle = `rgba(184,235,247,${.1 + danger * .18})`;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(ground.x, ground.y, 38 + danger * 18, 16 + danger * 8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  const size = 72 + danger * 20;
  drawAtlas(sprites.props, 0, 3, p.x, p.y + size * .5, size, size);
  ctx.restore();
}

function drawSantaSleigh() {
  if (santaAttack.state !== "active") return;
  const span = santaAttack.axis === "x" ? WORLD.width : WORLD.height;
  const along = santaAttack.direction > 0
    ? -120 + (span + 240) * santaAttack.progress
    : span + 120 - (span + 240) * santaAttack.progress;
  const x = santaAttack.axis === "x" ? along : santaAttack.lane;
  const y = santaAttack.axis === "x" ? santaAttack.lane : along;
  const p = iso(x, y, 255);
  const row = santaAttack.axis === "x"
    ? (santaAttack.direction > 0 ? 1 : 3)
    : (santaAttack.direction > 0 ? 0 : 2);
  const frame = santaAttack.dropTimer < .13
    ? 3
    : santaAttack.dropTimer < .29
      ? 2
      : Math.floor(elapsed * 6) % 2;
  drawAtlas(sprites.santa, frame, row, p.x, p.y + 55, 215, 215);
}

function drawPlayerStatus() {
  if (!player) return;
  if (playerIntro > 0) {
    const ground = iso(player.x, player.y, 2);
    const alpha = clamp(playerIntro, 0, 1);
    const pulse = 34 + Math.sin(elapsed * 7) * 6;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = "#ffd85d";
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.ellipse(ground.x, ground.y, pulse, pulse * .42, 0, 0, Math.PI * 2); ctx.stroke();
    const label = iso(player.x, player.y, 128 + Math.sin(elapsed * 5) * 5);
    ctx.textAlign = "center";
    ctx.font = "900 18px system-ui";
    ctx.strokeStyle = "#17343c"; ctx.lineWidth = 6;
    ctx.strokeText("DU ÄR NISSEN", label.x, label.y);
    ctx.fillStyle = "#ffd85d"; ctx.fillText("DU ÄR NISSEN", label.x, label.y);
    ctx.fillStyle = "#ffd85d";
    ctx.beginPath(); ctx.moveTo(label.x, label.y + 9); ctx.lineTo(label.x - 9, label.y + 24); ctx.lineTo(label.x + 9, label.y + 24); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  if (healthFeedback) {
    const age = 2.2 - healthFeedback.timer;
    const alpha = Math.min(1, age / .18, healthFeedback.timer / .45);
    const scale = 1 + Math.sin(Math.min(1, age / .35) * Math.PI) * .22;
    const p = iso(player.x, player.y, 122 + age * 10);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.scale(scale, scale);
    ctx.globalAlpha = alpha;
    ctx.textAlign = "center";
    ctx.font = "900 27px system-ui";
    ctx.strokeStyle = "#421018"; ctx.lineWidth = 6;
    const heartsText = Array.from({ length: MAX_HEALTH }, (_, i) => i < player.health ? "♥" : "♡").join(" ");
    ctx.strokeText(heartsText, 0, 0);
    ctx.fillStyle = healthFeedback.amount > 0 ? "#ff6673" : "#ff3b48";
    ctx.fillText(heartsText, 0, 0);
    ctx.font = "900 15px system-ui";
    ctx.fillStyle = healthFeedback.amount > 0 ? "#8ff0b2" : "#fff";
    ctx.fillText(healthFeedback.amount > 0 ? "+1 LIV" : "−1 LIV", 0, 22);
    ctx.restore();
  }
}

function drawGiftIndicators() {
  if (!gifts) return;
  const remaining = gifts.filter(gift => !gift.taken);
  if (remaining.length === 0 || remaining.length > 5) return;
  const centerX = innerWidth / 2;
  const centerY = innerHeight / 2;
  const bounds = { left: 64, right: innerWidth - 64, top: 150, bottom: innerHeight - 64 };

  for (const gift of remaining) {
    const target = iso(gift.x, gift.y, 18);
    const onScreen = target.x >= bounds.left && target.x <= bounds.right
      && target.y >= bounds.top && target.y <= bounds.bottom;
    if (onScreen) continue;
    const dx = target.x - centerX;
    const dy = target.y - centerY;
    const intersections = [];
    if (dx > 0) intersections.push((bounds.right - centerX) / dx);
    if (dx < 0) intersections.push((bounds.left - centerX) / dx);
    if (dy > 0) intersections.push((bounds.bottom - centerY) / dy);
    if (dy < 0) intersections.push((bounds.top - centerY) / dy);
    const distance = Math.min(...intersections.filter(value => value > 0));
    const x = centerX + dx * distance;
    const y = centerY + dy * distance;
    const angle = Math.atan2(dy, dx);
    const pulse = 1 + Math.sin(elapsed * 6 + gift.variant) * .12;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(pulse, pulse);
    ctx.shadowColor = "rgba(255,73,66,.85)";
    ctx.shadowBlur = 14;
    ctx.fillStyle = "#ffd85d";
    ctx.strokeStyle = "#a81f29";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(28, 0);
    ctx.lineTo(-8, -20);
    ctx.lineTo(-3, -7);
    ctx.lineTo(-27, -7);
    ctx.lineTo(-27, 7);
    ctx.lineTo(-3, 7);
    ctx.lineTo(-8, 20);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}

function drawParticle(particle) {
  const p = iso(particle.x, particle.y, Math.max(0, particle.z));
  ctx.globalAlpha = clamp(particle.life * 2, 0, 1);
  ctx.fillStyle = particle.color;
  ctx.beginPath(); ctx.arc(p.x, p.y, 3, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;
}

function drawImpact(impact) {
  const progress = 1 - impact.life / impact.duration;
  const p = iso(impact.x, impact.y, 22 + progress * 12);
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(impact.rotation);
  ctx.globalAlpha = Math.sin(progress * Math.PI);
  const size = 56 + progress * 46;
  drawAtlas(sprites.props, 1, 3, 0, size * .5, size, size);
  ctx.restore();
}

function drawGiftPickup(effect) {
  const progress = 1 - effect.life / effect.duration;
  const ease = 1 - (1 - progress) ** 3;
  const ground = iso(effect.x, effect.y, 3);
  const p = iso(effect.x, effect.y, 18 + ease * 105);
  const alpha = clamp(effect.life / .28, 0, 1);
  const scale = (1 - ease * .58) * (1 + Math.sin(progress * Math.PI * 4) * .06);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = `rgba(255,215,88,${1 - progress})`;
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.ellipse(ground.x, ground.y, 22 + ease * 48, 9 + ease * 20, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.translate(p.x, p.y);
  ctx.rotate(Math.sin(progress * Math.PI) * .22);
  ctx.scale(scale, scale);
  drawAtlas(sprites.props, effect.variant, 0, 0, 36, 82, 82);
  ctx.restore();

  if (progress > .25) {
    const starProgress = (progress - .25) / .75;
    ctx.save();
    ctx.globalAlpha = Math.sin(starProgress * Math.PI);
    const starSize = 34 + starProgress * 38;
    drawAtlas(sprites.props, 2, 3, p.x, p.y + 10, starSize, starSize);
    ctx.fillStyle = "#fff4a8";
    for (let i = 0; i < 6; i++) {
      const angle = i / 6 * Math.PI * 2 + progress * 2;
      const radius = 30 + starProgress * 42;
      ctx.beginPath(); ctx.arc(p.x + Math.cos(angle) * radius, p.y + Math.sin(angle) * radius * .55, 2.5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
}

function render() {
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  ctx.save();
  if (shake > 0) ctx.translate(random(-shake, shake), random(-shake, shake));
  drawGround();
  drawGroundDetails();
  drawSantaWarning();

  const drawables = [
    ...decorations.map(item => ({ y: item.x + item.y, draw: () => drawTree(item) })),
    ...(gifts || []).map(item => ({ y: item.x + item.y, draw: () => drawGift(item) })),
    ...(hearts || []).map(item => ({ y: item.x + item.y, draw: () => drawHeartPickup(item) })),
    ...(children || []).map(item => ({ y: item.x + item.y, draw: () => drawPerson(item, false) })),
    ...(player ? [{ y: player.x + player.y, draw: () => drawPerson(player, true) }] : []),
    ...(snowballs || []).map(item => ({ y: item.x + item.y, draw: () => drawSnowball(item) })),
    ...(santaAttack?.payloads || []).map(item => ({ y: item.x + item.y, draw: () => drawSantaSnowball(item) }))
  ];
  drawables.sort((a, b) => a.y - b.y).forEach(item => item.draw());
  (particles || []).forEach(drawParticle);
  (impacts || []).forEach(drawImpact);
  (pickupEffects || []).forEach(drawGiftPickup);
  drawSantaSleigh();
  drawPlayerStatus();
  ctx.restore();

  const vignette = ctx.createRadialGradient(innerWidth / 2, innerHeight / 2, Math.min(innerWidth, innerHeight) * .2, innerWidth / 2, innerHeight / 2, Math.max(innerWidth, innerHeight) * .7);
  vignette.addColorStop(0, "rgba(4,22,29,0)"); vignette.addColorStop(1, "rgba(4,22,29,.46)");
  ctx.fillStyle = vignette; ctx.fillRect(0, 0, innerWidth, innerHeight);
  drawGiftIndicators();
}

function frame(time) {
  const dt = Math.min((time - lastTime) / 1000 || 0, .033);
  lastTime = time;
  const pad = Array.from(navigator.getGamepads?.() || []).find(Boolean);
  const gamepadAction = Boolean(pad?.buttons[0]?.pressed);
  if (gamepadAction && !gamepadActionHeld && state !== "playing") startGame();
  gamepadActionHeld = gamepadAction;
  update(dt);
  render();
  requestAnimationFrame(frame);
}

window.addEventListener("resize", resize);
window.addEventListener("keydown", event => {
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(event.code)) event.preventDefault();
  keys.add(event.code);
  if (event.code === "Enter" && state !== "playing") startGame();
});
window.addEventListener("keyup", event => keys.delete(event.code));
window.addEventListener("gamepadconnected", event => { gamepadStatus.textContent = `Handkontroll: ${event.gamepad.id.split("(")[0].trim()}`; });
window.addEventListener("gamepaddisconnected", () => { gamepadStatus.textContent = "Handkontroll: inte ansluten"; });
document.querySelector("#startButton").addEventListener("click", startGame);
document.querySelector("#restartButton").addEventListener("click", startGame);
resize();
makeDecorations();
makeGroundDetails();
createGame();
requestAnimationFrame(frame);
