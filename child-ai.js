"use strict";

window.childTactics = (() => {
  const PREP_STATES = new Set(["sit", "pack", "stand"]);
  const DUCK_STATES = new Set(["sit", "pack", "coverThrow", "duck"]);

  function initialState(random) {
    return {
      aiState: "roam",
      stateTimer: random(.4, 1.4),
      stateDuration: 0,
      hasSnowball: false,
      cover: null,
      coverPoint: null,
      throwTarget: null,
      throwDirection: 0,
      throwReleased: false
    };
  }

  function isCover(item) {
    return item.kind === "tree"
      || (item.kind === "prop" && item.sheet === "environment" && item.row === 1 && item.variant <= 1);
  }

  function isDucking(child) {
    return DUCK_STATES.has(child.aiState);
  }

  function directionTo(from, target) {
    const dx = target.x - from.x;
    const dy = target.y - from.y;
    return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 0 : 2);
  }

  function chooseTarget(child, world) {
    const nearby = world.children.filter(other => other !== child && world.distanceSq(child, other) < 560 ** 2);
    return nearby.length && Math.random() < .78
      ? nearby[Math.floor(Math.random() * nearby.length)]
      : world.player;
  }

  function chooseCover(child, target, world) {
    let best = null;
    let bestScore = Infinity;
    for (const cover of world.decorations) {
      if (!isCover(cover)) continue;
      const childDistance = Math.hypot(cover.x - child.x, cover.y - child.y);
      const targetDistance = Math.hypot(cover.x - target.x, cover.y - target.y);
      if (childDistance < 65 || childDistance > 620 || targetDistance < 120) continue;
      const occupied = world.children.some(other => other !== child && other.cover === cover && other.aiState !== "roam");
      if (occupied) continue;
      const score = childDistance + targetDistance * .04 + (cover.kind === "tree" ? -35 : 0) + Math.random() * 45;
      if (score < bestScore) {
        best = cover;
        bestScore = score;
      }
    }
    return best;
  }

  function pointBehindCover(cover, target) {
    const dx = cover.x - target.x;
    const dy = cover.y - target.y;
    const length = Math.hypot(dx, dy) || 1;
    const offset = cover.kind === "tree" ? Math.max(25, cover.size * .9) : Math.max(20, cover.size * .7);
    return { x: cover.x + dx / length * offset, y: cover.y + dy / length * offset };
  }

  function enter(child, state, duration) {
    child.aiState = state;
    child.stateTimer = duration;
    child.stateDuration = duration;
  }

  function stop(child, dt) {
    const damping = Math.max(0, 1 - dt * 10);
    child.vx *= damping;
    child.vy *= damping;
  }

  function steer(child, target, dt, acceleration = 145) {
    const dx = target.x - child.x;
    const dy = target.y - child.y;
    const length = Math.hypot(dx, dy) || 1;
    child.vx += dx / length * acceleration * dt;
    child.vy += dy / length * acceleration * dt;
  }

  function updateAim(child) {
    if (child.throwTarget) child.throwDirection = directionTo(child, child.throwTarget);
  }

  function startPlan(child, world) {
    child.throwTarget = chooseTarget(child, world);
    child.throwDirection = directionTo(child, child.throwTarget);
    child.cover = Math.random() < .42 ? chooseCover(child, child.throwTarget, world) : null;
    child.throwReleased = false;
    if (child.cover) {
      child.coverPoint = pointBehindCover(child.cover, child.throwTarget);
      enter(child, "seekCover", 5);
    } else {
      child.coverPoint = null;
      enter(child, "sit", .38);
    }
  }

  function finishAttack(child, world) {
    child.hasSnowball = false;
    child.throwReleased = false;
    child.cover = null;
    child.coverPoint = null;
    child.throwTarget = null;
    child.targetAngle += world.random(1.7, 3.2) * (Math.random() < .5 ? -1 : 1);
    enter(child, "roam", world.random(.45, 1.5));
  }

  function updateRoam(child, dt, world) {
    child.stateTimer -= dt;
    child.changeDirection -= dt;
    if (world.distanceSq(child, world.player) < 190 ** 2) {
      child.targetAngle = Math.atan2(child.y - world.player.y, child.x - world.player.x) + world.random(-.45, .45);
      child.changeDirection = world.random(.5, 1.1);
    } else if (child.changeDirection <= 0) {
      child.targetAngle += world.random(-1.5, 1.5);
      child.changeDirection = world.random(.7, 2.3);
    }
    child.vx += Math.cos(child.targetAngle) * 90 * dt;
    child.vy += Math.sin(child.targetAngle) * 90 * dt;
    if (child.stateTimer <= 0) startPlan(child, world);
  }

  function update(child, dt, world) {
    switch (child.aiState) {
      case "roam":
        updateRoam(child, dt, world);
        break;
      case "seekCover": {
        child.stateTimer -= dt;
        updateAim(child);
        steer(child, child.coverPoint, dt);
        if (world.distanceSq(child, child.coverPoint) < 24 ** 2) {
          child.x = child.coverPoint.x;
          child.y = child.coverPoint.y;
          stop(child, dt);
          enter(child, "sit", .38);
        } else if (child.stateTimer <= 0) {
          child.cover = null;
          child.coverPoint = null;
          enter(child, "sit", .38);
        }
        break;
      }
      case "sit":
        updateAim(child);
        stop(child, dt);
        child.stateTimer -= dt;
        if (child.stateTimer <= 0) enter(child, "pack", .9);
        break;
      case "pack":
        updateAim(child);
        stop(child, dt);
        child.stateTimer -= dt;
        if (child.stateTimer <= 0) {
          child.hasSnowball = true;
          enter(child, "stand", .42);
        }
        break;
      case "stand":
        updateAim(child);
        stop(child, dt);
        child.stateTimer -= dt;
        if (child.stateTimer <= 0) {
          child.throwReleased = false;
          enter(child, child.cover ? "coverThrow" : "throw", child.cover ? .82 : .62);
        }
        break;
      case "coverThrow": {
        updateAim(child);
        stop(child, dt);
        child.stateTimer -= dt;
        const progress = 1 - child.stateTimer / child.stateDuration;
        if (progress >= .52 && !child.throwReleased) world.releaseSnowball(child);
        if (child.stateTimer <= 0) enter(child, "duck", world.random(.45, .9));
        break;
      }
      case "throw": {
        updateAim(child);
        stop(child, dt);
        child.stateTimer -= dt;
        const progress = 1 - child.stateTimer / child.stateDuration;
        if (progress >= .52 && !child.throwReleased) world.releaseSnowball(child);
        if (child.stateTimer <= 0) finishAttack(child, world);
        break;
      }
      case "duck":
        stop(child, dt);
        child.stateTimer -= dt;
        if (child.stateTimer <= 0) finishAttack(child, world);
        break;
      default:
        finishAttack(child, world);
    }
  }

  function animation(child) {
    if (PREP_STATES.has(child.aiState)) {
      let frame = 0;
      if (child.aiState === "pack") frame = child.stateTimer > child.stateDuration * .5 ? 1 : 2;
      if (child.aiState === "stand") frame = 3;
      return { kind: "prep", frame };
    }
    if (child.aiState === "coverThrow") {
      const progress = 1 - child.stateTimer / child.stateDuration;
      return { kind: "cover", frame: Math.min(3, Math.floor(progress * 4)) };
    }
    if (child.aiState === "duck") return { kind: "cover", frame: 3 };
    if (child.aiState === "throw") {
      const progress = 1 - child.stateTimer / child.stateDuration;
      return { kind: "throw", frame: progress < .52 ? 2 : 3 };
    }
    return { kind: "run", frame: Math.floor(child.animTime) % 4 };
  }

  return { initialState, isCover, isDucking, update, animation };
})();
