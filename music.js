"use strict";

window.gameMusic = (() => {
  let context;
  let bus;
  let samplePlayer;
  let samplePresets;
  let samplesPromise;
  let channelTargets = [];
  const trackPaths = [
    "assets/christmas-medley.mid",
    "assets/christmas-medley-cozy.mid",
    "assets/christmas-medley-sparkle.mid"
  ];
  const midiPromises = [];
  let lastTrack = -1;
  let loopTimer;
  let noiseBuffer;
  let generation = 0;
  let enabled = true;
  const presetNames = [
    "_tone_0090_FluidR3_GM_sf2_file",
    "_tone_0480_FluidR3_GM_sf2_file",
    "_tone_0320_FluidR3_GM_sf2_file",
    "_tone_0730_FluidR3_GM_sf2_file",
    "_tone_0600_FluidR3_GM_sf2_file",
    "_tone_0000_FluidR3_GM_sf2_file",
    "_tone_0710_FluidR3_GM_sf2_file",
    "_tone_0520_FluidR3_GM_sf2_file"
  ];

  function readVariable(bytes, state) {
    let value = 0;
    let byte;
    do { byte = bytes[state.pos++]; value = (value << 7) | (byte & 0x7f); } while (byte & 0x80);
    return value;
  }

  function parseMidi(buffer) {
    const bytes = new Uint8Array(buffer);
    const view = new DataView(buffer);
    const ticksPerBeat = view.getUint16(12);
    let pos = 14;
    if (String.fromCharCode(...bytes.slice(pos, pos + 4)) !== "MTrk") throw new Error("MIDI-spår saknas");
    const trackLength = view.getUint32(pos + 4);
    pos += 8;
    const end = pos + trackLength;
    const state = { pos };
    const active = new Map();
    const notes = [];
    let runningStatus = 0;
    let tick = 0;
    let tempo = 500000;

    while (state.pos < end) {
      tick += readVariable(bytes, state);
      let status = bytes[state.pos];
      if (status & 0x80) {
        state.pos++;
        if (status < 0xf0) runningStatus = status;
      } else {
        status = runningStatus;
      }

      if (status === 0xff) {
        const type = bytes[state.pos++];
        const length = readVariable(bytes, state);
        if (type === 0x51 && length === 3) tempo = (bytes[state.pos] << 16) | (bytes[state.pos + 1] << 8) | bytes[state.pos + 2];
        state.pos += length;
        continue;
      }

      if (status === 0xf0 || status === 0xf7) {
        state.pos += readVariable(bytes, state);
        continue;
      }

      const command = status & 0xf0;
      const channel = status & 0x0f;
      const note = bytes[state.pos++];
      const velocity = command === 0xc0 || command === 0xd0 ? 0 : bytes[state.pos++];
      const key = `${channel}:${note}`;
      if (command === 0x90 && velocity > 0) {
        active.set(key, { tick, note, channel, velocity });
      } else if (command === 0x80 || command === 0x90) {
        const start = active.get(key);
        if (start) {
          notes.push({ ...start, durationTicks: tick - start.tick });
          active.delete(key);
        }
      }
    }

    const secondsPerTick = tempo / 1000000 / ticksPerBeat;
    return {
      notes: notes.map(note => ({ ...note, start: note.tick * secondsPerTick, duration: note.durationTicks * secondsPerTick })),
      duration: tick * secondsPerTick
    };
  }

  function loadMidi(index) {
    if (!midiPromises[index]) {
      midiPromises[index] = fetch(trackPaths[index])
        .then(response => {
          if (!response.ok) throw new Error(`Kunde inte ladda MIDI (${response.status})`);
          return response.arrayBuffer();
        })
        .then(parseMidi)
        .then(midi => ({ ...midi, variant: index }));
    }
    return midiPromises[index];
  }

  function createImpulse(seconds = 1.7) {
    const length = Math.floor(context.sampleRate * seconds);
    const impulse = context.createBuffer(2, length, context.sampleRate);
    for (let channel = 0; channel < 2; channel++) {
      const data = impulse.getChannelData(channel);
      for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 2.8;
    }
    return impulse;
  }

  function createAudioGraph() {
    const input = context.createGain();
    const dry = context.createGain();
    const wet = context.createGain();
    const reverb = context.createConvolver();
    const compressor = context.createDynamicsCompressor();
    input.gain.value = .8;
    dry.gain.value = .96;
    wet.gain.value = .16;
    reverb.buffer = createImpulse();
    compressor.threshold.value = -14;
    compressor.knee.value = 6;
    compressor.ratio.value = 3.2;
    compressor.attack.value = .008;
    compressor.release.value = .2;
    input.connect(dry).connect(compressor);
    input.connect(reverb).connect(wet).connect(compressor);
    compressor.connect(context.destination);
    channelTargets = presetNames.map((_, channel) => {
      const gain = context.createGain();
      const panner = context.createStereoPanner?.();
      gain.gain.value = [1, .86, .94, .84, .82, .76, .72, .68][channel];
      if (panner) {
        panner.pan.value = [-.12, -.34, 0, .34, .16, -.2, .24, 0][channel];
        gain.connect(panner).connect(input);
      } else {
        gain.connect(input);
      }
      return gain;
    });
    return input;
  }

  function prepareSamples() {
    if (samplesPromise) return samplesPromise;
    samplePlayer = new WebAudioFontPlayer();
    samplePresets = presetNames.map(name => window[name]);
    samplePresets.forEach(preset => samplePlayer.adjustPreset(context, preset));
    samplesPromise = new Promise(resolve => {
      const started = performance.now();
      const poll = () => {
        const ready = samplePresets.every(preset => preset.zones.every(zone => zone.buffer));
        if (ready || performance.now() - started > 5000) resolve();
        else setTimeout(poll, 40);
      };
      poll();
    });
    return samplesPromise;
  }

  function getNoiseBuffer() {
    if (noiseBuffer) return noiseBuffer;
    noiseBuffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return noiseBuffer;
  }

  function scheduleTonalNote(note, startAt, character) {
    const start = startAt + note.start;
    const duration = Math.max(.09, note.duration);
    const characterGain = character === 1
      ? (note.channel === 1 || note.channel === 4 || note.channel === 7 ? 1.22 : .92)
      : character === 2
        ? (note.channel === 0 || note.channel === 3 || note.channel === 5 || note.channel === 6 ? 1.16 : 1.04)
        : 1;
    const channelVolume = [.4, .23, .34, .23, .24, .27, .22, .19][note.channel] || .18;
    const audibleDuration = note.channel === 0 ? Math.min(duration, 1.15) : duration;
    samplePlayer.queueWaveTable(
      context,
      channelTargets[note.channel] || bus,
      samplePresets[note.channel],
      start,
      note.note,
      audibleDuration,
      (note.velocity / 127) * channelVolume * characterGain
    );
  }

  function scheduleChipVoice(note, startAt, character) {
    if (![0, 2, 3, 5].includes(note.channel)) return;
    const start = startAt + note.start;
    const duration = Math.max(.06, Math.min(note.duration, note.channel === 2 ? .72 : .38));
    const oscillator = context.createOscillator();
    const filter = context.createBiquadFilter();
    const gain = context.createGain();
    const velocity = note.velocity / 127;
    const settings = {
      0: { type: "square", volume: .036, cutoff: 5600 },
      2: { type: "triangle", volume: .07, cutoff: 1800 },
      3: { type: "square", volume: .022, cutoff: 4300 },
      5: { type: "sawtooth", volume: .014, cutoff: 2600 }
    }[note.channel];
    const characterGain = character === 2 ? 1.18 : character === 1 ? 1.04 : 1.1;
    oscillator.type = settings.type;
    oscillator.frequency.value = 440 * 2 ** ((note.note - 69) / 12);
    filter.type = "lowpass";
    filter.frequency.value = settings.cutoff;
    filter.Q.value = note.channel === 0 ? 1.5 : .7;
    const peak = settings.volume * velocity * characterGain;
    gain.gain.setValueAtTime(.0001, start);
    gain.gain.exponentialRampToValueAtTime(peak, start + .008);
    gain.gain.setValueAtTime(peak * .82, start + Math.min(.055, duration * .45));
    gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
    oscillator.connect(filter).connect(gain).connect(bus);
    oscillator.start(start);
    oscillator.stop(start + duration + .01);
  }

  function scheduleNoiseHit(start, duration, cutoff, volume, type = "highpass") {
    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const gain = context.createGain();
    source.buffer = getNoiseBuffer();
    filter.type = type;
    filter.frequency.value = cutoff;
    gain.gain.setValueAtTime(volume, start);
    gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
    source.connect(filter).connect(gain).connect(bus);
    source.start(start);
    source.stop(start + duration);
  }

  function scheduleDrum(note, startAt, character) {
    const start = startAt + note.start;
    const strength = note.velocity / 127 * (character === 1 ? .98 : character === 2 ? 1.2 : 1.08);
    if (note.note === 36) {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(145, start);
      oscillator.frequency.exponentialRampToValueAtTime(46, start + .16);
      gain.gain.setValueAtTime(.3 * strength, start);
      gain.gain.exponentialRampToValueAtTime(.0001, start + .2);
      oscillator.connect(gain).connect(bus);
      oscillator.start(start);
      oscillator.stop(start + .21);
    } else if (note.note === 38) {
      scheduleNoiseHit(start, .18, 1050, .16 * strength);
      scheduleNoiseHit(start, .08, 4200, .055 * strength);
      const body = context.createOscillator();
      const gain = context.createGain();
      body.type = "triangle";
      body.frequency.value = 185;
      gain.gain.setValueAtTime(.1 * strength, start);
      gain.gain.exponentialRampToValueAtTime(.0001, start + .12);
      body.connect(gain).connect(bus);
      body.start(start);
      body.stop(start + .13);
    } else if (note.note === 83) {
      scheduleNoiseHit(start, .11, 5200, .05 * strength);
      scheduleBell(start, 1880, .055 * strength, .16);
    } else if (note.note === 49 || note.note === 57) {
      scheduleNoiseHit(start, .7, 2800, .08 * strength);
    } else {
      scheduleNoiseHit(start, .045, 6500, .052 * strength);
    }
  }

  function scheduleBell(start, frequency, volume, duration) {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(volume, start);
    gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
    oscillator.connect(gain).connect(bus);
    oscillator.start(start);
    oscillator.stop(start + duration);
  }

  function scheduleNote(note, startAt, character) {
    if (note.channel === 9) scheduleDrum(note, startAt, character);
    else {
      scheduleTonalNote(note, startAt, character);
      scheduleChipVoice(note, startAt, character);
    }
  }

  function scheduleLoop(midi, currentGeneration, requestedStart) {
    if (currentGeneration !== generation || !enabled) return;
    const startAt = Math.max(requestedStart, context.currentTime + .025);
    midi.notes.forEach(note => scheduleNote(note, startAt, midi.variant));
    const nextStart = startAt + midi.duration;
    const delay = Math.max(50, (nextStart - context.currentTime - .35) * 1000);
    loopTimer = setTimeout(() => scheduleLoop(midi, currentGeneration, nextStart), delay);
  }

  async function start() {
    if (!enabled) return;
    const choices = trackPaths.map((_, index) => index).filter(index => index !== lastTrack);
    const trackIndex = choices[Math.floor(Math.random() * choices.length)];
    lastTrack = trackIndex;
    const readyMidi = loadMidi(trackIndex);
    context ||= new (window.AudioContext || window.webkitAudioContext)();
    const readySamples = prepareSamples();
    await context.resume();
    stop(false);
    bus = createAudioGraph();
    scheduleBell(context.currentTime + .01, 1568, .035, .18);
    const currentGeneration = generation;
    try {
      const [midi] = await Promise.all([readyMidi, readySamples]);
      scheduleLoop(midi, currentGeneration, context.currentTime + .025);
    }
    catch (error) { console.warn(error.message); }
  }

  function stop(increment = true) {
    if (increment) generation++;
    clearTimeout(loopTimer);
    if (bus && context) {
      const endingBus = bus;
      endingBus.gain.cancelScheduledValues(context.currentTime);
      endingBus.gain.setTargetAtTime(.0001, context.currentTime, .025);
      setTimeout(() => endingBus.disconnect(), 200);
    }
  }

  function toggle() {
    enabled = !enabled;
    if (!enabled) stop();
    return enabled;
  }

  context = new (window.AudioContext || window.webkitAudioContext)();
  prepareSamples();
  trackPaths.forEach((_, index) => loadMidi(index).catch(() => {}));
  return { start, stop, toggle, get enabled() { return enabled; } };
})();
